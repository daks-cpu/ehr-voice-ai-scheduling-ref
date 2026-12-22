import { runAllGates } from '../conformance/gates';

const report = runAllGates();
for (const gate of report.gates) {
  const mark = gate.passed ? 'PASS' : 'FAIL';
  console.log(`Gate ${String(gate.id).padStart(2, '0')} ${mark}  ${gate.name}`);
  if (!gate.passed) {
    for (const line of gate.evidence) console.log(`         ${line}`);
  }
}
console.log(`\n${report.passed}/${report.total} gates passed`);
if (report.failed > 0) {
  throw new Error(`${report.failed} conformance gate(s) failed`);
}
