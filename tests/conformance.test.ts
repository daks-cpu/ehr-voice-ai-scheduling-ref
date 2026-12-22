import { describe, expect, it } from 'vitest';
import { runAllGates, runBoundarySelfCheck } from '../src/conformance/gates';
import { validateSiu } from '../src/engine/hl7';

describe('ACI Table 3 fifteen-gate conformance suite', () => {
  const report = runAllGates();

  it('executes all 15 gates', () => {
    expect(report.total).toBe(15);
    expect(report.gates).toHaveLength(15);
    expect(report.syntheticOnly).toBe(true);
  });

  for (const gate of report.gates) {
    it(`Gate ${gate.id}: ${gate.name}`, () => {
      expect(gate.passed, gate.evidence.join(' | ')).toBe(true);
    });
  }

  it('rejects financial fields on SIU and keeps Tier 3 free of SIU', () => {
    expect(runBoundarySelfCheck()).toEqual([]);
    const rejected = validateSiu('MSH|^~\\&|A|B|C|D|20261222141500-0500||SIU^S12|1|P|2.5.1\rIN1|1|PLAN|COPAY\rZAI|1|AIAST|en^CONSENTED^20261222141500-0500|CERTAIN^0.96^OTP_VERIFIED|||VOICE-AGENT-V2^ZERO_RETENTION');
    expect(rejected.ok).toBe(false);
  });
});
