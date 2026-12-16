import { useEffect, useState } from 'react'
import { Check, Coffee, X, Zap } from 'lucide-react'
import { api } from '../api'
import type { CustomFeed, User, UserSettings } from '../types'
import { ModalDialog } from './ModalDialog'

interface SettingsModalProps {
  open: boolean
  onClose: () => void
  settings: UserSettings
  user: User | null
  isPro: boolean
  onSave: (patch: Partial<UserSettings>) => Promise<void>
  onOpenAuth: (mode: 'login' | 'signup') => void
  onTogglePro: (enabled: boolean) => Promise<void>
}

// Single source of truth for Pro pricing copy (no fabricated "was" prices).
const PRO_PRICING = { monthly: 29, yearly: 299.99 } as const
const YEARLY_PER_MONTH = Math.round((PRO_PRICING.yearly / 12) * 100) / 100
const YEARLY_SAVE_PCT = Math.round((1 - PRO_PRICING.yearly / (PRO_PRICING.monthly * 12)) * 100)

export function SettingsModal({
  open,
  onClose,
  settings,
  user,
  isPro,
  onSave,
  onOpenAuth,
  onTogglePro,
}: SettingsModalProps) {
  const [tab, setTab] = useState<'general' | 'account' | 'terminal' | 'liquidations'>('terminal')
  // Slider is committed on release/blur instead of one PUT per pixel.
  const [threshold, setThreshold] = useState(settings.highlight_threshold)
  useEffect(() => {
    setThreshold(settings.highlight_threshold)
  }, [settings.highlight_threshold])

  const ToggleRow = ({
    label,
    desc,
    checked,
    onChange,
  }: {
    label: string
    desc: string
    checked: boolean
    onChange: (val: boolean) => void
  }) => (
    <div className="flex items-center justify-between gap-4 py-2.5">
      <div>
        <div className="text-sm font-semibold text-[var(--text-primary)]">{label}</div>
        <div className="text-xs text-[var(--text-muted)]">{desc}</div>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
        className={`relative h-6 w-11 shrink-0 rounded-full transition-colors cursor-pointer ${
          checked ? 'bg-[var(--accent)]' : 'bg-[var(--border-strong)]'
        }`}
      >
        <span
          className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition-transform ${
            checked ? 'left-[22px]' : 'left-0.5'
          }`}
        />
      </button>
    </div>
  )

  return (
    <ModalDialog open={open} onClose={onClose} labelledBy="settings-title" className="w-full max-w-xl">
      <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-4">
        <h1 id="settings-title" className="text-base font-bold text-[var(--text-primary)]">
          Settings
        </h1>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close settings"
          className="rounded-lg p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex gap-1 border-b border-[var(--border-subtle)] px-5 pt-2">
        {(
          [
            { k: 'general', l: 'General' },
            { k: 'account', l: 'Account' },
            { k: 'terminal', l: 'News Terminal' },
            { k: 'liquidations', l: 'Crypto Liquidations' },
          ] as const
        ).map((t) => (
          <button
            key={t.k}
            type="button"
            onClick={() => setTab(t.k)}
            className={`border-b-2 px-3 py-2 text-xs font-semibold cursor-pointer ${
              tab === t.k
                ? 'border-[var(--accent)] text-[var(--accent-bright)]'
                : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            {t.l}
          </button>
        ))}
      </div>

      <div className="p-5 space-y-3">
        {tab === 'general' && (
          <>
            <ToggleRow
              label="Dark Mode"
              desc="Switch between dark OLED terminal palette and light mode."
              checked={settings.theme === 'dark'}
              onChange={(v) => onSave({ theme: v ? 'dark' : 'light' })}
            />
            <ToggleRow
              label="Pro Real-Time Preview"
              desc="Unlock zero-delay breaking stream, highlight threshold, and all Top time windows locally."
              checked={isPro}
              onChange={(v) => onTogglePro(v)}
            />
          </>
        )}

        {tab === 'account' && (
          <div className="space-y-3">
            {user ? (
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-4">
                <div className="text-sm font-bold">{user.name}</div>
                <div className="text-xs text-[var(--text-muted)]">{user.email}</div>
                <div className="mt-2 text-xs font-semibold text-[var(--accent-bright)]">
                  Tier: {isPro ? 'TapePulse Pro' : 'Free Tier (5 min delay)'}
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-4 text-center">
                <p className="text-sm text-[var(--text-secondary)]">Sign in to save custom feeds and sync preferences.</p>
                <div className="mt-3 flex justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onClose()
                      onOpenAuth('login')
                    }}
                    className="rounded-full border border-[var(--border-strong)] px-4 py-1.5 text-xs font-semibold cursor-pointer"
                  >
                    Log in
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onClose()
                      onOpenAuth('signup')
                    }}
                    className="rounded-full bg-[var(--accent)] px-4 py-1.5 text-xs font-semibold text-[#09120d] cursor-pointer"
                  >
                    Sign up
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {tab === 'terminal' && (
          <div className="divide-y divide-[var(--border-subtle)]">
            <ToggleRow
              label="Uppercase headlines"
              desc="Render breaking terminal headlines in uppercase for fast scanning."
              checked={settings.uppercase_headlines}
              onChange={(v) => onSave({ uppercase_headlines: v })}
            />
            <ToggleRow
              label="Compact view"
              desc="Tighten row padding to fit more headlines on screen."
              checked={settings.compact_view}
              onChange={(v) => onSave({ compact_view: v })}
            />
            <ToggleRow
              label="Grouped alerts"
              desc="Display +N source badges for multi-outlet stories."
              checked={settings.grouped_alerts}
              onChange={(v) => onSave({ grouped_alerts: v })}
            />
            <ToggleRow
              label="Clock times"
              desc="Show HH:MM timestamps instead of relative ages (e.g. 53m)."
              checked={settings.clock_times}
              onChange={(v) => onSave({ clock_times: v })}
            />
            <ToggleRow
              label="Share button"
              desc="Show one-click copy link button on each headline."
              checked={settings.show_share}
              onChange={(v) => onSave({ show_share: v })}
            />
            <div className="pt-3">
              <div className="flex items-center justify-between text-sm font-semibold">
                <span>Highlight threshold (Pro)</span>
                <span className="font-mono-num text-[var(--accent-bright)]">{threshold}</span>
              </div>
              <input
                type="range"
                min={60}
                max={98}
                value={threshold}
                onChange={(e) => setThreshold(Number(e.target.value))}
                onPointerUp={() => onSave({ highlight_threshold: threshold })}
                onBlur={() => onSave({ highlight_threshold: threshold })}
                className="wg-slider mt-2 w-full"
              />
            </div>
          </div>
        )}

        {tab === 'liquidations' && (
          <div className="space-y-3 text-xs text-[var(--text-secondary)]">
            <p>Crypto Liquidations aggregates real-time forced closures from the OKX and Bybit perpetual futures streams.</p>
            <ToggleRow
              label="Enable real-time stream (Pro)"
              desc="Remove the 5-minute stream delay and unlock custom liquidation timeframes."
              checked={isPro}
              onChange={(v) => onTogglePro(v)}
            />
          </div>
        )}
      </div>
    </ModalDialog>
  )
}

export function AuthModal({
  mode,
  onClose,
  onSuccess,
}: {
  mode: 'login' | 'signup' | null
  onClose: () => void
  onSuccess: () => Promise<void>
}) {
  const [curMode, setCurMode] = useState<'login' | 'signup'>(mode || 'login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  // Keep the visible form in sync with the opener, while letting the switch below work.
  useEffect(() => {
    if (mode) setCurMode(mode)
  }, [mode])
  const activeMode = curMode

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setErr('')
    setBusy(true)
    try {
      if (activeMode === 'signup') {
        await api.signup(email, password, name)
      } else {
        await api.login(email, password)
      }
      await onSuccess()
      onClose()
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Authentication failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <ModalDialog open={Boolean(mode)} onClose={onClose} labelledBy="auth-title" className="w-full max-w-md">
      <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-4">
        <h1 id="auth-title" className="text-base font-bold">
          {activeMode === 'signup' ? 'Create TapePulse account' : 'Log in to TapePulse'}
        </h1>
        <button type="button" onClick={onClose} aria-label="Close" className="p-1 text-[var(--text-muted)] cursor-pointer">
          <X className="h-4 w-4" />
        </button>
      </div>
      <form onSubmit={submit} className="space-y-3 p-5">
        {activeMode === 'signup' && (
          <div>
            <label htmlFor="auth-name" className="block text-xs font-semibold text-[var(--text-muted)]">Name</label>
            <input
              id="auth-name"
              type="text"
              autoComplete="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Trader"
              className="mt-1 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-sm focus:border-[var(--accent)] focus:outline-none"
            />
          </div>
        )}
        <div>
          <label htmlFor="auth-email" className="block text-xs font-semibold text-[var(--text-muted)]">Email</label>
          <input
            id="auth-email"
            type="email"
            autoComplete="email"
            required
            autoFocus
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@domain.com"
            className="mt-1 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-sm focus:border-[var(--accent)] focus:outline-none"
          />
        </div>
        <div>
          <label htmlFor="auth-pass" className="block text-xs font-semibold text-[var(--text-muted)]">Password</label>
          <input
            id="auth-pass"
            type="password"
            autoComplete={activeMode === 'signup' ? 'new-password' : 'current-password'}
            required
            minLength={4}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="••••••••"
            className="mt-1 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-sm focus:border-[var(--accent)] focus:outline-none"
          />
        </div>
        {err && <p className="text-xs font-semibold text-red-400">{err}</p>}
        <button
          type="submit"
          disabled={busy}
          className="w-full rounded-full bg-[var(--accent)] py-2.5 text-sm font-bold text-[#09120d] hover:bg-[var(--accent-bright)] cursor-pointer disabled:opacity-50"
        >
          {busy ? 'Working…' : activeMode === 'signup' ? 'Create free account' : 'Log in'}
        </button>
        <div className="text-center text-xs text-[var(--text-muted)]">
          <button
            type="button"
            onClick={() => setCurMode(activeMode === 'signup' ? 'login' : 'signup')}
            className="hover:underline cursor-pointer"
          >
            {activeMode === 'signup' ? 'Already have an account? Log in' : 'Need an account? Sign up'}
          </button>
        </div>
      </form>
    </ModalDialog>
  )
}

export function ProModal({
  open,
  onClose,
  user,
  isPro,
  onOpenAuth,
  onTogglePro,
  onNotify,
}: {
  open: boolean
  onClose: () => void
  user: User | null
  isPro: boolean
  onOpenAuth: (mode: 'login' | 'signup') => void
  onTogglePro: (enabled: boolean) => Promise<void>
  onNotify: (msg: string) => void
}) {
  const [yearly, setYearly] = useState(true)
  const [billing, setBilling] = useState<import('../types').BillingStatus | null>(null)
  const [busy, setBusy] = useState(false)
  const [webhooks, setWebhooks] = useState<import('../types').AlertWebhook[]>([])
  const [whName, setWhName] = useState('')
  const [whKind, setWhKind] = useState<'discord' | 'slack' | 'telegram' | 'json'>('discord')
  const [whEventType, setWhEventType] = useState<'news' | 'liquidation_spike' | 'osint_risk_high'>('news')
  const [whUrl, setWhUrl] = useState('')
  const [whQuery, setWhQuery] = useState('')
  const [whMinImp, setWhMinImp] = useState(75)
  const [whErr, setWhErr] = useState<string | null>(null)
  const [apiKeys, setApiKeys] = useState<import('../types').ApiKeyItem[]>([])
  const [keyName, setKeyName] = useState('')
  const [newRawKey, setNewRawKey] = useState<string | null>(null)
  const [proTab, setProTab] = useState<'plan' | 'webhooks' | 'agent'>('plan')
  const [shortsScript, setShortsScript] = useState<{ hook: string; body_points: string[]; cta: string } | null>(null)
  const [shortsBusy, setShortsBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    api.billingStatus().then(setBilling).catch(() => {})
    if (user && isPro) {
      api.getWebhooks().then((r) => setWebhooks(r.items)).catch(() => {})
      api.getApiKeys().then((r) => setApiKeys(r.items)).catch(() => {})
    }
  }, [open, user, isPro])

  const handleCheckout = async () => {
    api.trackEvent('upgrade_click', window.location.pathname, { interval: yearly ? 'yearly' : 'monthly' })
    if (!user) {
      onOpenAuth('signup')
      return
    }
    setBusy(true)
    try {
      const res = await api.createCheckout(yearly ? 'yearly' : 'monthly')
      if (res.checkout_url) {
        api.trackEvent('checkout_started', window.location.pathname, { interval: yearly ? 'yearly' : 'monthly' })
        window.location.href = res.checkout_url
      }
    } catch (e) {
      // Never surface server/dev details (Stripe keys, env names) to a customer.
      const msg = e instanceof Error ? e.message : ''
      onNotify(/stripe|configured|secret|price id/i.test(msg) ? 'Checkout is temporarily unavailable. Please try again later.' : msg || 'Unable to start checkout')
    } finally {
      setBusy(false)
    }
  }

  const handlePortal = async () => {
    setBusy(true)
    try {
      const res = await api.createBillingPortal()
      if (res.portal_url) {
        window.location.href = res.portal_url
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : ''
      onNotify(/stripe|configured|secret/i.test(msg) ? 'Billing is temporarily unavailable. Please try again later.' : msg || 'Unable to open billing portal')
    } finally {
      setBusy(false)
    }
  }

  const handleAddWebhook = async (e: React.FormEvent) => {
    e.preventDefault()
    setWhErr(null)
    try {
      const created = await api.createWebhook({
        name: whName.trim(),
        kind: whKind,
        url: whUrl.trim(),
        query: whQuery.trim(),
        min_importance: whMinImp,
        event_type: whEventType,
      })
      setWebhooks((prev) => [created, ...prev])
      setWhName('')
      setWhUrl('')
      setWhQuery('')
      onNotify('Pro alert webhook added')
    } catch (err) {
      setWhErr(err instanceof Error ? err.message : 'Failed to create webhook')
    }
  }

  const handleDeleteWebhook = async (id: string) => {
    try {
      await api.deleteWebhook(id)
      setWebhooks((prev) => prev.filter((w) => w.id !== id))
      onNotify('Webhook removed')
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to remove webhook')
    }
  }

  const handleTestWebhook = async (id: string) => {
    try {
      const res = await api.testWebhook(id)
      onNotify(res.ok ? `Test delivered (HTTP ${res.status_code})` : `Webhook returned HTTP ${res.status_code}`)
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Webhook test failed')
    }
  }

  const handleCreateKey = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!keyName.trim()) return
    try {
      const created = await api.createApiKey(keyName.trim())
      setApiKeys((prev) => [created, ...prev])
      setNewRawKey(created.api_key || null)
      setKeyName('')
      onNotify('API key created')
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to create API key')
    }
  }

  const handleDeleteKey = async (id: string) => {
    try {
      await api.deleteApiKey(id)
      setApiKeys((prev) => prev.filter((k) => k.id !== id))
      onNotify('API key revoked')
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to revoke API key')
    }
  }

  const handleGenerateShorts = async () => {
    setShortsBusy(true)
    try {
      const res = await api.getShortsScript('All')
      setShortsScript(res)
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to generate script')
    } finally {
      setShortsBusy(false)
    }
  }

  const stripeReady = Boolean(billing?.stripe_configured)
  const devMode = Boolean(billing?.dev_mode)

  return (
    <ModalDialog open={open} onClose={onClose} labelledBy="pro-title" className="w-full max-w-lg">
      <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-4">
        <div className="flex items-center gap-2">
          <Zap className="h-4 w-4 text-[var(--accent-amber)]" />
          <h1 id="pro-title" className="text-base font-bold text-[var(--text-primary)]">TapePulse Pro — Real-Time & Agent Access</h1>
        </div>
        <button type="button" onClick={onClose} aria-label="Close" className="p-2 text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer">
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="border-b border-[var(--border-subtle)] px-5 py-2.5">
        <div role="tablist" aria-label="Pro sections" className="flex items-center gap-2 text-xs">
          {[
            { id: 'plan' as const, label: 'Plan & Billing' },
            { id: 'webhooks' as const, label: 'Webhooks & Signals' },
            { id: 'agent' as const, label: 'Agent API & Growth' },
          ].map((t) => (
            <button
              key={t.id}
              role="tab"
              aria-selected={proTab === t.id}
              type="button"
              onClick={() => setProTab(t.id)}
              className={`rounded-lg px-3 py-1.5 font-semibold transition-colors cursor-pointer ${
                proTab === t.id
                  ? 'bg-[var(--bg-hover)] text-[var(--text-primary)]'
                  : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>
      <div className="max-h-[75vh] space-y-4 overflow-y-auto p-5 leading-relaxed">
        {proTab === 'plan' && (
          <>
        <div className="flex items-center justify-center gap-2 rounded-full bg-[var(--bg-elevated)] p-1 text-xs">
          <button
            type="button"
            onClick={() => setYearly(false)}
            className={`rounded-full px-4 py-1.5 font-semibold cursor-pointer ${!yearly ? 'bg-[var(--bg-hover)] text-[var(--text-primary)]' : 'text-[var(--text-muted)]'}`}
          >
            Monthly
          </button>
          <button
            type="button"
            onClick={() => setYearly(true)}
            className={`rounded-full px-4 py-1.5 font-semibold cursor-pointer ${yearly ? 'bg-[var(--bg-hover)] text-[var(--text-primary)]' : 'text-[var(--text-muted)]'}`}
          >
            Yearly (Save {YEARLY_SAVE_PCT}%)
          </button>
        </div>

        <div className="rounded-2xl border border-[var(--accent-border)] bg-[var(--accent-pill)]/50 p-5">
          <div className="flex items-baseline gap-2">
            <span className="text-3xl font-extrabold font-mono-num">${yearly ? Math.round(YEARLY_PER_MONTH) : PRO_PRICING.monthly}</span>
            <span className="text-xs text-[var(--text-muted)]">/month</span>
            {yearly && (
              <span className="rounded-full bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] font-semibold text-[var(--accent-bright)]">
                Save {YEARLY_SAVE_PCT}%
              </span>
            )}
          </div>
          <div className="mt-1 text-xs text-[var(--text-muted)]">
            {yearly ? `$${PRO_PRICING.yearly} billed yearly • 7-day free trial` : 'Cancel anytime • 7-day free trial'}
          </div>
          <ul className="mt-4 space-y-2 text-xs text-[var(--text-primary)]">
            {[
              'Zero-delay real-time breaking news stream (removes 5-min delay)',
              'Real-time Discord, Slack & JSON push webhooks on boolean queries',
              '60 AI market briefs & alert analyses per minute (5x free quota)',
              'Real-time Crypto Liquidations stream & custom threshold alerts',
            ].map((feat) => (
              <li key={feat} className="flex items-center gap-2">
                <Check className="h-3.5 w-3.5 text-[var(--accent-bright)]" />
                <span>{feat}</span>
              </li>
            ))}
          </ul>

          {isPro && stripeReady && user?.stripe_customer_id ? (
            <button
              type="button"
              disabled={busy}
              onClick={handlePortal}
              className="mt-5 w-full rounded-full border border-[var(--border-strong)] bg-[var(--bg-elevated)] py-2.5 text-sm font-bold text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer disabled:opacity-50"
            >
              Manage Subscription in Stripe
            </button>
          ) : stripeReady ? (
            <button
              type="button"
              disabled={busy}
              onClick={handleCheckout}
              className="mt-5 w-full rounded-full bg-[var(--accent)] py-2.5 text-sm font-bold text-[#09120d] hover:bg-[var(--accent-bright)] cursor-pointer disabled:opacity-50"
            >
              {user ? `Subscribe (${yearly ? `$${PRO_PRICING.yearly}/yr` : `$${PRO_PRICING.monthly}/mo`})` : 'Sign Up & Subscribe'}
            </button>
          ) : devMode ? (
            <button
              type="button"
              onClick={async () => {
                await onTogglePro(!isPro)
                onClose()
              }}
              className="mt-5 w-full rounded-full bg-[var(--accent)] py-2.5 text-sm font-bold text-[#09120d] hover:bg-[var(--accent-bright)] cursor-pointer"
            >
              {isPro ? 'Switch back to Free Tier (5 min delay)' : 'Activate Local Pro Demo (Dev Mode)'}
            </button>
          ) : (
            <div className="mt-5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2.5 text-center text-xs text-[var(--text-secondary)]">
              Pro checkout is opening soon. The free wire stays fully readable in the meantime.
            </div>
          )}
        </div>
        <div className="grid grid-cols-2 gap-2 text-xs">
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
            <div className="font-bold text-[var(--text-primary)]">Free</div>
            <ul className="mt-1.5 space-y-1 text-[11px] text-[var(--text-secondary)]">
              <li>5-minute delay</li>
              <li>Latest 20 stories</li>
              <li>Wire, calendar, Playbook readable</li>
            </ul>
          </div>
          <div className="rounded-xl border border-[var(--accent-border)] bg-[var(--accent-pill)]/40 p-3">
            <div className="font-bold text-[var(--text-primary)]">Pro</div>
            <ul className="mt-1.5 space-y-1 text-[11px] text-[var(--text-secondary)]">
              <li>Zero-delay wire</li>
              <li>Webhooks, API keys &amp; MCP</li>
              <li>5x AI quota, live liquidations</li>
            </ul>
          </div>
        </div>
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3 flex items-center justify-between gap-3 text-xs">
          <span className="text-[var(--text-secondary)]">Want to support TapePulse without a monthly plan?</span>
          <a
            href="https://ko-fi.com/Q4Y02CDHA8"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 shrink-0 rounded-full border border-sky-500/30 bg-sky-500/15 px-3 py-1.5 font-semibold text-sky-300 hover:bg-sky-500/25"
          >
            <Coffee className="h-3.5 w-3.5" />
            <span>Support on Ko-fi</span>
          </a>
        </div>
          </>
        )}

        {proTab === 'webhooks' && (
          !isPro || !user ? (
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 text-xs text-[var(--text-secondary)]">
              Real-time Discord, Slack, Telegram, and JSON push webhooks require an active Pro account. Switch to the Plan & Billing tab to upgrade.
            </div>
          ) : (
          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
            <div className="mb-2 text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
              Pro Real-Time Alert Webhooks
            </div>
            <form onSubmit={handleAddWebhook} className="space-y-2 text-xs">
              <div className="grid grid-cols-3 gap-2">
                <input
                  required
                  value={whName}
                  onChange={(e) => setWhName(e.target.value)}
                  placeholder="Rule name"
                  className="col-span-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5"
                />
                <select
                  value={whKind}
                  onChange={(e) => setWhKind(e.target.value as 'discord' | 'slack' | 'telegram' | 'json')}
                  className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1.5"
                >
                  <option value="discord">Discord</option>
                  <option value="slack">Slack</option>
                  <option value="telegram">Telegram</option>
                  <option value="json">JSON</option>
                </select>
              </div>
              <select
                value={whEventType}
                onChange={(e) => setWhEventType(e.target.value as 'news' | 'liquidation_spike' | 'osint_risk_high')}
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5"
              >
                <option value="news">Event: Breaking News Catalyst</option>
                <option value="liquidation_spike">Event: Liquidation Spike (≥$250K)</option>
                <option value="osint_risk_high">Event: OSINT Risk Index Alert</option>
              </select>
              <input
                required
                type="url"
                value={whUrl}
                onChange={(e) => setWhUrl(e.target.value)}
                placeholder="https://discord.com/api/webhooks/..."
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5"
              />
              <div className="grid grid-cols-3 gap-2">
                <input
                  value={whQuery}
                  onChange={(e) => setWhQuery(e.target.value)}
                  placeholder="Query (e.g. BTC AND ETF)"
                  className="col-span-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5"
                />
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={whMinImp}
                  onChange={(e) => setWhMinImp(Number(e.target.value))}
                  className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5"
                />
              </div>
              {whErr && <div className="text-[var(--accent-red)]">{whErr}</div>}
              <button
                type="submit"
                className="w-full rounded-lg bg-[var(--accent)] py-1.5 font-semibold text-[#09120d] hover:bg-[var(--accent-bright)] cursor-pointer"
              >
                Add Webhook Rule
              </button>
            </form>
            {webhooks.length > 0 && (
              <div className="mt-3 space-y-1.5">
                {webhooks.map((w) => (
                  <div key={w.id} className="flex items-center justify-between rounded-lg border border-[var(--border-subtle)] px-2.5 py-1.5 text-xs">
                    <div className="min-w-0 truncate">
                      <span className="font-semibold">{w.name}</span>
                      <span className="ml-2 text-[var(--text-muted)]">{w.kind} • {w.event_type || 'news'} • ≥{w.min_importance}</span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleTestWebhook(w.id)}
                        className="text-[var(--accent-bright)] hover:underline cursor-pointer"
                      >
                        Test
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteWebhook(w.id)}
                        className="text-[var(--accent-red)] hover:underline cursor-pointer"
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
          )
        )}

        {proTab === 'agent' && (
          <div className="space-y-4">
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
              <div className="mb-1 text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                Daily 45s Shorts Script (Organic Growth)
              </div>
              <p className="mb-3 text-xs text-[var(--text-secondary)]">
                Turn live TapePulse catalysts and top liquidations into a ready-to-record YouTube Shorts, TikTok, or X script.
              </p>
              <button
                type="button"
                disabled={shortsBusy}
                onClick={handleGenerateShorts}
                className="w-full rounded-lg bg-[var(--accent)] py-2 text-xs font-semibold text-[#09120d] hover:bg-[var(--accent-bright)] cursor-pointer disabled:opacity-50"
              >
                {shortsBusy ? 'Generating Script...' : 'Generate Daily Shorts Script'}
              </button>
              {shortsScript && (
                <div className="mt-3 space-y-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3 text-xs text-[var(--text-primary)]">
                  <div><span className="font-bold text-[var(--accent-bright)]">Hook:</span> {shortsScript.hook}</div>
                  {shortsScript.body_points.map((pt, i) => (
                    <div key={i}><span className="font-bold">{i + 1}.</span> {pt}</div>
                  ))}
                  <div><span className="font-bold text-[var(--accent-amber)]">CTA:</span> {shortsScript.cta}</div>
                  <button
                    type="button"
                    onClick={() => {
                      const text = [shortsScript.hook, ...shortsScript.body_points, shortsScript.cta].join('\n\n')
                      navigator.clipboard?.writeText(text)
                      onNotify('Shorts script copied to clipboard')
                    }}
                    className="mt-1 rounded-lg border border-[var(--border-strong)] px-3 py-1.5 text-xs font-semibold hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    Copy Full Script
                  </button>
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
              <div className="mb-1 text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                n8n / Make Quick-Connect
              </div>
              <p className="mb-2 text-xs text-[var(--text-secondary)]">
                Use a JSON webhook in the Webhooks tab or call <code className="text-[var(--text-primary)]">POST /mcp</code> with your Pro API key.
              </p>
              <button
                type="button"
                onClick={() => {
                  const snippet = JSON.stringify(
                    {
                      name: 'TapePulse MCP Call',
                      method: 'POST',
                      url: 'https://tapepulse-api.onrender.com/mcp',
                      headers: { 'X-API-Key': 'YOUR_TP_LIVE_KEY' },
                      body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'get_realtime_wire', arguments: { min_importance: 75, limit: 10 } } },
                    },
                    null,
                    2,
                  )
                  navigator.clipboard?.writeText(snippet)
                  onNotify('n8n HTTP Request config copied')
                }}
                className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                Copy n8n HTTP Request JSON
              </button>
            </div>

            {isPro && user ? (
              <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
            <div className="mb-1 text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
              Agent & Developer API Keys (MCP / REST)
            </div>
            <div className="mb-2 text-[11px] text-[var(--text-muted)]">
              Use <code className="text-[var(--text-primary)]">X-API-Key</code> on <code className="text-[var(--text-primary)]">/mcp</code> or <code className="text-[var(--text-primary)]">/api/*</code> for zero-delay agent feeds.
            </div>
            <form onSubmit={handleCreateKey} className="flex gap-2 text-xs">
              <input
                required
                value={keyName}
                onChange={(e) => setKeyName(e.target.value)}
                placeholder="Key label (e.g. Trading Bot)"
                className="flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5"
              />
              <button
                type="submit"
                className="rounded-lg bg-[var(--accent)] px-3 py-1.5 font-semibold text-[#09120d] hover:bg-[var(--accent-bright)] cursor-pointer"
              >
                Create Key
              </button>
            </form>
            {newRawKey && (
              <div className="mt-2 rounded-lg border border-[var(--accent-border)] bg-[var(--accent-pill)]/50 p-2 text-[11px]">
                <div className="font-semibold text-[var(--accent-bright)]">Copy your key now (shown once):</div>
                <div className="mt-1 break-all font-mono">{newRawKey}</div>
              </div>
            )}
            {apiKeys.length > 0 && (
              <div className="mt-3 space-y-1.5">
                {apiKeys.map((k) => (
                  <div key={k.id} className="flex items-center justify-between rounded-lg border border-[var(--border-subtle)] px-2.5 py-1.5 text-xs">
                    <div className="min-w-0 truncate">
                      <span className="font-semibold">{k.name}</span>
                      <span className="ml-2 font-mono text-[var(--text-muted)]">{k.key_prefix}</span>
                      <span className="ml-2 text-[var(--text-muted)]">({k.calls_count} calls)</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteKey(k.id)}
                      className="ml-2 text-[var(--accent-red)] hover:underline cursor-pointer"
                    >
                      Revoke
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
            ) : (
              <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 text-xs text-[var(--text-secondary)]">
                Sign in with a Pro account to generate <code className="text-[var(--text-primary)]">tp_live_</code> API keys for MCP and n8n automation.
              </div>
            )}
          </div>
        )}
      </div>
    </ModalDialog>
  )
}

export function QuerySyntaxModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <ModalDialog open={open} onClose={onClose} labelledBy="qs-title" className="w-full max-w-lg">
      <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-4">
        <h1 id="qs-title" className="text-base font-bold">News Search Query Syntax</h1>
        <button type="button" onClick={onClose} aria-label="Close" className="p-1 text-[var(--text-muted)] cursor-pointer">
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="space-y-3 p-5 text-xs text-[var(--text-secondary)]">
        <div className="rounded-xl bg-[var(--bg-elevated)] p-3 font-mono-num space-y-1.5">
          <div><strong className="text-[var(--accent-bright)]">BTC OR ETH</strong> — match either term</div>
          <div><strong className="text-[var(--accent-bright)]">Fed -cut</strong> — include Fed, exclude cut</div>
          <div><strong className="text-[var(--accent-bright)]">"rate decision"</strong> — exact phrase match</div>
          <div><strong className="text-[var(--accent-bright)]">filter.source:CNBC</strong> — filter by outlet</div>
          <div><strong className="text-[var(--accent-bright)]">filter.ticker:NVDA</strong> — filter by ticker symbol</div>
          <div><strong className="text-[var(--accent-bright)]">filter.category:Crypto</strong> — filter by topic</div>
          <div><strong className="text-[var(--accent-bright)]">query.text:treasury</strong> — headline/summary search</div>
        </div>
      </div>
    </ModalDialog>
  )
}

export function NewFeedModal({
  open,
  onClose,
  user,
  onOpenAuth,
  onCreate,
}: {
  open: boolean
  onClose: () => void
  user: User | null
  onOpenAuth: (mode: 'signup' | 'login') => void
  onCreate: (payload: Omit<CustomFeed, 'id'>) => Promise<void>
}) {
  const [name, setName] = useState('')
  const [query, setQuery] = useState('')
  const [minImp, setMinImp] = useState(70)
  const [cats, setCats] = useState<string[]>([])

  const toggleCat = (c: string) => {
    setCats((prev) => (prev.includes(c) ? prev.filter((x) => x !== c) : [...prev, c]))
  }

  return (
    <ModalDialog open={open} onClose={onClose} labelledBy="nf-title" className="w-full max-w-md">
      <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-4">
        <h1 id="nf-title" className="text-base font-bold">New Custom Feed</h1>
        <button type="button" onClick={onClose} aria-label="Close" className="p-1 text-[var(--text-muted)] cursor-pointer">
          <X className="h-4 w-4" />
        </button>
      </div>
      {!user ? (
        <div className="p-5 text-center space-y-3">
          <p className="text-sm text-[var(--text-secondary)]">Create a free account to save custom terminal feeds.</p>
          <button
            type="button"
            onClick={() => {
              onClose()
              onOpenAuth('signup')
            }}
            className="rounded-full bg-[var(--accent)] px-5 py-2 text-xs font-bold text-[#09120d] cursor-pointer"
          >
            Sign up free
          </button>
        </div>
      ) : (
        <form
          onSubmit={async (e) => {
            e.preventDefault()
            await onCreate({ name, query, categories: cats, min_importance: minImp })
            setName('')
            setQuery('')
            setCats([])
            onClose()
          }}
          className="space-y-3 p-5"
        >
          <div>
            <label className="block text-xs font-semibold text-[var(--text-muted)]">Feed name</label>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="BTC + Macro"
              className="mt-1 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[var(--text-muted)]">Query filter</label>
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="BTC OR Fed OR filter.source:CNBC"
              className="mt-1 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2 text-sm"
            />
          </div>
          <div>
            <div className="mb-1 text-xs font-semibold text-[var(--text-muted)]">Categories (optional)</div>
            <div className="flex flex-wrap gap-1.5">
              {['Finance', 'Crypto', 'Stocks', 'Politics', 'Tech'].map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => toggleCat(c)}
                  className={`rounded-full px-2.5 py-1 text-xs font-semibold cursor-pointer ${
                    cats.includes(c)
                      ? 'bg-[var(--accent)] text-[#09120d]'
                      : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)]'
                  }`}
                >
                  {c}
                </button>
              ))}
            </div>
          </div>
          <div>
            <div className="flex justify-between text-xs font-semibold">
              <span className="text-[var(--text-muted)]">Minimum importance</span>
              <span>{minImp}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={95}
              step={5}
              value={minImp}
              onChange={(e) => setMinImp(Number(e.target.value))}
              className="wg-slider mt-1 w-full"
            />
          </div>
          <button
            type="submit"
            className="w-full rounded-full bg-[var(--accent)] py-2 text-sm font-bold text-[#09120d] cursor-pointer"
          >
            Save feed
          </button>
        </form>
      )}
    </ModalDialog>
  )
}
