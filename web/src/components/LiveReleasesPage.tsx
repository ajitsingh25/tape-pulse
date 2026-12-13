import { useState, useEffect } from 'react'
import {
  Radio,
  Lock,
  ArrowUpRight,
  ArrowDownRight,
  Minus,
  Clock,
  Globe,
  HelpCircle,
  ChevronDown,
  ChevronUp,
  TrendingUp,
  Activity,
  Volume2,
  VolumeX
} from 'lucide-react'
import { api } from '../api'
import { notifyBrowser, playAlertChime } from '../lib/alertsAudio'
import type { LiveRelease } from '../types'

interface LiveReleasesPageProps {
  isPro: boolean
  onOpenPro: () => void
}

const FAQS = [
  {
    q: 'How fast are live macro releases delivered?',
    a: 'Pro subscribers receive real-time updates within milliseconds of official publication via automated data feeds. Free tier accounts experience the standard 5-minute wire delay.'
  },
  {
    q: 'What sources are tracked for live releases?',
    a: 'We monitor primary government agencies, central banks (Fed, ECB, BOE, BOJ), and official statistical bureaus (BLS, BEA, Eurostat) directly.'
  },
  {
    q: 'How is Delta calculated?',
    a: 'Delta represents the numerical and percentage difference between the Actual reported figure and the consensus Forecast.'
  },
  {
    q: 'Can I set up audio alerts for high-impact releases?',
    a: 'Yes! Pro members can enable custom audio chimes and push notifications for high-impact NFP, CPI, and FOMC rate decisions.'
  }
]

/** Parse "90K", "3.00%", "7.44M" into a number; null when not numeric. */
function parseNumeric(value: string): number | null {
  if (!value) return null
  const match = value.replace(/,/g, '').match(/-?\d+(?:\.\d+)?/)
  if (!match) return null
  const n = parseFloat(match[0])
  if (!Number.isFinite(n)) return null
  const unit = value.toUpperCase()
  if (unit.includes('B')) return n * 1e9
  if (unit.includes('M')) return n * 1e6
  if (unit.includes('K')) return n * 1e3
  return n
}

/** Actual vs forecast: "+0.30pp (+12.5%)"; null when either side isn't numeric. */
function formatSurprise(actual: string, forecast: string): string | null {
  const a = parseNumeric(actual)
  const f = parseNumeric(forecast)
  if (a === null || f === null) return null
  const diff = a - f
  if (Math.abs(diff) < 1e-9) return 'in line'
  const unit = /%/.test(forecast) ? 'pp' : /K/i.test(forecast) ? 'K' : /M/i.test(forecast) ? 'M' : /B/i.test(forecast) ? 'B' : ''
  const scaled = unit === 'K' ? diff / 1e3 : unit === 'M' ? diff / 1e6 : unit === 'B' ? diff / 1e9 : diff
  const pct = f !== 0 ? ` (${diff > 0 ? '+' : ''}${((diff / Math.abs(f)) * 100).toFixed(1)}%)` : ''
  return `${scaled > 0 ? '+' : ''}${scaled.toFixed(2)}${unit}${pct}`
}

function formatReleaseTime(iso: string): string {
  const dt = new Date(iso)
  if (Number.isNaN(dt.getTime())) return iso
  return dt.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
}

function formatCountdown(iso: string): string {
  const diffMs = new Date(iso).getTime() - Date.now()
  if (Number.isNaN(diffMs) || diffMs <= 0) return 'Imminent'
  const mins = Math.floor(diffMs / 60000)
  const days = Math.floor(mins / 1440)
  const hrs = Math.floor((mins % 1440) / 60)
  const remMins = mins % 60
  if (days > 0) return `In ${days}d ${hrs}h`
  if (hrs > 0) return `In ${hrs}h ${remMins}m`
  return `In ${remMins}m`
}

export function LiveReleasesPage({ isPro, onOpenPro }: LiveReleasesPageProps) {
  const [releases, setReleases] = useState<LiveRelease[]>([])
  const [statusFilter, setStatusFilter] = useState<'all' | 'released' | 'upcoming'>('all')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [openFaq, setOpenFaq] = useState<number | null>(0)
  const [chimeEnabled, setChimeEnabled] = useState(false)

  useEffect(() => {
    let cancelled = false
    let requestId = 0
    let seenReleasedIds: Set<string> | null = null

    const load = async () => {
      const id = ++requestId
      try {
        const res = await api.getReleases()
        if (cancelled || id !== requestId) return
        const items = res.items || []
        const currentReleased = new Set(items.filter((r) => r.status === 'released').map((r) => r.id))
        if (seenReleasedIds && chimeEnabled) {
          const newlyReleased = items.filter((r) => r.status === 'released' && !seenReleasedIds!.has(r.id))
          if (newlyReleased.length > 0) {
            playAlertChime('release')
            const top = newlyReleased[0]
            notifyBrowser(`Macro Print: ${top.indicator}`, `Actual: ${top.actual || '—'} · Est: ${top.forecast || '—'}`)
          }
        }
        seenReleasedIds = currentReleased
        setReleases(items)
        setError(null)
      } catch (err: any) {
        if (cancelled || id !== requestId) return
        setError(err.message || 'Failed to fetch live releases')
      } finally {
        if (!cancelled && id === requestId) setLoading(false)
      }
    }

    load()
    const interval = setInterval(load, 5000) // poll live updates
    return () => {
      cancelled = true
      clearInterval(interval)
    }
  }, [chimeEnabled])

  const nextUpcoming = [...releases]
    .filter((r) => r.status === 'upcoming')
    .sort((a, b) => new Date(a.release_at).getTime() - new Date(b.release_at).getTime())[0]

  const filteredReleases = statusFilter === 'all'
    ? releases
    : releases.filter((r) => r.status === statusFilter)

  const todayKey = new Date().toDateString()
  const todaysReleases = releases.filter((r) => new Date(r.release_at).toDateString() === todayKey)

  return (
    <div className="w-full min-w-0 p-4 md:p-6 max-w-7xl mx-auto space-y-6">
      {/* Top Bar / Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-xl" style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-subtle)' }}>
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl" style={{ backgroundColor: 'var(--accent-pill)', border: '1px solid var(--accent-border)' }}>
            <Radio className="w-5 h-5 animate-pulse" style={{ color: 'var(--accent)' }} />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight" style={{ color: 'var(--text-primary)' }}>
              Live Macro Releases
            </h1>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              Real-time economic data stream with instant consensus comparison.
            </p>
          </div>
        </div>

        {/* Delay Status, Audio Chime & Upgrade Button */}
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              const next = !chimeEnabled
              setChimeEnabled(next)
              if (next) {
                playAlertChime('release')
                if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'default') {
                  Notification.requestPermission().catch(() => {})
                }
              }
            }}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold cursor-pointer transition-colors"
            style={{
              backgroundColor: chimeEnabled ? 'var(--accent-pill)' : 'var(--bg-elevated)',
              color: chimeEnabled ? 'var(--accent-bright)' : 'var(--text-secondary)',
              border: chimeEnabled ? '1px solid var(--accent-border)' : '1px solid var(--border-subtle)',
            }}
          >
            {chimeEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
            <span>{chimeEnabled ? 'Print Chime On' : 'Print Chime'}</span>
          </button>
          {isPro ? (
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-semibold" style={{ backgroundColor: 'rgba(34, 197, 94, 0.15)', color: 'var(--accent)', border: '1px solid var(--accent-border)' }}>
              <span className="w-2 h-2 rounded-full bg-green-500 animate-ping" />
              LIVE FEED (0s DELAY)
            </div>
          ) : (
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-semibold" style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--amber)', border: '1px solid var(--border-strong)' }}>
              <Lock className="w-3.5 h-3.5" />
              <span>5 MIN DELAY</span>
              <button
                onClick={onOpenPro}
                className="ml-2 px-2.5 py-1 rounded-md text-xs font-bold text-black transition-opacity hover:opacity-90"
                style={{ backgroundColor: 'var(--accent-bright)' }}
              >
                Upgrade
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Summary Cards / Countdown Banner */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="p-4 rounded-xl space-y-2" style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-subtle)' }}>
          <div className="flex items-center justify-between text-xs" style={{ color: 'var(--text-muted)' }}>
            <span>Next High-Impact</span>
            <Clock className="w-3.5 h-3.5" />
          </div>
          <div className="text-lg font-bold" style={{ color: 'var(--text-primary)' }}>
            {nextUpcoming ? nextUpcoming.indicator : 'No upcoming releases'}
          </div>
          <div className="text-xs font-mono font-semibold" style={{ color: 'var(--accent)' }}>
            {nextUpcoming ? `${formatCountdown(nextUpcoming.release_at)} · ${nextUpcoming.country}` : 'All caught up'}
          </div>
        </div>

        <div className="p-4 rounded-xl space-y-2" style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-subtle)' }}>
          <div className="flex items-center justify-between text-xs" style={{ color: 'var(--text-muted)' }}>
            <span>Today's Tracked Releases</span>
            <Activity className="w-3.5 h-3.5" />
          </div>
          <div className="text-2xl font-bold font-mono" style={{ color: 'var(--text-primary)' }}>
            {todaysReleases.length}
          </div>
          <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
            {todaysReleases.filter(r => r.status === 'released').length} released, {todaysReleases.filter(r => r.status === 'upcoming').length} upcoming
          </div>
        </div>

        <div className="p-4 rounded-xl space-y-2" style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-subtle)' }}>
          <div className="flex items-center justify-between text-xs" style={{ color: 'var(--text-muted)' }}>
            <span>Update Cadence</span>
            <TrendingUp className="w-3.5 h-3.5" />
          </div>
          <div className="text-2xl font-bold font-mono" style={{ color: 'var(--accent)' }}>
            5s
          </div>
          <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
            {isPro ? 'Auto-refresh · real-time tier' : 'Auto-refresh · 5-min delayed tier'}
          </div>
        </div>
      </div>

      {/* Releases Table */}
      <div className="rounded-xl overflow-hidden" style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-subtle)' }}>
        <div className="p-4 border-b flex flex-wrap items-center justify-between gap-3" style={{ borderColor: 'var(--border-subtle)' }}>
          <div className="flex items-center gap-3">
            <h2 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
              Macro Releases Stream
            </h2>
            <div className="flex items-center rounded-full bg-[var(--bg-elevated)] p-0.5 text-xs">
              {(['all', 'released', 'upcoming'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setStatusFilter(tab)}
                  className={`rounded-full px-3 py-1 font-semibold capitalize cursor-pointer ${
                    statusFilter === tab
                      ? 'bg-[var(--accent)] text-black'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {tab}
                </button>
              ))}
            </div>
          </div>
          <span className="text-xs font-mono" style={{ color: 'var(--text-muted)' }}>
            Auto-refreshing every 5s
          </span>
        </div>

        {loading ? (
          <div className="p-12 text-center text-sm" style={{ color: 'var(--text-muted)' }}>
            Loading live release data...
          </div>
        ) : error ? (
          <div className="p-6 text-center text-sm" style={{ color: 'var(--danger)' }}>
            {error}
          </div>
        ) : releases.length === 0 ? (
          <div className="p-12 text-center text-sm" style={{ color: 'var(--text-muted)' }}>
            No live releases available right now.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs tabular-nums">
              <thead>
                <tr style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-muted)', borderBottom: '1px solid var(--border-subtle)' }}>
                  <th className="p-3 font-semibold">Time</th>
                  <th className="p-3 font-semibold">Country</th>
                  <th className="p-3 font-semibold">Indicator</th>
                  <th className="p-3 font-semibold text-right">Actual</th>
                  <th className="p-3 font-semibold text-right">Forecast</th>
                  <th className="p-3 font-semibold text-right">Previous</th>
                  <th className="p-3 font-semibold text-right">Delta</th>
                  <th className="p-3 font-semibold text-center">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                {filteredReleases.length === 0 && (
                  <tr>
                    <td colSpan={8} className="p-10 text-center text-sm" style={{ color: 'var(--text-muted)' }}>
                      No {statusFilter === 'all' ? '' : `${statusFilter} `}releases right now.
                    </td>
                  </tr>
                )}
                {filteredReleases.map((item) => {
                  const isPositive = item.impact === 'positive'
                  const isNegative = item.impact === 'negative'
                  const surprise = formatSurprise(item.actual, item.forecast)
                  const tint =
                    surprise && surprise !== 'in line'
                      ? surprise.startsWith('+')
                        ? 'rgba(16, 185, 129, 0.06)'
                        : 'rgba(239, 68, 68, 0.06)'
                      : undefined
                  return (
                    <tr
                      key={item.id}
                      style={tint ? { backgroundColor: tint } : undefined}
                      className="transition-colors hover:bg-[var(--bg-hover)]"
                    >
                      <td className="p-3 font-mono whitespace-nowrap" style={{ color: 'var(--text-secondary)' }}>
                        {formatReleaseTime(item.release_at)}
                      </td>
                      <td className="p-3 font-medium flex items-center gap-1.5" style={{ color: 'var(--text-primary)' }}>
                        <Globe className="w-3.5 h-3.5" style={{ color: 'var(--text-muted)' }} />
                        {item.country}
                      </td>
                      <td className="p-3 font-semibold" style={{ color: 'var(--text-primary)' }}>
                        {item.indicator}
                      </td>
                      <td className="p-3 font-mono font-bold text-right" style={{ color: item.actual ? 'var(--text-primary)' : 'var(--text-muted)' }}>
                        {item.actual || '—'}
                      </td>
                      <td className="p-3 font-mono text-right" style={{ color: 'var(--text-secondary)' }}>
                        {item.forecast || '—'}
                      </td>
                      <td className="p-3 font-mono text-right" style={{ color: 'var(--text-muted)' }}>
                        {item.previous || '—'}
                      </td>
                      <td className="p-3 font-mono text-right font-semibold">
                        {item.delta_text ? (
                          <span
                            className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded"
                            style={{
                              backgroundColor: isPositive ? 'rgba(34, 197, 94, 0.15)' : isNegative ? 'rgba(239, 68, 68, 0.15)' : 'var(--bg-elevated)',
                              color: isPositive ? 'var(--accent)' : isNegative ? 'var(--danger)' : 'var(--text-muted)',
                            }}
                          >
                            {isPositive && <ArrowUpRight className="w-3 h-3" />}
                            {isNegative && <ArrowDownRight className="w-3 h-3" />}
                            {!isPositive && !isNegative && <Minus className="w-3 h-3" />}
                            {item.delta_text}
                          </span>
                        ) : (
                          <span style={{ color: 'var(--text-muted)' }}>—</span>
                        )}
                        {surprise && (
                          <div
                            className="mt-1 font-mono text-[11px]"
                            style={{ color: surprise.startsWith('+') ? 'var(--up)' : surprise.startsWith('-') ? 'var(--danger)' : 'var(--text-muted)' }}
                          >
                            vs FCST {surprise}
                          </div>
                        )}
                      </td>
                      <td className="p-3 text-center">
                        <span
                          className={`inline-block px-2.5 py-0.5 rounded-full text-[11px] font-semibold uppercase tracking-wider ${
                            item.status === 'released' ? 'animate-none' : 'animate-pulse'
                          }`}
                          style={{
                            backgroundColor: item.status === 'released' ? 'rgba(34, 197, 94, 0.15)' : 'rgba(245, 158, 11, 0.15)',
                            color: item.status === 'released' ? 'var(--accent)' : 'var(--amber)',
                            border: `1px solid ${item.status === 'released' ? 'var(--accent-border)' : 'rgba(245, 158, 11, 0.3)'}`,
                          }}
                        >
                          {item.status}
                        </span>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Frequently Asked Questions Accordion */}
      <div className="p-6 rounded-xl space-y-4" style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-subtle)' }}>
        <div className="flex items-center gap-2">
          <HelpCircle className="w-5 h-5" style={{ color: 'var(--accent)' }} />
          <h2 className="text-base font-bold" style={{ color: 'var(--text-primary)' }}>
            Frequently Asked Questions
          </h2>
        </div>

        <div className="space-y-2">
          {FAQS.map((faq, idx) => {
            const isOpen = openFaq === idx
            return (
              <div
                key={idx}
                className="rounded-lg overflow-hidden transition-colors"
                style={{ backgroundColor: 'var(--bg-elevated)', border: '1px solid var(--border-subtle)' }}
              >
                <button
                  onClick={() => setOpenFaq(isOpen ? null : idx)}
                  className="w-full p-4 text-left flex items-center justify-between gap-4 font-semibold text-sm transition-colors"
                  style={{ color: 'var(--text-primary)' }}
                  aria-expanded={isOpen}
                  aria-controls={`faq-panel-${idx}`}
                >
                  <span>{faq.q}</span>
                  {isOpen ? <ChevronUp className="w-4 h-4 shrink-0" style={{ color: 'var(--accent)' }} /> : <ChevronDown className="w-4 h-4 shrink-0" style={{ color: 'var(--text-muted)' }} />}
                </button>
                {isOpen && (
                  <div id={`faq-panel-${idx}`} className="px-4 pb-4 text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                    {faq.a}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
