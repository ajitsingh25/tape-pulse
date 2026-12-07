import type {
  AlertDetailResponse,
  AlertsResponse,
  CalendarEvent,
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

async function req<T>(url: string, init?: RequestInit): Promise<T> {
  const target = url.startsWith('http') ? url : `${API_BASE}${url}`
  const res = await fetch(target, {
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
    ...init,
  })
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: res.statusText }))
    throw new Error(err.detail || `Request failed (${res.status})`)
  }
  return res.json() as Promise<T>
}

export const api = {
  me: () => req<{ user: User | null; settings: UserSettings }>('/api/auth/me'),
  signup: (email: string, password: string, name?: string) =>
    req<{ user: User }>('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify({ email, password, name }),
    }),
  login: (email: string, password: string) =>
    req<{ user: User }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  logout: () => req<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
  togglePro: (enabled: boolean) =>
    req<{ is_pro: boolean; settings: UserSettings }>('/api/auth/upgrade-pro', {
      method: 'POST',
      body: JSON.stringify({ enabled }),
    }),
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
  getWorldSignals: () => req<WorldSignalsResponse>('/api/world-signals'),
  getAiBrief: (category = 'All', refresh = false, hours = 24) =>
    req<import('./types').AiBriefResponse>(`/api/ai/brief?category=${encodeURIComponent(category)}&refresh=${refresh}&hours=${hours}`),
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
