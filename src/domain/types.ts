import type {
  AgentTaskContract,
  AgentTaskExecutionResult,
  ObservableCertaintyAssessment,
} from './agentCapabilityRegistry';

export type StaffRole =
  | 'NURSE'
  | 'RECEPTIONIST'
  | 'PHARMACIST'
  | 'LAB_TECHNICIAN'
  | 'INVENTORY_MANAGER'
  | 'HOSPITAL_ADMIN'
  | 'DOCTOR';

export type SupportedLanguage = 'hinglish' | 'hindi' | 'kannada' | 'english';

export type AgentStatus =
  | 'success'
  | 'needs_clarification'
  | 'needs_approval'
  | 'rejected'
  | 'failed';

export type WorkflowState =
  | 'RECEIVED'
  | 'UNDERSTANDING'
  | 'CLARIFICATION'
  | 'VALIDATING'
  | 'PROPOSED'
  | 'USER_CONFIRMED'
  | 'AWAITING_APPROVAL'
  | 'EXECUTING'
  | 'VERIFYING'
  | 'COMPLETED'
  | 'REJECTED'
  | 'CANCELLED'
  | 'RECONCILIATION_REQUIRED'
  | 'FAILED';

export type OperationalAction =
  | 'register_patient'
  | 'create_appointment_request'
  | 'check_availability_and_schedule'
  | 'reschedule_appointment'
  | 'create_sample_collection_task'
  | 'update_sample_status'
  | 'query_pending_samples'
  | 'query_clinic_pending_tasks'
  | 'prepare_patient_notification'
  | 'record_inventory_receipt'
  | 'create_stock_adjustment'
  | 'submit_approval_request'
  | 'compound_intake_workflow'
  | 'verify_patient_identity'
  | 'clinical_escalation';

export interface PatientNotificationPreview {
  templateId: string;
  channel: 'SMS' | 'WHATSAPP';
  language: SupportedLanguage;
  recipientName: string;
  recipientPhoneRedacted: string;
  message: string;
  status: 'STAGED_FOR_CONFIRMATION' | 'DISPATCHED';
}

export interface Facility {
  id: string;
  name: string;
  facilityCode: string;
  city: string;
  timezone: string;
  sampleSlaMinutes?: number;
  approvalTimeoutMinutes?: number;
}

export interface StaffMember {
  id: string;
  facilityId: string;
  employeeCode: string;
  name: string;
  role: StaffRole;
  department: string;
  status: 'ACTIVE' | 'INACTIVE';
}

export type IdentityVerificationTier =
  | 'unverified'
  | 'extracted'
  | 'format_validated'
  | 'cryptographically_verified'
  | 'authority_verified'
  | 'staff_confirmed';

export interface AuthorizedClinicalRecordSummary {
  /** Strictly clinician-entered or authorised clinical records — NEVER sourced from an ID card */
  sourceNotice: string;
  consentRequiredForExternalHie: boolean;
  externalHieConsentGranted: boolean;
  conditions: Array<{ code: string; display: string; recordedBy: string; recordedAt: string }>;
  medications: Array<{ name: string; dosage: string; verifiedBy: string; recordedAt: string }>;
  observations: Array<{ name: string; value: string; recordedBy: string; recordedAt: string }>;
}

export interface FhirPatient {
  id: string;
  /** Canonical VaaniGrid internal patient reference used across all modules (e.g. VG-PAT-000101) */
  vaaniGridPatientId: string;
  facilityId: string;
  fhirResourceId: string;
  fullName: string;
  dob: string;
  gender: 'male' | 'female' | 'other';
  phone: string;
  address?: string;
  abhaId?: string;
  consentStatus: 'GRANTED' | 'PENDING' | 'REVOKED';
  identityVerificationTier?: IdentityVerificationTier;
  identityVerifiedAt?: string;
  identityVerifiedBy?: string;
  authorizedClinicalSummary?: AuthorizedClinicalRecordSummary;
  createdAt: string;
}

export interface PatientMatchCandidate {
  patient: FhirPatient;
  matchMethod: 'EXACT_IDENTIFIER' | 'EXACT_NAME' | 'TRIGRAM' | 'PHONETIC';
  similarityScore: number;
  phoneticKey: string;
}

export interface Appointment {
  id: string;
  facilityId: string;
  patientRefId: string;
  patientName: string;
  doctorId: string;
  doctorName: string;
  department: string;
  scheduledAt: string;
  slotLabel: string;
  status: 'REQUESTED' | 'CONFIRMED' | 'CANCELLED' | 'COMPLETED';
  requestedBy: string;
  notes?: string;
  createdAt: string;
}

export interface ServiceRequestRef {
  id: string;
  facilityId: string;
  patientRefId: string;
  patientName: string;
  fhirResourceId: string;
  testNames: string[];
  requestedBy: string;
  authorizedBy?: string;
  authorizationStatus: 'PENDING_DOCTOR_AUTH' | 'AUTHORIZED' | 'REJECTED';
  workflowId: string;
  createdAt: string;
}

export interface SpecimenTask {
  id: string;
  facilityId: string;
  serviceRequestId: string;
  patientName: string;
  testNames: string[];
  barcode: string;
  status: 'QUEUED' | 'COLLECTED' | 'IN_LAB_PROCESSING' | 'RESULT_READY';
  assignedTo?: string;
  updatedAt: string;
  createdAt: string;
}

export interface InventoryItem {
  id: string;
  facilityId: string;
  itemCode: string;
  name: string;
  category: 'MEDICINE' | 'CONSUMABLE' | 'REAGENT';
  batchNumber: string;
  expiryDate: string;
  quantityOnHand: number;
  reorderLevel: number;
  unit: string;
}

export interface StockMovement {
  id: string;
  facilityId: string;
  inventoryItemId: string;
  itemName: string;
  quantityDelta: number;
  reason: string;
  performedBy: string;
  createdAt: string;
}

export interface ApprovalRecord {
  id: string;
  facilityId: string;
  workflowId: string;
  approvalType: 'CLINICAL_LAB_ORDER' | 'INVENTORY_EXCEPTION' | 'ADMIN_OVERRIDE';
  requestedBy: string;
  requestedByName: string;
  requiredRole: StaffRole;
  summary: string;
  details: Record<string, unknown>;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'EXPIRED';
  approverId?: string;
  approverName?: string;
  decisionReason?: string;
  deadlineAt: string;
  escalationRole: StaffRole;
  reminderSent: boolean;
  escalatedAt?: string;
  proposalVersion?: number;
  createdAt: string;
  decidedAt?: string;
}

export interface DlpRedactionFinding {
  infoType: 'PHONE_NUMBER' | 'DATE_OF_BIRTH' | 'ABHA_ID' | 'EMAIL' | 'AADHAAR_ID' | 'PATIENT_NAME';
  count: number;
}

export interface DlpRedactionReport {
  redactedText: string;
  totalFindings: number;
  findings: DlpRedactionFinding[];
}

export interface AuditEvent {
  id: string;
  facilityId: string;
  workflowId?: string;
  correlationId: string;
  actorId: string;
  actorName: string;
  actorRole: StaffRole;
  action: string;
  resourceRef: string;
  outcome: 'SUCCESS' | 'DENIED' | 'PENDING_APPROVAL' | 'FAILED' | 'CANCELLED';
  summaryRedacted: string;
  dlpFindingsCount?: number;
  idempotencyKey?: string;
  createdAt: string;
}

export type AgentName =
  | 'ModelArmorGateway'
  | 'OrchestratorAgent'
  | 'PatientContextAgent'
  | 'IdentityDocumentAgent'
  | 'WorkflowAgent'
  | 'PolicySafetyAgent'
  | 'TransactionAgent'
  | 'VerificationAuditAgent';

export interface AgentServiceAccount {
  agentName: AgentName;
  serviceAccountEmail: string;
  permissions: string[];
  canCommitTransactions: boolean;
  description: string;
}

export interface ModelArmorScreenResult {
  direction: 'INPUT' | 'OUTPUT';
  decision: 'ALLOW' | 'BLOCK' | 'FLAG_FOR_REVIEW';
  riskScore: number;
  categories: string[];
  ruleMatched?: string;
  reason: string;
  screenedAt: string;
}

export interface SpeechFieldConfidence {
  field: 'patient_name' | 'phone' | 'test_name' | 'appointment_time' | 'quantity';
  extractedValue: string;
  geminiLiveConfidence: number;
  sttConfidence: number;
  agreement: 'MATCH' | 'MINOR_VARIANCE' | 'MISMATCH';
  policyAction: 'ACCEPT' | 'ASK_CLARIFICATION' | 'MANUAL_ENTRY' | 'STOP_WORKFLOW';
  policyRationale: string;
}

export interface SpeechEvidenceRecord {
  id: string;
  workflowId: string;
  language: SupportedLanguage;
  sttModel: string;
  sttRegion: string;
  geminiLiveTranscript: string;
  independentSttTranscript: string;
  transcriptSimilarity: number;
  fieldConfidences: SpeechFieldConfidence[];
  overallPolicyAction: 'ACCEPT' | 'ASK_CLARIFICATION' | 'MANUAL_ENTRY' | 'STOP_WORKFLOW';
  createdAt: string;
}

export interface ClinicalCatalogueEntry {
  id: string;
  facilityId: string;
  catalogueVersion: string;
  category: 'LAB_TEST' | 'MEDICINE' | 'CONSUMABLE';
  canonicalName: string;
  standardCode: string;
  aliases: string[];
  transliterations: Record<string, string[]>;
}

export interface VocabularyGroundingMatch {
  spokenTerm: string;
  canonicalName: string;
  standardCode: string;
  category: 'LAB_TEST' | 'MEDICINE' | 'CONSUMABLE';
  matchedVia: 'CANONICAL' | 'ALIAS' | 'TRANSLITERATION';
  catalogueVersion: string;
}

export interface ConfirmationChallenge {
  challengeId: string;
  proposalId: string;
  proposalVersion: number;
  actorId: string;
  facilityId: string;
  action: OperationalAction;
  challengeCode: string;
  readbackPhrase: string;
  requiredForHighRisk: boolean;
  status: 'PENDING' | 'VERIFIED' | 'INVALIDATED';
  issuedAt: string;
  verifiedAt?: string;
}

export interface OutboxEvent {
  eventId: string;
  facilityId: string;
  workflowId: string;
  eventType: string;
  topic: string;
  payloadRedacted: Record<string, unknown>;
  idempotencyKey: string;
  status: 'PENDING' | 'PUBLISHED' | 'RETRYING' | 'DEAD_LETTER';
  attempts: number;
  lastError?: string;
  createdAt: string;
  publishedAt?: string;
}

export interface WorkflowCompensationRecord {
  id: string;
  facilityId: string;
  workflowId: string;
  sagaStep: string;
  compensationAction: string;
  reason: string;
  status: 'EXECUTED' | 'MANUAL_RECONCILIATION';
  executedBy: string;
  createdAt: string;
}

export interface ReconciliationRun {
  id: string;
  facilityId: string;
  checkedPatients: number;
  checkedServiceRequests: number;
  checkedAppointments: number;
  discrepanciesFound: number;
  repairedCount: number;
  status: 'CONSISTENT' | 'REPAIRED' | 'ATTENTION_REQUIRED';
  details: string[];
  ranAt: string;
}

export interface NotificationEvent {
  id: string;
  facilityId: string;
  category: 'APPROVAL_REMINDER' | 'APPROVAL_ESCALATED' | 'SLA_BREACH' | 'INVENTORY_ALERT';
  recipientRole: StaffRole;
  message: string;
  relatedId: string;
  createdAt: string;
}

export interface ProactiveAlert {
  id: string;
  facilityId: string;
  type: 'SAMPLE_SLA_BREACH' | 'NEAR_EXPIRY_STOCK' | 'LOW_STOCK_REORDER' | 'APPROVAL_DEADLINE';
  severity: 'HIGH' | 'MEDIUM';
  title: string;
  detail: string;
  recommendedAction: string;
  targetRole: StaffRole;
  resourceRef: string;
  metricLabel: string;
}

export interface ShiftHandoverSummary {
  id: string;
  facilityId: string;
  facilityName: string;
  generatedBy: string;
  generatedByRole: StaffRole;
  generatedAt: string;
  metrics: {
    pendingAppointments: number;
    openSpecimens: number;
    slaBreachedSpecimens: number;
    pendingApprovals: number;
    lowStockItems: number;
    nearExpiryItems: number;
    pendingOutboxEvents: number;
  };
  highlights: string[];
  actionItems: Array<{
    priority: 'HIGH' | 'MEDIUM';
    ownerRole: StaffRole;
    summary: string;
  }>;
}

export type AnalyticsViewId =
  | 'department_turnaround'
  | 'approval_sla_metrics'
  | 'inventory_risk_exposure'
  | 'security_gateway_summary';

export interface AnalyticsQueryResult {
  viewId: AnalyticsViewId;
  viewName: string;
  facilityId: string;
  deidentified: true;
  sqlTemplateName: string;
  executedAt: string;
  rows: Array<Record<string, string | number>>;
  explanation: string;
}

export interface AgentRequest {
  requestId: string;
  sessionId: string;
  workflowId: string;
  facilityId: string;
  actorId: string;
  intent: string;
  payload: Record<string, unknown>;
  language: SupportedLanguage;
  correlationId: string;
}

export interface AgentResponse {
  agentName: AgentName;
  serviceAccount?: string;
  status: AgentStatus;
  latencyMs: number;
  summary: string;
  result: Record<string, unknown>;
  missingFields: string[];
  clarification: string | null;
  approvalRequired: boolean;
  approvalType: string | null;
  evidenceIds: string[];
  errors: string[];
}

export interface TransactionProposal {
  proposalId: string;
  proposalVersion: number;
  workflowId: string;
  action: OperationalAction;
  resourceType: string;
  resourceId: string | null;
  proposedChanges: Record<string, unknown>;
  requiresUserConfirmation: boolean;
  requiresHumanApproval: boolean;
  approvalRoleRequired?: StaffRole;
  idempotencyKey: string;
  summaryText: string;
  confirmationChallenge?: ConfirmationChallenge;
}

export interface WorkflowEvent {
  id: string;
  workflowId: string;
  fromState: WorkflowState | null;
  toState: WorkflowState;
  eventType: string;
  actorType: 'STAFF' | 'AGENT' | 'SYSTEM';
  actorId: string;
  note: string;
  createdAt: string;
}

export interface WorkflowRun {
  id: string;
  facilityId: string;
  sessionId: string;
  correlationId: string;
  initiatedBy: string;
  initiatedByName: string;
  initiatedByRole: StaffRole;
  workflowType: OperationalAction;
  status: WorkflowState;
  language: SupportedLanguage;
  stateVersion: number;
  utterance: string;
  spokenReply: string;
  verbalApprovalWarning?: string;
  userConfirmed: boolean;
  modelArmorScreening?: ModelArmorScreenResult[];
  speechEvidence?: SpeechEvidenceRecord;
  vocabularyGroundings?: VocabularyGroundingMatch[];
  agentTraces: AgentResponse[];
  proposal: TransactionProposal | null;
  clarificationQuestion: string | null;
  candidatePatients?: FhirPatient[];
  candidateDetails?: PatientMatchCandidate[];
  taskContract?: AgentTaskContract;
  executionResult?: AgentTaskExecutionResult;
  certaintyAssessment?: ObservableCertaintyAssessment;
  groundedQueryData?: Record<string, unknown>;
  patientNotificationPreview?: PatientNotificationPreview;
  contextResolutionNote?: string;
  dependencySteps: Array<{
    id: string;
    label: string;
    compensationAction?: string;
    status: 'completed' | 'pending' | 'blocked' | 'awaiting_approval' | 'skipped' | 'compensated';
  }>;
  events: WorkflowEvent[];
  createdAt: string;
  updatedAt: string;
}

export interface DifficultyScores {
  changeScope: number;
  dependencyComplexity: number;
  businessLogic: number;
  dataComplexity: number;
  testingComplexity: number;
  securityComplexity: number;
  architecturalComplexity: number;
}

export type DifficultyTier = 'Easy' | 'Medium' | 'Hard' | 'Expert';

export interface ValidationGateResult {
  gate: 'baseline' | 'reference' | 'mutation' | 'environment';
  label: string;
  passed: boolean;
  durationMs: number;
  summary: string;
  metrics: Record<string, string | number>;
}

export interface MutationCaseResult {
  id: string;
  targetFile: string;
  operator: string;
  description: string;
  status: 'KILLED' | 'SURVIVED' | 'EQUIVALENT';
  detectedByTest: string | null;
  durationMs: number;
}

export interface ForgeMutationReport {
  taskId: string;
  detectedMutants: number;
  totalValidMutants: number;
  mutationScore: number;
  ranAt: string;
  mutants: MutationCaseResult[];
}

export interface ForgeTaskPackage {
  id: string;
  slug: string;
  title: string;
  businessRequirement: string;
  createdAt: string;
  baseCommit: string;
  difficultyScores: DifficultyScores;
  difficultyTotal: number;
  difficultyTier: DifficultyTier;
  atomicRequirements: Array<{ id: string; requirement: string; acceptanceCriteria: string }>;
  affectedModules: string[];
  regressionScope: string[];
  securityControlsPreserved: string[];
  files: {
    'task.toml': string;
    'instruction.md': string;
    'environment/Dockerfile': string;
    'tests/test_feature.py': string;
    'tests/test_security.py': string;
    'tests/test_regression.py': string;
    'solution/reference.patch': string;
  };
  validationGates: ValidationGateResult[];
  mutationReport: ForgeMutationReport;
}

export interface AgentBenchmarkRun {
  id: string;
  taskId: string;
  agentName: string;
  model: string;
  taskSuccess: boolean;
  featurePassRate: number;
  regressionPassRate: number;
  securityPassRate: number;
  mutationScore: number;
  referencePatchSimilarity: number;
  durationSec: number;
  retries: number;
  unnecessaryFileChanges: number;
  buildFailures: number;
  tokenUsage: number;
  estimatedCostUsd: number;
  contaminationCheck: 'CLEAN' | 'FLAGGED';
}

export interface RepositoryManifest {
  name: string;
  language: string;
  frontend: string;
  backend: string;
  database: string;
  agentFramework: string;
  testFramework: {
    backend: string;
    frontend: string;
  };
  baseline: {
    gitCommit: string;
    dependenciesLocked: boolean;
    existingTestsPass: boolean;
  };
  modules: Array<{ path: string; layer: string; responsibility: string }>;
}
