import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  FileBadge2,
  FlaskConical,
  History,
  Mic,
  RefreshCw,
  ScanLine,
  ShieldCheck,
  Stethoscope,
  UserCheck,
  X,
} from 'lucide-react';
import type { FacilitySnapshot, PatientIdentityHub } from '../domain/healthOpsStore';
import type { FhirPatient, StaffMember } from '../domain/types';
import {
  fetchPatientIdentityHubApi,
  pinPatientToVoiceSessionApi,
  replacePatientDocumentApi,
} from '../services/api';

interface PatientIdentityHubModalProps {
  isOpen: boolean;
  facilityId: string;
  patientId: string | null;
  activeStaff: StaffMember;
  onClose: () => void;
  onStateUpdate: (next: FacilitySnapshot) => void;
  onUseInVoiceOps: (patient: FhirPatient) => void;
  onScanNewDocument: () => void;
}

type HubSection =
  | 'registration'
  | 'appointments'
  | 'lab'
  | 'history'
  | 'documents'
  | 'audit';

export const PatientIdentityHubModal: React.FC<PatientIdentityHubModalProps> = ({
  isOpen,
  facilityId,
  patientId,
  activeStaff,
  onClose,
  onStateUpdate,
  onUseInVoiceOps,
  onScanNewDocument,
}) => {
  const [hub, setHub] = useState<PatientIdentityHub | null>(null);
  const [section, setSection] = useState<HubSection>('registration');
  const [loading, setLoading] = useState(false);
  const [busyDocId, setBusyDocId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen || !patientId) return;
    let mounted = true;
    setLoading(true);
    setErrorMsg(null);
    setStatusMsg(null);
    fetchPatientIdentityHubApi(facilityId, patientId, activeStaff.id)
      .then((res) => {
        if (!mounted) return;
        setHub(res.hub);
        onStateUpdate(res.state);
      })
      .catch((err) => {
        if (!mounted) return;
        setErrorMsg(err instanceof Error ? err.message : 'Unable to load Patient Identity Hub.');
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [isOpen, facilityId, patientId, activeStaff.id, onStateUpdate]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen || !patientId) return null;

  const handlePinToVoice = async () => {
    if (!hub) return;
    setErrorMsg(null);
    try {
      const res = await pinPatientToVoiceSessionApi(hub.patient.id, {
        facilityId,
        actorId: activeStaff.id,
      });
      onStateUpdate(res.state);
      onUseInVoiceOps(hub.patient);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to pin patient to VoiceOps.');
    }
  };

  const handleReplaceDoc = async (docId: string) => {
    if (!hub) return;
    setBusyDocId(docId);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await replacePatientDocumentApi(docId, {
        facilityId,
        actorId: activeStaff.id,
        reason: 'Marked replaced from Patient Identity Hub',
      });
      onStateUpdate(res.state);
      const refreshed = await fetchPatientIdentityHubApi(facilityId, hub.patient.id, activeStaff.id);
      setHub(refreshed.hub);
      setStatusMsg('Document marked as REPLACED and provenance logged. Scan the replacement ID when ready.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not update document status.');
    } finally {
      setBusyDocId(null);
    }
  };

  const TABS: Array<{ id: HubSection; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'registration', label: 'Registration', icon: UserCheck },
    { id: 'appointments', label: `Appointments (${hub?.appointments.length ?? 0})`, icon: Calendar },
    { id: 'lab', label: `Lab (${hub?.serviceRequests.length ?? 0})`, icon: FlaskConical },
    { id: 'history', label: 'Authorised History', icon: Stethoscope },
    { id: 'documents', label: `Identity Docs (${hub?.documentReferences.length ?? 0})`, icon: FileBadge2 },
    { id: 'audit', label: `Audit (${hub?.auditEvents.length ?? 0})`, icon: History },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-slate-900/45 backdrop-blur-xs hc:bg-black/75"
      role="dialog"
      aria-modal="true"
      aria-labelledby="patient-hub-title"
    >
      <div className="vg-modal w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-slate-600">
              <span className="font-semibold text-teal-800">
                {hub?.patient.vaaniGridPatientId ?? 'Loading canonical ID…'}
              </span>
              {hub && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{hub.patient.fhirResourceId}</span>
                  <span aria-hidden="true">·</span>
                  <span>{hub.facility.facilityCode}</span>
                  <span aria-hidden="true">·</span>
                  <span className="text-emerald-700 font-semibold">
                    {hub.patient.identityVerificationTier ?? 'staff_confirmed'}
                  </span>
                </>
              )}
            </div>
            <h2 id="patient-hub-title" className="text-lg font-bold text-slate-900 mt-0.5 truncate">
              {hub ? `${hub.patient.fullName} — Canonical Patient Identity Hub` : 'Patient Identity Hub'}
            </h2>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {hub && (
              <>
                <button
                  type="button"
                  onClick={() => void handlePinToVoice()}
                  className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 whitespace-nowrap"
                >
                  <Mic className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Use in VoiceOps</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onScanNewDocument();
                  }}
                  className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
                >
                  <ScanLine className="w-3.5 h-3.5 text-teal-700" />
                  <span className="hidden sm:inline">Scan ID</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Patient Identity Hub"
              className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Navigation Strip */}
        <div className="px-5 py-2.5 border-b border-slate-200 bg-slate-50/70 flex flex-wrap gap-1.5">
          {TABS.map((t) => {
            const Icon = t.icon;
            const active = section === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setSection(t.id)}
                className={`min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {errorMsg && (
            <div role="alert" className="p-3 rounded-lg border border-red-200 bg-red-50 text-xs text-red-900 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-red-700 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}
          {statusMsg && (
            <div role="status" className="p-3 rounded-lg border border-emerald-200 bg-emerald-50 text-xs text-emerald-900">
              {statusMsg}
            </div>
          )}

          {loading || !hub ? (
            <div className="py-10 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
              <RefreshCw className="w-4 h-4 animate-spin text-teal-700" />
              <span>Loading clinic-isolated Patient Identity Hub…</span>
            </div>
          ) : (
            <>
              {section === 'registration' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                    <div className="p-3 rounded-lg border border-slate-200 bg-white">
                      <p className="text-slate-500">Canonical VaaniGrid ID</p>
                      <p className="font-mono font-bold text-teal-800 mt-1">
                        {hub.patient.vaaniGridPatientId}
                      </p>
                    </div>
                    <div className="p-3 rounded-lg border border-slate-200 bg-white">
                      <p className="text-slate-500">Date of Birth &amp; Gender</p>
                      <p className="font-mono font-semibold text-slate-900 mt-1 tabular-nums">
                        {hub.patient.dob} · {hub.patient.gender}
                      </p>
                    </div>
                    <div className="p-3 rounded-lg border border-slate-200 bg-white">
                      <p className="text-slate-500">Registered Phone</p>
                      <p className="font-mono font-semibold text-slate-900 mt-1 tabular-nums">
                        {hub.patient.phone}
                      </p>
                    </div>
                    <div className="p-3 rounded-lg border border-slate-200 bg-white">
                      <p className="text-slate-500">ABHA Reference</p>
                      <p className="font-mono text-slate-900 mt-1">
                        {hub.patient.abhaId ?? 'Not linked'}
                      </p>
                    </div>
                    <div className="p-3 rounded-lg border border-slate-200 bg-white sm:col-span-2">
                      <p className="text-slate-500">Address</p>
                      <p className="text-slate-900 mt-1">
                        {hub.patient.address ?? 'Not provided'}
                      </p>
                    </div>
                  </div>

                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs space-y-2">
                    <p className="font-semibold text-slate-900">Recorded DPDP Consents (FHIR Consent)</p>
                    {hub.consentRecords.length === 0 ? (
                      <p className="text-slate-500">No granular consent records logged yet.</p>
                    ) : (
                      <div className="divide-y divide-slate-200/80">
                        {hub.consentRecords.map((c) => (
                          <div key={c.id} className="py-1.5 flex items-center justify-between gap-2">
                            <span className="font-mono text-slate-800">{c.scope}</span>
                            <span className="text-slate-600 truncate">{c.grantedBy}</span>
                            <span
                              className={`font-mono font-semibold ${
                                c.status === 'ACTIVE' ? 'text-emerald-700' : 'text-amber-700'
                              }`}
                            >
                              {c.status}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {section === 'appointments' && (
                <div className="border border-slate-200 rounded-lg overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                        <th className="py-2 px-3">Appointment</th>
                        <th className="py-2 px-3">Doctor &amp; Dept</th>
                        <th className="py-2 px-3">Slot</th>
                        <th className="py-2 px-3">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {hub.appointments.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="py-6 text-center text-slate-500">
                            No appointments booked for {hub.patient.vaaniGridPatientId} yet.
                          </td>
                        </tr>
                      ) : (
                        hub.appointments.map((apt) => (
                          <tr key={apt.id}>
                            <td className="py-2.5 px-3 font-mono text-slate-600">{apt.id}</td>
                            <td className="py-2.5 px-3 text-slate-900">
                              {apt.doctorName} · {apt.department}
                            </td>
                            <td className="py-2.5 px-3 font-mono tabular-nums">{apt.slotLabel}</td>
                            <td className="py-2.5 px-3 font-mono font-semibold text-teal-800">
                              {apt.status}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              )}

              {section === 'lab' && (
                <div className="space-y-3 text-xs">
                  {hub.serviceRequests.length === 0 ? (
                    <p className="text-slate-500 py-4">No diagnostic ServiceRequests for this patient yet.</p>
                  ) : (
                    hub.serviceRequests.map((sr) => (
                      <div key={sr.id} className="p-3.5 rounded-lg border border-slate-200 bg-white flex flex-wrap justify-between gap-2">
                        <div>
                          <p className="font-mono text-slate-500">{sr.fhirResourceId}</p>
                          <p className="font-semibold text-slate-900 mt-0.5">{sr.testNames.join(', ')}</p>
                        </div>
                        <span className="font-mono font-semibold text-emerald-700">
                          {sr.authorizationStatus}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              )}

              {section === 'history' && (
                <div className="space-y-4 text-xs">
                  <div className="p-3.5 rounded-lg border border-teal-200 bg-teal-50/60 text-teal-950 flex items-start gap-2">
                    <ShieldCheck className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-semibold">Clinical Safety Boundary Enforced</p>
                      <p className="mt-0.5 leading-snug">{hub.clinicalHistoryBoundaryNotice}</p>
                    </div>
                  </div>

                  {hub.patient.authorizedClinicalSummary ? (
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      <div className="p-3.5 rounded-lg border border-slate-200 bg-white space-y-1.5">
                        <p className="font-semibold text-slate-900">Recorded Conditions</p>
                        {hub.patient.authorizedClinicalSummary.conditions.length === 0 ? (
                          <p className="text-slate-500">None recorded</p>
                        ) : (
                          <ul className="list-disc pl-4 space-y-1 text-slate-700">
                            {hub.patient.authorizedClinicalSummary.conditions.map((c, idx) => (
                              <li key={idx}>
                                <span className="font-medium text-slate-900">{c.display}</span>
                                <span className="block text-[10px] font-mono text-slate-500">
                                  {c.code} · {c.recordedBy}
                                </span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                      <div className="p-3.5 rounded-lg border border-slate-200 bg-white space-y-1.5">
                        <p className="font-semibold text-slate-900">Active Medications</p>
                        {hub.patient.authorizedClinicalSummary.medications.length === 0 ? (
                          <p className="text-slate-500">None recorded</p>
                        ) : (
                          <ul className="list-disc pl-4 space-y-1 text-slate-700">
                            {hub.patient.authorizedClinicalSummary.medications.map((m, idx) => (
                              <li key={idx}>
                                <span className="font-medium text-slate-900">{m.name}</span> ({m.dosage})
                                <span className="block text-[10px] font-mono text-slate-500">
                                  Verified by {m.verifiedBy}
                                </span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                      <div className="p-3.5 rounded-lg border border-slate-200 bg-white space-y-1.5">
                        <p className="font-semibold text-slate-900">Allergies & Clinical Notes</p>
                        {hub.patient.authorizedClinicalSummary.observations.length === 0 ? (
                          <p className="text-slate-500">None recorded</p>
                        ) : (
                          <ul className="list-disc pl-4 space-y-1 text-slate-700">
                            {hub.patient.authorizedClinicalSummary.observations.map((o, idx) => (
                              <li key={idx}>
                                <span className="font-medium text-slate-900">{o.name}:</span> {o.value}
                                <span className="block text-[10px] font-mono text-slate-500">
                                  {o.recordedBy}
                                </span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                      <div className="md:col-span-3 text-[11px] font-mono text-slate-500 flex flex-wrap justify-between gap-2">
                        <span>{hub.patient.authorizedClinicalSummary.sourceNotice}</span>
                        <span>
                          Separate External ABDM HIE Consent:{' '}
                          {hub.patient.authorizedClinicalSummary.externalHieConsentGranted
                            ? 'GRANTED'
                            : 'NOT GRANTED'}
                        </span>
                      </div>
                    </div>
                  ) : (
                    <p className="text-slate-500">No clinician-entered clinical history on file.</p>
                  )}
                </div>
              )}

              {section === 'documents' && (
                <div className="space-y-3 text-xs">
                  {hub.documentReferences.length === 0 ? (
                    <p className="text-slate-500 py-4">
                      No identity documents attached (patient may have used Alternative Registration).
                    </p>
                  ) : (
                    hub.documentReferences.map((doc) => (
                      <div
                        key={doc.id}
                        className="p-3.5 rounded-lg border border-slate-200 bg-white flex flex-wrap items-center justify-between gap-3"
                      >
                        <div className="space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2 font-mono">
                            <span className="font-semibold text-slate-900">{doc.documentType}</span>
                            <span aria-hidden="true">·</span>
                            <span className="text-teal-800">{doc.maskedIdentifier}</span>
                            <span aria-hidden="true">·</span>
                            <span
                              className={
                                doc.status === 'CURRENT'
                                  ? 'text-emerald-700 font-semibold'
                                  : 'text-amber-700 font-semibold'
                              }
                            >
                              {doc.status}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-600">
                            {doc.fhirResourceId} · Tier: {doc.verificationTier} · Verified by{' '}
                            {doc.verifiedByName ?? doc.uploadedByName}
                            {doc.expiryDate ? ` · Expires ${doc.expiryDate}` : ''}
                          </p>
                        </div>
                        {doc.status === 'CURRENT' && (
                          <button
                            type="button"
                            disabled={busyDocId === doc.id}
                            onClick={() => void handleReplaceDoc(doc.id)}
                            className="min-h-[34px] px-3 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-50"
                          >
                            {busyDocId === doc.id ? 'Updating…' : 'Mark Replaced'}
                          </button>
                        )}
                      </div>
                    ))
                  )}
                </div>
              )}

              {section === 'audit' && (
                <div className="space-y-3 text-xs">
                  {hub.provenanceRecords.length > 0 && (
                    <div className="p-3 rounded-lg border border-slate-200 bg-slate-50 space-y-1.5">
                      <p className="font-semibold text-slate-900">FHIR Provenance Trail</p>
                      {hub.provenanceRecords.map((p) => (
                        <div key={p.id} className="font-mono text-[11px] text-slate-700">
                          {p.activity} · {p.agentName} · {p.staffName} · {p.fhirResourceId}
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="border border-slate-200 rounded-lg overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                          <th className="py-2 px-3">Action</th>
                          <th className="py-2 px-3">Staff</th>
                          <th className="py-2 px-3">Outcome</th>
                          <th className="py-2 px-3">Redacted Summary</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {hub.auditEvents.slice(0, 12).map((evt) => (
                          <tr key={evt.id}>
                            <td className="py-2 px-3 font-mono text-slate-900 whitespace-nowrap">
                              {evt.action}
                            </td>
                            <td className="py-2 px-3 text-slate-700 whitespace-nowrap">
                              {evt.actorName}
                            </td>
                            <td className="py-2 px-3 font-mono font-semibold text-emerald-700 whitespace-nowrap">
                              {evt.outcome}
                            </td>
                            <td className="py-2 px-3 text-slate-600">{evt.summaryRedacted}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
