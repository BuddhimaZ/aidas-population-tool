import { useState, useMemo } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { APPROVED_PROVIDER_IDENTIFIERS, type PopulationProvider, isApprovedProvider, type ApiErrorShape, type ApprovedProviderIdentifier } from '../lib/types'
import { listProviders, createProvider, updateProvider, deleteProvider } from '../api/population'

interface EditingState {
  mode: 'create' | 'edit'
  provider?: PopulationProvider
}

export default function ProvidersPage() {
  const qc = useQueryClient()
  const [editing, setEditing] = useState<EditingState | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<PopulationProvider | null>(null)
  const [filter, setFilter] = useState('')

  const providersQ = useQuery({
    queryKey: ['providers'],
    queryFn: listProviders
  })

  const createMut = useMutation({
    mutationFn: createProvider,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['providers'] })
  })
  const updateMut = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Partial<Pick<PopulationProvider, 'name' | 'api_key'>> }) => updateProvider(id, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['providers'] })
  })
  const deleteMut = useMutation({
    mutationFn: (id: string) => deleteProvider(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['providers'] })
  })

  // Normalize data in case API returns { providers: [...] } or another envelope
  const providersArray: PopulationProvider[] = useMemo(() => {
    const raw = providersQ.data as unknown
    if (Array.isArray(raw)) return raw as PopulationProvider[]
    if (raw && typeof raw === 'object') {
      const obj = raw as Record<string, unknown>
      const potentialArrays: unknown[] = [obj.providers, obj.data]
      for (const candidate of potentialArrays) {
        if (Array.isArray(candidate)) {
          if (candidate.every(isPopulationProviderLike)) return candidate as PopulationProvider[]
        }
      }
      if (!providersQ.isLoading && !providersQ.error && typeof window !== 'undefined') {
        console.warn('Unexpected providers response shape', raw)
      }
    }
    return []
  }, [providersQ.data, providersQ.isLoading, providersQ.error])

  const filtered: PopulationProvider[] = useMemo(() => {
    if (!filter.trim()) return providersArray
    const f = filter.toLowerCase()
    return providersArray.filter((p: PopulationProvider) => p.name.toLowerCase().includes(f))
  }, [providersArray, filter])

  return (
    <div className="page">
      <h2>Providers</h2>
      <div className="table-actions">
  <button type="button" className="btn" onClick={() => setEditing({ mode: 'create' })}>New Provider</button>
        <input
          placeholder="Filter by identifier"
          value={filter}
          onChange={e => setFilter(e.target.value)}
          style={{ maxWidth: 240 }}
        />
      </div>
      {providersQ.isLoading && <div className="placeholder-box">Loading providers...</div>}
      {providersQ.error && <div className="placeholder-box" style={{ color: '#b91c1c' }}>Error loading providers</div>}
      {!providersQ.isLoading && !providersQ.error && (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr>
                <Th>ID</Th>
                <Th>Identifier</Th>
                <Th>API Key (masked)</Th>
                <Th style={{ width: 140 }}>Actions</Th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((p: PopulationProvider) => (
                <tr key={p._id} style={{ borderTop: '1px solid #e2e8f0' }}>
                  <Td mono>{p._id}</Td>
                  <Td>{p.name}</Td>
                  <Td mono>{maskKey(p.api_key)}</Td>
                  <Td>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button type="button" className="btn secondary" onClick={() => setEditing({ mode: 'edit', provider: p })}>Edit</button>
                      <button type="button" className="btn danger" onClick={() => setConfirmDelete(p)} disabled={deleteMut.isPending}>Del</button>
                    </div>
                  </Td>
                </tr>
              ))}
              {!filtered.length && (
                <tr><Td colSpan={4}><em>No providers</em></Td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}
      {(createMut.isPending || updateMut.isPending || deleteMut.isPending) && (
        <div className="status-bar">Working...</div>
      )}
      {editing && (
        <ProviderModal
          state={editing}
          onClose={() => setEditing(null)}
          onSubmit={(vals) => {
            if (editing.mode === 'create') {
              createMut.mutate({ name: vals.name as ApprovedProviderIdentifier, api_key: vals.api_key }, { onSuccess: () => setEditing(null) })
            } else if (editing.provider) {
              updateMut.mutate({ id: editing.provider._id, body: { name: vals.name as ApprovedProviderIdentifier, api_key: vals.api_key } }, { onSuccess: () => setEditing(null) })
            }
          }}
          submitting={createMut.isPending || updateMut.isPending}
          errorMessage={((createMut.error as ApiErrorShape | undefined)?.message) || ((updateMut.error as ApiErrorShape | undefined)?.message)}
        />
      )}
      {confirmDelete && (
        <ConfirmDeleteModal
          entityName={`provider ${confirmDelete.name}`}
          onCancel={() => setConfirmDelete(null)}
          onConfirm={() => deleteMut.mutate(confirmDelete._id, { onSuccess: () => setConfirmDelete(null) })}
          pending={deleteMut.isPending}
          message="(No dependency check implemented yet—ensure no models exist before deleting.)"
          errorMessage={(deleteMut.error as ApiErrorShape | undefined)?.message}
        />
      )}
    </div>
  )
}

// Utility components & helpers (could be split later)
function Th({ children, ...rest }: React.HTMLAttributes<HTMLTableCellElement>) {
  return <th style={{ textAlign: 'left', padding: '6px 8px', background: '#f1f5f9', fontSize: 12 }} {...rest}>{children}</th>
}
function Td({ children, mono, ...rest }: React.TdHTMLAttributes<HTMLTableCellElement> & { mono?: boolean }) {
  return <td {...rest} style={{ padding: '6px 8px', fontFamily: mono ? 'ui-monospace, monospace' : undefined, fontSize: 12, verticalAlign: 'top', ...(rest.style||{}) }}>{children}</td>
}
// Narrow runtime check for provider-like objects (defensive rendering)
function isPopulationProviderLike(val: unknown): val is PopulationProvider {
  if (!val || typeof val !== 'object') return false
  const rec = val as Record<string, unknown>
  return typeof rec._id === 'string' && typeof rec.name === 'string' && typeof rec.api_key === 'string'
}
const maskKey = (k: string) => k.length <= 8 ? '••••' : `${k.slice(0, 4)}…${k.slice(-2)}`

interface ProviderFormValues { name: string; api_key: string }
interface ProviderModalProps {
  state: EditingState
  onClose: () => void
  onSubmit: (values: ProviderFormValues) => void
  submitting: boolean
  errorMessage?: string
}

function ProviderModal({ state, onClose, onSubmit, submitting, errorMessage }: ProviderModalProps) {
  const isEdit = state.mode === 'edit'
  const [name, setName] = useState(() => state.provider?.name || '')
  const [apiKey, setApiKey] = useState('')
  const [touched, setTouched] = useState(false)

  const invalidName = !isApprovedProvider(name)
  const invalidApiKey = !isEdit && apiKey.trim().length === 0

  const canSubmit = !invalidName && (isEdit ? apiKey.trim().length >= 0 : !invalidApiKey)

  return (
    <Modal onClose={onClose} title={isEdit ? 'Edit Provider' : 'New Provider'}>
  <form onSubmit={e => { e.preventDefault(); if (canSubmit) onSubmit({ name: name as typeof APPROVED_PROVIDER_IDENTIFIERS[number], api_key: apiKey }) }} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span>Identifier</span>
          <select value={name} onChange={e => setName(e.target.value)} onBlur={() => setTouched(true)} disabled={isEdit}>
            <option value="">-- select --</option>
            {APPROVED_PROVIDER_IDENTIFIERS.map(id => <option key={id} value={id}>{id}</option>)}
          </select>
          {touched && invalidName && <FieldError>Choose an approved identifier</FieldError>}
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span>API Key {isEdit && '(leave blank to keep existing)'}</span>
          <input type="password" value={apiKey} onChange={e => setApiKey(e.target.value)} onBlur={() => setTouched(true)} />
          {!isEdit && touched && invalidApiKey && <FieldError>API key required</FieldError>}
        </label>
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

function FieldError({ children }: { children: React.ReactNode }) {
  return <div style={{ color: '#b91c1c', fontSize: 11 }}>{children}</div>
}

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

const modalOverlayStyle: React.CSSProperties = {
  position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.35)', display: 'flex', alignItems: 'flex-start', justifyContent: 'center', paddingTop: 80, zIndex: 50
}
const modalStyle: React.CSSProperties = {
  background: '#fff', padding: 20, borderRadius: 8, minWidth: 380, maxWidth: 520, boxShadow: '0 4px 16px rgba(0,0,0,0.15)'
}
