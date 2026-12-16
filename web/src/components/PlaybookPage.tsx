import { useEffect, useState } from 'react'
import {
  Activity,
  AlertTriangle,
  Calendar,
  Clock,
  Compass,
  Gauge,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from 'lucide-react'
import { api, formatAge, formatCompactUsd, formatProbabilityPct } from '../api'
import { AdSlot } from './AdSlot'
import type { ConvictionResponse, ConvictionTheme, MarketPlaybookResponse } from '../types'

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

function signed(value: number): string {
  return `${value >= 0 ? '+' : ''}${value}`
}

function vixZone(v: number): string {
  if (v >= 30) return 'Panic'
  if (v >= 20) return 'Elevated'
  if (v >= 15) return 'Normal'
  return 'Complacent'
}

function fgZone(v: number): string {
  if (v <= 25) return 'Extreme fear'
  if (v <= 45) return 'Fear'
  if (v <= 55) return 'Neutral'
  if (v <= 75) return 'Greed'
  return 'Extreme greed'
}

function yieldZone(v: number): string {
  if (v >= 5) return 'Restrictive'
  if (v >= 4) return 'Elevated'
  return 'Normal'
}

/** Date-only label: event times come from several timezones, dates are reliable. */
function dayLabel(dateStr: string): string {
  const event = new Date(`${dateStr}T00:00:00`)
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const days = Math.round((event.getTime() - today.getTime()) / 86_400_000)
  if (days === 0) return 'Today'
  if (days === 1) return 'Tomorrow'
  if (days > 1) return `in ${days}d`
  return `${-days}d ago`
}

function Stat({ label, value, context, delta }: { label: string; value: string; context?: string; delta?: number }) {
  return (
    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40 px-3 py-2">
      <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">{label}</div>
      <div className="mt-0.5 font-mono text-sm font-bold text-[var(--text-primary)]">{value}</div>
      <div className="flex items-center justify-between gap-1 text-[11px] text-[var(--text-muted)]">
        <span>{context}</span>
        {typeof delta === 'number' && Math.abs(delta) >= 0.01 && (
          <span className={delta > 0 ? 'text-[var(--up)]' : 'text-[var(--danger)]'}>
            {delta > 0 ? '+' : ''}{fmtNum(delta)}
          </span>
        )}
      </div>
    </div>
  )
}

const CHANGE_LABELS: Record<string, string> = {
  vix: 'VIX',
  us10y: 'US10Y',
  fear_greed: 'Fear & Greed',
  btc_price: 'BTC',
}

const CONVICTION_COMPONENTS = [
  { key: 'news', label: 'News', name: 'news sentiment', help: 'Headline sentiment weighted by alert importance' },
  { key: 'polymarket', label: 'Poly', name: 'Polymarket odds', help: 'Prediction-market odds vs 50%; n/a when no theme market is priced' },
  { key: 'price', label: 'Price', name: 'price momentum', help: '24h move of theme tickers, normalized so 10% = full signal' },
  { key: 'liquidation', label: 'Liq', name: 'liquidation skew', help: '24h liquidation skew, inverted: crowded longs count as bearish' },
] as const

function topDriver(theme: ConvictionTheme): string | null {
  const best = CONVICTION_COMPONENTS
    .filter((c) => theme.available?.[c.key] !== false)
    .map((c) => ({ name: c.name, value: Math.abs(theme.components[c.key] ?? 0) }))
    .sort((a, b) => b.value - a.value)[0]
  return best && best.value > 0.05 ? best.name : null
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

  const changes = data?.changes ?? {}
  const changeKeys = Object.keys(changes).filter((k) => k !== 'since' && k !== 'regime_from')
  const hasChanges = changeKeys.length > 0 || Boolean(changes.regime_from)
  const upcoming = (data?.upcoming_events ?? (data?.next_catalyst ? [data.next_catalyst] : [])).slice(0, 3)
  const sessionTone =
    data?.session?.status === 'open'
      ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400'
      : data?.session?.status === 'pre' || data?.session?.status === 'after'
      ? 'border-amber-500/30 bg-amber-500/10 text-amber-400'
      : 'border-zinc-500/30 bg-zinc-500/10 text-zinc-400'

  return (
    <div className="mx-auto w-full min-w-0 max-w-[1440px] space-y-5 px-4 py-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--accent-bright)]">
            <Compass className="h-4 w-4" />
            <span>Cross-Signal Market Playbook</span>
          </div>
          <h1 className="mt-1 font-display text-2xl font-bold text-[var(--text-primary)]">
            Daily Macro, Positioning & Catalyst Synthesis
          </h1>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--text-muted)]">
            <span>Unifies live index/rate prices, Polymarket odds, liquidation skew, calendar prints and the wire.</span>
            {data?.updated_at && <span className="whitespace-nowrap">· updated {formatAge(data.updated_at)}</span>}
            {data?.mode && (
              <span
                className="whitespace-nowrap rounded bg-[var(--bg-elevated)] px-1.5 py-0.5"
                title={data.mode === 'nvidia-nim' ? 'Thesis and scenarios written by NVIDIA Nemotron' : 'Model unavailable: rule-based fallback text'}
              >
                {data.mode === 'nvidia-nim' ? 'AI synthesis' : 'Heuristic synthesis'}
              </span>
            )}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {data?.session && <span className={`rounded-full border px-3 py-1 text-[11px] font-semibold ${sessionTone}`}>{data.session.label}</span>}
          <button
            type="button"
            disabled={refreshing}
            onClick={() => load(true)}
            className="flex items-center gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>{refreshing ? 'Synthesizing...' : 'Refresh'}</span>
          </button>
        </div>
      </div>

      {loading && !data ? (
        <div className="grid gap-4 md:grid-cols-3">
          {[1, 2, 3].map((n) => (
            <div key={n} className="h-28 animate-pulse rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]" />
          ))}
        </div>
      ) : error ? (
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-300">
          <span>{error}</span>
          <button type="button" onClick={() => load(false)} className="rounded-lg border border-rose-500/40 px-3 py-1 font-semibold hover:bg-rose-500/20 cursor-pointer">
            Retry
          </button>
        </div>
      ) : data ? (
        <>
          {/* Regime + KPI context */}
          <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  <Gauge className="h-3.5 w-3.5 text-[var(--accent-bright)]" />
                  <span>Market Regime</span>
                </div>
                <h2 className="mt-1 font-display text-2xl font-bold text-[var(--text-primary)]">{data.regime}</h2>
                {data.regime_context && (
                  <p className="mt-1 max-w-2xl text-xs leading-relaxed text-[var(--text-secondary)]">{data.regime_context}</p>
                )}
              </div>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4 xl:grid-cols-7">
              <Stat label="VIX" value={fmtNum(data.snapshot.vix)} context={vixZone(data.snapshot.vix ?? 0)} delta={changes.vix} />
              <Stat label="US10Y" value={`${fmtNum(data.snapshot.us10y)}%`} context={yieldZone(data.snapshot.us10y ?? 0)} delta={changes.us10y} />
              <Stat label="S&P 500" value={`${fmtNum(data.snapshot.spx_change_pct)}%`} context="24h change" />
              <Stat label="Fear & Greed" value={`${data.snapshot.fear_greed}/100`} context={fgZone(data.snapshot.fear_greed ?? 50)} delta={changes.fear_greed} />
              <Stat label="BTC" value={data.snapshot.btc_price > 0 ? formatCompactUsd(data.snapshot.btc_price) : '--'} context="spot" delta={changes.btc_price} />
              <Stat label="24h Liquidations" value={formatCompactUsd(data.snapshot.liq_24h_usd ?? 0)} context={`${fmtNum(data.snapshot.longs_pct, 1)}% longs`} />
              <Stat label="Positioning" value={data.positioning_skew.split(' (')[0]} context={data.positioning_skew.match(/\(([^)]+)\)/)?.[1] ?? 'derivatives skew'} />
            </div>

            {hasChanges && (
              <div className="mt-4 flex flex-wrap items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40 px-3 py-2 text-[11px]">
                <Clock className="h-3 w-3 text-[var(--text-muted)]" />
                <span className="font-semibold text-[var(--text-secondary)]">Since last update:</span>
                {changes.regime_from && (
                  <span className="rounded bg-[var(--accent-pill)] px-2 py-0.5 font-semibold text-[var(--accent-bright)]">
                    regime {changes.regime_from} → {data.regime}
                  </span>
                )}
                {changeKeys.map((key) => {
                  const value = changes[key as keyof typeof changes] as number
                  return (
                    <span key={key} className="rounded bg-[var(--bg-elevated)] px-2 py-0.5 font-mono text-[var(--text-secondary)]">
                      {CHANGE_LABELS[key] ?? key} {value > 0 ? '+' : ''}{fmtNum(value)}
                    </span>
                  )
                })}
              </div>
            )}
          </section>

          {/* Thesis + divergences */}
          <section className="rounded-2xl border border-[var(--accent-border)] bg-[var(--accent-pill)]/40 p-5">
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
          </section>

          {/* Catalysts + drivers */}
          <div className="grid gap-4 lg:grid-cols-2">
            <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                <Calendar className="h-3.5 w-3.5 text-[var(--accent-amber)]" />
                <span>What's Coming</span>
              </div>
              {upcoming.length === 0 ? (
                <p className="mt-3 text-xs text-[var(--text-secondary)]">No high-impact events scheduled in the window.</p>
              ) : (
                <ul className="mt-3 space-y-2.5">
                  {upcoming.map((event, idx) => (
                    <li key={`${event.event_date}-${event.title}-${idx}`} className="flex items-start justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40 px-3 py-2">
                      <div className="min-w-0">
                        <div className="truncate text-xs font-semibold text-[var(--text-primary)]">
                          <span className="mr-1.5 text-[var(--text-muted)]">{event.country}</span>
                          {event.title}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-muted)]">
                          <span className="font-mono">{event.event_date} {event.event_time}</span>
                          <span className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5">{dayLabel(event.event_date)}</span>
                          {event.forecast ? <span>FCST {event.forecast}</span> : null}
                          {event.previous ? <span>PREV {event.previous}</span> : null}
                        </div>
                      </div>
                      <span className={`shrink-0 rounded-full px-2 py-0.5 font-mono text-[11px] font-bold ${event.importance >= 85 ? 'bg-rose-500/15 text-rose-400' : event.importance >= 70 ? 'bg-amber-500/15 text-amber-400' : 'bg-zinc-500/15 text-zinc-400'}`}>
                        {event.importance}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              {data.top_polymarket && (
                <div className="mt-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40 px-3 py-2 text-[11px]">
                  <span className="font-bold uppercase tracking-wider text-[var(--text-muted)]">Polymarket</span>
                  <div className="mt-1 text-[var(--text-secondary)]">
                    {data.top_polymarket.title}{' '}
                    <span className="font-mono font-bold text-[var(--text-primary)]">{formatProbabilityPct(data.top_polymarket.yes_pct)} Yes</span>
                  </div>
                </div>
              )}
            </section>

            <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                <Activity className="h-3.5 w-3.5 text-[var(--accent-bright)]" />
                <span>What's Driving It</span>
              </div>
              {!data.drivers || data.drivers.length === 0 ? (
                <p className="mt-3 text-xs text-[var(--text-secondary)]">No high-signal wire stories yet.</p>
              ) : (
                <ul className="mt-3 space-y-2.5">
                  {data.drivers.map((driver) => (
                    <li key={driver.id}>
                      <a
                        href={`/alert/${driver.id}`}
                        className="block rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40 px-3 py-2 transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)]"
                      >
                        <div className="text-xs font-semibold leading-snug text-[var(--text-primary)]">{driver.title}</div>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-muted)]">
                          <span className="font-bold text-[var(--accent-bright)]">{driver.source_name}</span>
                          <span className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5">{driver.category}</span>
                          {driver.impact_asset && <span className="font-mono">{driver.impact_asset}</span>}
                          {driver.impact_direction && driver.impact_direction !== 'neutral' && (
                            <span className={driver.impact_direction === 'up' ? 'text-[var(--up)]' : 'text-[var(--danger)]'}>
                              {driver.impact_direction === 'up' ? '▲' : '▼'}
                            </span>
                          )}
                        </div>
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          {/* Conviction Engine */}
          <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--accent-bright)]">
                <Sparkles className="h-3.5 w-3.5" />
                <span>Conviction Scores</span>
              </div>
              <span className="text-xs font-bold text-[var(--text-primary)]">
                {conviction?.themes.length ?? 0} themes
                {conviction?.updated_at && (
                  <span className="ml-2 font-normal text-[var(--text-muted)]">· updated {formatAge(conviction.updated_at)}</span>
                )}
              </span>
            </div>
            <p className="mb-4 text-xs leading-relaxed text-[var(--text-secondary)]">
              Each theme fuses four live signals into one score:{' '}
              <strong className="text-[var(--text-primary)]">−100</strong> strongly bearish,{' '}
              <strong className="text-[var(--text-primary)]">0</strong> mixed or no signal,{' '}
              <strong className="text-[var(--text-primary)]">+100</strong> strongly bullish. Component
              values are normalized to −1…+1; <span className="font-mono">n/a</span> means that signal
              had no data.
            </p>
            <div className="grid gap-4 md:grid-cols-3 lg:grid-cols-5">
              {conviction?.themes.map((theme) => (
                <article
                  key={theme.theme_key}
                  className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 hover:border-[var(--accent)] transition-colors"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[var(--text-primary)]">{theme.display_name}</span>
                    <span
                      className={`rounded px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide ${
                        theme.direction === 'bullish'
                          ? 'border-emerald-500/30 bg-emerald-500/15 text-emerald-400'
                          : theme.direction === 'bearish'
                          ? 'border-rose-500/30 bg-rose-500/15 text-rose-400'
                          : 'border-zinc-500/30 bg-zinc-500/15 text-zinc-400'
                      }`}
                    >
                      {theme.direction}
                    </span>
                  </div>

                  <div className="mt-2 flex items-baseline gap-1.5">
                    <span
                      className={`font-mono text-3xl font-bold ${
                        theme.conviction_score > 10
                          ? 'text-emerald-400'
                          : theme.conviction_score < -10
                          ? 'text-rose-400'
                          : 'text-[var(--text-primary)]'
                      }`}
                    >
                      {signed(theme.conviction_score)}
                    </span>
                    <span className="text-[11px] font-medium text-[var(--text-muted)]">/ 100</span>
                  </div>

                  <div
                    className="text-[11px] text-[var(--text-secondary)]"
                    title="Confidence is high when the score is far from 0 and several independent signals agree."
                  >
                    {theme.confidence} confidence
                    {topDriver(theme) && (
                      <> · driven by <span className="font-semibold text-[var(--text-primary)]">{topDriver(theme)}</span></>
                    )}
                  </div>

                  <div className="mt-3 space-y-1.5">
                    {CONVICTION_COMPONENTS.map((c) => {
                      const val = theme.components[c.key] ?? 0
                      const missing = theme.available?.[c.key] === false
                      return (
                        <div key={c.key} className="flex items-center gap-2" title={c.help}>
                          <span className="w-10 shrink-0 text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                            {c.label}
                          </span>
                          <div className="relative h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--bg-elevated)]">
                            <div className="absolute inset-y-0 left-1/2 w-px bg-[var(--border-strong)]" />
                            {!missing && (
                              <div
                                className={`absolute inset-y-0 ${val >= 0 ? 'left-1/2 bg-emerald-400' : 'right-1/2 bg-rose-400'}`}
                                style={{ width: `${Math.min(50, Math.abs(val) * 50)}%` }}
                              />
                            )}
                          </div>
                          <span className="w-9 shrink-0 text-right font-mono text-[11px] font-bold text-[var(--text-secondary)]">
                            {missing ? 'n/a' : fmtNum(val)}
                          </span>
                        </div>
                      )
                    })}
                  </div>
                </article>
              ))}
            </div>
          </section>

          {/* Watchlist scenarios */}
          <section className="overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-3.5">
              <h2 className="text-sm font-bold text-[var(--text-primary)]">Asset & Macro Watchlist Scenarios</h2>
              <span className="text-[11px] text-[var(--text-muted)]">scenario framing, not recommendations</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-left text-xs">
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
          </section>

          {/* Methodology + quality */}
          <details className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 text-xs text-[var(--text-secondary)]">
            <summary className="cursor-pointer font-semibold text-[var(--text-primary)]">How this is generated</summary>
            <div className="mt-3 space-y-2 leading-relaxed">
              <p>
                Inputs: Binance and Yahoo prices (S&amp;P 500, NASDAQ, gold, WTI, US10Y, VIX, DXY), Alternative.me Fear &amp; Greed,
                Polymarket odds, USGS earthquakes, CoinGecko stablecoins, service-status pages, the 24h liquidation tape, the
                economic calendar and the highest-importance wire headlines.
              </p>
              <p>
                Regime, session, deltas and coverage are computed deterministically. The thesis, divergences and scenario rows are
                written by NVIDIA Nemotron when available, otherwise by a rule-based fallback. Asset biases are scenario framing,
                not recommendations.
              </p>
              {data.data_quality && data.data_quality.length > 0 && (
                <p className="flex items-start gap-2 text-[var(--accent-amber)]">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>Missing live inputs right now: {data.data_quality.join(', ')}. Those fields use defaults.</span>
                </p>
              )}
              <p className="flex items-start gap-2 text-[var(--text-muted)]">
                <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{data.risk_note}</span>
              </p>
            </div>
          </details>
          <AdSlot format="horizontal" />
        </>
      ) : null}
    </div>
  )
}
