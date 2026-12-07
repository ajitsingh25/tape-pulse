import { useEffect, useRef, useState } from 'react'
import { ExternalLink, MessageSquare, Search, Sparkles, TrendingUp, X } from 'lucide-react'
import { api, formatCompactUsd } from '../api'
import type { Pulse30dResponse } from '../types'
import { ModalDialog } from './ModalDialog'

interface Pulse30dModalProps {
  open: boolean
  initialQuery?: string
  onClose: () => void
}

const QUICK_TOPICS = ['Fed rates', 'Nvidia', 'Bitcoin', 'Oil', 'AI']
const DAY_PRESETS = [
  { days: 1, label: '24h' },
  { days: 7, label: '7d' },
  { days: 14, label: '14d' },
  { days: 30, label: '30d' },
]

export function Pulse30dModal({ open, initialQuery = 'Bitcoin', onClose }: Pulse30dModalProps) {
  const [query, setQuery] = useState(initialQuery)
  const [days, setDays] = useState<number>(7)
  const [data, setData] = useState<Pulse30dResponse | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const requestIdRef = useRef(0)

  const runSearch = (q: string, d: number = days) => {
    const clean = q.trim()
    if (!clean) return
    const safeDays = Math.max(1, Math.min(90, d || 7))
    const requestId = ++requestIdRef.current
    setLoading(true)
    setError(null)
    api
      .getPulse30d(clean, safeDays)
      .then((res) => {
        if (requestId === requestIdRef.current) setData(res)
      })
      .catch((e: Error) => {
        if (requestId === requestIdRef.current) setError(e.message || 'Failed to load topic pulse')
      })
      .finally(() => {
        if (requestId === requestIdRef.current) setLoading(false)
      })
  }

  useEffect(() => {
    if (open) {
      const q = initialQuery || 'Bitcoin'
      setQuery(q)
      runSearch(q, days)
    }
  }, [open, initialQuery])

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      labelledBy="pulse-30d-title"
      className="w-full max-w-3xl max-h-[86vh] overflow-hidden"
    >
      <div className="flex max-h-[86vh] flex-col">
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <TrendingUp className="h-4 w-4 text-[var(--accent-bright)]" />
            <h2 id="pulse-30d-title" className="text-sm font-bold text-[var(--text-primary)]">
              Topic Pulse · {days}d (News · Hacker News · Polymarket · Dev.to)
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close 30-day pulse"
            className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="border-b border-[var(--border-subtle)] px-5 py-3 space-y-2.5">
          <form
            onSubmit={(e) => {
              e.preventDefault()
              runSearch(query)
            }}
            className="flex items-center gap-2"
          >
            <div className="flex flex-1 items-center gap-2 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3.5 py-1.5">
              <Search className="h-4 w-4 text-[var(--text-muted)]" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Research any topic…"
                className="min-w-0 flex-1 bg-transparent text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="rounded-full bg-[var(--text-primary)] px-4 py-1.5 text-xs font-semibold text-[var(--bg-app)] hover:opacity-90 disabled:opacity-50 cursor-pointer"
            >
              {loading ? 'Searching…' : `Search ${days}d`}
            </button>
          </form>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {QUICK_TOPICS.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => {
                    setQuery(t)
                    runSearch(t, days)
                  }}
                  className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium cursor-pointer ${
                    query.toLowerCase() === t.toLowerCase()
                      ? 'border-[var(--accent-border)] bg-[var(--accent-pill)] text-[var(--accent-bright)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5">
              <div className="flex items-center rounded-full bg-[var(--bg-elevated)] p-0.5 text-[11px]">
                {DAY_PRESETS.map((p) => (
                  <button
                    key={p.days}
                    type="button"
                    onClick={() => {
                      setDays(p.days)
                      runSearch(query, p.days)
                    }}
                    className={`rounded-full px-2.5 py-0.5 font-semibold cursor-pointer ${
                      days === p.days
                        ? 'bg-[var(--bg-hover)] text-[var(--text-primary)]'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              <label className="flex items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] text-[var(--text-muted)]">
                <input
                  type="number"
                  min={1}
                  max={90}
                  value={days}
                  aria-label="Custom days lookback"
                  onChange={(e) => {
                    const next = Math.max(1, Math.min(90, Number(e.target.value) || 7))
                    setDays(next)
                  }}
                  onBlur={() => runSearch(query, days)}
                  className="w-9 bg-transparent text-center font-mono-num font-semibold text-[var(--text-primary)] focus:outline-none"
                />
                <span>d</span>
              </label>
            </div>
          </div>
        </div>

        <div className="overflow-y-auto p-5 space-y-5">
          {loading ? (
            <div className="space-y-3 py-6">
              <div className="h-4 w-3/4 animate-pulse rounded bg-[var(--bg-elevated)]" />
              <div className="h-20 w-full animate-pulse rounded bg-[var(--bg-elevated)]" />
            </div>
          ) : error ? (
            <div className="rounded-xl border border-[var(--danger)]/30 bg-[var(--danger)]/10 p-4 text-xs text-[var(--danger)]">
              {error}
            </div>
          ) : data ? (
            <>
              {(data.synthesis || data.trends.length > 0) && (
                <div className="rounded-xl border border-[var(--accent-border)]/60 bg-[var(--bg-elevated)]/50 p-4 space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[var(--accent-bright)]">
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>AI {data.days}-Day Synthesis</span>
                  </div>
                  {data.synthesis && <p className="text-sm text-[var(--text-primary)] leading-relaxed">{data.synthesis}</p>}
                  {data.trends.length > 0 && (
                    <ul className="list-disc pl-4 space-y-1 text-xs text-[var(--text-secondary)]">
                      {data.trends.map((tr, i) => (
                        <li key={i}>{tr}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {data.polymarket.length > 0 && (
                <div>
                  <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                    Polymarket Odds ({data.polymarket.length})
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {data.polymarket.map((m, i) => (
                      <a
                        key={i}
                        href={m.url}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40 p-3 hover:border-[var(--accent-border)]"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-[var(--text-primary)] line-clamp-2">{m.title}</div>
                          <div className="mt-1 text-[10px] font-mono-num text-[var(--text-muted)]">
                            24h Vol {formatCompactUsd(m.volume_24h)}
                          </div>
                        </div>
                        <span className="shrink-0 rounded-full bg-[var(--accent-pill)] px-2.5 py-1 text-xs font-bold font-mono-num text-[var(--accent-bright)]">
                          {m.yes_pct}%
                        </span>
                      </a>
                    ))}
                  </div>
                </div>
              )}

              {data.hackernews.length > 0 && (
                <div>
                  <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                    Hacker News · Last {data.days} Days ({data.hackernews.length})
                  </h3>
                  <div className="divide-y divide-[var(--border-subtle)] rounded-xl border border-[var(--border-subtle)]">
                    {data.hackernews.map((h, i) => (
                      <a
                        key={i}
                        href={h.url}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs hover:bg-[var(--bg-hover)]"
                      >
                        <span className="font-medium text-[var(--text-primary)]">{h.title}</span>
                        <span className="shrink-0 flex items-center gap-2 font-mono-num text-[11px] text-[var(--text-muted)]">
                          <span>▲ {h.points}</span>
                          <span className="inline-flex items-center gap-0.5"><MessageSquare className="h-3 w-3" />{h.num_comments}</span>
                          <ExternalLink className="h-3 w-3" />
                        </span>
                      </a>
                    ))}
                  </div>
                </div>
              )}

              {data.news.length > 0 && (
                <div>
                  <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                    TapePulse Wire Archive ({data.news.length})
                  </h3>
                  <div className="divide-y divide-[var(--border-subtle)] rounded-xl border border-[var(--border-subtle)]">
                    {data.news.map((n) => (
                      <a
                        key={n.id}
                        href={n.source_url}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs hover:bg-[var(--bg-hover)]"
                      >
                        <div className="min-w-0">
                          <span className="mr-2 font-bold text-[var(--accent-bright)]">{n.source_name}</span>
                          <span className="text-[var(--text-primary)]">{n.title}</span>
                        </div>
                        <ExternalLink className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                      </a>
                    ))}
                  </div>
                </div>
              )}

              {data.lemmy && data.lemmy.length > 0 && (
                <div>
                  <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                    Lemmy Community Discussions ({data.lemmy.length})
                  </h3>
                  <div className="divide-y divide-[var(--border-subtle)] rounded-xl border border-[var(--border-subtle)]">
                    {data.lemmy.map((l, i) => (
                      <a
                        key={i}
                        href={l.url}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs hover:bg-[var(--bg-hover)]"
                      >
                        <div className="min-w-0">
                          <span className="mr-2 rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--accent-bright)]">
                            !{l.community}
                          </span>
                          <span className="font-medium text-[var(--text-primary)]">{l.title}</span>
                        </div>
                        <span className="shrink-0 flex items-center gap-2 font-mono-num text-[11px] text-[var(--text-muted)]">
                          <span>▲ {l.score}</span>
                          <span className="inline-flex items-center gap-0.5"><MessageSquare className="h-3 w-3" />{l.comments}</span>
                          <ExternalLink className="h-3 w-3" />
                        </span>
                      </a>
                    ))}
                  </div>
                </div>
              )}

              {data.devto.length > 0 && (
                <div>
                  <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                    Dev.to Engineering ({data.devto.length})
                  </h3>
                  <div className="divide-y divide-[var(--border-subtle)] rounded-xl border border-[var(--border-subtle)]">
                    {data.devto.map((d, i) => (
                      <a
                        key={i}
                        href={d.url}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center justify-between gap-3 px-3.5 py-2 text-xs hover:bg-[var(--bg-hover)]"
                      >
                        <span className="text-[var(--text-primary)]">{d.title}</span>
                        <span className="shrink-0 font-mono-num text-[11px] text-[var(--text-muted)]">♥ {d.reactions}</span>
                      </a>
                    ))}
                  </div>
                </div>
              )}
            </>
          ) : null}
        </div>
      </div>
    </ModalDialog>
  )
}
