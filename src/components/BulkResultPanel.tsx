import { useState } from 'react'

export interface BulkItemResult<TInput> {
  tempId?: string
  input: TInput
  status: 'pending' | 'success' | 'error'
  errorMessage?: string
  attempt?: number
  resultId?: string // e.g. created _id
}

export interface BulkResultPanelProps<TInput> {
  items: BulkItemResult<TInput>[]
  onRetry: (items: BulkItemResult<TInput>[]) => void
  onClear?: () => void
  title?: string
  compact?: boolean
}

export function BulkResultPanel<TInput>({ items, onRetry, onClear, title = 'Bulk Results', compact }: BulkResultPanelProps<TInput>) {
  const [show, setShow] = useState(true)
  const successes = items.filter(i => i.status === 'success')
  const failures = items.filter(i => i.status === 'error')
  const pending = items.filter(i => i.status === 'pending')

  const retryable = failures.length > 0 && pending.length === 0

  if (!items.length) return null

  return (
    <div style={{ border: '1px solid #e2e8f0', borderRadius: 6, background: '#f8fafc', marginTop: 16 }}>
      <button
        type="button"
        onClick={() => setShow(s => !s)}
        style={{ display: 'flex', alignItems: 'center', padding: '8px 10px', cursor: 'pointer', userSelect: 'none', width: '100%', background: 'transparent', border: 'none', textAlign: 'left' }}
      >
        <strong style={{ fontSize: 13, flex: 1 }}>{title}</strong>
        <span style={{ fontSize: 11, color: '#475569' }}>{show ? 'Hide' : 'Show'}</span>
  </button>
      {show && (
        <div style={{ padding: compact ? '4px 10px 10px' : '10px' }}>
          <SummaryRow label="Total" value={items.length} />
          <SummaryRow label="Success" value={successes.length} color="#15803d" />
          <SummaryRow label="Failed" value={failures.length} color={failures.length ? '#b91c1c' : '#475569'} />
          {pending.length > 0 && <SummaryRow label="Pending" value={pending.length} color="#1e3a8a" />}

          {!compact && failures.length > 0 && (
            <div style={{ marginTop: 10 }}>
              <details open>
                <summary style={{ fontSize: 12, cursor: 'pointer' }}>Failed Items ({failures.length})</summary>
                <ul style={{ margin: '6px 0 0', padding: '0 0 0 18px', maxHeight: 200, overflowY: 'auto', fontSize: 12 }}>
                  {failures.map((f, idx) => (
                    <li key={f.tempId || idx} style={{ marginBottom: 4 }}>
                      <code style={{ background: '#fff', padding: '1px 4px', borderRadius: 4 }}>{f.tempId || idx + 1}</code>
                      {' '}- {f.errorMessage || 'Unknown error'}
                      {typeof f.attempt === 'number' && f.attempt > 1 && <em style={{ color: '#334155' }}> (attempt {f.attempt})</em>}
                    </li>
                  ))}
                </ul>
              </details>
            </div>
          )}

          <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
            {retryable && <button type="button" className="btn" onClick={() => onRetry(failures)}>Retry Failed ({failures.length})</button>}
            {onClear && <button type="button" className="btn secondary" onClick={onClear}>Clear</button>}
          </div>
        </div>
      )}
    </div>
  )
}

function SummaryRow({ label, value, color }: { label: string; value: number; color?: string }) {
  return (
    <div style={{ display: 'flex', fontSize: 12, gap: 8, marginTop: 2 }}>
      <span style={{ width: 70 }}>{label}:</span>
      <strong style={{ color: color || '#0f172a' }}>{value}</strong>
    </div>
  )
}

export default BulkResultPanel
