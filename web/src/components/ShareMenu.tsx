import { useEffect, useRef, useState } from 'react'
import { Link2, Share2 } from 'lucide-react'

const SITE_URL = 'https://tape-pulse.vercel.app/'

export function getAlertShareUrl(alertId: string): string {
  // Always share the public site URL, never the API host.
  const origin = typeof window !== 'undefined' && /^https?:/.test(window.location.origin)
    ? window.location.origin
    : SITE_URL.replace(/\/$/, '')
  return `${origin}/alert/${encodeURIComponent(alertId)}`
}

/** Header share affordance for the site itself: X, LinkedIn or copy link. */
export function ShareLinks({ onNotify }: { onNotify: (msg: string) => void }) {
  const xUrl = `https://twitter.com/intent/tweet?url=${encodeURIComponent(SITE_URL)}&text=${encodeURIComponent('TapePulse — Real-Time Global News & Market Intelligence')}`
  const linkedInUrl = `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(SITE_URL)}`

  return (
    <div className="hidden sm:flex items-center gap-0.5 text-[11px] font-semibold text-[var(--text-muted)]">
      <a
        href={xUrl}
        target="_blank"
        rel="noreferrer"
        aria-label="Share TapePulse on X"
        title="Share on X"
        className="rounded-lg px-2 py-1 hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
      >
        X
      </a>
      <a
        href={linkedInUrl}
        target="_blank"
        rel="noreferrer"
        aria-label="Share TapePulse on LinkedIn"
        title="Share on LinkedIn"
        className="rounded-lg px-2 py-1 hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
      >
        LinkedIn
      </a>
      <button
        type="button"
        onClick={() => {
          navigator.clipboard
            .writeText(SITE_URL)
            .then(() => onNotify('Link copied'))
            .catch(() => onNotify(SITE_URL))
        }}
        aria-label="Copy TapePulse link"
        title="Copy link"
        className="rounded-lg p-1.5 hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
      >
        <Link2 className="h-3.5 w-3.5" />
      </button>
    </div>
  )
}

/** Per-story multi-platform share menu (X, LinkedIn, WhatsApp, Telegram, Copy Link). */
export function AlertShareMenu({
  alertId,
  title,
  onNotify,
  size = 'sm',
}: {
  alertId: string
  title: string
  onNotify: (msg: string) => void
  size?: 'sm' | 'md'
}) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDocClick = (ev: globalThis.MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(ev.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', onDocClick)
    return () => document.removeEventListener('mousedown', onDocClick)
  }, [open])

  const shareUrl = getAlertShareUrl(alertId)
  const xUrl = `https://twitter.com/intent/tweet?url=${encodeURIComponent(shareUrl)}&text=${encodeURIComponent(title)}`
  const liUrl = `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(shareUrl)}`
  const waUrl = `https://wa.me/?text=${encodeURIComponent(`${title} ${shareUrl}`)}`
  const tgUrl = `https://t.me/share/url?url=${encodeURIComponent(shareUrl)}&text=${encodeURIComponent(title)}`
  const iconCls = size === 'md' ? 'h-4 w-4' : 'h-3.5 w-3.5'

  return (
    <div ref={rootRef} className="relative inline-flex" onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        aria-expanded={open}
        aria-label={`Share ${title}`}
        title="Share story"
        onClick={(e) => {
          e.stopPropagation()
          setOpen((v) => !v)
        }}
        className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
      >
        <Share2 className={iconCls} />
      </button>
      {open && (
        <div className="absolute right-0 bottom-full mb-1.5 w-44 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-app)] p-1.5 shadow-2xl z-50 text-xs">
          <a
            href={xUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setOpen(false)}
            className="flex items-center justify-between rounded-lg px-2.5 py-1.5 font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
          >
            <span>Share on X</span>
            <span className="text-[10px] text-[var(--text-muted)]">↗</span>
          </a>
          <a
            href={liUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setOpen(false)}
            className="flex items-center justify-between rounded-lg px-2.5 py-1.5 font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
          >
            <span>LinkedIn</span>
            <span className="text-[10px] text-[var(--text-muted)]">↗</span>
          </a>
          <a
            href={waUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setOpen(false)}
            className="flex items-center justify-between rounded-lg px-2.5 py-1.5 font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
          >
            <span>WhatsApp</span>
            <span className="text-[10px] text-[var(--text-muted)]">↗</span>
          </a>
          <a
            href={tgUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setOpen(false)}
            className="flex items-center justify-between rounded-lg px-2.5 py-1.5 font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
          >
            <span>Telegram</span>
            <span className="text-[10px] text-[var(--text-muted)]">↗</span>
          </a>
          <button
            type="button"
            onClick={() => {
              setOpen(false)
              navigator.clipboard
                ?.writeText(shareUrl)
                .then(() => onNotify('Story link with preview copied'))
                .catch(() => onNotify(shareUrl))
            }}
            className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 font-medium text-[var(--accent-bright)] hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            <span>Copy Link</span>
            <Link2 className="h-3 w-3" />
          </button>
        </div>
      )}
    </div>
  )
}
