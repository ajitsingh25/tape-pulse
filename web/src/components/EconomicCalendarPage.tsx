import { useState, useEffect, useMemo, useRef } from 'react'
import {
  Search,
  ChevronLeft,
  ChevronRight,
  Filter,
  Radio,
  Clock,
  Globe,
  Sliders,
  Check,
  X,
  CalendarPlus,
} from 'lucide-react'
import { api } from '../api'
import type { CalendarEvent } from '../types'

const CATEGORIES = ['Crypto', 'Stocks', 'Economy', 'Central banks', 'Tech', 'Politics']
const CALENDAR_COUNTRIES = [
  'All',
  'United States',
  'Europe',
  'United Kingdom',
  'Japan',
  'China',
  'Australia',
  'Canada',
  'Switzerland',
  'New Zealand',
  'Middle East',
  'Global',
]

/** Local YYYY-MM-DD (not UTC, so "Today" matches the user's clock). */
function localIsoDate(date: Date = new Date()): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

/** Event timestamp; times are stored in UTC. TBA events use end of day. */
function eventDateTime(ev: CalendarEvent): Date {
  if (!ev.event_date) return new Date(0)
  const day = new Date(`${ev.event_date}T00:00:00Z`)
  if (Number.isNaN(day.getTime())) return new Date(0)
  if (ev.event_time && /^\d{2}:\d{2}$/.test(ev.event_time)) {
    const withTime = new Date(`${ev.event_date}T${ev.event_time}:00Z`)
    if (!Number.isNaN(withTime.getTime())) return withTime
  }
  // No usable time (e.g. "TBA"): keep it upcoming until the day is over.
  return new Date(`${ev.event_date}T23:59:59Z`)
}

/** Local wall-clock label plus the raw UTC time for the tooltip. */
function localEventTime(ev: CalendarEvent): { label: string; utc: string } {
  if (!ev.event_time || !/^\d{2}:\d{2}$/.test(ev.event_time)) return { label: 'TBA', utc: 'TBA' }
  const dt = eventDateTime(ev)
  return {
    label: dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', timeZoneName: 'short' }),
    utc: `${ev.event_time} UTC`,
  }
}

function countdownLabel(ev: CalendarEvent): string {
  const diff = eventDateTime(ev).getTime() - Date.now()
  if (diff <= 0) return ''
  const mins = Math.round(diff / 60000)
  if (mins < 60) return `in ${mins}m`
  const hrs = Math.floor(mins / 60)
  if (hrs < 24) return `in ${hrs}h ${mins % 60}m`
  return `in ${Math.floor(hrs / 24)}d ${hrs % 24}h`
}

/** Real .ics reminder for the event's actual UTC timestamp, in the user's calendar app. */
function downloadIcs(ev: CalendarEvent) {
  const dt = eventDateTime(ev)
  const end = new Date(dt.getTime() + 30 * 60000)
  const fmt = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')
  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//TapePulse//Calendar//EN',
    'BEGIN:VEVENT',
    `UID:${ev.id}@tape-pulse.vercel.app`,
    `DTSTAMP:${fmt(new Date())}`,
    `DTSTART:${fmt(dt)}`,
    `DTEND:${fmt(end)}`,
    `SUMMARY:${ev.title.replace(/[,;]/g, ' ')}`,
    `DESCRIPTION:${ev.category} - ${ev.country} (TapePulse)`,
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n')
  const url = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' }))
  const a = document.createElement('a')
  a.href = url
  a.download = `tapepulse-${ev.id}.ics`
  a.click()
  URL.revokeObjectURL(url)
}

export function EconomicCalendarPage() {
  const [events, setEvents] = useState<CalendarEvent[]>([])
  const [todayStr, setTodayStr] = useState<string>(() => localIsoDate())
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const requestIdRef = useRef(0)

  // Filters state
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedCountry, setSelectedCountry] = useState('All')
  const [minImportance, setMinImportance] = useState(60)
  const [selectedCategories, setSelectedCategories] = useState<string[]>(CATEGORIES)
  const [liveOnly, setLiveOnly] = useState(false)
  const [selectedDateFilter, setSelectedDateFilter] = useState<string | null>(null)
  const [timeRange, setTimeRange] = useState<'upcoming' | 'all' | 'past'>('upcoming')

  // Calendar month navigation
  const [currentYear, setCurrentYear] = useState(() => new Date().getFullYear())
  const [currentMonth, setCurrentMonth] = useState(() => new Date().getMonth()) // 0-indexed

  useEffect(() => {
    fetchEvents()
  }, [liveOnly, minImportance, selectedCountry])

  const fetchEvents = async () => {
    const requestId = ++requestIdRef.current
    try {
      setLoading(true)
      const res = await api.getCalendar({
        min_importance: minImportance,
        country: selectedCountry !== 'All' ? selectedCountry : undefined,
        live_only: liveOnly ? true : undefined,
      })
      // Ignore a slow older response that resolves after a newer request.
      if (requestId !== requestIdRef.current) return
      setEvents(res.items || [])
      if (res.today) setTodayStr(res.today)
      setError(null)
    } catch (err: any) {
      if (requestId !== requestIdRef.current) return
      setError(err.message || 'Failed to load calendar')
    } finally {
      if (requestId === requestIdRef.current) setLoading(false)
    }
  }

  const toggleCategory = (cat: string) => {
    if (selectedCategories.includes(cat)) {
      setSelectedCategories(selectedCategories.filter((c) => c !== cat))
    } else {
      setSelectedCategories([...selectedCategories, cat])
    }
  }

  const toggleAllCategories = () => {
    if (selectedCategories.length === CATEGORIES.length) {
      setSelectedCategories([])
    } else {
      setSelectedCategories([...CATEGORIES])
    }
  }

  // Filter events locally by search query, categories, and date filter
  const filteredEvents = useMemo(() => {
    return events.filter((ev) => {
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase()
        const matchesTitle = ev.title.toLowerCase().includes(q)
        const matchesCountry = ev.country.toLowerCase().includes(q)
        const matchesCat = ev.category.toLowerCase().includes(q)
        if (!matchesTitle && !matchesCountry && !matchesCat) return false
      }
      if (!selectedCategories.includes(ev.category)) {
        return false
      }
      if (selectedDateFilter && ev.event_date !== selectedDateFilter) {
        return false
      }
      return true
    })
  }, [events, searchQuery, selectedCategories, selectedDateFilter])

  // Group events by date
  const groupedEvents = useMemo(() => {
    const map: Record<string, CalendarEvent[]> = {}
    filteredEvents.forEach((ev) => {
      const d = ev.event_date || todayStr
      if (timeRange !== 'all') {
        // Compare the actual timestamp, not just the date: a 04:00 event is in
        // the past at 09:00 even though its date is today.
        const inFuture = eventDateTime(ev).getTime() >= Date.now() - 15 * 60_000
        if (timeRange === 'upcoming' ? !inFuture : inFuture) return
      }
      if (!map[d]) map[d] = []
      map[d].push(ev)
    })
    return Object.entries(map).sort(([dateA], [dateB]) => dateA.localeCompare(dateB))
  }, [filteredEvents, timeRange, todayStr])

  // Calendar days grid for current month
  const calendarDays = useMemo(() => {
    const firstDay = new Date(currentYear, currentMonth, 1)
    const lastDay = new Date(currentYear, currentMonth + 1, 0)
    const daysInMonth = lastDay.getDate()
    const startingDayOfWeek = firstDay.getDay() // 0 = Sun

    const days: { dateStr: string; dayNum: number; isCurrentMonth: boolean; hasEvent: boolean; maxImportance: number }[] = []

    // Previous month padding
    const prevMonthLastDay = new Date(currentYear, currentMonth, 0).getDate()
    for (let i = startingDayOfWeek - 1; i >= 0; i--) {
      const dayNum = prevMonthLastDay - i
      const m = currentMonth === 0 ? 11 : currentMonth - 1
      const y = currentMonth === 0 ? currentYear - 1 : currentYear
      const dateStr = `${y}-${String(m + 1).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`
      days.push({ dateStr, dayNum, isCurrentMonth: false, hasEvent: false, maxImportance: 0 })
    }

    // Current month days
    for (let i = 1; i <= daysInMonth; i++) {
      const dateStr = `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}-${String(i).padStart(2, '0')}`
      const dayEvents = events.filter((ev) => ev.event_date === dateStr)
      const hasEvent = dayEvents.length > 0
      const maxImportance = dayEvents.reduce((m, ev) => Math.max(m, ev.importance || 0), 0)
      days.push({ dateStr, dayNum: i, isCurrentMonth: true, hasEvent, maxImportance })
    }

    // Next month padding to fill 35 or 42 grid slots
    const totalSlots = days.length <= 35 ? 35 : 42
    const remaining = totalSlots - days.length
    for (let i = 1; i <= remaining; i++) {
      const m = currentMonth === 11 ? 0 : currentMonth + 1
      const y = currentMonth === 11 ? currentYear + 1 : currentYear
      const dateStr = `${y}-${String(m + 1).padStart(2, '0')}-${String(i).padStart(2, '0')}`
      days.push({ dateStr, dayNum: i, isCurrentMonth: false, hasEvent: false, maxImportance: 0 })
    }

    return days
  }, [currentYear, currentMonth, events])

  const monthNames = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ]

  const prevMonth = () => {
    if (currentMonth === 0) {
      setCurrentMonth(11)
      setCurrentYear(currentYear - 1)
    } else {
      setCurrentMonth(currentMonth - 1)
    }
  }

  const nextMonth = () => {
    if (currentMonth === 11) {
      setCurrentMonth(0)
      setCurrentYear(currentYear + 1)
    } else {
      setCurrentMonth(currentMonth + 1)
    }
  }

  const formatDateHeader = (dateStr: string) => {
    if (dateStr === todayStr) return 'Today'
    const tomorrow = localIsoDate(new Date(Date.now() + 86_400_000))
    if (dateStr === tomorrow) return 'Tomorrow'
    const dt = new Date(`${dateStr}T00:00:00`) // local midnight; plain YYYY-MM-DD parses as UTC
    return dt.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric', year: 'numeric' })
  }

  return (
    <div className="p-4 md:p-6 max-w-7xl mx-auto space-y-6">
      {/* Page Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight" style={{ color: 'var(--text-primary)' }}>
            Economic & Macro Calendar
          </h1>
          <p className="text-sm mt-1" style={{ color: 'var(--text-muted)' }}>
            Track global central bank decisions, inflation reports, macro indicators, and live releases.
          </p>
        </div>
        {selectedDateFilter && (
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs" style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-subtle)' }}>
            <span style={{ color: 'var(--text-muted)' }}>Filtering date: <strong style={{ color: 'var(--text-primary)' }}>{selectedDateFilter}</strong></span>
            <button
              onClick={() => setSelectedDateFilter(null)}
              className="p-1 rounded hover:opacity-80 transition-opacity"
              style={{ color: 'var(--danger)' }}
              title="Clear date filter"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* 2-column desktop layout */}
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_320px] gap-6 items-start">
        {/* Left Column: Search, Slider, Grouped Events */}
        <div className="space-y-4">
          {/* Controls Bar */}
          <div className="p-4 rounded-xl flex flex-col sm:flex-row gap-4 items-center justify-between" style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-subtle)' }}>
            <div className="relative w-full sm:w-72">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4" style={{ color: 'var(--text-muted)' }} />
              <input
                type="text"
                placeholder="Search the calendar..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-9 pr-4 py-2 rounded-lg text-sm outline-none transition-colors"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  border: '1px solid var(--border-strong)',
                  color: 'var(--text-primary)',
                }}
              />
            </div>

            <div className="flex flex-wrap items-center gap-3 w-full sm:w-auto justify-between sm:justify-end">
              <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] text-xs">
                <Globe className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
                <select
                  aria-label="Filter calendar by country"
                  value={selectedCountry}
                  onChange={(e) => setSelectedCountry(e.target.value)}
                  className="bg-transparent outline-none cursor-pointer"
                  style={{ color: 'var(--text-primary)' }}
                >
                  {CALENDAR_COUNTRIES.map((c) => (
                    <option key={c} value={c} className="bg-[var(--bg-card)] text-[var(--text-primary)]">
                      {c === 'All' ? 'All Countries' : c}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex items-center gap-2 text-xs" style={{ color: 'var(--text-muted)' }}>
                <Sliders className="w-3.5 h-3.5" />
                <span>Importance ≥ {minImportance}%</span>
              </div>
              <input
                type="range"
                min="0"
                max="100"
                value={minImportance}
                onChange={(e) => setMinImportance(Number(e.target.value))}
                className="w-32 accent-green-500 cursor-pointer"
              />
            </div>
          </div>

          {/* Time range + freshness */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center rounded-full bg-[var(--bg-elevated)] p-0.5 text-xs" role="group" aria-label="Event time range">
              {([
                { key: 'upcoming', label: 'Upcoming' },
                { key: 'all', label: 'All' },
                { key: 'past', label: 'Past' },
              ] as const).map((seg) => (
                <button
                  key={seg.key}
                  type="button"
                  onClick={() => setTimeRange(seg.key)}
                  aria-pressed={timeRange === seg.key}
                  className={`rounded-full px-3 py-1 font-semibold cursor-pointer ${
                    timeRange === seg.key
                      ? 'bg-[var(--bg-hover)] text-[var(--text-primary)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {seg.label}
                </button>
              ))}
            </div>
            <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              Times in your local timezone · {events.length} {events.length === 1 ? 'event' : 'events'} loaded
            </span>
          </div>

          {/* Events List */}
          {loading ? (
            <div className="p-12 text-center text-sm" style={{ color: 'var(--text-muted)' }}>
              Loading calendar events...
            </div>
          ) : error ? (
            <div className="p-6 rounded-xl text-center text-sm" style={{ backgroundColor: 'var(--bg-card)', color: 'var(--danger)', border: '1px solid var(--border-subtle)' }}>
              {error}
            </div>
          ) : groupedEvents.length === 0 ? (
            <div className="p-12 rounded-xl text-center text-sm" style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-muted)', border: '1px solid var(--border-subtle)' }}>
              No economic events found matching your filters.
            </div>
          ) : (
            <div className="space-y-6">
              {groupedEvents.map(([dateStr, dateEvents]) => (
                <div key={dateStr} className="space-y-3">
                  <div className="flex items-center justify-between px-1">
                    <h3 className="text-sm font-semibold tracking-wide uppercase" style={{ color: 'var(--accent)' }}>
                      {formatDateHeader(dateStr)} ({dateStr})
                    </h3>
                    <span className="text-xs px-2 py-0.5 rounded-full" style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-muted)' }}>
                      {dateEvents.length} {dateEvents.length === 1 ? 'event' : 'events'}
                    </span>
                  </div>

                  <div className="space-y-2">
                    {dateEvents.map((ev) => {
                      const local = localEventTime(ev)
                      const countdown = countdownLabel(ev)
                      return (
                      <div
                        key={ev.id}
                        className="p-4 rounded-xl flex flex-col md:flex-row md:items-center justify-between gap-4 transition-colors bg-[var(--bg-card)] border border-[var(--border-subtle)] hover:bg-[var(--bg-hover)]"
                      >
                        <div className="flex items-start gap-3.5">
                          <div
                            className="px-2.5 py-1.5 rounded-lg text-xs font-mono font-medium flex items-center gap-1 shrink-0 mt-0.5"
                            style={{
                              backgroundColor: 'var(--bg-elevated)',
                              color: 'var(--text-secondary)',
                              border: '1px solid var(--border-strong)',
                            }}
                          >
                            <Clock className="w-3 h-3" style={{ color: 'var(--text-muted)' }} />
                            <span className="flex flex-col leading-tight" title={`Scheduled for ${local.utc}`}>
                              <span>{local.label}</span>
                              {countdown && (
                                <span className="text-[10px] font-normal" style={{ color: 'var(--text-muted)' }}>
                                  {countdown}
                                </span>
                              )}
                            </span>
                          </div>

                          <div className="space-y-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span
                                className="text-[11px] font-bold uppercase tracking-wider px-2 py-0.5 rounded"
                                style={{ backgroundColor: 'var(--accent-pill)', color: 'var(--accent-bright)', border: '1px solid var(--accent-border)' }}
                              >
                                {ev.category}
                              </span>
                              <span className="text-xs font-medium flex items-center gap-1" style={{ color: 'var(--text-muted)' }}>
                                <Globe className="w-3 h-3" />
                                {ev.country}
                              </span>
                              <span
                                className="inline-flex items-center gap-1 text-[11px] font-semibold"
                                style={{
                                  color:
                                    ev.importance >= 85
                                      ? 'var(--danger)'
                                      : ev.importance >= 70
                                      ? 'var(--amber)'
                                      : 'var(--text-muted)',
                                }}
                                title={`Impact score ${ev.importance}/100`}
                              >
                                <span
                                  className="h-1.5 w-1.5 rounded-full"
                                  style={{
                                    backgroundColor:
                                      ev.importance >= 85
                                        ? 'var(--danger)'
                                        : ev.importance >= 70
                                        ? 'var(--amber)'
                                        : 'var(--text-muted)',
                                  }}
                                />
                                {ev.importance}
                              </span>
                              {ev.is_live_release && (
                                <span
                                  className="flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full animate-pulse"
                                  style={{ backgroundColor: 'rgba(34, 197, 94, 0.15)', color: 'var(--accent)' }}
                                  title="Live release event"
                                >
                                  <Radio className="w-3 h-3" />
                                  Live release
                                </span>
                              )}
                            </div>

                            <h4 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                              {ev.title}
                            </h4>
                          </div>
                        </div>

                        <div className="flex items-center gap-4 text-xs font-mono shrink-0 pl-11 md:pl-0">
                          <button
                            type="button"
                            onClick={() => downloadIcs(ev)}
                            title="Add this event to your calendar"
                            aria-label={`Add ${ev.title} to your calendar`}
                            className="rounded-lg p-1.5 hover:bg-[var(--bg-hover)] cursor-pointer"
                            style={{ color: 'var(--text-muted)', border: '1px solid var(--border-subtle)' }}
                          >
                            <CalendarPlus className="w-3.5 h-3.5" />
                          </button>
                          <div className="flex flex-col items-end">
                            <span style={{ color: 'var(--text-muted)', fontSize: '10px' }}>FCST</span>
                            <span style={{ color: 'var(--text-primary)' }}>{ev.forecast || '—'}</span>
                          </div>
                          <div className="flex flex-col items-end">
                            <span style={{ color: 'var(--text-muted)', fontSize: '10px' }}>PREV</span>
                            <span style={{ color: 'var(--text-secondary)' }}>{ev.previous || '—'}</span>
                          </div>
                          <div className="flex flex-col items-end">
                            <span style={{ color: 'var(--text-muted)', fontSize: '10px' }}>ACT</span>
                            <span className="font-bold" style={{ color: ev.actual ? 'var(--accent)' : 'var(--text-muted)' }}>
                              {ev.actual || 'Pending'}
                            </span>
                          </div>
                        </div>
                      </div>
                      )
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Right Column: Monthly Calendar Grid & Filters Card */}
        <div className="space-y-6">
          {/* Monthly Calendar Grid */}
          <div className="p-4 rounded-xl space-y-4" style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-subtle)' }}>
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                {monthNames[currentMonth]} {currentYear}
              </h3>
              <div className="flex items-center gap-1">
                <button
                  onClick={prevMonth}
                  aria-label="Previous month"
                  className="p-1.5 rounded-lg hover:opacity-85 transition-opacity"
                  style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)' }}
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  onClick={nextMonth}
                  aria-label="Next month"
                  className="p-1.5 rounded-lg hover:opacity-85 transition-opacity"
                  style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)' }}
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Weekday headers */}
            <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-semibold" style={{ color: 'var(--text-muted)' }}>
              <span>Su</span><span>Mo</span><span>Tu</span><span>We</span><span>Th</span><span>Fr</span><span>Sa</span>
            </div>

            {/* Days grid */}
            <div className="grid grid-cols-7 gap-1 text-center text-xs">
              {calendarDays.map((d, idx) => {
                const isToday = d.dateStr === todayStr
                const isSelected = d.dateStr === selectedDateFilter
                return (
                  <button
                    key={idx}
                    onClick={() => setSelectedDateFilter(isSelected ? null : d.dateStr)}
                    aria-pressed={isSelected}
                    aria-label={`${d.dateStr}${d.hasEvent ? ', has events' : ''}`}
                    className={`relative p-2 rounded-lg flex flex-col items-center justify-center transition-all ${
                      d.isCurrentMonth ? '' : 'opacity-30'
                    }`}
                    style={{
                      backgroundColor: isSelected ? 'var(--accent-pill)' : isToday ? 'var(--bg-elevated)' : 'transparent',
                      color: isSelected ? 'var(--accent-bright)' : d.isCurrentMonth ? 'var(--text-primary)' : 'var(--text-muted)',
                      border: isToday ? '1px solid var(--accent)' : '1px solid transparent',
                    }}
                  >
                    <span>{d.dayNum}</span>
                    {d.hasEvent && (
                      <span
                        className="absolute bottom-1 w-1 h-1 rounded-full"
                        style={{
                          backgroundColor: isSelected
                            ? 'var(--accent-bright)'
                            : d.maxImportance >= 85
                            ? 'var(--danger)'
                            : d.maxImportance >= 70
                            ? 'var(--amber)'
                            : 'var(--accent)',
                        }}
                      />
                    )}
                  </button>
                )
              })}
            </div>
          </div>

          {/* Filters Card */}
          <div className="p-4 rounded-xl space-y-4" style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-subtle)' }}>
            <div className="flex items-center justify-between pb-2" style={{ borderBottom: '1px solid var(--border-subtle)' }}>
              <div className="flex items-center gap-2 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                <Filter className="w-4 h-4" style={{ color: 'var(--accent)' }} />
                <span>Filters</span>
              </div>
              <button
                onClick={toggleAllCategories}
                className="text-xs hover:underline"
                style={{ color: 'var(--accent)' }}
              >
                {selectedCategories.length === CATEGORIES.length ? 'Deselect All' : 'Select All'}
              </button>
            </div>

            {/* Live Releases Only Toggle */}
            <label className="flex items-center justify-between p-2.5 rounded-lg cursor-pointer transition-colors" style={{ backgroundColor: 'var(--bg-elevated)' }}>
              <div className="flex items-center gap-2">
                <Radio className="w-4 h-4" style={{ color: 'var(--accent)' }} />
                <span className="text-xs font-medium" style={{ color: 'var(--text-primary)' }}>Live releases only</span>
              </div>
              <input
                type="checkbox"
                checked={liveOnly}
                onChange={(e) => setLiveOnly(e.target.checked)}
                className="w-4 h-4 accent-green-500 rounded cursor-pointer"
              />
            </label>

            {/* Categories Checkboxes */}
            <div className="space-y-2 pt-1">
              <span className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                Categories
              </span>
              <div className="space-y-1.5">
                {CATEGORIES.map((cat) => {
                  const checked = selectedCategories.includes(cat)
                  return (
                    <label
                      key={cat}
                      onClick={() => toggleCategory(cat)}
                      className="flex items-center justify-between p-2 rounded-lg cursor-pointer transition-colors hover:opacity-90"
                      style={{ backgroundColor: 'var(--bg-elevated)' }}
                    >
                      <span className="text-xs" style={{ color: 'var(--text-primary)' }}>{cat}</span>
                      <div
                        className="w-4 h-4 rounded flex items-center justify-center transition-colors"
                        style={{
                          backgroundColor: checked ? 'var(--accent)' : 'transparent',
                          border: checked ? 'none' : '1px solid var(--border-strong)',
                        }}
                      >
                        {checked && <Check className="w-3 h-3 text-black stroke-[3]" />}
                      </div>
                    </label>
                  )
                })}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
