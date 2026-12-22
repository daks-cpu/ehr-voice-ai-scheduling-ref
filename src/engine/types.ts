export type MatchGrade = 'certain' | 'probable' | 'possible' | 'certainly-not';

export type IntentTier = 1 | 2 | 3;

export type AppointmentStatus = 'proposed' | 'pending' | 'booked' | 'cancelled' | 'fulfilled';

export type SlotStatus = 'free' | 'busy' | 'busy-tentative';

export type CallPhase =
  | 'idle'
  | 'disclosure'
  | 'language'
  | 'identity'
  | 'spellback'
  | 'matching'
  | 'otp'
  | 'ready'
  | 'logistics'
  | 'protocol'
  | 'eligibility'
  | 'referral'
  | 'booking'
  | 'recap'
  | 'warm_transfer'
  | 'interpreter'
  | 'acd_fallback'
  | 'registration'
  | 'ended';

export type LanguageCode = 'en' | 'es' | 'ht' | 'pt' | 'zh';

export type HandoffMode = 'fhircast' | 'cti' | 'smart';

export type SiuTrigger = 'S12' | 'S13' | 'S14' | 'S15';

export interface MatchThresholds {
  certain: number;
  probable: number;
  possible: number;
}

export interface SyntheticPatient {
  id: string;
  mrn: string;
  family: string;
  given: string;
  dob: string;
  zip: string;
  phone: string;
  language: LanguageCode;
  smsConsent: boolean;
  pregnant: boolean;
  sandboxOtp: string;
  communicationPreference: LanguageCode;
}

export interface SyntheticProvider {
  id: string;
  name: string;
  npi: string;
  role: string;
  rotatingTeam: boolean;
  teamLabel?: string;
}

export interface SyntheticSlot {
  id: string;
  providerId: string;
  start: string;
  end: string;
  visitType: string;
  status: SlotStatus;
  leadTimeHours: number;
  location: string;
}

export interface SyntheticAppointment {
  id: string;
  patientId: string;
  providerId: string;
  slotId: string;
  status: AppointmentStatus;
  visitType: string;
  start: string;
  basedOn?: string;
  aiAssisted: boolean;
}

export interface SyntheticReferral {
  id: string;
  patientId: string;
  kind: 'intra-org' | 'cross-org';
  status: 'active' | 'missing' | 'arrived';
  specialty: string;
  source: 'ServiceRequest' | 'IHE-360X' | 'REF^I12';
}

export interface CoverageRecord {
  patientId: string;
  payer: string;
  memberId: string;
  active: boolean;
  plan: string;
  copayUsd: number;
  priorAuthRequired: boolean;
}

export interface IdentityInput {
  given: string;
  family: string;
  dob: string;
  zip: string;
  callerSuppliedPhone?: string;
}

export interface MatchCandidate {
  patientId: string;
  mrn: string;
  displayName: string;
  score: number;
  grade: MatchGrade;
}

export interface MatchResult {
  grade: MatchGrade;
  score: number;
  candidates: MatchCandidate[];
  selectedPatientId: string | null;
  autoMerged: false;
  createdNewRecord: false;
  escalateToHuman: boolean;
  himQueued: boolean;
  reason: string;
}

export interface HimQueueItem {
  id: string;
  createdAt: string;
  reason: string;
  candidateIds: string[];
  spokenIdentity: IdentityInput;
  status: 'open';
}

export interface AuditEventRecord {
  resourceType: 'AuditEvent';
  id: string;
  recorded: string;
  action: string;
  outcome: string;
  agent: string;
  entity: string;
  detail: Record<string, string | number | boolean | null>;
  aiAssisted: true;
}

export interface ProvenanceRecord {
  resourceType: 'Provenance';
  id: string;
  target: string;
  recorded: string;
  agent: string;
  activity: string;
  aiAssisted: true;
  zeroRetention: true;
}

export interface ConsentRecord {
  resourceType: 'Consent';
  id: string;
  patientId: string | null;
  status: 'active' | 'rejected';
  category: string;
  recorded: string;
  aiDisclosure: boolean;
  recordingDisclosed: boolean;
  language: LanguageCode;
}

export interface QuestionnaireResponseRecord {
  resourceType: 'QuestionnaireResponse';
  id: string;
  status: 'in-progress' | 'completed' | 'stopped';
  authored: string;
  subjectPatientId: string | null;
  aiAssisted: true;
  nonPortalRelease: true;
  autoExpireHours: number;
  items: Record<string, string>;
  nurseVerified: boolean;
}

export interface FhirCastNotification {
  timestamp: string;
  id: string;
  event: 'Patient-open';
  mode: HandoffMode;
  patientId: string;
  mrn: string;
  verified: true;
}

export interface WorkingMemory {
  callId: string;
  phase: CallPhase;
  utterances: string[];
  identityDraft: IdentityInput | null;
  intent: string | null;
  tier: IntentTier | null;
  selectedSlotId: string | null;
  notes: string[];
}

export interface DowntimeFlags {
  ehrApi: boolean;
  voiceGateway: boolean;
  eligibility: boolean;
}

export interface SmsRecap {
  channel: 'sms' | 'portal';
  to: string;
  body: string;
  sensitiveRoutedToPortal: boolean;
  tcpAConsent: boolean;
}

export interface PortalRecap {
  patientId: string;
  provider: string;
  npi: string;
  start: string;
  location: string;
  visitType: string;
  referralStatus: string;
  language: LanguageCode;
  preVisitForms: string[];
  clinicalDetails: string;
}

export interface SiuMessage {
  trigger: SiuTrigger;
  raw: string;
  zai: {
    setId: string;
    aiFlag: string;
    languageConsent: string;
    empiStatus: string;
    referralId: string;
    escalation: string;
    provenance: string;
  };
}

export interface BoundaryFinding {
  ok: boolean;
  errors: string[];
  warnings: string[];
}

export interface SessionSnapshot {
  callId: string;
  phase: CallPhase;
  syntheticBadge: string;
  disclosureText: string;
  language: LanguageCode;
  multilingualOptIn: boolean;
  consentRecorded: boolean;
  phiDisclosed: boolean;
  identityDraft: IdentityInput | null;
  match: MatchResult | null;
  otpSentTo: string | null;
  otpVerified: boolean;
  selectedPatientId: string | null;
  intent: string | null;
  tier: IntentTier | null;
  ragUsed: boolean;
  callbackQueued: boolean;
  bookingCreated: boolean;
  appointment: SyntheticAppointment | null;
  eligibilityChecked: boolean;
  eligibilityActive: boolean | null;
  referralStatus: string | null;
  siu: SiuMessage | null;
  x12: { inquiry270: string; response271: string; review278: string | null } | null;
  fhir: Record<string, unknown>;
  sms: SmsRecap | null;
  portal: PortalRecap | null;
  handoff: {
    mode: HandoffMode;
    fhirCast: FhirCastNotification | null;
    questionnaire: QuestionnaireResponseRecord | null;
    nursePrompt: string | null;
    chartCommitted: boolean;
  };
  memory: {
    active: boolean;
    bytes: number;
    working: WorkingMemory | null;
    purged: boolean;
    durableSource: 'ehr';
  };
  vendorRetainedPhiBytes: number;
  downtime: DowntimeFlags;
  failOpenDestination: string | null;
  messages: string[];
  interpreterRequired: boolean;
  himQueueSize: number;
}

export interface GateResult {
  id: number;
  name: string;
  standard: string;
  criterion: string;
  passed: boolean;
  evidence: string[];
}

export interface ConformanceReport {
  suite: string;
  generatedAt: string;
  syntheticOnly: true;
  passed: number;
  failed: number;
  total: 15;
  gates: GateResult[];
}

export interface StaffMember {
  id: string;
  name: string;
  role: 'front-desk' | 'triage-nurse';
  trained: boolean;
}

export interface ClinicStore {
  nowIso: string;
  patients: SyntheticPatient[];
  providers: SyntheticProvider[];
  slots: SyntheticSlot[];
  appointments: SyntheticAppointment[];
  referrals: SyntheticReferral[];
  coverage: CoverageRecord[];
  himQueue: HimQueueItem[];
  audit: AuditEventRecord[];
  provenance: ProvenanceRecord[];
  consents: ConsentRecord[];
  questionnaires: QuestionnaireResponseRecord[];
  siuLog: SiuMessage[];
  smsOutbox: SmsRecap[];
  portalRecaps: PortalRecap[];
  vendorRetained: string[];
  vendorCrossSessionMemory: Record<string, unknown>;
  staff: StaffMember[];
  thresholds: MatchThresholds;
  holdTtlMs: number;
  holds: Record<string, { slotId: string; callId: string; expiresAt: number }>;
  nextId: number;
}
