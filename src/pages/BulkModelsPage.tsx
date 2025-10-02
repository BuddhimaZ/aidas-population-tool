import { useEffect, useMemo, useState, useCallback } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { BulkModelInputRow, PopulationModelType, ApiErrorShape } from '../lib/types'
import { listProviders, createModel, listModels } from '../api/population'
import { validateBulkModels, summarizeIssues } from '../lib/validation'
import { runBulk } from '../lib/concurrencyQueue'
import BulkResultPanel, { type BulkItemResult } from '../components/BulkResultPanel'

const MODEL_TYPES: PopulationModelType[] = ['stt','tts','llm','sts']

interface ParsedRowDraft { name: string; type: PopulationModelType | '' }

export default function BulkModelsPage() {
  const qc = useQueryClient()
  const providersQ = useQuery({ queryKey: ['providers'], queryFn: listProviders })
  const existingModelsQ = useQuery({ queryKey: ['models'], queryFn: () => listModels() })

  const [selectedProviderId, setSelectedProviderId] = useState('')
  const [rawInput, setRawInput] = useState('')
  const [rows, setRows] = useState<BulkModelInputRow[]>([])
  const [parsingError, setParsingError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [results, setResults] = useState<BulkItemResult<BulkModelInputRow>[]>([])
  const [concurrency, setConcurrency] = useState(5)
  const [showOnlyIncluded, setShowOnlyIncluded] = useState(false)

  // Parse button handler
  const parseInput = () => {
    setParsingError(null)
    const text = rawInput.trim()
    if (!text) { setRows([]); return }
    try {
      let drafts: ParsedRowDraft[] = []
      if (text.startsWith('[') || text.startsWith('{')) {
        const json = JSON.parse(text)
        if (Array.isArray(json)) {
          drafts = json.map((o: unknown) => {
            if (o && typeof o === 'object') {
              const rec = o as Record<string, unknown>
              const t = String(rec.type ?? '') as ParsedRowDraft['type']
              return { name: String(rec.name ?? '').trim(), type: t }
            }
            return { name: '', type: '' as ParsedRowDraft['type'] }
          }) as ParsedRowDraft[]
        } else {
          throw new Error('JSON must be an array of objects')
        }
      } else {
        // CSV lines name,type
        drafts = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean).map(line => {
          const [namePart, typePart] = line.split(',').map(s => s?.trim() || '')
          return { name: namePart, type: (typePart || '') as ParsedRowDraft['type'] }
        })
      }
      const newRows: BulkModelInputRow[] = drafts.map((d, i) => ({
        tempId: `row_${Date.now()}_${i}`,
        name: d.name,
        type: (MODEL_TYPES.includes(d.type as PopulationModelType) ? d.type as PopulationModelType : 'tts'),
        include: true
      }))
      setRows(newRows)
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Failed to parse input'
      setParsingError(msg)
    }
  }

  const existingNames = useMemo(() => existingModelsQ.data?.map(m => m.name) || [], [existingModelsQ.data])
  const validationIssues = useMemo(() => validateBulkModels(rows, { existingNames }), [rows, existingNames])
  const summary = summarizeIssues(validationIssues)

  const includedRows = rows.filter(r => r.include)
  const canSubmit = selectedProviderId && includedRows.length > 0 && summary.errors === 0 && !submitting

  const updateRow = (tempId: string, patch: Partial<BulkModelInputRow>) => {
    setRows(rs => rs.map(r => r.tempId === tempId ? { ...r, ...patch } : r))
  }

  const toggleAll = (value: boolean) => {
    setRows(rs => rs.map(r => ({ ...r, include: value })))
  }

  const startSubmit = async () => {
    setSubmitting(true)
    setResults([])
    try {
      const bulkResults = await runBulk(includedRows, async (row) => {
        const created = await createModel({ provider: selectedProviderId, name: row.name, type: row.type })
        return created._id
      }, { concurrency })
      const merged: BulkItemResult<BulkModelInputRow>[] = includedRows.map((r, idx) => {
        const br = bulkResults[idx]
        return {
          tempId: r.tempId,
          input: r,
          status: br.status === 'fulfilled' ? 'success' : 'error',
          resultId: br.status === 'fulfilled' ? String(br.value) : undefined,
          errorMessage: br.status === 'rejected' ? (extractMessage(br.reason) ) : undefined,
          attempt: 1
        }
      })
      setResults(merged)
      if (merged.every(m => m.status === 'success')) {
        qc.invalidateQueries({ queryKey: ['models'] })
      }
    } finally {
      setSubmitting(false)
    }
  }

  const retryFailed = async (failed: BulkItemResult<BulkModelInputRow>[]) => {
    setSubmitting(true)
    try {
      const bulkResults = await runBulk(failed, async (wr) => {
        const r = wr.input
        const created = await createModel({ provider: selectedProviderId, name: r.name, type: r.type })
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

  // Basic keyboard nav for table: arrow up/down moves focus among inputs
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
      if (e.key === 'ArrowDown') {
        e.preventDefault(); focusRow(index + 1)
      } else if (e.key === 'ArrowUp') {
        e.preventDefault(); focusRow(index - 1)
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [rows, focusRow])

  return (
    <div className="page">
      <h2>Bulk Models</h2>
      <p className="text-sm text-muted">Paste CSV (name,type) or JSON array of objects with name & type. Alt+ArrowUp/Down moves between rows.</p>
      <div className="flex flex-wrap items-end gap-4 mb-3">
        <label className="flex-col gap-1" style={{ display:'flex' }}>
          <span>Provider</span>
          <select value={selectedProviderId} onChange={e => setSelectedProviderId(e.target.value)} disabled={providersQ.isLoading} style={{ minWidth:180 }}>
            <option value="">-- select provider --</option>
            {providersQ.data?.map(p => <option key={p._id} value={p._id}>{p.name}</option>)}
          </select>
        </label>
        <label className="flex-col gap-1" style={{ display:'flex', flex:1, minWidth:320 }}>
          <span>Input</span>
          <textarea value={rawInput} onChange={e => setRawInput(e.target.value)} rows={6} placeholder="model_a,tts\nmodel_b,stt OR JSON [...]" />
        </label>
        <div className="flex-col gap-2" style={{ display:'flex' }}>
          <button type="button" className="btn" onClick={parseInput} disabled={!rawInput.trim()}>Parse</button>
          <button type="button" className="btn secondary" onClick={() => { setRawInput(''); setRows([]); setResults([]) }} disabled={!rawInput && rows.length===0}>Clear</button>
        </div>
        <div className="flex-col gap-1" style={{ display:'flex' }}>
          <span>Concurrency</span>
          <input type="number" min={1} max={20} value={concurrency} onChange={e => setConcurrency(Math.max(1, Math.min(20, Number(e.target.value))))} style={{ width:90 }} />
        </div>
      </div>
      {parsingError && <div className="text-sm" style={{ color:'var(--color-bg-danger)' }}>{parsingError}</div>}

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
                  <Th style={{ width: 140 }}>Type</Th>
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
                        <select value={r.type} data-rowid={r.tempId} onChange={e => updateRow(r.tempId, { type: e.target.value as PopulationModelType })}>
                          {MODEL_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
                        </select>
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
                {!rows.length && <tr><Td colSpan={5}><em>No rows</em></Td></tr>}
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
