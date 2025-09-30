import { useMemo, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import type { PopulationModel, PopulationModelType, PopulationProvider, ApiErrorShape } from '../lib/types'
import { listModels, createModel, updateModel, deleteModel, listProviders } from '../api/population'

interface EditingState { mode: 'create' | 'edit'; model?: PopulationModel }
const MODEL_TYPES: PopulationModelType[] = ['stt', 'tts', 'llm', 'sts']

export default function ModelsPage() {
  const qc = useQueryClient()
  const [editing, setEditing] = useState<EditingState | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<PopulationModel | null>(null)
  const [filterType, setFilterType] = useState<PopulationModelType | ''>('')
  const [filterProvider, setFilterProvider] = useState<string>('')
  const [search, setSearch] = useState('')

  const providersQ = useQuery({ queryKey: ['providers'], queryFn: listProviders })
  const modelsQ = useQuery({ queryKey: ['models'], queryFn: () => listModels() })

  const createMut = useMutation({
    mutationFn: createModel,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['models'] })
  })
  const updateMut = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Partial<Pick<PopulationModel, 'name' | 'type' | 'provider'>> }) => updateModel(id, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['models'] })
  })
  const deleteMut = useMutation({
    mutationFn: (id: string) => deleteModel(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['models'] })
  })

  const normalizedModels: PopulationModel[] = useMemo(() => {
    const raw = modelsQ.data as unknown
    if (Array.isArray(raw)) return raw as PopulationModel[]
    if (raw && typeof raw === 'object') {
      const obj = raw as Record<string, unknown>
      const arrays: unknown[] = [obj.models, obj.data]
      for (const a of arrays) {
        if (Array.isArray(a)) return a.filter(isModelLike) as PopulationModel[]
      }
    }
    return []
  }, [modelsQ.data])

  const filtered: PopulationModel[] = useMemo(() => {
    let list = normalizedModels
    if (filterType) list = list.filter((m: PopulationModel) => m.type === filterType)
    if (filterProvider) list = list.filter((m: PopulationModel) => m.provider === filterProvider)
    if (search.trim()) {
      const s = search.toLowerCase()
      list = list.filter((m: PopulationModel) => m.name.toLowerCase().includes(s))
    }
    return list
  }, [normalizedModels, filterType, filterProvider, search])

  return (
    <div className="page">
      <h2>Models</h2>
      <div className="table-actions" style={{ gap: 12 }}>
        <button type="button" className="btn" onClick={() => setEditing({ mode: 'create' })}>New Model</button>
        <select value={filterType} onChange={e => setFilterType(e.target.value as PopulationModelType | '')} style={{ minWidth: 110 }}>
          <option value="">All Types</option>
          {MODEL_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
        </select>
        <select value={filterProvider} onChange={e => setFilterProvider(e.target.value)} style={{ minWidth: 140 }} disabled={providersQ.isLoading}>
          <option value="">All Providers</option>
          {normalizeProviders(providersQ.data).map(p => <option key={p._id} value={p._id}>{p.name}</option>)}
        </select>
        <input placeholder="Search name" value={search} onChange={e => setSearch(e.target.value)} style={{ maxWidth: 220 }} />
      </div>
      {(modelsQ.isLoading || providersQ.isLoading) && <div className="placeholder-box">Loading...</div>}
      {(modelsQ.error || providersQ.error) && <div className="placeholder-box" style={{ color: '#b91c1c' }}>Error loading data</div>}
      {!modelsQ.isLoading && !modelsQ.error && (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr>
                <Th>ID</Th>
                <Th>Name</Th>
                <Th>Type</Th>
                <Th>Provider</Th>
                <Th style={{ width: 140 }}>Actions</Th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(m => (
                <tr key={m._id} style={{ borderTop: '1px solid #e2e8f0' }}>
                  <Td mono>{m._id}</Td>
                  <Td>{m.name}</Td>
                  <Td><span className="badge">{m.type}</span></Td>
                  <Td>{normalizeProviders(providersQ.data).find(p => p._id === m.provider)?.name || m.provider}</Td>
                  <Td>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button type="button" className="btn secondary" onClick={() => setEditing({ mode: 'edit', model: m })}>Edit</button>
                      <button type="button" className="btn danger" onClick={() => setConfirmDelete(m)} disabled={deleteMut.isPending}>Del</button>
                    </div>
                  </Td>
                </tr>
              ))}
              {!filtered.length && (
                <tr><Td colSpan={5}><em>No models</em></Td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}
      {(createMut.isPending || updateMut.isPending || deleteMut.isPending) && <div className="status-bar">Working...</div>}
      {editing && (
        <ModelModal
          state={editing}
          providers={normalizeProviders(providersQ.data)}
          onClose={() => setEditing(null)}
            onSubmit={(vals) => {
            if (editing.mode === 'create') {
              createMut.mutate(vals, { onSuccess: () => setEditing(null) })
            } else if (editing.model) {
              updateMut.mutate({ id: editing.model._id, body: vals }, { onSuccess: () => setEditing(null) })
            }
          }}
          submitting={createMut.isPending || updateMut.isPending}
          errorMessage={((createMut.error as ApiErrorShape | undefined)?.message) || ((updateMut.error as ApiErrorShape | undefined)?.message)}
        />
      )}
      {confirmDelete && (
        <ConfirmDeleteModal
          entityName={`model ${confirmDelete.name}`}
          onCancel={() => setConfirmDelete(null)}
          onConfirm={() => deleteMut.mutate(confirmDelete._id, { onSuccess: () => setConfirmDelete(null) })}
          pending={deleteMut.isPending}
          message="(No voice dependency check implemented yet—avoid deleting TTS/STS referenced by voices.)"
          errorMessage={(deleteMut.error as ApiErrorShape | undefined)?.message}
        />
      )}
    </div>
  )
}

function Th({ children, ...rest }: React.HTMLAttributes<HTMLTableCellElement>) {
  return <th style={{ textAlign: 'left', padding: '6px 8px', background: '#f1f5f9', fontSize: 12 }} {...rest}>{children}</th>
}
function Td({ children, mono, ...rest }: React.TdHTMLAttributes<HTMLTableCellElement> & { mono?: boolean }) {
  return <td {...rest} style={{ padding: '6px 8px', fontFamily: mono ? 'ui-monospace, monospace' : undefined, fontSize: 12, verticalAlign: 'top', ...(rest.style||{}) }}>{children}</td>
}

interface ModelModalProps {
  state: EditingState
  providers: PopulationProvider[]
  onClose: () => void
  onSubmit: (values: { provider: string; name: string; type: PopulationModelType }) => void
  submitting: boolean
  errorMessage?: string
}

function ModelModal({ state, providers, onClose, onSubmit, submitting, errorMessage }: ModelModalProps) {
  const isEdit = state.mode === 'edit'
  const [provider, setProvider] = useState(() => state.model?.provider || '')
  const [name, setName] = useState(() => state.model?.name || '')
  const [type, setType] = useState<PopulationModelType>(() => state.model?.type || 'tts')
  const [touched, setTouched] = useState(false)

  const invalid = !provider || !name.trim() || !type
  const canSubmit = !invalid

  return (
    <Modal onClose={onClose} title={isEdit ? 'Edit Model' : 'New Model'}>
      <form onSubmit={e => { e.preventDefault(); if (canSubmit) onSubmit({ provider, name: name.trim(), type }) }} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span>Provider</span>
          <select value={provider} onChange={e => setProvider(e.target.value)} onBlur={() => setTouched(true)} disabled={isEdit}>
            <option value="">-- select provider --</option>
            {providers.map(p => <option key={p._id} value={p._id}>{p.name}</option>)}
          </select>
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span>Name</span>
          <input value={name} onChange={e => setName(e.target.value)} onBlur={() => setTouched(true)} />
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span>Type</span>
            <select value={type} onChange={e => setType(e.target.value as PopulationModelType)}>
              {MODEL_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
            </select>
        </label>
        {touched && invalid && <FieldError>All fields required</FieldError>}
        {errorMessage && <div style={{ color: '#b91c1c', fontSize: 12 }}>{errorMessage}</div>}
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <button type="button" className="btn secondary" onClick={onClose} disabled={submitting}>Cancel</button>
          <button type="submit" className="btn" disabled={!canSubmit || submitting}>{submitting ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    </Modal>
  )
}

interface ConfirmDeleteModalProps {
  entityName: string
  onCancel: () => void
  onConfirm: () => void
  pending: boolean
  message?: string
  errorMessage?: string
}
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
const modalStyle: React.CSSProperties = { background: '#fff', padding: 20, borderRadius: 8, minWidth: 420, maxWidth: 580, boxShadow: '0 4px 16px rgba(0,0,0,0.15)' }

// Helpers to normalize provider response (array or envelope) to array
function isProviderLike(val: unknown): val is PopulationProvider {
  if (!val || typeof val !== 'object') return false
  const rec = val as Record<string, unknown>
  return typeof rec._id === 'string' && typeof rec.name === 'string' && typeof rec.api_key === 'string'
}
function normalizeProviders(raw: unknown): PopulationProvider[] {
  if (Array.isArray(raw)) return raw.filter(isProviderLike)
  if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>
    const candidates: unknown[] = [obj.providers, obj.data]
    for (const c of candidates) {
      if (Array.isArray(c)) return c.filter(isProviderLike)
    }
  }
  return []
}

function isModelLike(val: unknown): val is PopulationModel {
  if (!val || typeof val !== 'object') return false
  const rec = val as Record<string, unknown>
  return typeof rec._id === 'string' && typeof rec.name === 'string' && typeof rec.type === 'string' && typeof rec.provider === 'string'
}
