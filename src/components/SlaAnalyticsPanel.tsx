import React, { useMemo, useState } from 'react';
import { Download, Clock, CheckCircle2, AlertTriangle } from 'lucide-react';
import { OutageRecord, OutageType, TypeSlaSummary } from '../types/outage';
import {
  BICOL_PROVINCES,
  SLA_TARGETS,
  computeSlaByTicketType,
  exportObjectsToCsv,
} from '../utils/outageParser';

interface SlaAnalyticsPanelProps {
  records: OutageRecord[];
  selectedYear: string;
  onSelectTicket: (record: OutageRecord) => void;
}

export const SlaAnalyticsPanel: React.FC<SlaAnalyticsPanelProps> = ({
  records,
  selectedYear,
  onSelectTicket,
}) => {
  const [selectedTypeFilter, setSelectedTypeFilter] = useState<OutageType | 'ALL'>('ALL');
  const [selectedComplianceFilter, setSelectedComplianceFilter] = useState<
    'ALL' | 'WITHIN_SLA' | 'BREACHED_SLA'
  >('ALL');
  const [selectedBucketFilter, setSelectedBucketFilter] = useState<string>('ALL');

  const yearFiltered = useMemo(() => {
    return records.filter((r) => {
      if (r.status !== 'RUNNING' && r.status !== 'COMPLETED') return false;
      if (selectedYear === 'ALL') return true;
      return r.effectiveYear === selectedYear;
    });
  }, [records, selectedYear]);

  const slaSummaries: TypeSlaSummary[] = useMemo(() => {
    return computeSlaByTicketType(yearFiltered);
  }, [yearFiltered]);

  // Province x Type SLA Compliance Matrix
  const provinceSlaMatrix = useMemo(() => {
    const types: OutageType[] = ['BB', 'OLT', 'LCP', 'NAP'];
    return BICOL_PROVINCES.map((prov) => {
      const provRecords = yearFiltered.filter((r) => r.normalizedProvince === prov);
      const byType: Record<
        OutageType,
        { within: number; breached: number; total: number; pct: number }
      > = {
        BB: { within: 0, breached: 0, total: 0, pct: 0 },
        OLT: { within: 0, breached: 0, total: 0, pct: 0 },
        LCP: { within: 0, breached: 0, total: 0, pct: 0 },
        NAP: { within: 0, breached: 0, total: 0, pct: 0 },
      };

      for (const t of types) {
        const subset = provRecords.filter((r) => r.type === t);
        const within = subset.filter((r) => r.slaCompliance === 'WITHIN_SLA').length;
        const breached = subset.filter((r) => r.slaCompliance === 'BREACHED_SLA').length;
        const evalTot = within + breached;
        byType[t] = {
          within,
          breached,
          total: subset.length,
          pct: evalTot > 0 ? (within / evalTot) * 100 : 0,
        };
      }

      const totWithin = types.reduce((acc, t) => acc + byType[t].within, 0);
      const totBreached = types.reduce((acc, t) => acc + byType[t].breached, 0);
      const totEval = totWithin + totBreached;

      return {
        province: prov,
        byType,
        totWithin,
        totBreached,
        overallPct: totEval > 0 ? (totWithin / totEval) * 100 : 0,
      };
    });
  }, [yearFiltered]);

  const drilledRecords = useMemo(() => {
    return yearFiltered.filter((r) => {
      if (selectedTypeFilter !== 'ALL' && r.type !== selectedTypeFilter) return false;
      if (
        selectedComplianceFilter !== 'ALL' &&
        r.slaCompliance !== selectedComplianceFilter
      ) {
        return false;
      }
      if (selectedBucketFilter !== 'ALL') {
        const b = r.slaBucket.toLowerCase();
        if (!b.includes(selectedBucketFilter.toLowerCase())) return false;
      }
      return true;
    });
  }, [yearFiltered, selectedTypeFilter, selectedComplianceFilter, selectedBucketFilter]);

  const handleExportSlaSummaryCsv = () => {
    const rows = slaSummaries.map((s) => ({
      'Ticket Type (Col H)': s.type,
      'SLA Target Threshold': `${s.targetHours} Hours`,
      'Total Tickets': s.totalTickets,
      'Completed Tickets': s.completedTickets,
      'Running Tickets': s.runningTickets,
      'Within SLA Count': s.withinSlaCount,
      'Breached SLA Count': s.breachedSlaCount,
      'SLA Compliance (%)': `${s.compliancePct.toFixed(1)}%`,
      '1. within 8 hrs (Col U)': s.buckets.within8,
      '2. within 12 hrs (Col U)': s.buckets.within12,
      '3. within 24 hrs (Col U)': s.buckets.within24,
      '4. beyond 24 hrs (Col U)': s.buckets.beyond24,
      'Avg Restoration Hours': s.avgRestorationHours.toFixed(2),
    }));
    exportObjectsToCsv(rows, 'bicol-sla-summary-by-ticket-type.csv');
  };

  const typeAccentColor: Record<OutageType, string> = {
    BB: 'text-rose-400',
    OLT: 'text-amber-400',
    LCP: 'text-sky-400',
    NAP: 'text-emerald-400',
  };

  return (
    <div className="space-y-5">
      {/* 1. TYPE-SPECIFIC SLA CARDS (BB=8h, OLT=12h, LCP=24h, NAP=24h) */}
      <section className="border border-[#1a2c3b] bg-[#0b1620] rounded-lg p-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 mb-5 border-b border-[#182937]">
          <div>
            <div className="flex items-center gap-2 text-xs text-[#7f97aa] mb-1">
              <span>Type-Specific SLA Matrix</span>
              <span aria-hidden="true">·</span>
              <span>BB = 8 Hours · OLT = 12 Hours · LCP = 24 Hours · NAP = 24 Hours</span>
            </div>
            <h2 className="text-lg font-display font-bold text-white tracking-tight">
              SLA Count & Compliance by Ticket Type ({selectedYear === 'ALL' ? 'All Years' : selectedYear})
            </h2>
          </div>

          <button
            type="button"
            onClick={handleExportSlaSummaryCsv}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#122331] hover:bg-[#193042] text-[#d5e2ec] border border-[#22394c] rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5 text-cyan-400" />
            Export SLA Report CSV
          </button>
        </div>

        {/* 4 SLA Type Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 mb-6">
          {slaSummaries.map((s) => {
            const isSelected = selectedTypeFilter === s.type;
            return (
              <div
                key={s.type}
                onClick={() =>
                  setSelectedTypeFilter(isSelected ? 'ALL' : s.type)
                }
                className={`p-4 rounded-lg border cursor-pointer transition-colors ${
                  isSelected
                    ? 'bg-[#12273a] border-cyan-500/80'
                    : 'bg-[#0e1c29] border-[#1c2e3e] hover:border-[#2c475f]'
                }`}
              >
                <div className="flex items-center justify-between mb-3">
                  <div>
                    <span className={`font-display font-bold text-base ${typeAccentColor[s.type]}`}>
                      {s.type} TICKETS
                    </span>
                    <p className="text-xs text-[#7f97aa]">
                      Mandatory SLA Target: ≤ {s.targetHours} Hours
                    </p>
                  </div>
                  <div className="text-right font-mono tabular-nums">
                    <span className="text-2xl font-bold text-white">
                      {s.compliancePct.toFixed(1)}%
                    </span>
                    <p className="text-[11px] text-[#7f97aa]">Compliance Rate</p>
                  </div>
                </div>

                {/* Progress Bar */}
                <div className="w-full h-2 bg-[#162736] rounded-sm overflow-hidden flex mb-3">
                  <div
                    className="bg-emerald-500 h-full"
                    style={{ width: `${Math.min(100, s.compliancePct)}%` }}
                  />
                  <div
                    className="bg-rose-500/80 h-full"
                    style={{ width: `${Math.max(0, 100 - s.compliancePct)}%` }}
                  />
                </div>

                {/* Within vs Breached Counts */}
                <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[#182a3a] font-mono text-xs tabular-nums">
                  <div>
                    <span className="text-[#7f97aa] block text-[11px] font-sans">
                      Within {s.targetHours}h SLA
                    </span>
                    <span className="text-sm font-bold text-emerald-400">
                      {s.withinSlaCount.toLocaleString()}
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="text-[#7f97aa] block text-[11px] font-sans">
                      Beyond {s.targetHours}h SLA
                    </span>
                    <span className="text-sm font-bold text-rose-400">
                      {s.breachedSlaCount.toLocaleString()}
                    </span>
                  </div>
                </div>

                {/* Sub-metrics: Total, Avg MTTR, Running SLA */}
                <div className="mt-3 pt-2.5 border-t border-[#182a3a] flex items-center justify-between text-[11px] text-[#8da2b5] font-mono tabular-nums">
                  <span>Total: {s.totalTickets.toLocaleString()}</span>
                  <span>MTTR: {s.avgRestorationHours.toFixed(1)}h</span>
                  <span>
                    Run: {s.runningWithinSla}W / {s.runningBreachedSla}B
                  </span>
                </div>
              </div>
            );
          })}
        </div>

        {/* 2. COMPLETE SLA BUCKET TABLE (Col U x Col H) */}
        <div className="mb-6">
          <h3 className="text-sm font-display font-bold text-white mb-2.5">
            Spreadsheet SLA Bucket Breakdown by Ticket Type (Col H × Col U)
          </h3>
          <div className="overflow-x-auto border border-[#1c2e3e] rounded-md">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#08121b] border-b border-[#1c2e3e] text-[#8da2b5]">
                  <th className="py-2.5 px-3 font-semibold">Ticket Type (Col H)</th>
                  <th className="py-2.5 px-3 font-semibold">SLA Target Rule</th>
                  <th className="py-2.5 px-3 font-semibold text-right">1. within 8 hrs</th>
                  <th className="py-2.5 px-3 font-semibold text-right">2. within 12 hrs</th>
                  <th className="py-2.5 px-3 font-semibold text-right">3. within 24 hrs</th>
                  <th className="py-2.5 px-3 font-semibold text-right">4. beyond 24 hrs</th>
                  <th className="py-2.5 px-3 font-semibold text-right text-emerald-400">
                    TOTAL WITHIN SLA
                  </th>
                  <th className="py-2.5 px-3 font-semibold text-right text-rose-400">
                    TOTAL BREACHED SLA
                  </th>
                  <th className="py-2.5 px-3 font-semibold text-right text-white">
                    SLA COMPLIANCE
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#152432] font-mono tabular-nums">
                {slaSummaries.map((s) => (
                  <tr key={s.type} className="hover:bg-[#102030] transition-colors">
                    <td className="py-2.5 px-3 font-sans font-bold text-white">
                      {s.type}
                    </td>
                    <td className="py-2.5 px-3 font-sans text-cyan-300">
                      ≤ {s.targetHours} Hours ({s.type === 'BB' ? 'Backbone' : s.type === 'OLT' ? 'OLT Node' : s.type === 'LCP' ? 'LCP Splitter' : 'NAP Access'})
                    </td>
                    <td
                      onClick={() => {
                        setSelectedTypeFilter(s.type);
                        setSelectedBucketFilter('within 8');
                      }}
                      className="py-2.5 px-3 text-right text-emerald-300 cursor-pointer hover:underline"
                    >
                      {s.buckets.within8.toLocaleString()}
                    </td>
                    <td
                      onClick={() => {
                        setSelectedTypeFilter(s.type);
                        setSelectedBucketFilter('within 12');
                      }}
                      className={`py-2.5 px-3 text-right cursor-pointer hover:underline ${
                        s.targetHours >= 12 ? 'text-emerald-300' : 'text-rose-300'
                      }`}
                    >
                      {s.buckets.within12.toLocaleString()}
                    </td>
                    <td
                      onClick={() => {
                        setSelectedTypeFilter(s.type);
                        setSelectedBucketFilter('within 24');
                      }}
                      className={`py-2.5 px-3 text-right cursor-pointer hover:underline ${
                        s.targetHours >= 24 ? 'text-emerald-300' : 'text-rose-300'
                      }`}
                    >
                      {s.buckets.within24.toLocaleString()}
                    </td>
                    <td
                      onClick={() => {
                        setSelectedTypeFilter(s.type);
                        setSelectedBucketFilter('beyond 24');
                      }}
                      className="py-2.5 px-3 text-right text-rose-400 cursor-pointer hover:underline"
                    >
                      {s.buckets.beyond24.toLocaleString()}
                    </td>
                    <td className="py-2.5 px-3 text-right font-bold text-emerald-400 bg-[#0d1c29]">
                      {s.withinSlaCount.toLocaleString()}
                    </td>
                    <td className="py-2.5 px-3 text-right font-bold text-rose-400 bg-[#0d1c29]">
                      {s.breachedSlaCount.toLocaleString()}
                    </td>
                    <td className="py-2.5 px-3 text-right font-bold text-white bg-[#0d1c29]">
                      {s.compliancePct.toFixed(1)}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* 3. PROVINCE x TICKET TYPE SLA COMPLIANCE MATRIX */}
        <div>
          <h3 className="text-sm font-display font-bold text-white mb-2.5">
            Regional SLA Compliance by Bicol Province and Ticket Type
          </h3>
          <div className="overflow-x-auto border border-[#1c2e3e] rounded-md">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#08121b] border-b border-[#1c2e3e] text-[#8da2b5]">
                  <th className="py-2.5 px-3 font-semibold">Province</th>
                  <th className="py-2.5 px-3 font-semibold text-right">BB (≤ 8h SLA)</th>
                  <th className="py-2.5 px-3 font-semibold text-right">OLT (≤ 12h SLA)</th>
                  <th className="py-2.5 px-3 font-semibold text-right">LCP (≤ 24h SLA)</th>
                  <th className="py-2.5 px-3 font-semibold text-right">NAP (≤ 24h SLA)</th>
                  <th className="py-2.5 px-3 font-semibold text-right text-emerald-400">
                    Within SLA
                  </th>
                  <th className="py-2.5 px-3 font-semibold text-right text-rose-400">
                    Breached SLA
                  </th>
                  <th className="py-2.5 px-3 font-semibold text-right text-white">
                    Overall Compliance
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#152432] font-mono tabular-nums">
                {provinceSlaMatrix.map((row) => (
                  <tr key={row.province} className="hover:bg-[#102030] transition-colors">
                    <td className="py-2 px-3 font-sans font-semibold text-white">
                      {row.province}
                    </td>
                    {(['BB', 'OLT', 'LCP', 'NAP'] as OutageType[]).map((t) => {
                      const cell = row.byType[t];
                      return (
                        <td key={t} className="py-2 px-3 text-right">
                          <span className="text-white font-semibold">
                            {cell.pct.toFixed(1)}%
                          </span>
                          <span className="text-[11px] text-[#7f97aa] ml-1.5">
                            ({cell.within}/{cell.within + cell.breached})
                          </span>
                        </td>
                      );
                    })}
                    <td className="py-2 px-3 text-right font-semibold text-emerald-400">
                      {row.totWithin.toLocaleString()}
                    </td>
                    <td className="py-2 px-3 text-right font-semibold text-rose-400">
                      {row.totBreached.toLocaleString()}
                    </td>
                    <td className="py-2 px-3 text-right font-bold text-cyan-300">
                      {row.overallPct.toFixed(1)}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* 4. INTERACTIVE SLA TICKET INSPECTOR TABLE */}
      <section className="border border-[#1a2c3b] bg-[#0b1620] rounded-lg p-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 mb-4 border-b border-[#182937]">
          <div>
            <h3 className="text-base font-display font-bold text-white">
              SLA Audit Records ({drilledRecords.length.toLocaleString()} tickets)
            </h3>
            <p className="text-xs text-[#7f97aa]">
              Comparing actual Ageing Hours (Col T) against mandatory Type SLA Target (BB 8h · OLT 12h · LCP 24h · NAP 24h)
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Type Filter */}
            <div className="flex items-center bg-[#071018] p-1 rounded-md border border-[#1a2c3b]">
              {(['ALL', 'BB', 'OLT', 'LCP', 'NAP'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setSelectedTypeFilter(t)}
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                    selectedTypeFilter === t
                      ? 'bg-[#172a3a] text-white'
                      : 'text-[#7f97aa] hover:text-white'
                  }`}
                >
                  {t === 'ALL' ? 'All Types' : `${t} (${SLA_TARGETS[t]}h)`}
                </button>
              ))}
            </div>

            {/* Compliance Filter */}
            <div className="flex items-center bg-[#071018] p-1 rounded-md border border-[#1a2c3b]">
              <button
                type="button"
                onClick={() => setSelectedComplianceFilter('ALL')}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  selectedComplianceFilter === 'ALL'
                    ? 'bg-[#172a3a] text-white'
                    : 'text-[#7f97aa] hover:text-white'
                }`}
              >
                All SLA States
              </button>
              <button
                type="button"
                onClick={() => setSelectedComplianceFilter('WITHIN_SLA')}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  selectedComplianceFilter === 'WITHIN_SLA'
                    ? 'bg-emerald-900/60 text-emerald-300'
                    : 'text-[#7f97aa] hover:text-white'
                }`}
              >
                Within SLA
              </button>
              <button
                type="button"
                onClick={() => setSelectedComplianceFilter('BREACHED_SLA')}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  selectedComplianceFilter === 'BREACHED_SLA'
                    ? 'bg-rose-900/60 text-rose-300'
                    : 'text-[#7f97aa] hover:text-white'
                }`}
              >
                Breached SLA
              </button>
            </div>
          </div>
        </div>

        <div className="overflow-x-auto border border-[#1c2e3e] rounded-md">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#08121b] border-b border-[#1c2e3e] text-[#8da2b5] whitespace-nowrap">
                <th className="py-2.5 px-3 font-semibold">Ticket (Col A)</th>
                <th className="py-2.5 px-2 font-semibold">Status (Col B)</th>
                <th className="py-2.5 px-2.5 font-semibold">Province (Col E)</th>
                <th className="py-2.5 px-2 font-semibold">Type (Col H)</th>
                <th className="py-2.5 px-2.5 font-semibold text-right">SLA Threshold</th>
                <th className="py-2.5 px-2.5 font-semibold text-right">Ageing Hours (Col T)</th>
                <th className="py-2.5 px-2.5 font-semibold">Spreadsheet Bucket (Col U)</th>
                <th className="py-2.5 px-2.5 font-semibold">Type SLA Evaluation</th>
                <th className="py-2.5 px-2.5 font-semibold">RFO (Col O)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#152432] font-mono tabular-nums">
              {drilledRecords.slice(0, 80).map((r, idx) => (
                <tr
                  key={`${r.ticket}-${idx}`}
                  onClick={() => onSelectTicket(r)}
                  className="hover:bg-[#122436] cursor-pointer transition-colors"
                >
                  <td className="py-2 px-3 text-cyan-300 font-medium whitespace-nowrap">
                    {r.ticket}
                  </td>
                  <td
                    className={`py-2 px-2 font-semibold ${
                      r.status === 'RUNNING' ? 'text-amber-400' : 'text-emerald-400'
                    }`}
                  >
                    {r.status}
                  </td>
                  <td className="py-2 px-2.5 font-sans text-[#e6eef4] whitespace-nowrap">
                    {r.province}
                  </td>
                  <td className="py-2 px-2 font-bold text-white">{r.type}</td>
                  <td className="py-2 px-2.5 text-right text-cyan-200">
                    ≤ {r.slaTargetHours} hrs
                  </td>
                  <td className="py-2 px-2.5 text-right text-white font-semibold">
                    {r.ageingHours || (r.ageingHoursNum !== null ? `${r.ageingHoursNum.toFixed(2)} hrs` : '—')}
                  </td>
                  <td className="py-2 px-2.5 font-sans text-[#a7bdcf]">
                    {r.slaBucket || '—'}
                  </td>
                  <td className="py-2 px-2.5 font-sans font-semibold">
                    {r.slaCompliance === 'WITHIN_SLA' ? (
                      <span className="text-emerald-400 flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Within {r.slaTargetHours}h SLA
                      </span>
                    ) : r.slaCompliance === 'BREACHED_SLA' ? (
                      <span className="text-rose-400 flex items-center gap-1">
                        <AlertTriangle className="w-3.5 h-3.5" />
                        Beyond {r.slaTargetHours}h SLA
                      </span>
                    ) : (
                      <span className="text-[#6c8497] flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5" />
                        Pending
                      </span>
                    )}
                  </td>
                  <td className="py-2 px-2.5 font-sans text-[#c2d3e0] whitespace-nowrap">
                    {r.rfo || '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
