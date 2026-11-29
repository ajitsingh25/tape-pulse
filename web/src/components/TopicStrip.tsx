interface Topic {
  label: string
  query: string
}

interface TopicStripProps {
  activeQuery: string
  onSelectTopic: (query: string) => void
}

const TOPICS: Topic[] = [
  { label: '#FinancialMarkets', query: 'market OR stocks OR S&P OR Nasdaq' },
  { label: '#CentralBanks', query: 'Fed OR ECB OR BOE OR rate OR inflation' },
  { label: '#AI', query: 'AI OR Nvidia OR OpenAI OR Anthropic OR chip' },
  { label: '#Bitcoin', query: 'BTC OR Bitcoin OR ETH OR crypto' },
  { label: '#Energy', query: 'oil OR OPEC OR LNG OR gas OR energy' },
  { label: '#Geopolitics', query: 'Ukraine OR Gaza OR Iran OR China OR NATO OR sanctions' },
  { label: '#Cybersecurity', query: 'cyber OR CISA OR breach OR hack OR vulnerability' },
  { label: '#Earnings', query: 'earnings OR revenue OR guidance OR profit' },
]

export function TopicStrip({ activeQuery, onSelectTopic }: TopicStripProps) {
  return (
    <div className="no-scrollbar flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5" aria-label="Trending topics">
      {TOPICS.map((topic) => {
        const isActive = activeQuery.trim() === topic.query
        return (
          <button
            key={topic.label}
            type="button"
            onClick={() => onSelectTopic(isActive ? '' : topic.query)}
            className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition-colors cursor-pointer ${
              isActive
                ? 'border-[var(--accent-border)] bg-[var(--accent-pill)] text-[var(--accent-bright)]'
                : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
            }`}
          >
            {topic.label}
          </button>
        )
      })}
    </div>
  )
}
