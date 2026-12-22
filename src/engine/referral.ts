import { writeAudit } from './audit';
import type { ClinicStore, SyntheticReferral } from './types';

export function checkIntraOrgReferral(
  store: ClinicStore,
  patientId: string,
): { linked: boolean; referral: SyntheticReferral | null; message: string } {
  const referral = store.referrals.find(
    (item) => item.patientId === patientId && item.kind === 'intra-org' && item.status === 'active',
  );
  writeAudit(store, 'R', referral ? '0' : '4', 'ServiceRequest', {
    patientId,
    referralId: referral?.id ?? null,
    linked: Boolean(referral),
  });
  if (!referral) {
    return {
      linked: false,
      referral: null,
      message: 'No active intra-system ServiceRequest found for this patient.',
    };
  }
  return {
    linked: true,
    referral,
    message: `Intra-system referral ${referral.id} will bind to Appointment.basedOn.`,
  };
}

export function checkCrossOrgReferral(
  store: ClinicStore,
  patientId: string,
): { arrived: boolean; referral: SyntheticReferral | null; message: string } {
  const referral = store.referrals.find(
    (item) => item.patientId === patientId && item.kind === 'cross-org',
  );
  const arrived = referral?.status === 'arrived';
  writeAudit(store, 'R', arrived ? '0' : '4', 'IHE-360X', {
    patientId,
    referralId: referral?.id ?? null,
    arrived,
    source: referral?.source ?? 'IHE-360X',
  });
  if (!referral || !arrived) {
    return {
      arrived: false,
      referral: referral ?? null,
      message:
        'Cross-organization referral has not arrived via IHE 360X / REF^I12. The agent will not promise to attach an order that is not yet in the system.',
    };
  }
  return {
    arrived: true,
    referral,
    message: `Cross-organization referral ${referral.id} has arrived and can be acknowledged.`,
  };
}
