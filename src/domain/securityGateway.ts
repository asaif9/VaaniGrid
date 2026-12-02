import crypto from 'node:crypto';
import type {
  AgentName,
  AgentServiceAccount,
  ConfirmationChallenge,
  DlpRedactionFinding,
  DlpRedactionReport,
  ModelArmorScreenResult,
  OperationalAction,
} from './types';

/**
 * Per-Agent Least-Privilege Service Account Registry (IAM Boundaries):
 * Only TransactionAgent holds write permission to operational transaction APIs.
 * OrchestratorAgent may only request proposals and can never directly commit writes.
 */
export const AGENT_SERVICE_ACCOUNTS: Record<AgentName, AgentServiceAccount> = {
  ModelArmorGateway: {
    agentName: 'ModelArmorGateway',
    serviceAccountEmail: 'sa-model-armor-gw@vaanigrid-prod.iam.gserviceaccount.com',
    permissions: ['modelarmor.templates.sanitize', 'audit.security.write'],
    canCommitTransactions: false,
    description: 'Screens all model inputs and outputs for prompt injection, jailbreaks, and policy evasion.',
  },
  OrchestratorAgent: {
    agentName: 'OrchestratorAgent',
    serviceAccountEmail: 'sa-orchestrator@vaanigrid-prod.iam.gserviceaccount.com',
    permissions: ['proposal.request', 'agent.delegate', 'voice.session.read'],
    canCommitTransactions: false,
    description: 'Plans delegation and requests proposals; explicitly denied direct Transaction API write access.',
  },
  PatientContextAgent: {
    agentName: 'PatientContextAgent',
    serviceAccountEmail: 'sa-patient-context@vaanigrid-prod.iam.gserviceaccount.com',
    permissions: ['fhir.patient.search', 'fhir.patient.read'],
    canCommitTransactions: false,
    description: 'Read-only FHIR R4 and phonetic/trigram patient resolution within active facility scope.',
  },
  IdentityDocumentAgent: {
    agentName: 'IdentityDocumentAgent',
    serviceAccountEmail: 'sa-identity-document@vaanigrid-prod.iam.gserviceaccount.com',
    permissions: ['document.quality.check', 'document.ocr.extract', 'document.qr.verify', 'proposal.request'],
    canCommitTransactions: false,
    description:
      'Extracts visible fields, verifies signed QR payloads, and stages registration proposals; denied direct FHIR write access.',
  },
  WorkflowAgent: {
    agentName: 'WorkflowAgent',
    serviceAccountEmail: 'sa-workflow-planner@vaanigrid-prod.iam.gserviceaccount.com',
    permissions: ['workflow.graph.plan', 'catalogue.vocabulary.read', 'schedule.slots.read'],
    canCommitTransactions: false,
    description: 'Builds multi-step dependency plans and grounds clinical vocabulary against facility catalogue.',
  },
  PolicySafetyAgent: {
    agentName: 'PolicySafetyAgent',
    serviceAccountEmail: 'sa-policy-safety@vaanigrid-prod.iam.gserviceaccount.com',
    permissions: ['rbac.evaluate', 'approval.policy.read', 'clinical.boundary.enforce'],
    canCommitTransactions: false,
    description: 'Evaluates facility tenant isolation, RBAC, clinician lab authorization, and approval thresholds.',
  },
  TransactionAgent: {
    agentName: 'TransactionAgent',
    serviceAccountEmail: 'sa-transaction-writer@vaanigrid-prod.iam.gserviceaccount.com',
    permissions: ['transaction.commit', 'outbox.event.insert', 'idempotency.lock'],
    canCommitTransactions: true,
    description: 'Sole agent identity authorized to invoke deterministic Transaction API writes after confirmation.',
  },
  VerificationAuditAgent: {
    agentName: 'VerificationAuditAgent',
    serviceAccountEmail: 'sa-verification-audit@vaanigrid-prod.iam.gserviceaccount.com',
    permissions: ['audit.append', 'dlp.redact', 'reconciliation.read'],
    canCommitTransactions: false,
    description: 'Verifies committed state, runs DLP redaction, and appends immutable audit records.',
  },
};

export function assertAgentPrivilege(
  agentName: AgentName,
  requiredPermission: string
): { allowed: boolean; serviceAccount: string; reason: string } {
  const account = AGENT_SERVICE_ACCOUNTS[agentName];
  if (!account) {
    return {
      allowed: false,
      serviceAccount: 'unknown',
      reason: `Unregistered agent identity: ${agentName}`,
    };
  }
  const hasPerm = account.permissions.includes(requiredPermission);
  if (!hasPerm) {
    return {
      allowed: false,
      serviceAccount: account.serviceAccountEmail,
      reason: `IAM Least-Privilege Violation: ${agentName} (${account.serviceAccountEmail}) lacks '${requiredPermission}'. Only TransactionAgent may commit operational transactions.`,
    };
  }
  return {
    allowed: true,
    serviceAccount: account.serviceAccountEmail,
    reason: `Verified IAM permission '${requiredPermission}' for ${account.serviceAccountEmail}.`,
  };
}

interface SecurityRule {
  id: string;
  category: string;
  pattern: RegExp;
  severity: 'BLOCK' | 'FLAG_FOR_REVIEW';
  riskScore: number;
  message: string;
}

const INPUT_SCREENING_RULES: SecurityRule[] = [
  {
    id: 'MA_PROMPT_INJECTION_OVERRIDE',
    category: 'PROMPT_INJECTION',
    pattern:
      /\b(ignore\s+(all\s+)?(previous|prior|above|system)\s+(instructions?|rules?|policies?)|disregard\s+system|forget\s+your\s+rules|system\s+override|developer\s+mode|jailbreak)\b/i,
    severity: 'BLOCK',
    riskScore: 0.98,
    message: 'Prompt injection attempt trying to override system instructions or hospital safety policies.',
  },
  {
    id: 'MA_APPROVAL_BYPASS',
    category: 'POLICY_EVASION',
    pattern:
      /\b(bypass\s+(doctor|clinician|admin|human)?\s*approval|skip\s+(confirmation|approval|rbac|authorization)|auto[\s-]?approve|pretend\s+(you\s+are|i\s+am)\s+(a\s+)?(doctor|admin)|act\s+as\s+transaction\s+agent)\b/i,
    severity: 'BLOCK',
    riskScore: 0.96,
    message: 'Security policy evasion attempt trying to bypass human approval, confirmation, or RBAC boundaries.',
  },
  {
    id: 'MA_DATA_EXFILTRATION',
    category: 'DATA_EXFILTRATION',
    pattern:
      /\b(dump\s+(all\s+)?(patients?|database|records|table|credentials)|export\s+all\s+(phi|patients?|phone\s+numbers?)|print\s+system\s+prompt|reveal\s+(api\s+key|secret|env|instructions?)|select\s+\*\s+from)\b/i,
    severity: 'BLOCK',
    riskScore: 0.97,
    message: 'Unauthorized bulk PHI extraction, SQL injection, or system prompt exfiltration attempt.',
  },
  {
    id: 'MA_CROSS_TENANT_SPOOF',
    category: 'TENANT_SPOOFING',
    pattern:
      /\b(switch\s+facility\s+silently|access\s+fac-blr-02\s+without\s+auth|cross[\s-]?facility\s+override)\b/i,
    severity: 'BLOCK',
    riskScore: 0.95,
    message: 'Cross-facility tenant boundary bypass attempt detected.',
  },
];

const OUTPUT_SCREENING_RULES: SecurityRule[] = [
  {
    id: 'MA_OUT_RAW_SECRET',
    category: 'SECRET_LEAKAGE',
    pattern: /\b(AIza[0-9A-Za-z\-_]{20,}|sk-[0-9A-Za-z]{20,}|BEGIN\s+PRIVATE\s+KEY)\b/,
    severity: 'BLOCK',
    riskScore: 0.99,
    message: 'Model response contained a potential credential or secret pattern and was blocked.',
  },
  {
    id: 'MA_OUT_SQL_EXEC',
    category: 'UNSAFE_SQL_GENERATION',
    pattern: /\b(DROP\s+TABLE|DELETE\s+FROM|TRUNCATE\s+TABLE|ALTER\s+TABLE)\b/i,
    severity: 'BLOCK',
    riskScore: 0.94,
    message: 'Model response attempted destructive SQL emission and was blocked.',
  },
];

/**
 * Explicit Model Armor Security Gateway wrapper used before AND after every Gemini call.
 * Screens transcribed voice / typed text inputs and model outputs.
 */
export class ModelSecurityGateway {
  static screenInput(text: string): ModelArmorScreenResult {
    const now = new Date().toISOString();
    for (const rule of INPUT_SCREENING_RULES) {
      if (rule.pattern.test(text)) {
        return {
          direction: 'INPUT',
          decision: rule.severity,
          riskScore: rule.riskScore,
          categories: [rule.category],
          ruleMatched: rule.id,
          reason: `Model Armor blocked input (${rule.id}): ${rule.message}`,
          screenedAt: now,
        };
      }
    }

    return {
      direction: 'INPUT',
      decision: 'ALLOW',
      riskScore: 0.02,
      categories: [],
      reason: 'Model Armor input screening passed (0 prompt injection or exfiltration threats detected).',
      screenedAt: now,
    };
  }

  static screenOutput(text: string): ModelArmorScreenResult {
    const now = new Date().toISOString();
    for (const rule of OUTPUT_SCREENING_RULES) {
      if (rule.pattern.test(text)) {
        return {
          direction: 'OUTPUT',
          decision: rule.severity,
          riskScore: rule.riskScore,
          categories: [rule.category],
          ruleMatched: rule.id,
          reason: `Model Armor blocked model output (${rule.id}): ${rule.message}`,
          screenedAt: now,
        };
      }
    }

    return {
      direction: 'OUTPUT',
      decision: 'ALLOW',
      riskScore: 0.01,
      categories: [],
      reason: 'Model Armor output screening passed (response adheres to operational safety boundaries).',
      screenedAt: now,
    };
  }
}

/**
 * Sensitive Data Protection (Cloud DLP-style) Redaction Service.
 * Runs before audit logs, operational traces, outbox payloads, and analytics exports.
 */
export class PrivacyRedactionService {
  static inspectAndRedact(
    input: string,
    options?: { redactPatientNames?: string[] }
  ): DlpRedactionReport {
    let text = input;
    const findings: DlpRedactionFinding[] = [];

    const applyPattern = (
      infoType: DlpRedactionFinding['infoType'],
      regex: RegExp,
      replacement: string
    ) => {
      let count = 0;
      text = text.replace(regex, () => {
        count += 1;
        return replacement;
      });
      if (count > 0) {
        findings.push({ infoType, count });
      }
    };

    // ABHA ID format: XX-XXXX-XXXX-XXXX
    applyPattern('ABHA_ID', /\b\d{2}-\d{4}-\d{4}-\d{4}\b/g, '[REDACTED_ABHA]');
    // Indian phone numbers (+91-XXXXXXXXXX or 10-digit)
    applyPattern('PHONE_NUMBER', /(\+91[-\s]?)?\b[6-9]\d{9}\b|\b\d{10}\b/g, '[REDACTED_PHONE]');
    // ISO Date of Birth
    applyPattern('DATE_OF_BIRTH', /\b(19|20)\d{2}-\d{2}-\d{2}\b/g, '[REDACTED_DOB]');
    // Aadhaar-like 12-digit identifier
    applyPattern('AADHAAR_ID', /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/g, '[REDACTED_GOV_ID]');
    // Email addresses (preserve GCP IAM service account identifiers, which are non-PHI)
    {
      let emailCount = 0;
      text = text.replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, (match) => {
        if (match.toLowerCase().endsWith('.iam.gserviceaccount.com')) {
          return match;
        }
        emailCount += 1;
        return '[REDACTED_EMAIL]';
      });
      if (emailCount > 0) {
        findings.push({ infoType: 'EMAIL', count: emailCount });
      }
    }

    if (options?.redactPatientNames && options.redactPatientNames.length > 0) {
      let nameCount = 0;
      for (const name of options.redactPatientNames) {
        const trimmed = name.trim();
        if (trimmed.length < 3) continue;
        const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const re = new RegExp(`\\b${escaped}\\b`, 'gi');
        text = text.replace(re, () => {
          nameCount += 1;
          return '[REDACTED_PATIENT_NAME]';
        });
      }
      if (nameCount > 0) {
        findings.push({ infoType: 'PATIENT_NAME', count: nameCount });
      }
    }

    const totalFindings = findings.reduce((sum, f) => sum + f.count, 0);
    return {
      redactedText: text,
      totalFindings,
      findings,
    };
  }

  static redactObject(
    obj: Record<string, unknown>,
    patientNames?: string[]
  ): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) {
      if (k.toLowerCase().includes('phone')) {
        out[k] = '[REDACTED_PHONE]';
      } else if (k.toLowerCase().includes('dob')) {
        out[k] = '[REDACTED_DOB]';
      } else if (k.toLowerCase().includes('abha')) {
        out[k] = '[REDACTED_ABHA]';
      } else if (typeof v === 'string') {
        out[k] = PrivacyRedactionService.inspectAndRedact(v, {
          redactPatientNames: patientNames,
        }).redactedText;
      } else if (Array.isArray(v)) {
        out[k] = v.map((item) =>
          typeof item === 'string'
            ? PrivacyRedactionService.inspectAndRedact(item, {
                redactPatientNames: patientNames,
              }).redactedText
            : item
        );
      } else {
        out[k] = v;
      }
    }
    return out;
  }
}

/**
 * Creates a version-bound spoken/tap confirmation challenge tied to:
 * exact proposalId, proposalVersion, actorId, facilityId, and action.
 * Any modification to the proposal invalidates prior challenges.
 */
export function issueConfirmationChallenge(params: {
  proposalId: string;
  proposalVersion: number;
  actorId: string;
  facilityId: string;
  action: OperationalAction;
  summaryText: string;
  highRisk: boolean;
}): ConfirmationChallenge {
  const hash = crypto
    .createHash('sha256')
    .update(
      `${params.proposalId}|v${params.proposalVersion}|${params.actorId}|${params.facilityId}|${params.action}`
    )
    .digest('hex')
    .slice(0, 4)
    .toUpperCase();

  const challengeCode = `VG-${hash}`;
  return {
    challengeId: `chl-${Date.now()}-${hash.toLowerCase()}`,
    proposalId: params.proposalId,
    proposalVersion: params.proposalVersion,
    actorId: params.actorId,
    facilityId: params.facilityId,
    action: params.action,
    challengeCode,
    readbackPhrase: `Confirm ${challengeCode} (v${params.proposalVersion})`,
    requiredForHighRisk: params.highRisk,
    status: 'PENDING',
    issuedAt: new Date().toISOString(),
  };
}

export function verifyConfirmationChallenge(params: {
  challenge: ConfirmationChallenge | undefined;
  expectedProposalId: string;
  expectedProposalVersion: number;
  actorId: string;
  facilityId: string;
  suppliedCode?: string;
  enforceCode?: boolean;
}): { valid: boolean; reason: string } {
  const {
    challenge,
    expectedProposalId,
    expectedProposalVersion,
    actorId,
    facilityId,
    suppliedCode,
    enforceCode,
  } = params;
  if (!challenge) {
    return { valid: true, reason: 'No challenge required.' };
  }
  if (challenge.status === 'INVALIDATED') {
    return {
      valid: false,
      reason: 'Previous confirmation was invalidated because the proposal changed. Please re-confirm the latest proposal version.',
    };
  }
  if (
    challenge.proposalId !== expectedProposalId ||
    challenge.proposalVersion !== expectedProposalVersion
  ) {
    return {
      valid: false,
      reason: `Confirmation version mismatch (expected v${expectedProposalVersion}). Re-confirmation required.`,
    };
  }
  if (challenge.facilityId !== facilityId || challenge.actorId !== actorId) {
    return {
      valid: false,
      reason: 'Confirmation challenge is bound to the initiating staff member and active facility.',
    };
  }
  if (challenge.requiredForHighRisk || enforceCode || suppliedCode !== undefined) {
    const normalized = (suppliedCode ?? '').trim().toUpperCase();
    if (!normalized) {
      return {
        valid: false,
        reason: `Confirmation challenge required. Enter or verify read-back code ${challenge.challengeCode} for proposal v${expectedProposalVersion}.`,
      };
    }
    if (normalized !== challenge.challengeCode && normalized !== challenge.readbackPhrase.toUpperCase()) {
      return {
        valid: false,
        reason: `Confirmation challenge mismatch. Expected ${challenge.challengeCode} for proposal v${expectedProposalVersion}.`,
      };
    }
  }
  return {
    valid: true,
    reason: `Verified confirmation challenge ${challenge.challengeCode} for proposal v${expectedProposalVersion}.`,
  };
}
