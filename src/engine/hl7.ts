import { isFullHl7Dtm, toHl7Dtm } from './clock';
import type { BoundaryFinding, SiuMessage, SiuTrigger } from './types';

const FINANCIAL_MARKERS = [
  'IN1|',
  'IN2|',
  'X12',
  '270',
  '271',
  '278',
  'COPAY',
  'DEDUCTIBLE',
  'PRIORAUTH',
  'PRIOR_AUTH',
  'ELIGIBILITY',
  'COVERAGE',
  'MEMBERID',
];

export interface ZaiInput {
  language: string;
  consentCode: string;
  consentDtm: string;
  matchGrade: string;
  matchScore: number;
  otpOutcome: string;
  referralId: string;
  escalation: string;
}

export function buildSiu(params: {
  trigger: SiuTrigger;
  controlId: string;
  patientMrn: string;
  patientName: string;
  dob: string;
  appointmentId: string;
  startIso: string;
  providerName: string;
  npi: string;
  location: string;
  zai: ZaiInput;
  nowIso: string;
}): SiuMessage {
  const dtm = toHl7Dtm(params.nowIso);
  const startDtm = toHl7Dtm(params.startIso);
  const languageConsent = `${params.zai.language}^${params.zai.consentCode}^${params.zai.consentDtm}`;
  const empiStatus = `${params.zai.matchGrade.toUpperCase()}^${params.zai.matchScore.toFixed(2)}^${params.zai.otpOutcome}`;
  const zai = {
    setId: '1',
    aiFlag: 'AIAST',
    languageConsent,
    empiStatus,
    referralId: params.zai.referralId,
    escalation: params.zai.escalation,
    provenance: 'VOICE-AGENT-V2^ZERO_RETENTION',
  };
  const raw = [
    `MSH|^~\\&|VOICE-GATEWAY|SYN-OBGYN|SCHED-ENGINE|SYN-OBGYN|${dtm}||SIU^${params.trigger}|${params.controlId}|P|2.5.1`,
    `SCH|${params.appointmentId}|||||||${params.trigger === 'S15' ? 'CANCELLED' : 'BOOKED'}||||^^^${startDtm}`,
    `PID|1||${params.patientMrn}||${params.patientName}||${params.dob.replace(/-/g, '')}`,
    'RGS|1',
    `AIS|1||${params.trigger}`,
    `AIP|1||${params.npi}^${params.providerName}`,
    `AIL|1||${params.location}`,
    `ZAI|${zai.setId}|${zai.aiFlag}|${zai.languageConsent}|${zai.empiStatus}|${zai.referralId}|${zai.escalation}|${zai.provenance}`,
  ].join('\r');

  return { trigger: params.trigger, raw, zai };
}

export function validateSiu(message: SiuMessage | string): BoundaryFinding {
  const raw = typeof message === 'string' ? message : message.raw;
  const errors: string[] = [];
  const warnings: string[] = [];
  const upper = raw.toUpperCase();

  if (!raw.includes('SIU^S1')) {
    errors.push('Message is not an HL7 v2 SIU scheduling event (S12–S15).');
  }

  const msh = raw.split(/\r|\n/).find((line) => line.startsWith('MSH|'));
  const mshDtm = msh?.split('|')[6] ?? '';
  if (!isFullHl7Dtm(mshDtm)) {
    errors.push('MSH-7 must use full HL7 v2 DTM YYYYMMDDHHMMSS±ZZZZ.');
  }

  const zaiLine = raw.split(/\r|\n/).find((line) => line.startsWith('ZAI|'));
  if (!zaiLine) {
    errors.push('Scheduling SIU must carry ZAI-1 through ZAI-7.');
  } else {
    const fields = zaiLine.split('|');
    if (fields[2] !== 'AIAST') errors.push('ZAI-2 must be AIAST.');
    const consentDtm = fields[3]?.split('^')[2] ?? '';
    if (!isFullHl7Dtm(consentDtm)) {
      errors.push('ZAI-3 timestamp must use full HL7 v2 DTM with seconds and time-zone offset.');
    }
    if (fields.length < 8) errors.push('ZAI segment is missing required fields ZAI-1–ZAI-7.');
  }

  for (const marker of FINANCIAL_MARKERS) {
    if (upper.includes(marker)) {
      errors.push(`Financial/eligibility field "${marker}" is not allowed on SIU; use the X12/ADT rail.`);
    }
  }

  if (typeof message !== 'string' && message.trigger !== 'S15' && message.zai.escalation) {
    warnings.push('ZAI-6 is populated; confirm a scheduling event accompanies the escalation.');
  }

  return { ok: errors.length === 0, errors, warnings };
}

export function rejectFinancialFieldsOnSiu(raw: string): BoundaryFinding {
  return validateSiu(raw);
}

export function tier3MustNotEmitSiu(siuCount: number): BoundaryFinding {
  if (siuCount > 0) {
    return {
      ok: false,
      errors: ['Pure Tier 3 warm transfers must emit zero SIU and log only to AuditEvent.'],
      warnings: [],
    };
  }
  return { ok: true, errors: [], warnings: [] };
}
