import { useState, useEffect } from 'react'
import { api } from '../api'
import type { DebtTrackerCountry } from '../types'
import {
  DollarSign,
  ShieldAlert,
  TrendingUp,
  TrendingDown,
  Minus,
} from 'lucide-react'

const RISK_STYLES: Record<string, { bg: string; text: string; border: string }> = {
  critical: { bg: 'bg-rose-500/15', text: 'text-rose-400', border: 'border-rose-500/30' },
  high: { bg: 'bg-amber-500/15', text: 'text-amber-400', border: 'border-amber-500/30' },
  elevated: { bg: 'bg-yellow-500/15', text: 'text-yellow-400', border: 'border-yellow-500/30' },
  moderate: { bg: 'bg-emerald-500/15', text: 'text-emerald-400', border: 'border-emerald-500/30' },
  unknown: { bg: 'bg-zinc-500/15', text: 'text-zinc-400', border: 'border-zinc-500/30' },
}

export function DebtTrackerPage() {
  const [data, setData] = useState<DebtTrackerCountry[] | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    api.getDebtTracker().then(setData).catch((e: any) => setError(e.message || 'Failed to load debt tracker')).finally(() => setLoading(false))
  }, [])

  const formatPct = (v: number | null) => (v == null ? '—' : `${v}%`)
  const formatT = (v: number | null) => (v == null ? '—' : `$${v}T`)
  const formatChange = (v: number | null) => {
    if (v == null) return '—'
    return `${v >= 0 ? '+' : ''}${v}%`
  }

  if (loading && !data) {
    return (
      <div className="flex items-center justify-center h-96 text-[var(--text-muted)]">
        <DollarSign className="w-6 h-6 animate-spin mr-2" /> Loading Debt Tracker...
      </div>
    )
  }

  if (error && !data) {
    return (
      <div className="p-6 bg-[var(--bg-card)] border border-[var(--border-subtle)] rounded-xl text-[var(--danger)]">
        <ShieldAlert className="w-6 h-6 inline mr-2" /> {error}
      </div>
    )
  }

  return (
    <div className="w-full min-w-0 space-y-6 max-w-7xl mx-auto pb-12">
      <div className="bg-[var(--bg-card)] border border-[var(--border-subtle)] rounded-2xl p-6 shadow-sm relative overflow-hidden">
        <div className="absolute top-0 right-0 w-96 h-96 bg-[var(--accent)] opacity-5 rounded-full blur-3xl pointer-events-none" />
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 relative z-10">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[var(--accent)] mb-1">
              <DollarSign className="w-4 h-4" /> Global Debt Tracker
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold text-[var(--text-primary)]">
              Government Debt-to-GDP by Country
            </h1>
            <p className="text-sm text-[var(--text-muted)] mt-1">
              General government gross debt-to-GDP ratio and estimated debt for the top 15 GDP economies, sourced from IMF WEO &amp; World Bank.
            </p>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              In plain terms: debt-to-GDP compares what a government owes with what its economy produces in a year. 100% means the debt equals a full year of output; higher means more debt per unit of output.
            </p>
          </div>
          <div className="flex items-center gap-2 bg-[var(--bg-elevated)] px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] text-xs text-[var(--text-muted)]">
            <span className="w-2 h-2 rounded-full bg-[var(--accent-bright)] animate-pulse" />
            Live IMF WEO · World Bank
          </div>
        </div>
      </div>

      <div className="rounded-xl overflow-hidden border border-[var(--border-subtle)] bg-[var(--bg-card)]">
        <div className="border-b border-[var(--border-subtle)] px-5 py-4 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">Debt-to-GDP by Country</h2>
          <span className="text-xs text-[var(--text-muted)]">IMF WEO: GGXWDG_NGDP · World Bank: NY.GDP.MKTP.CD</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] text-[var(--text-muted)] uppercase tracking-wider text-[11px] font-semibold">
                <th className="px-4 py-3">Country</th>
                <th className="px-4 py-3 text-right">Debt % GDP</th>
                <th className="px-4 py-3 text-right">Debt (T USD)</th>
                <th className="px-4 py-3 text-right">GDP (T USD)</th>
                <th className="px-4 py-3 text-right">YoY Change</th>
                <th className="px-4 py-3">Data Year</th>
                <th className="px-4 py-3 text-center">Risk</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {data?.map((c) => {
                const style = RISK_STYLES[c.risk] ?? RISK_STYLES.unknown
                const change = c.yoy_change == null ? null : c.yoy_change
                const changeIcon = change == null ? (
                  <Minus className="w-3 h-3" />
                ) : change > 0 ? (
                  <TrendingUp className="w-3 h-3" />
                ) : (
                  <TrendingDown className="w-3 h-3" />
                )
                return (
                  <tr key={c.iso3} className="hover:bg-[var(--bg-hover)] transition-colors">
                    <td className="px-4 py-3 flex items-center gap-2 font-medium text-[var(--text-primary)]">
                      <span>{c.flag}</span> {c.name}
                    </td>
                    <td className="px-4 py-3 text-right font-mono-num tabular-nums text-[var(--text-secondary)]">
                      {formatPct(c.debt_pct_gdp)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono-num tabular-nums text-[var(--text-primary)]">
                      {formatT(c.debt_abs_t)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono-num tabular-nums text-[var(--text-muted)]">
                      {formatT(c.gdp_t)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono-num tabular-nums">
                      <span className={`flex items-center gap-1 ${change ? (change > 0 ? 'text-[var(--danger)]' : 'text-emerald-500') : 'text-[var(--text-muted)]'}`}>
                        {changeIcon} {formatChange(change)}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono-num text-[var(--text-secondary)]">
                      {c.data_year ?? '—'}
                    </td>
                    <td className="px-4 py-3 text-center">
                      <span className={`px-2 py-0.5 rounded text-[11px] font-bold uppercase ${style.bg} ${style.text} ${style.border}`}>
                        {c.risk}
                      </span>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div className="bg-[var(--bg-card)] border border-[var(--border-subtle)] rounded-2xl p-6">
        <h2 className="text-lg font-bold text-[var(--text-primary)] mb-4 flex items-center gap-2">
          <ShieldAlert className="w-5 h-5 text-[var(--accent)]" /> Risk Tiers
        </h2>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
          {[
            { label: 'Moderate', value: '< 60%', color: 'text-emerald-500' },
            { label: 'Elevated', value: '60–100%', color: 'text-yellow-400' },
            { label: 'High', value: '100–150%', color: 'text-amber-400' },
            { label: 'Critical', value: '≥ 150%', color: 'text-rose-400' },
          ].map((t) => (
            <div key={t.label} className="p-3 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
              <div className="text-[var(--text-muted)]">{t.label}</div>
              <div className={`font-bold ${t.color}`}>{t.value}</div>
            </div>
          ))}
        </div>
        <p className="mt-4 text-xs text-[var(--text-muted)]">
          Estimated absolute debt = (debt % GDP ÷ 100) × GDP. YoY change compares the two most recent World Bank observations per country.
        </p>
      </div>
    </div>
  )
}
