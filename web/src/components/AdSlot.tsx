import { useEffect, useRef } from 'react'

const ADSENSE_CLIENT = (import.meta.env.VITE_ADSENSE_CLIENT || 'ca-pub-2001020696769058').trim()
const DEFAULT_SLOT = (import.meta.env.VITE_ADSENSE_SLOT || '').trim()

interface AdSlotProps {
  slot?: string
  format?: 'auto' | 'fluid' | 'horizontal'
  className?: string
}

/**
 * Policy-compliant native-styled AdSense container rendered for all users by default.
 * Uses subtle editorial card styling so it integrates naturally into the feed while
 * preserving the required Sponsored label.
 */
export function AdSlot({ slot, format = 'fluid', className = '' }: AdSlotProps) {
  const pushedRef = useRef(false)
  const resolvedSlot = (slot || DEFAULT_SLOT).trim()

  useEffect(() => {
    if (!resolvedSlot || pushedRef.current) return
    try {
      window.adsbygoogle = window.adsbygoogle || []
      window.adsbygoogle.push({})
      pushedRef.current = true
    } catch {
      // AdSense script blocked or not yet loaded
    }
  }, [resolvedSlot])

  if (!ADSENSE_CLIENT) return null

  return (
    <div
      className={`rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/80 px-4 py-3 ${className}`}
      aria-label="Sponsored market partner placement"
    >
      <div className="mb-1.5 flex items-center justify-between text-[10px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
        <span>Sponsored</span>
        <span>Market Partner</span>
      </div>
      {resolvedSlot ? (
        <ins
          className="adsbygoogle block w-full"
          style={{ display: 'block' }}
          data-ad-client={ADSENSE_CLIENT}
          data-ad-slot={resolvedSlot}
          data-ad-format={format}
          data-full-width-responsive="true"
        />
      ) : (
        <div className="flex min-h-[64px] items-center justify-between gap-3 rounded-xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 px-3.5 py-2.5 text-xs text-[var(--text-secondary)]">
          <span>AdSense Auto Ads active ({ADSENSE_CLIENT}) — add VITE_ADSENSE_SLOT for dedicated in-feed placement.</span>
        </div>
      )}
    </div>
  )
}
