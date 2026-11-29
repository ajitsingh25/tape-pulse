import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import {
  Bell,
  Bookmark,
  Calendar,
  Flame,
  Globe,
  HelpCircle,
  LayoutGrid,
  LayoutList,
  Maximize2,
  Minimize2,
  Plus,
  Radio,
  Search,
  Settings,
  Share2,
  SlidersHorizontal,
  Sparkles,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react'
import { api, formatAge } from '../api'
import { TopicStrip } from './TopicStrip'
import { GlobalRiskList, PolymarketList } from './WorldSignalsPane'
import type { AlertItem, CalendarEvent, CustomFeed, User, UserSettings, WorldSignalsResponse } from '../types'

interface NewsTerminalPageProps {
  settings: UserSettings
  user: User | null
  isPro: boolean
  customFeeds: CustomFeed[]
  liveIncoming: AlertItem[]
  wsStatus: 'connecting' | 'connected' | 'offline'
  onSelectAlert: (id: string) => void
  onOpenSettings: () => void
  onOpenPro: () => void
  onOpenAuth: (mode: 'login' | 'signup') => void
  onOpenQueryHelp: () => void
  onOpenNewFeed: () => void
  onOpenFullCalendar: () => void
  onNotify: (msg: string) => void
  externalFilterQuery?: string
  onClearExternalFilter?: () => void
}

const DEFAULT_TABS = ['All', 'Finance', 'Stocks', 'Crypto', 'Tech', 'Energy', 'Politics']
const SAVED_STORAGE_KEY = 'tapepulse_saved_alerts'
const TIME_WINDOWS: { key: '1h' | '4h' | '12h' | '24h' | '48h'; proOnly: boolean }[] = [
  { key: '1h', proOnly: true },
  { key: '4h', proOnly: true },
  { key: '12h', proOnly: false },
  { key: '24h', proOnly: true },
  { key: '48h', proOnly: true },
]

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
  onOpenSettings,
  onOpenPro,
  onOpenAuth,
  onOpenQueryHelp,
  onOpenNewFeed,
  onOpenFullCalendar,
  onNotify,
  externalFilterQuery,
  onClearExternalFilter,
}: NewsTerminalPageProps) {
  const [activeTab, setActiveTab] = useState<string>('All')
  const [activeFeedId, setActiveFeedId] = useState<string | undefined>(undefined)
  const [country, setCountry] = useState<string>('All')
  const [query, setQuery] = useState('')
  const [scope, setScope] = useState<'all' | 'feed'>('all')
  const [minImportance, setMinImportance] = useState(50)
  const [sort, setSort] = useState<'latest' | 'top'>('latest')
  const [timeWindow, setTimeWindow] = useState<'1h' | '4h' | '12h' | '24h' | '48h' | 'all'>('all')
  const [alerts, setAlerts] = useState<AlertItem[]>([])
  const [total, setTotal] = useState(0)
  const [hasMore, setHasMore] = useState(false)
  const [anonGated, setAnonGated] = useState(false)
  const [delayedMin, setDelayedMin] = useState(5)
  const [hiddenRtCount, setHiddenRtCount] = useState(0)
  const [loading, setLoading] = useState(true)
  const [limit, setLimit] = useState(20)
  const [popout, setPopout] = useState(false)
  const [viewMode, setViewMode] = useState<'wire' | 'magazine'>('magazine')
  const [showThreshold, setShowThreshold] = useState(false)
  const [squawkEnabled, setSquawkEnabled] = useState(false)
  const spokenIdsRef = useRef<Set<string>>(new Set())
  const [savedAlerts, setSavedAlerts] = useState<AlertItem[]>(() => {
    try {
      const raw = localStorage.getItem(SAVED_STORAGE_KEY)
      return raw ? (JSON.parse(raw) as AlertItem[]) : []
    } catch {
      return []
    }
  })

  // Right docked Economic Calendar & WorldMonitor Signals
  const [showCalDock, setShowCalDock] = useState(true)
  const [dockTab, setDockTab] = useState<'calendar' | 'polymarket' | 'risk'>('calendar')
  const [worldSignals, setWorldSignals] = useState<WorldSignalsResponse | null>(null)
  const [calImportance, setCalImportance] = useState(50)
  const [calQuery, setCalQuery] = useState('')
  const [calEvents, setCalEvents] = useState<CalendarEvent[]>([])
  const [calToday, setCalToday] = useState('')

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
      setHasMore(false)
      setLoading(false)
      return
    }
    let cancelled = false
    setLoading(true)
    const timer = window.setTimeout(() => {
      api
        .getAlerts({
          category: activeFeedId ? 'All' : activeTab,
          country: country !== 'All' ? country : undefined,
          feed_id: activeFeedId,
          q: query.trim() || undefined,
          scope,
          min_importance: minImportance,
          sort,
          window: sort === 'top' || query.trim() ? timeWindow : 'all',
          limit,
          offset: 0,
        })
        .then((res) => {
          if (cancelled) return
          setAlerts(res.items)
          setTotal(res.total)
          setHasMore(res.has_more)
          setAnonGated(res.anon_gated)
          setDelayedMin(res.delayed_minutes)
          setHiddenRtCount(res.hidden_realtime_count)
          setLoading(false)
        })
        .catch(() => {
          if (!cancelled) setLoading(false)
        })
    }, 120)

    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [activeTab, activeFeedId, country, query, scope, minImportance, sort, timeWindow, limit, isPro, user, savedAlerts])

  useEffect(() => {
    if (!squawkEnabled || typeof window === 'undefined' || !('speechSynthesis' in window)) return
    const latest = liveIncoming[0]
    if (!latest || spokenIdsRef.current.has(latest.id) || latest.importance_overall < 70) return
    spokenIdsRef.current.add(latest.id)
    const utter = new SpeechSynthesisUtterance(`${latest.source_name}: ${latest.title}`)
    utter.rate = 1.08
    window.speechSynthesis.speak(utter)
  }, [liveIncoming, squawkEnabled])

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

  const tabsList = useMemo(() => {
    const base = settings.visible_tabs && settings.visible_tabs.length > 0 ? settings.visible_tabs : DEFAULT_TABS
    return base.includes('Saved') ? base : [...base, 'Saved']
  }, [settings.visible_tabs])

  const savedIds = useMemo(() => new Set(savedAlerts.map((a) => a.id)), [savedAlerts])

  const toggleSave = (e: MouseEvent, item: AlertItem) => {
    e.stopPropagation()
    setSavedAlerts((prev) => {
      const exists = prev.some((a) => a.id === item.id)
      const next = exists ? prev.filter((a) => a.id !== item.id) : [item, ...prev]
      try {
        localStorage.setItem(SAVED_STORAGE_KEY, JSON.stringify(next.slice(0, 100)))
      } catch {
        // ignore storage quota
      }
      onNotify(exists ? 'Removed from Saved' : 'Saved to reading list')
      return next
    })
  }

  const mergedAlerts = useMemo(() => {
    if (!isPro && liveIncoming.length === 0) return alerts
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
  }, [alerts, liveIncoming, isPro, activeTab, activeFeedId, country, minImportance, query])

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
    try {
      await navigator.clipboard.writeText(`${item.title} — ${shareUrl}`)
      onNotify('Copied headline link to clipboard')
    } catch {
      onNotify(shareUrl)
    }
  }

  const gridClass = popout
    ? 'grid grid-cols-1 gap-4'
    : showCalDock
    ? 'grid grid-cols-1 gap-4 xl:grid-cols-[230px_1fr_330px] lg:grid-cols-[1fr_320px]'
    : 'grid grid-cols-1 gap-4 xl:grid-cols-[230px_1fr]'

  return (
    <div className={gridClass}>
      {/* Left Pane: Wire Desks & Saved Feeds (Desktop xl+) */}
      {!popout && (
        <aside className="hidden xl:flex flex-col gap-4 self-start rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
          <div>
            <div className="mb-2 flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                Signal Desks
              </span>
              <Radio className="h-3.5 w-3.5 text-[var(--accent)]" />
            </div>
            <div className="space-y-1">
              {DESK_PRESETS.map((preset) => {
                const active = query === preset.query && !activeFeedId
                return (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => {
                      setActiveFeedId(undefined)
                      setActiveTab('All')
                      if (!preset.query) setCountry('All')
                      setQuery(preset.query)
                      setLimit(20)
                    }}
                    className={`w-full flex items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs font-medium transition-colors cursor-pointer ${
                      active
                        ? 'bg-[var(--accent-pill)] text-[var(--accent-bright)] font-semibold'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <span className="truncate">{preset.label}</span>
                    {preset.query && <Flame className="h-3 w-3 shrink-0 opacity-60" />}
                  </button>
                )
              })}
            </div>
          </div>

          <div className="border-t border-[var(--border-subtle)] pt-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                Custom Feeds
              </span>
              <button
                type="button"
                onClick={onOpenNewFeed}
                aria-label="New custom feed"
                className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>
            {customFeeds.length === 0 ? (
              <button
                type="button"
                onClick={onOpenNewFeed}
                className="w-full rounded-lg border border-dashed border-[var(--border-strong)] px-2.5 py-2 text-xs text-[var(--text-muted)] hover:border-[var(--accent)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                + Build rule-based feed
              </button>
            ) : (
              <div className="space-y-1">
                {customFeeds.map((cf) => (
                  <button
                    key={cf.id}
                    type="button"
                    onClick={() => {
                      setActiveFeedId(cf.id)
                      setLimit(20)
                    }}
                    className={`w-full truncate rounded-lg px-2.5 py-1.5 text-left text-xs font-medium cursor-pointer ${
                      activeFeedId === cf.id
                        ? 'bg-[var(--accent-pill)] text-[var(--accent-bright)] font-semibold'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    {cf.name}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="border-t border-[var(--border-subtle)] pt-3 space-y-1">
            <button
              type="button"
              onClick={onOpenQueryHelp}
              className="w-full flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <HelpCircle className="h-3.5 w-3.5" /> Boolean Query Syntax
            </button>
            <button
              type="button"
              onClick={onOpenSettings}
              className="w-full flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" /> Display Settings
            </button>
            {!isPro && (
              <button
                type="button"
                onClick={onOpenPro}
                className="mt-2 w-full flex items-center justify-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 py-2 text-xs font-bold text-[#07111a] hover:bg-[var(--accent-bright)] cursor-pointer"
              >
                <Zap className="h-3.5 w-3.5" /> Unlock Real-Time Wire
              </button>
            )}
          </div>
        </aside>
      )}

      {/* Center Pane: Real-Time Market Wire */}
      <section className="min-w-0 space-y-3">
        {/* Search Bar */}
        <div className="flex items-center gap-2 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3.5 py-2 focus-within:border-[var(--accent)]">
          <Search className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
          <input
            type="search"
            value={query}
            onChange={(e) => {
              const nextVal = e.target.value
              setQuery(nextVal)
              if (!nextVal && onClearExternalFilter) onClearExternalFilter()
            }}
            placeholder="Search the wire… (e.g. filter.source:CNBC BTC OR Fed)"
            aria-label="Search the wire"
            className="min-w-0 flex-1 bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('')
                if (onClearExternalFilter) onClearExternalFilter()
              }}
              aria-label="Clear search"
              className="rounded-full p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
          <div className="hidden sm:flex items-center rounded-full bg-[var(--bg-elevated)] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setScope('all')}
              className={`rounded-full px-2.5 py-1 font-medium cursor-pointer ${
                scope === 'all' ? 'bg-[var(--accent-pill)] text-[var(--accent-bright)]' : 'text-[var(--text-muted)]'
              }`}
            >
              All wire
            </button>
            <button
              type="button"
              onClick={() => setScope('feed')}
              className={`rounded-full px-2.5 py-1 font-medium cursor-pointer ${
                scope === 'feed' ? 'bg-[var(--accent-pill)] text-[var(--accent-bright)]' : 'text-[var(--text-muted)]'
              }`}
            >
              This feed
            </button>
          </div>
          <button
            type="button"
            onClick={onOpenQueryHelp}
            aria-label="Query syntax help"
            title="Query syntax"
            className="rounded-full p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <HelpCircle className="h-4 w-4" />
          </button>
        </div>

        {/* Category Tabs + Action Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            role="tablist"
            aria-label="Wire categories"
            className="no-scrollbar flex flex-nowrap items-center gap-1 overflow-x-auto rounded-full border border-[var(--border-subtle)] bg-[var(--bg-card)] p-1"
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
                  className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                    selected
                      ? 'bg-[var(--text-primary)] text-[var(--bg-app)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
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
                  className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                    selected
                      ? 'bg-[var(--accent)] text-[#07111a]'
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
              className="shrink-0 rounded-full p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onOpenSettings}
              title="Customize this feed"
              aria-label="Customize this feed"
              className="rounded-lg p-2 text-[var(--text-muted)] hover:bg-[var(--bg-card)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <SlidersHorizontal className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => onNotify('Real-time sound & desktop notifications enabled for this wire')}
              title="Notifications for this wire"
              aria-label="Notifications for this wire"
              className="rounded-lg p-2 text-[var(--text-muted)] hover:bg-[var(--bg-card)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <Bell className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onOpenSettings}
              title="TapePulse settings"
              aria-label="TapePulse settings"
              className="rounded-lg p-2 text-[var(--text-muted)] hover:bg-[var(--bg-card)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <Settings className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setPopout((p) => !p)}
              title="Toggle focused wire view"
              aria-label="Toggle focused wire view"
              className="hidden lg:inline-flex rounded-lg p-2 text-[var(--text-muted)] hover:bg-[var(--bg-card)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              {popout ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={() => setShowCalDock((s) => !s)}
              title="Toggle Economic Calendar panel"
              aria-label="Toggle Economic Calendar panel"
              className={`hidden lg:inline-flex rounded-lg p-2 cursor-pointer ${
                showCalDock
                  ? 'bg-[var(--accent-pill)] text-[var(--accent-bright)]'
                  : 'text-[var(--text-muted)] hover:bg-[var(--bg-card)]'
              }`}
            >
              <Calendar className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Controls Bar: Country, Sort, View Mode, Squawk, Optional Threshold */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3.5 py-2">
            <div className="flex flex-wrap items-center gap-2">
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

              <button
                type="button"
                onClick={() => setShowThreshold((s) => !s)}
                aria-expanded={showThreshold}
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium cursor-pointer ${
                  showThreshold || minImportance > 50
                    ? 'border-[var(--accent-border)] bg-[var(--accent-pill)] text-[var(--accent-bright)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                <span>Signal {minImportance}%</span>
              </button>
            </div>

            <div className="flex items-center gap-2">
            {(sort === 'top' || query.trim() !== '') && (
              <div className="hidden sm:flex items-center gap-1 rounded-full bg-[var(--bg-elevated)] p-0.5 text-[11px]">
                {TIME_WINDOWS.map((w) => {
                  const locked = w.proOnly && !isPro
                  const active = timeWindow === w.key
                  return (
                    <button
                      key={w.key}
                      type="button"
                      onClick={() => {
                        if (locked) {
                          onOpenPro()
                          return
                        }
                        setTimeWindow(active ? 'all' : w.key)
                      }}
                      className={`rounded-full px-2 py-0.5 font-semibold cursor-pointer ${
                        active
                          ? 'bg-[var(--accent)] text-[#07111a]'
                          : locked
                          ? 'text-[var(--text-muted)] opacity-70 hover:opacity-100'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {w.key}
                    </button>
                  )
                })}
              </div>
            )}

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

            <div className="flex items-center rounded-full bg-[var(--bg-elevated)] p-0.5 text-xs">
              <button
                type="button"
                onClick={() => {
                  setSort('latest')
                  setTimeWindow('all')
                }}
                className={`rounded-full px-3 py-1 font-semibold cursor-pointer ${
                  sort === 'latest'
                    ? 'bg-[var(--text-primary)] text-[var(--bg-app)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                Latest
              </button>
              <button
                type="button"
                onClick={() => setSort('top')}
                className={`rounded-full px-3 py-1 font-semibold cursor-pointer ${
                  sort === 'top'
                    ? 'bg-[var(--text-primary)] text-[var(--bg-app)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                Top
              </button>
            </div>

            <div className="flex items-center rounded-full bg-[var(--bg-elevated)] p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setViewMode('wire')}
                aria-label="Wire list view"
                title="Wire view"
                className={`rounded-full p-1.5 cursor-pointer ${
                  viewMode === 'wire'
                    ? 'bg-[var(--text-primary)] text-[var(--bg-app)]'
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
                className={`rounded-full p-1.5 cursor-pointer ${
                  viewMode === 'magazine'
                    ? 'bg-[var(--text-primary)] text-[var(--bg-app)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                <LayoutGrid className="h-3.5 w-3.5" />
              </button>
            </div>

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
              aria-label={squawkEnabled ? 'Mute audio squawk' : 'Enable audio squawk'}
              title={squawkEnabled ? 'Audio Squawk On' : 'Audio Squawk Off'}
              className={`flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium cursor-pointer ${
                squawkEnabled
                  ? 'border-[var(--accent-border)] bg-[var(--accent-pill)] text-[var(--accent-bright)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              {squawkEnabled ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">Squawk</span>
            </button>
            </div>
          </div>

          {showThreshold && (
            <div className="flex items-center gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] px-4 py-2.5">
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
            </div>
          )}
        </div>

        {/* Feed Card */}
        <TopicStrip
          activeQuery={query}
          onSelectTopic={(q) => {
            setQuery(q)
            setLimit(20)
          }}
        />
        <div className="overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)]">
          {/* Status / Delay Banner */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 px-4 py-1.5 text-[11px]">
            <div className="flex items-center gap-2">
              {delayedMin > 0 ? (
                <>
                  <span className="font-bold tracking-wide text-[var(--amber)]">DELAYED</span>
                  <span className="text-[var(--text-muted)]">{delayedMin} min</span>
                  <span className="text-[var(--border-strong)]">|</span>
                  <button
                    type="button"
                    onClick={onOpenPro}
                    className="inline-flex items-center gap-1 font-semibold text-[var(--accent-bright)] hover:underline cursor-pointer"
                  >
                    <Zap className="h-3 w-3" /> Upgrade
                    {hiddenRtCount > 0 && (
                      <span className="text-[var(--text-muted)]">({hiddenRtCount} breaking queued)</span>
                    )}
                  </button>
                </>
              ) : (
                <span className="inline-flex items-center gap-1.5 font-bold text-[var(--accent-bright)]">
                  <span className="h-2 w-2 rounded-full bg-[var(--accent-bright)] animate-pulse" />
                  LIVE REAL-TIME WIRE
                </span>
              )}
            </div>
            <div className="flex items-center gap-2 text-[var(--text-muted)] tabular-nums">
              <span>{total} stories</span>
              <span>•</span>
              <span>WS {wsStatus}</span>
            </div>
          </div>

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
              <p className="text-sm font-medium text-[var(--text-secondary)]">No stories match this filter.</p>
              <button
                type="button"
                onClick={() => {
                  setQuery('')
                  setCountry('All')
                  setMinImportance(50)
                  setActiveTab('All')
                  setActiveFeedId(undefined)
                }}
                className="mt-3 rounded-full border border-[var(--border-strong)] px-3.5 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                Reset filters
              </button>
            </div>
          ) : viewMode === 'magazine' ? (
            <div className="space-y-4 p-4">
              {/* Flipboard-style 50/50 Split Lead Story */}
              {mergedAlerts[0] && (() => {
                const lead = mergedAlerts[0]
                const isSaved = savedIds.has(lead.id)
                return (
                  <article
                    key={lead.id}
                    onClick={() => onSelectAlert(lead.id)}
                    className="group grid grid-cols-1 md:grid-cols-12 overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/55 transition-colors hover:border-[var(--accent-border)] hover:bg-[var(--bg-hover)]/70 cursor-pointer"
                  >
                    <div className="md:col-span-7 flex flex-col justify-between gap-3 p-5">
                      <div className="space-y-2.5">
                        <div className="flex flex-wrap items-center gap-2 text-[11px]">
                          <span className="rounded bg-[var(--danger)]/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[var(--danger)]">
                            {lead.is_breaking ? 'Breaking Lead' : 'Lead Story'}
                          </span>
                          <span className="font-bold tracking-wide text-[var(--accent-bright)]">{lead.source_name}</span>
                          <span className="rounded bg-[var(--bg-card)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-muted)]">
                            {lead.category}
                          </span>
                          {lead.country && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation()
                                setCountry(lead.country === 'European Union' ? 'Europe' : lead.country)
                                setLimit(20)
                              }}
                              className="rounded bg-[var(--bg-card)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-secondary)] hover:text-[var(--accent-bright)] cursor-pointer"
                            >
                              {lead.country}
                            </button>
                          )}
                          <span className="font-mono-num text-[var(--text-muted)] tabular-nums">
                            {formatAge(lead.published_at, settings.clock_times)}
                          </span>
                        </div>
                        <h2
                          className={`font-editorial text-xl sm:text-2xl font-semibold leading-snug text-[var(--text-primary)] group-hover:text-[var(--accent-bright)] ${
                            settings.uppercase_headlines ? 'uppercase' : ''
                          }`}
                        >
                          {lead.title}
                        </h2>
                        {lead.summary && lead.summary !== lead.title && (
                          <p className="line-clamp-3 text-xs sm:text-sm leading-relaxed text-[var(--text-secondary)]">
                            {lead.summary}
                          </p>
                        )}
                      </div>
                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--border-subtle)]/70">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {lead.tickers?.slice(0, 4).map((t) => (
                            <button
                              key={t}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation()
                                setQuery(`filter.ticker:${t}`)
                                setLimit(20)
                              }}
                              className="rounded-full bg-[var(--accent-pill)] px-2.5 py-0.5 text-[10px] font-semibold text-[var(--accent-bright)] hover:opacity-85 cursor-pointer"
                            >
                              #{t}
                            </button>
                          ))}
                        </div>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={(e) => toggleSave(e, lead)}
                            aria-label={isSaved ? `Remove ${lead.title} from saved` : `Save ${lead.title}`}
                            className={`rounded-lg p-1.5 cursor-pointer ${
                              isSaved ? 'text-[var(--accent-bright)]' : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                            }`}
                          >
                            <Bookmark className={`h-4 w-4 ${isSaved ? 'fill-current' : ''}`} />
                          </button>
                          {settings.show_share && (
                            <button
                              type="button"
                              onClick={(e) => handleShare(e, lead)}
                              aria-label={`Share ${lead.title}`}
                              className="rounded-lg p-1.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                            >
                              <Share2 className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                    <div className="md:col-span-5 relative min-h-[180px] bg-gradient-to-br from-[var(--accent-pill)] via-[var(--bg-card)] to-[var(--bg-elevated)] flex items-end p-4">
                      {lead.image_url ? (
                        <img
                          src={lead.image_url}
                          alt={lead.title}
                          loading="lazy"
                          className="absolute inset-0 h-full w-full object-cover"
                        />
                      ) : (
                        <div className="relative z-10 flex w-full items-end justify-between">
                          <div>
                            <div className="text-[10px] font-semibold uppercase tracking-widest text-[var(--text-muted)]">
                              Source Desk
                            </div>
                            <div className="font-display text-lg font-bold text-[var(--text-primary)]">
                              {lead.source_name}
                            </div>
                          </div>
                          <span className="rounded-full border border-[var(--border-strong)] bg-[var(--bg-card)]/80 px-2.5 py-1 text-[11px] font-mono-num font-semibold text-[var(--accent-bright)]">
                            {lead.impact_asset}
                          </span>
                        </div>
                      )}
                    </div>
                  </article>
                )
              })()}

              {/* 2-Column Editorial Card Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {mergedAlerts.slice(1).map((item) => {
                  const isHighlighted = isPro && item.importance_feed >= settings.highlight_threshold
                  const isSaved = savedIds.has(item.id)
                  return (
                    <article
                      key={item.id}
                      onClick={() => onSelectAlert(item.id)}
                      className={`group flex flex-col justify-between gap-3 overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40 transition-colors hover:border-[var(--accent-border)] hover:bg-[var(--bg-hover)] cursor-pointer ${
                        isHighlighted ? 'ring-1 ring-[var(--accent-border)]' : ''
                      }`}
                    >
                      {item.image_url && (
                        <div className="aspect-[16/9] w-full overflow-hidden bg-[var(--bg-elevated)]">
                          <img
                            src={item.image_url}
                            alt={item.title}
                            loading="lazy"
                            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                          />
                        </div>
                      )}
                      <div className="flex flex-1 flex-col justify-between gap-3 p-4">
                        <div className="space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-bold tracking-wide text-[var(--accent-bright)]">{item.source_name}</span>
                              <span className="rounded bg-[var(--bg-card)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-muted)]">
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
                                  className="rounded bg-[var(--bg-card)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-secondary)] hover:text-[var(--accent-bright)] cursor-pointer"
                                >
                                  {item.country}
                                </button>
                              )}
                            </div>
                            <span className="font-mono-num text-[var(--text-muted)] tabular-nums">
                              {formatAge(item.published_at, settings.clock_times)}
                            </span>
                          </div>

                          <h2
                            className={`font-editorial text-[17px] font-semibold leading-snug text-[var(--text-primary)] group-hover:text-[var(--accent-bright)] ${
                              settings.uppercase_headlines ? 'uppercase' : ''
                            }`}
                          >
                            {item.title}
                          </h2>

                          {item.summary && item.summary !== item.title && (
                            <p className="line-clamp-2 text-xs leading-relaxed text-[var(--text-secondary)]">
                              {item.summary}
                            </p>
                          )}
                        </div>

                        <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--border-subtle)]/70">
                          <div className="flex flex-wrap items-center gap-1">
                            {item.tickers?.slice(0, 3).map((t) => (
                              <button
                                key={t}
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  setQuery(`filter.ticker:${t}`)
                                  setLimit(20)
                                }}
                                className="rounded-full bg-[var(--accent-pill)] px-2 py-0.5 text-[10px] font-semibold text-[var(--accent-bright)] hover:opacity-85 cursor-pointer"
                              >
                                #{t}
                              </button>
                            ))}
                            {item.is_breaking && (
                              <span className="inline-flex items-center gap-0.5 rounded bg-[var(--amber-pill)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--amber)]">
                                <Sparkles className="h-2.5 w-2.5" /> BREAKING
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={(e) => toggleSave(e, item)}
                              aria-label={isSaved ? `Remove ${item.title} from saved` : `Save ${item.title}`}
                              className={`rounded-lg p-1.5 cursor-pointer ${
                                isSaved ? 'text-[var(--accent-bright)]' : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                              }`}
                            >
                              <Bookmark className={`h-3.5 w-3.5 ${isSaved ? 'fill-current' : ''}`} />
                            </button>
                            {settings.show_share && (
                              <button
                                type="button"
                                onClick={(e) => handleShare(e, item)}
                                aria-label={`Share ${item.title}`}
                                className="rounded-lg p-1.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                              >
                                <Share2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    </article>
                  )
                })}
              </div>
            </div>
          ) : (
            <div className="divide-y divide-[var(--border-subtle)]">
              {mergedAlerts.map((item) => {
                const isHighlighted = isPro && item.importance_feed >= settings.highlight_threshold
                const isSaved = savedIds.has(item.id)
                return (
                  <article
                    key={item.id}
                    onClick={() => onSelectAlert(item.id)}
                    className={`group flex items-start justify-between gap-3 px-4 transition-colors hover:bg-[var(--bg-hover)] cursor-pointer ${
                      settings.compact_view ? 'py-2' : 'py-3.5'
                    } ${isHighlighted ? 'border-l-2 border-l-[var(--accent-bright)] bg-[var(--accent-pill)]/35' : ''}`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="mb-1 flex flex-wrap items-center gap-2 text-[11px]">
                        <span className="font-mono-num font-medium tabular-nums text-[var(--text-muted)]">
                          {formatAge(item.published_at, settings.clock_times)}
                        </span>
                        <span className="font-bold tracking-wide text-[var(--accent-bright)]">
                          {item.source_name}
                        </span>
                        <span className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-muted)]">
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
                            className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-secondary)] hover:text-[var(--accent-bright)] cursor-pointer"
                          >
                            {item.country}
                          </button>
                        )}
                        {item.tickers?.slice(0, 2).map((t) => (
                          <button
                            key={t}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              setQuery(`filter.ticker:${t}`)
                              setLimit(20)
                            }}
                            className="rounded bg-[var(--accent-pill)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--accent-bright)] hover:opacity-85 cursor-pointer"
                          >
                            #{t}
                          </button>
                        ))}
                        {settings.grouped_alerts && item.extra_sources_count > 0 && (
                          <span className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--text-muted)]">
                            +{item.extra_sources_count}
                          </span>
                        )}
                        {item.is_breaking && (
                          <span className="inline-flex items-center gap-0.5 rounded bg-[var(--amber-pill)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--amber)]">
                            <Sparkles className="h-2.5 w-2.5" /> BREAKING
                          </span>
                        )}
                      </div>
                      <h2
                        className={`font-semibold leading-snug text-[var(--text-primary)] group-hover:text-[var(--accent-bright)] ${
                          settings.compact_view ? 'text-[13px]' : 'text-[14px]'
                        } ${settings.uppercase_headlines ? 'uppercase' : ''}`}
                      >
                        {item.title}
                      </h2>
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
                        <button
                          type="button"
                          onClick={(e) => handleShare(e, item)}
                          aria-label={`Share ${item.title}`}
                          className="rounded-lg p-1.5 text-[var(--text-muted)] opacity-70 hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] group-hover:opacity-100 cursor-pointer"
                        >
                          <Share2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </article>
                )
              })}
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
                  onClick={() => onOpenAuth('login')}
                  className="rounded-full border border-[var(--border-strong)] px-4 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                >
                  Log in
                </button>
                <button
                  type="button"
                  onClick={() => onOpenAuth('signup')}
                  className="rounded-full bg-[var(--accent)] px-4 py-1.5 text-xs font-semibold text-[#07111a] hover:bg-[var(--accent-bright)] cursor-pointer"
                >
                  Sign up
                </button>
              </div>
            </div>
          ) : (
            hasMore && (
              <div className="border-t border-[var(--border-subtle)] p-3 text-center">
                <button
                  type="button"
                  onClick={() => setLimit((l) => l + 20)}
                  className="rounded-full border border-[var(--border-strong)] px-4 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                >
                  Load more stories
                </button>
              </div>
            )
          )}
        </div>
      </section>

      {/* Right Pane: Docked Calendar, Polymarket & Global Risk */}
      {!popout && showCalDock && (
        <aside className="flex flex-col self-start rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] overflow-hidden">
          <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-3 py-2.5">
            <div role="tablist" aria-label="Right desk panels" className="no-scrollbar flex flex-nowrap items-center gap-1 overflow-x-auto">
              {[
                { key: 'calendar' as const, label: 'Calendar' },
                { key: 'polymarket' as const, label: 'Polymarket' },
                { key: 'risk' as const, label: 'World Risk' },
              ].map((t) => {
                const active = dockTab === t.key
                return (
                  <button
                    key={t.key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setDockTab(t.key)}
                    className={`shrink-0 rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                      active
                        ? 'bg-[var(--accent-pill)] text-[var(--accent-bright)]'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {t.label}
                  </button>
                )
              })}
            </div>
            {dockTab === 'calendar' && (
              <button
                type="button"
                onClick={onOpenFullCalendar}
                className="shrink-0 text-xs font-semibold text-[var(--text-muted)] hover:text-[var(--accent-bright)] cursor-pointer"
              >
                Full &gt;
              </button>
            )}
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

              <div className="max-h-[680px] overflow-y-auto divide-y divide-[var(--border-subtle)]">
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
                              <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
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
            <div className="max-h-[720px] overflow-y-auto p-3">
              <PolymarketList markets={worldSignals?.polymarket ?? []} />
            </div>
          )}

          {dockTab === 'risk' && (
            <div className="max-h-[720px] overflow-y-auto p-3">
              <GlobalRiskList data={worldSignals} />
            </div>
          )}
        </aside>
      )}
    </div>
  )
}
