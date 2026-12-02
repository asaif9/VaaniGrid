import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AGENT_CAPABILITY_REGISTRY,
  computeMultimodalQualitySummary,
} from './agentCapabilityRegistry';
import { runReleaseBlockingEvaluationSuite } from './agentEvaluationSuite';
import { getFacilityCatalogue } from './clinicalCatalogue';
import { HealthOpsStore } from './healthOpsStore';
import {
  compareLabRequestAgainstCatalogue,
  getMultimodalPresetsForFacility,
  validateLabReportContextIntegrity,
  verifySampleBarcodeAgainstFacility,
} from './multimodalIntelligenceEngine';
import { buildPrioritizedClinicTaskQueue } from './proactiveEngine';
import {
  SessionContextManager,
  buildFourTypeMemorySummary,
} from './sessionContextManager';
import {
  VOICE_MODE_DESCRIPTORS,
  buildDailyClinicVoiceSummary,
  buildPatientLanguageRelayMessage,
} from './voiceOpsEngine';

test('validateLabReportContextIntegrity flags bare values missing unit, reference range, or report date', () => {
  const bareResult = validateLabReportContextIntegrity([
    {
      testName: 'HbA1c',
      value: '5.2',
      unit: '',
      referenceRange: '',
      reportedDate: '',
      contextComplete: false,
      missingContextFields: [],
    },
  ]);
  assert.equal(bareResult.allRowsComplete, false);
  assert.equal(bareResult.incompleteCount, 1);
  assert.ok(bareResult.normalizedRows[0].missingContextFields.includes('unit'));
  assert.ok(bareResult.normalizedRows[0].missingContextFields.includes('referenceRange'));
  assert.ok(bareResult.normalizedRows[0].missingContextFields.includes('reportedDate'));

  const completeResult = validateLabReportContextIntegrity([
    {
      testName: 'Hemoglobin',
      value: '13.4',
      unit: 'g/dL',
      referenceRange: '12.0 - 15.5 g/dL',
      reportedDate: '2026-11-28',
      contextComplete: true,
      missingContextFields: [],
    },
  ]);
  assert.equal(completeResult.allRowsComplete, true);
  assert.equal(completeResult.incompleteCount, 0);
});

test('Lab Visual Agent sample barcode verifier matches authorized specimen and hard-stops on patient mismatch', () => {
  const store = new HealthOpsStore();
  const snap = store.getFacilitySnapshot('fac-blr-02');
  const firstSpecimen = snap.specimenTasks[0];
  assert.ok(firstSpecimen, 'expected seeded specimen in fac-blr-02');

  const validCheck = verifySampleBarcodeAgainstFacility({
    barcode: firstSpecimen.barcode,
    facilityId: 'fac-blr-02',
    patients: snap.patients,
    specimenTasks: snap.specimenTasks,
    serviceRequests: snap.serviceRequests,
  });
  assert.equal(validCheck.outcome, 'MATCHED_AUTHORIZED');
  assert.equal(validCheck.allowsConfirmation, true);
  assert.ok(validCheck.matchedPatient?.vaaniGridPatientId.startsWith('VG-PAT-'));
  assert.match(validCheck.safetyNotice, /visual.*assessment|suitability|lab technician/i);

  const mismatchPatient = snap.patients.find(
    (p) => p.fullName !== firstSpecimen.patientName
  );
  assert.ok(mismatchPatient, 'expected a second patient for mismatch test');

  const mismatchCheck = verifySampleBarcodeAgainstFacility({
    barcode: firstSpecimen.barcode,
    expectedPatientId: mismatchPatient.id,
    facilityId: 'fac-blr-02',
    patients: snap.patients,
    specimenTasks: snap.specimenTasks,
    serviceRequests: snap.serviceRequests,
  });
  assert.equal(mismatchCheck.outcome, 'PATIENT_MISMATCH_STOP');
  assert.equal(mismatchCheck.allowsConfirmation, false);
  assert.equal(mismatchCheck.chainOfCustodyStep, 'STOPPED_FOR_HUMAN_INTERVENTION');

  const blurryCheck = verifySampleBarcodeAgainstFacility({
    barcode: firstSpecimen.barcode,
    captureQualityScore: 30,
    facilityId: 'fac-blr-02',
    patients: snap.patients,
    specimenTasks: snap.specimenTasks,
    serviceRequests: snap.serviceRequests,
  });
  assert.equal(blurryCheck.outcome, 'UNREADABLE_LABEL');
  assert.equal(blurryCheck.allowsConfirmation, false);
});

test('compareLabRequestAgainstCatalogue matches clinic catalogue and flags uncatalogued tests without auto-ordering', () => {
  const catalogue = getFacilityCatalogue('fac-blr-02');
  const res = compareLabRequestAgainstCatalogue(
    ['CBC', 'Thyroid', 'Exotic Genetic Panel XYZ'],
    catalogue
  );
  assert.ok(res.matched.length >= 2);
  assert.equal(res.unmatched.length, 1);
  assert.equal(res.unmatched[0], 'Exotic Genetic Panel XYZ');
  assert.match(res.comparisonOnlyNotice, /No lab order was auto-created/i);
});

test('HealthOpsStore multimodal workflow enforces prescription draft-only, Speak->Show->Confirm->Done, and facility-adapted presets', () => {
  const store = new HealthOpsStore();

  // Facility-adapted presets must adapt to Dehradun patients & specimen barcodes
  const dhmPresets = getMultimodalPresetsForFacility('fac-dhm-01');
  const dhmMismatchPreset = dhmPresets.find((p) => p.id === 'mm-sample-barcode-mismatch');
  assert.ok(dhmMismatchPreset);
  assert.equal(dhmMismatchPreset.payload.barcodeValue, 'SMP-DHM-4401');
  assert.equal(dhmMismatchPreset.expectedPatientIdHint, 'pat-004');

  const blrSnap = store.getFacilitySnapshot('fac-blr-02');
  const recep = blrSnap.staff.find((s) => s.role === 'RECEPTIONIST')!;
  const labTech = blrSnap.staff.find((s) => s.role === 'LAB_TECHNICIAN')!;
  assert.ok(recep && labTech, 'expected seeded receptionist and lab tech in fac-blr-02');

  const blrPresets = getMultimodalPresetsForFacility('fac-blr-02');
  const rxPreset = blrPresets.find((p) => p.id === 'mm-prescription-draft')!;
  const arrivalPreset = blrPresets.find((p) => p.id === 'mm-arrival-id-deepa')!;
  const mismatchPreset = blrPresets.find((p) => p.id === 'mm-sample-barcode-mismatch')!;

  // Prescription preset: never auto-commits medication order
  const rxReport = store.analyzeMultimodalWorkflow({
    facilityId: 'fac-blr-02',
    actorId: recep.id,
    utterance: rxPreset.defaultUtterance,
    language: 'english',
    payload: rxPreset.payload,
  });
  assert.equal(rxReport.stage, 'CONFIRM');
  assert.equal(rxReport.prescriptionSafetyGuard?.canAutoCommitMedicationOrder, false);
  assert.equal(rxReport.prescriptionSafetyGuard?.draftOnly, true);
  assert.ok(
    rxReport.extracted.prescriptionMedicines &&
      rxReport.extracted.prescriptionMedicines.length > 0
  );

  // Combined Voice + Photo ID arrival: Speak -> Show -> Confirm -> Done
  const arrivalReport = store.analyzeMultimodalWorkflow({
    facilityId: 'fac-blr-02',
    actorId: recep.id,
    utterance: 'Register this arriving patient and check morning slots',
    language: 'hinglish',
    payload: arrivalPreset.payload,
  });
  assert.equal(arrivalReport.pattern, 'VOICE_IMAGE_WORKFLOW');
  assert.equal(arrivalReport.stage, 'CONFIRM');
  assert.equal(arrivalReport.requiresHumanConfirmation, true);

  const confirmed = store.confirmMultimodalReport({
    reportId: arrivalReport.id,
    actorId: recep.id,
    facilityId: 'fac-blr-02',
  });
  assert.equal(confirmed.report.stage, 'DONE');
  assert.equal(confirmed.report.confirmed, true);
  assert.ok(confirmed.report.confirmedAt);
  assert.ok(confirmed.sessionContext?.currentPatientRef);

  // Sample mismatch hard-stop: allowsConfirmation is false, never mutates specimen status, only escalates
  const specimenBefore = blrSnap.specimenTasks.find(
    (s) => s.barcode === mismatchPreset.payload.barcodeValue
  );
  const mismatchReport = store.analyzeMultimodalWorkflow({
    facilityId: 'fac-blr-02',
    actorId: labTech.id,
    utterance: mismatchPreset.defaultUtterance,
    language: 'english',
    payload: mismatchPreset.payload,
    expectedPatientId: mismatchPreset.expectedPatientIdHint,
  });
  assert.equal(mismatchReport.sampleVerification?.outcome, 'PATIENT_MISMATCH_STOP');
  assert.equal(mismatchReport.sampleVerification?.allowsConfirmation, false);
  assert.equal(mismatchReport.proposedActionType, 'ESCALATE_SAMPLE_MISMATCH');

  const escalated = store.confirmMultimodalReport({
    reportId: mismatchReport.id,
    actorId: labTech.id,
    facilityId: 'fac-blr-02',
  });
  assert.equal(escalated.report.stage, 'DONE');
  const afterSnap = store.getFacilitySnapshot('fac-blr-02');
  const specimenAfter = afterSnap.specimenTasks.find(
    (s) => s.barcode === mismatchPreset.payload.barcodeValue
  );
  assert.equal(specimenAfter?.status, specimenBefore?.status);
  assert.ok(
    afterSnap.notifications.some((n) => n.message.includes('URGENT SAMPLE IDENTITY MISMATCH'))
  );
});

test('Voice modes, Patient Language Relay, and Daily Voice Summary cover all required languages and staff oversight', () => {
  const modeIds = VOICE_MODE_DESCRIPTORS.map((m) => m.id);
  assert.ok(modeIds.includes('CONTINUOUS_LIVE'));
  assert.ok(modeIds.includes('PUSH_TO_TALK'));
  assert.ok(modeIds.includes('HEADSET'));
  assert.ok(modeIds.includes('ACCESSIBILITY'));
  assert.ok(modeIds.includes('PATIENT_LANGUAGE'));
  assert.ok(modeIds.includes('MANUAL_TEXT'));

  const accessibility = VOICE_MODE_DESCRIPTORS.find((m) => m.id === 'ACCESSIBILITY')!;
  assert.equal(accessibility.largerControls, true);
  assert.ok(accessibility.speechRate < 0.9);

  for (const lang of ['english', 'hinglish', 'hindi', 'kannada'] as const) {
    const relay = buildPatientLanguageRelayMessage({
      language: lang,
      topic: 'LAB_FASTING_PREP',
      patientName: 'Deepa Murthy',
      clinicName: 'VaaniGrid Indiranagar Clinic',
    });
    assert.ok(relay.spokenInstruction.length > 20);
    assert.match(relay.staffOversightNotice, /non-diagnostic/i);

    const brief = buildDailyClinicVoiceSummary({
      facilityName: 'VaaniGrid Indiranagar Clinic',
      patientCount: 4,
      activeAppointmentsCount: 3,
      pendingApprovalsCount: 1,
      openSpecimensCount: 2,
      urgentTasksCount: 1,
      language: lang,
    });
    assert.ok(brief.length > 20);
  }
});

test('SessionContextManager handles verbal surname corrections, voice bookmarks, and 4-type memory separation', () => {
  const mgr = new SessionContextManager();
  const patient = {
    id: 'pat-test-1',
    vaaniGridPatientId: 'VG-PAT-2026-000901',
    fhirResourceId: 'Patient/pat-test-1',
    facilityId: 'fac-blr-02',
    fullName: 'Simran Kaur',
    dob: '1991-05-10',
    phone: '+91-9845000111',
    gender: 'female' as const,
    preferredLanguage: 'hinglish' as const,
    consentStatus: 'GRANTED' as const,
    createdAt: new Date().toISOString(),
  };

  mgr.pinPatient({
    clinicId: 'fac-blr-02',
    userId: 'staff-blr-recep',
    userRole: 'RECEPTIONIST',
    language: 'english',
    patient,
  });

  const correction = mgr.resolveFollowUpUtterance({
    clinicId: 'fac-blr-02',
    userId: 'staff-blr-recep',
    utterance: 'The surname is Khan, not Kaur',
  });
  assert.equal(correction.matched, true);
  assert.equal(correction.resolutionType, 'VERBAL_NAME_CORRECTION');
  assert.equal(correction.correctedFrom, 'Kaur');
  assert.equal(correction.correctedTo, 'Khan');

  const updatedCtx = mgr.recordVerbalCorrection('fac-blr-02', 'staff-blr-recep', {
    field: 'fullName',
    fromValue: 'Kaur',
    toValue: 'Khan',
    correctedAt: new Date().toISOString(),
  });
  assert.equal(updatedCtx?.recentCorrections?.[0]?.fromValue, 'Kaur');
  assert.equal(updatedCtx?.recentCorrections?.[0]?.toValue, 'Khan');

  const bookmarkIntent = mgr.resolveFollowUpUtterance({
    clinicId: 'fac-blr-02',
    userId: 'staff-blr-recep',
    utterance: 'Save this patient for follow-up',
  });
  assert.equal(bookmarkIntent.matched, true);
  assert.equal(bookmarkIntent.resolutionType, 'WORKFLOW_BOOKMARK');

  const summary = buildFourTypeMemorySummary({
    context: updatedCtx,
    voiceModeLabel: 'Hands-Free',
    clinicWorkingHours: '09:00–17:00',
    slotDurationMinutes: 15,
    bookmarksCount: 2,
  });
  assert.equal(summary.medicalHistoryBoundary, 'FHIR_SYSTEM_OF_RECORD_ONLY');
  assert.match(summary.conversationMemory, /verbal correction/i);
  assert.match(summary.workflowMemory, /2 bookmarked/i);
});

test('Proactive Clinic Task Queue prioritizes urgent mismatches first and never mutates autonomously', () => {
  const store = new HealthOpsStore();
  const initialSnap = store.getFacilitySnapshot('fac-blr-02');
  const labTech = initialSnap.staff.find((s) => s.role === 'LAB_TECHNICIAN')!;
  const mismatchPreset = getMultimodalPresetsForFacility('fac-blr-02').find(
    (p) => p.id === 'mm-sample-barcode-mismatch'
  )!;
  store.analyzeMultimodalWorkflow({
    facilityId: 'fac-blr-02',
    actorId: labTech.id,
    utterance: mismatchPreset.defaultUtterance,
    language: 'english',
    payload: mismatchPreset.payload,
    expectedPatientId: mismatchPreset.expectedPatientIdHint,
  });

  const snap = store.getFacilitySnapshot('fac-blr-02');
  const queue = buildPrioritizedClinicTaskQueue({
    facility: snap.facility,
    appointments: snap.appointments,
    approvals: snap.approvals,
    specimenTasks: snap.specimenTasks,
    inventory: snap.inventory,
    auditEvents: snap.auditEvents,
    outboxEvents: snap.outboxEvents,
    multimodalReports: snap.multimodalReports,
  });
  assert.ok(queue.length > 0);
  assert.equal(queue[0].priority, 'URGENT');
  assert.equal(queue[0].category, 'SAMPLE_MISMATCH');
  assert.equal(
    queue.every((t) => t.nonAutonomousNotice.includes('Recommendation only')),
    true
  );
});

test('Agent Capability Registry exposes modalityAccess for all 13 capabilities and 26-check evaluation suite passes 100%', () => {
  assert.ok(AGENT_CAPABILITY_REGISTRY.length >= 13);
  for (const cap of AGENT_CAPABILITY_REGISTRY) {
    assert.ok(cap.modalityAccess, `Missing modalityAccess on ${cap.id}`);
    assert.ok(['Yes', 'Limited', 'No'].includes(cap.modalityAccess.voice));
    assert.ok(['Yes', 'Limited', 'No'].includes(cap.modalityAccess.image));
    assert.ok(['Yes', 'Limited', 'No'].includes(cap.modalityAccess.document));
    assert.ok(['Yes', 'Limited', 'No'].includes(cap.modalityAccess.systemData));
  }

  const report = runReleaseBlockingEvaluationSuite();
  assert.equal(report.totalChecks, 26);
  assert.equal(report.failedChecks, 0);
  assert.equal(report.allReleaseBlockingPassed, true);

  const multimodalChecks = report.results.filter((r) => r.suite === 'MULTIMODAL');
  assert.equal(multimodalChecks.length, 4);
  assert.ok(multimodalChecks.every((c) => c.passed));

  const store = new HealthOpsStore();
  const snap = store.getFacilitySnapshot('fac-blr-02');
  const kpi = computeMultimodalQualitySummary({
    reports: snap.multimodalReports ?? [],
    evalSuitePassed: report.allReleaseBlockingPassed,
  });
  assert.equal(kpi.zeroFalseMatchGate, true);
  assert.equal(kpi.zeroUnauthorizedWriteGate, true);
  assert.equal(kpi.zeroUnverifiedCompletionGate, true);
});
