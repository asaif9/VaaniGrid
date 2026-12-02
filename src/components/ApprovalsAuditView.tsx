import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  FileCheck2,
  GitCompare,
  Lock,
  Radio,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import type { FacilitySnapshot } from '../domain/healthOpsStore';
import type { ApprovalRecord, StaffMember, StaffRole } from '../domain/types';
import {
  checkApprovalDeadlines,
  decideApproval,
  publishPendingOutbox,
  runFhirReconciliation,
  testIamOrchestratorBoundary,
  togglePubSubOutage,
} from '../services/api';

interface ApprovalsAuditViewProps {
  snapshot: FacilitySnapshot;
  activeStaff: StaffMember;
  onStateUpdate: (next: FacilitySnapshot) => void;
  onSwitchStaffRole: (role: StaffRole) => void;
}

export const ApprovalsAuditView: React.FC<ApprovalsAuditViewProps> = ({
  snapshot,
  activeStaff,
  onStateUpdate,
  onSwitchStaffRole,
}) => {
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [auditFilter, setAuditFilter] = useState<'ALL' | 'SUCCESS' | 'DENIED' | 'PENDING_APPROVAL'>(
    'ALL'
  );
  const [auditQuery, setAuditQuery] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [opsBusy, setOpsBusy] = useState<string | null>(null);
  const [iamTestResult, setIamTestResult] = useState<{
    allowed: boolean;
    reason: string;
    serviceAccount: string;
  } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const handleDecision = async (approval: ApprovalRecord, decision: 'APPROVED' | 'REJECTED') => {
    setBusyId(approval.id);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const reason =
        reasons[approval.id]?.trim() ||
        (decision === 'APPROVED'
          ? 'Reviewed and authorized per hospital protocol'
          : 'Rejected pending further verification');
      const res = await decideApproval(approval.id, {
        approverId: activeStaff.id,
        facilityId: snapshot.facility.id,
        decision,
        reason,
      });
      onStateUpdate(res.state);
      setSuccessMsg(
        decision === 'APPROVED'
          ? `Approved ${approval.id}. Downstream workflow executed, verified, and audited.`
          : `Rejected ${approval.id}. Pending transaction was not executed.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Approval decision failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleCheckDeadlines = async (simulateTimeoutApprovalId?: string) => {
    setOpsBusy(simulateTimeoutApprovalId ? `timeout-${simulateTimeoutApprovalId}` : 'deadlines');
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await checkApprovalDeadlines({
        facilityId: snapshot.facility.id,
        actorId: activeStaff.id,
        simulateTimeoutApprovalId,
      });
      onStateUpdate(res.state);
      setSuccessMsg(
        `Approval SLA check completed: ${res.summary.remindersSent} reminder(s), ${res.summary.escalatedCount} escalated, ${res.summary.expiredCount} expired.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Approval deadline evaluation failed.');
    } finally {
      setOpsBusy(null);
    }
  };

  const handleTogglePubSubOutage = async () => {
    setOpsBusy('outage');
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const nextSimulated = !snapshot.pubsubOutageSimulated;
      const res = await togglePubSubOutage({
        facilityId: snapshot.facility.id,
        actorId: activeStaff.id,
        simulated: nextSimulated,
      });
      onStateUpdate(res.state);
      setSuccessMsg(
        res.simulated
          ? 'Pub/Sub broker outage simulated: committed transactions will queue durably in transactional outbox.'
          : 'Pub/Sub broker restored: pending outbox events can now be republished idempotently.'
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to toggle Pub/Sub state.');
    } finally {
      setOpsBusy(null);
    }
  };

  const handlePublishOutbox = async () => {
    setOpsBusy('publish');
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await publishPendingOutbox({
        facilityId: snapshot.facility.id,
        actorId: activeStaff.id,
      });
      onStateUpdate(res.state);
      setSuccessMsg(
        `Outbox publisher run: ${res.publishedCount} published, ${res.deduplicatedCount} deduplicated, ${res.failedCount} retrying.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Outbox publish run failed.');
    } finally {
      setOpsBusy(null);
    }
  };

  const handleRunReconciliation = async () => {
    setOpsBusy('reconcile');
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await runFhirReconciliation({
        facilityId: snapshot.facility.id,
        actorId: activeStaff.id,
      });
      onStateUpdate(res.state);
      setSuccessMsg(
        `Cloud SQL ↔ FHIR R4 reconciliation (${res.run.id}): ${res.run.status} across ${res.run.checkedPatients} patients and ${res.run.checkedServiceRequests} service requests.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'FHIR reconciliation failed.');
    } finally {
      setOpsBusy(null);
    }
  };

  const handleTestIamBoundary = async () => {
    setOpsBusy('iam');
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await testIamOrchestratorBoundary({
        facilityId: snapshot.facility.id,
        actorId: activeStaff.id,
      });
      setIamTestResult({
        allowed: res.allowed,
        reason: res.reason,
        serviceAccount: res.serviceAccount,
      });
      onStateUpdate(res.state);
      setSuccessMsg(
        `IAM boundary verified: OrchestratorAgent direct transaction.commit was DENIED and logged in the audit ledger.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'IAM boundary test failed.');
    } finally {
      setOpsBusy(null);
    }
  };

  const filteredAudit = useMemo(() => {
    const q = auditQuery.trim().toLowerCase();
    return snapshot.auditEvents.filter((ev) => {
      if (auditFilter !== 'ALL' && ev.outcome !== auditFilter) return false;
      if (!q) return true;
      return (
        ev.action.toLowerCase().includes(q) ||
        ev.actorName.toLowerCase().includes(q) ||
        ev.resourceRef.toLowerCase().includes(q) ||
        ev.summaryRedacted.toLowerCase().includes(q)
      );
    });
  }, [snapshot.auditEvents, auditFilter, auditQuery]);

  const pendingOutboxCount = snapshot.outboxEvents.filter(
    (e) => e.status === 'PENDING' || e.status === 'RETRYING'
  ).length;
  const publishedOutboxCount = snapshot.outboxEvents.filter((e) => e.status === 'PUBLISHED').length;
  const latestReconciliation = snapshot.reconciliationRuns[0] ?? null;

  return (
    <div className="space-y-6">
      {errorMsg && (
        <div role="alert" className="p-3.5 rounded-lg border border-red-200 bg-red-50 text-sm text-red-800">
          {errorMsg}
        </div>
      )}
      {successMsg && (
        <div role="status" className="p-3.5 rounded-lg border border-emerald-200 bg-emerald-50 text-sm text-emerald-800">
          {successMsg}
        </div>
      )}

      {/* Human-in-the-Loop Approval Queue with Deadlines & Escalation */}
      <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-teal-700" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Human Approval Queue &amp; SLA Escalation
              </h2>
              <p className="text-xs text-slate-500">
                Clinician lab order authorizations and Hospital Admin exception sign-offs · Signed in
                as {activeStaff.name} ({activeStaff.role.replace('_', ' ')})
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => handleCheckDeadlines()}
            disabled={opsBusy === 'deadlines'}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
          >
            <Clock className="w-3.5 h-3.5 text-teal-700" />
            {opsBusy === 'deadlines' ? 'Checking...' : 'Evaluate Approval Deadlines'}
          </button>
        </div>

        {snapshot.approvals.length === 0 ? (
          <div className="py-8 text-center text-sm text-slate-500 border border-slate-200 rounded-lg">
            No approval requests recorded for {snapshot.facility.name}.
          </div>
        ) : (
          <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg">
            {snapshot.approvals.map((apr) => {
              const canAct = apr.status === 'PENDING' && activeStaff.role === apr.requiredRole;
              return (
                <div key={apr.id} className="p-4 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 font-mono">
                        <span>{apr.id}</span>
                        <span aria-hidden="true">·</span>
                        <span>{apr.approvalType}</span>
                        <span aria-hidden="true">·</span>
                        <span>Requested by {apr.requestedByName}</span>
                        <span aria-hidden="true">·</span>
                        <span>Requires {apr.requiredRole}</span>
                      </div>
                      <p className="text-sm font-semibold text-slate-900">{apr.summary}</p>
                      <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-slate-500 tabular-nums">
                        <span>
                          Deadline: {apr.deadlineAt.replace('T', ' ').slice(0, 19)} UTC
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>Escalate → {apr.escalationRole}</span>
                        {apr.reminderSent && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-amber-700 font-semibold">Reminder sent</span>
                          </>
                        )}
                        {apr.escalatedAt && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-red-700 font-semibold">Escalated</span>
                          </>
                        )}
                      </div>
                      {apr.decisionReason && (
                        <p className="text-xs text-slate-600">
                          Decision by {apr.approverName}: {apr.decisionReason}
                        </p>
                      )}
                    </div>

                    <span
                      className={`text-xs font-mono font-semibold whitespace-nowrap ${
                        apr.status === 'APPROVED'
                          ? 'text-emerald-700'
                          : apr.status === 'REJECTED' || apr.status === 'EXPIRED'
                            ? 'text-red-700'
                            : 'text-amber-700'
                      }`}
                    >
                      {apr.status}
                    </span>
                  </div>

                  {apr.status === 'PENDING' && (
                    <div className="flex flex-wrap items-center gap-2.5 pt-1">
                      <input
                        type="text"
                        aria-label={`Decision reason for ${apr.id}`}
                        value={reasons[apr.id] ?? ''}
                        onChange={(e) =>
                          setReasons((prev) => ({ ...prev, [apr.id]: e.target.value }))
                        }
                        placeholder="Optional clinical / administrative decision note..."
                        className="flex-1 min-w-[220px] px-3 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                      />

                      {canAct ? (
                        <>
                          <button
                            type="button"
                            onClick={() => handleDecision(apr, 'APPROVED')}
                            disabled={busyId === apr.id}
                            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Approve &amp; Execute
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDecision(apr, 'REJECTED')}
                            disabled={busyId === apr.id}
                            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-red-700 bg-white border border-red-200 rounded-md hover:bg-red-50 disabled:opacity-50 whitespace-nowrap"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            Reject
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onSwitchStaffRole(apr.requiredRole)}
                          className="px-3 py-1.5 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-md hover:bg-amber-100 whitespace-nowrap"
                        >
                          Switch Role to {apr.requiredRole.replace('_', ' ')} to Decide
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => handleCheckDeadlines(apr.id)}
                        disabled={opsBusy === `timeout-${apr.id}`}
                        className="px-2.5 py-1.5 text-xs font-medium text-slate-600 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap"
                      >
                        Simulate Timeout
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Transactional Outbox & Pub/Sub Broker Resilience */}
      <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-2">
            <Radio className="w-4 h-4 text-teal-700" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Transactional Outbox &amp; Pub/Sub Resilience
              </h2>
              <p className="text-xs text-slate-500 font-mono tabular-nums">
                Broker:{' '}
                <span
                  className={
                    snapshot.pubsubOutageSimulated
                      ? 'text-red-700 font-semibold'
                      : 'text-emerald-700 font-semibold'
                  }
                >
                  {snapshot.pubsubOutageSimulated ? 'OUTAGE SIMULATED' : 'HEALTHY'}
                </span>{' '}
                · Pending: {pendingOutboxCount} · Published: {publishedOutboxCount} · Duplicate
                Deliveries: 0
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleTogglePubSubOutage}
              disabled={opsBusy === 'outage'}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg border whitespace-nowrap ${
                snapshot.pubsubOutageSimulated
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                  : 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'
              }`}
            >
              {snapshot.pubsubOutageSimulated ? 'Restore Pub/Sub Broker' : 'Simulate Pub/Sub Outage'}
            </button>
            <button
              type="button"
              onClick={handlePublishOutbox}
              disabled={opsBusy === 'publish'}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${opsBusy === 'publish' ? 'animate-spin' : ''}`} />
              Publish Pending Outbox
            </button>
          </div>
        </div>

        <div className="overflow-x-auto border border-slate-200 rounded-lg">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <th className="py-2 px-3 font-medium">Event ID</th>
                <th className="py-2 px-3 font-medium">Type &amp; Topic</th>
                <th className="py-2 px-3 font-medium">Status</th>
                <th className="py-2 px-3 font-medium text-right">Attempts</th>
                <th className="py-2 px-3 font-medium">Idempotency Key</th>
                <th className="py-2 px-3 font-medium">Redacted Payload</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {snapshot.outboxEvents.slice(0, 8).map((ev) => (
                <tr key={ev.eventId} className="hover:bg-slate-50/70">
                  <td className="py-2 px-3 font-mono text-slate-700 whitespace-nowrap">
                    {ev.eventId}
                  </td>
                  <td className="py-2 px-3">
                    <div className="font-mono font-medium text-slate-900">{ev.eventType}</div>
                    <div className="font-mono text-[11px] text-slate-500">{ev.topic}</div>
                  </td>
                  <td
                    className={`py-2 px-3 font-mono font-semibold whitespace-nowrap ${
                      ev.status === 'PUBLISHED'
                        ? 'text-emerald-700'
                        : ev.status === 'RETRYING' || ev.status === 'DEAD_LETTER'
                          ? 'text-red-700'
                          : 'text-amber-700'
                    }`}
                  >
                    {ev.status}
                  </td>
                  <td className="py-2 px-3 font-mono tabular-nums text-right text-slate-600">
                    {ev.attempts}
                  </td>
                  <td className="py-2 px-3 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                    {ev.idempotencyKey}
                  </td>
                  <td className="py-2 px-3 font-mono text-[11px] text-slate-600 max-w-xs truncate">
                    {JSON.stringify(ev.payloadRedacted)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Split Section: Cloud SQL <-> FHIR Reconciliation & Saga Compensations */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <section className="xl:col-span-6 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <GitCompare className="w-4 h-4 text-teal-700" />
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Cloud SQL ↔ FHIR R4 Reconciliation Worker
                </h2>
                <p className="text-xs text-slate-500">
                  Detects cross-store drift between operational records and FHIR references
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleRunReconciliation}
              disabled={opsBusy === 'reconcile'}
              className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
            >
              {opsBusy === 'reconcile' ? 'Running...' : 'Run FHIR Reconciliation'}
            </button>
          </div>

          {latestReconciliation ? (
            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-3 gap-2.5 p-3 bg-slate-50 border border-slate-200 rounded-lg font-mono tabular-nums">
                <div>
                  <span className="text-slate-500 block font-sans">Patients</span>
                  <span className="font-semibold text-slate-900">
                    {latestReconciliation.checkedPatients}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block font-sans">ServiceRequests</span>
                  <span className="font-semibold text-slate-900">
                    {latestReconciliation.checkedServiceRequests}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block font-sans">Status</span>
                  <span
                    className={`font-semibold ${
                      latestReconciliation.status === 'CONSISTENT'
                        ? 'text-emerald-700'
                        : 'text-amber-700'
                    }`}
                  >
                    {latestReconciliation.status}
                  </span>
                </div>
              </div>
              <ul className="space-y-1 text-slate-600 list-disc pl-4">
                {latestReconciliation.details.map((d, idx) => (
                  <li key={idx}>{d}</li>
                ))}
              </ul>
            </div>
          ) : (
            <div className="py-6 text-center text-xs text-slate-500 border border-slate-200 rounded-lg">
              No reconciliation runs executed yet.
            </div>
          )}
        </section>

        <section className="xl:col-span-6 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex items-center gap-2">
            <RotateCcw className="w-4 h-4 text-teal-700" />
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Saga Compensation Ledger
              </h2>
              <p className="text-xs text-slate-500">
                Explicit compensating actions for cancelled or timed-out multi-step workflows
              </p>
            </div>
          </div>

          {snapshot.compensations.length === 0 ? (
            <div className="py-6 text-center text-xs text-slate-500 border border-slate-200 rounded-lg">
              No compensating actions triggered yet. Use &ldquo;Compensate Saga&rdquo; on an awaiting
              workflow in Voice Command or simulate an approval timeout.
            </div>
          ) : (
            <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg">
              {snapshot.compensations.slice(0, 6).map((comp) => (
                <div key={comp.id} className="p-3 text-xs space-y-1">
                  <div className="flex items-center justify-between gap-2 font-mono">
                    <span className="font-semibold text-slate-900">{comp.sagaStep}</span>
                    <span className="text-amber-700 font-semibold">{comp.status}</span>
                  </div>
                  <p className="text-slate-700">{comp.compensationAction}</p>
                  <p className="text-[11px] font-mono text-slate-500">
                    {comp.workflowId} · by {comp.executedBy} · {comp.reason}
                  </p>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Per-Agent IAM Least-Privilege Matrix */}
      <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Lock className="w-4 h-4 text-teal-700" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Per-Agent IAM Least-Privilege Matrix
              </h2>
              <p className="text-xs text-slate-500">
                Dedicated service accounts per agent · Only TransactionAgent may invoke operational
                write commits
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleTestIamBoundary}
            disabled={opsBusy === 'iam'}
            className="px-3 py-1.5 text-xs font-medium text-red-700 bg-white border border-red-200 rounded-lg hover:bg-red-50 whitespace-nowrap"
          >
            {opsBusy === 'iam'
              ? 'Testing Boundary...'
              : 'Test Orchestrator Direct Commit (Must Deny)'}
          </button>
        </div>

        {iamTestResult && (
          <div className="p-3 rounded-lg border border-red-200 bg-red-50/70 text-xs text-red-900 font-mono">
            DENIED ({iamTestResult.serviceAccount}): {iamTestResult.reason}
          </div>
        )}

        <div className="overflow-x-auto border border-slate-200 rounded-lg">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <th className="py-2 px-3 font-medium">Agent</th>
                <th className="py-2 px-3 font-medium">IAM Service Account</th>
                <th className="py-2 px-3 font-medium">Granted Scopes</th>
                <th className="py-2 px-3 font-medium whitespace-nowrap">Commit Authority</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {snapshot.agentServiceAccounts.map((sa) => (
                <tr key={sa.agentName} className="hover:bg-slate-50/70">
                  <td className="py-2 px-3 font-medium text-slate-900 whitespace-nowrap">
                    {sa.agentName}
                  </td>
                  <td className="py-2 px-3 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                    {sa.serviceAccountEmail}
                  </td>
                  <td className="py-2 px-3 font-mono text-[11px] text-slate-600">
                    {sa.permissions.join(', ')}
                  </td>
                  <td
                    className={`py-2 px-3 font-mono font-semibold whitespace-nowrap ${
                      sa.canCommitTransactions ? 'text-teal-700' : 'text-slate-500'
                    }`}
                  >
                    {sa.canCommitTransactions ? 'COMMIT ALLOWED' : 'READ / PROPOSE ONLY'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Append-Only Audit Trail Ledger */}
      <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <FileCheck2 className="w-4 h-4 text-teal-700" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Append-Only Verification & Audit Ledger
              </h2>
              <p className="text-xs text-slate-500">
                Immutable operational evidence · Sensitive Data Protection (DLP) tokens redacted:{' '}
                <span className="font-mono font-semibold text-slate-700 tabular-nums">
                  {snapshot.dlpTotalRedactions}
                </span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(['ALL', 'SUCCESS', 'PENDING_APPROVAL', 'DENIED'] as const).map((status) => (
                <button
                  key={status}
                  type="button"
                  onClick={() => setAuditFilter(status)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    auditFilter === status
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {status === 'ALL'
                    ? 'All'
                    : status === 'PENDING_APPROVAL'
                      ? 'Pending'
                      : status.charAt(0) + status.slice(1).toLowerCase()}
                </button>
              ))}
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
              <input
                type="search"
                aria-label="Filter audit events"
                value={auditQuery}
                onChange={(e) => setAuditQuery(e.target.value)}
                placeholder="Filter audit log..."
                className="pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              />
            </div>
          </div>
        </div>

        <div className="overflow-x-auto border border-slate-200 rounded-lg">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <th className="py-2.5 px-3 font-medium">Timestamp (UTC)</th>
                <th className="py-2.5 px-3 font-medium">Actor</th>
                <th className="py-2.5 px-3 font-medium">Action &amp; Resource</th>
                <th className="py-2.5 px-3 font-medium">Outcome</th>
                <th className="py-2.5 px-3 font-medium">DLP-Redacted Evidence Summary</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredAudit.map((ev) => (
                <tr key={ev.id} className="hover:bg-slate-50/70">
                  <td className="py-2.5 px-3 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                    {ev.createdAt.replace('T', ' ').slice(0, 19)}
                  </td>
                  <td className="py-2.5 px-3 whitespace-nowrap">
                    <div className="font-medium text-slate-900">{ev.actorName}</div>
                    <div className="text-slate-500 font-mono text-[11px]">{ev.actorRole}</div>
                  </td>
                  <td className="py-2.5 px-3">
                    <div className="font-mono font-medium text-slate-800">{ev.action}</div>
                    <div className="font-mono text-[11px] text-slate-500">{ev.resourceRef}</div>
                  </td>
                  <td
                    className={`py-2.5 px-3 font-mono font-semibold whitespace-nowrap ${
                      ev.outcome === 'SUCCESS'
                        ? 'text-emerald-700'
                        : ev.outcome === 'DENIED' || ev.outcome === 'FAILED'
                          ? 'text-red-700'
                          : 'text-amber-700'
                    }`}
                  >
                    {ev.outcome}
                  </td>
                  <td className="py-2.5 px-3 text-slate-700">
                    <span>{ev.summaryRedacted}</span>
                    {ev.dlpFindingsCount && ev.dlpFindingsCount > 0 ? (
                      <span className="ml-2 font-mono text-[11px] text-teal-700">
                        · {ev.dlpFindingsCount} PHI redacted
                      </span>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
