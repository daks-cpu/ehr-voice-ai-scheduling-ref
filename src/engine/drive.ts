import { VoiceCallSession } from './session';
import type { ClinicStore, LanguageCode, SyntheticPatient } from './types';

export function driveToConsent(store: ClinicStore, language: LanguageCode = 'en'): VoiceCallSession {
  const session = new VoiceCallSession(store);
  session.start();
  session.acceptConsent();
  session.selectLanguage(language, true);
  return session;
}

export function driveVerified(
  store: ClinicStore,
  patient: SyntheticPatient,
  language: LanguageCode = 'en',
): VoiceCallSession {
  const session = driveToConsent(store, language);
  session.submitIdentity({
    given: patient.given,
    family: patient.family,
    dob: patient.dob,
    zip: patient.zip,
  });
  session.confirmSpellback(true);
  session.submitOtp(patient.sandboxOtp);
  return session;
}
