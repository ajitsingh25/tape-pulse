import { useEffect, useRef } from 'react'

const ADSENSE_CLIENT = (import.meta.env.VITE_ADSENSE_CLIENT || 'ca-pub-2001020696769058').trim()
// Unit "TapePulse Home Responsive"; override with VITE_ADSENSE_SLOT without a code edit.
const DEFAULT_SLOT = (import.meta.env.VITE_ADSENSE_SLOT || '2173675991').trim()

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
export function AdSlot({ slot, format = 'auto', className = '' }: AdSlotProps) {
  const pushedRef = useRef(false)
  const resolvedSlot = (slot || DEFAULT_SLOT).trim()

  useEffect(() => {
    // React StrictMode runs effects twice on the same instance: the ref keeps
    // the push to one per mounted <ins> (a second push logs an AdSense error).
    if (!resolvedSlot || pushedRef.current) return
    try {
      window.adsbygoogle = window.adsbygoogle || []
      window.adsbygoogle.push({})
      pushedRef.current = true
    } catch {
      // AdSense script blocked or not yet loaded
    }
  }, [resolvedSlot])

  if (!ADSENSE_CLIENT || !resolvedSlot) return null

  return (
    <div
      className={`min-h-[100px] rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/80 px-4 py-3 ${className}`}
      aria-label="Sponsored market partner placement"
    >
      <div className="mb-1.5 flex items-center justify-between text-[10px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
        <span>Sponsored</span>
        <span>Market Partner</span>
      </div>
      <ins
        className="adsbygoogle block min-h-[100px] w-full"
        style={{ display: 'block' }}
        data-ad-client={ADSENSE_CLIENT}
        data-ad-slot={resolvedSlot}
        data-ad-format={format}
        data-full-width-responsive="true"
      />
    </div>
  )
}
