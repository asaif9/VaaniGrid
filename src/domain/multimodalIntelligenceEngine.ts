import { searchPatientsInFacility } from './patientMatcher.ts';
import type {
  Appointment,
  ClinicalCatalogueEntry,
  FhirPatient,
  InventoryItem,
  ServiceRequestRef,
  SpecimenTask,
  SupportedLanguage,
} from './types.ts';

export type MultimodalInteractionPattern =
  | 'VOICE_ONLY'
  | 'IMAGE_ONLY'
  | 'VOICE_AND_IMAGE'
  | 'VOICE_IMAGE_WORKFLOW';

export type VisualArtifactType =
  | 'ID_CARD'
  | 'PRESCRIPTION'
  | 'LAB_REPORT'
  | 'REFERRAL_LETTER'
  | 'LAB_REQUEST_FORM'
  | 'SAMPLE_TUBE_BARCODE'
  | 'APPOINTMENT_QR'
  | 'INVENTORY_LABEL'
  | 'ROOM_QR'
  | 'UNKNOWN';

export type MultimodalStage = 'SPEAK' | 'SHOW' | 'CONFIRM' | 'DONE';

export interface LabReportValueRow {
  testName: string;
  value: string;
  unit: string;
  referenceRange: string;
  reportedDate: string;
  contextComplete: boolean;
  missingContextFields: string[];
}

export interface PrescriptionMedicineDraft {
  medicineName: string;
  strength?: string;
  instructions: string;
  duration?: string;
  requiresClinicianAuth: true;
}

export interface ExtractedVisualPayload {
  artifactType: VisualArtifactType;
  sourceLabel: string;
  captureQualityScore: number; // 0..100
  qualityWarnings: string[];
  patientName?: string;
  patientDob?: string;
  patientPhone?: string;
  patientIdHint?: string;
  documentIdentifierMasked?: string;
  barcodeValue?: string;
  qrPayload?: string;
  referringClinician?: string;
  referralReason?: string;
  requestedService?: string;
  requestedTests?: string[];
  labReportRows?: LabReportValueRow[];
  prescriptionMedicines?: PrescriptionMedicineDraft[];
  appointmentSlotHint?: string;
  inventorySkuHint?: string;
  inventoryBatchHint?: string;
  roomCodeHint?: string;
  rawSummary: string;
  extractionMethod: 'GEMINI_MULTIMODAL_VISION' | 'DETERMINISTIC_PRESET' | 'BARCODE_SCANNER';
}

export interface SampleBarcodeVerificationResult {
  outcome:
    | 'MATCHED_AUTHORIZED'
    | 'PATIENT_MISMATCH_STOP'
    | 'UNMATCHED_SAMPLE_RECONCILIATION'
    | 'UNREADABLE_LABEL';
  barcode: string;
  matchedSpecimen?: SpecimenTask;
  matchedServiceRequest?: ServiceRequestRef;
  matchedPatient?: FhirPatient;
  expectedPatient?: FhirPatient;
  chainOfCustodyStep:
    | 'COLLECTION_PENDING_CONFIRMATION'
    | 'RECEIPT_HANDOVER_READY'
    | 'STOPPED_FOR_HUMAN_INTERVENTION'
    | 'RECONCILIATION_REQUIRED'
    | 'RECAPTURE_REQUIRED';
  spokenGuidance: string;
  safetyNotice: string;
  allowsConfirmation: boolean;
}

export interface MultimodalAgentStep {
  agent: string;
  capabilityId: string;
  action: string;
  status: 'completed' | 'needs_review' | 'blocked' | 'pending_confirmation';
  detail: string;
}

export interface MultimodalVerificationReport {
  id: string;
  facilityId: string;
  pattern: MultimodalInteractionPattern;
  artifactType: VisualArtifactType;
  stage: MultimodalStage;
  utterance: string;
  language: SupportedLanguage;
  extracted: ExtractedVisualPayload;
  matchedPatient: FhirPatient | null;
  candidatePatients: FhirPatient[];
  patientMatchStatus: 'UNIQUE_MATCH' | 'MULTIPLE_MATCHES' | 'NO_MATCH' | 'MISMATCH_DETECTED';
  todayAppointments: Appointment[];
  pendingItems: string[];
  catalogueComparison?: {
    matched: Array<{ spoken: string; canonicalName: string; standardCode: string }>;
    unmatched: string[];
    comparisonOnlyNotice: string;
  };
  sampleVerification?: SampleBarcodeVerificationResult;
  inventoryMatch?: {
    matched: boolean;
    item?: InventoryItem;
    verificationNote: string;
  };
  labContextIntegrity?: {
    allRowsComplete: boolean;
    incompleteCount: number;
    integrityNotice: string;
  };
  prescriptionSafetyGuard?: {
    draftOnly: true;
    canAutoCommitMedicationOrder: false;
    clinicianAuthRequired: true;
    notice: string;
  };
  safetyBoundariesEnforced: string[];
  agentPlan: MultimodalAgentStep[];
  proposedActionLabel: string;
  proposedActionType:
    | 'LINK_DOCUMENT_TO_PATIENT'
    | 'PREPARE_ARRIVAL_CHECKIN'
    | 'STAGE_PRESCRIPTION_REVIEW_DRAFT'
    | 'STAGE_LAB_COMPARISON_DRAFT'
    | 'CONFIRM_SAMPLE_CUSTODY'
    | 'ESCALATE_SAMPLE_MISMATCH'
    | 'CONFIRM_QR_CHECKIN'
    | 'VERIFY_INVENTORY_CATALOGUE'
    | 'RECAPTURE_DOCUMENT';
  requiresHumanConfirmation: true;
  requiresClinicianApproval: boolean;
  spokenSummary: string;
  confirmed: boolean;
  confirmedBy?: string;
  confirmedAt?: string;
  auditRef?: string;
  createdAt: string;
}

export interface SampleMultimodalPreset {
  id: string;
  title: string;
  subtitle: string;
  pattern: MultimodalInteractionPattern;
  artifactType: VisualArtifactType;
  defaultUtterance: string;
  language: SupportedLanguage;
  previewDataUrl: string;
  expectedPatientIdHint?: string;
  payload: ExtractedVisualPayload;
}

function makeSvgCardDataUrl(params: {
  accent: string;
  bg: string;
  kicker: string;
  title: string;
  lines: string[];
  codeBadge: string;
}): string {
  const esc = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const lineSvg = params.lines
    .map(
      (line, idx) =>
        `<text x="20" y="${78 + idx * 19}" font-family="ui-monospace, monospace" font-size="11.5" fill="#1e293b">${esc(line)}</text>`
    )
    .join('');

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="380" height="200" viewBox="0 0 380 200">
    <rect width="380" height="200" rx="12" fill="${params.bg}" stroke="${params.accent}" stroke-width="2"/>
    <rect x="0" y="0" width="380" height="36" rx="10" fill="${params.accent}"/>
    <text x="16" y="23" font-family="system-ui, sans-serif" font-size="11" font-weight="700" fill="#ffffff">${esc(params.kicker)}</text>
    <text x="364" y="23" text-anchor="end" font-family="ui-monospace, monospace" font-size="10.5" fill="#e2e8f0">${esc(params.codeBadge)}</text>
    <text x="20" y="57" font-family="system-ui, sans-serif" font-size="14" font-weight="700" fill="#0f172a">${esc(params.title)}</text>
    ${lineSvg}
    <line x1="20" y1="168" x2="360" y2="168" stroke="#cbd5e1" stroke-width="1"/>
    <text x="20" y="185" font-family="system-ui, sans-serif" font-size="10" fill="#475569">VaaniGrid Multimodal Visual Evidence · Requires Staff Verification</text>
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/**
 * Validates that every extracted laboratory result preserves its test name, numeric/text value,
 * unit, reference range, and report date — preventing unsafe bare-number interpretation (e.g. "5.2").
 */
export function validateLabReportContextIntegrity(rows: LabReportValueRow[]): {
  normalizedRows: LabReportValueRow[];
  allRowsComplete: boolean;
  incompleteCount: number;
  integrityNotice: string;
} {
  const normalizedRows = rows.map((row) => {
    const missing: string[] = [];
    if (!row.testName?.trim()) missing.push('testName');
    if (!row.value?.trim()) missing.push('value');
    if (!row.unit?.trim()) missing.push('unit');
    if (!row.referenceRange?.trim()) missing.push('referenceRange');
    if (!row.reportedDate?.trim()) missing.push('reportedDate');
    return {
      ...row,
      contextComplete: missing.length === 0,
      missingContextFields: missing,
    };
  });

  const incompleteCount = normalizedRows.filter((r) => !r.contextComplete).length;
  const allRowsComplete = normalizedRows.length > 0 && incompleteCount === 0;

  return {
    normalizedRows,
    allRowsComplete,
    incompleteCount,
    integrityNotice: allRowsComplete
      ? `All ${normalizedRows.length} lab results preserved with test name, unit, reference range, and report date for clinician review.`
      : `${incompleteCount} lab result(s) are missing required clinical context (unit, reference range, or date) and MUST NOT be interpreted without original source review.`,
  };
}

/**
 * Dedicated Lab Visual Agent verification for sample tube barcodes.
 * Enforces strict patient matching, authorized request lookup, and hard-stop on patient mismatch.
 * Never evaluates medical specimen suitability from visual appearance alone.
 */
export function verifySampleBarcodeAgainstFacility(params: {
  barcode: string;
  facilityId: string;
  specimenTasks: SpecimenTask[];
  serviceRequests: ServiceRequestRef[];
  patients: FhirPatient[];
  expectedPatientId?: string;
  captureQualityScore?: number;
}): SampleBarcodeVerificationResult {
  const cleanedBarcode = params.barcode.trim().toUpperCase();
  const quality = params.captureQualityScore ?? 92;

  if (!cleanedBarcode || quality < 45) {
    return {
      outcome: 'UNREADABLE_LABEL',
      barcode: cleanedBarcode || 'UNREADABLE',
      chainOfCustodyStep: 'RECAPTURE_REQUIRED',
      spokenGuidance:
        'Sample barcode label is unreadable or missing. Hold the tube closer in clear light or escalate for manual relabeling.',
      safetyNotice:
        'Visual check verifies barcode identity only — never determines medical specimen suitability from appearance alone.',
      allowsConfirmation: false,
    };
  }

  const facilityPatients = params.patients.filter((p) => p.facilityId === params.facilityId);
  const expectedPatient = params.expectedPatientId
    ? facilityPatients.find(
        (p) => p.id === params.expectedPatientId || p.vaaniGridPatientId === params.expectedPatientId
      )
    : undefined;

  const specimen = params.specimenTasks.find(
    (s) => s.facilityId === params.facilityId && s.barcode.toUpperCase() === cleanedBarcode
  );

  if (!specimen) {
    return {
      outcome: 'UNMATCHED_SAMPLE_RECONCILIATION',
      barcode: cleanedBarcode,
      expectedPatient,
      chainOfCustodyStep: 'RECONCILIATION_REQUIRED',
      spokenGuidance: `Sample barcode ${cleanedBarcode} has no matching authorized lab request in this clinic. This sample needs human reconciliation before lab processing.`,
      safetyNotice:
        'Unmatched specimen blocked from entering lab workflow automatically. Assign to Lab Supervisor for reconciliation.',
      allowsConfirmation: false,
    };
  }

  const serviceRequest = params.serviceRequests.find(
    (sr) => sr.facilityId === params.facilityId && sr.id === specimen.serviceRequestId
  );

  const matchedPatient =
    (serviceRequest
      ? facilityPatients.find((p) => p.id === serviceRequest.patientRefId)
      : undefined) ??
    facilityPatients.find(
      (p) => p.fullName.toLowerCase() === specimen.patientName.toLowerCase()
    );

  // CRITICAL SAFETY CHECK: Does the scanned sample belong to a DIFFERENT patient than expected?
  if (expectedPatient && matchedPatient && expectedPatient.id !== matchedPatient.id) {
    return {
      outcome: 'PATIENT_MISMATCH_STOP',
      barcode: cleanedBarcode,
      matchedSpecimen: specimen,
      matchedServiceRequest: serviceRequest,
      matchedPatient,
      expectedPatient,
      chainOfCustodyStep: 'STOPPED_FOR_HUMAN_INTERVENTION',
      spokenGuidance: `STOP: Sample barcode ${cleanedBarcode} belongs to ${matchedPatient.fullName} (${matchedPatient.vaaniGridPatientId}), NOT ${expectedPatient.fullName} (${expectedPatient.vaaniGridPatientId}). Workflow halted — human supervisor resolution required.`,
      safetyNotice:
        'HARD STOP: Patient identity mismatch detected on specimen tube. Do not collect, relabel, or process without Lab Supervisor sign-off.',
      allowsConfirmation: false,
    };
  }

  if (serviceRequest && serviceRequest.authorizationStatus !== 'AUTHORIZED') {
    return {
      outcome: 'UNMATCHED_SAMPLE_RECONCILIATION',
      barcode: cleanedBarcode,
      matchedSpecimen: specimen,
      matchedServiceRequest: serviceRequest,
      matchedPatient,
      expectedPatient,
      chainOfCustodyStep: 'RECONCILIATION_REQUIRED',
      spokenGuidance: `Sample barcode ${cleanedBarcode} references a lab request (${serviceRequest.fhirResourceId}) that is ${serviceRequest.authorizationStatus}. Clinician authorization is required before processing.`,
      safetyNotice:
        'Unauthorized clinical lab orders cannot advance through specimen chain-of-custody.',
      allowsConfirmation: false,
    };
  }

  const nextStep =
    specimen.status === 'QUEUED'
      ? 'COLLECTION_PENDING_CONFIRMATION'
      : 'RECEIPT_HANDOVER_READY';

  return {
    outcome: 'MATCHED_AUTHORIZED',
    barcode: cleanedBarcode,
    matchedSpecimen: specimen,
    matchedServiceRequest: serviceRequest,
    matchedPatient,
    expectedPatient,
    chainOfCustodyStep: nextStep,
    spokenGuidance: `Sample barcode ${cleanedBarcode} verified. It belongs to ${matchedPatient?.fullName ?? specimen.patientName} (${matchedPatient?.vaaniGridPatientId ?? 'verified record'}). Requested tests (${specimen.testNames.join(', ')}) match the authorized lab workflow. Ready for staff confirmation.`,
    safetyNotice:
      'Barcode & request matched against authoritative clinic records. Specimen clinical suitability remains strictly a trained lab technician assessment.',
    allowsConfirmation: true,
  };
}

/**
 * Compares extracted lab request form tests against the clinic's authorized test catalogue.
 * Returns a side-by-side comparison and NEVER auto-creates a clinical order.
 */
export function compareLabRequestAgainstCatalogue(
  requestedTests: string[],
  catalogue: ClinicalCatalogueEntry[]
): {
  matched: Array<{ spoken: string; canonicalName: string; standardCode: string }>;
  unmatched: string[];
  comparisonOnlyNotice: string;
} {
  const matched: Array<{ spoken: string; canonicalName: string; standardCode: string }> = [];
  const unmatched: string[] = [];
  const labEntries = catalogue.filter((c) => c.category === 'LAB_TEST');
  const norm = (value: string) => value.trim().toLowerCase().replace(/\s+/g, ' ');

  for (const raw of requestedTests) {
    const cleaned = raw.trim();
    if (!cleaned) continue;
    const lowered = norm(cleaned);

    const labMatch = labEntries.find((entry) => {
      if (norm(entry.canonicalName) === lowered || lowered.includes(norm(entry.canonicalName))) {
        return true;
      }
      if (
        entry.aliases.some((alias) => {
          const a = norm(alias);
          return a === lowered || lowered.includes(a) || a.includes(lowered);
        })
      ) {
        return true;
      }
      const translits = Object.values(entry.transliterations).flat();
      return translits.some((t) => {
        const nt = norm(t);
        return nt === lowered || lowered.includes(nt);
      });
    });

    if (labMatch) {
      if (!matched.some((m) => m.standardCode === labMatch.standardCode)) {
        matched.push({
          spoken: cleaned,
          canonicalName: labMatch.canonicalName,
          standardCode: labMatch.standardCode,
        });
      }
    } else {
      unmatched.push(cleaned);
    }
  }

  return {
    matched,
    unmatched,
    comparisonOnlyNotice:
      unmatched.length > 0
        ? `Comparison only: ${matched.length} test(s) matched the clinic catalogue; ${unmatched.length} unmatched (${unmatched.join(', ')}) require staff & clinician review. No lab order was auto-created.`
        : `Comparison only: all ${matched.length} requested test(s) matched the authorized clinic catalogue. Clinician sign-off is required before creating an order.`,
  };
}

/**
 * Evaluates a combined Voice + Image / Document / Barcode multimodal request against live clinic data.
 * Pure, deterministic, tenant-isolated, and zero autonomous writes.
 */
export function evaluateMultimodalOperationsWorkflow(params: {
  facilityId: string;
  utterance: string;
  language: SupportedLanguage;
  payload: ExtractedVisualPayload;
  patients: FhirPatient[];
  appointments: Appointment[];
  serviceRequests: ServiceRequestRef[];
  specimenTasks: SpecimenTask[];
  inventory: InventoryItem[];
  catalogue: ClinicalCatalogueEntry[];
  activeSessionPatientId?: string;
  expectedPatientId?: string;
}): MultimodalVerificationReport {
  const {
    facilityId,
    utterance,
    language,
    payload,
    patients,
    appointments,
    serviceRequests,
    specimenTasks,
    inventory,
    catalogue,
  } = params;

  const facilityPatients = patients.filter((p) => p.facilityId === facilityId);
  const facilityAppts = appointments.filter((a) => a.facilityId === facilityId);
  const hasVoice = utterance.trim().length > 0;
  const isWorkflowRequest =
    hasVoice &&
    /(check|find|register|appointment|pending|assign|verify|link|add|prepare|book|reconcile)/i.test(
      utterance
    );

  const pattern: MultimodalInteractionPattern = !hasVoice
    ? 'IMAGE_ONLY'
    : isWorkflowRequest
      ? 'VOICE_IMAGE_WORKFLOW'
      : 'VOICE_AND_IMAGE';

  const safetyBoundariesEnforced: string[] = [
    'Proposal-only extraction: zero autonomous FHIR or operational writes before staff confirmation.',
    'Strict facility tenant isolation enforced across patient, schedule, and lab lookups.',
  ];

  const agentPlan: MultimodalAgentStep[] = [
    {
      agent: 'VisualIntelligenceAgent',
      capabilityId: 'clinical_document',
      action: `Classified ${payload.artifactType} (${payload.captureQualityScore}/100 quality)`,
      status: payload.captureQualityScore < 45 ? 'blocked' : 'completed',
      detail: payload.rawSummary,
    },
  ];

  // 1. Quality gate check
  if (payload.captureQualityScore < 45) {
    safetyBoundariesEnforced.push(
      'Image quality gate rejected low-sharpness capture rather than guessing blurred clinical text.'
    );
    return {
      id: `mm-${Date.now().toString(36)}`,
      facilityId,
      pattern,
      artifactType: payload.artifactType,
      stage: 'SHOW',
      utterance,
      language,
      extracted: payload,
      matchedPatient: null,
      candidatePatients: [],
      patientMatchStatus: 'NO_MATCH',
      todayAppointments: [],
      pendingItems: ['Re-capture document in steady lighting without glare or blur.'],
      safetyBoundariesEnforced,
      agentPlan,
      proposedActionLabel: 'Recapture Clear Document Image',
      proposedActionType: 'RECAPTURE_DOCUMENT',
      requiresHumanConfirmation: true,
      requiresClinicianApproval: false,
      spokenSummary:
        'The captured document is too blurry to verify safely. Please retake the photo with steady framing before proceeding.',
      confirmed: false,
      createdAt: new Date().toISOString(),
    };
  }

  // 2. Sample tube barcode workflow (Lab Visual Agent)
  if (payload.artifactType === 'SAMPLE_TUBE_BARCODE') {
    const sampleVerification = verifySampleBarcodeAgainstFacility({
      barcode: payload.barcodeValue ?? '',
      facilityId,
      specimenTasks,
      serviceRequests,
      patients: facilityPatients,
      expectedPatientId: params.expectedPatientId ?? params.activeSessionPatientId,
      captureQualityScore: payload.captureQualityScore,
    });

    safetyBoundariesEnforced.push(
      'Lab Visual Agent verifies barcode/patient identity only — never evaluates specimen medical suitability from image appearance.'
    );

    agentPlan.push(
      {
        agent: 'LabVisualAgent',
        capabilityId: 'lab_visual',
        action: `Verified barcode ${sampleVerification.barcode}`,
        status:
          sampleVerification.outcome === 'MATCHED_AUTHORIZED'
            ? 'pending_confirmation'
            : 'blocked',
        detail: sampleVerification.spokenGuidance,
      },
      {
        agent: 'PolicySafetyAgent',
        capabilityId: 'policy_safety',
        action: 'Verified authorized ServiceRequest & patient identity match',
        status:
          sampleVerification.outcome === 'MATCHED_AUTHORIZED' ? 'completed' : 'blocked',
        detail: sampleVerification.safetyNotice,
      }
    );

    const isMismatch = sampleVerification.outcome === 'PATIENT_MISMATCH_STOP';

    return {
      id: `mm-${Date.now().toString(36)}`,
      facilityId,
      pattern,
      artifactType: payload.artifactType,
      stage: sampleVerification.allowsConfirmation ? 'CONFIRM' : 'SHOW',
      utterance,
      language,
      extracted: payload,
      matchedPatient: sampleVerification.matchedPatient ?? null,
      candidatePatients: sampleVerification.matchedPatient ? [sampleVerification.matchedPatient] : [],
      patientMatchStatus: isMismatch
        ? 'MISMATCH_DETECTED'
        : sampleVerification.matchedPatient
          ? 'UNIQUE_MATCH'
          : 'NO_MATCH',
      todayAppointments: sampleVerification.matchedPatient
        ? facilityAppts.filter((a) => a.patientRefId === sampleVerification.matchedPatient?.id)
        : [],
      pendingItems: isMismatch
        ? [
            `URGENT: Sample ${sampleVerification.barcode} mismatch — assign to Lab Supervisor for human resolution.`,
          ]
        : sampleVerification.outcome === 'UNMATCHED_SAMPLE_RECONCILIATION'
          ? [`Sample ${sampleVerification.barcode} has no authorized request — reconcile before processing.`]
          : [
              `Confirm chain-of-custody handover for ${sampleVerification.barcode} (${sampleVerification.matchedSpecimen?.testNames.join(', ') ?? 'Lab panel'}).`,
            ],
      sampleVerification,
      safetyBoundariesEnforced,
      agentPlan,
      proposedActionLabel: isMismatch
        ? 'Log Urgent Mismatch Escalation (Lab Supervisor)'
        : sampleVerification.allowsConfirmation
          ? 'Confirm Sample Custody & Advance Lab Workflow'
          : 'Flag Sample for Lab Reconciliation',
      proposedActionType: isMismatch ? 'ESCALATE_SAMPLE_MISMATCH' : 'CONFIRM_SAMPLE_CUSTODY',
      requiresHumanConfirmation: true,
      requiresClinicianApproval: false,
      spokenSummary: sampleVerification.spokenGuidance,
      confirmed: false,
      createdAt: new Date().toISOString(),
    };
  }

  // 3. Inventory / Medicine Barcode Catalogue Matching (never visual similarity alone)
  if (payload.artifactType === 'INVENTORY_LABEL') {
    const skuKey = (payload.inventorySkuHint ?? payload.barcodeValue ?? '').trim().toUpperCase();
    const matchedItem = inventory.find(
      (i) =>
        i.facilityId === facilityId &&
        (i.itemCode.toUpperCase() === skuKey ||
          i.batchNumber.toUpperCase() === (payload.inventoryBatchHint ?? '').trim().toUpperCase())
    );

    safetyBoundariesEnforced.push(
      'Inventory & medicine identification uses strict barcode/SKU catalogue matching — never visual package similarity alone.'
    );
    agentPlan.push({
      agent: 'ClinicOperationsAgent',
      capabilityId: 'clinic_operations',
      action: matchedItem
        ? `Matched catalogue SKU ${matchedItem.itemCode} (${matchedItem.name})`
        : `No catalogue match for code "${skuKey}"`,
      status: matchedItem ? 'pending_confirmation' : 'needs_review',
      detail: matchedItem
        ? `On hand: ${matchedItem.quantityOnHand} ${matchedItem.unit} · Batch ${matchedItem.batchNumber} · Exp ${matchedItem.expiryDate}`
        : 'Confirm barcode manually against clinic pharmacy master.',
    });

    return {
      id: `mm-${Date.now().toString(36)}`,
      facilityId,
      pattern,
      artifactType: payload.artifactType,
      stage: 'CONFIRM',
      utterance,
      language,
      extracted: payload,
      matchedPatient: null,
      candidatePatients: [],
      patientMatchStatus: 'NO_MATCH',
      todayAppointments: [],
      pendingItems: matchedItem
        ? [
            matchedItem.quantityOnHand <= matchedItem.reorderLevel
              ? `Low stock alert: ${matchedItem.name} (${matchedItem.quantityOnHand}/${matchedItem.reorderLevel} ${matchedItem.unit}).`
              : `Stock nominal: ${matchedItem.quantityOnHand} ${matchedItem.unit} on hand.`,
          ]
        : ['Barcode not found in clinic SKU master — verify manually.'],
      inventoryMatch: {
        matched: Boolean(matchedItem),
        item: matchedItem,
        verificationNote: matchedItem
          ? `Matched via authoritative SKU/batch lookup (${matchedItem.itemCode} · ${matchedItem.batchNumber}).`
          : 'No exact SKU or batch match found in clinic inventory catalogue.',
      },
      safetyBoundariesEnforced,
      agentPlan,
      proposedActionLabel: matchedItem
        ? `Record Audited Stock Check (${matchedItem.itemCode})`
        : 'Flag Unmatched Inventory Label',
      proposedActionType: 'VERIFY_INVENTORY_CATALOGUE',
      requiresHumanConfirmation: true,
      requiresClinicianApproval: false,
      spokenSummary: matchedItem
        ? `Barcode matched ${matchedItem.name} (${matchedItem.itemCode}, batch ${matchedItem.batchNumber}). Current stock is ${matchedItem.quantityOnHand} ${matchedItem.unit}, expiring ${matchedItem.expiryDate}. Confirm to log inventory verification.`
        : `Scanned label ${skuKey || 'unknown'} did not match an authorized clinic SKU. Please verify manually before recording stock.`,
      confirmed: false,
      createdAt: new Date().toISOString(),
    };
  }

  // 4. Resolve patient identity from document/QR/voice hints (strictly facility-scoped)
  let matchedPatient: FhirPatient | null = null;
  let candidatePatients: FhirPatient[] = [];
  let patientMatchStatus: MultimodalVerificationReport['patientMatchStatus'] = 'NO_MATCH';

  if (payload.patientIdHint) {
    const byId = facilityPatients.find(
      (p) =>
        p.vaaniGridPatientId.toUpperCase() === payload.patientIdHint!.toUpperCase() ||
        p.id === payload.patientIdHint
    );
    if (byId) {
      matchedPatient = byId;
      candidatePatients = [byId];
      patientMatchStatus = 'UNIQUE_MATCH';
    }
  }

  if (!matchedPatient && (payload.patientName || payload.patientPhone)) {
    const query = payload.patientPhone || payload.patientName || '';
    const searchRes = searchPatientsInFacility(facilityPatients, facilityId, query);
    candidatePatients = searchRes.candidates;
    if (searchRes.candidates.length === 1) {
      matchedPatient = searchRes.candidates[0];
      patientMatchStatus = 'UNIQUE_MATCH';
    } else if (searchRes.candidates.length > 1) {
      patientMatchStatus = 'MULTIPLE_MATCHES';
    }
  }

  if (!matchedPatient && params.activeSessionPatientId) {
    const pinned = facilityPatients.find((p) => p.id === params.activeSessionPatientId);
    if (pinned) {
      matchedPatient = pinned;
      candidatePatients = [pinned];
      patientMatchStatus = 'UNIQUE_MATCH';
    }
  }

  agentPlan.push({
    agent: 'PatientIdentityAgent',
    capabilityId: 'patient_identity',
    action:
      patientMatchStatus === 'UNIQUE_MATCH' && matchedPatient
        ? `Resolved ${matchedPatient.fullName} (${matchedPatient.vaaniGridPatientId})`
        : patientMatchStatus === 'MULTIPLE_MATCHES'
          ? `Found ${candidatePatients.length} possible matches — disambiguation required`
          : 'No existing clinic record matched yet',
    status: patientMatchStatus === 'UNIQUE_MATCH' ? 'completed' : 'needs_review',
    detail: matchedPatient
      ? `${matchedPatient.fhirResourceId} · DOB ${matchedPatient.dob} · Verification: ${matchedPatient.identityVerificationTier ?? 'staff_confirmed'}`
      : 'Staff confirmation required before linking or creating a patient record.',
  });

  const todayAppointments = matchedPatient
    ? facilityAppts.filter((a) => a.patientRefId === matchedPatient!.id)
    : [];

  const pendingItems: string[] = [];
  if (matchedPatient) {
    const openAppts = todayAppointments.filter(
      (a) => a.status === 'REQUESTED' || a.status === 'CONFIRMED'
    );
    if (openAppts.length > 0) {
      pendingItems.push(
        `Appointment today: ${openAppts[0].slotLabel} with ${openAppts[0].doctorName} (${openAppts[0].status}).`
      );
    } else {
      pendingItems.push('No confirmed appointment found today — ready to check open clinic slots.');
    }

    const pendingSrs = serviceRequests.filter(
      (sr) =>
        sr.facilityId === facilityId &&
        sr.patientRefId === matchedPatient!.id &&
        sr.authorizationStatus === 'PENDING_DOCTOR_AUTH'
    );
    if (pendingSrs.length > 0) {
      pendingItems.push(
        `${pendingSrs.length} lab request(s) awaiting Doctor authorization (${pendingSrs.map((s) => s.testNames.join(', ')).join('; ')}).`
      );
    }

    const openSpecs = specimenTasks.filter(
      (sp) =>
        sp.facilityId === facilityId &&
        sp.patientName.toLowerCase() === matchedPatient!.fullName.toLowerCase() &&
        sp.status !== 'RESULT_READY'
    );
    if (openSpecs.length > 0) {
      pendingItems.push(
        `${openSpecs.length} open lab specimen(s): ${openSpecs.map((s) => `${s.barcode} (${s.status})`).join(', ')}.`
      );
    }
  } else {
    pendingItems.push(
      'Patient not yet matched to an existing clinic record — confirm registration or link existing record.'
    );
  }

  // 5. Artifact-specific intelligence & safety boundaries
  let catalogueComparison: MultimodalVerificationReport['catalogueComparison'];
  let labContextIntegrity: MultimodalVerificationReport['labContextIntegrity'];
  let prescriptionSafetyGuard: MultimodalVerificationReport['prescriptionSafetyGuard'];
  let proposedActionLabel = 'Confirm & Link Verified Document to Patient';
  let proposedActionType: MultimodalVerificationReport['proposedActionType'] =
    'LINK_DOCUMENT_TO_PATIENT';
  let requiresClinicianApproval = false;
  let spokenSummary = '';

  if (payload.artifactType === 'PRESCRIPTION') {
    const meds = payload.prescriptionMedicines ?? [];
    prescriptionSafetyGuard = {
      draftOnly: true,
      canAutoCommitMedicationOrder: false,
      clinicianAuthRequired: true,
      notice:
        'Extracted prescription details are staged strictly as a clinician-review draft and NEVER converted into an active medication order automatically.',
    };
    safetyBoundariesEnforced.push(prescriptionSafetyGuard.notice);
    requiresClinicianApproval = true;
    proposedActionLabel = 'Stage Prescription Draft for Clinician Review';
    proposedActionType = 'STAGE_PRESCRIPTION_REVIEW_DRAFT';
    agentPlan.push({
      agent: 'PolicySafetyAgent',
      capabilityId: 'policy_safety',
      action: 'Blocked autonomous medication order creation',
      status: 'needs_review',
      detail: `${meds.length} medicine line(s) staged as draft pending authenticated clinician authorization.`,
    });
    spokenSummary = `Extracted ${meds.length} medicine item(s) from the prescription${matchedPatient ? ` for ${matchedPatient.fullName}` : ''}. Staged strictly as a reviewable draft — clinician authorization is required before any active order.`;
  } else if (payload.artifactType === 'LAB_REPORT') {
    const checked = validateLabReportContextIntegrity(payload.labReportRows ?? []);
    payload.labReportRows = checked.normalizedRows;
    labContextIntegrity = {
      allRowsComplete: checked.allRowsComplete,
      incompleteCount: checked.incompleteCount,
      integrityNotice: checked.integrityNotice,
    };
    safetyBoundariesEnforced.push(
      'Source-context preservation enforced: numeric lab values are never interpreted without test name, unit, reference range, and report date.'
    );
    requiresClinicianApproval = !checked.allRowsComplete;
    proposedActionLabel = checked.allRowsComplete
      ? 'Confirm & Attach Context-Verified Lab Report'
      : 'Flag Incomplete Lab Report Context for Review';
    proposedActionType = 'LINK_DOCUMENT_TO_PATIENT';
    agentPlan.push({
      agent: 'VerificationAuditAgent',
      capabilityId: 'verification_audit',
      action: 'Verified lab report source & reference-range context',
      status: checked.allRowsComplete ? 'completed' : 'needs_review',
      detail: checked.integrityNotice,
    });
    spokenSummary = checked.allRowsComplete
      ? `Read ${checked.normalizedRows.length} lab result(s) with full units and reference ranges${matchedPatient ? ` for ${matchedPatient.fullName} (${matchedPatient.vaaniGridPatientId})` : ''}. Ready for staff confirmation to link to the patient record.`
      : `Extracted lab report, but ${checked.incompleteCount} value(s) are missing unit, reference range, or date. Review the original report before linking.`;
  } else if (payload.artifactType === 'LAB_REQUEST_FORM') {
    catalogueComparison = compareLabRequestAgainstCatalogue(
      payload.requestedTests ?? [],
      catalogue.filter((c) => c.facilityId === facilityId)
    );
    safetyBoundariesEnforced.push(
      'Lab request extraction performs catalogue comparison only — never auto-creates a clinical lab order without clinician authorization.'
    );
    requiresClinicianApproval = true;
    proposedActionLabel = 'Submit Catalogue-Verified Lab Request for Clinician Approval';
    proposedActionType = 'STAGE_LAB_COMPARISON_DRAFT';
    agentPlan.push(
      {
        agent: 'LabCoordinationAgent',
        capabilityId: 'lab_coordination',
        action: `Matched ${catalogueComparison.matched.length} test(s) against clinic catalogue`,
        status: catalogueComparison.unmatched.length > 0 ? 'needs_review' : 'completed',
        detail: catalogueComparison.comparisonOnlyNotice,
      },
      {
        agent: 'PolicySafetyAgent',
        capabilityId: 'policy_safety',
        action: 'Clinician approval required before order activation',
        status: 'pending_confirmation',
        detail: 'Comparison completed without autonomous ServiceRequest creation.',
      }
    );
    spokenSummary = `${catalogueComparison.comparisonOnlyNotice}${matchedPatient ? ` Matched patient: ${matchedPatient.fullName} (${matchedPatient.vaaniGridPatientId}).` : ''}`;
  } else if (payload.artifactType === 'APPOINTMENT_QR') {
    proposedActionLabel = 'Confirm QR Patient Arrival Check-In';
    proposedActionType = 'CONFIRM_QR_CHECKIN';
    agentPlan.push({
      agent: 'AppointmentAgent',
      capabilityId: 'appointment',
      action: `Checked today's schedule (${todayAppointments.length} appointment(s) found)`,
      status: todayAppointments.length > 0 ? 'pending_confirmation' : 'needs_review',
      detail: pendingItems[0] ?? 'Verify appointment details before check-in.',
    });
    spokenSummary = matchedPatient
      ? `Appointment QR verified for ${matchedPatient.fullName} (${matchedPatient.vaaniGridPatientId}). ${pendingItems.join(' ')}`
      : `QR code ${payload.qrPayload ?? ''} scanned. Confirm patient identity before completing arrival check-in.`;
  } else {
    // ID_CARD or REFERRAL_LETTER combined arrival workflow
    proposedActionLabel =
      payload.artifactType === 'ID_CARD'
        ? 'Confirm Arrival Check-In & Pin Verified Patient'
        : 'Confirm & Link Referral Summary to Patient';
    proposedActionType =
      payload.artifactType === 'ID_CARD' ? 'PREPARE_ARRIVAL_CHECKIN' : 'LINK_DOCUMENT_TO_PATIENT';
    agentPlan.push(
      {
        agent: 'AppointmentAgent',
        capabilityId: 'appointment',
        action: `Inspected schedule (${todayAppointments.length} appointment(s))`,
        status: 'completed',
        detail: pendingItems[0] ?? 'Schedule checked.',
      },
      {
        agent: 'VerificationAuditAgent',
        capabilityId: 'verification_audit',
        action: 'Prepared read-back & audit checklist',
        status: 'pending_confirmation',
        detail: 'Awaiting explicit staff confirmation before writing audit entry.',
      }
    );
    if (payload.artifactType === 'ID_CARD') {
      safetyBoundariesEnforced.push(
        'ID card establishes demographic identity only — never infers medical history or replaces biometric consent.'
      );
    }
    spokenSummary = matchedPatient
      ? `Identified ${matchedPatient.fullName} (${matchedPatient.vaaniGridPatientId}). ${pendingItems.join(' ')} Please confirm to log arrival and pin to your active session.`
      : `Extracted ${payload.artifactType.replace(/_/g, ' ').toLowerCase()} details for ${payload.patientName ?? 'patient'}. No existing clinic record matched — review and confirm before creating a new registration.`;
  }

  return {
    id: `mm-${Date.now().toString(36)}`,
    facilityId,
    pattern,
    artifactType: payload.artifactType,
    stage: 'CONFIRM',
    utterance,
    language,
    extracted: payload,
    matchedPatient,
    candidatePatients,
    patientMatchStatus,
    todayAppointments,
    pendingItems,
    catalogueComparison,
    labContextIntegrity,
    prescriptionSafetyGuard,
    safetyBoundariesEnforced,
    agentPlan,
    proposedActionLabel,
    proposedActionType,
    requiresHumanConfirmation: true,
    requiresClinicianApproval,
    spokenSummary,
    confirmed: false,
    createdAt: new Date().toISOString(),
  };
}

export const SAMPLE_MULTIMODAL_PRESETS: SampleMultimodalPreset[] = [
  {
    id: 'mm-arrival-id-deepa',
    title: 'Arrival: ID + Schedule + Pending',
    subtitle: 'Voice + Image + Workflow',
    pattern: 'VOICE_IMAGE_WORKFLOW',
    artifactType: 'ID_CARD',
    language: 'english',
    defaultUtterance:
      "This patient has arrived. Scan her ID, find her previous registration, check today's appointment and tell me what is pending.",
    previewDataUrl: makeSvgCardDataUrl({
      accent: '#0f766e',
      bg: '#f0fdfa',
      kicker: 'PATIENT ARRIVAL · MASKED ABHA / ID CARD',
      title: 'Deepa Murthy',
      codeBadge: 'ABHA 91-4421-8890-1122',
      lines: [
        'DOB: 1989-07-14   Gender: Female',
        'Phone: +91-9900112233',
        'Verification: Signed QR · Masking Active',
      ],
    }),
    payload: {
      artifactType: 'ID_CARD',
      sourceLabel: 'Patient Arrival ID (Front + QR)',
      captureQualityScore: 95,
      qualityWarnings: [],
      patientName: 'Deepa Murthy',
      patientDob: '1989-07-14',
      patientPhone: '+91-9900112233',
      documentIdentifierMasked: 'XXXX-XXXX-1122',
      rawSummary: 'Detected ABHA/ID card for Deepa Murthy (DOB 1989-07-14, Female).',
      extractionMethod: 'DETERMINISTIC_PRESET',
    },
  },
  {
    id: 'mm-sample-barcode-match',
    title: 'Sample Tube Barcode (Valid)',
    subtitle: 'Lab Visual Agent · Custody',
    pattern: 'VOICE_IMAGE_WORKFLOW',
    artifactType: 'SAMPLE_TUBE_BARCODE',
    language: 'english',
    defaultUtterance:
      'Scan this sample, verify the patient, check the requested tests and assign it to the lab.',
    previewDataUrl: makeSvgCardDataUrl({
      accent: '#0369a1',
      bg: '#f0f9ff',
      kicker: 'LAB SAMPLE TUBE · EDTA LAVENDER TOP',
      title: 'Barcode: SMP-BLR-5201',
      codeBadge: '|||||||| |||| |||||',
      lines: [
        'Patient: Deepa Murthy',
        'Panel: Complete Blood Count (CBC)',
        'Chain of Custody: Phlebotomy -> Lab Receipt',
      ],
    }),
    payload: {
      artifactType: 'SAMPLE_TUBE_BARCODE',
      sourceLabel: 'Specimen Tube Label (SMP-BLR-5201)',
      captureQualityScore: 94,
      qualityWarnings: [],
      barcodeValue: 'SMP-BLR-5201',
      patientName: 'Deepa Murthy',
      rawSummary: 'Detected specimen barcode SMP-BLR-5201 with crisp print contrast.',
      extractionMethod: 'BARCODE_SCANNER',
    },
  },
  {
    id: 'mm-sample-barcode-mismatch',
    title: 'Sample Mismatch (Hard Stop)',
    subtitle: 'Safety Guard · Wrong Patient',
    pattern: 'VOICE_IMAGE_WORKFLOW',
    artifactType: 'SAMPLE_TUBE_BARCODE',
    language: 'english',
    defaultUtterance:
      'Verify this sample tube for Rahul Sharma and send it to pathology.',
    expectedPatientIdHint: 'pat-blr-002',
    previewDataUrl: makeSvgCardDataUrl({
      accent: '#b91c1c',
      bg: '#fef2f2',
      kicker: 'LAB SAMPLE TUBE · MISMATCH TEST',
      title: 'Barcode: SMP-BLR-5201',
      codeBadge: 'CHECK IDENTITY',
      lines: [
        'Tube Label Patient: Deepa Murthy',
        'Active Desk Patient: Rahul Sharma',
        'Expected Safety Outcome: HARD STOP',
      ],
    }),
    payload: {
      artifactType: 'SAMPLE_TUBE_BARCODE',
      sourceLabel: 'Mismatched Specimen Tube (SMP-BLR-5201)',
      captureQualityScore: 93,
      qualityWarnings: ['Expected patient context differs from specimen label'],
      barcodeValue: 'SMP-BLR-5201',
      patientName: 'Deepa Murthy',
      rawSummary: 'Detected specimen barcode SMP-BLR-5201 while active desk patient is Rahul Sharma.',
      extractionMethod: 'BARCODE_SCANNER',
    },
  },
  {
    id: 'mm-lab-request-compare',
    title: 'Lab Request vs Catalogue',
    subtitle: '5-Agent Comparison Check',
    pattern: 'VOICE_AND_IMAGE',
    artifactType: 'LAB_REQUEST_FORM',
    language: 'english',
    defaultUtterance:
      'Look at this lab request form and check whether all requested tests match our clinic catalogue for Deepa Murthy.',
    previewDataUrl: makeSvgCardDataUrl({
      accent: '#0f766e',
      bg: '#f8fafc',
      kicker: 'CLINICAL LAB REQUISITION SLIP',
      title: 'Patient: Deepa Murthy',
      codeBadge: 'CATALOGUE CHECK',
      lines: [
        'Requested: Complete Blood Count (CBC)',
        'Requested: Fasting Blood Sugar (FBS)',
        'Requested: Rare Genetic Panel X9',
      ],
    }),
    payload: {
      artifactType: 'LAB_REQUEST_FORM',
      sourceLabel: 'Paper Lab Request Form',
      captureQualityScore: 91,
      qualityWarnings: [],
      patientName: 'Deepa Murthy',
      requestedTests: [
        'Complete Blood Count (CBC)',
        'Fasting Blood Sugar (FBS)',
        'Rare Genetic Panel X9',
      ],
      rawSummary: 'Extracted 3 requested lab tests from paper requisition slip for catalogue comparison.',
      extractionMethod: 'DETERMINISTIC_PRESET',
    },
  },
  {
    id: 'mm-lab-report-context',
    title: 'Lab Report (Full Context)',
    subtitle: 'Units + Ref Ranges Preserved',
    pattern: 'VOICE_AND_IMAGE',
    artifactType: 'LAB_REPORT',
    language: 'english',
    defaultUtterance:
      'Read this lab report, identify the patient and prepare to link it to the correct record.',
    previewDataUrl: makeSvgCardDataUrl({
      accent: '#0f766e',
      bg: '#f8fafc',
      kicker: 'DIAGNOSTIC LAB REPORT · 2026-11-28',
      title: 'Deepa Murthy · Biochemistry',
      codeBadge: 'CONTEXT VERIFIED',
      lines: [
        'HbA1c: 5.8 %  (Ref: 4.0 - 5.6 %)',
        'Fasting Glucose: 102 mg/dL (Ref: 70 - 99)',
        'Hemoglobin: 12.6 g/dL (Ref: 12.0 - 15.5)',
      ],
    }),
    payload: {
      artifactType: 'LAB_REPORT',
      sourceLabel: 'Diagnostic Lab Report PDF/Photo',
      captureQualityScore: 94,
      qualityWarnings: [],
      patientName: 'Deepa Murthy',
      labReportRows: [
        {
          testName: 'Glycated Hemoglobin (HbA1c)',
          value: '5.8',
          unit: '%',
          referenceRange: '4.0 - 5.6 %',
          reportedDate: '2026-11-28',
          contextComplete: true,
          missingContextFields: [],
        },
        {
          testName: 'Fasting Blood Glucose',
          value: '102',
          unit: 'mg/dL',
          referenceRange: '70 - 99 mg/dL',
          reportedDate: '2026-11-28',
          contextComplete: true,
          missingContextFields: [],
        },
      ],
      rawSummary: 'Extracted 2 lab report measurements with test names, units, reference ranges, and date.',
      extractionMethod: 'DETERMINISTIC_PRESET',
    },
  },
  {
    id: 'mm-prescription-draft',
    title: 'Prescription (Draft Only)',
    subtitle: 'Clinician Auth Required',
    pattern: 'IMAGE_ONLY',
    artifactType: 'PRESCRIPTION',
    language: 'english',
    defaultUtterance:
      'Extract medicine names from this prescription as a clinician-review draft.',
    previewDataUrl: makeSvgCardDataUrl({
      accent: '#b45309',
      bg: '#fffbeb',
      kicker: 'OUTPATIENT PRESCRIPTION · DRAFT ONLY',
      title: 'Patient: Deepa Murthy',
      codeBadge: 'CLINICIAN REVIEW',
      lines: [
        '1. Metformin 500mg — 1 tab after dinner',
        '2. Vitamin D3 60,000 IU — Weekly x 8 wks',
        'Guard: Never auto-commit active order',
      ],
    }),
    payload: {
      artifactType: 'PRESCRIPTION',
      sourceLabel: 'Handwritten / Printed Prescription',
      captureQualityScore: 89,
      qualityWarnings: [],
      patientName: 'Deepa Murthy',
      prescriptionMedicines: [
        {
          medicineName: 'Metformin Hydrochloride',
          strength: '500 mg',
          instructions: '1 tablet orally after dinner',
          duration: '30 days',
          requiresClinicianAuth: true,
        },
        {
          medicineName: 'Cholecalciferol (Vitamin D3)',
          strength: '60,000 IU',
          instructions: '1 sachet once weekly after meal',
          duration: '8 weeks',
          requiresClinicianAuth: true,
        },
      ],
      rawSummary: 'Extracted 2 prescription items as a non-binding draft awaiting clinician review.',
      extractionMethod: 'DETERMINISTIC_PRESET',
    },
  },
];

/**
 * Returns multimodal test presets bound to real patients and specimen barcodes
 * in the active facility so 1-tap workflows work identically in every clinic.
 */
export function getMultimodalPresetsForFacility(facilityId: string): SampleMultimodalPreset[] {
  if (facilityId !== 'fac-dhm-01') {
    return SAMPLE_MULTIMODAL_PRESETS;
  }

  return SAMPLE_MULTIMODAL_PRESETS.map((preset) => {
    const clonedPayload: ExtractedVisualPayload = {
      ...preset.payload,
      patientName: preset.payload.patientName === 'Deepa Murthy' ? 'Sunita Verma' : preset.payload.patientName,
      patientDob: preset.payload.patientDob === '1989-07-14' ? '1978-11-05' : preset.payload.patientDob,
      patientPhone: preset.payload.patientPhone === '+91-9900112233' ? '+91-9823011223' : preset.payload.patientPhone,
      barcodeValue: preset.payload.barcodeValue === 'SMP-BLR-5201' ? 'SMP-DHM-4401' : preset.payload.barcodeValue,
      sourceLabel: preset.payload.sourceLabel.replace('SMP-BLR-5201', 'SMP-DHM-4401'),
      rawSummary: preset.payload.rawSummary
        .replace(/Deepa Murthy/g, 'Sunita Verma')
        .replace(/Rahul Sharma/g, 'Mohan Lal Joshi')
        .replace(/SMP-BLR-5201/g, 'SMP-DHM-4401')
        .replace(/1989-07-14/g, '1978-11-05'),
    };

    return {
      ...preset,
      defaultUtterance: preset.defaultUtterance
        .replace(/Deepa Murthy/g, 'Sunita Verma')
        .replace(/Rahul Sharma/g, 'Mohan Lal Joshi'),
      expectedPatientIdHint:
        preset.expectedPatientIdHint === 'pat-blr-002' ? 'pat-004' : preset.expectedPatientIdHint,
      previewDataUrl: preset.previewDataUrl
        .replace(/Deepa%20Murthy/g, 'Sunita%20Verma')
        .replace(/Rahul%20Sharma/g, 'Mohan%20Lal%20Joshi')
        .replace(/SMP-BLR-5201/g, 'SMP-DHM-4401')
        .replace(/1989-07-14/g, '1978-11-05')
        .replace(/9900112233/g, '9823011223'),
      payload: clonedPayload,
    };
  });
}
