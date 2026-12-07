import React, { useMemo, useState } from 'react';
import { Download, Filter, RotateCcw, Search } from 'lucide-react';
import { OutageRecord } from '../types/outage';
import {
  BICOL_PROVINCES,
  MONTHS_ORDERED,
  exportObjectsToCsv,
} from '../utils/outageParser';

interface ProvinceMonthlyMatrixProps {
  records: OutageRecord[];
  selectedYear: string;
  onSelectTicket: (record: OutageRecord) => void;
}

const THREE_PROVINCE_PRESETS: { id: string; label: string; provinces: string[] }[] = [
  {
    id: 'top3',
    label: '3-Province Core (Camarines Sur · Albay · Masbate)',
    provinces: ['CAMARINES SUR', 'ALBAY', 'MASBATE'],
  },
  {
    id: 'mainland3',
    label: '3-Province Mainland (Camarines Sur · Albay · Camarines Norte)',
    provinces: ['CAMARINES SUR', 'ALBAY', 'CAMARINES NORTE'],
  },
  {
    id: 'south3',
    label: '3-Province South (Albay · Sorsogon · Masbate)',
    provinces: ['ALBAY', 'SORSOGON', 'MASBATE'],
  },
  {
    id: 'all5',
    label: 'All 5 Bicol Provinces (CamSur · Albay · Masbate · CamNorte · Sorsogon)',
    provinces: [...BICOL_PROVINCES],
  },
];

export const ProvinceMonthlyMatrix: React.FC<ProvinceMonthlyMatrixProps> = ({
  records,
  selectedYear,
  onSelectTicket,
}) => {
  const [presetId, setPresetId] = useState<string>('top3');
  const [monthBasis, setMonthBasis] = useState<'effective' | 'completed' | 'downtime'>('effective');
  const [activeProvinceFilter, setActiveProvinceFilter] = useState<string>('ALL');
  const [activeMonthFilter, setActiveMonthFilter] = useState<string>('ALL');
  const [activeStatusFilter, setActiveStatusFilter] = useState<'ALL' | 'RUNNING' | 'COMPLETED'>('ALL');
  const [activeTypeFilter, setActiveTypeFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [rowLimit, setRowLimit] = useState<number>(100);

  const activePreset =
    THREE_PROVINCE_PRESETS.find((p) => p.id === presetId) || THREE_PROVINCE_PRESETS[0];
  const displayedProvinces = activePreset.provinces;

  // Filter records by selectedYear
  const yearFilteredRecords = useMemo(() => {
    return records.filter((r) => {
      if (r.status !== 'RUNNING' && r.status !== 'COMPLETED') return false;
      if (selectedYear === 'ALL') return true;
      const yr =
        monthBasis === 'completed'
          ? r.yearCompleted || r.effectiveYear
          : monthBasis === 'downtime'
          ? r.downtimeYear || r.effectiveYear
          : r.effectiveYear;
      return yr === selectedYear;
    });
  }, [records, selectedYear, monthBasis]);

  // Build Month x Province Matrix counts
  const matrixData = useMemo(() => {
    const getRecordMonth = (r: OutageRecord) => {
      if (monthBasis === 'completed') return r.monthCompleted || r.effectiveMonth;
      if (monthBasis === 'downtime') return r.downtimeMonth || r.effectiveMonth;
      return r.effectiveMonth;
    };

    const rows = MONTHS_ORDERED.map((month) => {
      const byProvince: Record<string, { running: number; completed: number; total: number }> = {};
      let rowRunning = 0;
      let rowCompleted = 0;

      for (const prov of displayedProvinces) {
        byProvince[prov] = { running: 0, completed: 0, total: 0 };
      }

      for (const r of yearFilteredRecords) {
        const m = getRecordMonth(r);
        if (m !== month) continue;
        const p = r.normalizedProvince;
        if (!byProvince[p]) continue;

        if (r.status === 'RUNNING') {
          byProvince[p].running++;
          rowRunning++;
        } else if (r.status === 'COMPLETED') {
          byProvince[p].completed++;
          rowCompleted++;
        }
        byProvince[p].total++;
      }

      return {
        month,
        byProvince,
        rowRunning,
        rowCompleted,
        rowTotal: rowRunning + rowCompleted,
      };
    });

    // Compute column totals per province
    const totalsByProvince: Record<string, { running: number; completed: number; total: number }> = {};
    let grandRunning = 0;
    let grandCompleted = 0;

    for (const prov of displayedProvinces) {
      totalsByProvince[prov] = { running: 0, completed: 0, total: 0 };
    }

    for (const row of rows) {
      for (const prov of displayedProvinces) {
        totalsByProvince[prov].running += row.byProvince[prov].running;
        totalsByProvince[prov].completed += row.byProvince[prov].completed;
        totalsByProvince[prov].total += row.byProvince[prov].total;
      }
      grandRunning += row.rowRunning;
      grandCompleted += row.rowCompleted;
    }

    return {
      rows,
      totalsByProvince,
      grandRunning,
      grandCompleted,
      grandTotal: grandRunning + grandCompleted,
    };
  }, [yearFilteredRecords, displayedProvinces, monthBasis]);

  // Filter the 13-column database table below the matrix
  const filteredTableRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return yearFilteredRecords.filter((r) => {
      if (activeProvinceFilter !== 'ALL') {
        if (r.normalizedProvince !== activeProvinceFilter && r.province !== activeProvinceFilter) {
          return false;
        }
      } else {
        // When 'ALL' is active in 3-province mode, still show all matching or allow filtering to displayed provinces
      }

      if (activeMonthFilter !== 'ALL') {
        const m =
          monthBasis === 'completed'
            ? r.monthCompleted || r.effectiveMonth
            : monthBasis === 'downtime'
            ? r.downtimeMonth || r.effectiveMonth
            : r.effectiveMonth;
        if (m !== activeMonthFilter) return false;
      }

      if (activeStatusFilter !== 'ALL' && r.status !== activeStatusFilter) {
        return false;
      }

      if (activeTypeFilter !== 'ALL' && r.type !== activeTypeFilter) {
        return false;
      }

      if (q) {
        const hay = `${r.ticket} ${r.province} ${r.municipality} ${r.barangay} ${r.type} ${r.affectedNodes} ${r.oltPort} ${r.rfo} ${r.rfoRemarks} ${r.actionTaken}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });
  }, [
    yearFilteredRecords,
    activeProvinceFilter,
    activeMonthFilter,
    activeStatusFilter,
    activeTypeFilter,
    searchQuery,
    monthBasis,
  ]);

  const handleCellDrillDown = (province: string, month: string, status?: 'ALL' | 'RUNNING' | 'COMPLETED') => {
    setActiveProvinceFilter(province);
    setActiveMonthFilter(month);
    if (status) setActiveStatusFilter(status);
  };

  const handleResetDrillDown = () => {
    setActiveProvinceFilter('ALL');
    setActiveMonthFilter('ALL');
    setActiveStatusFilter('ALL');
    setActiveTypeFilter('ALL');
    setSearchQuery('');
  };

  const handleExport13ColCsv = () => {
    const exportRows = filteredTableRecords.map((r) => ({
      TICKET: r.ticket,
      STATUS: r.rawStatus || r.status,
      PROVINCE: r.province,
      MUNICIPALITY: r.municipality,
      BARANGAY: r.barangay,
      TYPE: r.type,
      'AFFECTED NODES': r.affectedNodes,
      'OLT PORT': r.oltPort,
      DOWNTIME: r.downtime,
      'DATE RESTORED': r.dateRestored,
      RFO: r.rfo,
      'RFO REMARKS': r.rfoRemarks,
      'ACTION TAKEN': r.actionTaken,
      'MONTH COMPLETED': r.monthCompleted,
      'YEAR COMPLETED': r.yearCompleted,
    }));
    exportObjectsToCsv(exportRows, 'bicol-province-monthly-13col-records.csv');
  };

  const handleExportMatrixCsv = () => {
    const exportRows = matrixData.rows.map((r) => {
      const rowObj: Record<string, string | number> = {
        Month: r.month,
      };
      for (const p of displayedProvinces) {
        rowObj[`${p} - RUNNING`] = r.byProvince[p].running;
        rowObj[`${p} - COMPLETED`] = r.byProvince[p].completed;
        rowObj[`${p} - TOTAL`] = r.byProvince[p].total;
      }
      rowObj['ALL RUNNING'] = r.rowRunning;
      rowObj['ALL COMPLETED'] = r.rowCompleted;
      rowObj['GRAND TOTAL'] = r.rowTotal;
      return rowObj;
    });
    exportObjectsToCsv(exportRows, 'bicol-province-monthly-running-completed-counts.csv');
  };

  return (
    <div className="space-y-5">
      {/* 1. PROVINCE x MONTH RUNNING & COMPLETED MATRIX */}
      <section className="border border-[#1a2c3b] bg-[#0b1620] rounded-lg p-5">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 pb-4 mb-4 border-b border-[#182937]">
          <div>
            <div className="flex items-center gap-2 text-xs text-[#7f97aa] mb-1">
              <span>Database Tab Aggregation</span>
              <span aria-hidden="true">·</span>
              <span>Click any province/month cell to filter the 13-column records below</span>
            </div>
            <h2 className="text-lg font-display font-bold text-white tracking-tight">
              Running & Completed Count by Province and Month ({selectedYear === 'ALL' ? '2025–2026' : selectedYear})
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Province Group Selector (3 Provinces vs All 5 Provinces) */}
            <select
              aria-label="Province group preset"
              value={presetId}
              onChange={(e) => setPresetId(e.target.value)}
              className="bg-[#071018] border border-[#1f3447] text-xs font-medium text-[#e6eef4] rounded-md px-3 py-1.5 focus:outline-none focus:border-cyan-500"
            >
              {THREE_PROVINCE_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>

            {/* Month Calculation Basis */}
            <select
              aria-label="Month aggregation basis"
              value={monthBasis}
              onChange={(e) =>
                setMonthBasis(e.target.value as 'effective' | 'completed' | 'downtime')
              }
              className="bg-[#071018] border border-[#1f3447] text-xs font-medium text-[#e6eef4] rounded-md px-3 py-1.5 focus:outline-none focus:border-cyan-500"
            >
              <option value="effective">Month Basis: Effective (Col V Completed + Col Z Running)</option>
              <option value="completed">Month Basis: Month Completed Only (Col V)</option>
              <option value="downtime">Month Basis: Downtime Month (Col Z / Col L)</option>
            </select>

            <button
              type="button"
              onClick={handleExportMatrixCsv}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#122331] hover:bg-[#193042] text-[#d5e2ec] border border-[#22394c] rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5 text-cyan-400" />
              Export Matrix CSV
            </button>
          </div>
        </div>

        {/* Summary KPI Strip for Selected Provinces */}
        <div
          className={`grid gap-3 mb-4 ${
            displayedProvinces.length === 3
              ? 'grid-cols-1 md:grid-cols-3'
              : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-5'
          }`}
        >
          {displayedProvinces.map((prov) => {
            const pTot = matrixData.totalsByProvince[prov] || {
              running: 0,
              completed: 0,
              total: 0,
            };
            const isSelected = activeProvinceFilter === prov;
            return (
              <button
                key={prov}
                type="button"
                onClick={() =>
                  setActiveProvinceFilter(isSelected ? 'ALL' : prov)
                }
                className={`text-left p-3.5 rounded-md border transition-colors ${
                  isSelected
                    ? 'bg-[#13293d] border-cyan-500/70'
                    : 'bg-[#0e1c29] border-[#1c2e3e] hover:border-[#2c475f]'
                }`}
              >
                <div className="flex items-center justify-between mb-1.5">
                  <span className="font-display font-bold text-xs text-white">
                    {prov}
                  </span>
                  <span className="text-[11px] text-[#7f97aa] font-mono tabular-nums">
                    Total: {pTot.total.toLocaleString()}
                  </span>
                </div>
                <div className="flex items-baseline justify-between font-mono tabular-nums">
                  <div>
                    <span className="text-xs text-[#7f97aa] mr-1.5">Running:</span>
                    <span
                      className={`text-base font-bold ${
                        pTot.running > 0 ? 'text-amber-400' : 'text-[#8da2b5]'
                      }`}
                    >
                      {pTot.running}
                    </span>
                  </div>
                  <div>
                    <span className="text-xs text-[#7f97aa] mr-1.5">Completed:</span>
                    <span className="text-base font-bold text-emerald-400">
                      {pTot.completed.toLocaleString()}
                    </span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {/* Month x Province Matrix Table */}
        <div className="overflow-x-auto border border-[#1c2e3e] rounded-md">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#08121b] border-b border-[#1c2e3e] text-[#8da2b5]">
                <th rowSpan={2} className="py-2.5 px-3 font-semibold border-r border-[#1c2e3e]">
                  Month
                </th>
                {displayedProvinces.map((prov) => (
                  <th
                    key={prov}
                    colSpan={3}
                    className="py-2 px-3 font-display font-bold text-center text-white border-r border-[#1c2e3e]"
                  >
                    {prov}
                  </th>
                ))}
                <th colSpan={3} className="py-2 px-3 font-display font-bold text-center text-cyan-300">
                  COMBINED TOTAL
                </th>
              </tr>
              <tr className="bg-[#0a1520] border-b border-[#1c2e3e] text-[11px] text-[#7f97aa] font-mono">
                {displayedProvinces.map((prov) => (
                  <React.Fragment key={`${prov}-sub`}>
                    <th className="py-1.5 px-2 text-right font-semibold text-amber-400/90">
                      RUN
                    </th>
                    <th className="py-1.5 px-2 text-right font-semibold text-emerald-400/90">
                      COMP
                    </th>
                    <th className="py-1.5 px-2 text-right font-semibold text-[#c2d3e0] border-r border-[#1c2e3e]">
                      TOT
                    </th>
                  </React.Fragment>
                ))}
                <th className="py-1.5 px-2 text-right font-semibold text-amber-400">
                  RUN
                </th>
                <th className="py-1.5 px-2 text-right font-semibold text-emerald-400">
                  COMP
                </th>
                <th className="py-1.5 px-2.5 text-right font-semibold text-white">
                  TOTAL
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#152432] font-mono tabular-nums">
              {matrixData.rows.map((row) => {
                const isMonthActive = activeMonthFilter === row.month;
                return (
                  <tr
                    key={row.month}
                    className={`transition-colors ${
                      isMonthActive ? 'bg-[#14293c]' : 'hover:bg-[#102030]'
                    }`}
                  >
                    <td
                      onClick={() =>
                        setActiveMonthFilter(isMonthActive ? 'ALL' : row.month)
                      }
                      className="py-2 px-3 font-sans font-semibold text-[#e6eef4] border-r border-[#1c2e3e] cursor-pointer hover:text-cyan-300 whitespace-nowrap"
                    >
                      {row.month}
                    </td>
                    {displayedProvinces.map((prov) => {
                      const cell = row.byProvince[prov];
                      const isCellSelected =
                        activeProvinceFilter === prov && activeMonthFilter === row.month;
                      return (
                        <React.Fragment key={`${row.month}-${prov}`}>
                          <td
                            onClick={() => handleCellDrillDown(prov, row.month, 'RUNNING')}
                            className={`py-2 px-2 text-right cursor-pointer hover:bg-[#1b354d] ${
                              cell.running > 0
                                ? 'text-amber-400 font-bold'
                                : 'text-[#4e6577]'
                            } ${isCellSelected ? 'bg-[#1b354d]' : ''}`}
                            title={`Filter ${prov} · ${row.month} · Running`}
                          >
                            {cell.running}
                          </td>
                          <td
                            onClick={() => handleCellDrillDown(prov, row.month, 'COMPLETED')}
                            className={`py-2 px-2 text-right cursor-pointer hover:bg-[#1b354d] ${
                              cell.completed > 0
                                ? 'text-emerald-400 font-medium'
                                : 'text-[#4e6577]'
                            } ${isCellSelected ? 'bg-[#1b354d]' : ''}`}
                            title={`Filter ${prov} · ${row.month} · Completed`}
                          >
                            {cell.completed.toLocaleString()}
                          </td>
                          <td
                            onClick={() => handleCellDrillDown(prov, row.month, 'ALL')}
                            className={`py-2 px-2 text-right font-semibold text-[#d5e2ec] border-r border-[#1c2e3e] cursor-pointer hover:bg-[#1b354d] ${
                              isCellSelected ? 'bg-[#1b354d]' : ''
                            }`}
                            title={`Filter ${prov} · ${row.month} · All`}
                          >
                            {cell.total.toLocaleString()}
                          </td>
                        </React.Fragment>
                      );
                    })}
                    <td className="py-2 px-2 text-right font-bold text-amber-400 bg-[#0d1b28]">
                      {row.rowRunning}
                    </td>
                    <td className="py-2 px-2 text-right font-semibold text-emerald-400 bg-[#0d1b28]">
                      {row.rowCompleted.toLocaleString()}
                    </td>
                    <td className="py-2 px-2.5 text-right font-bold text-white bg-[#0d1b28]">
                      {row.rowTotal.toLocaleString()}
                    </td>
                  </tr>
                );
              })}

              {/* TOTAL FOOTER ROW */}
              <tr className="bg-[#112334] border-t-2 border-[#264057] font-bold text-white">
                <td className="py-2.5 px-3 font-sans border-r border-[#264057]">
                  TOTAL
                </td>
                {displayedProvinces.map((prov) => {
                  const tot = matrixData.totalsByProvince[prov];
                  return (
                    <React.Fragment key={`total-${prov}`}>
                      <td className="py-2.5 px-2 text-right text-amber-400">
                        {tot.running}
                      </td>
                      <td className="py-2.5 px-2 text-right text-emerald-400">
                        {tot.completed.toLocaleString()}
                      </td>
                      <td className="py-2.5 px-2 text-right text-white border-r border-[#264057]">
                        {tot.total.toLocaleString()}
                      </td>
                    </React.Fragment>
                  );
                })}
                <td className="py-2.5 px-2 text-right text-amber-300">
                  {matrixData.grandRunning}
                </td>
                <td className="py-2.5 px-2 text-right text-emerald-300">
                  {matrixData.grandCompleted.toLocaleString()}
                </td>
                <td className="py-2.5 px-2.5 text-right text-cyan-300">
                  {matrixData.grandTotal.toLocaleString()}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      {/* 2. 13-COLUMN DATABASE RECORDS TABLE (Requirement 1 exact columns) */}
      <section className="border border-[#1a2c3b] bg-[#0b1620] rounded-lg p-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 mb-4 border-b border-[#182937]">
          <div>
            <div className="flex items-center gap-2 text-xs text-[#7f97aa] mb-1">
              <span>13-Column Operational View</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                {filteredTableRecords.length.toLocaleString()} matching records
              </span>
            </div>
            <h3 className="text-base font-display font-bold text-white">
              Database Outage Records (TICKET · STATUS · PROVINCE · MUNICIPALITY · BARANGAY · TYPE · NODES · OLT PORT · DOWNTIME · RESTORED · RFO · REMARKS · ACTION)
            </h3>
          </div>

          <div className="flex items-center gap-2">
            {(activeProvinceFilter !== 'ALL' ||
              activeMonthFilter !== 'ALL' ||
              activeStatusFilter !== 'ALL' ||
              activeTypeFilter !== 'ALL' ||
              searchQuery !== '') && (
              <button
                type="button"
                onClick={handleResetDrillDown}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#1a2e40] hover:bg-[#223b52] text-cyan-300 border border-cyan-500/30 rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset Filters
              </button>
            )}

            <button
              type="button"
              onClick={handleExport13ColCsv}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-cyan-600 hover:bg-cyan-500 text-white rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              Export 13-Column CSV
            </button>
          </div>
        </div>

        {/* Filter Controls Bar */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 mb-4">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#6c8497] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search ticket, node, port, RFO..."
              className="w-full bg-[#071018] border border-[#1f3447] rounded-md pl-8 pr-3 py-1.5 text-xs text-white placeholder-[#6c8497] focus:outline-none focus:border-cyan-500"
            />
          </div>

          <select
            aria-label="Filter by Province"
            value={activeProvinceFilter}
            onChange={(e) => setActiveProvinceFilter(e.target.value)}
            className="bg-[#071018] border border-[#1f3447] rounded-md px-3 py-1.5 text-xs text-[#e6eef4] focus:outline-none focus:border-cyan-500"
          >
            <option value="ALL">All Provinces</option>
            {BICOL_PROVINCES.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
            <option value="TXBB">TXBB (Backbone)</option>
            <option value="IPBB">IPBB (Backbone)</option>
          </select>

          <select
            aria-label="Filter by Month"
            value={activeMonthFilter}
            onChange={(e) => setActiveMonthFilter(e.target.value)}
            className="bg-[#071018] border border-[#1f3447] rounded-md px-3 py-1.5 text-xs text-[#e6eef4] focus:outline-none focus:border-cyan-500"
          >
            <option value="ALL">All Months (Jan–Dec)</option>
            {MONTHS_ORDERED.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by Status"
            value={activeStatusFilter}
            onChange={(e) =>
              setActiveStatusFilter(e.target.value as 'ALL' | 'RUNNING' | 'COMPLETED')
            }
            className="bg-[#071018] border border-[#1f3447] rounded-md px-3 py-1.5 text-xs text-[#e6eef4] focus:outline-none focus:border-cyan-500"
          >
            <option value="ALL">All Statuses (Running & Completed)</option>
            <option value="RUNNING">Running Only</option>
            <option value="COMPLETED">Completed Only</option>
          </select>

          <select
            aria-label="Filter by Outage Type"
            value={activeTypeFilter}
            onChange={(e) => setActiveTypeFilter(e.target.value)}
            className="bg-[#071018] border border-[#1f3447] rounded-md px-3 py-1.5 text-xs text-[#e6eef4] focus:outline-none focus:border-cyan-500"
          >
            <option value="ALL">All Types (BB · OLT · LCP · NAP)</option>
            <option value="BB">BB (8h SLA)</option>
            <option value="OLT">OLT (12h SLA)</option>
            <option value="LCP">LCP (24h SLA)</option>
            <option value="NAP">NAP (24h SLA)</option>
          </select>
        </div>

        {/* 13-Column Table */}
        <div className="overflow-x-auto border border-[#1c2e3e] rounded-md">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#08121b] border-b border-[#1c2e3e] text-[#8da2b5] whitespace-nowrap">
                <th className="py-2.5 px-2.5 font-semibold">1. TICKET (Col A)</th>
                <th className="py-2.5 px-2 font-semibold">2. STATUS (Col B)</th>
                <th className="py-2.5 px-2.5 font-semibold">3. PROVINCE (Col E)</th>
                <th className="py-2.5 px-2.5 font-semibold">4. MUNICIPALITY (Col F)</th>
                <th className="py-2.5 px-2.5 font-semibold">5. BARANGAY (Col G)</th>
                <th className="py-2.5 px-2 font-semibold">6. TYPE (Col H)</th>
                <th className="py-2.5 px-2.5 font-semibold">7. AFFECTED NODES (Col J)</th>
                <th className="py-2.5 px-2.5 font-semibold">8. OLT PORT (Col K)</th>
                <th className="py-2.5 px-2.5 font-semibold">9. DOWNTIME (Col L)</th>
                <th className="py-2.5 px-2.5 font-semibold">10. DATE RESTORED (Col N)</th>
                <th className="py-2.5 px-2.5 font-semibold">11. RFO (Col O)</th>
                <th className="py-2.5 px-2.5 font-semibold">12. RFO REMARKS (Col P)</th>
                <th className="py-2.5 px-2.5 font-semibold">13. ACTION TAKEN (Col Q)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#152432]">
              {filteredTableRecords.slice(0, rowLimit).map((r, idx) => (
                <tr
                  key={`${r.ticket}-${r.rowIndex}-${idx}`}
                  onClick={() => onSelectTicket(r)}
                  className="hover:bg-[#122436] cursor-pointer transition-colors align-top"
                >
                  <td className="py-2 px-2.5 font-mono font-medium text-cyan-300 whitespace-nowrap tabular-nums">
                    {r.ticket}
                  </td>
                  <td
                    className={`py-2 px-2 font-mono font-semibold whitespace-nowrap ${
                      r.status === 'RUNNING' ? 'text-amber-400' : 'text-emerald-400'
                    }`}
                  >
                    {r.status}
                  </td>
                  <td className="py-2 px-2.5 font-medium text-[#e6eef4] whitespace-nowrap">
                    {r.province}
                  </td>
                  <td className="py-2 px-2.5 text-[#c2d3e0] whitespace-nowrap">
                    {r.municipality || '—'}
                  </td>
                  <td className="py-2 px-2.5 text-[#a7bdcf] max-w-[160px] truncate" title={r.barangay}>
                    {r.barangay || '—'}
                  </td>
                  <td className="py-2 px-2 font-mono font-semibold text-white whitespace-nowrap">
                    {r.type || '—'}
                  </td>
                  <td className="py-2 px-2.5 text-[#c2d3e0] max-w-[180px] truncate" title={r.affectedNodes}>
                    {r.affectedNodes || '—'}
                  </td>
                  <td className="py-2 px-2.5 font-mono text-cyan-200/90 max-w-[150px] truncate" title={r.oltPort}>
                    {r.oltPort || '—'}
                  </td>
                  <td className="py-2 px-2.5 font-mono text-[#a7bdcf] whitespace-nowrap tabular-nums">
                    {r.downtime || '—'}
                  </td>
                  <td className="py-2 px-2.5 font-mono text-[#a7bdcf] whitespace-nowrap tabular-nums">
                    {r.dateRestored || '—'}
                  </td>
                  <td className="py-2 px-2.5 font-medium text-[#d5e2ec] whitespace-nowrap">
                    {r.rfo || '—'}
                  </td>
                  <td className="py-2 px-2.5 text-[#9fb4c7] max-w-[220px] truncate" title={r.rfoRemarks}>
                    {r.rfoRemarks || '—'}
                  </td>
                  <td className="py-2 px-2.5 text-[#9fb4c7] max-w-[220px] truncate" title={r.actionTaken}>
                    {r.actionTaken || '—'}
                  </td>
                </tr>
              ))}
              {filteredTableRecords.length === 0 && (
                <tr>
                  <td colSpan={13} className="py-10 text-center text-sm text-[#7f97aa]">
                    No tickets match the current filter selection. Click "Reset Filters" to restore all records.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination / Show More */}
        {filteredTableRecords.length > rowLimit && (
          <div className="flex items-center justify-between pt-3 mt-2 text-xs text-[#7f97aa]">
            <span className="font-mono tabular-nums">
              Showing 1 to {rowLimit} of {filteredTableRecords.length.toLocaleString()} matching records
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setRowLimit((prev) => prev + 150)}
                className="px-3 py-1.5 bg-[#122331] hover:bg-[#1a3145] text-white rounded-md border border-[#22394c] transition-colors"
              >
                Load +150 Rows
              </button>
              <button
                type="button"
                onClick={() => setRowLimit(1000)}
                className="px-3 py-1.5 bg-[#122331] hover:bg-[#1a3145] text-cyan-300 rounded-md border border-[#22394c] transition-colors"
              >
                Show Top 1,000
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
