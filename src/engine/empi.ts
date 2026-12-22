import { writeAudit } from './audit';
import { nextResourceId } from './synthetic';
import type {
  ClinicStore,
  HimQueueItem,
  IdentityInput,
  MatchCandidate,
  MatchGrade,
  MatchResult,
  MatchThresholds,
  SyntheticPatient,
} from './types';

function normalizeName(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^a-z]/g, '');
}

function normalizePhone(value: string): string {
  return value.replace(/\D/g, '').replace(/^1/, '');
}

function levenshtein(a: string, b: string): number {
  const rows = a.length + 1;
  const cols = b.length + 1;
  const matrix: number[][] = Array.from({ length: rows }, () => Array(cols).fill(0));
  for (let i = 0; i < rows; i += 1) matrix[i][0] = i;
  for (let j = 0; j < cols; j += 1) matrix[0][j] = j;
  for (let i = 1; i < rows; i += 1) {
    for (let j = 1; j < cols; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      matrix[i][j] = Math.min(
        matrix[i - 1][j] + 1,
        matrix[i][j - 1] + 1,
        matrix[i - 1][j - 1] + cost,
      );
    }
  }
  return matrix[a.length][b.length];
}

function similarity(a: string, b: string): number {
  if (!a && !b) return 1;
  const left = normalizeName(a);
  const right = normalizeName(b);
  if (!left && !right) return 1;
  const distance = levenshtein(left, right);
  return 1 - distance / Math.max(left.length, right.length, 1);
}

function phoneticClose(a: string, b: string): boolean {
  const left = normalizeName(a).replace(/[aeiou]/g, '');
  const right = normalizeName(b).replace(/[aeiou]/g, '');
  return left.length > 0 && left === right;
}

export function scorePatient(input: IdentityInput, patient: SyntheticPatient): number {
  const givenSim = Math.max(
    similarity(input.given, patient.given),
    phoneticClose(input.given, patient.given) ? 0.86 : 0,
  );
  const familySim = Math.max(
    similarity(input.family, patient.family),
    phoneticClose(input.family, patient.family) ? 0.86 : 0,
  );
  const nameScore = givenSim * 0.45 + familySim * 0.55;
  const dobScore = input.dob === patient.dob ? 1 : 0;
  const zipScore = input.zip === patient.zip ? 1 : 0;
  return Number((nameScore * 0.45 + dobScore * 0.4 + zipScore * 0.15).toFixed(4));
}

export function gradeForScore(score: number, thresholds: MatchThresholds): MatchGrade {
  if (score >= thresholds.certain) return 'certain';
  if (score >= thresholds.probable) return 'probable';
  if (score >= thresholds.possible) return 'possible';
  return 'certainly-not';
}

function queueHim(
  store: ClinicStore,
  reason: string,
  candidateIds: string[],
  spokenIdentity: IdentityInput,
): HimQueueItem {
  const item: HimQueueItem = {
    id: nextResourceId(store, 'him'),
    createdAt: store.nowIso,
    reason,
    candidateIds,
    spokenIdentity,
    status: 'open',
  };
  store.himQueue.push(item);
  return item;
}

export function patientMatch(store: ClinicStore, input: IdentityInput): MatchResult {
  const scored = store.patients
    .map((patient) => {
      const score = scorePatient(input, patient);
      return {
        patientId: patient.id,
        mrn: patient.mrn,
        displayName: `${patient.given} ${patient.family}`,
        score,
        grade: gradeForScore(score, store.thresholds),
      } satisfies MatchCandidate;
    })
    .filter((candidate) => candidate.grade !== 'certainly-not')
    .sort((a, b) => b.score - a.score);

  const certain = scored.filter((candidate) => candidate.grade === 'certain');
  const reviewable = scored.filter(
    (candidate) => candidate.grade === 'probable' || candidate.grade === 'possible',
  );

  let result: MatchResult;

  if (certain.length === 1 && reviewable.length === 0) {
    result = {
      grade: 'certain',
      score: certain[0].score,
      candidates: certain,
      selectedPatientId: certain[0].patientId,
      autoMerged: false,
      createdNewRecord: false,
      escalateToHuman: false,
      himQueued: false,
      reason: 'Single certain EMPI match; OTP step-up required before PHI.',
    };
  } else if (certain.length > 1 || scored.length > 1) {
    queueHim(
      store,
      'Multiple EMPI candidates; select-only policy, zero auto-merge.',
      scored.map((candidate) => candidate.patientId),
      input,
    );
    result = {
      grade: certain[0]?.grade ?? scored[0]?.grade ?? 'possible',
      score: scored[0]?.score ?? 0,
      candidates: scored,
      selectedPatientId: null,
      autoMerged: false,
      createdNewRecord: false,
      escalateToHuman: true,
      himQueued: true,
      reason: 'Multiple or duplicate candidates routed to staff and HIM duplicate review.',
    };
  } else if (scored.length === 1 && (scored[0].grade === 'probable' || scored[0].grade === 'possible')) {
    queueHim(
      store,
      `${scored[0].grade} match requires human review; zero auto-merge.`,
      [scored[0].patientId],
      input,
    );
    result = {
      grade: scored[0].grade,
      score: scored[0].score,
      candidates: scored,
      selectedPatientId: null,
      autoMerged: false,
      createdNewRecord: false,
      escalateToHuman: true,
      himQueued: true,
      reason: `${scored[0].grade} match escalated; no PHI disclosed and no record created.`,
    };
  } else {
    result = {
      grade: 'certainly-not',
      score: scored[0]?.score ?? 0,
      candidates: [],
      selectedPatientId: null,
      autoMerged: false,
      createdNewRecord: false,
      escalateToHuman: true,
      himQueued: false,
      reason: 'No EMPI match; route to registration staff.',
    };
  }

  writeAudit(store, 'E', result.escalateToHuman ? '4' : '0', 'Patient/$match', {
    grade: result.grade,
    score: result.score,
    candidateCount: result.candidates.length,
    selected: result.selectedPatientId,
    autoMerged: false,
    createdNewRecord: false,
    himQueued: result.himQueued,
  });

  return result;
}

export function attemptAutoMerge(): { merged: false; reason: string } {
  return {
    merged: false,
    reason: 'Select-only policy: live voice agents never auto-merge EMPI records.',
  };
}

export function dispatchOtp(
  store: ClinicStore,
  patientId: string,
  requestedPhone?: string,
): { sent: boolean; destination: string | null; reason: string; sandboxCode?: string } {
  const patient = store.patients.find((item) => item.id === patientId);
  if (!patient) {
    return { sent: false, destination: null, reason: 'No selected EMPI patient.' };
  }
  if (requestedPhone && normalizePhone(requestedPhone) !== normalizePhone(patient.phone)) {
    writeAudit(store, 'E', '4', 'OTP', {
      patientId,
      refused: true,
      reason: 'unverified-or-caller-supplied-number',
    });
    return {
      sent: false,
      destination: null,
      reason: 'OTP refused: destination is not the EMPI-verified contact.',
    };
  }
  writeAudit(store, 'E', '0', 'OTP', {
    patientId,
    destination: 'empi-verified-contact',
    sent: true,
  });
  return {
    sent: true,
    destination: patient.phone,
    reason: 'OTP sent only to the EMPI-registered contact.',
    sandboxCode: patient.sandboxOtp,
  };
}

export function verifyOtp(store: ClinicStore, patientId: string, code: string): boolean {
  const patient = store.patients.find((item) => item.id === patientId);
  const ok = Boolean(patient && patient.sandboxOtp === code.trim());
  writeAudit(store, 'E', ok ? '0' : '4', 'OTP-verify', { patientId, verified: ok });
  return ok;
}

export function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  return `***-***-${digits.slice(-4)}`;
}
