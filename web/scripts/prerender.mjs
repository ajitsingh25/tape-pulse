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
      'TapePulse is a real-time financial news terminal. It reads 84 public RSS feeds across finance, crypto, stocks, politics, tech and energy. It also shows live market data: crypto prices, major indices, gold, oil, Treasury yields, VIX and the Fear & Greed index. Each story gets an importance score, ticker tags and a country. Near-duplicates are merged across sources. You can read the wire without an account. Signing in adds history, saved stories and real-time delivery.',
  },
  {
    path: '/playbook',
    file: 'playbook.html',
    title: 'Cross-Signal Market Playbook — TapePulse',
    h1: 'Cross-Signal Market Playbook',
    description: 'AI synthesis of live prices, Polymarket odds, liquidation skew, macro catalysts and breaking headlines into a daily market playbook.',
    blurb:
      'The Market Playbook combines live prices, Polymarket odds, 24-hour liquidation skew, upcoming calendar prints and top wire headlines. It states the current market regime and what changed since the last update. It lists the next catalysts and the stories behind the read. It also adds scenario rows for major assets, with triggers and the levels that would change the view. It is educational synthesis, not personalized investment advice.',
  },
  {
    path: '/economic-calendar',
    file: 'economic-calendar.html',
    title: 'Economic Calendar — TapePulse',
    h1: 'Economic & Macro Calendar',
    description: 'Upcoming and released macro events with forecast, previous and actual prints, filterable by country and category.',
    blurb:
      'The economic calendar tracks central-bank decisions, inflation reports, jobs data and other macro indicators. Each event shows forecast, previous and actual values. You can filter by country, category and importance. A monthly grid helps you browse the schedule. Live-release flags mark events that TapePulse follows in real time.',
  },
  {
    path: '/releases',
    file: 'releases.html',
    title: 'Live Macro Releases — TapePulse',
    h1: 'Live Macro Releases',
    description: 'Real-time macro indicator releases with actual vs forecast deltas from BLS and scheduled prints.',
    blurb:
      'Live Macro Releases streams official macro prints as they publish. It covers BLS series such as unemployment, CPI and nonfarm payrolls, plus scheduled releases across countries. Each row shows the actual value beside its forecast and previous reading. It also shows the resulting delta and the surprise. The table refreshes automatically and separates released prints from upcoming ones.',
  },
  {
    path: '/liquidations',
    file: 'liquidations.html',
    title: 'Crypto Liquidations Heatmap — TapePulse',
    h1: 'Crypto Liquidations Heatmap',
    description: '24h crypto futures liquidation totals, asset and exchange heatmaps, and a live OKX/Bybit liquidation stream.',
    blurb:
      'Crypto Liquidations aggregates forced closures from crypto futures exchanges. It shows a 24-hour KPI strip and an interactive treemap by asset, exchange or both. Per-minute and historical charts add timing. A live stream comes from the OKX and Bybit public streams. Longs and shorts are split explicitly, so you can see which side is being carried out.',
  },
  {
    path: '/bitcoin-halving',
    file: 'bitcoin-halving.html',
    title: 'Bitcoin Halving Countdown — TapePulse',
    h1: 'Bitcoin Halving Countdown',
    description: 'Live countdown to the next Bitcoin halving, cycle progress, BTC price and recent mined blocks.',
    blurb:
      'The Bitcoin halving tracker counts down to the next halving. It derives the target block and the cycle progress from the live chain height. It shows the live BTC price and the current block reward. Recent blocks from Mempool.space are charted by block time, transaction count and predicted date. That makes it easy to see the network run faster or slower than its ten-minute target.',
  },
  {
    path: '/debt-tracker',
    file: 'debt-tracker.html',
    title: 'Global Sovereign Debt Tracker — TapePulse',
    h1: 'Global Sovereign Debt Tracker',
    description: 'Debt-to-GDP, estimated sovereign debt and risk tiers for the top 15 GDP economies (IMF WEO, World Bank).',
    blurb:
      'This tracker ranks the fifteen largest economies by debt-to-GDP (debt compared with economic output). It uses IMF World Economic Outlook data through DBnomics and World Bank figures. Each country also shows absolute debt, GDP and year-over-year change. A risk tier makes structural leverage easy to compare. All sources are public and need no API key.',
  },
  {
    path: '/about',
    file: 'about.html',
    title: 'About TapePulse — Real-Time Market & Macro Wire',
    h1: 'About TapePulse',
    description: 'What TapePulse is, where its public data comes from, what it computes, and how to reach the team or the API.',
    blurb:
      'TapePulse is a real-time market and macro wire. It reads public, keyless sources: 84 RSS feeds, exchange and index quotes, Treasury debt data, the macro calendar and prediction markets. It classifies, scores and deduplicates each story. It also computes its own signals: a geopolitical stress index, theme scores and a cross-signal market playbook. The wire is free to read on a five-minute delay. Pro removes the delay and adds webhooks, API keys and MCP access. Contact: ajit.web25@gmail.com.',
  },
  {
    path: '/us-debt',
    file: 'us-debt.html',
    title: 'US National Debt Clock — TapePulse',
    h1: 'US National Debt Clock',
    description: 'Live US national debt and fiscal-year spending counters with Treasury debt reports and historical context.',
    blurb:
      'The US national debt clock starts from the latest Treasury debt print. It then adds time at the rate implied by recent daily statements. Fiscal-year outlays and monthly deficits come from the Treasury\'s monthly statement. Recent daily Treasury reports are listed with their daily change. A long-run history chart puts today\'s level in context.',
  },
]

const buildDate = new Date().toISOString().slice(0, 10)

// Generated here so <lastmod> is the real build date, not a stale hand-written value.
const sitemap =
  '<?xml version="1.0" encoding="UTF-8"?>\n' +
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
  ROUTES.map(
    (r) =>
      `  <url><loc>${ORIGIN}${r.path}</loc><lastmod>${buildDate}</lastmod>` +
      `<changefreq>${r.path === '/' ? 'always' : 'hourly'}</changefreq>` +
      `<priority>${r.path === '/' ? '1.0' : '0.8'}</priority></url>`,
  ).join('\n') +
  '\n</urlset>\n'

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
    `liquidation events from exchange streams and the macro calendar update alongside them. ` +
    `The Market Playbook turns the same inputs into a regime read with explicit catalysts and ` +
    `invalidation levels, and the theme engine scores markets from news, price, prediction-market ` +
    `and liquidation signals.</p>` +
    `<h2>Original signals</h2>` +
    `<p>TapePulse computes its own signals from this data. They include a geopolitical stress index, ` +
    `theme scores and a market playbook that combines signals. Each signal is shown with the inputs it uses.</p>` +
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

writeFileSync(resolve(dist, 'sitemap.xml'), sitemap)
console.log('wrote sitemap.xml')
