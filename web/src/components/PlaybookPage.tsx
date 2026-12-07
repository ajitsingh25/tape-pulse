import { useEffect, useState } from 'react'
import { Activity, AlertTriangle, Calendar, Compass, RefreshCw, ShieldAlert, Sparkles, TrendingDown, TrendingUp } from 'lucide-react'
import { api } from '../api'
import type { ConvictionResponse, MarketPlaybookResponse } from '../types'

function biasBadge(bias: string) {
  const b = bias.toLowerCase()
  if (b === 'bullish') return 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
  if (b === 'bearish') return 'bg-rose-500/15 text-rose-400 border-rose-500/30'
  if (b === 'hedge') return 'bg-amber-500/15 text-amber-400 border-amber-500/30'
  return 'bg-zinc-500/15 text-zinc-300 border-zinc-500/30'
}

/** Safe numeric formatting: API fields typed as number can still be missing at runtime. */
function fmtNum(value: unknown, digits = 2): string {
  return typeof value === 'number' && Number.isFinite(value) ? value.toFixed(digits) : '--'
}

function fmtUsd(value: unknown): string {
  return typeof value === 'number' && Number.isFinite(value) ? value.toLocaleString() : '--'
}

export function PlaybookPage() {
  const [data, setData] = useState<MarketPlaybookResponse | null>(null)
  const [conviction, setConviction] = useState<ConvictionResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = async (refresh = false) => {
    if (refresh) setRefreshing(true)
    else setLoading(true)
    setError(null)
    try {
      const [playbookRes, convictionRes] = await Promise.all([
        api.getPlaybook(refresh),
        // Conviction is an enhancement: never fail the whole page if its endpoint is unavailable.
        api.getConviction().catch(() => null),
      ])
      setData(playbookRes)
      setConviction(convictionRes)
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
          <p className="mt-1 text-xs text-[var(--text-muted)]">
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
                <span>VIX {fmtNum(data.snapshot.vix)}</span>
                <span>•</span>
                <span>US10Y {fmtNum(data.snapshot.us10y)}%</span>
                <span>•</span>
                <span>F&G {data.snapshot.fear_greed}/100</span>
              </div>
            </div>

            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
              <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                <Activity className="h-3.5 w-3.5 text-[var(--accent-bright)]" />
                <span>Derivatives Positioning Skew</span>
              </div>
              <div className="mt-1.5 text-lg font-bold text-[var(--text-primary)]">{data.positioning_skew}</div>
              <div className="mt-2 text-xs font-mono-num text-[var(--text-secondary)]">
                24h Liquidations: {fmtUsd(data.snapshot.liq_24h_usd)}
              </div>
            </div>

            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
              <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                <Calendar className="h-3.5 w-3.5 text-[var(--accent-amber)]" />
                <span>Next Catalyst & Odds</span>
              </div>
              {data.next_catalyst ? (
                <div className="mt-1.5 text-sm font-bold text-[var(--text-primary)]">
                  {data.next_catalyst.country} {data.next_catalyst.title}
                </div>
              ) : (
                <div className="mt-1.5 text-sm font-bold text-[var(--text-primary)]">No imminent high-impact print</div>
              )}
              <div className="mt-1.5 truncate text-xs text-[var(--text-muted)]">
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
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[var(--accent-amber)]" />
                    <span>{div}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Conviction Engine section */}
          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--accent-bright)]">
                <Sparkles className="h-3.5 w-3.5" />
                <span>Conviction Scores</span>
              </div>
              <span className="text-xs font-bold text-[var(--text-primary)]">{conviction?.themes.length ?? 0} themes</span>
            </div>
            <div className="grid gap-4 md:grid-cols-3 lg:grid-cols-5">
              {conviction?.themes.map((theme) => (
                <article
                  key={theme.theme_key}
                  className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 hover:border-[var(--accent)] transition-colors"
                >
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                      {theme.display_name}
                    </span>
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded ${
                        theme.direction === 'bullish'
                          ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                          : theme.direction === 'bearish'
                          ? 'bg-rose-500/15 text-rose-400 border-rose-500/30'
                          : 'bg-zinc-500/15 text-zinc-400 border-zinc-500/30'
                      }`}
                    >
                      {theme.direction}
                    </span>
                  </div>
                  <div className="text-2xl font-bold font-mono text-[var(--text-primary)] mb-2">
                    {theme.conviction_score >= 0 ? '+' : ''}{theme.conviction_score}
                  </div>
                  <div className="text-[10px] font-semibold text-[var(--text-muted)]">{theme.confidence} confidence</div>
                  <div className="mt-3 grid grid-cols-4 gap-2">
                    {[
                      { key: 'news', label: 'News' },
                      { key: 'polymarket', label: 'Poly' },
                      { key: 'price', label: 'Price' },
                      { key: 'liquidation', label: 'Liq' },
                    ].map((k) => {
                      const val =
                        theme.components[k.key as keyof typeof theme.components] ?? 0
                      const missing = theme.available?.[k.key as keyof typeof theme.available] === false
                      return (
                        <div key={k.key} className="text-[9px]">
                          <div className="text-[var(--text-muted)] uppercase tracking-wider">
                            {k.label}
                          </div>
                          <div className="font-mono text-[10px] font-bold">
                            {missing ? 'n/a' : `${val >= 0 ? '+' : ''}${fmtNum(val)}`}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </article>
              ))}
            </div>
          </div>

          <div className="overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
            <div className="border-b border-[var(--border-subtle)] px-5 py-3.5">
              <h2 className="text-sm font-bold text-[var(--text-primary)]">Asset & Macro Watchlist Scenarios</h2>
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