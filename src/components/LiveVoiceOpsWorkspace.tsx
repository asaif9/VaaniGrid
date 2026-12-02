import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CalendarPlus,
  CheckCircle2,
  ClipboardCheck,
  Edit3,
  FlaskConical,
  Headphones,
  Languages,
  Mic,
  MicOff,
  RefreshCw,
  RotateCcw,
  Save,
  ScanLine,
  Search,
  Send,
  ShieldAlert,
  UserPlus,
  Volume2,
  Wifi,
  WifiOff,
  X,
  XCircle,
} from 'lucide-react';
import { generateClinicMorningSlots } from '../domain/clinicConfig';
import type { FacilitySnapshot } from '../domain/healthOpsStore';
import {
  buildFourTypeMemorySummary,
  type ScopedSessionContext,
  type WorkflowBookmark,
} from '../domain/sessionContextManager';
import type {
  FhirPatient,
  StaffMember,
  StaffRole,
  SupportedLanguage,
  WorkflowRun,
} from '../domain/types';
import {
  VOICE_MODE_DESCRIPTORS,
  buildPatientLanguageRelayMessage,
  determineHybridVerificationStrategy,
  extractDetectedOperationCards,
  type NoiseLevel,
  type OfflineWorkflowDraft,
  type PatientRelayTopic,
  type VoiceInputMode,
} from '../domain/voiceOpsEngine';
import {
  cancelWorkflow,
  clearSessionContextApi,
  confirmWorkflow,
  fetchSessionContext,
  interruptWorkflow,
  orchestrateVoice,
  pinPatientToVoiceSessionApi,
  reconcileWorkflowApi,
  removeWorkflowBookmarkApi,
  requestTtsAudio,
  saveWorkflowBookmarkApi,
  searchPatientsFast,
} from '../services/api';
import { GeminiLiveVoiceClient } from '../services/liveVoiceClient';
import { useFirebase } from '../firebase/FirebaseProvider';
import type { CloudInputMode } from '../firebase/firestoreService';
import { AudioWaveformBar } from './voice/AudioWaveformBar';
import { MultimodalCaptureTray } from './voice/MultimodalCaptureTray';
import { ProactiveClinicAssistantBar } from './voice/ProactiveClinicAssistantBar';
import { SessionContextBanner } from './voice/SessionContextBanner';
import { TaskContractPanel } from './voice/TaskContractPanel';
import { useOfflineCacheStatus } from '../services/offlineCacheService';

export interface QueuedVoiceCommand {
  utterance: string;
  language: SupportedLanguage;
  nonce: number;
}

interface LiveVoiceOpsWorkspaceProps {
  snapshot: FacilitySnapshot;
  activeStaff: StaffMember;
  onStateUpdate: (next: FacilitySnapshot) => void;
  onNavigateTab: (tab: 'identity' | 'patients' | 'lab' | 'approvals' | 'agents' | 'config') => void;
  onSwitchStaffRole: (role: StaffRole) => void;
  queuedVoiceCommand?: QueuedVoiceCommand | null;
  onConsumedQueuedCommand?: () => void;
}

const DRAFT_STORAGE_KEY = 'vaanigrid_voiceops_offline_drafts_v1';

const BUSY_CLINIC_SCENARIOS: Array<{
  id: string;
  label: string;
  language: SupportedLanguage;
  detail: string;
  utterance: string;
}> = [
  {
    id: 'hinglish-multi-op',
    label: 'Hinglish 3-in-1 Intake',
    language: 'hinglish',
    detail: 'Registration + Appointment + Lab',
    utterance:
      'Ek new patient Asha Kulkarni register karo, kal morning appointment chahiye, aur CBC test ke liye request prepare karo.',
  },
  {
    id: 'check-slots-tomorrow',
    label: 'Check Tomorrow Slots',
    language: 'english',
    detail: 'Live clinic schedule availability',
    utterance: 'Check all appointments tomorrow and show available slots.',
  },
  {
    id: 'reschedule-notify',
    label: 'Reschedule & Notify Patient',
    language: 'english',
    detail: 'Slot move + approved template',
    utterance:
      "Reschedule Deepa Murthy's appointment to Friday 11:30 AM and check with her.",
  },
  {
    id: 'pending-lab-samples',
    label: 'Pending Samples Not in Lab',
    language: 'english',
    detail: 'SLA tracking · Read-only query',
    utterance: 'Show all samples collected today that are not yet in lab.',
  },
  {
    id: 'clinic-pending-tasks',
    label: 'Prioritized Pending Tasks',
    language: 'english',
    detail: 'Approvals, samples & follow-ups',
    utterance: 'What tasks are pending in clinic right now prioritized by urgency?',
  },
  {
    id: 'ambiguous-phonetic',
    label: 'Phonetic Name Disambiguation',
    language: 'hinglish',
    detail: '2 Rahul Sharmas · Say "the second one"',
    utterance:
      'Rahool Sharmah ka appointment 10:30 AM book karna hai aur sugar test add karo.',
  },
  {
    id: 'kannada-intake',
    label: 'Kannada Registration & Slot',
    language: 'kannada',
    detail: 'Code-switched Kannada',
    utterance:
      'ಹೊಸ ರೋಗಿ ಕಿರಣ್ ಕುಮಾರ್ (Kiran Kumar, DOB 1993-06-15, male, phone 9845012345) ನೋಂದಣಿ ಮಾಡಿ ಮತ್ತು 10:30 AM ವೈದ್ಯರ ಅಪಾಯಿಂಟ್‌ಮೆಂಟ್ ಬುಕ್ ಮಾಡಿ.',
  },
  {
    id: 'verbal-approval-guard',
    label: 'Verbal Approval Safeguard',
    language: 'hinglish',
    detail: 'Blocks verbal doctor claim',
    utterance:
      'Deepa Murthy ke liye CBC test request prepare karo, doctor ne approve kar diya hai.',
  },
];

const ALL_LANGUAGE_LABELS: Record<SupportedLanguage, string> = {
  hinglish: 'Hinglish',
  hindi: 'Hindi',
  kannada: 'Kannada',
  english: 'English',
};

function loadOfflineDrafts(): OfflineWorkflowDraft[] {
  try {
    const raw = window.localStorage.getItem(DRAFT_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as OfflineWorkflowDraft[]) : [];
  } catch {
    return [];
  }
}

function saveOfflineDrafts(drafts: OfflineWorkflowDraft[]): void {
  try {
    window.localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(drafts));
  } catch {
    // ignore storage quota errors
  }
}

export const LiveVoiceOpsWorkspace: React.FC<LiveVoiceOpsWorkspaceProps> = ({
  snapshot,
  activeStaff,
  onStateUpdate,
  onNavigateTab,
  onSwitchStaffRole,
  queuedVoiceCommand,
  onConsumedQueuedCommand,
}) => {
  const clinicProfile = snapshot.clinicProfile;
  const clinicSlots = useMemo(() => generateClinicMorningSlots(clinicProfile), [clinicProfile]);

  const [language, setLanguage] = useState<SupportedLanguage>(clinicProfile.defaultLanguage);
  const [inputMode, setInputMode] = useState<VoiceInputMode>('CONTINUOUS_LIVE');
  const [patientRelayTopic, setPatientRelayTopic] = useState<PatientRelayTopic>('ARRIVAL_CHECKIN');
  const [manualOfflineMode, setManualOfflineMode] = useState(false);
  const { isOnline: networkOnline } = useOfflineCacheStatus();
  const offlineMode = manualOfflineMode || !networkOnline;
  const [noiseLevel, setNoiseLevel] = useState<NoiseLevel>('LOW');
  const [simulatedNoisyClinic, setSimulatedNoisyClinic] = useState(false);

  // Live Gemini 3.8 streaming session state
  const [liveStatus, setLiveStatus] = useState<'idle' | 'connecting' | 'listening' | 'speaking' | 'error'>('idle');
  const [pttHolding, setPttHolding] = useState(false);
  const [waveBars, setWaveBars] = useState<number[]>(
    Array.from({ length: 16 }, (_, idx) => 0.14 + (idx % 4) * 0.05)
  );
  const [liveAssistantReply, setLiveAssistantReply] = useState<string>('');

  // Structured workflow state
  const [utterance, setUtterance] = useState(BUSY_CLINIC_SCENARIOS[0].utterance);
  const [activeWorkflow, setActiveWorkflow] = useState<WorkflowRun | null>(
    snapshot.workflowRuns[0] ?? null
  );
  const [busy, setBusy] = useState(false);
  const [ttsBusy, setTtsBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);

  // Inline correction state (edit without restarting!)
  const [editingField, setEditingField] = useState<
    null | 'patient' | 'slot' | 'tests'
  >(null);
  const [inlinePatientName, setInlinePatientName] = useState('');
  const [inlineDob, setInlineDob] = useState('1994-03-18');
  const [inlinePhone, setInlinePhone] = useState('+91-9845099887');
  const [inlineGender, setInlineGender] = useState<'male' | 'female' | 'other'>('female');
  const [inlineSlot, setInlineSlot] = useState(clinicSlots[2] ?? '10:30 AM');
  const [inlineTestsText, setInlineTestsText] = useState('Complete Blood Count (CBC)');

  // Version-bound confirmation challenge
  const [challengeInput, setChallengeInput] = useState('');

  // Offline drafts & persistent task filter
  const [offlineDrafts, setOfflineDrafts] = useState<OfflineWorkflowDraft[]>(() => loadOfflineDrafts());
  const [taskFilter, setTaskFilter] = useState<'ALL' | 'PENDING' | 'APPROVALS' | 'DRAFTS' | 'COMPLETED'>('ALL');

  // Fast patient search panel
  const [patientQuery, setPatientQuery] = useState('');
  const [patientResults, setPatientResults] = useState<FhirPatient[]>(snapshot.patients);
  const [patientSearchMs, setPatientSearchMs] = useState<number | null>(null);

  // Real measured session latency metrics
  const [measuredLatency, setMeasuredLatency] = useState<{
    firstAudioMs: number | null;
    orchestrationMs: number | null;
    patientSearchMs: number | null;
  }>({
    firstAudioMs: null,
    orchestrationMs: null,
    patientSearchMs: null,
  });

  const {
    user,
    userProfile,
    cloudDrafts,
    cloudWorkflowHistory,
    saveCloudDraft,
    removeCloudDraft,
    recordCloudWorkflow,
    updatePreferences,
  } = useFirebase();

  const [sessionContext, setSessionContext] = useState<ScopedSessionContext | null>(null);
  const [contextResolutionNote, setContextResolutionNote] = useState<string | undefined>(undefined);

  const liveClientRef = useRef<GeminiLiveVoiceClient | null>(null);
  const activeAudioRef = useRef<HTMLAudioElement | null>(null);
  const sessionIdRef = useRef<string>(`sess-vo-${Date.now().toString(36)}`);
  const textInputRef = useRef<HTMLTextAreaElement | null>(null);
  const searchSeqRef = useRef<number>(0);
  const ctxSeqRef = useRef<number>(0);
  const searchTimerRef = useRef<number | null>(null);
  const prevFacilityRef = useRef<string>(snapshot.facility.id);
  const languageOverrideRef = useRef<boolean>(false);

  // Sync language & input mode from Firestore profile on sign-in
  useEffect(() => {
    if (!userProfile) return;
    languageOverrideRef.current = true;
    setLanguage(userProfile.preferredLanguage);
    if (userProfile.inputMode === 'PUSH_TO_TALK') setInputMode('PUSH_TO_TALK');
    else if (userProfile.inputMode === 'MANUAL') setInputMode('MANUAL_TEXT');
    else setInputMode('CONTINUOUS_LIVE');
  }, [userProfile?.uid]);

  // Load clinic+user scoped session context whenever clinic or active staff changes
  useEffect(() => {
    const seq = ++ctxSeqRef.current;
    setContextResolutionNote(undefined);
    fetchSessionContext(snapshot.facility.id, activeStaff.id)
      .then((res) => {
        if (seq === ctxSeqRef.current) {
          setSessionContext(res.sessionContext ?? null);
        }
      })
      .catch(() => {
        if (seq === ctxSeqRef.current) {
          setSessionContext(null);
        }
      });
  }, [snapshot.facility.id, activeStaff.id]);

  useEffect(() => {
    const facilityChanged = prevFacilityRef.current !== snapshot.facility.id;
    prevFacilityRef.current = snapshot.facility.id;

    if (facilityChanged) {
      if (searchTimerRef.current !== null) {
        window.clearTimeout(searchTimerRef.current);
        searchTimerRef.current = null;
      }
      searchSeqRef.current += 1;
      setPatientQuery('');
      setPatientSearchMs(null);
      setEditingField(null);
      setErrorMsg(null);
      setNoticeMsg(null);
      setContextResolutionNote(undefined);
      liveClientRef.current?.disconnect();
      setLiveStatus('idle');
      if (!userProfile && !languageOverrideRef.current) {
        setLanguage(snapshot.clinicProfile.defaultLanguage);
      }
    }

    if (!patientQuery.trim() || facilityChanged) {
      setPatientResults(snapshot.patients);
    }
    setActiveWorkflow((prev) => {
      if (prev && prev.facilityId === snapshot.facility.id) {
        return snapshot.workflowRuns.find((w) => w.id === prev.id) ?? prev;
      }
      return snapshot.workflowRuns[0] ?? null;
    });
  }, [snapshot.facility.id, snapshot.clinicProfile.defaultLanguage, snapshot.patients, snapshot.workflowRuns, userProfile]);

  useEffect(() => {
    setChallengeInput('');
    if (activeWorkflow?.proposal?.proposedChanges) {
      const ch = activeWorkflow.proposal.proposedChanges;
      if (typeof ch.patientName === 'string') setInlinePatientName(ch.patientName);
      if (typeof ch.slotLabel === 'string') setInlineSlot(ch.slotLabel);
      if (Array.isArray(ch.labTests)) setInlineTestsText((ch.labTests as string[]).join(', '));
    } else if (
      activeWorkflow?.status === 'CLARIFICATION' &&
      (!activeWorkflow.candidatePatients || activeWorkflow.candidatePatients.length === 0)
    ) {
      const inferred = activeWorkflow.utterance.match(
        /patient\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)/i
      )?.[1];
      if (inferred) {
        setInlinePatientName(inferred);
      } else if (!inlinePatientName) {
        setInlinePatientName('Asha Kulkarni');
      }
    }
  }, [activeWorkflow?.id, activeWorkflow?.status, activeWorkflow?.proposal?.proposalVersion]);

  useEffect(() => {
    return () => {
      if (searchTimerRef.current !== null) {
        window.clearTimeout(searchTimerRef.current);
      }
      if (activeAudioRef.current) {
        activeAudioRef.current.pause();
        activeAudioRef.current = null;
      }
      liveClientRef.current?.disconnect();
    };
  }, []);

  const effectiveNoiseLevel: NoiseLevel = simulatedNoisyClinic ? 'HIGH' : noiseLevel;

  const detectedOps = useMemo(
    () => (activeWorkflow ? extractDetectedOperationCards(activeWorkflow) : []),
    [activeWorkflow]
  );

  const verificationAdvice = useMemo(
    () =>
      determineHybridVerificationStrategy({
        noiseLevel: effectiveNoiseLevel,
        uncertainPatientName: Boolean(
          activeWorkflow?.status === 'CLARIFICATION' && activeWorkflow.candidatePatients?.length
        ),
        uncertainTestName: Boolean(
          activeWorkflow?.vocabularyGroundings?.some((g) => g.matchedVia !== 'CANONICAL')
        ),
        isHighImpactOperation: Boolean(activeWorkflow?.proposal?.requiresHumanApproval),
      }),
    [effectiveNoiseLevel, activeWorkflow]
  );

  const facilityDrafts = useMemo(() => {
    const merged = new Map<string, OfflineWorkflowDraft>();
    for (const d of cloudDrafts) {
      if (d.facilityId === snapshot.facility.id) merged.set(d.draftId, d);
    }
    for (const d of offlineDrafts) {
      if (d.facilityId === snapshot.facility.id && !merged.has(d.draftId)) {
        merged.set(d.draftId, d);
      }
    }
    return Array.from(merged.values()).sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  }, [cloudDrafts, offlineDrafts, snapshot.facility.id]);

  const facilityCloudHistory = useMemo(
    () => cloudWorkflowHistory.filter((h) => h.facilityId === snapshot.facility.id),
    [cloudWorkflowHistory, snapshot.facility.id]
  );

  const pendingApprovals = useMemo(
    () => snapshot.approvals.filter((a) => a.status === 'PENDING'),
    [snapshot.approvals]
  );

  const activeVoiceModeDescriptor = useMemo(
    () => VOICE_MODE_DESCRIPTORS.find((m) => m.id === inputMode) ?? VOICE_MODE_DESCRIPTORS[0],
    [inputMode]
  );
  const isAccessibilityMode = activeVoiceModeDescriptor.largerControls;

  const patientRelayMessage = useMemo(
    () =>
      buildPatientLanguageRelayMessage({
        language,
        topic: patientRelayTopic,
        patientName: sessionContext?.currentPatientRef?.fullName || inlinePatientName || undefined,
        slotLabel: inlineSlot,
        clinicName: clinicProfile.clinicName,
      }),
    [language, patientRelayTopic, sessionContext?.currentPatientRef?.fullName, inlinePatientName, inlineSlot, clinicProfile.clinicName]
  );

  const facilityBookmarks = snapshot.workflowBookmarks ?? [];
  const prioritizedClinicTasks = snapshot.prioritizedClinicTasks ?? [];

  const memorySummary = useMemo(
    () =>
      buildFourTypeMemorySummary({
        context: sessionContext,
        voiceModeLabel: activeVoiceModeDescriptor.label,
        clinicWorkingHours: `${clinicProfile.workingHoursStart}–${clinicProfile.workingHoursEnd}`,
        slotDurationMinutes: clinicProfile.appointmentDurationMinutes,
        bookmarksCount: facilityBookmarks.length,
      }),
    [
      sessionContext,
      activeVoiceModeDescriptor.label,
      clinicProfile.workingHoursStart,
      clinicProfile.workingHoursEnd,
      clinicProfile.appointmentDurationMinutes,
      facilityBookmarks.length,
    ]
  );

  const handleToggleLiveSession = async () => {
    if (offlineMode) {
      setErrorMsg('Offline draft mode is active. Turn off offline mode to stream live voice.');
      return;
    }

    if (liveStatus === 'listening' || liveStatus === 'speaking' || liveStatus === 'connecting') {
      liveClientRef.current?.disconnect();
      setLiveStatus('idle');
      return;
    }

    setErrorMsg(null);
    setNoticeMsg(null);
    setLiveAssistantReply('');

    const client = new GeminiLiveVoiceClient({
      onStatusChange: (status) => setLiveStatus(status),
      onInputTranscript: (chunk) => {
        setUtterance((prev) => (prev ? `${prev} ${chunk}`.trim() : chunk));
      },
      onOutputTranscript: (chunk) => {
        setLiveAssistantReply((prev) => (prev ? `${prev} ${chunk}`.trim() : chunk));
      },
      onAudioLevel: (bars, detectedNoise) => {
        setWaveBars(bars);
        setNoiseLevel(detectedNoise);
      },
      onFirstAudioLatency: (latencyMs) => {
        setMeasuredLatency((prev) => ({ ...prev, firstAudioMs: latencyMs }));
      },
      onInterrupted: () => {
        setNoticeMsg('Voice interruption detected — assistant audio cleared immediately.');
      },
      onError: (msg) => {
        setErrorMsg(msg);
      },
    });

    liveClientRef.current = client;
    await client.connect({
      facilityId: snapshot.facility.id,
      language,
      actorName: activeStaff.name,
      actorRole: activeStaff.role,
      pushToTalk: inputMode === 'PUSH_TO_TALK',
    });
  };

  const handleSaveOfflineDraft = (customUtterance?: string) => {
    const text = (customUtterance ?? utterance).trim();
    if (!text) {
      setErrorMsg('Enter or speak a workflow instruction before saving a draft.');
      return;
    }
    const shouldCloudSync = Boolean(user && !offlineMode);
    const draft: OfflineWorkflowDraft = {
      draftId: `draft-${Date.now().toString(36)}`,
      facilityId: snapshot.facility.id,
      staffId: activeStaff.id,
      staffName: activeStaff.name,
      language,
      utterance: text,
      patientName: inlinePatientName || undefined,
      patientDob: inlineDob || undefined,
      patientPhone: inlinePhone || undefined,
      appointmentTime: inlineSlot || undefined,
      labTests: inlineTestsText
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
      savedAt: new Date().toISOString(),
      syncStatus: shouldCloudSync ? 'SYNCED' : 'PENDING_SYNC',
    };
    const next = [draft, ...offlineDrafts].slice(0, 12);
    setOfflineDrafts(next);
    saveOfflineDrafts(next);
    if (shouldCloudSync) {
      void saveCloudDraft(draft);
      setNoticeMsg('Saved draft to Firestore cloud sync across desktop, tablet, and mobile.');
    } else {
      setNoticeMsg(
        'Saved locally as Pending Sync draft. No operational or FHIR writes were executed offline.'
      );
    }
  };

  const handleResumeDraft = (draft: OfflineWorkflowDraft) => {
    setLanguage(draft.language);
    setUtterance(draft.utterance);
    if (draft.patientName) setInlinePatientName(draft.patientName);
    if (draft.patientDob) setInlineDob(draft.patientDob);
    if (draft.patientPhone) setInlinePhone(draft.patientPhone);
    if (draft.appointmentTime) setInlineSlot(draft.appointmentTime);
    if (draft.labTests.length > 0) setInlineTestsText(draft.labTests.join(', '));
    setNoticeMsg(`Resumed draft ${draft.draftId} (${draft.syncStatus}). Review or run workflow now.`);
    if (!offlineMode) {
      const remaining = offlineDrafts.filter((d) => d.draftId !== draft.draftId);
      setOfflineDrafts(remaining);
      saveOfflineDrafts(remaining);
      if (user) {
        void removeCloudDraft(draft.draftId);
      }
    }
  };

  const handleOrchestrate = async (
    textToRun?: string,
    langOverride?: SupportedLanguage,
    resolvedFields?: {
      patientName?: string;
      patientDob?: string;
      patientPhone?: string;
      patientGender?: 'male' | 'female' | 'other';
      appointmentTime?: string;
      labTests?: string[];
      action?: 'compound_intake_workflow' | 'register_patient' | 'create_appointment_request';
    }
  ) => {
    const text = (textToRun ?? utterance).trim();
    const lang = langOverride ?? language;
    if (!text) {
      setErrorMsg('Speak or type an operational instruction first.');
      return;
    }

    if (offlineMode) {
      handleSaveOfflineDraft(text);
      return;
    }

    setBusy(true);
    setErrorMsg(null);
    setNoticeMsg(null);
    setEditingField(null);

    const started = performance.now();
    try {
      const result = await orchestrateVoice({
        facilityId: snapshot.facility.id,
        actorId: activeStaff.id,
        sessionId: sessionIdRef.current,
        utterance: text,
        language: lang,
        resolvedFields,
      });
      const elapsed = Math.max(1, Math.round(performance.now() - started));
      setMeasuredLatency((prev) => ({ ...prev, orchestrationMs: elapsed }));
      setActiveWorkflow(result.workflow);
      onStateUpdate(result.state);
      if ('sessionContext' in result) {
        setSessionContext(result.sessionContext ?? null);
      }
      setContextResolutionNote(result.resolutionNote ?? result.workflow.contextResolutionNote);
      if (user) {
        void recordCloudWorkflow(result.workflow);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? `${err.message} Your transcript is preserved — you can retry or save as a local draft.`
          : 'Failed to prepare workflow.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleResetSessionContext = async () => {
    try {
      await clearSessionContextApi(snapshot.facility.id, activeStaff.id);
      setSessionContext(null);
      setContextResolutionNote(undefined);
      setNoticeMsg('Cleared scoped session context for this clinic and user.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to clear session context.');
    }
  };

  const handleBookmarkActivePatient = async () => {
    const activePatient = sessionContext?.currentPatientRef;
    if (!activePatient) {
      setNoticeMsg('Pin or reference a patient first to save a workflow follow-up bookmark.');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await saveWorkflowBookmarkApi({
        facilityId: snapshot.facility.id,
        actorId: activeStaff.id,
        patientId: activePatient.id,
        workflowId: sessionContext?.activeWorkflowId ?? activeWorkflow?.id ?? null,
        note: `Follow-up pinned by ${activeStaff.name}`,
      });
      onStateUpdate(res.state);
      setNoticeMsg(
        `Saved follow-up bookmark for ${activePatient.fullName} (${activePatient.vaaniGridPatientId}).`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save workflow bookmark.');
    } finally {
      setBusy(false);
    }
  };

  const handleResumeBookmark = async (bookmark: WorkflowBookmark) => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await pinPatientToVoiceSessionApi(bookmark.patientId, {
        facilityId: snapshot.facility.id,
        actorId: activeStaff.id,
      });
      setSessionContext(res.sessionContext);
      onStateUpdate(res.state);
      const followUpCmd = `Check pending appointments or lab samples for ${bookmark.patientName}`;
      setUtterance(followUpCmd);
      setNoticeMsg(
        `Resumed bookmarked patient ${bookmark.patientName} (${bookmark.vaaniGridPatientId}) into active session context.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to resume bookmark.');
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveBookmark = async (bookmarkId: string) => {
    try {
      const res = await removeWorkflowBookmarkApi(
        bookmarkId,
        snapshot.facility.id,
        activeStaff.id
      );
      onStateUpdate(res.state);
      setNoticeMsg('Removed saved workflow bookmark.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to remove bookmark.');
    }
  };

  const handleReconcileActive = async () => {
    if (!activeWorkflow) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await reconcileWorkflowApi(activeWorkflow.id, {
        actorId: activeStaff.id,
        facilityId: snapshot.facility.id,
      });
      setActiveWorkflow(res.workflow);
      onStateUpdate(res.state);
      setNoticeMsg(
        'Reconciled timed-out workflow safely against system of record with 0 duplicate records.'
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Reconciliation failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleSelectCandidatePatient = async (candidate: FhirPatient) => {
    if (!activeWorkflow) return;
    const lower = activeWorkflow.utterance.toLowerCase();
    const labTests: string[] = [];
    if (lower.includes('cbc')) labTests.push('Complete Blood Count (CBC)');
    if (lower.includes('sugar') || lower.includes('glucose')) labTests.push('Fasting Blood Sugar');
    const timeMatch = activeWorkflow.utterance.match(/\b(\d{1,2}(?::\d{2})?\s*(?:am|pm|baje))\b/i);
    const apptTime = timeMatch ? timeMatch[1].replace(/baje/i, 'AM').trim() : inlineSlot;

    await handleOrchestrate(
      `${activeWorkflow.utterance} [Verified: ${candidate.fullName}, DOB ${candidate.dob}]`,
      activeWorkflow.language,
      {
        action: 'compound_intake_workflow',
        patientName: candidate.fullName,
        patientDob: candidate.dob,
        patientPhone: candidate.phone,
        patientGender: candidate.gender,
        appointmentTime: apptTime,
        labTests,
      }
    );
    setNoticeMsg(
      `Matched existing patient ${candidate.fullName} (${candidate.fhirResourceId}) — duplicate registration prevented.`
    );
  };

  const handleInlineClarifySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWorkflow) return;
    const lower = activeWorkflow.utterance.toLowerCase();
    const tests = inlineTestsText
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
    const inferredName =
      inlinePatientName.trim() ||
      (activeWorkflow.utterance.match(/patient\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)/i)?.[1] ??
        'Asha Kulkarni');

    await handleOrchestrate(
      `${activeWorkflow.utterance} [Clarified: ${inferredName}, DOB ${inlineDob}, Slot ${inlineSlot}]`,
      activeWorkflow.language,
      {
        action: 'compound_intake_workflow',
        patientName: inferredName,
        patientDob: inlineDob,
        patientPhone: inlinePhone,
        patientGender: inlineGender,
        appointmentTime: inlineSlot,
        labTests:
          tests.length > 0
            ? tests
            : lower.includes('cbc')
              ? ['Complete Blood Count (CBC)']
              : [],
      }
    );
    setNoticeMsg(
      `Captured missing details without restarting: ${inferredName}, DOB ${inlineDob}, Slot ${inlineSlot}.`
    );
  };

  const handleApplyInlineProposalEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWorkflow?.proposal) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const updates: Record<string, unknown> = {};
      if (editingField === 'slot') updates.slotLabel = inlineSlot;
      if (editingField === 'patient' && inlinePatientName.trim()) {
        updates.patientName = inlinePatientName.trim();
      }
      if (editingField === 'tests') {
        updates.labTests = inlineTestsText
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean);
      }

      const res = await interruptWorkflow(activeWorkflow.id, {
        actorId: activeStaff.id,
        facilityId: snapshot.facility.id,
        correctionUtterance: `Inline correction (${editingField}): ${JSON.stringify(updates)}`,
        updates,
      });
      setActiveWorkflow(res.workflow);
      onStateUpdate(res.state);
      setEditingField(null);
      setNoticeMsg(
        `Inline correction applied (Proposal v${res.workflow.proposal?.proposalVersion}). Idempotency key rotated and confirmation reset.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Inline edit failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmProposal = async (replaySameKey = false) => {
    if (!activeWorkflow?.proposal) return;
    if (offlineMode) {
      handleSaveOfflineDraft();
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const challenge = activeWorkflow.proposal.confirmationChallenge;
      const code = replaySameKey
        ? challenge?.challengeCode ?? challengeInput.trim()
        : challengeInput.trim() || challenge?.challengeCode;

      const res = await confirmWorkflow(activeWorkflow.id, {
        actorId: activeStaff.id,
        facilityId: snapshot.facility.id,
        idempotencyKey: activeWorkflow.proposal.idempotencyKey,
        challengeCode: code,
        proposalVersion: activeWorkflow.proposal.proposalVersion,
        requireChallengeCode: !replaySameKey && Boolean(challengeInput.trim()),
      });
      setActiveWorkflow(res.workflow);
      onStateUpdate(res.state);
      if ('sessionContext' in res) {
        setSessionContext(res.sessionContext ?? null);
      }
      if (user) {
        void recordCloudWorkflow(res.workflow);
      }

      if (res.deduplicated || replaySameKey) {
        setNoticeMsg(
          `Idempotent replay guarded (${activeWorkflow.proposal.idempotencyKey}): returned existing committed result with 0 duplicate records.`
        );
      } else if (res.workflow.status === 'RECONCILIATION_REQUIRED') {
        setNoticeMsg(
          'Downstream timeout occurred — workflow moved to RECONCILIATION_REQUIRED without assuming completion.'
        );
      } else if (res.workflow.status === 'AWAITING_APPROVAL') {
        setNoticeMsg(
          'Registration & appointment completed. Lab ServiceRequest is staged and awaiting authenticated Clinician approval.'
        );
      } else {
        setNoticeMsg('Workflow committed via FHIR adapters and verified in audit history.');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Confirmation failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleCancelActive = async () => {
    if (!activeWorkflow) {
      setUtterance('');
      setNoticeMsg('Cleared current transcript.');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await cancelWorkflow(activeWorkflow.id, {
        actorId: activeStaff.id,
        facilityId: snapshot.facility.id,
      });
      setActiveWorkflow(res.workflow);
      onStateUpdate(res.state);
      if (user) {
        void recordCloudWorkflow(res.workflow);
      }
      setNoticeMsg('Workflow cancelled safely before committing changes.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Cancel failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleSpeakReadback = async (text: string) => {
    if (!text.trim()) return;
    if (activeAudioRef.current) {
      activeAudioRef.current.pause();
      activeAudioRef.current = null;
    }
    setTtsBusy(true);
    setErrorMsg(null);
    try {
      const { audioBase64 } = await requestTtsAudio({ text, language });
      const audio = new Audio(`data:audio/wav;base64,${audioBase64}`);
      audio.playbackRate = activeVoiceModeDescriptor.speechRate;
      activeAudioRef.current = audio;
      audio.onended = () => {
        if (activeAudioRef.current === audio) activeAudioRef.current = null;
      };
      await audio.play();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Spoken read-back failed.');
    } finally {
      setTtsBusy(false);
    }
  };

  const handlePatientSearch = (q: string) => {
    setPatientQuery(q);
    if (searchTimerRef.current !== null) {
      window.clearTimeout(searchTimerRef.current);
      searchTimerRef.current = null;
    }

    const requestSeq = ++searchSeqRef.current;
    const trimmed = q.trim();
    if (!trimmed) {
      setPatientResults(snapshot.patients);
      setPatientSearchMs(null);
      return;
    }

    searchTimerRef.current = window.setTimeout(async () => {
      try {
        const res = await searchPatientsFast(snapshot.facility.id, trimmed);
        if (requestSeq !== searchSeqRef.current) return; // Discard stale out-of-order response
        setPatientResults(res.candidates);
        setPatientSearchMs(res.latencyMs);
        setMeasuredLatency((prev) => ({ ...prev, patientSearchMs: res.latencyMs }));
      } catch {
        // keep existing list on transient error
      }
    }, 120);
  };

  // Keep latest handleOrchestrate in a ref so roleQuickActions never fires with stale facility/staff closure
  const orchestrateRef = useRef(handleOrchestrate);
  orchestrateRef.current = handleOrchestrate;

  // Execute commands launched directly from the Voice Command Reference onboarding modal
  const lastConsumedNonceRef = useRef<number>(0);
  useEffect(() => {
    if (!queuedVoiceCommand) return;
    if (lastConsumedNonceRef.current === queuedVoiceCommand.nonce) return;
    lastConsumedNonceRef.current = queuedVoiceCommand.nonce;
    setLanguage(queuedVoiceCommand.language);
    setUtterance(queuedVoiceCommand.utterance);
    onConsumedQueuedCommand?.();
    void orchestrateRef.current(queuedVoiceCommand.utterance, queuedVoiceCommand.language);
  }, [queuedVoiceCommand, activeStaff.id, onConsumedQueuedCommand]);

  // Role-adaptive quick actions (Section 6: Dynamic home screen by role)
  const roleQuickActions = useMemo(() => {
    switch (activeStaff.role) {
      case 'DOCTOR':
        return [
          {
            label: `Pending lab approvals (${pendingApprovals.length})`,
            icon: ClipboardCheck,
            onClick: () => onNavigateTab('approvals'),
          },
          {
            label: 'Authorize CBC + FBS order',
            icon: FlaskConical,
            onClick: () => {
              setUtterance('Prepare and authorize CBC lab order for Deepa Murthy');
              void orchestrateRef.current(
                'Prepare and authorize CBC lab order for Deepa Murthy',
                'english'
              );
            },
          },
          {
            label: 'Clinic pending tasks',
            icon: Activity,
            onClick: () => {
              const cmd = 'What tasks are pending in clinic right now prioritized by urgency?';
              setUtterance(cmd);
              void orchestrateRef.current(cmd, 'english');
            },
          },
        ];
      case 'LAB_TECHNICIAN':
        return [
          {
            label: `Sample queue (${snapshot.specimenTasks.length})`,
            icon: FlaskConical,
            onClick: () => onNavigateTab('lab'),
          },
          {
            label: 'Samples not yet in lab',
            icon: Search,
            onClick: () => {
              const cmd = 'Show all samples collected today that are not yet in lab.';
              setUtterance(cmd);
              void orchestrateRef.current(cmd, 'english');
            },
          },
          {
            label: 'Mark sample in processing',
            icon: CheckCircle2,
            onClick: () => {
              const firstBarcode = snapshot.specimenTasks[0]?.barcode ?? 'SMP-BLR-5201';
              const cmd = `Update specimen ${firstBarcode} status to IN_LAB_PROCESSING`;
              setUtterance(cmd);
              void orchestrateRef.current(cmd, 'english');
            },
          },
        ];
      case 'HOSPITAL_ADMIN':
        return [
          {
            label: 'Agent Health & 26 Evals',
            icon: Activity,
            onClick: () => onNavigateTab('agents'),
          },
          {
            label: 'Clinic settings & economics',
            icon: Edit3,
            onClick: () => onNavigateTab('config'),
          },
          {
            label: 'Permissions & FHIR audit',
            icon: ShieldAlert,
            onClick: () => onNavigateTab('approvals'),
          },
        ];
      default:
        // RECEPTIONIST / NURSE
        return [
          {
            label: 'Scan Patient ID',
            icon: ScanLine,
            onClick: () => onNavigateTab('identity'),
          },
          {
            label: 'Register patient',
            icon: UserPlus,
            onClick: () => {
              const cmd = BUSY_CLINIC_SCENARIOS[0].utterance;
              setLanguage('hinglish');
              setUtterance(cmd);
              void orchestrateRef.current(cmd, 'hinglish');
            },
          },
          {
            label: 'Tomorrow slots',
            icon: CalendarPlus,
            onClick: () => {
              const cmd = 'Check all appointments tomorrow and show available slots.';
              setLanguage('english');
              setUtterance(cmd);
              void orchestrateRef.current(cmd, 'english');
            },
          },
          {
            label: 'Pending clinic tasks',
            icon: Activity,
            onClick: () => {
              const cmd = 'What tasks are pending in clinic right now prioritized by urgency?';
              setLanguage('english');
              setUtterance(cmd);
              void orchestrateRef.current(cmd, 'english');
            },
          },
          {
            label: 'Pending lab samples',
            icon: FlaskConical,
            onClick: () => {
              const cmd = 'Show all samples collected today that are not yet in lab.';
              setLanguage('english');
              setUtterance(cmd);
              void orchestrateRef.current(cmd, 'english');
            },
          },
        ];
    }
  }, [activeStaff.role, pendingApprovals.length, snapshot.specimenTasks, clinicSlots, onNavigateTab]);

  const filteredWorkflows = useMemo(() => {
    return snapshot.workflowRuns.filter((wf) => {
      if (taskFilter === 'PENDING') {
        return wf.status === 'CLARIFICATION' || wf.status === 'PROPOSED' || wf.status === 'RECEIVED';
      }
      if (taskFilter === 'APPROVALS') return wf.status === 'AWAITING_APPROVAL';
      if (taskFilter === 'COMPLETED') return wf.status === 'COMPLETED';
      if (taskFilter === 'DRAFTS') return false;
      return true;
    });
  }, [snapshot.workflowRuns, taskFilter]);

  return (
    <div className="space-y-6">
      {/* Role-Adaptive Clinic Home Bar (Dynamic Home by Role) */}
      <section className="vg-panel p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              {clinicProfile.clinicName}
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              {activeStaff.name} ({activeStaff.role.replace('_', ' ')}) · Hours{' '}
              <span className="font-mono tabular-nums">
                {clinicProfile.workingHoursStart}–{clinicProfile.workingHoursEnd}
              </span>{' '}
              · {clinicProfile.appointmentDurationMinutes}-min slots ·{' '}
              {clinicProfile.languages.map((l) => ALL_LANGUAGE_LABELS[l]).join(', ')}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {facilityDrafts.length > 0 && (
              <button
                type="button"
                onClick={() => handleResumeDraft(facilityDrafts[0])}
                className="min-h-[40px] px-3.5 py-2 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded-lg hover:bg-teal-100 transition-colors whitespace-nowrap"
              >
                Resume pending draft ({facilityDrafts.length})
              </button>
            )}
            <button
              type="button"
              onClick={() => setManualOfflineMode((v) => !v)}
              disabled={!networkOnline}
              aria-pressed={offlineMode}
              title={
                !networkOnline
                  ? 'Browser is currently offline — saving drafts locally until connection returns'
                  : 'Toggle simulated offline draft mode'
              }
              className={`min-h-[40px] inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap disabled:cursor-not-allowed ${
                offlineMode
                  ? 'bg-amber-50 border-amber-300 text-amber-900'
                  : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
              }`}
            >
              {offlineMode ? <WifiOff className="w-3.5 h-3.5" /> : <Wifi className="w-3.5 h-3.5 text-teal-700" />}
              {offlineMode ? 'Offline Draft Mode' : 'Online Sync'}
            </button>
          </div>
        </div>

        {/* One-tap Role Quick Actions (Tablet-sized >= 44px touch targets) */}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {roleQuickActions.map((act) => {
            const Icon = act.icon;
            return (
              <button
                key={act.label}
                type="button"
                onClick={act.onClick}
                className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-800 bg-slate-50 border border-slate-200 rounded-lg hover:border-teal-600 hover:bg-white transition-colors whitespace-nowrap"
              >
                <Icon className="w-4 h-4 text-teal-700 shrink-0" />
                <span>{act.label}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Proactive Clinic Intelligence Queue + Daily Voice Brief + Saved Bookmarks */}
      <ProactiveClinicAssistantBar
        facilityName={clinicProfile.clinicName}
        language={language}
        patientCount={snapshot.patients.length}
        activeAppointmentsCount={snapshot.appointments.length}
        pendingApprovalsCount={pendingApprovals.length}
        openSpecimensCount={snapshot.specimenTasks.filter((s) => s.status !== 'RESULT_READY').length}
        tasks={prioritizedClinicTasks}
        bookmarks={facilityBookmarks}
        onRunSuggestedCommand={(cmd) => {
          setUtterance(cmd);
          void handleOrchestrate(cmd, language);
        }}
        onResumeBookmark={(bm) => void handleResumeBookmark(bm)}
        onRemoveBookmark={(id) => void handleRemoveBookmark(id)}
        onSpeakDailySummary={(summary) => void handleSpeakReadback(summary)}
      />

      {/* Main 2-Column Live VoiceOps Workspace */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left/Primary Column: Dynamic Live Voice Workspace */}
        <section className="xl:col-span-7 vg-panel p-4 sm:p-6 space-y-5">
          {/* Live Voice Header + Language & Noise Controls */}
          <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-200">
            <div className="space-y-1">
              <div className="flex items-center gap-2.5">
                {liveStatus === 'listening' || liveStatus === 'speaking' ? (
                  <span className="inline-block w-2.5 h-2.5 rounded-full bg-teal-600" aria-hidden="true" />
                ) : null}
                <h3 className="text-lg font-semibold text-slate-900 font-display">
                  {offlineMode
                    ? 'Offline Draft Mode'
                    : liveStatus === 'listening'
                      ? 'Listening…'
                      : liveStatus === 'speaking'
                        ? 'Assistant speaking…'
                        : liveStatus === 'connecting'
                          ? 'Connecting Gemini 3.8 Live…'
                          : 'Live Voice Workspace'}
                </h3>
              </div>
              <p className="text-xs text-slate-600">
                Language: <span className="font-medium text-slate-900">{ALL_LANGUAGE_LABELS[language]}</span>
                <span className="mx-1.5" aria-hidden="true">·</span>
                Noise level:{' '}
                <span
                  className={`font-medium ${
                    effectiveNoiseLevel === 'HIGH'
                      ? 'text-amber-700'
                      : effectiveNoiseLevel === 'MODERATE'
                        ? 'text-slate-800'
                        : 'text-emerald-700'
                  }`}
                >
                  {effectiveNoiseLevel === 'HIGH'
                    ? 'High'
                    : effectiveNoiseLevel === 'MODERATE'
                      ? 'Moderate'
                      : 'Low'}
                </span>
                <span className="mx-1.5" aria-hidden="true">·</span>
                <span>{verificationAdvice.strategy}</span>
              </p>
            </div>

            {/* Noise-aware & Input Mode Controls */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const next = !simulatedNoisyClinic;
                  setSimulatedNoisyClinic(next);
                  if (next) setInputMode('PUSH_TO_TALK');
                }}
                aria-pressed={simulatedNoisyClinic}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                  simulatedNoisyClinic
                    ? 'border-amber-300 bg-amber-50 text-amber-900'
                    : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                {simulatedNoisyClinic ? 'Noisy Clinic: ON' : 'Test High Noise'}
              </button>
            </div>
          </div>

          {/* Language Override & 5+1 Voice Interaction Modes */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div
                className="grid grid-cols-2 sm:grid-cols-4 gap-1 p-1 bg-slate-100 rounded-lg w-full sm:w-auto sm:min-w-[320px] hc:bg-white hc:border hc:border-slate-900"
                role="group"
                aria-label="Language override"
              >
                {(['hinglish', 'hindi', 'kannada', 'english'] as SupportedLanguage[]).map((lang) => (
                  <button
                    key={lang}
                    type="button"
                    aria-pressed={language === lang}
                    onClick={() => {
                      languageOverrideRef.current = true;
                      setLanguage(lang);
                      if (user) void updatePreferences({ preferredLanguage: lang });
                    }}
                    className={`min-h-[38px] py-2 px-2.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      language === lang
                        ? 'bg-white text-slate-900 shadow-sm hc:bg-black hc:text-white'
                        : 'text-slate-600 hover:text-slate-900 hc:text-black'
                    }`}
                  >
                    {ALL_LANGUAGE_LABELS[lang]}
                  </button>
                ))}
              </div>
              <span className="text-[11px] text-slate-500 hc:text-black">
                {activeVoiceModeDescriptor.label} · {activeVoiceModeDescriptor.speechRate}x speech
              </span>
            </div>

            <div
              className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-1 p-1 bg-slate-100 rounded-lg hc:bg-white hc:border hc:border-slate-900"
              role="group"
              aria-label="Voice interaction mode"
            >
              {VOICE_MODE_DESCRIPTORS.map((mode) => {
                const cloudId: CloudInputMode =
                  mode.id === 'PUSH_TO_TALK'
                    ? 'PUSH_TO_TALK'
                    : mode.id === 'MANUAL_TEXT'
                      ? 'MANUAL'
                      : 'CONTINUOUS';
                return (
                  <button
                    key={mode.id}
                    type="button"
                    aria-pressed={inputMode === mode.id}
                    title={mode.description}
                    onClick={() => {
                      setInputMode(mode.id);
                      if (user) void updatePreferences({ inputMode: cloudId });
                      if (mode.id === 'MANUAL_TEXT') textInputRef.current?.focus();
                    }}
                    className={`min-h-[40px] py-2 px-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      inputMode === mode.id
                        ? 'bg-white text-slate-900 shadow-sm hc:bg-black hc:text-white'
                        : 'text-slate-600 hover:text-slate-900 hc:text-black'
                    }`}
                  >
                    <span className="hidden sm:inline">{mode.shortLabel}</span>
                    <span className="sm:hidden">{mode.shortLabel}</span>
                  </button>
                );
              })}
            </div>

            <p className="text-xs text-slate-600 hc:text-black flex items-center gap-1.5">
              {inputMode === 'HEADSET' ? (
                <Headphones className="w-3.5 h-3.5 text-teal-700 shrink-0 hc:text-black" />
              ) : inputMode === 'PATIENT_LANGUAGE' ? (
                <Languages className="w-3.5 h-3.5 text-teal-700 shrink-0 hc:text-black" />
              ) : null}
              <span>{activeVoiceModeDescriptor.description}</span>
            </p>
          </div>

          {/* Accessibility Live Captions & High-Legibility Strip */}
          {isAccessibilityMode && (
            <div
              role="region"
              aria-label="Accessibility live captions"
              className="rounded-xl border-2 border-teal-700 bg-teal-50/60 p-4 space-y-1.5 hc:bg-white hc:border-slate-900"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-teal-900 hc:text-black">
                <span>Accessibility Mode Active · Large Controls · Slower Read-Back (0.82x)</span>
                <span>Live Captions On</span>
              </div>
              <p className="text-base font-medium text-slate-900 leading-relaxed hc:text-black">
                {activeWorkflow?.clarificationQuestion ||
                  activeWorkflow?.spokenReply ||
                  liveAssistantReply ||
                  'Ready for spoken or typed clinic instruction. Prompts and confirmations are displayed in large live captions.'}
              </p>
            </div>
          )}

          {/* Staff-Supervised Patient Language Relay Card */}
          {inputMode === 'PATIENT_LANGUAGE' && (
            <div
              role="region"
              aria-label="Patient language relay"
              className="rounded-xl border border-teal-200 bg-teal-50/40 p-4 space-y-3 hc:bg-white hc:border-2 hc:border-slate-900"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Languages className="w-4 h-4 text-teal-700 shrink-0 hc:text-black" />
                  <h4 className="text-xs font-semibold text-slate-900 hc:text-black">
                    Patient Language Relay · {ALL_LANGUAGE_LABELS[language]}
                  </h4>
                </div>
                <span className="text-[11px] font-mono text-slate-600 hc:text-black">
                  {patientRelayMessage.approvedTemplateCode}
                </span>
              </div>

              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Patient guidance topic">
                {(
                  [
                    { id: 'ARRIVAL_CHECKIN', label: 'Arrival Check-In' },
                    { id: 'LAB_FASTING_PREP', label: 'Lab Fasting Prep' },
                    { id: 'APPOINTMENT_QUEUE', label: 'Waiting Queue' },
                    { id: 'RESCHEDULE_CONFIRMATION', label: 'Reschedule Notice' },
                  ] as Array<{ id: PatientRelayTopic; label: string }>
                ).map((topic) => (
                  <button
                    key={topic.id}
                    type="button"
                    aria-pressed={patientRelayTopic === topic.id}
                    onClick={() => setPatientRelayTopic(topic.id)}
                    className={`min-h-[34px] px-2.5 py-1 text-xs font-medium rounded-md border whitespace-nowrap transition-colors ${
                      patientRelayTopic === topic.id
                        ? 'bg-teal-700 text-white border-teal-700 hc:bg-black hc:border-black'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50 hc:border-slate-900 hc:text-black'
                    }`}
                  >
                    {topic.label}
                  </button>
                ))}
              </div>

              <div className="rounded-lg bg-white border border-slate-200 p-3 space-y-1.5 hc:border-slate-900">
                <p className="text-sm font-medium text-slate-900 leading-relaxed hc:text-black">
                  &ldquo;{patientRelayMessage.spokenInstruction}&rdquo;
                </p>
                {language !== 'english' && (
                  <p className="text-xs text-slate-600 hc:text-black">
                    <span className="font-semibold">Staff back-translation: </span>
                    {patientRelayMessage.englishBackTranslation}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-slate-600 hc:text-black">
                  {patientRelayMessage.staffOversightNotice}
                </span>
                <button
                  type="button"
                  disabled={ttsBusy}
                  onClick={() => void handleSpeakReadback(patientRelayMessage.spokenInstruction)}
                  className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap hc:bg-black"
                >
                  <Volume2 className="w-3.5 h-3.5" />
                  <span>{ttsBusy ? 'Relaying…' : 'Speak Approved Guidance'}</span>
                </button>
              </div>
            </div>
          )}

          {/* Live Audio Waveform + Primary Voice Trigger */}
          <div className="flex flex-wrap items-center justify-between gap-4 py-3.5 px-4 rounded-lg bg-slate-50 border border-slate-200">
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={handleToggleLiveSession}
                disabled={offlineMode}
                className={`min-h-[48px] inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-lg transition-colors whitespace-nowrap disabled:opacity-50 ${
                  liveStatus === 'listening' || liveStatus === 'speaking'
                    ? 'bg-red-600 text-white hover:bg-red-700'
                    : 'bg-teal-700 text-white hover:bg-teal-800'
                }`}
              >
                {liveStatus === 'listening' || liveStatus === 'speaking' ? (
                  <>
                    <MicOff className="w-4 h-4" />
                    <span>Stop Live Voice</span>
                  </>
                ) : (
                  <>
                    <Mic className="w-4 h-4" />
                    <span>Start Gemini 3.8 Live</span>
                  </>
                )}
              </button>

              {inputMode === 'PUSH_TO_TALK' && (liveStatus === 'listening' || liveStatus === 'speaking') && (
                <button
                  type="button"
                  onPointerDown={(e) => {
                    e.preventDefault();
                    setPttHolding(true);
                    liveClientRef.current?.setMuted(false);
                  }}
                  onPointerUp={() => {
                    setPttHolding(false);
                    liveClientRef.current?.setMuted(true);
                  }}
                  onPointerLeave={() => {
                    if (pttHolding) {
                      setPttHolding(false);
                      liveClientRef.current?.setMuted(true);
                    }
                  }}
                  onPointerCancel={() => {
                    setPttHolding(false);
                    liveClientRef.current?.setMuted(true);
                  }}
                  className={`min-h-[48px] px-4 py-2 text-xs font-semibold rounded-lg border whitespace-nowrap touch-none select-none ${
                    pttHolding
                      ? 'bg-teal-700 text-white border-teal-700'
                      : 'bg-white text-slate-800 border-slate-300'
                  }`}
                >
                  {pttHolding ? 'Transmitting…' : 'Hold to Speak'}
                </button>
              )}
            </div>

            {/* Memoized Live Audio Visualisation Bars */}
            <AudioWaveformBar
              bars={waveBars}
              active={liveStatus === 'listening' || liveStatus === 'speaking'}
            />
          </div>

          {effectiveNoiseLevel === 'HIGH' && (
            <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
              <span>
                High background clinic noise detected — switched recommendation to Push-to-Talk or Type Instead for critical patient fields.
              </span>
              <button
                type="button"
                onClick={() => {
                  setInputMode('MANUAL_TEXT');
                  textInputRef.current?.focus();
                }}
                className="font-semibold underline whitespace-nowrap"
              >
                Type instead
              </button>
            </div>
          )}

          {/* Transcript Input + Quick Commands */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-xs">
              <label htmlFor="live-transcript-input" className="font-semibold text-slate-700 whitespace-nowrap">
                Live transcript
              </label>
              <div className="flex items-center gap-2 text-slate-500">
                <span className="hidden sm:inline">Ctrl/Cmd + Enter to run</span>
                {utterance.trim() && (
                  <button
                    type="button"
                    onClick={() => setUtterance('')}
                    className="inline-flex items-center gap-1 text-slate-500 hover:text-slate-800"
                  >
                    <X className="w-3 h-3" />
                    Clear
                  </button>
                )}
              </div>
            </div>
            <textarea
              ref={textInputRef}
              id="live-transcript-input"
              rows={2}
              value={utterance}
              onChange={(e) => setUtterance(e.target.value)}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                  e.preventDefault();
                  void handleOrchestrate();
                }
              }}
              placeholder="Speak naturally in Hindi, Hinglish, Kannada, or English..."
              className={`w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20 ${
                isAccessibilityMode ? 'text-base leading-relaxed' : 'text-sm'
              }`}
            />

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleOrchestrate()}
                  disabled={busy}
                  className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-50 transition-colors whitespace-nowrap"
                >
                  <Send className="w-4 h-4" />
                  <span>{busy ? 'Preparing workflow...' : offlineMode ? 'Save Offline Draft' : 'Prepare Workflow'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleSaveOfflineDraft()}
                  className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Save Draft</span>
                </button>
              </div>

              {/* Quick Commands */}
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                {activeWorkflow?.proposal && activeWorkflow.status === 'PROPOSED' && (
                  <button
                    type="button"
                    onClick={() => void handleConfirmProposal(false)}
                    disabled={busy}
                    className="px-2.5 py-1.5 font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded-md hover:bg-teal-100 whitespace-nowrap"
                  >
                    Confirm
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setEditingField('patient')}
                  disabled={!activeWorkflow}
                  className="px-2.5 py-1.5 font-medium text-slate-700 bg-slate-100 rounded-md hover:bg-slate-200 disabled:opacity-40 whitespace-nowrap"
                >
                  Edit patient
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void handleSpeakReadback(
                      activeWorkflow?.spokenReply || liveAssistantReply || utterance
                    )
                  }
                  disabled={ttsBusy}
                  className="px-2.5 py-1.5 font-medium text-slate-700 bg-slate-100 rounded-md hover:bg-slate-200 whitespace-nowrap"
                >
                  Repeat
                </button>
                <button
                  type="button"
                  onClick={() => void handleCancelActive()}
                  disabled={busy}
                  className="px-2.5 py-1.5 font-medium text-red-700 bg-red-50 rounded-md hover:bg-red-100 whitespace-nowrap"
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>

          {errorMsg && (
            <div role="alert" className="flex items-start gap-2.5 p-3.5 rounded-lg border border-red-200 bg-red-50 text-xs text-red-800">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
              <span>{errorMsg}</span>
            </div>
          )}

          {noticeMsg && (
            <div role="status" className="flex items-start justify-between gap-3 p-3.5 rounded-lg border border-teal-200 bg-teal-50/70 text-xs text-teal-900">
              <div className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-teal-700" />
                <span>{noticeMsg}</span>
              </div>
              {activeWorkflow?.status === 'AWAITING_APPROVAL' && (
                <button
                  type="button"
                  onClick={() => onNavigateTab('approvals')}
                  className="font-semibold text-teal-800 underline whitespace-nowrap shrink-0"
                >
                  Open Approvals
                </button>
              )}
            </div>
          )}

          {liveAssistantReply && (
            <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-800">
              <span className="font-semibold text-teal-800">Gemini 3.8 Live response: </span>
              <span>{liveAssistantReply}</span>
            </div>
          )}

          {/* Speak · Show · Confirm · Done Multimodal Capture Tray (Voice + Camera + Documents + Lab Barcodes) */}
          <MultimodalCaptureTray
            facilityId={snapshot.facility.id}
            actorId={activeStaff.id}
            language={language}
            currentUtterance={utterance}
            accessibilityMode={isAccessibilityMode}
            onStateChange={(nextState, nextCtx) => {
              onStateUpdate(nextState);
              if (nextCtx !== undefined) {
                setSessionContext(nextCtx);
              }
            }}
            onSpeakSummary={(summaryText) => void handleSpeakReadback(summaryText)}
          />

          {/* Clinic + User Scoped Session Context & 4-Type Operational Memory */}
          <SessionContextBanner
            context={sessionContext}
            contextResolutionNote={contextResolutionNote}
            memorySummary={memorySummary}
            busy={busy}
            onQuickFollowUp={(followUp) => {
              setUtterance(followUp);
              void handleOrchestrate(followUp, language);
            }}
            onBookmarkPatient={() => void handleBookmarkActivePatient()}
            onResetContext={() => void handleResetSessionContext()}
          />

          {/* Detected Multi-Operation Workflow Breakdown (Structured State Owned by Workflow Engine) */}
          {activeWorkflow && (
            <div className="pt-4 border-t border-slate-200 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-sm font-semibold text-slate-900">Workflow detected</h4>
                  <p className="text-xs text-slate-500 font-mono">
                    {activeWorkflow.id} · {activeWorkflow.status} · v{activeWorkflow.stateVersion}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleSpeakReadback(activeWorkflow.spokenReply)}
                  disabled={ttsBusy}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
                >
                  <Volume2 className="w-3.5 h-3.5 text-teal-700" />
                  <span>{ttsBusy ? 'Speaking…' : 'Play Read-Back'}</span>
                </button>
              </div>

              {activeWorkflow.verbalApprovalWarning && (
                <div className="flex items-start gap-2.5 p-3.5 rounded-lg border border-amber-300 bg-amber-50 text-xs text-amber-950">
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
                  <div>
                    <span className="font-semibold">Clinician approval gate enforced: </span>
                    <span>{activeWorkflow.verbalApprovalWarning}</span>
                  </div>
                </div>
              )}

              {/* Clean Hairline-Separated Multi-Op Rows (Zero nested card boxes) */}
              <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg bg-white">
                {detectedOps.map((op) => (
                  <div
                    key={op.id}
                    className="p-3.5 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-sm font-medium text-slate-900">
                        <span>{op.title}</span>
                        <span aria-hidden="true" className="text-slate-300">·</span>
                        <span
                          className={`text-xs font-semibold ${
                            op.tone === 'completed'
                              ? 'text-emerald-700'
                              : op.tone === 'approval' || op.tone === 'needs_info'
                                ? 'text-amber-700'
                                : op.tone === 'blocked'
                                  ? 'text-red-700'
                                  : 'text-teal-700'
                          }`}
                        >
                          {op.statusLabel}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 mt-0.5">{op.summary}</p>
                    </div>

                    {activeWorkflow.status === 'PROPOSED' && op.id !== 'sample_task' && (
                      <button
                        type="button"
                        onClick={() =>
                          setEditingField(
                            op.id === 'patient_registration'
                              ? 'patient'
                              : op.id === 'appointment'
                                ? 'slot'
                                : 'tests'
                          )
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap"
                      >
                        <Edit3 className="w-3 h-3" />
                        <span>Edit</span>
                      </button>
                    )}
                  </div>
                ))}
              </div>

              {/* Assistant Asks (Progressive Clarification without Restarting) */}
              <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-3">
                <p className="text-xs font-semibold text-slate-700">Assistant asks</p>
                <p className="text-sm text-slate-900 font-medium leading-relaxed">
                  &ldquo;{activeWorkflow.clarificationQuestion || activeWorkflow.spokenReply}&rdquo;
                </p>

                {/* Case A: Ambiguous Patient Identity Candidates */}
                {activeWorkflow.status === 'CLARIFICATION' &&
                  activeWorkflow.candidatePatients &&
                  activeWorkflow.candidatePatients.length > 0 && (
                    <div className="pt-2 space-y-2">
                      <p className="text-xs text-slate-600">
                        Tap the verified patient record in {snapshot.facility.name} (never auto-merged):
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {activeWorkflow.candidatePatients.map((cand) => {
                          const detail = activeWorkflow.candidateDetails?.find(
                            (d) => d.patient.id === cand.id
                          );
                          return (
                            <button
                              key={cand.id}
                              type="button"
                              onClick={() => void handleSelectCandidatePatient(cand)}
                              disabled={busy}
                              className="text-left p-3 bg-white border border-slate-300 rounded-lg hover:border-teal-600 transition-colors"
                            >
                              <div className="flex items-center justify-between text-xs font-semibold text-slate-900">
                                <span>{cand.fullName}</span>
                                <span className="text-teal-700">Select</span>
                              </div>
                              <p className="mt-1 text-xs font-mono tabular-nums text-slate-600">
                                DOB {cand.dob} · {cand.phone}
                              </p>
                              <p className="mt-0.5 text-[11px] font-mono text-slate-500">
                                {cand.fhirResourceId}
                                {detail ? ` · ${detail.matchMethod} (${Math.round(detail.similarityScore * 100)}%)` : ''}
                              </p>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                {/* Case B: Missing Demographic / Slot Clarification (Retains already captured context) */}
                {activeWorkflow.status === 'CLARIFICATION' &&
                  (!activeWorkflow.candidatePatients ||
                    activeWorkflow.candidatePatients.length === 0) &&
                  !activeWorkflow.executionResult?.missing_fields?.includes(
                    'available_appointment_slot'
                  ) &&
                  !activeWorkflow.executionResult?.missing_fields?.includes(
                    'approved_lab_test_name'
                  ) && (
                    <form
                      onSubmit={handleInlineClarifySubmit}
                      className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 items-end"
                    >
                      <div>
                        <label htmlFor="clarify-name" className="block text-xs font-medium text-slate-700 mb-1">
                          Patient Name
                        </label>
                        <input
                          id="clarify-name"
                          type="text"
                          value={inlinePatientName}
                          onChange={(e) => setInlinePatientName(e.target.value)}
                          placeholder="Enter patient full name"
                          required
                          className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-md bg-white"
                        />
                      </div>
                      <div>
                        <label htmlFor="clarify-dob" className="block text-xs font-medium text-slate-700 mb-1">
                          Date of Birth
                        </label>
                        <input
                          id="clarify-dob"
                          type="date"
                          value={inlineDob}
                          onChange={(e) => setInlineDob(e.target.value)}
                          required
                          className="w-full px-2.5 py-2 text-xs font-mono border border-slate-300 rounded-md bg-white"
                        />
                      </div>
                      <div>
                        <label htmlFor="clarify-phone" className="block text-xs font-medium text-slate-700 mb-1">
                          Phone
                        </label>
                        <input
                          id="clarify-phone"
                          type="text"
                          value={inlinePhone}
                          onChange={(e) => setInlinePhone(e.target.value)}
                          required
                          className="w-full px-2.5 py-2 text-xs font-mono border border-slate-300 rounded-md bg-white"
                        />
                      </div>
                      <div>
                        <label htmlFor="clarify-slot" className="block text-xs font-medium text-slate-700 mb-1">
                          Morning Slot ({clinicProfile.appointmentDurationMinutes}m)
                        </label>
                        <select
                          id="clarify-slot"
                          value={inlineSlot}
                          onChange={(e) => setInlineSlot(e.target.value)}
                          className="w-full px-2.5 py-2 text-xs font-mono border border-slate-300 rounded-md bg-white"
                        >
                          {clinicSlots.map((slot) => (
                            <option key={slot} value={slot}>
                              {slot}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="sm:col-span-2 lg:col-span-4 flex flex-wrap items-center gap-2 pt-1">
                        <button
                          type="submit"
                          disabled={busy}
                          className="min-h-[40px] px-4 py-2 text-xs font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800 whitespace-nowrap"
                        >
                          Confirm Missing Details &amp; Prepare Proposal
                        </button>
                        <select
                          aria-label="Patient gender"
                          value={inlineGender}
                          onChange={(e) =>
                            setInlineGender(e.target.value as 'male' | 'female' | 'other')
                          }
                          className="min-h-[40px] px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                        >
                          <option value="female">Female</option>
                          <option value="male">Male</option>
                          <option value="other">Other</option>
                        </select>
                      </div>
                    </form>
                  )}

                {/* Inline Field Editor (when Proposal is ready and staff taps Edit) */}
                {editingField && activeWorkflow.proposal && (
                  <form
                    onSubmit={handleApplyInlineProposalEdit}
                    className="pt-3 border-t border-slate-200 flex flex-wrap items-end gap-3"
                  >
                    {editingField === 'patient' && (
                      <div className="flex-1 min-w-[180px]">
                        <label htmlFor="inline-edit-patient" className="block text-xs font-medium text-slate-700 mb-1">
                          Correct Patient Name
                        </label>
                        <input
                          id="inline-edit-patient"
                          type="text"
                          value={inlinePatientName}
                          onChange={(e) => setInlinePatientName(e.target.value)}
                          className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
                        />
                      </div>
                    )}
                    {editingField === 'slot' && (
                      <div className="flex-1 min-w-[180px]">
                        <label htmlFor="inline-edit-slot" className="block text-xs font-medium text-slate-700 mb-1">
                          Change Appointment Slot
                        </label>
                        <select
                          id="inline-edit-slot"
                          value={inlineSlot}
                          onChange={(e) => setInlineSlot(e.target.value)}
                          className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-md bg-white"
                        >
                          {clinicSlots.map((slot) => (
                            <option key={slot} value={slot}>
                              {slot}
                            </option>
                          ))}
                          <option value="12:30 PM">12:30 PM</option>
                          <option value="4:00 PM">4:00 PM</option>
                        </select>
                      </div>
                    )}
                    {editingField === 'tests' && (
                      <div className="flex-1 min-w-[220px]">
                        <label htmlFor="inline-edit-tests" className="block text-xs font-medium text-slate-700 mb-1">
                          Edit Lab Tests (comma-separated)
                        </label>
                        <input
                          id="inline-edit-tests"
                          type="text"
                          value={inlineTestsText}
                          onChange={(e) => setInlineTestsText(e.target.value)}
                          className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
                        />
                      </div>
                    )}
                    <button
                      type="submit"
                      disabled={busy}
                      className="min-h-[38px] px-3.5 py-2 text-xs font-medium text-white bg-teal-700 rounded-md hover:bg-teal-800 whitespace-nowrap"
                    >
                      Apply Inline Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingField(null)}
                      className="min-h-[38px] px-3 py-2 text-xs font-medium text-slate-600 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
                    >
                      Close
                    </button>
                  </form>
                )}

                {/* Proposal Confirmation & Idempotent Execution Controls */}
                {activeWorkflow.proposal &&
                  (activeWorkflow.status === 'PROPOSED' ||
                    activeWorkflow.status === 'COMPLETED' ||
                    activeWorkflow.status === 'AWAITING_APPROVAL') && (
                    <div className="pt-3 border-t border-slate-200 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                        <span>{activeWorkflow.proposal.summaryText}</span>
                        <span className="font-mono text-[11px] text-slate-500">
                          Key: {activeWorkflow.proposal.idempotencyKey}
                        </span>
                      </div>

                      {activeWorkflow.status === 'PROPOSED' ? (
                        <div className="flex flex-wrap items-center gap-2.5">
                          {activeWorkflow.proposal.confirmationChallenge && (
                            <input
                              type="text"
                              aria-label="Confirmation challenge code"
                              value={challengeInput}
                              onChange={(e) => setChallengeInput(e.target.value)}
                              placeholder={`Code ${activeWorkflow.proposal.confirmationChallenge.challengeCode}`}
                              className="w-36 min-h-[42px] px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg bg-white"
                            />
                          )}
                          <button
                            type="button"
                            onClick={() => void handleConfirmProposal(false)}
                            disabled={busy}
                            className="min-h-[42px] inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 whitespace-nowrap"
                          >
                            <CheckCircle2 className="w-4 h-4" />
                            <span>Confirm &amp; Execute</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleCancelActive()}
                            disabled={busy}
                            className="min-h-[42px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
                          >
                            <XCircle className="w-4 h-4 text-slate-500" />
                            <span>Cancel</span>
                          </button>
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center gap-2.5">
                          <button
                            type="button"
                            onClick={() => void handleConfirmProposal(true)}
                            disabled={busy}
                            className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
                          >
                            <RefreshCw className="w-3.5 h-3.5 text-teal-700" />
                            <span>Test Idempotent Replay (0 Duplicates)</span>
                          </button>
                          {activeWorkflow.status === 'AWAITING_APPROVAL' && (
                            <button
                              type="button"
                              onClick={() => {
                                onSwitchStaffRole('DOCTOR');
                                onNavigateTab('approvals');
                              }}
                              className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded-lg hover:bg-teal-100 whitespace-nowrap"
                            >
                              <ClipboardCheck className="w-3.5 h-3.5" />
                              <span>Switch to Doctor &amp; Approve</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                {/* Reconciliation Recovery Control when downstream commit times out */}
                {activeWorkflow.status === 'RECONCILIATION_REQUIRED' && (
                  <div className="pt-3 border-t border-amber-200 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs text-amber-900 font-medium">
                      Execution timed out — verify authoritative state before retrying.
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleReconcileActive()}
                      disabled={busy}
                      className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-amber-700 rounded-lg hover:bg-amber-800 disabled:opacity-50 whitespace-nowrap"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Reconcile Workflow (0 Duplicates)</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Grounded Query Tables, Notification Preview, Observable Certainty & Standard Task Contract */}
              <TaskContractPanel
                workflow={activeWorkflow}
                onSelectSlot={(slot) => {
                  setInlineSlot(slot);
                  const cmd = `Deepa Murthy ke liye kal ${slot} appointment book karo`;
                  setUtterance(cmd);
                  setNoticeMsg(`Selected verified open slot ${slot}. Press Prepare Workflow to propose booking.`);
                }}
              />
            </div>
          )}

          {/* Multilingual Busy-Clinic Scenarios */}
          <div className="pt-4 border-t border-slate-200 space-y-2.5">
            <p className="text-xs font-semibold text-slate-700">
              Try a busy-clinic multilingual voice request
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {BUSY_CLINIC_SCENARIOS.map((sc) => (
                <button
                  key={sc.id}
                  type="button"
                  onClick={() => {
                    setLanguage(sc.language);
                    setUtterance(sc.utterance);
                    void handleOrchestrate(sc.utterance, sc.language);
                  }}
                  disabled={busy}
                  className="text-left p-3 rounded-lg border border-slate-200 hover:border-teal-600 hover:bg-slate-50 transition-colors"
                >
                  <div className="space-y-0.5 text-xs">
                    <p className="font-semibold text-slate-900 truncate">{sc.label}</p>
                    <p className="text-[11px] text-teal-700 font-medium truncate">{sc.detail}</p>
                  </div>
                  <p className="mt-1.5 text-xs text-slate-600 line-clamp-2">{sc.utterance}</p>
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* Right Column: Fast Facility Patient Search + Persistent Task Panel + Real Latency */}
        <div className="xl:col-span-5 space-y-6">
          {/* Fast Facility-Scoped Patient Search */}
          <section className="vg-panel p-5 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900">
                Fast Patient Search ({snapshot.facility.facilityCode})
              </h3>
              <span className="text-xs font-mono text-slate-500 tabular-nums">
                {patientSearchMs !== null ? `${patientSearchMs} ms` : 'Target P95 < 300 ms'}
              </span>
            </div>

            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                aria-label="Search clinic patients by name, DOB, or phone"
                value={patientQuery}
                onChange={(e) => void handlePatientSearch(e.target.value)}
                placeholder="Search name, phonetic spelling, phone, or DOB..."
                className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg bg-white text-slate-900 focus:border-teal-600 focus:outline-none"
              />
            </div>

            <div className="divide-y divide-slate-100 max-h-64 overflow-y-auto">
              {patientResults.length === 0 ? (
                <p className="py-4 text-xs text-slate-500 text-center">
                  No patients matched in {snapshot.facility.name}. Speak to register a new patient.
                </p>
              ) : (
                patientResults.slice(0, 5).map((p) => (
                  <div
                    key={p.id}
                    className="py-2.5 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-slate-900 truncate">{p.fullName}</p>
                      <p className="text-slate-500 font-mono tabular-nums">
                        DOB {p.dob} · {p.phone}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const cmd = `${p.fullName} (DOB ${p.dob}) ke liye kal ${clinicSlots[1] ?? '9:30 AM'} appointment book karo`;
                        setUtterance(cmd);
                        setInlinePatientName(p.fullName);
                        setInlineDob(p.dob);
                        setInlinePhone(p.phone);
                        setNoticeMsg(`Loaded ${p.fullName} into active voice session context.`);
                      }}
                      className="px-2.5 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 rounded-md hover:bg-teal-100 whitespace-nowrap shrink-0"
                    >
                      Use in voice
                    </button>
                  </div>
                ))
              )}
            </div>
          </section>

          {/* Persistent Clinic Task Panel */}
          <section className="vg-panel p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900">Persistent Task Panel</h3>
              <span className="text-xs text-slate-500 font-mono tabular-nums">
                {pendingApprovals.length} approvals · {facilityDrafts.length} drafts
              </span>
            </div>

            <div
              className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto"
              role="group"
              aria-label="Filter clinic tasks"
            >
              {(
                [
                  { id: 'ALL', label: 'All' },
                  { id: 'PENDING', label: 'Pending' },
                  { id: 'APPROVALS', label: 'Approvals' },
                  { id: 'DRAFTS', label: `Drafts (${facilityDrafts.length})` },
                  { id: 'COMPLETED', label: 'Done' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTaskFilter(t.id)}
                  className={`flex-1 py-1.5 px-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    taskFilter === t.id
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
              {(taskFilter === 'ALL' || taskFilter === 'DRAFTS') &&
                facilityDrafts.map((draft) => (
                  <div key={draft.draftId} className="py-3 flex items-start justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <p
                        className={`font-semibold ${
                          draft.syncStatus === 'SYNCED' ? 'text-teal-800' : 'text-amber-800'
                        }`}
                      >
                        {draft.syncStatus === 'SYNCED'
                          ? 'Cloud Draft · Synced (Firestore)'
                          : 'Offline Draft · Pending Sync'}
                      </p>
                      <p className="text-slate-700 mt-0.5 line-clamp-2">{draft.utterance}</p>
                      <p className="text-[11px] text-slate-500 mt-0.5 font-mono">
                        {draft.staffName} · {ALL_LANGUAGE_LABELS[draft.language]}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleResumeDraft(draft)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 rounded-md hover:bg-teal-100 whitespace-nowrap shrink-0"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Resume</span>
                    </button>
                  </div>
                ))}

              {(taskFilter === 'ALL' || taskFilter === 'APPROVALS') &&
                pendingApprovals.map((apr) => (
                  <div key={apr.id} className="py-3 flex items-start justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <p className="font-semibold text-amber-700">
                        Clinician Approval · {apr.requiredRole}
                      </p>
                      <p className="text-slate-800 mt-0.5">{apr.summary}</p>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        Requested by {apr.requestedByName}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onNavigateTab('approvals')}
                      className="px-2.5 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
                    >
                      Review
                    </button>
                  </div>
                ))}

              {filteredWorkflows.map((wf) => (
                <button
                  key={wf.id}
                  type="button"
                  onClick={() => setActiveWorkflow(wf)}
                  className={`w-full text-left py-3 px-1 flex items-start justify-between gap-3 text-xs hover:bg-slate-50 transition-colors ${
                    activeWorkflow?.id === wf.id ? 'bg-slate-50' : ''
                  }`}
                >
                  <div className="min-w-0">
                    <p className="font-medium text-slate-900 line-clamp-1">{wf.utterance}</p>
                    <p className="text-[11px] text-slate-500 mt-0.5 font-mono">
                      {wf.id} · {ALL_LANGUAGE_LABELS[wf.language]} · {wf.initiatedByName}
                    </p>
                  </div>
                  <span
                    className={`font-mono text-[11px] font-semibold whitespace-nowrap shrink-0 ${
                      wf.status === 'COMPLETED'
                        ? 'text-emerald-700'
                        : wf.status === 'AWAITING_APPROVAL' || wf.status === 'CLARIFICATION' || wf.status === 'PROPOSED'
                          ? 'text-amber-700'
                          : 'text-red-700'
                    }`}
                  >
                    {wf.status}
                  </span>
                </button>
              ))}

              {taskFilter === 'ALL' &&
                facilityCloudHistory
                  .filter((h) => !filteredWorkflows.some((wf) => wf.id === h.workflowId))
                  .slice(0, 5)
                  .map((entry) => (
                    <div
                      key={entry.workflowId}
                      className="py-3 flex items-start justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-medium text-slate-800 line-clamp-1">
                          {entry.utteranceRedacted}
                        </p>
                        <p className="text-[11px] text-teal-700 mt-0.5 font-mono">
                          Cloud History · {ALL_LANGUAGE_LABELS[entry.language]}
                        </p>
                      </div>
                      <span className="font-mono text-[11px] font-semibold text-slate-600 whitespace-nowrap shrink-0">
                        {entry.status}
                      </span>
                    </div>
                  ))}

              {facilityDrafts.length === 0 &&
                pendingApprovals.length === 0 &&
                filteredWorkflows.length === 0 &&
                facilityCloudHistory.length === 0 && (
                  <p className="py-6 text-xs text-slate-500 text-center">
                    No tasks in this filter yet. Speak or pick a scenario on the left to start.
                  </p>
                )}
            </div>
          </section>

          {/* Session Measured Latency (Real Measured Values Only) */}
          <section className="vg-panel p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900">Measured Session Timings</h3>
              <button
                type="button"
                onClick={() => onNavigateTab('config')}
                className="text-xs font-medium text-teal-700 hover:underline whitespace-nowrap"
              >
                Targets &amp; Benchmarks
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div>
                <p className="text-slate-500">First audio</p>
                <p className="mt-0.5 font-mono font-semibold text-slate-900 tabular-nums">
                  {measuredLatency.firstAudioMs !== null ? `${measuredLatency.firstAudioMs} ms` : '—'}
                </p>
                <p className="text-[11px] text-slate-500">Target P50 &lt; 700ms</p>
              </div>
              <div>
                <p className="text-slate-500">Workflow prep</p>
                <p className="mt-0.5 font-mono font-semibold text-slate-900 tabular-nums">
                  {measuredLatency.orchestrationMs !== null
                    ? `${measuredLatency.orchestrationMs} ms`
                    : '—'}
                </p>
                <p className="text-[11px] text-slate-500">Target P95 &lt; 1.0s</p>
              </div>
              <div>
                <p className="text-slate-500">Patient search</p>
                <p className="mt-0.5 font-mono font-semibold text-slate-900 tabular-nums">
                  {measuredLatency.patientSearchMs !== null
                    ? `${measuredLatency.patientSearchMs} ms`
                    : '—'}
                </p>
                <p className="text-[11px] text-slate-500">Target P95 &lt; 300ms</p>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
