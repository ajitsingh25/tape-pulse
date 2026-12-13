# TapePulse Design System (DESIGN.md)

Inspired by `linear.app` (terminal chrome and hairline precision), `coinbase` and `binance` (semantic up/down market colors and tabular numbers), and `theverge` / `wired` (editorial newsroom hierarchy and crisp light broadsheet mode) from `references/awesome-design-md`.

## 1. Visual Theme and Atmosphere

- **Dual-theme intelligence terminal:** Editorial Charcoal (default dark mode) delivers calm, low-glare reading for long market and news sessions; Swiss Paper (light mode) offers crisp broadsheet clarity.
- **Content-first density:** Headlines, 60-word summaries, and live market numbers sit above the fold. Chrome stays quiet through 1px hairline borders instead of heavy drop shadows.

## 2. Color Palette and Functional Roles

### Dark Mode (Editorial Charcoal)
- **App Canvas (`#0b0d11` / `--bg-app`):** Deep obsidian slate backdrop for primary layout.
- **Sidebar / Chrome (`#101319` / `--bg-sidebar`):** Slightly lifted charcoal for navigation rails.
- **Card Surface (`#141820` / `--bg-card`):** Primary container for story cards, charts, and modals.
- **Elevated Control (`#1b202b` / `--bg-elevated`):** Pill buttons, inputs, and chart tooltips.
- **Hover State (`#222836` / `--bg-hover`):** Interactive feedback on rows and pills.
- **Primary Text (`#f4f6f9` / `--text-primary`):** High-contrast cool white for headlines and values.
- **Secondary Text (`#b8c2d0` / `--text-secondary`):** Body summaries and metadata.
- **Muted Text (`#8a94a6` / `--text-muted`):** Timestamps, source labels, and chart axes.
- **Sky Signal Accent (`#38bdf8` / `--accent`, `#7dd3fc` / `--accent-bright`):** Active tabs, source links, AI controls, and focus rings.
- **Semantic Market Up (`#10b981` / `--up`):** Positive price deltas, longs, beats.
- **Semantic Market Down / Breaking (`#ef4444` / `--danger`):** Negative deltas, liquidations, high-urgency alerts.
- **Warning / Delay (`#f59e0b` / `--amber`):** 5-minute delay indicators, Fear & Greed warnings, breaking badges.

### Light Mode (Swiss Paper)
- **App Canvas (`#f7f7f8` / `--bg-app`):** Soft broadsheet paper background.
- **Card Surface (`#ffffff` / `--bg-card`):** Crisp white story cards with subtle hairline borders (`rgba(15, 23, 42, 0.08)`).
- **Ink Primary (`#0f172a` / `--text-primary`):** Deep slate ink for maximum headline legibility.
- **Deep Cerulean Accent (`#0369a1` / `--accent`):** Accessible AA/AAA contrast on light surfaces.

## 3. Typography and Numeric Discipline

- **Headlines:** Bold, tight line-height (`leading-snug`), 15px–18px on cards, 20px–24px on lead stories.
- **Body / 60-Word Summaries:** Clean sans-serif at 13px–14px (`text-secondary`) with comfortable line spacing.
- **Financial & Telemetry Numbers:** Always use `tabular-nums` (`font-variant-numeric: tabular-nums`) on prices, percentages, countdowns, and liquidation totals so live ticks never jitter horizontally.

## 4. Component and Layout Rules

- **Mobile First Row Discipline:** Primary feed controls must fit in a single horizontal scrollable row (`flex-nowrap overflow-x-auto no-scrollbar`) so news cards appear immediately above the fold on 390px viewports. Secondary power tools live inside an expandable `Tools & Filters` drawer.
- **Card Layering:** Use 1px hairline borders (`--border-subtle`) and subtle elevation (`--bg-elevated`) for nested tags, source bias badges, and related-coverage drawers.
- **Chart Tooltips:** Explicitly style Recharts `<Tooltip>` `contentStyle`, `itemStyle`, and `labelStyle` with `--bg-elevated`, `--text-primary`, and `--text-secondary` so dark mode never renders dark text on dark backgrounds.

## 5. Do's and Don'ts

- Do keep primary CTAs and active filters visually distinct using `--accent-pill` and `--accent-border`.
- Do keep story images clean without unnecessary overlay badges.
- Don't stack 4+ rows of filter pills above the news wire on mobile.
- Don't rely on unstyled third-party chart tooltips or unthrottled background fetches on low-RAM instances.
