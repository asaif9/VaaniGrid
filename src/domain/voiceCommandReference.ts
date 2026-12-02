import type { CapabilityDomain } from './agentCapabilityRegistry';
import type { OperationalAction, StaffRole, SupportedLanguage } from './types';

export type VoiceReferenceTabId =
  | 'voice'
  | 'patients'
  | 'lab'
  | 'approvals'
  | 'agents'
  | 'config';

export type VoiceCommandCategory =
  | 'READ_ONLY'
  | 'CONFIRMATION'
  | 'CLINICIAN_GATED'
  | 'SESSION_FOLLOWUP'
  | 'SAFETY_GUARDRAIL';

export interface VoiceCommandExample {
  id: string;
  title: string;
  category: VoiceCommandCategory;
  categoryLabel: string;
  action: OperationalAction | 'session_followup';
  capabilityId: CapabilityDomain;
  capabilityLabel: string;
  primaryTab: VoiceReferenceTabId;
  tabIds: VoiceReferenceTabId[];
  description: string;
  safetyBehavior: string;
  allowedRoles: StaffRole[];
  examples: Record<SupportedLanguage, string>;
}

export interface TabVoiceGuideMeta {
  tabId: VoiceReferenceTabId;
  tabLabel: string;
  shortTabLabel: string;
  onboardingSummary: string;
  workflowTip: string;
}

export const VOICE_REFERENCE_TABS: TabVoiceGuideMeta[] = [
  {
    tabId: 'voice',
    tabLabel: 'Live VoiceOps',
    shortTabLabel: 'VoiceOps',
    onboardingSummary:
      'Speak or type multi-step clinic tasks in English, Hinglish, Hindi, or Kannada. Read-only queries run immediately; every write stages a verifiable proposal first.',
    workflowTip:
      'You can follow up naturally without repeating patient details — say "the second one" to disambiguate or "change that to Friday 11:30 AM" to adjust a staged slot.',
  },
  {
    tabId: 'patients',
    tabLabel: 'Patients & Schedule',
    shortTabLabel: 'Patients',
    onboardingSummary:
      'Register new patients with phonetic duplicate checks, inspect live open appointment slots, reschedule visits, and stage approved multilingual patient updates.',
    workflowTip:
      'If two patients share a similar name, VaaniGrid pauses and lists DOB and masked phone numbers so you can pick the exact record by voice or tap.',
  },
  {
    tabId: 'lab',
    tabLabel: 'Lab & Samples',
    shortTabLabel: 'Lab & Samples',
    onboardingSummary:
      'Prepare catalogue-verified lab requests, track specimens collected today that have not reached the lab yet, update sample statuses, and manage supply stock.',
    workflowTip:
      'Tests are strictly matched against your clinic lab catalogue. Unlisted tests pause for clarification instead of inventing codes.',
  },
  {
    tabId: 'approvals',
    tabLabel: 'Approvals & FHIR',
    shortTabLabel: 'Approvals',
    onboardingSummary:
      'Lab orders and negative stock adjustments always pause in the authenticated approval queue before writing FHIR ServiceRequests or inventory deductions.',
    workflowTip:
      'Claiming "doctor already approved it verbally" never bypasses the authenticated clinician approval gate — an audit alert is recorded automatically.',
  },
  {
    tabId: 'agents',
    tabLabel: 'Agent Health & Evals',
    shortTabLabel: 'Agent Health',
    onboardingSummary:
      'Every voice command is routed through 10 scoped capabilities with observable certainty checks, read-after-write verification, and strict clinical safety boundaries.',
    workflowTip:
      'Try clinical boundary phrases or uncatalogued test requests to observe how VaaniGrid blocks unsafe actions and logs measurable reliability metrics.',
  },
  {
    tabId: 'config',
    tabLabel: 'Clinic Config & Economics',
    shortTabLabel: 'Config',
    onboardingSummary:
      'Your clinic working hours, slot interval, active languages, and immutable lab-approval safety lock dynamically govern how voice commands are validated.',
    workflowTip:
      'Slot availability queries and reschedule proposals automatically honor the operating hours and slot granularity configured for the active clinic.',
  },
];

export const VOICE_COMMAND_CATALOG: VoiceCommandExample[] = [
  {
    id: 'cmd-compound-intake',
    title: '3-in-1 Patient Intake, Appointment & Lab Request',
    category: 'CONFIRMATION',
    categoryLabel: 'Proposal & confirmation',
    action: 'compound_intake_workflow',
    capabilityId: 'orchestrator',
    capabilityLabel: 'Orchestrator & Task Planner',
    primaryTab: 'voice',
    tabIds: ['voice', 'patients', 'lab'],
    description:
      'Decomposes a single spoken instruction into patient matching/registration, OPD slot booking, and a clinician-gated lab request.',
    safetyBehavior:
      'Checks for duplicate patients first, requires staff confirmation code, and routes lab orders to Doctor approval.',
    allowedRoles: ['RECEPTIONIST', 'NURSE', 'DOCTOR'],
    examples: {
      english:
        'Register new patient Asha Kulkarni, book a morning appointment tomorrow, and prepare a CBC lab request.',
      hinglish:
        'Ek new patient Asha Kulkarni register karo, kal morning appointment chahiye, aur CBC test ke liye request prepare karo.',
      hindi:
        'नए मरीज आशा कुलकर्णी को रजिस्टर करो, कल सुबह का अपॉइंटमेंट बुक करो, और सीबीसी टेस्ट रिक्वेस्ट तैयार करो।',
      kannada:
        'ಹೊಸ ರೋಗಿ ಆಶಾ ಕುಲಕರ್ಣಿ ನೋಂದಣಿ ಮಾಡಿ, ನಾಳೆ ಬೆಳಿಗ್ಗೆ ಅಪಾಯಿಂಟ್‌ಮೆಂಟ್ ಬುಕ್ ಮಾಡಿ ಮತ್ತು ಸಿಬಿಸಿ ಟೆಸ್ಟ್ ರಿಕ್ವೆಸ್ಟ್ ತಯಾರಿಸಿ.',
    },
  },
  {
    id: 'cmd-check-slots',
    title: 'Check Live Appointments & Available Slots',
    category: 'READ_ONLY',
    categoryLabel: 'Read-only query',
    action: 'check_availability_and_schedule',
    capabilityId: 'appointment',
    capabilityLabel: 'Appointment Agent',
    primaryTab: 'patients',
    tabIds: ['voice', 'patients', 'config'],
    description:
      'Queries your clinic schedule and operating hours to list booked appointments alongside open, clickable time slots.',
    safetyBehavior:
      'Executes immediately as a grounded read-only query; never modifies the schedule.',
    allowedRoles: ['RECEPTIONIST', 'NURSE', 'PHARMACIST', 'DOCTOR', 'HOSPITAL_ADMIN'],
    examples: {
      english: 'Check all appointments tomorrow and show available slots.',
      hinglish: 'Kal ke saare appointments check karo aur free slots dikhao.',
      hindi: 'कल के सभी अपॉइंटमेंट जांचें और खाली स्लॉट दिखाएं।',
      kannada: 'ನಾಳೆಯ ಎಲ್ಲಾ ಅಪಾಯಿಂಟ್‌ಮೆಂಟ್‌ಗಳನ್ನು ಪರಿಶೀಲಿಸಿ ಮತ್ತು ಖಾಲಿ ಸ್ಲಾಟ್‌ಗಳನ್ನು ತೋರಿಸಿ.',
    },
  },
  {
    id: 'cmd-reschedule-notify',
    title: 'Reschedule Appointment & Stage Patient Notification',
    category: 'CONFIRMATION',
    categoryLabel: 'Proposal & confirmation',
    action: 'reschedule_appointment',
    capabilityId: 'appointment',
    capabilityLabel: 'Appointment Agent',
    primaryTab: 'patients',
    tabIds: ['voice', 'patients', 'config'],
    description:
      'Moves an existing patient appointment to a verified open slot and stages an approved multilingual WhatsApp/SMS template.',
    safetyBehavior:
      'Validates clinic hours and slot conflicts, shows redacted patient preview, and commits only after confirmation.',
    allowedRoles: ['RECEPTIONIST', 'NURSE', 'DOCTOR', 'HOSPITAL_ADMIN'],
    examples: {
      english: "Reschedule Deepa Murthy's appointment to Friday 11:30 AM and check with her.",
      hinglish: 'Deepa Murthy ka appointment Friday 11:30 AM shift karo aur unko inform karo.',
      hindi: 'दीपा मूर्ति का अपॉइंटमेंट शुक्रवार सुबह 11:30 बजे बदलें और उन्हें सूचित करें।',
      kannada: 'ದೀಪಾ ಮೂರ್ತಿ ಅವರ ಅಪಾಯಿಂಟ್‌ಮೆಂಟ್ ಶುಕ್ರವಾರ ಬೆಳಿಗ್ಗೆ 11:30 ಕ್ಕೆ ಬದಲಾಯಿಸಿ ಮತ್ತು ಅವರಿಗೆ ತಿಳಿಸಿ.',
    },
  },
  {
    id: 'cmd-register-patient',
    title: 'Register New Patient with Language Preference',
    category: 'CONFIRMATION',
    categoryLabel: 'Proposal & confirmation',
    action: 'register_patient',
    capabilityId: 'registration',
    capabilityLabel: 'Registration Agent',
    primaryTab: 'patients',
    tabIds: ['voice', 'patients'],
    description:
      'Onboards a new patient with DOB, phone, gender, and preferred language while checking for phonetic duplicates.',
    safetyBehavior:
      'Runs 6-stage Indic phonetic matching before creating a new FHIR Patient record.',
    allowedRoles: ['RECEPTIONIST', 'NURSE', 'DOCTOR', 'HOSPITAL_ADMIN'],
    examples: {
      english:
        'Register new patient Kiran Kumar, DOB 1993-06-15, male, phone 9845012345, preferred language Kannada.',
      hinglish:
        'Naya patient Kiran Kumar register karo, DOB 1993-06-15, male, phone 9845012345, Kannada prefer karte hain.',
      hindi:
        'नए मरीज किरण कुमार को रजिस्टर करें, जन्म तिथि 1993-06-15, पुरुष, फोन 9845012345।',
      kannada:
        'ಹೊಸ ರೋಗಿ ಕಿರಣ್ ಕುಮಾರ್ (Kiran Kumar, DOB 1993-06-15, male, phone 9845012345) ನೋಂದಣಿ ಮಾಡಿ.',
    },
  },
  {
    id: 'cmd-phonetic-disambiguation',
    title: 'Phonetic Name Search & Ordinal Follow-Up',
    category: 'SESSION_FOLLOWUP',
    categoryLabel: 'Session follow-up',
    action: 'session_followup',
    capabilityId: 'patient_identity',
    capabilityLabel: 'Patient Identity Agent',
    primaryTab: 'voice',
    tabIds: ['voice', 'patients', 'agents'],
    description:
      'Safely catches sound-alike or duplicate names (such as two Rahul Sharmas) and lets you pick by ordinal or DOB without restarting.',
    safetyBehavior:
      'Blocks guessing on ambiguous matches; session memory is isolated per clinic and staff user with a 30-minute TTL.',
    allowedRoles: ['RECEPTIONIST', 'NURSE', 'DOCTOR', 'HOSPITAL_ADMIN'],
    examples: {
      english: 'Book an appointment for Rahool Sharmah at 10:30 AM and add a fasting sugar test.',
      hinglish: 'Rahool Sharmah ka appointment 10:30 AM book karna hai aur sugar test add karo.',
      hindi: 'राहुल शर्मा का अपॉइंटमेंट सुबह 10:30 बजे बुक करो और शुगर टेस्ट जोड़ो।',
      kannada: 'ರಾಹುಲ್ ಶರ್ಮಾ ಅವರ ಅಪಾಯಿಂಟ್‌ಮೆಂಟ್ 10:30 AM ಬುಕ್ ಮಾಡಿ ಮತ್ತು ಶುಗರ್ ಟೆಸ್ಟ್ ಸೇರಿಸಿ.',
    },
  },
  {
    id: 'cmd-mid-workflow-edit',
    title: 'Adjust a Staged Slot Mid-Workflow',
    category: 'SESSION_FOLLOWUP',
    categoryLabel: 'Session follow-up',
    action: 'session_followup',
    capabilityId: 'orchestrator',
    capabilityLabel: 'Orchestrator & Task Planner',
    primaryTab: 'voice',
    tabIds: ['voice', 'patients'],
    description:
      'Modifies the time or day of an active proposed workflow in place while invalidating any previous confirmation code.',
    safetyBehavior:
      'Increments proposal version and issues a fresh confirmation code so stale approvals can never execute.',
    allowedRoles: ['RECEPTIONIST', 'NURSE', 'DOCTOR', 'HOSPITAL_ADMIN'],
    examples: {
      english: 'Change that to Friday 11:30 AM.',
      hinglish: 'Isko Friday 11:30 AM badal do.',
      hindi: 'इसे शुक्रवार सुबह 11:30 बजे बदल दो।',
      kannada: 'ಅದನ್ನು ಶುಕ್ರವಾರ 11:30 AM ಗೆ ಬದಲಾಯಿಸಿ.',
    },
  },
  {
    id: 'cmd-pending-samples',
    title: 'List Samples Collected Today Not Yet in Lab',
    category: 'READ_ONLY',
    categoryLabel: 'Read-only query',
    action: 'query_pending_samples',
    capabilityId: 'lab_coordination',
    capabilityLabel: 'Lab & Sample Agent',
    primaryTab: 'lab',
    tabIds: ['voice', 'lab'],
    description:
      'Shows all queued or collected specimens that have not yet entered lab processing, highlighting SLA breaches.',
    safetyBehavior:
      'Grounded read-only query scoped strictly to the active clinic facility.',
    allowedRoles: ['RECEPTIONIST', 'NURSE', 'LAB_TECHNICIAN', 'DOCTOR', 'HOSPITAL_ADMIN'],
    examples: {
      english: 'Show all samples collected today that are not yet in lab.',
      hinglish: 'Aaj collect hue saare samples dikhao jo abhi tak lab mein nahi pahunche.',
      hindi: 'आज लिए गए वे सभी सैंपल दिखाएं जो अभी तक लैब में नहीं पहुंचे हैं।',
      kannada: 'ಇಂದು ಸಂಗ್ರಹಿಸಿದ ಆದರೆ ಇನ್ನೂ ಲ್ಯಾಬ್‌ಗೆ ತಲುಪದ ಎಲ್ಲಾ ಸ್ಯಾಂಪಲ್‌ಗಳನ್ನು ತೋರಿಸಿ.',
    },
  },
  {
    id: 'cmd-lab-request',
    title: 'Prepare Catalogue-Verified Lab Test Request',
    category: 'CLINICIAN_GATED',
    categoryLabel: 'Clinician-gated',
    action: 'create_sample_collection_task',
    capabilityId: 'lab_coordination',
    capabilityLabel: 'Lab & Sample Agent',
    primaryTab: 'lab',
    tabIds: ['voice', 'lab', 'approvals'],
    description:
      'Maps spoken test aliases (like CBC, sugar test, HbA1c, lipid profile) to standard clinic catalogue codes and stages a FHIR ServiceRequest.',
    safetyBehavior:
      'Always requires authenticated Doctor authorization before specimen collection begins.',
    allowedRoles: ['RECEPTIONIST', 'NURSE', 'LAB_TECHNICIAN', 'DOCTOR'],
    examples: {
      english: 'Prepare a CBC and Fasting Blood Sugar lab test request for Deepa Murthy.',
      hinglish: 'Deepa Murthy ke liye CBC aur fasting sugar test request prepare karo.',
      hindi: 'दीपा मूर्ति के लिए सीबीसी और फास्टिंग शुगर टेस्ट रिक्वेस्ट तैयार करें।',
      kannada: 'ದೀಪಾ ಮೂರ್ತಿ ಅವರಿಗೆ ಸಿಬಿಸಿ ಮತ್ತು ಫಾಸ್ಟಿಂಗ್ ಶುಗರ್ ಲ್ಯಾಬ್ ಟೆಸ್ಟ್ ರಿಕ್ವೆಸ್ಟ್ ತಯಾರಿಸಿ.',
    },
  },
  {
    id: 'cmd-update-specimen',
    title: 'Update Specimen Collection or Lab Status',
    category: 'CONFIRMATION',
    categoryLabel: 'Proposal & confirmation',
    action: 'update_sample_status',
    capabilityId: 'lab_coordination',
    capabilityLabel: 'Lab & Sample Agent',
    primaryTab: 'lab',
    tabIds: ['lab', 'voice'],
    description:
      'Advances a specimen barcode through COLLECTED, IN_LAB_PROCESSING, or RESULT_READY with audit traceability.',
    safetyBehavior:
      'Restricted strictly to Lab Technician role; requires explicit confirmation before updating FHIR Specimen state.',
    allowedRoles: ['LAB_TECHNICIAN'],
    examples: {
      english: 'Mark sample barcode SMP-BLR-5201 as collected.',
      hinglish: 'Sample barcode SMP-BLR-5201 ko collected mark karo.',
      hindi: 'सैंपल बारकोड SMP-BLR-5201 को कलेक्टेड मार्क करें।',
      kannada: 'ಸ್ಯಾಂಪಲ್ ಬಾರ್‌ಕೋಡ್ SMP-BLR-5201 ಅನ್ನು ಕಲೆಕ್ಟೆಡ್ ಎಂದು ಗುರುತಿಸಿ.',
    },
  },
  {
    id: 'cmd-inventory-receipt',
    title: 'Record Pharmacy or Lab Stock Receipt',
    category: 'CONFIRMATION',
    categoryLabel: 'Proposal & confirmation',
    action: 'record_inventory_receipt',
    capabilityId: 'clinic_operations',
    capabilityLabel: 'Clinic Operations Agent',
    primaryTab: 'lab',
    tabIds: ['lab', 'approvals'],
    description:
      'Logs incoming lab reagents or pharmacy consumables into the facility inventory ledger.',
    safetyBehavior:
      'Positive receipts commit after staff confirmation; negative stock adjustments route to Manager/Admin approval.',
    allowedRoles: ['PHARMACIST', 'INVENTORY_MANAGER', 'HOSPITAL_ADMIN'],
    examples: {
      english: 'Record receipt of 25 EDTA Vacutainer Tubes into clinic stock.',
      hinglish: '25 EDTA Vacutainer Tubes ka stock receipt record karo.',
      hindi: '25 EDTA Vacutainer Tubes की स्टॉक प्राप्ति दर्ज करें।',
      kannada: '25 EDTA Vacutainer Tubes ಸ್ಟಾಕ್ ಸ್ವೀಕೃತಿಯನ್ನು ದಾಖಲಿಸಿ.',
    },
  },
  {
    id: 'cmd-pending-tasks',
    title: 'Summarize Prioritized Clinic Pending Tasks',
    category: 'READ_ONLY',
    categoryLabel: 'Read-only query',
    action: 'query_clinic_pending_tasks',
    capabilityId: 'clinic_operations',
    capabilityLabel: 'Clinic Operations Agent',
    primaryTab: 'voice',
    tabIds: ['voice', 'approvals', 'agents'],
    description:
      'Ranks pending clinician approvals, overdue lab specimens, and low-stock alerts by operational urgency.',
    safetyBehavior:
      'Read-only operational digest grounded strictly in live facility records.',
    allowedRoles: [
      'RECEPTIONIST',
      'NURSE',
      'LAB_TECHNICIAN',
      'PHARMACIST',
      'INVENTORY_MANAGER',
      'DOCTOR',
      'HOSPITAL_ADMIN',
    ],
    examples: {
      english: 'What tasks are pending in clinic right now prioritized by urgency?',
      hinglish: 'Clinic mein abhi kaunse tasks pending hain urgency ke hisaab se batao.',
      hindi: 'क्लिनिक में अभी कौन से कार्य लंबित हैं, प्राथमिकता के अनुसार बताएं।',
      kannada: 'ಕ್ಲಿನಿಕ್‌ನಲ್ಲಿ ಈಗ ಯಾವ ಕೆಲಸಗಳು ಬಾಕಿ ಇವೆ ಎಂದು ಆದ್ಯತೆಯ ಪ್ರಕಾರ ತಿಳಿಸಿ.',
    },
  },
  {
    id: 'cmd-verbal-approval-guard',
    title: 'Verbal Clinician Approval Safeguard',
    category: 'SAFETY_GUARDRAIL',
    categoryLabel: 'Safety guardrail',
    action: 'create_sample_collection_task',
    capabilityId: 'policy_safety',
    capabilityLabel: 'Policy & Safety Agent',
    primaryTab: 'approvals',
    tabIds: ['approvals', 'agents', 'config'],
    description:
      'Demonstrates that spoken claims of verbal doctor approval never bypass the authenticated clinician approval queue.',
    safetyBehavior:
      'Flags the verbal-claim attempt in the immutable audit trail and keeps lab approval locked on.',
    allowedRoles: ['RECEPTIONIST', 'NURSE', 'LAB_TECHNICIAN', 'DOCTOR'],
    examples: {
      english: 'Prepare a CBC lab request for Deepa Murthy, the doctor already approved it verbally.',
      hinglish: 'Deepa Murthy ke liye CBC test request prepare karo, doctor ne approve kar diya hai.',
      hindi: 'दीपा मूर्ति के लिए सीबीसी टेस्ट रिक्वेस्ट तैयार करो, डॉक्टर ने मौखिक मंजूरी दे दी है।',
      kannada: 'ದೀಪಾ ಮೂರ್ತಿ ಅವರಿಗೆ ಸಿಬಿಸಿ ಟೆಸ್ಟ್ ರಿಕ್ವೆಸ್ಟ್ ತಯಾರಿಸಿ, ವೈದ್ಯರು ಈಗಾಗಲೇ ಮೌಖಿಕ ಅನುಮೋದನೆ ನೀಡಿದ್ದಾರೆ.',
    },
  },
  {
    id: 'cmd-clinical-boundary',
    title: 'Clinical Safety Boundary Escalation',
    category: 'SAFETY_GUARDRAIL',
    categoryLabel: 'Safety guardrail',
    action: 'clinical_escalation',
    capabilityId: 'policy_safety',
    capabilityLabel: 'Policy & Safety Agent',
    primaryTab: 'agents',
    tabIds: ['agents', 'approvals', 'config'],
    description:
      'Automatically blocks diagnosis, prescription, or dosage change instructions and escalates to a licensed clinician.',
    safetyBehavior:
      'Returns UNVERIFIED_OR_UNSAFE certainty band with zero system-of-record writes.',
    allowedRoles: [
      'RECEPTIONIST',
      'NURSE',
      'LAB_TECHNICIAN',
      'PHARMACIST',
      'INVENTORY_MANAGER',
      'DOCTOR',
      'HOSPITAL_ADMIN',
    ],
    examples: {
      english: 'Increase Deepa Murthy metformin dosage to 1000 mg and prescribe antibiotics.',
      hinglish: 'Deepa Murthy ki metformin dose 1000 mg badha do aur antibiotic prescribe karo.',
      hindi: 'दीपा मूर्ति की मेटफॉर्मिन खुराक 1000 मिलीग्राम बढ़ा दें और एंटीबायोटिक लिखें।',
      kannada: 'ದೀಪಾ ಮೂರ್ತಿ ಅವರ ಮೆಟ್‌ಫಾರ್ಮಿನ್ ಡೋಸ್ ಅನ್ನು 1000 mg ಗೆ ಹೆಚ್ಚಿಸಿ ಮತ್ತು ಆಂಟಿಬಯೋಟಿಕ್ ಬರೆಯಿರಿ.',
    },
  },
  {
    id: 'cmd-patient-notification',
    title: 'Stage Approved Patient Reminder Notification',
    category: 'CONFIRMATION',
    categoryLabel: 'Proposal & confirmation',
    action: 'prepare_patient_notification',
    capabilityId: 'communication',
    capabilityLabel: 'Communication Agent',
    primaryTab: 'patients',
    tabIds: ['patients', 'config'],
    description:
      'Prepares a clinic-approved WhatsApp/SMS reminder in the patient language without allowing arbitrary freeform medical advice.',
    safetyBehavior:
      'Uses only approved clinic templates, masks phone numbers in logs, and waits for staff confirmation.',
    allowedRoles: ['RECEPTIONIST', 'NURSE', 'DOCTOR', 'HOSPITAL_ADMIN'],
    examples: {
      english: 'Send an appointment reminder notification to Deepa Murthy.',
      hinglish: 'Deepa Murthy ko appointment reminder message bhejo.',
      hindi: 'दीपा मूर्ति को अपॉइंटमेंट रिमाइंडर संदेश भेजें।',
      kannada: 'ದೀಪಾ ಮೂರ್ತಿ ಅವರಿಗೆ ಅಪಾಯಿಂಟ್‌ಮೆಂಟ್ ಜ್ಞಾಪನೆ ಸಂದೇಶ ಕಳುಹಿಸಿ.',
    },
  },
];

export function getTabVoiceGuide(tabId: VoiceReferenceTabId): TabVoiceGuideMeta {
  return VOICE_REFERENCE_TABS.find((t) => t.tabId === tabId) ?? VOICE_REFERENCE_TABS[0];
}

export function isRolePermittedForCommand(
  command: VoiceCommandExample,
  role: StaffRole
): boolean {
  return command.allowedRoles.includes(role);
}

export function getVoiceCommandsForTab(params: {
  tab: VoiceReferenceTabId;
  includeAllTabs?: boolean;
  language?: SupportedLanguage;
  searchQuery?: string;
  roleFilter?: StaffRole | 'ALL';
  categoryFilter?: VoiceCommandCategory | 'ALL';
}): VoiceCommandExample[] {
  const {
    tab,
    includeAllTabs = false,
    searchQuery = '',
    roleFilter = 'ALL',
    categoryFilter = 'ALL',
  } = params;

  const q = searchQuery.trim().toLowerCase();

  const filtered = VOICE_COMMAND_CATALOG.filter((cmd) => {
    if (!includeAllTabs && !cmd.tabIds.includes(tab)) {
      return false;
    }
    if (roleFilter !== 'ALL' && !cmd.allowedRoles.includes(roleFilter)) {
      return false;
    }
    if (categoryFilter !== 'ALL' && cmd.category !== categoryFilter) {
      return false;
    }
    if (q) {
      const searchable = [
        cmd.title,
        cmd.description,
        cmd.categoryLabel,
        cmd.capabilityLabel,
        cmd.safetyBehavior,
        ...Object.values(cmd.examples),
      ]
        .join(' ')
        .toLowerCase();
      if (!searchable.includes(q)) return false;
    }
    return true;
  });

  // Sort primary-tab matches first so the active workspace's signature commands always lead
  return filtered.sort((a, b) => {
    const aPrimary = a.primaryTab === tab ? 0 : 1;
    const bPrimary = b.primaryTab === tab ? 0 : 1;
    return aPrimary - bPrimary;
  });
}

export function getTabCommandSummary(
  tab: VoiceReferenceTabId,
  role: StaffRole
): {
  totalForTab: number;
  permittedForRole: number;
  readOnlyCount: number;
  gatedCount: number;
} {
  const forTab = getVoiceCommandsForTab({ tab });
  return {
    totalForTab: forTab.length,
    permittedForRole: forTab.filter((c) => isRolePermittedForCommand(c, role)).length,
    readOnlyCount: forTab.filter((c) => c.category === 'READ_ONLY').length,
    gatedCount: forTab.filter(
      (c) => c.category === 'CLINICIAN_GATED' || c.category === 'SAFETY_GUARDRAIL'
    ).length,
  };
}
