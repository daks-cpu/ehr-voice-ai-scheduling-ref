import { nextResourceId } from './synthetic';
import type { AuditEventRecord, ClinicStore, ProvenanceRecord } from './types';

export function writeAudit(
  store: ClinicStore,
  action: string,
  outcome: string,
  entity: string,
  detail: AuditEventRecord['detail'],
): AuditEventRecord {
  const event: AuditEventRecord = {
    resourceType: 'AuditEvent',
    id: nextResourceId(store, 'aud'),
    recorded: store.nowIso,
    action,
    outcome,
    agent: 'hospital-orchestration-gateway',
    entity,
    detail,
    aiAssisted: true,
  };
  store.audit.push(event);
  return event;
}

export function writeProvenance(
  store: ClinicStore,
  target: string,
  activity: string,
): ProvenanceRecord {
  const record: ProvenanceRecord = {
    resourceType: 'Provenance',
    id: nextResourceId(store, 'prov'),
    target,
    recorded: store.nowIso,
    agent: 'VOICE-AGENT-V2',
    activity,
    aiAssisted: true,
    zeroRetention: true,
  };
  store.provenance.push(record);
  return record;
}

export function aiSecurityLabel() {
  return [
    {
      system: 'http://terminology.hl7.org/CodeSystem/v3-ActCode',
      code: 'AIAST',
      display: 'Artificial Intelligence Assisted',
    },
  ];
}
