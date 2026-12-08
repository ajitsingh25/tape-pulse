import { useEffect, useState } from 'react'
import { Check, ExternalLink, Plus, Search, X } from 'lucide-react'
import { API_BASE, api } from '../api'
import type { CatalogResponse, CustomFeed } from '../types'
import { ModalDialog } from './ModalDialog'

interface SourceCatalogModalProps {
  open: boolean
  existingFeeds: CustomFeed[]
  onSelectQuery: (query: string) => void
  onClose: () => void
  onNotify: (msg: string) => void
}

export function SourceCatalogModal({
  open,
  existingFeeds,
  onSelectQuery,
  onClose,
  onNotify,
}: SourceCatalogModalProps) {
  const [topic, setTopic] = useState('all')
  const [q, setQ] = useState('')
  const [data, setData] = useState<CatalogResponse | null>(null)
  const [loading, setLoading] = useState(false)
  const [followedNames, setFollowedNames] = useState<Set<string>>(new Set())

  useEffect(() => {
    if (!open) return
    let cancelled = false
    setLoading(true)
    const timer = window.setTimeout(() => {
      api
        .getCatalog(topic, q)
        .then((res) => {
          if (!cancelled) setData(res)
        })
        .catch(() => {})
        .finally(() => {
          if (!cancelled) setLoading(false)
        })
    }, 120)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [open, topic, q])

  const existingSet = new Set([...existingFeeds.map((f) => f.name.toLowerCase()), ...followedNames])

  const handleFollow = async (name: string) => {
    try {
      await api.createFeed({ name, query: name, categories: [], min_importance: 50 })
      setFollowedNames((prev) => new Set(prev).add(name.toLowerCase()))
      onNotify(`Added ${name} to your feeds`)
    } catch {
      onSelectQuery(name)
      onClose()
    }
  }

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      labelledBy="source-catalog-title"
      className="w-full max-w-3xl max-h-[86vh] overflow-hidden"
    >
      <div className="flex max-h-[86vh] flex-col">
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-3.5">
          <div>
            <h2 id="source-catalog-title" className="text-sm font-bold text-[var(--text-primary)]">
              Global Source &amp; Topic Directory (28 Topics · 785 Sources)
            </h2>
            <p className="text-[11px] text-[var(--text-muted)]">
              Browse all Folio topics &amp; RSS publishers; follow or filter the wire instantly.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <a
              href={`${API_BASE}/api/feeds/opml`}
              download="tapepulse-feeds.opml"
              className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1 text-[11px] font-semibold text-[var(--accent-bright)] hover:bg-[var(--bg-hover)]"
            >
              Export OPML
            </a>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close directory"
              className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="border-b border-[var(--border-subtle)] px-5 py-3 space-y-2.5">
          <div className="flex items-center gap-2 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3.5 py-1.5">
            <Search className="h-4 w-4 text-[var(--text-muted)]" />
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search 785 publishers (Bloomberg, Reuters, BBC, TechCrunch, NASA…)"
              className="min-w-0 flex-1 bg-transparent text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
            />
          </div>

          <div className="no-scrollbar flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5">
            <button
              type="button"
              onClick={() => setTopic('all')}
              className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold cursor-pointer ${
                topic === 'all'
                  ? 'bg-[var(--bg-hover)] text-[var(--text-primary)]'
                  : 'border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              All Topics (28)
            </button>
            {data?.topics.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTopic(t.id)}
                className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold cursor-pointer ${
                  topic === t.id
                    ? 'bg-[var(--bg-hover)] text-[var(--text-primary)]'
                    : 'border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {t.title}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-y-auto p-4">
          {loading && !data ? (
            <div className="p-6 text-center text-xs text-[var(--text-muted)]">Loading directory…</div>
          ) : (
            <>
              <div className="mb-2 text-[11px] text-[var(--text-muted)]">
                Showing {data?.items.length ?? 0} of {data?.total ?? 0} matching sources
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {data?.items.map((s) => {
                  const followed = existingSet.has(s.name.toLowerCase())
                  return (
                    <div
                      key={s.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40 px-3 py-2.5"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-xs font-semibold text-[var(--text-primary)]">{s.name}</span>
                          <span className="rounded bg-[var(--bg-card)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-muted)]">
                            {s.topic}
                          </span>
                        </div>
                        <a
                          href={s.url}
                          target="_blank"
                          rel="noreferrer"
                          className="mt-0.5 inline-flex items-center gap-1 truncate max-w-full text-[10px] text-[var(--text-muted)] hover:text-[var(--accent-bright)]"
                        >
                          <span className="truncate">{s.url.replace(/^https?:\/\//, '')}</span>
                          <ExternalLink className="h-2.5 w-2.5 shrink-0" />
                        </a>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          if (!followed) handleFollow(s.name)
                        }}
                        className={`shrink-0 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                          followed
                            ? 'bg-[var(--accent-pill)] text-[var(--accent-bright)]'
                            : 'border border-[var(--border-subtle)] bg-[var(--bg-card)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                        }`}
                      >
                        {followed ? <Check className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
                        <span>{followed ? 'Added' : 'Follow'}</span>
                      </button>
                    </div>
                  )
                })}
              </div>
            </>
          )}
        </div>
      </div>
    </ModalDialog>
  )
}
