import type { IntentTier } from './types';

export interface IntentClassification {
  tier: IntentTier;
  intent: string;
  redFlag: boolean;
  protocolFaq: boolean;
  costOrConsent: boolean;
  ragAllowed: boolean;
}

const RED_FLAG = /(headache|visual change|vision change|seeing spots|severe headache|preeclamp|heavy bleeding|chest pain)/i;
const PROTOCOL = /(exercis|workout|resume activity|after my visit|discharge)/i;
const COST = /(insurance|cover|copay|cost|out[- ]of[- ]pocket|prior auth)/i;
const CONSENT = /(consent|agree to record|permission)/i;
const LATE = /(late|15 minutes|running behind)/i;
const RESCHEDULE = /(reschedule|change (my )?appointment|move (my )?visit)/i;
const REFERRAL = /(referral|referred|360x|specialist)/i;

export function classifyIntent(utterance: string): IntentClassification {
  if (RED_FLAG.test(utterance)) {
    return {
      tier: 3,
      intent: 'clinical-red-flag',
      redFlag: true,
      protocolFaq: false,
      costOrConsent: false,
      ragAllowed: false,
    };
  }
  if (PROTOCOL.test(utterance)) {
    return {
      tier: 2,
      intent: 'protocol-faq',
      redFlag: false,
      protocolFaq: true,
      costOrConsent: false,
      ragAllowed: true,
    };
  }
  if (COST.test(utterance) || CONSENT.test(utterance)) {
    return {
      tier: 2,
      intent: COST.test(utterance) ? 'eligibility-cost' : 'consent-discussion',
      redFlag: false,
      protocolFaq: false,
      costOrConsent: true,
      ragAllowed: false,
    };
  }
  if (REFERRAL.test(utterance)) {
    return {
      tier: 2,
      intent: 'referral-check',
      redFlag: false,
      protocolFaq: false,
      costOrConsent: false,
      ragAllowed: false,
    };
  }
  if (LATE.test(utterance)) {
    return {
      tier: 1,
      intent: 'running-late',
      redFlag: false,
      protocolFaq: false,
      costOrConsent: false,
      ragAllowed: false,
    };
  }
  if (RESCHEDULE.test(utterance)) {
    return {
      tier: 1,
      intent: 'routine-reschedule',
      redFlag: false,
      protocolFaq: false,
      costOrConsent: false,
      ragAllowed: false,
    };
  }
  return {
    tier: 1,
    intent: 'routine-logistics',
    redFlag: false,
    protocolFaq: false,
    costOrConsent: false,
    ragAllowed: false,
  };
}

export const APPROVED_PROTOCOL_FAQ =
  'Clinic-approved protocol: after an uncomplicated gynecologic visit, light walking may resume within 24 hours. Strenuous exercise waits for clinician clearance. This answer is bound to the verified visit protocol only.';
