import { useMemo, useRef, useState } from 'react';
import { downloadableReport, runAllGates } from './conformance/gates';
import { patientMatch, dispatchOtp, attemptAutoMerge } from './engine/empi';
import { validateSiu } from './engine/hl7';
import { VoiceCallSession, readDurablePreferences } from './engine/session';
import {
  ASR_PRESETS,
  DEFAULT_THRESHOLDS,
  SYNTHETIC_BADGE,
  SYNTHETIC_PATIENTS,
  createClinic,
} from './engine/synthetic';
import { completeStaffTraining, trainAllGoLiveStaff } from './engine/training';
import type {
  ConformanceReport,
  HandoffMode,
  IdentityInput,
  LanguageCode,
  MatchThresholds,
  SessionSnapshot,
} from './engine/types';

type Tab =
  | 'architecture'
  | 'simulator'
  | 'consent'
  | 'empi'
  | 'inspector'
  | 'nurse'
  | 'memory'
  | 'training'
  | 'gates';

const TABS: Array<{ id: Tab; label: string }> = [
  { id: 'architecture', label: 'Architecture' },
  { id: 'simulator', label: '3-Tier Call Simulator' },
  { id: 'consent', label: 'Consent & 1557' },
  { id: 'empi', label: 'EMPI $match' },
  { id: 'inspector', label: 'Protocol Inspector' },
  { id: 'nurse', label: 'Nurse Desktop' },
  { id: 'memory', label: 'Memory & Fail-Open' },
  { id: 'training', label: 'Staff Training' },
  { id: 'gates', label: '15-Gate Suite' },
];

const SCENARIOS = [
  { id: 'late', tier: 1, label: 'Tier 1 · 15 minutes late', utterance: 'I am running 15 minutes late' },
  { id: 'resched', tier: 1, label: 'Tier 1 · Routine reschedule', utterance: 'Can I reschedule my appointment?' },
  { id: 'elig', tier: 2, label: 'Tier 2 · Eligibility + intra-org referral', utterance: 'Will my insurance cover this referral visit?' },
  { id: 'cross', tier: 2, label: 'Tier 2 · Cross-org IHE 360X check', utterance: 'I have a referral from another clinic' },
  { id: 'faq', tier: 2, label: 'Tier 2 · Protocol FAQ', utterance: 'Can I start exercising after my visit?' },
  { id: 'red', tier: 3, label: 'Tier 3 · OB red flag', utterance: 'I have a severe headache and visual changes' },
] as const;

export default function App() {
  const storeRef = useRef(createClinic());
  const sessionRef = useRef<VoiceCallSession | null>(null);
  const [tab, setTab] = useState<Tab>('architecture');
  const [snap, setSnap] = useState<SessionSnapshot | null>(null);
  const [thresholds, setThresholds] = useState<MatchThresholds>(DEFAULT_THRESHOLDS);
  const [handoffMode, setHandoffMode] = useState<HandoffMode>('fhircast');
  const [language, setLanguage] = useState<LanguageCode>('en');
  const [identity, setIdentity] = useState<IdentityInput>({
    given: 'Maya',
    family: 'Alvarez',
    dob: '1994-03-12',
    zip: '06901',
  });
  const [empiIdentity, setEmpiIdentity] = useState<IdentityInput>({
    given: 'Maya',
    family: 'Alvarez',
    dob: '1994-03-12',
    zip: '06901',
  });
  const [otp, setOtp] = useState('');
  const [callerPhone, setCallerPhone] = useState('+15550999');
  const [utterance, setUtterance] = useState('I am running 15 minutes late');
  const [slotId, setSlotId] = useState('syn-slot-001');
  const [nurseDob, setNurseDob] = useState('1994-03-12');
  const [siuDraft, setSiuDraft] = useState('');
  const [empiResult, setEmpiResult] = useState<string>('');
  const [report, setReport] = useState<ConformanceReport | null>(null);
  const [tick, setTick] = useState(0);

  const store = storeRef.current;
  const slots = sessionRef.current?.listBookableSlots() ?? [];

  const refresh = (next?: SessionSnapshot) => {
    setSnap(next ?? sessionRef.current?.snapshot() ?? null);
    setTick((value) => value + 1);
  };

  const startCall = (nextTab?: Tab) => {
    storeRef.current.thresholds = { ...thresholds };
    const session = new VoiceCallSession(storeRef.current, handoffMode);
    sessionRef.current = session;
    refresh(session.start());
    if (nextTab) setTab(nextTab);
  };

  const act = (fn: (session: VoiceCallSession) => SessionSnapshot) => {
    if (!sessionRef.current) startCall();
    const session = sessionRef.current;
    if (!session) return;
    refresh(fn(session));
  };

  const downloadReport = () => {
    if (!report) return;
    const blob = new Blob([downloadableReport(report)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'aci-table3-conformance-report.json';
    link.click();
    URL.revokeObjectURL(url);
  };

  const durable = snap?.selectedPatientId
    ? readDurablePreferences(store, snap.selectedPatientId)
    : readDurablePreferences(store, 'syn-pat-002');

  const inspectorSiu = siuDraft || snap?.siu?.raw || '';
  const siuValidation = inspectorSiu ? validateSiu(inspectorSiu) : null;

  const himQueue = useMemo(() => [...store.himQueue], [store, tick]);
  const staff = useMemo(() => [...store.staff], [store, tick]);

  return (
    <div className="app-shell">
      <header className="topbar">
        <h1>Clinical Voice AI Scheduling Sandbox</h1>
        <p>
          Vendor-neutral companion to the Applied Clinical Informatics reference architecture.
          Five-hop trust boundary, EMPI-first identity, scheduling-only ZAI, and 15 Table 3 gates.
        </p>
        <div className="badge-row">
          <span className="badge phi">{SYNTHETIC_BADGE}</span>
          <span className="badge mit">MIT License · Open Source</span>
          <span className="badge author">Devika Agarwal · Independent · ORCID 0009-0000-5007-4532</span>
          <span className="badge zone">FHIR R4 · HL7 v2 SIU · X12 · FHIRcast</span>
        </div>
      </header>

      <nav className="nav">
        {TABS.map((item) => (
          <button
            key={item.id}
            className={tab === item.id ? 'active' : ''}
            onClick={() => setTab(item.id)}
          >
            {item.label}
          </button>
        ))}
      </nav>

      <main>
        {tab === 'architecture' && <ArchitecturePanel />}

        {tab === 'simulator' && (
          <div className="grid two">
            <section className="card stack">
              <h2>3-Tier Synthetic OB/GYN Call Simulator</h2>
              <p className="muted">
                Drive a full call: upfront consent, language choice, EMPI match, OTP, then Tier 1
                logistics, Tier 2 eligibility/referral/protocol, or Tier 3 zero-booking warm transfer.
              </p>
              <div className="row">
                <button className="btn teal" onClick={() => startCall()}>Start inbound call</button>
                <button className="btn ghost" onClick={() => act((s) => s.acceptConsent())}>Accept AI + recording consent</button>
                <button className="btn amber" onClick={() => act((s) => s.declineConsent())}>Opt out to human staff</button>
              </div>
              <div className="row">
                <label>
                  Language
                  <select value={language} onChange={(e) => setLanguage(e.target.value as LanguageCode)}>
                    <option value="en">English</option>
                    <option value="es">Spanish</option>
                    <option value="ht">Haitian Creole</option>
                    <option value="pt">Portuguese</option>
                    <option value="zh">Chinese</option>
                  </select>
                </label>
                <button className="btn" onClick={() => act((s) => s.selectLanguage(language, true))}>
                  Record language opt-in
                </button>
              </div>
              <div className="grid two">
                <label>Given name<input value={identity.given} onChange={(e) => setIdentity({ ...identity, given: e.target.value })} /></label>
                <label>Family name<input value={identity.family} onChange={(e) => setIdentity({ ...identity, family: e.target.value })} /></label>
                <label>Date of birth<input value={identity.dob} onChange={(e) => setIdentity({ ...identity, dob: e.target.value })} /></label>
                <label>ZIP<input value={identity.zip} onChange={(e) => setIdentity({ ...identity, zip: e.target.value })} /></label>
              </div>
              <div className="row">
                <button className="btn" onClick={() => act((s) => s.submitIdentity(identity))}>Capture identity</button>
                <button className="btn teal" onClick={() => act((s) => s.confirmSpellback(true))}>Confirm spell-back</button>
              </div>
              <div className="row">
                <label>OTP<input value={otp} onChange={(e) => setOtp(e.target.value)} placeholder="Sandbox OTP" /></label>
                <button className="btn teal" onClick={() => act((s) => s.submitOtp(otp))}>Verify OTP</button>
                <button
                  className="btn ghost"
                  onClick={() => setOtp(sessionRef.current?.peekSandboxOtp() ?? '')}
                >
                  Reveal sandbox OTP
                </button>
              </div>
              <div className="row">
                {SCENARIOS.map((scenario) => (
                  <button
                    key={scenario.id}
                    className={scenario.tier === 3 ? 'btn rose' : 'btn ghost'}
                    onClick={() => {
                      setUtterance(scenario.utterance);
                      if (scenario.id === 'cross') {
                        setIdentity({ given: 'Lena', family: 'Brooks', dob: '1990-01-29', zip: '06904' });
                      }
                      act((s) => s.submitIntent(scenario.utterance));
                    }}
                  >
                    {scenario.label}
                  </button>
                ))}
              </div>
              <label>
                Caller utterance
                <input value={utterance} onChange={(e) => setUtterance(e.target.value)} />
              </label>
              <div className="row">
                <button className="btn" onClick={() => act((s) => s.submitIntent(utterance))}>Classify intent</button>
                <button className="btn ghost" onClick={() => act((s) => s.answerProtocolFaq(false))}>Answer bound protocol FAQ</button>
                <button className="btn rose" onClick={() => act((s) => s.triggerRedFlag('severe headache and visual changes'))}>
                  Instant Tier 3 warm transfer
                </button>
              </div>
              <div className="row">
                <button className="btn" onClick={() => act((s) => s.runEligibilityCheck())}>Run X12 270/271 eligibility</button>
                <button className="btn" onClick={() => act((s) => s.checkReferral('intra'))}>Check intra-org ServiceRequest</button>
                <button className="btn" onClick={() => act((s) => s.checkReferral('cross'))}>Check cross-org IHE 360X</button>
              </div>
              <div className="row">
                <label>
                  Bookable slot
                  <select value={slotId} onChange={(e) => setSlotId(e.target.value)}>
                    {(slots.length ? slots : store.slots.filter((slot) => slot.status === 'free')).map((slot) => (
                      <option key={slot.id} value={slot.id}>
                        {slot.id} · {slot.visitType} · {slot.start}
                      </option>
                    ))}
                  </select>
                </label>
                <button className="btn teal" onClick={() => act((s) => s.holdAndPrepare(slotId))}>Hold slot</button>
                <button className="btn teal" onClick={() => act((s) => s.confirmBooking())}>Confirm booking + recap</button>
                <button className="btn ghost" onClick={() => act((s) => s.endCall())}>End call / purge memory</button>
              </div>
            </section>
            <aside className="card stack">
              <h3>Live call state</h3>
              <StatusBlock snap={snap} />
              <div className="transcript">
                {(snap?.messages ?? ['Start a call to open the transcript.']).map((line, index) => (
                  <p key={`${line}-${index}`}>{line}</p>
                ))}
              </div>
            </aside>
          </div>
        )}

        {tab === 'consent' && (
          <div className="grid two">
            <section className="card stack">
              <h2>Upfront Consent & ACA Section 1557 Gate</h2>
              <p>{snap?.disclosureText ?? 'Start a call to present the opening disclosure before any PHI is collected.'}</p>
              <div className="row">
                <button className="btn teal" onClick={() => startCall()}>Present opening disclosure</button>
                <button className="btn" onClick={() => act((s) => s.acceptConsent())}>Log Consent + AuditEvent</button>
                <button className="btn amber" onClick={() => act((s) => s.declineConsent())}>Immediate human opt-out</button>
              </div>
              <div className="row">
                <button className="btn ghost" onClick={() => act((s) => s.selectLanguage('es', true))}>Spanish multilingual opt-in</button>
                <button className="btn rose" onClick={() => act((s) => s.requestInterpreter())}>Qualified human interpreter</button>
              </div>
              <p className="muted">
                45 CFR § 92.201: language assistance is free and timely. Multilingual AI is limited to
                routine logistics. Clinical, consent, cost, and red-flag content warm-transfers to a
                qualified human interpreter. Critical written recaps in another language require human review.
              </p>
            </section>
            <section className="card stack">
              <h3>Consent vs language preference</h3>
              <pre>{JSON.stringify(snap?.fhir.communicationVsConsent ?? store.consents.at(-1) ?? { note: 'No consent yet' }, null, 2)}</pre>
              <p>Interpreter required: <strong>{snap?.interpreterRequired ? 'Yes' : 'No'}</strong></p>
              <p>Fail-open destination: {snap?.failOpenDestination ?? '—'}</p>
            </section>
          </div>
        )}

        {tab === 'empi' && (
          <div className="grid two">
            <section className="card stack">
              <h2>Interactive EMPI Patient/$match Simulator</h2>
              <div className="grid three">
                {(['certain', 'probable', 'possible'] as const).map((key) => (
                  <label key={key}>
                    {key} threshold
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      max="1"
                      value={thresholds[key]}
                      onChange={(e) => setThresholds({ ...thresholds, [key]: Number(e.target.value) })}
                    />
                  </label>
                ))}
              </div>
              <div className="row">
                {ASR_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    className="btn ghost"
                    onClick={() => setEmpiIdentity({ given: preset.given, family: preset.family, dob: preset.dob, zip: preset.zip })}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
              <div className="grid two">
                <label>Given<input value={empiIdentity.given} onChange={(e) => setEmpiIdentity({ ...empiIdentity, given: e.target.value })} /></label>
                <label>Family<input value={empiIdentity.family} onChange={(e) => setEmpiIdentity({ ...empiIdentity, family: e.target.value })} /></label>
                <label>DOB<input value={empiIdentity.dob} onChange={(e) => setEmpiIdentity({ ...empiIdentity, dob: e.target.value })} /></label>
                <label>ZIP<input value={empiIdentity.zip} onChange={(e) => setEmpiIdentity({ ...empiIdentity, zip: e.target.value })} /></label>
              </div>
              <div className="row">
                <button
                  className="btn teal"
                  onClick={() => {
                    store.thresholds = { ...thresholds };
                    const result = patientMatch(store, empiIdentity);
                    setEmpiResult(JSON.stringify(result, null, 2));
                    refresh();
                  }}
                >
                  Run Patient/$match
                </button>
                <button
                  className="btn ghost"
                  onClick={() => setEmpiResult(JSON.stringify(attemptAutoMerge(), null, 2))}
                >
                  Attempt auto-merge (must refuse)
                </button>
              </div>
              <div className="row">
                <label>Caller-supplied phone<input value={callerPhone} onChange={(e) => setCallerPhone(e.target.value)} /></label>
                <button
                  className="btn amber"
                  onClick={() => {
                    const result = dispatchOtp(store, 'syn-pat-001', callerPhone);
                    setEmpiResult(JSON.stringify(result, null, 2));
                  }}
                >
                  Try OTP to this number
                </button>
                <button
                  className="btn teal"
                  onClick={() => {
                    const result = dispatchOtp(store, 'syn-pat-001');
                    setEmpiResult(JSON.stringify({ ...result, sandboxCode: 'hidden-until-demo' }, null, 2));
                  }}
                >
                  OTP to EMPI contact only
                </button>
              </div>
              <pre>{empiResult || 'Match results appear here. PHI is never returned for uncertain grades.'}</pre>
            </section>
            <section className="card stack">
              <h3>HIM Duplicate Review Queue</h3>
              <p className="muted">Probable, possible, and duplicate hits are queued. Auto-merge is forbidden.</p>
              {himQueue.length === 0 && <p>Queue is empty.</p>}
              {himQueue.map((item) => (
                <div key={item.id} className="zone slate">
                  <strong>{item.id}</strong>
                  <p>{item.reason}</p>
                  <p className="muted">Candidates: {item.candidateIds.join(', ')}</p>
                </div>
              ))}
              <h3>Synthetic EMPI roster</h3>
              <div className="table-wrap">
              <table>
                <thead><tr><th>Patient</th><th>DOB</th><th>EMPI phone</th></tr></thead>
                <tbody>
                  {SYNTHETIC_PATIENTS.map((patient) => (
                    <tr key={patient.id}>
                      <td>{patient.given} {patient.family}</td>
                      <td>{patient.dob}</td>
                      <td>{patient.phone}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            </section>
          </div>
        )}

        {tab === 'inspector' && (
          <div className="grid two">
            <section className="card stack">
              <h2>Live Protocol & Boundary Inspector</h2>
              <p className="muted">HL7 v2 SIU S12–S15 with scheduling-only ZAI-1–ZAI-7. Financial fields are rejected on SIU.</p>
              <textarea value={inspectorSiu} onChange={(e) => setSiuDraft(e.target.value)} placeholder="SIU message appears after a booking or S15 cancel." />
              <div className="row">
                <button className="btn ghost" onClick={() => setSiuDraft(`${snap?.siu?.raw ?? ''}\rIN1|1|SYNPLAN|COPAY|ELIGIBILITY`)}>
                  Inject financial fields
                </button>
                <button className="btn" onClick={() => setSiuDraft(snap?.siu?.raw ?? '')}>Restore generated SIU</button>
              </div>
              {siuValidation && (
                <p className={siuValidation.ok ? 'pass' : 'fail'}>
                  {siuValidation.ok ? 'SIU boundary valid' : siuValidation.errors.join(' ')}
                </p>
              )}
              <h3>Separated financial / eligibility rail</h3>
              <pre>{snap?.x12 ? `${snap.x12.inquiry270}\n\n${snap.x12.response271}\n\n${snap.x12.review278 ?? 'X12 278 / CRD-PAS: not required'}` : 'Run eligibility during a verified call.'}</pre>
            </section>
            <section className="card stack">
              <h3>FHIR R4 resources, AIAST, SMS vs portal</h3>
              <pre>{JSON.stringify(snap?.fhir ?? { note: 'No FHIR payload yet' }, null, 2)}</pre>
              <h3>TCPA / minimum-necessary SMS</h3>
              <pre>{snap?.sms?.body ?? 'No SMS (missing consent or booking).'}</pre>
              <h3>Secure portal recap</h3>
              <pre>{JSON.stringify(snap?.portal ?? { note: 'Portal recap holds sensitive details.' }, null, 2)}</pre>
              <p className="muted">Pure Tier 3 warm transfers emit zero SIU and log only to AuditEvent. ZAI-6 appears on SIU only when a scheduling event such as S15 accompanies escalation.</p>
              <button className="btn amber" onClick={() => act((s) => s.cancelWithEscalation('HEADACHE_OB'))}>
                Emit S15 cancel with ZAI-6
              </button>
            </section>
          </div>
        )}

        {tab === 'nurse' && (
          <div className="grid two">
            <section className="card stack">
              <h2>Nurse Desktop Warm-Handoff Panel</h2>
              <div className="row">
                {(['fhircast', 'cti', 'smart'] as const).map((mode) => (
                  <button
                    key={mode}
                    className={handoffMode === mode ? 'btn teal' : 'btn ghost'}
                    onClick={() => {
                      setHandoffMode(mode);
                      act((s) => s.setHandoffMode(mode));
                    }}
                  >
                    {mode === 'fhircast' ? 'FHIRcast Patient-open' : mode === 'cti' ? 'CTI screen-pop fallback' : 'SMART on FHIR fallback'}
                  </button>
                ))}
              </div>
              <p>
                Mode: <strong>{snap?.handoff.mode ?? handoffMode}</strong>. Patient-open fires only for an EMPI-verified patient.
              </p>
              <pre>{JSON.stringify(snap?.handoff.fhirCast ?? { note: 'No Patient-open notification' }, null, 2)}</pre>
              <div>
                <span className="policy">AIAST</span>
                <span className="policy">status = in-progress</span>
                <span className="policy">non-portal-release</span>
                <span className="policy">auto-expire 72h</span>
              </div>
              <pre>{JSON.stringify(snap?.handoff.questionnaire ?? { note: 'No QuestionnaireResponse yet' }, null, 2)}</pre>
            </section>
            <section className="card stack">
              <h3>Lightweight nurse DOB re-verification</h3>
              <p>{snap?.handoff.nursePrompt ?? 'Warm-transfer a verified caller to populate the nurse prompt.'}</p>
              <label>Caller date of birth<input value={nurseDob} onChange={(e) => setNurseDob(e.target.value)} /></label>
              <button className="btn teal" onClick={() => act((s) => s.nurseVerifyDob(nurseDob))}>Confirm chart identity</button>
              <p>Nurse verified: {snap?.handoff.questionnaire?.nurseVerified ? 'Yes' : 'No'}</p>
              <p>Chart committed: {snap?.handoff.chartCommitted ? 'Yes' : 'No — remains unverified until clinician review'}</p>
            </section>
          </div>
        )}

        {tab === 'memory' && (
          <div className="grid two">
            <section className="card stack">
              <h2>Stateless In-Session Memory Verifier</h2>
              <div className="kpi">{snap?.memory.bytes ?? 0} bytes</div>
              <p>Active call memory: {snap?.memory.active ? 'yes' : 'no'} · Purged: {snap?.memory.purged ? 'yes' : 'no'}</p>
              {snap?.phase === 'acd_fallback' && (
                <p className="muted">The call is fail-open routed to human staff. End the call to purge ephemeral working memory to 0 bytes.</p>
              )}
              <pre>{JSON.stringify(snap?.memory.working ?? { purged: true, bytes: 0 }, null, 2)}</pre>
              <button className="btn rose" onClick={() => act((s) => s.endCall())}>End call and purge to 0 bytes</button>
              <h3>Durable preferences live only in the synthetic EHR</h3>
              <pre>{JSON.stringify(durable, null, 2)}</pre>
              <p>Vendor retained PHI bytes: {snap?.vendorRetainedPhiBytes ?? store.vendorRetained.length}</p>
            </section>
            <section className="card stack">
              <h2>Fail-Open ACD Downtime Toggle</h2>
              <div className="failopen stack">
                <label className="check"><input type="checkbox" onChange={(e) => {
                  if (!sessionRef.current || sessionRef.current.snapshot().phase === 'ended' || sessionRef.current.snapshot().phase === 'idle') startCall();
                  act((s) => s.setDowntime({ ehrApi: e.target.checked }));
                }} /> EHR API downtime / timeout</label>
                <label className="check"><input type="checkbox" onChange={(e) => {
                  if (!sessionRef.current || sessionRef.current.snapshot().phase === 'ended' || sessionRef.current.snapshot().phase === 'idle') startCall();
                  act((s) => s.setDowntime({ voiceGateway: e.target.checked }));
                }} /> Voice gateway downtime / timeout</label>
                <label className="check"><input type="checkbox" onChange={(e) => {
                  if (!sessionRef.current || sessionRef.current.snapshot().phase === 'ended' || sessionRef.current.snapshot().phase === 'idle') startCall();
                  act((s) => s.setDowntime({ eligibility: e.target.checked }));
                }} /> Eligibility rail timeout</label>
              </div>
              <p>Current phase: <strong>{snap?.phase ?? 'idle'}</strong></p>
              <p>Fallback destination: <strong>{snap?.failOpenDestination ?? 'none'}</strong></p>
              <p className="muted">Any downtime or timeout immediately routes to the human ACD queue, interpreter, or triage nurse. The path never dead-ends.</p>
            </section>
          </div>
        )}

        {tab === 'training' && (
          <section className="card stack">
            <h2>Front-Desk and Triage Staff Training Simulation</h2>
            <p className="muted">Gate 13 requires every go-live staff member to review an unverified AI summary and re-verify caller identity.</p>
            <button className="btn teal" onClick={() => { trainAllGoLiveStaff(store); refresh(); }}>Complete training for all synthetic staff</button>
            <div className="table-wrap">
            <table>
              <thead><tr><th>Staff</th><th>Role</th><th>Trained</th><th></th></tr></thead>
              <tbody>
                {staff.map((member) => (
                  <tr key={member.id}>
                    <td>{member.name}</td>
                    <td>{member.role}</td>
                    <td className={member.trained ? 'pass' : 'fail'}>{member.trained ? 'Complete' : 'Pending'}</td>
                    <td>
                      <button className="btn ghost" onClick={() => { completeStaffTraining(store, member.id); refresh(); }}>
                        Run handoff simulation
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </section>
        )}

        {tab === 'gates' && (
          <section className="card stack">
            <h2>Automated 15-Gate Table 3 Conformance Suite</h2>
            <p className="muted">The same executable gates run in the CLI via npm test / npm run conformance.</p>
            <div className="row">
              <button className="btn teal" onClick={() => setReport(runAllGates())}>Run All 15 Gates</button>
              <button className="btn ghost" onClick={downloadReport} disabled={!report}>Download JSON conformance report</button>
            </div>
            {report && (
              <>
                <p>
                  Result: <strong>{report.passed}/{report.total}</strong> passed · {report.failed} failed · {SYNTHETIC_BADGE}
                </p>
                <div className="table-wrap">
                <table className="gates-table">
                  <thead>
                    <tr><th>#</th><th>Check</th><th>Standard</th><th className="result">Result</th></tr>
                  </thead>
                  <tbody>
                    {report.gates.map((gate) => (
                      <tr key={gate.id}>
                        <td>{gate.id}</td>
                        <td>
                          <strong>{gate.name}</strong>
                          <div className="muted">{gate.standard}</div>
                          <div className="muted">{gate.criterion}</div>
                          <div className="muted">{gate.evidence.join(' · ')}</div>
                        </td>
                        <td>{gate.standard}</td>
                        <td className={`result ${gate.passed ? 'pass' : 'fail'}`}>{gate.passed ? 'PASS' : 'FAIL'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </div>
              </>
            )}
          </section>
        )}
      </main>
      <footer className="site-footer">
        <p>
          Devika Agarwal · Independent · ORCID{' '}
          <a href="https://orcid.org/0009-0000-5007-4532" target="_blank" rel="noreferrer">
            0009-0000-5007-4532
          </a>{' '}
          · MIT License · Synthetic data only — no real PHI
        </p>
      </footer>
    </div>
  );
}

function StatusBlock({ snap }: { snap: SessionSnapshot | null }) {
  if (!snap) return <p className="muted">No active call.</p>;
  return (
    <div className="stack">
      <div><strong>Phase:</strong> {snap.phase}</div>
      <div><strong>Tier:</strong> {snap.tier ?? '—'}</div>
      <div><strong>PHI disclosed:</strong> {snap.phiDisclosed ? 'yes' : 'no'}</div>
      <div><strong>Match:</strong> {snap.match ? `${snap.match.grade} (${snap.match.score})` : '—'}</div>
      <div><strong>OTP:</strong> {snap.otpVerified ? 'verified' : snap.otpSentTo ?? 'not sent'}</div>
      <div><strong>Memory:</strong> {snap.memory.bytes} bytes</div>
    </div>
  );
}

function ArchitecturePanel() {
  return (
    <div className="grid">
      <section className="card">
        <h2>Figure 1 · Five-hop trust boundary</h2>
        <p className="muted">Zero-retention voice processing stays outside the hospital EHR perimeter. Deterministic rules, EMPI, scheduling, and audit stay inside.</p>
      </section>
      <div className="grid three">
        <article className="zone navy">
          <h3>Zone 1 · Caller and telephony</h3>
          <p>Inbound IVR/SIP, upfront AI and recording disclosure, language choice under 45 CFR § 92.201, deterministic 3-tier intent matrix.</p>
        </article>
        <article className="zone teal">
          <h3>Zone 2 · External voice AI</h3>
          <p>HIPAA BAA, Zero Retention Mode, ephemeral speech processing, no stored audio or transcript, no persistent vendor memory.</p>
        </article>
        <article className="zone slate">
          <h3>Zone 3 · Hospital orchestration</h3>
          <p>SMART on FHIR backend services, Patient/$match, select-only EMPI, X12 eligibility rail, Slot/Appointment or SIU+ZAI, AuditEvent + Provenance.</p>
        </article>
      </div>
      <div className="grid two">
        <article className="zone">
          <h3>Zone 4 · EHR and nurse desktop</h3>
          <p>Verified schedule and written recap, FHIRcast Patient-open or CTI/SMART fallback, unverified AIAST QuestionnaireResponse, nurse DOB re-verification.</p>
        </article>
        <article className="failopen">
          <h3>Deterministic fail-open safety rail</h3>
          <p>EHR scheduling API, eligibility check, or voice gateway timeout/downtime; uncertain or multi-candidate EMPI match; ACA interpreter need; clinical red flag; peak concurrent-call throttling. Destination is always a human ACD queue, qualified interpreter, or triage nurse.</p>
        </article>
      </div>
    </div>
  );
}
