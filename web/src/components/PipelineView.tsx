import { useDeferredValue, useMemo, useState } from 'react';
import { Download, Search } from 'lucide-react';
import type { QualifiedBid, SlaTier } from '../types';
import { formatPhp, formatPhpCompact } from '../lib/presets';
import { triggerCsvDownload } from '../lib/philgepsEngine';

interface PipelineViewProps {
  bids: QualifiedBid[];
  onSelectBid: (bid: QualifiedBid) => void;
}

type SlaFilter = 'ALL' | SlaTier;

export function PipelineView({ bids, onSelectBid }: PipelineViewProps) {
  const [slaFilter, setSlaFilter] = useState<SlaFilter>('ALL');
  const [regionFilter, setRegionFilter] = useState<string>('ALL');
  const [systemFilter, setSystemFilter] = useState<string>('ALL');
  const [minAbc, setMinAbc] = useState<number>(0);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const deferredSearch = useDeferredValue(searchQuery);

  const regions = useMemo(() => {
    const set = new Set<string>();
    for (const b of bids) set.add(b.region);
    return Array.from(set).sort();
  }, [bids]);

  const systems = useMemo(() => {
    const set = new Set<string>();
    for (const b of bids) set.add(b.source_system);
    return Array.from(set).sort();
  }, [bids]);

  const filteredBids = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    return bids.filter((b) => {
      if (slaFilter !== 'ALL' && b.sla_tier !== slaFilter) return false;
      if (regionFilter !== 'ALL' && b.region !== regionFilter) return false;
      if (systemFilter !== 'ALL' && b.source_system !== systemFilter) return false;
      if (minAbc > 0 && b.abc_php < minAbc) return false;
      if (q) {
        const hay =
          `${b.bid_reference_no} ${b.procuring_entity} ${b.notice_title} ${b.procurement_category} ${b.matched_keywords} ${b.region}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [bids, slaFilter, regionFilter, systemFilter, minAbc, deferredSearch]);

  const filteredAbc = useMemo(
    () => filteredBids.reduce((sum, b) => sum + b.abc_php, 0),
    [filteredBids]
  );

  const slaCounts = useMemo(() => {
    const c = { ALL: bids.length, CRITICAL: 0, HIGH: 0, STANDARD: 0 };
    for (const b of bids) c[b.sla_tier] += 1;
    return c;
  }, [bids]);

  return (
    <section className="panel" aria-label="Qualified B2B Bid Pipeline">
      <div className="filter-toolbar">
        <div className="filter-group" role="group" aria-label="Filter by SLA Urgency">
          {(['ALL', 'CRITICAL', 'HIGH', 'STANDARD'] as const).map((tier) => {
            const activeClass =
              slaFilter === tier
                ? tier === 'ALL'
                  ? 'active'
                  : `active-${tier.toLowerCase()}`
                : '';
            return (
              <button
                key={tier}
                id={`filter-sla-${tier.toLowerCase()}`}
                type="button"
                className={`pill-toggle ${activeClass}`}
                onClick={() => setSlaFilter(tier)}
              >
                {tier === 'ALL' ? 'All Tiers' : tier} ({slaCounts[tier]})
              </button>
            );
          })}
        </div>

        <div className="filter-group">
          <div className="search-wrap">
            <Search size={14} />
            <input
              id="pipeline-search"
              type="search"
              className="input search-input"
              placeholder="Search agency, title, ref ID, keyword..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>

          <select
            id="pipeline-region-filter"
            aria-label="Filter by Region"
            className="select"
            value={regionFilter}
            onChange={(e) => setRegionFilter(e.target.value)}
          >
            <option value="ALL">All Regions</option>
            {regions.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>

          <select
            id="pipeline-system-filter"
            aria-label="Filter by Source Portal"
            className="select"
            value={systemFilter}
            onChange={(e) => setSystemFilter(e.target.value)}
          >
            <option value="ALL">All Portals</option>
            {systems.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          <select
            id="pipeline-min-abc"
            aria-label="Minimum ABC Budget"
            className="select"
            value={String(minAbc)}
            onChange={(e) => setMinAbc(Number(e.target.value))}
          >
            <option value="0">Any ABC</option>
            <option value="500000">ABC &ge; ₱500K</option>
            <option value="1000000">ABC &ge; ₱1M</option>
            <option value="5000000">ABC &ge; ₱5M</option>
            <option value="10000000">ABC &ge; ₱10M</option>
          </select>

          <button
            id="export-filtered-csv"
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={filteredBids.length === 0}
            onClick={() => triggerCsvDownload(filteredBids, 'qualified_bids_filtered.csv')}
          >
            <Download size={14} />
            Export View CSV
          </button>
        </div>
      </div>

      {filteredBids.length === 0 ? (
        <div className="empty-state">
          No qualified bids match the active filters. Clear a filter or broaden your search query.
        </div>
      ) : (
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th className="num">Rank</th>
                <th>SLA</th>
                <th className="num">Score</th>
                <th className="num">Window</th>
                <th>Ref ID</th>
                <th>Procuring Entity</th>
                <th>Notice Title &amp; Category</th>
                <th className="num">ABC (PHP)</th>
              </tr>
            </thead>
            <tbody>
              {filteredBids.map((bid) => (
                <tr
                  key={`${bid.source_system}-${bid.bid_reference_no}`}
                  className="clickable"
                  onClick={() => onSelectBid(bid)}
                >
                  <td className="num cell-primary">#{bid.rank}</td>
                  <td>
                    <span className={`sla-pill sla-${bid.sla_tier}`}>{bid.sla_tier}</span>
                  </td>
                  <td className="num">
                    <div className="cell-primary">{bid.lead_score}</div>
                    <div className="cell-secondary">{bid.score_breakdown}</div>
                  </td>
                  <td className="num">
                    <div className="cell-primary">{bid.business_days_remaining}d</div>
                    <div className="cell-secondary mono">
                      {bid.closing_datetime_pht.replace(' (EOD assumed)', '*')}
                    </div>
                  </td>
                  <td>
                    <span className="code-chip">{bid.bid_reference_no}</span>
                    <div className="cell-secondary">{bid.source_system}</div>
                  </td>
                  <td className="agency-clamp">
                    <div className="cell-primary">{bid.procuring_entity}</div>
                    <div className="cell-secondary">{bid.region}</div>
                  </td>
                  <td>
                    <div className="title-clamp cell-primary" title={bid.notice_title}>
                      {bid.notice_title}
                    </div>
                    <div className="cell-secondary">
                      {bid.procurement_category} &middot; {bid.line_item_count} item
                      {bid.line_item_count === 1 ? '' : 's'}
                    </div>
                  </td>
                  <td className="num cell-primary">{formatPhp(bid.abc_php)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="table-footer">
        <span>
          Showing <strong>{filteredBids.length}</strong> of <strong>{bids.length}</strong> qualified
          bids &middot; Filtered ABC: <strong>{formatPhpCompact(filteredAbc)}</strong> (
          {formatPhp(filteredAbc)})
        </span>
        <span>Click any row to inspect score breakdown &amp; sales action (* = 17:00 PHT EOD assumed)</span>
      </div>
    </section>
  );
}
