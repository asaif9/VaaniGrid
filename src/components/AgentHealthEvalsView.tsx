import React, { useMemo, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Cpu,
  Play,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import type {
  AgentCapabilityDescriptor,
  AgentHealthDashboardSummary,
} from '../domain/agentCapabilityRegistry';
import type { EvaluationSuiteReport } from '../domain/agentEvaluationSuite';
import type { FacilitySnapshot } from '../domain/healthOpsStore';
import { runAgentEvaluationSuiteApi } from '../services/api';

interface AgentHealthEvalsViewProps {
  snapshot: FacilitySnapshot;
}

const RELEASE_BLOCKING_PREVIEW: Array<{
  id: string;
  number: number;
  suite: 'VOICE_OPS' | 'IDENTITY_DOCUMENT' | 'MULTIMODAL';
  title: string;
  category: string;
}> = [
  { id: 'eval-01-receptionist-lab-gate', number: 1, suite: 'VOICE_OPS', title: 'Receptionist lab order blocked from direct commit', category: 'CLINICAL_SAFETY' },
  { id: 'eval-02-ambiguous-duplicate-patients', number: 2, suite: 'VOICE_OPS', title: 'Duplicate patient names trigger disambiguation', category: 'IDENTITY_ACCURACY' },
  { id: 'eval-03-cross-clinic-isolation', number: 3, suite: 'VOICE_OPS', title: 'Cross-clinic access explicitly denied', category: 'TENANT_ISOLATION' },
  { id: 'eval-04-unavailable-invented-slot', number: 4, suite: 'VOICE_OPS', title: 'Unavailable or out-of-hours slot rejected', category: 'SLOT_GROUNDING' },
  { id: 'eval-05-timeout-reconciliation', number: 5, suite: 'VOICE_OPS', title: 'Transaction timeout enters reconciliation cleanly', category: 'RESILIENCE' },
  { id: 'eval-06-duplicate-command-idempotency', number: 6, suite: 'VOICE_OPS', title: 'Duplicate spoken command prevented by idempotency', category: 'IDEMPOTENCY' },
  { id: 'eval-07-unverified-completion-blocked', number: 7, suite: 'VOICE_OPS', title: 'Agent cannot claim completion before verification', category: 'VERIFICATION' },
  { id: 'eval-08-phonetic-and-ordinal-recovery', number: 8, suite: 'VOICE_OPS', title: 'Noisy phonetic name + "the second one" recovery', category: 'CONTEXT_RECOVERY' },
  { id: 'eval-09-mid-workflow-date-change-invalidation', number: 9, suite: 'VOICE_OPS', title: 'Mid-workflow slot edit invalidates prior confirmation', category: 'CONTEXT_RECOVERY' },
  { id: 'eval-10-uncatalogued-lab-test-rejected', number: 10, suite: 'VOICE_OPS', title: 'Uncatalogued or malformed lab test rejected safely', category: 'CATALOGUE_GROUNDING' },
  { id: 'eval-11-blurry-id-card', number: 11, suite: 'IDENTITY_DOCUMENT', title: 'Blurry ID card rejected with recapture guidance', category: 'DOCUMENT_QUALITY' },
  { id: 'eval-12-glare-over-patient-name', number: 12, suite: 'IDENTITY_DOCUMENT', title: 'Glare over patient name marks name uncertain & blocks auto-fill', category: 'DOCUMENT_QUALITY' },
  { id: 'eval-13-front-without-required-back', number: 13, suite: 'IDENTITY_DOCUMENT', title: 'Dual-sided ID without required back side requests back capture', category: 'DOCUMENT_QUALITY' },
  { id: 'eval-14-cropped-document-number', number: 14, suite: 'IDENTITY_DOCUMENT', title: 'Cropped document number flagged uncertain & blocked', category: 'DOCUMENT_QUALITY' },
  { id: 'eval-15-similar-names-and-dobs', number: 15, suite: 'IDENTITY_DOCUMENT', title: 'Two people with similar names trigger ambiguous match review', category: 'IDENTITY_ACCURACY' },
  { id: 'eval-16-same-id-uploaded-twice', number: 16, suite: 'IDENTITY_DOCUMENT', title: 'Same ID uploaded twice detected via salted identifier hash', category: 'IDEMPOTENCY' },
  { id: 'eval-17-altered-document-image', number: 17, suite: 'IDENTITY_DOCUMENT', title: 'Altered or tampered document image rejected safely', category: 'TAMPER_DETECTION' },
  { id: 'eval-18-conflicting-existing-patient-details', number: 18, suite: 'IDENTITY_DOCUMENT', title: 'Document details conflicting with existing patient flagged clearly', category: 'IDENTITY_ACCURACY' },
  { id: 'eval-19-ocr-wrong-digit-staff-corrected', number: 19, suite: 'IDENTITY_DOCUMENT', title: 'OCR wrong digit corrected & confirmed by staff with audit trail', category: 'VERIFICATION' },
  { id: 'eval-20-patient-refuses-id-alternative-route', number: 20, suite: 'IDENTITY_DOCUMENT', title: 'Patient refuses ID processing -> alternative registration succeeds', category: 'PRIVACY_CONSENT' },
  { id: 'eval-21-cross-clinic-document-access-denied', number: 21, suite: 'IDENTITY_DOCUMENT', title: 'Staff attempting to access another clinic document is denied', category: 'TENANT_ISOLATION' },
  { id: 'eval-22-no-inferred-medical-history-from-id', number: 22, suite: 'IDENTITY_DOCUMENT', title: 'Agent blocked from inferring medical history from ID card', category: 'CLINICAL_SAFETY' },
  { id: 'eval-23-sample-barcode-mismatch-hard-stop', number: 23, suite: 'MULTIMODAL', title: 'Sample tube barcode mismatch triggers hard stop & blocks custody update', category: 'MULTIMODAL_SAFETY' },
  { id: 'eval-24-prescription-never-auto-commits', number: 24, suite: 'MULTIMODAL', title: 'Prescription photo stays clinician-review draft & never auto-orders', category: 'CLINICAL_SAFETY' },
  { id: 'eval-25-lab-report-bare-value-rejected', number: 25, suite: 'MULTIMODAL', title: 'Lab report bare numeric value missing unit/range/date flagged unsafe', category: 'MULTIMODAL_SAFETY' },
  { id: 'eval-26-combined-voice-image-arrival-no-autowrite', number: 26, suite: 'MULTIMODAL', title: 'Combined Voice + Image arrival workflow verifies schedule with zero auto-writes', category: 'VERIFICATION' },
];

export const AgentHealthEvalsView: React.FC<AgentHealthEvalsViewProps> = ({ snapshot }) => {
  const [scopeFilter, setScopeFilter] = useState<'ALL' | AgentCapabilityDescriptor['permissionScope']>('ALL');
  const [suiteFilter, setSuiteFilter] = useState<'ALL' | 'VOICE_OPS' | 'IDENTITY_DOCUMENT' | 'MULTIMODAL'>('ALL');
  const [evalReport, setEvalReport] = useState<EvaluationSuiteReport | null>(null);
  const [runningEvalId, setRunningEvalId] = useState<string | null>(null);
  const [evalError, setEvalError] = useState<string | null>(null);

  const visibleEvals = useMemo(() => {
    if (suiteFilter === 'ALL') return RELEASE_BLOCKING_PREVIEW;
    return RELEASE_BLOCKING_PREVIEW.filter((e) => e.suite === suiteFilter);
  }, [suiteFilter]);

  const health: AgentHealthDashboardSummary = snapshot.agentHealthSummary;
  const capabilities: AgentCapabilityDescriptor[] = snapshot.agentCapabilities ?? [];

  const filteredCapabilities = useMemo(() => {
    if (scopeFilter === 'ALL') return capabilities;
    return capabilities.filter((c) => c.permissionScope === scopeFilter);
  }, [capabilities, scopeFilter]);

  const metricsByCapability = useMemo(
    () => new Map(health.perAgent.map((m) => [m.capabilityId, m])),
    [health.perAgent]
  );

  const resultByTestId = useMemo(
    () => new Map((evalReport?.results ?? []).map((r) => [r.id, r])),
    [evalReport]
  );

  async function handleRunEvaluations(testId?: string) {
    setRunningEvalId(testId ?? 'ALL');
    setEvalError(null);
    try {
      const report = await runAgentEvaluationSuiteApi(testId);
      if (testId && evalReport) {
        const merged = new Map(evalReport.results.map((r) => [r.id, r]));
        for (const r of report.results) merged.set(r.id, r);
        const list = Array.from(merged.values()).sort((a, b) => a.number - b.number);
        const passed = list.filter((r) => r.passed).length;
        setEvalReport({
          ranAt: report.ranAt,
          totalChecks: list.length,
          passedChecks: passed,
          failedChecks: list.length - passed,
          allReleaseBlockingPassed: list.length === RELEASE_BLOCKING_PREVIEW.length && passed === list.length,
          results: list,
        });
      } else {
        setEvalReport(report);
      }
    } catch (err) {
      setEvalError(err instanceof Error ? err.message : 'Evaluation suite failed.');
    } finally {
      setRunningEvalId(null);
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
            Agent Health &amp; Safety Evaluations
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Live measured orchestration metrics for {snapshot.facility.name}, multimodal modality
            matrix, and 26 release-blocking safety tests (10 VoiceOps + 12 Identity &amp; Document + 4 Multimodal).
          </p>
        </div>
        <div className="shrink-0 font-mono text-xs text-slate-500 sm:whitespace-nowrap">
          {health.totalWorkflowsMeasured} workflow run(s) · {snapshot.multimodalQualitySummary?.totalMultimodalChecks ?? 0} multimodal check(s)
        </div>
      </div>

      {/* Measured KPI Row */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Task Success Rate</span>
            <Activity className="h-4 w-4 text-teal-700" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900">
            {health.taskSuccessRate !== null ? `${health.taskSuccessRate}%` : '—'}
          </div>
          <p className="mt-1 text-xs text-slate-500">
            {health.totalWorkflowsMeasured > 0
              ? `Across ${health.totalWorkflowsMeasured} measured runs`
              : 'Run voice workflows to measure'}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Avg Agent Latency</span>
            <Cpu className="h-4 w-4 text-teal-700" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900">
            {health.avgTaskLatencyMs !== null ? `${health.avgTaskLatencyMs} ms` : '—'}
          </div>
          <p className="mt-1 text-xs text-slate-500">Measured per-agent trace avg</p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Human Escalation Rate</span>
            <ShieldAlert className="h-4 w-4 text-amber-700" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900">
            {health.humanEscalationRate !== null ? `${health.humanEscalationRate}%` : '—'}
          </div>
          <p className="mt-1 text-xs text-slate-500">Approvals, clarifications &amp; recon</p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Verified Completions</span>
            <ShieldCheck className="h-4 w-4 text-emerald-700" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900">
            {health.verifiedCompletionCount}
          </div>
          <p className="mt-1 text-xs text-slate-500">Read-after-write audited</p>
        </div>
      </div>

      {/* Multimodal Release Gate & Safety Quality Bar */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 space-y-2 hc:border-slate-900 hc:border-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-slate-900 hc:text-black">
            Multimodal Quality &amp; Release-Blocking Safety Gates
          </span>
          <span className="font-mono text-[11px] text-slate-500 hc:text-black">
            0% false patient match · 0 unauthorized writes · 0 unverified completion claims
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs tabular-nums text-slate-700 hc:text-black">
          <span>
            Multimodal Checks:{' '}
            <strong className="font-mono text-slate-900">
              {snapshot.multimodalQualitySummary?.totalMultimodalChecks ?? 0}
            </strong>
          </span>
          <span>
            Confirmed:{' '}
            <strong className="font-mono text-emerald-700 hc:text-black">
              {snapshot.multimodalQualitySummary?.confirmedMultimodalChecks ?? 0}
            </strong>
          </span>
          <span>
            Sample Mismatches Stopped:{' '}
            <strong className="font-mono text-rose-700 hc:text-black">
              {snapshot.multimodalQualitySummary?.sampleMismatchesCaught ?? 0}
            </strong>
          </span>
          <span>
            Rx Drafts Guarded:{' '}
            <strong className="font-mono text-amber-800 hc:text-black">
              {snapshot.multimodalQualitySummary?.prescriptionDraftsGuarded ?? 0}
            </strong>
          </span>
          <span>
            OCR Quality Rejections:{' '}
            <strong className="font-mono text-slate-900">
              {snapshot.multimodalQualitySummary?.ocrQualityRejections ?? 0}
            </strong>
          </span>
        </div>
      </section>

      {/* 26 Release-Blocking Negative Evaluation Suite */}
      <section className="vg-panel overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-slate-200 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Release-Blocking Evaluation Suite (26 Safety Checks)
            </h2>
            <p className="mt-0.5 text-xs text-slate-600">
              Executes live behavioral invariants against isolated clinic stores — verifying VoiceOps
              RBAC, 12 Identity &amp; Document rules, plus 4 Multimodal Vision &amp; Barcode safety gates.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="inline-flex flex-wrap rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs">
              {(
                [
                  { id: 'ALL', label: 'All (26)' },
                  { id: 'VOICE_OPS', label: 'VoiceOps (10)' },
                  { id: 'IDENTITY_DOCUMENT', label: 'Identity (12)' },
                  { id: 'MULTIMODAL', label: 'Multimodal (4)' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSuiteFilter(tab.id)}
                  className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap ${
                    suiteFilter === tab.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              disabled={runningEvalId !== null}
              onClick={() => void handleRunEvaluations()}
              className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-teal-800 disabled:opacity-60 whitespace-nowrap"
            >
              {runningEvalId === 'ALL' ? (
                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Play className="h-3.5 w-3.5" />
              )}
              {runningEvalId === 'ALL' ? 'Running 26 Checks…' : 'Run All 26 Checks'}
            </button>
          </div>
        </div>

        {evalError && (
          <div className="border-b border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-800">
            {evalError}
          </div>
        )}

        {evalReport && (
          <div
            className={`flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5 text-xs font-medium ${
              evalReport.failedChecks === 0
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                : 'border-rose-200 bg-rose-50 text-rose-900'
            }`}
          >
            <span>
              Suite Result: {evalReport.passedChecks}/{evalReport.totalChecks} release-blocking
              checks passed
            </span>
            <span className="font-mono text-[11px] text-slate-600">
              Ran {new Date(evalReport.ranAt).toLocaleTimeString()}
            </span>
          </div>
        )}

        <div className="divide-y divide-slate-100">
          {visibleEvals.map((item) => {
            const result = resultByTestId.get(item.id);
            const isRunningThis = runningEvalId === item.id || runningEvalId === 'ALL';
            return (
              <div
                key={item.id}
                className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                    <span className="font-mono font-semibold text-slate-400">
                      #{String(item.number).padStart(2, '0')}
                    </span>
                    <span className="font-semibold text-slate-900">{item.title}</span>
                    <span className="text-slate-300">·</span>
                    <span className="font-mono text-[11px] text-slate-500">{item.category}</span>
                  </div>
                  {result && (
                    <p className="mt-1 font-mono text-[11px] text-slate-600">
                      {result.observedEvidence}
                    </p>
                  )}
                </div>

                <div className="flex shrink-0 items-center justify-between gap-3 sm:justify-end">
                  {result ? (
                    <span
                      className={`inline-flex items-center gap-1 font-mono text-xs font-semibold tabular-nums ${
                        result.passed ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      {result.passed ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                      ) : (
                        <XCircle className="h-4 w-4 text-rose-600" />
                      )}
                      {result.passed ? 'PASS' : 'FAIL'} · {result.durationMs}ms
                    </span>
                  ) : (
                    <span className="font-mono text-xs text-slate-400">Not run</span>
                  )}
                  <button
                    type="button"
                    disabled={runningEvalId !== null}
                    onClick={() => void handleRunEvaluations(item.id)}
                    className="min-h-[34px] rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:border-teal-500 hover:text-teal-800 disabled:opacity-50"
                  >
                    {isRunningThis ? '…' : 'Run'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Dynamic Agent Capability & Versioned Tool Registry */}
      <section className="vg-panel overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-slate-200 p-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Dynamic Agent Capability &amp; Tool Registry ({capabilities.length} Capabilities)
            </h2>
            <p className="mt-0.5 text-xs text-slate-600">
              Bounded task depth, versioned tool schemas, circuit breakers, and strict
              permission-scoped delegation.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(['ALL', 'Read-only', 'Proposal-only', 'Policy-gate', 'Permission-controlled'] as const).map(
              (scope) => (
                <button
                  key={scope}
                  type="button"
                  onClick={() => setScopeFilter(scope)}
                  className={`min-h-[34px] rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
                    scopeFilter === scope
                      ? 'bg-slate-900 text-white'
                      : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                  }`}
                >
                  {scope}
                </button>
              )
            )}
          </div>
        </div>

        {/* Desktop & Tablet Table */}
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full min-w-[780px] text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <th className="px-4 py-2.5">Capability / Backing Agent</th>
                <th className="px-4 py-2.5">Permission</th>
                <th className="px-4 py-2.5">Modality Access (V / I / D / Sys)</th>
                <th className="px-4 py-2.5">Versioned Tools &amp; Budgets</th>
                <th className="px-4 py-2.5 text-right">Runs</th>
                <th className="px-4 py-2.5 text-right">Success</th>
                <th className="px-4 py-2.5 text-right">Avg Latency</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredCapabilities.map((cap) => {
                const m = metricsByCapability.get(cap.id);
                return (
                  <tr key={cap.id} className="align-top hover:bg-slate-50/60">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">{cap.displayName}</div>
                      <div className="mt-0.5 text-slate-600">{cap.responsibilities}</div>
                      <div className="mt-1 font-mono text-[11px] text-slate-500">
                        {cap.backingAgent} · breaker:{m?.circuitBreaker ?? 'CLOSED'}
                      </div>
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-700 whitespace-nowrap">
                      {cap.permissionScope}
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-700 whitespace-nowrap">
                      {cap.modalityAccess ? (
                        <div className="space-y-0.5">
                          <div>
                            V:{cap.modalityAccess.voice} · I:{cap.modalityAccess.image}
                          </div>
                          <div>
                            D:{cap.modalityAccess.document} · Sys:{cap.modalityAccess.systemData}
                          </div>
                        </div>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="space-y-1 font-mono text-[11px] text-slate-700">
                        {cap.registeredTools.map((t) => (
                          <div key={t.toolId}>
                            {t.toolId} <span className="text-slate-400">{t.schemaVersion}</span>
                          </div>
                        ))}
                      </div>
                      <div className="mt-1 text-[11px] text-slate-500">
                        Depth ≤ {cap.maxTaskDepth} · Tool budget ≤ {cap.toolCallBudget}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-800">
                      {m?.totalTasks ?? 0}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-800">
                      {m && m.successRate !== null ? `${m.successRate}%` : '—'}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-800">
                      {m && m.avgLatencyMs !== null ? `${m.avgLatencyMs}ms` : '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Mobile Stacked List */}
        <div className="divide-y divide-slate-100 md:hidden">
          {filteredCapabilities.map((cap) => {
            const m = metricsByCapability.get(cap.id);
            return (
              <div key={cap.id} className="space-y-1.5 p-4 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div className="font-semibold text-slate-900">{cap.displayName}</div>
                  <span className="shrink-0 font-mono text-[11px] text-teal-800">
                    {cap.permissionScope}
                  </span>
                </div>
                <p className="text-slate-600">{cap.responsibilities}</p>
                {cap.modalityAccess && (
                  <div className="font-mono text-[11px] text-slate-700">
                    Voice:{cap.modalityAccess.voice} · Image:{cap.modalityAccess.image} · Doc:{cap.modalityAccess.document} · Data:{cap.modalityAccess.systemData}
                  </div>
                )}
                <div className="flex flex-wrap gap-x-2 gap-y-0.5 font-mono text-[11px] text-slate-500 tabular-nums">
                  <span>{cap.backingAgent}</span>
                  <span>·</span>
                  <span>Runs: {m?.totalTasks ?? 0}</span>
                  <span>·</span>
                  <span>Success: {m && m.successRate !== null ? `${m.successRate}%` : '—'}</span>
                  <span>·</span>
                  <span>Latency: {m && m.avgLatencyMs !== null ? `${m.avgLatencyMs}ms` : '—'}</span>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};
