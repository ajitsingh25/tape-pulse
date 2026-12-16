import { useState, type MouseEvent } from 'react'
import { Bookmark, ExternalLink, Sparkles } from 'lucide-react'
import { formatAge } from '../api'
import { AskInMenu } from './AskInMenu'
import { AlertShareMenu } from './ShareMenu'
import type { AlertItem, QuoteItem } from '../types'
import { IMPACT_TIP, impactTone, whyLine } from '../lib/storyCard'

interface CardProps {
  item: AlertItem
  isHighlighted?: boolean
  isSaved: boolean
  clockTimes: boolean
  uppercase: boolean
  showShare: boolean
  quotes?: Record<string, QuoteItem>
  onSelect: (id: string) => void
  onFilterCountry: (country: string) => void
  onFilterTicker: (ticker: string) => void
  onToggleSave: (e: MouseEvent, item: AlertItem) => void
  onShare: (e: MouseEvent, item: AlertItem) => void
  onNotify: (msg: string) => void
}

export function ImpactBadge({ score, className = '' }: { score: number; className?: string }) {
  const tone = impactTone(score)
  const color =
    tone === 'high'
      ? 'bg-[var(--danger)]/15 text-[var(--danger)] border-[var(--danger)]/35'
      : tone === 'medium'
        ? 'bg-[var(--amber-pill)] text-[var(--amber)] border-[var(--amber)]/35'
        : 'bg-[var(--bg-elevated)] text-[var(--text-muted)] border-[var(--border-subtle)]'
  return (
    <span
      title={IMPACT_TIP}
      aria-label={`Impact score ${score} out of 100`}
      className={`inline-flex h-5 min-w-5 items-center justify-center rounded border px-1 font-mono-num text-[11px] font-bold tabular-nums ${color} ${className}`}
    >
      {score}
    </span>
  )
}

export function TickerChips({
  item,
  quotes,
  onFilterTicker,
  max = 3,
}: {
  item: AlertItem
  quotes?: Record<string, QuoteItem>
  onFilterTicker: (ticker: string) => void
  max?: number
}) {
  const tickers = (item.tickers || []).slice(0, max)
  if (!tickers.length) return null
  return (
    <>
      {tickers.map((t) => {
        const quote = quotes?.[t]
        const up = (quote?.change_pct ?? 0) >= 0
        return (
          <button
            key={t}
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              onFilterTicker(t)
            }}
            title={`Filter stories tagged ${t}`}
            className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-pill)] px-2 py-0.5 text-[11px] font-semibold text-[var(--accent-bright)] hover:opacity-85 cursor-pointer"
          >
            <span>${t}</span>
            {quote && (
              <span className={`font-mono-num tabular-nums ${up ? 'text-[var(--up)]' : 'text-[var(--danger)]'}`}>
                {up ? '+' : ''}
                {quote.change_pct.toFixed(1)}%
              </span>
            )}
          </button>
        )
      })}
    </>
  )
}

function StoryActions({
  item,
  isSaved,
  showShare,
  onToggleSave,
  onNotify,
  labels = false,
}: {
  item: AlertItem
  isSaved: boolean
  showShare: boolean
  onToggleSave: (e: MouseEvent, item: AlertItem) => void
  onNotify: (msg: string) => void
  labels?: boolean
}) {
  return (
    <div className="flex items-center gap-0.5">
      <button
        type="button"
        onClick={(e) => onToggleSave(e, item)}
        aria-label={isSaved ? `Remove ${item.title} from saved` : `Save ${item.title}`}
        className={`inline-flex items-center gap-1 rounded-lg p-1.5 text-[11px] font-medium cursor-pointer ${
          isSaved ? 'text-[var(--accent-bright)]' : 'text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]'
        }`}
      >
        <Bookmark className={`h-3.5 w-3.5 ${isSaved ? 'fill-current' : ''}`} />
        {labels && <span className="hidden sm:inline">{isSaved ? 'Saved' : 'Save'}</span>}
      </button>
      {showShare && <AlertShareMenu alertId={item.id} title={item.title} onNotify={onNotify} size="sm" />}
      <AskInMenu item={item} onNotify={onNotify} compact />
      <a
        href={item.source_url}
        target="_blank"
        rel="noreferrer"
        onClick={(e) => e.stopPropagation()}
        aria-label={`Read original on ${item.source_domain}`}
        className="inline-flex items-center gap-1 rounded-lg p-1.5 text-[11px] font-medium text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
      >
        <ExternalLink className="h-3.5 w-3.5" />
        {labels && <span className="hidden sm:inline">Original</span>}
      </a>
    </div>
  )
}

function ArticleThumb({
  src,
  title,
  size,
}: {
  src: string
  title: string
  size: 'lead' | 'card'
}) {
  const [failed, setFailed] = useState(false)
  if (!src || failed) return null
  return (
    <div
      className={
        size === 'lead'
          ? 'relative h-40 w-full overflow-hidden rounded-xl bg-[var(--bg-elevated)] sm:h-48 lg:h-full lg:min-h-[190px]'
          : 'relative h-16 w-16 shrink-0 overflow-hidden rounded-lg bg-[var(--bg-elevated)] sm:h-20 sm:w-20'
      }
    >
      <img
        src={src}
        alt={title}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="h-full w-full object-cover"
      />
    </div>
  )
}

export function LeadStoryCard({
  item,
  isSaved,
  clockTimes,
  uppercase,
  showShare,
  quotes,
  onSelect,
  onFilterCountry,
  onFilterTicker,
  onToggleSave,
  onShare: _onShare,
  onNotify,
}: CardProps) {
  const articleSrc = item.image_url || ''
  const why = whyLine(item)
  return (
    <article
      onClick={() => onSelect(item.id)}
      className="group overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] transition-colors hover:border-[var(--accent-border)] hover:bg-[var(--bg-hover)]/45 cursor-pointer"
    >
      <div className="flex flex-col gap-4 p-4 sm:p-5 lg:flex-row lg:items-stretch">
        <div className="flex min-w-0 flex-1 flex-col justify-between gap-3">
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              <ImpactBadge score={item.importance_overall} />
              {item.is_breaking && (
                <span className="inline-flex items-center gap-1 rounded bg-[var(--danger)] px-1.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-white">
                  <Sparkles className="h-2.5 w-2.5" /> Breaking
                </span>
              )}
              <span className="font-bold tracking-wide text-[var(--accent-bright)]">{item.source_name}</span>
              <span className="font-mono-num tabular-nums text-[var(--text-muted)]">
                {formatAge(item.published_at, clockTimes)}
              </span>
              {item.country && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    onFilterCountry(item.country === 'European Union' ? 'Europe' : item.country)
                  }}
                  className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 font-medium text-[var(--text-secondary)] hover:text-[var(--accent-bright)] cursor-pointer"
                >
                  {item.country}
                </button>
              )}
              <span className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 font-medium text-[var(--text-muted)]">
                {item.category}
              </span>
            </div>

            <h2
              className={`font-display text-xl font-semibold leading-[1.22] tracking-[-0.02em] text-[var(--text-primary)] group-hover:text-[var(--accent-bright)] sm:text-2xl ${
                uppercase ? 'uppercase' : ''
              }`}
            >
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  onSelect(item.id)
                }}
                className="text-left cursor-pointer"
              >
                {item.title}
              </button>
            </h2>

            {why && (
              <p className="line-clamp-3 text-[13px] leading-relaxed text-[var(--text-secondary)]">
                <span className="mr-1 font-semibold text-[var(--text-muted)]">{why.label}:</span>
                {why.text}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--divider)] pt-2.5">
            <div className="flex flex-wrap items-center gap-1">
              <TickerChips item={item} quotes={quotes} onFilterTicker={onFilterTicker} max={5} />
              {item.extra_sources_count > 0 && (
                <span className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] font-semibold text-[var(--text-secondary)]">
                  +{item.extra_sources_count} sources
                </span>
              )}
            </div>
            <StoryActions
              item={item}
              isSaved={isSaved}
              showShare={showShare}
              onToggleSave={onToggleSave}
              onNotify={onNotify}
              labels
            />
          </div>
        </div>
        {articleSrc && <ArticleThumb src={articleSrc} title={item.title} size="lead" />}
      </div>
    </article>
  )
}

export function MagazineCard({
  item,
  isHighlighted = false,
  isSaved,
  clockTimes,
  uppercase,
  showShare,
  quotes,
  onSelect,
  onFilterCountry,
  onFilterTicker,
  onToggleSave,
  onShare: _onShare,
  onNotify,
}: CardProps) {
  const [showRelated, setShowRelated] = useState(false)
  const why = whyLine(item)
  const articleSrc = item.image_url || ''

  return (
    <article
      onClick={() => onSelect(item.id)}
      className={`group flex flex-col justify-between overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] transition-colors hover:border-[var(--accent-border)] hover:bg-[var(--bg-hover)]/45 cursor-pointer ${
        isHighlighted ? 'ring-1 ring-[var(--accent-border)]' : ''
      }`}
    >
      <div className="flex flex-col gap-2 p-3.5">
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <div className="flex min-w-0 items-center gap-1.5">
            <ImpactBadge score={item.importance_overall} />
            <span className="truncate font-bold tracking-wide text-[var(--accent-bright)]">{item.source_name}</span>
            {item.country && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  onFilterCountry(item.country === 'European Union' ? 'Europe' : item.country)
                }}
                className="hidden shrink-0 rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 font-medium text-[var(--text-secondary)] hover:text-[var(--accent-bright)] cursor-pointer sm:inline"
              >
                {item.country}
              </button>
            )}
          </div>
          <span className="shrink-0 font-mono-num tabular-nums text-[var(--text-muted)]">
            {formatAge(item.published_at, clockTimes)}
          </span>
        </div>

        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1 space-y-1.5">
            <h2
              className={`text-[15px] font-semibold leading-snug text-[var(--text-primary)] group-hover:text-[var(--accent-bright)] line-clamp-2 ${
                uppercase ? 'uppercase' : ''
              }`}
            >
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  onSelect(item.id)
                }}
                className="text-left cursor-pointer"
              >
                {item.title}
              </button>
            </h2>
            {why && (
              <p className="line-clamp-2 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                <span className="mr-1 font-semibold text-[var(--text-muted)]">{why.label}:</span>
                {why.text}
              </p>
            )}
          </div>
          {articleSrc && <ArticleThumb src={articleSrc} title={item.title} size="card" />}
        </div>

        <div className="flex flex-wrap items-center gap-1">
          <TickerChips item={item} quotes={quotes} onFilterTicker={onFilterTicker} />
          {item.is_breaking && (
            <span className="inline-flex items-center gap-0.5 rounded bg-[var(--danger)]/15 px-1.5 py-0.5 text-[11px] font-bold text-[var(--danger)]">
              <Sparkles className="h-2.5 w-2.5" /> BREAKING
            </span>
          )}
          {item.extra_sources_count > 0 && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                if (item.related_sources && item.related_sources.length > 0) setShowRelated((s) => !s)
              }}
              className="rounded-full bg-[var(--bg-elevated)] border border-[var(--border-subtle)] px-2 py-0.5 text-[11px] font-semibold text-[var(--text-secondary)] hover:text-[var(--accent-bright)] cursor-pointer"
              title="Compare coverage across outlets"
            >
              +{item.extra_sources_count} sources
            </button>
          )}
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 border-t border-[var(--divider)] px-3 py-1.5">
        <span className="truncate text-[11px] font-medium text-[var(--text-muted)]">{item.category}</span>
        <StoryActions
          item={item}
          isSaved={isSaved}
          showShare={showShare}
          onToggleSave={onToggleSave}
          onNotify={onNotify}
        />
      </div>

      {showRelated && item.related_sources && item.related_sources.length > 0 && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="space-y-1.5 border-t border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5 text-xs"
        >
          <div className="text-[11px] font-semibold text-[var(--text-muted)]">
            Related coverage ({item.related_sources.length})
          </div>
          {item.related_sources.slice(0, 4).map((rel) => (
            <a
              key={rel.id}
              href={rel.source_url}
              target="_blank"
              rel="noreferrer"
              className="flex items-center justify-between gap-2 rounded-lg px-2 py-1 hover:bg-[var(--bg-hover)]"
            >
              <span className="truncate font-medium text-[var(--text-primary)]">{rel.title}</span>
              <span className="shrink-0 text-[11px] text-[var(--text-muted)]">
                {rel.source_name} · {rel.bias}
              </span>
            </a>
          ))}
        </div>
      )}
    </article>
  )
}
