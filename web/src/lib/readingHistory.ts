import type { AlertItem } from '../types'

const HISTORY_KEY = 'tapepulse_read_history'

export interface ReadEntry {
  id: string
  title: string
  category: string
  country: string
  source_name: string
  source_bias: string
  ts: number
}

export function loadReadHistory(): ReadEntry[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export function recordReadStory(item: Pick<AlertItem, 'id' | 'title' | 'category' | 'country' | 'source_name' | 'source_bias'>): void {
  try {
    const current = loadReadHistory().filter((x) => x.id !== item.id)
    const entry: ReadEntry = {
      id: item.id,
      title: item.title,
      category: item.category || 'General',
      country: item.country || 'GLOBAL',
      source_name: item.source_name || 'Unknown',
      source_bias: item.source_bias || 'Center',
      ts: Date.now(),
    }
    localStorage.setItem(HISTORY_KEY, JSON.stringify([entry, ...current].slice(0, 200)))
  } catch {
    // ignore storage quota errors
  }
}

export function clearReadHistory(): void {
  try {
    localStorage.removeItem(HISTORY_KEY)
  } catch {
    // ignore
  }
}
