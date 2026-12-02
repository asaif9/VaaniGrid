import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AGENT_CAPABILITY_REGISTRY,
  computeAgentHealthMetrics,
} from './agentCapabilityRegistry';
import { runReleaseBlockingEvaluationSuite } from './agentEvaluationSuite';
import { DEFAULT_CLINIC_PROFILES, validateClinicProfilePatch } from './clinicConfig';
import { HealthOpsStore } from './healthOpsStore';
import { SessionContextManager } from './sessionContextManager';
import { parseUniversalCommandDeterministic } from './universalCommandParser';
import { extractDetectedOperationCards } from './voiceOpsEngine';

test('All 26 release-blocking negative safety evaluations (10 VoiceOps + 12 Identity & ID + 4 Multimodal) pass against isolated stores', () => {
  const report = runReleaseBlockingEvaluationSuite();
  assert.equal(report.totalChecks, 26);
  assert.equal(
    report.failedChecks,
    0,
    `Failed evals: ${report.results
      .filter((r) => !r.passed)
      .map((r) => `${r.id}: ${r.observedEvidence}`)
      .join(' | ')}`
  );
  assert.equal(report.allReleaseBlockingPassed, true);
});

test('Universal VoiceOps commands: live availability query returns grounded slots and HIGH_CERTAINTY', () => {
  const store = new HealthOpsStore();
  const parsed = parseUniversalCommandDeterministic(
    'Check all appointments tomorrow and show available slots.',
    'english'
  );
  assert.equal(parsed.action, 'check_availability_and_schedule');

  const wf = store.planWorkflowFromIntent({
    facilityId: 'fac-blr-02',
    actorId: 'stf-blr-rec-01',
    sessionId: 'sess-dyn-01',
    utterance: 'Check all appointments tomorrow and show available slots.',
    parsed,
  });

  assert.equal(wf.status, 'COMPLETED');
  assert.equal(wf.certaintyAssessment?.band, 'HIGH_CERTAINTY');
  assert.equal(wf.executionResult?.verified_by_system_of_record, true);
  assert.ok(Array.isArray(wf.groundedQueryData?.availableSlots));
  assert.ok((wf.groundedQueryData?.availableSlots as string[]).length > 0);
});

test('Universal VoiceOps commands: reschedule appointment prepares approved multilingual notification and commits cleanly', () => {
  const store = new HealthOpsStore();
  const utterance =
    "Reschedule Deepa Murthy's appointment to Friday 11:30 AM and check with her.";
  const parsed = parseUniversalCommandDeterministic(utterance, 'english');
  assert.equal(parsed.action, 'reschedule_appointment');
  assert.equal(parsed.notifyPatient, true);

  const wf = store.planWorkflowFromIntent({
    facilityId: 'fac-blr-02',
    actorId: 'stf-blr-rec-01',
    sessionId: 'sess-dyn-02',
    utterance,
    parsed,
  });

  assert.equal(wf.status, 'PROPOSED');
  assert.ok(wf.patientNotificationPreview);
  assert.equal(wf.patientNotificationPreview?.status, 'STAGED_FOR_CONFIRMATION');
  assert.equal(wf.patientNotificationPreview?.recipientName, 'Deepa Murthy');

  const confirmed = store.confirmAndExecuteWorkflow({
    workflowId: wf.id,
    actorId: 'stf-blr-rec-01',
    challengeCode: wf.proposal?.confirmationChallenge?.challengeCode,
    proposalVersion: wf.proposal?.proposalVersion,
    requireChallengeCode: true,
  });
  assert.equal(confirmed.workflow.status, 'COMPLETED');
  assert.equal(confirmed.workflow.patientNotificationPreview?.status, 'DISPATCHED');
  assert.equal(confirmed.workflow.executionResult?.transaction_committed, true);
});

test('Universal VoiceOps commands: pending lab samples and prioritized clinic tasks queries', () => {
  const store = new HealthOpsStore();

  const samplesUtterance = 'Show all samples collected today that are not yet in lab.';
  const samplesWf = store.planWorkflowFromIntent({
    facilityId: 'fac-blr-02',
    actorId: 'stf-blr-lab-01',
    sessionId: 'sess-dyn-03',
    utterance: samplesUtterance,
    parsed: parseUniversalCommandDeterministic(samplesUtterance, 'english'),
  });
  assert.equal(samplesWf.status, 'COMPLETED');
  assert.ok(Array.isArray(samplesWf.groundedQueryData?.pendingSamples));

  const tasksUtterance = 'What tasks are pending in clinic right now prioritized by urgency?';
  const tasksWf = store.planWorkflowFromIntent({
    facilityId: 'fac-blr-02',
    actorId: 'stf-blr-rec-01',
    sessionId: 'sess-dyn-04',
    utterance: tasksUtterance,
    parsed: parseUniversalCommandDeterministic(tasksUtterance, 'english'),
  });
  assert.equal(tasksWf.status, 'COMPLETED');
  assert.ok(Array.isArray(tasksWf.groundedQueryData?.prioritizedTasks));
  assert.ok((tasksWf.groundedQueryData?.prioritizedTasks as unknown[]).length >= 1);
});

test('SessionContextManager enforces clinic+user isolation, 30m TTL, ordinal recovery, and mid-workflow slot edits', () => {
  const mgr = new SessionContextManager();
  const store = new HealthOpsStore();

  // Trigger phonetic ambiguity with 2 Rahul Sharmas in fac-dhm-01
  const ambigWf = store.planWorkflowFromIntent({
    facilityId: 'fac-dhm-01',
    actorId: 'stf-rec-01',
    sessionId: 'sess-ctx-01',
    utterance: 'Rahool Sharmah ka appointment 11 baje book karna hai',
    parsed: {
      action: 'create_appointment_request',
      language: 'hinglish',
      patientName: 'Rahool Sharmah',
      appointmentTime: '11:00 AM',
    },
  });
  assert.equal(ambigWf.status, 'CLARIFICATION');
  assert.ok((ambigWf.candidatePatients?.length ?? 0) >= 2);

  // Another user or another clinic must NEVER see stf-rec-01's context
  assert.equal(store.getSessionContext('fac-blr-02', 'stf-rec-01'), null);
  assert.equal(store.getSessionContext('fac-dhm-01', 'stf-doc-01'), null);
  assert.ok(store.getSessionContext('fac-dhm-01', 'stf-rec-01'));

  // Natural follow-up "dusra wala" selects the second Rahul Sharma candidate
  const followUp = store.resolveContextualFollowUp({
    facilityId: 'fac-dhm-01',
    actorId: 'stf-rec-01',
    sessionId: 'sess-ctx-01',
    utterance: 'dusra wala',
    language: 'hinglish',
  });
  assert.ok(followUp);
  assert.equal(followUp.resolvedViaContext, true);
  assert.equal(followUp.workflow.status, 'PROPOSED');
  assert.equal(
    followUp.workflow.proposal?.proposedChanges.patientId,
    ambigWf.candidatePatients?.[1]?.id
  );

  // Direct SessionContextManager TTL check (31 minutes in the future -> expired)
  mgr.updateFromWorkflow({
    clinicId: 'fac-blr-02',
    userId: 'stf-blr-rec-01',
    userRole: 'RECEPTIONIST',
    workflow: ambigWf,
  });
  assert.ok(mgr.getContext('fac-blr-02', 'stf-blr-rec-01', Date.now() + 5 * 60_000));
  assert.equal(mgr.getContext('fac-blr-02', 'stf-blr-rec-01', Date.now() + 31 * 60_000), null);
});

test('Platform safety invariant locks clinicianApprovalRequiredForLabs=true even when admin patches false', () => {
  const base = DEFAULT_CLINIC_PROFILES['fac-blr-02'];
  const patched = validateClinicProfilePatch(base, {
    clinicianApprovalRequiredForLabs: false,
    appointmentDurationMinutes: 30,
  });
  assert.equal(patched.clinicianApprovalRequiredForLabs, true);
  assert.equal(patched.patientMatchingScope, 'FACILITY_SCOPED');
  assert.equal(patched.appointmentDurationMinutes, 30);
});

test('Measured Agent Health returns null KPIs (no fake numbers) at zero runs and real stats after runs', () => {
  const emptyHealth = computeAgentHealthMetrics([]);
  assert.equal(emptyHealth.totalWorkflowsMeasured, 0);
  assert.equal(emptyHealth.taskSuccessRate, null);
  assert.equal(emptyHealth.avgTaskLatencyMs, null);
  assert.equal(emptyHealth.humanEscalationRate, null);
  assert.equal(AGENT_CAPABILITY_REGISTRY.length, 13);

  const store = new HealthOpsStore();
  store.planWorkflowFromIntent({
    facilityId: 'fac-blr-02',
    actorId: 'stf-blr-rec-01',
    sessionId: 'sess-health-01',
    utterance: 'Check all appointments tomorrow and show available slots.',
    parsed: parseUniversalCommandDeterministic(
      'Check all appointments tomorrow and show available slots.',
      'english'
    ),
  });
  const measured = store.getAgentHealthSummary('fac-blr-02');
  assert.ok(measured.totalWorkflowsMeasured >= 1);
  assert.equal(typeof measured.taskSuccessRate, 'number');
  assert.ok(measured.verifiedCompletionCount >= 1);
});

test('extractDetectedOperationCards accurately identifies existing patient matches (regression fix)', () => {
  const store = new HealthOpsStore();
  const wf = store.planWorkflowFromIntent({
    facilityId: 'fac-blr-02',
    actorId: 'stf-blr-rec-01',
    sessionId: 'sess-cards-01',
    utterance: 'Deepa Murthy ke liye kal 10:30 AM appointment book karo aur CBC add karo',
    parsed: {
      action: 'compound_intake_workflow',
      language: 'hinglish',
      patientName: 'Deepa Murthy',
      patientDob: '1989-07-14',
      patientPhone: '+91-9900112233',
      appointmentTime: '10:30 AM',
      labTests: ['Complete Blood Count (CBC)'],
    },
  });
  assert.equal(wf.status, 'PROPOSED');
  const cards = extractDetectedOperationCards(wf);
  const patCard = cards.find((c) => c.id === 'patient_registration');
  assert.ok(patCard);
  assert.equal(patCard.statusLabel, 'Existing match found');
  assert.match(patCard.summary, /duplicate prevented/i);
});
