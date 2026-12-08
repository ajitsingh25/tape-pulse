import { Link2 } from 'lucide-react'

const SITE_URL = 'https://tape-pulse.vercel.app/'

/** Header share affordance for the site itself: X, LinkedIn or copy link. */
export function ShareLinks({ onNotify }: { onNotify: (msg: string) => void }) {
  const xUrl = `https://twitter.com/intent/tweet?url=${encodeURIComponent(SITE_URL)}&text=${encodeURIComponent('TapePulse - real-time market & macro wire')}`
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
