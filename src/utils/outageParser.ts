import {
  ColumnCountItem,
  FacilitySummaryRow,
  FaultSummaryData,
  OutageRecord,
  OutageType,
  SlaComplianceStatus,
  TicketStatus,
  TypeSlaSummary,
} from '../types/outage';

export const MONTHS_ORDERED = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

export const BICOL_PROVINCES = [
  'CAMARINES SUR',
  'ALBAY',
  'MASBATE',
  'CAMARINES NORTE',
  'SORSOGON',
] as const;

export const SUMMARY_PROVINCES_ORDER = [
  'ALBAY',
  'CAMARINES NORTE',
  'CAMARINES SUR',
  'MASBATE',
  'SORSOGON',
] as const;

export const SLA_TARGETS: Record<OutageType, number> = {
  BB: 8,
  OLT: 12,
  LCP: 24,
  NAP: 24,
};

// Baseline Facility Totals from Bicol Network Fault Summary Report (Photo 2)
export const OLT_FACILITY_TOTALS: Record<string, number> = {
  ALBAY: 42,
  'CAMARINES NORTE': 17,
  'CAMARINES SUR': 74,
  MASBATE: 9,
  SORSOGON: 22,
};

export const LCP_FACILITY_TOTALS: Record<string, number> = {
  ALBAY: 1768,
  'CAMARINES NORTE': 377,
  'CAMARINES SUR': 2154,
  MASBATE: 255,
  SORSOGON: 795,
};

export const NAP_FACILITY_TOTALS: Record<string, number> = {
  ALBAY: 7072,
  'CAMARINES NORTE': 1508,
  'CAMARINES SUR': 8616,
  MASBATE: 1020,
  SORSOGON: 3180,
};

export const COLUMN_GUIDE_META: { letter: string; name: string; index: number; description: string }[] = [
  { letter: 'A', name: 'TICKET', index: 0, description: 'Trouble ticket tracking number (TT-YYYYMMDD-XXXXXX)' },
  { letter: 'B', name: 'STATUS', index: 1, description: 'Current ticket state (RUNNING & COMPLETED)' },
  { letter: 'C', name: 'IMPACT TYPE', index: 2, description: 'Service Impact classification (SA = Service Affecting, NSA = Non-Service Affecting)' },
  { letter: 'D', name: 'SUBJECT', index: 3, description: 'NOC alarm subject line and circuit header' },
  { letter: 'E', name: 'PROVINCE', index: 4, description: 'Bicol province or backbone domain' },
  { letter: 'F', name: 'MUNICIPALITY', index: 5, description: 'Affected city or municipality' },
  { letter: 'G', name: 'BARANGAY', index: 6, description: 'Affected barangay or local area' },
  { letter: 'H', name: 'TYPE', index: 7, description: 'Network element classification (LCP, OLT, BB, NAP)' },
  { letter: 'I', name: 'TICKET TYPE', index: 8, description: 'Backbone sub-classification (IPBB, TXBB, NBB, SLZ, RBB, METRO)' },
  { letter: 'J', name: 'AFFECTED NODES/LINKS', index: 9, description: 'Specific OLT node, LCP LP number, NAP, or DWDM link' },
  { letter: 'K', name: 'OLT PORT', index: 10, description: 'GPON OLT slot/port identifier' },
  { letter: 'L', name: 'DOWNTIME', index: 11, description: 'Outage start timestamp' },
  { letter: 'M', name: 'ETR', index: 12, description: 'Estimated Time to Restore' },
  { letter: 'N', name: 'DATE RESTORED', index: 13, description: 'Actual service restoration timestamp' },
  { letter: 'O', name: 'RFO', index: 14, description: 'Reason For Outage category (Fiber, Power, Burned Cable, etc.)' },
  { letter: 'P', name: 'RFO REMARKS', index: 15, description: 'Detailed field findings on fault cause' },
  { letter: 'Q', name: 'ACTION TAKEN', index: 16, description: 'Field engineering resolution & splicing details' },
  { letter: 'R', name: 'AFFECTED CLIENTS', index: 17, description: 'Count of impacted subscriber circuits' },
  { letter: 'S', name: 'AGEING DAYS', index: 18, description: 'Total outage duration in days' },
  { letter: 'T', name: 'AGEING HOURS', index: 19, description: 'Total outage duration in hours' },
  { letter: 'U', name: 'SLA', index: 20, description: 'Restoration SLA bucket (8 hrs, 12 hrs, 24 hrs, beyond 24 hrs)' },
  { letter: 'V', name: 'MONTH COMPLETED', index: 21, description: 'Calendar month of ticket completion' },
  { letter: 'W', name: 'SORT', index: 22, description: 'Chronological month-year sort key' },
  { letter: 'X', name: 'YEAR COMPLETED', index: 23, description: 'Calendar year of ticket completion (2025 / 2026)' },
];

/**
 * RFC-4180 compliant CSV parser handling quoted fields with embedded newlines and commas.
 */
export function parseRawCsv(csvText: string): string[][] {
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentCell = '';
  let inQuotes = false;

  for (let i = 0; i < csvText.length; i++) {
    const ch = csvText[i];
    const next = csvText[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentCell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentCell += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        currentRow.push(currentCell);
        currentCell = '';
      } else if (ch === '\r' && next === '\n') {
        currentRow.push(currentCell);
        rows.push(currentRow);
        currentRow = [];
        currentCell = '';
        i++;
      } else if (ch === '\n' || ch === '\r') {
        currentRow.push(currentCell);
        rows.push(currentRow);
        currentRow = [];
        currentCell = '';
      } else {
        currentCell += ch;
      }
    }
  }

  if (currentCell.length > 0 || currentRow.length > 0) {
    currentRow.push(currentCell);
    rows.push(currentRow);
  }

  return rows;
}

const VALID_MONTH_SET = new Set<string>(MONTHS_ORDERED);

function normalizeMonth(val: string, fallbackDateStr?: string): string {
  const clean = val.trim();
  if (VALID_MONTH_SET.has(clean)) return clean;

  if (fallbackDateStr) {
    const d = parseFlexibleDate(fallbackDateStr);
    if (d) {
      return MONTHS_ORDERED[d.getMonth()];
    }
  }
  return '';
}

function normalizeYear(val: string, fallbackDateStr?: string): string {
  const clean = val.trim();
  if (clean === '2025' || clean === '2026') return clean;

  if (fallbackDateStr) {
    const d = parseFlexibleDate(fallbackDateStr);
    if (d) {
      const yr = d.getFullYear();
      if (yr === 2025 || yr === 2026) return String(yr);
    }
  }
  return '';
}

export function parseFlexibleDate(str: string): Date | null {
  if (!str || !str.trim()) return null;
  const cleaned = str.trim();
  const parsed = new Date(cleaned);
  if (!isNaN(parsed.getTime())) {
    const yr = parsed.getFullYear();
    if (yr >= 2020 && yr <= 2030) return parsed;
  }
  return null;
}

function formatDurationFromHours(hours: number | null): string {
  if (hours === null || isNaN(hours) || hours < 0) return '—';
  const totalMinutes = Math.round(hours * 60);
  const days = Math.floor(totalMinutes / 1440);
  const hrs = Math.floor((totalMinutes % 1440) / 60);
  const mins = totalMinutes % 60;
  if (days > 0) {
    return `${days}d ${hrs}h ${mins}m (${hours.toFixed(1)}h)`;
  }
  return `${hrs}h ${mins}m (${hours.toFixed(1)}h)`;
}

function normalizeOutageType(raw: string): OutageType | '' {
  const u = raw.trim().toUpperCase();
  if (u === 'BB' || u.includes('BACKBONE')) return 'BB';
  if (u === 'OLT') return 'OLT';
  if (u === 'LCP') return 'LCP';
  if (u === 'NAP') return 'NAP';
  return '';
}

// Reference timestamp matching Photo 2 report header ("01-December-2026 12:01 PM")
const REPORT_REF_DATE = new Date('2026-12-01T12:01:00');

export function parseOutageDatabaseCsv(csvText: string): {
  records: OutageRecord[];
  columnCounts: ColumnCountItem[];
} {
  const rawRows = parseRawCsv(csvText);
  if (rawRows.length <= 1) {
    return { records: [], columnCounts: [] };
  }

  const dataRows = rawRows.slice(1);

  const colPopulatedCounts = new Array(24).fill(0);
  const records: OutageRecord[] = [];

  for (let i = 0; i < dataRows.length; i++) {
    const row = dataRows[i];
    if (!row || row.length < 8) continue;

    // Count non-empty cells for Columns A..X (excluding placeholder 'TBD' rows at bottom)
    const colA = (row[0] || '').trim();
    const colB = (row[1] || '').trim();
    const isTbdRow = colA === 'TBD' && colB === 'TBD';

    if (!isTbdRow && row.some((cell) => cell.trim() !== '')) {
      for (let c = 0; c < 24; c++) {
        const val = (row[c] || '').trim();
        if (val !== '' && val !== 'TBD') {
          colPopulatedCounts[c]++;
        }
      }
    }

    if (!colA || isTbdRow) continue;

    const statusLower = colB.toLowerCase();
    let status: TicketStatus = 'OTHER';
    if (statusLower === 'running') {
      status = 'RUNNING';
    } else if (statusLower === 'completed') {
      status = 'COMPLETED';
    }

    const impactType = (row[2] || '').trim().toUpperCase();
    const subject = (row[3] || '').trim();
    const province = (row[4] || '').trim().toUpperCase();
    const municipality = (row[5] || '').trim().toUpperCase();
    const barangay = (row[6] || '').trim();
    const type = normalizeOutageType(row[7] || '');
    const ticketType = (row[8] || '').trim().toUpperCase();
    const affectedNodes = (row[9] || '').trim();
    const oltPort = (row[10] || '').trim();
    const downtime = (row[11] || '').trim();
    const etr = (row[12] || '').trim();
    const dateRestored = (row[13] || '').trim();
    const rfo = (row[14] || '').trim().toUpperCase();
    const rfoRemarks = (row[15] || '').trim();
    const actionTaken = (row[16] || '').trim();
    const affectedClients = (row[17] || '').trim();
    const ageingDays = (row[18] || '').trim();
    const ageingHours = (row[19] || '').trim();
    const slaBucket = (row[20] || '').trim();
    const rawMonthCompleted = (row[21] || '').trim();
    const sortKey = (row[22] || '').trim();
    const rawYearCompleted = (row[23] || '').trim();

    const rawDowntimeMonth = (row[25] || '').trim();
    const rawDowntimeYear = (row[26] || '').trim();
    const msp = (row[31] || '').trim().toUpperCase();
    const finalProvince = (row[33] || '').trim().toUpperCase();

    // Resolve normalized province: if col E is one of the 5 Bicol provinces, use it;
    // otherwise if col AH (FINAL PROVICE) has one of the 5 provinces, we also track that.
    const isBicolProv = (p: string) =>
      (BICOL_PROVINCES as readonly string[]).includes(p);

    const normalizedProvince = isBicolProv(province)
      ? province
      : isBicolProv(finalProvince)
      ? finalProvince
      : province || 'UNSPECIFIED';

    const monthCompleted = normalizeMonth(rawMonthCompleted, dateRestored);
    const downtimeMonth = normalizeMonth(rawDowntimeMonth, downtime);
    const yearCompleted = normalizeYear(rawYearCompleted, dateRestored);
    const downtimeYear = normalizeYear(rawDowntimeYear, downtime);

    const effectiveMonth =
      status === 'RUNNING'
        ? downtimeMonth || monthCompleted || 'December'
        : monthCompleted || downtimeMonth || '';

    const effectiveYear =
      status === 'RUNNING'
        ? downtimeYear || yearCompleted || '2026'
        : yearCompleted || downtimeYear || '';

    // Parse numeric ageing hours
    let ageingHoursNum: number | null = null;
    if (ageingHours) {
      const m = ageingHours.replace(/,/g, '').match(/([0-9]+(?:\.[0-9]+)?)/);
      if (m) {
        ageingHoursNum = parseFloat(m[1]);
      }
    }

    // If running or missing ageingHoursNum, compute from Downtime -> Restored or Report Reference Date
    if (ageingHoursNum === null && downtime) {
      const startDt = parseFlexibleDate(downtime);
      const endDt =
        status === 'COMPLETED' && dateRestored
          ? parseFlexibleDate(dateRestored)
          : REPORT_REF_DATE;
      if (startDt && endDt && endDt.getTime() >= startDt.getTime()) {
        ageingHoursNum = (endDt.getTime() - startDt.getTime()) / (1000 * 60 * 60);
      }
    }

    const slaTargetHours = type ? SLA_TARGETS[type] : 24;

    // Determine SLA compliance against type-specific SLA threshold:
    // BB = 8 hours, OLT = 12 hours, LCP = 24 hours, NAP = 24 hours
    let slaCompliance: SlaComplianceStatus = 'UNSPECIFIED';
    if (ageingHoursNum !== null) {
      slaCompliance =
        ageingHoursNum <= slaTargetHours ? 'WITHIN_SLA' : 'BREACHED_SLA';
    } else if (slaBucket) {
      const b = slaBucket.toLowerCase();
      if (slaTargetHours === 8) {
        slaCompliance = b.includes('within 8') ? 'WITHIN_SLA' : 'BREACHED_SLA';
      } else if (slaTargetHours === 12) {
        slaCompliance =
          b.includes('within 8') || b.includes('within 12')
            ? 'WITHIN_SLA'
            : 'BREACHED_SLA';
      } else {
        slaCompliance =
          b.includes('within 8') ||
          b.includes('within 12') ||
          b.includes('within 24')
            ? 'WITHIN_SLA'
            : 'BREACHED_SLA';
      }
    }

    records.push({
      rowIndex: i + 2,
      ticket: colA,
      rawStatus: colB,
      status,
      impactType,
      subject,
      province,
      normalizedProvince,
      municipality,
      barangay,
      type,
      ticketType,
      affectedNodes,
      oltPort,
      downtime,
      etr,
      dateRestored,
      rfo,
      rfoRemarks,
      actionTaken,
      affectedClients,
      ageingDays,
      ageingHours,
      slaBucket,
      monthCompleted,
      sortKey,
      yearCompleted,
      downtimeMonth,
      downtimeYear,
      msp,
      finalProvince,
      effectiveMonth,
      effectiveYear,
      ageingHoursNum,
      liveAgeingFormatted: formatDurationFromHours(ageingHoursNum),
      slaTargetHours,
      slaCompliance,
    });
  }

  const columnCounts: ColumnCountItem[] = COLUMN_GUIDE_META.map((meta) => ({
    colLetter: meta.letter,
    colName: meta.name,
    populatedCount: colPopulatedCounts[meta.index],
    description: meta.description,
  }));

  return { records, columnCounts };
}

/**
 * Computes the Network Fault Summary Report (BB, OLT, LCP, NAP) as seen in Photo 2.
 */
export function buildFaultSummaryReport(records: OutageRecord[]): FaultSummaryData {
  const running = records.filter((r) => r.status === 'RUNNING');

  const bbRunning = running
    .filter((r) => r.type === 'BB')
    .sort((a, b) => a.province.localeCompare(b.province));

  const oltRunning = running
    .filter((r) => r.type === 'OLT')
    .sort((a, b) => a.province.localeCompare(b.province));

  const lcpRunning = running
    .filter((r) => r.type === 'LCP')
    .sort((a, b) => a.province.localeCompare(b.province));

  const napRunning = running
    .filter((r) => r.type === 'NAP')
    .sort((a, b) => a.province.localeCompare(b.province));

  // 1. BB Summary Table (matching Photo 2: NBB=8, SLZ RBB=9, METRO=10, IPBB=0, TXBB=count)
  const txbbDirectDown = bbRunning.filter((r) => r.province === 'TXBB').length;
  const ipbbDirectDown = bbRunning.filter((r) => r.province === 'IPBB').length;
  const nbbDown = bbRunning.filter((r) => r.province === 'NBB').length;
  const slzDown = bbRunning.filter((r) => r.province === 'SLZ RBB').length;
  const metroDown = bbRunning.filter((r) => r.province === 'METRO').length;

  const bbSummaryRows: FacilitySummaryRow[] = [
    {
      label: 'NBB',
      up: Math.max(0, 8 - nbbDown),
      down: nbbDown,
      total: 8,
      pctValue: `${Math.round((Math.max(0, 8 - nbbDown) / 8) * 100)}%`,
    },
    {
      label: 'SLZ RBB',
      up: Math.max(0, 9 - slzDown),
      down: slzDown,
      total: 9,
      pctValue: `${Math.round((Math.max(0, 9 - slzDown) / 9) * 100)}%`,
    },
    {
      label: 'METRO',
      up: Math.max(0, 10 - metroDown),
      down: metroDown,
      total: 10,
      pctValue: `${Math.round((Math.max(0, 10 - metroDown) / 10) * 100)}%`,
    },
    {
      label: 'IPBB',
      up: null,
      down: ipbbDirectDown,
      total: null,
      pctValue: '',
    },
    {
      label: 'TXBB',
      up: null,
      down: txbbDirectDown,
      total: null,
      pctValue: '',
    },
  ];

  const bbTotalUp = (8 - nbbDown) + (9 - slzDown) + (10 - metroDown);
  const bbTotalDown = nbbDown + slzDown + metroDown + ipbbDirectDown + txbbDirectDown;
  const bbTotalRow: FacilitySummaryRow = {
    label: 'TOTAL',
    up: bbTotalUp,
    down: bbTotalDown,
    total: 27,
    pctValue: `${Math.round((bbTotalUp / 27) * 100)}%`,
  };

  // 2. OLT Summary Table (% Restored)
  let oltTotalUp = 0;
  let oltTotalDown = 0;
  let oltGrandTotal = 0;

  const oltSummaryRows: FacilitySummaryRow[] = SUMMARY_PROVINCES_ORDER.map((prov) => {
    const total = OLT_FACILITY_TOTALS[prov] || 0;
    const down = oltRunning.filter((r) => r.province === prov || r.normalizedProvince === prov).length;
    const up = Math.max(0, total - down);
    oltTotalUp += up;
    oltTotalDown += down;
    oltGrandTotal += total;
    const pctRestored = total > 0 ? Math.round((up / total) * 100) : 100;
    return {
      label: prov,
      up,
      down,
      total,
      pctValue: `${pctRestored}%`,
    };
  });

  const oltTotalRow: FacilitySummaryRow = {
    label: 'TOTAL',
    up: oltTotalUp,
    down: oltTotalDown,
    total: oltGrandTotal,
    pctValue: `${oltGrandTotal > 0 ? Math.round((oltTotalUp / oltGrandTotal) * 100) : 100}%`,
  };

  // 3. LCP Summary Table (% Down)
  let lcpTotalUp = 0;
  let lcpTotalDown = 0;
  let lcpGrandTotal = 0;

  const lcpSummaryRows: FacilitySummaryRow[] = SUMMARY_PROVINCES_ORDER.map((prov) => {
    const total = LCP_FACILITY_TOTALS[prov] || 0;
    const down = lcpRunning.filter((r) => r.province === prov || r.normalizedProvince === prov).length;
    const up = Math.max(0, total - down);
    lcpTotalUp += up;
    lcpTotalDown += down;
    lcpGrandTotal += total;
    const pctDown = total > 0 ? ((down / total) * 100).toFixed(1) : '0.0';
    return {
      label: prov,
      up,
      down,
      total,
      pctValue: `${pctDown}%`,
    };
  });

  const lcpTotalRow: FacilitySummaryRow = {
    label: 'TOTAL',
    up: lcpTotalUp,
    down: lcpTotalDown,
    total: lcpGrandTotal,
    pctValue: `${lcpGrandTotal > 0 ? ((lcpTotalDown / lcpGrandTotal) * 100).toFixed(1) : '0.0'}%`,
  };

  // 4. NAP Summary Table (% Down)
  let napTotalUp = 0;
  let napTotalDown = 0;
  let napGrandTotal = 0;

  const napSummaryRows: FacilitySummaryRow[] = SUMMARY_PROVINCES_ORDER.map((prov) => {
    const total = NAP_FACILITY_TOTALS[prov] || 0;
    const down = napRunning.filter((r) => r.province === prov || r.normalizedProvince === prov).length;
    const up = Math.max(0, total - down);
    napTotalUp += up;
    napTotalDown += down;
    napGrandTotal += total;
    const pctDown = total > 0 ? ((down / total) * 100).toFixed(1) : '0.0';
    return {
      label: prov,
      up,
      down,
      total,
      pctValue: `${pctDown}%`,
    };
  });

  const napTotalRow: FacilitySummaryRow = {
    label: 'TOTAL',
    up: napTotalUp,
    down: napTotalDown,
    total: napGrandTotal,
    pctValue: `${napGrandTotal > 0 ? ((napTotalDown / napGrandTotal) * 100).toFixed(1) : '0.0'}%`,
  };

  return {
    reportTimestamp: '01-December-2026 12:01 PM',
    bb: {
      summaryRows: bbSummaryRows,
      totalRow: bbTotalRow,
      activeTickets: bbRunning,
    },
    olt: {
      summaryRows: oltSummaryRows,
      totalRow: oltTotalRow,
      activeTickets: oltRunning,
    },
    lcp: {
      summaryRows: lcpSummaryRows,
      totalRow: lcpTotalRow,
      activeTickets: lcpRunning,
    },
    nap: {
      summaryRows: napSummaryRows,
      totalRow: napTotalRow,
      activeTickets: napRunning,
    },
  };
}

/**
 * Computes SLA Compliance & Bucket counts for each Ticket Type (BB=8h, OLT=12h, LCP=24h, NAP=24h).
 */
export function computeSlaByTicketType(records: OutageRecord[]): TypeSlaSummary[] {
  const types: OutageType[] = ['BB', 'OLT', 'LCP', 'NAP'];

  return types.map((t) => {
    const matching = records.filter(
      (r) => r.type === t && (r.status === 'RUNNING' || r.status === 'COMPLETED')
    );
    const targetHours = SLA_TARGETS[t];
    let withinSlaCount = 0;
    let breachedSlaCount = 0;
    let unspecifiedSlaCount = 0;
    let runningWithinSla = 0;
    let runningBreachedSla = 0;
    let hoursSum = 0;
    let hoursCount = 0;

    const buckets = {
      within8: 0,
      within12: 0,
      within24: 0,
      beyond24: 0,
      unassigned: 0,
    };

    for (const r of matching) {
      if (r.slaCompliance === 'WITHIN_SLA') {
        withinSlaCount++;
        if (r.status === 'RUNNING') runningWithinSla++;
      } else if (r.slaCompliance === 'BREACHED_SLA') {
        breachedSlaCount++;
        if (r.status === 'RUNNING') runningBreachedSla++;
      } else {
        unspecifiedSlaCount++;
      }

      if (r.ageingHoursNum !== null && r.ageingHoursNum >= 0 && r.ageingHoursNum < 2000) {
        hoursSum += r.ageingHoursNum;
        hoursCount++;
      }

      const b = r.slaBucket.toLowerCase();
      if (b.includes('within 8')) buckets.within8++;
      else if (b.includes('within 12')) buckets.within12++;
      else if (b.includes('within 24')) buckets.within24++;
      else if (b.includes('beyond 24')) buckets.beyond24++;
      else buckets.unassigned++;
    }

    const evaluatedTotal = withinSlaCount + breachedSlaCount;
    const compliancePct =
      evaluatedTotal > 0 ? (withinSlaCount / evaluatedTotal) * 100 : 0;

    return {
      type: t,
      targetHours,
      totalTickets: matching.length,
      completedTickets: matching.filter((r) => r.status === 'COMPLETED').length,
      runningTickets: matching.filter((r) => r.status === 'RUNNING').length,
      withinSlaCount,
      breachedSlaCount,
      unspecifiedSlaCount,
      compliancePct,
      avgRestorationHours: hoursCount > 0 ? hoursSum / hoursCount : 0,
      runningWithinSla,
      runningBreachedSla,
      buckets,
    };
  });
}

/**
 * Helper to export an array of objects to a downloadable CSV file.
 */
export function exportObjectsToCsv(rows: Record<string, unknown>[], filename: string): void {
  if (!rows.length) return;
  const headers = Object.keys(rows[0]);
  const lines = [
    headers.map((h) => `"${String(h).replace(/"/g, '""')}"`).join(','),
    ...rows.map((row) =>
      headers
        .map((h) => `"${String(row[h] ?? '').replace(/"/g, '""')}"`)
        .join(',')
    ),
  ];
  const csvContent = lines.join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
