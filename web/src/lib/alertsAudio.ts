const WATCHLIST_KEY = 'tapepulse_watchlist_keywords'

export const DEFAULT_WATCHLIST_SUGGESTIONS = ['FOMC', 'CPI', 'BTC', 'NVDA', 'TARIFF', 'OIL', 'FED']

export function loadWatchlistKeywords(): string[] {
  try {
    const raw = localStorage.getItem(WATCHLIST_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.map((x) => String(x).trim().toUpperCase()).filter(Boolean)
  } catch {
    return []
  }
}

export function saveWatchlistKeywords(keywords: string[]): void {
  try {
    localStorage.setItem(WATCHLIST_KEY, JSON.stringify(keywords))
  } catch {
    // ignore storage errors
  }
}

export function matchesWatchlist(text: string, keywords: string[]): string[] {
  if (!keywords.length || !text) return []
  const upper = text.toUpperCase()
  return keywords.filter((kw) => kw && upper.includes(kw))
}

export function playAlertChime(kind: 'breaking' | 'watchlist' | 'release' = 'breaking'): void {
  if (typeof window === 'undefined') return
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!AudioCtx) return
  try {
    const ctx = new AudioCtx()
    const now = ctx.currentTime
    const notes =
      kind === 'watchlist'
        ? [880, 1174.66]
        : kind === 'release'
          ? [659.25, 987.77, 1318.51]
          : [783.99, 1046.5]
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(freq, now + idx * 0.09)
      gain.gain.setValueAtTime(0.001, now + idx * 0.09)
      gain.gain.exponentialRampToValueAtTime(0.09, now + idx * 0.09 + 0.015)
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.09 + 0.16)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(now + idx * 0.09)
      osc.stop(now + idx * 0.09 + 0.18)
    })
    setTimeout(() => {
      ctx.close().catch(() => {})
    }, 600)
  } catch {
    // ignore audio context errors
  }
}

export function notifyBrowser(title: string, body: string): void {
  if (typeof window === 'undefined' || !('Notification' in window)) return
  if (Notification.permission === 'granted') {
    try {
      new Notification(title, { body, icon: '/favicon.svg' })
    } catch {
      // ignore
    }
  }
}

export function speakHeadline(text: string): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window) || !text) return
  try {
    const synth = window.speechSynthesis
    if (synth.pending) return
    const utter = new SpeechSynthesisUtterance(text)
    const voices = synth.getVoices()
    const preferred =
      voices.find((v) => /google us english|samantha|daniel|karen/i.test(v.name) && v.lang.startsWith('en')) ||
      voices.find((v) => v.lang.startsWith('en'))
    if (preferred) utter.voice = preferred
    utter.rate = 1.06
    synth.speak(utter)
  } catch {
    // ignore speech errors
  }
}
