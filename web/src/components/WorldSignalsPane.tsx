import { ExternalLink, Activity, Globe, ShieldCheck } from 'lucide-react'
import type {
  PolymarketEvent,
  WorldSignalsResponse,
  QuakeItem,
  StablecoinItem,
  InfraStatusItem,
} from '../types'

interface PolymarketListProps {
  markets: PolymarketEvent[];
}

export function PolymarketList({ markets }: PolymarketListProps) {
  if (markets.length === 0) {
    return <div className="p-4 text-center text-sm text-[var(--text-muted)]">No active markets found.</div>;
  }

  return (
    <div className="space-y-3">
      {markets.map((market) => (
        <a
          key={market.id}
          href={market.url}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center justify-between p-3 rounded-lg border border-[var(--border-subtle)] hover:bg-[var(--bg-elevated)] transition duration-150 group"
        >
          <div className="flex flex-col pr-4">
            <span className="text-sm font-medium text-[var(--text-primary)] group-hover:text-[var(--accent)]">{market.title}</span>
            <div className="flex items-center gap-2 mt-1">
              <span className="text-xs text-[var(--text-muted)]">Vol: ${market.volume_24h >= 1e6 ? `${(market.volume_24h / 1e6).toFixed(1)}M` : `${(market.volume_24h / 1e3).toFixed(0)}K`}</span>
            </div>
            {/* Probability progress bar */}
            <div className="w-full bg-[var(--border-subtle)] h-1.5 rounded-full mt-2 overflow-hidden">
              <div 
                className="bg-[var(--accent)] h-full rounded-full transition-all duration-300"
                style={{ width: `${Math.min(100, Math.max(0, market.yes_pct))}%` }}
              />
            </div>
          </div>
          <div className="flex items-center space-x-3 flex-shrink-0">
            <span className="text-xs font-semibold px-2 py-1 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-primary)]">
              YES {market.yes_pct.toFixed(0)}%
            </span>
            <ExternalLink className="w-4 h-4 text-[var(--text-secondary)] opacity-70 group-hover:opacity-100" />
          </div>
        </a>
      ))}
    </div>
  );
}

interface GlobalRiskListProps {
  data: WorldSignalsResponse | null;
}

export function GlobalRiskList({ data }: GlobalRiskListProps) {
  if (!data) {
    return <div className="p-4 text-center text-sm text-[var(--text-muted)]">Loading world signals...</div>;
  }

  const renderQuake = (quake: QuakeItem) => (
    <div key={quake.id} className="flex items-center justify-between p-3 border-b border-[var(--border-subtle)] last:border-b-0 hover:bg-[var(--bg-elevated)] transition-colors">
      <div className="flex items-start space-x-3">
        <div className="p-2 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--amber)] font-bold text-xs flex items-center justify-center min-w-[36px]">
          M{quake.mag.toFixed(1)}
        </div>
        <div>
          <p className="text-sm font-medium text-[var(--text-primary)]">{quake.place}</p>
          <p className="text-xs text-[var(--text-muted)]">{new Date(quake.time_iso).toLocaleTimeString()}</p>
        </div>
      </div>
      <a href={quake.url} target="_blank" rel="noopener noreferrer" className="text-xs text-[var(--accent)] hover:underline flex items-center gap-1 flex-shrink-0">
        <span>USGS</span>
        <ExternalLink className="w-3 h-3" />
      </a>
    </div>
  );

  const renderStablecoin = (coin: StablecoinItem) => (
    <div key={coin.symbol} className="flex items-center justify-between p-3 border-b border-[var(--border-subtle)] last:border-b-0 hover:bg-[var(--bg-elevated)] transition-colors">
      <div className="flex items-center space-x-2">
        <span className="text-sm font-semibold text-[var(--text-primary)]">{coin.symbol}</span>
        <span className="text-xs text-[var(--text-muted)]">({coin.name})</span>
      </div>
      <div className="text-right">
        <p className="text-sm font-mono font-medium text-[var(--text-primary)]">${coin.price.toFixed(4)}</p>
        <p className="text-xs text-[var(--text-muted)]">${coin.mcap_b.toFixed(1)}B mcap</p>
      </div>
    </div>
  );

  const renderInfraStatus = (status: InfraStatusItem) => {
    const isOk = status.indicator === 'none' || status.indicator === 'OK';
    return (
      <div key={status.name} className="flex items-center justify-between p-3 border-b border-[var(--border-subtle)] last:border-b-0 hover:bg-[var(--bg-elevated)] transition-colors">
        <div className="flex items-center space-x-3">
          <span className={`w-2.5 h-2.5 rounded-full flex-shrink-0 ${isOk ? 'bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.4)]' : 'bg-[var(--amber)] shadow-[0_0_8px_rgba(245,158,11,0.4)]'}`} />
          <div>
            <p className="text-sm font-medium text-[var(--text-primary)]">{status.name}</p>
            <p className="text-xs text-[var(--text-muted)]">{status.description}</p>
          </div>
        </div>
        <span className="text-xs font-mono uppercase px-2 py-0.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-secondary)]">
          {status.indicator}
        </span>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* Cloud & AI Infrastructure Health */}
      <div>
        <h4 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-3 flex items-center gap-2">
          <Activity className="w-3.5 h-3.5 text-[var(--accent)]" />
          Cloud & AI Infrastructure Health
        </h4>
        <div className="bg-[var(--bg-elevated)]/50 rounded-xl border border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)] overflow-hidden">
          {data.infra_status.map(renderInfraStatus)}
        </div>
      </div>

      {/* Stablecoin Pegs strip */}
      <div>
        <h4 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-3 flex items-center gap-2">
          <ShieldCheck className="w-3.5 h-3.5 text-[var(--accent)]" />
          Stablecoin Pegs
        </h4>
        <div className="bg-[var(--bg-elevated)]/50 rounded-xl border border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)] overflow-hidden">
          {data.stablecoins.map(renderStablecoin)}
        </div>
      </div>

      {/* Global Seismic Activity */}
      <div>
        <h4 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-3 flex items-center gap-2">
          <Globe className="w-3.5 h-3.5 text-[var(--accent)]" />
          Global Seismic Activity (USGS M4.5+)
        </h4>
        <div className="bg-[var(--bg-elevated)]/50 rounded-xl border border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)] overflow-hidden">
          {data.earthquakes.length > 0 ? (
            data.earthquakes.map(renderQuake)
          ) : (
            <div className="p-4 text-center text-sm text-[var(--text-muted)]">No recent M4.5+ earthquakes recorded.</div>
          )}
        </div>
      </div>
    </div>
  );
}
