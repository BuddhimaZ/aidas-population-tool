import { useCallback, useEffect, useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { BulkVoiceInputRowWithModels, PopulationModel, PopulationVoice, ApiErrorShape } from '../lib/types'
import { listModels, listVoices, createVoice } from '../api/population'
import { filterTtsStsModels, validateBulkVoices, summarizeIssues, autoFillVoiceValue } from '../lib/validation'
import { runBulk } from '../lib/concurrencyQueue'
import BulkResultPanel, { type BulkItemResult } from '../components/BulkResultPanel'

interface ParsedVoiceDraft { name: string; value: string }

export default function BulkVoicesPage() {
  const qc = useQueryClient()
  const modelsQ = useQuery({ queryKey: ['models'], queryFn: () => listModels() })
  const voicesQ = useQuery({ queryKey: ['voices'], queryFn: () => listVoices() })

  const [rawInput, setRawInput] = useState('')
  const [rows, setRows] = useState<BulkVoiceInputRowWithModels[]>([])
  const [parsingError, setParsingError] = useState<string | null>(null)
  const [results, setResults] = useState<BulkItemResult<BulkVoiceInputRowWithModels>[]>([])
  const [submitting, setSubmitting] = useState(false)
  const [concurrency, setConcurrency] = useState(5)
  const [showOnlyIncluded, setShowOnlyIncluded] = useState(false)
  const [activeDefault, setActiveDefault] = useState(true)
  const [selectedModelIds, setSelectedModelIds] = useState<string[]>([]) // global selection applied to each row

  // Model subset allowed (tts & sts only)
  const voiceCapableModels: PopulationModel[] = useMemo(() => filterTtsStsModels(modelsQ.data || []), [modelsQ.data])

  const existingVoiceNames = useMemo(() => voicesQ.data?.map(v => v.name) || [], [voicesQ.data])
  const existingVoiceValues = useMemo(() => voicesQ.data?.map(v => v.value) || [], [voicesQ.data])

  const validationIssues = useMemo(() => validateBulkVoices(rows, { existingNames: existingVoiceNames, existingValues: existingVoiceValues }), [rows, existingVoiceNames, existingVoiceValues])
  const summary = summarizeIssues(validationIssues)

  const includedRows = rows.filter(r => r.include)
  const canSubmit = includedRows.length > 0 && selectedModelIds.length > 0 && summary.errors === 0 && !submitting

  const parseInput = () => {
    setParsingError(null)
    const text = rawInput.trim()
    if (!text) { setRows([]); return }
    try {
      let drafts: ParsedVoiceDraft[] = []
      if (text.startsWith('[') || text.startsWith('{')) {
        const json = JSON.parse(text)
        if (Array.isArray(json)) {
          drafts = json.map((o: unknown) => {
            if (o && typeof o === 'object') {
              const rec = o as Record<string, unknown>
              return { name: String(rec.name ?? '').trim(), value: String(rec.value ?? '').trim() }
            }
            return { name: '', value: '' }
          })
        } else {
          throw new Error('JSON must be an array of objects')
        }
      } else {
        // CSV lines name,value (value optional -> autofill)
        drafts = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean).map(line => {
          const [namePart, valuePart] = line.split(',').map(s => s?.trim() || '')
          return { name: namePart, value: valuePart }
        })
      }
      const newRows: BulkVoiceInputRowWithModels[] = drafts.map((d, i) => {
        const base = autoFillVoiceValue({
          tempId: `row_${Date.now()}_${i}`,
          name: d.name,
          value: d.value,
          is_active: activeDefault,
          include: true
        })
        return { ...base, supportedModelIds: [...selectedModelIds] }
      })
      setRows(newRows)
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Failed to parse input'
      setParsingError(msg)
    }
  }

  const updateRow = (tempId: string, patch: Partial<BulkVoiceInputRowWithModels>) => {
    setRows(rs => rs.map(r => {
      if (r.tempId !== tempId) return r
      const updated = autoFillVoiceValue({ ...r, ...patch })
      return { ...updated, supportedModelIds: patch.supportedModelIds ? [...patch.supportedModelIds] : r.supportedModelIds }
    }))
  }

  const toggleAll = (value: boolean) => setRows(rs => rs.map(r => ({ ...r, include: value })))

  const applyModelsToAll = () => setRows(rs => rs.map(r => ({ ...r, supportedModelIds: [...selectedModelIds] })))

  const startSubmit = async () => {
    setSubmitting(true)
    setResults([])
    try {
      const bulkResults = await runBulk(includedRows, async (row) => {
        const created: PopulationVoice = await createVoice({
          name: row.name,
          value: row.value,
          supported_models: row.supportedModelIds,
          is_active: row.is_active ?? true
        })
        return created._id
      }, { concurrency })
      const merged: BulkItemResult<BulkVoiceInputRowWithModels>[] = includedRows.map((r, idx) => {
        const br = bulkResults[idx]
        return {
          tempId: r.tempId,
            input: r,
            status: br.status === 'fulfilled' ? 'success' : 'error',
            resultId: br.status === 'fulfilled' ? String(br.value) : undefined,
            errorMessage: br.status === 'rejected' ? extractMessage(br.reason) : undefined,
            attempt: 1
        }
      })
      setResults(merged)
      if (merged.every(m => m.status === 'success')) {
        qc.invalidateQueries({ queryKey: ['voices'] })
      }
    } finally {
      setSubmitting(false)
    }
  }

  const retryFailed = async (failed: BulkItemResult<BulkVoiceInputRowWithModels>[]) => {
    setSubmitting(true)
    try {
      const bulkResults = await runBulk(failed, async (wr) => {
        const r = wr.input
        const created: PopulationVoice = await createVoice({
          name: r.name,
          value: r.value,
          supported_models: r.supportedModelIds,
          is_active: r.is_active ?? true
        })
        return created._id
      }, { concurrency })
      setResults(prev => prev.map(res => {
        const idx = failed.findIndex(f => f.tempId === res.tempId)
        if (idx === -1) return res
        const outcome = bulkResults[idx]
        if (!outcome) return res
        return {
          ...res,
          status: outcome.status === 'fulfilled' ? 'success' : 'error',
          resultId: outcome.status === 'fulfilled' ? String(outcome.value) : res.resultId,
          errorMessage: outcome.status === 'rejected' ? extractMessage(outcome.reason) : undefined,
          attempt: (res.attempt || 1) + 1
        }
      }))
    } finally {
      setSubmitting(false)
    }
  }

  const focusRow = useCallback((idx: number) => {
    if (idx < 0 || idx >= rows.length) return
    const el = document.querySelector<HTMLInputElement | HTMLSelectElement>(`[data-rowid="${rows[idx].tempId}"]`)
    el?.focus()
  }, [rows])

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (!(e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement)) return
      if (!e.altKey) return
      const dataset = (e.target as HTMLElement).dataset
      const rowid = dataset?.rowid
      if (!rowid) return
      const index = rows.findIndex(r => r.tempId === rowid)
      if (index === -1) return
      if (e.key === 'ArrowDown') { e.preventDefault(); focusRow(index + 1) }
      else if (e.key === 'ArrowUp') { e.preventDefault(); focusRow(index - 1) }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [rows, focusRow])

  return (
    <div className="page">
      <h2>Bulk Voices</h2>
  <p className="text-sm text-muted">Paste CSV (name,value) or JSON array (name & value). Value blank -&gt; auto slug. Alt+ArrowUp/Down navigates.</p>
      <div className="flex flex-wrap items-end gap-4 mb-3">
        <label className="flex-col gap-1" style={{ display:'flex', flex:1, minWidth:320 }}>
          <span>Input</span>
          <textarea value={rawInput} onChange={e => setRawInput(e.target.value)} rows={6} placeholder={'voice name,value (optional)\nvoice two,'} />
        </label>
        <div className="flex-col gap-2" style={{ display:'flex' }}>
          <button type="button" className="btn" onClick={parseInput} disabled={!rawInput.trim()}>Parse</button>
          <button type="button" className="btn secondary" onClick={() => { setRawInput(''); setRows([]); setResults([]) }} disabled={!rawInput && rows.length===0}>Clear</button>
        </div>
        <div className="flex-col gap-1" style={{ display:'flex' }}>
          <span>Concurrency</span>
          <input type="number" min={1} max={20} value={concurrency} onChange={e => setConcurrency(Math.max(1, Math.min(20, Number(e.target.value))))} style={{ width:90 }} />
        </div>
        <label className="flex-col gap-1" style={{ display:'flex' }}>
          <span>Default Active</span>
          <select value={activeDefault ? 'true' : 'false'} onChange={e => setActiveDefault(e.target.value === 'true')}>
            <option value="true">Active</option>
            <option value="false">Inactive</option>
          </select>
        </label>
      </div>
      {parsingError && <div className="text-sm" style={{ color:'var(--color-bg-danger)' }}>{parsingError}</div>}

      <fieldset style={{ border:'1px solid var(--color-border)', padding:10, borderRadius:'var(--radius-md)', marginTop:8 }}>
        <legend className="text-sm">Models (TTS / STS)</legend>
        {modelsQ.isLoading && <p className="text-sm">Loading models…</p>}
        {!modelsQ.isLoading && voiceCapableModels.length === 0 && <p className="text-sm">No TTS/STS models available.</p>}
        <div className="flex flex-wrap gap-2" style={{ maxHeight:140, overflow:'auto' }}>
          {voiceCapableModels.map(m => {
            const checked = selectedModelIds.includes(m._id)
            return (
              <label key={m._id} className={`model-chip ${checked ? 'is-selected' : ''}`} style={{ fontSize:11 }}>
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={e => {
                    setSelectedModelIds(ids => e.target.checked ? [...ids, m._id] : ids.filter(id => id !== m._id))
                  }}
                  style={{ margin:0 }}
                />
                <span style={{ fontWeight:500 }}>{m.name}</span>
                <em style={{ fontStyle:'normal' }}>({m.type})</em>
              </label>
            )
          })}
        </div>
        <div className="flex gap-2 mt-2 items-center">
          <button type="button" className="btn secondary" disabled={!selectedModelIds.length} onClick={applyModelsToAll}>Apply selection to all rows</button>
          <span className="text-xs" style={{ color: selectedModelIds.length ? 'var(--color-text)' : 'var(--color-text-muted)' }}>Selected: {selectedModelIds.length}</span>
        </div>
      </fieldset>

      {rows.length > 0 && (
        <div className="mt-3">
          <div className="flex flex-wrap items-center gap-3 mb-2">
            <button type="button" className="btn secondary" onClick={() => toggleAll(true)}>Select All</button>
            <button type="button" className="btn secondary" onClick={() => toggleAll(false)}>Select None</button>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={showOnlyIncluded} onChange={e => setShowOnlyIncluded(e.target.checked)} /> Show only included
            </label>
            <span className="text-sm" style={{ color: summary.errors ? 'var(--color-bg-danger)' : 'var(--color-bg-success)' }}>Errors: {summary.errors} Warnings: {summary.warnings}</span>
            <span className="text-sm">Included: {includedRows.length} / {rows.length}</span>
            <button type="button" className="btn" disabled={!canSubmit} onClick={startSubmit}>{submitting ? 'Submitting…' : 'Submit Batch'}</button>
          </div>
          <div style={{ maxHeight:360, overflow:'auto', border:'1px solid var(--color-border)', borderRadius:'var(--radius-md)' }}>
            <table className="table">
              <thead>
                <tr>
                  <Th style={{ width: 40 }}>Inc</Th>
                  <Th style={{ width: 50 }}>#</Th>
                  <Th>Name</Th>
                  <Th>Value</Th>
                  <Th style={{ width: 100 }}>Active</Th>
                  <Th>Models</Th>
                  <Th>Issues</Th>
                </tr>
              </thead>
              <tbody>
                {rows.filter(r => !showOnlyIncluded || r.include).map((r, idx) => {
                  const rowIssues = validationIssues.filter(i => i.rowIndex === idx)
                  return (
                    <tr key={r.tempId} className={r.include ? '' : 'row-disabled'}>
                      <Td>
                        <input type="checkbox" checked={r.include} onChange={e => updateRow(r.tempId, { include: e.target.checked })} data-rowid={r.tempId} />
                      </Td>
                      <Td mono>{idx + 1}</Td>
                      <Td>
                        <input
                          style={{ width:'100%' }}
                          value={r.name}
                          data-rowid={r.tempId}
                          onChange={e => updateRow(r.tempId, { name: e.target.value })}
                        />
                      </Td>
                      <Td>
                        <input
                          style={{ width:'100%' }}
                          value={r.value}
                          data-rowid={r.tempId}
                          onChange={e => updateRow(r.tempId, { value: e.target.value })}
                        />
                      </Td>
                      <Td>
                        <select value={r.is_active ? 'true' : 'false'} data-rowid={r.tempId} onChange={e => updateRow(r.tempId, { is_active: e.target.value === 'true' })}>
                          <option value="true">true</option>
                          <option value="false">false</option>
                        </select>
                      </Td>
                      <Td>
                        <small className="text-xs">{r.supportedModelIds.length} models</small>
                      </Td>
                      <Td>
                        {rowIssues.map(issue => {
                          const cls = issue.severity === 'warn' ? 'badge warn' : 'badge danger'
                          return <span key={issue.code} className={cls}>{issue.field}:{issue.code}</span>
                        })}
                      </Td>
                    </tr>
                  )
                })}
                {!rows.length && <tr><Td colSpan={7}><em>No rows</em></Td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <BulkResultPanel
        items={results}
        onRetry={retryFailed}
        onClear={() => setResults([])}
        title="Submission Results"
      />
    </div>
  )
}

function Th({ children, ...rest }: React.HTMLAttributes<HTMLTableCellElement>) { return <th {...rest}>{children}</th> }
interface TdProps extends React.TdHTMLAttributes<HTMLTableCellElement> { mono?: boolean }
function Td({ children, mono, ...rest }: TdProps) { return <td {...rest} className={mono ? 'td-mono' : undefined}>{children}</td> }

const extractMessage = (reason: unknown): string => {
  if (typeof reason === 'string') return reason
  if (reason && typeof reason === 'object' && (reason as ApiErrorShape).message) return (reason as ApiErrorShape).message
  return 'Error'
}
