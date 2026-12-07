import React, { useState } from 'react';
import { Copy, Check, Columns4, LayoutGrid, Download } from 'lucide-react';
import { FacilitySummaryRow, FaultSummaryData, OutageRecord } from '../types/outage';
import { exportObjectsToCsv } from '../utils/outageParser';

interface FaultSummaryReportProps {
  faultSummary: FaultSummaryData;
  onSelectTicket: (record: OutageRecord) => void;
}

export const FaultSummaryReport: React.FC<FaultSummaryReportProps> = ({
  faultSummary,
  onSelectTicket,
}) => {
  const [layoutMode, setLayoutMode] = useState<'four-col' | 'two-col'>('four-col');
  const [copiedHandover, setCopiedHandover] = useState(false);

  const handleCopyHandover = () => {
    const lines: string[] = [
      `BICOL NETWORK FAULT SUMMARY REPORT (as of ${faultSummary.reportTimestamp})`,
      `==================================================================`,
      `[BB SUMMARY - 8H SLA] UP: ${faultSummary.bb.totalRow.up} | DOWN: ${faultSummary.bb.activeTickets.length} (${faultSummary.bb.totalRow.down} Direct TXBB) | TOTAL: ${faultSummary.bb.totalRow.total} | RESTORED: ${faultSummary.bb.totalRow.pctValue}`,
      `[OLT SUMMARY - 12H SLA] UP: ${faultSummary.olt.totalRow.up} | DOWN: ${faultSummary.olt.totalRow.down} | TOTAL: ${faultSummary.olt.totalRow.total} | RESTORED: ${faultSummary.olt.totalRow.pctValue}`,
      `[LCP SUMMARY - 24H SLA] UP: ${faultSummary.lcp.totalRow.up} | DOWN: ${faultSummary.lcp.totalRow.down} | TOTAL: ${faultSummary.lcp.totalRow.total} | % DOWN: ${faultSummary.lcp.totalRow.pctValue}`,
      `[NAP SUMMARY - 24H SLA] UP: ${faultSummary.nap.totalRow.up} | DOWN: ${faultSummary.nap.totalRow.down} | TOTAL: ${faultSummary.nap.totalRow.total} | % DOWN: ${faultSummary.nap.totalRow.pctValue}`,
      ``,
      `ACTIVE BB TICKETS (${faultSummary.bb.activeTickets.length}):`,
      ...faultSummary.bb.activeTickets.map(
        (t) => `  - ${t.ticket} | ${t.province} | ${t.impactType} | ${t.affectedNodes} | Down: ${t.downtime}`
      ),
      ``,
      `ACTIVE OLT TICKETS (${faultSummary.olt.activeTickets.length}):`,
      ...faultSummary.olt.activeTickets.map(
        (t) => `  - ${t.ticket} | ${t.province} | ${t.impactType} | ${t.affectedNodes} | Down: ${t.downtime}`
      ),
      ``,
      `ACTIVE LCP TICKETS (${faultSummary.lcp.activeTickets.length}):`,
      ...faultSummary.lcp.activeTickets.map(
        (t) => `  - ${t.ticket} | ${t.province} | ${t.impactType} | ${t.affectedNodes} (${t.oltPort}) | Down: ${t.downtime}`
      ),
    ];

    navigator.clipboard.writeText(lines.join('\n'));
    setCopiedHandover(true);
    setTimeout(() => setCopiedHandover(false), 2500);
  };

  const handleExportActiveFaults = () => {
    const allActive = [
      ...faultSummary.bb.activeTickets,
      ...faultSummary.olt.activeTickets,
      ...faultSummary.lcp.activeTickets,
      ...faultSummary.nap.activeTickets,
    ].map((r) => ({
      Category: r.type,
      'Province / Type': r.province,
      Ticket: r.ticket,
      'Impact Type': r.impactType,
      'Nodes / Links': r.affectedNodes,
      'OLT Port': r.oltPort,
      Downtime: r.downtime,
      'Ageing Hours': r.ageingHoursNum !== null ? r.ageingHoursNum.toFixed(2) : '',
      'SLA Target': `${r.slaTargetHours} hrs`,
      'SLA Status': r.slaCompliance === 'WITHIN_SLA' ? 'Within SLA' : 'Breached SLA',
    }));
    exportObjectsToCsv(allActive, 'bicol-network-fault-summary-active.csv');
  };

  const renderFacilityMatrix = (
    title: string,
    slaTargetLabel: string,
    headerBgClass: string,
    pctColHeader: '% Restored' | '% Down',
    rows: FacilitySummaryRow[],
    totalRow: FacilitySummaryRow
  ) => (
    <div className="border border-[#1c2e3e] bg-[#0c1824] rounded-md overflow-hidden">
      <div className={`${headerBgClass} px-3 py-2 flex items-center justify-between`}>
        <span className="font-display font-bold text-xs tracking-wide text-white">
          {title}
        </span>
        <span className="font-mono text-[11px] font-medium text-white/90 tabular-nums">
          SLA Target: {slaTargetLabel}
        </span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-[#1c2e3e] bg-[#09131d] text-[#8da2b5]">
              <th className="py-1.5 px-2.5 font-semibold">Domain / Province</th>
              <th className="py-1.5 px-2 font-semibold text-right">UP</th>
              <th className="py-1.5 px-2 font-semibold text-right">DOWN</th>
              <th className="py-1.5 px-2 font-semibold text-right">TOTAL</th>
              <th className="py-1.5 px-2.5 font-semibold text-right">{pctColHeader}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#152432] font-mono tabular-nums">
            {rows.map((r) => (
              <tr key={r.label} className="hover:bg-[#112232] transition-colors">
                <td className="py-1.5 px-2.5 font-sans font-medium text-[#d5e2ec] whitespace-nowrap">
                  {r.label}
                </td>
                <td className="py-1.5 px-2 text-right text-[#a7bdcf]">
                  {r.up !== null ? r.up.toLocaleString() : '—'}
                </td>
                <td
                  className={`py-1.5 px-2 text-right font-semibold ${
                    r.down > 0 ? 'text-rose-400' : 'text-[#6c8497]'
                  }`}
                >
                  {r.down.toLocaleString()}
                </td>
                <td className="py-1.5 px-2 text-right text-[#a7bdcf]">
                  {r.total !== null ? r.total.toLocaleString() : '—'}
                </td>
                <td className="py-1.5 px-2.5 text-right font-semibold text-[#e6eef4]">
                  {r.pctValue || '—'}
                </td>
              </tr>
            ))}
            <tr className="bg-[#112233] border-t border-[#243b4f] font-bold text-white">
              <td className="py-2 px-2.5 font-sans">{totalRow.label}</td>
              <td className="py-2 px-2 text-right text-emerald-400">
                {totalRow.up !== null ? totalRow.up.toLocaleString() : '—'}
              </td>
              <td
                className={`py-2 px-2 text-right ${
                  totalRow.down > 0 ? 'text-rose-400' : 'text-emerald-400'
                }`}
              >
                {totalRow.down.toLocaleString()}
              </td>
              <td className="py-2 px-2 text-right">
                {totalRow.total !== null ? totalRow.total.toLocaleString() : '—'}
              </td>
              <td className="py-2 px-2.5 text-right text-cyan-300">
                {totalRow.pctValue}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );

  return (
    <section className="border border-[#1a2c3b] bg-[#0b1620] rounded-lg p-5">
      {/* Header Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 mb-5 border-b border-[#182937]">
        <div>
          <div className="flex items-center gap-2 text-xs text-[#7f97aa] mb-1">
            <span>Ravenous Communication Inc.</span>
            <span aria-hidden="true">·</span>
            <span>Bicol Regional Operations</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">Snapshot: {faultSummary.reportTimestamp}</span>
          </div>
          <h2 className="text-lg font-display font-bold text-white tracking-tight">
            Network Fault Summary Report (BB · OLT · LCP · NAP)
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center bg-[#071018] p-1 rounded-md border border-[#1a2c3b]">
            <button
              type="button"
              onClick={() => setLayoutMode('four-col')}
              className={`flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                layoutMode === 'four-col'
                  ? 'bg-[#172a3a] text-white'
                  : 'text-[#7f97aa] hover:text-white'
              }`}
            >
              <Columns4 className="w-3.5 h-3.5" />
              4-Column Report Layout
            </button>
            <button
              type="button"
              onClick={() => setLayoutMode('two-col')}
              className={`flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                layoutMode === 'two-col'
                  ? 'bg-[#172a3a] text-white'
                  : 'text-[#7f97aa] hover:text-white'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              2×2 Expanded Grid
            </button>
          </div>

          <button
            type="button"
            onClick={handleCopyHandover}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#122331] hover:bg-[#193042] text-[#d5e2ec] border border-[#22394c] rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            {copiedHandover ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-400" />
                Copied Shift Endorsement
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5 text-cyan-400" />
                Copy Shift Handover
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleExportActiveFaults}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#122331] hover:bg-[#193042] text-[#d5e2ec] border border-[#22394c] rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5 text-cyan-400" />
            Export Active Faults CSV
          </button>
        </div>
      </div>

      {/* 4-Column or 2-Column Fault Summary Grid */}
      <div
        className={`grid gap-4 ${
          layoutMode === 'four-col'
            ? 'grid-cols-1 md:grid-cols-2 2xl:grid-cols-4'
            : 'grid-cols-1 lg:grid-cols-2'
        }`}
      >
        {/* 1. BB COLUMN */}
        <div className="flex flex-col gap-3">
          {renderFacilityMatrix(
            'BB (BACKBONE LINKS)',
            '8 Hours',
            'bg-[#c81e1e]',
            '% Restored',
            faultSummary.bb.summaryRows,
            faultSummary.bb.totalRow
          )}

          {/* Active BB Faults Table */}
          <div className="border border-[#1c2e3e] bg-[#0c1824] rounded-md overflow-hidden flex-1 flex flex-col">
            <div className="bg-[#991b1b] px-3 py-1.5 flex items-center justify-between">
              <span className="text-[11px] font-semibold text-white">
                Active BB Outages (Click row to inspect)
              </span>
              <span className="font-mono text-xs font-bold text-white tabular-nums">
                {faultSummary.bb.activeTickets.length} Running
              </span>
            </div>
            <div className="overflow-x-auto flex-1">
              <table className="w-full text-left border-collapse text-[11px]">
                <thead>
                  <tr className="bg-[#09131d] border-b border-[#1c2e3e] text-[#8da2b5]">
                    <th className="py-1.5 px-2 font-semibold">Type</th>
                    <th className="py-1.5 px-2 font-semibold">Ticket</th>
                    <th className="py-1.5 px-1.5 font-semibold">Impact</th>
                    <th className="py-1.5 px-2 font-semibold">Nodes/Links</th>
                    <th className="py-1.5 px-2 font-semibold text-right">Downtime</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#152432] font-mono tabular-nums">
                  {faultSummary.bb.activeTickets.map((t, idx) => (
                    <tr
                      key={`${t.ticket}-${idx}`}
                      onClick={() => onSelectTicket(t)}
                      className="hover:bg-[#15283a] cursor-pointer transition-colors"
                    >
                      <td className="py-1.5 px-2 font-sans font-medium text-[#d5e2ec] whitespace-nowrap">
                        {t.province}
                      </td>
                      <td className="py-1.5 px-2 text-rose-300 font-medium whitespace-nowrap">
                        {t.ticket}
                      </td>
                      <td className="py-1.5 px-1.5 text-[#a7bdcf] whitespace-nowrap">
                        {t.impactType}
                      </td>
                      <td className="py-1.5 px-2 font-sans text-[#c2d3e0] max-w-[160px] truncate" title={t.affectedNodes}>
                        {t.affectedNodes || '—'}
                      </td>
                      <td className="py-1.5 px-2 text-right text-[#8da2b5] whitespace-nowrap">
                        {t.downtime}
                      </td>
                    </tr>
                  ))}
                  {faultSummary.bb.activeTickets.length === 0 && (
                    <tr>
                      <td colSpan={5} className="py-6 text-center font-sans text-xs text-[#6c8497]">
                        No active BB outages running.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* 2. OLT COLUMN */}
        <div className="flex flex-col gap-3">
          {renderFacilityMatrix(
            'OLT (OPTICAL LINE TERMINAL)',
            '12 Hours',
            'bg-[#d97706]',
            '% Restored',
            faultSummary.olt.summaryRows,
            faultSummary.olt.totalRow
          )}

          {/* Active OLT Faults Table */}
          <div className="border border-[#1c2e3e] bg-[#0c1824] rounded-md overflow-hidden flex-1 flex flex-col">
            <div className="bg-[#b45309] px-3 py-1.5 flex items-center justify-between">
              <span className="text-[11px] font-semibold text-white">
                Active OLT Outages (Click row to inspect)
              </span>
              <span className="font-mono text-xs font-bold text-white tabular-nums">
                {faultSummary.olt.activeTickets.length} Running
              </span>
            </div>
            <div className="overflow-x-auto flex-1">
              <table className="w-full text-left border-collapse text-[11px]">
                <thead>
                  <tr className="bg-[#09131d] border-b border-[#1c2e3e] text-[#8da2b5]">
                    <th className="py-1.5 px-2 font-semibold">Province</th>
                    <th className="py-1.5 px-2 font-semibold">Ticket</th>
                    <th className="py-1.5 px-1.5 font-semibold">Impact</th>
                    <th className="py-1.5 px-2 font-semibold">Nodes/Links</th>
                    <th className="py-1.5 px-2 font-semibold text-right">Downtime</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#152432] font-mono tabular-nums">
                  {faultSummary.olt.activeTickets.map((t, idx) => (
                    <tr
                      key={`${t.ticket}-${idx}`}
                      onClick={() => onSelectTicket(t)}
                      className="hover:bg-[#15283a] cursor-pointer transition-colors"
                    >
                      <td className="py-1.5 px-2 font-sans font-medium text-[#d5e2ec] whitespace-nowrap">
                        {t.province}
                      </td>
                      <td className="py-1.5 px-2 text-amber-300 font-medium whitespace-nowrap">
                        {t.ticket}
                      </td>
                      <td className="py-1.5 px-1.5 text-[#a7bdcf] whitespace-nowrap">
                        {t.impactType}
                      </td>
                      <td className="py-1.5 px-2 font-sans text-[#c2d3e0] max-w-[140px] truncate" title={t.affectedNodes}>
                        {t.affectedNodes || '—'}
                      </td>
                      <td className="py-1.5 px-2 text-right text-[#8da2b5] whitespace-nowrap">
                        {t.downtime}
                      </td>
                    </tr>
                  ))}
                  {faultSummary.olt.activeTickets.length === 0 && (
                    <tr>
                      <td colSpan={5} className="py-6 text-center font-sans text-xs text-[#6c8497]">
                        No active OLT outages running.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* 3. LCP COLUMN */}
        <div className="flex flex-col gap-3">
          {renderFacilityMatrix(
            'LCP (LOCAL CONVERGENCE POINT)',
            '24 Hours',
            'bg-[#2563eb]',
            '% Down',
            faultSummary.lcp.summaryRows,
            faultSummary.lcp.totalRow
          )}

          {/* Active LCP Faults Table */}
          <div className="border border-[#1c2e3e] bg-[#0c1824] rounded-md overflow-hidden flex-1 flex flex-col">
            <div className="bg-[#1d4ed8] px-3 py-1.5 flex items-center justify-between">
              <span className="text-[11px] font-semibold text-white">
                Active LCP Outages (Includes OLT Port)
              </span>
              <span className="font-mono text-xs font-bold text-white tabular-nums">
                {faultSummary.lcp.activeTickets.length} Running
              </span>
            </div>
            <div className="overflow-x-auto flex-1">
              <table className="w-full text-left border-collapse text-[11px]">
                <thead>
                  <tr className="bg-[#09131d] border-b border-[#1c2e3e] text-[#8da2b5]">
                    <th className="py-1.5 px-2 font-semibold">Province</th>
                    <th className="py-1.5 px-2 font-semibold">Ticket</th>
                    <th className="py-1.5 px-1.5 font-semibold">Impact</th>
                    <th className="py-1.5 px-2 font-semibold">Nodes/Links</th>
                    <th className="py-1.5 px-2 font-semibold">OLT Port</th>
                    <th className="py-1.5 px-2 font-semibold text-right">Downtime</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#152432] font-mono tabular-nums">
                  {faultSummary.lcp.activeTickets.map((t, idx) => (
                    <tr
                      key={`${t.ticket}-${idx}`}
                      onClick={() => onSelectTicket(t)}
                      className="hover:bg-[#15283a] cursor-pointer transition-colors"
                    >
                      <td className="py-1.5 px-2 font-sans font-medium text-[#d5e2ec] whitespace-nowrap">
                        {t.province}
                      </td>
                      <td className="py-1.5 px-2 text-sky-300 font-medium whitespace-nowrap">
                        {t.ticket}
                      </td>
                      <td className="py-1.5 px-1.5 text-[#a7bdcf] whitespace-nowrap">
                        {t.impactType}
                      </td>
                      <td className="py-1.5 px-2 font-sans text-[#c2d3e0] whitespace-nowrap">
                        {t.affectedNodes || '—'}
                      </td>
                      <td className="py-1.5 px-2 text-cyan-300/90 max-w-[140px] truncate" title={t.oltPort}>
                        {t.oltPort || '—'}
                      </td>
                      <td className="py-1.5 px-2 text-right text-[#8da2b5] whitespace-nowrap">
                        {t.downtime}
                      </td>
                    </tr>
                  ))}
                  {faultSummary.lcp.activeTickets.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-6 text-center font-sans text-xs text-[#6c8497]">
                        No active LCP outages running.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* 4. NAP COLUMN */}
        <div className="flex flex-col gap-3">
          {renderFacilityMatrix(
            'NAP (NETWORK ACCESS POINT)',
            '24 Hours',
            'bg-[#16a34a]',
            '% Down',
            faultSummary.nap.summaryRows,
            faultSummary.nap.totalRow
          )}

          {/* Active NAP Faults Table */}
          <div className="border border-[#1c2e3e] bg-[#0c1824] rounded-md overflow-hidden flex-1 flex flex-col">
            <div className="bg-[#15803d] px-3 py-1.5 flex items-center justify-between">
              <span className="text-[11px] font-semibold text-white">
                Active NAP Outages
              </span>
              <span className="font-mono text-xs font-bold text-white tabular-nums">
                {faultSummary.nap.activeTickets.length} Running
              </span>
            </div>
            <div className="overflow-x-auto flex-1">
              <table className="w-full text-left border-collapse text-[11px]">
                <thead>
                  <tr className="bg-[#09131d] border-b border-[#1c2e3e] text-[#8da2b5]">
                    <th className="py-1.5 px-2 font-semibold">Province</th>
                    <th className="py-1.5 px-2 font-semibold">Ticket</th>
                    <th className="py-1.5 px-1.5 font-semibold">Impact</th>
                    <th className="py-1.5 px-2 font-semibold">Nodes/Links</th>
                    <th className="py-1.5 px-2 font-semibold text-right">Downtime</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#152432] font-mono tabular-nums">
                  {faultSummary.nap.activeTickets.map((t, idx) => (
                    <tr
                      key={`${t.ticket}-${idx}`}
                      onClick={() => onSelectTicket(t)}
                      className="hover:bg-[#15283a] cursor-pointer transition-colors"
                    >
                      <td className="py-1.5 px-2 font-sans font-medium text-[#d5e2ec] whitespace-nowrap">
                        {t.province}
                      </td>
                      <td className="py-1.5 px-2 text-emerald-300 font-medium whitespace-nowrap">
                        {t.ticket}
                      </td>
                      <td className="py-1.5 px-1.5 text-[#a7bdcf] whitespace-nowrap">
                        {t.impactType}
                      </td>
                      <td className="py-1.5 px-2 font-sans text-[#c2d3e0] whitespace-nowrap">
                        {t.affectedNodes || '—'}
                      </td>
                      <td className="py-1.5 px-2 text-right text-[#8da2b5] whitespace-nowrap">
                        {t.downtime}
                      </td>
                    </tr>
                  ))}
                  {faultSummary.nap.activeTickets.length === 0 && (
                    <tr>
                      <td colSpan={5} className="py-8 text-center font-sans text-xs text-emerald-400/90">
                        0 Active NAP Outages · All 21,396 NAPs Nominal (100% Up)
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
