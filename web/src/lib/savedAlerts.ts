import type { AlertItem } from '../types'

/** Saved reading list, shared by the terminal and the alert modal. */
export const SAVED_STORAGE_KEY = 'tapepulse_saved_alerts'
export const SAVED_CHANGED_EVENT = 'tapepulse:saved-changed'

export function loadSaved(): AlertItem[] {
  try {
    const raw = localStorage.getItem(SAVED_STORAGE_KEY)
    return raw ? (JSON.parse(raw) as AlertItem[]) : []
  } catch {
    return []
  }
}

export function isSaved(id: string): boolean {
  return loadSaved().some((a) => a.id === id)
}

/** Toggle an alert in the saved list, notify other views, return the new state. */
export function toggleSaved(item: AlertItem): boolean {
  const current = loadSaved()
  const exists = current.some((a) => a.id === item.id)
  const next = exists ? current.filter((a) => a.id !== item.id) : [item, ...current]
  try {
    localStorage.setItem(SAVED_STORAGE_KEY, JSON.stringify(next.slice(0, 100)))
  } catch {
    // ignore storage quota
  }
  window.dispatchEvent(new CustomEvent(SAVED_CHANGED_EVENT))
  return !exists
}
