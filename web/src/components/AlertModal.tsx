import { useEffect, useState } from 'react'
import { ArrowDownRight, ArrowUpRight, Bell, Bookmark, ChevronLeft, ChevronRight, ExternalLink, EyeOff, Globe, Minus, Scale, Sparkles, Volume2, X } from 'lucide-react'
import { api, formatAge } from '../api'
import { loadMutedSources, saveMutedSources } from '../lib/forYou'
import { recordReadStory } from '../lib/readingHistory'
import { isSaved, toggleSaved } from '../lib/savedAlerts'
import type {
  AiAnalyzeResponse,
  AiPerspectiveResponse,
  AiTranslateResponse,
  AlertDetailResponse,
} from '../types'
import { AiFollowupBox } from './AiFollowupBox'
import { AskInMenu } from './AskInMenu'
import { ModalDialog } from './ModalDialog'
import { AlertShareMenu } from './ShareMenu'

interface AlertModalProps {
  alertId: string | null
  isPro: boolean
  onClose: () => void
  onSelectAlert: (id: string) => void
  onOpenPro: () => void
  onPrev?: () => void
  onNext?: () => void
  onFilterTopic: (query: string) => void
  onNotify: (msg: string) => void
}

export function AlertModal({
  alertId,
  isPro,
  onClose,
  onSelectAlert,
  onOpenPro,
  onPrev,
  onNext,
  onFilterTopic,
  onNotify,
}: AlertModalProps) {
  const [data, setData] = useState<AlertDetailResponse | null>(null)
  const [loading, setLoading] = useState(false)
  const [aiAnalysis, setAiAnalysis] = useState<AiAnalyzeResponse | null>(null)
  const [aiLoading, setAiLoading] = useState(false)
  const [perspective, setPerspective] = useState<AiPerspectiveResponse | null>(null)
  const [perspLoading, setPerspLoading] = useState(false)
  const [translated, setTranslated] = useState<AiTranslateResponse | null>(null)
  const [transLoading, setTransLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    setAiAnalysis(null)
    setPerspective(null)
    setTranslated(null)
    setError(null)
    if (!alertId) {
      setData(null)
      return
    }
    // Guard against an older detail response overwriting a newer alert.
    let cancelled = false
    setLoading(true)
    api
      .getAlertDetail(alertId)
      .then((d) => {
        if (!cancelled) setData(d)
      })
      .catch((e) => {
        if (!cancelled) {
          setData(null)
          setError(e instanceof Error ? e.message : 'Alert unavailable')
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [alertId])

  useEffect(() => {
    if (!alertId) return
    const onKey = (e: KeyboardEvent) => {
      // Don't hijack arrows while the user is editing text in the follow-up box.
      const target = e.target as HTMLElement | null
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return
      if (e.key === 'ArrowLeft' && onPrev) {
        e.preventDefault()
        onPrev()
      } else if (e.key === 'ArrowRight' && onNext) {
        e.preventDefault()
        onNext()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [alertId, onPrev, onNext])

  const alert = data?.alert
  const [bookmarked, setBookmarked] = useState(false)
  const [imgError, setImgError] = useState(false)
  const [stockError, setStockError] = useState(false)
  useEffect(() => {
    setBookmarked(alert ? isSaved(alert.id) : false)
    setImgError(false)
    setStockError(false)
    if (alert) recordReadStory(alert)
  }, [alert])

  // Article image first, labeled stock photo if it is missing or blocked.
  const articleImage = alert?.image_url && !imgError ? alert.image_url : ''
  const stockImage = !articleImage && alert?.fallback_image_url && !stockError ? alert.fallback_image_url : ''
  const mediaSrc = articleImage || stockImage

  // Keep social meta in sync while a story is open. Crawlers get the
  // server-rendered /share page; this covers JS-capable preview clients.
  useEffect(() => {
    if (!alert) return
    const setMeta = (selector: string, attr: 'name' | 'property', key: string, content: string) => {
      let el = document.head.querySelector<HTMLMetaElement>(selector)
      if (!el) {
        el = document.createElement('meta')
        el.setAttribute(attr, key)
        document.head.appendChild(el)
      }
      el.setAttribute('content', content)
    }
    const image = alert.image_url || alert.fallback_image_url || `${window.location.origin}/og.png`
    setMeta('meta[property="og:image"]', 'property', 'og:image', image)
    setMeta('meta[name="twitter:image"]', 'name', 'twitter:image', image)
    return () => {
      const fallback = `${window.location.origin}/og.png`
      setMeta('meta[property="og:image"]', 'property', 'og:image', fallback)
      setMeta('meta[name="twitter:image"]', 'name', 'twitter:image', fallback)
    }
  }, [alert])

  return (
    <ModalDialog
      open={Boolean(alertId)}
      onClose={onClose}
      labelledBy="alert-modal-title"
      className="w-full max-w-2xl max-h-[88vh] overflow-hidden"
    >
      <div className="flex max-h-[88vh] flex-col">
        {/* Top bar */}
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-3.5">
          <span className="text-xs font-bold uppercase tracking-wider text-[var(--accent-bright)]">
            {alert ? alert.category : 'Alert'}
          </span>
          <div className="flex items-center gap-1.5">
            {alert && (
              <span className="text-xs tabular-nums text-[var(--text-muted)] mr-1">
                {formatAge(alert.published_at) === 'now' ? 'just now' : `${formatAge(alert.published_at)} ago`}
              </span>
            )}
            <button
              type="button"
              disabled={!onPrev}
              onClick={onPrev}
              aria-label="Previous story"
              title="Previous story (←)"
              className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-30 cursor-pointer"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              disabled={!onNext}
              onClick={onNext}
              aria-label="Next story"
              title="Next story (→)"
              className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-30 cursor-pointer"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
            {alert && (
              <button
                type="button"
                onClick={() => {
                  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return
                  window.speechSynthesis.cancel()
                  const text = translated
                    ? `${translated.title}. ${translated.summary}`
                    : `${alert.source_name}. ${alert.title}. ${alert.summary}`
                  window.speechSynthesis.speak(new SpeechSynthesisUtterance(text))
                }}
                aria-label="Listen to story"
                title="Listen (Text-to-Speech)"
                className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <Volume2 className="h-4 w-4" />
              </button>
            )}
            {alert && <AskInMenu item={alert} onNotify={onNotify} />}
            <button
              type="button"
              onClick={() => {
                if (!alert) return
                const nowSaved = toggleSaved(alert)
                setBookmarked(nowSaved)
                onNotify(nowSaved ? 'Saved to reading list' : 'Removed from Saved')
              }}
              aria-label={bookmarked ? 'Remove from saved' : 'Save story'}
              aria-pressed={bookmarked}
              className={`rounded-lg p-1.5 hover:bg-[var(--bg-hover)] cursor-pointer ${
                bookmarked ? 'text-[var(--accent-bright)]' : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Bookmark className={`h-4 w-4 ${bookmarked ? 'fill-current' : ''}`} />
            </button>
            {alert && <AlertShareMenu alertId={alert.id} title={alert.title} onNotify={onNotify} size="md" />}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close alert dialog"
              className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Scrollable body */}
        <div className="overflow-y-auto p-5 space-y-5">
          {loading ? (
            <div className="space-y-3 py-8">
              <div className="h-5 w-3/4 animate-pulse rounded bg-[var(--bg-elevated)]" />
              <div className="h-20 w-full animate-pulse rounded bg-[var(--bg-elevated)]" />
            </div>
          ) : !alert ? (
            <div className="py-10 text-center text-sm text-[var(--text-secondary)]">
              {error ?? 'Alert unavailable'}
            </div>
          ) : (
            <>
              {mediaSrc && (
                <figure className="mb-3 overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]">
                  <img
                    src={mediaSrc}
                    alt={alert.title}
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    onError={() => (articleImage ? setImgError(true) : setStockError(true))}
                    className="h-44 w-full object-cover sm:h-52"
                  />
                </figure>
              )}
              <div>
                <h1 id="alert-modal-title" className="text-lg font-bold leading-snug text-[var(--text-primary)]">
                  {alert.title}
                </h1>
                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                      alert.impact_direction === 'up'
                        ? 'bg-[var(--accent-pill)] text-[var(--accent-bright)]'
                        : alert.impact_direction === 'down'
                        ? 'bg-red-500/15 text-red-400'
                        : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {alert.impact_asset}
                    {alert.impact_direction === 'up' && <ArrowUpRight className="h-3.5 w-3.5" />}
                    {alert.impact_direction === 'down' && <ArrowDownRight className="h-3.5 w-3.5" />}
                    {alert.impact_direction === 'neutral' && <Minus className="h-3.5 w-3.5" />}
                  </span>
                  {alert.tickers.map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => {
                        onFilterTopic(`filter.ticker:${t}`)
                        onClose()
                      }}
                      className="rounded-full bg-[var(--bg-elevated)] px-2.5 py-0.5 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--accent-bright)] cursor-pointer"
                    >
                      #{t}
                    </button>
                  ))}
                </div>
              </div>

              {/* Push alert CTA */}
              <div className="mt-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3">
                <div className="flex items-center gap-2 mb-1">
                  <Bell className="h-4 w-4 text-[var(--accent-bright)]" />
                  <span className="text-xs font-semibold text-[var(--text-primary)]">
                    Get push alerts for stories like this
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onOpenPro()
                      onClose()
                    }}
                    className={`flex-1 rounded-lg py-1.5 px-3 text-xs font-semibold cursor-pointer transition-colors ${
                      isPro
                        ? 'bg-[var(--accent-pill)] text-[var(--accent-bright)] border border-[var(--accent-border)] hover:bg-[var(--accent-pill)]/80'
                        : 'bg-[var(--bg-card)] text-[var(--text-primary)] border border-[var(--border-subtle)] hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    {isPro
                      ? 'Open Webhooks in Pro Settings'
                      : `Upgrade to Pro for push alerts`}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const shareUrl = `${window.location.origin}/alert/${alert.id}`
                      const summaryText = (alert.short || alert.summary || alert.title).slice(0, 220)
                      const thread = `1/ BREAKING: ${alert.title}\n\n2/ Why it matters: ${summaryText}\n\n3/ Source: ${alert.source_name} (${alert.category}) · Live wire: ${shareUrl}`
                      navigator.clipboard?.writeText(thread).then(() => onNotify('Copied X thread draft')).catch(() => onNotify('Copy failed'))
                    }}
                    className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    Copy X Thread
                  </button>
                </div>
                <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                  {isPro
                    ? 'Set up Discord, Slack, Telegram, or JSON webhooks for breaking stories matching this ticker or topic.'
                    : 'Pro subscribers get real-time push webhooks on boolean queries — no 5-minute delay.'}
                </p>
              </div>

              {/* Source Card */}
              <div>
                <div className="mb-1.5 flex items-center justify-between text-xs font-semibold text-[var(--text-muted)]">
                  <span>Source</span>
                  <button
                    type="button"
                    onClick={() => {
                      const cur = loadMutedSources()
                      if (!cur.includes(alert.source_name)) {
                        saveMutedSources([...cur, alert.source_name])
                      }
                      onNotify(`Muted ${alert.source_name} (unmute anytime in Filters)`)
                      onClose()
                    }}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--danger)] cursor-pointer"
                  >
                    <EyeOff className="h-3 w-3" />
                    <span>Mute {alert.source_name}</span>
                  </button>
                </div>
                <a
                  href={alert.source_url}
                  target="_blank"
                  rel="noreferrer"
                  className="block rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3.5 hover:border-[var(--border-strong)]"
                >
                  <div className="flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-[var(--accent-bright)]">{alert.source_name}</span>
                      <span className="text-[var(--text-muted)]">{alert.source_domain}</span>
                    </div>
                    <span className="flex items-center gap-1 text-[var(--text-muted)]">
                      {formatAge(alert.published_at) === 'now' ? 'just now' : `${formatAge(alert.published_at)} ago`}
                      <ExternalLink className="h-3.5 w-3.5" />
                    </span>
                  </div>
                  <p className="mt-1.5 text-sm text-[var(--text-primary)]">{alert.summary}</p>
                </a>
              </div>

              {/* NVIDIA AI Takeaways, Opposing View & Translation */}
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40 p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                    <Sparkles className="h-3.5 w-3.5 text-[var(--accent-bright)]" />
                    <span>AI Desk</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {!aiAnalysis && (
                      <button
                        type="button"
                        disabled={aiLoading}
                        onClick={() => {
                          setAiLoading(true)
                          api
                            .analyzeAlert(alert.id)
                            .then(setAiAnalysis)
                            .catch(() => onNotify('AI analysis unavailable'))
                            .finally(() => setAiLoading(false))
                        }}
                        className="rounded-full bg-[var(--accent-pill)] border border-[var(--accent-border)] px-3 py-1 text-[11px] font-semibold text-[var(--accent-bright)] hover:opacity-90 disabled:opacity-50 cursor-pointer"
                      >
                        {aiLoading ? 'Analyzing…' : 'Analyze with AI'}
                      </button>
                    )}
                    {!perspective && (
                      <button
                        type="button"
                        disabled={perspLoading}
                        onClick={() => {
                          setPerspLoading(true)
                          api
                            .getPerspective(alert.id)
                            .then(setPerspective)
                            .catch(() => onNotify('Perspective unavailable'))
                            .finally(() => setPerspLoading(false))
                        }}
                        className="inline-flex items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3 py-1 text-[11px] font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-50 cursor-pointer"
                      >
                        <Scale className="h-3 w-3" />
                        <span>{perspLoading ? 'Loading…' : 'Opposing View'}</span>
                      </button>
                    )}
                    <div className="inline-flex items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-1 text-[11px]">
                      <Globe className="h-3 w-3 text-[var(--text-muted)]" />
                      <select
                        aria-label="Translate story"
                        disabled={transLoading}
                        value={translated?.lang || ''}
                        onChange={(e) => {
                          const lang = e.target.value
                          if (!lang) {
                            setTranslated(null)
                            return
                          }
                          setTransLoading(true)
                          api
                            .translateAlert(alert.id, lang)
                            .then(setTranslated)
                            .catch(() => onNotify('Translation unavailable'))
                            .finally(() => setTransLoading(false))
                        }}
                        className="bg-transparent text-[11px] font-medium text-[var(--text-primary)] focus:outline-none cursor-pointer"
                      >
                        <option value="" className="bg-[var(--bg-card)]">Translate</option>
                        {['Spanish', 'French', 'German', 'Hindi', 'Japanese', 'Chinese', 'Arabic'].map((l) => (
                          <option key={l} value={l} className="bg-[var(--bg-card)]">{l}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>

                {translated && (
                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-3 text-xs space-y-1">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--accent-bright)]">
                      {translated.lang} Translation
                    </div>
                    <div className="font-semibold text-[var(--text-primary)]">{translated.title}</div>
                    <p className="text-[var(--text-secondary)]">{translated.summary}</p>
                  </div>
                )}

                {perspective && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                    <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-2.5">
                      <div className="text-[11px] font-bold uppercase text-emerald-400">Bull Case</div>
                      <p className="mt-1 text-[11px] text-[var(--text-primary)]">{perspective.bull_case}</p>
                    </div>
                    <div className="rounded-xl border border-rose-500/25 bg-rose-500/10 p-2.5">
                      <div className="text-[11px] font-bold uppercase text-rose-400">Bear Case</div>
                      <p className="mt-1 text-[11px] text-[var(--text-primary)]">{perspective.bear_case}</p>
                    </div>
                    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-2.5">
                      <div className="text-[11px] font-bold uppercase text-[var(--amber)]">Blindspot</div>
                      <p className="mt-1 text-[11px] text-[var(--text-secondary)]">{perspective.blindspot}</p>
                    </div>
                  </div>
                )}
                {aiAnalysis && (
                  <div className="mt-2.5 space-y-2 text-xs text-[var(--text-secondary)]">
                    <ul className="list-disc pl-4 space-y-1">
                      {aiAnalysis.takeaways.map((t, idx) => (
                        <li key={idx}>{t}</li>
                      ))}
                    </ul>
                    {aiAnalysis.impact_note && (
                      <div className="rounded-lg bg-[var(--bg-card)] px-3 py-2 text-[11px] font-medium text-[var(--accent-bright)]">
                        {aiAnalysis.impact_note}
                      </div>
                    )}
                    <AiFollowupBox
                      category={alert.category}
                      alertId={alert.id}
                      initialSuggestions={['Market impact?', 'Related macro risk?', 'What to watch next?']}
                    />
                  </div>
                )}
              </div>

              {/* Related Stories */}
              {data && data.related_stories.length > 0 && (
                <div>
                  <div className="mb-1.5 text-xs font-semibold text-[var(--text-muted)]">Related stories</div>
                  <div className="divide-y divide-[var(--border-subtle)] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40">
                    {data.related_stories.map((rel) => (
                      <button
                        key={rel.id}
                        type="button"
                        onClick={() => onSelectAlert(rel.id)}
                        className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 text-[11px]">
                            <span className="text-[var(--text-muted)] tabular-nums">{formatAge(rel.published_at)}</span>
                            <span className="font-bold text-[var(--accent-bright)]">{rel.source_name}</span>
                          </div>
                          <div className="mt-0.5 text-xs font-bold uppercase text-[var(--text-primary)]">
                            {rel.title}
                          </div>
                        </div>
                        <ChevronRight className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Importance Score Breakdown */}
              {data && (
                <div>
                  <div className="mb-2 text-xs font-semibold text-[var(--text-muted)]">Importance</div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                    {data.importance_breakdown.map((metric) => (
                      <div
                        key={metric.label}
                        className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 p-2.5"
                      >
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-[var(--text-muted)]">{metric.label}</span>
                          <span className="font-mono-num font-bold text-[var(--text-primary)]">{metric.score}</span>
                        </div>
                        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-[var(--border-strong)]">
                          <div
                            className="h-full rounded-full bg-[var(--accent)]"
                            style={{ width: `${Math.min(100, metric.score)}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Topics & Country */}
              <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border-subtle)] pt-3">
                <span className="text-xs text-[var(--text-muted)]">Topics:</span>
                {alert.topics.map((tp) => (
                  <button
                    key={tp}
                    type="button"
                    onClick={() => {
                      onFilterTopic(`filter.category:${tp}`)
                      onClose()
                    }}
                    className="rounded-full border border-[var(--border-subtle)] px-2.5 py-0.5 text-xs font-medium text-[var(--text-secondary)] hover:border-[var(--accent)] cursor-pointer"
                  >
                    {tp}
                  </button>
                ))}
                <span className="ml-2 text-xs text-[var(--text-muted)]">Country:</span>
                <button
                  type="button"
                  onClick={() => {
                    onFilterTopic(`filter.country:"${alert.country}"`)
                    onClose()
                  }}
                  className="rounded-full border border-[var(--border-subtle)] px-2.5 py-0.5 text-xs font-medium text-[var(--text-secondary)] hover:border-[var(--accent)] cursor-pointer"
                >
                  {alert.country}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </ModalDialog>
  )
}
