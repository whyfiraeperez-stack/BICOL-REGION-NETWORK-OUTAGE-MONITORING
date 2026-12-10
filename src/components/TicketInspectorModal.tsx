import React from 'react';
import { X, CheckCircle2, AlertTriangle } from 'lucide-react';
import { OutageRecord } from '../types/outage';

interface TicketInspectorModalProps {
  record: OutageRecord | null;
  onClose: () => void;
}

export const TicketInspectorModal: React.FC<TicketInspectorModalProps> = ({
  record,
  onClose,
}) => {
  if (!record) return null;

  const fields: { col: string; label: string; value: string; mono?: boolean }[] = [
    { col: 'Col A', label: 'TICKET', value: record.ticket, mono: true },
    { col: 'Col B', label: 'STATUS', value: `${record.status} (${record.rawStatus})`, mono: true },
    { col: 'Col C', label: 'IMPACT TYPE', value: record.impactType || '—', mono: true },
    { col: 'Col E', label: 'PROVINCE', value: record.province || '—' },
    { col: 'Col F', label: 'MUNICIPALITY', value: record.municipality || '—' },
    { col: 'Col G', label: 'BARANGAY', value: record.barangay || '—' },
    { col: 'Col H', label: 'TYPE (LCP/OLT/BB/NAP)', value: record.type || '—', mono: true },
    { col: 'Col I', label: 'TICKET TYPE', value: record.ticketType || '—', mono: true },
    { col: 'Col J', label: 'AFFECTED NODES/LINKS', value: record.affectedNodes || '—', mono: true },
    { col: 'Col K', label: 'OLT PORT', value: record.oltPort || '—', mono: true },
    { col: 'Col L', label: 'DOWNTIME', value: record.downtime || '—', mono: true },
    { col: 'Col M', label: 'ETR', value: record.etr || '—', mono: true },
    { col: 'Col N', label: 'DATE RESTORED', value: record.dateRestored || '—', mono: true },
    { col: 'Col O', label: 'RFO', value: record.rfo || '—' },
    { col: 'Col R', label: 'AFFECTED CLIENTS', value: record.affectedClients || '—', mono: true },
    { col: 'Col S', label: 'AGEING DAYS', value: record.ageingDays || '—', mono: true },
    {
      col: 'Col T',
      label: 'AGEING HOURS',
      value:
        record.ageingHours ||
        (record.ageingHoursNum !== null ? `${record.ageingHoursNum.toFixed(2)} hrs` : '—'),
      mono: true,
    },
    { col: 'Col U', label: 'SLA BUCKET', value: record.slaBucket || '—', mono: true },
    { col: 'Col V', label: 'MONTH COMPLETED', value: record.monthCompleted || '—' },
    { col: 'Col X', label: 'YEAR COMPLETED', value: record.yearCompleted || '—', mono: true },
    { col: 'Col Y', label: 'DATE REFERENCE (DATE)', value: record.dateReference || record.effectiveDateLabel || '—', mono: true },
    { col: 'Col Z', label: 'DOWNTIME MONTH (MONTH)', value: record.downtimeMonth || record.effectiveMonth || '—' },
  ];

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-[#0b1620] border border-[#243b4f] rounded-lg max-w-3xl w-full max-h-[90vh] overflow-y-auto p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex items-start justify-between gap-4 pb-4 mb-4 border-b border-[#1c2e3e]">
          <div>
            <div className="flex items-center gap-2 text-xs text-[#7f97aa] mb-1">
              <span>Spreadsheet Row #{record.rowIndex}</span>
              <span aria-hidden="true">·</span>
              <span>Type: {record.type || 'N/A'} (Target SLA ≤ {record.slaTargetHours} Hours)</span>
              {record.msp && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>MSP: {record.msp}</span>
                </>
              )}
            </div>
            <h3 className="text-xl font-mono font-bold text-white tabular-nums">
              {record.ticket}
            </h3>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close ticket inspector"
            className="p-1.5 rounded-md bg-[#122331] hover:bg-[#1b3347] text-[#a7bdcf] hover:text-white transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Status & SLA Banner */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4 p-3.5 rounded-md bg-[#0e1c29] border border-[#1c2e3e]">
          <div>
            <span className="text-[11px] text-[#7f97aa] block">Current Status (Col B)</span>
            <span
              className={`font-mono font-bold text-sm ${
                record.status === 'RUNNING' ? 'text-amber-400' : 'text-emerald-400'
              }`}
            >
              {record.status}
            </span>
          </div>
          <div>
            <span className="text-[11px] text-[#7f97aa] block">Calculated Duration</span>
            <span className="font-mono font-bold text-sm text-white tabular-nums">
              {record.liveAgeingFormatted}
            </span>
          </div>
          <div>
            <span className="text-[11px] text-[#7f97aa] block">
              {record.type} SLA Compliance (≤ {record.slaTargetHours}h)
            </span>
            {record.slaCompliance === 'WITHIN_SLA' ? (
              <span className="font-semibold text-sm text-emerald-400 flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4" />
                Within {record.slaTargetHours}h SLA
              </span>
            ) : (
              <span className="font-semibold text-sm text-rose-400 flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4" />
                Beyond {record.slaTargetHours}h SLA
              </span>
            )}
          </div>
        </div>

        {/* Col D: Subject */}
        <div className="mb-4 p-3 rounded-md bg-[#081119] border border-[#182937]">
          <span className="text-[11px] font-mono text-cyan-400 block mb-1">
            Col D · SUBJECT
          </span>
          <p className="text-xs font-mono text-[#e6eef4] whitespace-pre-wrap break-words">
            {record.subject || '—'}
          </p>
        </div>

        {/* Grid of Columns A..X */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 mb-4">
          {fields.map((f) => (
            <div
              key={f.col}
              className="p-2.5 rounded bg-[#0e1c29] border border-[#182937]"
            >
              <span className="text-[10px] font-mono text-[#7f97aa] block">
                {f.col} · {f.label}
              </span>
              <span
                className={`text-xs font-medium text-[#e6eef4] break-words ${
                  f.mono ? 'font-mono tabular-nums' : ''
                }`}
              >
                {f.value}
              </span>
            </div>
          ))}
        </div>

        {/* Col P (RFO Remarks) & Col Q (Action Taken) */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="p-3 rounded-md bg-[#081119] border border-[#182937]">
            <span className="text-[11px] font-mono text-cyan-400 block mb-1">
              Col P · RFO REMARKS
            </span>
            <p className="text-xs text-[#d5e2ec] whitespace-pre-wrap">
              {record.rfoRemarks || 'No RFO remarks recorded.'}
            </p>
          </div>
          <div className="p-3 rounded-md bg-[#081119] border border-[#182937]">
            <span className="text-[11px] font-mono text-emerald-400 block mb-1">
              Col Q · ACTION TAKEN
            </span>
            <p className="text-xs text-[#d5e2ec] whitespace-pre-wrap">
              {record.actionTaken || 'No action taken recorded.'}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
