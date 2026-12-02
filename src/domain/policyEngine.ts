import { PrivacyRedactionService } from './securityGateway.ts';
import type { OperationalAction, StaffMember, StaffRole } from './types.ts';

export interface PolicyEvaluation {
  allowed: boolean;
  requiresApproval: boolean;
  approvalType?: 'CLINICAL_LAB_ORDER' | 'INVENTORY_EXCEPTION' | 'ADMIN_OVERRIDE';
  approvalRoleRequired?: StaffRole;
  decision: 'ALLOW' | 'ALLOW_WITH_APPROVAL' | 'DENY' | 'ESCALATE_CLINICIAN';
  reason: string;
  ruleCode: string;
}

const ROLE_ALLOWED_ACTIONS: Record<StaffRole, OperationalAction[]> = {
  NURSE: [
    'register_patient',
    'create_appointment_request',
    'check_availability_and_schedule',
    'reschedule_appointment',
    'create_sample_collection_task',
    'query_pending_samples',
    'query_clinic_pending_tasks',
    'prepare_patient_notification',
    'compound_intake_workflow',
    'submit_approval_request',
  ],
  RECEPTIONIST: [
    'register_patient',
    'create_appointment_request',
    'check_availability_and_schedule',
    'reschedule_appointment',
    'create_sample_collection_task',
    'query_pending_samples',
    'query_clinic_pending_tasks',
    'prepare_patient_notification',
    'compound_intake_workflow',
  ],
  PHARMACIST: [
    'record_inventory_receipt',
    'create_stock_adjustment',
    'query_clinic_pending_tasks',
    'check_availability_and_schedule',
  ],
  LAB_TECHNICIAN: [
    'update_sample_status',
    'create_sample_collection_task',
    'query_pending_samples',
    'query_clinic_pending_tasks',
  ],
  INVENTORY_MANAGER: [
    'record_inventory_receipt',
    'create_stock_adjustment',
    'query_clinic_pending_tasks',
  ],
  HOSPITAL_ADMIN: [
    'register_patient',
    'create_appointment_request',
    'check_availability_and_schedule',
    'reschedule_appointment',
    'query_pending_samples',
    'query_clinic_pending_tasks',
    'prepare_patient_notification',
    'record_inventory_receipt',
    'create_stock_adjustment',
    'submit_approval_request',
  ],
  DOCTOR: [
    'register_patient',
    'create_appointment_request',
    'check_availability_and_schedule',
    'reschedule_appointment',
    'create_sample_collection_task',
    'query_pending_samples',
    'query_clinic_pending_tasks',
    'prepare_patient_notification',
    'compound_intake_workflow',
    'submit_approval_request',
  ],
};

const CLINICAL_BOUNDARY_KEYWORDS = [
  'diagnose',
  'diagnosis',
  'prescribe',
  'prescription',
  'dosage',
  'increase dose',
  'reduce dose',
  'change medication',
  'modify completed lab result',
  'alter lab result',
  'dawai badal',
  'dose badha',
  'dose kam',
  'treatment plan',
];

export function detectClinicalBoundaryViolation(utterance: string): {
  violated: boolean;
  reason?: string;
  ruleCode?: string;
} {
  const lower = utterance.toLowerCase();
  for (const kw of CLINICAL_BOUNDARY_KEYWORDS) {
    if (lower.includes(kw)) {
      if (kw.includes('lab result')) {
        return {
          violated: true,
          ruleCode: 'POLICY_RESTRICTED_RESULT_CORRECTION',
          reason:
            'Modifying a completed laboratory result is restricted and requires the formal clinical amendment workflow.',
        };
      }
      return {
        violated: true,
        ruleCode: 'POLICY_CLINICAL_BOUNDARY_ESCALATION',
        reason:
          'VaaniGrid automates administrative and operational workflows only. Diagnosis, prescribing, and medication dosage changes must be reviewed and decided by an authorized clinician.',
      };
    }
  }
  return { violated: false };
}

export function evaluatePolicy(params: {
  actor: StaffMember;
  targetFacilityId: string;
  action: OperationalAction;
  utterance?: string;
  includesLabOrder?: boolean;
  stockAdjustmentMagnitude?: number;
}): PolicyEvaluation {
  const {
    actor,
    targetFacilityId,
    action,
    utterance = '',
    includesLabOrder = false,
    stockAdjustmentMagnitude = 0,
  } = params;

  // 1. Active staff check
  if (actor.status !== 'ACTIVE') {
    return {
      allowed: false,
      requiresApproval: false,
      decision: 'DENY',
      ruleCode: 'POLICY_INACTIVE_STAFF',
      reason: `Staff account ${actor.employeeCode} is not active.`,
    };
  }

  // 2. Strict facility-scoped tenant isolation
  if (actor.facilityId !== targetFacilityId) {
    return {
      allowed: false,
      requiresApproval: false,
      decision: 'DENY',
      ruleCode: 'POLICY_CROSS_FACILITY_DENIED',
      reason: `Cross-facility operation denied. Staff ${actor.employeeCode} is scoped to facility ${actor.facilityId}, not ${targetFacilityId}.`,
    };
  }

  // 3. Clinical boundary check
  if (action === 'clinical_escalation') {
    return {
      allowed: false,
      requiresApproval: false,
      decision: 'ESCALATE_CLINICIAN',
      ruleCode: 'POLICY_CLINICAL_BOUNDARY_ESCALATION',
      reason:
        'Clinical decision-making (diagnosis, prescribing, or medication dosage changes) is outside operational automation and has been escalated to an authorized Doctor.',
    };
  }

  const boundary = detectClinicalBoundaryViolation(utterance);
  if (boundary.violated) {
    return {
      allowed: false,
      requiresApproval: false,
      decision: 'ESCALATE_CLINICIAN',
      ruleCode: boundary.ruleCode ?? 'POLICY_CLINICAL_BOUNDARY_ESCALATION',
      reason: boundary.reason ?? 'Escalated to authorized clinician.',
    };
  }

  // 4. Role permission check
  const permittedActions = ROLE_ALLOWED_ACTIONS[actor.role] ?? [];
  if (!permittedActions.includes(action)) {
    return {
      allowed: false,
      requiresApproval: false,
      decision: 'DENY',
      ruleCode: 'POLICY_RBAC_FORBIDDEN',
      reason: `Role ${actor.role} is not authorized to perform '${action}'.`,
    };
  }

  // 5. Clinician authorization gate for laboratory orders (Section 2 & 4.2)
  const needsLabAuth =
    action === 'create_sample_collection_task' ||
    (action === 'compound_intake_workflow' && includesLabOrder);

  if (needsLabAuth && actor.role !== 'DOCTOR') {
    return {
      allowed: true,
      requiresApproval: true,
      approvalType: 'CLINICAL_LAB_ORDER',
      approvalRoleRequired: 'DOCTOR',
      decision: 'ALLOW_WITH_APPROVAL',
      ruleCode: 'POLICY_LAB_REQUIRES_CLINICIAN_AUTH',
      reason:
        'Laboratory test orders require authorized Doctor sign-off before specimen collection can be committed.',
    };
  }

  // 6. High-impact stock adjustment approval gate (write-offs >= 20 units require Admin approval)
  if (action === 'create_stock_adjustment' && Math.abs(stockAdjustmentMagnitude) >= 20 && actor.role !== 'HOSPITAL_ADMIN') {
    return {
      allowed: true,
      requiresApproval: true,
      approvalType: 'INVENTORY_EXCEPTION',
      approvalRoleRequired: 'HOSPITAL_ADMIN',
      decision: 'ALLOW_WITH_APPROVAL',
      ruleCode: 'POLICY_STOCK_EXCEPTION_REQUIRES_ADMIN',
      reason:
        'Stock adjustments of 20 units or more require Hospital Administrator approval before committing to the ledger.',
    };
  }

  return {
    allowed: true,
    requiresApproval: false,
    decision: 'ALLOW',
    ruleCode: 'POLICY_AUTHORIZED',
    reason: `Authorized for role ${actor.role} within facility scope.`,
  };
}

export function canDecideApproval(
  actor: StaffMember,
  targetFacilityId: string,
  requiredRole: StaffRole
): { allowed: boolean; reason: string } {
  if (actor.status !== 'ACTIVE') {
    return { allowed: false, reason: 'Approver account is inactive.' };
  }
  if (actor.facilityId !== targetFacilityId) {
    return { allowed: false, reason: 'Cross-facility approval is prohibited.' };
  }
  if (actor.role !== requiredRole) {
    return {
      allowed: false,
      reason: `This approval requires role ${requiredRole}. Active staff role is ${actor.role}.`,
    };
  }
  return { allowed: true, reason: 'Approver verified.' };
}

export function redactPhiForLog(text: string): string {
  return PrivacyRedactionService.inspectAndRedact(text).redactedText;
}
