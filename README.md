# VaaniGrid HealthOps & Forge

A full-stack, multilingual (**Hinglish**, **Hindi**, **Kannada**, **English**), voice-first agentic healthcare operations platform powered by Gemini, paired with **VaaniGrid Forge** for repository-aware Harbor benchmark task generation and safety mutation testing.

VaaniGrid automates administrative and operational clinic workflows—patient onboarding, identity verification, OPD scheduling, lab sample tracking, inventory control, and clinician approvals—while enforcing strict clinical safety boundaries, facility tenant isolation, and human-in-the-loop governance.

---

## Core Workspaces & Capabilities

| Workspace | Capabilities |
| :--- | :--- |
| **Live VoiceOps** | Real-time bidirectional voice streaming (`/api/voice/live`), push-to-talk / continuous / manual modes, audio transcription, spoken read-back synthesis, multi-turn clinic+user session context, interruption handling with version-bound confirmation challenges (`VG-XXXX`), proactive clinic alerts, and multimodal capture ("Speak, Show, Confirm, Done") for prescriptions, lab reports, referrals, and tube barcodes. |
| **Identity & ID Agent** | Camera/file/PDF OCR for Indian identity documents (`AADHAAR`, `ABHA`, `PAN`, `DRIVING_LICENCE`, `PASSPORT`, `VOTER_ID`, `INSURANCE_CARD`), blur/glare/crop/tamper quality gates, automatic Aadhaar masking (`XXXX-XXXX-1234`), explicit patient consent checks, alternative registration without ID, and a canonical `VG-PAT` Patient Identity Hub. |
| **Patients & Schedule** | Facility-scoped patient registry, fast 6-stage Unicode/Indic transliteration and phonetic patient matching (e.g., `"राहुल शर्मा"`, `"Rahool Sharmah"`), OPD appointment scheduling, and one-click patient pinning into the active VoiceOps session. |
| **Lab & Samples** | Specimen collection status lifecycle (`COLLECTED` → `IN_LAB_PROCESSING` → `RESULT_READY`), lab sample barcode verification against expected patients, and pharmacy/consumable inventory movements with automated threshold approval gating. |
| **Approvals & FHIR** | Human-in-the-loop approval queue (`DOCTOR` sign-off for lab orders, `HOSPITAL_ADMIN` sign-off for large stock adjustments), SLA deadline escalation, FHIR adapters, transactional outbox & Pub/Sub outage/recovery simulation, FHIR reconciliation, IAM boundary verification, and DLP-redacted audit logs. |
| **Agent Health & Evals** | 13-domain Agent Capability Registry, modality access matrix (voice, image, document, system data), observable certainty bands, and a release-blocking negative safety evaluation suite. |
| **Clinic Config & Economics** | Role-protected (`HOSPITAL_ADMIN`) clinic operational profiles (working hours, slot duration, enabled languages, approved lab catalogue), pilot tier & unit economics modeling, per-user accessibility theme switcher (`clinic-clinical` and `high-contrast`), and optional Google Sign-In with Firestore cloud sync. |
| **VaaniGrid Forge APIs** | Repository-aware Harbor benchmark package generation (`task.toml`, `instruction.md`, `Dockerfile`, pytest suites, reference patches), 7-dimension task difficulty scoring, validation checks, and mutation testing (`/api/forge/*`). |

### Additional Built-In Features
- **Interactive Voice Command Guide**: Press `?` anywhere in the app (outside text inputs) or click **Voice Guide** to browse role- and tab-aware multilingual commands and launch them directly in Live VoiceOps.
- **Narrated Product Walkthrough**: Click **Watch Demo** (or append `?demo=1` to the URL) to view the chaptered product demo video with captions.
- **Progressive Web App (PWA) & Offline Support**: Built with `vite-plugin-pwa` and Workbox runtime caching, automatic clinic state cache warming, an offline status banner, and automatic resync when connectivity returns.

---

## Architecture & Tech Stack

- **Frontend**: React 19, TypeScript, Tailwind CSS v4 (`@tailwindcss/vite`), Lucide icons, Motion (`motion/react`).
- **Backend**: Express 4 (`server.ts`) listening on port `3000` with an attached `ws` WebSocket server (`/api/voice/live`). Mounts Vite 8 in middleware mode during development and serves the built `dist/` bundle in production.
- **Server-Side Gemini Integration** (`@google/genai` in `src/server/geminiService.ts` & `src/server/liveVoiceGateway.ts`):
  - **Real-Time Live Voice**: `gemini-3.8-live` (bidirectional audio + live input/output transcription).
  - **Multilingual Intent & Entity Extraction**: `gemini-3.1-flash-lite` (fallback: `gemini-4-hydrogen`, plus deterministic parser safety net) with strict JSON schemas.
  - **Audio Transcription**: `gemini-3.5-transcribe`.
  - **Spoken Read-Back TTS**: `gemini-3.8-flash-lite-tts` / `gemini-3.8-flash-tts` (`audio/wav`).
  - **Identity OCR & Multimodal Clinical Vision**: `gemini-4-hydrogen`.
  - **Harbor Task Generation (Forge)**: `gemini-4-hydrogen` (fallback: `gemini-3.1-flash-lite`).
- **Cloud Persistence & Auth**: Firebase Authentication (Google Sign-In) and Cloud Firestore for user preferences, isolated PII accounts, voice drafts, clinic configs, and PHI-redacted workflow history (`firebase-blueprint.json`, `firestore.rules`).
- **Testing**: Node's built-in `node:test` and `node:assert/strict` executed via `tsx`.

---

## Security & Clinical Safety Invariants

VaaniGrid enforces layered operational and clinical safety controls across both the backend domain engine and Firestore rules (see `security_spec.md` and `Agents.md` for full details):

1. **Model Armor Screening**: Every voice/text utterance is screened by `ModelSecurityGateway.screenInput()` *before* reaching Gemini, and raw LLM outputs are screened by `ModelSecurityGateway.screenOutput()`. Prompt injection, exfiltration, and policy evasion attempts are blocked and audited.
2. **Clinical Safety Boundary**: VaaniGrid automates administrative operations only. Requests to diagnose, prescribe medication, alter dosages, recommend treatment, or modify completed lab results automatically trigger `clinical_escalation` and never execute autonomously.
3. **Least-Privilege Agent IAM**: `OrchestratorAgent` can only plan and propose workflows; only `TransactionAgent` is authorized to commit operational mutations, acquire idempotency locks, and write transactional outbox events.
4. **Facility Tenant Isolation & RBAC**: All queries, patient matches, and writes are strictly scoped to the active clinic (`fac-blr-02` Namma Diagnostics Bengaluru or `fac-dhm-01` Dharmawala Community Hospital Dehradun) and validated against active staff roles (`RECEPTIONIST`, `NURSE`, `DOCTOR`, `LAB_TECHNICIAN`, `PHARMACIST`, `INVENTORY_MANAGER`, `HOSPITAL_ADMIN`).
5. **Version-Bound Confirmation & Idempotency**: Interruptions or proposal edits increment `proposalVersion`, invalidate prior confirmation codes, rotate the `idempotencyKey`, and issue a new confirmation challenge (`VG-XXXX`). Replayed idempotency keys deduplicate safely.
6. **DLP PHI Redaction & De-Identified Analytics**: Sensitive identifiers (ABHA, Aadhaar, phone numbers, DOBs, patient names) are redacted before writing audit logs or outbox events. Analytics serve only four allow-listed parameterized de-identified views—never LLM-generated SQL.
7. **Hardened Firestore Rules**: Enforces verified Google accounts, parent document existence, split-collection PII isolation (`/users/{userId}/private/{docId}`), server-timestamp temporal integrity, immutable fields, terminal state locking (`ARCHIVED`, `COMPLETED`, `CANCELLED`), and strict field/array bounds.

---

## Getting Started

### Prerequisites

- **Node.js** 20+ (with `npm`)
- A **Gemini API Key** (`GEMINI_API_KEY`) for live AI voice, OCR, multimodal vision, TTS, transcription, and Forge generation. *(Core deterministic workflows and unit tests work locally even without an API key.)*

### Installation

```bash
npm install
```

### Environment Configuration

Copy `.env.example` to `.env` and configure the environment variables:

```bash
cp .env.example .env
```

| Variable | Description |
| :--- | :--- |
| `GEMINI_API_KEY` | Required server-side for Gemini Live, intent parsing, transcription, TTS, Vision OCR, and Forge task generation. Never exposed to the browser bundle. |
| `APP_URL` | Base URL where the application is hosted (used for self-referential links and callbacks). |
| `DISABLE_HMR` | Optional (`true` to disable Vite HMR and file watching in constrained environments). |

### Running Locally

```bash
npm run dev
```

The Express API server, WebSocket Live Voice gateway, and Vite frontend start together at **`http://localhost:3000`**.

### Production Build & Start

```bash
npm run build
NODE_ENV=production npm run start
```

---

## Available Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev` | Start the full-stack Express + Vite dev server on port `3000`. |
| `npm run build` | Build the production frontend bundle and PWA assets into `dist/`. |
| `npm run start` | Run the server (`node server.ts`). |
| `npm run preview` | Preview the static Vite build locally. |
| `npm run lint` | Run TypeScript static type-checking (`tsc --noEmit`). |
| `npm test` | Run all 10 unit and security test suites via `tsx --test`. |
| `npm run clean` | Remove `dist/` and compiled server output. |

### Test Suites (`npm test`)

- `src/domain/healthOps.test.ts` — Core HealthOps workflows, Model Armor, RBAC, approvals, outbox, saga compensation, and Forge invariants.
- `src/domain/voiceOps.test.ts` & `src/domain/dynamicVoiceOps.test.ts` — Multilingual voice parsing, contextual follow-ups, interruption resets, and task contracts.
- `src/domain/voiceCommandReference.test.ts` — Role- and tab-filtered Voice Command Guide coverage.
- `src/domain/identityDocumentEngine.test.ts` — Identity OCR quality gates, Aadhaar masking, consent enforcement, and canonical patient hub linking.
- `src/domain/multimodalIntelligenceEngine.test.ts` — Multimodal voice + visual artifact verification, lab context completeness, and barcode mismatch detection.
- `src/domain/offlineCachePolicy.test.ts` — PWA manifest and Workbox runtime caching policies.
- `src/domain/themePreferences.test.ts` — Per-user theme persistence and accessibility modes.
- `src/domain/demoVideoChapters.test.ts` — Product demo video chapter metadata and navigation mapping.
- `firestore.rules.test.ts` — Adversarial Firestore security rules test suite ("Dirty Dozen" checks).

---

## API & WebSocket Overview

All backend endpoints are defined in `server.ts` and consumed through typed wrappers in `src/services/api.ts` and `src/services/liveVoiceClient.ts`.

| Group | Endpoints |
| :--- | :--- |
| **Clinic State & Config** | `GET /api/state`, `PUT /api/clinic-config/:facilityId`, `GET /api/patients/search` |
| **Voice & Live Audio** | `WS /api/voice/live`, `POST /api/voice/orchestrate`, `POST /api/voice/transcribe`, `POST /api/voice/tts`, `GET/DELETE /api/voice/session-context`, `POST /api/voice/bookmarks`, `DELETE /api/voice/bookmarks/:bookmarkId` |
| **Workflow Lifecycle** | `POST /api/workflows/:id/interrupt`, `POST /api/workflows/:id/confirm`, `POST /api/workflows/:id/reconcile`, `POST /api/workflows/:id/cancel`, `POST /api/workflows/:id/compensate` |
| **Identity & Documents** | `POST /api/identity/analyze`, `POST /api/identity/commit`, `POST /api/identity/alternative-register`, `GET /api/identity/patient/:patientId/hub`, `POST /api/identity/patient/:patientId/pin-voice`, `POST /api/identity/documents/:docId/replace` |
| **Multimodal & Lab Ops** | `POST /api/multimodal/orchestrate`, `POST /api/multimodal/:reportId/confirm`, `POST /api/lab/verify-barcode`, `POST /api/patients`, `POST /api/appointments`, `POST /api/specimens/:id/status`, `POST /api/inventory/movement` |
| **Approvals, Resilience & Intelligence** | `POST /api/approvals/:id/decide`, `POST /api/approvals/check-deadlines`, `POST /api/resilience/pubsub-outage`, `POST /api/resilience/outbox/publish`, `POST /api/resilience/reconcile`, `POST /api/security/test-iam-boundary`, `POST /api/intelligence/handover`, `GET /api/intelligence/analytics` |
| **Agent Health & Forge** | `GET /api/agents/health`, `POST /api/agents/evaluate`, `GET /api/forge/state`, `POST /api/forge/generate`, `POST /api/forge/validate/:taskId`, `POST /api/forge/mutate/:taskId` |

---

## Project Structure

```text
├── server.ts                         # Express API server, WebSocket Live gateway & Vite middleware
├── vite.config.ts                    # Vite 8 + Tailwind v4 + VitePWA Workbox configuration
├── firebase-blueprint.json           # Firestore schema & collection definitions
├── firestore.rules                   # Hardened Firestore security rules
├── firestore.rules.test.ts           # Adversarial security rules test suite
├── security_spec.md                  # Firestore security invariants & threat model
├── Agents.md                         # Engineering guidelines & domain invariants for contributors
├── public/                           # PWA icons, manifest assets, and narrated demo video/captions
└── src/
    ├── App.tsx                       # Responsive app shell, sidebar, facility/role switcher & modals
    ├── index.css                     # Tailwind v4 entry & clinical / high-contrast theme tokens
    ├── components/                   # Workspace views, modals, PWA controls & voice subcomponents
    │   └── voice/                    # Waveform bar, multimodal capture tray, task contract & context UI
    ├── domain/                       # Pure business logic, engines, policies, state machines & tests
    ├── firebase/                     # Firebase SDK init, Auth provider & Firestore sync service
    ├── hooks/                        # PWA install hook & per-user theme hook
    ├── server/                       # Server-side Gemini SDK service & Live Voice WebSocket gateway
    └── services/                     # Typed frontend API client, Live Voice client & offline cache
```
