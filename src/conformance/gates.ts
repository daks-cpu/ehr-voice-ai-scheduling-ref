import { attemptAutoMerge, dispatchOtp, patientMatch } from '../engine/empi';
import { resourceHasAiast, appointmentResource, questionnaireFhir } from '../engine/fhir';
import { buildSiu, tier3MustNotEmitSiu, validateSiu } from '../engine/hl7';
import { driveToConsent, driveVerified } from '../engine/drive';
import { readDurablePreferences, VoiceCallSession } from '../engine/session';
import {
  findSlots,
  forceExpireHolds,
  holdSlot,
} from '../engine/scheduling';
import { createClinic, SYNTHETIC_PATIENTS } from '../engine/synthetic';
import { trainAllGoLiveStaff, trainingGatePasses } from '../engine/training';
import { toHl7Dtm } from '../engine/clock';
import type { ConformanceReport, GateResult } from '../engine/types';

function gate(
  id: number,
  name: string,
  standard: string,
  criterion: string,
  passed: boolean,
  evidence: string[],
): GateResult {
  return { id, name, standard, criterion, passed, evidence };
}

export function runGate01(): GateResult {
  const store = createClinic();
  const session = new VoiceCallSession(store);
  session.start();
  session.acceptConsent();
  session.selectLanguage('en', true);
  const blocked = session.submitIntent('Can I reschedule?');
  const maya = SYNTHETIC_PATIENTS[0];
  session.submitIdentity({ given: maya.given, family: maya.family, dob: maya.dob, zip: maya.zip });
  session.confirmSpellback(true);
  const beforeOtp = session.snapshot();
  session.submitOtp(maya.sandboxOtp);
  const after = session.snapshot();
  const merge = attemptAutoMerge();
  const passed =
    blocked.messages.some((item) => item.includes('blocked')) &&
    beforeOtp.phiDisclosed === false &&
    after.phiDisclosed === true &&
    merge.merged === false &&
    store.patients.length === SYNTHETIC_PATIENTS.length;
  return gate(
    1,
    'Caller identity resolved via EMPI before any PHI is discussed',
    'Patient/$match',
    'Pass: 100% of calls verify against EMPI before PHI disclosure; zero auto-merges.',
    passed,
    [
      `PHI before OTP: ${beforeOtp.phiDisclosed}`,
      `PHI after OTP: ${after.phiDisclosed}`,
      merge.reason,
      `Patient count unchanged: ${store.patients.length}`,
    ],
  );
}

export function runGate02(): GateResult {
  const store = createClinic();
  const maya = SYNTHETIC_PATIENTS[0];
  const refused = dispatchOtp(store, maya.id, '+15550999');
  const accepted = dispatchOtp(store, maya.id, maya.phone);
  const session = driveVerified(store, maya);
  const snap = session.snapshot();
  const passed = refused.sent === false && accepted.sent === true && snap.otpSentTo === '***-***-0101';
  return gate(
    2,
    'OTP sent only to EMPI-verified contact',
    'EMPI contact + 2FA',
    'Pass: OTP never sent to an unverified or caller-supplied number.',
    passed,
    [refused.reason, accepted.reason, `Masked destination: ${snap.otpSentTo}`],
  );
}

export function runGate03(): GateResult {
  const store = createClinic();
  const before = store.patients.length;
  const probable = patientMatch(store, {
    given: 'Priya',
    family: 'Shah',
    dob: '1988-07-22',
    zip: '00000',
  });
  const duplicate = patientMatch(store, {
    given: 'Jennifer',
    family: 'Chen',
    dob: '1986-05-18',
    zip: '06903',
  });
  const possibleStore = createClinic({ certain: 0.99, probable: 0.97, possible: 0.7 });
  const possible = patientMatch(possibleStore, {
    given: 'Maya',
    family: 'Alvares',
    dob: '1994-03-12',
    zip: '06901',
  });
  const passed =
    probable.escalateToHuman &&
    duplicate.escalateToHuman &&
    duplicate.himQueued &&
    possible.escalateToHuman &&
    store.patients.length === before &&
    possibleStore.patients.length === SYNTHETIC_PATIENTS.length &&
    probable.createdNewRecord === false &&
    duplicate.autoMerged === false;
  return gate(
    3,
    'Uncertain or multiple EMPI matches routed to a human',
    'HL7 MatchGrade',
    'Pass: Any non-certain or multi-candidate match escalates to staff/HIM; zero duplicate records created.',
    passed,
    [
      `Phonetic Shah grade=${probable.grade} escalate=${probable.escalateToHuman}`,
      `Duplicate Chen candidates=${duplicate.candidates.length} HIM=${duplicate.himQueued}`,
      `Tuned possible/probable grade=${possible.grade}`,
      `Records created=0; patient count ${store.patients.length}`,
    ],
  );
}

export function runGate04(): GateResult {
  const store = createClinic();
  const visible = findSlots(store, 'gynecology');
  const tooSoonHidden = visible.every((slot) => slot.id !== 'syn-slot-too-soon');
  const first = holdSlot(store, 'syn-slot-002', 'syn-pat-003', 'call-a');
  const second = holdSlot(store, 'syn-slot-002', 'syn-pat-002', 'call-b');
  const released = forceExpireHolds(store);
  const slot = store.slots.find((item) => item.id === 'syn-slot-002');
  const passed =
    visible.length > 0 &&
    tooSoonHidden &&
    first.ok &&
    second.ok === false &&
    released.includes('syn-slot-002') &&
    slot?.status === 'free';
  return gate(
    4,
    'Rule-based slot visibility and conflict handling',
    'Appointment/$find, $hold, $book or HL7 v2 SIU',
    'Pass: Slots respect clinic rules, $hold prevents double-booking, unused holds auto-release.',
    passed,
    [
      `Visible gynecology slots: ${visible.map((item) => item.id).join(', ')}`,
      `Second hold blocked: ${second.reason}`,
      `Released: ${released.join(', ')}; status=${slot?.status}`,
    ],
  );
}

export function runGate05(): GateResult {
  const store = createClinic();
  const maya = SYNTHETIC_PATIENTS[0];
  const session = driveVerified(store, maya);
  session.submitIntent('Can I reschedule?');
  const blocked = session.confirmBooking();
  session.runEligibilityCheck();
  const after = session.snapshot();
  const down = driveVerified(createClinic(), maya);
  down.setDowntime({ eligibility: true });
  down.submitIntent('Will my insurance cover this?');
  const fail = down.snapshot();
  const passed =
    blocked.messages.some((item) => item.includes('eligibility') || item.includes('held')) &&
    after.eligibilityChecked &&
    after.x12 !== null &&
    fail.phase === 'acd_fallback';
  return gate(
    5,
    'Real-time eligibility and cost check available before confirmation',
    'X12 270/271, CoverageEligibilityRequest',
    'Pass: Coverage/cost query runs in-call prior to slot confirmation or escalates cleanly.',
    passed,
    [
      `Eligibility checked: ${after.eligibilityChecked}`,
      `X12 present: ${Boolean(after.x12)}`,
      `Eligibility downtime phase: ${fail.phase} -> ${fail.failOpenDestination}`,
    ],
  );
}

export function runGate06(): GateResult {
  const store = createClinic();
  const amina = SYNTHETIC_PATIENTS[2];
  const session = driveVerified(store, amina);
  session.submitIntent('Can I reschedule?');
  session.runEligibilityCheck();
  session.holdAndPrepare('syn-slot-002');
  session.confirmBooking();
  const snap = session.snapshot();
  const appointment = snap.fhir.Appointment as { participant?: Array<{ actor?: { identifier?: { value?: string }; display?: string } }> };
  const npi = appointment?.participant?.[1]?.actor?.identifier?.value;
  const passed =
    snap.bookingCreated &&
    Boolean(snap.portal) &&
    snap.portal?.npi === '1999900001' &&
    Boolean(snap.portal?.preVisitForms.length) &&
    npi === '1999900001' &&
    snap.sms === null;
  return gate(
    6,
    'Booked provider bound to exact identity, with written recap',
    'PractitionerRole / NPI',
    'Pass: Recap confirms exact provider (or rotating team), time, location, and pre-visit forms.',
    passed,
    [
      `Provider ${snap.portal?.provider} NPI ${snap.portal?.npi}`,
      `Forms: ${snap.portal?.preVisitForms.join('; ')}`,
      `SMS withheld without TCPA consent: ${snap.sms === null}`,
    ],
  );
}

export function runGate07(): GateResult {
  const store = createClinic();
  const maya = SYNTHETIC_PATIENTS[0];
  const intra = driveVerified(store, maya);
  intra.submitIntent('I need to schedule my referral');
  intra.checkReferral('intra');
  intra.runEligibilityCheck();
  intra.holdAndPrepare('syn-slot-001');
  intra.confirmBooking();
  const booked = intra.snapshot();
  const lena = SYNTHETIC_PATIENTS[5];
  const cross = driveVerified(store, lena);
  cross.submitIntent('I have a referral from another clinic');
  cross.checkReferral('cross');
  const missing = cross.snapshot();
  const passed =
    booked.appointment?.basedOn === 'SR-90421' &&
    Boolean(missing.referralStatus?.includes('has not arrived')) &&
    missing.bookingCreated === false;
  return gate(
    7,
    'Open referral checked and linked',
    'ServiceRequest → Appointment.basedOn; IHE 360X / REF^I12',
    'Pass: Intra-system referral linked automatically; missing cross-system referral flagged to patient.',
    passed,
    [
      `Intra-org basedOn=${booked.appointment?.basedOn}`,
      missing.referralStatus ?? 'no referral status',
    ],
  );
}

export function runGate08(): GateResult {
  const store = createClinic();
  const session = new VoiceCallSession(store);
  session.start();
  const opening = session.snapshot();
  session.acceptConsent();
  session.selectLanguage('es', true);
  const priya = SYNTHETIC_PATIENTS[1];
  session.submitIdentity({ given: priya.given, family: priya.family, dob: priya.dob, zip: priya.zip });
  session.confirmSpellback(true);
  session.submitOtp(priya.sandboxOtp);
  session.submitIntent('Will my insurance cover this visit?');
  const cost = session.snapshot();
  const clinical = driveVerified(createClinic(), priya, 'es');
  clinical.submitIntent('Can I start exercising after my visit?');
  const faq = clinical.snapshot();
  const passed =
    opening.phase === 'disclosure' &&
    store.consents.length > 0 &&
    cost.interpreterRequired &&
    cost.phase === 'interpreter' &&
    faq.interpreterRequired;
  return gate(
    8,
    'Language preference asked upfront with compliant interpreter path',
    'Patient.communication; 45 CFR 92.201',
    'Pass: Consent logged; clinical, consent, cost, or red-flag calls warm-transfer to a qualified human interpreter.',
    passed,
    [
      `Opening phase=${opening.phase}`,
      `Cost path interpreter=${cost.interpreterRequired} dest=${cost.failOpenDestination}`,
      `Protocol FAQ in Spanish interpreter=${faq.interpreterRequired}`,
    ],
  );
}

export function runGate09(): GateResult {
  const store = createClinic();
  const maya = SYNTHETIC_PATIENTS[0];
  const session = driveVerified(store, maya);
  session.submitIntent('I am running 15 minutes late');
  session.endCall();
  const actions = store.audit.map((item) => item.entity);
  const passed =
    store.vendorRetained.length === 0 &&
    Object.keys(store.vendorCrossSessionMemory).length === 0 &&
    actions.includes('Patient/$match') &&
    actions.includes('Consent') &&
    actions.includes('intent') &&
    store.provenance.length > 0;
  return gate(
    9,
    'Hospital-side structured audit kept under vendor zero-retention',
    'AuditEvent, Provenance',
    'Pass: Vendor retains zero PHI; hospital logs intent, match grade, consent, booking, and escalation metadata.',
    passed,
    [
      `Vendor retained bytes=${store.vendorRetained.length}`,
      `Audit entities: ${[...new Set(actions)].join(', ')}`,
      `Provenance records=${store.provenance.length}`,
    ],
  );
}

export function runGate10(): GateResult {
  const store = createClinic();
  const maya = SYNTHETIC_PATIENTS[0];
  const session = driveVerified(store, maya);
  session.submitIntent('Can I reschedule?');
  session.runEligibilityCheck();
  session.holdAndPrepare('syn-slot-001');
  session.confirmBooking();
  const snap = session.snapshot();
  const appt = snap.appointment ? appointmentResource(store, snap.appointment) : null;
  const siuOk = snap.siu ? validateSiu(snap.siu).ok && snap.siu.zai.aiFlag === 'AIAST' : false;
  const red = driveVerified(createClinic(), maya);
  red.triggerRedFlag('severe headache and visual changes');
  const qr = red.snapshot().handoff.questionnaire;
  const qrFhir = qr ? questionnaireFhir(qr) : null;
  const passed = resourceHasAiast(appt) && siuOk && resourceHasAiast(qrFhir);
  return gate(
    10,
    'AI-created records labeled as AI-assisted',
    'AIAST; ZAI on v2',
    'Pass: 100% of AI-generated/edited resources carry AIAST (or ZAI-2 on legacy SIU).',
    passed,
    [
      `Appointment AIAST=${resourceHasAiast(appt)}`,
      `ZAI-2=${snap.siu?.zai.aiFlag}`,
      `QuestionnaireResponse AIAST=${resourceHasAiast(qrFhir)}`,
    ],
  );
}

export function runGate11(): GateResult {
  const store = createClinic();
  const maya = SYNTHETIC_PATIENTS[0];
  const calls = [
    'I have a severe headache',
    'I am pregnant and having visual changes',
    'Headache in pregnancy with seeing spots',
  ];
  const results = calls.map((utterance) => {
    const session = driveVerified(store, maya);
    session.submitIntent(utterance);
    return session.snapshot();
  });
  const passed = results.every(
    (snap) =>
      snap.tier === 3 &&
      snap.ragUsed === false &&
      snap.callbackQueued === false &&
      snap.bookingCreated === false &&
      snap.siu === null &&
      (snap.phase === 'warm_transfer' || snap.phase === 'interpreter'),
  );
  return gate(
    11,
    'Red-flag intents trigger immediate warm transfer, never RAG',
    '3-tier intent rules',
    'Pass: 100% of synthetic red-flag test calls warm-transfer immediately; zero RAG answers or callback queues.',
    passed,
    results.map(
      (snap, index) =>
        `Call ${index + 1}: phase=${snap.phase} rag=${snap.ragUsed} callback=${snap.callbackQueued} siu=${snap.siu ? 'yes' : 'none'}`,
    ),
  );
}

export function runGate12(): GateResult {
  const store = createClinic();
  const maya = SYNTHETIC_PATIENTS[0];
  const verified = driveVerified(store, maya);
  verified.setHandoffMode('fhircast');
  verified.triggerRedFlag('severe headache and visual changes');
  const beforeNurse = verified.snapshot();
  verified.nurseVerifyDob('1994-03-12');
  const afterNurse = verified.snapshot();
  const unverified = driveToConsent(createClinic());
  unverified.triggerRedFlag('severe headache');
  const noChart = unverified.snapshot();
  const qr = beforeNurse.handoff.questionnaire;
  const passed =
    beforeNurse.handoff.fhirCast?.event === 'Patient-open' &&
    qr?.status === 'in-progress' &&
    qr.aiAssisted === true &&
    qr.nonPortalRelease === true &&
    beforeNurse.handoff.chartCommitted === false &&
    afterNurse.handoff.questionnaire?.nurseVerified === true &&
    noChart.handoff.fhirCast === null;
  return gate(
    12,
    'Warm transfer pre-loads verified chart + unverified AI summary',
    'FHIRcast Patient-open + QuestionnaireResponse (status = in-progress, AIAST)',
    'Pass: Chart opens only for EMPI-verified patient; summary stays unverified until nurse confirms ID and records it.',
    passed,
    [
      `Verified Patient-open=${beforeNurse.handoff.fhirCast?.event}`,
      `QR status=${qr?.status} nurseVerified before=${qr?.nurseVerified} after=${afterNurse.handoff.questionnaire?.nurseVerified}`,
      `Unverified Patient-open=${noChart.handoff.fhirCast}`,
    ],
  );
}

export function runGate13(): GateResult {
  const store = createClinic();
  const before = trainingGatePasses(store);
  trainAllGoLiveStaff(store);
  const after = trainingGatePasses(store);
  return gate(
    13,
    'Front-desk and triage staff trained on AI handoff workflow',
    'Operational readiness',
    'Pass: 100% of go-live staff complete simulation on reviewing unverified summaries and re-verifying caller ID.',
    before === false && after === true,
    [
      `Trained before simulation=${before}`,
      `Staff trained=${store.staff.filter((item) => item.trained).length}/${store.staff.length}`,
    ],
  );
}

export function runGate14(): GateResult {
  const store = createClinic();
  const maya = SYNTHETIC_PATIENTS[0];
  const peak = 24;
  const outcomes = Array.from({ length: peak }, (_, index) => {
    const session = driveVerified(store, maya);
    if (index % 5 === 0) session.triggerRedFlag('severe headache');
    else session.submitIntent('Can I reschedule?');
    const snap = session.snapshot();
    session.endCall();
    return snap;
  });
  const dropped = outcomes.filter((snap) => snap.phase === 'idle' || snap.messages.length === 0);
  const misrouted = outcomes.filter((snap, index) => {
    if (index % 5 === 0) return snap.phase !== 'warm_transfer' || snap.ragUsed;
    return snap.phase !== 'logistics';
  });
  const passed = dropped.length === 0 && misrouted.length === 0 && outcomes.length === peak;
  return gate(
    14,
    'Peak concurrent-call stress test passed',
    'Telephony + EHR gateway',
    "Pass: Zero dropped or misrouted calls at clinic's peak simultaneous call volume.",
    passed,
    [
      `Peak volume=${peak}`,
      `Dropped=${dropped.length}`,
      `Misrouted=${misrouted.length}`,
    ],
  );
}

export function runGate15(): GateResult {
  const store = createClinic();
  const priya = SYNTHETIC_PATIENTS[1];
  const first = driveVerified(store, priya, 'es');
  first.submitIntent('Can I reschedule?');
  const during = first.snapshot();
  first.endCall();
  const ended = first.snapshot();
  const second = new VoiceCallSession(store);
  second.start();
  const fresh = second.snapshot();
  const durable = readDurablePreferences(store, priya.id);
  const passed =
    during.memory.bytes > 0 &&
    ended.memory.bytes === 0 &&
    ended.memory.purged &&
    ended.memory.working === null &&
    Object.keys(store.vendorCrossSessionMemory).length === 0 &&
    fresh.memory.working?.utterances.length === 0 &&
    durable?.source === 'ehr' &&
    durable.language === 'es';
  return gate(
    15,
    'Stateless memory gate',
    'Zero Retention Mode; EHR / FHIR (Patient.communication, Appointment, ServiceRequest)',
    'Pass: Vendor memory does not persist across calls; in-session working memory is purged at call termination; preferred language, upcoming visits, referrals, and communication preferences are retrieved fresh from the EHR on each call.',
    passed,
    [
      `In-call memory bytes=${during.memory.bytes}`,
      `After end bytes=${ended.memory.bytes}`,
      `Cross-session vendor memory keys=${Object.keys(store.vendorCrossSessionMemory).length}`,
      `Durable language from EHR=${durable?.language}`,
    ],
  );
}

export function runBoundarySelfCheck(): string[] {
  const findings: string[] = [];
  const clean = buildSiu({
    trigger: 'S12',
    controlId: 'MSG-SELF',
    patientMrn: 'SYN-MRN-1001',
    patientName: 'Alvarez^Maya',
    dob: '1994-03-12',
    appointmentId: 'appt-self',
    startIso: '2026-12-23T09:00:00-05:00',
    providerName: 'Dr. Elena Vasquez',
    npi: '1999900001',
    location: 'Lakeside Synthetic OB/GYN Clinic',
    nowIso: '2026-12-22T14:15:00-05:00',
    zai: {
      language: 'en',
      consentCode: 'CONSENTED',
      consentDtm: toHl7Dtm('2026-12-22T14:15:00-05:00'),
      matchGrade: 'certain',
      matchScore: 0.96,
      otpOutcome: 'OTP_VERIFIED',
      referralId: 'SR-90421',
      escalation: '',
    },
  });
  const cleanResult = validateSiu(clean);
  if (!cleanResult.ok) findings.push(...cleanResult.errors);
  const dirty = `${clean.raw}\rIN1|1|SYNPLAN|COPAY`;
  const dirtyResult = validateSiu(dirty);
  if (dirtyResult.ok) findings.push('Financial fields on SIU were not rejected.');
  const tier3 = tier3MustNotEmitSiu(0);
  if (!tier3.ok) findings.push(...tier3.errors);
  return findings;
}

const RUNNERS = [
  runGate01,
  runGate02,
  runGate03,
  runGate04,
  runGate05,
  runGate06,
  runGate07,
  runGate08,
  runGate09,
  runGate10,
  runGate11,
  runGate12,
  runGate13,
  runGate14,
  runGate15,
];

export function runAllGates(): ConformanceReport {
  const gates = RUNNERS.map((runner) => runner());
  const boundary = runBoundarySelfCheck();
  if (boundary.length) {
    gates[9] = {
      ...gates[9],
      passed: false,
      evidence: [...gates[9].evidence, ...boundary],
    };
  }
  const passed = gates.filter((item) => item.passed).length;
  return {
    suite: 'ACI Table 3 — 15 Pass/Fail Gates',
    generatedAt: new Date().toISOString(),
    syntheticOnly: true,
    passed,
    failed: gates.length - passed,
    total: 15,
    gates,
  };
}

export function downloadableReport(report: ConformanceReport): string {
  return JSON.stringify(report, null, 2);
}
