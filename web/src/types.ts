export type RouteKey =
  | 'terminal'
  | 'playbook'
  | 'economic-calendar'
  | 'releases'
  | 'liquidations'
  | 'bitcoin-halving'
  | 'us-debt'
  | 'debt-tracker'
  | 'about'

export interface PlaybookRow {
  asset: string
  bias: 'Bullish' | 'Bearish' | 'Neutral' | 'Hedge' | string
  confidence: 'High' | 'Medium' | 'Low' | string
  trigger: string
  invalidation: string
}

export interface MarketPlaybookResponse {
  regime: string
  regime_context?: string
  session?: { status: string; label: string }
  positioning_skew: string
  headline_thesis: string
  divergences: string[]
  playbook_rows: PlaybookRow[]
  next_catalyst: {
    title: string
    country: string
    event_date: string
    event_time: string
    importance: number
    forecast?: string
    previous?: string
  } | null
  upcoming_events?: {
    title: string
    country: string
    event_date: string
    event_time: string
    importance: number
    forecast: string
    previous: string
    status: string
  }[]
  drivers?: {
    id: string
    title: string
    source_name: string
    source_url: string
    category: string
    impact_asset: string
    impact_direction: string
  }[]
  changes?: {
    vix?: number
    us10y?: number
    fear_greed?: number
    btc_price?: number
    regime_from?: string
    since?: string
  }
  data_quality?: string[]
  top_polymarket: { title: string; yes_pct: number; volume?: string } | null
  snapshot: {
    vix: number
    us10y: number
    spx_change_pct: number
    btc_price: number
    fear_greed: number
    liq_24h_usd: number
    longs_pct: number
  }
  risk_note: string
  mode: string
  updated_at: string
}

export interface AlertItem {
  id: string
  title: string
  category: string
  source_name: string
  source_domain: string
  source_url: string
  extra_sources_count: number
  summary: string
  /** Concise 2-3 sentence version, cached from the AI summarizer when available. */
  short?: string
  impact_asset: string
  impact_direction: 'up' | 'down' | 'neutral'
  importance_overall: number
  importance_feed: number
  engagement_score: number
  crypto_score: number
  business_score: number
  moves_crypto: number
  tickers: string[]
  topics: string[]
  country: string
  image_url?: string
  fallback_image_url?: string
  fallback_image_credit?: string
  fallback_image_color?: string
  published_at: string
  is_breaking: boolean
  source_bias?: string
  source_factuality?: string
  related_sources?: {
    id: string
    source_name: string
    source_domain: string
    source_url: string
    title: string
    bias: string
    factuality: string
    published_at: string
  }[]
}

export interface AlertDetailResponse {
  alert: AlertItem
  related_stories: AlertItem[]
  importance_breakdown: { label: string; score: number }[]
}

export interface AlertsResponse {
  items: AlertItem[]
  total: number
  next_cursor?: string | null
  has_more: boolean
  anon_gated: boolean
  is_pro: boolean
  delayed_minutes: number
  hidden_realtime_count: number
}

export interface InShortItem extends AlertItem {
  /** AI (or trimmed) 2-3 sentence summary. */
  short: string
  mode: string
}

export interface InShortResponse {
  items: InShortItem[]
  updated_at: string
  delayed_minutes: number
  mode: string
}

export interface CalendarEvent {
  id: string
  title: string
  category: string
  country: string
  event_date: string
  event_time: string
  importance: number
  forecast: string
  previous: string
  actual: string
  is_live_release: boolean
  status: string
}

export interface LiveRelease {
  id: string
  indicator: string
  country: string
  category: string
  release_at: string
  actual: string
  forecast: string
  previous: string
  delta_text: string
  impact: 'positive' | 'negative' | 'neutral'
  status: 'released' | 'upcoming'
}

export interface LiquidationRow {
  id: string
  symbol: string
  exchange: string
  side: 'Long' | 'Short'
  quantity: number
  price: number
  usd_value: number
  occurred_at: string
}

export interface LiquidationsResponse {
  kpis: {
    total_usd: number
    count: number
    longs_usd: number
    shorts_usd: number
    longs_pct: number
    shorts_pct: number
  }
  heatmap: { name: string; usd: number; longs_pct: number; count: number }[]
  per_minute: { label: string; longs: number; shorts: number; total: number }[]
  by_exchange: { exchange: string; total_usd: number; longs_usd: number; shorts_usd: number; count: number }[]
  stream: LiquidationRow[]
}

export interface BtcBlock {
  height: number
  hash: string
  tx_count: number
  size_bytes: number
  reward_btc: number
  block_time_s: number
  mined_at: string
}

export interface HalvingResponse {
  // Null when the live source has no data: never show an invented number.
  current_height: number | null
  target_block: number | null
  blocks_remaining: number | null
  progress_pct: number | null
  current_reward_btc: number | null
  next_reward_btc: number | null
  btc_price_usd: number | null
  avg_block_time_s: number | null
  eta_seconds: number | null
  predicted_date: string | null
  blocks: BtcBlock[]
  chart_series: {
    height: string
    block_time_min: number
    tx_count: number
    reward_btc: number
    predicted_days: number | null
  }[]
}

export interface DebtTrackerCountry {
  iso3: string
  name: string
  flag: string
  debt_pct_gdp: number | null
  debt_abs_t: number | null
  gdp_t: number | null
  yoy_change: number | null
  data_year: string | null
  risk: string
}

export interface ConvictionComponent {
  news: number
  polymarket: number
  price: number
  liquidation: number
}

export interface ConvictionTheme {
  theme_key: string
  display_name: string
  conviction_score: number
  direction: 'bullish' | 'bearish' | 'neutral'
  confidence: 'high' | 'medium' | 'low'
  components: ConvictionComponent
  available?: Record<keyof ConvictionComponent, boolean>
  divergences: { type: string; description: string }[]
  updated_at: string
}

export interface ConvictionDivergence {
  theme_key: string
  theme_name: string
  type: string
  description: string
  conviction_score: number
}

export interface ConvictionResponse {
  themes: ConvictionTheme[]
  divergence_alerts: ConvictionDivergence[]
  updated_at: string
}

export interface DebtResponse {
  live_debt_usd: number
  debt_per_second: number | null
  reported_debt_t: number | null
  fy_spending_usd: number | null
  spending_per_second: number | null
  reported_spending_b: number | null
  past_year_change_t: number | null
  debt_ceiling_t: number | null
  below_ceiling_b: number | null
  reports: {
    report_date: string
    reported_debt_t: number | null
    estimate_debt_t: number
    daily_change_b: number
    status: string
  }[]
  monthly_fiscal: { month: string; spending_usd: number; deficit_usd: number | null }[]
  history_series: {
    year: string
    debt_t: number
    daily_change_b: number
    deficit_b: number | null
  }[]
}

export interface User {
  id: string
  email: string
  name: string
  is_pro: boolean
  stripe_customer_id?: string
  subscription_status?: string
}

export interface BillingStatus {
  stripe_configured: boolean
  dev_mode: boolean
  is_pro: boolean
  subscription_status: string
}

export interface AlertWebhook {
  id: string
  name: string
  kind: 'discord' | 'slack' | 'telegram' | 'json'
  url: string
  query: string
  min_importance: number
  event_type?: 'news' | 'liquidation_spike' | 'osint_risk_high'
  enabled: boolean
  created_at: string
}

export interface ApiKeyItem {
  id: string
  name: string
  key_prefix: string
  api_key?: string
  calls_count: number
  last_used_at: string
  created_at: string
}

export interface UserSettings {
  uppercase_headlines: boolean
  compact_view: boolean
  grouped_alerts: boolean
  clock_times: boolean
  show_share: boolean
  highlight_threshold: number
  theme: 'dark' | 'light'
  pro_preview: boolean
  visible_tabs: string[]
}

export interface MarketTicker {
  symbol: string
  price: number
  change_pct: number
  quote_vol: number
}

export interface MarketPulseResponse {
  market_tickers: MarketTicker[]
  fear_greed: { value: number; label: string }
  btc_diff?: {
    progressPercent?: number
    difficultyChange?: number
    remainingBlocks?: number
  }
  updated_at?: string | null
  source?: string
}

export interface QuoteItem {
  price: number
  change_pct: number
}

export interface QuotesResponse {
  quotes: Record<string, QuoteItem>
  updated_at: string
  source: string
}

export interface CustomFeed {
  id: string
  name: string
  query: string
  categories: string[]
  min_importance: number
}

export interface PolymarketEvent {
  id: string
  title: string
  yes_pct: number
  volume_24h: number
  url: string
}

export interface QuakeItem {
  id: string
  mag: number
  place: string
  time_iso: string
  url: string
}

export interface StablecoinItem {
  symbol: string
  name: string
  price: number
  change_24h: number
  mcap_b: number
}

export interface InfraStatusItem {
  name: string
  indicator: string
  description: string
}

export interface OsintRiskIndex {
  score: number
  tier: string
  factors: { name: string; detail: string; score: number }[]
  updated_at: string
}

export interface WorldSignalsResponse {
  polymarket: PolymarketEvent[]
  earthquakes: QuakeItem[]
  stablecoins: StablecoinItem[]
  infra_status: InfraStatusItem[]
  osint_risk?: OsintRiskIndex
  updated_at: string
}

export interface AiBriefResponse {
  summary: string
  bullets: string[]
  tone: string
  mode: string
  alert_count: number
  generated_at?: string
  sources?: string[]
}

export interface AiAnalyzeResponse {
  alert_id: string
  takeaways: string[]
  impact_note: string
  mode: string
}

export interface AiFollowupResponse {
  answer: string
  sources: string[]
  suggestions: string[]
  mode: string
}

export interface AiPerspectiveResponse {
  bull_case: string
  bear_case: string
  blindspot: string
  mode: string
}

export interface AiTranslateResponse {
  title: string
  summary: string
  lang: string
  mode: string
}

export interface CatalogResponse {
  topics: { id: string; title: string; blurb: string }[]
  total: number
  items: { id: string; name: string; url: string; topic: string; kind: string; featured?: boolean }[]
}

export interface MoverItem {
  symbol: string
  price: number
  change_pct: number
  quote_vol: number
  catalyst: {
    id: string
    title: string
    source_name: string
    published_at: string
  } | null
}

export interface MoversResponse {
  items: MoverItem[]
  gainers: MoverItem[]
  losers: MoverItem[]
  updated_at: string
}

export interface Pulse30dResponse {
  query: string
  days: number
  news: { id: string; source_name: string; title: string; source_url: string; published_at: string }[]
  hackernews: { title: string; url: string; points: number; num_comments: number; created_at: string }[]
  polymarket: { title: string; url: string; yes_pct: number; volume_24h: number }[]
  devto: { title: string; url: string; reactions: number; published_at: string }[]
  lemmy?: { title: string; url: string; community: string; score: number; comments: number }[]
  synthesis: string
  trends: string[]
}
