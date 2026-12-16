import { useMemo, useState } from 'react'
import { BarChart3, Trash2, X } from 'lucide-react'
import { clearReadHistory, loadReadHistory } from '../lib/readingHistory'
import { ModalDialog } from './ModalDialog'

interface ReadingPulseModalProps {
  open: boolean
  onClose: () => void
}

function summarize(entries: { key: string }[]): { label: string; count: number; pct: number }[] {
  const counts = new Map<string, number>()
  for (const e of entries) {
    counts.set(e.key, (counts.get(e.key) || 0) + 1)
  }
  const total = entries.length || 1
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([label, count]) => ({
      label,
      count,
      pct: Math.round((count / total) * 100),
    }))
}

export function ReadingPulseModal({ open, onClose }: ReadingPulseModalProps) {
  const [nonce, setNonce] = useState(0)
  const history = useMemo(() => {
    void nonce
    return open ? loadReadHistory() : []
  }, [open, nonce])

  const byCategory = useMemo(() => summarize(history.map((h) => ({ key: h.category }))), [history])
  const byBias = useMemo(() => summarize(history.map((h) => ({ key: h.source_bias }))), [history])
  const byRegion = useMemo(() => summarize(history.map((h) => ({ key: h.country }))), [history])

  return (
    <ModalDialog open={open} onClose={onClose} labelledBy="reading-pulse-title" className="w-full max-w-xl max-h-[85vh] overflow-hidden">
      <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-3.5">
        <div className="flex items-center gap-2">
          <BarChart3 className="h-4 w-4 text-[var(--accent-bright)]" />
          <h2 id="reading-pulse-title" className="text-sm font-bold text-[var(--text-primary)]">
            My Reading Pulse ({history.length} {history.length === 1 ? 'story' : 'stories'})
          </h2>
        </div>
        <div className="flex items-center gap-1.5">
          {history.length > 0 && (
            <button
              type="button"
              onClick={() => {
                clearReadHistory()
                setNonce((n) => n + 1)
              }}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-rose-400 cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Reset</span>
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close reading stats"
            className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
      <div className="overflow-y-auto p-5 space-y-5 max-h-[calc(85vh-60px)]">
        {history.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)]">
            Open any story on the wire or magazine feed to build your personal topic, region, and source-leaning breakdown.
          </p>
        ) : (
          <>
            {[
              { title: 'Source Leaning Balance', rows: byBias },
              { title: 'Topics Read', rows: byCategory },
              { title: 'Regions Followed', rows: byRegion },
            ].map((section) => (
              <div key={section.title} className="space-y-2">
                <div className="text-xs font-semibold text-[var(--text-secondary)]">{section.title}</div>
                <div className="space-y-1.5">
                  {section.rows.map((r) => (
                    <div key={r.label} className="space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className="font-medium text-[var(--text-primary)]">{r.label}</span>
                        <span className="tabular-nums text-[var(--text-muted)]">
                          {r.count} ({r.pct}%)
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
                        <div className="h-full rounded-full bg-[var(--accent-bright)]" style={{ width: `${r.pct}%` }} />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </>
        )}
      </div>
    </ModalDialog>
  )
}
