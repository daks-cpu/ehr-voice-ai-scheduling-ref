import { writeAudit, writeProvenance } from './audit';
import { memoryBytes, toHl7Dtm } from './clock';
import { dispatchOtp, maskPhone, patientMatch, verifyOtp } from './empi';
import { runEligibility } from './eligibility';
import {
  appointmentResource,
  buildQuestionnaireResponse,
  consentVsCommunication,
  fhirCastPatientOpen,
  patientResource,
  questionnaireFhir,
  slotResource,
} from './fhir';
import { buildSiu, tier3MustNotEmitSiu, validateSiu } from './hl7';
import { APPROVED_PROTOCOL_FAQ, classifyIntent } from './intent';
import { checkCrossOrgReferral, checkIntraOrgReferral } from './referral';
import {
  bookHeldSlot,
  cancelAppointment,
  evaluateLateArrival,
  findSlots,
  holdSlot,
} from './scheduling';
import { buildRecaps } from './sms';
import { findPatient, findProvider, nextResourceId, SYNTHETIC_BADGE } from './synthetic';
import type {
  CallPhase,
  ClinicStore,
  DowntimeFlags,
  HandoffMode,
  IdentityInput,
  IntentTier,
  LanguageCode,
  MatchResult,
  QuestionnaireResponseRecord,
  SessionSnapshot,
  SiuMessage,
  SmsRecap,
  PortalRecap,
  SyntheticAppointment,
  WorkingMemory,
  FhirCastNotification,
} from './types';

const DISCLOSURE =
  'You are speaking with an AI assistant for Lakeside Synthetic OB/GYN Clinic. Hospital-side structured audit metadata stays inside the EHR perimeter. The external voice layer stores no audio, transcript, or PHI after this call. You may opt out to human staff immediately. Please tell us if you prefer another language.';

export class VoiceCallSession {
  readonly callId: string;
  private store: ClinicStore;
  private phase: CallPhase = 'idle';
  private language: LanguageCode = 'en';
  private multilingualOptIn = false;
  private consentRecorded = false;
  private phiDisclosed = false;
  private identityDraft: IdentityInput | null = null;
  private match: MatchResult | null = null;
  private otpSentTo: string | null = null;
  private otpVerified = false;
  private selectedPatientId: string | null = null;
  private intent: string | null = null;
  private tier: IntentTier | null = null;
  private ragUsed = false;
  private callbackQueued = false;
  private bookingCreated = false;
  private appointment: SyntheticAppointment | null = null;
  private eligibilityChecked = false;
  private eligibilityActive: boolean | null = null;
  private referralStatus: string | null = null;
  private siu: SiuMessage | null = null;
  private x12: SessionSnapshot['x12'] = null;
  private sms: SmsRecap | null = null;
  private portal: PortalRecap | null = null;
  private handoffMode: HandoffMode = 'fhircast';
  private fhirCast: FhirCastNotification | null = null;
  private questionnaire: QuestionnaireResponseRecord | null = null;
  private nursePrompt: string | null = null;
  private chartCommitted = false;
  private working: WorkingMemory | null = null;
  private memoryPurged = false;
  private lastMemoryBytes = 0;
  private downtime: DowntimeFlags = { ehrApi: false, voiceGateway: false, eligibility: false };
  private failOpenDestination: string | null = null;
  private messages: string[] = [];
  private interpreterRequired = false;
  private pendingVisitType = 'gynecology';
  private intraReferralId: string | undefined;

  constructor(store: ClinicStore, handoffMode: HandoffMode = 'fhircast') {
    this.store = store;
    this.callId = nextResourceId(store, 'call');
    this.handoffMode = handoffMode;
  }

  setHandoffMode(mode: HandoffMode): SessionSnapshot {
    this.handoffMode = mode;
    return this.snapshot();
  }

  setDowntime(flags: Partial<DowntimeFlags>): SessionSnapshot {
    this.downtime = { ...this.downtime, ...flags };
    if (this.phase === 'ended' || this.phase === 'idle') {
      this.note('Start an inbound call before toggling downtime. Fail-open applies only to an active call.');
      return this.snapshot();
    }
    if (this.isDown()) {
      this.failOpen('Deterministic fail-open: EHR, eligibility, or voice gateway downtime.');
    }
    return this.snapshot();
  }

  start(): SessionSnapshot {
    this.phase = 'disclosure';
    this.working = this.freshMemory();
    this.note(DISCLOSURE);
    writeAudit(this.store, 'E', '0', 'call-start', { callId: this.callId, disclosure: true });
    if (this.isDown()) this.failOpen('Voice gateway or EHR unavailable at call start.');
    return this.snapshot();
  }

  acceptConsent(): SessionSnapshot {
    if (this.guardClosed() || this.guardDown()) return this.snapshot();
    this.consentRecorded = true;
    this.store.consents.push({
      resourceType: 'Consent',
      id: nextResourceId(this.store, 'consent'),
      patientId: this.selectedPatientId,
      status: 'active',
      category: 'ai-and-recording-disclosure',
      recorded: this.store.nowIso,
      aiDisclosure: true,
      recordingDisclosed: true,
      language: this.language,
    });
    writeAudit(this.store, 'C', '0', 'Consent', {
      callId: this.callId,
      aiDisclosure: true,
      recordingDisclosed: true,
    });
    this.phase = 'language';
    this.note('AI and recording consent recorded. Language preference is requested before any PHI.');
    this.touchMemory();
    return this.snapshot();
  }

  declineConsent(): SessionSnapshot {
    this.store.consents.push({
      resourceType: 'Consent',
      id: nextResourceId(this.store, 'consent'),
      patientId: null,
      status: 'rejected',
      category: 'ai-and-recording-disclosure',
      recorded: this.store.nowIso,
      aiDisclosure: true,
      recordingDisclosed: true,
      language: this.language,
    });
    writeAudit(this.store, 'C', '0', 'Consent-opt-out', { callId: this.callId, optOut: true });
    this.failOpenDestination = 'Standard Human ACD Queue';
    this.phase = 'acd_fallback';
    this.note('Caller opted out. Immediate transfer to human staff. No PHI collected.');
    this.touchMemory();
    return this.snapshot();
  }

  selectLanguage(code: LanguageCode, multilingualOptIn: boolean): SessionSnapshot {
    if (this.guardClosed() || this.guardDown()) return this.snapshot();
    this.language = code;
    this.multilingualOptIn = multilingualOptIn;
    writeAudit(this.store, 'C', '0', 'language-preference', {
      callId: this.callId,
      language: code,
      multilingualOptIn,
      statute: '45 CFR 92.201',
    });
    if (code !== 'en' && !multilingualOptIn) {
      this.escalateInterpreter('Caller declined multilingual AI; qualified human interpreter offered.');
      return this.snapshot();
    }
    if (code !== 'en') {
      this.note(
        'Language preference recorded. Multilingual AI is limited to routine logistics. Consent, cost, clinical, and red-flag content warm-transfers to a qualified human interpreter.',
      );
    }
    this.phase = 'identity';
    this.note('Please provide full name, date of birth, and ZIP code. No chart PHI is discussed yet.');
    this.touchMemory();
    return this.snapshot();
  }

  submitIdentity(input: IdentityInput): SessionSnapshot {
    if (this.guardClosed() || this.guardDown()) return this.snapshot();
    if (!this.consentRecorded) {
      this.note('PHI and identity capture are blocked until upfront consent is recorded.');
      return this.snapshot();
    }
    this.identityDraft = input;
    this.phase = 'spellback';
    this.note(
      `Spell-back confirmation: ${input.given} ${input.family}, date of birth ${input.dob}, ZIP ${input.zip}.`,
    );
    this.touchMemory();
    return this.snapshot();
  }

  confirmSpellback(confirmed: boolean, corrected?: IdentityInput): SessionSnapshot {
    if (this.guardClosed() || this.guardDown()) return this.snapshot();
    if (!confirmed && !corrected) {
      this.phase = 'identity';
      this.note('Spell-back rejected. Please repeat name, date of birth, and ZIP.');
      return this.snapshot();
    }
    if (corrected) this.identityDraft = corrected;
    if (!this.identityDraft) {
      this.note('No identity draft to match.');
      return this.snapshot();
    }
    this.phase = 'matching';
    this.match = patientMatch(this.store, this.identityDraft);
    if (this.match.grade === 'certain' && this.match.selectedPatientId) {
      this.selectedPatientId = this.match.selectedPatientId;
      const otp = dispatchOtp(this.store, this.selectedPatientId, this.identityDraft.callerSuppliedPhone);
      if (!otp.sent) {
        this.note(otp.reason);
        const retry = dispatchOtp(this.store, this.selectedPatientId);
        this.otpSentTo = retry.destination;
      } else {
        this.otpSentTo = otp.destination;
      }
      this.phase = 'otp';
      this.note(
        `Single certain match. OTP sent only to the EMPI-registered contact ${maskPhone(this.otpSentTo ?? '')}. Chart PHI remains sealed until OTP succeeds.`,
      );
    } else if (this.match.grade === 'certainly-not') {
      this.phase = 'registration';
      this.failOpenDestination = 'Registration staff';
      this.note('No EMPI match. Caller routed to registration. No new record created from the voice match.');
    } else {
      this.phase = 'warm_transfer';
      this.failOpenDestination = 'Front-desk staff + HIM Duplicate Review Queue';
      this.note(this.match.reason);
    }
    this.touchMemory();
    return this.snapshot();
  }

  requestOtpTo(phone: string): SessionSnapshot {
    if (!this.selectedPatientId) {
      this.note('OTP cannot be sent before a certain EMPI match.');
      return this.snapshot();
    }
    const otp = dispatchOtp(this.store, this.selectedPatientId, phone);
    this.note(otp.reason);
    if (otp.sent) this.otpSentTo = otp.destination;
    return this.snapshot();
  }

  submitOtp(code: string): SessionSnapshot {
    if (this.guardClosed() || this.guardDown()) return this.snapshot();
    if (!this.selectedPatientId) {
      this.note('OTP verification requires a certain EMPI selection.');
      return this.snapshot();
    }
    this.otpVerified = verifyOtp(this.store, this.selectedPatientId, code);
    if (!this.otpVerified) {
      this.note('OTP failed. PHI remains sealed.');
      return this.snapshot();
    }
    writeProvenance(this.store, `Patient/${this.selectedPatientId}`, 'empi-otp-verified');
    this.phiDisclosed = true;
    const patient = findPatient(this.store, this.selectedPatientId);
    if (patient) {
      patient.communicationPreference = this.language;
      patient.language = this.language;
      const consent = this.store.consents.at(-1);
      if (consent) consent.patientId = patient.id;
    }
    this.phase = 'ready';
    this.note('Identity verified. Session may discuss minimum-necessary scheduling context.');
    this.touchMemory();
    return this.snapshot();
  }

  submitIntent(utterance: string): SessionSnapshot {
    if (this.guardClosed() || this.guardDown()) return this.snapshot();
    if (!this.phiDisclosed) {
      this.note('Intent handling that would reveal PHI is blocked until EMPI + OTP verification.');
      return this.snapshot();
    }
    const classified = classifyIntent(utterance);
    this.intent = classified.intent;
    this.tier = classified.tier;
    this.working?.utterances.push(utterance);
    writeAudit(this.store, 'E', '0', 'intent', {
      callId: this.callId,
      tier: classified.tier,
      intent: classified.intent,
    });
    writeProvenance(this.store, `call/${this.callId}`, `intent-${classified.intent}`);

    if (this.language !== 'en' && (classified.tier === 3 || classified.tier === 2 || classified.costOrConsent)) {
      this.escalateInterpreter(
        'Clinical, consent, cost, protocol, or red-flag content requires a qualified human interpreter.',
      );
      if (classified.tier === 3) this.prepareWarmHandoff(utterance, true);
      return this.snapshot();
    }

    if (classified.tier === 3) {
      this.handleRedFlag(utterance);
      return this.snapshot();
    }
    if (classified.intent === 'protocol-faq') {
      this.phase = 'protocol';
      this.note('Protocol FAQ bound to the verified visit. Clinic-approved RAG may answer only within protocol.');
      this.touchMemory();
      return this.snapshot();
    }
    if (classified.intent === 'eligibility-cost' || classified.intent === 'consent-discussion') {
      this.phase = 'eligibility';
      this.runEligibilityCheck();
      return this.snapshot();
    }
    if (classified.intent === 'referral-check') {
      this.phase = 'referral';
      this.note('Referral pathway ready: intra-org ServiceRequest versus cross-org IHE 360X.');
      this.touchMemory();
      return this.snapshot();
    }
    if (classified.intent === 'running-late' && this.selectedPatientId) {
      const late = evaluateLateArrival(this.store, this.selectedPatientId);
      this.phase = 'logistics';
      this.appointment = late.appointment;
      this.note(late.reason);
      this.touchMemory();
      return this.snapshot();
    }
    this.phase = 'logistics';
    this.pendingVisitType = 'gynecology';
    this.note('Routine logistics. Live slot rules will be checked before any confirmation.');
    this.touchMemory();
    return this.snapshot();
  }

  answerProtocolFaq(newSymptom = false): SessionSnapshot {
    if (this.guardDown()) return this.snapshot();
    if (newSymptom) {
      this.handleRedFlag('New symptom surfaced during protocol FAQ');
      return this.snapshot();
    }
    if (this.tier !== 2 || this.intent !== 'protocol-faq') {
      this.note('Clinic-approved RAG is available only for bound protocol FAQ calls.');
      return this.snapshot();
    }
    this.ragUsed = true;
    writeAudit(this.store, 'E', '0', 'protocol-rag', { callId: this.callId, bound: true });
    writeProvenance(this.store, `call/${this.callId}`, 'protocol-faq');
    this.note(APPROVED_PROTOCOL_FAQ);
    this.touchMemory();
    return this.snapshot();
  }

  runEligibilityCheck(): SessionSnapshot {
    if (this.guardDown()) return this.snapshot();
    if (this.downtime.eligibility) {
      this.failOpen('Eligibility rail timeout; clean escalation, no slot confirmation.');
      return this.snapshot();
    }
    if (!this.selectedPatientId) {
      this.note('Eligibility requires a verified patient.');
      return this.snapshot();
    }
    const result = runEligibility(this.store, this.selectedPatientId);
    this.eligibilityChecked = true;
    this.eligibilityActive = result.coverage?.active ?? false;
    this.x12 = {
      inquiry270: result.inquiry270,
      response271: result.response271,
      review278: result.review278,
    };
    this.phase = 'eligibility';
    this.note(
      this.eligibilityActive
        ? 'Coverage is active. Eligibility ran on the financial rail before slot confirmation.'
        : 'Coverage is inactive. Warm transfer for financial counseling; no booking.',
    );
    if (!this.eligibilityActive) {
      this.failOpenDestination = 'Financial counseling / human ACD';
    }
    this.touchMemory();
    return this.snapshot();
  }

  checkReferral(kind: 'intra' | 'cross'): SessionSnapshot {
    if (this.guardDown()) return this.snapshot();
    if (!this.selectedPatientId) return this.snapshot();
    if (kind === 'intra') {
      const result = checkIntraOrgReferral(this.store, this.selectedPatientId);
      this.referralStatus = result.message;
      this.intraReferralId = result.referral?.id;
      this.pendingVisitType = this.selectedPatientId === 'syn-pat-001' ? 'prenatal' : 'gynecology';
    } else {
      const result = checkCrossOrgReferral(this.store, this.selectedPatientId);
      this.referralStatus = result.message;
      if (!result.arrived) {
        this.note(result.message);
        this.phase = 'referral';
        this.touchMemory();
        return this.snapshot();
      }
    }
    this.phase = 'referral';
    this.note(this.referralStatus ?? 'Referral check complete.');
    this.touchMemory();
    return this.snapshot();
  }

  listBookableSlots() {
    return findSlots(this.store, this.pendingVisitType);
  }

  holdAndPrepare(slotId: string): SessionSnapshot {
    if (this.guardDown()) return this.snapshot();
    if (!this.eligibilityChecked) {
      this.runEligibilityCheck();
      if (!this.eligibilityActive) return this.snapshot();
    }
    if (!this.selectedPatientId) return this.snapshot();
    const held = holdSlot(this.store, slotId, this.selectedPatientId, this.callId);
    this.note(held.reason);
    if (held.ok && held.appointment) {
      this.appointment = held.appointment;
      this.phase = 'booking';
    }
    this.touchMemory();
    return this.snapshot();
  }

  confirmBooking(): SessionSnapshot {
    if (this.guardDown()) return this.snapshot();
    if (!this.appointment || !this.selectedPatientId) {
      this.note('No held appointment to confirm.');
      return this.snapshot();
    }
    if (!this.eligibilityChecked) {
      this.note('Slot confirmation blocked until the in-call eligibility check runs.');
      return this.snapshot();
    }
    const booked = bookHeldSlot(this.store, this.appointment.id, this.intraReferralId);
    if (!booked.ok || !booked.appointment) {
      this.note(booked.reason);
      return this.snapshot();
    }
    this.appointment = booked.appointment;
    this.bookingCreated = true;
    this.emitSiu(this.intent === 'routine-reschedule' ? 'S13' : 'S12', '');
    const patient = findPatient(this.store, this.selectedPatientId);
    if (patient) {
      const recaps = buildRecaps(
        this.store,
        patient,
        booked.appointment,
        this.referralStatus ?? 'none',
      );
      this.sms = recaps.sms;
      this.portal = recaps.portal;
    }
    this.phase = 'recap';
    const provider = findProvider(this.store, booked.appointment.providerId);
    this.note(
      `Booked with ${provider?.rotatingTeam ? provider.teamLabel : provider?.name} (NPI ${provider?.npi}). Written recap prepared under TCPA and minimum-necessary rules.`,
    );
    this.touchMemory();
    return this.snapshot();
  }

  cancelWithEscalation(reason: string): SessionSnapshot {
    if (!this.appointment) {
      const existing = this.store.appointments.find(
        (item) => item.patientId === this.selectedPatientId && item.status === 'booked',
      );
      if (existing) this.appointment = existing;
    }
    if (this.appointment) {
      cancelAppointment(this.store, this.appointment.id);
      this.emitSiu('S15', `RED_FLAG^${reason}^S15_CANCEL`);
    }
    this.prepareWarmHandoff(reason, false);
    return this.snapshot();
  }

  triggerRedFlag(symptom: string): SessionSnapshot {
    if (this.guardDown()) return this.snapshot();
    this.handleRedFlag(symptom);
    return this.snapshot();
  }

  requestHuman(): SessionSnapshot {
    if (this.guardClosed()) return this.snapshot();
    this.failOpen('Caller requested staff.');
    return this.snapshot();
  }

  requestInterpreter(): SessionSnapshot {
    if (this.guardClosed()) return this.snapshot();
    this.escalateInterpreter('Qualified human interpreter requested.');
    return this.snapshot();
  }

  nurseVerifyDob(dob: string): SessionSnapshot {
    if (!this.questionnaire) {
      this.note('No unverified handoff summary is waiting for nurse review.');
      return this.snapshot();
    }
    const patient = this.selectedPatientId ? findPatient(this.store, this.selectedPatientId) : null;
    if (!patient || patient.dob !== dob) {
      this.note('Nurse DOB re-verification failed. Chart is not committed.');
      writeAudit(this.store, 'E', '4', 'nurse-reverify', { callId: this.callId, verified: false });
      return this.snapshot();
    }
    this.questionnaire.nurseVerified = true;
    this.chartCommitted = false;
    this.nursePrompt = 'Identity re-verified. Unverified AI summary may now be reviewed, edited, or discarded.';
    writeAudit(this.store, 'E', '0', 'nurse-reverify', { callId: this.callId, verified: true });
    this.note(this.nursePrompt);
    return this.snapshot();
  }

  endCall(): SessionSnapshot {
    this.lastMemoryBytes = memoryBytes(this.working);
    this.working = null;
    this.memoryPurged = true;
    this.store.vendorRetained = [];
    this.store.vendorCrossSessionMemory = {};
    this.phase = 'ended';
    writeAudit(this.store, 'E', '0', 'call-end', {
      callId: this.callId,
      memoryPurged: true,
      vendorRetainedPhiBytes: 0,
    });
    this.note('Call ended. Ephemeral in-session working memory purged to 0 bytes. Durable preferences remain in the synthetic EHR.');
    return this.snapshot();
  }

  peekSandboxOtp(): string | null {
    if (!this.selectedPatientId) return null;
    return findPatient(this.store, this.selectedPatientId)?.sandboxOtp ?? null;
  }

  snapshot(): SessionSnapshot {
    const patient = this.selectedPatientId ? findPatient(this.store, this.selectedPatientId) : null;
    const fhir: Record<string, unknown> = {};
    if (patient && this.phiDisclosed) {
      fhir.Patient = patientResource(patient);
      fhir.communicationVsConsent = consentVsCommunication(this.store, patient.id);
    }
    if (this.appointment) {
      fhir.Appointment = appointmentResource(this.store, this.appointment);
      fhir.Slot = slotResource(this.store, this.appointment.slotId);
    }
    if (this.questionnaire) fhir.QuestionnaireResponse = questionnaireFhir(this.questionnaire);
    if (this.store.audit.length) fhir.AuditEvent = this.store.audit.at(-1);
    if (this.store.provenance.length) fhir.Provenance = this.store.provenance.at(-1);

    return {
      callId: this.callId,
      phase: this.phase,
      syntheticBadge: SYNTHETIC_BADGE,
      disclosureText: DISCLOSURE,
      language: this.language,
      multilingualOptIn: this.multilingualOptIn,
      consentRecorded: this.consentRecorded,
      phiDisclosed: this.phiDisclosed,
      identityDraft: this.identityDraft,
      match: this.match,
      otpSentTo: this.otpSentTo ? maskPhone(this.otpSentTo) : null,
      otpVerified: this.otpVerified,
      selectedPatientId: this.phiDisclosed ? this.selectedPatientId : null,
      intent: this.intent,
      tier: this.tier,
      ragUsed: this.ragUsed,
      callbackQueued: this.callbackQueued,
      bookingCreated: this.bookingCreated,
      appointment: this.phiDisclosed ? this.appointment : null,
      eligibilityChecked: this.eligibilityChecked,
      eligibilityActive: this.eligibilityActive,
      referralStatus: this.referralStatus,
      siu: this.siu,
      x12: this.x12,
      fhir,
      sms: this.sms,
      portal: this.portal,
      handoff: {
        mode: this.handoffMode,
        fhirCast: this.fhirCast,
        questionnaire: this.questionnaire,
        nursePrompt: this.nursePrompt,
        chartCommitted: this.chartCommitted,
      },
      memory: {
        active: this.phase !== 'ended' && this.phase !== 'idle',
        bytes: this.phase === 'ended' ? 0 : memoryBytes(this.working),
        working: this.phase === 'ended' ? null : this.working,
        purged: this.memoryPurged,
        durableSource: 'ehr',
      },
      vendorRetainedPhiBytes: this.store.vendorRetained.length,
      downtime: { ...this.downtime },
      failOpenDestination: this.failOpenDestination,
      messages: [...this.messages],
      interpreterRequired: this.interpreterRequired,
      himQueueSize: this.store.himQueue.length,
    };
  }

  lastPurgedMemoryBytes(): number {
    return this.lastMemoryBytes;
  }

  private handleRedFlag(symptom: string): void {
    this.tier = 3;
    this.intent = 'clinical-red-flag';
    this.ragUsed = false;
    this.callbackQueued = false;
    this.bookingCreated = false;
    this.siu = null;
    this.prepareWarmHandoff(symptom, false);
    const siuCheck = tier3MustNotEmitSiu(this.siu ? 1 : 0);
    writeAudit(this.store, 'E', '0', 'tier3-escalation', {
      callId: this.callId,
      symptom,
      ragUsed: false,
      callbackQueued: false,
      bookingCreated: false,
      siuEmitted: false,
      zeroSiu: siuCheck.ok,
      timestamp: this.store.nowIso,
    });
  }

  private prepareWarmHandoff(reason: string, interpreterAlso: boolean): void {
    this.phase = interpreterAlso ? 'interpreter' : 'warm_transfer';
    this.failOpenDestination = interpreterAlso
      ? 'Qualified human interpreter, then triage nurse'
      : 'Triage nurse warm transfer';
    const verified = Boolean(this.selectedPatientId && this.otpVerified);
    if (verified && this.selectedPatientId) {
      const patient = findPatient(this.store, this.selectedPatientId);
      if (patient) {
        this.fhirCast = {
          timestamp: this.store.nowIso,
          id: nextResourceId(this.store, 'cast'),
          event: 'Patient-open',
          mode: this.handoffMode,
          patientId: patient.id,
          mrn: patient.mrn,
          verified: true,
        };
        fhirCastPatientOpen({
          id: this.fhirCast.id,
          timestamp: this.fhirCast.timestamp,
          mode: this.handoffMode,
          patientId: patient.id,
          mrn: patient.mrn,
        });
      }
    } else {
      this.fhirCast = null;
    }
    this.questionnaire = buildQuestionnaireResponse({
      id: nextResourceId(this.store, 'qr'),
      authored: this.store.nowIso,
      patientId: verified ? this.selectedPatientId : null,
      reason,
      redFlag: this.tier === 3 ? reason : '',
      language: this.language,
      empiStatus: verified ? 'CERTAIN+OTP' : 'UNVERIFIED',
      personalNote: `Caller said: ${reason}`,
    });
    this.store.questionnaires.push(this.questionnaire);
    writeProvenance(this.store, `QuestionnaireResponse/${this.questionnaire.id}`, 'warm-handoff');
    this.nursePrompt =
      'I have your chart pulled up—could you confirm your date of birth so I know I am in the right record?';
    this.note(
      verified
        ? `Warm transfer with ${this.handoffMode} context sync. Unverified AIAST QuestionnaireResponse posted as in-progress. No RAG, no callback queue, and zero booking.`
        : 'Warm transfer without Patient-open because the caller is not EMPI-verified. Unverified summary still posted for nurse review. No RAG, no callback queue, and zero booking.',
    );
    this.touchMemory();
  }

  private emitSiu(trigger: 'S12' | 'S13' | 'S14' | 'S15', escalation: string): void {
    if (!this.appointment || !this.selectedPatientId || !this.match) return;
    const patient = findPatient(this.store, this.selectedPatientId);
    const provider = findProvider(this.store, this.appointment.providerId);
    if (!patient || !provider) return;
    this.siu = buildSiu({
      trigger,
      controlId: nextResourceId(this.store, 'msg'),
      patientMrn: patient.mrn,
      patientName: `${patient.family}^${patient.given}`,
      dob: patient.dob,
      appointmentId: this.appointment.id,
      startIso: this.appointment.start,
      providerName: provider.name,
      npi: provider.npi,
      location: 'Lakeside Synthetic OB/GYN Clinic',
      nowIso: this.store.nowIso,
      zai: {
        language: this.language,
        consentCode: 'CONSENTED',
        consentDtm: toHl7Dtm(this.store.nowIso),
        matchGrade: this.match.grade,
        matchScore: this.match.score,
        otpOutcome: this.otpVerified ? 'OTP_VERIFIED' : 'OTP_PENDING',
        referralId: this.intraReferralId ?? '',
        escalation,
      },
    });
    const validation = validateSiu(this.siu);
    if (!validation.ok) {
      this.note(`SIU validator rejected message: ${validation.errors.join('; ')}`);
      this.siu = null;
      return;
    }
    this.store.siuLog.push(this.siu);
    writeAudit(this.store, 'C', '0', 'SIU', { trigger, zai2: 'AIAST' });
  }

  private escalateInterpreter(reason: string): void {
    this.interpreterRequired = true;
    this.phase = 'interpreter';
    this.failOpenDestination = 'Qualified human interpreter';
    writeAudit(this.store, 'E', '0', 'interpreter-escalation', {
      callId: this.callId,
      language: this.language,
      reason,
      statute: '45 CFR 92.201',
    });
    this.note(reason);
    this.touchMemory();
  }

  private failOpen(reason: string): void {
    this.phase = 'acd_fallback';
    this.failOpenDestination = this.failOpenDestination ?? 'Standard Human ACD Queue';
    writeAudit(this.store, 'E', '0', 'fail-open', {
      callId: this.callId,
      reason,
      destination: this.failOpenDestination,
      deadEnd: false,
    });
    this.note(`${reason} Immediate fallback to ${this.failOpenDestination}. Zero dead-end.`);
    this.touchMemory();
  }

  private isDown(): boolean {
    return this.downtime.ehrApi || this.downtime.voiceGateway;
  }

  private guardDown(): boolean {
    if (this.isDown()) {
      this.failOpen('EHR API or voice gateway downtime/timeout.');
      return true;
    }
    return false;
  }

  private guardClosed(): boolean {
    if (this.phase === 'ended' || this.phase === 'acd_fallback' || this.phase === 'registration') {
      this.note('This call is already routed to human staff or has ended. Start a new inbound call.');
      return true;
    }
    return false;
  }

  private freshMemory(): WorkingMemory {
    return {
      callId: this.callId,
      phase: this.phase,
      utterances: [],
      identityDraft: this.identityDraft,
      intent: this.intent,
      tier: this.tier,
      selectedSlotId: this.appointment?.slotId ?? null,
      notes: [],
    };
  }

  private touchMemory(): void {
    if (!this.working) this.working = this.freshMemory();
    this.working.phase = this.phase;
    this.working.identityDraft = this.identityDraft;
    this.working.intent = this.intent;
    this.working.tier = this.tier;
    this.working.selectedSlotId = this.appointment?.slotId ?? null;
    this.working.notes = [...this.messages];
  }

  private note(message: string): void {
    this.messages.push(message);
  }
}

export function readDurablePreferences(store: ClinicStore, patientId: string) {
  const patient = findPatient(store, patientId);
  if (!patient) return null;
  return {
    language: patient.communicationPreference,
    upcomingVisits: store.appointments.filter(
      (item) => item.patientId === patientId && item.status === 'booked',
    ),
    referrals: store.referrals.filter((item) => item.patientId === patientId),
    smsConsent: patient.smsConsent,
    source: 'ehr' as const,
  };
}
