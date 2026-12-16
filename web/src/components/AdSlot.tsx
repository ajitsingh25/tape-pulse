import { useCallback, useEffect, useRef, useState } from 'react'

const ADSENSE_CLIENT = (import.meta.env.VITE_ADSENSE_CLIENT || 'ca-pub-2001020696769058').trim()
// Unit "TapePulse Home Responsive"; override with VITE_ADSENSE_SLOT without a code edit.
const DEFAULT_SLOT = (import.meta.env.VITE_ADSENSE_SLOT || '2173675991').trim()

interface AdSlotProps {
  slot?: string
  format?: 'auto' | 'fluid' | 'horizontal'
  className?: string
}

const UNFILLED_GRACE_MS = 6000

/**
 * Policy-compliant AdSense container.
 *
 * Lifecycle rules (a filled unit must never be removed by a re-render):
 * - `adsbygoogle.push({})` runs exactly once per mounted <ins> element. The
 *   pushed element is tracked by ref, not a boolean, so a remount (new <ins>)
 *   pushes again while React StrictMode's second pass on the same node is a
 *   no-op.
 * - The unit collapses only after a 6s grace period during which the status is
 *   STILL an unfill* status AND there is no ad iframe child, both re-checked at
 *   fire time. A transient "unfilled"/"unfill-optimized" that later fills never
 *   kills the unit; a "filled" status or an iframe cancels the timer.
 * - Placement and sizing are the caller's job; this keeps a slim Sponsored
 *   label, a width cap and a height cap so it cannot dominate the wire.
 */
export function AdSlot({ slot, format = 'auto', className = '' }: AdSlotProps) {
  const insRef = useRef<HTMLModElement | null>(null)
  const pushedInsRef = useRef<HTMLModElement | null>(null)
  const [unfilled, setUnfilled] = useState(false)
  const resolvedSlot = (slot || DEFAULT_SLOT).trim()

  // Ref callback: fires on mount and whenever React swaps the <ins> node.
  // Tracking the element (not a boolean) lets a remount push again for its
  // fresh <ins>, while StrictMode's extra pass on the same node does not.
  const attachIns = useCallback((node: HTMLModElement | null) => {
    insRef.current = node
    if (!node || pushedInsRef.current === node) return
    pushedInsRef.current = node
    setUnfilled(false)
    try {
      window.adsbygoogle = window.adsbygoogle || []
      window.adsbygoogle.push({})
    } catch {
      // AdSense script blocked or not yet loaded; a later remount can retry.
      pushedInsRef.current = null
    }
  }, [])

  useEffect(() => {
    const ins = insRef.current
    if (!ins) return
    let timer: number | undefined

    const hasAdIframe = () => ins.querySelector('iframe') !== null
    const statusIsUnfilled = () => (ins.getAttribute('data-ad-status') || '').startsWith('unfill')

    const evaluate = () => {
      // A filled status or a live iframe is decisive: cancel any pending collapse.
      if (ins.getAttribute('data-ad-status') === 'filled' || hasAdIframe()) {
        if (timer !== undefined) {
          window.clearTimeout(timer)
          timer = undefined
        }
        return
      }
      if (statusIsUnfilled() && timer === undefined) {
        timer = window.setTimeout(() => {
          timer = undefined
          // Re-check at fire time: an iframe or a fill that landed during the
          // grace period must keep the unit mounted.
          if (!statusIsUnfilled() || hasAdIframe()) return
          setUnfilled(true)
        }, UNFILLED_GRACE_MS)
      }
    }

    evaluate()
    // Watch the status attribute and any child iframe insertion/removal.
    const observer = new MutationObserver(evaluate)
    observer.observe(ins, {
      attributes: true,
      attributeFilter: ['data-ad-status'],
      childList: true,
      subtree: true,
    })
    return () => {
      observer.disconnect()
      if (timer !== undefined) window.clearTimeout(timer)
    }
  }, [resolvedSlot, unfilled])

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
        ref={attachIns}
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
