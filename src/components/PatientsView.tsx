import React, { useEffect, useMemo, useState } from 'react';
import { CalendarPlus, ScanLine, Search, UserCheck, UserPlus } from 'lucide-react';
import { generateClinicMorningSlots } from '../domain/clinicConfig';
import type { FacilitySnapshot } from '../domain/healthOpsStore';
import { searchPatientsInFacility } from '../domain/patientMatcher';
import type { StaffMember } from '../domain/types';
import { createAppointmentDirect, registerPatientDirect } from '../services/api';

interface PatientsViewProps {
  snapshot: FacilitySnapshot;
  activeStaff: StaffMember;
  onStateUpdate: (next: FacilitySnapshot) => void;
  onOpenPatientHub?: (patientId: string) => void;
  onScanPatientId?: () => void;
}

export const PatientsView: React.FC<PatientsViewProps> = ({
  snapshot,
  activeStaff,
  onStateUpdate,
  onOpenPatientHub,
  onScanPatientId,
}) => {
  const [search, setSearch] = useState('');
  const [fullName, setFullName] = useState('');
  const [dob, setDob] = useState('');
  const [phone, setPhone] = useState('');
  const [gender, setGender] = useState<'male' | 'female' | 'other'>('female');

  const [apptPatientId, setApptPatientId] = useState(snapshot.patients[0]?.id ?? '');
  useEffect(() => {
    if (!snapshot.patients.some((p) => p.id === apptPatientId)) {
      setApptPatientId(snapshot.patients[0]?.id ?? '');
    }
  }, [snapshot.facility.id, snapshot.patients, apptPatientId]);
  const availableSlots = useMemo(() => {
    const morning = generateClinicMorningSlots(snapshot.clinicProfile);
    return Array.from(new Set([...morning, '12:00 PM', '2:30 PM', '4:00 PM']));
  }, [snapshot.clinicProfile]);

  const [apptSlot, setApptSlot] = useState(availableSlots[0] ?? '10:30 AM');
  useEffect(() => {
    if (!availableSlots.includes(apptSlot) && availableSlots[0]) {
      setApptSlot(availableSlots[0]);
    }
  }, [availableSlots, apptSlot]);
  const [apptNotes, setApptNotes] = useState('');

  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const doctors = useMemo(
    () => snapshot.staff.filter((s) => s.role === 'DOCTOR'),
    [snapshot.staff]
  );

  const filteredPatients = useMemo(() => {
    const q = search.trim();
    if (!q) return snapshot.patients;
    const direct = snapshot.patients.filter(
      (p) =>
        p.fhirResourceId.toLowerCase().includes(q.toLowerCase()) ||
        p.vaaniGridPatientId.toLowerCase().includes(q.toLowerCase())
    );
    if (direct.length > 0) return direct;
    return searchPatientsInFacility(snapshot.patients, snapshot.facility.id, q).candidates;
  }, [snapshot.patients, snapshot.facility.id, search]);

  const handleRegisterPatient = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    if (!fullName.trim() || !dob.trim() || !phone.trim()) {
      setErrorMsg('Full name, date of birth, and registered phone are mandatory.');
      return;
    }
    setBusy(true);
    try {
      const res = await registerPatientDirect({
        facilityId: snapshot.facility.id,
        actorId: activeStaff.id,
        fullName,
        dob,
        gender,
        phone,
      });
      onStateUpdate(res.state);
      setFullName('');
      setDob('');
      setPhone('');
      setSuccessMsg(`Registered FHIR patient record and recorded audit trail.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Patient registration failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleBookAppointment = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    const patientId = apptPatientId || snapshot.patients[0]?.id;
    if (!patientId) {
      setErrorMsg('Please select a patient first.');
      return;
    }
    setBusy(true);
    try {
      const res = await createAppointmentDirect({
        facilityId: snapshot.facility.id,
        actorId: activeStaff.id,
        patientRefId: patientId,
        doctorId: doctors[0]?.id ?? 'stf-doc-01',
        slotLabel: apptSlot,
        notes: apptNotes,
      });
      onStateUpdate(res.state);
      setApptNotes('');
      setSuccessMsg(`Appointment request created for ${apptSlot}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Appointment request failed.');
    } finally {
      setBusy(false);
    }
  };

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

      {/* Patient Directory + Registration Split */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <section className="xl:col-span-8 vg-panel p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Canonical Patient Master (FHIR R4)
              </h2>
              <p className="text-xs text-slate-500">
                Facility-scoped canonical VG-PAT records · {snapshot.facility.name}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              <div className="relative flex-1 sm:w-60">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="search"
                  aria-label="Search patients"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Name, phone, VG-PAT ID"
                  className="w-full pl-9 pr-3 py-1.5 text-sm border border-slate-300 rounded-lg bg-white focus:border-teal-600 focus:outline-none"
                />
              </div>
              {onScanPatientId && (
                <button
                  type="button"
                  onClick={onScanPatientId}
                  className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 whitespace-nowrap"
                >
                  <ScanLine className="w-3.5 h-3.5" />
                  <span>Scan Patient ID</span>
                </button>
              )}
            </div>
          </div>

          <div className="overflow-x-auto border border-slate-200 rounded-lg">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <th className="py-2.5 px-3 font-medium">Patient &amp; Canonical ID</th>
                  <th className="py-2.5 px-3 font-medium">DOB</th>
                  <th className="py-2.5 px-3 font-medium">Phone</th>
                  <th className="py-2.5 px-3 font-medium">Verification Tier</th>
                  <th className="py-2.5 px-3 font-medium text-right">Identity Hub</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredPatients.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-6 text-center text-slate-500">
                      No matching patients in {snapshot.facility.facilityCode}.
                    </td>
                  </tr>
                ) : (
                  filteredPatients.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-3">
                        <div className="font-medium text-slate-900">{p.fullName}</div>
                        <div className="font-mono text-[11px] text-teal-800">
                          {p.vaaniGridPatientId} · <span className="text-slate-500">{p.fhirResourceId}</span>
                        </div>
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {p.dob}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {p.phone}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[11px] text-emerald-700 whitespace-nowrap">
                        {(p.identityVerificationTier ?? 'staff_confirmed').replace(/_/g, ' ')}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        {onOpenPatientHub ? (
                          <button
                            type="button"
                            onClick={() => onOpenPatientHub(p.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-teal-800 bg-white border border-slate-300 rounded-md hover:border-teal-600 hover:bg-teal-50/50 whitespace-nowrap"
                          >
                            <UserCheck className="w-3.5 h-3.5" />
                            <span>Identity Hub</span>
                          </button>
                        ) : (
                          <span className="font-mono text-emerald-700">{p.consentStatus}</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* Direct Registration Form */}
        <section className="xl:col-span-4 vg-panel p-5 space-y-4">
          <div className="flex items-center gap-2">
            <UserPlus className="w-4 h-4 text-teal-700" />
            <h3 className="text-sm font-semibold text-slate-900">Register New Patient</h3>
          </div>
          <p className="text-xs text-slate-500">
            Enforces RBAC ({activeStaff.role}) and prevents duplicate FHIR registration.
          </p>

          <form onSubmit={handleRegisterPatient} className="space-y-3">
            <div>
              <label htmlFor="reg-fullname" className="block text-xs font-medium text-slate-700 mb-1">
                Full Name
              </label>
              <input
                id="reg-fullname"
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="e.g. Meenakshi Iyer"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="reg-dob" className="block text-xs font-medium text-slate-700 mb-1">
                  Date of Birth
                </label>
                <input
                  id="reg-dob"
                  type="date"
                  value={dob}
                  onChange={(e) => setDob(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                />
              </div>
              <div>
                <label htmlFor="reg-gender" className="block text-xs font-medium text-slate-700 mb-1">
                  Gender
                </label>
                <select
                  id="reg-gender"
                  value={gender}
                  onChange={(e) => setGender(e.target.value as 'male' | 'female' | 'other')}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="female">Female</option>
                  <option value="male">Male</option>
                  <option value="other">Other</option>
                </select>
              </div>
            </div>
            <div>
              <label htmlFor="reg-phone" className="block text-xs font-medium text-slate-700 mb-1">
                Registered Phone
              </label>
              <input
                id="reg-phone"
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+91-9876500112"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white font-mono"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="w-full py-2 px-4 text-sm font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-50"
            >
              Create FHIR Patient Record
            </button>
          </form>
        </section>
      </div>

      {/* Appointments Schedule + Quick Booking */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <section className="xl:col-span-8 vg-panel p-5 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Appointment Schedule</h2>
            <p className="text-xs text-slate-500">
              OPD requests and confirmed consultations for {snapshot.facility.name}
            </p>
          </div>
          <div className="overflow-x-auto border border-slate-200 rounded-lg">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <th className="py-2.5 px-3 font-medium">ID</th>
                  <th className="py-2.5 px-3 font-medium">Patient</th>
                  <th className="py-2.5 px-3 font-medium">Doctor</th>
                  <th className="py-2.5 px-3 font-medium">Slot</th>
                  <th className="py-2.5 px-3 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {snapshot.appointments.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-6 text-center text-slate-500">
                      No appointments scheduled yet in {snapshot.facility.name}.
                    </td>
                  </tr>
                ) : (
                  snapshot.appointments.map((apt) => (
                    <tr key={apt.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-3 font-mono text-slate-500 whitespace-nowrap">{apt.id}</td>
                      <td className="py-2.5 px-3 font-medium text-slate-900 whitespace-nowrap">{apt.patientName}</td>
                      <td className="py-2.5 px-3 text-slate-700 whitespace-nowrap">
                        {apt.doctorName} · {apt.department}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-slate-800 whitespace-nowrap">
                        {apt.slotLabel}
                      </td>
                      <td
                        className={`py-2.5 px-3 font-mono font-medium whitespace-nowrap ${
                          apt.status === 'CONFIRMED'
                            ? 'text-emerald-700'
                            : apt.status === 'CANCELLED'
                              ? 'text-red-700'
                              : 'text-amber-700'
                        }`}
                      >
                        {apt.status}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        <section className="xl:col-span-4 vg-panel p-5 space-y-4">
          <div className="flex items-center gap-2">
            <CalendarPlus className="w-4 h-4 text-teal-700" />
            <h3 className="text-sm font-semibold text-slate-900">Request Appointment</h3>
          </div>
          <form onSubmit={handleBookAppointment} className="space-y-3">
            <div>
              <label htmlFor="appt-patient" className="block text-xs font-medium text-slate-700 mb-1">
                Patient
              </label>
              <select
                id="appt-patient"
                value={apptPatientId}
                onChange={(e) => setApptPatientId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                {snapshot.patients.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.fullName} ({p.dob})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="appt-slot" className="block text-xs font-medium text-slate-700 mb-1">
                Time Slot ({doctors[0]?.name ?? 'OPD Doctor'})
              </label>
              <select
                id="appt-slot"
                value={apptSlot}
                onChange={(e) => setApptSlot(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                {availableSlots.map((slot) => (
                  <option key={slot} value={slot}>
                    {slot}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="appt-notes" className="block text-xs font-medium text-slate-700 mb-1">
                Operational Notes
              </label>
              <input
                id="appt-notes"
                type="text"
                value={apptNotes}
                onChange={(e) => setApptNotes(e.target.value)}
                placeholder="Reason for visit"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="w-full py-2 px-4 text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50"
            >
              Submit Appointment Request
            </button>
          </form>
        </section>
      </div>
    </div>
  );
};
