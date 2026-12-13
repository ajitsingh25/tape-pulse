import { useEffect, useState } from 'react'
import { TrendingDown, TrendingUp, X, Zap } from 'lucide-react'
import { api } from '../api'
import type { MoverItem, MoversResponse } from '../types'
import { ModalDialog } from './ModalDialog'

interface MoversModalProps {
  open: boolean
  onClose: () => void
  onFilterSymbol: (symbol: string) => void
  onSelectAlert: (alertId: string) => void
}

function fmtPrice(p: number): string {
  if (p >= 1000) return `$${p.toLocaleString(undefined, { maximumFractionDigits: 0 })}`
  if (p >= 10) return `$${p.toFixed(2)}`
  return `$${p.toFixed(4)}`
}

export function MoversModal({ open, onClose, onFilterSymbol, onSelectAlert }: MoversModalProps) {
  const [data, setData] = useState<MoversResponse | null>(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!open) return
    setLoading(true)
    api
      .getMovers()
      .then(setData)
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [open])

  const renderRow = (m: MoverItem) => {
    const up = m.change_pct >= 0
    return (
      <div
        key={m.symbol}
        className="flex flex-col gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onFilterSymbol(m.symbol.split('/')[0].split(' ')[0])
                onClose()
              }}
              className="rounded-md bg-[var(--accent-pill)] px-2 py-0.5 text-xs font-bold text-[var(--accent-bright)] hover:opacity-85 cursor-pointer"
              title={`Filter news wire for ${m.symbol}`}
            >
              {m.symbol}
            </button>
            <span className="text-xs font-semibold tabular-nums text-[var(--text-primary)]">
              {fmtPrice(m.price)}
            </span>
          </div>
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-bold tabular-nums ${
              up ? 'bg-emerald-500/15 text-emerald-400' : 'bg-rose-500/15 text-rose-400'
            }`}
          >
            {up ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
            {up ? '+' : ''}
            {m.change_pct.toFixed(2)}%
          </span>
        </div>
        {m.catalyst ? (
          <button
            type="button"
            onClick={() => {
              onSelectAlert(m.catalyst!.id)
              onClose()
            }}
            className="text-left text-xs leading-snug text-[var(--text-secondary)] hover:text-[var(--accent-bright)] cursor-pointer"
          >
            <span className="font-semibold text-[var(--text-muted)]">{m.catalyst.source_name}: </span>
            {m.catalyst.title}
          </button>
        ) : (
          <span className="text-[11px] text-[var(--text-muted)]">No recent catalyst headline</span>
        )}
      </div>
    )
  }

  return (
    <ModalDialog open={open} onClose={onClose} labelledBy="movers-modal-title" className="w-full max-w-2xl max-h-[85vh] overflow-hidden">
      <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-3.5">
        <div className="flex items-center gap-2">
          <Zap className="h-4 w-4 text-[var(--accent-bright)]" />
          <h2 id="movers-modal-title" className="text-sm font-bold text-[var(--text-primary)]">
            Live Movers &amp; News Catalysts
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close movers"
          className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="overflow-y-auto p-5 space-y-4 max-h-[calc(85vh-60px)]">
        {loading && !data ? (
          <div className="text-xs text-[var(--text-muted)]">Loading live movers...</div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {(data?.items || []).map(renderRow)}
          </div>
        )}
      </div>
    </ModalDialog>
  )
}
