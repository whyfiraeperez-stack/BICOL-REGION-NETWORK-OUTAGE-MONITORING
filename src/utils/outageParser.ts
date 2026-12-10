import {
  ColumnCountItem,
  DateFilterBasis,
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

const MONTH_SHORT_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

const SHORT_TO_MONTH_INDEX: Record<string, number> = {
  jan: 0,
  feb: 1,
  mar: 2,
  apr: 3,
  may: 4,
  jun: 5,
  jul: 6,
  aug: 7,
  sep: 8,
  oct: 9,
  nov: 10,
  dec: 11,
};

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

export const COLUMN_GUIDE_META: {
  letter: string;
  name: string;
  index: number;
  description: string;
}[] = [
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
  { letter: 'Y', name: 'DATE REFERENCE', index: 24, description: 'Authoritative Date of the Month (DD-MMM-YYYY)' },
  { letter: 'Z', name: 'DOWNTIME MONTH', index: 25, description: 'Authoritative Month (January–December)' },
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

export function parseFlexibleDate(str: string): Date | null {
  if (!str || !str.trim()) return null;
  const cleaned = str.trim();

  // Check DD-MMM-YYYY format (e.g. "7-Dec-2026" or "07-Dec-2026")
  const dmyMatch = cleaned.match(/^(\d{1,2})-([A-Za-z]{3})-(\d{4})/);
  if (dmyMatch) {
    const day = parseInt(dmyMatch[1], 10);
    const monIdx = SHORT_TO_MONTH_INDEX[dmyMatch[2].toLowerCase()];
    const year = parseInt(dmyMatch[3], 10);
    if (monIdx !== undefined && year >= 2020 && year <= 2030 && day >= 1 && day <= 31) {
      return new Date(year, monIdx, day, 12, 0, 0);
    }
  }

  // Check YYYY-MM-DD format (timezone-independent calendar date extraction)
  const isoMatch = cleaned.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (isoMatch) {
    const year = parseInt(isoMatch[1], 10);
    const month = parseInt(isoMatch[2], 10) - 1;
    const day = parseInt(isoMatch[3], 10);
    if (year >= 2020 && year <= 2030 && month >= 0 && month <= 11 && day >= 1 && day <= 31) {
      return new Date(year, month, day, 12, 0, 0);
    }
  }

  // Check MM/DD/YYYY format (timezone-independent calendar date extraction)
  const mdyMatch = cleaned.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (mdyMatch) {
    const month = parseInt(mdyMatch[1], 10) - 1;
    const day = parseInt(mdyMatch[2], 10);
    const year = parseInt(mdyMatch[3], 10);
    if (year >= 2020 && year <= 2030 && month >= 0 && month <= 11 && day >= 1 && day <= 31) {
      return new Date(year, month, day, 12, 0, 0);
    }
  }

  const fallback = new Date(cleaned);
  if (!isNaN(fallback.getTime())) {
    const yr = fallback.getFullYear();
    if (yr >= 2020 && yr <= 2030) {
      return new Date(yr, fallback.getMonth(), fallback.getDate(), 12, 0, 0);
    }
  }
  return null;
}

function parseTimestampForDuration(str: string): Date | null {
  if (!str || !str.trim()) return null;
  const parsed = new Date(str.trim());
  if (!isNaN(parsed.getTime())) return parsed;
  return parseFlexibleDate(str);
}

export function formatCanonicalDate(d: Date | null): {
  dateKey: string;
  dateLabel: string;
  monthName: string;
  yearStr: string;
} {
  if (!d || isNaN(d.getTime())) {
    return { dateKey: '', dateLabel: '', monthName: '', yearStr: '' };
  }
  const yr = d.getFullYear();
  const mo = d.getMonth();
  const day = d.getDate();

  const mm = String(mo + 1).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  const dateKey = `${yr}-${mm}-${dd}`;
  const dateLabel = `${dd}-${MONTH_SHORT_NAMES[mo]}-${yr}`;
  const monthName = MONTHS_ORDERED[mo];
  const yearStr = String(yr);
  return { dateKey, dateLabel, monthName, yearStr };
}

function normalizeMonth(val: string, fallbackDate: Date | null): string {
  const clean = val.trim();
  if (VALID_MONTH_SET.has(clean)) return clean;
  if (fallbackDate) {
    return MONTHS_ORDERED[fallbackDate.getMonth()];
  }
  return '';
}

function normalizeYear(val: string, fallbackDate: Date | null): string {
  const clean = val.trim();
  if (clean === '2025' || clean === '2026') return clean;
  if (fallbackDate) {
    const yr = fallbackDate.getFullYear();
    if (yr === 2025 || yr === 2026) return String(yr);
  }
  return '';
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

function parseDateFromTicketId(ticketId: string): Date | null {
  const m = ticketId.match(/TT-?(\d{4})(\d{2})(\d{2})/i);
  if (!m) return null;
  const yr = parseInt(m[1], 10);
  const mo = parseInt(m[2], 10) - 1;
  const day = parseInt(m[3], 10);
  if (yr >= 2024 && yr <= 2027 && mo >= 0 && mo <= 11 && day >= 1 && day <= 31) {
    return new Date(yr, mo, day, 12, 0, 0);
  }
  return null;
}

function extractTicketFromSubject(subject: string, rowNum: number): string {
  const m = subject.match(/(TT-?\d{8}-\d+)/i);
  if (m) return m[1].toUpperCase();
  return `ROW-${rowNum}`;
}

function processSingleRowArray(
  row: string[],
  rowIndex: number,
  colPopulatedCounts: number[],
  nowRef: Date
): OutageRecord | null {
  if (!row || row.length < 8) return null;

  const rawColA = (row[0] || '').trim();
  const colB = (row[1] || '').trim();
  const subject = (row[3] || '').trim();
  const isTbdRow = rawColA === 'TBD' && colB === 'TBD';

  if (!isTbdRow && row.some((cell) => (cell || '').trim() !== '')) {
    for (let c = 0; c < 26; c++) {
      const val = (row[c] || '').trim();
      if (val !== '' && val !== 'TBD') {
        colPopulatedCounts[c]++;
      }
    }
  }

  const statusLower = colB.toLowerCase();
  let status: TicketStatus = 'OTHER';
  if (statusLower === 'running') {
    status = 'RUNNING';
  } else if (statusLower === 'completed') {
    status = 'COMPLETED';
  }

  // Keep rows that either have a valid TICKET (Col A) OR have a valid Running/Completed STATUS (Col B)
  if ((!rawColA && status === 'OTHER') || isTbdRow) return null;

  const colA = rawColA || extractTicketFromSubject(subject, rowIndex);

  const impactType = (row[2] || '').trim().toUpperCase();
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

  const dateReference = (row[24] || '').trim();
  const rawDowntimeMonth = (row[25] || '').trim();
  const rawDowntimeYear = (row[26] || '').trim();
  const rawTypeSlaColAd = (row[29] || '').trim();
  const dateCreatedReference = (row[30] || '').trim();
  const msp = (row[31] || '').trim().toUpperCase();
  const finalProvince = (row[33] || '').trim().toUpperCase();

  // Strictly preserve Col E (PROVINCE) so Province x Month counts match the spreadsheet's Col E exactly
  const normalizedProvince = province || 'UNSPECIFIED';

  // Col L (DOWNTIME) / Col AE (DATE CREATED REFERENCE)
  const downtimeDt =
    parseFlexibleDate(dateCreatedReference) ||
    parseFlexibleDate(downtime) ||
    parseDateFromTicketId(colA);
  const downtimeCanonical = formatCanonicalDate(downtimeDt);

  // Col Y (DATE REFERENCE) is strictly the Date of the Month per user's Column Guide
  const dateRefDt = parseFlexibleDate(dateReference);
  const dateRefCanonical = formatCanonicalDate(dateRefDt);

  const monthCompleted = normalizeMonth(rawMonthCompleted, null);
  // Col Z (DOWNTIME MONTH) is strictly the Month per user's Column Guide
  const downtimeMonth = normalizeMonth(rawDowntimeMonth, null);
  const yearCompleted = normalizeYear(rawYearCompleted, null);
  const downtimeYear = normalizeYear(rawDowntimeYear, null);

  // Use Col Y (DATE REFERENCE) strictly as the authoritative date of the month
  const effectiveDateKey = dateRefCanonical.dateKey;
  const effectiveDateLabel = dateRefCanonical.dateLabel;

  // Use Col Z (DOWNTIME MONTH) strictly as the authoritative month
  const effectiveMonth = downtimeMonth;
  const effectiveYear =
    downtimeYear ||
    dateRefCanonical.yearStr ||
    yearCompleted ||
    downtimeCanonical.yearStr ||
    '';

  let ageingHoursNum: number | null = null;
  if (ageingHours) {
    const m = ageingHours.replace(/,/g, '').match(/(-?[0-9]+(?:\.[0-9]+)?)/);
    if (m) {
      const parsedHrs = parseFloat(m[1]);
      if (!isNaN(parsedHrs) && parsedHrs >= 0) {
        ageingHoursNum = parsedHrs;
      }
    }
  }

  // Only calculate live elapsed duration for RUNNING tickets (or COMPLETED tickets with a valid DATE RESTORED)
  if (ageingHoursNum === null && downtime && !ageingHours.trim().startsWith('-')) {
    const startDt = parseTimestampForDuration(downtime);
    const endDt =
      status === 'RUNNING'
        ? nowRef
        : status === 'COMPLETED' && dateRestored
        ? parseTimestampForDuration(dateRestored)
        : null;
    if (startDt && endDt && endDt.getTime() >= startDt.getTime()) {
      ageingHoursNum = (endDt.getTime() - startDt.getTime()) / (1000 * 60 * 60);
    }
  }

  const slaTargetHours = type ? SLA_TARGETS[type] : 24;

  // Match the spreadsheet's Type-Specific SLA formula in Col AD (row[29]) when populated
  let slaCompliance: SlaComplianceStatus = 'UNSPECIFIED';
  if (rawTypeSlaColAd) {
    slaCompliance = rawTypeSlaColAd.toLowerCase().startsWith('1. within')
      ? 'WITHIN_SLA'
      : 'BREACHED_SLA';
  } else if (ageingHoursNum !== null && ageingHoursNum >= 0) {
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

  return {
    rowIndex,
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
    dateReference,
    downtimeMonth,
    downtimeYear,
    dateCreatedReference,
    msp,
    finalProvince,
    downtimeDateKey: downtimeCanonical.dateKey,
    downtimeDateLabel: downtimeCanonical.dateLabel,
    restoredDateKey: dateRefCanonical.dateKey,
    restoredDateLabel: dateRefCanonical.dateLabel,
    effectiveDateKey,
    effectiveDateLabel,
    effectiveMonth,
    effectiveYear,
    ageingHoursNum,
    liveAgeingFormatted: formatDurationFromHours(ageingHoursNum),
    slaTargetHours,
    slaCompliance,
  };
}

/**
 * Direct fast parser for JSON rows returned by `/api/sheets?tab=DATABASE`.
 */
export function parseOutageDatabaseJsonRows(
  jsonRows: Record<string, unknown>[],
  headers?: string[]
): {
  records: OutageRecord[];
  columnCounts: ColumnCountItem[];
} {
  if (!Array.isArray(jsonRows) || jsonRows.length === 0) {
    return { records: [], columnCounts: [] };
  }

  const orderedKeys =
    headers && headers.length >= 26
      ? headers
      : Object.keys(jsonRows[0] || {});

  const colPopulatedCounts = new Array(26).fill(0);
  const records: OutageRecord[] = [];
  const nowRef = new Date();

  for (let i = 0; i < jsonRows.length; i++) {
    const obj = jsonRows[i] || {};
    const rowArr = orderedKeys.map((k) => String(obj[k] ?? ''));
    const rec = processSingleRowArray(rowArr, i + 2, colPopulatedCounts, nowRef);
    if (rec) {
      records.push(rec);
    }
  }

  const columnCounts: ColumnCountItem[] = COLUMN_GUIDE_META.map((meta) => ({
    colLetter: meta.letter,
    colName: meta.name,
    populatedCount: colPopulatedCounts[meta.index],
    description: meta.description,
  }));

  return { records, columnCounts };
}

export function parseOutageDatabaseCsv(csvText: string): {
  records: OutageRecord[];
  columnCounts: ColumnCountItem[];
} {
  const rawRows = parseRawCsv(csvText);
  if (rawRows.length <= 1) {
    return { records: [], columnCounts: [] };
  }

  const dataRows = rawRows.slice(1);
  const colPopulatedCounts = new Array(26).fill(0);
  const records: OutageRecord[] = [];
  const nowRef = new Date();

  for (let i = 0; i < dataRows.length; i++) {
    const rec = processSingleRowArray(
      dataRows[i],
      i + 2,
      colPopulatedCounts,
      nowRef
    );
    if (rec) {
      records.push(rec);
    }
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
 * Resolves a record's Year, Month, DateKey (YYYY-MM-DD), and DateLabel (DD-MMM-YYYY)
 * according to the active global DateFilterBasis ('effective' | 'downtime' | 'completed').
 */
export function getRecordTimeframe(
  record: OutageRecord,
  basis: DateFilterBasis
): {
  year: string;
  month: string;
  dateKey: string;
  dateLabel: string;
} {
  if (basis === 'completed') {
    return {
      year:
        record.status === 'RUNNING'
          ? record.downtimeYear || record.effectiveYear
          : record.yearCompleted || record.effectiveYear,
      month:
        record.status === 'RUNNING'
          ? record.downtimeMonth || record.effectiveMonth
          : record.monthCompleted || record.effectiveMonth,
      dateKey:
        record.status === 'RUNNING'
          ? record.downtimeDateKey || record.effectiveDateKey
          : record.restoredDateKey || record.effectiveDateKey,
      dateLabel:
        record.status === 'RUNNING'
          ? record.downtimeDateLabel || record.effectiveDateLabel
          : record.restoredDateLabel || record.effectiveDateLabel,
    };
  }
  if (basis === 'downtime') {
    return {
      year: record.downtimeYear || record.effectiveYear,
      month: record.downtimeMonth || record.effectiveMonth,
      dateKey: record.downtimeDateKey || record.effectiveDateKey,
      dateLabel: record.downtimeDateLabel || record.effectiveDateLabel,
    };
  }
  return {
    year: record.effectiveYear,
    month: record.effectiveMonth,
    dateKey: record.effectiveDateKey,
    dateLabel: record.effectiveDateLabel,
  };
}

/**
 * Computes the Network Fault Summary Report (BB, OLT, LCP, NAP) synchronized with the filtered records.
 */
export function buildFaultSummaryReport(
  records: OutageRecord[],
  reportTimestampLabel: string,
  scopeMode: 'running_only' | 'all_in_period' = 'running_only'
): FaultSummaryData {
  const targetPool =
    scopeMode === 'running_only'
      ? records.filter((r) => r.status === 'RUNNING')
      : records.filter((r) => r.status === 'RUNNING' || r.status === 'COMPLETED');

  const bbActive = targetPool
    .filter((r) => r.type === 'BB')
    .sort((a, b) => a.province.localeCompare(b.province));

  const oltActive = targetPool
    .filter((r) => r.type === 'OLT')
    .sort((a, b) => a.province.localeCompare(b.province));

  const lcpActive = targetPool
    .filter((r) => r.type === 'LCP')
    .sort((a, b) => a.province.localeCompare(b.province));

  const napActive = targetPool
    .filter((r) => r.type === 'NAP')
    .sort((a, b) => a.province.localeCompare(b.province));

  // 1. BB Summary Table (check both Col I TICKET TYPE and Col E PROVINCE)
  const txbbDirectDown = bbActive.filter(
    (r) => r.ticketType === 'TXBB' || r.province === 'TXBB'
  ).length;
  const ipbbDirectDown = bbActive.filter(
    (r) => r.ticketType === 'IPBB' || r.province === 'IPBB'
  ).length;
  const nbbDown = bbActive.filter(
    (r) => r.ticketType === 'NBB' || r.province === 'NBB'
  ).length;
  const slzDown = bbActive.filter(
    (r) =>
      r.ticketType === 'SLZ' ||
      r.ticketType === 'RBB' ||
      r.ticketType === 'SLZ RBB' ||
      r.province === 'SLZ RBB'
  ).length;
  const metroDown = bbActive.filter(
    (r) => r.ticketType === 'METRO' || r.province === 'METRO'
  ).length;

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

  const bbTotalUp =
    Math.max(0, 8 - nbbDown) +
    Math.max(0, 9 - slzDown) +
    Math.max(0, 10 - metroDown);
  const bbTotalDown = bbActive.length;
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
    const down = oltActive.filter((r) => r.province === prov).length;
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
    pctValue: `${
      oltGrandTotal > 0 ? Math.round((oltTotalUp / oltGrandTotal) * 100) : 100
    }%`,
  };

  // 3. LCP Summary Table (% Down)
  let lcpTotalUp = 0;
  let lcpTotalDown = 0;
  let lcpGrandTotal = 0;

  const lcpSummaryRows: FacilitySummaryRow[] = SUMMARY_PROVINCES_ORDER.map((prov) => {
    const total = LCP_FACILITY_TOTALS[prov] || 0;
    const down = lcpActive.filter((r) => r.province === prov).length;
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
    pctValue: `${
      lcpGrandTotal > 0 ? ((lcpTotalDown / lcpGrandTotal) * 100).toFixed(1) : '0.0'
    }%`,
  };

  // 4. NAP Summary Table (% Down)
  let napTotalUp = 0;
  let napTotalDown = 0;
  let napGrandTotal = 0;

  const napSummaryRows: FacilitySummaryRow[] = SUMMARY_PROVINCES_ORDER.map((prov) => {
    const total = NAP_FACILITY_TOTALS[prov] || 0;
    const down = napActive.filter((r) => r.province === prov).length;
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
    pctValue: `${
      napGrandTotal > 0 ? ((napTotalDown / napGrandTotal) * 100).toFixed(1) : '0.0'
    }%`,
  };

  return {
    reportTimestamp: reportTimestampLabel,
    scopeMode,
    bb: {
      summaryRows: bbSummaryRows,
      totalRow: bbTotalRow,
      activeTickets: bbActive,
    },
    olt: {
      summaryRows: oltSummaryRows,
      totalRow: oltTotalRow,
      activeTickets: oltActive,
    },
    lcp: {
      summaryRows: lcpSummaryRows,
      totalRow: lcpTotalRow,
      activeTickets: lcpActive,
    },
    nap: {
      summaryRows: napSummaryRows,
      totalRow: napTotalRow,
      activeTickets: napActive,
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
