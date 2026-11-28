import { useState, useEffect, useRef, type ReactNode } from 'react'
import { api } from '../api'
import type { RouteKey, User, MarketPulseResponse } from '../types'
import {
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
  TrendingUp,
  TrendingDown,
  ChevronRight,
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
  children: ReactNode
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
  children,
}: ShellProps) {
  const [marketPulse, setMarketPulse] = useState<MarketPulseResponse | null>(null)
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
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
    const fetchPulse = async () => {
      try {
        const data = await api.getMarketPulse()
        if (mounted) setMarketPulse(data)
      } catch (err) {
        console.error('Failed to fetch market pulse:', err)
      }
    }
    fetchPulse()
    const timer = setInterval(fetchPulse, 30000)
    return () => {
      mounted = false
      clearInterval(timer)
    }
  }, [])

  const navItems: { key: RouteKey; label: string; icon: any }[] = [
    { key: 'terminal', label: 'News Terminal', icon: Terminal },
    { key: 'economic-calendar', label: 'Economic Calendar', icon: Calendar },
    { key: 'releases', label: 'Live Releases', icon: Radio },
    { key: 'liquidations', label: 'Crypto Liquidations', icon: Activity },
    { key: 'bitcoin-halving', label: 'Bitcoin Halving', icon: Cpu },
    { key: 'us-debt', label: 'US Debt', icon: Landmark },
    { key: 'debt-tracker', label: 'Debt Tracker', icon: DollarSign },
  ]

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
      <header className="sticky top-0 z-30 bg-[var(--bg-sidebar)]/95 backdrop-blur border-b border-[var(--border-subtle)]">
        <div className="max-w-[1600px] mx-auto px-4 h-16 flex items-center justify-between gap-4">
          
          {/* Left: Logo & Wordmark */}
          <div className="flex items-center gap-3 cursor-pointer" onClick={() => onNavigate('terminal')}>
            <div className="w-9 h-9 rounded-lg bg-gradient-to-br from-cyan-400 to-amber-500 p-0.5 shadow-lg shadow-cyan-500/20 flex items-center justify-center">
              <div className="w-full h-full bg-[var(--bg-app)] rounded-[6px] flex items-center justify-center">
                <svg className="w-5 h-5 text-cyan-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M3 13h2l3-6 4 12 4-8 3 4h2" />
                </svg>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span className="font-display font-bold text-lg tracking-tight bg-gradient-to-r from-[var(--text-primary)] via-cyan-400 to-amber-400 bg-clip-text text-transparent">
                TapePulse
              </span>
              <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-400 border border-cyan-500/30 uppercase tracking-widest">
                WIRE
              </span>
            </div>
          </div>

          {/* Center (Desktop): Single-row horizontal route buttons */}
          <nav className="hidden lg:flex items-center gap-1.5 overflow-x-auto no-scrollbar py-2">
            {navItems.map((item) => {
              const Icon = item.icon
              const active = route === item.key
              return (
                <button
                  key={item.key}
                  onClick={() => onNavigate(item.key)}
                  className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium transition whitespace-nowrap ${
                    active
                      ? 'bg-[var(--accent)]/15 text-[var(--accent)] border border-[var(--accent)]/30 shadow-sm'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] border border-transparent'
                  }`}
                >
                  <Icon className={`w-3.5 h-3.5 ${active ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'}`} />
                  <span>{item.label}</span>
                </button>
              )
            })}
          </nav>

          {/* Right: Actions, Pro, Theme, Auth */}
          <div className="flex items-center gap-2.5">
            {/* Pro Button / Badge */}
            {isPro ? (
              <button
                onClick={onOpenPro}
                className="hidden sm:flex items-center gap-1.5 bg-gradient-to-r from-emerald-500/20 to-cyan-500/20 border border-emerald-500/30 text-emerald-400 hover:brightness-110 font-semibold px-3 py-1.5 rounded-lg text-xs transition shadow-sm"
              >
                <Shield className="w-3.5 h-3.5" />
                <span>Pro Active</span>
              </button>
            ) : (
              <button
                onClick={onOpenPro}
                className="hidden sm:flex items-center gap-1.5 bg-gradient-to-r from-amber-500/20 to-cyan-500/20 border border-amber-500/30 text-amber-400 hover:brightness-110 font-semibold px-3 py-1.5 rounded-lg text-xs transition shadow-sm"
              >
                <Zap className="w-3.5 h-3.5 text-amber-400" />
                <span>Upgrade to Pro</span>
              </button>
            )}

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
                <div className="text-xs text-right">
                  <div className="font-semibold text-[var(--text-primary)] truncate max-w-[120px]">{user.name}</div>
                  <div className="text-[10px] text-[var(--text-muted)] truncate max-w-[120px]">{user.email}</div>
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
              <div className="hidden sm:flex items-center gap-1.5 pl-2 border-l border-[var(--border-subtle)]">
                <button
                  onClick={() => onOpenAuth('login')}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition"
                >
                  Log in
                </button>
                <button
                  onClick={() => onOpenAuth('signup')}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[var(--accent)] text-[var(--bg-app)] hover:opacity-90 transition shadow-sm"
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

      {/* Live Market & Sentiment Ticker Ribbon */}
      <div className="bg-[var(--bg-card)] border-b border-[var(--border-subtle)] text-xs overflow-hidden py-2 px-4 shadow-inner">
        <div className="max-w-[1600px] mx-auto flex items-center gap-4 overflow-x-auto no-scrollbar whitespace-nowrap">
          {/* Fear & Greed Pill */}
          {fg ? (
            <div className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md border font-medium ${fgColor} shrink-0`}>
              <span className="text-[10px] font-mono uppercase tracking-wider opacity-75">F&G Index:</span>
              <span className="font-bold font-mono-num">{fg.value}</span>
              <span className="opacity-80">· {fg.label}</span>
            </div>
          ) : (
            <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-md border bg-zinc-500/15 text-zinc-400 border-zinc-500/30 shrink-0">
              <span className="animate-pulse">Loading sentiment...</span>
            </div>
          )}

          <div className="h-4 w-[1px] bg-[var(--border-strong)] shrink-0" />

          {/* Market Tickers */}
          <div className="flex items-center gap-4 font-mono-num animate-fade-in">
            {marketPulse?.market_tickers && marketPulse.market_tickers.length > 0 ? (
              marketPulse.market_tickers.map((t) => {
                const isUp = t.change_pct >= 0
                return (
                  <div key={t.symbol} className="flex items-center gap-1.5 bg-[var(--bg-elevated)]/60 px-2.5 py-1 rounded border border-[var(--border-subtle)] shrink-0">
                    <span className="font-semibold text-[var(--text-primary)]">{t.symbol}</span>
                    <span className="text-[var(--text-secondary)]">
                      {t.symbol === 'US10Y'
                        ? `${t.price.toFixed(2)}%`
                        : `${['S&P500', 'NASDAQ', 'VIX'].includes(t.symbol) ? '' : '$'}${t.price >= 10 ? t.price.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : t.price.toFixed(4)}`}
                    </span>
                    <span className={`flex items-center gap-0.5 text-[11px] font-bold ${isUp ? 'text-[var(--up)]' : 'text-[var(--danger)]'}`}>
                      {isUp ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
                      {isUp ? '+' : ''}{t.change_pct.toFixed(2)}%
                    </span>
                  </div>
                )
              })
            ) : (
              <div className="text-[var(--text-muted)] flex items-center gap-2">
                <span className="inline-block w-2 h-2 rounded-full bg-cyan-400 animate-ping" />
                Fetching live feeds (Binance, Bybit, OKX, BLS, Fed)...
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Full-width responsive container for children */}
      <main className="max-w-[1600px] mx-auto w-full flex-1 p-3 sm:p-5 flex flex-col">
        {children}
      </main>

      {/* Clean Footer */}
      <footer className="mt-auto border-t border-[var(--border-subtle)] bg-[var(--bg-sidebar)] py-4 px-4 text-center text-xs text-[var(--text-muted)]">
        <div className="max-w-[1600px] mx-auto flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="font-medium text-[var(--text-secondary)]">
            © 2026 TapePulse Market Intelligence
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
        className="fixed inset-y-0 right-0 left-auto w-full max-w-xs bg-[var(--bg-sidebar)] text-[var(--text-primary)] p-6 shadow-2xl border-l border-[var(--border-strong)] open:flex flex-col justify-between m-0 h-full max-h-full backdrop:bg-black/60 backdrop:backdrop-blur-sm"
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
                <div className="font-semibold text-xs text-[var(--text-primary)]">{user.name}</div>
                <div className="text-[10px] text-[var(--text-muted)] truncate">{user.email}</div>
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
                className="py-2.5 rounded-xl text-xs font-medium border border-[var(--border-subtle)] text-[var(--text-primary)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] transition text-center"
              >
                Log in
              </button>
              <button
                onClick={() => {
                  onOpenAuth('signup')
                  setMobileMenuOpen(false)
                }}
                className="py-2.5 rounded-xl text-xs font-semibold bg-[var(--accent)] text-[var(--bg-app)] hover:opacity-90 transition text-center shadow-sm"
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
