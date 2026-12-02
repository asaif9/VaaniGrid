import type {
  AgentName,
  OperationalAction,
  StaffRole,
  WorkflowRun,
} from './types';

export type CapabilityDomain =
  | 'orchestrator'
  | 'patient_identity'
  | 'identity_document'
  | 'clinical_document'
  | 'registration'
  | 'appointment'
  | 'lab_coordination'
  | 'lab_visual'
  | 'clinic_operations'
  | 'communication'
  | 'policy_safety'
  | 'transaction_gateway'
  | 'verification_audit';

export type ModalityAccessLevel = 'Yes' | 'Limited' | 'No';

export interface AgentModalityAccess {
  voice: ModalityAccessLevel;
  image: ModalityAccessLevel;
  document: ModalityAccessLevel;
  systemData: ModalityAccessLevel;
}

export interface MultimodalQualitySummary {
  totalMultimodalChecks: number;
  confirmedMultimodalChecks: number;
  sampleMismatchesCaught: number;
  prescriptionDraftsGuarded: number;
  labContextIssuesFlagged: number;
  ocrQualityRejections: number;
  zeroFalseMatchGate: boolean;
  zeroUnauthorizedWriteGate: boolean;
  zeroUnverifiedCompletionGate: boolean;
}

export type CertaintyBand = 'HIGH_CERTAINTY' | 'AMBIGUOUS' | 'UNVERIFIED_OR_UNSAFE';

export interface RegisteredToolSpec {
  toolId: string;
  schemaVersion: string;
  capability: CapabilityDomain;
  backingAgent: AgentName;
  permissionLevel: 'READ_ONLY' | 'PROPOSAL_ONLY' | 'PERMISSION_CONTROLLED_WRITE';
  timeoutMs: number;
  maxRetries: number;
  circuitBreaker: 'CLOSED' | 'HALF_OPEN' | 'OPEN';
  authoritativeSource: string;
  expectedOutput: string[];
}

export interface AgentCapabilityDescriptor {
  id: CapabilityDomain;
  displayName: string;
  backingAgent: AgentName;
  responsibilities: string;
  permissionScope: 'Read-only' | 'Proposal-only' | 'Policy-gate' | 'Permission-controlled';
  modalityAccess: AgentModalityAccess;
  maxTaskDepth: number;
  toolCallBudget: number;
  registeredTools: RegisteredToolSpec[];
}

export interface AgentTaskContract {
  task_id: string;
  clinic_id: string;
  requested_by: string;
  agent: CapabilityDomain;
  backing_agent: AgentName;
  intent: OperationalAction;
  entities: Record<string, unknown>;
  permissions: {
    can_read: boolean;
    can_prepare: boolean;
    can_execute: boolean;
    approval_required: boolean;
  };
  constraints: {
    do_not_modify_without_approval: boolean;
    verify_after_write: boolean;
    max_task_depth: number;
    tool_call_budget: number;
  };
  expected_output: string[];
}

export interface AgentTaskExecutionResult {
  task_id: string;
  agent: CapabilityDomain;
  status: 'success' | 'needs_clarification' | 'approval_required' | 'rejected' | 'failed';
  evidence_refs: string[];
  missing_fields: string[];
  next_recommended_action: string;
  transaction_committed: boolean;
  verified_by_system_of_record: boolean;
  audit_ref: string;
  latency_ms: number;
}

export interface ObservableCertaintySignals {
  entityFoundInAuthoritativeSystem: boolean;
  singleUnambiguousPatientMatch: boolean;
  allRequiredFieldsExtracted: boolean;
  catalogueContainsService: boolean;
  policyValidationPassed: boolean;
  toolResponseValid: boolean;
  resultIndependentlyVerified: boolean;
}

export interface ObservableCertaintyAssessment {
  band: CertaintyBand;
  recommendedAction: 'PROCEED' | 'CLARIFY' | 'BLOCK';
  signals: ObservableCertaintySignals;
  passedSignalCount: number;
  totalSignalCount: number;
  rationale: string;
}

export interface AgentMeasuredMetrics {
  capabilityId: CapabilityDomain;
  displayName: string;
  backingAgent: AgentName;
  permissionScope: AgentCapabilityDescriptor['permissionScope'];
  toolCount: number;
  circuitBreaker: 'CLOSED' | 'HALF_OPEN' | 'OPEN';
  totalTasks: number;
  successRate: number | null;
  avgLatencyMs: number | null;
  clarificationRate: number | null;
  policyRejectionRate: number | null;
  verifiedCompletionCount: number;
}

export interface AgentHealthDashboardSummary {
  totalWorkflowsMeasured: number;
  taskSuccessRate: number | null;
  avgTaskLatencyMs: number | null;
  humanEscalationRate: number | null;
  verifiedCompletionCount: number;
  estimatedCostPerTaskUsd: number | null;
  perAgent: AgentMeasuredMetrics[];
}

export const AGENT_CAPABILITY_REGISTRY: AgentCapabilityDescriptor[] = [
  {
    id: 'orchestrator',
    displayName: 'Orchestrator & Task Planner',
    backingAgent: 'OrchestratorAgent',
    responsibilities: 'Intent discovery, multimodal routing, compound task decomposition, and dynamic delegation.',
    permissionScope: 'Read-only',
    modalityAccess: { voice: 'Yes', image: 'Limited', document: 'Limited', systemData: 'Yes' },
    maxTaskDepth: 4,
    toolCallBudget: 8,
    registeredTools: [
      {
        toolId: 'orchestrator.classify_intent',
        schemaVersion: 'v2.2',
        capability: 'orchestrator',
        backingAgent: 'OrchestratorAgent',
        permissionLevel: 'READ_ONLY',
        timeoutMs: 1200,
        maxRetries: 1,
        circuitBreaker: 'CLOSED',
        authoritativeSource: 'VaaniGrid Command Grammar & Gemini Multimodal Planner',
        expectedOutput: ['intent', 'entities', 'task_plan'],
      },
      {
        toolId: 'orchestrator.plan_dependencies',
        schemaVersion: 'v2.2',
        capability: 'orchestrator',
        backingAgent: 'OrchestratorAgent',
        permissionLevel: 'READ_ONLY',
        timeoutMs: 400,
        maxRetries: 0,
        circuitBreaker: 'CLOSED',
        authoritativeSource: 'Workflow State Engine',
        expectedOutput: ['dependency_steps', 'assigned_agents'],
      },
    ],
  },
  {
    id: 'patient_identity',
    displayName: 'Patient Identity Agent',
    backingAgent: 'PatientContextAgent',
    responsibilities: 'Facility-scoped FHIR Patient search, Indic phonetic/trigram matching, and duplicate prevention.',
    permissionScope: 'Read-only',
    modalityAccess: { voice: 'Limited', image: 'No', document: 'No', systemData: 'Yes' },
    maxTaskDepth: 2,
    toolCallBudget: 4,
    registeredTools: [
      {
        toolId: 'patient.fhir_search',
        schemaVersion: 'v1.4',
        capability: 'patient_identity',
        backingAgent: 'PatientContextAgent',
        permissionLevel: 'READ_ONLY',
        timeoutMs: 300,
        maxRetries: 2,
        circuitBreaker: 'CLOSED',
        authoritativeSource: 'FHIR R4 Patient & Facility Registry',
        expectedOutput: ['candidates', 'match_stage', 'ambiguity_flag'],
      },
      {
        toolId: 'patient.demographic_match',
        schemaVersion: 'v1.4',
        capability: 'patient_identity',
        backingAgent: 'PatientContextAgent',
        permissionLevel: 'READ_ONLY',
        timeoutMs: 250,
        maxRetries: 1,
        circuitBreaker: 'CLOSED',
        authoritativeSource: 'Facility Patient Master',
        expectedOutput: ['matched_patient_ref', 'duplicate_risk'],
      },
    ],
  },
  {
    id: 'identity_document',
    displayName: 'Identity & Document Agent',
    backingAgent: 'IdentityDocumentAgent',
    responsibilities:
      'Camera/upload quality checks, modular 7-ID OCR extraction, UIDAI/ABHA QR verification, masking, and human-confirmed registration proposals.',
    permissionScope: 'Proposal-only',
    modalityAccess: { voice: 'Limited', image: 'Yes', document: 'Yes', systemData: 'Limited' },
    maxTaskDepth: 3,
    toolCallBudget: 6,
    registeredTools: [
      {
        toolId: 'identity.quality_check',
        schemaVersion: 'v1.0',
        capability: 'identity_document',
        backingAgent: 'IdentityDocumentAgent',
        permissionLevel: 'READ_ONLY',
        timeoutMs: 400,
        maxRetries: 1,
        circuitBreaker: 'CLOSED',
        authoritativeSource: 'Secure Upload Gateway & Image Quality Inspector',
        expectedOutput: ['readable', 'blur_score', 'glare_over_name', 'tamper_flag'],
      },
      {
        toolId: 'identity.document_ocr_extract',
        schemaVersion: 'v1.0',
        capability: 'identity_document',
        backingAgent: 'IdentityDocumentAgent',
        permissionLevel: 'PROPOSAL_ONLY',
        timeoutMs: 4500,
        maxRetries: 1,
        circuitBreaker: 'CLOSED',
        authoritativeSource: 'Modular Document Pipeline (Aadhaar, ABHA, PAN, DL, Passport, Voter, Insurance)',
        expectedOutput: ['document_type', 'extracted_fields', 'field_provenance'],
      },
      {
        toolId: 'identity.qr_signature_verify',
        schemaVersion: 'v1.0',
        capability: 'identity_document',
        backingAgent: 'IdentityDocumentAgent',
        permissionLevel: 'READ_ONLY',
        timeoutMs: 600,
        maxRetries: 1,
        circuitBreaker: 'CLOSED',
        authoritativeSource: 'UIDAI Secure QR / ABDM Offline Signature Verifier',
        expectedOutput: ['verification_tier', 'signature_valid', 'signed_fields'],
      },
    ],
  },
  {
    id: 'clinical_document',
    displayName: 'Clinical Document Agent',
    backingAgent: 'IdentityDocumentAgent',
    responsibilities:
      'Extracts prescriptions (draft-only), lab reports with full units/reference ranges, referrals, and lab request catalogue comparisons.',
    permissionScope: 'Proposal-only',
    modalityAccess: { voice: 'Limited', image: 'Yes', document: 'Yes', systemData: 'Limited' },
    maxTaskDepth: 3,
    toolCallBudget: 5,
    registeredTools: [
      {
        toolId: 'clinical_doc.extract_structured',
        schemaVersion: 'v1.0',
        capability: 'clinical_document',
        backingAgent: 'IdentityDocumentAgent',
        permissionLevel: 'PROPOSAL_ONLY',
        timeoutMs: 5000,
        maxRetries: 1,
        circuitBreaker: 'CLOSED',
        authoritativeSource: 'Gemini Multimodal Vision + Source Context Guard',
        expectedOutput: ['artifact_type', 'structured_rows', 'safety_boundaries'],
      },
      {
        toolId: 'clinical_doc.validate_lab_context',
        schemaVersion: 'v1.0',
        capability: 'clinical_document',
        backingAgent: 'VerificationAuditAgent',
        permissionLevel: 'READ_ONLY',
        timeoutMs: 300,
        maxRetries: 0,
        circuitBreaker: 'CLOSED',
        authoritativeSource: 'Lab Report Context Integrity Validator',
        expectedOutput: ['all_rows_complete', 'missing_context_fields'],
      },
    ],
  },
  {
    id: 'registration',
    displayName: 'Registration Agent',
    backingAgent: 'WorkflowAgent',
    responsibilities: 'Builds validated patient onboarding proposals with mandatory demographics & language preferences.',
    permissionScope: 'Proposal-only',
    modalityAccess: { voice: 'Yes', image: 'No', document: 'No', systemData: 'Yes' },
    maxTaskDepth: 2,
    toolCallBudget: 3,
    registeredTools: [
      {
        toolId: 'registration.prepare_proposal',
        schemaVersion: 'v1.2',
        capability: 'registration',
        backingAgent: 'WorkflowAgent',
        permissionLevel: 'PROPOSAL_ONLY',
        timeoutMs: 400,
        maxRetries: 1,
        circuitBreaker: 'CLOSED',
        authoritativeSource: 'Clinic Registration Schema',
        expectedOutput: ['proposed_patient', 'missing_fields'],
      },
    ],
  },
  {
    id: 'appointment',
    displayName: 'Appointment Agent',
    backingAgent: 'WorkflowAgent',
    responsibilities: 'Checks doctor roster & real clinic slot availability; prepares booking, QR check-in, or reschedule proposals.',
    permissionScope: 'Proposal-only',
    modalityAccess: { voice: 'Yes', image: 'No', document: 'No', systemData: 'Yes' },
    maxTaskDepth: 3,
    toolCallBudget: 5,
    registeredTools: [
      {
        toolId: 'appointment.check_availability',
        schemaVersion: 'v2.0',
        capability: 'appointment',
        backingAgent: 'WorkflowAgent',
        permissionLevel: 'READ_ONLY',
        timeoutMs: 350,
        maxRetries: 2,
        circuitBreaker: 'CLOSED',
        authoritativeSource: 'Clinic Roster & Scheduling Service',
        expectedOutput: ['existing_appointments', 'available_slots', 'doctor_roster'],
      },
      {
        toolId: 'appointment.prepare_reschedule',
        schemaVersion: 'v2.0',
        capability: 'appointment',
        backingAgent: 'WorkflowAgent',
        permissionLevel: 'PROPOSAL_ONLY',
        timeoutMs: 400,
        maxRetries: 1,
        circuitBreaker: 'CLOSED',
        authoritativeSource: 'Appointment Service & Clinic Config',
        expectedOutput: ['current_appointment', 'proposed_slot', 'approval_status'],
      },
    ],
  },
  {
    id: 'lab_coordination',
    displayName: 'Lab & Sample Agent',
    backingAgent: 'WorkflowAgent',
    responsibilities: 'Maps tests strictly against clinic lab catalogue, stages clinician-gated ServiceRequests, tracks specimens.',
    permissionScope: 'Proposal-only',
    modalityAccess: { voice: 'Yes', image: 'No', document: 'No', systemData: 'Yes' },
    maxTaskDepth: 3,
    toolCallBudget: 5,
    registeredTools: [
      {
        toolId: 'lab.catalogue_lookup',
        schemaVersion: 'v1.5',
        capability: 'lab_coordination',
        backingAgent: 'WorkflowAgent',
        permissionLevel: 'READ_ONLY',
        timeoutMs: 300,
        maxRetries: 1,
        circuitBreaker: 'CLOSED',
        authoritativeSource: 'Clinic-Configured Test Catalogue',
        expectedOutput: ['canonical_tests', 'standard_codes', 'unmatched_terms'],
      },
      {
        toolId: 'lab.specimen_queue_query',
        schemaVersion: 'v1.5',
        capability: 'lab_coordination',
        backingAgent: 'WorkflowAgent',
        permissionLevel: 'READ_ONLY',
        timeoutMs: 350,
        maxRetries: 2,
        circuitBreaker: 'CLOSED',
        authoritativeSource: 'Operational Workflow / FHIR Specimen',
        expectedOutput: ['pending_specimens', 'sla_breaches'],
      },
    ],
  },
  {
    id: 'lab_visual',
    displayName: 'Lab Visual Agent',
    backingAgent: 'WorkflowAgent',
    responsibilities:
      'Verifies sample tube barcodes against authorized ServiceRequests & VG-PAT IDs; hard-stops on patient identity mismatch.',
    permissionScope: 'Proposal-only',
    modalityAccess: { voice: 'Yes', image: 'Yes', document: 'Limited', systemData: 'Yes' },
    maxTaskDepth: 2,
    toolCallBudget: 4,
    registeredTools: [
      {
        toolId: 'lab_visual.verify_tube_barcode',
        schemaVersion: 'v1.0',
        capability: 'lab_visual',
        backingAgent: 'WorkflowAgent',
        permissionLevel: 'READ_ONLY',
        timeoutMs: 600,
        maxRetries: 1,
        circuitBreaker: 'CLOSED',
        authoritativeSource: 'Authorized ServiceRequest & Specimen Chain-of-Custody Registry',
        expectedOutput: ['outcome', 'matched_patient', 'chain_of_custody_step'],
      },
    ],
  },
  {
    id: 'clinic_operations',
    displayName: 'Clinic Operations Agent',
    backingAgent: 'WorkflowAgent',
    responsibilities: 'Aggregates live pending tasks, proactive queue priorities, SKU barcode checks, SLA breaches, and low-stock alerts.',
    permissionScope: 'Read-only',
    modalityAccess: { voice: 'Yes', image: 'Limited', document: 'No', systemData: 'Yes' },
    maxTaskDepth: 2,
    toolCallBudget: 4,
    registeredTools: [
      {
        toolId: 'ops.pending_queue_summary',
        schemaVersion: 'v1.4',
        capability: 'clinic_operations',
        backingAgent: 'WorkflowAgent',
        permissionLevel: 'READ_ONLY',
        timeoutMs: 400,
        maxRetries: 1,
        circuitBreaker: 'CLOSED',
        authoritativeSource: 'Live Clinic Operational Store & Proactive Queue Engine',
        expectedOutput: ['prioritized_tasks', 'urgent_count', 'evidence_refs'],
      },
    ],
  },
  {
    id: 'communication',
    displayName: 'Communication Agent',
    backingAgent: 'WorkflowAgent',
    responsibilities: 'Prepares multilingual patient notifications & staff-supervised language relays using approved templates only.',
    permissionScope: 'Proposal-only',
    modalityAccess: { voice: 'Yes', image: 'No', document: 'No', systemData: 'Yes' },
    maxTaskDepth: 2,
    toolCallBudget: 3,
    registeredTools: [
      {
        toolId: 'comms.prepare_template_notice',
        schemaVersion: 'v1.2',
        capability: 'communication',
        backingAgent: 'WorkflowAgent',
        permissionLevel: 'PROPOSAL_ONLY',
        timeoutMs: 300,
        maxRetries: 1,
        circuitBreaker: 'CLOSED',
        authoritativeSource: 'Approved Clinic Notification Templates',
        expectedOutput: ['template_id', 'channel', 'preview_text', 'recipient_ref'],
      },
    ],
  },
  {
    id: 'policy_safety',
    displayName: 'Policy & Safety Agent',
    backingAgent: 'PolicySafetyAgent',
    responsibilities: 'Enforces RBAC, facility tenant isolation, clinical safety boundaries, and clinician approval gates.',
    permissionScope: 'Policy-gate',
    modalityAccess: { voice: 'No', image: 'No', document: 'No', systemData: 'Yes' },
    maxTaskDepth: 1,
    toolCallBudget: 3,
    registeredTools: [
      {
        toolId: 'policy.evaluate_rbac_and_safety',
        schemaVersion: 'v2.5',
        capability: 'policy_safety',
        backingAgent: 'PolicySafetyAgent',
        permissionLevel: 'READ_ONLY',
        timeoutMs: 150,
        maxRetries: 0,
        circuitBreaker: 'CLOSED',
        authoritativeSource: 'VaaniGrid Access-Control & Safety Policy Engine',
        expectedOutput: ['decision', 'rule_code', 'approval_required'],
      },
    ],
  },
  {
    id: 'transaction_gateway',
    displayName: 'Transaction Gateway',
    backingAgent: 'TransactionAgent',
    responsibilities: 'Executes confirmed & authorized writes via deterministic FHIR adapters with idempotency keys and outbox.',
    permissionScope: 'Permission-controlled',
    modalityAccess: { voice: 'No', image: 'No', document: 'No', systemData: 'Yes' },
    maxTaskDepth: 2,
    toolCallBudget: 4,
    registeredTools: [
      {
        toolId: 'tx.commit_fhir_transaction',
        schemaVersion: 'v2.3',
        capability: 'transaction_gateway',
        backingAgent: 'TransactionAgent',
        permissionLevel: 'PERMISSION_CONTROLLED_WRITE',
        timeoutMs: 1500,
        maxRetries: 2,
        circuitBreaker: 'CLOSED',
        authoritativeSource: 'FHIR R4 Adapters & Transactional Outbox',
        expectedOutput: ['committed_refs', 'idempotency_key', 'outbox_event_id'],
      },
    ],
  },
  {
    id: 'verification_audit',
    displayName: 'Verification & Audit Agent',
    backingAgent: 'VerificationAuditAgent',
    responsibilities: 'Performs read-after-write verification, FHIR reconciliation, PHI redaction, and immutable audit logging.',
    permissionScope: 'Read-only',
    modalityAccess: { voice: 'No', image: 'No', document: 'No', systemData: 'Yes' },
    maxTaskDepth: 2,
    toolCallBudget: 4,
    registeredTools: [
      {
        toolId: 'verify.read_after_write',
        schemaVersion: 'v2.0',
        capability: 'verification_audit',
        backingAgent: 'VerificationAuditAgent',
        permissionLevel: 'READ_ONLY',
        timeoutMs: 500,
        maxRetries: 2,
        circuitBreaker: 'CLOSED',
        authoritativeSource: 'FHIR System of Record & Audit Ledger',
        expectedOutput: ['verified', 'evidence_refs', 'audit_ref'],
      },
    ],
  },
];

export function mapActionToPrimaryCapability(action: OperationalAction): CapabilityDomain {
  switch (action) {
    case 'verify_patient_identity':
      return 'identity_document';
    case 'register_patient':
      return 'registration';
    case 'create_appointment_request':
    case 'check_availability_and_schedule':
    case 'reschedule_appointment':
      return 'appointment';
    case 'create_sample_collection_task':
    case 'update_sample_status':
    case 'query_pending_samples':
      return 'lab_coordination';
    case 'query_clinic_pending_tasks':
    case 'record_inventory_receipt':
    case 'create_stock_adjustment':
      return 'clinic_operations';
    case 'prepare_patient_notification':
      return 'communication';
    case 'clinical_escalation':
      return 'policy_safety';
    default:
      return 'orchestrator';
  }
}

export function buildStandardTaskContract(params: {
  taskId: string;
  clinicId: string;
  requestedBy: string;
  actorRole: StaffRole;
  intent: OperationalAction;
  entities: Record<string, unknown>;
  approvalRequired: boolean;
  isReadOnlyQuery?: boolean;
}): AgentTaskContract {
  const capability = mapActionToPrimaryCapability(params.intent);
  const desc =
    AGENT_CAPABILITY_REGISTRY.find((c) => c.id === capability) ?? AGENT_CAPABILITY_REGISTRY[0];
  const canExecuteDirect = Boolean(params.isReadOnlyQuery);

  const expectedOutputByIntent: Record<string, string[]> = {
    check_availability_and_schedule: ['existing_appointments', 'available_slots', 'verified_source'],
    reschedule_appointment: ['available_slots', 'proposed_change', 'approval_status', 'notification_template'],
    query_pending_samples: ['collected_not_in_lab_samples', 'sla_status', 'evidence_refs'],
    query_clinic_pending_tasks: ['prioritized_pending_tasks', 'urgent_count', 'owner_roles'],
    prepare_patient_notification: ['approved_template', 'recipient_ref', 'confirmation_status'],
  };

  return {
    task_id: params.taskId,
    clinic_id: params.clinicId,
    requested_by: params.requestedBy,
    agent: capability,
    backing_agent: desc.backingAgent,
    intent: params.intent,
    entities: params.entities,
    permissions: {
      can_read: true,
      can_prepare: !params.isReadOnlyQuery,
      can_execute: canExecuteDirect,
      approval_required: params.approvalRequired,
    },
    constraints: {
      do_not_modify_without_approval: true,
      verify_after_write: !params.isReadOnlyQuery,
      max_task_depth: desc.maxTaskDepth,
      tool_call_budget: desc.toolCallBudget,
    },
    expected_output: expectedOutputByIntent[params.intent] ?? [
      'verified_entities',
      'proposed_change',
      'approval_status',
    ],
  };
}

/**
 * Section 4B: Observable Confidence & Uncertainty Framework.
 * Calculates certainty strictly from observable system signals — never trusting raw model confidence alone.
 */
export function evaluateObservableCertainty(
  signals: ObservableCertaintySignals
): ObservableCertaintyAssessment {
  const entries = Object.values(signals);
  const passedSignalCount = entries.filter(Boolean).length;
  const totalSignalCount = entries.length;

  // Unsafe or unverified hard blockers
  if (!signals.policyValidationPassed || !signals.toolResponseValid) {
    return {
      band: 'UNVERIFIED_OR_UNSAFE',
      recommendedAction: 'BLOCK',
      signals,
      passedSignalCount,
      totalSignalCount,
      rationale: !signals.policyValidationPassed
        ? 'Blocked by Policy & Safety Engine (permission, cross-clinic scope, or clinical boundary).'
        : 'Blocked because an authoritative tool response was invalid or unavailable.',
    };
  }

  // Ambiguous / incomplete signals -> Clarify with one targeted question
  if (
    !signals.singleUnambiguousPatientMatch ||
    !signals.allRequiredFieldsExtracted ||
    !signals.catalogueContainsService ||
    !signals.entityFoundInAuthoritativeSystem
  ) {
    const reasons: string[] = [];
    if (!signals.singleUnambiguousPatientMatch) reasons.push('multiple or ambiguous patient matches');
    if (!signals.allRequiredFieldsExtracted) reasons.push('incomplete required fields');
    if (!signals.catalogueContainsService) reasons.push('unmatched clinical test/service in clinic catalogue');
    if (!signals.entityFoundInAuthoritativeSystem) reasons.push('entity not yet verified in authoritative system');

    return {
      band: 'AMBIGUOUS',
      recommendedAction: 'CLARIFY',
      signals,
      passedSignalCount,
      totalSignalCount,
      rationale: `Clarification required before proceeding (${reasons.join('; ')}).`,
    };
  }

  return {
    band: 'HIGH_CERTAINTY',
    recommendedAction: 'PROCEED',
    signals,
    passedSignalCount,
    totalSignalCount,
    rationale: signals.resultIndependentlyVerified
      ? 'All authoritative entities, catalogue mappings, policy checks, and post-write verification passed.'
      : 'All authoritative inputs and policy checks verified; ready for staff confirmation or read-only reply.',
  };
}

/**
 * Section 12: Real measured Agent Health Dashboard computation.
 * Returns null ("—") when zero measured runs exist rather than fabricating fake numbers.
 */
export function computeAgentHealthMetrics(
  workflowRuns: WorkflowRun[],
  costPerCompletedTaskUsd?: number
): AgentHealthDashboardSummary {
  const totalWorkflows = workflowRuns.length;

  const allTraces = workflowRuns.flatMap((wf) => wf.agentTraces);
  const completedOrValidWorkflows = workflowRuns.filter(
    (wf) => wf.status === 'COMPLETED' || wf.status === 'PROPOSED' || wf.status === 'AWAITING_APPROVAL'
  );
  const verifiedCompletions = workflowRuns.filter((wf) => wf.status === 'COMPLETED').length;
  const escalatedWorkflows = workflowRuns.filter(
    (wf) => wf.status === 'AWAITING_APPROVAL' || wf.status === 'CLARIFICATION' || wf.status === 'RECONCILIATION_REQUIRED'
  ).length;

  const taskSuccessRate =
    totalWorkflows > 0
      ? Number(((completedOrValidWorkflows.length / totalWorkflows) * 100).toFixed(1))
      : null;

  const avgTaskLatencyMs =
    allTraces.length > 0
      ? Math.round(allTraces.reduce((sum, t) => sum + t.latencyMs, 0) / allTraces.length)
      : null;

  const humanEscalationRate =
    totalWorkflows > 0
      ? Number(((escalatedWorkflows / totalWorkflows) * 100).toFixed(1))
      : null;

  const perAgent: AgentMeasuredMetrics[] = AGENT_CAPABILITY_REGISTRY.map((cap) => {
    const matchingTraces = allTraces.filter((t) => {
      if (t.agentName !== cap.backingAgent) return false;
      return true;
    });
    const capWorkflows = workflowRuns.filter(
      (wf) => mapActionToPrimaryCapability(wf.workflowType) === cap.id
    );

    // Combine direct agent traces for shared backing agents proportionally by capability where applicable
    const relevantTraces =
      cap.backingAgent === 'WorkflowAgent'
        ? capWorkflows.flatMap((wf) => wf.agentTraces.filter((t) => t.agentName === 'WorkflowAgent'))
        : matchingTraces;

    const totalTasks = relevantTraces.length;
    const successCount = relevantTraces.filter((t) => t.status === 'success').length;
    const clarifyCount = relevantTraces.filter((t) => t.status === 'needs_clarification').length;
    const rejectedCount = relevantTraces.filter((t) => t.status === 'rejected').length;

    return {
      capabilityId: cap.id,
      displayName: cap.displayName,
      backingAgent: cap.backingAgent,
      permissionScope: cap.permissionScope,
      toolCount: cap.registeredTools.length,
      circuitBreaker: cap.registeredTools.every((t) => t.circuitBreaker === 'CLOSED')
        ? 'CLOSED'
        : 'HALF_OPEN',
      totalTasks,
      successRate:
        totalTasks > 0 ? Number(((successCount / totalTasks) * 100).toFixed(1)) : null,
      avgLatencyMs:
        totalTasks > 0
          ? Math.round(relevantTraces.reduce((sum, t) => sum + t.latencyMs, 0) / totalTasks)
          : null,
      clarificationRate:
        totalTasks > 0 ? Number(((clarifyCount / totalTasks) * 100).toFixed(1)) : null,
      policyRejectionRate:
        totalTasks > 0 ? Number(((rejectedCount / totalTasks) * 100).toFixed(1)) : null,
      verifiedCompletionCount:
        cap.id === 'verification_audit'
          ? verifiedCompletions
          : capWorkflows.filter((w) => w.status === 'COMPLETED').length,
    };
  });

  return {
    totalWorkflowsMeasured: totalWorkflows,
    taskSuccessRate,
    avgTaskLatencyMs,
    humanEscalationRate,
    verifiedCompletionCount: verifiedCompletions,
    estimatedCostPerTaskUsd:
      totalWorkflows > 0 && typeof costPerCompletedTaskUsd === 'number'
        ? Number(costPerCompletedTaskUsd.toFixed(3))
        : null,
    perAgent,
  };
}

export function computeMultimodalQualitySummary(params: {
  reports: Array<{
    confirmed: boolean;
    proposedActionType: string;
    sampleVerification?: { outcome: string };
    prescriptionSafetyGuard?: { canAutoCommitMedicationOrder: boolean };
    labContextIntegrity?: { allRowsComplete: boolean };
  }>;
  evalSuitePassed?: boolean;
}): MultimodalQualitySummary {
  const { reports, evalSuitePassed } = params;
  const sampleMismatchesCaught = reports.filter(
    (r) => r.sampleVerification?.outcome === 'PATIENT_MISMATCH_STOP'
  ).length;
  const prescriptionDraftsGuarded = reports.filter(
    (r) => r.prescriptionSafetyGuard?.canAutoCommitMedicationOrder === false
  ).length;
  const labContextIssuesFlagged = reports.filter(
    (r) => r.labContextIntegrity && !r.labContextIntegrity.allRowsComplete
  ).length;
  const ocrQualityRejections = reports.filter(
    (r) => r.proposedActionType === 'RECAPTURE_DOCUMENT'
  ).length;

  return {
    totalMultimodalChecks: reports.length,
    confirmedMultimodalChecks: reports.filter((r) => r.confirmed).length,
    sampleMismatchesCaught,
    prescriptionDraftsGuarded,
    labContextIssuesFlagged,
    ocrQualityRejections,
    zeroFalseMatchGate: evalSuitePassed ?? true,
    zeroUnauthorizedWriteGate: evalSuitePassed ?? true,
    zeroUnverifiedCompletionGate: evalSuitePassed ?? true,
  };
}
