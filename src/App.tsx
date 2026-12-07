/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  RefreshCw,
  Upload,
  Calendar,
  Search,
  RotateCcw,
} from 'lucide-react';
import { ColumnCountItem, DateFilterBasis, OutageRecord } from './types/outage';
import {
  MONTHS_ORDERED,
  buildFaultSummaryReport,
  exportObjectsToCsv,
  getRecordTimeframe,
  parseOutageDatabaseCsv,
} from './utils/outageParser';
import { FaultSummaryReport } from './components/FaultSummaryReport';
import { ProvinceMonthlyMatrix } from './components/ProvinceMonthlyMatrix';
import { SlaAnalyticsPanel } from './components/SlaAnalyticsPanel';
import { RfoHotspotsPanel } from './components/RfoHotspotsPanel';
import { TicketInspectorModal } from './components/TicketInspectorModal';

type ActiveSection = 'OVERVIEW' | 'FAULT_SUMMARY' | 'PROVINCE_MATRIX' | 'SLA_AND_RFO';
type DataSourceMode = 'LIVE_SHEET' | 'SNAPSHOT_LATEST' | 'SNAPSHOT_DEC01' | 'CUSTOM_CSV';

export default function App() {
  const [activeSection, setActiveSection] = useState<ActiveSection>('OVERVIEW');
  const [dataSource, setDataSource] = useState<DataSourceMode>('LIVE_SHEET');
  const [autoSyncEnabled, setAutoSyncEnabled] = useState<boolean>(true);
  const [syncCountdown, setSyncCountdown] = useState<number>(30);

  // Global Synchronized Date & Month Filter State
  const [dateBasis, setDateBasis] = useState<DateFilterBasis>('effective');
  const [selectedYear, setSelectedYear] = useState<string>('ALL');
  const [selectedMonth, setSelectedMonth] = useState<string>('ALL');
  const [selectedDate, setSelectedDate] = useState<string>('ALL');
  const [faultScopeMode, setFaultScopeMode] = useState<'running_only' | 'all_in_period'>(
    'running_only'
  );

  const [records, setRecords] = useState<OutageRecord[]>([]);
  const [columnCounts, setColumnCounts] = useState<ColumnCountItem[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [syncState, setSyncState] = useState<'live' | 'syncing' | 'snapshot' | 'error'>(
    'syncing'
  );
  const [syncMessage, setSyncMessage] = useState<string>('');
  const [lastSyncedAt, setLastSyncedAt] = useState<string>('Connecting to spreadsheet...');
  const [selectedTicket, setSelectedTicket] = useState<OutageRecord | null>(null);
  const [quickTicketQuery, setQuickTicketQuery] = useState<string>('');

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const isFetchingRef = useRef<boolean>(false);

  // Load local attached snapshot file
  const loadLocalSnapshot = useCallback(
    async (
      filePath: string,
      mode: DataSourceMode,
      label: string
    ): Promise<boolean> => {
      try {
        const res = await fetch(filePath);
        if (!res.ok) return false;
        const csvText = await res.text();
        const parsed = parseOutageDatabaseCsv(csvText);
        if (parsed.records.length > 0) {
          setRecords(parsed.records);
          setColumnCounts(parsed.columnCounts);
          setDataSource(mode);
          setLastSyncedAt(label);
          return true;
        }
        return false;
      } catch {
        return false;
      }
    },
    []
  );

  // Sync live data from Google Sheet via /api/sheets proxy
  const syncLiveGoogleSheet = useCallback(
    async (forceRefresh = false) => {
      if (isFetchingRef.current) return;
      isFetchingRef.current = true;
      setSyncState('syncing');

      try {
        const url = forceRefresh
          ? '/api/sheets?tab=DATABASE&force=1'
          : '/api/sheets?tab=DATABASE';
        const res = await fetch(url, {
          headers: { accept: 'application/json' },
          cache: 'no-store',
        });

        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }

        const data = await res.json();
        const sheet = data?.sheets?.DATABASE;
        if (!sheet || !Array.isArray(sheet.rows) || sheet.rows.length === 0) {
          throw new Error('Empty DATABASE response');
        }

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
        setDataSource('LIVE_SHEET');
        setSyncState('live');
        setSyncCountdown(30);
        const ts = data.syncedAt ? new Date(data.syncedAt) : new Date();
        setLastSyncedAt(
          `${ts.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })} · Live Google Sheet`
        );
        if (data.warning) {
          setSyncMessage(`Using cached sheet snapshot: ${data.warning}`);
        } else {
          setSyncMessage('');
        }
      } catch {
        // Fallback seamlessly to latest attached spreadsheet snapshot
        setSyncState('snapshot');
        setRecords((prev) => {
          if (prev.length === 0) {
            loadLocalSnapshot(
              '/assets/aistudio/REGIONAL_OUTAGE_DATABASE_-_BICOL_7948e017',
              'SNAPSHOT_LATEST',
              'Latest Attached Bicol Spreadsheet Snapshot'
            );
          }
          return prev;
        });
      } finally {
        setIsLoading(false);
        isFetchingRef.current = false;
      }
    },
    [loadLocalSnapshot]
  );

  // Initial boot: immediately load latest attached CSV for instant render, then trigger live Google Sheet sync
  useEffect(() => {
    let mounted = true;
    (async () => {
      await loadLocalSnapshot(
        '/assets/aistudio/REGIONAL_OUTAGE_DATABASE_-_BICOL_7948e017',
        'LIVE_SHEET',
        'Attached Bicol Database (Syncing live...)'
      );
      if (mounted) {
        setIsLoading(false);
        syncLiveGoogleSheet(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [loadLocalSnapshot, syncLiveGoogleSheet]);

  // 30-second real-time auto-sync loop & countdown ticker
  useEffect(() => {
    if (!autoSyncEnabled || dataSource !== 'LIVE_SHEET') return;

    const ticker = setInterval(() => {
      setSyncCountdown((prev) => {
        if (prev <= 1) {
          syncLiveGoogleSheet(true);
          return 30;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(ticker);
  }, [autoSyncEnabled, dataSource, syncLiveGoogleSheet]);

  const handleCustomCsvUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsLoading(true);
    setAutoSyncEnabled(false);
    setSyncMessage('');
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result || '');
      const parsed = parseOutageDatabaseCsv(text);
      setRecords(parsed.records);
      setColumnCounts(parsed.columnCounts);
      setDataSource('CUSTOM_CSV');
      setSyncState('snapshot');
      setLastSyncedAt(`${file.name} (Imported ${new Date().toLocaleTimeString()})`);
      setIsLoading(false);
    };
    reader.onerror = () => {
      setSyncMessage('Could not read uploaded CSV file.');
      setIsLoading(false);
    };
    reader.readAsText(file);
  };

  // Compute available Months and Dates with counts based on current DateFilterBasis
  const filterOptions = useMemo(() => {
    const monthCounts = new Map<string, { total: number; running: number }>();
    const dateMap = new Map<
      string,
      {
        dateKey: string;
        dateLabel: string;
        month: string;
        year: string;
        total: number;
        running: number;
      }
    >();

    for (const m of MONTHS_ORDERED) {
      monthCounts.set(m, { total: 0, running: 0 });
    }

    for (const r of records) {
      if (r.status !== 'RUNNING' && r.status !== 'COMPLETED') continue;
      const tf = getRecordTimeframe(r, dateBasis);

      // Month counts respect selectedYear
      if (selectedYear === 'ALL' || tf.year === selectedYear) {
        if (tf.month && monthCounts.has(tf.month)) {
          const mc = monthCounts.get(tf.month)!;
          mc.total++;
          if (r.status === 'RUNNING') mc.running++;
        }
      }

      // Date options respect selectedYear and selectedMonth
      if (selectedYear !== 'ALL' && tf.year !== selectedYear) continue;
      if (selectedMonth !== 'ALL' && tf.month !== selectedMonth) continue;

      if (tf.dateKey && tf.dateLabel) {
        const existing = dateMap.get(tf.dateKey) || {
          dateKey: tf.dateKey,
          dateLabel: tf.dateLabel,
          month: tf.month,
          year: tf.year,
          total: 0,
          running: 0,
        };
        existing.total++;
        if (r.status === 'RUNNING') existing.running++;
        dateMap.set(tf.dateKey, existing);
      }
    }

    const availableDates = Array.from(dateMap.values()).sort((a, b) =>
      b.dateKey.localeCompare(a.dateKey)
    );

    return {
      monthCounts,
      availableDates,
    };
  }, [records, dateBasis, selectedYear, selectedMonth]);

  // Synchronized Handlers for Year, Month, and Date Dropdowns
  const handleYearChange = (newYear: string) => {
    setSelectedYear(newYear);
    if (newYear !== 'ALL' && selectedDate !== 'ALL') {
      if (!selectedDate.startsWith(newYear)) {
        setSelectedDate('ALL');
      }
    }
  };

  const handleMonthChange = (newMonth: string) => {
    setSelectedMonth(newMonth);
    if (newMonth !== 'ALL' && selectedDate !== 'ALL') {
      // Check if current selectedDate belongs to newMonth
      const dateNumMonth = parseInt(selectedDate.split('-')[1] || '0', 10);
      const expectedMonthName = MONTHS_ORDERED[dateNumMonth - 1];
      if (expectedMonthName !== newMonth) {
        setSelectedDate('ALL');
      }
    }
  };

  const handleDateChange = (newDateKey: string) => {
    setSelectedDate(newDateKey);
    if (newDateKey !== 'ALL') {
      // Automatically synchronize Month and Year dropdowns to match the selected Date
      const parts = newDateKey.split('-');
      if (parts.length === 3) {
        const yr = parts[0];
        const moIdx = parseInt(parts[1], 10) - 1;
        if (yr === '2025' || yr === '2026') {
          setSelectedYear(yr);
        }
        if (moIdx >= 0 && moIdx < 12) {
          setSelectedMonth(MONTHS_ORDERED[moIdx]);
        }
      }
    }
  };

  const handleResetTimeframe = () => {
    setSelectedYear('ALL');
    setSelectedMonth('ALL');
    setSelectedDate('ALL');
    setFaultScopeMode('running_only');
  };

  // Global Time-Filtered Record Set (Drives KPIs, Fault Summary, SLA, RFO, and 13-Col Table)
  const timeFilteredRecords = useMemo(() => {
    return records.filter((r) => {
      if (selectedYear === 'ALL' && selectedMonth === 'ALL' && selectedDate === 'ALL') {
        return true;
      }
      const tf = getRecordTimeframe(r, dateBasis);
      if (selectedYear !== 'ALL' && tf.year !== selectedYear) return false;
      if (selectedMonth !== 'ALL' && tf.month !== selectedMonth) return false;
      if (selectedDate !== 'ALL' && tf.dateKey !== selectedDate) return false;
      return true;
    });
  }, [records, dateBasis, selectedYear, selectedMonth, selectedDate]);

  // Automatically adjust faultScopeMode when selecting a historical date/month with 0 Running tickets
  useEffect(() => {
    if (selectedDate === 'ALL' && selectedMonth === 'ALL') {
      setFaultScopeMode('running_only');
      return;
    }
    const runningInPeriod = timeFilteredRecords.filter((r) => r.status === 'RUNNING').length;
    const completedInPeriod = timeFilteredRecords.filter((r) => r.status === 'COMPLETED').length;
    if (runningInPeriod === 0 && completedInPeriod > 0) {
      setFaultScopeMode('all_in_period');
    } else {
      setFaultScopeMode('running_only');
    }
  }, [selectedDate, selectedMonth, timeFilteredRecords]);

  // Human-readable active timeframe description
  const activeTimeframeText = useMemo(() => {
    if (selectedDate !== 'ALL') {
      const found = filterOptions.availableDates.find((d) => d.dateKey === selectedDate);
      return found ? `${found.dateLabel} (${found.month} ${found.year})` : selectedDate;
    }
    if (selectedMonth !== 'ALL' && selectedYear !== 'ALL') {
      return `${selectedMonth} ${selectedYear}`;
    }
    if (selectedMonth !== 'ALL') {
      return `${selectedMonth} (All Years)`;
    }
    if (selectedYear !== 'ALL') {
      return `Year ${selectedYear} (All Months)`;
    }
    return 'All Dates & Months (2025–2026)';
  }, [selectedYear, selectedMonth, selectedDate, filterOptions.availableDates]);

  // Top-level KPI counts synchronized with timeFilteredRecords
  const kpiStats = useMemo(() => {
    const running = timeFilteredRecords.filter((r) => r.status === 'RUNNING');
    const completed = timeFilteredRecords.filter((r) => r.status === 'COMPLETED');

    // When faultScopeMode is 'all_in_period' (e.g. viewing a past completed date), also compute total period counts by type
    const activePool =
      faultScopeMode === 'running_only'
        ? running
        : timeFilteredRecords.filter(
            (r) => r.status === 'RUNNING' || r.status === 'COMPLETED'
          );

    const bbDown = activePool.filter((r) => r.type === 'BB').length;
    const oltDown = activePool.filter((r) => r.type === 'OLT').length;
    const lcpDown = activePool.filter((r) => r.type === 'LCP').length;
    const napDown = activePool.filter((r) => r.type === 'NAP').length;

    const evaluated = timeFilteredRecords.filter(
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
    };
  }, [timeFilteredRecords, faultScopeMode]);

  const faultSummary = useMemo(() => {
    return buildFaultSummaryReport(
      timeFilteredRecords,
      lastSyncedAt,
      faultScopeMode
    );
  }, [timeFilteredRecords, lastSyncedAt, faultScopeMode]);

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

  const handleExportFilteredDatabase = () => {
    const rows = timeFilteredRecords.map((r) => ({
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
      'Col Y - DATE REFERENCE': r.dateReference,
      'TYPE SLA TARGET': `${r.slaTargetHours} HOURS`,
      'TYPE SLA EVALUATION':
        r.slaCompliance === 'WITHIN_SLA'
          ? 'WITHIN SLA'
          : r.slaCompliance === 'BREACHED_SLA'
          ? 'BREACHED SLA'
          : 'UNSPECIFIED',
    }));
    exportObjectsToCsv(rows, 'bicol-network-monitoring-filtered-database.csv');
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
            onClick={handleExportFilteredDatabase}
            className="flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-cyan-600 hover:bg-cyan-500 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Export Filtered CSV
          </button>
        </div>
      </header>

      {/* SYNCHRONIZED REAL-TIME SYNC & GLOBAL MONTH / DATE FILTER BAR */}
      <div className="border-b border-[#162634] bg-[#0b1722] px-6 py-3 sticky top-0 z-30">
        <div className="max-w-[1600px] mx-auto space-y-2.5">
          {/* Row 1: Global Synchronized DateBasis + Year + Month + Date Dropdowns */}
          <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-cyan-300 mr-1">
                <Calendar className="w-3.5 h-3.5" />
                <span>Global Sync Filter:</span>
              </div>

              {/* 1. Date Basis Dropdown */}
              <select
                aria-label="Date column basis"
                value={dateBasis}
                onChange={(e) => setDateBasis(e.target.value as DateFilterBasis)}
                className="bg-[#071018] border border-[#1f3447] text-xs font-medium text-[#d5e2ec] rounded-md px-2.5 py-1.5 focus:outline-none focus:border-cyan-500"
              >
                <option value="effective">
                  Basis: Effective Date (Running Downtime + Completed Date Ref)
                </option>
                <option value="downtime">
                  Basis: Downtime Start Date (Col L · Col Z · Col AE)
                </option>
                <option value="completed">
                  Basis: Date Restored / Date Reference (Col N · Col V · Col Y)
                </option>
              </select>

              {/* 2. Year Dropdown */}
              <select
                aria-label="Global Year Filter"
                value={selectedYear}
                onChange={(e) => handleYearChange(e.target.value)}
                className="bg-[#071018] border border-[#1f3447] text-xs font-mono font-semibold text-white rounded-md px-3 py-1.5 focus:outline-none focus:border-cyan-500"
              >
                <option value="ALL">All Years (2025–2026)</option>
                <option value="2026">Year: 2026</option>
                <option value="2025">Year: 2025</option>
              </select>

              {/* 3. Month Dropdown (Synchronized with Date & Matrix) */}
              <select
                aria-label="Global Month Filter"
                value={selectedMonth}
                onChange={(e) => handleMonthChange(e.target.value)}
                className="bg-[#071018] border border-cyan-500/40 text-xs font-medium text-cyan-300 rounded-md px-3 py-1.5 focus:outline-none focus:border-cyan-400"
              >
                <option value="ALL">All Months (Jan–Dec)</option>
                {MONTHS_ORDERED.map((m) => {
                  const counts = filterOptions.monthCounts.get(m) || {
                    total: 0,
                    running: 0,
                  };
                  return (
                    <option key={m} value={m}>
                      {m} ({counts.total.toLocaleString()} tickets
                      {counts.running > 0 ? ` · ${counts.running} running` : ''})
                    </option>
                  );
                })}
              </select>

              {/* 4. Date Dropdown (Synchronized with Month & Year) */}
              <select
                aria-label="Global Date Filter"
                value={selectedDate}
                onChange={(e) => handleDateChange(e.target.value)}
                className="bg-[#071018] border border-cyan-500/40 text-xs font-mono font-medium text-cyan-300 rounded-md px-3 py-1.5 focus:outline-none focus:border-cyan-400"
              >
                <option value="ALL">
                  All Dates in {selectedMonth === 'ALL' ? 'Selected Period' : selectedMonth} (
                  {filterOptions.availableDates.length} days)
                </option>
                {filterOptions.availableDates.map((d) => (
                  <option key={d.dateKey} value={d.dateKey}>
                    {d.dateLabel} ({d.total} tickets
                    {d.running > 0 ? ` · ${d.running} RUN` : ''})
                  </option>
                ))}
              </select>

              {(selectedYear !== 'ALL' ||
                selectedMonth !== 'ALL' ||
                selectedDate !== 'ALL') && (
                <button
                  type="button"
                  onClick={handleResetTimeframe}
                  className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-[#172c3f] hover:bg-[#1f3b54] text-cyan-300 border border-cyan-500/30 rounded-md transition-colors whitespace-nowrap shrink-0"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reset Date/Month
                </button>
              )}
            </div>

            {/* Real-Time Google Sheet Sync Controls & Quick Ticket Search */}
            <div className="flex flex-wrap items-center gap-2">
              {/* Quick Ticket Inspector Lookup */}
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#6c8497] absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={quickTicketQuery}
                  onChange={(e) => setQuickTicketQuery(e.target.value)}
                  placeholder="Inspect ticket ID or node..."
                  className="bg-[#071018] border border-[#1d3142] rounded-md pl-8 pr-3 py-1.5 text-xs text-white placeholder-[#6c8497] w-48 focus:outline-none focus:border-cyan-500"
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

              {/* Auto-Sync 30s Toggle */}
              <button
                type="button"
                onClick={() => {
                  const next = !autoSyncEnabled;
                  setAutoSyncEnabled(next);
                  if (next) {
                    setDataSource('LIVE_SHEET');
                    syncLiveGoogleSheet(true);
                  }
                }}
                className={`px-2.5 py-1.5 text-xs font-mono font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                  autoSyncEnabled && dataSource === 'LIVE_SHEET'
                    ? 'bg-emerald-950/60 text-emerald-300 border-emerald-500/40'
                    : 'bg-[#0e1c29] text-[#8da2b5] border-[#1c2e3e] hover:text-white'
                }`}
              >
                AUTO-SYNC 30s: {autoSyncEnabled && dataSource === 'LIVE_SHEET' ? `ON (${syncCountdown}s)` : 'OFF'}
              </button>

              {/* Manual Sync Now Button */}
              <button
                type="button"
                onClick={() => {
                  setDataSource('LIVE_SHEET');
                  syncLiveGoogleSheet(true);
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#122536] hover:bg-[#1a334a] text-cyan-300 border border-cyan-500/30 rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${
                    syncState === 'syncing' || isLoading ? 'animate-spin' : ''
                  }`}
                />
                Sync Now
              </button>

              {/* Dataset Preset Switcher (Live Sheet vs Dec 1 Photo Snapshot) */}
              <select
                aria-label="Dataset source selector"
                value={dataSource}
                onChange={(e) => {
                  const mode = e.target.value as DataSourceMode;
                  if (mode === 'LIVE_SHEET') {
                    setAutoSyncEnabled(true);
                    syncLiveGoogleSheet(true);
                  } else if (mode === 'SNAPSHOT_LATEST') {
                    setAutoSyncEnabled(false);
                    loadLocalSnapshot(
                      '/assets/aistudio/REGIONAL_OUTAGE_DATABASE_-_BICOL_7948e017',
                      'SNAPSHOT_LATEST',
                      '07-Dec-2026 Attached Spreadsheet Snapshot'
                    );
                  } else if (mode === 'SNAPSHOT_DEC01') {
                    setAutoSyncEnabled(false);
                    loadLocalSnapshot(
                      '/assets/aistudio/REGIONAL_OUTAGE_DATABASE_-_BICOL_5665a2a9',
                      'SNAPSHOT_DEC01',
                      '01-Dec-2026 12:01 PM Snapshot (30 Running)'
                    );
                  }
                }}
                className="bg-[#071018] border border-[#1f3447] text-xs font-medium text-[#a7bdcf] rounded-md px-2.5 py-1.5 focus:outline-none focus:border-cyan-500"
              >
                <option value="LIVE_SHEET">Source: Live Google Sheet Sync</option>
                <option value="SNAPSHOT_LATEST">Source: Attached Spreadsheet (07-Dec-2026)</option>
                <option value="SNAPSHOT_DEC01">Source: 01-Dec-2026 Report Snapshot (30 Running)</option>
                {dataSource === 'CUSTOM_CSV' && (
                  <option value="CUSTOM_CSV">Source: Custom Imported CSV</option>
                )}
              </select>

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
                className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium bg-[#0e1c29] hover:bg-[#15283a] text-[#a7bdcf] hover:text-white border border-[#1c2e3e] rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                <Upload className="w-3.5 h-3.5" />
                Import CSV
              </button>
            </div>
          </div>

          {/* Row 2: Active Filter Status Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-[#132230] text-xs text-[#8da2b5]">
            <div className="flex flex-wrap items-center gap-2">
              <span>Active Window:</span>
              <strong className="text-white font-semibold">{activeTimeframeText}</strong>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums text-cyan-300">
                {kpiStats.totalActiveAndCompleted.toLocaleString()} Matching Tickets (
                {kpiStats.runningCount} Running · {kpiStats.completedCount.toLocaleString()} Completed)
              </span>
            </div>
            <div className="font-mono text-[11px] tabular-nums text-[#9fb4c7]">
              Last Sync: {lastSyncedAt}
            </div>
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

        {/* TOP KPI STRIP (Synchronized with Global Year, Month, and Date selection) */}
        <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3.5">
          {/* 1. RUNNING TICKETS */}
          <div className="p-4 rounded-lg bg-[#0c1824] border border-cyan-500/40 flex flex-col justify-between">
            <span className="text-[11px] font-semibold tracking-wider text-[#99b0c3]">
              RUNNING TICKETS
            </span>
            <strong className="font-mono text-3xl font-bold text-white tabular-nums my-1.5">
              {kpiStats.runningCount}
            </strong>
            <span className="text-[11px] text-[#6c8497] truncate" title={activeTimeframeText}>
              {selectedDate !== 'ALL' || selectedMonth !== 'ALL'
                ? activeTimeframeText
                : 'DATABASE · ACTIVE RECORDS'}
            </span>
          </div>

          {/* 2. BB DOWN / FAULTS */}
          <div className="p-4 rounded-lg bg-[#0c1824] border border-[#1c2e3e] flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold tracking-wider text-[#99b0c3]">
                {faultScopeMode === 'running_only' ? 'BB DOWN' : 'BB OUTAGES'}
              </span>
              <span className="font-mono text-[10px] text-rose-300/90">8H SLA</span>
            </div>
            <strong className="font-mono text-3xl font-bold text-rose-400 tabular-nums my-1.5">
              {kpiStats.bbDown}
            </strong>
            <span className="text-[11px] text-[#6c8497]">
              {faultScopeMode === 'running_only'
                ? 'DATABASE · RUNNING · TYPE (H)'
                : 'SELECTED PERIOD · TYPE (H)'}
            </span>
          </div>

          {/* 3. OLT DOWN / FAULTS */}
          <div className="p-4 rounded-lg bg-[#0c1824] border border-[#1c2e3e] flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold tracking-wider text-[#99b0c3]">
                {faultScopeMode === 'running_only' ? 'OLT DOWN' : 'OLT OUTAGES'}
              </span>
              <span className="font-mono text-[10px] text-amber-300/90">12H SLA</span>
            </div>
            <strong className="font-mono text-3xl font-bold text-amber-400 tabular-nums my-1.5">
              {kpiStats.oltDown}
            </strong>
            <span className="text-[11px] text-[#6c8497]">
              {faultScopeMode === 'running_only'
                ? 'DATABASE · RUNNING · TYPE (H)'
                : 'SELECTED PERIOD · TYPE (H)'}
            </span>
          </div>

          {/* 4. LCP DOWN / FAULTS */}
          <div className="p-4 rounded-lg bg-[#0c1824] border border-[#1c2e3e] flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold tracking-wider text-[#99b0c3]">
                {faultScopeMode === 'running_only' ? 'LCP DOWN' : 'LCP OUTAGES'}
              </span>
              <span className="font-mono text-[10px] text-sky-300/90">24H SLA</span>
            </div>
            <strong className="font-mono text-3xl font-bold text-sky-400 tabular-nums my-1.5">
              {kpiStats.lcpDown}
            </strong>
            <span className="text-[11px] text-[#6c8497]">
              {faultScopeMode === 'running_only'
                ? 'DATABASE · RUNNING · TYPE (H)'
                : 'SELECTED PERIOD · TYPE (H)'}
            </span>
          </div>

          {/* 5. NAP DOWN / FAULTS */}
          <div className="p-4 rounded-lg bg-[#0c1824] border border-[#1c2e3e] flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold tracking-wider text-[#99b0c3]">
                {faultScopeMode === 'running_only' ? 'NAP DOWN' : 'NAP OUTAGES'}
              </span>
              <span className="font-mono text-[10px] text-emerald-300/90">24H SLA</span>
            </div>
            <strong className="font-mono text-3xl font-bold text-emerald-400 tabular-nums my-1.5">
              {kpiStats.napDown}
            </strong>
            <span className="text-[11px] text-[#6c8497]">
              {faultScopeMode === 'running_only'
                ? 'DATABASE · RUNNING · TYPE (H)'
                : 'SELECTED PERIOD · TYPE (H)'}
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
              RESTORED IN SELECTED WINDOW
            </span>
          </div>
        </section>

        {/* SECTION ROUTING / UNIFIED COMMAND OVERVIEW */}
        {activeSection === 'OVERVIEW' && (
          <div className="space-y-6">
            {/* 1. Network Fault Summary Report (BB, OLT, LCP, NAP - Photo 2) */}
            <FaultSummaryReport
              faultSummary={faultSummary}
              scopeMode={faultScopeMode}
              onScopeModeChange={setFaultScopeMode}
              activeTimeframeText={activeTimeframeText}
              onSelectTicket={setSelectedTicket}
            />

            {/* 2. Province x Month Running & Completed Matrix + 13-Column Table (Req 1) */}
            <ProvinceMonthlyMatrix
              allRecords={records}
              timeFilteredRecords={timeFilteredRecords}
              dateBasis={dateBasis}
              selectedYear={selectedYear}
              selectedMonth={selectedMonth}
              selectedDate={selectedDate}
              onSelectMonthGlobal={handleMonthChange}
              onSelectTicket={setSelectedTicket}
            />

            {/* 3. SLA Compliance by Ticket Type (BB 8h, OLT 12h, LCP 24h, NAP 24h - Req 3 & 4) */}
            <SlaAnalyticsPanel
              records={timeFilteredRecords}
              activeTimeframeText={activeTimeframeText}
              onSelectTicket={setSelectedTicket}
            />

            {/* 4. RFO Distribution, Hotspots & Column A-X Guide (Req 2) */}
            <RfoHotspotsPanel
              records={timeFilteredRecords}
              columnCounts={columnCounts}
              activeTimeframeText={activeTimeframeText}
            />
          </div>
        )}

        {activeSection === 'FAULT_SUMMARY' && (
          <FaultSummaryReport
            faultSummary={faultSummary}
            scopeMode={faultScopeMode}
            onScopeModeChange={setFaultScopeMode}
            activeTimeframeText={activeTimeframeText}
            onSelectTicket={setSelectedTicket}
          />
        )}

        {activeSection === 'PROVINCE_MATRIX' && (
          <ProvinceMonthlyMatrix
            allRecords={records}
            timeFilteredRecords={timeFilteredRecords}
            dateBasis={dateBasis}
            selectedYear={selectedYear}
            selectedMonth={selectedMonth}
            selectedDate={selectedDate}
            onSelectMonthGlobal={handleMonthChange}
            onSelectTicket={setSelectedTicket}
          />
        )}

        {activeSection === 'SLA_AND_RFO' && (
          <div className="space-y-6">
            <SlaAnalyticsPanel
              records={timeFilteredRecords}
              activeTimeframeText={activeTimeframeText}
              onSelectTicket={setSelectedTicket}
            />
            <RfoHotspotsPanel
              records={timeFilteredRecords}
              columnCounts={columnCounts}
              activeTimeframeText={activeTimeframeText}
            />
          </div>
        )}
      </main>

      {/* QUIET FOOTER */}
      <footer className="border-t border-[#162634] bg-[#071018] px-6 py-4 text-xs text-[#6c8497]">
        <div className="max-w-[1600px] mx-auto flex flex-col sm:flex-row items-center justify-between gap-2">
          <span>
            Bicol Network Monitoring · Real-Time Google Sheets Sync (30s Interval)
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
