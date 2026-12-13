/* Google Analytics 4 (GA4) + TapePulse product analytics helper. */

declare global {
  interface Window {
    dataLayer?: unknown[]
    gtag?: (...args: unknown[]) => void
    adsbygoogle?: unknown[]
  }
}

const GA_ID = (import.meta.env.VITE_GA_MEASUREMENT_ID || 'G-GSQ1JXJ8ZR').trim()
let gaInitialized = false

export function initAnalytics(): void {
  if (!GA_ID || gaInitialized || typeof document === 'undefined') return
  gaInitialized = true

  if (typeof window.gtag === 'function') return

  window.dataLayer = window.dataLayer || []
  window.gtag = function gtag(...args: unknown[]) {
    window.dataLayer?.push(args)
  }
  window.gtag('js', new Date())
  window.gtag('config', GA_ID, { send_page_view: false })

  const script = document.createElement('script')
  script.async = true
  script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(GA_ID)}`
  document.head.appendChild(script)
}

export function trackPageView(path: string, title?: string): void {
  if (GA_ID && window.gtag) {
    window.gtag('event', 'page_view', {
      page_path: path,
      page_title: title || document.title,
    })
  }
}

export function trackGaEvent(name: string, params: Record<string, unknown> = {}): void {
  if (GA_ID && window.gtag) {
    window.gtag('event', name, params)
  }
}
