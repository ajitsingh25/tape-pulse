import { useEffect, useState } from 'react'
import { Activity, AlertTriangle, Calendar, Compass, RefreshCw, ShieldAlert, TrendingDown, TrendingUp } from 'lucide-react'
import { api } from '../api'
import type { MarketPlaybookResponse } from '../types'

function biasBadge(bias: string) {
  const b = bias.toLowerCase()
  if (b === 'bullish') return 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
  if (b === 'bearish') return 'bg-rose-500/15 text-rose-400 border-rose-500/30'
  if (b === 'hedge') return 'bg-amber-500/15 text-amber-400 border-amber-500/30'
  return 'bg-zinc-500/15 text-zinc-300 border-zinc-500/30'
}

export function PlaybookPage() {
  const [data, setData] = useState<MarketPlaybookResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = async (refresh = false) => {
    if (refresh) setRefreshing(true)
    else setLoading(true)
    setError(null)
    try {
      const res = await api.getPlaybook(refresh)
      setData(res)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load Market Playbook')
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }

  useEffect(() => {
    load(false)
  }, [])

  return (
    <div className="mx-auto max-w-[1440px] space-y-5 px-4 py-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
        <div>
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--accent-bright)]">
            <Compass className="h-4 w-4" />
            <span>Cross-Signal Market Playbook</span>
          </div>
          <h1 className="mt-1 font-editorial text-2xl font-bold text-[var(--text-primary)]">
            Daily Macro, Positioning & Catalyst Synthesis
          </h1>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            Unifies live index/rate prices, Polymarket implied odds, 24h liquidation skew, upcoming calendar prints, and breaking wire catalysts.
          </p>
        </div>
        <button
          type="button"
          disabled={refreshing}
          onClick={() => load(true)}
          className="flex items-center gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          <span>{refreshing ? 'Synthesizing...' : 'Refresh Playbook'}</span>
        </button>
      </div>

      {loading && !data ? (
        <div className="grid gap-4 md:grid-cols-3">
          {[1, 2, 3].map((n) => (
            <div key={n} className="h-28 animate-pulse rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]" />
          ))}
        </div>
      ) : error ? (
        <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-300">{error}</div>
      ) : data ? (
        <>
          <div className="grid gap-4 md:grid-cols-3">
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
              <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">Market Regime</div>
              <div className="mt-1.5 text-lg font-bold text-[var(--text-primary)]">{data.regime}</div>
              <div className="mt-2 flex flex-wrap gap-2 text-xs font-mono-num text-[var(--text-secondary)]">
                <span>VIX {data.snapshot.vix.toFixed(2)}</span>
                <span>•</span>
                <span>US10Y {data.snapshot.us10y.toFixed(2)}%</span>
                <span>•</span>
                <span>F&amp;G {data.snapshot.fear_greed}/100</span>
              </div>
            </div>

            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
              <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                <Activity className="h-3.5 w-3.5 text-[var(--accent-bright)]" />
                <span>Derivatives Positioning Skew</span>
              </div>
              <div className="mt-1.5 text-lg font-bold text-[var(--text-primary)]">{data.positioning_skew}</div>
              <div className="mt-2 text-xs font-mono-num text-[var(--text-secondary)]">
                24h Liquidations: ${data.snapshot.liq_24h_usd.toLocaleString()}
              </div>
            </div>

            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
              <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                <Calendar className="h-3.5 w-3.5 text-[var(--accent-amber)]" />
                <span>Next Catalyst &amp; Odds</span>
              </div>
              {data.next_catalyst ? (
                <div className="mt-1.5 text-sm font-bold text-[var(--text-primary)]">
                  {data.next_catalyst.country} {data.next_catalyst.title}
                </div>
              ) : (
                <div className="mt-1.5 text-sm font-bold text-[var(--text-primary)]">No imminent high-impact print</div>
              )}
              <div className="mt-1.5 truncate text-xs text-[var(--text-secondary)]">
                {data.top_polymarket
                  ? `Polymarket: ${data.top_polymarket.title} (${data.top_polymarket.yes_pct}% Yes)`
                  : 'Watching macro & rate expectations'}
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-[var(--accent-border)] bg-[var(--accent-pill)]/40 p-5">
            <div className="text-xs font-bold uppercase tracking-wider text-[var(--accent-bright)]">Core Cross-Market Thesis</div>
            <p className="mt-2 text-base font-medium leading-relaxed text-[var(--text-primary)]">{data.headline_thesis}</p>
            {data.divergences.length > 0 && (
              <div className="mt-4 grid gap-2.5 md:grid-cols-2">
                {data.divergences.map((div, idx) => (
                  <div key={idx} className="flex items-start gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/80 p-3 text-xs leading-relaxed text-[var(--text-secondary)]">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--accent-amber)]" />
                    <span>{div}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
            <div className="border-b border-[var(--border-subtle)] px-5 py-3.5">
              <h2 className="text-sm font-bold text-[var(--text-primary)]">Asset &amp; Macro Watchlist Scenarios</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                  <tr>
                    <th className="px-5 py-3">Asset</th>
                    <th className="px-5 py-3">Bias</th>
                    <th className="px-5 py-3">Confidence</th>
                    <th className="px-5 py-3">Catalyst Trigger</th>
                    <th className="px-5 py-3">Invalidation</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {data.playbook_rows.map((row) => (
                    <tr key={row.asset} className="hover:bg-[var(--bg-hover)]/60">
                      <td className="px-5 py-3.5 font-mono-num font-bold text-[var(--text-primary)]">{row.asset}</td>
                      <td className="px-5 py-3.5">
                        <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${biasBadge(row.bias)}`}>
                          {row.bias.toLowerCase() === 'bullish' && <TrendingUp className="h-3 w-3" />}
                          {row.bias.toLowerCase() === 'bearish' && <TrendingDown className="h-3 w-3" />}
                          {row.bias}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-[var(--text-secondary)]">{row.confidence}</td>
                      <td className="px-5 py-3.5 leading-relaxed text-[var(--text-primary)]">{row.trigger}</td>
                      <td className="px-5 py-3.5 leading-relaxed text-[var(--text-secondary)]">{row.invalidation}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="flex items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-2.5 text-[11px] text-[var(--text-muted)]">
            <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
            <span>{data.risk_note}</span>
          </div>
        </>
      ) : null}
    </div>
  )
}
