import { useEffect, useState } from 'react'
import { api } from '../api'
import type { ConvictionResponse } from '../types'
import { ConvictionCard } from './ConvictionCard'
import { DivergenceStrip } from './DivergenceStrip'
import { ThemeDetailModal } from './ThemeDetailModal'

export function ConvictionPage() {
  const [data, setData] = useState<ConvictionResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [selectedTheme, setSelectedTheme] = useState<string | null>(null)

  const load = async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await api.getConviction()
      setData(res)
    } catch (e: any) {
      setError(e.message || 'Failed to load conviction data')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
    const timer = setInterval(load, 300000) // 5-minute refresh, matches backend cache
    return () => clearInterval(timer)
  }, [])

  if (loading && !data) {
    return (
      <div className="flex items-center justify-center h-96 text-[var(--text-muted)]">
        <div className="flex flex-col items-center gap-2">
          <div className="w-8 h-8 border-4 border-[var(--accent)] border-t-transparent rounded-full animate-spin" />
          <span className="text-sm">Computing conviction scores…</span>
        </div>
      </div>
    )
  }

  if (error && !data) {
    return (
      <div className="p-6 bg-[var(--bg-card)] border border-[var(--border-subtle)] rounded-xl text-[var(--danger)]">
        <span>{error}</span>
      </div>
    )
  }

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12">
      {/* Header */}
      <div className="bg-[var(--bg-card)] border border-[var(--border-subtle)] rounded-2xl p-6 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[var(--accent)] mb-1">
              <div className="w-4 h-4 rounded-full border-2 border-[var(--accent)] border-t-transparent animate-spin" />
              <span>Macro Conviction Engine</span>
            </div>
            <h1 className="text-2xl font-bold text-[var(--text-primary)]">
              Signal Alignment Dashboard
            </h1>
            <p className="text-sm text-[var(--text-muted)] mt-1">
              Cross-source conviction per theme — news, Polymarket odds, price momentum, and liquidation skew.
              Scores update every 5 minutes.
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs font-mono text-[var(--text-muted)]">
            <span>Updated:</span>
            <span className="text-[var(--text-primary)]">{data?.updated_at ?? '—'}</span>
          </div>
        </div>
      </div>

      {/* Theme grid */}
      <div className="grid gap-4 md:grid-cols-3 lg:grid-cols-5">
        {data?.themes.map((theme) => (
          <ConvictionCard key={theme.theme_key} theme={theme} onSelect={() => setSelectedTheme(theme.theme_key)} />
        ))}
      </div>

      {/* Divergence alerts */}
      {data?.divergence_alerts && data.divergence_alerts.length > 0 && (
        <DivergenceStrip alerts={data.divergence_alerts} />
      )}

      {/* Theme detail modal */}
      <ThemeDetailModal
        open={selectedTheme !== null}
        theme={data?.themes.find((t) => t.theme_key === selectedTheme) ?? null}
        onClose={() => setSelectedTheme(null)}
      />
    </div>
  )
}
