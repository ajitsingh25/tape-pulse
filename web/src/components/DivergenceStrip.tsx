import type { ConvictionDivergence } from '../types'

interface DivergenceStripProps {
  alerts: ConvictionDivergence[]
}

export function DivergenceStrip({ alerts }: DivergenceStripProps) {
  return (
    <section className="bg-[var(--bg-card)] border border-[var(--border-amber)] rounded-2xl p-6">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-amber-400">
          <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
          <span>Divergence Alerts</span>
        </div>
        <span className="text-xs font-bold text-[var(--text-primary)]">
          {alerts.length} active
        </span>
      </div>

      <div className="flex flex-col gap-2">
        {alerts.map((alert) => (
          <div
            key={alert.theme_key}
            className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--accent-amber)] transition-colors"
          >
            <div className="flex-1">
              <div className="flex items-center gap-1 text-xs text-[var(--text-muted)] mb-1">
                <span className="font-semibold uppercase tracking-wider">
                  {alert.theme_name}
                </span>
                <span className="text-amber-400">{alert.type}</span>
              </div>
              <div className="text-sm font-semibold text-[var(--text-primary)]">
                {alert.description}
              </div>
              <div className="text-[10px] text-[var(--text-muted)] mt-1">
                Score: {alert.conviction_score >= 0 ? '+' : ''}{alert.conviction_score}
              </div>
            </div>
            <span className={`text-xs font-bold px-2 py-1 rounded ${
              alert.conviction_score >= 0
                ? 'bg-emerald-500/15 text-emerald-400'
                : 'bg-rose-500/15 text-rose-400'
            }`}>
              {alert.conviction_score >= 0 ? '+' : ''}{alert.conviction_score}
            </span>
          </div>
        ))}
      </div>
    </section>
  )
}
