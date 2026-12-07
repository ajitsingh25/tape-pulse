import type { ConvictionTheme } from '../types'
import { ModalDialog } from './ModalDialog'

interface ThemeDetailModalProps {
  open: boolean
  theme: ConvictionTheme | null
  onClose: () => void
}

const directionStyles: Record<string, string> = {
  bullish: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
  mildly_bullish: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/20',
  neutral: 'bg-zinc-500/15 text-zinc-400 border-zinc-500/30',
  mildly_bearish: 'bg-amber-500/10 text-amber-300 border-amber-500/20',
  bearish: 'bg-rose-500/15 text-rose-400 border-rose-500/30',
}

export function ThemeDetailModal({ open, theme, onClose }: ThemeDetailModalProps) {
  if (!theme) return null

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      labelledBy="conviction-detail-title"
      className="w-full max-w-2xl"
    >
      <div className="flex max-h-[80vh] flex-col">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-4">
          <div className="flex items-center gap-2">
            <span className={`px-2.5 py-0.5 rounded-full ${directionStyles[theme.direction]}`}>
              {theme.direction}
            </span>
            <h2 id="conviction-detail-title" className="text-base font-bold text-[var(--text-primary)]">
              {theme.display_name}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            <span className="sr-only">Close</span>
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Score */}
        <div className="px-5 py-4 border-b border-[var(--border-subtle)]">
          <div className="flex items-center justify-between gap-4">
            <div className="text-[3xl] font-bold font-mono text-[var(--text-primary)]">
              {theme.conviction_score >= 0 ? '+' : ''}{theme.conviction_score}
            </div>
            <div className="flex items-center gap-2">
              <span
                className={`text-xs font-bold px-2 py-1 rounded ${directionStyles[theme.direction]}`}
              >
                {theme.direction}
              </span>
              <span className="text-xs text-[var(--text-muted)]">
                Confidence: {theme.confidence}
              </span>
            </div>
          </div>
          <div className="mt-4 grid grid-cols-2 md:grid-cols-4 gap-3">
            {Object.entries(theme.components).map(([key, val]) => (
              <div key={key} className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
                <div className="text-[10px] text-[var(--text-muted)] uppercase tracking-wider">
                  {key.charAt(0).toUpperCase() + key.slice(1)}
                </div>
                <div className="text-lg font-mono font-bold mt-1">
                  {val >= 0 ? '+' : ''}{val.toFixed(2)}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Divergences */}
        {theme.divergences.length > 0 && (
          <div className="px-5 py-4 border-b border-[var(--border-subtle)]">
            <div className="flex items-center gap-2 mb-3 text-xs font-bold uppercase tracking-wider text-amber-400">
              <span>⚠</span>
              <span>Divergences</span>
            </div>
            <div className="space-y-2">
              {theme.divergences.map((d, i) => (
                <div key={i} className="rounded-lg border border-[var(--border-amber)] bg-amber-500/10 p-3">
                  <div className="text-[10px] font-bold text-amber-400 mb-1">{d.type}</div>
                  <div className="text-sm text-[var(--text-primary)]">{d.description}</div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Updated */}
        <div className="px-5 py-4 text-[10px] text-[var(--text-muted)]">
          Updated {formatAge(theme.updated_at)}
        </div>
      </div>
    </ModalDialog>
  )
}

function formatAge(iso: string): string {
  const dt = new Date(iso)
  const diffMin = Math.max(0, Math.floor((Date.now() - dt.getTime()) / 60000))
  if (diffMin < 1) return 'now'
  if (diffMin < 60) return `${diffMin}m`
  const h = Math.floor(diffMin / 60)
  return `${h}h ago`
}
