import { writeAudit } from './audit';
import type { ClinicStore, CoverageRecord } from './types';

export function buildX12_270(patientId: string, memberId: string): string {
  return [
    'ISA*00*          *00*          *ZZ*SYNGATEWAY     *ZZ*SYNPAYER       *261222*1415*^*00501*000000270*0*T*:',
    'GS*HS*SYNGATEWAY*SYNPAYER*20261222*1415*270*X*005010X279A1',
    'ST*270*0001*005010X279A1',
    'BHT*0022*13*SYN270*20261222*1415',
    `NM1*IL*1*SYNTHETIC*PATIENT****MI*${memberId}`,
    `REF*EJ*${patientId}`,
    'EQ*30',
    'SE*6*0001',
    'GE*1*270',
    'IEA*1*000000270',
  ].join('\n');
}

export function buildX12_271(coverage: CoverageRecord): string {
  return [
    'ISA*00*          *00*          *ZZ*SYNPAYER       *ZZ*SYNGATEWAY     *261222*1415*^*00501*000000271*0*T*:',
    'GS*HB*SYNPAYER*SYNGATEWAY*20261222*1415*271*X*005010X279A1',
    'ST*271*0001*005010X279A1',
    `EB*${coverage.active ? '1' : '6'}**30*${coverage.plan}`,
    `MSG*${coverage.payer} copay ${coverage.copayUsd}`,
    'SE*5*0001',
    'GE*1*271',
    'IEA*1*000000271',
  ].join('\n');
}

export function buildX12_278(coverage: CoverageRecord): string {
  return [
    'ISA*00*          *00*          *ZZ*SYNGATEWAY     *ZZ*SYNPAYER       *261222*1415*^*00501*000000278*0*T*:',
    'GS*HI*SYNGATEWAY*SYNPAYER*20261222*1415*278*X*005010X217',
    'ST*278*0001*005010X217',
    `UM*HS*I*${coverage.priorAuthRequired ? 'AUTH_REQUIRED' : 'NO_AUTH'}`,
    'SE*4*0001',
    'GE*1*278',
    'IEA*1*000000278',
  ].join('\n');
}

export function runEligibility(
  store: ClinicStore,
  patientId: string,
): {
  coverage: CoverageRecord | null;
  inquiry270: string;
  response271: string;
  review278: string | null;
  crd: Record<string, unknown>;
} {
  const coverage = store.coverage.find((item) => item.patientId === patientId) ?? null;
  const inquiry270 = buildX12_270(patientId, coverage?.memberId ?? 'UNKNOWN');
  const response271 = coverage
    ? buildX12_271(coverage)
    : 'EB*6**30*UNKNOWN';
  const review278 = coverage?.priorAuthRequired ? buildX12_278(coverage) : null;
  writeAudit(store, 'E', coverage?.active ? '0' : '4', 'X12-270/271', {
    patientId,
    active: coverage?.active ?? false,
    priorAuthRequired: coverage?.priorAuthRequired ?? false,
    rail: 'financial-eligibility',
  });
  return {
    coverage,
    inquiry270,
    response271,
    review278,
    crd: {
      resourceType: 'CoverageEligibilityRequest',
      status: 'active',
      patient: { reference: `Patient/${patientId}` },
      purpose: ['benefits', 'auth-requirements'],
      outcome: coverage?.active ? 'complete' : 'error',
      insuranceActive: coverage?.active ?? false,
      priorAuthRequired: coverage?.priorAuthRequired ?? false,
      pasMappedToX12_278: Boolean(coverage?.priorAuthRequired),
    },
  };
}
