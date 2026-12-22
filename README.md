# Clinical Voice AI Scheduling Sandbox

Vendor-neutral, MIT-licensed companion software for the *Applied Clinical Informatics* reference architecture:

**Closing the Front-Door Gap: A Reference Interoperability and Safety Architecture for EHR-Integrated Clinical Voice AI Scheduling Agents**

This repository implements an interactive web sandbox and an executable **15-gate Table 3 conformance suite**. It is a teaching and readiness tool, not a live clinical system.

> **SYNTHETIC DATA ONLY — NO REAL PHI**  
> Every patient, provider, slot, referral, coverage record, telephone number, and message in this project is synthetic.

## Live demo

- GitHub Pages: https://daks-cpu.github.io/ehr-voice-ai-scheduling-ref/
- Source: https://github.com/daks-cpu/ehr-voice-ai-scheduling-ref

Author: Devika Agarwal · Affiliation: Independent · ORCID: [0009-0000-5007-4532](https://orcid.org/0009-0000-5007-4532) · License: MIT · Synthetic data only.

## Why this exists

Front-door voice agents fail when they behave like standalone conversational wrappers. Safe scheduling is an EHR interoperability workflow:

1. Resolve identity against the EMPI with `Patient/$match` before any PHI is discussed.
2. Bind logistics calls to live slots, eligibility, exact provider identity, and referral state.
3. Keep hospital-side audit inside the EHR perimeter while the external voice layer retains zero PHI.
4. Warm-transfer clinical red flags with verified chart context and an unverified `QuestionnaireResponse`.

The sandbox follows the five-hop trust boundary in Figure 1: telephony, zero-retention voice processing, hospital orchestration, FHIR or legacy HL7 v2 scheduling, and resolution or warm escalation.

## What you can run

### Interactive web sandbox

- 3-tier synthetic OB/GYN call simulator  
  - Tier 1: 15-minute late arrival and routine reschedule  
  - Tier 2: eligibility, intra-organization `ServiceRequest` linkage, cross-organization IHE 360X arrival check, and bound protocol FAQ  
  - Tier 3: pregnancy red-flag headache / visual changes with instant zero-booking warm transfer
- Upfront AI and recording consent, immediate human opt-out, multilingual opt-in, and 45 CFR § 92.201 interpreter escalation
- EMPI `Patient/$match` simulator with organization-tunable thresholds, ASR presets, OTP limited to the EMPI-registered contact, and a HIM duplicate-review queue
- Protocol and boundary inspector for HL7 v2 `SIU` `S12`–`S15` plus scheduling-only `ZAI-1`–`ZAI-7`, X12 270/271 and 278, FHIR R4 `Slot` / `Appointment` / `AuditEvent` / `Consent`, and TCPA minimum-necessary SMS
- Nurse desktop warm-handoff panel with `FHIRcast` `Patient-open` and CTI / SMART on FHIR fallbacks
- Stateless in-session memory verifier and fail-open ACD downtime toggles
- In-browser **Run All 15 Gates** panel with a downloadable JSON report

### Command-line conformance suite

```bash
npm install
npm test
npm run conformance
```

`npm test` executes the Table 3 gates. `npm run conformance` prints the same pass/fail results.

## Architecture rules encoded in the engine

| Rule | Implementation |
| --- | --- |
| EMPI before PHI | Chart context stays sealed until a single `certain` match and OTP succeed |
| OTP destination | One-time passcodes go only to the EMPI-registered contact |
| Select-only matching | `probable`, `possible`, and duplicate hits escalate; zero auto-merge; zero voice-created charts |
| Slot safety | Rule-based visibility, `$hold` against double-booking, unused holds auto-release |
| Eligibility rail | X12 270/271 and 278 / coverage-requirement checks stay off `SIU` |
| Referral split | Intra-system `Appointment.basedOn`; missing IHE 360X referrals are disclosed, not invented |
| `ZAI` scope | `ZAI-1`–`ZAI-7` on scheduling `SIU` only; full HL7 v2 DTM timestamps; pure Tier 3 emits zero `SIU` |
| Warm handoff | `Patient-open` only for EMPI-verified patients; `QuestionnaireResponse.status = in-progress` |
| Memory | Ephemeral working memory is purged at call end; durable preferences are read from the synthetic EHR |
| Fail-open | EHR, eligibility, or voice-gateway downtime routes immediately to a human queue |

## Local development

```bash
npm install
npm run dev
```

The sandbox listens on `http://127.0.0.1:43123`.

```bash
npm run build
npm test
```

## Citation

If you use this software, please cite it using [`CITATION.cff`](CITATION.cff):

Devika Agarwal. *Vendor-Neutral Clinical Voice AI Scheduling Sandbox and 15-Gate Conformance Suite*. Independent. ORCID: [0009-0000-5007-4532](https://orcid.org/0009-0000-5007-4532).

## License

MIT. See [`LICENSE`](LICENSE).

## Limitations

This companion implements the published reference architecture with synthetic scenarios. It does not connect to a production EHR, payer, or telephony platform. Specialty-specific triage rules beyond the synthetic OB/GYN examples require separate clinical governance. The `ZAI` segment is a locally documented HL7 v2 convention, not an adopted HL7 standard.
