import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import {
  BarChart3,
  Bell,
  Bookmark,
  Compass,
  Copy,
  Cpu,
  EyeOff,
  Flame,
  Globe,
  HelpCircle,
  LayoutGrid,
  LayoutList,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Sparkles,
  TrendingUp,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react'
import { api, formatAge, API_BASE } from '../api'
import {
  DEFAULT_WATCHLIST_SUGGESTIONS,
  loadWatchlistKeywords,
  matchesWatchlist,
  notifyBrowser,
  playAlertChime,
  saveWatchlistKeywords,
  speakHeadline,
} from '../lib/alertsAudio'
import { loadMutedSources, rankForYou, recordEngagement, saveMutedSources } from '../lib/forYou'
import { recordReadStory } from '../lib/readingHistory'
import { loadSaved, SAVED_CHANGED_EVENT, toggleSaved } from '../lib/savedAlerts'
import { AiFollowupBox } from './AiFollowupBox'
import { AdSlot } from './AdSlot'
import { AlertShareMenu } from './ShareMenu'
import { ImpactBadge, LeadStoryCard, MagazineCard, TickerChips } from './MagazineCard'
import { whyLine } from '../lib/storyCard'
import { ModalDialog } from './ModalDialog'
import { MoversModal } from './MoversPanel'
import { Pulse30dModal } from './Pulse30dModal'
import { ReadingPulseModal } from './ReadingPulseModal'
import { SourceCatalogModal } from './SourceCatalogModal'
import { GlobalRiskList, PolymarketList } from './WorldSignalsPane'
import type { AiBriefResponse, AlertItem, CalendarEvent, ConvictionResponse, CustomFeed, QuoteItem, User, UserSettings, WorldSignalsResponse } from '../types'

interface NewsTerminalPageProps {
  settings: UserSettings
  user: User | null
  isPro: boolean
  customFeeds: CustomFeed[]
  liveIncoming: AlertItem[]
  wsStatus: 'connecting' | 'connected' | 'offline'
  onSelectAlert: (id: string) => void
  onOpenPro: () => void
  onOpenAuth: (mode: 'login' | 'signup') => void
  onOpenQueryHelp: () => void
  onOpenNewFeed: () => void
  onOpenFullCalendar: () => void
  onOpenPlaybook: () => void
  onNotify: (msg: string) => void
  externalFilterQuery?: string
  onClearExternalFilter?: () => void
  onVisibleAlertIds?: (ids: string[]) => void
}

const DEFAULT_TABS = ['All', 'Finance', 'Crypto', 'Tech', 'Energy', 'Politics']
const agentBase = API_BASE || 'https://tapepulse-api.onrender.com'

/**
 * Break up long runs from one source without destroying recency: keep the
 * order unless a source would repeat more than `maxRun` times in a row.
 */
function diversifyBySource<T extends { source_name: string }>(items: T[], maxRun = 2): T[] {
  const out: T[] = []
  const rest = [...items]
  while (rest.length > 0) {
    const last = out[out.length - 1]
    let run = 0
    if (last) {
      for (let i = out.length - 1; i >= 0 && out[i].source_name === last.source_name; i--) run++
    }
    let idx = 0
    if (last && run >= maxRun) {
      const alt = rest.findIndex((x) => x.source_name !== last.source_name)
      if (alt > 0) idx = alt
    }
    out.push(rest.splice(idx, 1)[0])
  }
  return out
}

const COUNTRY_FLAGS: Record<string, string> = {
  'United States': '🇺🇸',
  'United Kingdom': '🇬🇧',
  China: '🇨🇳',
  Japan: '🇯🇵',
  India: '🇮🇳',
  Canada: '🇨🇦',
  Australia: '🇦🇺',
  Netherlands: '🇳🇱',
  Thailand: '🇹🇭',
  Pakistan: '🇵🇰',
  Kenya: '🇰🇪',
  Europe: '🇪🇺',
  'Middle East': '🌍',
  Africa: '🌍',
  'Asia-Pacific': '🌏',
  Global: '🌐',
}
const countryFlag = (c: string): string => COUNTRY_FLAGS[c] || '🌍'

const ROUTINE_RE =
  /\b(declares?|announces?)\b.{0,60}\b(dividend|distribution)\b|\bpreferred (stock )?dividend\b|\bwebinar\b|\bregister now\b|\bpodcast\b|\bopinion\b|\bop-ed\b|\bcommentary\b/i

/** Client-side mirror of the backend routine filter, used only for lead eligibility. */
function isRoutineStory(item: AlertItem): boolean {
  return ROUTINE_RE.test(`${item.title} ${item.summary || ''}`)
}

function leadRank(item: AlertItem): number {
  const ageH = Math.max(0, (Date.now() - new Date(item.published_at).getTime()) / 3_600_000)
  const recency = Math.pow(0.5, ageH / 12)
  const breaking = item.is_breaking ? 1.08 : 1
  return (item.importance_overall || 0) * recency * breaking
}

/** Lead = highest-ranked recent story, never a dividend/promo/opinion piece. */
function pickLeadStory(items: AlertItem[]): AlertItem | null {
  const candidates = items.slice(0, 30)
  const eligible = candidates.filter((a) => !isRoutineStory(a))
  const pool = eligible.length ? eligible : candidates
  return pool.reduce<AlertItem | null>((best, a) => (!best || leadRank(a) > leadRank(best) ? a : best), null)
}

const DESK_PRESETS: { label: string; query: string }[] = [
  { label: 'All Wire', query: '' },
  { label: 'Fed & Rates', query: 'Fed OR Powell OR FOMC OR Treasury OR rate' },
  { label: 'Bitcoin & Crypto', query: 'BTC OR Bitcoin OR ETH OR Crypto OR ETF' },
  { label: 'Macro & CPI', query: 'CPI OR Inflation OR Payrolls OR Jobs OR GDP' },
  { label: 'Tech & AI', query: 'AI OR Nvidia OR Chip OR SEC OR Tech' },
  { label: 'Geopolitics', query: 'Ukraine OR Gaza OR China OR Iran OR NATO OR Taiwan OR sanctions' },
  { label: 'Cyber & Infra', query: 'CISA OR cyber OR outage OR vulnerability OR hack' },
  { label: 'Energy & Shipping', query: 'oil OR OPEC OR LNG OR gas OR tanker OR maritime' },
]

const COUNTRY_OPTIONS = [
  'All',
  'United States',
  'Europe',
  'United Kingdom',
  'Netherlands',
  'Middle East',
  'China',
  'Japan',
  'India',
  'Australia',
  'Canada',
  'Asia-Pacific',
  'Africa',
  'Global',
]

function formatCalendarDayLabel(dateIso: string, todayIso: string): string {
  if (!todayIso) return dateIso
  if (dateIso === todayIso) return 'Today'
  const base = new Date(`${todayIso}T00:00:00Z`)
  const tomorrow = new Date(base.getTime() + 86400_000).toISOString().slice(0, 10)
  if (dateIso === tomorrow) return 'Tomorrow'
  const dt = new Date(`${dateIso}T00:00:00Z`)
  return dt.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })
}

export function NewsTerminalPage({
  settings,
  user,
  isPro,
  customFeeds,
  liveIncoming,
  wsStatus,
  onSelectAlert,
  onOpenPro,
  onOpenAuth,
  onOpenQueryHelp,
  onOpenNewFeed,
  onOpenFullCalendar,
  onOpenPlaybook,
  onNotify,
  externalFilterQuery,
  onClearExternalFilter,
  onVisibleAlertIds,
}: NewsTerminalPageProps) {
  const [activeTab, setActiveTab] = useState<string>('All')
  const [activeFeedId, setActiveFeedId] = useState<string | undefined>(undefined)
  const [country, setCountry] = useState<string>('All')
  const [query, setQuery] = useState('')
  const [scope] = useState<'all' | 'feed'>('all')
  const [minImportance, setMinImportance] = useState(50)
  const [sort, setSort] = useState<'latest' | 'top' | 'foryou'>('latest')
  const [blindspotOnly, setBlindspotOnly] = useState(false)
  const [mutedSources, setMutedSources] = useState<string[]>(() => loadMutedSources())
  const [timeWindow, setTimeWindow] = useState<'1h' | '4h' | '12h' | '24h' | '48h' | 'all'>('all')
  const [alerts, setAlerts] = useState<AlertItem[]>(() => {
    try {
      const raw = sessionStorage.getItem('tapepulse_alerts_cache')
      if (raw) {
        const parsed = JSON.parse(raw)
        if (Array.isArray(parsed?.items)) return parsed.items
      }
    } catch {
      // ignore
    }
    return []
  })
  const [total, setTotal] = useState(0)
  const [anonGated, setAnonGated] = useState(false)
  const [delayedMin, setDelayedMin] = useState(5)
  const [hiddenRtCount, setHiddenRtCount] = useState(0)
  const [loading, setLoading] = useState(() => alerts.length === 0)
  const [feedError, setFeedError] = useState<string | null>(null)
  const [reloadNonce, setReloadNonce] = useState(0)
  const silentRefreshRef = useRef(false)
  const emptyRetriesRef = useRef(0)
  const [limit, setLimit] = useState(20)
  const [nextCursor, setNextCursor] = useState<string | null>(null)
  const [loadingMore, setLoadingMore] = useState(false)
  const sentinelRef = useRef<HTMLDivElement | null>(null)
  const [viewMode, setViewMode] = useState<'wire' | 'magazine'>('wire')
  const [showMovers, setShowMovers] = useState(false)
  const [showReadingPulse, setShowReadingPulse] = useState(false)
  const [showThreshold, setShowThreshold] = useState(false)
  const [squawkEnabled, setSquawkEnabled] = useState(false)
  const spokenIdsRef = useRef<Set<string>>(new Set())
  const [savedAlerts, setSavedAlerts] = useState<AlertItem[]>(() => loadSaved())

  // Right docked Economic Calendar & WorldMonitor Signals (modal triggered from Polymarket / World Risk buttons)
  const [showCalDock, setShowCalDock] = useState(false)
  const [showPulse30d, setShowPulse30d] = useState(false)
  const [showCatalog, setShowCatalog] = useState(false)
  const [showWatchlistBar, setShowWatchlistBar] = useState(false)
  const [watchlistKeywords, setWatchlistKeywords] = useState<string[]>(() => loadWatchlistKeywords())
  const [watchlistInput, setWatchlistInput] = useState('')
  const [focusedIdx, setFocusedIdx] = useState(-1)
  // Collapsed by default: stories should be above the fold on first load.
  const [breakingOnly, setBreakingOnly] = useState(false)
  const [conviction, setConviction] = useState<ConvictionResponse | null>(null)
  const [quotes, setQuotes] = useState<Record<string, QuoteItem>>({})
  const [expandedSources, setExpandedSources] = useState<Set<string>>(() => new Set())
  const [showAiBrief, setShowAiBrief] = useState(false)
  const [aiBriefHours, setAiBriefHours] = useState<4 | 24 | 168>(24)
  const [aiBrief, setAiBrief] = useState<AiBriefResponse | null>(null)
  const [aiBriefLoading, setAiBriefLoading] = useState(false)
  const [dockTab, setDockTab] = useState<'calendar' | 'polymarket' | 'risk'>('polymarket')
  const [worldSignals, setWorldSignals] = useState<WorldSignalsResponse | null>(null)
  const [calImportance, setCalImportance] = useState(50)
  const [calQuery, setCalQuery] = useState('')
  const [calEvents, setCalEvents] = useState<CalendarEvent[]>([])
  const [calToday, setCalToday] = useState('')

  const searchInputRef = useRef<HTMLInputElement>(null)

  // ⌘K / Ctrl+K focuses the wire search, like Linear/Raycast.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        searchInputRef.current?.focus()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  useEffect(() => {
    if (externalFilterQuery) {
      setQuery(externalFilterQuery)
      setActiveTab('All')
      setActiveFeedId(undefined)
    }
  }, [externalFilterQuery])

  useEffect(() => {
    if (activeTab === 'Saved') {
      setAlerts(savedAlerts)
      setTotal(savedAlerts.length)
      setLoading(false)
      return
    }
    let cancelled = false
    const silent = silentRefreshRef.current
    silentRefreshRef.current = false
    if (alerts.length === 0) setLoading(true)
    setFeedError(null)
    // A filter change invalidates the previous page chain.
    if (!silent) setNextCursor(null)
    const runFetch = () => {
      api
        .getAlerts({
          category: activeFeedId ? 'All' : activeTab,
          country: country !== 'All' ? country : undefined,
          feed_id: activeFeedId,
          q: query.trim() || undefined,
          scope,
          min_importance: minImportance,
          sort: sort === 'top' ? 'top' : 'latest',
          window: sort === 'top' || query.trim() ? timeWindow : 'all',
          limit,
          offset: 0,
        })
        .then((res) => {
          if (cancelled) return
          if (silent) {
            // Background refresh: merge new stories on top, keep loaded pages.
            setAlerts((prev) => {
              const seen = new Set(prev.map((a) => a.id))
              return [...res.items.filter((a) => !seen.has(a.id)), ...prev]
            })
          } else {
            setAlerts(res.items)
            setNextCursor(res.next_cursor ?? null)
            emptyRetriesRef.current = 0
          }
          setTotal(res.total)
          setAnonGated(res.anon_gated)
          setDelayedMin(res.delayed_minutes)
          setHiddenRtCount(res.hidden_realtime_count)
          setLoading(false)
          if (activeTab === 'All' && !activeFeedId && country === 'All' && !query.trim() && minImportance === 50) {
            try {
              sessionStorage.setItem('tapepulse_alerts_cache', JSON.stringify({ items: res.items.slice(0, 20) }))
            } catch {
              // ignore quota errors
            }
          }
        })
        .catch((e) => {
          if (cancelled) return
          setFeedError(e instanceof Error ? e.message : 'Wire unavailable')
          setLoading(false)
        })
    }
    const timer = query.trim() ? window.setTimeout(runFetch, 120) : (runFetch(), undefined)

    return () => {
      cancelled = true
      if (timer !== undefined) window.clearTimeout(timer)
    }
  }, [activeTab, activeFeedId, country, query, scope, minImportance, sort, timeWindow, limit, isPro, user?.id, reloadNonce])

  // Auto-refresh the REST list so the wire never goes stale without a WebSocket.
  useEffect(() => {
    if (activeTab === 'Saved') return
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        silentRefreshRef.current = true
        setReloadNonce((n) => n + 1)
      }
    }, 30_000)
    return () => window.clearInterval(timer)
  }, [activeTab])

  // Right after a deploy the backend can briefly return an empty wire; retry a few times.
  useEffect(() => {
    if (loading || feedError || alerts.length > 0 || activeTab === 'Saved' || query.trim()) return
    if (emptyRetriesRef.current >= 6) return
    const timer = window.setTimeout(() => {
      emptyRetriesRef.current += 1
      setReloadNonce((n) => n + 1)
    }, 5000)
    return () => window.clearTimeout(timer)
  }, [loading, feedError, alerts.length, activeTab, query])

  // Keep the Saved view in sync as bookmarks change, without refetching the wire.
  useEffect(() => {
    if (activeTab !== 'Saved') return
    setAlerts(savedAlerts)
    setTotal(savedAlerts.length)
    setNextCursor(null)
    setLoading(false)
  }, [activeTab, savedAlerts])

  const loadMore = useCallback(async () => {
    if (loadingMore || !nextCursor) return
    setLoadingMore(true)
    try {
      const res = await api.getAlerts({
        category: activeFeedId ? 'All' : activeTab,
        country: country !== 'All' ? country : undefined,
        feed_id: activeFeedId,
        q: query.trim() || undefined,
        scope,
        min_importance: minImportance,
        sort: sort === 'top' ? 'top' : 'latest',
        window: sort === 'top' || query.trim() ? timeWindow : 'all',
        limit,
        offset: 0,
        cursor: nextCursor,
      })
      setAlerts((prev) => {
        const seen = new Set(prev.map((a) => a.id))
        return [...prev, ...res.items.filter((a) => !seen.has(a.id))]
      })
      setNextCursor(res.next_cursor ?? null)
    } catch {
      // Keep what we have; the sentinel offers a retry.
    } finally {
      setLoadingMore(false)
    }
  }, [loadingMore, nextCursor, activeFeedId, activeTab, country, query, scope, minImportance, sort, timeWindow, limit])

  // Infinite scroll: fetch the next cursor page when the sentinel nears the viewport.
  useEffect(() => {
    const el = sentinelRef.current
    if (!el || !nextCursor || activeTab === 'Saved') return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) loadMore()
      },
      { rootMargin: '600px 0px' },
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [loadMore, nextCursor, activeTab, viewMode])

  const prevTopAlertIdRef = useRef<string | null>(null)

  useEffect(() => {
    const candidate = liveIncoming[0] || alerts[0]
    if (!candidate) return
    if (!prevTopAlertIdRef.current && liveIncoming.length === 0) {
      prevTopAlertIdRef.current = candidate.id
      return
    }
    if (candidate.id === prevTopAlertIdRef.current && liveIncoming.length === 0) return
    prevTopAlertIdRef.current = candidate.id

    if (spokenIdsRef.current.has(candidate.id)) return
    const wlHits = matchesWatchlist(`${candidate.title} ${candidate.summary} ${candidate.tickers.join(' ')}`, watchlistKeywords)
    const isBreak = candidate.importance_overall >= 70
    if (wlHits.length > 0) {
      spokenIdsRef.current.add(candidate.id)
      playAlertChime('watchlist')
      notifyBrowser(`Watchlist Hit (${wlHits[0]}): ${candidate.source_name}`, candidate.title)
      if (squawkEnabled) {
        speakHeadline(`${wlHits[0]} alert from ${candidate.source_name}: ${candidate.title}`)
      }
      return
    }
    if (!squawkEnabled || !isBreak) return
    spokenIdsRef.current.add(candidate.id)
    playAlertChime('breaking')
    notifyBrowser(`Breaking: ${candidate.source_name}`, candidate.title)
    speakHeadline(`${candidate.source_name}: ${candidate.title}`)
  }, [liveIncoming, alerts, squawkEnabled, watchlistKeywords])

  useEffect(() => {
    if (!showCalDock) return
    let cancelled = false
    api
      .getCalendar({
        min_importance: calImportance,
        country: country !== 'All' ? country : undefined,
        q: calQuery.trim() || undefined,
      })
      .then((res) => {
        if (cancelled) return
        setCalEvents(res.items)
        setCalToday(res.today)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [showCalDock, calImportance, calQuery, country])

  useEffect(() => {
    let mounted = true
    const loadWorld = () => {
      api
        .getWorldSignals()
        .then((res) => {
          if (mounted) setWorldSignals(res)
        })
        .catch(() => {})
    }
    loadWorld()
    const timer = window.setInterval(loadWorld, 60_000)
    return () => {
      mounted = false
      window.clearInterval(timer)
    }
  }, [])

  useEffect(() => {
    if (!showAiBrief) return
    let mounted = true
    setAiBriefLoading(true)
    api
      .getAiBrief(activeTab === 'Saved' ? 'All' : activeTab, false, aiBriefHours)
      .then((res) => {
        if (mounted) setAiBrief(res)
      })
      .catch(() => {})
      .finally(() => {
        if (mounted) setAiBriefLoading(false)
      })
    return () => {
      mounted = false
    }
  }, [showAiBrief, activeTab, aiBriefHours])

  const tabsList = useMemo(() => {
    const base = settings.visible_tabs && settings.visible_tabs.length > 0 ? settings.visible_tabs : DEFAULT_TABS
    return base.includes('Saved') ? base : [...base, 'Saved']
  }, [settings.visible_tabs])

  const savedIds = useMemo(() => new Set(savedAlerts.map((a) => a.id)), [savedAlerts])

  const toggleSave = (e: MouseEvent, item: AlertItem) => {
    e.stopPropagation()
    const nowSaved = toggleSaved(item)
    if (nowSaved) recordEngagement(item, 2)
    onNotify(nowSaved ? 'Saved to reading list' : 'Removed from Saved')
  }

  // The alert modal can also bookmark; keep this view in sync.
  useEffect(() => {
    const reload = () => setSavedAlerts(loadSaved())
    window.addEventListener(SAVED_CHANGED_EVENT, reload)
    return () => window.removeEventListener(SAVED_CHANGED_EVENT, reload)
  }, [])

  const mergedAlerts = useMemo(() => {
    const mutedSet = new Set(mutedSources.map((s) => s.toLowerCase()))
    const base = (!isPro && liveIncoming.length === 0) ? alerts : (() => {
      const seen = new Set(alerts.map((a) => a.id))
      const matchingIncoming = liveIncoming.filter((item) => {
        if (seen.has(item.id)) return false
        if (!activeFeedId && activeTab !== 'All' && item.category !== activeTab) return false
        if (country !== 'All' && item.country.toLowerCase() !== country.toLowerCase()) return false
        if (item.importance_overall < minImportance) return false
        if (query.trim()) {
          const qLow = query.trim().toLowerCase()
          if (!item.title.toLowerCase().includes(qLow) && !item.source_name.toLowerCase().includes(qLow)) {
            return false
          }
        }
        return true
      })
      return [...matchingIncoming, ...alerts]
    })()
    const unmuted = mutedSet.size > 0 ? base.filter((a) => !mutedSet.has(a.source_name.toLowerCase())) : base
    const breakingFiltered = breakingOnly ? unmuted.filter((a) => a.is_breaking) : unmuted
    const scoped = blindspotOnly
      ? breakingFiltered.filter((a) => a.extra_sources_count === 0 && a.importance_overall >= 65)
      : breakingFiltered
    if (sort === 'top') return scoped
    if (sort === 'foryou') {
      // Curated mode: rank, then break up runs of one source.
      return diversifyBySource(rankForYou(scoped), 2)
    }
    // Latest is strictly newest-first (id as tiebreaker, same as the API).
    return [...scoped].sort((a, b) => {
      const diff = new Date(b.published_at).getTime() - new Date(a.published_at).getTime()
      return diff !== 0 ? diff : b.id.localeCompare(a.id)
    })
  }, [alerts, liveIncoming, isPro, activeTab, activeFeedId, country, minImportance, query, mutedSources, sort, blindspotOnly, breakingOnly])

  useEffect(() => {
    let mounted = true
    api
      .getConviction()
      .then((res) => {
        if (mounted) setConviction(res)
      })
      .catch(() => {})
    return () => {
      mounted = false
    }
  }, [])

  const countryCounts = useMemo(() => {
    const counts = new Map<string, number>()
    for (const a of mergedAlerts) {
      if (a.country && a.country !== 'Global') counts.set(a.country, (counts.get(a.country) || 0) + 1)
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8)
  }, [mergedAlerts])

  const leadStory = useMemo(() => pickLeadStory(mergedAlerts), [mergedAlerts])
  const gridAlerts = useMemo(
    () => mergedAlerts.filter((a) => a.id !== leadStory?.id),
    [mergedAlerts, leadStory],
  )

  // Cap per-source share in Latest without reordering: after SOURCE_CAP items
  // from one source, the rest collapse behind a "Show" marker at their position.
  // Chronology stays intact and every story is one click away.
  type WireSegment =
    | { kind: 'item'; item: AlertItem }
    | { kind: 'more'; source: string; items: AlertItem[] }
  const SOURCE_CAP = 3
  const wireSegments = useMemo<WireSegment[]>(() => {
    const out: WireSegment[] = []
    const seen = new Map<string, number>()
    let lastHidden: Extract<WireSegment, { kind: 'more' }> | null = null
    for (const item of mergedAlerts) {
      const count = seen.get(item.source_name) || 0
      seen.set(item.source_name, count + 1)
      if (sort === 'latest' && count >= SOURCE_CAP && !expandedSources.has(item.source_name)) {
        // One marker per contiguous hidden run keeps the original order intact
        // when the user expands it.
        if (!lastHidden || lastHidden.source !== item.source_name) {
          lastHidden = { kind: 'more', source: item.source_name, items: [] }
          out.push(lastHidden)
        }
        lastHidden.items.push(item)
        continue
      }
      lastHidden = null
      out.push({ kind: 'item', item })
    }
    return out
  }, [mergedAlerts, sort, expandedSources])

  // Segment renderer kept outside the list mapping so the AdSlot can be a
  // stable sibling: live prepends/auth resolution never remount the unit.
  const renderWireSegment = (seg: WireSegment) => {
                if (seg.kind === 'more') {
                  return (
                    <div
                      key={`more-${seg.source}`}
                      className="flex items-center justify-between gap-2 bg-[var(--bg-elevated)]/50 px-4 py-2 text-[11px] text-[var(--text-muted)]"
                    >
                      <span>
                        {seg.items.length} more from {seg.source}
                      </span>
                      <button
                        type="button"
                        onClick={() => setExpandedSources((prev) => new Set(prev).add(seg.source))}
                        className="rounded-full border border-[var(--border-strong)] px-2.5 py-0.5 font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                      >
                        Show
                      </button>
                    </div>
                  )
                }
                const item = seg.item
                const isHighlighted = isPro && item.importance_feed >= settings.highlight_threshold
                const isSaved = savedIds.has(item.id)
                const isFocused = mergedAlerts[focusedIdx]?.id === item.id
                const wlHits = matchesWatchlist(`${item.title} ${item.summary} ${item.tickers.join(' ')}`, watchlistKeywords)
                const why = whyLine(item)
                return (
                  <article
                    key={item.id}
                    onClick={() => onSelectAlert(item.id)}
                    className={`group flex items-start justify-between gap-3 px-4 transition-colors hover:bg-[var(--bg-hover)] cursor-pointer ${
                      settings.compact_view ? 'py-2' : 'py-3'
                    } ${isHighlighted ? 'border-l-2 border-l-[var(--accent-bright)] bg-[var(--accent-pill)]/35' : ''} ${
                      isFocused ? 'ring-1 ring-inset ring-[var(--accent-bright)] bg-[var(--bg-hover)]/60' : ''
                    }`}
                  >
                    <div className="flex w-10 shrink-0 flex-col items-end gap-1 pt-0.5">
                      <ImpactBadge score={item.importance_overall} />
                      <span className="font-mono-num text-[11px] tabular-nums text-[var(--text-muted)]">
                        {formatAge(item.published_at, settings.clock_times)}
                      </span>
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="mb-1 flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span className="font-bold tracking-wide text-[var(--accent-bright)]">
                          {item.source_name}
                        </span>
                        <span className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 font-medium text-[var(--text-muted)]">
                          {item.category}
                        </span>
                        {item.country && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              setCountry(item.country === 'European Union' ? 'Europe' : item.country)
                              setLimit(20)
                            }}
                            title={`Filter by ${item.country}`}
                            className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 font-medium text-[var(--text-secondary)] hover:text-[var(--accent-bright)] cursor-pointer"
                          >
                            {item.country}
                          </button>
                        )}
                        <TickerChips
                          item={item}
                          quotes={quotes}
                          onFilterTicker={(t) => {
                            setQuery(`filter.ticker:${t}`)
                            setLimit(20)
                          }}
                          max={3}
                        />
                        {settings.grouped_alerts && item.extra_sources_count > 0 && (
                          <span className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 font-semibold text-[var(--text-muted)]">
                            +{item.extra_sources_count}
                          </span>
                        )}
                        {item.is_breaking && (
                          <span className="inline-flex items-center gap-0.5 rounded bg-[var(--danger)]/15 px-1.5 py-0.5 font-bold text-[var(--danger)]">
                            <Sparkles className="h-2.5 w-2.5" /> BREAKING
                          </span>
                        )}
                        {wlHits.length > 0 && (
                          <span className="inline-flex items-center gap-0.5 rounded border border-[var(--accent-border)] bg-[var(--accent-pill)] px-1.5 py-0.5 font-bold text-[var(--accent-bright)]">
                            <Bell className="h-2.5 w-2.5" /> {wlHits[0]}
                          </span>
                        )}
                      </div>
                      <h2
                        className={`font-semibold leading-snug text-[var(--text-primary)] group-hover:text-[var(--accent-bright)] ${
                          settings.compact_view ? 'text-sm' : 'text-[15px]'
                        } ${settings.uppercase_headlines ? 'uppercase' : ''}`}
                      >
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            onSelectAlert(item.id)
                          }}
                          className="text-left cursor-pointer"
                        >
                          {item.title}
                        </button>
                      </h2>
                      {why && (
                        <p className="mt-0.5 line-clamp-2 text-[12px] leading-relaxed text-[var(--text-secondary)]">
                          <span className="mr-1 font-semibold text-[var(--text-muted)]">{why.label}:</span>
                          {why.text}
                        </p>
                      )}
                    </div>

                    <div className="mt-1 flex shrink-0 items-center gap-0.5">
                      <button
                        type="button"
                        onClick={(e) => toggleSave(e, item)}
                        aria-label={isSaved ? `Remove ${item.title} from saved` : `Save ${item.title}`}
                        className={`rounded-lg p-1.5 cursor-pointer ${
                          isSaved
                            ? 'text-[var(--accent-bright)] opacity-100'
                            : 'text-[var(--text-muted)] opacity-70 hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] group-hover:opacity-100'
                        }`}
                      >
                        <Bookmark className={`h-3.5 w-3.5 ${isSaved ? 'fill-current' : ''}`} />
                      </button>
                      {settings.show_share && (
                        <AlertShareMenu alertId={item.id} title={item.title} onNotify={onNotify} size="sm" />
                      )}
                    </div>
                  </article>
                )
  }

  // Live moves for the ticker chips that are actually visible (cached 60s server-side).
  const visibleTickers = useMemo(
    () => Array.from(new Set(mergedAlerts.slice(0, 40).flatMap((a) => a.tickers || []))).slice(0, 12),
    [mergedAlerts],
  )
  useEffect(() => {
    if (!visibleTickers.length) return
    let mounted = true
    const load = () => {
      api
        .getQuotes(visibleTickers)
        .then((res) => {
          if (mounted) setQuotes((prev) => ({ ...prev, ...res.quotes }))
        })
        .catch(() => {})
    }
    load()
    const timer = window.setInterval(load, 60_000)
    return () => {
      mounted = false
      window.clearInterval(timer)
    }
  }, [visibleTickers.join(',')])

  useEffect(() => {
    onVisibleAlertIds?.(mergedAlerts.map((a) => a.id))
  }, [mergedAlerts, onVisibleAlertIds])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase()
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || (e.target as HTMLElement | null)?.isContentEditable) return
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const key = e.key.toLowerCase()
      if (key === '/') {
        e.preventDefault()
        searchInputRef.current?.focus()
      } else if (key === 'v') {
        e.preventDefault()
        setSquawkEnabled((prev) => {
          const next = !prev
          if (next) playAlertChime('breaking')
          else if (typeof window !== 'undefined' && 'speechSynthesis' in window) window.speechSynthesis.cancel()
          onNotify(next ? 'Audio squawk enabled' : 'Audio squawk muted')
          return next
        })
      } else if (key === 'j' && mergedAlerts.length > 0) {
        e.preventDefault()
        setFocusedIdx((i) => Math.min(mergedAlerts.length - 1, i + 1))
      } else if (key === 'k' && mergedAlerts.length > 0) {
        e.preventDefault()
        setFocusedIdx((i) => Math.max(0, i - 1))
      } else if (key === 'enter' && focusedIdx >= 0 && mergedAlerts[focusedIdx]) {
        e.preventDefault()
        onSelectAlert(mergedAlerts[focusedIdx].id)
      } else if (key === 's' && focusedIdx >= 0 && mergedAlerts[focusedIdx]) {
        e.preventDefault()
        const target = mergedAlerts[focusedIdx]
        const nowSaved = toggleSaved(target)
        setSavedAlerts(loadSaved())
        onNotify(nowSaved ? 'Saved story' : 'Removed from saved')
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [mergedAlerts, focusedIdx, onSelectAlert, onNotify])

  const groupedCal = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>()
    for (const ev of calEvents) {
      const bucket = map.get(ev.event_date)
      if (bucket) bucket.push(ev)
      else map.set(ev.event_date, [ev])
    }
    return Array.from(map.entries()).map(([date, items]) => ({
      date,
      label: formatCalendarDayLabel(date, calToday),
      items,
    }))
  }, [calEvents, calToday])


  const handleShare = async (e: MouseEvent, item: AlertItem) => {
    e.stopPropagation()
    const shareUrl = `${window.location.origin}/alert/${item.id}`
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: item.title, text: item.title, url: shareUrl })
        return
      } catch {
        return // dismissed by the user; don't silently copy instead
      }
    }
    try {
      await navigator.clipboard.writeText(shareUrl)
      onNotify('Link copied to clipboard')
    } catch {
      onNotify(shareUrl)
    }
  }

  return (
    <div className="min-w-0">
      <h1 className="sr-only">TapePulse News Terminal</h1>

      {/* Center Pane: Real-Time Market Wire */}
      <section className="min-w-0 space-y-3">
        {/* Row 1: Category Tabs + Compact Search (merged borderless row) */}
        <div className="flex min-w-0 flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex min-w-0 flex-col lg:flex-row lg:items-center gap-3">
            <div
              role="tablist"
              aria-label="Wire categories"
              className="no-scrollbar flex min-w-0 flex-nowrap items-center gap-1 overflow-x-auto"
            >
              {tabsList.map((tab) => {
                const selected = !activeFeedId && activeTab === tab
                return (
                  <button
                    key={tab}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => {
                      setActiveFeedId(undefined)
                      setActiveTab(tab)
                      setLimit(20)
                    }}
                    className={`shrink-0 px-3 py-1.5 text-[13px] font-semibold transition-colors cursor-pointer ${
                      selected
                        ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)] font-medium'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {tab === 'Saved' && savedAlerts.length > 0 ? `Saved (${savedAlerts.length})` : tab}
                  </button>
                )
              })}
              {customFeeds.map((cf) => {
                const selected = activeFeedId === cf.id
                return (
                  <button
                    key={cf.id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => {
                      setActiveFeedId(cf.id)
                      setLimit(20)
                    }}
                    className={`shrink-0 px-3 py-1.5 text-[13px] font-semibold transition-colors cursor-pointer ${
                      selected
                        ? 'bg-[var(--accent-pill)] text-[var(--accent-bright)]'
                        : 'text-[var(--accent-bright)] hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    {cf.name}
                  </button>
                )
              })}
              <button
                type="button"
                onClick={onOpenNewFeed}
                aria-label="Create custom feed"
                title="New feed"
                className="shrink-0 p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>

            {/* Search bar (Linear/Raycast style) */}
            <div className="flex items-center gap-2 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5 lg:w-72">
              <Search className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
              <input
                ref={searchInputRef}
                type="search"
                value={query}
                onChange={(e) => {
                  const nextVal = e.target.value
                  setQuery(nextVal)
                  if (!nextVal && onClearExternalFilter) onClearExternalFilter()
                }}
                placeholder="Search wire…"
                aria-label="Search the wire"
                className="min-w-0 flex-1 bg-transparent text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery('')
                    if (onClearExternalFilter) onClearExternalFilter()
                  }}
                  aria-label="Clear search"
                  className="rounded-full p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] cursor-pointer"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
              <button
                type="button"
                onClick={onOpenQueryHelp}
                aria-label="Query syntax help"
                title="Query syntax"
                className="rounded-full p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <HelpCircle className="h-3.5 w-3.5" />
              </button>
              <kbd className="hidden rounded border border-[var(--border-subtle)] px-1.5 py-0.5 text-[11px] text-[var(--text-muted)] sm:inline">
                ⌘K
              </kbd>
            </div>
          </div>

          {/* Inline wire status: replaces the old full-width delayed banner */}
          <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)] lg:shrink-0">
            <span
              className={`inline-block h-1.5 w-1.5 rounded-full ${
                wsStatus === 'connected' ? 'bg-[var(--up)]' : wsStatus === 'connecting' ? 'bg-[var(--amber)]' : 'bg-[var(--danger)]'
              }`}
              title={`Live stream: ${wsStatus}`}
            />
            <span className="tabular-nums">
              {total} {total === 1 ? 'story' : 'stories'}
            </span>
            <span aria-hidden="true">·</span>
            {delayedMin > 0 ? (
              <>
                <span className="font-semibold text-[var(--amber)]" title="Free plan: latest 20 stories, 5-minute delay">
                  Free · 20 latest · {delayedMin}m delay
                </span>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={onOpenPro}
                  className="inline-flex items-center gap-1 font-semibold text-[var(--accent-bright)] hover:underline cursor-pointer"
                >
                  <Zap className="h-3 w-3" /> Go Live
                  {hiddenRtCount > 0 && (
                    <span className="font-normal text-[var(--text-muted)]">({hiddenRtCount} queued)</span>
                  )}
                </button>
              </>
            ) : (
              <span className="font-semibold text-[var(--up)]">Live</span>
            )}
          </div>
        </div>

        {/* Row 2: Sleek Single-Row Bar (zero vertical bloat on mobile) + Expandable Tools Drawer */}
        <div className="space-y-2 min-w-0 max-w-full">
          <div className="flex w-full max-w-full min-w-0 items-center gap-2 overflow-x-auto no-scrollbar whitespace-nowrap rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3 py-2">
            <div className="flex shrink-0 items-center gap-2">

              <div className="flex items-center rounded-full bg-[var(--bg-elevated)] p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setSort('latest')
                    setTimeWindow('all')
                  }}
                  className={`rounded-full px-2.5 py-0.5 font-semibold cursor-pointer ${
                    sort === 'latest'
                      ? 'bg-[var(--bg-hover)] text-[var(--text-primary)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  Latest
                </button>
                <button
                  type="button"
                  onClick={() => setSort('top')}
                  className={`rounded-full px-2.5 py-0.5 font-semibold cursor-pointer ${
                    sort === 'top'
                      ? 'bg-[var(--bg-hover)] text-[var(--text-primary)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  Top
                </button>
                <button
                  type="button"
                  onClick={() => setSort('foryou')}
                  title="On-device personalized ranking"
                  className={`rounded-full px-2.5 py-0.5 font-semibold cursor-pointer ${
                    sort === 'foryou'
                      ? 'bg-[var(--bg-hover)] text-[var(--text-primary)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  For You
                </button>
              </div>

              <div className="flex items-center rounded-full bg-[var(--bg-elevated)] p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setViewMode('wire')}
                  aria-label="Wire list view"
                  title="Wire view"
                  className={`rounded-full p-1 cursor-pointer ${
                    viewMode === 'wire'
                      ? 'bg-[var(--bg-hover)] text-[var(--text-primary)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <LayoutList className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('magazine')}
                  aria-label="Magazine grid view"
                  title="Magazine view"
                  className={`rounded-full p-1 cursor-pointer ${
                    viewMode === 'magazine'
                      ? 'bg-[var(--bg-hover)] text-[var(--text-primary)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <LayoutGrid className="h-3.5 w-3.5" />
                </button>
              </div>

              <button
                type="button"
                onClick={() => setBreakingOnly((v) => !v)}
                aria-pressed={breakingOnly}
                className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium cursor-pointer ${
                  breakingOnly
                    ? 'border-rose-500/40 bg-rose-500/15 text-rose-400'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
                title="Only stories flagged as breaking. Breaking is rare: a hard event with a high impact score, capped per hour."
              >
                <Flame className="h-3 w-3" />
                <span>Breaking{breakingOnly ? ' ✓' : ''}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const next = !squawkEnabled
                  setSquawkEnabled(next)
                  if (next) {
                    playAlertChime('breaking')
                    if (typeof window !== 'undefined' && 'Notification' in window) {
                      if (Notification.permission === 'default') {
                        Notification.requestPermission().then((p) => {
                          if (p === 'granted') notifyBrowser('TapePulse Alerts Active', 'You will receive desktop notifications for breaking stories.')
                        }).catch(() => {})
                      } else if (Notification.permission === 'granted') {
                        notifyBrowser('TapePulse Alerts Active', 'You will receive desktop notifications for breaking stories.')
                      }
                    }
                  } else if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
                    window.speechSynthesis.cancel()
                  }
                  onNotify(next ? 'Audio squawk enabled (shortcut: V)' : 'Audio squawk muted')
                }}
                title="Toggle live audio squawk (Shortcut: V)"
                className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium cursor-pointer ${
                  squawkEnabled
                    ? 'border-[var(--accent-border)] bg-[var(--accent-pill)] text-[var(--accent-bright)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {squawkEnabled ? <Volume2 className="h-3 w-3 animate-pulse" /> : <VolumeX className="h-3 w-3" />}
                <span>{squawkEnabled ? 'Squawk On' : 'Squawk'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const next = !showAiBrief
                  setShowAiBrief(next)
                  if (next) api.trackEvent('ai_brief_open', '/')
                  if (next && !aiBriefLoading) {
                    setAiBriefLoading(true)
                    api
                      .getAiBrief(activeTab === 'Saved' ? 'All' : activeTab, false, aiBriefHours)
                      .then(setAiBrief)
                      .catch(() => onNotify('AI brief unavailable'))
                      .finally(() => setAiBriefLoading(false))
                  }
                }}
                className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium cursor-pointer ${
                  showAiBrief
                    ? 'border-[var(--accent-border)] bg-[var(--accent-pill)] text-[var(--accent-bright)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Sparkles className="h-3 w-3 text-[var(--accent-bright)]" />
                <span>AI Brief</span>
              </button>

              <button
                type="button"
                onClick={() => setShowThreshold((s) => !s)}
                aria-expanded={showThreshold}
                className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium cursor-pointer ${
                  showThreshold || blindspotOnly || country !== 'All' || minImportance > 50 || watchlistKeywords.length > 0
                    ? 'border-[var(--accent-border)] bg-[var(--accent-pill)] text-[var(--accent-bright)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <SlidersHorizontal className="h-3 w-3" />
                <span>Tools &amp; Filters</span>
              </button>
            </div>
          </div>

          {showThreshold && (
            <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3 py-2.5">
              <div className="flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs">
                <Globe className="h-3.5 w-3.5 text-[var(--accent-bright)] shrink-0" />
                <select
                  aria-label="Filter wire by country or region"
                  value={country}
                  onChange={(e) => {
                    setCountry(e.target.value)
                    setLimit(20)
                  }}
                  className="bg-transparent text-xs font-medium text-[var(--text-primary)] focus:outline-none cursor-pointer"
                >
                  {COUNTRY_OPTIONS.map((c) => (
                    <option key={c} value={c} className="bg-[var(--bg-card)] text-[var(--text-primary)]">
                      {c === 'All' ? 'All Countries' : c}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs">
                <Flame className="h-3.5 w-3.5 text-[var(--amber)] shrink-0" />
                <select
                  aria-label="Signal desk preset"
                  value={DESK_PRESETS.find((d) => d.query === query)?.label ?? 'All Wire'}
                  onChange={(e) => {
                    const preset = DESK_PRESETS.find((d) => d.label === e.target.value)
                    setActiveFeedId(undefined)
                    setActiveTab('All')
                    if (!preset?.query) setCountry('All')
                    setQuery(preset?.query ?? '')
                    setLimit(20)
                  }}
                  className="bg-transparent text-xs font-medium text-[var(--text-primary)] focus:outline-none cursor-pointer"
                >
                  {DESK_PRESETS.map((d) => (
                    <option key={d.label} value={d.label} className="bg-[var(--bg-card)] text-[var(--text-primary)]">
                      {d.label}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="button"
                onClick={() => setBlindspotOnly((b) => !b)}
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium cursor-pointer ${
                  blindspotOnly
                    ? 'border-[var(--accent-border)] bg-[var(--accent-pill)] text-[var(--accent-bright)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
                title="Under-reported high-signal stories covered by a single source"
              >
                <EyeOff className="h-3 w-3" />
                <span>Blindspot</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowWatchlistBar((s) => !s)
                  if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'default') {
                    Notification.requestPermission().catch(() => {})
                  }
                }}
                className={`flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium cursor-pointer ${
                  showWatchlistBar || watchlistKeywords.length > 0
                    ? 'border-[var(--accent-border)] bg-[var(--accent-pill)] text-[var(--accent-bright)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                <Bell className="h-3 w-3" />
                <span>Watchlist{watchlistKeywords.length > 0 ? ` (${watchlistKeywords.length})` : ''}</span>
              </button>

              <button
                type="button"
                onClick={() => setShowMovers(true)}
                className="flex items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <Zap className="h-3 w-3 text-emerald-400" />
                <span>Movers</span>
              </button>

              <button
                type="button"
                onClick={() => setShowReadingPulse(true)}
                className="flex items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <BarChart3 className="h-3 w-3 text-[var(--accent-bright)]" />
                <span>My Pulse</span>
              </button>

              <button
                type="button"
                onClick={onOpenPlaybook}
                className="flex items-center gap-1 rounded-full border border-[var(--accent-border)] bg-[var(--accent-pill)] px-2.5 py-1 text-xs font-medium text-[var(--accent-bright)] hover:opacity-90 cursor-pointer"
              >
                <Compass className="h-3 w-3" />
                <span>Playbook</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  api.trackEvent('topic_pulse_open', '/')
                  setShowPulse30d(true)
                }}
                className="flex items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <TrendingUp className="h-3 w-3 text-[var(--accent-amber)]" />
                <span>30d Pulse</span>
              </button>

              <div className="flex items-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-0.5 text-xs">
                {([
                  { key: 'polymarket', label: 'Polymarket' },
                  { key: 'risk', label: 'World Risk' },
                ] as const).map((d) => {
                  const active = showCalDock && dockTab === d.key
                  return (
                    <button
                      key={d.key}
                      type="button"
                      onClick={() => {
                        if (active) {
                          setShowCalDock(false)
                        } else {
                          setDockTab(d.key)
                          setShowCalDock(true)
                        }
                      }}
                      className={`rounded-full px-2.5 py-0.5 font-medium transition-colors cursor-pointer ${
                        active
                          ? 'bg-[var(--bg-hover)] text-[var(--text-primary)]'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {d.label}
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          {showAiBrief && (
            <div className="fixed bottom-4 right-4 z-40 max-h-[min(560px,75vh)] w-[420px] max-w-[calc(100vw-2rem)] overflow-y-auto rounded-2xl border border-[var(--accent-border)]/60 bg-[var(--bg-card)] p-4 shadow-[var(--shadow-elevated)]">
              <div className="flex items-center justify-between gap-2 mb-2">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--accent-bright)]">
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>AI Market Brief · {activeTab === 'Saved' ? 'All' : activeTab}</span>
                  {aiBrief && (
                    <span className="whitespace-nowrap rounded-full bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] font-semibold text-[var(--text-secondary)] normal-case">
                      Tone: {aiBrief.tone}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  {aiBrief && (
                    <button
                      type="button"
                      onClick={() => {
                        const top5 = mergedAlerts.slice(0, 5).map((a, i) => `${i + 1}. ${a.title} (${a.source_name})`).join('\n')
                        const text = `TapePulse ${activeTab} Brief (${aiBriefHours}h · ${aiBrief.tone})\n\n${aiBrief.summary}\n\nTop Headlines:\n${top5}\n\nhttps://tape-pulse.vercel.app/`
                        navigator.clipboard?.writeText(text).then(() => onNotify('Copied briefing digest')).catch(() => onNotify('Copy failed'))
                      }}
                      title="Copy shareable digest for Slack, WhatsApp, or newsletters"
                      className="inline-flex items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      <Copy className="h-3 w-3" />
                      <span>Copy</span>
                    </button>
                  )}
                  <div className="flex items-center rounded-full bg-[var(--bg-elevated)] p-0.5 text-[11px] font-semibold">
                    {([
                      { h: 4 as const, label: '4h' },
                      { h: 24 as const, label: '24h' },
                      { h: 168 as const, label: '7d' },
                    ]).map((w) => (
                      <button
                        key={w.h}
                        type="button"
                        disabled={aiBriefLoading}
                        onClick={() => {
                          setAiBriefHours(w.h)
                          setAiBriefLoading(true)
                          api
                            .getAiBrief(activeTab === 'Saved' ? 'All' : activeTab, false, w.h)
                            .then(setAiBrief)
                            .catch(() => onNotify('AI brief unavailable'))
                            .finally(() => setAiBriefLoading(false))
                        }}
                        className={`rounded-full px-2 py-0.5 cursor-pointer ${
                          aiBriefHours === w.h
                            ? 'bg-[var(--bg-hover)] text-[var(--text-primary)]'
                            : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {w.label}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    disabled={aiBriefLoading}
                    onClick={() => {
                      setAiBriefLoading(true)
                      api
                        .getAiBrief(activeTab === 'Saved' ? 'All' : activeTab, true, aiBriefHours)
                        .then(setAiBrief)
                        .catch(() => onNotify('AI brief refresh failed'))
                        .finally(() => setAiBriefLoading(false))
                    }}
                    aria-label="Refresh AI Brief"
                    title="Refresh AI Brief"
                    className="rounded-lg p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] disabled:opacity-50 cursor-pointer"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${aiBriefLoading ? 'animate-spin' : ''}`} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowAiBrief(false)}
                    aria-label="Close AI Brief"
                    className="rounded-lg p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
              {aiBriefLoading ? (
                <div className="space-y-2 py-2">
                  <div className="h-3.5 w-4/5 animate-pulse rounded bg-[var(--bg-elevated)]" />
                  <div className="h-3.5 w-2/3 animate-pulse rounded bg-[var(--bg-elevated)]" />
                </div>
              ) : aiBrief ? (
                <div className="space-y-2 text-xs text-[var(--text-secondary)]">
                  <p className="text-sm leading-relaxed text-[var(--text-primary)]">{aiBrief.summary}</p>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-[var(--text-muted)]">
                    {aiBrief.generated_at && (
                      <span>
                        Generated{' '}
                        {new Date(aiBrief.generated_at).toLocaleString([], {
                          month: 'short',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    )}
                    {aiBrief.alert_count > 0 && (
                      <span>· {aiBrief.alert_count} {aiBrief.alert_count === 1 ? 'story' : 'stories'}</span>
                    )}
                    {aiBrief.sources && aiBrief.sources.length > 0 && (
                      <span className="truncate">· Sources: {aiBrief.sources.join(', ')}</span>
                    )}
                  </div>
                  <ul className="grid grid-cols-1 md:grid-cols-3 gap-2 pt-1">
                    {aiBrief.bullets.map((b, i) => (
                      <li key={i} className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 px-3 py-2 text-[11px] text-[var(--text-secondary)]">
                        {b}
                      </li>
                    ))}
                  </ul>
                  <AiFollowupBox category={activeTab === 'Saved' ? 'All' : activeTab} />
                </div>
              ) : null}
            </div>
          )}

          {!showAiBrief && (
            <button
              type="button"
              onClick={() => setShowAiBrief(true)}
              className="fixed bottom-4 right-4 z-40 hidden items-center gap-2 rounded-full border sm:flex border-[var(--accent-border)] bg-[var(--bg-card)]/90 px-4 py-2.5 text-xs font-bold text-[var(--accent-bright)] shadow-[var(--shadow-elevated)] backdrop-blur hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>Ask AI</span>
            </button>
          )}

          {showWatchlistBar && (
            <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-[var(--accent-border)]/60 bg-[var(--bg-card)] px-4 py-3">
              <span className="text-xs font-semibold text-[var(--accent-bright)]">Watchlist Alerts:</span>
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  const kw = watchlistInput.trim().toUpperCase()
                  if (!kw) return
                  if (!watchlistKeywords.includes(kw)) {
                    const next = [...watchlistKeywords, kw]
                    setWatchlistKeywords(next)
                    saveWatchlistKeywords(next)
                    playAlertChime('watchlist')
                  }
                  setWatchlistInput('')
                }}
                className="flex items-center gap-1.5"
              >
                <input
                  type="text"
                  value={watchlistInput}
                  onChange={(e) => setWatchlistInput(e.target.value)}
                  placeholder="Add ticker or keyword (e.g. NVDA, FOMC)"
                  className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-border)] focus:outline-none"
                />
                <button
                  type="submit"
                  className="rounded-lg bg-[var(--accent-pill)] border border-[var(--accent-border)] px-2.5 py-1 text-xs font-semibold text-[var(--accent-bright)] hover:opacity-90 cursor-pointer"
                >
                  Add
                </button>
              </form>
              <div className="flex flex-wrap items-center gap-1.5">
                {watchlistKeywords.map((kw) => (
                  <button
                    key={kw}
                    type="button"
                    onClick={() => {
                      const next = watchlistKeywords.filter((x) => x !== kw)
                      setWatchlistKeywords(next)
                      saveWatchlistKeywords(next)
                    }}
                    className="inline-flex items-center gap-1 rounded-full border border-[var(--accent-border)] bg-[var(--accent-pill)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--accent-bright)] cursor-pointer"
                    title="Remove keyword"
                  >
                    <span>{kw}</span>
                    <X className="h-3 w-3" />
                  </button>
                ))}
                {DEFAULT_WATCHLIST_SUGGESTIONS.filter((s) => !watchlistKeywords.includes(s)).map((sug) => (
                  <button
                    key={sug}
                    type="button"
                    onClick={() => {
                      const next = [...watchlistKeywords, sug]
                      setWatchlistKeywords(next)
                      saveWatchlistKeywords(next)
                    }}
                    className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    + {sug}
                  </button>
                ))}
              </div>
            </div>
          )}

          {showThreshold && (
            <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] px-4 py-2.5">
              <label htmlFor="news-importance" className="shrink-0 text-xs font-medium text-[var(--text-muted)]">
                Signal threshold
              </label>
              <input
                id="news-importance"
                type="range"
                min={0}
                max={95}
                step={5}
                value={minImportance}
                onChange={(e) => setMinImportance(Number(e.target.value))}
                className="wg-slider min-w-[70px] flex-1"
              />
              <span className="w-9 shrink-0 text-right text-xs font-semibold tabular-nums text-[var(--text-primary)]">
                {minImportance}%
              </span>
              <button
                type="button"
                onClick={() => {
                  const next = !squawkEnabled
                  setSquawkEnabled(next)
                  if (!next && typeof window !== 'undefined' && 'speechSynthesis' in window) {
                    window.speechSynthesis.cancel()
                  }
                  onNotify(next ? 'Audio squawk enabled for breaking alerts' : 'Audio squawk muted')
                }}
                className={`flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium cursor-pointer ${
                  squawkEnabled
                    ? 'border-[var(--accent-border)] bg-[var(--accent-pill)] text-[var(--accent-bright)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                {squawkEnabled ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
                <span>Squawk</span>
              </button>
              {mutedSources.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 w-full pt-1 border-t border-[var(--border-subtle)]">
                  <span className="text-[11px] text-[var(--text-muted)]">Muted:</span>
                  {mutedSources.map((src) => (
                    <button
                      key={src}
                      type="button"
                      onClick={() => {
                        const next = mutedSources.filter((s) => s !== src)
                        setMutedSources(next)
                        saveMutedSources(next)
                        onNotify(`Unmuted ${src}`)
                      }}
                      className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      <span>{src}</span>
                      <X className="h-2.5 w-2.5" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {conviction && conviction.themes.length > 0 && (
          <div className="no-scrollbar flex items-center gap-3 overflow-x-auto rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3 py-1.5 text-[11px]">
            <span className="flex shrink-0 items-center gap-1 font-bold uppercase tracking-wider text-[var(--accent-bright)]">
              <Compass className="h-3 w-3" /> Signals
            </span>
            {[...conviction.themes]
              .sort((a, b) => Math.abs(b.conviction_score) - Math.abs(a.conviction_score))
              .slice(0, 3)
              .map((t) => (
                <span key={t.theme_key} className="flex shrink-0 items-center gap-1">
                  <span className="font-medium text-[var(--text-secondary)]">{t.display_name}</span>
                  <span
                    className={`font-mono-num font-bold tabular-nums ${
                      t.direction === 'bullish'
                        ? 'text-[var(--up)]'
                        : t.direction === 'bearish'
                          ? 'text-[var(--danger)]'
                          : 'text-[var(--text-muted)]'
                    }`}
                  >
                    {t.conviction_score > 0 ? '+' : ''}
                    {t.conviction_score}
                  </span>
                </span>
              ))}
            <button
              type="button"
              onClick={onOpenPlaybook}
              className="ml-auto shrink-0 font-semibold text-[var(--accent-bright)] hover:underline cursor-pointer"
            >
              Full Playbook →
            </button>
          </div>
        )}

        {countryCounts.length > 1 && (
          <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3 py-1.5 text-[11px]">
            <span className="flex shrink-0 items-center gap-1 font-semibold text-[var(--text-muted)]">
              <Globe className="h-3 w-3" /> Countries
            </span>
            {countryCounts.map(([c, n]) => (
              <button
                key={c}
                type="button"
                onClick={() => setCountry(country === c ? 'All' : c)}
                aria-pressed={country === c}
                className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 font-medium cursor-pointer ${
                  country === c
                    ? 'border-[var(--accent-border)] bg-[var(--accent-pill)] text-[var(--accent-bright)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <span aria-hidden="true">{countryFlag(c)}</span>
                <span>{c}</span>
                <span className="opacity-60">{n}</span>
              </button>
            ))}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3 py-1.5 text-[11px]">
          <span className="flex shrink-0 items-center gap-1 font-bold uppercase tracking-wider text-[var(--accent-bright)]">
            <Cpu className="h-3 w-3" /> Agent-native
          </span>
          <span className="text-[var(--text-muted)]">HTTP · WebSocket · MCP · webhooks · x402</span>
          <span className="ml-auto flex shrink-0 items-center gap-1.5">
            {[
              { label: 'llms.txt', href: `${agentBase}/llms.txt` },
              { label: 'MCP tools', href: `${agentBase}/mcp/tools` },
              { label: 'API docs', href: `${agentBase}/docs` },
            ].map((l) => (
              <a
                key={l.label}
                href={l.href}
                target="_blank"
                rel="noreferrer"
                className="rounded-full border border-[var(--accent-border)] bg-[var(--accent-pill)] px-2 py-0.5 font-semibold text-[var(--accent-bright)] hover:opacity-85"
              >
                {l.label}
              </a>
            ))}
          </span>
        </div>

        {/* Feed Card */}
        <div className="overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)]">
          {feedError && !loading && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-4 py-2 text-[11px] text-[var(--text-secondary)]">
              <span>
                <span className="font-semibold text-[var(--danger)]">Wire unavailable.</span> {feedError} — the backend may be deploying.
              </span>
              <button
                type="button"
                onClick={() => setReloadNonce((n) => n + 1)}
                className="rounded-full border border-[var(--border-strong)] px-3 py-0.5 font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                Retry
              </button>
            </div>
          )}
          {loading ? (
            <div className="divide-y divide-[var(--border-subtle)]">
              {Array.from({ length: 6 }).map((_, idx) => (
                <div key={idx} className="animate-pulse space-y-2 px-4 py-3.5">
                  <div className="h-3 w-28 rounded bg-[var(--bg-elevated)]" />
                  <div className="h-4 w-5/6 rounded bg-[var(--bg-elevated)]" />
                </div>
              ))}
            </div>
          ) : mergedAlerts.length === 0 ? (
            <div className="px-6 py-12 text-center">
              <p className="text-sm font-medium text-[var(--text-secondary)]">
                {query.trim() || country !== 'All' || minImportance > 50 || activeTab !== 'All' || breakingOnly
                  ? breakingOnly
                    ? 'No breaking stories in the current window. Breaking is deliberately rare.'
                    : 'No stories match this filter.'
                  : 'The wire is starting up — stories will appear shortly.'}
              </p>
              <button
                type="button"
                onClick={() => {
                  setQuery('')
                  setCountry('All')
                  setMinImportance(50)
                  setActiveTab('All')
                  setActiveFeedId(undefined)
                  setBreakingOnly(false)
                }}
                className="mt-3 rounded-full border border-[var(--border-strong)] px-3.5 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                Reset filters
              </button>
            </div>
          ) : viewMode === 'magazine' ? (
            <div className="space-y-5 p-4 sm:p-5">
              {leadStory && (
                <LeadStoryCard
                  item={leadStory}
                  isSaved={savedIds.has(leadStory.id)}
                  clockTimes={settings.clock_times}
                  uppercase={settings.uppercase_headlines}
                  showShare={settings.show_share}
                  quotes={quotes}
                  onSelect={(id) => {
                    const found = mergedAlerts.find((a) => a.id === id)
                    if (found) recordEngagement(found, 1)
                    onSelectAlert(id)
                  }}
                  onFilterCountry={(c) => {
                    setCountry(c)
                    setLimit(20)
                  }}
                  onFilterTicker={(t) => {
                    setQuery(`filter.ticker:${t}`)
                    setLimit(20)
                  }}
                  onToggleSave={toggleSave}
                  onShare={handleShare}
                  onNotify={onNotify}
                />
              )}

              <AdSlot key="ad-magazine" format="auto" />

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                {gridAlerts.map((item) => (
                  <MagazineCard
                    key={item.id}
                    item={item}
                    isHighlighted={isPro && item.importance_feed >= settings.highlight_threshold}
                    isSaved={savedIds.has(item.id)}
                    clockTimes={settings.clock_times}
                    uppercase={settings.uppercase_headlines}
                    showShare={settings.show_share}
                    quotes={quotes}
                    onSelect={(id) => {
                    const found = mergedAlerts.find((a) => a.id === id)
                    if (found) {
                      recordEngagement(found, 1)
                      recordReadStory(found)
                    }
                    onSelectAlert(id)
                  }}
                    onFilterCountry={(c) => {
                      setCountry(c)
                      setLimit(20)
                    }}
                    onFilterTicker={(t) => {
                      setQuery(`filter.ticker:${t}`)
                      setLimit(20)
                    }}
                    onToggleSave={toggleSave}
                    onShare={handleShare}
                      onNotify={onNotify}
                  />
                ))}
              </div>
            </div>
          ) : (
            <div className="divide-y divide-[var(--border-subtle)]">
              {wireSegments.length > 0 && renderWireSegment(wireSegments[0])}
              <AdSlot key="wire-ad" format="auto" />
              {wireSegments.slice(1).map((seg) => renderWireSegment(seg))}
            </div>
          )}

          {/* Bottom Gate or Load More */}
          {anonGated && !user ? (
            <div className="border-t border-[var(--border-subtle)] bg-[var(--bg-elevated)]/70 px-6 py-6 text-center">
              <p className="text-sm font-bold text-[var(--text-primary)]">Keep reading</p>
              <p className="mt-1 text-xs text-[var(--text-muted)]">
                Create a free account to load more stories and save custom feeds.
              </p>
              <div className="mt-3 flex items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    api.trackEvent('login_click', window.location.pathname)
                    onOpenAuth('login')
                  }}
                  className="rounded-full border border-[var(--border-strong)] px-4 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                >
                  Log in
                </button>
                <button
                  type="button"
                  onClick={() => {
                    api.trackEvent('signup_click', window.location.pathname)
                    onOpenAuth('signup')
                  }}
                  className="rounded-full bg-[var(--accent)] px-4 py-1.5 text-xs font-semibold text-[#07111a] hover:bg-[var(--accent-bright)] cursor-pointer"
                >
                  Sign up
                </button>
              </div>
            </div>
          ) : (
              <div ref={sentinelRef} className="border-t border-[var(--border-subtle)] p-3 text-center">
                {nextCursor ? (
                  <button
                    type="button"
                    onClick={loadMore}
                    disabled={loadingMore}
                    className="rounded-full border border-[var(--border-strong)] px-4 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer disabled:opacity-50"
                  >
                    {loadingMore ? 'Loading older stories…' : 'Load older stories'}
                  </button>
                ) : (
                  <span className="text-[11px] text-[var(--text-muted)]">End of the wire</span>
                )}
              </div>
          )}
        </div>

      </section>

      {/* Live Intelligence Overlay Modal (never squeezes Magazine grid) */}
      <ModalDialog
        open={showCalDock}
        onClose={() => setShowCalDock(false)}
        labelledBy="intel-modal-title"
        className="w-full max-w-2xl max-h-[85vh] overflow-hidden"
      >
        <div className="flex max-h-[85vh] flex-col">
          <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-4 py-3">
            <div id="intel-modal-title" role="tablist" aria-label="Live intelligence panels" className="no-scrollbar flex min-w-0 flex-nowrap items-center gap-1 overflow-x-auto">
              {[
                { key: 'polymarket' as const, label: 'Polymarket' },
                { key: 'risk' as const, label: 'World Risk' },
                { key: 'calendar' as const, label: 'Calendar' },
              ].map((t) => {
                const active = dockTab === t.key
                return (
                  <button
                    key={t.key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setDockTab(t.key)}
                    className={`shrink-0 rounded-full px-3 py-1.5 text-[13px] font-semibold transition-colors cursor-pointer ${
                      active
                        ? 'bg-[var(--bg-hover)] text-[var(--text-primary)]'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {t.label}
                  </button>
                )
              })}
            </div>
            <div className="flex items-center gap-2">
              {dockTab === 'calendar' && (
                <button
                  type="button"
                  onClick={() => {
                    setShowCalDock(false)
                    onOpenFullCalendar()
                  }}
                  className="shrink-0 text-xs font-semibold text-[var(--accent-bright)] hover:underline cursor-pointer"
                >
                  Full Calendar &gt;
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowCalDock(false)}
                aria-label="Close intelligence panel"
                className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {dockTab === 'calendar' && (
            <>
              <div className="space-y-2.5 border-b border-[var(--border-subtle)] px-4 py-3">
                <div className="flex items-center gap-2.5">
                  <label htmlFor="dock-cal-imp" className="text-xs text-[var(--text-muted)]">
                    Importance
                  </label>
                  <input
                    id="dock-cal-imp"
                    type="range"
                    min={0}
                    max={95}
                    step={5}
                    value={calImportance}
                    onChange={(e) => setCalImportance(Number(e.target.value))}
                    className="wg-slider flex-1"
                  />
                  <span className="w-8 text-right text-xs font-semibold tabular-nums">{calImportance}%</span>
                </div>

                <div className="flex items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5">
                  <Search className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                  <input
                    type="search"
                    value={calQuery}
                    onChange={(e) => setCalQuery(e.target.value)}
                    placeholder="Search the calendar…"
                    aria-label="Search docked economic calendar"
                    className="min-w-0 flex-1 bg-transparent text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
                  />
                </div>
              </div>

              <div className="overflow-y-auto divide-y divide-[var(--border-subtle)]">
                {groupedCal.length === 0 ? (
                  <div className="p-6 text-center text-xs text-[var(--text-muted)]">Nothing matches</div>
                ) : (
                  groupedCal.map((grp) => (
                    <div key={grp.date}>
                      <div className="bg-[var(--bg-elevated)]/70 px-4 py-1.5 text-xs font-bold text-[var(--accent-bright)]">
                        {grp.label}
                      </div>
                      <div className="divide-y divide-[var(--border-subtle)]">
                        {grp.items.map((ev) => (
                          <div key={ev.id} className="flex gap-3 px-4 py-2.5 text-xs">
                            <div className="w-10 shrink-0 font-mono-num text-[11px] text-[var(--text-muted)]">
                              {ev.event_time}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                                <span className="font-bold uppercase text-[var(--accent-bright)]">
                                  {ev.category}
                                </span>
                                <span className="font-semibold text-[var(--text-muted)]">{ev.country}</span>
                                {ev.forecast && (
                                  <span className="text-[var(--text-muted)]">
                                    FCST <strong className="text-[var(--text-primary)]">{ev.forecast}</strong>
                                  </span>
                                )}
                                {ev.previous && (
                                  <span className="text-[var(--text-muted)]">
                                    PREV <strong className="text-[var(--text-primary)]">{ev.previous}</strong>
                                  </span>
                                )}
                              </div>
                              <div className="mt-0.5 font-semibold text-[var(--text-primary)] leading-snug">
                                {ev.title}
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </>
          )}

          {dockTab === 'polymarket' && (
            <div className="overflow-y-auto p-4">
              <PolymarketList markets={worldSignals?.polymarket ?? []} />
            </div>
          )}

          {dockTab === 'risk' && (
            <div className="overflow-y-auto p-4">
              <GlobalRiskList data={worldSignals} />
            </div>
          )}
        </div>
      </ModalDialog>

      <Pulse30dModal
        open={showPulse30d}
        initialQuery={query && !query.includes(':') ? query : 'Bitcoin'}
        onClose={() => setShowPulse30d(false)}
      />

      <SourceCatalogModal
        open={showCatalog}
        existingFeeds={customFeeds}
        onSelectQuery={(qStr) => {
          setQuery(qStr)
          setLimit(20)
        }}
        onClose={() => setShowCatalog(false)}
        onNotify={onNotify}
      />

      <MoversModal
        open={showMovers}
        onClose={() => setShowMovers(false)}
        onFilterSymbol={(sym) => {
          setQuery(sym)
          setLimit(20)
        }}
        onSelectAlert={onSelectAlert}
      />

      <ReadingPulseModal
        open={showReadingPulse}
        onClose={() => setShowReadingPulse(false)}
      />
    </div>
  )
}
