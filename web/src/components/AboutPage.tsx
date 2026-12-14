import { Compass, Database, KeyRound, Mail, Server, ShieldCheck } from 'lucide-react'

const SECTIONS = [
  {
    icon: Database,
    title: 'Where the data comes from',
    body: 'TapePulse reads public, keyless sources: 84 RSS feeds from publishers across finance, crypto, politics, tech and energy; Binance and Yahoo market quotes; US Treasury debt and monthly statements; BLS macro series; ForexFactory for the economic calendar; Mempool.space for Bitcoin blocks; Polymarket odds; USGS earthquakes; CoinGecko stablecoins; and public service-status pages.',
  },
  {
    icon: Server,
    title: 'What gets computed',
    body: 'Headlines are classified, scored for importance, tagged with tickers and a country, and deduplicated across sources. On top of that TapePulse computes its own signals: a geopolitical stress index, theme scores that combine news, price, prediction-market and liquidation components, and a cross-signal Market Playbook with explicit catalysts and invalidation levels.',
  },
  {
    icon: KeyRound,
    title: 'Free and Pro',
    body: 'The wire, calendar, releases, liquidations, halving and debt pages are free to read. The free wire runs on a five-minute delay. A Pro account removes the delay and unlocks webhook delivery (Discord, Slack, Telegram, JSON), developer API keys and MCP tool calls for AI agents, plus a higher AI quota.',
  },
  {
    icon: ShieldCheck,
    title: 'For AI agents',
    body: 'The public API guide lives at tapepulse-api.onrender.com/llms.txt, and MCP tools are listed at /mcp/tools. Agents can read the wire, the liquidation heatmap, the macro calendar and the Playbook; tool execution requires a Pro key.',
  },
]

export function AboutPage() {
  return (
    <div className="mx-auto w-full min-w-0 max-w-4xl px-4 py-6">
      <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--accent-bright)]">
        <Compass className="h-4 w-4" />
        <span>About</span>
      </div>
      <h1 className="mt-1 font-display text-3xl font-bold text-[var(--text-primary)]">TapePulse</h1>
      <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[var(--text-secondary)]">
        A real-time market and macro wire. TapePulse puts global news, market prices, liquidations,
        the macro calendar and sovereign debt on one screen, then adds its own cross-signal read
        on top.
      </p>

      <div className="mt-6 grid gap-4 sm:grid-cols-2">
        {SECTIONS.map((section) => {
          const Icon = section.icon
          return (
            <section key={section.title} className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5">
              <div className="flex items-center gap-2 text-sm font-bold text-[var(--text-primary)]">
                <Icon className="h-4 w-4 text-[var(--accent-bright)]" />
                <h2>{section.title}</h2>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-[var(--text-secondary)]">{section.body}</p>
            </section>
          )
        })}
      </div>

      <section className="mt-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5">
        <div className="flex items-center gap-2 text-sm font-bold text-[var(--text-primary)]">
          <Mail className="h-4 w-4 text-[var(--accent-bright)]" />
          <h2>Contact</h2>
        </div>
        <p className="mt-2 text-xs leading-relaxed text-[var(--text-secondary)]">
          Questions, feedback or data corrections:{' '}
          <a href="mailto:ajit.web25@gmail.com" className="font-semibold text-[var(--accent-bright)] hover:underline">
            ajit.web25@gmail.com
          </a>
        </p>
        <p className="mt-2 text-xs leading-relaxed text-[var(--text-muted)]">
          Educational market information. Not personalized investment advice.
        </p>
      </section>
    </div>
  )
}
