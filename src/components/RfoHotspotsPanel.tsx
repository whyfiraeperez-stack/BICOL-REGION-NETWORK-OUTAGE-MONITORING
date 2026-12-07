import React, { useMemo } from 'react';
import { ColumnCountItem, OutageRecord } from '../types/outage';

interface RfoHotspotsPanelProps {
  records: OutageRecord[];
  columnCounts: ColumnCountItem[];
  selectedYear: string;
}

export const RfoHotspotsPanel: React.FC<RfoHotspotsPanelProps> = ({
  records,
  columnCounts,
  selectedYear,
}) => {
  const filtered = useMemo(() => {
    return records.filter((r) => {
      if (r.status !== 'RUNNING' && r.status !== 'COMPLETED') return false;
      if (selectedYear === 'ALL') return true;
      return r.effectiveYear === selectedYear;
    });
  }, [records, selectedYear]);

  // Top RFO Categories
  const rfoBreakdown = useMemo(() => {
    const counts = new Map<
      string,
      { total: number; bb: number; olt: number; lcp: number; nap: number }
    >();
    for (const r of filtered) {
      const key = r.rfo || 'UNSPECIFIED / PENDING';
      const entry = counts.get(key) || { total: 0, bb: 0, olt: 0, lcp: 0, nap: 0 };
      entry.total++;
      if (r.type === 'BB') entry.bb++;
      else if (r.type === 'OLT') entry.olt++;
      else if (r.type === 'LCP') entry.lcp++;
      else if (r.type === 'NAP') entry.nap++;
      counts.set(key, entry);
    }
    return Array.from(counts.entries())
      .map(([rfo, stats]) => ({
        rfo,
        ...stats,
        pct: filtered.length > 0 ? (stats.total / filtered.length) * 100 : 0,
      }))
      .sort((a, b) => b.total - a.total)
      .slice(0, 12);
  }, [filtered]);

  // Top Municipalities by Outage Volume
  const topMunicipalities = useMemo(() => {
    const counts = new Map<
      string,
      { municipality: string; province: string; running: number; completed: number; total: number }
    >();
    for (const r of filtered) {
      if (!r.municipality) continue;
      const key = `${r.province}::${r.municipality}`;
      const entry = counts.get(key) || {
        municipality: r.municipality,
        province: r.province,
        running: 0,
        completed: 0,
        total: 0,
      };
      if (r.status === 'RUNNING') entry.running++;
      else entry.completed++;
      entry.total++;
      counts.set(key, entry);
    }
    return Array.from(counts.values())
      .sort((a, b) => b.total - a.total)
      .slice(0, 15);
  }, [filtered]);

  // Top Recurring Affected Nodes / Links (Col J)
  const topNodes = useMemo(() => {
    const counts = new Map<
      string,
      { node: string; province: string; type: string; total: number; running: number }
    >();
    for (const r of filtered) {
      const node = r.affectedNodes.trim();
      if (!node || node.length < 3) continue;
      const entry = counts.get(node) || {
        node,
        province: r.province,
        type: r.type,
        total: 0,
        running: 0,
      };
      entry.total++;
      if (r.status === 'RUNNING') entry.running++;
      counts.set(node, entry);
    }
    return Array.from(counts.values())
      .sort((a, b) => b.total - a.total)
      .slice(0, 15);
  }, [filtered]);

  return (
    <div className="space-y-5">
      {/* 1. RFO (Reason For Outage) & Top Hotspots */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        {/* RFO Breakdown */}
        <section className="border border-[#1a2c3b] bg-[#0b1620] rounded-lg p-5">
          <div className="pb-3 mb-4 border-b border-[#182937]">
            <span className="text-xs text-[#7f97aa]">Column O Analysis</span>
            <h3 className="text-base font-display font-bold text-white">
              Reason For Outage (RFO) Distribution by Element Type
            </h3>
          </div>
          <div className="overflow-x-auto border border-[#1c2e3e] rounded-md">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#08121b] border-b border-[#1c2e3e] text-[#8da2b5]">
                  <th className="py-2 px-3 font-semibold">RFO Category (Col O)</th>
                  <th className="py-2 px-2 text-right font-semibold">BB</th>
                  <th className="py-2 px-2 text-right font-semibold">OLT</th>
                  <th className="py-2 px-2 text-right font-semibold">LCP</th>
                  <th className="py-2 px-2 text-right font-semibold">NAP</th>
                  <th className="py-2 px-2.5 text-right font-semibold">Total</th>
                  <th className="py-2 px-2.5 text-right font-semibold">Share</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#152432] font-mono tabular-nums">
                {rfoBreakdown.map((item) => (
                  <tr key={item.rfo} className="hover:bg-[#102030]">
                    <td className="py-2 px-3 font-sans font-medium text-[#e6eef4]">
                      {item.rfo}
                    </td>
                    <td className="py-2 px-2 text-right text-rose-300">{item.bb}</td>
                    <td className="py-2 px-2 text-right text-amber-300">{item.olt}</td>
                    <td className="py-2 px-2 text-right text-sky-300">{item.lcp}</td>
                    <td className="py-2 px-2 text-right text-emerald-300">{item.nap}</td>
                    <td className="py-2 px-2.5 text-right font-bold text-white">
                      {item.total.toLocaleString()}
                    </td>
                    <td className="py-2 px-2.5 text-right text-cyan-300">
                      {item.pct.toFixed(1)}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Top Recurring Municipalities & Nodes */}
        <section className="border border-[#1a2c3b] bg-[#0b1620] rounded-lg p-5">
          <div className="pb-3 mb-4 border-b border-[#182937]">
            <span className="text-xs text-[#7f97aa]">Chronic Fault Hotspots (Col F & Col J)</span>
            <h3 className="text-base font-display font-bold text-white">
              Top 15 Municipalities & Chronic Nodes by Outage Frequency
            </h3>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="overflow-x-auto border border-[#1c2e3e] rounded-md">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#08121b] border-b border-[#1c2e3e] text-[#8da2b5]">
                    <th className="py-2 px-2.5 font-semibold">Municipality (Col F)</th>
                    <th className="py-2 px-2 font-semibold text-right">Run</th>
                    <th className="py-2 px-2.5 font-semibold text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#152432] font-mono tabular-nums">
                  {topMunicipalities.map((m) => (
                    <tr key={`${m.province}-${m.municipality}`} className="hover:bg-[#102030]">
                      <td className="py-1.5 px-2.5 font-sans">
                        <span className="text-[#e6eef4] font-medium block">
                          {m.municipality}
                        </span>
                        <span className="text-[10px] text-[#7f97aa]">{m.province}</span>
                      </td>
                      <td
                        className={`py-1.5 px-2 text-right ${
                          m.running > 0 ? 'text-amber-400 font-bold' : 'text-[#5b7285]'
                        }`}
                      >
                        {m.running}
                      </td>
                      <td className="py-1.5 px-2.5 text-right font-semibold text-white">
                        {m.total.toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="overflow-x-auto border border-[#1c2e3e] rounded-md">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#08121b] border-b border-[#1c2e3e] text-[#8da2b5]">
                    <th className="py-2 px-2.5 font-semibold">Affected Node (Col J)</th>
                    <th className="py-2 px-2 font-semibold">Type</th>
                    <th className="py-2 px-2.5 font-semibold text-right">Tickets</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#152432] font-mono tabular-nums">
                  {topNodes.map((n) => (
                    <tr key={n.node} className="hover:bg-[#102030]">
                      <td className="py-1.5 px-2.5">
                        <span className="text-cyan-300 font-medium block truncate max-w-[140px]" title={n.node}>
                          {n.node}
                        </span>
                        <span className="text-[10px] font-sans text-[#7f97aa]">{n.province}</span>
                      </td>
                      <td className="py-1.5 px-2 text-[#a7bdcf]">{n.type}</td>
                      <td className="py-1.5 px-2.5 text-right font-semibold text-white">
                        {n.total}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      </div>

      {/* 2. COMPLETE COLUMN GUIDE & POPULATED RECORD COUNTS (Columns A through X) */}
      <section className="border border-[#1a2c3b] bg-[#0b1620] rounded-lg p-5">
        <div className="pb-3 mb-4 border-b border-[#182937]">
          <span className="text-xs text-[#7f97aa]">
            Spreadsheet Column Guide (Col A through Col X) · Header Excluded
          </span>
          <h3 className="text-base font-display font-bold text-white">
            Database Tab Column Specification & Populated Record Counts
          </h3>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-6 gap-3">
          {columnCounts.map((col) => (
            <div
              key={col.colLetter}
              className="p-3 rounded-md bg-[#0e1c29] border border-[#1c2e3e] flex flex-col justify-between"
            >
              <div>
                <div className="flex items-center justify-between text-xs text-[#7f97aa] mb-1">
                  <span className="font-mono font-bold text-cyan-400">
                    COL {col.colLetter}
                  </span>
                  <span className="font-mono text-[11px]">{col.colName}</span>
                </div>
                <div className="font-mono text-xl font-bold text-white tabular-nums my-1">
                  {col.populatedCount.toLocaleString()}
                </div>
              </div>
              <p className="text-[11px] text-[#8da2b5] leading-snug mt-1">
                {col.description}
              </p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
