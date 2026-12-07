export type TicketStatus = 'RUNNING' | 'COMPLETED' | 'OTHER';
export type OutageType = 'BB' | 'OLT' | 'LCP' | 'NAP';
export type SlaComplianceStatus = 'WITHIN_SLA' | 'BREACHED_SLA' | 'UNSPECIFIED';
export type DateFilterBasis = 'effective' | 'downtime' | 'completed';

export interface OutageRecord {
  rowIndex: number;
  // Column A - X exact mapping
  ticket: string;             // Col A: TICKET
  rawStatus: string;          // Col B: STATUS (raw)
  status: TicketStatus;       // Normalized RUNNING | COMPLETED | OTHER
  impactType: string;         // Col C: IMPACT TYPE (SA, NSA)
  subject: string;            // Col D: SUBJECT
  province: string;           // Col E: PROVINCE
  normalizedProvince: string; // Resolved Bicol province (ALBAY, CAMARINES NORTE, CAMARINES SUR, MASBATE, SORSOGON, or TXBB/IPBB)
  municipality: string;       // Col F: MUNICIPALITY
  barangay: string;           // Col G: BARANGAY
  type: OutageType | '';      // Col H: TYPE (LCP, OLT, BB, NAP)
  ticketType: string;         // Col I: TICKET TYPE (IPBB, TXBB, NBB, SLZ, RBB, METRO)
  affectedNodes: string;      // Col J: AFFECTED NODES/LINKS
  oltPort: string;            // Col K: OLT PORT
  downtime: string;           // Col L: DOWNTIME
  etr: string;                // Col M: ETR
  dateRestored: string;       // Col N: DATE RESTORED
  rfo: string;                // Col O: RFO
  rfoRemarks: string;         // Col P: RFO REMARKS
  actionTaken: string;        // Col Q: ACTION TAKEN
  affectedClients: string;    // Col R: AFFECTED CLIENTS
  ageingDays: string;         // Col S: AGEING DAYS
  ageingHours: string;        // Col T: AGEING HOURS
  slaBucket: string;          // Col U: SLA (1. within 8 hrs, 2. within 12 hrs, 3. within 24 hrs, 4. beyond 24 hrs)
  monthCompleted: string;     // Col V: MONTH COMPLETED
  sortKey: string;            // Col W: SORT
  yearCompleted: string;      // Col X: YEAR COMPLETED

  // Extended spreadsheet columns (Y..AH)
  dateReference: string;        // Col Y: DATE REFERENCE (e.g. 7-Dec-2026)
  downtimeMonth: string;        // Col Z: DOWNTIME MONTH
  downtimeYear: string;         // Col AA: DOWNTIME YEAR
  dateCreatedReference: string; // Col AE: DATE CREATED REFERENCE (e.g. 07-Dec-2026)
  msp: string;                  // Col AF: MSP (RAVENOUS, JK2L2)
  finalProvince: string;        // Col AH: FINAL PROVICE

  // Canonical parsed dates (YYYY-MM-DD & DD-MMM-YYYY) for synchronized Year/Month/Date filtering
  downtimeDateKey: string;    // YYYY-MM-DD
  downtimeDateLabel: string;  // DD-MMM-YYYY (e.g. 07-Dec-2026)
  restoredDateKey: string;    // YYYY-MM-DD
  restoredDateLabel: string;  // DD-MMM-YYYY
  effectiveDateKey: string;   // YYYY-MM-DD
  effectiveDateLabel: string; // DD-MMM-YYYY
  effectiveMonth: string;     // Month name (January..December)
  effectiveYear: string;      // Year (2025, 2026)

  // Computed SLA & temporal properties
  ageingHoursNum: number | null;
  liveAgeingFormatted: string;
  slaTargetHours: number;     // BB=8, OLT=12, LCP=24, NAP=24
  slaCompliance: SlaComplianceStatus;
}

export interface ColumnCountItem {
  colLetter: string;
  colName: string;
  populatedCount: number;
  description: string;
}

export interface TypeSlaSummary {
  type: OutageType;
  targetHours: number;
  totalTickets: number;
  completedTickets: number;
  runningTickets: number;
  withinSlaCount: number;
  breachedSlaCount: number;
  unspecifiedSlaCount: number;
  compliancePct: number;
  avgRestorationHours: number;
  runningWithinSla: number;
  runningBreachedSla: number;
  buckets: {
    within8: number;
    within12: number;
    within24: number;
    beyond24: number;
    unassigned: number;
  };
}

export interface FacilitySummaryRow {
  label: string;
  up: number | null;
  down: number;
  total: number | null;
  pctValue: string;
}

export interface FaultSummaryData {
  reportTimestamp: string;
  scopeMode: 'running_only' | 'all_in_period';
  bb: {
    summaryRows: FacilitySummaryRow[];
    totalRow: FacilitySummaryRow;
    activeTickets: OutageRecord[];
  };
  olt: {
    summaryRows: FacilitySummaryRow[];
    totalRow: FacilitySummaryRow;
    activeTickets: OutageRecord[];
  };
  lcp: {
    summaryRows: FacilitySummaryRow[];
    totalRow: FacilitySummaryRow;
    activeTickets: OutageRecord[];
  };
  nap: {
    summaryRows: FacilitySummaryRow[];
    totalRow: FacilitySummaryRow;
    activeTickets: OutageRecord[];
  };
}
