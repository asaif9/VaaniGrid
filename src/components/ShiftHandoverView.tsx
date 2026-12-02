import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  BellRing,
  CheckCircle2,
  ClipboardList,
  Copy,
  Database,
  RefreshCw,
} from 'lucide-react';
import type { FacilitySnapshot } from '../domain/healthOpsStore';
import type {
  AnalyticsQueryResult,
  AnalyticsViewId,
  ShiftHandoverSummary,
  StaffMember,
} from '../domain/types';
import {
  generateShiftHandoverBrief,
  queryDeidentifiedAnalytics,
} from '../services/api';

interface ShiftHandoverViewProps {
  snapshot: FacilitySnapshot;
  activeStaff: StaffMember;
  onStateUpdate: (next: FacilitySnapshot) => void;
  onNavigateApprovals: () => void;
  onNavigateLabPharmacy: () => void;
}

const ANALYTICS_VIEWS: Array<{ id: AnalyticsViewId; label: string }> = [
  { id: 'department_turnaround', label: 'Department Turnaround' },
  { id: 'approval_sla_metrics', label: 'Approval SLA' },
  { id: 'inventory_risk_exposure', label: 'Inventory Risk' },
  { id: 'security_gateway_summary', label: 'Security & DLP' },
];

function formatColumnHeader(key: string): string {
  return key
    .replace(/_/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/\b\w/g, (ch) => ch.toUpperCase())
    .replace(/\bSla\b/g, 'SLA')
    .replace(/\bPhi\b/g, 'PHI')
    .replace(/\bDlp\b/g, 'DLP');
}

export const ShiftHandoverView: React.FC<ShiftHandoverViewProps> = ({
  snapshot,
  activeStaff,
  onStateUpdate,
  onNavigateApprovals,
  onNavigateLabPharmacy,
}) => {
  const [selectedHandoverId, setSelectedHandoverId] = useState<string | null>(
    snapshot.handoverHistory[0]?.id ?? null
  );
  const [handoverBusy, setHandoverBusy] = useState(false);
  const [copiedHandover, setCopiedHandover] = useState(false);
  const [selectedView, setSelectedView] = useState<AnalyticsViewId>('department_turnaround');
  const [analytics, setAnalytics] = useState<AnalyticsQueryResult | null>(null);
  const [analyticsBusy, setAnalyticsBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    setSelectedHandoverId((prev) => {
      if (prev && snapshot.handoverHistory.some((h) => h.id === prev)) return prev;
      return snapshot.handoverHistory[0]?.id ?? null;
    });
  }, [snapshot.facility.id, snapshot.handoverHistory]);

  useEffect(() => {
    let active = true;
    setAnalyticsBusy(true);
    queryDeidentifiedAnalytics(snapshot.facility.id, selectedView)
      .then((data) => {
        if (active) setAnalytics(data);
      })
      .catch((err) => {
        if (active) {
          setErrorMsg(err instanceof Error ? err.message : 'Failed to load analytics view.');
        }
      })
      .finally(() => {
        if (active) setAnalyticsBusy(false);
      });
    return () => {
      active = false;
    };
  }, [snapshot.facility.id, selectedView, snapshot.auditEvents.length, snapshot.approvals.length]);

  const activeHandover: ShiftHandoverSummary | null =
    snapshot.handoverHistory.find((h) => h.id === selectedHandoverId) ??
    snapshot.handoverHistory[0] ??
    null;

  const slaBreachCount = snapshot.proactiveAlerts.filter(
    (a) => a.type === 'SAMPLE_SLA_BREACH'
  ).length;
  const pendingApprovalCount = snapshot.approvals.filter((a) => a.status === 'PENDING').length;
  const inventoryRiskCount = snapshot.proactiveAlerts.filter(
    (a) => a.type === 'NEAR_EXPIRY_STOCK' || a.type === 'LOW_STOCK_REORDER'
  ).length;

  const handleGenerateHandover = async () => {
    setHandoverBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await generateShiftHandoverBrief({
        facilityId: snapshot.facility.id,
        actorId: activeStaff.id,
      });
      onStateUpdate(res.state);
      setSelectedHandoverId(res.handover.id);
      setStatusMsg(
        `Generated end-of-shift handover brief ${res.handover.id} for ${res.handover.facilityName} (logged in append-only audit trail).`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to generate shift handover brief.');
    } finally {
      setHandoverBusy(false);
    }
  };

  const handleCopyHandover = async () => {
    if (!activeHandover) return;
    const text = [
      `Shift Handover Brief (${activeHandover.id}) — ${activeHandover.facilityName}`,
      `Prepared by: ${activeHandover.generatedBy} (${activeHandover.generatedByRole}) at ${activeHandover.generatedAt}`,
      '',
      'Highlights:',
      ...activeHandover.highlights.map((h) => `- ${h}`),
      '',
      'Action Items:',
      ...activeHandover.actionItems.map((a) => `- [${a.priority} · ${a.ownerRole}] ${a.summary}`),
    ].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopiedHandover(true);
      setTimeout(() => setCopiedHandover(false), 1800);
    } catch {
      // Clipboard API unavailable
    }
  };

  const analyticsColumns =
    analytics && analytics.rows.length > 0 ? Object.keys(analytics.rows[0]) : [];

  return (
    <div className="space-y-6">
      {errorMsg && (
        <div
          role="alert"
          className="p-3.5 rounded-lg border border-red-200 bg-red-50 text-sm text-red-800"
        >
          {errorMsg}
        </div>
      )}
      {statusMsg && (
        <div
          role="status"
          className="flex items-center gap-2 p-3.5 rounded-lg border border-teal-200 bg-teal-50/70 text-sm text-teal-900"
        >
          <CheckCircle2 className="w-4 h-4 text-teal-700 shrink-0" />
          <span>{statusMsg}</span>
        </div>
      )}

      {/* Top KPI Summary Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs font-medium text-slate-500">Active Proactive Alerts</p>
          <p className="mt-1 text-2xl font-semibold font-display text-slate-900 tabular-nums">
            {snapshot.proactiveAlerts.length}
          </p>
          <p className="mt-1 text-xs text-slate-500">Event-driven threshold triggers</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs font-medium text-slate-500">SLA-Breached Specimens</p>
          <p
            className={`mt-1 text-2xl font-semibold font-display tabular-nums ${
              slaBreachCount > 0 ? 'text-red-700' : 'text-emerald-700'
            }`}
          >
            {slaBreachCount}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Turnaround SLA: {snapshot.facility.sampleSlaMinutes ?? 30} min
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs font-medium text-slate-500">Pending Human Approvals</p>
          <p className="mt-1 text-2xl font-semibold font-display text-amber-700 tabular-nums">
            {pendingApprovalCount}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Timeout window: {snapshot.facility.approvalTimeoutMinutes ?? 30} min
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs font-medium text-slate-500">Inventory Risk Alerts</p>
          <p className="mt-1 text-2xl font-semibold font-display text-amber-700 tabular-nums">
            {inventoryRiskCount}
          </p>
          <p className="mt-1 text-xs text-slate-500">Near-expiry & reorder triggers</p>
        </div>
      </div>

      {/* Main 2-column Proactive Alerts + End-of-Shift Handover */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Proactive Operational Alerts */}
        <section className="xl:col-span-5 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <BellRing className="w-4 h-4 text-teal-700" />
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Proactive Operational Alerts
                </h2>
                <p className="text-xs text-slate-500">
                  Event-driven SLA, expiry, reorder, and approval monitors
                </p>
              </div>
            </div>
            <span className="font-mono text-xs text-slate-500 tabular-nums whitespace-nowrap">
              {snapshot.proactiveAlerts.length} open
            </span>
          </div>

          {snapshot.proactiveAlerts.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500 border border-slate-200 rounded-lg">
              All facility SLAs, approval deadlines, and inventory thresholds are currently nominal.
            </div>
          ) : (
            <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg">
              {snapshot.proactiveAlerts.map((alert) => (
                <div key={alert.id} className="p-3.5 space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2 min-w-0">
                      <AlertTriangle
                        className={`w-4 h-4 mt-0.5 shrink-0 ${
                          alert.severity === 'HIGH' ? 'text-red-600' : 'text-amber-600'
                        }`}
                      />
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-slate-900">{alert.title}</p>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] font-mono text-slate-500">
                          <span
                            className={
                              alert.severity === 'HIGH'
                                ? 'font-semibold text-red-700'
                                : 'font-semibold text-amber-700'
                            }
                          >
                            {alert.severity}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{alert.metricLabel}</span>
                          <span aria-hidden="true">·</span>
                          <span>{alert.targetRole.replace('_', ' ')}</span>
                        </div>
                      </div>
                    </div>
                  </div>
                  <p className="text-xs text-slate-600">{alert.detail}</p>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <p className="text-xs text-slate-700">
                      <span className="font-medium text-slate-900">Action:</span>{' '}
                      {alert.recommendedAction}
                    </p>
                    {alert.type === 'APPROVAL_DEADLINE' ? (
                      <button
                        type="button"
                        onClick={onNavigateApprovals}
                        className="text-xs font-medium text-teal-700 hover:text-teal-800 underline whitespace-nowrap"
                      >
                        Review in Approvals
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={onNavigateLabPharmacy}
                        className="text-xs font-medium text-teal-700 hover:text-teal-800 underline whitespace-nowrap"
                      >
                        Open Lab & Pharmacy
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* End-of-Shift Handover Summary */}
        <section className="xl:col-span-7 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-center gap-2">
              <ClipboardList className="w-4 h-4 text-teal-700" />
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  End-of-Shift Handover Brief
                </h2>
                <p className="text-xs text-slate-500">
                  Deterministic shift summary of pending samples, approvals, inventory risks, and
                  outbox queue
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {activeHandover && (
                <button
                  type="button"
                  onClick={handleCopyHandover}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
                >
                  <Copy className="w-3.5 h-3.5" />
                  {copiedHandover ? 'Copied' : 'Copy Brief'}
                </button>
              )}
              <button
                type="button"
                onClick={handleGenerateHandover}
                disabled={handoverBusy}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${handoverBusy ? 'animate-spin' : ''}`} />
                {handoverBusy ? 'Generating...' : 'Generate Shift Handover Brief'}
              </button>
            </div>
          </div>

          {!activeHandover ? (
            <div className="py-10 px-4 text-center border border-slate-200 rounded-lg space-y-2">
              <p className="text-sm font-medium text-slate-800">
                No shift handover brief generated yet for {snapshot.facility.name}
              </p>
              <p className="text-xs text-slate-500">
                Click &ldquo;Generate Shift Handover Brief&rdquo; to snapshot open specimens,
                approvals, stock risks, and prioritized role-owned follow-ups for the incoming team.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 font-mono pb-3 border-b border-slate-200">
                <span>
                  {activeHandover.id} · Prepared by {activeHandover.generatedBy} (
                  {activeHandover.generatedByRole.replace('_', ' ')})
                </span>
                <span className="tabular-nums">
                  {activeHandover.generatedAt.replace('T', ' ').slice(0, 19)} UTC
                </span>
              </div>

              {/* Handover Snapshot Metrics */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                  <span className="text-slate-500 block">Pending Appts</span>
                  <span className="font-mono text-base font-semibold text-slate-900 tabular-nums">
                    {activeHandover.metrics.pendingAppointments}
                  </span>
                </div>
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                  <span className="text-slate-500 block">Open / SLA Specimens</span>
                  <span className="font-mono text-base font-semibold text-slate-900 tabular-nums">
                    {activeHandover.metrics.openSpecimens} /{' '}
                    <span
                      className={
                        activeHandover.metrics.slaBreachedSpecimens > 0 ? 'text-red-700' : ''
                      }
                    >
                      {activeHandover.metrics.slaBreachedSpecimens}
                    </span>
                  </span>
                </div>
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                  <span className="text-slate-500 block">Low / Near-Expiry</span>
                  <span className="font-mono text-base font-semibold text-amber-700 tabular-nums">
                    {activeHandover.metrics.lowStockItems} / {activeHandover.metrics.nearExpiryItems}
                  </span>
                </div>
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                  <span className="text-slate-500 block">Pending Outbox</span>
                  <span className="font-mono text-base font-semibold text-slate-900 tabular-nums">
                    {activeHandover.metrics.pendingOutboxEvents}
                  </span>
                </div>
              </div>

              {/* Highlights */}
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-slate-700">Operational Highlights</p>
                <ul className="space-y-1 text-xs text-slate-700 list-disc pl-4">
                  {activeHandover.highlights.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              </div>

              {/* Prioritized Action Items */}
              <div className="space-y-2">
                <p className="text-xs font-semibold text-slate-700">
                  Prioritized Incoming Shift Action Items
                </p>
                <div className="overflow-x-auto border border-slate-200 rounded-lg">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                        <th className="py-2 px-3 font-medium whitespace-nowrap">Priority</th>
                        <th className="py-2 px-3 font-medium whitespace-nowrap">Owner Role</th>
                        <th className="py-2 px-3 font-medium">Handover Task</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {activeHandover.actionItems.map((item, idx) => (
                        <tr key={idx} className="hover:bg-slate-50/70">
                          <td
                            className={`py-2 px-3 font-mono font-semibold whitespace-nowrap ${
                              item.priority === 'HIGH' ? 'text-red-700' : 'text-amber-700'
                            }`}
                          >
                            {item.priority}
                          </td>
                          <td className="py-2 px-3 font-mono text-slate-600 whitespace-nowrap">
                            {item.ownerRole}
                          </td>
                          <td className="py-2 px-3 text-slate-800">{item.summary}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {snapshot.handoverHistory.length > 1 && (
                <div className="pt-2 border-t border-slate-200 flex flex-wrap items-center gap-2 text-xs">
                  <span className="text-slate-500">Previous briefs:</span>
                  {snapshot.handoverHistory.slice(0, 4).map((h) => (
                    <button
                      key={h.id}
                      type="button"
                      onClick={() => setSelectedHandoverId(h.id)}
                      className={`font-mono px-2 py-0.5 rounded border whitespace-nowrap ${
                        h.id === activeHandover.id
                          ? 'border-teal-700 text-teal-800 bg-teal-50/60'
                          : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {h.id}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>
      </div>

      {/* Controlled De-Identified Analytics (BigQuery Approved Views) */}
      <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-teal-700" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Controlled De-Identified Analytics (BigQuery Views)
              </h2>
              <p className="text-xs text-slate-500">
                Pre-approved parameterized views only · No LLM-generated SQL · Zero PHI exported
              </p>
            </div>
          </div>

          <div
            className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg"
            role="group"
            aria-label="Analytics View Selector"
          >
            {ANALYTICS_VIEWS.map((view) => (
              <button
                key={view.id}
                type="button"
                onClick={() => setSelectedView(view.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  selectedView === view.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {view.label}
              </button>
            ))}
          </div>
        </div>

        {analyticsBusy || !analytics ? (
          <div className="py-8 text-center text-xs text-slate-500 border border-slate-200 rounded-lg">
            Querying parameterized BigQuery view...
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 font-mono">
              <span className="inline-flex items-center gap-1.5">
                <Database className="w-3.5 h-3.5 text-teal-700" />
                <span>{analytics.sqlTemplateName}</span>
              </span>
              <span className="text-emerald-700 font-semibold">
                DE-IDENTIFIED · ZERO PHI · {analytics.facilityId}
              </span>
            </div>

            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    {analyticsColumns.map((col) => (
                      <th key={col} className="py-2.5 px-3 font-medium whitespace-nowrap">
                        {formatColumnHeader(col)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {analytics.rows.map((row, rowIdx) => (
                    <tr key={rowIdx} className="hover:bg-slate-50/70">
                      {analyticsColumns.map((col, colIdx) => {
                        const val = row[col];
                        const isNumeric = typeof val === 'number';
                        return (
                          <td
                            key={col}
                            className={`py-2.5 px-3 whitespace-nowrap ${
                              colIdx === 0
                                ? 'font-medium text-slate-900'
                                : isNumeric
                                  ? 'font-mono tabular-nums text-slate-700'
                                  : 'text-slate-700'
                            }`}
                          >
                            {val}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <p className="text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5">
              <span className="font-semibold text-slate-900">Operational Summary:</span>{' '}
              {analytics.explanation}
            </p>
          </div>
        )}
      </section>
    </div>
  );
};
