export type DemoTargetTab =
  | 'voice'
  | 'identity'
  | 'patients'
  | 'lab'
  | 'approvals'
  | 'agents'
  | 'config';

export interface DemoVideoChapter {
  id: string;
  number: number;
  title: string;
  subtitle: string;
  startSec: number;
  endSec: number;
  durationSec: number;
  targetTab: DemoTargetTab;
  targetTabLabel: string;
  highlights: string[];
  transcript: string;
}

export const DEMO_VIDEO_URL = '/demo/vaanigrid-humanized-demo.mp4';
export const DEMO_CAPTIONS_URL = '/demo/vaanigrid-demo-captions.vtt';
export const DEMO_POSTER_URL = '/demo/vaanigrid-demo-poster.png';
export const DEMO_TOTAL_DURATION_SEC = 206.25;

export const DEMO_VIDEO_CHAPTERS: DemoVideoChapter[] = [
  {
    id: 'ch01',
    number: 1,
    title: 'Welcome to VaaniGrid VoiceOps',
    subtitle: 'Multilingual voice-first clinic operations with offline PWA & Firestore sync',
    startSec: 0,
    endSec: 28.78,
    durationSec: 28.78,
    targetTab: 'voice',
    targetTabLabel: 'Live VoiceOps',
    highlights: [
      'Facility-scoped clinic context & RBAC role switcher',
      'Offline-first PWA cache & Google Firestore sync',
      'Interactive multilingual Voice Command Guide (?)',
    ],
    transcript:
      'Hey there! Welcome to VaaniGrid VoiceOps. Imagine a busy Monday morning at Namma Diagnostics and Clinic in Bengaluru—patients lining up, phones ringing, and staff switching effortlessly between English, Hindi, and Kannada. VaaniGrid lets your entire clinic team run day-to-day operations naturally by voice, with offline-first reliability, Google Firestore cloud sync, and clinical safety built right into every step.',
  },
  {
    id: 'ch02',
    number: 2,
    title: 'Live Multilingual Voice Intake',
    subtitle: '3-in-1 Hinglish registration, appointment & clinician-gated lab request',
    startSec: 28.78,
    endSec: 54.51,
    durationSec: 25.73,
    targetTab: 'voice',
    targetTabLabel: 'Live VoiceOps',
    highlights: [
      'Single-breath Hinglish, Hindi, Kannada & English voice parsing',
      'Structured Task Contract preview before committing records',
      'Automatic clinician approval hold for lab orders',
    ],
    transcript:
      "Let's watch a real front-desk moment. Receptionist Meena speaks naturally in Hinglish—asking to register a new patient, Asha Kulkarni, book a morning appointment, and prepare a CBC lab request all in one breath. Notice VaaniGrid never writes to medical records blindly. It builds a clear, structured task contract, shows every extracted field for verification, and holds the lab test for a doctor's sign-off.",
  },
  {
    id: 'ch03',
    number: 3,
    title: 'Disambiguation & Clinical Guardrails',
    subtitle: 'Phonetic matching, scoped session memory & verbal approval blocking',
    startSec: 54.51,
    endSec: 79.15,
    durationSec: 24.64,
    targetTab: 'voice',
    targetTabLabel: 'Live VoiceOps',
    highlights: [
      'Catches phonetic duplicate names before booking mistakes',
      'Clinic + staff scoped session memory ("the second one")',
      'Blocks verbal claims of doctor approval via Model Armor',
    ],
    transcript:
      "In a noisy clinic, names get misheard all the time. When Meena asks to book for Rahul Sharma, VaaniGrid immediately catches two matching patients and pauses for clarification—keeping clinic-scoped session memory so she can simply say, the second one. Even better, if someone claims a doctor verbally approved a lab order, VaaniGrid politely blocks it and enforces formal clinician authorization.",
  },
  {
    id: 'ch04',
    number: 4,
    title: 'Identity & Document Verification Agent',
    subtitle: 'Consent-first OCR, signed QR verification & PII masking for Indian IDs',
    startSec: 79.15,
    endSec: 106.72,
    durationSec: 27.57,
    targetTab: 'identity',
    targetTabLabel: 'Identity & ID Agent',
    highlights: [
      'Separate DPDP informed consent checkboxes per purpose',
      'Offline signed Aadhaar QR verification & masked PII storage',
      'Blur, glare, crop & tamper detection with side-by-side staff sign-off',
    ],
    transcript:
      'Next up is the Identity and Document Agent. Staff can capture with a camera or upload Aadhaar, ABHA, PAN, or insurance cards. Before processing anything, VaaniGrid records explicit patient consent, masks sensitive ID numbers, checks for blur, glare, or tampering, and validates signed QR codes—never inventing missing fields or inferring medical history.',
  },
  {
    id: 'ch05',
    number: 5,
    title: 'Patients, Schedule & Canonical Hub',
    subtitle: 'Sub-second phonetic search & unified VG-PAT identity hub',
    startSec: 106.72,
    endSec: 127.19,
    durationSec: 20.47,
    targetTab: 'patients',
    targetTabLabel: 'Patients & Schedule',
    highlights: [
      'Sub-300ms phonetic patient search across spelling variants',
      'Canonical VG-PAT patient master linked to FHIR R4 Patient IDs',
      'One-click pinning from Patient Identity Hub into Live VoiceOps',
    ],
    transcript:
      "Every verified patient flows straight into Patients and Schedule, complete with sub-second phonetic search so spelling differences never slow reception down. Opening a patient's Canonical Identity Hub gives staff a unified view of verified documents, appointments, and one-click pinning straight back into Live VoiceOps.",
  },
  {
    id: 'ch06',
    number: 6,
    title: 'Lab Samples & Pharmacy Inventory',
    subtitle: 'Barcode specimen lifecycle tracking & audited stock ledger',
    startSec: 127.19,
    endSec: 148.69,
    durationSec: 21.5,
    targetTab: 'lab',
    targetTabLabel: 'Lab & Samples',
    highlights: [
      'Role-enforced specimen lifecycle from QUEUED to RESULT_READY',
      'Barcode tracking & turnaround SLA visibility',
      'Audited pharmacy & supplies ledger with approval thresholds',
    ],
    transcript:
      'Over in Lab and Samples, technicians track every specimen barcode from queued and collected through processing to result-ready—with live turnaround SLA monitoring. Right beside it, pharmacy and inventory teams record stock receipts and deductions into an immutable ledger, with automatic approval gates on sensitive adjustments.',
  },
  {
    id: 'ch07',
    number: 7,
    title: 'Clinician Approvals & FHIR R4',
    subtitle: 'Doctor sign-off, 9 FHIR R4 adapters & immutable audit trail',
    startSec: 148.69,
    endSec: 175.09,
    durationSec: 26.4,
    targetTab: 'approvals',
    targetTabLabel: 'Approvals & FHIR',
    highlights: [
      '6-step clinician approval gate with idempotent FHIR commit',
      '9 standardized FHIR R4 resource adapters (Patient to AuditEvent)',
      'Immutable audit log & transactional outbox reconciliation',
    ],
    transcript:
      'Remember those clinician-gated lab orders? Here in Approvals and FHIR, Doctor Karthik reviews the pending CBC and fasting blood sugar request and signs off with a single click—idempotently committing a standardized FHIR ServiceRequest. Under the hood, nine FHIR R4 adapters, an immutable audit log, and outbox reconciliation keep every clinic record interoperable and audit-ready.',
  },
  {
    id: 'ch08',
    number: 8,
    title: '22 Safety Evals, Economics & Themes',
    subtitle: 'Release-blocking evaluations, unit economics & WCAG AAA High Contrast',
    startSec: 175.09,
    endSec: 206.23,
    durationSec: 31.14,
    targetTab: 'agents',
    targetTabLabel: 'Agent Health & Evals',
    highlights: [
      'On-demand 22-check release-blocking safety evaluation suite',
      'Clinic Config Engine & interactive monthly Unit Economics calculator',
      'Per-user Spatial Glass & WCAG AAA High Contrast theme toggle',
    ],
    transcript:
      "Finally, let's look at governance and clinic scale. In Agent Health and Evals, you can run all twenty-two release-blocking safety evaluations live—testing tenant isolation, tamper checks, and clinical boundaries. And in Clinic Config and Economics, administrators customize clinic languages and hours, model monthly unit economics in real time, and let every staff member toggle instantly between Spatial Glass and WCAG AAA High Contrast mode. Thanks for walking through VaaniGrid VoiceOps with me!",
  },
];

export function formatDemoTime(seconds: number): string {
  const safe = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function findActiveDemoChapter(timeSec: number): DemoVideoChapter {
  const safe = Number.isFinite(timeSec) ? Math.max(0, timeSec) : 0;
  for (let i = DEMO_VIDEO_CHAPTERS.length - 1; i >= 0; i -= 1) {
    if (safe >= DEMO_VIDEO_CHAPTERS[i].startSec) {
      return DEMO_VIDEO_CHAPTERS[i];
    }
  }
  return DEMO_VIDEO_CHAPTERS[0];
}

export function getAdjacentDemoChapter(
  currentId: string,
  direction: 'prev' | 'next'
): DemoVideoChapter | null {
  const idx = DEMO_VIDEO_CHAPTERS.findIndex((c) => c.id === currentId);
  if (idx === -1) return null;
  const nextIdx = direction === 'next' ? idx + 1 : idx - 1;
  return DEMO_VIDEO_CHAPTERS[nextIdx] ?? null;
}

export function computeChapterProgress(timeSec: number, chapter: DemoVideoChapter): number {
  if (!Number.isFinite(timeSec) || chapter.durationSec <= 0) return 0;
  const raw = ((timeSec - chapter.startSec) / chapter.durationSec) * 100;
  return Math.max(0, Math.min(100, Math.round(raw)));
}
