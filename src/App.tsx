/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  RefreshCw,
  Upload,
  Database,
  Search,
} from 'lucide-react';
import { ColumnCountItem, OutageRecord } from './types/outage';
import {
  buildFaultSummaryReport,
  exportObjectsToCsv,
  parseOutageDatabaseCsv,
} from './utils/outageParser';
import { FaultSummaryReport } from './components/FaultSummaryReport';
import { ProvinceMonthlyMatrix } from './components/ProvinceMonthlyMatrix';
import { SlaAnalyticsPanel } from './components/SlaAnalyticsPanel';
import { RfoHotspotsPanel } from './components/RfoHotspotsPanel';
import { TicketInspectorModal } from './components/TicketInspectorModal';

type ActiveSection = 'OVERVIEW' | 'FAULT_SUMMARY' | 'PROVINCE_MATRIX' | 'SLA_AND_RFO';
type DataSourceMode = 'SNAPSHOT_CSV' | 'LIVE_WORKER' | 'CUSTOM_CSV';

export default function App() {
  const [activeSection, setActiveSection] = useState<ActiveSection>('OVERVIEW');
  const [dataSource, setDataSource] = useState<DataSourceMode>('SNAPSHOT_CSV');
  const [selectedYear, setSelectedYear] = useState<string>('ALL');
  const [records, setRecords] = useState<OutageRecord[]>([]);
  const [columnCounts, setColumnCounts] = useState<ColumnCountItem[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [syncMessage, setSyncMessage] = useState<string>('');
  const [lastSyncedAt, setLastSyncedAt] = useState<string>('01-Dec-2026 12:01 PM');
  const [selectedTicket, setSelectedTicket] = useState<OutageRecord | null>(null);
  const [quickTicketQuery, setQuickTicketQuery] = useState<string>('');

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Load attached Bicol CSV database
  const loadAttachedSnapshot = async () => {
    setIsLoading(true);
    setSyncMessage('');
    try {
      const res = await fetch(
        '/assets/aistudio/REGIONAL_OUTAGE_DATABASE_-_BICOL_5665a2a9'
      );
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} loading attached Bicol database`);
      }
      const csvText = await res.text();
      const parsed = parseOutageDatabaseCsv(csvText);
      setRecords(parsed.records);
      setColumnCounts(parsed.columnCounts);
      setDataSource('SNAPSHOT_CSV');
      setLastSyncedAt('01-Dec-2026 12:01 PM (Attached Spreadsheet)');
    } catch (err) {
      setSyncMessage(
        err instanceof Error ? err.message : 'Failed to parse attached spreadsheet.'
      );
    } finally {
      setIsLoading(false);
    }
  };

  // Sync live data from regional-network-monitoring.almasorupdate.workers.dev via proxy
  const syncLiveWorkerSheet = async () => {
    setIsLoading(true);
    setSyncMessage('');
    try {
      const res = await fetch('/api/sheets?tab=DATABASE', {
        headers: { accept: 'application/json' },
      });
      if (!res.ok) {
        throw new Error(`Live worker returned HTTP ${res.status}`);
      }
      const data = await res.json();
      const sheet = data?.sheets?.DATABASE;
      if (!sheet || !Array.isArray(sheet.rows)) {
        throw new Error('Live worker response did not contain DATABASE rows.');
      }

      // Convert JSON rows back to CSV format so the same RFC-4180 normalizer & SLA calculator processes them
      const headers: string[] = sheet.headers || Object.keys(sheet.rows[0] || {});
      const csvLines = [
        headers.map((h: string) => `"${String(h).replace(/"/g, '""')}"`).join(','),
        ...sheet.rows.map((r: Record<string, unknown>) =>
          headers
            .map((h: string) => `"${String(r[h] ?? '').replace(/"/g, '""')}"`)
            .join(',')
        ),
      ];
      const parsed = parseOutageDatabaseCsv(csvLines.join('\n'));
      setRecords(parsed.records);
      setColumnCounts(parsed.columnCounts);
      setDataSource('LIVE_WORKER');
      setLastSyncedAt(
        data.syncedAt
          ? `${new Date(data.syncedAt).toLocaleString()} (Live Google Sheet)`
          : `${new Date().toLocaleTimeString()} (Live Google Sheet)`
      );
    } catch (err) {
      setSyncMessage(
        `Live worker sync notice: ${
          err instanceof Error ? err.message : 'Unable to reach live worker'
        }. Retaining current dataset.`
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handleCustomCsvUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsLoading(true);
    setSyncMessage('');
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result || '');
      const parsed = parseOutageDatabaseCsv(text);
      setRecords(parsed.records);
      setColumnCounts(parsed.columnCounts);
      setDataSource('CUSTOM_CSV');
      setLastSyncedAt(`${file.name} (Imported ${new Date().toLocaleTimeString()})`);
      setIsLoading(false);
    };
    reader.onerror = () => {
      setSyncMessage('Could not read uploaded CSV file.');
      setIsLoading(false);
    };
    reader.readAsText(file);
  };

  useEffect(() => {
    loadAttachedSnapshot();
  }, []);

  // Top-level KPI counts & Fault Summary
  const kpiStats = useMemo(() => {
    const running = records.filter((r) => r.status === 'RUNNING');
    const completed = records.filter((r) => r.status === 'COMPLETED');
    const bbDown = running.filter((r) => r.type === 'BB').length;
    const oltDown = running.filter((r) => r.type === 'OLT').length;
    const lcpDown = running.filter((r) => r.type === 'LCP').length;
    const napDown = running.filter((r) => r.type === 'NAP').length;

    const evaluated = records.filter(
      (r) =>
        (r.status === 'RUNNING' || r.status === 'COMPLETED') &&
        r.slaCompliance !== 'UNSPECIFIED'
    );
    const withinSla = evaluated.filter((r) => r.slaCompliance === 'WITHIN_SLA').length;
    const overallSlaPct =
      evaluated.length > 0 ? (withinSla / evaluated.length) * 100 : 0;

    return {
      runningCount: running.length,
      completedCount: completed.length,
      totalActiveAndCompleted: running.length + completed.length,
      bbDown,
      oltDown,
      lcpDown,
      napDown,
      overallSlaPct,
      runningRecords: running,
    };
  }, [records]);

  const faultSummary = useMemo(() => {
    return buildFaultSummaryReport(records);
  }, [records]);

  const quickSearchMatches = useMemo(() => {
    const q = quickTicketQuery.trim().toLowerCase();
    if (!q || q.length < 2) return [];
    return records
      .filter(
        (r) =>
          r.ticket.toLowerCase().includes(q) ||
          r.affectedNodes.toLowerCase().includes(q) ||
          r.municipality.toLowerCase().includes(q)
      )
      .slice(0, 6);
  }, [records, quickTicketQuery]);

  const handleExportFullDatabase = () => {
    const rows = records.map((r) => ({
      'Col A - TICKET': r.ticket,
      'Col B - STATUS': r.rawStatus || r.status,
      'Col C - IMPACT TYPE': r.impactType,
      'Col D - SUBJECT': r.subject,
      'Col E - PROVINCE': r.province,
      'Col F - MUNICIPALITY': r.municipality,
      'Col G - BARANGAY': r.barangay,
      'Col H - TYPE': r.type,
      'Col I - TICKET TYPE': r.ticketType,
      'Col J - AFFECTED NODES/LINKS': r.affectedNodes,
      'Col K - OLT PORT': r.oltPort,
      'Col L - DOWNTIME': r.downtime,
      'Col M - ETR': r.etr,
      'Col N - DATE RESTORED': r.dateRestored,
      'Col O - RFO': r.rfo,
      'Col P - RFO REMARKS': r.rfoRemarks,
      'Col Q - ACTION TAKEN': r.actionTaken,
      'Col R - AFFECTED CLIENTS': r.affectedClients,
      'Col S - AGEING DAYS': r.ageingDays,
      'Col T - AGEING HOURS': r.ageingHours,
      'Col U - SLA': r.slaBucket,
      'Col V - MONTH COMPLETED': r.monthCompleted,
      'Col X - YEAR COMPLETED': r.yearCompleted,
      'TYPE SLA TARGET': `${r.slaTargetHours} HOURS`,
      'TYPE SLA EVALUATION':
        r.slaCompliance === 'WITHIN_SLA'
          ? 'WITHIN SLA'
          : r.slaCompliance === 'BREACHED_SLA'
          ? 'BREACHED SLA'
          : 'UNSPECIFIED',
    }));
    exportObjectsToCsv(rows, 'bicol-network-monitoring-full-database.csv');
  };

  return (
    <div className="min-h-screen bg-[#081119] text-[#E6EEF4] flex flex-col">
      {/* TOP BAR CONTRACT: Strictly 3 zones separated by gap-8 */}
      <header className="flex items-center justify-between gap-8 px-6 py-3.5 border-b border-[#182937] bg-[#0a1520]">
        {/* Zone 1: Single text element wordmark */}
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            setActiveSection('OVERVIEW');
          }}
          className="text-lg font-display font-bold tracking-tight text-white whitespace-nowrap shrink-0"
        >
          Bicol Network Monitoring
        </a>

        {/* Zone 2: 4 concise single-line text navigation links */}
        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-[#8da2b5]">
          <button
            type="button"
            onClick={() => setActiveSection('OVERVIEW')}
            className={`transition-colors whitespace-nowrap shrink-0 py-1 border-b-2 ${
              activeSection === 'OVERVIEW'
                ? 'text-white border-cyan-400'
                : 'border-transparent hover:text-white'
            }`}
          >
            Command Overview
          </button>
          <button
            type="button"
            onClick={() => setActiveSection('FAULT_SUMMARY')}
            className={`transition-colors whitespace-nowrap shrink-0 py-1 border-b-2 ${
              activeSection === 'FAULT_SUMMARY'
                ? 'text-white border-cyan-400'
                : 'border-transparent hover:text-white'
            }`}
          >
            Fault Summary
          </button>
          <button
            type="button"
            onClick={() => setActiveSection('PROVINCE_MATRIX')}
            className={`transition-colors whitespace-nowrap shrink-0 py-1 border-b-2 ${
              activeSection === 'PROVINCE_MATRIX'
                ? 'text-white border-cyan-400'
                : 'border-transparent hover:text-white'
            }`}
          >
            Province Matrix
          </button>
          <button
            type="button"
            onClick={() => setActiveSection('SLA_AND_RFO')}
            className={`transition-colors whitespace-nowrap shrink-0 py-1 border-b-2 ${
              activeSection === 'SLA_AND_RFO'
                ? 'text-white border-cyan-400'
                : 'border-transparent hover:text-white'
            }`}
          >
            SLA & Root Cause
          </button>
        </nav>

        {/* Zone 3: 1 primary action */}
        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={handleExportFullDatabase}
            className="flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-cyan-600 hover:bg-cyan-500 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Export Database CSV
          </button>
        </div>
      </header>

      {/* WORKSPACE CONTROL TOOLBAR (Below Header) */}
      <div className="border-b border-[#162634] bg-[#0b1722] px-6 py-3">
        <div className="max-w-[1600px] mx-auto flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          {/* Mobile Section Selector + Metadata Line */}
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex md:hidden items-center bg-[#071018] p-1 rounded-md border border-[#1a2c3b]">
              {(
                [
                  ['OVERVIEW', 'Overview'],
                  ['FAULT_SUMMARY', 'Fault Summary'],
                  ['PROVINCE_MATRIX', 'Province Matrix'],
                  ['SLA_AND_RFO', 'SLA & RFO'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setActiveSection(id)}
                  className={`px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap shrink-0 ${
                    activeSection === id
                      ? 'bg-[#172a3a] text-white'
                      : 'text-[#7f97aa]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2 text-xs text-[#8da2b5]">
              <span>NOC Bicol Region</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                {records.length.toLocaleString()} Total Records
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums text-[#a7bdcf]">
                Source: {lastSyncedAt}
              </span>
            </div>
          </div>

          {/* Interactive Controls: Quick Ticket Lookup, Year Filter, Data Source Switcher */}
          <div className="flex flex-wrap items-center gap-2.5">
            {/* Quick Ticket Inspector Lookup */}
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#6c8497] absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={quickTicketQuery}
                onChange={(e) => setQuickTicketQuery(e.target.value)}
                placeholder="Quick inspect ticket ID or node..."
                className="bg-[#071018] border border-[#1d3142] rounded-md pl-8 pr-3 py-1.5 text-xs text-white placeholder-[#6c8497] w-56 focus:outline-none focus:border-cyan-500"
              />
              {quickSearchMatches.length > 0 && (
                <div className="absolute left-0 top-full mt-1 w-80 bg-[#0d1c29] border border-[#243b4f] rounded-md shadow-xl z-40 divide-y divide-[#182937]">
                  {quickSearchMatches.map((m, i) => (
                    <button
                      key={`${m.ticket}-${i}`}
                      type="button"
                      onClick={() => {
                        setSelectedTicket(m);
                        setQuickTicketQuery('');
                      }}
                      className="w-full text-left px-3 py-2 hover:bg-[#162c40] transition-colors flex items-center justify-between text-xs"
                    >
                      <div>
                        <span className="font-mono font-semibold text-cyan-300 block">
                          {m.ticket}
                        </span>
                        <span className="text-[11px] text-[#8da2b5]">
                          {m.province} · {m.municipality} · {m.type}
                        </span>
                      </div>
                      <span
                        className={`font-mono text-[11px] font-bold ${
                          m.status === 'RUNNING' ? 'text-amber-400' : 'text-emerald-400'
                        }`}
                      >
                        {m.status}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Year Selector */}
            <div className="flex items-center bg-[#071018] p-1 rounded-md border border-[#1a2c3b]">
              {(['ALL', '2026', '2025'] as const).map((yr) => (
                <button
                  key={yr}
                  type="button"
                  onClick={() => setSelectedYear(yr)}
                  className={`px-2.5 py-1 text-xs font-mono font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                    selectedYear === yr
                      ? 'bg-[#172a3a] text-cyan-300'
                      : 'text-[#7f97aa] hover:text-white'
                  }`}
                >
                  {yr === 'ALL' ? 'All Years (25–26)' : yr}
                </button>
              ))}
            </div>

            {/* Data Source Buttons */}
            <button
              type="button"
              onClick={loadAttachedSnapshot}
              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                dataSource === 'SNAPSHOT_CSV'
                  ? 'bg-[#142a3d] text-cyan-300 border-cyan-500/40'
                  : 'bg-[#0e1c29] text-[#a7bdcf] border-[#1c2e3e] hover:text-white'
              }`}
            >
              <Database className="w-3.5 h-3.5" />
              Attached Bicol Sheet
            </button>

            <button
              type="button"
              onClick={syncLiveWorkerSheet}
              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                dataSource === 'LIVE_WORKER'
                  ? 'bg-[#142a3d] text-cyan-300 border-cyan-500/40'
                  : 'bg-[#0e1c29] text-[#a7bdcf] border-[#1c2e3e] hover:text-white'
              }`}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              Sync Live Worker
            </button>

            <input
              ref={fileInputRef}
              type="file"
              accept=".csv"
              onChange={handleCustomCsvUpload}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#0e1c29] hover:bg-[#15283a] text-[#a7bdcf] hover:text-white border border-[#1c2e3e] rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <Upload className="w-3.5 h-3.5" />
              Import CSV
            </button>
          </div>
        </div>
      </div>

      {/* MAIN CONTENT VIEWPORT */}
      <main className="flex-1 max-w-[1600px] w-full mx-auto px-6 py-6 space-y-6">
        {syncMessage && (
          <div className="p-3 rounded-md bg-[#162736] border border-cyan-500/30 text-xs text-cyan-200 flex items-center justify-between">
            <span>{syncMessage}</span>
            <button
              type="button"
              onClick={() => setSyncMessage('')}
              className="text-xs underline ml-4"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* TOP KPI STRIP (Matches Photo 1 KPI cards + Completed + SLA Compliance) */}
        <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3.5">
          {/* 1. RUNNING TICKETS */}
          <div className="p-4 rounded-lg bg-[#0c1824] border border-cyan-500/40 flex flex-col justify-between">
            <span className="text-[11px] font-semibold tracking-wider text-[#99b0c3]">
              RUNNING TICKETS
            </span>
            <strong className="font-mono text-3xl font-bold text-white tabular-nums my-1.5">
              {kpiStats.runningCount}
            </strong>
            <span className="text-[11px] text-[#6c8497]">
              DATABASE · ACTIVE RECORDS
            </span>
          </div>

          {/* 2. BB DOWN */}
          <div className="p-4 rounded-lg bg-[#0c1824] border border-[#1c2e3e] flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold tracking-wider text-[#99b0c3]">
                BB DOWN
              </span>
              <span className="font-mono text-[10px] text-rose-300/90">8H SLA</span>
            </div>
            <strong className="font-mono text-3xl font-bold text-rose-400 tabular-nums my-1.5">
              {kpiStats.bbDown}
            </strong>
            <span className="text-[11px] text-[#6c8497]">
              DATABASE · RUNNING · TYPE (H)
            </span>
          </div>

          {/* 3. OLT DOWN */}
          <div className="p-4 rounded-lg bg-[#0c1824] border border-[#1c2e3e] flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold tracking-wider text-[#99b0c3]">
                OLT DOWN
              </span>
              <span className="font-mono text-[10px] text-amber-300/90">12H SLA</span>
            </div>
            <strong className="font-mono text-3xl font-bold text-amber-400 tabular-nums my-1.5">
              {kpiStats.oltDown}
            </strong>
            <span className="text-[11px] text-[#6c8497]">
              DATABASE · RUNNING · TYPE (H)
            </span>
          </div>

          {/* 4. LCP DOWN */}
          <div className="p-4 rounded-lg bg-[#0c1824] border border-[#1c2e3e] flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold tracking-wider text-[#99b0c3]">
                LCP DOWN
              </span>
              <span className="font-mono text-[10px] text-sky-300/90">24H SLA</span>
            </div>
            <strong className="font-mono text-3xl font-bold text-sky-400 tabular-nums my-1.5">
              {kpiStats.lcpDown}
            </strong>
            <span className="text-[11px] text-[#6c8497]">
              DATABASE · RUNNING · TYPE (H)
            </span>
          </div>

          {/* 5. NAP DOWN */}
          <div className="p-4 rounded-lg bg-[#0c1824] border border-[#1c2e3e] flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold tracking-wider text-[#99b0c3]">
                NAP DOWN
              </span>
              <span className="font-mono text-[10px] text-emerald-300/90">24H SLA</span>
            </div>
            <strong className="font-mono text-3xl font-bold text-emerald-400 tabular-nums my-1.5">
              {kpiStats.napDown}
            </strong>
            <span className="text-[11px] text-[#6c8497]">
              DATABASE · RUNNING · TYPE (H)
            </span>
          </div>

          {/* 6. COMPLETED TICKETS & OVERALL SLA */}
          <div className="p-4 rounded-lg bg-[#0c1824] border border-[#1c2e3e] flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold tracking-wider text-[#99b0c3]">
                COMPLETED
              </span>
              <span className="font-mono text-[10px] text-cyan-300">
                {kpiStats.overallSlaPct.toFixed(1)}% SLA
              </span>
            </div>
            <strong className="font-mono text-3xl font-bold text-cyan-300 tabular-nums my-1.5">
              {kpiStats.completedCount.toLocaleString()}
            </strong>
            <span className="text-[11px] text-[#6c8497]">
              RESTORED · DATABASE RECORDS
            </span>
          </div>
        </section>

        {/* SECTION ROUTING / UNIFIED COMMAND OVERVIEW */}
        {activeSection === 'OVERVIEW' && (
          <div className="space-y-6">
            {/* 1. Network Fault Summary Report (BB, OLT, LCP, NAP - Photo 2) */}
            <FaultSummaryReport
              faultSummary={faultSummary}
              onSelectTicket={setSelectedTicket}
            />

            {/* 2. Province x Month Running & Completed Matrix + 13-Column Table (Req 1) */}
            <ProvinceMonthlyMatrix
              records={records}
              selectedYear={selectedYear}
              onSelectTicket={setSelectedTicket}
            />

            {/* 3. SLA Compliance by Ticket Type (BB 8h, OLT 12h, LCP 24h, NAP 24h - Req 3 & 4) */}
            <SlaAnalyticsPanel
              records={records}
              selectedYear={selectedYear}
              onSelectTicket={setSelectedTicket}
            />

            {/* 4. RFO Distribution, Hotspots & Column A-X Guide (Req 2) */}
            <RfoHotspotsPanel
              records={records}
              columnCounts={columnCounts}
              selectedYear={selectedYear}
            />
          </div>
        )}

        {activeSection === 'FAULT_SUMMARY' && (
          <FaultSummaryReport
            faultSummary={faultSummary}
            onSelectTicket={setSelectedTicket}
          />
        )}

        {activeSection === 'PROVINCE_MATRIX' && (
          <ProvinceMonthlyMatrix
            records={records}
            selectedYear={selectedYear}
            onSelectTicket={setSelectedTicket}
          />
        )}

        {activeSection === 'SLA_AND_RFO' && (
          <div className="space-y-6">
            <SlaAnalyticsPanel
              records={records}
              selectedYear={selectedYear}
              onSelectTicket={setSelectedTicket}
            />
            <RfoHotspotsPanel
              records={records}
              columnCounts={columnCounts}
              selectedYear={selectedYear}
            />
          </div>
        )}
      </main>

      {/* QUIET FOOTER */}
      <footer className="border-t border-[#162634] bg-[#071018] px-6 py-4 text-xs text-[#6c8497]">
        <div className="max-w-[1600px] mx-auto flex flex-col sm:flex-row items-center justify-between gap-2">
          <span>
            Bicol Network Monitoring · Regional Outage Database & Fault Summary Console
          </span>
          <span className="font-mono tabular-nums">
            SLA Thresholds: BB ≤ 8h · OLT ≤ 12h · LCP ≤ 24h · NAP ≤ 24h
          </span>
        </div>
      </footer>

      {/* TICKET INSPECTOR MODAL (Columns A through X) */}
      <TicketInspectorModal
        record={selectedTicket}
        onClose={() => setSelectedTicket(null)}
      />
    </div>
  );
}
