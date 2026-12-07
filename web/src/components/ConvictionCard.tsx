import type { ConvictionTheme } from '../types'
import { formatAge } from '../api'

interface ConvictionCardProps {
  theme: ConvictionTheme
  onSelect: () => void
}

const directionStyles: Record<string, { bg: string; text: string; border: string }> = {
  bullish: { bg: 'bg-emerald-500/15', text: 'text-emerald-400', border: 'border-emerald-500/30' },
  mildly_bullish: { bg: 'bg-emerald-500/10', text: 'text-emerald-300', border: 'border-emerald-500/20' },
  neutral: { bg: 'bg-zinc-500/15', text: 'text-zinc-400', border: 'border-zinc-500/30' },
  mildly_bearish: { bg: 'bg-amber-500/10', text: 'text-amber-300', border: 'border-amber-500/20' },
  bearish: { bg: 'bg-rose-500/15', text: 'text-rose-400', border: 'border-rose-500/30' },
}

const confidenceStyles: Record<string, string> = {
  high: 'text-emerald-400',
  medium: 'text-amber-400',
  low: 'text-zinc-400',
}

export function ConvictionCard({ theme, onSelect }: ConvictionCardProps) {
  const style = directionStyles[theme.direction] ?? directionStyles.neutral

  return (
    <article
      onClick={onSelect}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onSelect()
        }
      }}
      className={`rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 cursor-pointer hover:border-[var(--accent)] transition-colors group`}
    >
      <div className="flex items-center justify-between gap-2 mb-3">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
          {theme.theme_key.replace(/_/g, ' ')}
        </span>
        <span className={`text-[10px] font-bold ${style.text} ${style.border.split('/')[0]}`}>
          {theme.direction}
        </span>
      </div>

      <div className="flex items-center justify-between mb-3">
        <div className="text-3xl font-bold font-mono text-[var(--text-primary)]">
          {theme.conviction_score >= 0 ? '+' : ''}{theme.conviction_score}
        </div>
        <span className={`text-xs font-semibold ${confidenceStyles[theme.confidence]}`}>
          {theme.confidence}
        </span>
      </div>

      <div className="flex gap-1 mb-3">
        {(['news', 'polymarket', 'price', 'liquidation'] as const).map((key) => {
          const val = theme.components[key as keyof typeof theme.components]
          return (
            <div key={key} className="flex-1">
              <div className="text-[10px] text-[var(--text-muted)] uppercase tracking-wider">
                {key.charAt(0).toUpperCase() + key.slice(1)}
              </div>
              <div
                className={`text-[10px] font-mono font-bold ${val >= 0 ? 'text-emerald-400' : val < 0 ? 'text-rose-400' : 'text-zinc-400'}`}
              >
                {val >= 0 ? '+' : ''}{val.toFixed(2)}
              </div>
            </div>
          )
        })}
      </div>

      {theme.divergences.length > 0 && (
        <div className="mt-3 rounded-lg border border-[var(--border-amber)] bg-amber-500/10 p-2">
          <div className="flex items-center gap-1 text-[10px] font-bold text-amber-400 mb-1">
            <span>⚠</span>
            <span>Divergence</span>
          </div>
          <div className="text-[10px] text-amber-300">{theme.divergences[0].description}</div>
        </div>
      )}

      <div className="mt-4 flex items-center justify-between text-xs text-[var(--text-muted)]">
        <span>{formatAge(theme.updated_at)}</span>
        <span className="font-semibold text-[var(--text-primary)]">View details</span>
      </div>
    </article>
  )
}
