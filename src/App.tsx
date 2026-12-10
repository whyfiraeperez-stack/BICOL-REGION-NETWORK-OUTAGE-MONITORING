/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  RefreshCw,
  Upload,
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
  parseOutageDatabaseJsonRows,
} from './utils/outageParser';
import { FaultSummaryReport } from './components/FaultSummaryReport';
import { ProvinceMonthlyMatrix } from './components/ProvinceMonthlyMatrix';
import { SlaAnalyticsPanel } from './components/SlaAnalyticsPanel';
import { RfoHotspotsPanel } from './components/RfoHotspotsPanel';
import { TicketInspectorModal } from './components/TicketInspectorModal';

type ActiveSection = 'OVERVIEW' | 'FAULT_SUMMARY' | 'PROVINCE_MATRIX' | 'SLA_AND_RFO';
type DataSourceMode = 'LIVE_SHEET' | 'CUSTOM_CSV';

const FAST_SYNC_INTERVAL_SEC = 5;

export default function App() {
  const [activeSection, setActiveSection] = useState<ActiveSection>('OVERVIEW');
  const [dataSource, setDataSource] = useState<DataSourceMode>('LIVE_SHEET');
  const [autoSyncEnabled, setAutoSyncEnabled] = useState<boolean>(true);
  const [syncCountdown, setSyncCountdown] = useState<number>(FAST_SYNC_INTERVAL_SEC);

  // Synchronized Date-by-Month Filter State
  const [dateBasis] = useState<DateFilterBasis>('effective');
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
  const [lastSyncedAt, setLastSyncedAt] = useState<string>('Syncing with Google Sheet...');
  const [selectedTicket, setSelectedTicket] = useState<OutageRecord | null>(null);
  const [quickTicketQuery, setQuickTicketQuery] = useState<string>('');

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const isFetchingRef = useRef<boolean>(false);
  const hasLiveSyncedRef = useRef<boolean>(false);

  // Load latest live JSON cache or attached snapshot only if initial live fetch fails
  const loadFallbackSnapshotIfEmpty = useCallback(async () => {
    if (hasLiveSyncedRef.current) return;
    try {
      // 1. First try the persisted live Google Sheet JSON cache bundled in public/dist assets
      const cacheRes = await fetch(`/assets/aistudio/bicol_live_sheet_cache.json?_t=${Date.now()}`, {
        cache: 'no-store',
      });
      if (cacheRes.ok && !hasLiveSyncedRef.current) {
        const cacheData = await cacheRes.json();
        const sheet = cacheData?.sheets?.DATABASE;
        if (sheet && Array.isArray(sheet.rows) && sheet.rows.length > 0 && !hasLiveSyncedRef.current) {
          const parsed = parseOutageDatabaseJsonRows(sheet.rows, sheet.headers);
          if (parsed.records.length > 0 && !hasLiveSyncedRef.current) {
            hasLiveSyncedRef.current = true;
            setRecords(parsed.records);
            setColumnCounts(parsed.columnCounts);
            setDataSource('LIVE_SHEET');
            setSyncState('live');
            const ts = cacheData.syncedAt ? new Date(cacheData.syncedAt) : new Date();
            setLastSyncedAt(
              `${ts.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })} · Live Google Sheet`
            );
            return;
          }
        }
      }
    } catch {
      // Fall through to attached CSV snapshot
    }

    try {
      const res = await fetch('/assets/aistudio/REGIONAL_OUTAGE_DATABASE_-_BICOL_eda3cc67');
      if (!res.ok || hasLiveSyncedRef.current) return;
      const csvText = await res.text();
      if (hasLiveSyncedRef.current) return;
      const parsed = parseOutageDatabaseCsv(csvText);
      if (parsed.records.length > 0 && !hasLiveSyncedRef.current) {
        setRecords((prev) => (prev.length === 0 ? parsed.records : prev));
        setColumnCounts((prev) => (prev.length === 0 ? parsed.columnCounts : prev));
        setLastSyncedAt('Latest Bicol Spreadsheet Snapshot');
      }
    } catch {
      // Ignore fallback error; next 5s tick will retry live sheet
    }
  }, []);

  // Sync live data from Google Sheet via /api/sheets proxy (with automatic bundled live JSON cache fallback)
  const syncLiveGoogleSheet = useCallback(
    async (forceRefresh = false) => {
      if (isFetchingRef.current) return;
      isFetchingRef.current = true;
      setSyncState('syncing');

      const fetchOnce = async (url: string) => {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 22000);
        try {
          const res = await fetch(url, {
            headers: { accept: 'application/json' },
            cache: 'no-store',
            credentials: 'include',
            signal: controller.signal,
          });

          if (!res.ok) {
            throw new Error(`HTTP ${res.status}`);
          }

          const contentType = (res.headers.get('content-type') || '').toLowerCase();
          if (contentType.includes('text/html')) {
            throw new Error('Static HTML fallback returned instead of JSON');
          }

          const data = await res.json();
          const sheet = data?.sheets?.DATABASE;
          if (!sheet || !Array.isArray(sheet.rows) || sheet.rows.length === 0) {
            throw new Error('Empty DATABASE response');
          }
          return data;
        } finally {
          clearTimeout(timeout);
        }
      };

      try {
        let data;
        const primaryUrl = forceRefresh
          ? `/api/sheets?tab=DATABASE&force=1&_t=${Date.now()}`
          : `/api/sheets?tab=DATABASE&_t=${Date.now()}`;

        try {
          data = await fetchOnce(primaryUrl);
        } catch {
          try {
            data = await fetchOnce(`/api/sheets?tab=DATABASE&_t=${Date.now()}`);
          } catch {
            // If /api/sheets is unavailable (e.g. static deployment), read the continuously synced live JSON cache asset
            data = await fetchOnce(`/assets/aistudio/bicol_live_sheet_cache.json?_t=${Date.now()}`);
          }
        }

        const sheet = data.sheets.DATABASE;
        const parsed = parseOutageDatabaseJsonRows(sheet.rows, sheet.headers);
        hasLiveSyncedRef.current = true;
        setRecords(parsed.records);
        setColumnCounts(parsed.columnCounts);
        setDataSource('LIVE_SHEET');
        setSyncState('live');
        setSyncCountdown(FAST_SYNC_INTERVAL_SEC);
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
        setSyncState(hasLiveSyncedRef.current ? 'live' : 'error');
        setSyncCountdown(2);
        await loadFallbackSnapshotIfEmpty();
      } finally {
        setIsLoading(false);
        isFetchingRef.current = false;
      }
    },
    [loadFallbackSnapshotIfEmpty]
  );

  // Initial boot: Fetch Live Google Sheet immediately
  useEffect(() => {
    syncLiveGoogleSheet(false);
  }, [syncLiveGoogleSheet]);

  // Fast 5-second real-time auto-sync loop & countdown ticker
  useEffect(() => {
    if (!autoSyncEnabled || dataSource !== 'LIVE_SHEET') return;

    const ticker = setInterval(() => {
      if (isFetchingRef.current) return;
      setSyncCountdown((prev) => {
        if (prev <= 1) {
          syncLiveGoogleSheet(true);
          return FAST_SYNC_INTERVAL_SEC;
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

  // Build Dates of Every Month: Col Y (DATE REFERENCE) for date of the month, Col Z (DOWNTIME MONTH) for month totals
  const datesByMonthGroups = useMemo(() => {
    const dateMap = new Map<
      string,
      {
        dateKey: string;
        dateLabel: string;
        month: string;
        year: string;
        monthIdx: number;
        total: number;
        running: number;
      }
    >();

    // Also track authoritative Col Z (DOWNTIME MONTH) totals per Month-Year
    const colZGroupTotals = new Map<string, { total: number; running: number }>();
    let allValidTotal = 0;
    let allValidRunning = 0;

    for (const r of records) {
      if (r.status !== 'RUNNING' && r.status !== 'COMPLETED') continue;
      allValidTotal++;
      if (r.status === 'RUNNING') allValidRunning++;

      const tf = getRecordTimeframe(r, dateBasis);

      // 1. Track Col Z (Month) + Year totals for month-level filtering
      if (tf.month && tf.year) {
        const zKey = `${tf.month} ${tf.year}`;
        const zEntry = colZGroupTotals.get(zKey) || { total: 0, running: 0 };
        zEntry.total++;
        if (r.status === 'RUNNING') zEntry.running++;
        colZGroupTotals.set(zKey, zEntry);
      }

      // 2. Track Col Y (Date of the Month) under its exact calendar month
      if (!tf.dateKey || !tf.dateLabel) continue;
      const parts = tf.dateKey.split('-');
      const yr = parts[0] || tf.year;
      const dateMoIdx = Math.max(0, Math.min(11, parseInt(parts[1] || '1', 10) - 1));
      const moName = MONTHS_ORDERED[dateMoIdx];

      const existing = dateMap.get(tf.dateKey) || {
        dateKey: tf.dateKey,
        dateLabel: tf.dateLabel,
        month: moName,
        year: yr,
        monthIdx: dateMoIdx,
        total: 0,
        running: 0,
      };
      existing.total++;
      if (r.status === 'RUNNING') existing.running++;
      dateMap.set(tf.dateKey, existing);
    }

    const allDatesSorted = Array.from(dateMap.values()).sort((a, b) =>
      b.dateKey.localeCompare(a.dateKey)
    );

    const groupsMap = new Map<
      string,
      {
        groupKey: string;
        month: string;
        year: string;
        sortKey: string;
        total: number;
        running: number;
        dates: typeof allDatesSorted;
      }
    >();

    for (const d of allDatesSorted) {
      const mm = String(d.monthIdx + 1).padStart(2, '0');
      const groupKey = `${d.month} ${d.year}`;
      const sortKey = `${d.year}-${mm}`;
      const zStats = colZGroupTotals.get(groupKey);
      const g = groupsMap.get(groupKey) || {
        groupKey,
        month: d.month,
        year: d.year,
        sortKey,
        total: zStats ? zStats.total : 0,
        running: zStats ? zStats.running : 0,
        dates: [],
      };
      g.dates.push(d);
      groupsMap.set(groupKey, g);
    }

    const groups = Array.from(groupsMap.values()).sort((a, b) =>
      b.sortKey.localeCompare(a.sortKey)
    );

    return {
      allValidTotal,
      allValidRunning,
      allDatesSorted,
      groups,
    };
  }, [records, dateBasis]);

  // Computed current value for the unified Date-by-Month dropdown
  const dropdownValue = useMemo(() => {
    if (selectedDate !== 'ALL') {
      return selectedDate;
    }
    if (selectedMonth !== 'ALL' && selectedYear !== 'ALL') {
      return `MONTH:${selectedYear}:${selectedMonth}`;
    }
    return 'ALL';
  }, [selectedDate, selectedMonth, selectedYear]);

  // Single Date-of-Every-Month Dropdown Handler
  const handleDateDropdownChange = (val: string) => {
    if (val === 'ALL') {
      setSelectedDate('ALL');
      setSelectedMonth('ALL');
      setSelectedYear('ALL');
      return;
    }

    if (val.startsWith('MONTH:')) {
      const [, yr, mo] = val.split(':');
      setSelectedDate('ALL');
      setSelectedYear(yr || 'ALL');
      setSelectedMonth(mo || 'ALL');
      return;
    }

    // Selecting a specific date (YYYY-MM-DD from Col Y DATE REFERENCE) filters strictly by Col Y
    setSelectedDate(val);
    setSelectedMonth('ALL');
    setSelectedYear('ALL');
  };

  // Matrix row click handler (allows clicking a Month row in the Province Matrix)
  const handleSelectMonthFromMatrix = (newMonth: string) => {
    setSelectedMonth(newMonth);
    setSelectedDate('ALL');
  };

  const handleResetTimeframe = () => {
    setSelectedYear('ALL');
    setSelectedMonth('ALL');
    setSelectedDate('ALL');
    setFaultScopeMode('running_only');
  };

  // Time-Filtered Record Set (Drives KPIs, Fault Summary, SLA, RFO, and 13-Col Table)
  const timeFilteredRecords = useMemo(() => {
    return records.filter((r) => {
      if (selectedYear === 'ALL' && selectedMonth === 'ALL' && selectedDate === 'ALL') {
        return true;
      }
      const tf = getRecordTimeframe(r, dateBasis);
      if (selectedDate !== 'ALL') {
        return tf.dateKey === selectedDate;
      }
      if (selectedYear !== 'ALL' && tf.year !== selectedYear) return false;
      if (selectedMonth !== 'ALL' && tf.month !== selectedMonth) return false;
      return true;
    });
  }, [records, dateBasis, selectedYear, selectedMonth, selectedDate]);

  // Automatically adjust faultScopeMode when selecting a historical date with 0 Running tickets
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
      const found = datesByMonthGroups.allDatesSorted.find((d) => d.dateKey === selectedDate);
      return found ? `${found.dateLabel} (${found.month} ${found.year})` : selectedDate;
    }
    if (selectedMonth !== 'ALL' && selectedYear !== 'ALL') {
      return `${selectedMonth} ${selectedYear}`;
    }
    if (selectedMonth !== 'ALL') {
      return `${selectedMonth}`;
    }
    return 'Full Database (2025–2026)';
  }, [selectedYear, selectedMonth, selectedDate, datesByMonthGroups.allDatesSorted]);

  // Top-level KPI counts synchronized with timeFilteredRecords
  const kpiStats = useMemo(() => {
    const running = timeFilteredRecords.filter((r) => r.status === 'RUNNING');
    const completed = timeFilteredRecords.filter((r) => r.status === 'COMPLETED');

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
      'Col Z - DOWNTIME MONTH': r.downtimeMonth,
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

      {/* SINGLE DATE-BY-MONTH DROPDOWN & FAST 5-SECOND REAL-TIME SYNC BAR */}
      <div className="border-b border-[#162634] bg-[#0b1722] px-6 py-3 sticky top-0 z-30">
        <div className="max-w-[1600px] mx-auto space-y-2.5">
          {/* Row 1: Single Dropdown of Dates of Every Month + Fast 5s Sync Controls */}
          <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <label
                htmlFor="date-by-month-dropdown"
                className="text-xs font-semibold text-[#9fb4c7] whitespace-nowrap"
              >
                Date by Month:
              </label>
              {/* Single Dropdown of Dates of Every Month (grouped by Month-Year) */}
              <select
                id="date-by-month-dropdown"
                aria-label="Dates of Every Month"
                value={dropdownValue}
                onChange={(e) => handleDateDropdownChange(e.target.value)}
                className="bg-[#071018] border border-cyan-500/40 text-xs font-mono font-medium text-cyan-300 rounded-md px-3 py-1.5 focus:outline-none focus:border-cyan-400 min-w-[290px]"
              >
                <option value="ALL">
                  Full Database (2025–2026 · {datesByMonthGroups.allValidTotal.toLocaleString()} Tickets
                  {datesByMonthGroups.allValidRunning > 0
                    ? ` · ${datesByMonthGroups.allValidRunning} RUN`
                    : ''}
                  )
                </option>
                {datesByMonthGroups.groups.map((grp) => (
                  <optgroup
                    key={grp.groupKey}
                    label={`${grp.groupKey} (${grp.total.toLocaleString()} tickets${
                      grp.running > 0 ? ` · ${grp.running} RUN` : ''
                    })`}
                  >
                    <option value={`MONTH:${grp.year}:${grp.month}`}>
                      ★ All {grp.groupKey} Dates ({grp.total.toLocaleString()} tickets
                      {grp.running > 0 ? ` · ${grp.running} RUN` : ''})
                    </option>
                    {grp.dates.map((d) => (
                      <option key={d.dateKey} value={d.dateKey}>
                        {d.dateLabel} ({d.total} tickets
                        {d.running > 0 ? ` · ${d.running} RUN` : ''})
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>

              {(selectedDate !== 'ALL' || selectedMonth !== 'ALL') && (
                <button
                  type="button"
                  onClick={handleResetTimeframe}
                  className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-[#172c3f] hover:bg-[#1f3b54] text-cyan-300 border border-cyan-500/30 rounded-md transition-colors whitespace-nowrap shrink-0"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Show Full Database
                </button>
              )}
            </div>

            {/* Fast 5s Real-Time Google Sheet Sync Controls & Quick Ticket Search */}
            <div className="flex flex-wrap items-center gap-2">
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

              {/* Fast 5s Auto-Sync Toggle */}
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
                AUTO-SYNC {FAST_SYNC_INTERVAL_SEC}s:{' '}
                {autoSyncEnabled && dataSource === 'LIVE_SHEET' ? `ON (${syncCountdown}s)` : 'OFF'}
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
              <span>Selected Date / Window:</span>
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

        {/* TOP KPI STRIP */}
        <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3.5">
          {/* 1. RUNNING TICKETS */}
          <div className="p-4 rounded-lg bg-[#0c1824] border border-cyan-500/40 flex flex-col justify-between">
            <span className="text-[11px] font-semibold tracking-wider text-[#99b0c3]">
              RUNNING TICKETS
            </span>
            <strong className="font-mono text-3xl font-bold text-white tabular-nums mt-1.5">
              {kpiStats.runningCount}
            </strong>
          </div>

          {/* 2. BB DOWN / FAULTS */}
          <div className="p-4 rounded-lg bg-[#0c1824] border border-[#1c2e3e] flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold tracking-wider text-[#99b0c3]">
                {faultScopeMode === 'running_only' ? 'BB DOWN' : 'BB OUTAGES'}
              </span>
              <span className="font-mono text-[10px] text-rose-300/90">8H SLA</span>
            </div>
            <strong className="font-mono text-3xl font-bold text-rose-400 tabular-nums mt-1.5">
              {kpiStats.bbDown}
            </strong>
          </div>

          {/* 3. OLT DOWN / FAULTS */}
          <div className="p-4 rounded-lg bg-[#0c1824] border border-[#1c2e3e] flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold tracking-wider text-[#99b0c3]">
                {faultScopeMode === 'running_only' ? 'OLT DOWN' : 'OLT OUTAGES'}
              </span>
              <span className="font-mono text-[10px] text-amber-300/90">12H SLA</span>
            </div>
            <strong className="font-mono text-3xl font-bold text-amber-400 tabular-nums mt-1.5">
              {kpiStats.oltDown}
            </strong>
          </div>

          {/* 4. LCP DOWN / FAULTS */}
          <div className="p-4 rounded-lg bg-[#0c1824] border border-[#1c2e3e] flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold tracking-wider text-[#99b0c3]">
                {faultScopeMode === 'running_only' ? 'LCP DOWN' : 'LCP OUTAGES'}
              </span>
              <span className="font-mono text-[10px] text-sky-300/90">24H SLA</span>
            </div>
            <strong className="font-mono text-3xl font-bold text-sky-400 tabular-nums mt-1.5">
              {kpiStats.lcpDown}
            </strong>
          </div>

          {/* 5. NAP DOWN / FAULTS */}
          <div className="p-4 rounded-lg bg-[#0c1824] border border-[#1c2e3e] flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold tracking-wider text-[#99b0c3]">
                {faultScopeMode === 'running_only' ? 'NAP DOWN' : 'NAP OUTAGES'}
              </span>
              <span className="font-mono text-[10px] text-emerald-300/90">24H SLA</span>
            </div>
            <strong className="font-mono text-3xl font-bold text-emerald-400 tabular-nums mt-1.5">
              {kpiStats.napDown}
            </strong>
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
            <strong className="font-mono text-3xl font-bold text-cyan-300 tabular-nums mt-1.5">
              {kpiStats.completedCount.toLocaleString()}
            </strong>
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
              onSelectMonthGlobal={handleSelectMonthFromMatrix}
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
            onSelectMonthGlobal={handleSelectMonthFromMatrix}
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
            Bicol Network Monitoring · Real-Time Google Sheets Sync ({FAST_SYNC_INTERVAL_SEC}s Interval)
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
