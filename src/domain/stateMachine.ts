import { issueConfirmationChallenge } from './securityGateway.ts';
import type { TransactionProposal, WorkflowEvent, WorkflowRun, WorkflowState } from './types.ts';

export const ALLOWED_TRANSITIONS: Record<WorkflowState, WorkflowState[]> = {
  RECEIVED: ['UNDERSTANDING', 'REJECTED', 'CANCELLED', 'FAILED'],
  UNDERSTANDING: ['CLARIFICATION', 'VALIDATING', 'REJECTED', 'CANCELLED', 'FAILED'],
  CLARIFICATION: ['UNDERSTANDING', 'VALIDATING', 'PROPOSED', 'CANCELLED', 'FAILED'],
  VALIDATING: ['CLARIFICATION', 'PROPOSED', 'VERIFYING', 'REJECTED', 'CANCELLED', 'FAILED'],
  PROPOSED: ['PROPOSED', 'CLARIFICATION', 'USER_CONFIRMED', 'CANCELLED', 'REJECTED'],
  USER_CONFIRMED: ['AWAITING_APPROVAL', 'EXECUTING', 'PROPOSED', 'CANCELLED'],
  AWAITING_APPROVAL: ['EXECUTING', 'REJECTED', 'CANCELLED'],
  EXECUTING: ['VERIFYING', 'RECONCILIATION_REQUIRED', 'FAILED'],
  VERIFYING: ['COMPLETED', 'RECONCILIATION_REQUIRED', 'FAILED'],
  RECONCILIATION_REQUIRED: ['COMPLETED', 'FAILED'],
  COMPLETED: [],
  REJECTED: [],
  CANCELLED: [],
  FAILED: [],
};

export function canTransition(from: WorkflowState, to: WorkflowState): boolean {
  return ALLOWED_TRANSITIONS[from]?.includes(to) ?? false;
}

export function transitionWorkflow(
  workflow: WorkflowRun,
  nextState: WorkflowState,
  event: {
    eventType: string;
    actorType: 'STAFF' | 'AGENT' | 'SYSTEM';
    actorId: string;
    note: string;
  },
  expectedVersion?: number
): WorkflowRun {
  if (expectedVersion !== undefined && workflow.stateVersion !== expectedVersion) {
    throw new Error(
      `Optimistic lock conflict: expected version ${expectedVersion}, found ${workflow.stateVersion}`
    );
  }
  if (!canTransition(workflow.status, nextState)) {
    throw new Error(`Invalid workflow transition: ${workflow.status} -> ${nextState}`);
  }

  const now = new Date().toISOString();
  const nextEvent: WorkflowEvent = {
    id: `wfe-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    workflowId: workflow.id,
    fromState: workflow.status,
    toState: nextState,
    eventType: event.eventType,
    actorType: event.actorType,
    actorId: event.actorId,
    note: event.note,
    createdAt: now,
  };

  return {
    ...workflow,
    status: nextState,
    stateVersion: workflow.stateVersion + 1,
    events: [...workflow.events, nextEvent],
    updatedAt: now,
  };
}

/**
 * Non-negotiable safety invariant:
 * Speech interruption or proposal edit increments proposalVersion, invalidates any
 * previous confirmation challenge, rotates the idempotency key, and requires explicit
 * re-confirmation of the new proposal version.
 */
export function applyInterruptionCorrection(
  workflow: WorkflowRun,
  correction: {
    actorId: string;
    correctionUtterance: string;
    updatedChanges: Record<string, unknown>;
    updatedSummary: string;
    newSpokenReply: string;
  }
): WorkflowRun {
  if (!workflow.proposal) {
    throw new Error('Cannot apply interruption correction when no draft proposal exists.');
  }
  if (workflow.status !== 'PROPOSED' && workflow.status !== 'USER_CONFIRMED') {
    throw new Error(`Cannot interrupt workflow in terminal or locked state: ${workflow.status}`);
  }

  const nextProposalVersion = (workflow.proposal.proposalVersion ?? 1) + 1;
  const freshChallenge = issueConfirmationChallenge({
    proposalId: workflow.proposal.proposalId,
    proposalVersion: nextProposalVersion,
    actorId: workflow.initiatedBy,
    facilityId: workflow.facilityId,
    action: workflow.proposal.action,
    summaryText: correction.updatedSummary,
    highRisk: Boolean(workflow.proposal.confirmationChallenge?.requiredForHighRisk),
  });

  const updatedProposal: TransactionProposal = {
    ...workflow.proposal,
    proposalVersion: nextProposalVersion,
    proposedChanges: {
      ...workflow.proposal.proposedChanges,
      ...correction.updatedChanges,
    },
    summaryText: correction.updatedSummary,
    requiresUserConfirmation: true,
    // New idempotency key because payload & proposalVersion changed
    idempotencyKey: `${workflow.id}-v${nextProposalVersion}`,
    confirmationChallenge: freshChallenge,
  };

  const transitioned = transitionWorkflow(workflow, 'PROPOSED', {
    eventType: 'SPEECH_INTERRUPTION_CORRECTION',
    actorType: 'STAFF',
    actorId: correction.actorId,
    note: `Proposal bumped to v${nextProposalVersion}; prior confirmation invalidated and fresh challenge ${freshChallenge.challengeCode} issued.`,
  });

  return {
    ...transitioned,
    userConfirmed: false,
    proposal: updatedProposal,
    spokenReply: correction.newSpokenReply,
  };
}
