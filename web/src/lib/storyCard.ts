import type { AlertItem } from '../types'

export const IMPACT_TIP =
  'Impact 0-100, computed per story from source authority, event type, tickers, quantified moves and routine-content penalties.'

export function impactTone(score: number): 'high' | 'medium' | 'low' {
  if (score >= 85) return 'high'
  if (score >= 65) return 'medium'
  return 'low'
}

/** The one-line context, only when it adds something beyond the headline. */
export function whyLine(item: AlertItem): { label: string; text: string } | null {
  const text = (item.short || item.summary || '').trim()
  if (!text || text === item.title) return null
  const titleTokens = new Set(item.title.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean))
  const tokens = text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)
  if (!tokens.length) return null
  const overlap = tokens.filter((t) => titleTokens.has(t)).length / tokens.length
  if (overlap > 0.85) return null
  return { label: item.short ? 'Why it matters' : 'Context', text }
}
