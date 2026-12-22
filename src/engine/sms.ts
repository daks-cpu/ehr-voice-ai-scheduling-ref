import { findProvider } from './synthetic';
import type { ClinicStore, PortalRecap, SmsRecap, SyntheticAppointment, SyntheticPatient } from './types';

export function buildRecaps(
  store: ClinicStore,
  patient: SyntheticPatient,
  appointment: SyntheticAppointment,
  referralStatus: string,
): { sms: SmsRecap | null; portal: PortalRecap } {
  const provider = findProvider(store, appointment.providerId);
  const providerLabel = provider?.rotatingTeam
    ? provider.teamLabel ?? provider.name
    : provider?.name ?? 'Unknown provider';
  const portal: PortalRecap = {
    patientId: patient.id,
    provider: providerLabel,
    npi: provider?.npi ?? '',
    start: appointment.start,
    location: store.slots.find((slot) => slot.id === appointment.slotId)?.location ?? 'Clinic',
    visitType: appointment.visitType,
    referralStatus,
    language: patient.communicationPreference,
    preVisitForms: ['Synthetic intake questionnaire', 'Synthetic consent for visit'],
    clinicalDetails: `Visit type ${appointment.visitType}; referral ${referralStatus}. Sensitive specialty details remain in the secure portal.`,
  };
  store.portalRecaps.push(portal);

  if (!patient.smsConsent) {
    return { sms: null, portal };
  }

  const sms: SmsRecap = {
    channel: 'sms',
    to: patient.phone,
    tcpAConsent: true,
    sensitiveRoutedToPortal: true,
    body: `Lakeside Synthetic Clinic: visit with ${providerLabel} on ${appointment.start} at ${portal.location}. Reply STOP to opt out. Forms and clinical details are in your secure portal.`,
  };
  store.smsOutbox.push(sms);
  return { sms, portal };
}

export function smsContainsSensitiveClinicalDetail(body: string): boolean {
  return /prenatal|pregnan|headache|preeclamp|postpartum|referral SR-/i.test(body);
}
