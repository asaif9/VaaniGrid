import type { SupportedLanguage, WorkflowRun } from './types';

export type NoiseLevel = 'LOW' | 'MODERATE' | 'HIGH';
export type VoiceInputMode =
  | 'CONTINUOUS_LIVE'
  | 'PUSH_TO_TALK'
  | 'HEADSET'
  | 'ACCESSIBILITY'
  | 'PATIENT_LANGUAGE'
  | 'MANUAL_TEXT';

export interface VoiceModeDescriptor {
  id: VoiceInputMode;
  label: string;
  shortLabel: string;
  description: string;
  speechRate: number;
  largerControls: boolean;
  captionsPriority: boolean;
  staffSupervisedRelay: boolean;
}

export const VOICE_MODE_DESCRIPTORS: VoiceModeDescriptor[] = [
  {
    id: 'CONTINUOUS_LIVE',
    label: 'Hands-Free',
    shortLabel: 'Hands-Free',
    description: 'Continuous live conversation for quiet front-desk and lab workflows.',
    speechRate: 1.0,
    largerControls: false,
    captionsPriority: false,
    staffSupervisedRelay: false,
  },
  {
    id: 'PUSH_TO_TALK',
    label: 'Push-to-Talk',
    shortLabel: 'Push-to-Talk',
    description: 'Hold or tap to speak in busy, noisy reception or corridor areas.',
    speechRate: 1.0,
    largerControls: false,
    captionsPriority: false,
    staffSupervisedRelay: false,
  },
  {
    id: 'HEADSET',
    label: 'Headset',
    shortLabel: 'Headset',
    description: 'Private audio routing and concise prompts for clinical and lab staff.',
    speechRate: 1.05,
    largerControls: false,
    captionsPriority: false,
    staffSupervisedRelay: false,
  },
  {
    id: 'ACCESSIBILITY',
    label: 'Accessibility',
    shortLabel: 'Accessibility',
    description: 'Larger controls, slower spoken read-back, simplified prompts, and live captions.',
    speechRate: 0.82,
    largerControls: true,
    captionsPriority: true,
    staffSupervisedRelay: false,
  },
  {
    id: 'PATIENT_LANGUAGE',
    label: 'Patient Language',
    shortLabel: 'Patient Lang',
    description: 'Relays approved administrative guidance in the patient language under staff oversight.',
    speechRate: 0.92,
    largerControls: false,
    captionsPriority: true,
    staffSupervisedRelay: true,
  },
  {
    id: 'MANUAL_TEXT',
    label: 'Type Instead',
    shortLabel: 'Type',
    description: 'Silent keyboard command mode for crowded desks or mic-unavailable sessions.',
    speechRate: 1.0,
    largerControls: false,
    captionsPriority: true,
    staffSupervisedRelay: false,
  },
];

export type PatientRelayTopic =
  | 'ARRIVAL_CHECKIN'
  | 'LAB_FASTING_PREP'
  | 'RESCHEDULE_CONFIRMATION'
  | 'APPOINTMENT_QUEUE';

export interface PatientLanguageRelayResult {
  topic: PatientRelayTopic;
  language: SupportedLanguage;
  spokenInstruction: string;
  englishBackTranslation: string;
  approvedTemplateCode: string;
  staffOversightNotice: string;
}

export function buildPatientLanguageRelayMessage(params: {
  language: SupportedLanguage;
  topic: PatientRelayTopic;
  patientName?: string;
  slotLabel?: string;
  doctorName?: string;
  clinicName: string;
}): PatientLanguageRelayResult {
  const name = params.patientName?.trim() || 'Patient';
  const slot = params.slotLabel?.trim() || 'your scheduled time';
  const doctor = params.doctorName?.trim() || 'the clinic doctor';

  if (params.topic === 'LAB_FASTING_PREP') {
    const english = `${name}, please follow standard clinic fasting instructions before your blood test and check in at the ${params.clinicName} lab counter with your patient ID.`;
    const byLang: Record<SupportedLanguage, string> = {
      english,
      hinglish: `${name} ji, kripya blood test se pehle fasting instructions follow karein aur ${params.clinicName} lab counter par apna patient ID dikha kar check-in karein.`,
      hindi: `${name} जी, कृपया रक्त जांच से पहले उपवास निर्देशों का पालन करें और ${params.clinicName} लैब काउंटर पर अपना रोगी आईडी दिखाकर चेक-इन करें।`,
      kannada: `${name} ಅವರೇ, ದಯವಿಟ್ಟು ರಕ್ತ ಪರೀಕ್ಷೆಗೆ ಮುನ್ನ ಉಪವಾಸ ಸೂಚನೆಗಳನ್ನು ಪಾಲಿಸಿ ಮತ್ತು ${params.clinicName} ಲ್ಯಾಬ್ ಕೌಂಟರ್‌ನಲ್ಲಿ ನಿಮ್ಮ ರೋಗಿಯ ಐಡಿ ತೋರಿಸಿ ಚೆಕ್-ಇನ್ ಮಾಡಿ.`,
    };
    return {
      topic: params.topic,
      language: params.language,
      spokenInstruction: byLang[params.language],
      englishBackTranslation: english,
      approvedTemplateCode: 'ADMIN_LAB_PREP_V1',
      staffOversightNotice: 'Approved administrative clinic template · Relayed under staff supervision (non-diagnostic).',
    };
  }

  if (params.topic === 'RESCHEDULE_CONFIRMATION') {
    const english = `${name}, your appointment at ${params.clinicName} with ${doctor} has been updated to ${slot}. Please arrive 10 minutes early.`;
    const byLang: Record<SupportedLanguage, string> = {
      english,
      hinglish: `${name} ji, ${params.clinicName} mein ${doctor} ke saath aapka appointment ${slot} ke liye update ho gaya hai. Kripya 10 minute pehle pahunchein.`,
      hindi: `${name} जी, ${params.clinicName} में ${doctor} के साथ आपकी अपॉइंटमेंट ${slot} के लिए अपडेट हो गई है। कृपया 10 मिनट पहले पहुंचें।`,
      kannada: `${name} ಅವರೇ, ${params.clinicName} ನಲ್ಲಿ ${doctor} ಅವರೊಂದಿಗೆ ನಿಮ್ಮ ಅಪಾಯಿಂಟ್‌ಮೆಂಟ್ ${slot} ಗೆ ಬದಲಾಗಿದೆ. ದಯವಿಟ್ಟು 10 ನಿಮಿಷ ಮುಂಚೆ ಬನ್ನಿ.`,
    };
    return {
      topic: params.topic,
      language: params.language,
      spokenInstruction: byLang[params.language],
      englishBackTranslation: english,
      approvedTemplateCode: 'ADMIN_RESCHEDULE_NOTICE_V1',
      staffOversightNotice: 'Approved administrative clinic template · Relayed under staff supervision (non-diagnostic).',
    };
  }

  if (params.topic === 'APPOINTMENT_QUEUE') {
    const english = `${name}, you are checked in for ${doctor} at ${slot}. Please be seated in the waiting lounge; reception will call your token shortly.`;
    const byLang: Record<SupportedLanguage, string> = {
      english,
      hinglish: `${name} ji, aap ${doctor} ke saath ${slot} ke liye check-in ho chuke hain. Kripya waiting area mein baithein, reception aapka token call karega.`,
      hindi: `${name} जी, आप ${doctor} के साथ ${slot} के लिए चेक-इन हो चुके हैं। कृपया प्रतीक्षा क्षेत्र में बैठें, रिसेप्शन आपका टोकन बुलाएगा।`,
      kannada: `${name} ಅವರೇ, ${slot} ಗಂಟೆಗೆ ${doctor} ಅವರ ಭೇಟಿಗಾಗಿ ನಿಮ್ಮ ಚೆಕ್-ಇನ್ ಪೂರ್ಣಗೊಂಡಿದೆ. ದಯವಿಟ್ಟು ವಿಶ್ರಾಂತಿ ಕೊಠಡಿಯಲ್ಲಿ ಕುಳಿತುಕೊಳ್ಳಿ.`,
    };
    return {
      topic: params.topic,
      language: params.language,
      spokenInstruction: byLang[params.language],
      englishBackTranslation: english,
      approvedTemplateCode: 'ADMIN_QUEUE_WAIT_V1',
      staffOversightNotice: 'Approved administrative clinic template · Relayed under staff supervision (non-diagnostic).',
    };
  }

  // ARRIVAL_CHECKIN
  const english = `Welcome to ${params.clinicName}, ${name}. Please share your photo ID or mobile number with our reception staff to confirm your registration.`;
  const byLang: Record<SupportedLanguage, string> = {
    english,
    hinglish: `${params.clinicName} mein aapka swagat hai, ${name} ji. Kripya registration confirm karne ke liye apna photo ID ya mobile number reception staff ko dikhayein.`,
    hindi: `${params.clinicName} में आपका स्वागत है, ${name} जी। कृपया पंजीकरण की पुष्टि के लिए अपना फोटो आईडी या मोबाइल नंबर रिसेप्शन स्टाफ को दिखाएं।`,
    kannada: `${params.clinicName} ಗೆ ಸುಸ್ವಾಗತ, ${name} ಅವರೇ. ನಿಮ್ಮ ನೋಂದಣಿಯನ್ನು ಖಚಿತಪಡಿಸಲು ದಯವಿಟ್ಟು ನಿಮ್ಮ ಗುರುತಿನ ಚೀಟಿ ಅಥವಾ ಮೊಬೈಲ್ ಸಂಖ್ಯೆಯನ್ನು ರಿಸೆಪ್ಷನ್ ಸಿಬ್ಬಂದಿಗೆ ನೀಡಿ.`,
  };
  return {
    topic: params.topic,
    language: params.language,
    spokenInstruction: byLang[params.language],
    englishBackTranslation: english,
    approvedTemplateCode: 'ADMIN_ARRIVAL_WELCOME_V1',
    staffOversightNotice: 'Approved administrative clinic template · Relayed under staff supervision (non-diagnostic).',
  };
}

export function buildDailyClinicVoiceSummary(params: {
  facilityName: string;
  patientCount: number;
  activeAppointmentsCount: number;
  pendingApprovalsCount: number;
  openSpecimensCount: number;
  urgentTasksCount: number;
  language: SupportedLanguage;
}): string {
  const {
    facilityName,
    patientCount,
    activeAppointmentsCount,
    pendingApprovalsCount,
    openSpecimensCount,
    urgentTasksCount,
    language,
  } = params;

  if (language === 'hinglish' || language === 'hindi') {
    return `${facilityName} daily brief: ${patientCount} registered patients, ${activeAppointmentsCount} active appointments, ${openSpecimensCount} open lab samples, aur ${pendingApprovalsCount} pending clinician approvals hain. ${urgentTasksCount > 0 ? `${urgentTasksCount} urgent operational item(s) attention ke liye queued hain.` : 'Koi urgent escalation pending nahi hai.'}`;
  }

  if (language === 'kannada') {
    return `${facilityName} ದೈನಂದಿನ ಸಾರಾಂಶ: ${patientCount} ನೋಂದಾಯಿತ ರೋಗಿಗಳು, ${activeAppointmentsCount} ಸಕ್ರಿಯ ಅಪಾಯಿಂಟ್‌ಮೆಂಟ್‌ಗಳು, ${openSpecimensCount} ತೆರೆದ ಲ್ಯಾಬ್ ಮಾದರಿಗಳು, ಮತ್ತು ${pendingApprovalsCount} ಬಾಕಿ ಅನುಮೋದನೆಗಳಿವೆ.`;
  }

  return `${facilityName} daily summary: ${patientCount} registered patients, ${activeAppointmentsCount} active appointments, ${openSpecimensCount} open lab samples, and ${pendingApprovalsCount} pending approvals. ${urgentTasksCount > 0 ? `${urgentTasksCount} urgent item(s) need staff attention.` : 'No urgent escalations right now.'}`;
}

export interface DetectedOperationCard {
  id:
    | 'patient_registration'
    | 'appointment'
    | 'lab_request'
    | 'sample_task'
    | 'inventory'
    | 'clinic_operations'
    | 'communication';
  title: string;
  statusLabel: string;
  tone: 'ready' | 'needs_info' | 'approval' | 'completed' | 'blocked';
  summary: string;
  missingField?: string;
}

export interface OfflineWorkflowDraft {
  draftId: string;
  facilityId: string;
  staffId: string;
  staffName: string;
  language: SupportedLanguage;
  utterance: string;
  patientName?: string;
  patientDob?: string;
  patientPhone?: string;
  appointmentTime?: string;
  labTests: string[];
  savedAt: string;
  syncStatus: 'PENDING_SYNC' | 'SYNCED';
}

export interface HybridVerificationRecommendation {
  strategy: string;
  trigger: string;
  recommendPushToTalk: boolean;
  requiresSecondaryVerification: boolean;
}

export function determineHybridVerificationStrategy(params: {
  noiseLevel: NoiseLevel;
  uncertainPatientName: boolean;
  uncertainTestName: boolean;
  isHighImpactOperation: boolean;
}): HybridVerificationRecommendation {
  if (params.noiseLevel === 'HIGH') {
    return {
      strategy: 'Push-to-talk or text fallback recommended',
      trigger: 'High ambient clinic noise detected',
      recommendPushToTalk: true,
      requiresSecondaryVerification: true,
    };
  }
  if (params.isHighImpactOperation) {
    return {
      strategy: 'Explicit read-back + authenticated confirmation',
      trigger: 'High-impact clinical or lab operation',
      recommendPushToTalk: false,
      requiresSecondaryVerification: true,
    };
  }
  if (params.uncertainPatientName) {
    return {
      strategy: 'Selective secondary transcription + facility identity check',
      trigger: 'Uncertain or ambiguous patient name',
      recommendPushToTalk: false,
      requiresSecondaryVerification: true,
    };
  }
  if (params.uncertainTestName) {
    return {
      strategy: 'Facility lab catalogue lookup + staff confirmation',
      trigger: 'Medical test name needs canonical mapping',
      recommendPushToTalk: false,
      requiresSecondaryVerification: true,
    };
  }
  return {
    strategy: 'Gemini 3.8 Live native audio & transcript',
    trigger: 'Clear routine clinic conversation',
    recommendPushToTalk: false,
    requiresSecondaryVerification: false,
  };
}

export function extractDetectedOperationCards(workflow: WorkflowRun): DetectedOperationCard[] {
  const cards: DetectedOperationCard[] = [];
  const lower = workflow.utterance.toLowerCase();
  const changes = (workflow.proposal?.proposedChanges ?? {}) as Record<string, unknown>;

  const hasReg =
    workflow.workflowType === 'register_patient' ||
    workflow.workflowType === 'compound_intake_workflow' ||
    lower.includes('register') ||
    lower.includes('new patient') ||
    lower.includes('ನೋಂದಣಿ');

  const hasAppt =
    workflow.workflowType === 'create_appointment_request' ||
    workflow.workflowType === 'compound_intake_workflow' ||
    lower.includes('appointment') ||
    lower.includes('morning') ||
    lower.includes('baje') ||
    lower.includes('ಅಪಾಯಿಂಟ್');

  const hasLab =
    workflow.workflowType === 'create_sample_collection_task' ||
    (workflow.workflowType === 'compound_intake_workflow' &&
      (lower.includes('cbc') ||
        lower.includes('test') ||
        lower.includes('sugar') ||
        lower.includes('lab') ||
        Array.isArray(changes.labTests))) ||
    lower.includes('sample');

  if (workflow.status === 'REJECTED') {
    cards.push({
      id: 'patient_registration',
      title: 'Safety & Policy Guard',
      statusLabel: 'Blocked',
      tone: 'blocked',
      summary: workflow.spokenReply,
    });
    return cards;
  }

  // Dedicated universal operational queries & rescheduling
  if (workflow.workflowType === 'check_availability_and_schedule') {
    const queryData = (workflow.groundedQueryData ?? {}) as Record<string, unknown>;
    const avail = Array.isArray(queryData.availableSlots)
      ? (queryData.availableSlots as string[])
      : [];
    cards.push({
      id: 'appointment',
      title: 'Schedule & Slot Availability',
      statusLabel: workflow.status === 'COMPLETED' ? 'Verified from Roster' : 'Checking Roster',
      tone: workflow.status === 'COMPLETED' ? 'completed' : 'ready',
      summary:
        avail.length > 0
          ? `${avail.length} verified open slots: ${avail.slice(0, 4).join(', ')}`
          : workflow.spokenReply,
    });
    return cards;
  }

  if (workflow.workflowType === 'query_pending_samples') {
    const queryData = (workflow.groundedQueryData ?? {}) as Record<string, unknown>;
    const samples = Array.isArray(queryData.pendingSamples)
      ? (queryData.pendingSamples as Array<Record<string, unknown>>)
      : [];
    cards.push({
      id: 'sample_task',
      title: 'Pending Lab Specimens',
      statusLabel: `${samples.length} awaiting lab receipt`,
      tone: samples.length > 0 ? 'approval' : 'completed',
      summary:
        samples.length > 0
          ? `Collected/queued samples not yet in lab processing (${samples.map((s) => String(s.barcode ?? '')).slice(0, 3).join(', ')})`
          : 'All collected samples have reached lab processing.',
    });
    return cards;
  }

  if (workflow.workflowType === 'query_clinic_pending_tasks') {
    const queryData = (workflow.groundedQueryData ?? {}) as Record<string, unknown>;
    const tasks = Array.isArray(queryData.prioritizedTasks)
      ? (queryData.prioritizedTasks as Array<Record<string, unknown>>)
      : [];
    const urgent = tasks.filter((t) => t.priority === 'URGENT' || t.priority === 'HIGH').length;
    cards.push({
      id: 'clinic_operations',
      title: 'Clinic Pending Queue',
      statusLabel: `${urgent} urgent · ${tasks.length} total`,
      tone: urgent > 0 ? 'approval' : 'completed',
      summary:
        tasks.length > 0
          ? `Prioritized live tasks across approvals, specimen SLAs, and inventory.`
          : 'No pending clinic operational tasks right now.',
    });
    return cards;
  }

  if (workflow.workflowType === 'reschedule_appointment') {
    const targetSlot = String(changes.newSlotLabel ?? changes.slotLabel ?? 'TBD');
    cards.push({
      id: 'appointment',
      title: 'Appointment Reschedule',
      statusLabel:
        workflow.status === 'COMPLETED'
          ? 'Rescheduled & Verified'
          : workflow.status === 'CLARIFICATION'
            ? 'Slot / Patient Required'
            : `Proposed · ${targetSlot}`,
      tone:
        workflow.status === 'COMPLETED'
          ? 'completed'
          : workflow.status === 'CLARIFICATION'
            ? 'needs_info'
            : 'ready',
      summary: workflow.proposal?.summaryText ?? workflow.spokenReply,
      missingField: workflow.status === 'CLARIFICATION' ? 'Patient or valid clinic slot' : undefined,
    });
    if (workflow.patientNotificationPreview) {
      cards.push({
        id: 'communication',
        title: 'Patient Notification Template',
        statusLabel:
          workflow.patientNotificationPreview.status === 'DISPATCHED'
            ? 'Dispatched'
            : `Staged · ${workflow.patientNotificationPreview.channel}`,
        tone:
          workflow.patientNotificationPreview.status === 'DISPATCHED' ? 'completed' : 'ready',
        summary: `${workflow.patientNotificationPreview.templateId} (${workflow.patientNotificationPreview.language}) for ${workflow.patientNotificationPreview.recipientName}`,
      });
    }
    return cards;
  }

  if (workflow.workflowType === 'prepare_patient_notification') {
    cards.push({
      id: 'communication',
      title: 'Patient Communication',
      statusLabel:
        workflow.status === 'COMPLETED'
          ? 'Dispatched'
          : workflow.status === 'CLARIFICATION'
            ? 'Patient Required'
            : 'Template Staged',
      tone:
        workflow.status === 'COMPLETED'
          ? 'completed'
          : workflow.status === 'CLARIFICATION'
            ? 'needs_info'
            : 'ready',
      summary: workflow.patientNotificationPreview?.message ?? workflow.spokenReply,
    });
    return cards;
  }

  if (hasReg) {
    const patientStepCompleted = workflow.dependencySteps.some(
      (s) => s.id === 'step-patient' && s.status === 'completed'
    );
    const isExisting =
      Boolean(changes.isExistingPatient) ||
      changes.patientAction === 'REUSE_EXISTING_FHIR_PATIENT' ||
      patientStepCompleted;
    const needsClarify = workflow.status === 'CLARIFICATION' && !patientStepCompleted;
    cards.push({
      id: 'patient_registration',
      title: 'Patient registration',
      statusLabel:
        workflow.status === 'COMPLETED' || workflow.status === 'AWAITING_APPROVAL'
          ? isExisting
            ? 'Existing patient verified'
            : 'Registered in FHIR'
          : needsClarify
            ? 'Ready to clarify'
            : isExisting
              ? 'Existing match found'
              : 'Ready to register',
      tone:
        workflow.status === 'COMPLETED' || workflow.status === 'AWAITING_APPROVAL' || patientStepCompleted
          ? 'completed'
          : needsClarify
            ? 'needs_info'
            : 'ready',
      summary: isExisting
        ? `Matched ${String(changes.patientName ?? 'existing FHIR patient')} (duplicate prevented)`
        : needsClarify
          ? workflow.candidatePatients?.length
            ? `${workflow.candidatePatients.length} matching records found — confirm identity`
            : 'Date of birth and mobile phone required'
          : `${String(changes.patientName ?? 'New patient')} demographics ready`,
      missingField: needsClarify ? 'Date of birth / identity' : undefined,
    });
  }

  if (hasAppt) {
    const slotLabel = typeof changes.slotLabel === 'string' ? changes.slotLabel : null;
    const needsTime = !slotLabel && workflow.status === 'CLARIFICATION';
    cards.push({
      id: 'appointment',
      title: 'Appointment',
      statusLabel:
        workflow.status === 'COMPLETED' || workflow.status === 'AWAITING_APPROVAL'
          ? 'Booked'
          : needsTime
            ? 'Time required'
            : slotLabel
              ? `Proposed · ${slotLabel}`
              : 'Time required',
      tone:
        workflow.status === 'COMPLETED' || workflow.status === 'AWAITING_APPROVAL'
          ? 'completed'
          : needsTime || !slotLabel
            ? 'needs_info'
            : 'ready',
      summary: slotLabel
        ? `OPD slot ${slotLabel} with clinic doctor`
        : 'Confirm preferred slot between working hours',
      missingField: !slotLabel ? 'Appointment time slot' : undefined,
    });
  }

  if (hasLab) {
    const tests = Array.isArray(changes.labTests)
      ? (changes.labTests as string[])
      : workflow.vocabularyGroundings?.map((g) => g.canonicalName) ?? [];
    const catalogueFailed =
      workflow.certaintyAssessment?.signals.catalogueContainsService === false;
    cards.push({
      id: 'lab_request',
      title: 'Lab request',
      statusLabel:
        workflow.status === 'COMPLETED'
          ? 'Authorized & queued'
          : workflow.status === 'AWAITING_APPROVAL'
            ? 'Pending clinician sign-off'
            : catalogueFailed
              ? 'Catalogue check needed'
              : 'Clinician approval',
      tone:
        workflow.status === 'COMPLETED'
          ? 'completed'
          : catalogueFailed
            ? 'needs_info'
            : 'approval',
      summary:
        tests.length > 0
          ? `${tests.join(', ')} · Pending FHIR ServiceRequest`
          : 'Lab test prepared subject to authenticated clinician authorization',
    });
  }

  if (cards.length === 0) {
    if (workflow.workflowType === 'update_sample_status') {
      cards.push({
        id: 'sample_task',
        title: 'Sample status update',
        statusLabel: workflow.status === 'COMPLETED' ? 'Updated' : 'Ready to confirm',
        tone: workflow.status === 'COMPLETED' ? 'completed' : 'ready',
        summary: workflow.proposal?.summaryText ?? workflow.spokenReply,
      });
    } else {
      cards.push({
        id: 'inventory',
        title: 'Clinic operational workflow',
        statusLabel: workflow.status,
        tone: workflow.status === 'COMPLETED' ? 'completed' : 'ready',
        summary: workflow.proposal?.summaryText ?? workflow.spokenReply,
      });
    }
  }

  return cards;
}

export function buildProgressiveClarificationPrompt(params: {
  language: SupportedLanguage;
  missingDob: boolean;
  missingPhone: boolean;
  missingTime: boolean;
  ambiguousPatientCount: number;
  patientName?: string;
}): string {
  const { language, missingDob, missingPhone, missingTime, ambiguousPatientCount, patientName } =
    params;

  if (ambiguousPatientCount > 1) {
    if (language === 'kannada') {
      return `${patientName ?? 'ಈ ರೋಗಿಯ'} ಹೆಸರಿನಲ್ಲಿ ${ambiguousPatientCount} ದಾಖಲೆಗಳಿವೆ. ದಯವಿಟ್ಟು ಜನ್ಮ ದಿನಾಂಕ ಅಥವಾ ಫೋನ್ ಸಂಖ್ಯೆ ಖಚಿತಪಡಿಸಿ.`;
    }
    if (language === 'hindi' || language === 'hinglish') {
      return `${patientName ?? 'Patient'} ke naam se ${ambiguousPatientCount} records mile hain. Confirm karne ke liye date of birth ya mobile number batayenge?`;
    }
    return `Found ${ambiguousPatientCount} patients matching ${patientName ?? 'that name'} in this clinic. Please confirm date of birth or phone number.`;
  }

  const missing: string[] = [];
  if (missingTime) missing.push('appointment time');
  if (missingDob) missing.push('date of birth');
  if (missingPhone) missing.push('phone number');

  if (language === 'hinglish' || language === 'hindi') {
    if (missingTime && missingDob) {
      return 'Kal morning 9 se 12 ke beech appointment chahiye? Patient ka date of birth confirm karenge?';
    }
    if (missingDob && missingPhone) {
      return 'Baaki details capture ho gayi hain. Sirf patient ka date of birth aur phone number confirm karenge?';
    }
    return `Baaki details saved hain. Sirf ${missing.join(' aur ')} confirm karenge?`;
  }

  if (language === 'kannada') {
    return `ಉಳಿದ ವಿವರಗಳು ಉಳಿಸಲಾಗಿದೆ. ದಯವಿಟ್ಟು ${missing.join(' ಮತ್ತು ')} ಖಚಿತಪಡಿಸಿ.`;
  }

  return `Already captured the rest of the request. Could you confirm only the ${missing.join(' and ')}?`;
}
