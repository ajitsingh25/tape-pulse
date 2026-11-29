import { useState } from 'react'
import { Send } from 'lucide-react'
import { api } from '../api'
import type { AiFollowupResponse } from '../types'

interface AiFollowupBoxProps {
  category?: string
  alertId?: string
  initialSuggestions?: string[]
}

const MAX_TURNS = 3

export function AiFollowupBox({
  category = 'All',
  alertId = '',
  initialSuggestions = ['Key market risks?', 'Affected tickers?', 'Next macro catalyst?'],
}: AiFollowupBoxProps) {
  const [turns, setTurns] = useState<{ q: string; res: AiFollowupResponse }[]>([])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)

  const submitQuestion = async (rawQ: string) => {
    const q = rawQ.trim()
    if (!q || loading || turns.length >= MAX_TURNS) return
    setLoading(true)
    try {
      const res = await api.askAiFollowup({
        question: q,
        category,
        alert_id: alertId,
        history: turns.map((t) => ({ q: t.q, a: t.res.answer })),
      })
      setTurns((prev) => [...prev, { q, res }])
      setInput('')
    } catch {
      // ignore transient error
    } finally {
      setLoading(false)
    }
  }

  const last = turns[turns.length - 1]
  const suggestions = last?.res.suggestions?.length ? last.res.suggestions : initialSuggestions

  return (
    <div className="mt-3 border-t border-[var(--border-subtle)] pt-3 space-y-2.5">
      {turns.length > 0 && (
        <div className="space-y-2">
          {turns.map((t, idx) => (
            <div key={idx} className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/55 p-3 text-xs space-y-1.5">
              <div className="font-semibold text-[var(--text-primary)]">{t.q}</div>
              <div className="text-[var(--text-secondary)] leading-relaxed">{t.res.answer}</div>
              {t.res.sources.length > 0 && (
                <div className="flex flex-wrap gap-1 pt-0.5">
                  {t.res.sources.map((s) => (
                    <span
                      key={s}
                      className="rounded-full bg-[var(--accent-pill)] px-2 py-0.5 text-[10px] font-semibold text-[var(--accent-bright)]"
                    >
                      {s}
                    </span>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {turns.length >= MAX_TURNS ? (
        <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
          <span>3/3 follow-ups used</span>
          <button
            type="button"
            onClick={() => setTurns([])}
            className="font-semibold text-[var(--accent-bright)] hover:underline cursor-pointer"
          >
            Reset
          </button>
        </div>
      ) : (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] font-mono-num font-semibold text-[var(--text-muted)]">
              Follow-up {turns.length + 1}/{MAX_TURNS}
            </span>
            {suggestions.map((s) => (
              <button
                key={s}
                type="button"
                disabled={loading}
                onClick={() => submitQuestion(s)}
                className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-0.5 text-[11px] text-[var(--text-secondary)] hover:border-[var(--accent-border)] hover:text-[var(--accent-bright)] disabled:opacity-50 cursor-pointer"
              >
                {s}
              </button>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault()
              submitQuestion(input)
            }}
            className="flex items-center gap-2"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask a direct follow-up…"
              disabled={loading}
              className="min-w-0 flex-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-border)] focus:outline-none"
            />
            <button
              type="submit"
              disabled={loading || !input.trim()}
              aria-label="Send follow-up"
              className="rounded-full bg-[var(--text-primary)] p-1.5 text-[var(--bg-app)] hover:opacity-90 disabled:opacity-40 cursor-pointer"
            >
              <Send className="h-3.5 w-3.5" />
            </button>
          </form>
        </div>
      )}
    </div>
  )
}
