import type { StaffRole, SupportedLanguage } from './types';

export type ClinicPilotTier = 'SMALL' | 'MEDIUM' | 'BUSY';
export type DeploymentPreference = 'GCP_NATIVE' | 'HYBRID';
export type VoiceVerificationStrategy = 'GEMINI_LIVE_SELECTIVE' | 'GEMINI_LIVE_PARALLEL_STT';

export interface ClinicOperationalProfile {
  facilityId: string;
  clinicName: string;
  city: string;
  languages: SupportedLanguage[];
  defaultLanguage: SupportedLanguage;
  workingHoursStart: string; // e.g. "09:00"
  workingHoursEnd: string;   // e.g. "21:00"
  appointmentDurationMinutes: 15 | 30;
  clinicianApprovalRequiredForLabs: boolean;
  approvedLabCatalogue: string[];
  patientMatchingScope: 'FACILITY_SCOPED';
  cancellationCutoffHours: number;
  activeRoles: StaffRole[];
  escalationContact: string;
  pilotTier: ClinicPilotTier;
  activeStaffCount: number;
  deploymentPreference: DeploymentPreference;
  voiceVerificationStrategy: VoiceVerificationStrategy;
  updatedAt: string;
}

export const DEFAULT_CLINIC_PROFILES: Record<string, ClinicOperationalProfile> = {
  'fac-blr-02': {
    facilityId: 'fac-blr-02',
    clinicName: 'Namma Diagnostics & Clinic (Bengaluru Pilot)',
    city: 'Bengaluru, Karnataka',
    languages: ['kannada', 'hinglish', 'hindi', 'english'],
    defaultLanguage: 'hinglish',
    workingHoursStart: '09:00',
    workingHoursEnd: '21:00',
    appointmentDurationMinutes: 15,
    clinicianApprovalRequiredForLabs: true,
    approvedLabCatalogue: [
      'Complete Blood Count (CBC)',
      'Fasting Blood Sugar (FBS)',
      'Glycated Hemoglobin (HbA1c)',
      'Lipid Profile Panel',
      'Thyroid Profile (T3/T4/TSH)',
      'Liver Function Test (LFT)',
    ],
    patientMatchingScope: 'FACILITY_SCOPED',
    cancellationCutoffHours: 2,
    activeRoles: ['RECEPTIONIST', 'NURSE', 'DOCTOR', 'LAB_TECHNICIAN', 'HOSPITAL_ADMIN'],
    escalationContact: 'Duty Administrator (Raghavendra Rao)',
    pilotTier: 'MEDIUM',
    activeStaffCount: 15,
    deploymentPreference: 'GCP_NATIVE',
    voiceVerificationStrategy: 'GEMINI_LIVE_SELECTIVE',
    updatedAt: new Date().toISOString(),
  },
  'fac-dhm-01': {
    facilityId: 'fac-dhm-01',
    clinicName: 'Dharmawala Community Hospital',
    city: 'Dehradun, Uttarakhand',
    languages: ['hinglish', 'hindi', 'english'],
    defaultLanguage: 'hinglish',
    workingHoursStart: '08:30',
    workingHoursEnd: '20:30',
    appointmentDurationMinutes: 15,
    clinicianApprovalRequiredForLabs: true,
    approvedLabCatalogue: [
      'Complete Blood Count (CBC)',
      'Fasting Blood Sugar (FBS)',
      'Glycated Hemoglobin (HbA1c)',
      'Lipid Profile Panel',
      'Renal Function Test (RFT)',
    ],
    patientMatchingScope: 'FACILITY_SCOPED',
    cancellationCutoffHours: 2,
    activeRoles: ['RECEPTIONIST', 'NURSE', 'DOCTOR', 'LAB_TECHNICIAN', 'PHARMACIST', 'HOSPITAL_ADMIN'],
    escalationContact: 'Duty Administrator (Suresh Menon)',
    pilotTier: 'MEDIUM',
    activeStaffCount: 15,
    deploymentPreference: 'GCP_NATIVE',
    voiceVerificationStrategy: 'GEMINI_LIVE_SELECTIVE',
    updatedAt: new Date().toISOString(),
  },
};

export function validateClinicProfilePatch(
  current: ClinicOperationalProfile,
  patch: Partial<ClinicOperationalProfile>
): ClinicOperationalProfile {
  const languages =
    patch.languages && patch.languages.length > 0 ? patch.languages : current.languages;
  const duration =
    patch.appointmentDurationMinutes === 15 || patch.appointmentDurationMinutes === 30
      ? patch.appointmentDurationMinutes
      : current.appointmentDurationMinutes;
  const cutoff =
    typeof patch.cancellationCutoffHours === 'number' &&
    patch.cancellationCutoffHours >= 0 &&
    patch.cancellationCutoffHours <= 48
      ? Math.round(patch.cancellationCutoffHours)
      : current.cancellationCutoffHours;

  return {
    ...current,
    ...patch,
    facilityId: current.facilityId,
    patientMatchingScope: 'FACILITY_SCOPED', // Immutable tenant isolation safety rule
    clinicianApprovalRequiredForLabs: true,  // Immutable platform clinical safety invariant
    languages,
    defaultLanguage: languages.includes(patch.defaultLanguage ?? current.defaultLanguage)
      ? (patch.defaultLanguage ?? current.defaultLanguage)
      : languages[0],
    appointmentDurationMinutes: duration,
    cancellationCutoffHours: cutoff,
    approvedLabCatalogue:
      patch.approvedLabCatalogue && patch.approvedLabCatalogue.length > 0
        ? patch.approvedLabCatalogue
        : current.approvedLabCatalogue,
    updatedAt: new Date().toISOString(),
  };
}

export function generateClinicMorningSlots(profile: ClinicOperationalProfile): string[] {
  const [startH, startM] = profile.workingHoursStart.split(':').map(Number);
  const baseMinutes = (Number.isFinite(startH) ? startH : 9) * 60 + (Number.isFinite(startM) ? startM : 0);
  const step = profile.appointmentDurationMinutes;
  const slots: string[] = [];

  for (let i = 0; i < 6; i++) {
    const total = baseMinutes + i * step;
    const h24 = Math.floor(total / 60) % 24;
    const m = total % 60;
    const period = h24 >= 12 ? 'PM' : 'AM';
    const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
    slots.push(`${h12}:${String(m).padStart(2, '0')} ${period}`);
  }
  return slots;
}

export function generateClinicDaySlots(profile: ClinicOperationalProfile): string[] {
  const [startH, startM] = profile.workingHoursStart.split(':').map(Number);
  const [endH, endM] = profile.workingHoursEnd.split(':').map(Number);
  const startTotal = (Number.isFinite(startH) ? startH : 9) * 60 + (Number.isFinite(startM) ? startM : 0);
  const endTotal = (Number.isFinite(endH) ? endH : 21) * 60 + (Number.isFinite(endM) ? endM : 0);
  const step = profile.appointmentDurationMinutes;
  const slots: string[] = [];

  // Curated morning + afternoon schedule windows within clinic working hours
  const windows: Array<[number, number]> = [
    [startTotal, Math.min(startTotal + step * 8, endTotal)],
    [Math.max(startTotal, 14 * 60), Math.min(17 * 60, endTotal)],
  ];

  const seen = new Set<string>();
  for (const [wStart, wEnd] of windows) {
    for (let total = wStart; total < wEnd; total += step) {
      const h24 = Math.floor(total / 60) % 24;
      const m = total % 60;
      const period = h24 >= 12 ? 'PM' : 'AM';
      const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
      const label = `${h12}:${String(m).padStart(2, '0')} ${period}`;
      if (!seen.has(label)) {
        seen.add(label);
        slots.push(label);
      }
    }
  }
  return slots;
}

export function isTimeSlotWithinWorkingHours(
  profile: ClinicOperationalProfile,
  slotLabel: string
): boolean {
  const m = slotLabel.match(/(\d{1,2}):(\d{2})\s*(AM|PM)/i);
  if (!m) return true; // relative label like "Tomorrow Morning" handled separately
  let h = Number(m[1]);
  const mins = Number(m[2]);
  const period = m[3].toUpperCase();
  if (period === 'PM' && h !== 12) h += 12;
  if (period === 'AM' && h === 12) h = 0;
  const total = h * 60 + mins;

  const [startH, startM] = profile.workingHoursStart.split(':').map(Number);
  const [endH, endM] = profile.workingHoursEnd.split(':').map(Number);
  const startTotal = (Number.isFinite(startH) ? startH : 9) * 60 + (Number.isFinite(startM) ? startM : 0);
  const endTotal = (Number.isFinite(endH) ? endH : 21) * 60 + (Number.isFinite(endM) ? endM : 0);
  return total >= startTotal && total < endTotal;
}
