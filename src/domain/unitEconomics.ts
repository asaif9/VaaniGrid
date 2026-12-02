export interface ClinicUsageInputs {
  activeStaff: number;
  voiceTasksPerStaffPerDay: number;
  avgAudioMinutesPerTask: number;
  workingDaysPerMonth: number;
  includeParallelSttV2: boolean;
  /** Fraction of sessions routed to secondary transcription when using selective verification (e.g. 0.15 = 15%) */
  selectiveVerificationRatio?: number;
  /** Illustrative Gemini Live blended rate per audio hour (input + output) in USD */
  geminiLiveRatePerHourUsd?: number;
  /** Allocated shared Cloud Run + Cloud SQL + security infra per clinic/month in USD */
  sharedInfraAllocationUsd?: number;
  /** Onboarding/support/maintenance operating cost per clinic/month in USD */
  operationsCostUsd?: number;
  /** Monthly SaaS subscription revenue per clinic in USD */
  monthlySubscriptionRevenueUsd?: number;
}

export interface ClinicUnitEconomicsResult {
  monthlyWorkflows: number;
  monthlyAudioMinutes: number;
  monthlyAudioHours: number;
  parallelSttV2FullCostUsd: number;
  activeSttVerificationCostUsd: number;
  geminiVoiceUsageCostUsd: number;
  totalVariableUsageCostUsd: number;
  sharedInfraAllocationUsd: number;
  operationsCostUsd: number;
  totalMonthlyClinicCostUsd: number;
  directServiceCostUsd: number;
  costPerActiveStaffUsd: number;
  costPerCompletedWorkflowUsd: number;
  monthlyRevenueUsd: number;
  grossMarginPercent: number;
}

export interface ClinicSizePreset {
  id: 'SMALL' | 'MEDIUM' | 'BUSY';
  label: string;
  planName: 'Starter' | 'Growth' | 'Enterprise';
  activeStaff: number;
  voiceTasksPerStaffPerDay: number;
  avgAudioMinutesPerTask: number;
  workingDaysPerMonth: number;
  sharedInfraAllocationUsd: number;
  operationsCostUsd: number;
  monthlySubscriptionRevenueUsd: number;
}

/** Google Cloud Speech-to-Text V2 published illustrative reference rate ($0.016/min) */
export const STT_V2_RATE_PER_MINUTE_USD = 0.016;
/** Illustrative Gemini Live audio processing planning rate ($0.36/audio hour = $0.006/min) */
export const DEFAULT_GEMINI_LIVE_RATE_PER_HOUR_USD = 0.36;

export const CLINIC_SIZE_PRESETS: ClinicSizePreset[] = [
  {
    id: 'SMALL',
    label: 'Small clinic',
    planName: 'Starter',
    activeStaff: 5,
    voiceTasksPerStaffPerDay: 15,
    avgAudioMinutesPerTask: 2.0,
    workingDaysPerMonth: 26,
    sharedInfraAllocationUsd: 28,
    operationsCostUsd: 45,
    monthlySubscriptionRevenueUsd: 249,
  },
  {
    id: 'MEDIUM',
    label: 'Medium clinic (Pilot)',
    planName: 'Growth',
    activeStaff: 15,
    voiceTasksPerStaffPerDay: 20,
    avgAudioMinutesPerTask: 2.0,
    workingDaysPerMonth: 26,
    sharedInfraAllocationUsd: 55,
    operationsCostUsd: 95,
    monthlySubscriptionRevenueUsd: 699,
  },
  {
    id: 'BUSY',
    label: 'Busy clinic',
    planName: 'Enterprise',
    activeStaff: 35,
    voiceTasksPerStaffPerDay: 25,
    avgAudioMinutesPerTask: 2.5,
    workingDaysPerMonth: 26,
    sharedInfraAllocationUsd: 110,
    operationsCostUsd: 210,
    monthlySubscriptionRevenueUsd: 1699,
  },
];

export interface SaasPlanTier {
  name: 'Starter' | 'Growth' | 'Enterprise';
  target: string;
  pricingModel: string;
  includedStaff: string;
  includedMinutes: string;
  verificationMode: string;
  monthlyBaseUsd: number;
}

export const SAAS_PLANS: SaasPlanTier[] = [
  {
    name: 'Starter',
    target: 'Small clinics (up to 5 active staff)',
    pricingModel: 'Monthly subscription + included voice allowance',
    includedStaff: 'Up to 5 staff',
    includedMinutes: '4,000 voice min/mo',
    verificationMode: 'Gemini Live + selective name/test check',
    monthlyBaseUsd: 249,
  },
  {
    name: 'Growth',
    target: 'Medium clinics (10–20 active staff)',
    pricingModel: 'Subscription + pooled usage allowance',
    includedStaff: 'Up to 15 staff',
    includedMinutes: '16,000 voice min/mo',
    verificationMode: 'Gemini Live + selective STT V2 fallback',
    monthlyBaseUsd: 699,
  },
  {
    name: 'Enterprise',
    target: 'Hospitals & multi-clinic networks (35+ staff)',
    pricingModel: 'Per-facility pricing + negotiated usage & FHIR integration',
    includedStaff: '35+ staff / multi-facility',
    includedMinutes: '60,000+ pooled voice min/mo',
    verificationMode: 'Custom hybrid routing + dedicated SLA',
    monthlyBaseUsd: 1699,
  },
];

export interface LatencyTargetRow {
  metric: string;
  measures: string;
  target: string;
  key: 'firstAudio' | 'firstAudioLoad' | 'intentExtraction' | 'patientSearch' | 'workflowProposal' | 'fullTransaction';
}

export const PERFORMANCE_TARGETS: LatencyTargetRow[] = [
  {
    key: 'firstAudio',
    metric: 'First audible response',
    measures: 'End of initial speech segment to first assistant audio',
    target: 'P50 < 700 ms',
  },
  {
    key: 'firstAudioLoad',
    metric: 'First audible response under load',
    measures: 'Same metric at busy-hour concurrency (15–50 sessions)',
    target: 'P95 < 1.5 sec',
  },
  {
    key: 'intentExtraction',
    metric: 'Intent extraction',
    measures: 'Speech segment to structured multi-op intent proposal',
    target: 'P95 < 1.0 sec',
  },
  {
    key: 'patientSearch',
    metric: 'Patient search',
    measures: 'Facility-scoped search request to candidate list',
    target: 'P95 < 300 ms',
  },
  {
    key: 'workflowProposal',
    metric: 'Workflow proposal',
    measures: 'Required fields captured to structured proposal display',
    target: 'P95 < 1.0 sec',
  },
  {
    key: 'fullTransaction',
    metric: 'Full transaction',
    measures: 'Confirmation through FHIR commit and read-back verification',
    target: 'Measured separately',
  },
];

export const BUSY_CLINIC_BENCHMARK_CONDITIONS = [
  { category: 'Acoustic conditions', scenarios: ['Quiet reception', 'Normal conversation noise', 'Multiple people nearby', 'Fan / AC / TV background'] },
  { category: 'Language & code-switching', scenarios: ['Indian English accents', 'Hindi-English (Hinglish) mid-sentence switch', 'Kannada-English mid-sentence switch'] },
  { category: 'Clinical precision & flow', scenarios: ['Similar-sounding patient names', 'Medical abbreviations & lab test names', 'Staff interruptions & mid-sentence corrections'] },
  { category: 'Concurrency & resilience', scenarios: ['1 / 5 / 10 / 20 / 50 concurrent sessions', 'Network jitter & dropped audio chunks', 'WebSocket reconnect without workflow loss'] },
];

export function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function calculateClinicUnitEconomics(
  input: ClinicUsageInputs
): ClinicUnitEconomicsResult {
  const activeStaff = Math.max(1, Math.round(input.activeStaff));
  const tasksPerDay = Math.max(1, input.voiceTasksPerStaffPerDay);
  const avgMinutes = Math.max(0.5, input.avgAudioMinutesPerTask);
  const workingDays = Math.max(1, Math.min(31, Math.round(input.workingDaysPerMonth)));

  const monthlyWorkflows = Math.round(activeStaff * tasksPerDay * workingDays);
  const monthlyAudioMinutes = round2(monthlyWorkflows * avgMinutes);
  const monthlyAudioHours = round2(monthlyAudioMinutes / 60);

  const geminiRatePerHour = input.geminiLiveRatePerHourUsd ?? DEFAULT_GEMINI_LIVE_RATE_PER_HOUR_USD;
  const geminiVoiceUsageCostUsd = round2(monthlyAudioHours * geminiRatePerHour);

  const parallelSttV2FullCostUsd = round2(monthlyAudioMinutes * STT_V2_RATE_PER_MINUTE_USD);
  const selectiveRatio = input.selectiveVerificationRatio ?? 0.12;
  const activeSttVerificationCostUsd = input.includeParallelSttV2
    ? parallelSttV2FullCostUsd
    : round2(parallelSttV2FullCostUsd * selectiveRatio);

  const totalVariableUsageCostUsd = round2(
    geminiVoiceUsageCostUsd + activeSttVerificationCostUsd
  );
  const sharedInfraAllocationUsd = round2(Math.max(0, input.sharedInfraAllocationUsd ?? 55));
  const operationsCostUsd = round2(Math.max(0, input.operationsCostUsd ?? 95));

  const directServiceCostUsd = round2(sharedInfraAllocationUsd + totalVariableUsageCostUsd);
  const totalMonthlyClinicCostUsd = round2(directServiceCostUsd + operationsCostUsd);

  const costPerActiveStaffUsd = round2(totalMonthlyClinicCostUsd / activeStaff);
  const costPerCompletedWorkflowUsd = round2(
    monthlyWorkflows > 0 ? totalMonthlyClinicCostUsd / monthlyWorkflows : 0
  );

  const monthlyRevenueUsd = round2(Math.max(1, input.monthlySubscriptionRevenueUsd ?? 699));
  const grossMarginPercent = round2(
    ((monthlyRevenueUsd - directServiceCostUsd) / monthlyRevenueUsd) * 100
  );

  return {
    monthlyWorkflows,
    monthlyAudioMinutes,
    monthlyAudioHours,
    parallelSttV2FullCostUsd,
    activeSttVerificationCostUsd,
    geminiVoiceUsageCostUsd,
    totalVariableUsageCostUsd,
    sharedInfraAllocationUsd,
    operationsCostUsd,
    totalMonthlyClinicCostUsd,
    directServiceCostUsd,
    costPerActiveStaffUsd,
    costPerCompletedWorkflowUsd,
    monthlyRevenueUsd,
    grossMarginPercent,
  };
}
