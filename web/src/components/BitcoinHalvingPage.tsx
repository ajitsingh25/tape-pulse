import { useState, useEffect } from 'react'
import { api } from '../api'
import type { HalvingResponse, BtcBlock } from '../types'
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts'
import {
  Clock,
  Zap,
  TrendingUp,
  Layers,
  Award,
  Hash,
  ShieldAlert,
} from 'lucide-react'

export function BitcoinHalvingPage() {
  const [data, setData] = useState<HalvingResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [activeTab, setActiveTab] = useState<'Blocks' | 'Block Time' | 'Predicted Date' | 'Reward'>('Blocks')
  const [elapsed, setElapsed] = useState(0)
  const [fetchedAt, setFetchedAt] = useState(0)

  const fetchData = async () => {
    try {
      const res = await api.getHalving()
      setData(res)
      // eta_seconds is recomputed server-side on each poll; restart the local tick
      // so elapsed time is not subtracted twice.
      setElapsed(0)
      setFetchedAt(Date.now())
      setError(null)
    } catch (e: any) {
      setError(e.message || 'Failed to load halving data')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchData()
    const timer = setInterval(fetchData, 30000)
    const tick = setInterval(() => setElapsed((prev) => prev + 1), 1000)
    return () => {
      clearInterval(timer)
      clearInterval(tick)
    }
  }, [])

  if (loading && !data) {
    return (
      <div className="flex items-center justify-center h-96 text-[var(--text-muted)]">
        <Clock className="w-6 h-6 animate-spin mr-2" /> Loading Bitcoin Halving data...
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

  const hasEta = data?.eta_seconds != null
  const currentEta = hasEta ? Math.max(0, (data.eta_seconds as number) - elapsed) : 0
  const days = Math.floor(currentEta / 86400)
  const hours = Math.floor((currentEta % 86400) / 3600)
  const mins = Math.floor((currentEta % 3600) / 60)
  const secs = currentEta % 60

  return (
    <div className="w-full min-w-0 space-y-6 max-w-7xl mx-auto pb-12">
      {/* Top Header Card */}
      <div className="bg-[var(--bg-card)] border border-[var(--border-subtle)] rounded-2xl p-6 shadow-sm relative overflow-hidden">
        <div className="absolute top-0 right-0 w-96 h-96 bg-[var(--accent)] opacity-5 rounded-full blur-3xl pointer-events-none" />
        <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-6 relative z-10">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[var(--accent)] mb-1">
              <Zap className="w-4 h-4" /> Bitcoin Halving Era {data?.current_height != null ? Math.floor(data.current_height / 210000) + 1 : '--'}
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold text-[var(--text-primary)]">
              Halving Countdown & Network Metrics
            </h1>
            <p className="text-sm text-[var(--text-muted)] mt-1">
              Target Block: <span className="text-[var(--text-primary)] font-medium">#{data?.target_block?.toLocaleString() ?? '--'}</span> • Predicted Date: <span className="text-[var(--text-primary)] font-medium">{data?.predicted_date ?? '--'}</span>
            </p>
          </div>

          <div className="grid grid-cols-4 gap-2 text-center bg-[var(--bg-elevated)] p-3 rounded-xl border border-[var(--border-subtle)]">
            <div className="px-3">
              <div className="text-xl sm:text-2xl font-bold font-mono text-[var(--text-primary)]">{hasEta ? days : '--'}</div>
              <div className="text-[11px] uppercase text-[var(--text-muted)]">Days</div>
            </div>
            <div className="px-3 border-l border-[var(--border-subtle)]">
              <div className="text-xl sm:text-2xl font-bold font-mono text-[var(--text-primary)]">{hasEta ? String(hours).padStart(2, '0') : '--'}</div>
              <div className="text-[11px] uppercase text-[var(--text-muted)]">Hours</div>
            </div>
            <div className="px-3 border-l border-[var(--border-subtle)]">
              <div className="text-xl sm:text-2xl font-bold font-mono text-[var(--text-primary)]">{hasEta ? String(mins).padStart(2, '0') : '--'}</div>
              <div className="text-[11px] uppercase text-[var(--text-muted)]">Mins</div>
            </div>
            <div className="px-3 border-l border-[var(--border-subtle)]">
              <div className="text-xl sm:text-2xl font-bold font-mono text-[var(--accent-bright)]">{hasEta ? String(secs).padStart(2, '0') : '--'}</div>
              <div className="text-[11px] uppercase text-[var(--text-muted)]">Secs</div>
            </div>
          </div>
        </div>

        {/* Progress bar */}
        <div className="mt-6">
          <div className="flex justify-between text-xs text-[var(--text-muted)] mb-2">
            <span>Height: #{data?.current_height?.toLocaleString() ?? '--'}</span>
            <span>Progress: <strong className="text-[var(--text-primary)]">{data?.progress_pct != null ? `${data.progress_pct.toFixed(2)}%` : '--'}</strong></span>
            <span>Remaining: #{data?.blocks_remaining?.toLocaleString() ?? '--'} blocks</span>
          </div>
          <div className="w-full bg-[var(--bg-elevated)] h-3 rounded-full overflow-hidden p-0.5 border border-[var(--border-subtle)]">
            <div
              className="bg-gradient-to-r from-[var(--accent)] to-[var(--accent-bright)] h-full rounded-full transition-all duration-500"
              style={{ width: `${Math.min(100, Math.max(0, data?.progress_pct || 0))}%` }}
            />
          </div>
        </div>
      </div>

      {/* KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[var(--bg-card)] border border-[var(--border-subtle)] rounded-xl p-4">
          <div className="text-xs text-[var(--text-muted)] flex items-center justify-between">
            <span>Live BTC Price</span>
            <TrendingUp className="w-4 h-4 text-[var(--accent)]" />
          </div>
          <div className="text-2xl font-bold font-mono text-[var(--text-primary)] mt-2 tabular-nums">
            {data?.btc_price_usd != null ? `$${data.btc_price_usd.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '--'}
          </div>
          <div className="text-[11px] text-[var(--text-muted)] mt-1">{data?.btc_price_usd != null ? 'Live spot price' : 'Price unavailable'}</div>
        </div>

        <div className="bg-[var(--bg-card)] border border-[var(--border-subtle)] rounded-xl p-4">
          <div className="text-xs text-[var(--text-muted)] flex items-center justify-between">
            <span>Reward Transition</span>
            <Award className="w-4 h-4 text-[var(--accent)]" />
          </div>
          <div className="text-xl font-bold font-mono text-[var(--text-primary)] mt-2">
            {data?.current_reward_btc ?? '--'} → {data?.next_reward_btc ?? '--'} <span className="text-xs font-normal text-[var(--text-muted)]">BTC</span>
          </div>
          <div className="text-[11px] text-[var(--text-muted)] mt-1">Halving reward cut in half</div>
        </div>

        <div className="bg-[var(--bg-card)] border border-[var(--border-subtle)] rounded-xl p-4">
          <div className="text-xs text-[var(--text-muted)] flex items-center justify-between">
            <span>Avg Block Time</span>
            <Clock className="w-4 h-4 text-[var(--accent)]" />
          </div>
          <div className="text-2xl font-bold font-mono text-[var(--text-primary)] mt-2 tabular-nums">
            {data?.avg_block_time_s != null ? `${data.avg_block_time_s.toFixed(1)}s` : '--'}
          </div>
          <div className="text-[11px] text-[var(--text-muted)] mt-1">Target is 600.0s (10m)</div>
        </div>

        <div className="bg-[var(--bg-card)] border border-[var(--border-subtle)] rounded-xl p-4">
          <div className="text-xs text-[var(--text-muted)] flex items-center justify-between">
            <span>Blocks Remaining</span>
            <Layers className="w-4 h-4 text-[var(--accent)]" />
          </div>
          <div className="text-2xl font-bold font-mono text-[var(--text-primary)] mt-2 tabular-nums">
            {data?.blocks_remaining?.toLocaleString() ?? '--'}
          </div>
          <div className="text-[11px] text-[var(--text-muted)] mt-1">Out of 210,000 cycle blocks</div>
        </div>
      </div>

      {/* Interactive Chart Card */}
      <div className="bg-[var(--bg-card)] border border-[var(--border-subtle)] rounded-2xl p-6">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-6">
          <div>
            <h2 className="text-lg font-bold text-[var(--text-primary)]">Halving & Epoch Analytics</h2>
            <p className="text-xs text-[var(--text-muted)]">Historical and projected network parameters</p>
          </div>
          <div className="flex items-center bg-[var(--bg-elevated)] p-1 rounded-xl border border-[var(--border-subtle)]">
            {(['Blocks', 'Block Time', 'Predicted Date', 'Reward'] as const).map((tab) => (
              <button
                key={tab}
                onClick={() => setActiveTab(tab)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors ${
                  activeTab === tab
                    ? 'bg-[var(--accent)] text-[#09120d] shadow-sm'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>
        </div>

        <div className="h-[280px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            {activeTab === 'Block Time' ? (
              <LineChart data={data?.chart_series || []}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border-subtle)" />
                <XAxis dataKey="height" stroke="var(--text-muted)" fontSize={11} />
                <YAxis stroke="var(--text-muted)" fontSize={11} />
                <Tooltip
                  contentStyle={{ background: 'var(--bg-card)', borderColor: 'var(--border-subtle)', borderRadius: 8 }}
                  labelStyle={{ color: 'var(--text-primary)' }}
                />
                <Line type="monotone" dataKey="block_time_min" stroke="var(--accent-bright)" strokeWidth={2} dot={false} />
              </LineChart>
            ) : activeTab === 'Reward' ? (
              <BarChart data={data?.chart_series || []}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border-subtle)" />
                <XAxis dataKey="height" stroke="var(--text-muted)" fontSize={11} />
                <YAxis stroke="var(--text-muted)" fontSize={11} />
                <Tooltip
                  contentStyle={{ background: 'var(--bg-card)', borderColor: 'var(--border-subtle)', borderRadius: 8 }}
                  labelStyle={{ color: 'var(--text-primary)' }}
                />
                <Bar dataKey="reward_btc" fill="var(--accent)" radius={[4, 4, 0, 0]} />
              </BarChart>
            ) : (
              <AreaChart data={data?.chart_series || []}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border-subtle)" />
                <XAxis dataKey="height" stroke="var(--text-muted)" fontSize={11} />
                <YAxis stroke="var(--text-muted)" fontSize={11} />
                <Tooltip
                  contentStyle={{ background: 'var(--bg-card)', borderColor: 'var(--border-subtle)', borderRadius: 8 }}
                  labelStyle={{ color: 'var(--text-primary)' }}
                />
                <Area
                  isAnimationActive={false}
                  type="monotone"
                  dataKey={activeTab === 'Predicted Date' ? 'predicted_days' : 'tx_count'}
                  stroke="var(--accent)"
                  fill="var(--accent-pill)"
                  strokeWidth={2}
                />
              </AreaChart>
            )}
          </ResponsiveContainer>
        </div>
      </div>

      {/* Latest Blocks Table */}
      <div className="bg-[var(--bg-card)] border border-[var(--border-subtle)] rounded-2xl p-6">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-bold text-[var(--text-primary)] flex items-center gap-2">
            <Hash className="w-5 h-5 text-[var(--accent)]" /> Latest Blocks Mined
          </h2>
          <span className="text-xs text-[var(--text-muted)]">Live mempool & chain sync</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] text-[11px] font-semibold text-[var(--text-muted)] uppercase tracking-wider">
                <th className="py-3 px-4">Height</th>
                <th className="py-3 px-4">Hash</th>
                <th className="py-3 px-4">Txs</th>
                <th className="py-3 px-4">Size</th>
                <th className="py-3 px-4">Reward</th>
                <th className="py-3 px-4">Block Time</th>
                <th className="py-3 px-4 text-right">Age</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)] text-sm font-mono">
              {data?.blocks?.map((block: BtcBlock) => {
                const mins = Math.floor(block.block_time_s / 60)
                const secs = block.block_time_s % 60
                const sizeMb = (block.size_bytes / (1024 * 1024)).toFixed(2)
                // Render-pure clock: last fetch time plus the ticking second counter.
                const ageMin = Math.max(0, Math.floor((fetchedAt + elapsed * 1000 - new Date(block.mined_at).getTime()) / 60000))
                const ageText = ageMin < 1 ? 'Just now' : ageMin < 60 ? `${ageMin}m ago` : `${Math.floor(ageMin / 60)}h ago`

                return (
                  <tr key={block.hash} className="hover:bg-[var(--bg-elevated)] transition-colors">
                    <td className="py-3 px-4 font-bold text-[var(--text-primary)]">#{block.height.toLocaleString()}</td>
                    <td className="py-3 px-4 text-[var(--text-muted)] truncate max-w-[140px]" title={block.hash}>
                      {block.hash.slice(0, 10)}...{block.hash.slice(-8)}
                    </td>
                    <td className="py-3 px-4 text-[var(--text-primary)]">{block.tx_count.toLocaleString()}</td>
                    <td className="py-3 px-4 text-[var(--text-muted)]">{sizeMb} MB</td>
                    <td className="py-3 px-4 text-[var(--accent)] font-semibold">{block.reward_btc} BTC</td>
                    <td className="py-3 px-4 text-[var(--text-muted)]">{mins}m {secs}s</td>
                    <td className="py-3 px-4 text-right text-[var(--text-muted)]">{ageText}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
