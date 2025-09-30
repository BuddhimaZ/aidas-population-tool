import { useMemo, useState, useCallback } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import type { PopulationVoice, PopulationModel, PopulationProvider, ApiErrorShape } from '../lib/types'
import { listVoices, listModels, listProviders, createVoice, updateVoice, deleteVoice } from '../api/population'
import { slugifyVoiceValue } from '../lib/types'

interface EditingState { mode: 'create' | 'edit'; voice?: PopulationVoice }

export default function VoicesPage() {
  const qc = useQueryClient()
  const [editing, setEditing] = useState<EditingState | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<PopulationVoice | null>(null)
  const [search, setSearch] = useState('')
  const [filterActive, setFilterActive] = useState<'all' | 'active' | 'inactive'>('all')
  const [filterProvider, setFilterProvider] = useState<string>('')

  const voicesQ = useQuery({ queryKey: ['voices'], queryFn: () => listVoices() })
  const modelsQ = useQuery({ queryKey: ['models'], queryFn: () => listModels() })
  const providersQ = useQuery({ queryKey: ['providers'], queryFn: listProviders })

  const normalizedModels: PopulationModel[] = useMemo(() => normalizeModels(modelsQ.data), [modelsQ.data])
  const normalizedProviders: PopulationProvider[] = useMemo(() => normalizeProviders(providersQ.data), [providersQ.data])
  const normalizedVoices: PopulationVoice[] = useMemo(() => normalizeVoices(voicesQ.data), [voicesQ.data])

  const createMut = useMutation({ mutationFn: createVoice, onSuccess: () => qc.invalidateQueries({ queryKey: ['voices'] }) })
  const updateMut = useMutation({ mutationFn: ({ id, body }: { id: string; body: Partial<PopulationVoice> }) => updateVoice(id, body), onSuccess: () => qc.invalidateQueries({ queryKey: ['voices'] }) })
  const deleteMut = useMutation({ mutationFn: (id: string) => deleteVoice(id), onSuccess: () => qc.invalidateQueries({ queryKey: ['voices'] }) })

  // Precompute provider for a voice based on first model
  const modelMap = useMemo(() => new Map(normalizedModels.map(m => [m._id, m])), [normalizedModels])
  const voiceProvider = useCallback((v: PopulationVoice): string | undefined => {
    const first = v.supported_models[0]
    const m = modelMap.get(first)
    return m?.provider
  }, [modelMap])

  const filtered = useMemo(() => {
    let list: PopulationVoice[] = normalizedVoices
    if (filterActive !== 'all') list = list.filter(v => filterActive === 'active' ? v.is_active : !v.is_active)
    if (filterProvider) list = list.filter(v => voiceProvider(v) === filterProvider)
    if (search.trim()) {
      const s = search.toLowerCase()
      list = list.filter(v => v.name.toLowerCase().includes(s) || v.value.toLowerCase().includes(s))
    }
    return list
  }, [normalizedVoices, filterActive, filterProvider, search, voiceProvider])

  return (
    <div className="page">
      <h2>Voices</h2>
      <div className="table-actions" style={{ gap: 12 }}>
        <button type="button" className="btn" onClick={() => setEditing({ mode: 'create' })}>New Voice</button>
  <select value={filterActive} onChange={e => setFilterActive(e.target.value as 'all' | 'active' | 'inactive')} style={{ minWidth: 120 }}>
          <option value="all">All</option>
          <option value="active">Active</option>
          <option value="inactive">Inactive</option>
        </select>
        <select value={filterProvider} onChange={e => setFilterProvider(e.target.value)} style={{ minWidth: 140 }} disabled={providersQ.isLoading}>
          <option value="">All Providers</option>
          {normalizedProviders.map(p => <option key={p._id} value={p._id}>{p.name}</option>)}
        </select>
        <input placeholder="Search name/value" value={search} onChange={e => setSearch(e.target.value)} style={{ maxWidth: 240 }} />
      </div>
      {(voicesQ.isLoading || modelsQ.isLoading || providersQ.isLoading) && <div className="placeholder-box">Loading…</div>}
      {(voicesQ.error || modelsQ.error || providersQ.error) && <div className="placeholder-box" style={{ color: '#b91c1c' }}>Error loading data</div>}
      {!voicesQ.isLoading && !voicesQ.error && (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr>
                <Th>ID</Th>
                <Th>Name</Th>
                <Th>Value</Th>
                <Th>Provider</Th>
                <Th>Models</Th>
                <Th>Active</Th>
                <Th style={{ width: 140 }}>Actions</Th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(v => {
                const providerId = voiceProvider(v)
                const providerName = normalizedProviders.find(p => p._id === providerId)?.name || providerId || '—'
                return (
                  <tr key={v._id} style={{ borderTop: '1px solid #e2e8f0' }}>
                    <Td mono>{v._id}</Td>
                    <Td>{v.name}</Td>
                    <Td mono>{v.value}</Td>
                    <Td>{providerName}</Td>
                    <Td>{v.supported_models.map(id => <span key={id} className="badge" style={{ background:'#6366f1' }}>{modelMap.get(id)?.name || id}</span>)}</Td>
                    <Td>{v.is_active ? 'Yes' : 'No'}</Td>
                    <Td>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button type="button" className="btn secondary" onClick={() => setEditing({ mode: 'edit', voice: v })}>Edit</button>
                        <button type="button" className="btn danger" onClick={() => setConfirmDelete(v)} disabled={deleteMut.isPending}>Del</button>
                      </div>
                    </Td>
                  </tr>
                )
              })}
              {!filtered.length && (
                <tr><td colSpan={7} style={{ padding: '12px 8px', fontSize: 12 }}><em>No voices</em></td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}
      {(createMut.isPending || updateMut.isPending || deleteMut.isPending) && <div className="status-bar">Working...</div>}
      {editing && (
        <VoiceModal
          state={editing}
          models={normalizedModels}
          providers={normalizedProviders}
          onClose={() => setEditing(null)}
          onSubmit={(vals) => {
            if (editing.mode === 'create') {
              createMut.mutate(vals, { onSuccess: () => setEditing(null) })
            } else if (editing.voice) {
              updateMut.mutate({ id: editing.voice._id, body: vals }, { onSuccess: () => setEditing(null) })
            }
          }}
          submitting={createMut.isPending || updateMut.isPending}
          errorMessage={((createMut.error as ApiErrorShape | undefined)?.message) || ((updateMut.error as ApiErrorShape | undefined)?.message)}
        />
      )}
      {confirmDelete && (
        <ConfirmDeleteModal
          entityName={`voice ${confirmDelete.name}`}
          onCancel={() => setConfirmDelete(null)}
          onConfirm={() => deleteMut.mutate(confirmDelete._id, { onSuccess: () => setConfirmDelete(null) })}
          pending={deleteMut.isPending}
          message="(Ensure referenced TTS/STS models remain consistent for other voices.)"
          errorMessage={(deleteMut.error as ApiErrorShape | undefined)?.message}
        />
      )}
    </div>
  )
}

function Th({ children, ...rest }: React.HTMLAttributes<HTMLTableCellElement>) {
  return <th style={{ textAlign: 'left', padding: '6px 8px', background: '#f1f5f9', fontSize: 12 }} {...rest}>{children}</th>
}
function Td({ children, mono, ...rest }: React.HTMLAttributes<HTMLTableCellElement> & { mono?: boolean }) {
  return <td style={{ padding: '6px 8px', fontFamily: mono ? 'ui-monospace, monospace' : undefined, fontSize: 12, verticalAlign: 'top' }} {...rest}>{children}</td>
}

interface VoiceModalProps {
  state: EditingState
  models: PopulationModel[]
  providers: PopulationProvider[]
  onClose: () => void
  onSubmit: (values: { supported_models: string[]; name: string; value: string; is_active: boolean }) => void
  submitting: boolean
  errorMessage?: string
}

function VoiceModal({ state, models, providers, onClose, onSubmit, submitting, errorMessage }: VoiceModalProps) {
  const isEdit = state.mode === 'edit'
  // Determine provider locking: if editing, infer from first supported model
  const [providerId, setProviderId] = useState(() => {
    if (isEdit && state.voice) {
      const firstModelId = state.voice?.supported_models[0]
      return models.find(m => m._id === firstModelId)?.provider || ''
    }
    return ''
  })
  const [name, setName] = useState(() => state.voice?.name || '')
  const [value, setValue] = useState(() => state.voice?.value || '')
  const [isActive, setIsActive] = useState(() => state.voice?.is_active ?? true)
  const [selectedModelIds, setSelectedModelIds] = useState<string[]>(() => state.voice?.supported_models || [])
  const [touched, setTouched] = useState(false)
  const [autoSlug, setAutoSlug] = useState(!isEdit)

  const providerModels = useMemo(() => models.filter(m => m.provider === providerId && (m.type === 'tts' || m.type === 'sts')), [models, providerId])

  const toggleModel = (id: string) => {
    setSelectedModelIds(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id])
  }

  const invalid = !providerId || !name.trim() || !value.trim() || selectedModelIds.length === 0
  const canSubmit = !invalid

  return (
    <Modal onClose={onClose} title={isEdit ? 'Edit Voice' : 'New Voice'}>
      <form onSubmit={e => { e.preventDefault(); if (canSubmit) onSubmit({ supported_models: selectedModelIds, name: name.trim(), value: value.trim(), is_active: isActive }) }} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span>Provider</span>
          <select value={providerId} onChange={e => { setProviderId(e.target.value); setSelectedModelIds([]) }} onBlur={() => setTouched(true)} disabled={isEdit}>
            <option value="">-- select provider --</option>
            {providers.map(p => <option key={p._id} value={p._id}>{p.name}</option>)}
          </select>
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span>Name</span>
          <input value={name} onChange={e => { setName(e.target.value); if (autoSlug) setValue(slugifyVoiceValue(e.target.value)) }} onBlur={() => setTouched(true)} />
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span>Value (slug)</span>
          <input value={value} onChange={e => { setValue(e.target.value); setAutoSlug(false) }} onBlur={() => setTouched(true)} />
        </label>
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 14 }}>
          <input type="checkbox" checked={isActive} onChange={e => setIsActive(e.target.checked)} /> Active
        </label>
        <fieldset style={{ border: '1px solid #e2e8f0', borderRadius: 6, padding: 8 }}>
          <legend style={{ fontSize: 12 }}>Supported Models (TTS/STS)</legend>
          {!providerId && <p style={{ fontSize: 12, margin: 0 }}>Select a provider first.</p>}
          {providerId && providerModels.length === 0 && <p style={{ fontSize: 12, margin: 0 }}>No TTS/STS models for this provider.</p>}
          {providerModels.length > 0 && (
            <div style={{ maxHeight: 160, overflowY: 'auto', display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(160px,1fr))', gap: 4 }}>
              {providerModels.map(m => {
                const checked = selectedModelIds.includes(m._id)
                return (
                  <label key={m._id} style={{ display: 'flex', gap: 4, fontSize: 12, alignItems: 'center', background: checked ? '#e0f2fe' : '#f1f5f9', padding: '4px 6px', borderRadius: 4 }}>
                    <input type="checkbox" checked={checked} onChange={() => toggleModel(m._id)} />
                    <span>{m.name}</span>
                  </label>
                )
              })}
            </div>
          )}
        </fieldset>
        {touched && invalid && <FieldError>All fields & at least one model required</FieldError>}
        {errorMessage && <div style={{ color: '#b91c1c', fontSize: 12 }}>{errorMessage}</div>}
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <button type="button" className="btn secondary" onClick={onClose} disabled={submitting}>Cancel</button>
          <button type="submit" className="btn" disabled={!canSubmit || submitting}>{submitting ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    </Modal>
  )
}

interface ConfirmDeleteModalProps { entityName: string; onCancel: () => void; onConfirm: () => void; pending: boolean; message?: string; errorMessage?: string }
function ConfirmDeleteModal({ entityName, onCancel, onConfirm, pending, message, errorMessage }: ConfirmDeleteModalProps) {
  return (
    <Modal onClose={onCancel} title="Confirm Delete">
      <p style={{ marginTop: 0 }}>Delete {entityName}? This cannot be undone.</p>
      {message && <p style={{ fontSize: 12, color: '#475569' }}>{message}</p>}
      {errorMessage && <div style={{ color: '#b91c1c', fontSize: 12 }}>{errorMessage}</div>}
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 12 }}>
        <button type="button" className="btn secondary" onClick={onCancel} disabled={pending}>Cancel</button>
        <button type="button" className="btn danger" onClick={onConfirm} disabled={pending}>{pending ? 'Deleting…' : 'Delete'}</button>
      </div>
    </Modal>
  )
}

function FieldError({ children }: { children: React.ReactNode }) { return <div style={{ color: '#b91c1c', fontSize: 11 }}>{children}</div> }

interface ModalProps { title: string; onClose: () => void; children: React.ReactNode }
function Modal({ title, onClose, children }: ModalProps) {
  return (
    <div style={modalOverlayStyle}>
      <dialog open style={modalStyle}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
          <h3 style={{ margin: 0, fontSize: 16 }}>{title}</h3>
          <button type="button" onClick={onClose} className="btn secondary" style={{ padding: '2px 8px' }}>×</button>
        </div>
        {children}
      </dialog>
    </div>
  )
}

const modalOverlayStyle: React.CSSProperties = { position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.35)', display: 'flex', alignItems: 'flex-start', justifyContent: 'center', paddingTop: 80, zIndex: 50 }
const modalStyle: React.CSSProperties = { background: '#fff', padding: 20, borderRadius: 8, minWidth: 520, maxWidth: 740, boxShadow: '0 4px 16px rgba(0,0,0,0.15)' }

// Normalization helpers (defensive against envelope responses)
function normalizeModels(raw: unknown): PopulationModel[] {
  if (Array.isArray(raw)) return raw as PopulationModel[]
  if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>
    const arrs: unknown[] = [obj.models, obj.data]
    for (const a of arrs) if (Array.isArray(a)) return (a as unknown[]).filter(isModelLike) as PopulationModel[]
  }
  return []
}
function normalizeProviders(raw: unknown): PopulationProvider[] {
  if (Array.isArray(raw)) return raw as PopulationProvider[]
  if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>
    const arrs: unknown[] = [obj.providers, obj.data]
    for (const a of arrs) if (Array.isArray(a)) return (a as unknown[]).filter(isProviderLike) as PopulationProvider[]
  }
  return []
}
function normalizeVoices(raw: unknown): PopulationVoice[] {
  if (Array.isArray(raw)) return raw as PopulationVoice[]
  if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>
    const arrs: unknown[] = [obj.voices, obj.data]
    for (const a of arrs) if (Array.isArray(a)) return (a as unknown[]).filter(isVoiceLike) as PopulationVoice[]
  }
  return []
}
function isModelLike(val: unknown): val is PopulationModel {
  if (!val || typeof val !== 'object') return false
  const rec = val as Record<string, unknown>
  return typeof rec._id === 'string' && typeof rec.name === 'string' && typeof rec.type === 'string' && typeof rec.provider === 'string'
}
function isProviderLike(val: unknown): val is PopulationProvider {
  if (!val || typeof val !== 'object') return false
  const rec = val as Record<string, unknown>
  return typeof rec._id === 'string' && typeof rec.name === 'string' && typeof rec.api_key === 'string'
}
function isVoiceLike(val: unknown): val is PopulationVoice {
  if (!val || typeof val !== 'object') return false
  const rec = val as Record<string, unknown>
  return typeof rec._id === 'string' && typeof rec.name === 'string' && typeof rec.value === 'string' && Array.isArray(rec.supported_models)
}
