import { useState, useEffect, useRef, type ReactNode } from 'react'
import { api } from '../api'
import type { RouteKey, User, MarketPulseResponse } from '../types'
import {
  Bell,
  BellOff,
  Terminal,
  Calendar,
  Radio,
  Activity,
  Cpu,
  Landmark,
  DollarSign,
  Sun,
  Moon,
  Settings,
  LogOut,
  Menu,
  X,
  Shield,
  ChevronRight,
  ChevronDown,
  Coffee,
  Compass,
  Zap,
} from 'lucide-react'

interface ShellProps {
  route: RouteKey
  onNavigate: (r: RouteKey) => void
  theme: 'dark' | 'light'
  onToggleTheme: () => void
  user: User | null
  isPro: boolean
  onOpenAuth: (mode: 'login' | 'signup') => void
  onLogout: () => void
  onOpenSettings: () => void
  onOpenPro: () => void
  onNotify: (msg: string) => void
  notificationsEnabled: boolean
  onToggleNotifications: () => void
  children: ReactNode
}


/** Ticker display: indices/FX are points, only dollar-priced assets get $. */
function formatTickerPrice(t: { symbol: string; price: number }): string {
  const price = t.price
  if (t.symbol === 'US10Y') return `${price.toFixed(2)}%`
  if (t.symbol === 'EUR/USD') return price.toFixed(4)
  if (['S&P500', 'NASDAQ', 'VIX', 'DXY'].includes(t.symbol)) {
    return price.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  }
  return `$${price >= 10 ? price.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : price.toFixed(4)}`
}

export function Shell({
  route,
  onNavigate,
  theme,
  onToggleTheme,
  user,
  isPro,
  onOpenAuth,
  onLogout,
  onOpenSettings,
  onOpenPro,
  onNotify: _onNotify,
  notificationsEnabled,
  onToggleNotifications,
  children,
}: ShellProps) {
  const [marketPulse, setMarketPulse] = useState<MarketPulseResponse | null>(null)
  const [pulseError, setPulseError] = useState(false)
  const [pulseNonce, setPulseNonce] = useState(0)
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [macroMenuOpen, setMacroMenuOpen] = useState(false)
  const mobileDialogRef = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const dialog = mobileDialogRef.current
    if (!dialog) return
    if (mobileMenuOpen) {
      if (!dialog.open) dialog.showModal()
    } else if (dialog.open) {
      dialog.close()
    }
  }, [mobileMenuOpen])

  useEffect(() => {
    let mounted = true
    setPulseError(false)
    const fetchPulse = async () => {
      try {
        const data = await api.getMarketPulse()
        if (mounted) setMarketPulse(data)
      } catch {
        if (mounted) setPulseError(true)
      }
    }
    fetchPulse()
    const timer = setInterval(fetchPulse, 30000)
    return () => {
      mounted = false
      clearInterval(timer)
    }
  }, [pulseNonce])

  // Close the Macro Data menu on outside click or Escape.
  useEffect(() => {
    if (!macroMenuOpen) return
    const onDown = (e: PointerEvent) => {
      if (!(e.target as HTMLElement).closest('[data-macro-menu]')) setMacroMenuOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMacroMenuOpen(false)
    }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [macroMenuOpen])

  const primaryNavItems: { key: RouteKey; label: string; icon: any }[] = [
    { key: 'terminal', label: 'News', icon: Terminal },
    { key: 'playbook', label: 'Playbook', icon: Compass },
    { key: 'economic-calendar', label: 'Calendar', icon: Calendar },
    { key: 'releases', label: 'Releases', icon: Radio },
    { key: 'liquidations', label: 'Liquidations', icon: Activity },
  ]
  const macroNavItems: { key: RouteKey; label: string; icon: any }[] = [
    { key: 'debt-tracker', label: 'Global Debt', icon: DollarSign },
    { key: 'us-debt', label: 'US Debt', icon: Landmark },
    { key: 'bitcoin-halving', label: 'BTC Halving', icon: Cpu },
  ]
  const navItems = [...primaryNavItems, ...macroNavItems]
  const isMacroActive = macroNavItems.some((m) => m.key === route)

  const fg = marketPulse?.fear_greed
  const fgColor =
    !fg ? 'bg-zinc-500/20 text-zinc-400 border-zinc-500/30' :
    fg.value < 25 ? 'bg-rose-500/15 text-rose-400 border-rose-500/30' :
    fg.value < 45 ? 'bg-amber-500/15 text-amber-400 border-amber-500/30' :
    fg.value < 55 ? 'bg-yellow-500/15 text-yellow-400 border-yellow-500/30' :
    'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-app)] text-[var(--text-primary)]">
      {/* Top Horizontal Command Navigation Bar */}
      <header className="sticky top-0 z-30 bg-[var(--bg-sidebar)]/80 backdrop-blur-xl border-b border-[var(--border-subtle)]">
        <div className="max-w-[1600px] mx-auto px-4 h-14 flex items-center justify-between gap-4">
          
          {/* Left: Clean Editorial Logo & Wordmark */}
          <button
            type="button"
            onClick={() => onNavigate('terminal')}
            className="flex items-center gap-2.5 cursor-pointer shrink-0"
          >
            <div className="w-8 h-8 rounded-lg bg-[var(--bg-elevated)] border border-[var(--accent-border)] flex items-center justify-center text-[var(--accent-bright)]">
              <svg className="w-4.5 h-4.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                <path strokeLinecap="round" strokeLinejoin="round" d="M3 13h2l3-6 4 12 4-8 3 4h2" />
              </svg>
            </div>
            <span className="hidden font-display font-bold text-xl tracking-tight text-[var(--text-primary)] min-[400px]:inline">
              TapePulse
            </span>
          </button>

          {/* Center (Desktop): Focused finance nav + Macro Data dropdown */}
          <nav className="hidden lg:flex items-center gap-1.5">
            {primaryNavItems.map((item) => {
              const Icon = item.icon
              const active = route === item.key
              return (
                <button
                  key={item.key}
                  type="button"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => {
                    setMacroMenuOpen(false)
                    onNavigate(item.key)
                  }}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[13px] font-medium transition whitespace-nowrap cursor-pointer ${
                    active
                      ? 'bg-[var(--bg-hover)] text-[var(--text-primary)] font-medium'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{item.label}</span>
                </button>
              )
            })}
            <div className="relative" data-macro-menu>
              <button
                type="button"
                aria-expanded={macroMenuOpen}
                aria-haspopup="menu"
                onClick={() => setMacroMenuOpen((v) => !v)}
                className={`flex items-center gap-1 px-3 py-1.5 rounded-full text-[13px] font-medium transition whitespace-nowrap cursor-pointer ${
                  isMacroActive
                    ? 'bg-[var(--bg-hover)] text-[var(--text-primary)] font-medium'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                <span>Macro Data</span>
                <ChevronDown className="w-3.5 h-3.5" />
              </button>
              {macroMenuOpen && (
                <div className="absolute right-0 mt-2 w-44 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-app)] p-1.5 shadow-2xl z-50">
                  {macroNavItems.map((item) => {
                    const Icon = item.icon
                    const active = route === item.key
                    return (
                      <button
                        key={item.key}
                        type="button"
                        aria-current={active ? 'page' : undefined}
                        onClick={() => {
                          setMacroMenuOpen(false)
                          onNavigate(item.key)
                        }}
                        className={`w-full flex items-center gap-2 px-3 py-2 rounded-lg text-[13px] font-semibold transition cursor-pointer ${
                          active
                            ? 'bg-[var(--bg-hover)] text-[var(--text-primary)]'
                            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                        <span>{item.label}</span>
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
          </nav>

          {/* Right: Actions, Pro, Theme, Auth */}
          <div className="flex items-center gap-2 shrink-0">
            <a
              href="https://ko-fi.com/Q4Y02CDHA8"
              target="_blank"
              rel="noopener noreferrer"
              className="hidden items-center gap-1.5 rounded-full border border-sky-500/35 bg-sky-500/15 px-3 py-1 text-[13px] font-semibold text-sky-400 hover:bg-sky-500/25 transition sm:flex lg:hidden min-[1400px]:flex"
              title="Support TapePulse on Ko-fi"
            >
              <Coffee className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Support</span>
            </a>
            {isPro ? (
              <button
                type="button"
                onClick={onOpenPro}
                className="hidden sm:flex lg:hidden items-center gap-1.5 bg-[var(--accent-pill)] border border-[var(--accent-border)] text-[var(--accent-bright)] font-semibold px-2.5 py-1 rounded-full text-[13px] transition cursor-pointer"
              >
                <Shield className="w-3.5 h-3.5" />
                <span>Pro</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onOpenPro}
                className="hidden sm:flex lg:hidden items-center gap-1 bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)] font-semibold px-2.5 py-1 rounded-full text-[13px] transition cursor-pointer"
              >
                <Zap className="w-3.5 h-3.5 text-[var(--amber)]" />
                <span>Pro</span>
              </button>
            )}

            {/* Desktop notifications */}
            <button
              type="button"
              onClick={onToggleNotifications}
              aria-pressed={notificationsEnabled}
              aria-label={notificationsEnabled ? 'Disable desktop notifications' : 'Enable desktop notifications'}
              title={notificationsEnabled ? 'Desktop notifications on' : 'Desktop notifications off'}
              className={`hidden sm:inline-flex p-2 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] transition hover:bg-[var(--bg-hover)] ${
                notificationsEnabled ? 'text-[var(--accent-bright)]' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {notificationsEnabled ? <Bell className="w-4 h-4" /> : <BellOff className="w-4 h-4" />}
            </button>

            {/* Theme Toggle */}
            <button
              onClick={onToggleTheme}
              aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
              className="p-2 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition"
              title="Toggle theme"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-cyan-600" />}
            </button>

            {/* Settings */}
            <button
              onClick={onOpenSettings}
              aria-label="Settings"
              className="p-2 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition"
              title="Settings"
            >
              <Settings className="w-4 h-4" />
            </button>

            {/* Auth Buttons */}
            {user ? (
              <div className="hidden md:flex items-center gap-2 pl-2 border-l border-[var(--border-subtle)]">
                <div className="text-[13px] text-right">
                  <div className="font-semibold text-[var(--text-primary)] truncate max-w-[120px]">{user.name}</div>
                  <div className="text-[11px] text-[var(--text-muted)] truncate max-w-[120px]">{user.email}</div>
                </div>
                <button
                  onClick={onLogout}
                  aria-label="Log out"
                  className="p-2 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-rose-400 hover:bg-rose-500/10 transition"
                  title="Log out"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-1.5 pl-2 border-l border-[var(--border-subtle)]">
                <button
                  onClick={() => {
                    api.trackEvent('login_click', window.location.pathname)
                    onOpenAuth('login')
                  }}
                  className="px-2.5 py-1.5 rounded-lg text-[13px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition"
                >
                  Log in
                </button>
                <button
                  onClick={() => {
                    api.trackEvent('pricing_click', window.location.pathname)
                    onOpenPro()
                  }}
                  className="hidden px-2.5 py-1.5 rounded-lg text-[13px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition min-[420px]:inline-flex"
                >
                  Pricing
                </button>
                <button
                  onClick={() => {
                    api.trackEvent('signup_click', window.location.pathname)
                    onOpenAuth('signup')
                  }}
                  className="hidden px-3 py-1.5 rounded-lg text-[13px] font-semibold bg-[var(--accent)] text-[var(--bg-app)] hover:opacity-90 transition shadow-sm sm:inline-flex"
                >
                  Sign up
                </button>
              </div>
            )}

            {/* Mobile Menu Toggle */}
            <button
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open menu"
              className="lg:hidden p-2 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
            >
              <Menu className="w-5 h-5" />
            </button>
          </div>

        </div>
      </header>

      {/* Clean Inline Market & Sentiment Strip */}
      <div className="bg-[var(--bg-app)] border-b border-[var(--border-subtle)] text-[11px] overflow-hidden py-1.5 px-4">
        <div className="max-w-[1600px] mx-auto flex items-center gap-4 whitespace-nowrap">
          {fg && (
            <div className={`flex items-center gap-1.5 px-2 py-0.5 rounded border font-medium ${fgColor} shrink-0`}>
              <span className="text-[11px] font-mono uppercase opacity-75">F&G</span>
              <span className="font-bold font-mono-num">{fg.value}</span>
              <span className="opacity-80">{fg.label}</span>
            </div>
          )}

          <div className="ticker-fade relative min-w-0 flex-1 overflow-hidden">
            {marketPulse?.market_tickers && marketPulse.market_tickers.length > 0 ? (
              <div className="ticker-track flex font-mono-num">
                {[0, 1].map((copy) => (
                  <div key={copy} className="flex items-center gap-5 pr-5" aria-hidden={copy === 1}>
                    {marketPulse.market_tickers.map((t) => {
                      const isUp = t.change_pct >= 0
                      return (
                        <div key={`${copy}-${t.symbol}`} className="flex items-center gap-1.5 shrink-0">
                          <span className="font-semibold text-[var(--text-muted)]">{t.symbol}</span>
                          <span className="font-medium text-[var(--text-primary)]">
                            {formatTickerPrice(t)}
                          </span>
                          <span className={`font-semibold ${isUp ? 'text-[var(--up)]' : 'text-[var(--danger)]'}`}>
                            {isUp ? '+' : ''}{t.change_pct.toFixed(2)}%
                          </span>
                        </div>
                      )
                    })}
                  </div>
                ))}
              </div>
            ) : (
              <div className="flex items-center gap-2 text-[var(--text-muted)]">
                {pulseError || (marketPulse && (marketPulse.market_tickers?.length ?? 0) === 0) ? (
                  <>
                    <span>Market data unavailable</span>
                    <button
                      type="button"
                      onClick={() => setPulseNonce((n) => n + 1)}
                      className="font-semibold text-[var(--accent-bright)] hover:underline cursor-pointer"
                    >
                      Retry
                    </button>
                  </>
                ) : (
                  <span>Loading market tickers...</span>
                )}
              </div>
            )}
          </div>
          {marketPulse?.updated_at && (
            <span
              className="hidden shrink-0 items-center gap-1 text-[10px] text-[var(--text-muted)] lg:flex"
              title={`Quotes from ${marketPulse.source || 'market data providers'}`}
            >
              as of{' '}
              {new Date(marketPulse.updated_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              {' · '}
              {marketPulse.source || 'market data'}
            </span>
          )}
        </div>
      </div>

      {/* Full-width responsive container for children */}
      <main className="max-w-[1600px] mx-auto w-full flex-1 p-3 sm:p-5 flex flex-col">
        {children}
      </main>

      {/* Clean Footer */}
      <footer className="mt-auto border-t border-[var(--border-subtle)] bg-[var(--bg-sidebar)] py-4 px-4 text-center text-[13px] text-[var(--text-muted)]">
        <div className="max-w-[1600px] mx-auto flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="font-medium text-[var(--text-secondary)]">
            © 2026 TapePulse Market Intelligence
            <a
              href="https://www.pexels.com"
              target="_blank"
              rel="noreferrer"
              className="ml-2 text-[11px] opacity-70 hover:text-[var(--accent-bright)]"
            >
              · Stock photos provided by Pexels
            </a>
          </div>
          <div className="flex items-center gap-3 text-[11px]">
            <a
              href="https://twitter.com/intent/tweet?url=https%3A%2F%2Ftape-pulse.vercel.app%2F&text=TapePulse%20-%20real-time%20market%20%26%20macro%20wire"
              target="_blank"
              rel="noreferrer"
              className="hover:text-[var(--accent-bright)]"
            >
              Share on X
            </a>
            <a
              href="https://www.linkedin.com/sharing/share-offsite/?url=https%3A%2F%2Ftape-pulse.vercel.app%2F"
              target="_blank"
              rel="noreferrer"
              className="hover:text-[var(--accent-bright)]"
            >
              LinkedIn
            </a>
            <a href="/about" className="hover:text-[var(--accent-bright)]">
              About
            </a>
          </div>
          <div className="text-[11px] opacity-80 flex flex-wrap justify-center gap-2">
            <span>Live public feeds:</span>
            <span className="text-[var(--text-primary)] font-mono">CNBC · CoinDesk · CoinTelegraph · Federal Reserve · BLS · US Treasury · Mempool · Binance · Bybit · OKX</span>
          </div>
        </div>
      </footer>

      {/* Mobile Drawer Dialog */}
      <dialog
        ref={mobileDialogRef}
        id="mobile-menu-dialog"
        aria-label="Mobile navigation"
        closedby="any"
        onClose={() => setMobileMenuOpen(false)}
        onClick={(e) => {
          if (e.target === mobileDialogRef.current) setMobileMenuOpen(false)
        }}
        className="fixed inset-y-0 right-0 left-auto w-full max-w-xs overflow-y-auto bg-[var(--bg-sidebar)] text-[var(--text-primary)] p-6 shadow-2xl border-l border-[var(--border-strong)] open:flex flex-col justify-between gap-4 m-0 h-full max-h-full backdrop:bg-black/60 backdrop:backdrop-blur-sm"
      >
        <div>
          <div className="flex items-center justify-between pb-4 border-b border-[var(--border-subtle)]">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-cyan-400 to-amber-500 p-0.5 flex items-center justify-center">
                <div className="w-full h-full bg-[var(--bg-app)] rounded-[6px] flex items-center justify-center">
                  <svg className="w-4 h-4 text-cyan-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M3 13h2l3-6 4 12 4-8 3 4h2" />
                  </svg>
                </div>
              </div>
              <span className="font-display font-bold text-base bg-gradient-to-r from-[var(--text-primary)] via-cyan-400 to-amber-400 bg-clip-text text-transparent">
                TapePulse
              </span>
            </div>
            <button
              onClick={() => setMobileMenuOpen(false)}
              aria-label="Close menu"
              className="p-2 rounded-lg bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="py-4 space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon
              const active = route === item.key
              return (
                <button
                  key={item.key}
                  onClick={() => {
                    onNavigate(item.key)
                    setMobileMenuOpen(false)
                  }}
                  className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium transition ${
                    active
                      ? 'bg-[var(--accent)]/15 text-[var(--accent)] border border-[var(--accent)]/30 font-semibold'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <Icon className={`w-4 h-4 ${active ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'}`} />
                    <span>{item.label}</span>
                  </div>
                  <ChevronRight className="w-4 h-4 opacity-50" />
                </button>
              )
            })}
          </div>
        </div>

        <div className="pt-4 border-t border-[var(--border-subtle)] space-y-3">
          <button
            onClick={() => {
              onOpenPro()
              setMobileMenuOpen(false)
            }}
            className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-gradient-to-r from-amber-500/20 to-sky-500/20 border border-amber-500/30 text-amber-400 font-semibold text-sm shadow-sm"
          >
            <Zap className="w-4 h-4" />
            <span>{isPro ? 'Pro Active' : 'Upgrade to Pro'}</span>
          </button>

          {user ? (
            <div className="flex items-center justify-between bg-[var(--bg-elevated)] p-3 rounded-xl border border-[var(--border-subtle)]">
              <div className="truncate">
                <div className="font-semibold text-[13px] text-[var(--text-primary)]">{user.name}</div>
                <div className="text-[11px] text-[var(--text-muted)] truncate">{user.email}</div>
              </div>
              <button
                onClick={() => {
                  onLogout()
                  setMobileMenuOpen(false)
                }}
                className="p-2 rounded-lg text-rose-400 hover:bg-rose-500/10 transition"
                title="Log out"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => {
                  onOpenAuth('login')
                  setMobileMenuOpen(false)
                }}
                className="py-2.5 rounded-xl text-[13px] font-medium border border-[var(--border-subtle)] text-[var(--text-primary)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] transition text-center"
              >
                Log in
              </button>
              <button
                onClick={() => {
                  onOpenAuth('signup')
                  setMobileMenuOpen(false)
                }}
                className="py-2.5 rounded-xl text-[13px] font-semibold bg-[var(--accent)] text-[var(--bg-app)] hover:opacity-90 transition text-center shadow-sm"
              >
                Sign up
              </button>
            </div>
          )}
        </div>
      </dialog>
    </div>
  )
}
