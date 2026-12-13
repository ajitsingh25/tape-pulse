import { useState, type MouseEvent } from 'react'
import { Bookmark, ExternalLink, Sparkles } from 'lucide-react'
import { formatAge } from '../api'
import { AskInMenu } from './AskInMenu'
import { AlertShareMenu } from './ShareMenu'
import { estimateReadMinutes } from '../lib/forYou'
import type { AlertItem } from '../types'

interface CardProps {
  item: AlertItem
  isHighlighted?: boolean
  isSaved: boolean
  clockTimes: boolean
  uppercase: boolean
  showShare: boolean
  onSelect: (id: string) => void
  onFilterCountry: (country: string) => void
  onFilterTicker: (ticker: string) => void
  onToggleSave: (e: MouseEvent, item: AlertItem) => void
  onShare: (e: MouseEvent, item: AlertItem) => void
  onNotify: (msg: string) => void
}

export function LeadStoryCard({
  item,
  isSaved,
  clockTimes,
  uppercase,
  showShare,
  onSelect,
  onFilterCountry,
  onFilterTicker,
  onToggleSave,
  onShare: _onShare,
  onNotify,
}: CardProps) {
  const [imgError, setImgError] = useState(false)
  const [stockError, setStockError] = useState(false)
  const articleSrc = item.image_url && !imgError ? item.image_url : ''
  const stockSrc = !articleSrc && item.fallback_image_url && !stockError ? item.fallback_image_url : ''
  const hasMedia = Boolean(articleSrc || stockSrc)

  return (
    <article
      onClick={() => onSelect(item.id)}
      className="group grid grid-cols-1 lg:grid-cols-12 overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] transition-colors hover:border-[var(--accent-border)] hover:bg-[var(--bg-hover)]/45 cursor-pointer"
    >
      <div className={`${hasMedia ? 'lg:col-span-7' : 'lg:col-span-12'} flex flex-col justify-between gap-4 p-5 sm:p-6`}>
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <span
              className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider ${
                item.is_breaking
                  ? 'bg-[var(--danger)] text-white'
                  : 'bg-[var(--accent-pill)] text-[var(--accent-bright)]'
              }`}
            >
              {item.is_breaking && <Sparkles className="h-2.5 w-2.5" />}
              {item.is_breaking ? 'Breaking Lead' : 'Lead Story'}
            </span>
            <div className="flex items-center gap-1.5">
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[var(--accent)] text-[11px] font-bold text-[#07111a]">
                {item.source_name.slice(0, 2).toUpperCase()}
              </span>
              <span className="font-bold tracking-wide text-[var(--accent-bright)]">
                {item.source_name}
              </span>
              <span className="font-mono-num text-[var(--text-muted)] tabular-nums">
                {formatAge(item.published_at, clockTimes)} · {estimateReadMinutes(item)}m read
              </span>
            </div>
            {item.country && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  onFilterCountry(item.country === 'European Union' ? 'Europe' : item.country)
                }}
                className="rounded bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--accent-bright)] cursor-pointer"
              >
                {item.country}
              </button>
            )}
          </div>

          <h2
            className={`font-display text-2xl sm:text-[28px] font-semibold leading-[1.18] tracking-[-0.025em] text-[var(--text-primary)] group-hover:text-[var(--accent-bright)] ${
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

          {(item.short || item.summary) && (item.short || item.summary) !== item.title && (
            <p className="line-clamp-3 text-sm leading-relaxed text-[var(--text-secondary)]">
              {item.short || item.summary}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)]/80 pt-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {item.tickers?.slice(0, 4).map((t) => (
              <button
                key={t}
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  onFilterTicker(t)
                }}
                className="rounded-full bg-[var(--accent-pill)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--accent-bright)] hover:opacity-85 cursor-pointer"
              >
                #{t}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={(e) => onToggleSave(e, item)}
              aria-label={isSaved ? `Remove ${item.title} from saved` : `Save ${item.title}`}
              className={`rounded-lg p-1.5 cursor-pointer ${
                isSaved ? 'text-[var(--accent-bright)]' : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Bookmark className={`h-4 w-4 ${isSaved ? 'fill-current' : ''}`} />
            </button>
            {showShare && (
              <AlertShareMenu alertId={item.id} title={item.title} onNotify={onNotify} size="md" />
            )}
            <AskInMenu item={item} onNotify={onNotify} compact />
            <a
              href={item.source_url}
              target="_blank"
              rel="noreferrer"
              onClick={(e) => e.stopPropagation()}
              aria-label={`Read original on ${item.source_domain}`}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
            >
              <span>Read</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
        </div>
      </div>

      {hasMedia && (
        <div className="lg:col-span-5 relative min-h-[210px] overflow-hidden bg-[var(--bg-elevated)]">
          {articleSrc ? (
            <div className="relative h-full w-full">
              <img
                src={articleSrc}
                alt={item.title}
                loading="lazy"
                decoding="async"
                referrerPolicy="no-referrer"
                onError={() => setImgError(true)}
                className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
              />
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-transparent" />
            </div>
          ) : (
            <div
              className="relative h-full w-full"
              style={{ backgroundColor: item.fallback_image_color || undefined }}
              title={item.fallback_image_credit}
            >
              <img
                src={stockSrc}
                alt=""
                aria-hidden="true"
                loading="lazy"
                decoding="async"
                referrerPolicy="no-referrer"
                onError={() => setStockError(true)}
                className="h-full w-full object-cover opacity-90"
              />
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-transparent" />
            </div>
          )}
        </div>
      )}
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
  onSelect,
  onFilterCountry,
  onFilterTicker,
  onToggleSave,
  onShare: _onShare,
  onNotify,
}: CardProps) {
  const [imgError, setImgError] = useState(false)
  const [stockError, setStockError] = useState(false)
  const [showRelated, setShowRelated] = useState(false)
  const articleSrc = item.image_url && !imgError ? item.image_url : ''
  const stockSrc = !articleSrc && item.fallback_image_url && !stockError ? item.fallback_image_url : ''

  return (
    <article
      onClick={() => onSelect(item.id)}
      className={`group flex flex-col justify-between overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] transition-colors hover:border-[var(--accent-border)] hover:bg-[var(--bg-hover)]/45 cursor-pointer ${
        isHighlighted ? 'ring-1 ring-[var(--accent-border)]' : ''
      }`}
    >
      {(articleSrc || stockSrc) && (
        <div className="aspect-[16/9] w-full overflow-hidden bg-[var(--bg-elevated)]">
          {articleSrc ? (
            <div className="relative h-full w-full">
              <img
                src={articleSrc}
                alt={item.title}
                loading="lazy"
                decoding="async"
                referrerPolicy="no-referrer"
                onError={() => setImgError(true)}
                className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
              />
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-transparent" />
            </div>
          ) : (
            <div
              className="relative h-full w-full"
              style={{ backgroundColor: item.fallback_image_color || undefined }}
              title={item.fallback_image_credit}
            >
              <img
                src={stockSrc}
                alt=""
                aria-hidden="true"
                loading="lazy"
                decoding="async"
                referrerPolicy="no-referrer"
                onError={() => setStockError(true)}
                className="h-full w-full object-cover opacity-90 transition-transform duration-300 group-hover:scale-[1.03]"
              />
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-transparent" />
            </div>
          )}
        </div>
      )}

      <div className="flex flex-1 flex-col justify-between gap-3 p-4">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[var(--accent-pill)] text-[11px] font-bold text-[var(--accent-bright)]">
                {item.source_name.slice(0, 2).toUpperCase()}
              </span>
              <span className="font-bold tracking-wide text-[var(--accent-bright)]">
                {item.source_name}
              </span>
              {item.country && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    onFilterCountry(item.country === 'European Union' ? 'Europe' : item.country)
                  }}
                  className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--accent-bright)] cursor-pointer"
                >
                  {item.country}
                </button>
              )}
            </div>
            <span className="font-mono-num text-[var(--text-muted)] tabular-nums">
              {formatAge(item.published_at, clockTimes)} · {estimateReadMinutes(item)}m read
            </span>
          </div>

          <h2
            className={`font-display text-[18px] font-semibold leading-snug text-[var(--text-primary)] group-hover:text-[var(--accent-bright)] line-clamp-3 ${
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

          {(item.short || item.summary) && (item.short || item.summary) !== item.title && (
            <p className="line-clamp-2 text-xs leading-relaxed text-[var(--text-secondary)]">
              {item.short || item.summary}
            </p>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-[var(--border-subtle)]/70 pt-2.5">
          <div className="flex flex-wrap items-center gap-1">
            {item.tickers?.slice(0, 3).map((t) => (
              <button
                key={t}
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  onFilterTicker(t)
                }}
                className="rounded-full bg-[var(--accent-pill)] px-2 py-0.5 text-[11px] font-semibold text-[var(--accent-bright)] hover:opacity-85 cursor-pointer"
              >
                #{t}
              </button>
            ))}
            {item.source_bias && (
              <span
                className="rounded px-1.5 py-0.5 text-[10px] font-semibold bg-[var(--bg-elevated)] text-[var(--text-secondary)] border border-[var(--border-subtle)]"
                title={`Factuality: ${item.source_factuality || 'High'}`}
              >
                {item.source_bias}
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
            {item.is_breaking && (
              <span className="inline-flex items-center gap-0.5 rounded bg-[var(--danger)]/15 px-1.5 py-0.5 text-[11px] font-bold text-[var(--danger)]">
                <Sparkles className="h-2.5 w-2.5" /> BREAKING
              </span>
            )}
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={(e) => onToggleSave(e, item)}
              aria-label={isSaved ? `Remove ${item.title} from saved` : `Save ${item.title}`}
              className={`rounded-lg p-1.5 cursor-pointer ${
                isSaved ? 'text-[var(--accent-bright)]' : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Bookmark className={`h-3.5 w-3.5 ${isSaved ? 'fill-current' : ''}`} />
            </button>
            {showShare && (
              <AlertShareMenu alertId={item.id} title={item.title} onNotify={onNotify} size="sm" />
            )}
            <AskInMenu item={item} onNotify={onNotify} compact />
            <a
              href={item.source_url}
              target="_blank"
              rel="noreferrer"
              onClick={(e) => e.stopPropagation()}
              aria-label={`Read original on ${item.source_domain}`}
              className="rounded-lg p-1.5 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
        </div>
        {showRelated && item.related_sources && item.related_sources.length > 0 && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="mt-2.5 space-y-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5 text-xs"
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
      </div>
    </article>
  )
}
