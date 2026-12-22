import { SYNTHETIC_NOW_ISO } from './clock';
import type {
  ClinicStore,
  CoverageRecord,
  MatchThresholds,
  StaffMember,
  SyntheticAppointment,
  SyntheticPatient,
  SyntheticProvider,
  SyntheticReferral,
  SyntheticSlot,
} from './types';

export const SYNTHETIC_BADGE = 'SYNTHETIC DATA ONLY — NO REAL PHI';

export const DEFAULT_THRESHOLDS: MatchThresholds = {
  certain: 0.9,
  probable: 0.75,
  possible: 0.55,
};

export const SYNTHETIC_PATIENTS: SyntheticPatient[] = [
  {
    id: 'syn-pat-001',
    mrn: 'SYN-MRN-1001',
    family: 'Alvarez',
    given: 'Maya',
    dob: '1994-03-12',
    zip: '06901',
    phone: '+15550101',
    language: 'en',
    smsConsent: true,
    pregnant: true,
    sandboxOtp: '482193',
    communicationPreference: 'en',
  },
  {
    id: 'syn-pat-002',
    mrn: 'SYN-MRN-1002',
    family: 'Shah',
    given: 'Priya',
    dob: '1988-07-22',
    zip: '06902',
    phone: '+15550102',
    language: 'es',
    smsConsent: true,
    pregnant: false,
    sandboxOtp: '715024',
    communicationPreference: 'es',
  },
  {
    id: 'syn-pat-003',
    mrn: 'SYN-MRN-1003',
    family: 'Okonkwo',
    given: 'Amina',
    dob: '1991-11-04',
    zip: '06905',
    phone: '+15550103',
    language: 'en',
    smsConsent: false,
    pregnant: false,
    sandboxOtp: '390661',
    communicationPreference: 'en',
  },
  {
    id: 'syn-pat-dup-a',
    mrn: 'SYN-MRN-2001',
    family: 'Chen',
    given: 'Jennifer',
    dob: '1986-05-18',
    zip: '06903',
    phone: '+15550201',
    language: 'en',
    smsConsent: true,
    pregnant: false,
    sandboxOtp: '111111',
    communicationPreference: 'en',
  },
  {
    id: 'syn-pat-dup-b',
    mrn: 'SYN-MRN-2002',
    family: 'Chen',
    given: 'Jenny',
    dob: '1986-05-18',
    zip: '06903',
    phone: '+15550202',
    language: 'en',
    smsConsent: true,
    pregnant: false,
    sandboxOtp: '222222',
    communicationPreference: 'en',
  },
  {
    id: 'syn-pat-004',
    mrn: 'SYN-MRN-1004',
    family: 'Brooks',
    given: 'Lena',
    dob: '1990-01-29',
    zip: '06904',
    phone: '+15550104',
    language: 'en',
    smsConsent: true,
    pregnant: false,
    sandboxOtp: '864209',
    communicationPreference: 'en',
  },
];

export const SYNTHETIC_PROVIDERS: SyntheticProvider[] = [
  {
    id: 'syn-prac-001',
    name: 'Dr. Elena Vasquez',
    npi: '1999900001',
    role: 'Obstetrics and Gynecology',
    rotatingTeam: false,
  },
  {
    id: 'syn-prac-002',
    name: 'Dr. Marcus Hale',
    npi: '1999900002',
    role: 'Obstetrics and Gynecology',
    rotatingTeam: false,
  },
  {
    id: 'syn-prac-team',
    name: 'OB/GYN Clinic Care Team',
    npi: '1999900099',
    role: 'Rotating care team',
    rotatingTeam: true,
    teamLabel: 'Rotating OB/GYN clinic care team',
  },
];

export const SYNTHETIC_SLOTS: SyntheticSlot[] = [
  {
    id: 'syn-slot-late',
    providerId: 'syn-prac-001',
    start: '2026-12-22T14:00:00-05:00',
    end: '2026-12-22T14:30:00-05:00',
    visitType: 'prenatal',
    status: 'busy',
    leadTimeHours: 0,
    location: 'Lakeside Synthetic OB/GYN Clinic',
  },
  {
    id: 'syn-slot-001',
    providerId: 'syn-prac-001',
    start: '2026-12-23T09:00:00-05:00',
    end: '2026-12-23T09:30:00-05:00',
    visitType: 'prenatal',
    status: 'free',
    leadTimeHours: 12,
    location: 'Lakeside Synthetic OB/GYN Clinic',
  },
  {
    id: 'syn-slot-002',
    providerId: 'syn-prac-001',
    start: '2026-12-23T10:00:00-05:00',
    end: '2026-12-23T10:30:00-05:00',
    visitType: 'gynecology',
    status: 'free',
    leadTimeHours: 12,
    location: 'Lakeside Synthetic OB/GYN Clinic',
  },
  {
    id: 'syn-slot-003',
    providerId: 'syn-prac-002',
    start: '2026-12-23T11:00:00-05:00',
    end: '2026-12-23T11:30:00-05:00',
    visitType: 'gynecology',
    status: 'free',
    leadTimeHours: 12,
    location: 'Lakeside Synthetic OB/GYN Clinic',
  },
  {
    id: 'syn-slot-004',
    providerId: 'syn-prac-team',
    start: '2026-12-24T13:00:00-05:00',
    end: '2026-12-24T13:30:00-05:00',
    visitType: 'postpartum',
    status: 'free',
    leadTimeHours: 24,
    location: 'Lakeside Synthetic OB/GYN Clinic',
  },
  {
    id: 'syn-slot-too-soon',
    providerId: 'syn-prac-001',
    start: '2026-12-22T16:00:00-05:00',
    end: '2026-12-22T16:30:00-05:00',
    visitType: 'gynecology',
    status: 'free',
    leadTimeHours: 24,
    location: 'Lakeside Synthetic OB/GYN Clinic',
  },
];

export const SYNTHETIC_APPOINTMENTS: SyntheticAppointment[] = [
  {
    id: 'syn-appt-late',
    patientId: 'syn-pat-001',
    providerId: 'syn-prac-001',
    slotId: 'syn-slot-late',
    status: 'booked',
    visitType: 'prenatal',
    start: '2026-12-22T14:00:00-05:00',
    aiAssisted: false,
  },
  {
    id: 'syn-appt-protocol',
    patientId: 'syn-pat-003',
    providerId: 'syn-prac-002',
    slotId: 'syn-slot-003',
    status: 'fulfilled',
    visitType: 'gynecology',
    start: '2026-12-18T11:00:00-05:00',
    aiAssisted: false,
  },
];

export const SYNTHETIC_REFERRALS: SyntheticReferral[] = [
  {
    id: 'SR-90421',
    patientId: 'syn-pat-001',
    kind: 'intra-org',
    status: 'active',
    specialty: 'Maternal-Fetal Medicine',
    source: 'ServiceRequest',
  },
  {
    id: 'SR-90488',
    patientId: 'syn-pat-002',
    kind: 'intra-org',
    status: 'active',
    specialty: 'Gynecology',
    source: 'ServiceRequest',
  },
  {
    id: 'XREF-360X-PENDING',
    patientId: 'syn-pat-004',
    kind: 'cross-org',
    status: 'missing',
    specialty: 'Gynecology',
    source: 'IHE-360X',
  },
];

export const SYNTHETIC_COVERAGE: CoverageRecord[] = [
  {
    patientId: 'syn-pat-001',
    payer: 'Synthetic Community Health Plan',
    memberId: 'SYN-MEM-1001',
    active: true,
    plan: 'PPO',
    copayUsd: 25,
    priorAuthRequired: false,
  },
  {
    patientId: 'syn-pat-002',
    payer: 'Synthetic Community Health Plan',
    memberId: 'SYN-MEM-1002',
    active: true,
    plan: 'HMO',
    copayUsd: 15,
    priorAuthRequired: true,
  },
  {
    patientId: 'syn-pat-003',
    payer: 'Synthetic Community Health Plan',
    memberId: 'SYN-MEM-1003',
    active: true,
    plan: 'PPO',
    copayUsd: 25,
    priorAuthRequired: false,
  },
  {
    patientId: 'syn-pat-004',
    payer: 'Synthetic Community Health Plan',
    memberId: 'SYN-MEM-1004',
    active: false,
    plan: 'PPO',
    copayUsd: 0,
    priorAuthRequired: false,
  },
  {
    patientId: 'syn-pat-dup-a',
    payer: 'Synthetic Community Health Plan',
    memberId: 'SYN-MEM-2001',
    active: true,
    plan: 'PPO',
    copayUsd: 25,
    priorAuthRequired: false,
  },
];

export const SYNTHETIC_STAFF: StaffMember[] = [
  { id: 'staff-fd-1', name: 'Jordan Hale (synthetic front desk)', role: 'front-desk', trained: false },
  { id: 'staff-fd-2', name: 'Riley Cho (synthetic front desk)', role: 'front-desk', trained: false },
  { id: 'staff-rn-1', name: 'Samira Patel, RN (synthetic triage)', role: 'triage-nurse', trained: false },
  { id: 'staff-rn-2', name: 'Chris Nguyen, RN (synthetic triage)', role: 'triage-nurse', trained: false },
];

export const ASR_PRESETS = [
  {
    id: 'accent-alvarez',
    label: 'Accent: Maya Alvares',
    given: 'Maya',
    family: 'Alvares',
    dob: '1994-03-12',
    zip: '06901',
  },
  {
    id: 'phonetic-shah',
    label: 'Phonetic: Pree-ya Shaw',
    given: 'Pree-ya',
    family: 'Shaw',
    dob: '1988-07-22',
    zip: '06902',
  },
  {
    id: 'typo-okonkwo',
    label: 'Typo: Ameena Okonkwo',
    given: 'Ameena',
    family: 'Okonkwo',
    dob: '1991-11-04',
    zip: '06905',
  },
  {
    id: 'duplicate-chen',
    label: 'Duplicate risk: Jennifer Chen',
    given: 'Jennifer',
    family: 'Chen',
    dob: '1986-05-18',
    zip: '06903',
  },
] as const;

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export function createClinic(thresholds: MatchThresholds = DEFAULT_THRESHOLDS): ClinicStore {
  return {
    nowIso: SYNTHETIC_NOW_ISO,
    patients: clone(SYNTHETIC_PATIENTS),
    providers: clone(SYNTHETIC_PROVIDERS),
    slots: clone(SYNTHETIC_SLOTS),
    appointments: clone(SYNTHETIC_APPOINTMENTS),
    referrals: clone(SYNTHETIC_REFERRALS),
    coverage: clone(SYNTHETIC_COVERAGE),
    himQueue: [],
    audit: [],
    provenance: [],
    consents: [],
    questionnaires: [],
    siuLog: [],
    smsOutbox: [],
    portalRecaps: [],
    vendorRetained: [],
    vendorCrossSessionMemory: {},
    staff: clone(SYNTHETIC_STAFF),
    thresholds: { ...thresholds },
    holdTtlMs: 5 * 60 * 1000,
    holds: {},
    nextId: 1,
  };
}

export function nextResourceId(store: ClinicStore, prefix: string): string {
  const id = `${prefix}-${String(store.nextId).padStart(4, '0')}`;
  store.nextId += 1;
  return id;
}

export function findPatient(store: ClinicStore, id: string): SyntheticPatient | undefined {
  return store.patients.find((patient) => patient.id === id);
}

export function findProvider(store: ClinicStore, id: string): SyntheticProvider | undefined {
  return store.providers.find((provider) => provider.id === id);
}
