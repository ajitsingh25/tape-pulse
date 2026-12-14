import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react'
import { api, getWsUrl } from './api'
import { initAnalytics, trackPageView } from './lib/analytics'
import { AlertModal } from './components/AlertModal'
import {
  AuthModal,
  NewFeedModal,
  ProModal,
  QuerySyntaxModal,
  SettingsModal,
} from './components/Modals'
import { NewsTerminalPage } from './components/NewsTerminalPage'
import { Shell } from './components/Shell'
import type { AlertItem, CustomFeed, LiquidationRow, RouteKey, User, UserSettings } from './types'

const EconomicCalendarPage = lazy(() => import('./components/EconomicCalendarPage').then((m) => ({ default: m.EconomicCalendarPage })))
const PlaybookPage = lazy(() => import('./components/PlaybookPage').then((m) => ({ default: m.PlaybookPage })))
const LiveReleasesPage = lazy(() => import('./components/LiveReleasesPage').then((m) => ({ default: m.LiveReleasesPage })))
const LiquidationsPage = lazy(() => import('./components/LiquidationsPage').then((m) => ({ default: m.LiquidationsPage })))
const BitcoinHalvingPage = lazy(() => import('./components/BitcoinHalvingPage').then((m) => ({ default: m.BitcoinHalvingPage })))
const UsDebtPage = lazy(() => import('./components/UsDebtPage').then((m) => ({ default: m.UsDebtPage })))
const DebtTrackerPage = lazy(() => import('./components/DebtTrackerPage').then((m) => ({ default: m.DebtTrackerPage })))
const AboutPage = lazy(() => import('./components/AboutPage').then((m) => ({ default: m.AboutPage })))

const SITE_ORIGIN = 'https://tape-pulse.vercel.app'

const ROUTE_SEO: Record<RouteKey, { title: string; description: string; path: string }> = {
  terminal: {
    title: 'TapePulse — Real-Time Global News & Market Intelligence',
    description: 'Real-time global news wire from 84 verified sources around the world, plus economic calendars, live releases, liquidation heatmaps, and AI market briefs.',
    path: '/',
  },
  playbook: {
    title: 'Cross-Signal Market Playbook — TapePulse',
    description: 'AI synthesis of live prices, Polymarket odds, liquidation skew, macro catalysts and breaking headlines into a daily market playbook.',
    path: '/playbook',
  },
  'economic-calendar': {
    title: 'Economic Calendar — TapePulse',
    description: 'Upcoming and released macro events with forecast, previous and actual prints, filterable by country and category.',
    path: '/economic-calendar',
  },
  releases: {
    title: 'Live Macro Releases — TapePulse',
    description: 'Real-time macro indicator releases with actual vs forecast deltas from BLS and scheduled prints.',
    path: '/releases',
  },
  liquidations: {
    title: 'Crypto Liquidations Heatmap — TapePulse',
    description: '24h crypto futures liquidation totals, asset and exchange heatmaps, and a live OKX/Bybit liquidation stream.',
    path: '/liquidations',
  },
  'bitcoin-halving': {
    title: 'Bitcoin Halving Countdown — TapePulse',
    description: 'Live countdown to the next Bitcoin halving, cycle progress, BTC price and recent mined blocks.',
    path: '/bitcoin-halving',
  },
  'debt-tracker': {
    title: 'Global Sovereign Debt Tracker — TapePulse',
    description: 'Debt-to-GDP, estimated sovereign debt and risk tiers for the top 15 GDP economies (IMF WEO, World Bank).',
    path: '/debt-tracker',
  },
  'us-debt': {
    title: 'US National Debt Clock — TapePulse',
    description: 'Live US national debt and fiscal-year spending counters with Treasury debt reports and historical context.',
    path: '/us-debt',
  },
  about: {
    title: 'About TapePulse — Real-Time Market & Macro Wire',
    description: 'What TapePulse is, where its public data comes from, what it computes, and how to reach the team or the API.',
    path: '/about',
  },
}

/** Theme already applied to <html> before first paint by /theme-init.js. */
function initialTheme(): 'dark' | 'light' {
  if (typeof document === 'undefined') return 'dark'
  return document.documentElement.classList.contains('light') ? 'light' : 'dark'
}

const DEFAULT_SETTINGS: UserSettings = {  uppercase_headlines: false,
  compact_view: false,
  grouped_alerts: true,
  clock_times: false,
  show_share: true,
  highlight_threshold: 88,
  theme: 'dark',
  pro_preview: false,
  visible_tabs: ['All', 'Finance', 'Crypto', 'Tech', 'Energy', 'Politics'],
}

function parseLocation(): { route: RouteKey; alertId: string | null } {
  const path = window.location.pathname
  if (path.startsWith('/alert/')) {
    const id = path.slice('/alert/'.length).split('/')[0] || null
    return { route: 'terminal', alertId: id }
  }
  if (path === '/playbook') return { route: 'playbook', alertId: null }
  if (path === '/economic-calendar') return { route: 'economic-calendar', alertId: null }
  if (path === '/releases') return { route: 'releases', alertId: null }
  if (path === '/liquidations') return { route: 'liquidations', alertId: null }
  if (path === '/bitcoin-halving') return { route: 'bitcoin-halving', alertId: null }
  if (path === '/us-debt') return { route: 'us-debt', alertId: null }
  if (path === '/debt-tracker') return { route: 'debt-tracker', alertId: null }
  if (path === '/about') return { route: 'about', alertId: null }
  return { route: 'terminal', alertId: null }
}

const ROUTE_PATHS: Record<RouteKey, string> = {
  terminal: '/',
  playbook: '/playbook',
  'economic-calendar': '/economic-calendar',
  releases: '/releases',
  liquidations: '/liquidations',
  'bitcoin-halving': '/bitcoin-halving',
  'us-debt': '/us-debt',
  'debt-tracker': '/debt-tracker',
  about: '/about',
}

export function App() {
  const initial = parseLocation()
  const [route, setRoute] = useState<RouteKey>(initial.route)
  const [selectedAlertId, setSelectedAlertId] = useState<string | null>(initial.alertId)
  const [visibleAlertIds, setVisibleAlertIds] = useState<string[]>([])
  const [user, setUser] = useState<User | null>(null)
  const [settings, setSettings] = useState<UserSettings>(() => ({ ...DEFAULT_SETTINGS, theme: initialTheme() }))
  const [customFeeds, setCustomFeeds] = useState<CustomFeed[]>([])
  const [liveAlerts, setLiveAlerts] = useState<AlertItem[]>([])
  const [liveLiqs, setLiveLiqs] = useState<LiquidationRow[]>([])
  const [wsStatus, setWsStatus] = useState<'connecting' | 'connected' | 'offline'>('connecting')
  const [authMode, setAuthMode] = useState<'login' | 'signup' | null>(null)
  const [showSettings, setShowSettings] = useState(false)
  const [showPro, setShowPro] = useState(false)
  const [showQueryHelp, setShowQueryHelp] = useState(false)
  const [showNewFeed, setShowNewFeed] = useState(false)
  const [toast, setToast] = useState<string | null>(null)
  const [externalFilter, setExternalFilter] = useState<string>('')
  // Refs so the long-lived WebSocket effect always reads current values.
  const notifyEnabledRef = useRef(false)
  const notifiedIdsRef = useRef<Set<string>>(new Set())
  const settingsRequestRef = useRef(0)

  useEffect(() => {
    initAnalytics()
  }, [])

  // Keep the document head in sync per route (SEO + AI/social crawlers).
  useEffect(() => {
    const seo = ROUTE_SEO[route]
    const path = selectedAlertId ? `/alert/${selectedAlertId}` : seo.path
    document.title = seo.title
    trackPageView(path, seo.title)
    const setMeta = (selector: string, attr: 'name' | 'property', key: string, content: string) => {
      let el = document.head.querySelector<HTMLMetaElement>(selector)
      if (!el) {
        el = document.createElement('meta')
        el.setAttribute(attr, key)
        document.head.appendChild(el)
      }
      el.setAttribute('content', content)
    }
    setMeta('meta[name="description"]', 'name', 'description', seo.description)
    setMeta('meta[property="og:title"]', 'property', 'og:title', seo.title)
    setMeta('meta[property="og:description"]', 'property', 'og:description', seo.description)
    setMeta('meta[property="og:url"]', 'property', 'og:url', `${SITE_ORIGIN}${path}`)
    let canonical = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]')
    if (!canonical) {
      canonical = document.createElement('link')
      canonical.rel = 'canonical'
      document.head.appendChild(canonical)
    }
    canonical.setAttribute('href', `${SITE_ORIGIN}${path}`)
  }, [route, selectedAlertId])

  const notify = useCallback((msg: string) => {
    setToast(msg)
    window.setTimeout(() => {
      setToast((cur) => (cur === msg ? null : cur))
    }, 2800)
  }, [])

  const refreshSession = useCallback(async () => {
    try {
      const res = await api.me()
      setUser(res.user)
      setSettings(res.settings)
      if (res.user) {
        const f = await api.getFeeds()
        setCustomFeeds(f.items)
      } else {
        setCustomFeeds([])
      }
    } catch {
      // ignore initial offline error
    }
  }, [])

  useEffect(() => {
    refreshSession()
  }, [refreshSession])

  // Apply theme class to <html> and remember it for the pre-paint script.
  useEffect(() => {
    const html = document.documentElement
    if (!html.classList.contains(settings.theme)) {
      html.classList.remove('dark', 'light')
      html.classList.add(settings.theme)
    }
    try {
      localStorage.setItem('tp-theme', settings.theme)
    } catch {
      // ignore storage errors
    }
  }, [settings.theme])

  // Browser back/forward sync
  useEffect(() => {
    const onPop = () => {
      const parsed = parseLocation()
      setRoute(parsed.route)
      setSelectedAlertId(parsed.alertId)
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  // Desktop notifications: permission may only be requested from a user
  // gesture (browsers block automatic prompts), and the state must be visible.
  const [notifyPermission, setNotifyPermission] = useState<NotificationPermission | 'unsupported'>(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported'
    return Notification.permission
  })
  const [notifyPref, setNotifyPref] = useState(() => {
    try {
      return localStorage.getItem('tp-notify') === '1'
    } catch {
      return false
    }
  })
  useEffect(() => {
    notifyEnabledRef.current = notifyPermission === 'granted' && notifyPref
  }, [notifyPermission, notifyPref])

  const toggleNotifications = async () => {
    if (notifyPermission === 'unsupported') {
      notify('This browser does not support desktop notifications')
      return
    }
    if (notifyPermission === 'denied') {
      notify('Notifications are blocked in the browser settings')
      return
    }
    let permission: NotificationPermission = notifyPermission as NotificationPermission
    if (permission === 'default') {
      permission = await Notification.requestPermission()
      setNotifyPermission(permission)
    }
    if (permission !== 'granted') {
      notify('Notification permission was not granted')
      return
    }
    const next = !notifyPref
    setNotifyPref(next)
    try {
      localStorage.setItem('tp-notify', next ? '1' : '0')
    } catch {
      // ignore storage errors
    }
    notify(next ? 'Desktop notifications enabled' : 'Desktop notifications disabled')
  }

  // WebSocket live stream. Reconnect when identity or plan changes: the server
  // decides Pro access at handshake time, so a socket opened before login would
  // never receive alert frames.
  const wsKey = `${user?.id ?? 'anon'}:${Boolean(user?.is_pro || settings.pro_preview)}`
  useEffect(() => {
    const wsUrl = getWsUrl()
    let ws: WebSocket | null = null
    let closed = false

    let attempt = 0
    const connect = () => {
      if (closed) return
      setWsStatus('connecting')
      ws = new WebSocket(wsUrl)
      ws.onopen = () => {
        attempt = 0
        setWsStatus('connected')
      }
      ws.onclose = () => {
        setWsStatus('offline')
        if (!closed) {
          // Exponential backoff (2s → 30s) instead of hammering a down backend.
          const delay = Math.min(30_000, 2000 * 2 ** attempt)
          attempt += 1
          window.setTimeout(connect, delay)
        }
      }
      ws.onerror = () => setWsStatus('offline')
      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(evt.data)
          if (msg.type === 'alert' && msg.data) {
            const alert = msg.data as AlertItem
            setLiveAlerts((prev) => [alert, ...prev].slice(0, 20))
            // Desktop notification for breaking alerts
            if (
              notifyEnabledRef.current &&
              alert.importance_overall >= 70 &&
              !notifiedIdsRef.current.has(alert.id)
            ) {
              notifiedIdsRef.current.add(alert.id)
              const shown = new Notification(`${alert.source_name} — ${alert.importance_overall}/100`, {
                body: alert.title,
                icon: '/favicon.svg',
                tag: alert.id,
              })
              shown.onclick = () => window.focus()
            }
          } else if (msg.type === 'liquidation' && msg.data) {
            setLiveLiqs((prev) => [msg.data as LiquidationRow, ...prev].slice(0, 30))
          }
        } catch {
          // ignore parse error
        }
      }
    }
    connect()

    return () => {
      closed = true
      if (ws) ws.close()
    }
  }, [wsKey])

  const navigate = (next: RouteKey) => {
    setRoute(next)
    setSelectedAlertId(null)
    window.history.pushState({}, '', ROUTE_PATHS[next])
    window.scrollTo({ top: 0 })
  }

  const openAlert = (id: string) => {
    setSelectedAlertId(id)
    window.history.pushState({}, '', `/alert/${id}`)
  }

  const closeAlert = () => {
    setSelectedAlertId(null)
    // Replace, not push: otherwise Back reopens the alert that was just closed.
    window.history.replaceState({}, '', ROUTE_PATHS[route])
  }

  const saveSettings = async (patch: Partial<UserSettings>) => {
    const requestId = ++settingsRequestRef.current
    const next = await api.updateSettings(patch)
    // Only the latest save may write state; older responses can resolve later.
    if (requestId === settingsRequestRef.current) setSettings(next)
  }

  const togglePro = async (enabled: boolean) => {
    try {
      const res = await api.togglePro(enabled)
      setSettings(res.settings)
      if (user) {
        setUser({ ...user, is_pro: res.is_pro })
      }
      notify(res.is_pro ? 'Pro real-time mode activated' : 'Switched back to Free Tier (5 min delay)')
    } catch (e) {
      // Production rejects the direct toggle; surface it instead of failing silently.
      notify(e instanceof Error ? e.message : 'Pro upgrade unavailable')
    }
  }

  const isPro = Boolean(user?.is_pro || settings.pro_preview)

  return (
    <>
      <Shell
        route={route}
        onNavigate={navigate}
        theme={settings.theme}
        onToggleTheme={() => {
          const next = settings.theme === 'dark' ? 'light' : 'dark'
          // Optimistic: the theme should flip instantly, not after a round-trip.
          setSettings((s) => ({ ...s, theme: next }))
          saveSettings({ theme: next }).catch(() => {
            setSettings((s) => ({ ...s, theme: next === 'dark' ? 'light' : 'dark' }))
            notify('Theme could not be saved')
          })
        }}
        user={user}
        isPro={isPro}
        onOpenAuth={(m) => setAuthMode(m)}
        onLogout={async () => {
          await api.logout()
          await refreshSession()
          notify('Logged out')
        }}
        onOpenSettings={() => setShowSettings(true)}
        onOpenPro={() => {
          api.trackEvent('pro_modal_open', window.location.pathname)
          setShowPro(true)
        }}
        onNotify={notify}
        notificationsEnabled={notifyPermission === 'granted' && notifyPref}
        onToggleNotifications={toggleNotifications}
      >
        {route === 'terminal' && (
          <NewsTerminalPage
            settings={settings}
            user={user}
            isPro={isPro}
            customFeeds={customFeeds}
            liveIncoming={liveAlerts}
            wsStatus={wsStatus}
            onSelectAlert={openAlert}
            onOpenPro={() => {
              api.trackEvent('pro_modal_open', window.location.pathname)
              setShowPro(true)
            }}
            onOpenAuth={(m) => setAuthMode(m)}
            onOpenQueryHelp={() => setShowQueryHelp(true)}
            onOpenNewFeed={() => setShowNewFeed(true)}
            onOpenFullCalendar={() => navigate('economic-calendar')}
            onOpenPlaybook={() => {
              api.trackEvent('playbook_open', window.location.pathname)
              navigate('playbook')
            }}
            onNotify={notify}
            externalFilterQuery={externalFilter}
            onClearExternalFilter={() => setExternalFilter('')}
            onVisibleAlertIds={setVisibleAlertIds}
          />
        )}
        {route !== 'terminal' && (
          <Suspense fallback={<div className="p-8 text-center text-xs text-[var(--text-muted)]">Loading view…</div>}>
            {route === 'playbook' && <PlaybookPage />}
            {route === 'economic-calendar' && <EconomicCalendarPage />}
            {route === 'releases' && <LiveReleasesPage isPro={isPro} onOpenPro={() => setShowPro(true)} />}
            {route === 'liquidations' && (
              <LiquidationsPage
                isPro={isPro}
                liveLiquidations={liveLiqs}
                onOpenPro={() => setShowPro(true)}
              />
            )}
            {route === 'bitcoin-halving' && <BitcoinHalvingPage />}
            {route === 'us-debt' && <UsDebtPage />}
            {route === 'debt-tracker' && <DebtTrackerPage />}
            {route === 'about' && <AboutPage />}
          </Suspense>
        )}
      </Shell>

      <AlertModal
        alertId={selectedAlertId}
        isPro={isPro}
        onClose={closeAlert}
        onSelectAlert={openAlert}
        onOpenPro={() => setShowPro(true)}
        onPrev={(() => {
          const idx = selectedAlertId ? visibleAlertIds.indexOf(selectedAlertId) : -1
          return idx > 0 ? () => openAlert(visibleAlertIds[idx - 1]) : undefined
        })()}
        onNext={(() => {
          const idx = selectedAlertId ? visibleAlertIds.indexOf(selectedAlertId) : -1
          return idx >= 0 && idx < visibleAlertIds.length - 1 ? () => openAlert(visibleAlertIds[idx + 1]) : undefined
        })()}
        onFilterTopic={(q) => {
          setExternalFilter(q)
          setRoute('terminal')
        }}
        onNotify={notify}
      />

      <SettingsModal
        open={showSettings}
        onClose={() => setShowSettings(false)}
        settings={settings}
        user={user}
        isPro={isPro}
        onSave={saveSettings}
        onOpenAuth={(m) => setAuthMode(m)}
        onTogglePro={togglePro}
      />

      <AuthModal
        mode={authMode}
        onClose={() => setAuthMode(null)}
        onSuccess={async () => {
          await refreshSession()
          notify('Signed in')
        }}
      />

      <ProModal
        open={showPro}
        onClose={() => setShowPro(false)}
        user={user}
        isPro={isPro}
        onOpenAuth={(m) => {
          setShowPro(false)
          setAuthMode(m)
        }}
        onTogglePro={togglePro}
        onNotify={notify}
      />

      <QuerySyntaxModal open={showQueryHelp} onClose={() => setShowQueryHelp(false)} />

      <NewFeedModal
        open={showNewFeed}
        onClose={() => setShowNewFeed(false)}
        user={user}
        onOpenAuth={(m) => setAuthMode(m)}
        onCreate={async (payload) => {
          const created = await api.createFeed(payload)
          setCustomFeeds((prev) => [created, ...prev])
          notify(`Saved feed "${created.name}"`)
        }}
      />

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 right-5 z-50 rounded-full border border-[var(--accent-border)] bg-[var(--bg-elevated)] px-4 py-2 text-xs font-semibold text-[var(--accent-bright)] shadow-lg"
        >
          {toast}
        </div>
      )}
    </>
  )
}

export default App
