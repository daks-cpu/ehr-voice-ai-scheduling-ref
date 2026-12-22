import { aiSecurityLabel } from './audit';
import { findPatient, findProvider } from './synthetic';
import type {
  ClinicStore,
  HandoffMode,
  QuestionnaireResponseRecord,
  SyntheticAppointment,
  SyntheticPatient,
} from './types';

export function patientResource(patient: SyntheticPatient) {
  return {
    resourceType: 'Patient',
    id: patient.id,
    identifier: [{ system: 'urn:synthetic:mrn', value: patient.mrn }],
    name: [{ family: patient.family, given: [patient.given] }],
    birthDate: patient.dob,
    telecom: [{ system: 'phone', value: patient.phone, use: 'mobile' }],
    address: [{ postalCode: patient.zip }],
    communication: [
      {
        language: { coding: [{ system: 'urn:ietf:bcp:47', code: patient.communicationPreference }] },
        preferred: true,
      },
    ],
  };
}

export function slotResource(store: ClinicStore, slotId: string) {
  const slot = store.slots.find((item) => item.id === slotId);
  if (!slot) return null;
  return {
    resourceType: 'Slot',
    id: slot.id,
    status: slot.status,
    start: slot.start,
    end: slot.end,
    schedule: { reference: `Schedule/${slot.providerId}` },
    serviceType: [{ text: slot.visitType }],
  };
}

export function appointmentResource(store: ClinicStore, appointment: SyntheticAppointment) {
  const provider = findProvider(store, appointment.providerId);
  return {
    resourceType: 'Appointment',
    id: appointment.id,
    status: appointment.status,
    start: appointment.start,
    participant: [
      { actor: { reference: `Patient/${appointment.patientId}` }, status: 'accepted' },
      {
        actor: {
          reference: `PractitionerRole/${appointment.providerId}`,
          display: provider?.name,
          identifier: { system: 'http://hl7.org/fhir/sid/us-npi', value: provider?.npi },
        },
        status: 'accepted',
      },
    ],
    basedOn: appointment.basedOn ? [{ reference: `ServiceRequest/${appointment.basedOn}` }] : [],
    meta: appointment.aiAssisted ? { security: aiSecurityLabel() } : undefined,
  };
}

export function consentVsCommunication(store: ClinicStore, patientId: string) {
  const patient = findPatient(store, patientId);
  const consent = store.consents.filter((item) => item.patientId === patientId).at(-1) ?? null;
  return {
    communicationPreference: patient
      ? {
          resource: 'Patient.communication',
          language: patient.communicationPreference,
          note: 'Durable language preference lives in demographics / Patient.communication.',
        }
      : null,
    legalConsent: consent
      ? {
          resource: 'Consent',
          status: consent.status,
          category: consent.category,
          note: 'Explicit legal consent is logged in FHIR Consent and AuditEvent, not as a demographic preference.',
        }
      : null,
  };
}

export function buildQuestionnaireResponse(params: {
  id: string;
  authored: string;
  patientId: string | null;
  reason: string;
  redFlag: string;
  language: string;
  empiStatus: string;
  personalNote: string;
}): QuestionnaireResponseRecord {
  return {
    resourceType: 'QuestionnaireResponse',
    id: params.id,
    status: 'in-progress',
    authored: params.authored,
    subjectPatientId: params.patientId,
    aiAssisted: true,
    nonPortalRelease: true,
    autoExpireHours: 72,
    nurseVerified: false,
    items: {
      reasonForCalling: params.reason,
      redFlagTrigger: params.redFlag,
      languagePreference: params.language,
      empiVerificationStatus: params.empiStatus,
      personalNote: params.personalNote,
    },
  };
}

export function questionnaireFhir(record: QuestionnaireResponseRecord) {
  return {
    resourceType: 'QuestionnaireResponse',
    id: record.id,
    status: record.status,
    authored: record.authored,
    subject: record.subjectPatientId ? { reference: `Patient/${record.subjectPatientId}` } : undefined,
    meta: {
      security: aiSecurityLabel(),
      tag: [
        { code: 'non-portal-release', display: 'Do not release to patient portal before clinician sign-off' },
        { code: 'auto-expire', display: `Auto-expire after ${record.autoExpireHours} hours if unverified` },
      ],
    },
    item: Object.entries(record.items).map(([linkId, answer]) => ({
      linkId,
      answer: [{ valueString: answer }],
    })),
  };
}

export function fhirCastPatientOpen(params: {
  id: string;
  timestamp: string;
  mode: HandoffMode;
  patientId: string;
  mrn: string;
}) {
  return {
    timestamp: params.timestamp,
    id: params.id,
    event: {
      'hub.topic': 'synthetic-obgyn-nurse-desktop',
      'hub.event': 'Patient-open',
      context: [
        {
          key: 'patient',
          resource: { resourceType: 'Patient', id: params.patientId, identifier: params.mrn },
        },
      ],
    },
    fallbackMode: params.mode,
  };
}

export function resourceHasAiast(resource: { meta?: { security?: Array<{ code?: string }> } } | null): boolean {
  return Boolean(resource?.meta?.security?.some((label) => label.code === 'AIAST'));
}
