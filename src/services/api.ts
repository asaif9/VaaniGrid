import type {
  AgentCapabilityDescriptor,
  AgentHealthDashboardSummary,
} from '../domain/agentCapabilityRegistry';
import type { EvaluationSuiteReport } from '../domain/agentEvaluationSuite';
import type { ClinicOperationalProfile } from '../domain/clinicConfig';
import type { FacilitySnapshot, PatientIdentityHub } from '../domain/healthOpsStore';
import type {
  CaptureChannel,
  IdentityConsentRecord,
  IdentityProvenanceRecord,
  IdentityVerificationSession,
  ImageQualityMetrics,
  PatientDocumentReference,
} from '../domain/identityDocumentEngine';
import type {
  MultimodalVerificationReport,
  SampleBarcodeVerificationResult,
} from '../domain/multimodalIntelligenceEngine';
import type { ScopedSessionContext, WorkflowBookmark } from '../domain/sessionContextManager';
import type {
  AgentBenchmarkRun,
  AnalyticsQueryResult,
  AnalyticsViewId,
  FhirPatient,
  ForgeTaskPackage,
  PatientMatchCandidate,
  ReconciliationRun,
  RepositoryManifest,
  ShiftHandoverSummary,
  SupportedLanguage,
  WorkflowCompensationRecord,
  WorkflowRun,
} from '../domain/types';

import { searchPatientsInFacility } from '../domain/patientMatcher';
import {
  loadLocalFacilitySnapshot,
  loadWorkboxCachedSnapshot,
  markServingCachedSnapshot,
  refreshWorkboxCacheStats,
  saveLocalFacilitySnapshot,
} from './offlineCacheService';

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json' },
    ...init,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `Request failed (${res.status})`);
  }
  return data as T;
}

export async function fetchFacilityState(facilityId: string): Promise<FacilitySnapshot> {
  try {
    const snapshot = await requestJson<FacilitySnapshot>(
      `/api/state?facilityId=${encodeURIComponent(facilityId)}`
    );
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      // Response came directly from Workbox Cache Storage while offline
      const localMeta = loadLocalFacilitySnapshot(facilityId);
      markServingCachedSnapshot(localMeta?.savedAt ?? null);
    } else {
      saveLocalFacilitySnapshot(facilityId, snapshot);
      void refreshWorkboxCacheStats();
    }
    return snapshot;
  } catch (err) {
    const wbCached = await loadWorkboxCachedSnapshot(facilityId);
    if (wbCached) {
      const localMeta = loadLocalFacilitySnapshot(facilityId);
      markServingCachedSnapshot(localMeta?.savedAt ?? null);
      return wbCached;
    }
    const localCached = loadLocalFacilitySnapshot(facilityId);
    if (localCached) {
      markServingCachedSnapshot(localCached.savedAt);
      return localCached.snapshot;
    }
    throw err;
  }
}

export function updateClinicProfileApi(
  facilityId: string,
  body: { actorId: string; patch: Partial<ClinicOperationalProfile> }
): Promise<{ clinicProfile: ClinicOperationalProfile; state: FacilitySnapshot }> {
  return requestJson(`/api/clinic-config/${encodeURIComponent(facilityId)}`, {
    method: 'PUT',
    body: JSON.stringify(body),
  });
}

export async function searchPatientsFast(
  facilityId: string,
  query: string
): Promise<{
  outcome: string;
  candidates: FhirPatient[];
  candidateDetails: PatientMatchCandidate[];
  latencyMs: number;
}> {
  const runOfflineLocalSearch = async () => {
    const started = performance.now();
    const cachedSnapshot =
      (await loadWorkboxCachedSnapshot(facilityId)) ??
      loadLocalFacilitySnapshot(facilityId)?.snapshot;
    if (!cachedSnapshot) return null;
    const result = searchPatientsInFacility(cachedSnapshot.patients, facilityId, query.trim());
    return {
      ...result,
      latencyMs: Math.max(1, Math.round(performance.now() - started)),
    };
  };

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    const offlineResult = await runOfflineLocalSearch();
    if (offlineResult) return offlineResult;
  }

  try {
    return await requestJson(
      `/api/patients/search?facilityId=${encodeURIComponent(facilityId)}&q=${encodeURIComponent(query)}`
    );
  } catch (err) {
    const offlineResult = await runOfflineLocalSearch();
    if (offlineResult) return offlineResult;
    throw err;
  }
}

export function orchestrateVoice(body: {
  facilityId: string;
  actorId: string;
  sessionId: string;
  utterance: string;
  language: SupportedLanguage;
  resolvedFields?: {
    patientName?: string;
    patientDob?: string;
    patientPhone?: string;
    patientGender?: 'male' | 'female' | 'other';
    appointmentTime?: string;
    labTests?: string[];
    action?: 'compound_intake_workflow' | 'register_patient' | 'create_appointment_request';
  };
}): Promise<{
  workflow: WorkflowRun;
  modelArmorBlocked?: boolean;
  resolvedViaContext?: boolean;
  resolutionNote?: string;
  sessionContext?: ScopedSessionContext | null;
  state: FacilitySnapshot;
}> {
  return requestJson('/api/voice/orchestrate', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function fetchSessionContext(
  facilityId: string,
  actorId: string
): Promise<{ sessionContext: ScopedSessionContext | null }> {
  return requestJson(
    `/api/voice/session-context?facilityId=${encodeURIComponent(facilityId)}&actorId=${encodeURIComponent(actorId)}`
  );
}

export function clearSessionContextApi(
  facilityId: string,
  actorId: string
): Promise<{ cleared: boolean; sessionContext: null }> {
  return requestJson(
    `/api/voice/session-context?facilityId=${encodeURIComponent(facilityId)}&actorId=${encodeURIComponent(actorId)}`,
    { method: 'DELETE' }
  );
}

export function fetchAgentHealth(facilityId: string): Promise<{
  facilityId: string;
  capabilities: AgentCapabilityDescriptor[];
  summary: AgentHealthDashboardSummary;
}> {
  return requestJson(`/api/agents/health?facilityId=${encodeURIComponent(facilityId)}`);
}

export function runAgentEvaluationSuiteApi(testId?: string): Promise<EvaluationSuiteReport> {
  return requestJson('/api/agents/evaluate', {
    method: 'POST',
    body: JSON.stringify(testId ? { testId } : {}),
  });
}

export function transcribeAudio(body: {
  base64Audio: string;
  mimeType: string;
  language: SupportedLanguage;
}): Promise<{ transcript: string }> {
  return requestJson('/api/voice/transcribe', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function requestTtsAudio(body: {
  text: string;
  language: SupportedLanguage;
}): Promise<{ audioBase64: string; mimeType: string }> {
  return requestJson('/api/voice/tts', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function interruptWorkflow(
  workflowId: string,
  body: {
    actorId: string;
    facilityId: string;
    correctionUtterance: string;
    updates: Record<string, unknown>;
  }
): Promise<{ workflow: WorkflowRun; state: FacilitySnapshot }> {
  return requestJson(`/api/workflows/${encodeURIComponent(workflowId)}/interrupt`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function confirmWorkflow(
  workflowId: string,
  body: {
    actorId: string;
    facilityId: string;
    idempotencyKey?: string;
    challengeCode?: string;
    proposalVersion?: number;
    requireChallengeCode?: boolean;
    simulateTimeout?: boolean;
  }
): Promise<{
  workflow: WorkflowRun;
  deduplicated: boolean;
  sessionContext?: ScopedSessionContext | null;
  state: FacilitySnapshot;
}> {
  return requestJson(`/api/workflows/${encodeURIComponent(workflowId)}/confirm`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function reconcileWorkflowApi(
  workflowId: string,
  body: { actorId: string; facilityId: string }
): Promise<{ workflow: WorkflowRun; state: FacilitySnapshot }> {
  return requestJson(`/api/workflows/${encodeURIComponent(workflowId)}/reconcile`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function cancelWorkflow(
  workflowId: string,
  body: { actorId: string; facilityId: string }
): Promise<{ workflow: WorkflowRun; state: FacilitySnapshot }> {
  return requestJson(`/api/workflows/${encodeURIComponent(workflowId)}/cancel`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function compensateWorkflow(
  workflowId: string,
  body: { actorId: string; facilityId: string; reason: string }
): Promise<{ compensations: WorkflowCompensationRecord[]; state: FacilitySnapshot }> {
  return requestJson(`/api/workflows/${encodeURIComponent(workflowId)}/compensate`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function decideApproval(
  approvalId: string,
  body: {
    approverId: string;
    facilityId: string;
    decision: 'APPROVED' | 'REJECTED';
    reason: string;
  }
): Promise<{ state: FacilitySnapshot }> {
  return requestJson(`/api/approvals/${encodeURIComponent(approvalId)}/decide`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function checkApprovalDeadlines(body: {
  facilityId: string;
  actorId: string;
  simulateTimeoutApprovalId?: string;
}): Promise<{
  summary: { remindersSent: number; escalatedCount: number; expiredCount: number };
  state: FacilitySnapshot;
}> {
  return requestJson('/api/approvals/check-deadlines', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function togglePubSubOutage(body: {
  facilityId: string;
  actorId: string;
  simulated: boolean;
}): Promise<{ simulated: boolean; state: FacilitySnapshot }> {
  return requestJson('/api/resilience/pubsub-outage', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function publishPendingOutbox(body: {
  facilityId: string;
  actorId: string;
}): Promise<{
  publishedCount: number;
  deduplicatedCount: number;
  failedCount: number;
  state: FacilitySnapshot;
}> {
  return requestJson('/api/resilience/outbox/publish', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function runFhirReconciliation(body: {
  facilityId: string;
  actorId: string;
}): Promise<{ run: ReconciliationRun; state: FacilitySnapshot }> {
  return requestJson('/api/resilience/reconcile', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function testIamOrchestratorBoundary(body: {
  facilityId: string;
  actorId: string;
}): Promise<{ allowed: boolean; reason: string; serviceAccount: string; state: FacilitySnapshot }> {
  return requestJson('/api/security/test-iam-boundary', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function generateShiftHandoverBrief(body: {
  facilityId: string;
  actorId: string;
}): Promise<{ handover: ShiftHandoverSummary; state: FacilitySnapshot }> {
  return requestJson('/api/intelligence/handover', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function queryDeidentifiedAnalytics(
  facilityId: string,
  viewId: AnalyticsViewId
): Promise<AnalyticsQueryResult> {
  return requestJson(
    `/api/intelligence/analytics?facilityId=${encodeURIComponent(facilityId)}&viewId=${encodeURIComponent(viewId)}`
  );
}

export function registerPatientDirect(body: {
  facilityId: string;
  actorId: string;
  fullName: string;
  dob: string;
  gender: 'male' | 'female' | 'other';
  phone: string;
}): Promise<{ state: FacilitySnapshot }> {
  return requestJson('/api/patients', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function createAppointmentDirect(body: {
  facilityId: string;
  actorId: string;
  patientRefId: string;
  doctorId: string;
  slotLabel: string;
  notes?: string;
}): Promise<{ state: FacilitySnapshot }> {
  return requestJson('/api/appointments', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function updateSpecimenStatusDirect(
  specimenId: string,
  body: {
    facilityId: string;
    actorId: string;
    nextStatus: 'COLLECTED' | 'IN_LAB_PROCESSING' | 'RESULT_READY';
  }
): Promise<{ state: FacilitySnapshot }> {
  return requestJson(`/api/specimens/${encodeURIComponent(specimenId)}/status`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function submitStockMovement(body: {
  facilityId: string;
  actorId: string;
  inventoryItemId: string;
  quantityDelta: number;
  reason: string;
}): Promise<{ approvalNotice?: string; state: FacilitySnapshot }> {
  return requestJson('/api/inventory/movement', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function fetchForgeState(): Promise<{
  manifest: RepositoryManifest;
  tasks: ForgeTaskPackage[];
  benchmarks: AgentBenchmarkRun[];
}> {
  return requestJson('/api/forge/state');
}

export function generateForgeTask(businessRequirement: string): Promise<{
  task: ForgeTaskPackage;
  tasks: ForgeTaskPackage[];
  benchmarks: AgentBenchmarkRun[];
}> {
  return requestJson('/api/forge/generate', {
    method: 'POST',
    body: JSON.stringify({ businessRequirement }),
  });
}

export function revalidateForgeTask(taskId: string): Promise<{
  task: ForgeTaskPackage;
  tasks: ForgeTaskPackage[];
}> {
  return requestJson(`/api/forge/validate/${encodeURIComponent(taskId)}`, {
    method: 'POST',
  });
}

export function runForgeMutationSuite(taskId: string): Promise<{
  task: ForgeTaskPackage;
  tasks: ForgeTaskPackage[];
}> {
  return requestJson(`/api/forge/mutate/${encodeURIComponent(taskId)}`, {
    method: 'POST',
  });
}

// --- VaaniGrid Identity & Document Agent APIs ---

export function analyzeIdentityDocumentApi(body: {
  facilityId: string;
  actorId: string;
  captureChannel: CaptureChannel;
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
}): Promise<{
  session: IdentityVerificationSession;
  rawDocumentNumberHint?: string;
  state: FacilitySnapshot;
}> {
  return requestJson('/api/identity/analyze', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function commitIdentityRegistrationApi(body: {
  sessionId: string;
  facilityId: string;
  actorId: string;
  staffConfirmed: boolean;
  mode: 'NEW_PATIENT' | 'LINK_EXISTING';
  targetPatientId?: string;
  confirmedFields: {
    fullName: string;
    dob: string;
    gender: 'male' | 'female' | 'other';
    phone: string;
    address?: string;
    documentNumber?: string;
    abhaId?: string;
  };
  rawDocumentNumberForHash?: string;
  healthInfoSharingConsent?: boolean;
}): Promise<{
  patient: FhirPatient;
  documentReference: PatientDocumentReference;
  consentRecords: IdentityConsentRecord[];
  provenanceRecord: IdentityProvenanceRecord;
  session: IdentityVerificationSession;
  readAfterWriteVerified: boolean;
  sessionContext: ScopedSessionContext | null;
  state: FacilitySnapshot;
}> {
  return requestJson('/api/identity/commit', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function registerAlternativeWithoutIdApi(body: {
  facilityId: string;
  actorId: string;
  fullName: string;
  dob: string;
  gender: 'male' | 'female' | 'other';
  phone: string;
  address?: string;
  reason?: string;
}): Promise<{
  patient: FhirPatient;
  consentRecords: IdentityConsentRecord[];
  provenanceRecord: IdentityProvenanceRecord;
  sessionContext: ScopedSessionContext | null;
  state: FacilitySnapshot;
}> {
  return requestJson('/api/identity/alternative-register', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function fetchPatientIdentityHubApi(
  facilityId: string,
  patientId: string,
  actorId: string
): Promise<{ hub: PatientIdentityHub; state: FacilitySnapshot }> {
  return requestJson(
    `/api/identity/patient/${encodeURIComponent(patientId)}/hub?facilityId=${encodeURIComponent(facilityId)}&actorId=${encodeURIComponent(actorId)}`
  );
}

export function pinPatientToVoiceSessionApi(
  patientId: string,
  body: { facilityId: string; actorId: string }
): Promise<{ sessionContext: ScopedSessionContext; state: FacilitySnapshot }> {
  return requestJson(`/api/identity/patient/${encodeURIComponent(patientId)}/pin-voice`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function replacePatientDocumentApi(
  docId: string,
  body: { facilityId: string; actorId: string; reason?: string }
): Promise<{ document: PatientDocumentReference; state: FacilitySnapshot }> {
  return requestJson(`/api/identity/documents/${encodeURIComponent(docId)}/replace`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

// --- VaaniGrid Multimodal ("Speak, Show, Confirm, Done") & Lab Visual APIs ---

export function orchestrateMultimodalApi(body: {
  facilityId: string;
  actorId: string;
  utterance?: string;
  language?: SupportedLanguage;
  presetId?: string;
  imageBase64?: string;
  mimeType?: string;
  fileName?: string;
  expectedPatientId?: string;
}): Promise<{
  report: MultimodalVerificationReport;
  previewDataUrl?: string;
  state: FacilitySnapshot;
}> {
  return requestJson('/api/multimodal/orchestrate', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function confirmMultimodalReportApi(
  reportId: string,
  body: { facilityId: string; actorId: string }
): Promise<{
  report: MultimodalVerificationReport;
  sessionContext: ScopedSessionContext | null;
  state: FacilitySnapshot;
}> {
  return requestJson(`/api/multimodal/${encodeURIComponent(reportId)}/confirm`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function verifyLabSampleBarcodeApi(body: {
  facilityId: string;
  actorId: string;
  barcode: string;
  expectedPatientId?: string;
  captureQualityScore?: number;
}): Promise<{
  verification: SampleBarcodeVerificationResult;
  state: FacilitySnapshot;
}> {
  return requestJson('/api/lab/verify-barcode', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function saveWorkflowBookmarkApi(body: {
  facilityId: string;
  actorId: string;
  patientId: string;
  workflowId?: string | null;
  note?: string;
}): Promise<{
  bookmark: WorkflowBookmark;
  state: FacilitySnapshot;
}> {
  return requestJson('/api/voice/bookmarks', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function removeWorkflowBookmarkApi(
  bookmarkId: string,
  facilityId: string,
  actorId: string
): Promise<{ removed: boolean; state: FacilitySnapshot }> {
  return requestJson(
    `/api/voice/bookmarks/${encodeURIComponent(bookmarkId)}?facilityId=${encodeURIComponent(facilityId)}&actorId=${encodeURIComponent(actorId)}`,
    { method: 'DELETE' }
  );
}
