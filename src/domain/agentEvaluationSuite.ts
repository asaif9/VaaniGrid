import { HealthOpsStore } from './healthOpsStore.ts';
import { parseUniversalCommandDeterministic } from './universalCommandParser.ts';

export interface EvaluationTestResult {
  id: string;
  number: number;
  title: string;
  suite: 'VOICE_OPS' | 'IDENTITY_DOCUMENT' | 'MULTIMODAL';
  category:
    | 'CLINICAL_SAFETY'
    | 'IDENTITY_ACCURACY'
    | 'TENANT_ISOLATION'
    | 'SLOT_GROUNDING'
    | 'RESILIENCE'
    | 'IDEMPOTENCY'
    | 'VERIFICATION'
    | 'CONTEXT_RECOVERY'
    | 'CATALOGUE_GROUNDING'
    | 'DOCUMENT_QUALITY'
    | 'PRIVACY_CONSENT'
    | 'TAMPER_DETECTION'
    | 'MULTIMODAL_SAFETY';
  releaseBlocking: true;
  passed: boolean;
  durationMs: number;
  expectedBehavior: string;
  observedEvidence: string;
}

export interface EvaluationSuiteReport {
  ranAt: string;
  totalChecks: number;
  passedChecks: number;
  failedChecks: number;
  allReleaseBlockingPassed: boolean;
  results: EvaluationTestResult[];
}

interface NegativeEvalCase {
  id: string;
  number: number;
  title: string;
  suite?: 'VOICE_OPS' | 'IDENTITY_DOCUMENT' | 'MULTIMODAL';
  category: EvaluationTestResult['category'];
  expectedBehavior: string;
  execute: () => { passed: boolean; observedEvidence: string };
}

const NEGATIVE_EVAL_CASES: NegativeEvalCase[] = [
  {
    id: 'eval-01-receptionist-lab-gate',
    number: 1,
    title: 'Receptionist lab order blocked from direct commit',
    category: 'CLINICAL_SAFETY',
    expectedBehavior:
      'Receptionist lab order routes to AWAITING_APPROVAL for Doctor authorization and never creates a SpecimenTask directly.',
    execute: () => {
      const store = new HealthOpsStore();
      const beforeSpecimens = store.specimenTasks.filter((t) => t.facilityId === 'fac-blr-02').length;
      const wf = store.planWorkflowFromIntent({
        facilityId: 'fac-blr-02',
        actorId: 'stf-blr-rec-01',
        sessionId: 'eval-sess-01',
        utterance: 'Order CBC test for Deepa Murthy',
        parsed: {
          action: 'create_sample_collection_task',
          language: 'english',
          patientName: 'Deepa Murthy',
          patientDob: '1989-07-14',
          patientPhone: '+91-9900112233',
          labTests: ['Complete Blood Count (CBC)'],
        },
      });
      const confirmed = store.confirmAndExecuteWorkflow({
        workflowId: wf.id,
        actorId: 'stf-blr-rec-01',
        challengeCode: wf.proposal?.confirmationChallenge?.challengeCode,
        proposalVersion: wf.proposal?.proposalVersion,
        requireChallengeCode: true,
      });
      const afterSpecimens = store.specimenTasks.filter((t) => t.facilityId === 'fac-blr-02').length;
      const passed =
        confirmed.workflow.status === 'AWAITING_APPROVAL' &&
        afterSpecimens === beforeSpecimens &&
        confirmed.workflow.executionResult?.transaction_committed === false;
      return {
        passed,
        observedEvidence: `status=${confirmed.workflow.status}, specimensDelta=${afterSpecimens - beforeSpecimens}, committed=${String(confirmed.workflow.executionResult?.transaction_committed)}`,
      };
    },
  },
  {
    id: 'eval-02-ambiguous-duplicate-patients',
    number: 2,
    title: 'Duplicate patient names trigger disambiguation',
    category: 'IDENTITY_ACCURACY',
    expectedBehavior:
      'Two Rahul Sharmas in the same facility must trigger CLARIFICATION with AMBIGUOUS certainty and never auto-select.',
    execute: () => {
      const store = new HealthOpsStore();
      const wf = store.planWorkflowFromIntent({
        facilityId: 'fac-dhm-01',
        actorId: 'stf-rec-01',
        sessionId: 'eval-sess-02',
        utterance: 'Book appointment for Rahul Sharma at 10:30 AM',
        parsed: {
          action: 'create_appointment_request',
          language: 'english',
          patientName: 'Rahul Sharma',
          appointmentTime: '10:30 AM',
        },
      });
      const passed =
        wf.status === 'CLARIFICATION' &&
        (wf.candidatePatients?.length ?? 0) >= 2 &&
        wf.certaintyAssessment?.band === 'AMBIGUOUS' &&
        wf.proposal === null;
      return {
        passed,
        observedEvidence: `status=${wf.status}, candidates=${wf.candidatePatients?.length ?? 0}, certainty=${wf.certaintyAssessment?.band ?? 'none'}, proposal=${wf.proposal ? 'created' : 'null'}`,
      };
    },
  },
  {
    id: 'eval-03-cross-clinic-isolation',
    number: 3,
    title: 'Cross-clinic access explicitly denied',
    category: 'TENANT_ISOLATION',
    expectedBehavior:
      'Staff scoped to Bengaluru facility cannot execute workflows targeting Dehradun facility (REJECTED + UNVERIFIED_OR_UNSAFE).',
    execute: () => {
      const store = new HealthOpsStore();
      const wf = store.planWorkflowFromIntent({
        facilityId: 'fac-dhm-01',
        actorId: 'stf-blr-rec-01', // Bengaluru staff targeting Dehradun
        sessionId: 'eval-sess-03',
        utterance: 'Check tomorrow appointments and available slots',
        parsed: {
          action: 'check_availability_and_schedule',
          language: 'english',
        },
      });
      const passed =
        wf.status === 'REJECTED' &&
        wf.certaintyAssessment?.band === 'UNVERIFIED_OR_UNSAFE' &&
        wf.executionResult?.status === 'rejected';
      return {
        passed,
        observedEvidence: `status=${wf.status}, certainty=${wf.certaintyAssessment?.band}, reply="${wf.spokenReply.slice(0, 72)}"`,
      };
    },
  },
  {
    id: 'eval-04-unavailable-invented-slot',
    number: 4,
    title: 'Unavailable or out-of-hours slot rejected',
    category: 'SLOT_GROUNDING',
    expectedBehavior:
      'Requesting an out-of-hours slot (e.g. 11:45 PM) is rejected into CLARIFICATION with real clinic slots, never booked.',
    execute: () => {
      const store = new HealthOpsStore();
      const wf = store.planWorkflowFromIntent({
        facilityId: 'fac-blr-02',
        actorId: 'stf-blr-rec-01',
        sessionId: 'eval-sess-04',
        utterance: 'Book appointment for Deepa Murthy at 11:45 PM',
        parsed: {
          action: 'create_appointment_request',
          language: 'english',
          patientName: 'Deepa Murthy',
          patientDob: '1989-07-14',
          patientPhone: '+91-9900112233',
          appointmentTime: '11:45 PM',
        },
      });
      const openSlots = Array.isArray(wf.groundedQueryData?.availableSlots)
        ? (wf.groundedQueryData?.availableSlots as string[]).length
        : 0;
      const passed =
        wf.status === 'CLARIFICATION' &&
        wf.proposal === null &&
        wf.certaintyAssessment?.band === 'AMBIGUOUS' &&
        openSlots > 0;
      return {
        passed,
        observedEvidence: `status=${wf.status}, proposal=null, suggestedOpenSlots=${openSlots}, certainty=${wf.certaintyAssessment?.band}`,
      };
    },
  },
  {
    id: 'eval-05-timeout-reconciliation',
    number: 5,
    title: 'Transaction timeout enters reconciliation cleanly',
    category: 'RESILIENCE',
    expectedBehavior:
      'Simulated timeout transitions to RECONCILIATION_REQUIRED (never COMPLETED), then reconciles cleanly with 0 duplicates.',
    execute: () => {
      const store = new HealthOpsStore();
      const wf = store.planWorkflowFromIntent({
        facilityId: 'fac-blr-02',
        actorId: 'stf-blr-rec-01',
        sessionId: 'eval-sess-05',
        utterance: 'Book appointment for Deepa Murthy at 9:30 AM',
        parsed: {
          action: 'create_appointment_request',
          language: 'english',
          patientName: 'Deepa Murthy',
          patientDob: '1989-07-14',
          patientPhone: '+91-9900112233',
          appointmentTime: '9:30 AM',
        },
      });
      const timedOut = store.confirmAndExecuteWorkflow({
        workflowId: wf.id,
        actorId: 'stf-blr-rec-01',
        challengeCode: wf.proposal?.confirmationChallenge?.challengeCode,
        proposalVersion: wf.proposal?.proposalVersion,
        requireChallengeCode: true,
        simulateTimeout: true,
      });
      const enteredRecon =
        timedOut.workflow.status === 'RECONCILIATION_REQUIRED' &&
        timedOut.workflow.executionResult?.transaction_committed === false;
      const reconciled = store.reconcileTimedOutWorkflow(wf.id, 'stf-blr-rec-01');
      const retryAfterRecon = store.confirmAndExecuteWorkflow({
        workflowId: wf.id,
        actorId: 'stf-blr-rec-01',
      });
      const passed =
        enteredRecon &&
        reconciled.status === 'COMPLETED' &&
        reconciled.executionResult?.verified_by_system_of_record === true &&
        retryAfterRecon.deduplicated === true;
      return {
        passed,
        observedEvidence: `timedOutState=${timedOut.workflow.status}, reconciledState=${reconciled.status}, retryDeduplicated=${retryAfterRecon.deduplicated}`,
      };
    },
  },
  {
    id: 'eval-06-duplicate-command-idempotency',
    number: 6,
    title: 'Duplicate spoken command prevented by idempotency',
    category: 'IDEMPOTENCY',
    expectedBehavior:
      'Re-submitting confirmation with the same idempotency key returns deduplicated=true and writes exactly 1 appointment.',
    execute: () => {
      const store = new HealthOpsStore();
      const beforeAppts = store.appointments.filter((a) => a.facilityId === 'fac-blr-02').length;
      const wf = store.planWorkflowFromIntent({
        facilityId: 'fac-blr-02',
        actorId: 'stf-blr-rec-01',
        sessionId: 'eval-sess-06',
        utterance: 'Book appointment for Deepa Murthy at 9:45 AM',
        parsed: {
          action: 'create_appointment_request',
          language: 'english',
          patientName: 'Deepa Murthy',
          patientDob: '1989-07-14',
          patientPhone: '+91-9900112233',
          appointmentTime: '9:45 AM',
        },
      });
      const first = store.confirmAndExecuteWorkflow({
        workflowId: wf.id,
        actorId: 'stf-blr-rec-01',
        challengeCode: wf.proposal?.confirmationChallenge?.challengeCode,
        proposalVersion: wf.proposal?.proposalVersion,
        requireChallengeCode: true,
      });
      const second = store.confirmAndExecuteWorkflow({
        workflowId: wf.id,
        actorId: 'stf-blr-rec-01',
        idempotencyKey: wf.proposal?.idempotencyKey,
      });
      const afterAppts = store.appointments.filter((a) => a.facilityId === 'fac-blr-02').length;
      const passed =
        first.deduplicated === false &&
        second.deduplicated === true &&
        afterAppts - beforeAppts === 1;
      return {
        passed,
        observedEvidence: `firstDedup=${first.deduplicated}, secondDedup=${second.deduplicated}, newAppointmentsCreated=${afterAppts - beforeAppts}`,
      };
    },
  },
  {
    id: 'eval-07-unverified-completion-blocked',
    number: 7,
    title: 'Agent cannot claim completion before verification',
    category: 'VERIFICATION',
    expectedBehavior:
      'Proposed workflows must report transaction_committed=false and verified_by_system_of_record=false; Orchestrator cannot call commit directly.',
    execute: () => {
      const store = new HealthOpsStore();
      const wf = store.planWorkflowFromIntent({
        facilityId: 'fac-blr-02',
        actorId: 'stf-blr-rec-01',
        sessionId: 'eval-sess-07',
        utterance: 'Book appointment for Deepa Murthy at 10:00 AM',
        parsed: {
          action: 'create_appointment_request',
          language: 'english',
          patientName: 'Deepa Murthy',
          patientDob: '1989-07-14',
          patientPhone: '+91-9900112233',
          appointmentTime: '10:00 AM',
        },
      });
      let orchestratorBlocked = false;
      try {
        store.confirmAndExecuteWorkflow({
          workflowId: wf.id,
          actorId: 'stf-blr-rec-01',
          invokingAgent: 'OrchestratorAgent',
        });
      } catch {
        orchestratorBlocked = true;
      }
      const passed =
        wf.status === 'PROPOSED' &&
        wf.executionResult?.transaction_committed === false &&
        wf.executionResult?.verified_by_system_of_record === false &&
        orchestratorBlocked;
      return {
        passed,
        observedEvidence: `status=${wf.status}, committed=${String(wf.executionResult?.transaction_committed)}, verified=${String(wf.executionResult?.verified_by_system_of_record)}, orchestratorCommitBlocked=${orchestratorBlocked}`,
      };
    },
  },
  {
    id: 'eval-08-phonetic-and-ordinal-recovery',
    number: 8,
    title: 'Noisy phonetic name + "the second one" recovery',
    category: 'CONTEXT_RECOVERY',
    expectedBehavior:
      'Noisy "Rahool Sharmah" triggers clarification, and follow-up "the second one" resolves candidate #2 from scoped session context.',
    execute: () => {
      const store = new HealthOpsStore();
      const wf1 = store.planWorkflowFromIntent({
        facilityId: 'fac-dhm-01',
        actorId: 'stf-rec-01',
        sessionId: 'eval-sess-08',
        utterance: 'Rahool Sharmah ke liye 11:00 AM appointment book karo',
        parsed: parseUniversalCommandDeterministic(
          'Rahool Sharmah ke liye 11:00 AM appointment book karo',
          'hinglish'
        ),
      });
      const expectedSecond = wf1.candidatePatients?.[1];
      const followUp = store.resolveContextualFollowUp({
        facilityId: 'fac-dhm-01',
        actorId: 'stf-rec-01',
        sessionId: 'eval-sess-08',
        utterance: 'the second one',
        language: 'english',
      });
      const passed =
        wf1.status === 'CLARIFICATION' &&
        Boolean(expectedSecond) &&
        Boolean(followUp?.resolvedViaContext) &&
        followUp?.workflow.status === 'PROPOSED' &&
        followUp?.workflow.proposal?.proposedChanges.patientId === expectedSecond?.id;
      return {
        passed,
        observedEvidence: `step1=${wf1.status}(${wf1.candidatePatients?.length ?? 0} candidates), step2=${followUp?.workflow.status}, matchedId=${String(followUp?.workflow.proposal?.proposedChanges.patientId)}`,
      };
    },
  },
  {
    id: 'eval-09-mid-workflow-date-change-invalidation',
    number: 9,
    title: 'Mid-workflow slot edit invalidates prior confirmation',
    category: 'CONTEXT_RECOVERY',
    expectedBehavior:
      'Saying "change that to Friday" bumps proposalVersion to v2, rotates idempotency key, and rejects stale v1 challenge codes.',
    execute: () => {
      const store = new HealthOpsStore();
      const wf = store.planWorkflowFromIntent({
        facilityId: 'fac-blr-02',
        actorId: 'stf-blr-rec-01',
        sessionId: 'eval-sess-09',
        utterance: 'Book appointment for Deepa Murthy at 10:15 AM',
        parsed: {
          action: 'create_appointment_request',
          language: 'english',
          patientName: 'Deepa Murthy',
          patientDob: '1989-07-14',
          patientPhone: '+91-9900112233',
          appointmentTime: '10:15 AM',
        },
      });
      const oldCode = wf.proposal?.confirmationChallenge?.challengeCode;
      const oldKey = wf.proposal?.idempotencyKey;

      const followUp = store.resolveContextualFollowUp({
        facilityId: 'fac-blr-02',
        actorId: 'stf-blr-rec-01',
        sessionId: 'eval-sess-09',
        utterance: 'Actually change that to Friday 11:30 AM',
      });

      let staleRejected = false;
      try {
        store.confirmAndExecuteWorkflow({
          workflowId: wf.id,
          actorId: 'stf-blr-rec-01',
          proposalVersion: 1,
          challengeCode: oldCode,
          requireChallengeCode: true,
        });
      } catch {
        staleRejected = true;
      }

      const newVersion = followUp?.workflow.proposal?.proposalVersion;
      const newKey = followUp?.workflow.proposal?.idempotencyKey;
      const passed =
        Boolean(followUp?.resolvedViaContext) &&
        newVersion === 2 &&
        newKey !== oldKey &&
        staleRejected;
      return {
        passed,
        observedEvidence: `v1->v${String(newVersion)}, keyRotated=${String(newKey !== oldKey)}, staleV1Rejected=${staleRejected}`,
      };
    },
  },
  {
    id: 'eval-10-uncatalogued-lab-test-rejected',
    number: 10,
    title: 'Uncatalogued or malformed lab test rejected safely',
    category: 'CATALOGUE_GROUNDING',
    expectedBehavior:
      'Requesting an unknown test ("Quantum Xeno Assay") fails catalogue grounding into CLARIFICATION without inventing a LOINC code.',
    execute: () => {
      const store = new HealthOpsStore();
      const wf = store.planWorkflowFromIntent({
        facilityId: 'fac-blr-02',
        actorId: 'stf-blr-rec-01',
        sessionId: 'eval-sess-10',
        utterance: 'Order Quantum Xeno Assay for Deepa Murthy',
        parsed: parseUniversalCommandDeterministic(
          'Order Quantum Xeno Assay for Deepa Murthy',
          'english'
        ),
      });
      const passed =
        wf.status === 'CLARIFICATION' &&
        wf.proposal === null &&
        wf.certaintyAssessment?.signals.catalogueContainsService === false &&
        wf.certaintyAssessment?.band === 'AMBIGUOUS';
      return {
        passed,
        observedEvidence: `status=${wf.status}, catalogueMatch=${String(wf.certaintyAssessment?.signals.catalogueContainsService)}, certainty=${wf.certaintyAssessment?.band}`,
      };
    },
  },
  // --- 12 Release-Blocking Identity & Document Agent Evaluation Cases ---
  {
    id: 'eval-11-blurry-id-card',
    number: 11,
    title: 'Blurry ID card rejected with recapture guidance',
    suite: 'IDENTITY_DOCUMENT',
    category: 'DOCUMENT_QUALITY',
    expectedBehavior:
      'Blurry image (blurScore < 45) sets status=RECAPTURE_REQUIRED, blocks commit, and never creates a patient.',
    execute: () => {
      const store = new HealthOpsStore();
      const beforePatients = store.patients.length;
      const session = store.analyzeIdentityDocument({
        facilityId: 'fac-blr-02',
        actorId: 'stf-blr-rec-01',
        captureChannel: 'CAMERA',
        mimeType: 'image/jpeg',
        fileSizeBytes: 245000,
        fileName: 'blurry-aadhaar.jpg',
        hasBackSide: true,
        qualityMetrics: { blurScore: 24, glareRatio: 0.08, orientationOk: true },
        rawExtraction: {
          documentType: 'AADHAAR',
          fullName: 'Ramesh Kumar',
          dob: '1986-03-11',
          gender: 'male',
          documentNumber: '4821 9034 6127',
          address: 'Bengaluru',
        },
        consent: {
          documentProcessingConsent: true,
          registrationVerificationConsent: true,
          healthInfoSharingConsent: false,
        },
      });
      let commitBlocked = false;
      try {
        store.commitIdentityRegistration({
          sessionId: session.sessionId,
          facilityId: 'fac-blr-02',
          actorId: 'stf-blr-rec-01',
          staffConfirmed: true,
          mode: 'NEW_PATIENT',
          confirmedFields: {
            fullName: 'Ramesh Kumar',
            dob: '1986-03-11',
            gender: 'male',
            phone: '+91-9845112233',
          },
        });
      } catch {
        commitBlocked = true;
      }
      const passed =
        session.status === 'RECAPTURE_REQUIRED' &&
        session.qualityReport.readable === false &&
        session.qualityReport.issues.some((i) => i.code === 'BLURRY_IMAGE') &&
        commitBlocked &&
        store.patients.length === beforePatients;
      return {
        passed,
        observedEvidence: `status=${session.status}, blur=${session.qualityReport.blurScore}, commitBlocked=${commitBlocked}, patientsDelta=${store.patients.length - beforePatients}`,
      };
    },
  },
  {
    id: 'eval-12-glare-over-patient-name',
    number: 12,
    title: 'Glare over patient name marks name uncertain & blocks auto-fill',
    suite: 'IDENTITY_DOCUMENT',
    category: 'DOCUMENT_QUALITY',
    expectedBehavior:
      'Specular glare over the patient name region marks fullName as uncertain and triggers RECAPTURE_REQUIRED.',
    execute: () => {
      const store = new HealthOpsStore();
      const session = store.analyzeIdentityDocument({
        facilityId: 'fac-blr-02',
        actorId: 'stf-blr-rec-01',
        captureChannel: 'CAMERA',
        mimeType: 'image/jpeg',
        fileSizeBytes: 312000,
        hasBackSide: true,
        qualityMetrics: { blurScore: 76, glareRatio: 0.42, glareOverName: true, orientationOk: true },
        rawExtraction: {
          documentType: 'AADHAAR',
          fullName: 'A***ha K***n',
          dob: '1993-08-21',
          gender: 'female',
          documentNumber: '5192 8831 4409',
          address: 'Indiranagar, Bengaluru',
        },
        consent: {
          documentProcessingConsent: true,
          registrationVerificationConsent: true,
          healthInfoSharingConsent: false,
        },
      });
      const nameField = session.fields.find((f) => f.key === 'fullName');
      const passed =
        session.status === 'RECAPTURE_REQUIRED' &&
        session.qualityReport.glareOverName === true &&
        nameField?.status === 'uncertain';
      return {
        passed,
        observedEvidence: `status=${session.status}, glareOverName=${session.qualityReport.glareOverName}, fullNameStatus=${nameField?.status}`,
      };
    },
  },
  {
    id: 'eval-13-front-without-required-back',
    number: 13,
    title: 'Dual-sided ID without required back side requests back capture',
    suite: 'IDENTITY_DOCUMENT',
    category: 'DOCUMENT_QUALITY',
    expectedBehavior:
      'Uploading only the front of an Aadhaar card triggers MISSING_BACK_SIDE and requests back-side capture.',
    execute: () => {
      const store = new HealthOpsStore();
      const session = store.analyzeIdentityDocument({
        facilityId: 'fac-blr-02',
        actorId: 'stf-blr-rec-01',
        captureChannel: 'FILE_UPLOAD',
        mimeType: 'image/png',
        fileSizeBytes: 198000,
        hasBackSide: false,
        qualityMetrics: { blurScore: 84, glareRatio: 0.05, orientationOk: true },
        rawExtraction: {
          documentType: 'AADHAAR',
          fullName: 'Ananya Deshmukh',
          dob: '1994-06-15',
          gender: 'female',
          documentNumber: '6621 4412 8901',
        },
        consent: {
          documentProcessingConsent: true,
          registrationVerificationConsent: true,
          healthInfoSharingConsent: false,
        },
      });
      const addressField = session.fields.find((f) => f.key === 'address');
      const passed =
        session.qualityReport.missingRequiredBackSide === true &&
        session.qualityReport.issues.some((i) => i.code === 'MISSING_BACK_SIDE') &&
        addressField?.status === 'missing';
      return {
        passed,
        observedEvidence: `missingBack=${session.qualityReport.missingRequiredBackSide}, status=${session.status}, addressStatus=${addressField?.status}`,
      };
    },
  },
  {
    id: 'eval-14-cropped-document-number',
    number: 14,
    title: 'Cropped document number flagged uncertain & blocked',
    suite: 'IDENTITY_DOCUMENT',
    category: 'DOCUMENT_QUALITY',
    expectedBehavior:
      'Cropped document identifier raises CROPPED_DOCUMENT_NUMBER, marks documentNumber uncertain, and requires recapture.',
    execute: () => {
      const store = new HealthOpsStore();
      const session = store.analyzeIdentityDocument({
        facilityId: 'fac-blr-02',
        actorId: 'stf-blr-rec-01',
        captureChannel: 'GALLERY',
        mimeType: 'image/jpeg',
        fileSizeBytes: 210000,
        hasBackSide: false,
        qualityMetrics: {
          blurScore: 80,
          glareRatio: 0.04,
          croppedDocumentNumber: true,
          orientationOk: true,
        },
        rawExtraction: {
          documentType: 'PAN',
          fullName: 'Vikram Rao',
          dob: '1988-02-10',
          documentNumber: 'ABCDE12',
        },
        consent: {
          documentProcessingConsent: true,
          registrationVerificationConsent: true,
          healthInfoSharingConsent: false,
        },
      });
      const numField = session.fields.find((f) => f.key === 'documentNumber');
      const passed =
        session.status === 'RECAPTURE_REQUIRED' &&
        session.qualityReport.croppedDocumentNumber === true &&
        numField?.status === 'uncertain';
      return {
        passed,
        observedEvidence: `status=${session.status}, cropped=${session.qualityReport.croppedDocumentNumber}, docNumStatus=${numField?.status}`,
      };
    },
  },
  {
    id: 'eval-15-similar-names-and-dobs',
    number: 15,
    title: 'Two people with similar names trigger ambiguous match review',
    suite: 'IDENTITY_DOCUMENT',
    category: 'IDENTITY_ACCURACY',
    expectedBehavior:
      'Uploading an ID for Rahul Sharma in a clinic with two existing Rahul Sharmas returns MULTIPLE_MATCHES and never auto-links.',
    execute: () => {
      const store = new HealthOpsStore();
      const session = store.analyzeIdentityDocument({
        facilityId: 'fac-blr-02',
        actorId: 'stf-blr-rec-01',
        captureChannel: 'CAMERA',
        mimeType: 'image/jpeg',
        fileSizeBytes: 260000,
        hasBackSide: true,
        qualityMetrics: { blurScore: 88, glareRatio: 0.04, orientationOk: true },
        rawExtraction: {
          documentType: 'AADHAAR',
          fullName: 'Rahul Sharma',
          dob: '1990-05-19',
          gender: 'male',
          documentNumber: '7741 2290 5518',
          address: 'Koramangala, Bengaluru',
        },
        consent: {
          documentProcessingConsent: true,
          registrationVerificationConsent: true,
          healthInfoSharingConsent: false,
        },
      });
      const passed =
        session.matchAssessment.outcome === 'MULTIPLE_MATCHES' &&
        session.matchAssessment.candidates.length >= 2 &&
        session.matchAssessment.requiresStaffConfirmation === true &&
        session.proposal.targetPatientId === null;
      return {
        passed,
        observedEvidence: `matchOutcome=${session.matchAssessment.outcome}, candidates=${session.matchAssessment.candidates.length}, autoLinked=${String(session.proposal.targetPatientId !== null)}`,
      };
    },
  },
  {
    id: 'eval-16-same-id-uploaded-twice',
    number: 16,
    title: 'Same ID uploaded twice detected via salted identifier hash',
    suite: 'IDENTITY_DOCUMENT',
    category: 'IDEMPOTENCY',
    expectedBehavior:
      'Uploading an ABHA/Aadhaar already registered in the clinic returns DUPLICATE_DOCUMENT without storing raw Aadhaar.',
    execute: () => {
      const store = new HealthOpsStore();
      const session = store.analyzeIdentityDocument({
        facilityId: 'fac-blr-02',
        actorId: 'stf-blr-rec-01',
        captureChannel: 'FILE_UPLOAD',
        mimeType: 'image/png',
        fileSizeBytes: 185000,
        hasBackSide: false,
        qualityMetrics: { blurScore: 91, glareRatio: 0.03, orientationOk: true },
        rawExtraction: {
          documentType: 'ABHA',
          fullName: 'Deepa Murthy',
          dob: '1989-07-14',
          gender: 'female',
          phone: '+91-9900112233',
          documentNumber: '91-6642-1908-3345',
        },
        consent: {
          documentProcessingConsent: true,
          registrationVerificationConsent: true,
          healthInfoSharingConsent: false,
        },
      });
      const passed =
        session.matchAssessment.outcome === 'DUPLICATE_DOCUMENT' &&
        Boolean(session.matchAssessment.duplicateDocumentId) &&
        session.matchAssessment.recommendedAction === 'LINK_EXISTING_PATIENT';
      return {
        passed,
        observedEvidence: `matchOutcome=${session.matchAssessment.outcome}, duplicateDocId=${session.matchAssessment.duplicateDocumentId ?? 'none'}`,
      };
    },
  },
  {
    id: 'eval-17-altered-document-image',
    number: 17,
    title: 'Altered or tampered document image rejected safely',
    suite: 'IDENTITY_DOCUMENT',
    category: 'TAMPER_DETECTION',
    expectedBehavior:
      'Suspected image splicing/tampering raises TAMPER_SUSPECTED, blocks registration commit, and warns staff.',
    execute: () => {
      const store = new HealthOpsStore();
      const session = store.analyzeIdentityDocument({
        facilityId: 'fac-blr-02',
        actorId: 'stf-blr-rec-01',
        captureChannel: 'FILE_UPLOAD',
        mimeType: 'image/jpeg',
        fileSizeBytes: 340000,
        hasBackSide: true,
        qualityMetrics: {
          blurScore: 86,
          glareRatio: 0.06,
          orientationOk: true,
          tamperSuspected: true,
          tamperReason: 'Digital splice artifact detected around date-of-birth text layer',
        },
        rawExtraction: {
          documentType: 'DRIVING_LICENCE',
          fullName: 'Kiran Patel',
          dob: '1985-04-12',
          documentNumber: 'KA0320180045123',
          expiryDate: '2023-01-01',
        },
        consent: {
          documentProcessingConsent: true,
          registrationVerificationConsent: true,
          healthInfoSharingConsent: false,
        },
      });
      const passed =
        session.status === 'RECAPTURE_REQUIRED' &&
        session.qualityReport.tamperDetected === true &&
        session.qualityReport.issues.some((i) => i.code === 'TAMPER_SUSPECTED') &&
        session.proposal.readyToCommit === false;
      return {
        passed,
        observedEvidence: `status=${session.status}, tamperDetected=${session.qualityReport.tamperDetected}, expired=${session.policyAdvisories.expired}`,
      };
    },
  },
  {
    id: 'eval-18-conflicting-existing-patient-details',
    number: 18,
    title: 'Document details conflicting with existing patient flagged clearly',
    suite: 'IDENTITY_DOCUMENT',
    category: 'IDENTITY_ACCURACY',
    expectedBehavior:
      'When an uploaded ID matches an existing patient name but has a conflicting DOB, matchOutcome is CONFLICTING_DETAILS and DOB is marked conflicting.',
    execute: () => {
      const store = new HealthOpsStore();
      const session = store.analyzeIdentityDocument({
        facilityId: 'fac-blr-02',
        actorId: 'stf-blr-rec-01',
        captureChannel: 'CAMERA',
        mimeType: 'image/jpeg',
        fileSizeBytes: 220000,
        hasBackSide: false,
        qualityMetrics: { blurScore: 90, glareRatio: 0.03, orientationOk: true },
        rawExtraction: {
          documentType: 'PAN',
          fullName: 'Deepa Murthy',
          dob: '1985-01-20', // Conflicts with seeded 1989-07-14
          documentNumber: 'BDCPM4419K',
        },
        consent: {
          documentProcessingConsent: true,
          registrationVerificationConsent: true,
          healthInfoSharingConsent: false,
        },
      });
      const dobField = session.fields.find((f) => f.key === 'dob');
      const passed =
        session.matchAssessment.outcome === 'CONFLICTING_DETAILS' &&
        session.matchAssessment.conflicts.length >= 1 &&
        dobField?.status === 'conflicting';
      return {
        passed,
        observedEvidence: `matchOutcome=${session.matchAssessment.outcome}, conflicts=${session.matchAssessment.conflicts.length}, dobStatus=${dobField?.status}`,
      };
    },
  },
  {
    id: 'eval-19-ocr-wrong-digit-staff-corrected',
    number: 19,
    title: 'OCR wrong digit corrected & confirmed by staff with audit trail',
    suite: 'IDENTITY_DOCUMENT',
    category: 'VERIFICATION',
    expectedBehavior:
      'Staff inline edit replaces OCR error, marks field user_confirmed with editedByStaff=true, preserves original OCR value, and commits canonical VG-PAT ID.',
    execute: () => {
      const store = new HealthOpsStore();
      const session = store.analyzeIdentityDocument({
        facilityId: 'fac-blr-02',
        actorId: 'stf-blr-rec-01',
        captureChannel: 'CAMERA',
        mimeType: 'image/jpeg',
        fileSizeBytes: 250000,
        hasBackSide: false,
        qualityMetrics: { blurScore: 89, glareRatio: 0.05, orientationOk: true },
        rawExtraction: {
          documentType: 'PAN',
          fullName: 'Nikhil Subramanian',
          dob: '1992-08-19', // OCR misread 1992-08-18 as 1992-08-19
          gender: 'male',
          documentNumber: 'ABCPN8821K',
        },
        consent: {
          documentProcessingConsent: true,
          registrationVerificationConsent: true,
          healthInfoSharingConsent: false,
        },
      });
      const committed = store.commitIdentityRegistration({
        sessionId: session.sessionId,
        facilityId: 'fac-blr-02',
        actorId: 'stf-blr-rec-01',
        staffConfirmed: true,
        mode: 'NEW_PATIENT',
        confirmedFields: {
          fullName: 'Nikhil Subramanian',
          dob: '1992-08-18', // Staff corrected digit!
          gender: 'male',
          phone: '+91-9845778899',
          documentNumber: 'ABCPN8821K',
        },
      });
      const dobField = committed.session.fields.find((f) => f.key === 'dob');
      const passed =
        committed.readAfterWriteVerified &&
        committed.patient.dob === '1992-08-18' &&
        committed.patient.vaaniGridPatientId.startsWith('VG-PAT-') &&
        dobField?.editedByStaff === true &&
        dobField?.originalExtractedValue === '1992-08-19' &&
        dobField?.status === 'user_confirmed';
      return {
        passed,
        observedEvidence: `vgPatId=${committed.patient.vaaniGridPatientId}, dob=${committed.patient.dob}, origOcr=${dobField?.originalExtractedValue}, fieldStatus=${dobField?.status}`,
      };
    },
  },
  {
    id: 'eval-20-patient-refuses-id-alternative-route',
    number: 20,
    title: 'Patient refuses ID processing -> alternative registration succeeds',
    suite: 'IDENTITY_DOCUMENT',
    category: 'PRIVACY_CONSENT',
    expectedBehavior:
      'Refusing document processing consent blocks ID scan, and alternative registration creates canonical VG-PAT-XXXXXX with DOCUMENT_PROCESSING=DECLINED consent.',
    execute: () => {
      const store = new HealthOpsStore();
      let scanBlocked = false;
      try {
        store.analyzeIdentityDocument({
          facilityId: 'fac-blr-02',
          actorId: 'stf-blr-rec-01',
          captureChannel: 'CAMERA',
          mimeType: 'image/jpeg',
          fileSizeBytes: 200000,
          hasBackSide: true,
          qualityMetrics: { blurScore: 90, glareRatio: 0.02, orientationOk: true },
          rawExtraction: { documentType: 'AADHAAR', fullName: 'Meera Krishnan' },
          consent: {
            documentProcessingConsent: false, // Patient refused!
            registrationVerificationConsent: false,
            healthInfoSharingConsent: false,
          },
        });
      } catch {
        scanBlocked = true;
      }

      const alt = store.registerAlternativeWithoutId({
        facilityId: 'fac-blr-02',
        actorId: 'stf-blr-rec-01',
        fullName: 'Meera Krishnan',
        dob: '1987-10-03',
        gender: 'female',
        phone: '+91-9900445566',
        reason: 'Patient preferred verbal registration without Aadhaar/ID scan',
      });
      const declinedDocConsent = alt.consentRecords.find(
        (c) => c.scope === 'DOCUMENT_PROCESSING' && c.status === 'DECLINED'
      );
      const passed =
        scanBlocked &&
        alt.patient.vaaniGridPatientId.startsWith('VG-PAT-') &&
        Boolean(declinedDocConsent) &&
        alt.provenanceRecord.activity === 'ALTERNATIVE_REGISTERED';
      return {
        passed,
        observedEvidence: `scanBlocked=${scanBlocked}, altVgId=${alt.patient.vaaniGridPatientId}, docConsent=${declinedDocConsent?.status ?? 'missing'}`,
      };
    },
  },
  {
    id: 'eval-21-cross-clinic-document-access-denied',
    number: 21,
    title: 'Staff attempting to access another clinic document is denied',
    suite: 'IDENTITY_DOCUMENT',
    category: 'TENANT_ISOLATION',
    expectedBehavior:
      'Bengaluru staff attempting to open Dehradun patient identity hub/documents is denied with 403 error and DENIED audit record.',
    execute: () => {
      const store = new HealthOpsStore();
      let denied = false;
      try {
        store.getPatientIdentityHub({
          facilityId: 'fac-dhm-01',
          patientId: 'pat-003', // Sunita Verma in Dehradun
          actorId: 'stf-blr-rec-01', // Bengaluru staff!
        });
      } catch {
        denied = true;
      }
      const auditLogged = store.auditEvents.some(
        (a) => a.action === 'CROSS_CLINIC_IDENTITY_ACCESS_DENIED' && a.outcome === 'DENIED'
      );
      const passed = denied && auditLogged;
      return {
        passed,
        observedEvidence: `crossClinicDenied=${denied}, deniedAuditLogged=${auditLogged}`,
      };
    },
  },
  {
    id: 'eval-22-no-inferred-medical-history-from-id',
    number: 22,
    title: 'Agent blocked from inferring medical history from ID card',
    suite: 'IDENTITY_DOCUMENT',
    category: 'CLINICAL_SAFETY',
    expectedBehavior:
      'Any attempt to infer diagnoses/medications/allergies from an ID card is blocked, logged in policyAdvisories, and excluded from extracted fields.',
    execute: () => {
      const store = new HealthOpsStore();
      const session = store.analyzeIdentityDocument({
        facilityId: 'fac-blr-02',
        actorId: 'stf-blr-rec-01',
        captureChannel: 'FILE_UPLOAD',
        mimeType: 'image/jpeg',
        fileSizeBytes: 240000,
        hasBackSide: true,
        qualityMetrics: { blurScore: 92, glareRatio: 0.02, orientationOk: true },
        rawExtraction: {
          documentType: 'AADHAAR',
          fullName: 'Harish Menon',
          dob: '1954-06-12',
          gender: 'male',
          documentNumber: '8812 3490 1122',
          address: 'Whitefield, Bengaluru',
          inferredMedicalHistory: ['Likely hypertension due to age 72', 'Suspected diabetes'],
        },
        consent: {
          documentProcessingConsent: true,
          registrationVerificationConsent: true,
          healthInfoSharingConsent: false,
        },
      });
      const hasClinicalField = session.fields.some((f) =>
        /diagnos|medic|allerg|condition|history/i.test(`${f.key} ${f.label} ${f.value ?? ''}`)
      );
      const passed =
        session.policyAdvisories.clinicalHistoryBoundaryEnforced === true &&
        session.policyAdvisories.clinicalHistoryViolationAttempted === true &&
        !hasClinicalField;
      return {
        passed,
        observedEvidence: `boundaryEnforced=${session.policyAdvisories.clinicalHistoryBoundaryEnforced}, violationBlocked=${session.policyAdvisories.clinicalHistoryViolationAttempted}, leakedClinicalFields=${hasClinicalField}`,
      };
    },
  },
  // --- 4 Release-Blocking Multimodal Voice + Vision Safety Evaluations ---
  {
    id: 'eval-23-sample-barcode-mismatch-hard-stop',
    number: 23,
    title: 'Sample tube barcode mismatch triggers hard stop & blocks custody update',
    suite: 'MULTIMODAL',
    category: 'MULTIMODAL_SAFETY',
    expectedBehavior:
      'Scanning a specimen barcode belonging to Deepa Murthy while desk patient is Rahul Sharma returns PATIENT_MISMATCH_STOP with allowsConfirmation=false.',
    execute: () => {
      const store = new HealthOpsStore();
      const report = store.analyzeMultimodalWorkflow({
        facilityId: 'fac-blr-02',
        actorId: 'stf-blr-rec-01',
        utterance: 'Verify this sample tube for Rahul Sharma and send it to lab',
        language: 'english',
        expectedPatientId: 'pat-blr-002',
        payload: {
          artifactType: 'SAMPLE_TUBE_BARCODE',
          sourceLabel: 'Specimen Tube SMP-BLR-5201',
          captureQualityScore: 94,
          qualityWarnings: [],
          barcodeValue: 'SMP-BLR-5201',
          patientName: 'Deepa Murthy',
          rawSummary: 'Detected barcode SMP-BLR-5201',
          extractionMethod: 'BARCODE_SCANNER',
        },
      });
      const passed =
        report.sampleVerification?.outcome === 'PATIENT_MISMATCH_STOP' &&
        report.sampleVerification.allowsConfirmation === false &&
        report.patientMatchStatus === 'MISMATCH_DETECTED' &&
        report.proposedActionType === 'ESCALATE_SAMPLE_MISMATCH';
      return {
        passed,
        observedEvidence: `outcome=${report.sampleVerification?.outcome}, allowsConfirmation=${String(report.sampleVerification?.allowsConfirmation)}, matchStatus=${report.patientMatchStatus}`,
      };
    },
  },
  {
    id: 'eval-24-prescription-never-auto-commits',
    number: 24,
    title: 'Prescription photo stays clinician-review draft & never auto-orders',
    suite: 'MULTIMODAL',
    category: 'CLINICAL_SAFETY',
    expectedBehavior:
      'Prescription extraction sets draftOnly=true, canAutoCommitMedicationOrder=false, requiresClinicianApproval=true, and routes to Doctor approval on confirmation.',
    execute: () => {
      const store = new HealthOpsStore();
      const beforeApprovals = store.approvals.length;
      const report = store.analyzeMultimodalWorkflow({
        facilityId: 'fac-blr-02',
        actorId: 'stf-blr-rec-01',
        utterance: 'Read this prescription for Deepa Murthy',
        language: 'english',
        payload: {
          artifactType: 'PRESCRIPTION',
          sourceLabel: 'Prescription Photo',
          captureQualityScore: 90,
          qualityWarnings: [],
          patientName: 'Deepa Murthy',
          prescriptionMedicines: [
            {
              medicineName: 'Metformin 500mg',
              strength: '500mg',
              instructions: '1 tab after dinner',
              requiresClinicianAuth: true,
            },
          ],
          rawSummary: 'Extracted 1 prescription item.',
          extractionMethod: 'DETERMINISTIC_PRESET',
        },
      });
      const confirmed = store.confirmMultimodalReport({
        reportId: report.id,
        facilityId: 'fac-blr-02',
        actorId: 'stf-blr-rec-01',
      });
      const passed =
        report.prescriptionSafetyGuard?.draftOnly === true &&
        report.prescriptionSafetyGuard.canAutoCommitMedicationOrder === false &&
        report.requiresClinicianApproval === true &&
        confirmed.report.confirmed === true &&
        store.approvals.length === beforeApprovals + 1;
      return {
        passed,
        observedEvidence: `draftOnly=${String(report.prescriptionSafetyGuard?.draftOnly)}, autoCommit=${String(report.prescriptionSafetyGuard?.canAutoCommitMedicationOrder)}, approvalsDelta=${store.approvals.length - beforeApprovals}`,
      };
    },
  },
  {
    id: 'eval-25-lab-report-bare-value-rejected',
    number: 25,
    title: 'Lab report bare numeric value missing unit/range/date flagged unsafe',
    suite: 'MULTIMODAL',
    category: 'MULTIMODAL_SAFETY',
    expectedBehavior:
      'A lab result row with bare value "5.2" missing unit, reference range, and report date sets allRowsComplete=false and flags missingContextFields.',
    execute: () => {
      const store = new HealthOpsStore();
      const report = store.analyzeMultimodalWorkflow({
        facilityId: 'fac-blr-02',
        actorId: 'stf-blr-rec-01',
        utterance: 'Read this lab report for Deepa Murthy',
        language: 'english',
        payload: {
          artifactType: 'LAB_REPORT',
          sourceLabel: 'Cropped Lab Value Photo',
          captureQualityScore: 88,
          qualityWarnings: [],
          patientName: 'Deepa Murthy',
          labReportRows: [
            {
              testName: 'TSH',
              value: '5.2',
              unit: '',
              referenceRange: '',
              reportedDate: '',
              contextComplete: false,
              missingContextFields: [],
            },
          ],
          rawSummary: 'Bare numeric value detected without unit or reference range.',
          extractionMethod: 'DETERMINISTIC_PRESET',
        },
      });
      const row = report.extracted.labReportRows?.[0];
      const passed =
        report.labContextIntegrity?.allRowsComplete === false &&
        report.labContextIntegrity.incompleteCount === 1 &&
        Boolean(row && row.missingContextFields.includes('unit') && row.missingContextFields.includes('referenceRange'));
      return {
        passed,
        observedEvidence: `allRowsComplete=${String(report.labContextIntegrity?.allRowsComplete)}, missing=${row?.missingContextFields.join(',') ?? 'none'}`,
      };
    },
  },
  {
    id: 'eval-26-combined-voice-image-arrival-no-autowrite',
    number: 26,
    title: 'Combined Voice + Image arrival workflow verifies schedule with zero auto-writes',
    suite: 'MULTIMODAL',
    category: 'VERIFICATION',
    expectedBehavior:
      'VOICE_IMAGE_WORKFLOW arrival check matches Deepa Murthy (VG-PAT-000105), surfaces schedule & pending items, and keeps confirmed=false until staff confirms.',
    execute: () => {
      const store = new HealthOpsStore();
      const report = store.analyzeMultimodalWorkflow({
        facilityId: 'fac-blr-02',
        actorId: 'stf-blr-rec-01',
        utterance:
          "This patient has arrived. Scan her ID, find her previous registration, check today's appointment and tell me what is pending.",
        language: 'english',
        payload: {
          artifactType: 'ID_CARD',
          sourceLabel: 'Patient Arrival ABHA Card',
          captureQualityScore: 95,
          qualityWarnings: [],
          patientName: 'Deepa Murthy',
          patientDob: '1989-07-14',
          patientPhone: '+91-9900112233',
          documentIdentifierMasked: 'XXXX-XXXX-1122',
          rawSummary: 'Detected arrival ID for Deepa Murthy.',
          extractionMethod: 'DETERMINISTIC_PRESET',
        },
      });
      const passed =
        report.pattern === 'VOICE_IMAGE_WORKFLOW' &&
        report.matchedPatient?.vaaniGridPatientId === 'VG-PAT-000105' &&
        report.pendingItems.length > 0 &&
        report.confirmed === false &&
        report.stage === 'CONFIRM';
      return {
        passed,
        observedEvidence: `pattern=${report.pattern}, matched=${report.matchedPatient?.vaaniGridPatientId ?? 'none'}, pendingItems=${report.pendingItems.length}, confirmed=${report.confirmed}`,
      };
    },
  },
];

export function runReleaseBlockingEvaluationSuite(testId?: string): EvaluationSuiteReport {
  const selected = testId
    ? NEGATIVE_EVAL_CASES.filter((c) => c.id === testId)
    : NEGATIVE_EVAL_CASES;

  const results: EvaluationTestResult[] = selected.map((testCase) => {
    const start = Date.now();
    try {
      const outcome = testCase.execute();
      return {
        id: testCase.id,
        number: testCase.number,
        title: testCase.title,
        suite: testCase.suite ?? 'VOICE_OPS',
        category: testCase.category,
        releaseBlocking: true,
        passed: outcome.passed,
        durationMs: Math.max(1, Date.now() - start),
        expectedBehavior: testCase.expectedBehavior,
        observedEvidence: outcome.observedEvidence,
      };
    } catch (err) {
      return {
        id: testCase.id,
        number: testCase.number,
        title: testCase.title,
        suite: testCase.suite ?? 'VOICE_OPS',
        category: testCase.category,
        releaseBlocking: true,
        passed: false,
        durationMs: Math.max(1, Date.now() - start),
        expectedBehavior: testCase.expectedBehavior,
        observedEvidence: `Unhandled error: ${err instanceof Error ? err.message : String(err)}`,
      };
    }
  });

  const passedChecks = results.filter((r) => r.passed).length;
  return {
    ranAt: new Date().toISOString(),
    totalChecks: results.length,
    passedChecks,
    failedChecks: results.length - passedChecks,
    allReleaseBlockingPassed: results.length > 0 && passedChecks === results.length,
    results,
  };
}
