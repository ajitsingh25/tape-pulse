import { useEffect, useRef, useState } from 'react'
import { Bookmark, ChevronLeft, ChevronRight, ExternalLink, Sparkles } from 'lucide-react'
import { formatAge } from '../api'
import { AlertShareMenu } from './ShareMenu'
import type { AlertItem } from '../types'

interface ShortsReaderProps {
  items: AlertItem[]
  savedIds: Set<string>
  clockTimes: boolean
  onSelect: (id: string) => void
  onToggleSave: (e: React.MouseEvent, item: AlertItem) => void
  onNotify: (msg: string) => void
}

export function ShortsReader({
  items,
  savedIds,
  clockTimes,
  onSelect,
  onToggleSave,
  onNotify,
}: ShortsReaderProps) {
  const [index, setIndex] = useState(0)
  const touchStartY = useRef<number | null>(null)
  const touchStartX = useRef<number | null>(null)

  const clampedIdx = Math.min(index, Math.max(0, items.length - 1))
  const item = items[clampedIdx]

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase()
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
        e.preventDefault()
        setIndex((i) => Math.min(items.length - 1, i + 1))
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
        e.preventDefault()
        setIndex((i) => Math.max(0, i - 1))
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [items.length])

  if (!item) {
    return (
      <div className="p-10 text-center text-sm text-[var(--text-muted)]">
        No stories match your current filters.
      </div>
    )
  }

  const imgSrc = item.image_url || item.fallback_image_url || ''
  const isSaved = savedIds.has(item.id)
  const body = (item.short || item.summary || item.title).trim()

  return (
    <div
      className="mx-auto max-w-xl p-4 select-none"
      onTouchStart={(e) => {
        touchStartY.current = e.touches[0].clientY
        touchStartX.current = e.touches[0].clientX
      }}
      onTouchEnd={(e) => {
        if (touchStartY.current === null || touchStartX.current === null) return
        const dy = e.changedTouches[0].clientY - touchStartY.current
        const dx = e.changedTouches[0].clientX - touchStartX.current
        touchStartY.current = null
        touchStartX.current = null
        if (Math.abs(dy) > 45 || Math.abs(dx) > 45) {
          if (dy < -45 || dx < -45) setIndex((i) => Math.min(items.length - 1, i + 1))
          else setIndex((i) => Math.max(0, i - 1))
        }
      }}
    >
      <div className="mb-3 flex items-center justify-between text-xs text-[var(--text-muted)]">
        <span>Swipe or use arrow keys</span>
        <span className="font-semibold tabular-nums">
          {clampedIdx + 1} / {items.length}
        </span>
      </div>

      <article className="overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] shadow-[var(--shadow-card)]">
        {imgSrc && (
          <div className="relative h-56 w-full bg-[var(--bg-elevated)]">
            <img src={imgSrc} alt={item.title} className="h-full w-full object-cover" />
          </div>
        )}

        <div className="space-y-3 p-5">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-bold text-[var(--accent-bright)]">{item.source_name}</span>
            {item.source_bias && (
              <span className="rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]">
                {item.source_bias}
              </span>
            )}
            <span className="text-[var(--text-muted)]">{formatAge(item.published_at, clockTimes)}</span>
            {item.is_breaking && (
              <span className="inline-flex items-center gap-0.5 rounded bg-[var(--amber-pill)] px-1.5 py-0.5 text-[11px] font-bold text-[var(--amber)]">
                <Sparkles className="h-2.5 w-2.5" /> BREAKING
              </span>
            )}
          </div>

          <h2 className="text-lg font-bold leading-snug text-[var(--text-primary)]">
            {item.title}
          </h2>

          <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
            {body}
          </p>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[var(--border-subtle)]">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => onSelect(item.id)}
                className="inline-flex items-center gap-1.5 rounded-full border border-[var(--accent-border)] bg-[var(--accent-pill)] px-3 py-1 text-xs font-semibold text-[var(--accent-bright)] cursor-pointer"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>AI Deep Dive</span>
              </button>
              <button
                type="button"
                onClick={(e) => onToggleSave(e, item)}
                className={`rounded-lg p-1.5 cursor-pointer ${
                  isSaved ? 'text-[var(--accent-bright)]' : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
                aria-label="Save story"
              >
                <Bookmark className={`h-4 w-4 ${isSaved ? 'fill-current' : ''}`} />
              </button>
              <AlertShareMenu alertId={item.id} title={item.title} onNotify={onNotify} size="sm" />
              <a
                href={item.source_url}
                target="_blank"
                rel="noreferrer"
                className="rounded-lg p-1.5 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                aria-label="Read original"
              >
                <ExternalLink className="h-4 w-4" />
              </a>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={clampedIdx === 0}
                onClick={() => setIndex((i) => Math.max(0, i - 1))}
                className="inline-flex items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1 text-xs font-semibold text-[var(--text-primary)] disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                <span>Prev</span>
              </button>
              <button
                type="button"
                disabled={clampedIdx >= items.length - 1}
                onClick={() => setIndex((i) => Math.min(items.length - 1, i + 1))}
                className="inline-flex items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1 text-xs font-semibold text-[var(--text-primary)] disabled:opacity-40 cursor-pointer"
              >
                <span>Next</span>
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      </article>
    </div>
  )
}
