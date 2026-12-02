# Agents.md

Guidance for coding agents working in the **VaaniGrid HealthOps & Forge** repository.

## Project Overview

VaaniGrid is a full-stack, multilingual (Hinglish, Hindi, Kannada, English), voice-first agentic healthcare operations platform paired with **VaaniGrid Forge** for repository-aware Harbor benchmark task generation and mutation testing.

- **HealthOps**: Six-agent clinical operations workflow (patient registration, OPD scheduling, lab specimen tracking, pharmacy/supply inventory, human-in-the-loop approvals, proactive SLA alerts, shift handover briefs, and de-identified analytics).
- **VaaniGrid Forge**: Generates Harbor benchmark packages (`task.toml`, `instruction.md`, `Dockerfile`, pytest suites, reference patches), evaluates 7-dimension difficulty scores, and runs mutation suites against HealthOps security and domain invariants.

## Tech Stack & Runtime

- **Frontend**: React 19, TypeScript, Tailwind CSS v4 (`@tailwindcss/vite`), Lucide icons, Motion.
- **Backend**: Express 4 (`server.ts`) running on port `3000`. In development, `server.ts` mounts Vite 8 in middleware mode; in production, it serves `dist/`.
- **AI / Voice**: `@google/genai` used strictly server-side in `src/server/geminiService.ts`.
- **Testing**: Node's built-in `node:test` and `node:assert/strict` executed via `tsx`.

## Common Commands

```bash
npm run dev       # Start Express + Vite dev server on http://localhost:3000
npm test          # Run domain unit tests (tsx --test src/domain/healthOps.test.ts)
npm run lint      # Type-check with tsc --noEmit
npm run build     # Build production frontend bundle to dist/
npm run start     # Run production server (node server.ts)
```

> Do not run plain `node --test` on TypeScript test files; use `npm test` or `npx --yes tsx --test <file>` so extensionless imports and TypeScript syntax resolve properly.

## Environment Variables

Defined in `.env.example`:

- `GEMINI_API_KEY`: Required server-side for Gemini intent parsing, transcription, TTS, and Forge task generation. Never expose in client bundles or add UI inputs for API keys.
- `APP_URL`: Runtime deployment URL.
- `DISABLE_HMR`: Handled in `vite.config.ts`; do not remove or modify the HMR/watcher guard.

## Repository Structure

```text
server.ts                           # Express API routes + Vite middleware / static serving (port 3000)
src/
  App.tsx                           # App shell, navigation, facility & staff role context switcher
  main.tsx                          # React entry point
  index.css                         # Tailwind v4 entry (@import "tailwindcss";) and theme tokens
  services/api.ts                   # Typed client fetch wrappers for all /api/* routes
  server/geminiService.ts           # Server-side @google/genai calls (intent, STT, TTS, Forge)
  components/
    VoiceWorkspace.tsx              # Multilingual voice command, mic capture, read-back & proposals
    PatientsView.tsx                # Facility patient registry and OPD appointment schedule
    LabPharmacyView.tsx             # Specimen status progression and inventory stock movements
    ApprovalsAuditView.tsx          # Human approvals, IAM/outbox/reconciliation controls & audit log
    ShiftHandoverView.tsx           # Proactive alerts, shift handover brief & de-identified analytics
    ForgeWorkspace.tsx              # Harbor task generator, validation gates & mutation benchmarks
  domain/                           # Pure business logic (keep decoupled from React UI)
    types.ts                        # Shared domain, workflow, security, and Forge TypeScript types
    securityGateway.ts              # Model Armor screening, DLP redaction, IAM boundaries, challenges
    policyEngine.ts                 # Facility tenant isolation, RBAC, clinical boundaries, approval rules
    stateMachine.ts                 # WorkflowState transitions, optimistic locking, interruption reset
    patientMatcher.ts               # 6-stage Unicode/transliteration, exact ID, trigram & phonetic matching
    clinicalCatalogue.ts            # Facility clinical vocabulary grounding (LOINC / SKU aliases)
    speechEvidence.ts               # Gemini Live vs. independent STT confidence policies
    proactiveEngine.ts              # SLA/expiry/low-stock alerts, shift handover, approved analytics views
    healthOpsStore.ts               # Operational store, seed data, idempotency, outbox & saga logic
    forgeEngine.ts                  # Harbor task packaging, difficulty scoring & mutation testing
    healthOps.test.ts               # Deterministic unit test suite (18 domain & security tests)
```

## Non-Negotiable Domain & Security Invariants

Any change to HealthOps workflows, APIs, or domain logic **must preserve** these guarantees:

1. **Model Armor Input & Output Screening (`src/domain/securityGateway.ts`)**
   - Screen all incoming voice/text utterances with `ModelSecurityGateway.screenInput()` **before** invoking Gemini, and screen raw model output with `ModelSecurityGateway.screenOutput()`.
   - Blocked prompt injection, policy evasion, data exfiltration, or tenant spoofing attempts must transition directly to `REJECTED` with a security audit record.

2. **Per-Agent IAM Least-Privilege (`AGENT_SERVICE_ACCOUNTS`, `assertAgentPrivilege`)**
   - `OrchestratorAgent` may only plan, delegate, and request proposals—it must never hold `transaction.commit`.
   - Only `TransactionAgent` is authorized to commit operational mutations, acquire idempotency locks, and insert outbox events.

3. **Strict Facility-Scoped Tenant Isolation & RBAC (`src/domain/policyEngine.ts`)**
   - All reads and writes are scoped to the active `facilityId` (seeded facilities: `fac-dhm-01`, `fac-blr-02`).
   - Inactive staff and cross-facility operations must be denied (`POLICY_INACTIVE_STAFF`, `POLICY_CROSS_FACILITY_DENIED`) and audited.
   - Respect `ROLE_ALLOWED_ACTIONS` across `NURSE`, `RECEPTIONIST`, `PHARMACIST`, `LAB_TECHNICIAN`, `INVENTORY_MANAGER`, `HOSPITAL_ADMIN`, and `DOCTOR`.

4. **Clinical Safety Boundary (`detectClinicalBoundaryViolation`)**
   - VaaniGrid automates administrative and operational workflows only.
   - Requests involving diagnosis, prescribing, medication dosage changes, treatment plans, or altering completed lab results must escalate (`ESCALATE_CLINICIAN` / `clinical_escalation`) and never execute autonomously.

5. **Human-in-the-Loop Approvals & Deadlines**
   - Lab orders (`create_sample_collection_task` or compound intake with lab tests) initiated by non-`DOCTOR` staff require `DOCTOR` approval (`CLINICAL_LAB_ORDER`).
   - Stock adjustments of magnitude `>= 20` units initiated by non-`HOSPITAL_ADMIN` staff require `HOSPITAL_ADMIN` approval (`INVENTORY_EXCEPTION`).
   - Approvers must be active, belong to the same facility, and hold the exact `requiredRole` (`canDecideApproval`).

6. **Workflow State Machine & Version-Bound Confirmation (`src/domain/stateMachine.ts`)**
   - All state changes must pass `ALLOWED_TRANSITIONS` and optimistic `stateVersion` checks via `transitionWorkflow()`.
   - Any speech interruption or proposal edit (`applyInterruptionCorrection`) must increment `proposalVersion`, set `userConfirmed = false`, rotate the `idempotencyKey`, invalidate prior challenges, and issue a fresh version-bound `ConfirmationChallenge` (`VG-XXXX`).

7. **6-Stage Phonetic Patient Matching (`src/domain/patientMatcher.ts`)**
   - Never auto-select or auto-merge ambiguous matches (exact name collisions, trigram hits, or Indic phonetic/Devanagari/Kannada transliteration matches such as `"Rahool Sharmah"` or `"राहुल शर्मा"`). Always return `AMBIGUOUS` / `CLARIFICATION` for staff verification.
   - Brand-new patient registration requires mandatory demographic fields (`fullName`, 10-digit `phone`, `dob`, `gender`).

8. **Clinical Vocabulary Grounding & Speech Confidence (`clinicalCatalogue.ts`, `speechEvidence.ts`)**
   - Ground spoken lab tests, medicines, and consumables against the facility catalogue before proposing actions.
   - Apply field-specific confidence thresholds: low `patient_name` confidence halts the workflow (`STOP_WORKFLOW`), low `phone`/`quantity`/`test_name` requires `MANUAL_ENTRY`, and uncertain `appointment_time` triggers `ASK_CLARIFICATION`.

9. **DLP PHI Redaction (`PrivacyRedactionService`)**
   - Redact ABHA IDs, phone numbers, dates of birth, Aadhaar-like IDs, non-service-account emails, and patient names before writing audit logs, outbox payloads, or analytics outputs. Preserve `*.iam.gserviceaccount.com` service account identifiers.

10. **Idempotency, Transactional Outbox & Saga Compensation (`healthOpsStore.ts`)**
    - Replaying an identical `idempotencyKey` must deduplicate and commit at most once.
    - Enqueue durable `outboxEvents` alongside committed transactions so Pub/Sub outages leave events `PENDING`/`RETRYING` and recovery publishes without duplicate writes.
    - Support saga compensation (`compensateWorkflowSaga`) to roll back pending downstream steps cleanly.

11. **De-Identified Analytics Only (`src/domain/proactiveEngine.ts`)**
    - Never execute LLM-generated SQL. Only serve the four allow-listed parameterized views (`department_turnaround`, `approval_sla_metrics`, `inventory_risk_exposure`, `security_gateway_summary`) with zero patient-level PHI.

## AI & Voice Service Guidelines (`src/server/geminiService.ts`)

- All `@google/genai` calls live exclusively in `src/server/geminiService.ts` and are exposed via `/api/voice/*` and `/api/forge/*` routes in `server.ts`.
- Current model assignments:
  - Multilingual intent parsing: `gemini-3.1-flash-lite` (fallback: `gemini-4-hydrogen`) with strict JSON `responseSchema`.
  - Harbor task generation: `gemini-4-hydrogen` (fallback: `gemini-3.1-flash-lite`) with `ThinkingLevel.MEDIUM`.
  - Audio transcription: `gemini-3.5-transcribe`.
  - Spoken read-back synthesis: `gemini-3.8-flash-lite-tts` (`responseModalities: ['AUDIO']`).
- Preserve transient retry/fallback handling for `429` / `503` / `UNAVAILABLE` responses.

## Frontend & Coding Conventions

- **Decouple logic from UI**: Place rules, matchers, state machines, and calculations in `src/domain/`; keep `src/components/` focused on rendering and user interaction.
- **API layer**: Route all frontend network calls through `src/services/api.ts`.
- **Styling**: Use Tailwind CSS utility classes (`src/index.css` imports `@import "tailwindcss";`). Avoid inline `style` objects and separate CSS files.
- **Accessibility & iframe safety**: Use native interactive HTML elements (`<button>`, `<select>`, `<input>` with `<label>`) with descriptive labels. Never use `window.alert` or `window.open`.
- **Server configuration**: Keep Express in `server.ts`; never mount Express inside `vite.config.ts`. Do not rename the application in `metadata.json`.

## Verification Checklist

Before finishing a task:

1. Add or update unit tests in `src/domain/healthOps.test.ts` for any domain, security, state machine, or Forge logic changes.
2. Run `npm test` and confirm all tests pass.
3. Run `npm run lint` (`tsc --noEmit`) and `npm run build` (`vite build`) with zero errors.
4. For UI changes, verify the rendered views in a browser after restarting the dev server (HMR is disabled).
