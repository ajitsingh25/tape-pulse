import { trackGaEvent } from './lib/analytics'
import type {
  AlertDetailResponse,
  AlertsResponse,
  CalendarEvent,
  ConvictionResponse,
  CustomFeed,
  DebtResponse,
  DebtTrackerCountry,
  HalvingResponse,
  LiquidationsResponse,
  LiveRelease,
  MarketPulseResponse,
  User,
  UserSettings,
  WorldSignalsResponse,
} from './types'

export const API_BASE = (import.meta.env.VITE_API_BASE || '').replace(/\/+$/, '')

export function getWsUrl(): string {
  if (API_BASE) {
    return API_BASE.replace(/^http/, 'ws') + '/ws/stream'
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
  return `${proto}//${window.location.host}/ws/stream`
}

const TOKEN_KEY = 'tapepulse_session_token'

function getStoredToken(): string | null {
  try {
    return window.localStorage.getItem(TOKEN_KEY)
  } catch {
    return null
  }
}

function setStoredToken(token: string | null): void {
  try {
    if (token) window.localStorage.setItem(TOKEN_KEY, token)
    else window.localStorage.removeItem(TOKEN_KEY)
  } catch {
    // ignore storage errors
  }
}

async function req<T>(url: string, init?: RequestInit): Promise<T> {
  const target = url.startsWith('http') ? url : `${API_BASE}${url}`
  const token = getStoredToken()
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((init?.headers as Record<string, string>) || {}),
  }
  if (token && !headers.Authorization) {
    headers.Authorization = `Bearer ${token}`
  }
  const res = await fetch(target, {
    credentials: 'include',
    ...init,
    headers,
  })
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: res.statusText }))
    throw new Error(err.detail || `Request failed (${res.status})`)
  }
  return res.json() as Promise<T>
}

export const api = {
  me: () => req<{ user: User | null; settings: UserSettings; is_pro?: boolean }>('/api/auth/me'),
  signup: async (email: string, password: string, name?: string) => {
    const res = await req<{ user: User; token?: string }>('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify({ email, password, name }),
    })
    if (res.token) setStoredToken(res.token)
    return res
  },
  login: async (email: string, password: string) => {
    const res = await req<{ user: User; token?: string }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    })
    if (res.token) setStoredToken(res.token)
    return res
  },
  logout: async () => {
    try {
      return await req<{ ok: boolean }>('/api/auth/logout', { method: 'POST' })
    } finally {
      setStoredToken(null)
    }
  },
  togglePro: (enabled: boolean) =>
    req<{ is_pro: boolean; settings: UserSettings }>('/api/auth/upgrade-pro', {
      method: 'POST',
      body: JSON.stringify({ enabled }),
    }),
  billingStatus: () => req<import('./types').BillingStatus>('/api/billing/status'),
  createCheckout: (interval: 'monthly' | 'yearly') =>
    req<{ checkout_url: string; session_id: string }>('/api/billing/checkout', {
      method: 'POST',
      body: JSON.stringify({
        interval,
        success_url: `${window.location.origin}/?billing=success`,
        cancel_url: `${window.location.origin}/?billing=cancelled`,
      }),
    }),
  createBillingPortal: () =>
    req<{ portal_url: string }>('/api/billing/portal', { method: 'POST' }),
  getWebhooks: () => req<{ items: import('./types').AlertWebhook[] }>('/api/webhooks'),
  createWebhook: (payload: {
    name: string
    kind: 'discord' | 'slack' | 'telegram' | 'json'
    url: string
    query: string
    min_importance: number
    event_type?: 'news' | 'liquidation_spike' | 'osint_risk_high'
  }) =>
    req<import('./types').AlertWebhook>('/api/webhooks', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  testWebhook: (id: string) => req<{ ok: boolean; status_code: number }>(`/api/webhooks/${id}/test`, { method: 'POST' }),
  deleteWebhook: (id: string) => req<{ ok: boolean }>(`/api/webhooks/${id}`, { method: 'DELETE' }),
  getApiKeys: () => req<{ items: import('./types').ApiKeyItem[] }>('/api/keys'),
  createApiKey: (name: string) =>
    req<import('./types').ApiKeyItem>('/api/keys', {
      method: 'POST',
      body: JSON.stringify({ name }),
    }),
  deleteApiKey: (id: string) => req<{ ok: boolean }>(`/api/keys/${id}`, { method: 'DELETE' }),
  updateSettings: (patch: Partial<UserSettings>) =>
    req<UserSettings>('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(patch),
    }),
  getFeeds: () => req<{ items: CustomFeed[] }>('/api/feeds'),
  createFeed: (payload: Omit<CustomFeed, 'id'>) =>
    req<CustomFeed>('/api/feeds', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteFeed: (id: string) => req<{ ok: boolean }>(`/api/feeds/${id}`, { method: 'DELETE' }),
  getAlerts: (params: Record<string, string | number | undefined>) => {
    const sp = new URLSearchParams()
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== '') sp.set(k, String(v))
    })
    return req<AlertsResponse>(`/api/alerts?${sp.toString()}`)
  },
  getInShort: (params: { category?: string; country?: string; q?: string; limit?: number }) => {
    const sp = new URLSearchParams()
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== '') sp.set(k, String(v))
    })
    return req<import('./types').InShortResponse>(`/api/in-short?${sp.toString()}`)
  },
  getAlertDetail: (id: string) => req<AlertDetailResponse>(`/api/alerts/${id}`),
  getCalendar: (params: Record<string, string | number | boolean | undefined>) => {
    const sp = new URLSearchParams()
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== '') sp.set(k, String(v))
    })
    return req<{ items: CalendarEvent[]; today: string }>(`/api/calendar?${sp.toString()}`)
  },
  getReleases: () => req<{ items: LiveRelease[] }>('/api/releases'),
  getLiquidations: (params: Record<string, string | number>) => {
    const sp = new URLSearchParams()
    Object.entries(params).forEach(([k, v]) => sp.set(k, String(v)))
    return req<LiquidationsResponse>(`/api/liquidations?${sp.toString()}`)
  },
  getHalving: () => req<HalvingResponse>('/api/bitcoin-halving'),
  getUsDebt: () => req<DebtResponse>('/api/us-debt'),
  getDebtTracker: () => req<DebtTrackerCountry[]>('/api/debt-tracker'),
  getMarketPulse: () => req<MarketPulseResponse>('/api/market-pulse'),
  getQuotes: (symbols: string[]) =>
    req<import('./types').QuotesResponse>(`/api/quotes?symbols=${encodeURIComponent(symbols.join(','))}`),
  getMovers: () => req<import('./types').MoversResponse>('/api/movers'),
  getWorldSignals: () => req<WorldSignalsResponse>('/api/world-signals'),
  getConviction: () => req<ConvictionResponse>('/api/conviction'),
  getAiBrief: (category = 'All', refresh = false, hours = 24) =>
    req<import('./types').AiBriefResponse>(`/api/ai/brief?category=${encodeURIComponent(category)}&refresh=${refresh}&hours=${hours}`),
  getShortsScript: (category = 'All') =>
    req<{ hook: string; body_points: string[]; cta: string; mode: string }>(`/api/ai/shorts-script?category=${encodeURIComponent(category)}`),
  getPlaybook: (refresh = false) =>
    req<import('./types').MarketPlaybookResponse>(`/api/ai/playbook?refresh=${refresh}`),
  trackEvent: (event: string, page = '/', meta: Record<string, unknown> = {}) => {
    trackGaEvent(event, { page_path: page, ...meta })
    req<{ ok: boolean }>('/api/events', {
      method: 'POST',
      body: JSON.stringify({ event, page, meta }),
    }).catch(() => {})
  },
  analyzeAlert: (id: string) => req<import('./types').AiAnalyzeResponse>(`/api/ai/analyze/${id}`, { method: 'POST' }),
  getPerspective: (id: string) => req<import('./types').AiPerspectiveResponse>(`/api/ai/perspective/${id}`, { method: 'POST' }),
  translateAlert: (id: string, lang: string) =>
    req<import('./types').AiTranslateResponse>(`/api/ai/translate/${id}?lang=${encodeURIComponent(lang)}`, { method: 'POST' }),
  askAiFollowup: (body: { question: string; category?: string; alert_id?: string; history?: { q: string; a: string }[] }) =>
    req<import('./types').AiFollowupResponse>('/api/ai/followup', { method: 'POST', body: JSON.stringify(body) }),
  getPulse30d: (q: string, days = 7) =>
    req<import('./types').Pulse30dResponse>(`/api/pulse-30d?q=${encodeURIComponent(q)}&days=${days}`),
  getCatalog: (topic = 'all', q = '') =>
    req<import('./types').CatalogResponse>(`/api/catalog?topic=${encodeURIComponent(topic)}&q=${encodeURIComponent(q)}`),
}

export function formatAge(iso: string, clockMode = false): string {
  const dt = new Date(iso)
  if (clockMode) {
    return dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })
  }
  const diffMin = Math.max(0, Math.floor((Date.now() - dt.getTime()) / 60000))
  if (diffMin < 1) return 'now'
  if (diffMin < 60) return `${diffMin}m`
  const h = Math.floor(diffMin / 60)
  if (h < 24) return `${h}h`
  return `${Math.floor(h / 24)}d`
}

export function formatCompactUsd(v: number): string {
  if (v >= 1e12) return `$${(v / 1e12).toFixed(2)}T`
  if (v >= 1e9) return `$${(v / 1e9).toFixed(2)}B`
  if (v >= 1e6) return `$${(v / 1e6).toFixed(1)}M`
  if (v >= 1e3) return `$${(v / 1e3).toFixed(v >= 1e4 ? 1 : 2)}K`
  return `$${v.toFixed(0)}`
}

/** Percentage already on a 0..100 scale; extra precision below 1%. */
export function formatProbabilityPct(v: number): string {
  if (!Number.isFinite(v)) return '--'
  return `${v < 1 ? v.toFixed(2) : v.toFixed(1)}%`
}
