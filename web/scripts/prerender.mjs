/**
 * Per-route HTML shells for the SPA.
 *
 * Every route gets its own title, description, canonical, OG tags and a small
 * static content block inside #root (React replaces it on mount, so users see
 * nothing duplicated, while crawlers that don't run JS get real content).
 * Runs after `vite build`; vercel.json rewrites each route to its file.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const ORIGIN = 'https://tape-pulse.vercel.app'

const ROUTES = [
  {
    path: '/',
    file: 'index.html',
    title: 'TapePulse — Real-Time Market & Macro Wire',
    h1: 'TapePulse News Terminal',
    description:
      'Real-time financial news terminal: global macro and crypto wire, economic calendar, live releases, liquidation heatmap and AI market briefs.',
    blurb:
      'TapePulse is a real-time financial news terminal. It aggregates 84 public RSS feeds across finance, crypto, stocks, politics, tech and energy, and pairs them with live market data: crypto prices, major indices, gold, oil, Treasury yields, VIX and the Fear & Greed index. Every story is scored for importance, tagged with tickers and a country, and deduplicated across sources. The wire is readable without an account; signing in adds history, saved stories and real-time delivery.',
  },
  {
    path: '/playbook',
    file: 'playbook.html',
    title: 'Cross-Signal Market Playbook — TapePulse',
    h1: 'Cross-Signal Market Playbook',
    description: 'AI synthesis of live prices, Polymarket odds, liquidation skew, macro catalysts and breaking headlines into a daily market playbook.',
    blurb:
      'The Market Playbook combines live index and rate prices, Polymarket implied odds, 24-hour liquidation skew, upcoming economic calendar prints and the highest-importance wire headlines into one cross-signal view. It states the current market regime, what changed since the last update, the next catalysts, the stories driving the read, and scenario rows for major assets with explicit triggers and invalidation levels. It is educational synthesis, not personalized investment advice.',
  },
  {
    path: '/economic-calendar',
    file: 'economic-calendar.html',
    title: 'Economic Calendar — TapePulse',
    h1: 'Economic & Macro Calendar',
    description: 'Upcoming and released macro events with forecast, previous and actual prints, filterable by country and category.',
    blurb:
      'The economic calendar tracks central-bank decisions, inflation reports, employment data and other macro indicators with forecast, previous and actual values. Events are grouped by day in UTC, filterable by country, category and importance, with a monthly grid for browsing. Live-release flags mark events that TapePulse is tracking in real time, so you can see which print is about to move markets before it lands.',
  },
  {
    path: '/releases',
    file: 'releases.html',
    title: 'Live Macro Releases — TapePulse',
    h1: 'Live Macro Releases',
    description: 'Real-time macro indicator releases with actual vs forecast deltas from BLS and scheduled prints.',
    blurb:
      'Live Macro Releases streams official macro prints as they publish: unemployment, CPI and nonfarm payrolls from the BLS, plus scheduled releases across countries. Each row shows the actual value beside its forecast and previous reading with the resulting delta, so the surprise is obvious at a glance. The table auto-refreshes and separates released prints from upcoming ones.',
  },
  {
    path: '/liquidations',
    file: 'liquidations.html',
    title: 'Crypto Liquidations Heatmap — TapePulse',
    h1: 'Crypto Liquidations Heatmap',
    description: '24h crypto futures liquidation totals, asset and exchange heatmaps, and a live OKX/Bybit liquidation stream.',
    blurb:
      'Crypto Liquidations aggregates forced closures from perpetual futures venues and presents them as a 24-hour KPI strip, an interactive treemap by asset, exchange or both, per-minute and historical charts, and a live stream from the OKX and Bybit public WebSockets. Longs versus shorts are split explicitly, so you can see which side is being carried out of the market and where the largest notional clusters sit.',
  },
  {
    path: '/bitcoin-halving',
    file: 'bitcoin-halving.html',
    title: 'Bitcoin Halving Countdown — TapePulse',
    h1: 'Bitcoin Halving Countdown',
    description: 'Live countdown to the next Bitcoin halving, cycle progress, BTC price and recent mined blocks.',
    blurb:
      'The Bitcoin halving tracker counts down to block 1,050,000, shows progress through the current 210,000-block cycle, live BTC price and the block reward step from 3.125 to 1.5625 BTC. Recent blocks from Mempool.space are charted by block time, transaction count and predicted date, so you can watch the network slow down or speed up against its ten-minute target.',
  },
  {
    path: '/debt-tracker',
    file: 'debt-tracker.html',
    title: 'Global Sovereign Debt Tracker — TapePulse',
    h1: 'Global Sovereign Debt Tracker',
    description: 'Debt-to-GDP, estimated sovereign debt and risk tiers for the top 15 GDP economies (IMF WEO, World Bank).',
    blurb:
      'This tracker ranks the fifteen largest economies by debt-to-GDP using IMF World Economic Outlook data through DBnomics and World Bank figures, alongside absolute debt and GDP in trillions and year-over-year change. Each country is assigned a risk tier so structural leverage is comparable at a glance. It refreshes from the same public sources the rest of the terminal uses, with no key required.',
  },
  {
    path: '/us-debt',
    file: 'us-debt.html',
    title: 'US National Debt Clock — TapePulse',
    h1: 'US National Debt Clock',
    description: 'Live US national debt and fiscal-year spending counters with Treasury debt reports and historical context.',
    blurb:
      'The US national debt clock anchors to the latest Treasury "Debt to the Penny" print and accrues at the published rate, next to fiscal-year government spending and the distance to the debt ceiling. Recent daily Treasury reports are tableted with daily change, and a long-run history chart puts the current level in context. Everything comes from the public Treasury Fiscal Data API.',
  },
]

const escapeHtml = (value) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const dist = resolve('dist')
const shell = readFileSync(resolve(dist, 'index.html'), 'utf8')

const NAV = ROUTES.map((r) => `<li><a href="${r.path}">${escapeHtml(r.h1)}</a></li>`).join('')

for (const route of ROUTES) {
  const title = escapeHtml(route.title)
  const description = escapeHtml(route.description)
  const canonical = `${ORIGIN}${route.path}`

  const staticContent =
    `<main style="max-width:52rem;margin:2rem auto;padding:0 1rem;font-family:Inter,system-ui,sans-serif">` +
    `<h1>${escapeHtml(route.h1)}</h1>` +
    `<p>${escapeHtml(route.blurb)}</p>` +
    `<h2>All TapePulse sections</h2>` +
    `<nav aria-label="TapePulse sections"><ul>${NAV}</ul></nav>` +
    `<h2>Live data sources</h2>` +
    `<p>84 public RSS feeds, Binance and Yahoo market quotes, US Treasury debt data, BLS macro series, ` +
    `Polymarket odds, USGS earthquakes, CoinGecko stablecoins and public service-status pages. ` +
    `ForexFactory supplies the economic calendar and Mempool.space the Bitcoin block data. ` +
    `No API key is required to read the wire.</p>` +
    `<h2>How TapePulse works</h2>` +
    `<p>Public feeds and APIs are ingested continuously into a local SQLite store. Headlines are classified, ` +
    `deduplicated across sources and scored for importance before they reach the wire. Market quotes, ` +
    `liquidation events from exchange WebSockets and the macro calendar update alongside them. ` +
    `The Market Playbook synthesizes the same inputs into a regime read with explicit catalysts and ` +
    `invalidation levels, and the conviction engine scores themes from news, price, prediction-market ` +
    `and liquidation signals.</p>` +
    `<h2>Free and Pro</h2>` +
    `<p>The wire, calendar, releases, liquidations, halving and debt pages are free to read. ` +
    `A Pro account removes the five-minute wire delay and unlocks webhook delivery (Discord, Slack, ` +
    `Telegram, JSON), developer API keys and MCP tool execution for AI agents, plus a higher AI quota.</p>` +
    `<h2>For AI agents</h2>` +
    `<p>The public API guide is at <a href="https://tapepulse-api.onrender.com/llms.txt">tapepulse-api.onrender.com/llms.txt</a> ` +
    `and MCP tools are listed at <a href="https://tapepulse-api.onrender.com/mcp/tools">/mcp/tools</a>.</p>` +
    `<h2>Contact</h2>` +
    `<p>Questions, feedback or data corrections: <a href="mailto:ajit.web25@gmail.com">ajit.web25@gmail.com</a>.</p>` +
    `<h2>Share TapePulse</h2>` +
    `<p><a href="https://twitter.com/intent/tweet?url=${encodeURIComponent(canonical)}&text=${encodeURIComponent('TapePulse - real-time market & macro wire')}">Share on X</a> · ` +
    `<a href="https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(canonical)}">Share on LinkedIn</a></p>` +
    `<nav aria-label="Footer"><ul>` +
    `<li><a href="/playbook">Market Playbook</a></li>` +
    `<li><a href="/economic-calendar">Economic Calendar</a></li>` +
    `<li><a href="/releases">Live Releases</a></li>` +
    `<li><a href="/liquidations">Liquidations</a></li>` +
    `</ul></nav>` +
    `</main>`

  let html = shell
    .replace(/<title>[^<]*<\/title>/, `<title>${title}</title>`)
    .replace(/(<meta name="description" content=")[^"]*(" \/>)/, `$1${description}$2`)
    .replace(/(<link rel="canonical" href=")[^"]*(" \/>)/, `$1${canonical}$2`)
    .replace(/(<meta property="og:url" content=")[^"]*(" \/>)/, `$1${canonical}$2`)
    .replace(/(<meta property="og:title" content=")[^"]*(" \/>)/, `$1${title}$2`)
    .replace(/(<meta property="og:description" content=")[^"]*(" \/>)/, `$1${description}$2`)
    .replace(/(<meta name="twitter:title" content=")[^"]*(" \/>)/, `$1${title}$2`)
    .replace(/(<meta name="twitter:description" content=")[^"]*(" \/>)/, `$1${description}$2`)
    .replace(/__BUILD_DATE__/g, new Date().toISOString().slice(0, 10))
    .replace('<div id="root"></div>', `<div id="root">${staticContent}</div>`)

  if (route.path !== '/') {
    const breadcrumb = {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: `${ORIGIN}/` },
        { '@type': 'ListItem', position: 2, name: route.h1, item: canonical },
      ],
    }
    html = html.replace('</head>', `<script type="application/ld+json">${JSON.stringify(breadcrumb)}</script></head>`)
  }

  writeFileSync(resolve(dist, route.file), html)
  console.log(`prerendered ${route.path} -> ${route.file}`)
}
