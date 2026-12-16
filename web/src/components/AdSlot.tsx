import { useEffect, useRef, useState } from 'react'

const ADSENSE_CLIENT = (import.meta.env.VITE_ADSENSE_CLIENT || 'ca-pub-2001020696769058').trim()
// Unit "TapePulse Home Responsive"; override with VITE_ADSENSE_SLOT without a code edit.
const DEFAULT_SLOT = (import.meta.env.VITE_ADSENSE_SLOT || '2173675991').trim()

interface AdSlotProps {
  slot?: string
  format?: 'auto' | 'fluid' | 'horizontal'
  className?: string
}

/**
 * Policy-compliant AdSense container.
 *
 * Placement is the caller's job: this only draws a slim sponsored label and a
 * width-capped responsive unit. It collapses to nothing once AdSense reports
 * the unit unfilled, and caps its height so it can never dominate the wire.
 */
export function AdSlot({ slot, format = 'auto', className = '' }: AdSlotProps) {
  const pushedRef = useRef(false)
  const insRef = useRef<HTMLModElement>(null)
  const [unfilled, setUnfilled] = useState(false)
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

  useEffect(() => {
    const ins = insRef.current
    if (!ins) return
    let timer: number | undefined
    const read = () => {
      const status = ins.getAttribute('data-ad-status') || ''
      // AdSense reports variations such as "unfill-optimized": all mean no ad.
      // Give it a grace period in case a fill lands right after the status is set.
      if (status.startsWith('unfill')) {
        if (timer === undefined) timer = window.setTimeout(() => setUnfilled(true), 4000)
      } else {
        if (timer !== undefined) {
          window.clearTimeout(timer)
          timer = undefined
        }
        if (status === 'filled') setUnfilled(false)
      }
    }
    read()
    const observer = new MutationObserver(read)
    observer.observe(ins, { attributes: true, attributeFilter: ['data-ad-status'] })
    return () => {
      observer.disconnect()
      if (timer !== undefined) window.clearTimeout(timer)
    }
  }, [resolvedSlot])

  if (!ADSENSE_CLIENT || !resolvedSlot || unfilled) return null

  return (
    <div
      className={`ad-slot mx-auto w-full max-w-[728px] overflow-hidden px-2 box-border sm:px-0 ${className}`}
      aria-label="Sponsored market partner placement"
    >
      <div className="mb-1 text-[10px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
        Sponsored
      </div>
      <ins
        ref={insRef}
        className="adsbygoogle block min-h-[100px] max-h-[250px] w-full max-w-full overflow-hidden sm:max-h-[280px]"
        style={{ display: 'block' }}
        data-ad-client={ADSENSE_CLIENT}
        data-ad-slot={resolvedSlot}
        data-ad-format={format}
        data-full-width-responsive="true"
      />
    </div>
  )
}
