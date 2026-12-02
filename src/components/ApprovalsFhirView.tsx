import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ClipboardCheck,
  Database,
  GitCompare,
  Layers,
  RefreshCw,
  Search,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import {
  evaluateClinicianApprovalGateSteps,
  FHIR_DATA_OWNERSHIP_MATRIX,
} from '../domain/fhirAdapters';
import type { FacilitySnapshot } from '../domain/healthOpsStore';
import type { ApprovalRecord, StaffMember, StaffRole } from '../domain/types';
import {
  decideApproval,
  publishPendingOutbox,
  runFhirReconciliation,
} from '../services/api';

interface ApprovalsFhirViewProps {
  snapshot: FacilitySnapshot;
  activeStaff: StaffMember;
  onStateUpdate: (next: FacilitySnapshot) => void;
  onSwitchStaffRole: (role: StaffRole) => void;
}

type AdapterTab =
  | 'patients'
  | 'documentReferences'
  | 'consents'
  | 'provenances'
  | 'auditEvents'
  | 'appointments'
  | 'serviceRequests'
  | 'specimens'
  | 'tasks';

const ADAPTER_TABS: Array<{ id: AdapterTab; adapter: string; resourceType: string }> = [
  { id: 'patients', adapter: 'PatientFHIRAdapter', resourceType: 'Patient' },
  { id: 'documentReferences', adapter: 'DocumentReferenceFHIRAdapter', resourceType: 'DocumentReference' },
  { id: 'consents', adapter: 'ConsentFHIRAdapter', resourceType: 'Consent' },
  { id: 'provenances', adapter: 'ProvenanceFHIRAdapter', resourceType: 'Provenance' },
  { id: 'auditEvents', adapter: 'AuditEventFHIRAdapter', resourceType: 'AuditEvent' },
  { id: 'serviceRequests', adapter: 'ServiceRequestFHIRAdapter', resourceType: 'ServiceRequest' },
  { id: 'appointments', adapter: 'AppointmentFHIRAdapter', resourceType: 'Appointment' },
  { id: 'specimens', adapter: 'SpecimenFHIRAdapter', resourceType: 'Specimen' },
  { id: 'tasks', adapter: 'TaskFHIRAdapter', resourceType: 'Task' },
];

export const ApprovalsFhirView: React.FC<ApprovalsFhirViewProps> = ({
  snapshot,
  activeStaff,
  onStateUpdate,
  onSwitchStaffRole,
}) => {
  const [selectedAdapter, setSelectedAdapter] = useState<AdapterTab>('serviceRequests');
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [auditQuery, setAuditQuery] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [opsBusy, setOpsBusy] = useState(false);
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
          ? 'Clinically reviewed and authorized via VaaniGrid approval gate'
          : 'Rejected pending clinician verification');
      const res = await decideApproval(approval.id, {
        approverId: activeStaff.id,
        facilityId: snapshot.facility.id,
        decision,
        reason,
      });
      onStateUpdate(res.state);
      setSuccessMsg(
        decision === 'APPROVED'
          ? `Approved ${approval.id}. FHIR ServiceRequest committed idempotently and verified.`
          : `Rejected ${approval.id}. Unauthorized order was not committed.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Approval decision failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleReconcile = async () => {
    setOpsBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await runFhirReconciliation({
        facilityId: snapshot.facility.id,
        actorId: activeStaff.id,
      });
      onStateUpdate(res.state);
      setSuccessMsg(
        `FHIR reconciliation (${res.run.id}): ${res.run.status} across ${res.run.checkedPatients} patients and ${res.run.checkedServiceRequests} ServiceRequests.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Reconciliation failed.');
    } finally {
      setOpsBusy(false);
    }
  };

  const handlePublishOutbox = async () => {
    setOpsBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await publishPendingOutbox({
        facilityId: snapshot.facility.id,
        actorId: activeStaff.id,
      });
      onStateUpdate(res.state);
      setSuccessMsg(
        `Outbox publisher: ${res.publishedCount} published, ${res.deduplicatedCount} deduplicated.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Outbox publish failed.');
    } finally {
      setOpsBusy(false);
    }
  };

  const selectedResources = snapshot.fhirAdapterResources[selectedAdapter] ?? [];
  const activeAdapterMeta = ADAPTER_TABS.find((t) => t.id === selectedAdapter) ?? ADAPTER_TABS[0];

  const filteredAudit = useMemo(() => {
    const q = auditQuery.trim().toLowerCase();
    return snapshot.auditEvents.filter(
      (e) =>
        !q ||
        e.action.toLowerCase().includes(q) ||
        e.summaryRedacted.toLowerCase().includes(q) ||
        e.actorName.toLowerCase().includes(q)
    );
  }, [snapshot.auditEvents, auditQuery]);

  return (
    <div className="space-y-8">
      {errorMsg && (
        <div role="alert" className="p-4 rounded-lg border border-red-200 bg-red-50 text-xs text-red-800">
          {errorMsg}
        </div>
      )}

      {successMsg && (
        <div role="status" className="p-4 rounded-lg border border-emerald-200 bg-emerald-50 text-xs text-emerald-900">
          {successMsg}
        </div>
      )}

      {/* Section 1: Explicit 6-Step Clinician Approval Gate */}
      <section className="vg-panel p-4 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-200">
          <div>
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <ClipboardCheck className="w-4 h-4 text-teal-700" />
              <span>Clinician Approval Gate</span>
            </h2>
            <p className="text-xs text-slate-600 mt-1">
              Explicit 6-step authorization state machine. Verbal claims (&ldquo;the doctor approved it&rdquo;) never satisfy authorization; authenticated clinician review is required before FHIR commit.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {activeStaff.role !== 'DOCTOR' && (
              <button
                type="button"
                onClick={() => onSwitchStaffRole('DOCTOR')}
                className="px-3.5 py-2 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded-lg hover:bg-teal-100 whitespace-nowrap"
              >
                Switch to Doctor
              </button>
            )}
            {activeStaff.role !== 'HOSPITAL_ADMIN' && (
              <button
                type="button"
                onClick={() => onSwitchStaffRole('HOSPITAL_ADMIN')}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
              >
                Switch to Clinic Admin
              </button>
            )}
          </div>
        </div>

        {snapshot.approvals.length === 0 ? (
          <p className="text-xs text-slate-500 py-4">
            No approval records in {snapshot.facility.name} yet.
          </p>
        ) : (
          <div className="divide-y divide-slate-200">
            {snapshot.approvals.map((apr) => {
              const relatedSr = snapshot.serviceRequests.find(
                (sr) =>
                  sr.workflowId === apr.workflowId ||
                  sr.id === (apr.details?.serviceRequestId as string | undefined)
              );
              const steps = evaluateClinicianApprovalGateSteps({
                approval: apr,
                serviceRequest: relatedSr,
                actorRole: activeStaff.role,
              });
              const canAct = apr.status === 'PENDING' && activeStaff.role === apr.requiredRole;

              return (
                <div key={apr.id} className="py-5 first:pt-0 last:pb-0 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
                        <span className="text-slate-500">{apr.id}</span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={`font-semibold ${
                            apr.status === 'APPROVED'
                              ? 'text-emerald-700'
                              : apr.status === 'PENDING'
                                ? 'text-amber-700'
                                : 'text-red-700'
                          }`}
                        >
                          {apr.status}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="text-slate-600">Requires {apr.requiredRole}</span>
                      </div>
                      <h3 className="text-sm font-semibold text-slate-900">{apr.summary}</h3>
                      <p className="text-xs text-slate-600">
                        Requested by {apr.requestedByName}
                        {apr.approverName ? ` · Decided by ${apr.approverName}` : ''}
                      </p>
                    </div>

                    {apr.status === 'PENDING' && (
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="text"
                          aria-label={`Clinical decision note for ${apr.id}`}
                          value={reasons[apr.id] ?? ''}
                          onChange={(e) =>
                            setReasons((prev) => ({ ...prev, [apr.id]: e.target.value }))
                          }
                          placeholder="Clinical note (optional)"
                          className="w-full sm:w-48 min-h-[40px] px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                        />
                        <button
                          type="button"
                          onClick={() => void handleDecision(apr, 'APPROVED')}
                          disabled={busyId === apr.id}
                          className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>{canAct ? 'Approve & Commit FHIR' : `Approve (${apr.requiredRole} only)`}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDecision(apr, 'REJECTED')}
                          disabled={busyId === apr.id}
                          className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-red-700 bg-white border border-red-300 rounded-lg hover:bg-red-50 disabled:opacity-50 whitespace-nowrap"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>Reject</span>
                        </button>
                      </div>
                    )}
                  </div>

                  {/* 6-Step Clinician Approval Gate Pipeline */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-2.5">
                    {steps.map((st) => (
                      <div
                        key={st.stepNumber}
                        className={`p-2.5 rounded-lg border text-xs ${
                          st.status === 'completed'
                            ? 'border-emerald-200 bg-emerald-50/40'
                            : st.status === 'active'
                              ? 'border-amber-300 bg-amber-50/60'
                              : st.status === 'blocked'
                                ? 'border-red-200 bg-red-50/40'
                                : 'border-slate-200 bg-slate-50/40'
                        }`}
                      >
                        <p className="font-mono text-[11px] text-slate-500">
                          Step {st.stepNumber} ·{' '}
                          <span
                            className={`font-semibold ${
                              st.status === 'completed'
                                ? 'text-emerald-700'
                                : st.status === 'active'
                                  ? 'text-amber-800'
                                  : st.status === 'blocked'
                                    ? 'text-red-700'
                                    : 'text-slate-500'
                            }`}
                          >
                            {st.status}
                          </span>
                        </p>
                        <p className="font-semibold text-slate-900 mt-1">{st.title}</p>
                        <p className="text-[11px] text-slate-600 mt-1 leading-snug">{st.detail}</p>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Section 2: Clean & Modular FHIR Integration Adapter Boundary */}
      <section className="vg-panel p-4 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-200">
          <div>
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <Layers className="w-4 h-4 text-teal-700" />
              <span>Modular FHIR R4 Integration Boundary</span>
            </h2>
            <p className="text-xs text-slate-600 mt-1">
              FHIR is the interoperability boundary, never a database agents access directly. Voice Orchestrator calls Domain Services, which translate via individual FHIR adapters.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleReconcile()}
              disabled={opsBusy}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
            >
              <GitCompare className="w-3.5 h-3.5 text-teal-700" />
              <span>Verify FHIR Reconciliation</span>
            </button>
            <button
              type="button"
              onClick={() => void handlePublishOutbox()}
              disabled={opsBusy}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5 text-teal-700" />
              <span>Flush Idempotent Outbox</span>
            </button>
          </div>
        </div>

        {/* Clean Adapter Layer Flow */}
        <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-4 py-3">
          <span className="font-semibold text-slate-900">Voice Conversation</span>
          <span aria-hidden="true">→</span>
          <span>Orchestrator</span>
          <span aria-hidden="true">→</span>
          <span>Domain Services (Patient · Appointment · Lab · Approval · Idempotency)</span>
          <span aria-hidden="true">→</span>
          <span className="font-semibold text-teal-800">{activeAdapterMeta.adapter}</span>
          <span aria-hidden="true">→</span>
          <span>Google Cloud Healthcare FHIR API</span>
        </div>

        {/* Adapter Selector Tabs + Live FHIR R4 JSON Preview */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          <div className="xl:col-span-6 space-y-3">
            <div
              className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg"
              role="group"
              aria-label="FHIR Adapter Inspector"
            >
              {ADAPTER_TABS.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSelectedAdapter(tab.id)}
                  className={`flex-1 py-1.5 px-2.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    selectedAdapter === tab.id
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.resourceType} ({snapshot.fhirAdapterResources[tab.id]?.length ?? 0})
                </button>
              ))}
            </div>

            <div className="border border-slate-200 rounded-lg bg-slate-900 text-slate-100 p-4 overflow-x-auto max-h-80">
              <div className="flex items-center justify-between text-[11px] font-mono text-slate-400 pb-2 mb-2 border-b border-slate-800">
                <span>{activeAdapterMeta.adapter}.toFhir()</span>
                <span>{snapshot.facility.facilityCode} · FHIR R4</span>
              </div>
              <pre className="text-xs font-mono leading-relaxed">
                {JSON.stringify(selectedResources.slice(0, 2), null, 2)}
              </pre>
            </div>
          </div>

          {/* Data Ownership Matrix */}
          <div className="xl:col-span-6 space-y-2.5">
            <p className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
              <Database className="w-3.5 h-3.5 text-teal-700" />
              <span>Data Ownership Separation</span>
            </p>
            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <th className="py-2 px-3 font-medium">Data Domain</th>
                    <th className="py-2 px-3 font-medium">Primary Owner</th>
                    <th className="py-2 px-3 font-medium">Adapter / Boundary</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {FHIR_DATA_OWNERSHIP_MATRIX.map((row) => (
                    <tr key={row.dataDomain} className="hover:bg-slate-50/70">
                      <td className="py-2 px-3 font-medium text-slate-900">{row.dataDomain}</td>
                      <td className="py-2 px-3 text-slate-700">{row.primaryOwner}</td>
                      <td className="py-2 px-3 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                        {row.fhirBoundary}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </section>

      {/* Section 3: PHI-Redacted Audit Ledger */}
      <section className="vg-panel p-4 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-teal-700" />
              <span>Audit History &amp; Idempotency Ledger</span>
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Append-only operational ledger · {snapshot.dlpTotalRedactions} sensitive PHI fields redacted automatically
            </p>
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              aria-label="Filter audit events"
              value={auditQuery}
              onChange={(e) => setAuditQuery(e.target.value)}
              placeholder="Filter action or staff..."
              className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
            />
          </div>
        </div>

        <div className="overflow-x-auto border border-slate-200 rounded-lg">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <th className="py-2 px-3 font-medium">Action</th>
                <th className="py-2 px-3 font-medium">Actor</th>
                <th className="py-2 px-3 font-medium">Outcome</th>
                <th className="py-2 px-3 font-medium">Redacted Summary</th>
                <th className="py-2 px-3 font-medium">Resource / Key</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredAudit.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-6 px-3 text-center text-xs text-slate-500">
                    No audit records matched your filter in {snapshot.facility.name}.
                  </td>
                </tr>
              ) : (
                filteredAudit.slice(0, 12).map((evt) => (
                  <tr key={evt.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-3 font-mono text-slate-900 whitespace-nowrap">{evt.action}</td>
                    <td className="py-2.5 px-3 text-slate-700 whitespace-nowrap">
                      {evt.actorName} ({evt.actorRole.replace('_', ' ')})
                    </td>
                    <td
                      className={`py-2.5 px-3 font-mono font-semibold whitespace-nowrap ${
                        evt.outcome === 'SUCCESS'
                          ? 'text-emerald-700'
                          : evt.outcome === 'PENDING_APPROVAL'
                            ? 'text-amber-700'
                            : 'text-red-700'
                      }`}
                    >
                      {evt.outcome}
                    </td>
                    <td className="py-2.5 px-3 text-slate-700 max-w-md">{evt.summaryRedacted}</td>
                    <td className="py-2.5 px-3 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                      {evt.idempotencyKey ?? evt.resourceRef}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
