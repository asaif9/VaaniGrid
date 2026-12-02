import 'dotenv/config';
import express from 'express';
import http from 'node:http';
import path from 'path';
import { AGENT_CAPABILITY_REGISTRY } from './src/domain/agentCapabilityRegistry.ts';
import { runReleaseBlockingEvaluationSuite } from './src/domain/agentEvaluationSuite.ts';
import { healthOpsStore } from './src/domain/healthOpsStore.ts';
import { searchPatientsInFacility } from './src/domain/patientMatcher.ts';
import {
  buildHarborTaskPackage,
  buildHealthOpsRepositoryManifest,
  forgeStore,
} from './src/domain/forgeEngine.ts';
import {
  SAMPLE_IDENTITY_CARDS,
  type CaptureChannel,
  type ImageQualityMetrics,
} from './src/domain/identityDocumentEngine.ts';
import {
  getMultimodalPresetsForFacility,
  type ExtractedVisualPayload,
} from './src/domain/multimodalIntelligenceEngine.ts';
import { ModelSecurityGateway } from './src/domain/securityGateway.ts';
import type { ClinicOperationalProfile } from './src/domain/clinicConfig.ts';
import type { AnalyticsViewId, SupportedLanguage } from './src/domain/types.ts';
import {
  extractIdentityDocumentWithGemini,
  extractMultimodalClinicalEvidenceWithGemini,
  generateHarborTaskFromRequirement,
  parseMultilingualHealthcareUtterance,
  synthesizeSpokenReadback,
  transcribeAudioClip,
} from './src/server/geminiService.ts';
import { attachLiveVoiceGateway } from './src/server/liveVoiceGateway.ts';

const ALLOWED_ANALYTICS_VIEWS: AnalyticsViewId[] = [
  'department_turnaround',
  'approval_sla_metrics',
  'inventory_risk_exposure',
  'security_gateway_summary',
];

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  app.use(express.json({ limit: '20mb' }));

  // 1. Operational state snapshot (strictly facility-scoped)
  app.get('/api/state', (req, res) => {
    const facilityId =
      typeof req.query.facilityId === 'string' ? req.query.facilityId : 'fac-blr-02';
    res.json(healthOpsStore.getFacilitySnapshot(facilityId));
  });

  // 1b. Clinic Configuration Engine update endpoint (RBAC-protected)
  app.put('/api/clinic-config/:facilityId', (req, res) => {
    try {
      const { actorId, patch } = req.body as {
        actorId: string;
        patch: Partial<ClinicOperationalProfile>;
      };
      const clinicProfile = healthOpsStore.updateClinicProfile({
        facilityId: req.params.facilityId,
        actorId,
        patch,
      });
      res.json({
        clinicProfile,
        state: healthOpsStore.getFacilitySnapshot(req.params.facilityId),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Clinic configuration update failed.';
      res.status(msg.includes('HOSPITAL_ADMIN') || msg.includes('Cross-facility') ? 403 : 400).json({
        error: msg,
      });
    }
  });

  // 1c. Fast facility-scoped patient search with measured server latency (target P95 < 300ms)
  app.get('/api/patients/search', (req, res) => {
    const started = performance.now();
    const facilityId =
      typeof req.query.facilityId === 'string' ? req.query.facilityId : 'fac-blr-02';
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const snap = healthOpsStore.getFacilitySnapshot(facilityId);
    const result = searchPatientsInFacility(snap.patients, facilityId, q);
    res.json({
      ...result,
      latencyMs: Math.max(1, Math.round(performance.now() - started)),
    });
  });

  // 2. Voice & Multilingual 6-Agent Orchestration with explicit Model Armor Gateway
  app.post('/api/voice/orchestrate', async (req, res) => {
    try {
      const { facilityId, actorId, sessionId, utterance, language = 'hinglish', resolvedFields } =
        req.body as {
          facilityId: string;
          actorId: string;
          sessionId?: string;
          utterance: string;
          language?: SupportedLanguage;
          resolvedFields?: {
            patientName?: string;
            patientDob?: string;
            patientPhone?: string;
            patientGender?: 'male' | 'female' | 'other';
            appointmentTime?: string;
            labTests?: string[];
            action?: 'compound_intake_workflow' | 'register_patient' | 'create_appointment_request';
          };
        };

      if (!facilityId || !actorId || !utterance?.trim()) {
        res.status(400).json({ error: 'facilityId, actorId, and utterance are required.' });
        return;
      }

      const actor = healthOpsStore.getStaffById(actorId);
      if (!actor) {
        res.status(404).json({ error: 'Selected staff profile was not found.' });
        return;
      }

      const snapshot = healthOpsStore.getFacilitySnapshot(facilityId);

      // Step A: Explicit Model Armor input screening BEFORE calling Gemini
      const preScreen = ModelSecurityGateway.screenInput(utterance);
      if (preScreen.decision === 'BLOCK') {
        const workflow = healthOpsStore.planWorkflowFromIntent({
          facilityId,
          actorId,
          sessionId: sessionId ?? `sess-${Date.now()}`,
          utterance,
          parsed: {
            action: 'compound_intake_workflow',
            language,
          },
        });
        res.json({
          workflow,
          modelArmorBlocked: true,
          state: healthOpsStore.getFacilitySnapshot(facilityId),
        });
        return;
      }

      // If this is a structured disambiguation follow-up (e.g., picking one of the two Rahul Sharmas)
      if (resolvedFields) {
        const workflow = healthOpsStore.planWorkflowFromIntent({
          facilityId,
          actorId,
          sessionId: sessionId ?? `sess-${Date.now()}`,
          utterance,
          parsed: {
            action: resolvedFields.action ?? 'compound_intake_workflow',
            language,
            patientName: resolvedFields.patientName,
            patientDob: resolvedFields.patientDob,
            patientPhone: resolvedFields.patientPhone,
            patientGender: resolvedFields.patientGender,
            appointmentTime: resolvedFields.appointmentTime,
            labTests: resolvedFields.labTests,
          },
        });
        res.json({
          workflow,
          sessionContext: healthOpsStore.getSessionContext(facilityId, actorId),
          state: healthOpsStore.getFacilitySnapshot(facilityId),
        });
        return;
      }

      // Step A2: Natural Command Recovery against clinic+user scoped Session Context ("the second one", "change that to Friday")
      const contextual = healthOpsStore.resolveContextualFollowUp({
        facilityId,
        actorId,
        sessionId: sessionId ?? `sess-${Date.now()}`,
        utterance,
        language,
      });
      if (contextual) {
        res.json({
          workflow: contextual.workflow,
          resolvedViaContext: true,
          resolutionNote: contextual.resolutionNote,
          sessionContext: healthOpsStore.getSessionContext(facilityId, actorId),
          state: healthOpsStore.getFacilitySnapshot(facilityId),
        });
        return;
      }

      const activeCtx = healthOpsStore.getSessionContext(facilityId, actorId);
      const sessionContextSummary = activeCtx
        ? `Active patient: ${activeCtx.currentPatientRef?.fullName ?? 'none'}, candidates awaiting choice: ${activeCtx.candidatePatients.length}, active workflow: ${activeCtx.activeWorkflowId ?? 'none'}`
        : undefined;

      // Step B: Server-side Gemini multilingual intent & entity extraction (with Model Armor output screening)
      const parsed = await parseMultilingualHealthcareUtterance({
        utterance,
        languageHint: language,
        actorRole: actor.role,
        facilityName: snapshot.facility.name,
        availableInventoryNames: snapshot.inventory.map((i) => `${i.name} (${i.itemCode})`),
        clinicalCatalogueTerms: snapshot.clinicalCatalogue.map(
          (c) => `${c.canonicalName} [${c.standardCode}]`
        ),
        sessionContextSummary,
      });

      const workflow = healthOpsStore.planWorkflowFromIntent({
        facilityId,
        actorId,
        sessionId: sessionId ?? `sess-${Date.now()}`,
        utterance,
        parsed,
      });

      res.json({
        workflow,
        parsedIntent: parsed,
        sessionContext: healthOpsStore.getSessionContext(facilityId, actorId),
        state: healthOpsStore.getFacilitySnapshot(facilityId),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to orchestrate voice request.';
      const status = message.includes('API_KEY') || message.includes('403') ? 403 : 502;
      res.status(status).json({ error: message });
    }
  });

  // 2b. Scoped Session Context management (clinic + user isolated, 30-min TTL)
  app.get('/api/voice/session-context', (req, res) => {
    const facilityId =
      typeof req.query.facilityId === 'string' ? req.query.facilityId : 'fac-blr-02';
    const actorId = typeof req.query.actorId === 'string' ? req.query.actorId : '';
    res.json({
      sessionContext: actorId ? healthOpsStore.getSessionContext(facilityId, actorId) : null,
    });
  });

  app.delete('/api/voice/session-context', (req, res) => {
    const facilityId =
      typeof req.query.facilityId === 'string' ? req.query.facilityId : 'fac-blr-02';
    const actorId = typeof req.query.actorId === 'string' ? req.query.actorId : '';
    if (actorId) {
      healthOpsStore.clearSessionContext(facilityId, actorId);
    }
    res.json({ cleared: true, sessionContext: null });
  });

  // 2c. Agent Capability Registry, Live Measured Agent Health & Release-Blocking Negative Evaluation Suite
  app.get('/api/agents/health', (req, res) => {
    const facilityId =
      typeof req.query.facilityId === 'string' ? req.query.facilityId : 'fac-blr-02';
    res.json({
      facilityId,
      capabilities: AGENT_CAPABILITY_REGISTRY,
      summary: healthOpsStore.getAgentHealthSummary(facilityId),
    });
  });

  app.post('/api/agents/evaluate', (req, res) => {
    const { testId } = (req.body ?? {}) as { testId?: string };
    const report = runReleaseBlockingEvaluationSuite(testId);
    res.json(report);
  });

  // 3. Real Microphone Audio Transcription via Gemini 3.5 Transcribe
  app.post('/api/voice/transcribe', async (req, res) => {
    try {
      const { base64Audio, mimeType, language = 'hinglish' } = req.body as {
        base64Audio: string;
        mimeType: string;
        language?: SupportedLanguage;
      };
      if (!base64Audio) {
        res.status(400).json({ error: 'base64Audio is required.' });
        return;
      }
      const transcript = await transcribeAudioClip({
        base64Audio,
        mimeType,
        languageHint: language,
      });
      res.json({ transcript });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Audio transcription failed.';
      res.status(502).json({ error: message });
    }
  });

  // 4. Real Spoken Read-Back via Gemini 3.8 TTS
  app.post('/api/voice/tts', async (req, res) => {
    try {
      const {
        text,
        language = 'hinglish',
        style,
        voiceName,
        expressive = false,
      } = req.body as {
        text: string;
        language?: SupportedLanguage;
        style?: string;
        voiceName?: string;
        expressive?: boolean;
      };
      if (!text?.trim()) {
        res.status(400).json({ error: 'text is required for speech synthesis.' });
        return;
      }
      const audioBase64 = await synthesizeSpokenReadback({
        text,
        language,
        style,
        voiceName,
        expressive: Boolean(expressive),
      });
      res.json({ audioBase64, mimeType: 'audio/wav' });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Speech synthesis failed.';
      res.status(502).json({ error: message });
    }
  });

  // 5. Speech Interruption & Proposal Correction (bumps proposalVersion & invalidates confirmation)
  app.post('/api/workflows/:id/interrupt', (req, res) => {
    try {
      const { actorId, facilityId, correctionUtterance, updates } = req.body as {
        actorId: string;
        facilityId: string;
        correctionUtterance: string;
        updates: Record<string, unknown>;
      };
      const workflow = healthOpsStore.interruptWorkflowProposal({
        workflowId: req.params.id,
        actorId,
        correctionUtterance,
        updates,
      });
      res.json({ workflow, state: healthOpsStore.getFacilitySnapshot(facilityId) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Interruption update failed.' });
    }
  });

  // 6. Explicit Staff Confirmation -> Version-Bound Challenge + Idempotent Transaction Execution + Outbox
  app.post('/api/workflows/:id/confirm', (req, res) => {
    try {
      const {
        actorId,
        facilityId,
        idempotencyKey,
        challengeCode,
        proposalVersion,
        requireChallengeCode,
        simulateTimeout,
      } = req.body as {
        actorId: string;
        facilityId: string;
        idempotencyKey?: string;
        challengeCode?: string;
        proposalVersion?: number;
        requireChallengeCode?: boolean;
        simulateTimeout?: boolean;
      };
      const result = healthOpsStore.confirmAndExecuteWorkflow({
        workflowId: req.params.id,
        actorId,
        idempotencyKey,
        challengeCode,
        proposalVersion,
        requireChallengeCode: requireChallengeCode ?? true,
        simulateTimeout: Boolean(simulateTimeout),
      });
      res.json({
        ...result,
        sessionContext: healthOpsStore.getSessionContext(facilityId, actorId),
        state: healthOpsStore.getFacilitySnapshot(facilityId),
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Transaction confirmation failed.' });
    }
  });

  app.post('/api/workflows/:id/reconcile', (req, res) => {
    try {
      const { actorId, facilityId } = req.body as { actorId: string; facilityId: string };
      const workflow = healthOpsStore.reconcileTimedOutWorkflow(req.params.id, actorId);
      res.json({ workflow, state: healthOpsStore.getFacilitySnapshot(facilityId) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Workflow reconciliation failed.' });
    }
  });

  // 7. Cancel Workflow or Execute Saga Compensation
  app.post('/api/workflows/:id/cancel', (req, res) => {
    try {
      const { actorId, facilityId } = req.body as { actorId: string; facilityId: string };
      const workflow = healthOpsStore.cancelWorkflow(req.params.id, actorId);
      res.json({ workflow, state: healthOpsStore.getFacilitySnapshot(facilityId) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to cancel workflow.' });
    }
  });

  app.post('/api/workflows/:id/compensate', (req, res) => {
    try {
      const { actorId, facilityId, reason } = req.body as {
        actorId: string;
        facilityId: string;
        reason?: string;
      };
      const compensations = healthOpsStore.compensateWorkflowSaga(
        req.params.id,
        actorId,
        reason?.trim() || 'Manual saga compensation initiated'
      );
      res.json({ compensations, state: healthOpsStore.getFacilitySnapshot(facilityId) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Saga compensation failed.' });
    }
  });

  // 8. Human-in-the-loop Approval Decision & Timeout/Escalation Checks
  app.post('/api/approvals/:id/decide', (req, res) => {
    try {
      const { approverId, facilityId, decision, reason } = req.body as {
        approverId: string;
        facilityId: string;
        decision: 'APPROVED' | 'REJECTED';
        reason: string;
      };
      const result = healthOpsStore.decideApproval({
        approvalId: req.params.id,
        approverId,
        decision,
        reason,
      });
      res.json({
        ...result,
        state: healthOpsStore.getFacilitySnapshot(facilityId),
      });
    } catch (err) {
      res.status(403).json({ error: err instanceof Error ? err.message : 'Approval decision denied.' });
    }
  });

  app.post('/api/approvals/check-deadlines', (req, res) => {
    try {
      const { facilityId, actorId, simulateTimeoutApprovalId } = req.body as {
        facilityId: string;
        actorId: string;
        simulateTimeoutApprovalId?: string;
      };
      const summary = healthOpsStore.evaluateApprovalDeadlines(facilityId, actorId, {
        simulateTimeoutApprovalId,
      });
      res.json({ summary, state: healthOpsStore.getFacilitySnapshot(facilityId) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Deadline check failed.' });
    }
  });

  // 9. Resilience & Security Demonstration Endpoints (Outbox, Pub/Sub Outage, Reconciliation, IAM)
  app.post('/api/resilience/pubsub-outage', (req, res) => {
    try {
      const { facilityId, actorId, simulated } = req.body as {
        facilityId: string;
        actorId: string;
        simulated: boolean;
      };
      const result = healthOpsStore.setPubSubOutage(facilityId, Boolean(simulated), actorId);
      res.json({ ...result, state: healthOpsStore.getFacilitySnapshot(facilityId) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to toggle Pub/Sub outage.' });
    }
  });

  app.post('/api/resilience/outbox/publish', (req, res) => {
    try {
      const { facilityId, actorId } = req.body as { facilityId: string; actorId: string };
      const result = healthOpsStore.publishPendingOutbox(facilityId, actorId);
      res.json({ ...result, state: healthOpsStore.getFacilitySnapshot(facilityId) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Outbox publish failed.' });
    }
  });

  app.post('/api/resilience/reconcile', (req, res) => {
    try {
      const { facilityId, actorId } = req.body as { facilityId: string; actorId: string };
      const run = healthOpsStore.runFhirReconciliation(facilityId, actorId);
      res.json({ run, state: healthOpsStore.getFacilitySnapshot(facilityId) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Reconciliation failed.' });
    }
  });

  app.post('/api/security/test-iam-boundary', (req, res) => {
    try {
      const { facilityId, actorId } = req.body as { facilityId: string; actorId: string };
      const result = healthOpsStore.testOrchestratorDirectWriteBlocked(facilityId, actorId);
      res.json({ ...result, state: healthOpsStore.getFacilitySnapshot(facilityId) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'IAM boundary test failed.' });
    }
  });

  // 10. Proactive Intelligence: Shift Handover & Controlled De-Identified Analytics
  app.post('/api/intelligence/handover', (req, res) => {
    try {
      const { facilityId, actorId } = req.body as { facilityId: string; actorId: string };
      const handover = healthOpsStore.createShiftHandover(facilityId, actorId);
      res.json({ handover, state: healthOpsStore.getFacilitySnapshot(facilityId) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to generate shift handover.' });
    }
  });

  app.get('/api/intelligence/analytics', (req, res) => {
    const facilityId =
      typeof req.query.facilityId === 'string' ? req.query.facilityId : 'fac-dhm-01';
    const rawView = typeof req.query.viewId === 'string' ? req.query.viewId : 'department_turnaround';
    if (!ALLOWED_ANALYTICS_VIEWS.includes(rawView as AnalyticsViewId)) {
      res.status(400).json({ error: 'Only approved parameterized de-identified views are permitted.' });
      return;
    }
    const result = healthOpsStore.queryDeidentifiedAnalytics(facilityId, rawView as AnalyticsViewId);
    res.json(result);
  });

  // 11. Deterministic Direct Operational Endpoints (Patients, Appointments, Specimens, Inventory)
  app.post('/api/patients', (req, res) => {
    try {
      const { facilityId, actorId, fullName, dob, gender, phone } = req.body;
      const actor = healthOpsStore.getStaffById(actorId);
      if (!actor) {
        res.status(404).json({ error: 'Staff actor not found.' });
        return;
      }
      if (!fullName?.trim() || !dob?.trim() || !phone?.trim()) {
        res.status(400).json({ error: 'Full name, date of birth, and phone number are mandatory.' });
        return;
      }
      const patient = healthOpsStore.createPatientRecord({
        facilityId,
        fullName,
        dob,
        gender: gender || 'other',
        phone,
        actor,
      });
      res.json({ patient, state: healthOpsStore.getFacilitySnapshot(facilityId) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Registration failed.' });
    }
  });

  app.post('/api/appointments', (req, res) => {
    try {
      const { facilityId, actorId, patientRefId, doctorId, slotLabel, notes } = req.body;
      const actor = healthOpsStore.getStaffById(actorId);
      if (!actor) {
        res.status(404).json({ error: 'Staff actor not found.' });
        return;
      }
      if (!patientRefId || !slotLabel) {
        res.status(400).json({ error: 'Patient and appointment time slot are required.' });
        return;
      }
      const appointment = healthOpsStore.createAppointmentRecord({
        facilityId,
        patientRefId,
        doctorId,
        slotLabel,
        notes,
        actor,
      });
      res.json({ appointment, state: healthOpsStore.getFacilitySnapshot(facilityId) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Appointment booking failed.' });
    }
  });

  app.post('/api/specimens/:id/status', (req, res) => {
    try {
      const { facilityId, actorId, nextStatus } = req.body;
      const actor = healthOpsStore.getStaffById(actorId);
      if (!actor) {
        res.status(404).json({ error: 'Staff actor not found.' });
        return;
      }
      const task = healthOpsStore.updateSpecimenStatus({
        facilityId,
        specimenTaskId: req.params.id,
        nextStatus,
        actor,
      });
      res.json({ task, state: healthOpsStore.getFacilitySnapshot(facilityId) });
    } catch (err) {
      res.status(403).json({ error: err instanceof Error ? err.message : 'Specimen update denied.' });
    }
  });

  app.post('/api/inventory/movement', (req, res) => {
    try {
      const { facilityId, actorId, inventoryItemId, quantityDelta, reason } = req.body;
      const actor = healthOpsStore.getStaffById(actorId);
      if (!actor) {
        res.status(404).json({ error: 'Staff actor not found.' });
        return;
      }
      if (!inventoryItemId || !Number.isFinite(Number(quantityDelta)) || Number(quantityDelta) === 0) {
        res.status(400).json({ error: 'Inventory item and non-zero quantity delta are required.' });
        return;
      }
      const movement = healthOpsStore.applyStockMovement({
        facilityId,
        inventoryItemId,
        quantityDelta: Number(quantityDelta),
        reason: reason?.trim() || 'Operational stock update',
        actor,
      });
      res.json({ movement, state: healthOpsStore.getFacilitySnapshot(facilityId) });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Inventory update failed.';
      if (message.startsWith('Approval required')) {
        res.status(202).json({
          approvalNotice: message,
          state: healthOpsStore.getFacilitySnapshot(req.body.facilityId),
        });
        return;
      }
      res.status(403).json({ error: message });
    }
  });

  // 11b. VaaniGrid Identity & Document Agent Endpoints (Camera/Upload/PDF -> Extract -> Confirm -> Canonical VG-PAT Hub)
  app.post('/api/identity/analyze', async (req, res) => {
    try {
      const {
        facilityId,
        actorId,
        captureChannel = 'FILE_UPLOAD',
        sampleCardId,
        frontImageBase64,
        frontMimeType,
        frontPreviewDataUrl,
        backImageBase64,
        backMimeType,
        backPreviewDataUrl,
        fileName,
        fileSizeBytes,
        qualityMetrics,
        consent,
      } = req.body as {
        facilityId: string;
        actorId: string;
        captureChannel?: CaptureChannel;
        sampleCardId?: string;
        frontImageBase64?: string;
        frontMimeType?: string;
        frontPreviewDataUrl?: string;
        backImageBase64?: string;
        backMimeType?: string;
        backPreviewDataUrl?: string;
        fileName?: string;
        fileSizeBytes?: number;
        qualityMetrics?: ImageQualityMetrics;
        consent: {
          documentProcessingConsent: boolean;
          registrationVerificationConsent: boolean;
          healthInfoSharingConsent: boolean;
        };
      };

      if (!facilityId || !actorId) {
        res.status(400).json({ error: 'facilityId and actorId are required.' });
        return;
      }

      if (sampleCardId) {
        const sample = SAMPLE_IDENTITY_CARDS.find((c) => c.id === sampleCardId);
        if (!sample) {
          res.status(404).json({ error: `Sample ID fixture "${sampleCardId}" not found.` });
          return;
        }
        const session = healthOpsStore.analyzeIdentityDocument({
          facilityId,
          actorId,
          captureChannel: 'SAMPLE_CARD',
          mimeType: 'image/svg+xml',
          fileSizeBytes: 18500,
          fileName: `${sample.id}.svg`,
          hasBackSide: sample.hasBackSide,
          qualityMetrics: sample.qualityMetrics,
          rawExtraction: sample.rawExtraction,
          consent: consent ?? {
            documentProcessingConsent: false,
            registrationVerificationConsent: false,
            healthInfoSharingConsent: false,
          },
          frontPreviewDataUrl: sample.frontPreviewDataUrl,
          backPreviewDataUrl: sample.backPreviewDataUrl,
        });
        res.json({
          session,
          rawDocumentNumberHint:
            sample.documentType === 'AADHAAR' ? undefined : sample.rawExtraction.documentNumber,
          state: healthOpsStore.getFacilitySnapshot(facilityId),
        });
        return;
      }

      if (!frontImageBase64 || !frontMimeType) {
        res.status(400).json({ error: 'Please capture or upload a front ID image/PDF, or pick a test fixture.' });
        return;
      }

      const estimatedBytes =
        fileSizeBytes ?? Math.ceil((frontImageBase64.length * 3) / 4);

      const vision = await extractIdentityDocumentWithGemini({
        frontBase64: frontImageBase64,
        frontMimeType,
        backBase64: backImageBase64,
        backMimeType,
      });

      const mergedQuality: ImageQualityMetrics = {
        blurScore: Math.min(
          qualityMetrics?.blurScore ?? 100,
          vision.blurScoreEstimate
        ),
        glareRatio: Math.max(
          qualityMetrics?.glareRatio ?? 0,
          vision.glareOverName ? 0.35 : 0.04
        ),
        glareOverName: Boolean(qualityMetrics?.glareOverName || vision.glareOverName),
        croppedDocumentNumber: Boolean(
          qualityMetrics?.croppedDocumentNumber || vision.croppedDocumentNumber
        ),
        orientationOk: qualityMetrics?.orientationOk ?? true,
        tamperSuspected: Boolean(
          qualityMetrics?.tamperSuspected || vision.tamperSuspected
        ),
        tamperReason: qualityMetrics?.tamperReason || vision.tamperReason || undefined,
      };

      const session = healthOpsStore.analyzeIdentityDocument({
        facilityId,
        actorId,
        captureChannel,
        mimeType: frontMimeType,
        fileSizeBytes: estimatedBytes,
        fileName,
        hasBackSide: Boolean(backImageBase64),
        qualityMetrics: mergedQuality,
        rawExtraction: {
          documentType: vision.documentType,
          fullName: vision.fullName,
          dob: vision.dob,
          gender: vision.gender,
          documentNumber: vision.documentNumber,
          address: vision.address,
          phone: vision.phone,
          abhaAddress: vision.abhaAddress,
          nationality: vision.nationality,
          insurerName: vision.insurerName,
          expiryDate: vision.expiryDate,
          uncertainFields: vision.uncertainFields,
          extractionMethod: 'GEMINI_VISION_OCR',
        },
        consent: consent ?? {
          documentProcessingConsent: false,
          registrationVerificationConsent: false,
          healthInfoSharingConsent: false,
        },
        frontPreviewDataUrl:
          frontPreviewDataUrl ?? `data:${frontMimeType};base64,${frontImageBase64}`,
        backPreviewDataUrl:
          backPreviewDataUrl ??
          (backImageBase64 && backMimeType
            ? `data:${backMimeType};base64,${backImageBase64}`
            : undefined),
      });

      res.json({
        session,
        state: healthOpsStore.getFacilitySnapshot(facilityId),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Identity document analysis failed.';
      const status = msg.includes('Cross-clinic') || msg.includes('consent') ? 403 : 400;
      res.status(status).json({ error: msg });
    }
  });

  app.post('/api/identity/commit', (req, res) => {
    try {
      const {
        sessionId,
        facilityId,
        actorId,
        staffConfirmed,
        mode,
        targetPatientId,
        confirmedFields,
        rawDocumentNumberForHash,
        healthInfoSharingConsent,
      } = req.body;

      const result = healthOpsStore.commitIdentityRegistration({
        sessionId,
        facilityId,
        actorId,
        staffConfirmed: Boolean(staffConfirmed),
        mode: mode === 'LINK_EXISTING' ? 'LINK_EXISTING' : 'NEW_PATIENT',
        targetPatientId,
        confirmedFields,
        rawDocumentNumberForHash,
        healthInfoSharingConsent,
      });

      res.json({
        ...result,
        sessionContext: healthOpsStore.getSessionContext(facilityId, actorId),
        state: healthOpsStore.getFacilitySnapshot(facilityId),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Identity registration commit failed.';
      res.status(msg.includes('Cross-clinic') ? 403 : 400).json({ error: msg });
    }
  });

  app.post('/api/identity/alternative-register', (req, res) => {
    try {
      const { facilityId, actorId, fullName, dob, gender, phone, address, reason } = req.body;
      if (!facilityId || !actorId || !fullName?.trim() || !dob?.trim() || !phone?.trim()) {
        res.status(400).json({ error: 'Full name, date of birth, and phone are required.' });
        return;
      }
      const result = healthOpsStore.registerAlternativeWithoutId({
        facilityId,
        actorId,
        fullName,
        dob,
        gender: gender || 'other',
        phone,
        address,
        reason,
      });
      res.json({
        ...result,
        sessionContext: healthOpsStore.getSessionContext(facilityId, actorId),
        state: healthOpsStore.getFacilitySnapshot(facilityId),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Alternative registration failed.';
      res.status(msg.includes('Cross-clinic') ? 403 : 400).json({ error: msg });
    }
  });

  app.get('/api/identity/patient/:patientId/hub', (req, res) => {
    try {
      const facilityId =
        typeof req.query.facilityId === 'string' ? req.query.facilityId : 'fac-blr-02';
      const actorId = typeof req.query.actorId === 'string' ? req.query.actorId : '';
      if (!actorId) {
        res.status(400).json({ error: 'actorId query parameter is required.' });
        return;
      }
      const hub = healthOpsStore.getPatientIdentityHub({
        facilityId,
        patientId: req.params.patientId,
        actorId,
      });
      res.json({ hub, state: healthOpsStore.getFacilitySnapshot(facilityId) });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load Patient Identity Hub.';
      res.status(msg.includes('Access denied') ? 403 : 404).json({ error: msg });
    }
  });

  app.post('/api/identity/patient/:patientId/pin-voice', (req, res) => {
    try {
      const { facilityId, actorId } = req.body as { facilityId: string; actorId: string };
      const sessionContext = healthOpsStore.pinPatientToSessionContext({
        facilityId,
        actorId,
        patientId: req.params.patientId,
      });
      res.json({
        sessionContext,
        state: healthOpsStore.getFacilitySnapshot(facilityId),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to pin patient to VoiceOps session.';
      res.status(msg.includes('Cross-clinic') ? 403 : 400).json({ error: msg });
    }
  });

  app.post('/api/identity/documents/:docId/replace', (req, res) => {
    try {
      const { facilityId, actorId, reason } = req.body as {
        facilityId: string;
        actorId: string;
        reason?: string;
      };
      const document = healthOpsStore.replacePatientDocument({
        facilityId,
        actorId,
        documentId: req.params.docId,
        reason: reason?.trim() || 'Document replaced by clinic staff',
      });
      res.json({ document, state: healthOpsStore.getFacilitySnapshot(facilityId) });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to replace document.';
      res.status(msg.includes('Cross-clinic') ? 403 : 400).json({ error: msg });
    }
  });

  // 11c. Multimodal Voice + Camera / Document / Barcode Orchestration ("Speak, Show, Confirm, Done")
  app.post('/api/multimodal/orchestrate', async (req, res) => {
    try {
      const {
        facilityId,
        actorId,
        utterance = '',
        language = 'english',
        presetId,
        imageBase64,
        mimeType,
        fileName,
        expectedPatientId,
      } = req.body as {
        facilityId: string;
        actorId: string;
        utterance?: string;
        language?: SupportedLanguage;
        presetId?: string;
        imageBase64?: string;
        mimeType?: string;
        fileName?: string;
        expectedPatientId?: string;
      };

      if (!facilityId || !actorId) {
        res.status(400).json({ error: 'facilityId and actorId are required.' });
        return;
      }

      let payload: ExtractedVisualPayload;
      let effectiveUtterance = utterance.trim();
      let effectiveExpectedPatientId = expectedPatientId;
      let previewDataUrl: string | undefined;

      if (presetId) {
        const facilityPresets = getMultimodalPresetsForFacility(facilityId);
        const preset = facilityPresets.find((p) => p.id === presetId);
        if (!preset) {
          res.status(404).json({ error: `Multimodal preset "${presetId}" not found.` });
          return;
        }
        payload = { ...preset.payload };
        if (!effectiveUtterance) effectiveUtterance = preset.defaultUtterance;
        if (!effectiveExpectedPatientId) effectiveExpectedPatientId = preset.expectedPatientIdHint;
        previewDataUrl = preset.previewDataUrl;
      } else if (imageBase64 && mimeType) {
        const allowedMimes = new Set([
          'image/jpeg',
          'image/png',
          'image/webp',
          'application/pdf',
        ]);
        if (!allowedMimes.has(mimeType)) {
          res.status(400).json({
            error: `Unsupported file type "${mimeType}". Please upload JPEG, PNG, WebP, or PDF.`,
          });
          return;
        }
        payload = await extractMultimodalClinicalEvidenceWithGemini({
          imageBase64,
          mimeType,
          utterance: effectiveUtterance,
          fileName,
        });
      } else {
        res.status(400).json({
          error: 'Provide either a multimodal presetId or an imageBase64 + mimeType payload.',
        });
        return;
      }

      const report = healthOpsStore.analyzeMultimodalWorkflow({
        facilityId,
        actorId,
        utterance: effectiveUtterance,
        language,
        payload,
        expectedPatientId: effectiveExpectedPatientId,
      });

      res.json({
        report,
        previewDataUrl,
        state: healthOpsStore.getFacilitySnapshot(facilityId),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Multimodal verification failed.';
      res.status(msg.includes('Cross-facility') ? 403 : 502).json({ error: msg });
    }
  });

  app.post('/api/multimodal/:reportId/confirm', (req, res) => {
    try {
      const { facilityId, actorId } = req.body as { facilityId: string; actorId: string };
      if (!facilityId || !actorId) {
        res.status(400).json({ error: 'facilityId and actorId are required.' });
        return;
      }
      const result = healthOpsStore.confirmMultimodalReport({
        reportId: req.params.reportId,
        facilityId,
        actorId,
      });
      res.json({
        ...result,
        state: healthOpsStore.getFacilitySnapshot(facilityId),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to confirm multimodal report.';
      res.status(msg.includes('Cross-facility') ? 403 : 400).json({ error: msg });
    }
  });

  app.post('/api/lab/verify-barcode', (req, res) => {
    try {
      const { facilityId, actorId, barcode, expectedPatientId, captureQualityScore } = req.body as {
        facilityId: string;
        actorId: string;
        barcode: string;
        expectedPatientId?: string;
        captureQualityScore?: number;
      };
      if (!facilityId || !actorId || !barcode?.trim()) {
        res.status(400).json({ error: 'facilityId, actorId, and barcode are required.' });
        return;
      }
      const verification = healthOpsStore.verifyLabSampleBarcode({
        facilityId,
        actorId,
        barcode: barcode.trim(),
        expectedPatientId,
        captureQualityScore,
      });
      res.json({
        verification,
        state: healthOpsStore.getFacilitySnapshot(facilityId),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Barcode verification failed.';
      res.status(msg.includes('Unauthorized') ? 403 : 400).json({ error: msg });
    }
  });

  app.post('/api/voice/bookmarks', (req, res) => {
    try {
      const { facilityId, actorId, patientId, workflowId, note } = req.body as {
        facilityId: string;
        actorId: string;
        patientId: string;
        workflowId?: string | null;
        note?: string;
      };
      if (!facilityId || !actorId || !patientId) {
        res.status(400).json({ error: 'facilityId, actorId, and patientId are required.' });
        return;
      }
      const bookmark = healthOpsStore.bookmarkActiveWorkflow({
        facilityId,
        actorId,
        patientId,
        workflowId,
        note,
      });
      res.json({
        bookmark,
        state: healthOpsStore.getFacilitySnapshot(facilityId),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save workflow bookmark.';
      res.status(msg.includes('Unauthorized') ? 403 : 400).json({ error: msg });
    }
  });

  app.delete('/api/voice/bookmarks/:bookmarkId', (req, res) => {
    const facilityId =
      typeof req.query.facilityId === 'string' ? req.query.facilityId : 'fac-blr-02';
    const actorId = typeof req.query.actorId === 'string' ? req.query.actorId : '';
    if (!actorId) {
      res.status(400).json({ error: 'actorId is required.' });
      return;
    }
    const removed = healthOpsStore.removeWorkflowBookmark({
      facilityId,
      actorId,
      bookmarkId: req.params.bookmarkId,
    });
    res.json({ removed, state: healthOpsStore.getFacilitySnapshot(facilityId) });
  });

  // 12. VaaniGrid Forge APIs (Repository Discovery, Harbor Generator, Validation & Mutation Testing)
  app.get('/api/forge/state', (_req, res) => {
    res.json({
      manifest: buildHealthOpsRepositoryManifest(),
      tasks: forgeStore.tasks,
      benchmarks: forgeStore.benchmarks,
    });
  });

  app.post('/api/forge/generate', async (req, res) => {
    try {
      const { businessRequirement } = req.body as { businessRequirement: string };
      if (!businessRequirement?.trim() || businessRequirement.trim().length < 10) {
        res
          .status(400)
          .json({ error: 'Please provide a concrete HealthOps feature requirement (at least 10 characters).' });
        return;
      }
      const manifest = buildHealthOpsRepositoryManifest();
      const spec = await generateHarborTaskFromRequirement({
        businessRequirement: businessRequirement.trim(),
        modulePaths: manifest.modules.map((m) => m.path),
      });
      const pkg = buildHarborTaskPackage({
        ...spec,
        businessRequirement: businessRequirement.trim(),
      });
      forgeStore.addTask(pkg);
      res.json({
        task: pkg,
        tasks: forgeStore.tasks,
        benchmarks: forgeStore.benchmarks,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Harbor task generation failed.';
      res.status(502).json({ error: message });
    }
  });

  app.post('/api/forge/validate/:taskId', (req, res) => {
    try {
      const task = forgeStore.revalidateTask(req.params.taskId);
      res.json({ task, tasks: forgeStore.tasks });
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Task not found.' });
    }
  });

  app.post('/api/forge/mutate/:taskId', (req, res) => {
    try {
      const task = forgeStore.runMutationSuite(req.params.taskId);
      res.json({ task, tasks: forgeStore.tasks });
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Task not found.' });
    }
  });

  const httpServer = http.createServer(app);
  attachLiveVoiceGateway(httpServer);

  // Vite middleware in dev, static dist in prod
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: !hmrDisabled,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`VaaniGrid VoiceOps server listening on http://localhost:${PORT}`);
  });
}

startServer();
