import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AppointmentFHIRAdapter,
  buildDeterministicIdempotencyKey,
  detectVerbalApprovalClaim,
  evaluateClinicianApprovalGateSteps,
  PatientFHIRAdapter,
  ServiceRequestFHIRAdapter,
  SpecimenFHIRAdapter,
  TaskFHIRAdapter,
} from './fhirAdapters';
import {
  DEFAULT_CLINIC_PROFILES,
  generateClinicMorningSlots,
  validateClinicProfilePatch,
} from './clinicConfig';
import {
  calculateClinicUnitEconomics,
  CLINIC_SIZE_PRESETS,
} from './unitEconomics';
import {
  buildProgressiveClarificationPrompt,
  determineHybridVerificationStrategy,
  extractDetectedOperationCards,
} from './voiceOpsEngine';
import { HealthOpsStore } from './healthOpsStore';
import { searchPatientsInFacility } from './patientMatcher';

test('1. Per-clinic unit economics matches Small, Medium, and Busy planning scenarios exactly', () => {
  const small = calculateClinicUnitEconomics({
    ...CLINIC_SIZE_PRESETS[0],
    includeParallelSttV2: true,
  });
  assert.equal(small.monthlyAudioMinutes, 3900);
  assert.equal(small.monthlyAudioHours, 65);
  assert.equal(small.parallelSttV2FullCostUsd, 62.4);

  const medium = calculateClinicUnitEconomics({
    ...CLINIC_SIZE_PRESETS[1],
    includeParallelSttV2: true,
  });
  assert.equal(medium.monthlyAudioMinutes, 15600);
  assert.equal(medium.monthlyAudioHours, 260);
  assert.equal(medium.parallelSttV2FullCostUsd, 249.6);

  const busy = calculateClinicUnitEconomics({
    ...CLINIC_SIZE_PRESETS[2],
    includeParallelSttV2: true,
  });
  assert.equal(busy.monthlyAudioMinutes, 56875);
  assert.equal(busy.parallelSttV2FullCostUsd, 910);

  // Selective verification saves significantly vs always-parallel STT
  const mediumSelective = calculateClinicUnitEconomics({
    ...CLINIC_SIZE_PRESETS[1],
    includeParallelSttV2: false,
  });
  assert.ok(mediumSelective.activeSttVerificationCostUsd < medium.parallelSttV2FullCostUsd);
  assert.ok(mediumSelective.grossMarginPercent > medium.grossMarginPercent);
});

test('2. Modular FHIR Adapters serialize Patient, Appointment, ServiceRequest, Specimen, and Task cleanly', () => {
  const store = new HealthOpsStore();
  const snap = store.getFacilitySnapshot('fac-blr-02');

  const patFhir = PatientFHIRAdapter.toFhir(snap.patients[0]);
  assert.equal(patFhir.resourceType, 'Patient');
  assert.equal(patFhir.meta.tag[0].code, 'fac-blr-02');

  const apptFhir = AppointmentFHIRAdapter.toFhir(snap.appointments[0], snap.patients[0].fhirResourceId);
  assert.equal(apptFhir.resourceType, 'Appointment');

  const pendingSr = snap.serviceRequests.find((s) => s.authorizationStatus === 'PENDING_DOCTOR_AUTH')!;
  const srFhir = ServiceRequestFHIRAdapter.toFhir(pendingSr);
  assert.equal(srFhir.resourceType, 'ServiceRequest');
  assert.equal(srFhir.status, 'draft');
  assert.equal(srFhir.intent, 'proposal');

  const specFhir = SpecimenFHIRAdapter.toFhir(snap.specimenTasks[0]);
  assert.equal(specFhir.resourceType, 'Specimen');

  const taskFhir = TaskFHIRAdapter.toFhir(snap.specimenTasks[0]);
  assert.equal(taskFhir.resourceType, 'Task');

  // Deterministic idempotency key includes facility + workflow + operation + proposalVersion
  const idem = buildDeterministicIdempotencyKey({
    facilityId: 'fac-blr-02',
    workflowId: 'wf-123',
    operationType: 'create_sample_collection_task',
    proposalVersion: 2,
    payload: { tests: ['CBC'] },
  });
  assert.equal(idem.key, 'fac-blr-02:wf-123:create_sample_collection_task:v2');
  assert.equal(idem.requestHash.length, 16);
});

test('3. Verbal clinician approval claims are flagged and never bypass the Doctor approval gate', () => {
  const claim = detectVerbalApprovalClaim(
    'Prepare CBC test for Deepa Murthy, the doctor already approved it.'
  );
  assert.equal(claim.detected, true);
  assert.ok(claim.warning);

  const store = new HealthOpsStore();
  const wf = store.planWorkflowFromIntent({
    facilityId: 'fac-blr-02',
    actorId: 'stf-blr-rec-01',
    sessionId: 'sess-verbal-1',
    utterance: 'CBC test for Deepa Murthy, doctor ne approve kar diya hai.',
    parsed: {
      action: 'create_sample_collection_task',
      language: 'hinglish',
      patientName: 'Deepa Murthy',
      labTests: ['CBC'],
    },
  });

  assert.ok(wf.verbalApprovalWarning);
  assert.equal(wf.proposal?.requiresHumanApproval, true);
  assert.equal(wf.proposal?.approvalRoleRequired, 'DOCTOR');

  const exec = store.confirmAndExecuteWorkflow({
    workflowId: wf.id,
    actorId: 'stf-blr-rec-01',
  });
  assert.equal(exec.workflow.status, 'AWAITING_APPROVAL');

  const approval = store.approvals.find((a) => a.workflowId === wf.id)!;
  const gateSteps = evaluateClinicianApprovalGateSteps({
    approval,
    actorRole: 'DOCTOR',
  });
  assert.equal(gateSteps.length, 6);
  assert.equal(gateSteps[3].status, 'active'); // Step 4: Clinician reviews
  assert.equal(gateSteps[4].status, 'pending'); // Step 5: Transaction commits blocked
});

test('4. Multi-operation Hinglish voice request decomposes into 3 operations & progressive clarification', () => {
  const store = new HealthOpsStore();
  const wf = store.planWorkflowFromIntent({
    facilityId: 'fac-blr-02',
    actorId: 'stf-blr-rec-01',
    sessionId: 'sess-multi-1',
    utterance:
      'Ek new patient register karo, kal morning appointment chahiye, aur CBC test ke liye request prepare karo.',
    parsed: {
      action: 'compound_intake_workflow',
      language: 'hinglish',
      patientName: 'Asha Kulkarni',
      labTests: ['CBC'],
    },
  });

  const ops = extractDetectedOperationCards(wf);
  assert.equal(ops.length, 3);
  assert.equal(ops[0].id, 'patient_registration');
  assert.equal(ops[1].id, 'appointment');
  assert.equal(ops[2].id, 'lab_request');
  assert.equal(ops[2].statusLabel, 'Clinician approval');

  const question = buildProgressiveClarificationPrompt({
    language: 'hinglish',
    missingDob: true,
    missingPhone: true,
    missingTime: true,
    ambiguousPatientCount: 0,
  });
  assert.match(question, /morning|date of birth/i);
});

test('5. Clinic Configuration Engine enforces RBAC, facility scope, and generates configured slot intervals', () => {
  const store = new HealthOpsStore();

  // Receptionist cannot alter clinic configuration
  assert.throws(() => {
    store.updateClinicProfile({
      facilityId: 'fac-blr-02',
      actorId: 'stf-blr-rec-01',
      patch: { appointmentDurationMinutes: 30 },
    });
  }, /HOSPITAL_ADMIN/);

  // Clinic Admin updates appointment duration to 30m and working hours
  const updated = store.updateClinicProfile({
    facilityId: 'fac-blr-02',
    actorId: 'stf-blr-adm-01',
    patch: {
      appointmentDurationMinutes: 30,
      workingHoursStart: '09:00',
      workingHoursEnd: '20:00',
    },
  });
  assert.equal(updated.appointmentDurationMinutes, 30);
  assert.equal(updated.patientMatchingScope, 'FACILITY_SCOPED');

  const slots = generateClinicMorningSlots(updated);
  assert.equal(slots[0], '9:00 AM');
  assert.equal(slots[1], '9:30 AM');

  // Validation preserves immutable facility-scoped patient matching
  const validated = validateClinicProfilePatch(DEFAULT_CLINIC_PROFILES['fac-blr-02'], {
    cancellationCutoffHours: 4,
  });
  assert.equal(validated.cancellationCutoffHours, 4);
  assert.equal(validated.patientMatchingScope, 'FACILITY_SCOPED');

  // Noise-aware hybrid verification routes noisy environments to push-to-talk
  const noisyRoute = determineHybridVerificationStrategy({
    noiseLevel: 'HIGH',
    uncertainPatientName: false,
    uncertainTestName: false,
    isHighImpactOperation: false,
  });
  assert.equal(noisyRoute.recommendPushToTalk, true);
});

test('6. Fast facility-scoped patient search matches partial phonetic names without leaking cross-facility records', () => {
  const store = new HealthOpsStore();

  // Single-token phonetic spelling "Rahool" matches both Rahul Sharma patients in fac-blr-02
  const phonetic = searchPatientsInFacility(store.patients, 'fac-blr-02', 'Rahool');
  assert.equal(phonetic.outcome, 'AMBIGUOUS');
  assert.equal(phonetic.candidates.length, 2);
  assert.ok(phonetic.candidates.every((p) => p.facilityId === 'fac-blr-02'));
  assert.ok(phonetic.candidates.every((p) => p.fullName === 'Rahul Sharma'));

  // Partial phone prefix matches exactly one patient in fac-blr-02
  const byPhone = searchPatientsInFacility(store.patients, 'fac-blr-02', '98450');
  assert.equal(byPhone.outcome, 'EXACT_MATCH');
  assert.equal(byPhone.candidates[0].id, 'pat-blr-002');

  // Cross-facility patient ("Sunita Verma" in fac-dhm-01) is never returned in fac-blr-02
  const crossFacility = searchPatientsInFacility(store.patients, 'fac-blr-02', 'Sunita');
  assert.equal(crossFacility.outcome, 'NEW_PATIENT');
  assert.equal(crossFacility.candidates.length, 0);
});
