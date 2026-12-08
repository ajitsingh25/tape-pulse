import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Sparkles } from 'lucide-react'
import type { AlertItem } from '../types'

/** Prompt for handing a story to an external assistant (works even if it can't fetch the SPA). */
export function buildAskPrompt(alert: AlertItem): string {
  const lines = [
    'Summarize and analyze this market news item, then help me reason about it.',
    `Title: ${alert.title}`,
  ]
  if (alert.summary && alert.summary !== alert.title) lines.push(`Summary: ${alert.summary}`)
  if (alert.source_name) {
    lines.push(`Source: ${alert.source_name}${alert.source_url ? ` (${alert.source_url})` : ''}`)
  }
  lines.push(`TapePulse: ${window.location.origin}/alert/${alert.id}`)
  return lines.join('\n')
}

interface AskInMenuProps {
  item: AlertItem
  onNotify: (msg: string) => void
  /** Card usage: the menu is portaled to <body> so the card's overflow can't clip it. */
  compact?: boolean
}

/** Hand a story to ChatGPT / Claude, or copy the context. Used on cards and in the alert modal. */
export function AskInMenu({ item, onNotify, compact = false }: AskInMenuProps) {
  const [open, setOpen] = useState(false)
  const [position, setPosition] = useState<{ top: number; right: number } | null>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const prompt = buildAskPrompt(item)
  const iconClass = compact ? 'h-3.5 w-3.5' : 'h-4 w-4'
  const close = () => setOpen(false)

  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node
      if (menuRef.current?.contains(target) || buttonRef.current?.contains(target)) return
      setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const toggle = () => {
    if (!open && buttonRef.current) {
      const rect = buttonRef.current.getBoundingClientRect()
      setPosition({ top: rect.bottom + 4, right: Math.max(8, window.innerWidth - rect.right) })
    }
    setOpen((v) => !v)
  }

  const menu = (
    <div
      ref={menuRef}
      role="menu"
      style={compact ? { position: 'fixed', top: position?.top, right: position?.right } : undefined}
      className={`z-[60] w-44 overflow-hidden rounded-xl border border-[var(--border-strong)] bg-[var(--bg-card)] text-xs shadow-[var(--shadow-elevated)] ${
        compact ? '' : 'absolute right-0 top-full mt-1'
      }`}
    >
      <a
        role="menuitem"
        href={`https://chatgpt.com/?hints=search&q=${encodeURIComponent(prompt)}`}
        target="_blank"
        rel="noreferrer"
        onClick={close}
        className="block px-3 py-2 text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
      >
        Ask in ChatGPT
      </a>
      <a
        role="menuitem"
        href={`https://claude.ai/new?q=${encodeURIComponent(prompt)}`}
        target="_blank"
        rel="noreferrer"
        onClick={close}
        className="block px-3 py-2 text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
      >
        Ask in Claude
      </a>
      <button
        role="menuitem"
        type="button"
        onClick={() => {
          navigator.clipboard
            .writeText(prompt)
            .then(() => onNotify('Context copied'))
            .catch(() => onNotify('Copy failed'))
          close()
        }}
        className="block w-full px-3 py-2 text-left text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
      >
        Copy context
      </button>
    </div>
  )

  return (
    <div className={compact ? 'relative' : 'relative'} onClick={(e) => e.stopPropagation()}>
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={toggle}
        aria-label="Ask in an AI assistant"
        title="Ask in ChatGPT or Claude"
        className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
      >
        <Sparkles className={iconClass} />
      </button>
      {open && position && compact
        ? createPortal(menu, document.body)
        : open
        ? menu
        : null}
    </div>
  )
}
