import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  MessageSquare,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import type { WorkflowRun } from '../../domain/types';

interface TaskContractPanelProps {
  workflow: WorkflowRun;
  onSelectSlot?: (slotLabel: string) => void;
}

const SIGNAL_LABELS: Array<{ key: keyof NonNullable<WorkflowRun['certaintyAssessment']>['signals']; label: string }> = [
  { key: 'entityFoundInAuthoritativeSystem', label: 'Authoritative entity' },
  { key: 'singleUnambiguousPatientMatch', label: 'Single patient match' },
  { key: 'allRequiredFieldsExtracted', label: 'Required fields' },
  { key: 'catalogueContainsService', label: 'Catalogue match' },
  { key: 'policyValidationPassed', label: 'Policy & RBAC' },
  { key: 'toolResponseValid', label: 'Tool response' },
  { key: 'resultIndependentlyVerified', label: 'Post-write verified' },
];

export const TaskContractPanel = React.memo(function TaskContractPanel({
  workflow,
  onSelectSlot,
}: TaskContractPanelProps) {
  const [showContractDetails, setShowContractDetails] = useState(false);

  const certainty = workflow.certaintyAssessment;
  const contract = workflow.taskContract;
  const execResult = workflow.executionResult;
  const queryData = workflow.groundedQueryData as Record<string, unknown> | undefined;
  const notification = workflow.patientNotificationPreview;

  if (!certainty && !contract && !queryData && !notification) return null;

  const availableSlots = Array.isArray(queryData?.availableSlots)
    ? (queryData.availableSlots as string[])
    : [];
  const existingAppointments = Array.isArray(queryData?.existingAppointments)
    ? (queryData.existingAppointments as Array<{
        id: string;
        patientName: string;
        doctorName: string;
        slotLabel: string;
        status: string;
      }>)
    : [];
  const pendingSamples = Array.isArray(queryData?.pendingSamples)
    ? (queryData.pendingSamples as Array<{
        id: string;
        barcode: string;
        patientName: string;
        testNames: string[];
        status: string;
        ageMinutes: number;
        slaBreached: boolean;
      }>)
    : [];
  const prioritizedTasks = Array.isArray(queryData?.prioritizedTasks)
    ? (queryData.prioritizedTasks as Array<{
        id: string;
        priority: string;
        category: string;
        ownerRole: string;
        summary: string;
        resourceRef: string;
      }>)
    : [];

  return (
    <div className="space-y-3">
      {/* Grounded Query Results: Available Slots */}
      {availableSlots.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-xs font-semibold text-slate-900">
              Verified Clinic Slot Availability
            </h4>
            {typeof queryData?.workingHours === 'string' && (
              <span className="font-mono text-[11px] text-slate-500">
                Hours: {queryData.workingHours}
              </span>
            )}
          </div>
          <div className="mt-2.5 flex flex-wrap gap-2">
            {availableSlots.map((slot) => (
              <button
                key={slot}
                type="button"
                onClick={() => onSelectSlot?.(slot)}
                className="min-h-[34px] rounded-lg border border-teal-200 bg-teal-50/60 px-2.5 py-1 font-mono text-xs font-medium text-teal-900 transition-colors hover:border-teal-500 hover:bg-teal-100/70"
              >
                {slot}
              </button>
            ))}
          </div>
          {existingAppointments.length > 0 && (
            <div className="mt-3 overflow-x-auto border-t border-slate-100 pt-2.5">
              <p className="mb-1.5 text-[11px] font-medium text-slate-500">
                Scheduled Appointments ({existingAppointments.length})
              </p>
              <table className="w-full min-w-[360px] text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-100 text-[11px] text-slate-500">
                    <th className="py-1 pr-3 font-medium">Patient</th>
                    <th className="py-1 pr-3 font-medium">Doctor</th>
                    <th className="py-1 pr-3 font-medium">Slot</th>
                    <th className="py-1 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700">
                  {existingAppointments.slice(0, 6).map((a) => (
                    <tr key={a.id}>
                      <td className="py-1.5 pr-3 font-medium text-slate-900">{a.patientName}</td>
                      <td className="py-1.5 pr-3">{a.doctorName}</td>
                      <td className="py-1.5 pr-3 font-mono tabular-nums">{a.slotLabel}</td>
                      <td className="py-1.5 font-mono text-[11px] text-slate-600">{a.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Grounded Query Results: Pending Lab Samples */}
      {pendingSamples.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-xs font-semibold text-slate-900">
              Samples Collected / Queued — Not Yet in Lab ({pendingSamples.length})
            </h4>
            <span className="font-mono text-[11px] text-slate-500">
              SLA: {String(queryData?.slaThresholdMinutes ?? 30)}m
            </span>
          </div>
          <div className="mt-2.5 overflow-x-auto">
            <table className="w-full min-w-[400px] text-left text-xs">
              <thead>
                <tr className="border-b border-slate-100 text-[11px] text-slate-500">
                  <th className="py-1 pr-3 font-medium">Barcode</th>
                  <th className="py-1 pr-3 font-medium">Patient</th>
                  <th className="py-1 pr-3 font-medium">Status</th>
                  <th className="py-1 font-medium text-right">Age</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-700">
                {pendingSamples.map((s) => (
                  <tr key={s.id}>
                    <td className="py-1.5 pr-3 font-mono font-medium text-slate-900">
                      {s.barcode}
                    </td>
                    <td className="py-1.5 pr-3">
                      <div className="font-medium text-slate-900">{s.patientName}</div>
                      <div className="text-[11px] text-slate-500">{s.testNames.join(', ')}</div>
                    </td>
                    <td className="py-1.5 pr-3 font-mono text-[11px]">{s.status}</td>
                    <td
                      className={`py-1.5 text-right font-mono tabular-nums ${
                        s.slaBreached ? 'font-semibold text-rose-700' : 'text-slate-600'
                      }`}
                    >
                      {s.ageMinutes}m {s.slaBreached ? '(SLA)' : ''}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Grounded Query Results: Prioritized Pending Clinic Tasks */}
      {prioritizedTasks.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-xs font-semibold text-slate-900">
              Prioritized Clinic Pending Tasks ({prioritizedTasks.length})
            </h4>
            <span className="font-mono text-[11px] text-rose-700">
              {String(queryData?.urgentCount ?? 0)} urgent
            </span>
          </div>
          <div className="mt-2.5 divide-y divide-slate-100">
            {prioritizedTasks.map((t) => (
              <div
                key={t.id}
                className="flex flex-col gap-1 py-2 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2 text-[11px]">
                    <span
                      className={`font-mono font-semibold ${
                        t.priority === 'URGENT'
                          ? 'text-rose-700'
                          : t.priority === 'HIGH'
                            ? 'text-amber-700'
                            : 'text-slate-600'
                      }`}
                    >
                      {t.priority}
                    </span>
                    <span className="text-slate-400">·</span>
                    <span className="text-slate-600">{t.category}</span>
                    <span className="text-slate-400">·</span>
                    <span className="font-mono text-slate-500">{t.ownerRole}</span>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-800">{t.summary}</p>
                </div>
                <span className="shrink-0 font-mono text-[11px] text-slate-500">
                  {t.resourceRef}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Communication Agent Notification Template Preview */}
      {notification && (
        <div className="rounded-xl border border-slate-200 bg-white p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
              <MessageSquare className="h-3.5 w-3.5 text-teal-700" />
              <span>Approved Patient Notification ({notification.channel})</span>
            </div>
            <span className="font-mono text-[11px] text-slate-500">
              {notification.templateId} · {notification.status === 'DISPATCHED' ? 'Dispatched' : 'Staged'}
            </span>
          </div>
          <p className="mt-1.5 text-xs text-slate-700">{notification.message}</p>
          <p className="mt-1 font-mono text-[11px] text-slate-500">
            Recipient: {notification.recipientName} ({notification.recipientPhoneRedacted}) · Lang:{' '}
            {notification.language}
          </p>
        </div>
      )}

      {/* Observable Certainty Assessment & Collapsible Standard Contract */}
      {(certainty || contract) && (
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {certainty?.band === 'HIGH_CERTAINTY' ? (
                <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-700" />
              ) : certainty?.band === 'AMBIGUOUS' ? (
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" />
              ) : (
                <ShieldAlert className="h-4 w-4 shrink-0 text-rose-700" />
              )}
              <span className="text-xs font-semibold text-slate-900">
                Observable Certainty:{' '}
                <span className="font-mono">
                  {certainty?.band ?? 'EVALUATED'}
                </span>
              </span>
              {certainty && (
                <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                  ({certainty.passedSignalCount}/{certainty.totalSignalCount} signals ·{' '}
                  {certainty.recommendedAction})
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={() => setShowContractDetails((v) => !v)}
              className="inline-flex min-h-[32px] items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-slate-600 transition-colors hover:bg-slate-200/70 hover:text-slate-900"
            >
              {showContractDetails ? 'Hide contract' : 'Task contract & verification'}
              {showContractDetails ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </button>
          </div>

          {certainty && (
            <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px]">
              {SIGNAL_LABELS.map((item) => {
                const ok = certainty.signals[item.key];
                return (
                  <span
                    key={item.key}
                    className={`inline-flex items-center gap-1 ${
                      ok ? 'text-emerald-800' : 'text-slate-500'
                    }`}
                  >
                    {ok ? (
                      <CheckCircle2 className="h-3 w-3 shrink-0 text-emerald-600" />
                    ) : (
                      <Clock className="h-3 w-3 shrink-0 text-amber-600" />
                    )}
                    {item.label}
                  </span>
                );
              })}
            </div>
          )}

          {showContractDetails && (contract || execResult) && (
            <div className="mt-3 grid grid-cols-1 gap-3 border-t border-slate-200 pt-3 md:grid-cols-2">
              {contract && (
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Standard Agent Task Contract
                  </p>
                  <dl className="mt-1.5 space-y-1 text-xs text-slate-700">
                    <div className="flex justify-between gap-2">
                      <dt className="text-slate-500">Capability / Agent</dt>
                      <dd className="font-mono text-slate-900">
                        {contract.agent} ({contract.backing_agent})
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-slate-500">Intent</dt>
                      <dd className="font-mono text-slate-900">{contract.intent}</dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-slate-500">Permissions</dt>
                      <dd className="font-mono text-[11px] text-slate-800">
                        read:{String(contract.permissions.can_read)} · prep:
                        {String(contract.permissions.can_prepare)} · exec:
                        {String(contract.permissions.can_execute)}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-slate-500">Guardrails</dt>
                      <dd className="font-mono text-[11px] text-slate-800">
                        depth≤{contract.constraints.max_task_depth} · tools≤
                        {contract.constraints.tool_call_budget}
                      </dd>
                    </div>
                  </dl>
                </div>
              )}

              {execResult && (
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Verified Execution Result
                  </p>
                  <dl className="mt-1.5 space-y-1 text-xs text-slate-700">
                    <div className="flex justify-between gap-2">
                      <dt className="text-slate-500">Status</dt>
                      <dd className="font-mono font-medium text-slate-900">{execResult.status}</dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-slate-500">Transaction Committed</dt>
                      <dd className="font-mono text-slate-900">
                        {String(execResult.transaction_committed)}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-slate-500">System-of-Record Verified</dt>
                      <dd className="font-mono text-slate-900">
                        {String(execResult.verified_by_system_of_record)}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-slate-500">Audit Ref / Latency</dt>
                      <dd className="font-mono tabular-nums text-slate-800">
                        {execResult.audit_ref} · {execResult.latency_ms}ms
                      </dd>
                    </div>
                  </dl>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
});
