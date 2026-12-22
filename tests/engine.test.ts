import { describe, expect, it } from 'vitest';
import { toHl7Dtm, isFullHl7Dtm } from '../src/engine/clock';
import { patientMatch } from '../src/engine/empi';
import { classifyIntent } from '../src/engine/intent';
import { VoiceCallSession } from '../src/engine/session';
import { createClinic, SYNTHETIC_PATIENTS } from '../src/engine/synthetic';
import { driveVerified } from '../src/engine/drive';

describe('reference engine invariants', () => {
  it('formats full HL7 DTM timestamps', () => {
    const dtm = toHl7Dtm('2026-12-21T14:30:00-05:00');
    expect(dtm).toBe('20261221143000-0500');
    expect(isFullHl7Dtm(dtm)).toBe(true);
  });

  it('never auto-selects duplicate Chen charts', () => {
    const store = createClinic();
    const result = patientMatch(store, {
      given: 'Jennifer',
      family: 'Chen',
      dob: '1986-05-18',
      zip: '06903',
    });
    expect(result.selectedPatientId).toBeNull();
    expect(result.himQueued).toBe(true);
    expect(store.himQueue).toHaveLength(1);
  });

  it('classifies OB red flags as Tier 3 with RAG forbidden', () => {
    const intent = classifyIntent('I have a severe headache and visual changes');
    expect(intent.tier).toBe(3);
    expect(intent.ragAllowed).toBe(false);
  });

  it('fails open to the human ACD queue on EHR downtime', () => {
    const store = createClinic();
    const session = new VoiceCallSession(store);
    session.start();
    session.setDowntime({ ehrApi: true });
    const snap = session.snapshot();
    expect(snap.phase).toBe('acd_fallback');
    expect(snap.failOpenDestination).toContain('ACD');
  });

  it('keeps SMS recaps free of sensitive specialty detail', () => {
    const store = createClinic();
    const maya = SYNTHETIC_PATIENTS[0];
    const session = driveVerified(store, maya);
    session.submitIntent('Can I reschedule?');
    session.runEligibilityCheck();
    session.holdAndPrepare('syn-slot-001');
    session.confirmBooking();
    const sms = session.snapshot().sms;
    expect(sms).not.toBeNull();
    expect(smsContains(sms?.body ?? '')).toBe(false);
  });
});

function smsContains(body: string): boolean {
  return /prenatal|pregnan|headache|preeclamp/i.test(body);
}
