import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Sliders,
  AlertTriangle,
  Building2,
  Calculator,
  Gauge,
  ShieldCheck,
} from 'lucide-react';
import type { FacilitySnapshot } from '../domain/healthOpsStore';
import {
  generateClinicMorningSlots,
  type ClinicOperationalProfile,
  type ClinicPilotTier,
  type DeploymentPreference,
  type VoiceVerificationStrategy,
} from '../domain/clinicConfig';
import {
  BUSY_CLINIC_BENCHMARK_CONDITIONS,
  calculateClinicUnitEconomics,
  CLINIC_SIZE_PRESETS,
  PERFORMANCE_TARGETS,
  SAAS_PLANS,
  STT_V2_RATE_PER_MINUTE_USD,
} from '../domain/unitEconomics';
import { Cloud } from 'lucide-react';
import type { StaffMember, StaffRole, SupportedLanguage } from '../domain/types';
import { updateClinicProfileApi } from '../services/api';
import { useFirebase } from '../firebase/FirebaseProvider';
import type { UserThemeController } from '../hooks/useUserTheme';
import { ThemePreferenceSection } from './ThemePreferenceSection';

function safeClampNumber(raw: string, min: number, max: number, fallback: number): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

interface ClinicConfigEconomicsViewProps {
  snapshot: FacilitySnapshot;
  activeStaff: StaffMember;
  onStateUpdate: (next: FacilitySnapshot) => void;
  onSwitchStaffRole: (role: StaffRole) => void;
  userTheme: UserThemeController;
}

const ALL_LANGUAGES: Array<{ id: SupportedLanguage; label: string }> = [
  { id: 'kannada', label: 'Kannada' },
  { id: 'hinglish', label: 'Hinglish' },
  { id: 'hindi', label: 'Hindi' },
  { id: 'english', label: 'English' },
];

export const ClinicConfigEconomicsView: React.FC<ClinicConfigEconomicsViewProps> = ({
  snapshot,
  activeStaff,
  onStateUpdate,
  onSwitchStaffRole,
  userTheme,
}) => {
  const { user, cloudClinicConfigs, saveCloudClinicConfig } = useFirebase();
  const profile = snapshot.clinicProfile;
  const savedCloudConfig = cloudClinicConfigs[snapshot.facility.id];

  // Clinic Configuration Engine local form state
  const [clinicName, setClinicName] = useState(profile.clinicName);
  const [languages, setLanguages] = useState<SupportedLanguage[]>(profile.languages);
  const [workingHoursStart, setWorkingHoursStart] = useState(profile.workingHoursStart);
  const [workingHoursEnd, setWorkingHoursEnd] = useState(profile.workingHoursEnd);
  const [slotDuration, setSlotDuration] = useState<15 | 30>(profile.appointmentDurationMinutes);
  const [clinicianApprovalLabs, setClinicianApprovalLabs] = useState(
    profile.clinicianApprovalRequiredForLabs
  );
  const [cancellationCutoffHours, setCancellationCutoffHours] = useState(
    profile.cancellationCutoffHours
  );
  const [escalationContact, setEscalationContact] = useState(profile.escalationContact);

  // Section 10: Three Architectural Pilot Decisions
  const [deploymentPref, setDeploymentPref] = useState<DeploymentPreference>(
    profile.deploymentPreference
  );
  const [verificationStrategy, setVerificationStrategy] = useState<VoiceVerificationStrategy>(
    profile.voiceVerificationStrategy
  );
  const [pilotTier, setPilotTier] = useState<ClinicPilotTier>(profile.pilotTier);

  // Interactive Clinic Usage & Unit Economics Calculator state
  const [activeStaffCount, setActiveStaffCount] = useState(15);
  const [tasksPerDay, setTasksPerDay] = useState(20);
  const [avgAudioMin, setAvgAudioMin] = useState(2.0);
  const [workingDays, setWorkingDays] = useState(26);
  const [includeParallelStt, setIncludeParallelStt] = useState(false);
  const [sharedInfraUsd, setSharedInfraUsd] = useState(55);
  const [operationsUsd, setOperationsUsd] = useState(95);
  const [monthlyRevenueUsd, setMonthlyRevenueUsd] = useState(699);

  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setClinicName(profile.clinicName);
    setLanguages(profile.languages);
    setWorkingHoursStart(profile.workingHoursStart);
    setWorkingHoursEnd(profile.workingHoursEnd);
    setSlotDuration(profile.appointmentDurationMinutes);
    setClinicianApprovalLabs(profile.clinicianApprovalRequiredForLabs);
    setCancellationCutoffHours(profile.cancellationCutoffHours);
    setEscalationContact(profile.escalationContact);
    setDeploymentPref(profile.deploymentPreference);
    setVerificationStrategy(profile.voiceVerificationStrategy);
    setPilotTier(profile.pilotTier);
    setIncludeParallelStt(profile.voiceVerificationStrategy === 'GEMINI_LIVE_PARALLEL_STT');
  }, [profile]);

  const applyPreset = (tier: ClinicPilotTier) => {
    const preset = CLINIC_SIZE_PRESETS.find((p) => p.id === tier) ?? CLINIC_SIZE_PRESETS[1];
    setPilotTier(tier);
    setActiveStaffCount(preset.activeStaff);
    setTasksPerDay(preset.voiceTasksPerStaffPerDay);
    setAvgAudioMin(preset.avgAudioMinutesPerTask);
    setWorkingDays(preset.workingDaysPerMonth);
    setSharedInfraUsd(preset.sharedInfraAllocationUsd);
    setOperationsUsd(preset.operationsCostUsd);
    setMonthlyRevenueUsd(preset.monthlySubscriptionRevenueUsd);
  };

  const toggleLanguage = (lang: SupportedLanguage) => {
    setLanguages((prev) => {
      if (prev.includes(lang)) {
        if (prev.length === 1) return prev;
        return prev.filter((l) => l !== lang);
      }
      return [...prev, lang];
    });
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMsg(null);
    setSaveMessage(null);
    try {
      const patch: Partial<ClinicOperationalProfile> = {
        clinicName: clinicName.trim() || profile.clinicName,
        languages,
        workingHoursStart,
        workingHoursEnd,
        appointmentDurationMinutes: slotDuration,
        clinicianApprovalRequiredForLabs: clinicianApprovalLabs,
        cancellationCutoffHours,
        escalationContact: escalationContact.trim() || profile.escalationContact,
        deploymentPreference: deploymentPref,
        voiceVerificationStrategy: verificationStrategy,
        pilotTier,
        activeStaffCount,
      };
      const res = await updateClinicProfileApi(snapshot.facility.id, {
        actorId: activeStaff.id,
        patch,
      });
      onStateUpdate(res.state);
      if (user) {
        await saveCloudClinicConfig(res.clinicProfile);
      }
      setSaveMessage(
        `Saved operational profile for ${res.clinicProfile.clinicName} (${res.clinicProfile.appointmentDurationMinutes}-min slots, ${res.clinicProfile.workingHoursStart}–${res.clinicProfile.workingHoursEnd})${user ? ' and synced to Firestore.' : '.'}`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save clinic configuration.');
    } finally {
      setSaving(false);
    }
  };

  const handleLoadCloudProfile = () => {
    if (!savedCloudConfig) return;
    setClinicName(savedCloudConfig.clinicName);
    setLanguages(savedCloudConfig.languages);
    setWorkingHoursStart(savedCloudConfig.workingHoursStart);
    setWorkingHoursEnd(savedCloudConfig.workingHoursEnd);
    setSlotDuration(savedCloudConfig.appointmentDurationMinutes);
    setClinicianApprovalLabs(savedCloudConfig.clinicianApprovalRequiredForLabs);
    setCancellationCutoffHours(savedCloudConfig.cancellationCutoffHours);
    setEscalationContact(savedCloudConfig.escalationContact);
    setDeploymentPref(savedCloudConfig.deploymentPreference);
    setVerificationStrategy(savedCloudConfig.voiceVerificationStrategy);
    setPilotTier(savedCloudConfig.pilotTier);
    setActiveStaffCount(savedCloudConfig.activeStaffCount);
    setIncludeParallelStt(
      savedCloudConfig.voiceVerificationStrategy === 'GEMINI_LIVE_PARALLEL_STT'
    );
    setSaveMessage(
      `Loaded Firestore cloud configuration for ${savedCloudConfig.clinicName}. Save to apply to active clinic session.`
    );
  };

  const economics = useMemo(
    () =>
      calculateClinicUnitEconomics({
        activeStaff: activeStaffCount,
        voiceTasksPerStaffPerDay: tasksPerDay,
        avgAudioMinutesPerTask: avgAudioMin,
        workingDaysPerMonth: workingDays,
        includeParallelSttV2: includeParallelStt,
        sharedInfraAllocationUsd: sharedInfraUsd,
        operationsCostUsd: operationsUsd,
        monthlySubscriptionRevenueUsd: monthlyRevenueUsd,
      }),
    [
      activeStaffCount,
      tasksPerDay,
      avgAudioMin,
      workingDays,
      includeParallelStt,
      sharedInfraUsd,
      operationsUsd,
      monthlyRevenueUsd,
    ]
  );

  const presetSummaries = useMemo(
    () =>
      CLINIC_SIZE_PRESETS.map((preset) => ({
        preset,
        result: calculateClinicUnitEconomics({
          ...preset,
          includeParallelSttV2: true,
        }),
      })),
    []
  );

  const previewSlots = useMemo(
    () =>
      generateClinicMorningSlots({
        ...profile,
        workingHoursStart,
        workingHoursEnd,
        appointmentDurationMinutes: slotDuration,
      }),
    [profile, workingHoursStart, workingHoursEnd, slotDuration]
  );

  const maxChartMinutes = Math.max(60000, economics.monthlyAudioMinutes);
  const isAdmin = activeStaff.role === 'HOSPITAL_ADMIN';

  return (
    <div className="space-y-6 sm:space-y-8">
      {/* Section 0: User-Specific Workspace Theme Preference (Clinic Clinical Liquid Glass / High Contrast) */}
      <ThemePreferenceSection userTheme={userTheme} />

      {/* Section 1: Clinic Configuration Engine */}
      <section className="vg-panel p-4 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-200">
          <div>
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <Building2 className="w-4 h-4 text-teal-700" />
              <span>Clinic Configuration Engine</span>
            </h2>
            <p className="text-xs text-slate-600 mt-1">
              Configure operational rules, slot duration, languages, and escalation policies per clinic without redeployment.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {user && savedCloudConfig && (
              <button
                type="button"
                onClick={handleLoadCloudProfile}
                className="min-h-[44px] inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap hc:border-2 hc:border-black hc:text-black"
              >
                <Cloud className="w-3.5 h-3.5 text-teal-700" />
                <span>Load Firestore Profile</span>
              </button>
            )}
            {!isAdmin && (
              <button
                type="button"
                onClick={() => onSwitchStaffRole('HOSPITAL_ADMIN')}
                className="min-h-[44px] px-3.5 py-2 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded-lg hover:bg-teal-100 transition-colors whitespace-nowrap hc:border-2 hc:border-black hc:text-black hc:bg-white hc:hover:bg-slate-100"
              >
                Switch to Clinic Admin to Edit
              </button>
            )}
          </div>
        </div>

        {errorMsg && (
          <div role="alert" className="flex items-start gap-2.5 p-3.5 rounded-lg border border-red-200 bg-red-50 text-xs text-red-800">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
            <span>{errorMsg}</span>
          </div>
        )}

        {saveMessage && (
          <div role="status" className="flex items-start gap-2.5 p-3.5 rounded-lg border border-emerald-200 bg-emerald-50 text-xs text-emerald-900">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700" />
            <span>{saveMessage}</span>
          </div>
        )}

        <form onSubmit={handleSaveProfile} className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
            <div className="md:col-span-2">
              <label htmlFor="cfg-clinic-name" className="block text-xs font-medium text-slate-700 mb-1.5">
                Clinic Name
              </label>
              <input
                id="cfg-clinic-name"
                type="text"
                value={clinicName}
                onChange={(e) => setClinicName(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white text-slate-900 focus:border-teal-600 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="cfg-hours-start" className="block text-xs font-medium text-slate-700 mb-1.5">
                Working Hours Start
              </label>
              <input
                id="cfg-hours-start"
                type="time"
                value={workingHoursStart}
                onChange={(e) => setWorkingHoursStart(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg bg-white text-slate-900"
              />
            </div>

            <div>
              <label htmlFor="cfg-hours-end" className="block text-xs font-medium text-slate-700 mb-1.5">
                Working Hours End
              </label>
              <input
                id="cfg-hours-end"
                type="time"
                value={workingHoursEnd}
                onChange={(e) => setWorkingHoursEnd(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg bg-white text-slate-900"
              />
            </div>

            <div>
              <label htmlFor="cfg-slot-duration" className="block text-xs font-medium text-slate-700 mb-1.5">
                Appointment Duration
              </label>
              <select
                id="cfg-slot-duration"
                value={slotDuration}
                onChange={(e) => setSlotDuration(Number(e.target.value) as 15 | 30)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white text-slate-900"
              >
                <option value={15}>15 minutes</option>
                <option value={30}>30 minutes</option>
              </select>
            </div>

            <div>
              <label htmlFor="cfg-cancel-cutoff" className="block text-xs font-medium text-slate-700 mb-1.5">
                Cancellation Cutoff (Hours)
              </label>
              <input
                id="cfg-cancel-cutoff"
                type="number"
                min={0}
                max={48}
                value={cancellationCutoffHours}
                onChange={(e) =>
                  setCancellationCutoffHours(safeClampNumber(e.target.value, 0, 48, 0))
                }
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg bg-white text-slate-900"
              />
            </div>

            <div className="md:col-span-2">
              <label htmlFor="cfg-escalation" className="block text-xs font-medium text-slate-700 mb-1.5">
                Escalation Owner
              </label>
              <input
                id="cfg-escalation"
                type="text"
                value={escalationContact}
                onChange={(e) => setEscalationContact(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white text-slate-900"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 pt-3 border-t border-slate-200">
            <div className="space-y-2.5">
              <p className="text-xs font-medium text-slate-700">Enabled Clinic Languages</p>
              <div className="flex flex-wrap gap-2">
                {ALL_LANGUAGES.map((lang) => {
                  const active = languages.includes(lang.id);
                  return (
                    <button
                      key={lang.id}
                      type="button"
                      onClick={() => toggleLanguage(lang.id)}
                      aria-pressed={active}
                      className={`px-3.5 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-teal-50 border-teal-600 text-teal-900'
                          : 'bg-white border-slate-300 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {lang.label}
                    </button>
                  );
                })}
              </div>
              <p className="text-xs text-slate-500">
                Generated morning slots ({slotDuration}m):{' '}
                <span className="font-mono text-slate-700">{previewSlots.join(' · ')}</span>
              </p>
            </div>

            <div className="space-y-2.5">
              <p className="text-xs font-medium text-slate-700">Platform Safety Invariants (Locked)</p>
              <label className="flex items-start gap-2.5 text-sm text-slate-800 cursor-not-allowed">
                <input
                  type="checkbox"
                  checked={true}
                  disabled
                  readOnly
                  aria-label="Clinician approval mandatory for all laboratory ServiceRequests (Platform safety invariant locked)"
                  className="w-4 h-4 mt-0.5 accent-teal-700 opacity-80"
                />
                <span>
                  Clinician approval mandatory for all laboratory ServiceRequests{' '}
                  <span className="text-xs font-medium text-teal-800">
                    (Platform safety invariant — locked)
                  </span>
                </span>
              </label>
              <div className="text-xs text-slate-600 flex flex-wrap items-center gap-2">
                <ShieldCheck className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                <span>Patient matching scope: Facility-scoped ({snapshot.facility.facilityCode}) · Locked</span>
                <span aria-hidden="true">·</span>
                <span>Approved catalogue: {profile.approvedLabCatalogue.length} lab tests</span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-200">
            <span className="text-xs text-slate-500">
              Active staff roles: {profile.activeRoles.map((r) => r.replace('_', ' ')).join(' · ')}
            </span>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[42px] px-4 py-2.5 text-sm font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-50 transition-colors whitespace-nowrap hc:bg-[#064E3B] hc:hover:bg-[#022C22] hc:border-2 hc:border-black"
            >
              {saving ? 'Saving Profile...' : 'Save Clinic Configuration'}
            </button>
          </div>
        </form>
      </section>

      {/* Section 2: Three Pilot Architecture Decisions */}
      <section className="vg-panel p-4 sm:p-6 space-y-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
            <Sliders className="w-4 h-4 text-teal-700" />
            <span>Pilot Architecture Decisions (Bengaluru 15-Staff Clinic Pilot)</span>
          </h2>
          <p className="text-xs text-slate-600 mt-1">
            Lock deployment model, verification routing, and pilot scale. Changes update the live unit economics calculator below.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 pt-2">
          <div className="space-y-2">
            <p className="text-xs font-semibold text-slate-800">1. Deployment preference</p>
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => setDeploymentPref('GCP_NATIVE')}
                className={`w-full text-left p-3 rounded-lg border text-xs transition-colors ${
                  deploymentPref === 'GCP_NATIVE'
                    ? 'border-teal-600 bg-teal-50/70 text-slate-900'
                    : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                }`}
              >
                <div className="font-semibold">Google Cloud native (Recommended)</div>
                <div className="text-slate-600 mt-0.5">
                  Gemini 3.8 Live, Cloud Run, Cloud SQL, Healthcare API
                </div>
              </button>
              <button
                type="button"
                onClick={() => setDeploymentPref('HYBRID')}
                className={`w-full text-left p-3 rounded-lg border text-xs transition-colors ${
                  deploymentPref === 'HYBRID'
                    ? 'border-teal-600 bg-teal-50/70 text-slate-900'
                    : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                }`}
              >
                <div className="font-semibold">Hybrid backend</div>
                <div className="text-slate-600 mt-0.5">
                  Google AI voice gateway with independently deployed clinic EHR
                </div>
              </button>
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-semibold text-slate-800">2. Voice verification strategy</p>
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => {
                  setVerificationStrategy('GEMINI_LIVE_SELECTIVE');
                  setIncludeParallelStt(false);
                }}
                className={`w-full text-left p-3 rounded-lg border text-xs transition-colors ${
                  verificationStrategy === 'GEMINI_LIVE_SELECTIVE'
                    ? 'border-teal-600 bg-teal-50/70 text-slate-900'
                    : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                }`}
              >
                <div className="font-semibold">Gemini Live + selective verification (Recommended)</div>
                <div className="text-slate-600 mt-0.5">
                  Secondary STT only for uncertain names, test aliases, or high noise
                </div>
              </button>
              <button
                type="button"
                onClick={() => {
                  setVerificationStrategy('GEMINI_LIVE_PARALLEL_STT');
                  setIncludeParallelStt(true);
                }}
                className={`w-full text-left p-3 rounded-lg border text-xs transition-colors ${
                  verificationStrategy === 'GEMINI_LIVE_PARALLEL_STT'
                    ? 'border-teal-600 bg-teal-50/70 text-slate-900'
                    : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                }`}
              >
                <div className="font-semibold">Gemini Live + always-parallel STT V2</div>
                <div className="text-slate-600 mt-0.5">
                  Dual-stream transcription on 100% of audio ($0.016/min reference)
                </div>
              </button>
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-semibold text-slate-800">3. First clinic pilot scale</p>
            <div className="space-y-2">
              {CLINIC_SIZE_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => applyPreset(preset.id)}
                  className={`w-full text-left px-3 py-2.5 rounded-lg border text-xs flex items-center justify-between gap-2 transition-colors ${
                    pilotTier === preset.id
                      ? 'border-teal-600 bg-teal-50/70 text-slate-900'
                      : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                  }`}
                >
                  <span className="font-semibold">{preset.label}</span>
                  <span className="font-mono text-slate-600 tabular-nums">
                    {preset.activeStaff} staff · {preset.planName}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Section 3: Per-Clinic Unit Economics & Interactive Calculator */}
      <section className="vg-panel p-4 sm:p-6 space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-200">
          <div>
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <Calculator className="w-4 h-4 text-teal-700" />
              <span>Per-Clinic Unit Economics &amp; Usage Calculator</span>
            </h2>
            <p className="text-xs text-slate-600 mt-1">
              Model monthly voice minutes, selective vs full Speech-to-Text V2 cost, cost per active staff, cost per completed workflow, and gross margin.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg max-w-full" role="group" aria-label="Clinic Size Presets">
            {CLINIC_SIZE_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => applyPreset(preset.id)}
                className={`min-h-[36px] px-2.5 sm:px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  pilotTier === preset.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {preset.id === 'SMALL' ? 'Small (5)' : preset.id === 'MEDIUM' ? 'Medium (15)' : 'Busy (35)'}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Interactive Controls */}
          <div className="xl:col-span-5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="econ-staff" className="block text-xs font-medium text-slate-700 mb-1">
                  Active staff
                </label>
                <input
                  id="econ-staff"
                  type="number"
                  min={1}
                  max={250}
                  value={activeStaffCount}
                  onChange={(e) =>
                    setActiveStaffCount(safeClampNumber(e.target.value, 1, 250, 1))
                  }
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg bg-white text-slate-900"
                />
              </div>

              <div>
                <label htmlFor="econ-tasks" className="block text-xs font-medium text-slate-700 mb-1">
                  Voice tasks / staff / day
                </label>
                <input
                  id="econ-tasks"
                  type="number"
                  min={1}
                  max={100}
                  value={tasksPerDay}
                  onChange={(e) =>
                    setTasksPerDay(safeClampNumber(e.target.value, 1, 100, 1))
                  }
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg bg-white text-slate-900"
                />
              </div>

              <div>
                <label htmlFor="econ-audio-min" className="block text-xs font-medium text-slate-700 mb-1">
                  Avg audio min / task
                </label>
                <input
                  id="econ-audio-min"
                  type="number"
                  step={0.5}
                  min={0.5}
                  max={15}
                  value={avgAudioMin}
                  onChange={(e) =>
                    setAvgAudioMin(safeClampNumber(e.target.value, 0.5, 15, 0.5))
                  }
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg bg-white text-slate-900"
                />
              </div>

              <div>
                <label htmlFor="econ-days" className="block text-xs font-medium text-slate-700 mb-1">
                  Working days / month
                </label>
                <input
                  id="econ-days"
                  type="number"
                  min={1}
                  max={31}
                  value={workingDays}
                  onChange={(e) =>
                    setWorkingDays(safeClampNumber(e.target.value, 1, 31, 1))
                  }
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg bg-white text-slate-900"
                />
              </div>
            </div>

            <div className="pt-3 border-t border-slate-200 space-y-3">
              <label className="flex items-start gap-2.5 text-xs text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeParallelStt}
                  onChange={(e) => {
                    setIncludeParallelStt(e.target.checked);
                    setVerificationStrategy(
                      e.target.checked ? 'GEMINI_LIVE_PARALLEL_STT' : 'GEMINI_LIVE_SELECTIVE'
                    );
                  }}
                  className="w-4 h-4 mt-0.5 accent-teal-700"
                />
                <span>
                  Include separate parallel Speech-to-Text V2 on 100% of audio at illustrative ${STT_V2_RATE_PER_MINUTE_USD.toFixed(3)}/minute
                  (unchecked uses selective 12% verification routing)
                </span>
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label htmlFor="econ-infra" className="block text-xs font-medium text-slate-600 mb-1">
                    Shared Infra ($)
                  </label>
                  <input
                    id="econ-infra"
                    type="number"
                    min={0}
                    max={50000}
                    value={sharedInfraUsd}
                    onChange={(e) =>
                      setSharedInfraUsd(safeClampNumber(e.target.value, 0, 50000, 0))
                    }
                    className="w-full px-2.5 py-2 text-xs font-mono tabular-nums border border-slate-300 rounded-md bg-white"
                  />
                </div>
                <div>
                  <label htmlFor="econ-ops" className="block text-xs font-medium text-slate-600 mb-1">
                    Support/Ops ($)
                  </label>
                  <input
                    id="econ-ops"
                    type="number"
                    min={0}
                    max={50000}
                    value={operationsUsd}
                    onChange={(e) =>
                      setOperationsUsd(safeClampNumber(e.target.value, 0, 50000, 0))
                    }
                    className="w-full px-2.5 py-2 text-xs font-mono tabular-nums border border-slate-300 rounded-md bg-white"
                  />
                </div>
                <div>
                  <label htmlFor="econ-rev" className="block text-xs font-medium text-slate-600 mb-1">
                    Clinic MRR ($)
                  </label>
                  <input
                    id="econ-rev"
                    type="number"
                    min={1}
                    max={100000}
                    value={monthlyRevenueUsd}
                    onChange={(e) =>
                      setMonthlyRevenueUsd(safeClampNumber(e.target.value, 1, 100000, 1))
                    }
                    className="w-full px-2.5 py-2 text-xs font-mono tabular-nums border border-slate-300 rounded-md bg-white"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Calculated Outputs & Visual Bar Comparison */}
          <div className="xl:col-span-7 space-y-5">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pb-5 border-b border-slate-200">
              <div>
                <p className="text-xs text-slate-500">Monthly voice minutes</p>
                <p
                  data-testid="monthly-voice-minutes"
                  className="mt-1 text-2xl font-semibold font-display text-slate-900 tabular-nums"
                >
                  {economics.monthlyAudioMinutes.toLocaleString('en-US')}
                </p>
                <p className="text-xs text-slate-500 font-mono tabular-nums">
                  {economics.monthlyAudioHours.toLocaleString('en-US')} hrs/mo
                </p>
              </div>

              <div>
                <p className="text-xs text-slate-500">
                  {includeParallelStt ? 'Full STT V2 (100%)' : 'Selective STT (12%)'}
                </p>
                <p
                  data-testid="stt-cost-usd"
                  className="mt-1 text-2xl font-semibold font-display text-slate-900 tabular-nums"
                >
                  ${economics.activeSttVerificationCostUsd.toFixed(2)}
                </p>
                <p className="text-xs text-slate-500 font-mono tabular-nums">
                  Full ref: ${economics.parallelSttV2FullCostUsd.toFixed(2)}
                </p>
              </div>

              <div>
                <p className="text-xs text-slate-500">Total clinic cost / mo</p>
                <p className="mt-1 text-2xl font-semibold font-display text-slate-900 tabular-nums">
                  ${economics.totalMonthlyClinicCostUsd.toFixed(2)}
                </p>
                <p className="text-xs text-slate-500 font-mono tabular-nums">
                  ${economics.costPerActiveStaffUsd.toFixed(2)}/staff · ${economics.costPerCompletedWorkflowUsd.toFixed(3)}/task
                </p>
              </div>

              <div>
                <p className="text-xs text-slate-500">Gross margin</p>
                <p
                  className={`mt-1 text-2xl font-semibold font-display tabular-nums ${
                    economics.grossMarginPercent >= 65
                      ? 'text-emerald-700'
                      : economics.grossMarginPercent >= 40
                        ? 'text-amber-700'
                        : 'text-red-700'
                  }`}
                >
                  {economics.grossMarginPercent.toFixed(1)}%
                </p>
                <p className="text-xs text-slate-500 font-mono tabular-nums">
                  Direct cost: ${economics.directServiceCostUsd.toFixed(2)}
                </p>
              </div>
            </div>

            {/* Clean horizontal bar comparison across Small / Medium / Busy / Active */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-700">
                  Monthly audio minutes by clinic planning scenario
                </span>
                <span className="text-slate-500 font-mono tabular-nums">
                  {economics.monthlyWorkflows.toLocaleString('en-US')} workflows/mo active
                </span>
              </div>
              <div className="space-y-3 sm:space-y-2">
                {presetSummaries.map(({ preset, result }) => {
                  const pct = Math.min(100, (result.monthlyAudioMinutes / maxChartMinutes) * 100);
                  const isSelected = pilotTier === preset.id;
                  return (
                    <div
                      key={preset.id}
                      className="flex flex-col sm:grid sm:grid-cols-12 sm:items-center gap-1.5 sm:gap-3 text-xs"
                    >
                      <span className={`sm:col-span-3 truncate ${isSelected ? 'font-semibold text-teal-800' : 'text-slate-600'}`}>
                        {preset.label}
                      </span>
                      <div className="sm:col-span-5 h-2.5 bg-slate-100 rounded-sm overflow-hidden">
                        <div
                          className={`h-full rounded-sm ${isSelected ? 'bg-teal-700' : 'bg-slate-400'}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <span className="sm:col-span-4 sm:text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {result.monthlyAudioMinutes.toLocaleString('en-US')} min · ${result.parallelSttV2FullCostUsd.toFixed(2)}
                      </span>
                    </div>
                  );
                })}
              </div>
              <p className="text-[11px] text-slate-500">
                Planning estimates only. STT V2 reference rate ($0.016/min) shown separately from Gemini Live, Cloud SQL, Cloud Run, and regional SKU pricing.
              </p>
            </div>
          </div>
        </div>

        {/* SaaS Plan Matrix */}
        <div className="pt-4 border-t border-slate-200 overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-y border-slate-200 text-slate-600">
                <th className="py-2.5 px-3 font-medium">SaaS Plan</th>
                <th className="py-2.5 px-3 font-medium">Target Clinic</th>
                <th className="py-2.5 px-3 font-medium">Included Allowance</th>
                <th className="py-2.5 px-3 font-medium">Verification Strategy</th>
                <th className="py-2.5 px-3 font-medium text-right">Illustrative MRR</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {SAAS_PLANS.map((plan) => (
                <tr key={plan.name} className="hover:bg-slate-50/70">
                  <td className="py-2.5 px-3 font-semibold text-slate-900 whitespace-nowrap">{plan.name}</td>
                  <td className="py-2.5 px-3 text-slate-700">{plan.target}</td>
                  <td className="py-2.5 px-3 font-mono text-slate-700 tabular-nums whitespace-nowrap">
                    {plan.includedStaff} · {plan.includedMinutes}
                  </td>
                  <td className="py-2.5 px-3 text-slate-600">{plan.verificationMode}</td>
                  <td className="py-2.5 px-3 text-right font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                    ${plan.monthlyBaseUsd}/mo
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Section 4: Sub-Second Engineering Targets & Busy-Clinic Audio Benchmark Lab */}
      <section className="vg-panel p-4 sm:p-6 space-y-5">
        <div>
          <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
            <Gauge className="w-4 h-4 text-teal-700" />
            <span>Latency Targets &amp; Busy-Clinic Audio Benchmark Matrix</span>
          </h2>
          <p className="text-xs text-slate-600 mt-1">
            Engineering targets separated by stage (not unverified guarantees). Critical entity accuracy (name, DOB, test, slot) is prioritized over raw WER.
          </p>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          <div className="xl:col-span-7 overflow-x-auto border border-slate-200 rounded-lg">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <th className="py-2.5 px-3 font-medium">Metric</th>
                  <th className="py-2.5 px-3 font-medium">Measurement Scope</th>
                  <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">Initial Target</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {PERFORMANCE_TARGETS.map((row) => (
                  <tr key={row.key} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-3 font-medium text-slate-900 whitespace-nowrap">{row.metric}</td>
                    <td className="py-2.5 px-3 text-slate-600">{row.measures}</td>
                    <td className="py-2.5 px-3 text-right font-mono font-semibold text-teal-800 tabular-nums whitespace-nowrap">
                      {row.target}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="xl:col-span-5 space-y-3">
            {BUSY_CLINIC_BENCHMARK_CONDITIONS.map((group) => (
              <div key={group.category} className="pb-3 border-b border-slate-100 last:border-b-0 last:pb-0">
                <p className="text-xs font-semibold text-slate-900">{group.category}</p>
                <p className="text-xs text-slate-600 mt-1">
                  {group.scenarios.join(' · ')}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
};
