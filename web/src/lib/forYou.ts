import type { AlertItem } from '../types'

const PROFILE_KEY = 'tapepulse_for_you_profile'
const MUTED_KEY = 'tapepulse_muted_sources'

interface ForYouProfile {
  categories: Record<string, number>
  sources: Record<string, number>
}

function loadProfile(): ForYouProfile {
  try {
    const raw = localStorage.getItem(PROFILE_KEY)
    if (raw) return JSON.parse(raw) as ForYouProfile
  } catch {
    // ignore
  }
  return { categories: {}, sources: {} }
}

export function recordEngagement(item: AlertItem, weight = 1): void {
  try {
    const p = loadProfile()
    p.categories[item.category] = Math.min(20, (p.categories[item.category] || 0) + weight)
    p.sources[item.source_name] = Math.min(20, (p.sources[item.source_name] || 0) + weight)
    localStorage.setItem(PROFILE_KEY, JSON.stringify(p))
  } catch {
    // ignore
  }
}

export function rankForYou(items: AlertItem[]): AlertItem[] {
  const p = loadProfile()
  const now = Date.now()
  return [...items].sort((a, b) => {
    const score = (x: AlertItem) => {
      const ageHrs = Math.max(0.1, (now - new Date(x.published_at).getTime()) / 3600000)
      const recency = Math.pow(0.5, ageHrs / 10) // 10-hour half-life (Folio)
      const catBoost = 1 + (p.categories[x.category] || 0) * 0.12
      const srcBoost = 1 + (p.sources[x.source_name] || 0) * 0.15
      const imp = 0.6 + (x.importance_overall || 50) / 100
      return recency * catBoost * srcBoost * imp
    }
    return score(b) - score(a)
  })
}

export function loadMutedSources(): string[] {
  try {
    const raw = localStorage.getItem(MUTED_KEY)
    return raw ? (JSON.parse(raw) as string[]) : []
  } catch {
    return []
  }
}

export function saveMutedSources(sources: string[]): void {
  try {
    localStorage.setItem(MUTED_KEY, JSON.stringify(sources))
  } catch {
    // ignore
  }
}

export function estimateReadMinutes(item: AlertItem): number {
  const words = `${item.title} ${item.summary || ''}`.trim().split(/\s+/).length
  return Math.max(1, Math.round(words / 180))
}
