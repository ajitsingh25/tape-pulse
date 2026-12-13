import { useEffect, useRef, useState } from 'react'
import { Maximize2, Minimize2, Zap } from 'lucide-react'
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  Treemap,
  XAxis,
  YAxis,
} from 'recharts'
import { api, formatAge, formatCompactUsd } from '../api'
import type { LiquidationRow, LiquidationsResponse } from '../types'

interface LiquidationsPageProps {
  isPro: boolean
  liveLiquidations: LiquidationRow[]
  onOpenPro: () => void
}

const WINDOWS: { key: '30m' | '1h' | '4h' | '12h' | '24h'; label: string }[] = [
  { key: '30m', label: '30m' },
  { key: '1h', label: '1h' },
  { key: '4h', label: '4h' },
  { key: '12h', label: '12h' },
  { key: '24h', label: '24h' },
]

function bucketColor(longsPct: number): string {
  if (longsPct < 17) return '#b91c1c'
  if (longsPct < 33) return '#991b1b'
  if (longsPct < 50) return '#3f3f46'
  if (longsPct < 67) return '#1e293b'
  if (longsPct < 83) return '#2d6a4f'
  return '#40916c'
}

function CustomTreemapCell(props: {
  x?: number
  y?: number
  width?: number
  height?: number
  name?: string
  usd?: number
  longs_pct?: number
}) {
  const { x = 0, y = 0, width = 0, height = 0, name = '', usd = 0, longs_pct = 50 } = props
  if (width < 4 || height < 4) return null
  const fill = bucketColor(longs_pct)
  const showLabel = width > 56 && height > 38
  const showUsd = width > 72 && height > 58

  return (
    <g>
      <rect
        x={x + 1}
        y={y + 1}
        width={Math.max(0, width - 2)}
        height={Math.max(0, height - 2)}
        rx={6}
        fill={fill}
        stroke="#0c0f0e"
        strokeWidth={2}
      />
      {showLabel && (
        <text
          x={x + width / 2}
          y={y + height / 2 - (showUsd ? 7 : 0)}
          textAnchor="middle"
          fill="#ffffff"
          fontSize={width > 140 ? 15 : 11}
          fontWeight={700}
        >
          {name}
        </text>
      )}
      {showUsd && (
        <text
          x={x + width / 2}
          y={y + height / 2 + 13}
          textAnchor="middle"
          fill="#e5e7eb"
          fontSize={width > 140 ? 13 : 10}
          fontWeight={600}
        >
          {formatCompactUsd(usd)}
        </text>
      )}
    </g>
  )
}

export function LiquidationsPage({ isPro, liveLiquidations, onOpenPro }: LiquidationsPageProps) {
  const [windowKey, setWindowKey] = useState<'30m' | '1h' | '4h' | '12h' | '24h'>('24h')
  const [groupBy, setGroupBy] = useState<'assets' | 'exchanges' | 'exchange_asset'>('assets')
  const [minuteBucket, setMinuteBucket] = useState<'5m' | '15m' | '1h'>('5m')
  const [minUsd, setMinUsd] = useState(1000)
  const [showLongs, setShowLongs] = useState(true)
  const [showShorts, setShowShorts] = useState(true)
  const [fullscreenHeatmap, setFullscreenHeatmap] = useState(false)
  const [data, setData] = useState<LiquidationsResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [reloadNonce, setReloadNonce] = useState(0)
  const requestIdRef = useRef(0)

  useEffect(() => {
    const requestId = ++requestIdRef.current
    setLoading(true)
    setError(null)
    api
      .getLiquidations({
        window: windowKey,
        min_usd: minUsd,
        group_by: groupBy,
        minute_bucket: minuteBucket,
      })
      .then((res) => {
        // Ignore a slow older response that resolves after a newer request.
        if (requestId !== requestIdRef.current) return
        setData(res)
        setLoading(false)
      })
      .catch((e) => {
        if (requestId !== requestIdRef.current) return
        setError(e instanceof Error ? e.message : 'Failed to load liquidations')
        setLoading(false)
      })
  }, [windowKey, minUsd, groupBy, minuteBucket, reloadNonce])

  const kpis = data?.kpis
  const mergedStream = (() => {
    const base = data?.stream || []
    if (liveLiquidations.length === 0) return base
    const seen = new Set(base.map((b) => b.id))
    const fresh = liveLiquidations.filter((l) => !seen.has(l.id) && l.usd_value >= minUsd)
    return [...fresh, ...base].slice(0, 60)
  })()

  return (
    <div className="space-y-4">
      <h1 className="sr-only">Crypto Liquidations Heatmap</h1>
      <p className="text-xs text-[var(--text-secondary)]">
        A liquidation is a leveraged position that an exchange closes by force once losses exceed its margin. Longs are closed when price falls; shorts when price rises.
      </p>
      {error && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] px-4 py-3 text-xs">
          <span className="text-[var(--danger)]">Liquidations unavailable: {error}</span>
          <button
            type="button"
            onClick={() => setReloadNonce((n) => n + 1)}
            className="rounded-full border border-[var(--border-strong)] px-3 py-1 font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}
      {loading && !data && (
        <div className="animate-pulse rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-8 text-center text-xs text-[var(--text-muted)]">
          Loading liquidations…
        </div>
      )}
      {data && !loading && (data.kpis?.count ?? 0) === 0 && (
        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-6 text-center text-xs text-[var(--text-muted)]">
          No liquidations in this window yet.
        </div>
      )}
      {/* Top KPI + Timeframe Strip */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] px-5 py-4">
        <div className="flex flex-wrap items-center gap-6">
          <div>
            <div className="text-xs text-[var(--text-muted)]">Total liquidated ({windowKey})</div>
            <div className="mt-0.5 text-2xl sm:text-3xl font-extrabold font-mono-num text-[var(--text-primary)]">
              {kpis ? formatCompactUsd(kpis.total_usd) : '—'}
            </div>
          </div>

          <div className="min-w-[270px]">
            <div className="flex items-center justify-between gap-4 text-xs font-semibold">
              <span className="text-[var(--accent-bright)]">
                Longs {kpis ? `${formatCompactUsd(kpis.longs_usd)} (${kpis.longs_pct}%)` : '—'}
              </span>
              <span className="text-[var(--danger)]">
                {kpis ? `${kpis.shorts_pct}% (${formatCompactUsd(kpis.shorts_usd)})` : '—'} Shorts
              </span>
            </div>
            <div className="mt-2 flex h-2 overflow-hidden rounded-full bg-[var(--bg-elevated)]">
              <div
                className="bg-[var(--accent)]"
                style={{ width: `${kpis ? kpis.longs_pct : 50}%` }}
              />
              <div
                className="bg-[var(--danger)]"
                style={{ width: `${kpis ? kpis.shorts_pct : 50}%` }}
              />
            </div>
          </div>

          <div>
            <div className="text-xs text-[var(--text-muted)]">Liquidations</div>
            <div className="mt-0.5 text-xl font-extrabold font-mono-num text-[var(--text-primary)]">
              {kpis ? kpis.count.toLocaleString() : '—'}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center rounded-full bg-[var(--bg-elevated)] p-1 text-xs">
            {WINDOWS.map((w) => (
              <button
                key={w.key}
                type="button"
                onClick={() => setWindowKey(w.key)}
                className={`rounded-full px-3 py-1 font-semibold cursor-pointer ${
                  windowKey === w.key
                    ? 'bg-[var(--bg-hover)] text-[var(--text-primary)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                {w.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => !isPro && onOpenPro()}
              className="ml-1 rounded-full px-2.5 py-1 text-[11px] font-semibold text-[var(--accent-bright)] hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              Custom {isPro ? '' : 'PRO'}
            </button>
          </div>
        </div>
      </div>

      {/* Main 2-col layout: Charts/Table + Right Live Stream */}
      <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
        <div className="min-w-0 space-y-4">
          {/* Heatmap Card */}
          <div
            className={`rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 ${
              fullscreenHeatmap ? 'fixed inset-4 z-40 flex flex-col' : ''
            }`}
          >
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-[var(--text-primary)]">Liquidation Heatmap</h2>
              <div className="flex items-center gap-2">
                <div className="flex items-center rounded-full bg-[var(--bg-elevated)] p-0.5 text-xs">
                  {(
                    [
                      { k: 'assets', l: 'Assets' },
                      { k: 'exchanges', l: 'Exchanges' },
                      { k: 'exchange_asset', l: 'Exchange › Asset' },
                    ] as const
                  ).map((t) => (
                    <button
                      key={t.k}
                      type="button"
                      onClick={() => setGroupBy(t.k)}
                      className={`rounded-full px-2.5 py-1 font-semibold cursor-pointer ${
                        groupBy === t.k
                          ? 'bg-[var(--bg-hover)] text-[var(--text-primary)]'
                          : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {t.l}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => setFullscreenHeatmap((f) => !f)}
                  aria-label="Toggle heatmap fullscreen"
                  className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  {fullscreenHeatmap ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div className={fullscreenHeatmap ? 'flex-1 min-h-[420px]' : 'h-[340px]'}>
              <ResponsiveContainer width="100%" height="100%">
                <Treemap
                  data={data?.heatmap || []}
                  dataKey="usd"
                  nameKey="name"
                  isAnimationActive={false}
                  content={<CustomTreemapCell />}
                >
                  <Tooltip
                    formatter={(val: unknown) => [formatCompactUsd(Number(val)), 'Liquidated']}
                    contentStyle={{
                      background: 'var(--bg-elevated)',
                      border: '1px solid var(--border-strong)',
                      borderRadius: 10,
                      fontSize: 12,
                      color: 'var(--text-primary)',
                    }}
                    itemStyle={{ color: 'var(--text-primary)' }}
                    labelStyle={{ color: 'var(--text-secondary)' }}
                  />
                </Treemap>
              </ResponsiveContainer>
            </div>

            {/* 7-Bucket Legend */}
            <div className="mt-3 grid grid-cols-6 gap-1 text-center text-[11px] text-[var(--text-muted)]">
              <div>
                <div className="mb-1 flex justify-between px-1"><span>Shorts</span><span>17%</span></div>
                <div className="h-1.5 rounded bg-[#b91c1c]" />
              </div>
              <div>
                <div className="mb-1">33%</div>
                <div className="h-1.5 rounded bg-[#991b1b]" />
              </div>
              <div>
                <div className="mb-1">50%</div>
                <div className="h-1.5 rounded bg-[#3f3f46]" />
              </div>
              <div>
                <div className="mb-1">67%</div>
                <div className="h-1.5 rounded bg-[#1e293b]" />
              </div>
              <div>
                <div className="mb-1">83%</div>
                <div className="h-1.5 rounded bg-[#2d6a4f]" />
              </div>
              <div>
                <div className="mb-1">Longs</div>
                <div className="h-1.5 rounded bg-[#40916c]" />
              </div>
            </div>
          </div>

          {/* Liquidations per Minute & History */}
          <div className="grid gap-4 md:grid-cols-2">
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-sm font-bold text-[var(--text-primary)]">Liquidations per Minute</h2>
                <div className="flex items-center rounded-full bg-[var(--bg-elevated)] p-0.5 text-[11px]">
                  {(['5m', '15m', '1h'] as const).map((b) => (
                    <button
                      key={b}
                      type="button"
                      onClick={() => setMinuteBucket(b)}
                      className={`rounded-full px-2 py-0.5 font-semibold cursor-pointer ${
                        minuteBucket === b
                          ? 'bg-[var(--bg-hover)] text-[var(--text-primary)]'
                          : 'text-[var(--text-muted)]'
                      }`}
                    >
                      {b}
                    </button>
                  ))}
                </div>
              </div>
              <div className="mb-2 flex items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => setShowLongs((v) => !v)}
                  className={`rounded-full px-2.5 py-0.5 font-semibold cursor-pointer ${
                    showLongs ? 'bg-[var(--accent-pill)] text-[var(--accent-bright)]' : 'bg-[var(--bg-elevated)] text-[var(--text-muted)]'
                  }`}
                >
                  • Longs
                </button>
                <button
                  type="button"
                  onClick={() => setShowShorts((v) => !v)}
                  className={`rounded-full px-2.5 py-0.5 font-semibold cursor-pointer ${
                    showShorts ? 'bg-red-500/15 text-red-400' : 'bg-[var(--bg-elevated)] text-[var(--text-muted)]'
                  }`}
                >
                  • Shorts
                </button>
              </div>
              <div className="h-[220px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data?.per_minute || []}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border-subtle)" />
                    <XAxis dataKey="label" tick={{ fill: 'var(--text-muted)', fontSize: 10 }} />
                    <YAxis tickFormatter={(v) => formatCompactUsd(v)} tick={{ fill: 'var(--text-muted)', fontSize: 10 }} />
                    <Tooltip
                      formatter={(val: unknown) => formatCompactUsd(Number(val))}
                      contentStyle={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-strong)', borderRadius: 10, fontSize: 12, color: 'var(--text-primary)' }}
                      itemStyle={{ color: 'var(--text-primary)' }}
                      labelStyle={{ color: 'var(--text-secondary)' }}
                    />
                    {showLongs && <Bar dataKey="longs" stackId="a" fill="#10b981" radius={[2, 2, 0, 0]} />}
                    {showShorts && <Bar dataKey="shorts" stackId="a" fill="#f43f5e" radius={[2, 2, 0, 0]} />}
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-sm font-bold text-[var(--text-primary)]">Liquidation History</h2>
                <span className="text-xs text-[var(--text-muted)]">Cumulative volume</span>
              </div>
              <div className="h-[250px]">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={data?.per_minute || []}>
                    <defs>
                      <linearGradient id="liqGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#38bdf8" stopOpacity={0.38} />
                        <stop offset="95%" stopColor="#38bdf8" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border-subtle)" />
                    <XAxis dataKey="label" tick={{ fill: 'var(--text-muted)', fontSize: 10 }} />
                    <YAxis tickFormatter={(v) => formatCompactUsd(v)} tick={{ fill: 'var(--text-muted)', fontSize: 10 }} />
                    <Tooltip
                      formatter={(val: unknown) => formatCompactUsd(Number(val))}
                      contentStyle={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-strong)', borderRadius: 10, fontSize: 12, color: 'var(--text-primary)' }}
                      itemStyle={{ color: 'var(--text-primary)' }}
                      labelStyle={{ color: 'var(--text-secondary)' }}
                    />
                    <Area isAnimationActive={false} type="monotone" dataKey="total" stroke="#38bdf8" strokeWidth={2} fill="url(#liqGrad)" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* 12 Exchanges Breakdown */}
          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] overflow-hidden">
            <div className="border-b border-[var(--border-subtle)] px-4 py-3">
              <h2 className="text-sm font-bold text-[var(--text-primary)]">Liquidations by Exchange</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs tabular-nums">
                <thead className="border-b border-[var(--border-subtle)] text-[var(--text-muted)]">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">Exchange</th>
                    <th className="px-4 py-2.5 font-semibold text-right">Total</th>
                    <th className="px-4 py-2.5 font-semibold text-right">Longs</th>
                    <th className="px-4 py-2.5 font-semibold text-right">Shorts</th>
                    <th className="px-4 py-2.5 font-semibold text-right">Orders</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)] font-mono-num">
                  {(data?.by_exchange || []).map((ex) => (
                    <tr key={ex.exchange} className="hover:bg-[var(--bg-hover)]">
                      <td className="px-4 py-2.5 font-sans font-semibold text-[var(--text-primary)]">{ex.exchange}</td>
                      <td className="px-4 py-2.5 text-right font-bold">{formatCompactUsd(ex.total_usd)}</td>
                      <td className="px-4 py-2.5 text-right text-[var(--accent-bright)]">{formatCompactUsd(ex.longs_usd)}</td>
                      <td className="px-4 py-2.5 text-right text-[var(--danger)]">{formatCompactUsd(ex.shorts_usd)}</td>
                      <td className="px-4 py-2.5 text-right text-[var(--text-muted)]">{ex.count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Right Live Liquidations Stream */}
        <aside className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] overflow-hidden h-fit sticky top-[88px]">
          <div className="space-y-2 border-b border-[var(--border-subtle)] px-4 py-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-[var(--text-primary)]">Live Liquidations</h2>
              <span className="font-mono-num text-xs font-semibold text-[var(--accent-bright)]">
                {formatCompactUsd(minUsd)}+
              </span>
            </div>
            <input
              type="range"
              min={1000}
              max={100000}
              step={1000}
              value={minUsd}
              onChange={(e) => setMinUsd(Number(e.target.value))}
              aria-label="Minimum liquidation size"
              className="wg-slider w-full"
            />
            {!isPro && (
              <div className="flex items-center gap-1.5 text-[11px]">
                <span className="font-bold text-[var(--amber)]">DELAYED</span>
                <span className="text-[var(--text-muted)]">5 min |</span>
                <button
                  type="button"
                  onClick={onOpenPro}
                  className="inline-flex items-center gap-0.5 font-semibold text-[var(--accent-bright)] hover:underline cursor-pointer"
                >
                  <Zap className="h-3 w-3" /> Upgrade
                </button>
              </div>
            )}
          </div>

          <div className="max-h-[760px] overflow-y-auto divide-y divide-[var(--border-subtle)]">
            {mergedStream.map((row) => (
              <div
                key={row.id}
                style={{ backgroundColor: row.side === 'Long' ? 'rgba(56, 189, 248, 0.04)' : 'rgba(239, 68, 68, 0.04)' }}
                className="flex items-center justify-between gap-2 px-4 py-2.5 text-xs tabular-nums hover:bg-[var(--bg-hover)]"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="font-bold text-[var(--text-primary)]">{row.symbol}</span>
                    <span className="text-[var(--text-muted)]">{row.exchange}</span>
                  </div>
                  <div className="mt-0.5 truncate text-[11px] text-[var(--text-muted)]">
                    <span className={row.side === 'Long' ? 'text-[var(--accent-bright)] font-semibold' : 'text-[var(--danger)] font-semibold'}>
                      {row.side}
                    </span>{' '}
                    | {row.quantity.toLocaleString()} {row.symbol} at ${row.price}
                  </div>
                </div>
                <div className="text-right font-mono-num shrink-0">
                  <div className={`font-bold ${row.side === 'Long' ? 'text-[var(--accent-bright)]' : 'text-[var(--danger)]'}`}>
                    {formatCompactUsd(row.usd_value)}
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)]">{formatAge(row.occurred_at)}</div>
                </div>
              </div>
            ))}
          </div>
        </aside>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-2.5 text-xs text-[var(--text-muted)]">
        <span>Trade or hedge these liquidation flows on partner venues (affiliate links):</span>
        <div className="flex flex-wrap items-center gap-2">
          <a
            href={import.meta.env.VITE_AFFILIATE_BYBIT || 'https://www.bybit.com/'}
            target="_blank"
            rel="noopener noreferrer"
            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 font-semibold text-[var(--text-primary)] hover:border-[var(--accent-border)]"
          >
            Bybit Perps
          </a>
          <a
            href={import.meta.env.VITE_AFFILIATE_OKX || 'https://www.okx.com/'}
            target="_blank"
            rel="noopener noreferrer"
            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 font-semibold text-[var(--text-primary)] hover:border-[var(--accent-border)]"
          >
            OKX Futures
          </a>
          <a
            href={import.meta.env.VITE_AFFILIATE_POLYMARKET || 'https://polymarket.com/'}
            target="_blank"
            rel="noopener noreferrer"
            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 font-semibold text-[var(--text-primary)] hover:border-[var(--accent-border)]"
          >
            Polymarket Odds
          </a>
        </div>
      </div>
    </div>
  )
}
