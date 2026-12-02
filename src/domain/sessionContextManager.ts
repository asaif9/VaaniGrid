import type {
  FhirPatient,
  StaffRole,
  SupportedLanguage,
  WorkflowRun,
} from './types';

export interface WorkflowBookmark {
  bookmarkId: string;
  clinicId: string;
  userId: string;
  patientId: string;
  vaaniGridPatientId: string;
  patientName: string;
  workflowId: string | null;
  note: string;
  savedAt: string;
}

export interface FourTypeMemorySummary {
  conversationMemory: string;
  workflowMemory: string;
  userPreferences: string;
  clinicKnowledge: string;
  medicalHistoryBoundary: 'FHIR_SYSTEM_OF_RECORD_ONLY';
}

export interface VerbalCorrectionRecord {
  field: 'fullName' | 'phone' | 'dob' | 'slotLabel';
  fromValue: string;
  toValue: string;
  correctedAt: string;
}

export interface ScopedSessionContext {
  sessionKey: string; // clinicId:userId
  clinicId: string;
  userId: string;
  userRole: StaffRole;
  language: SupportedLanguage;
  activeWorkflowId: string | null;
  currentPatientRef: {
    id: string;
    vaaniGridPatientId: string;
    fhirResourceId: string;
    fullName: string;
    dob: string;
    phone: string;
    gender: 'male' | 'female' | 'other';
  } | null;
  currentAppointmentId: string | null;
  candidatePatients: FhirPatient[];
  confirmedFields: Record<string, unknown>;
  outstandingQuestion: string | null;
  pendingApprovalIds: string[];
  recentCorrections?: VerbalCorrectionRecord[];
  updatedAt: string;
  expiresAt: string;
}

export interface ContextualFollowUpResolution {
  matched: boolean;
  resolutionType?:
    | 'ORDINAL_CANDIDATE_SELECTION'
    | 'INLINE_RESCHEDULE_CHANGE'
    | 'VERBAL_NAME_CORRECTION'
    | 'WORKFLOW_BOOKMARK'
    | 'PATIENT_CONTEXT_FOLLOWUP';
  selectedCandidate?: FhirPatient;
  targetWorkflowId?: string;
  updatedSlotLabel?: string;
  updatedDayLabel?: string;
  correctedField?: 'fullName';
  correctedFrom?: string;
  correctedTo?: string;
  bookmarkNote?: string;
  explanation?: string;
}

const SESSION_TTL_MS = 30 * 60 * 1000; // 30 minutes

const ORDINAL_PATTERNS: Array<{ index: number; regex: RegExp }> = [
  {
    index: 0,
    regex: /\b(first\s*one|1st\s*one|option\s*1|number\s*1|pehla|pahla|modala|ಒಂದನೇ)\b/i,
  },
  {
    index: 1,
    regex: /\b(second\s*one|2nd\s*one|option\s*2|number\s*2|dusra|doosra|eradane|ಎರಡನೇ)\b/i,
  },
  {
    index: 2,
    regex: /\b(third\s*one|3rd\s*one|option\s*3|number\s*3|teesra|tisra|moorane|ಮೂರನೇ)\b/i,
  },
];

export class SessionContextManager {
  private contexts: Map<string, ScopedSessionContext> = new Map();

  private buildKey(clinicId: string, userId: string): string {
    return `${clinicId}:${userId}`;
  }

  getContext(clinicId: string, userId: string, nowMs = Date.now()): ScopedSessionContext | null {
    const key = this.buildKey(clinicId, userId);
    const existing = this.contexts.get(key);
    if (!existing) return null;

    if (new Date(existing.expiresAt).getTime() <= nowMs) {
      this.contexts.delete(key);
      return null;
    }

    // Hard tenant & user isolation invariant
    if (existing.clinicId !== clinicId || existing.userId !== userId) {
      return null;
    }

    return existing;
  }

  clearContext(clinicId: string, userId: string): void {
    this.contexts.delete(this.buildKey(clinicId, userId));
  }

  updateFromWorkflow(params: {
    clinicId: string;
    userId: string;
    userRole: StaffRole;
    workflow: WorkflowRun;
    matchedPatient?: FhirPatient | null;
    appointmentId?: string | null;
    pendingApprovalIds?: string[];
  }): ScopedSessionContext {
    const { clinicId, userId, userRole, workflow } = params;
    const key = this.buildKey(clinicId, userId);
    const prev = this.getContext(clinicId, userId);
    const now = Date.now();

    const nextPatientRef = params.matchedPatient
      ? {
          id: params.matchedPatient.id,
          vaaniGridPatientId: params.matchedPatient.vaaniGridPatientId,
          fhirResourceId: params.matchedPatient.fhirResourceId,
          fullName: params.matchedPatient.fullName,
          dob: params.matchedPatient.dob,
          phone: params.matchedPatient.phone,
          gender: params.matchedPatient.gender,
        }
      : prev && prev.activeWorkflowId === workflow.id
        ? prev.currentPatientRef
        : null;

    // Never silently carry one patient's confirmed fields into a different patient's workflow
    const isSamePatient =
      prev?.currentPatientRef &&
      nextPatientRef &&
      prev.currentPatientRef.id === nextPatientRef.id;

    const baseConfirmed = isSamePatient ? { ...prev.confirmedFields } : {};
    if (workflow.proposal?.proposedChanges) {
      const ch = workflow.proposal.proposedChanges;
      if (typeof ch.slotLabel === 'string') baseConfirmed.slotLabel = ch.slotLabel;
      if (Array.isArray(ch.labTests) && ch.labTests.length > 0) {
        baseConfirmed.labTests = ch.labTests;
      }
      if (typeof ch.patientName === 'string') baseConfirmed.patientName = ch.patientName;
    }

    const nextContext: ScopedSessionContext = {
      sessionKey: key,
      clinicId,
      userId,
      userRole,
      language: workflow.language,
      activeWorkflowId: workflow.id,
      currentPatientRef: nextPatientRef,
      currentAppointmentId:
        params.appointmentId ?? (isSamePatient ? prev?.currentAppointmentId ?? null : null),
      candidatePatients:
        workflow.status === 'CLARIFICATION' && workflow.candidatePatients?.length
          ? workflow.candidatePatients
          : [],
      confirmedFields: baseConfirmed,
      outstandingQuestion:
        workflow.status === 'CLARIFICATION' ? workflow.clarificationQuestion : null,
      pendingApprovalIds: params.pendingApprovalIds ?? prev?.pendingApprovalIds ?? [],
      updatedAt: new Date(now).toISOString(),
      expiresAt: new Date(now + SESSION_TTL_MS).toISOString(),
    };

    this.contexts.set(key, nextContext);
    return nextContext;
  }

  /**
   * Pins a verified canonical VaaniGrid Patient ID (VG-PAT-XXXXXX) into scoped session context
   * without passing any raw ID card image or Aadhaar number to downstream agents.
   */
  pinPatient(params: {
    clinicId: string;
    userId: string;
    userRole: StaffRole;
    patient: FhirPatient;
    language?: SupportedLanguage;
  }): ScopedSessionContext {
    const key = this.buildKey(params.clinicId, params.userId);
    const prev = this.getContext(params.clinicId, params.userId);
    const now = Date.now();

    const nextContext: ScopedSessionContext = {
      sessionKey: key,
      clinicId: params.clinicId,
      userId: params.userId,
      userRole: params.userRole,
      language: params.language ?? prev?.language ?? 'hinglish',
      activeWorkflowId: prev?.activeWorkflowId ?? null,
      currentPatientRef: {
        id: params.patient.id,
        vaaniGridPatientId: params.patient.vaaniGridPatientId,
        fhirResourceId: params.patient.fhirResourceId,
        fullName: params.patient.fullName,
        dob: params.patient.dob,
        phone: params.patient.phone,
        gender: params.patient.gender,
      },
      currentAppointmentId: prev?.currentAppointmentId ?? null,
      candidatePatients: [],
      confirmedFields: {
        patientName: params.patient.fullName,
        vaaniGridPatientId: params.patient.vaaniGridPatientId,
      },
      outstandingQuestion: null,
      pendingApprovalIds: prev?.pendingApprovalIds ?? [],
      updatedAt: new Date(now).toISOString(),
      expiresAt: new Date(now + SESSION_TTL_MS).toISOString(),
    };

    this.contexts.set(key, nextContext);
    return nextContext;
  }

  /**
   * Resolves natural follow-up phrases against the active scoped clinic+user session:
   * - "the second one" / "dusra wala" -> selects candidatePatients[1]
   * - "change that to Friday" / "move it to 11:30 AM" -> modifies active workflow proposal safely
   */
  resolveFollowUpUtterance(params: {
    clinicId: string;
    userId: string;
    utterance: string;
    activeWorkflow?: WorkflowRun | null;
  }): ContextualFollowUpResolution {
    const ctx = this.getContext(params.clinicId, params.userId);
    if (!ctx) return { matched: false };

    const trimmed = params.utterance.trim();
    const lower = trimmed.toLowerCase();

    // 1. Ordinal selection when candidate patients are currently awaiting disambiguation
    if (ctx.candidatePatients.length > 1) {
      for (const ord of ORDINAL_PATTERNS) {
        if (ord.regex.test(trimmed)) {
          const picked = ctx.candidatePatients[ord.index];
          if (picked) {
            return {
              matched: true,
              resolutionType: 'ORDINAL_CANDIDATE_SELECTION',
              selectedCandidate: picked,
              targetWorkflowId: ctx.activeWorkflowId ?? undefined,
              explanation: `Resolved "${trimmed}" to candidate #${ord.index + 1}: ${picked.fullName} (DOB ${picked.dob}, ${picked.fhirResourceId}) from active session context.`,
            };
          }
        }
      }

      // Also match by last 4 digits of phone or DOB year spoken in follow-up
      const digits = trimmed.replace(/\D/g, '');
      if (digits.length >= 4 && trimmed.length <= 40) {
        const byHint = ctx.candidatePatients.filter(
          (p) => p.dob.includes(digits) || p.phone.replace(/\D/g, '').endsWith(digits)
        );
        if (byHint.length === 1) {
          return {
            matched: true,
            resolutionType: 'ORDINAL_CANDIDATE_SELECTION',
            selectedCandidate: byHint[0],
            targetWorkflowId: ctx.activeWorkflowId ?? undefined,
            explanation: `Resolved follow-up identifier "${digits}" to ${byHint[0].fullName} (${byHint[0].fhirResourceId}) without restarting.`,
          };
        }
      }
    }

    // 2. Verbal spelling/surname correction ("The surname is Khan, not Kaur", "Name is Priya, not Pooja")
    const verbalCorrectionMatch = trimmed.match(
      /(?:the\s+)?(?:surname|last\s*name|name|spelling)\s+(?:is\s+)?([A-Za-z][A-Za-z'-]{1,24})\s*,?\s*(?:not|instead\s+of|nahi|na\s+ki)\s+([A-Za-z][A-Za-z'-]{1,24})/i
    );
    const hindiCorrectionMatch = !verbalCorrectionMatch
      ? trimmed.match(
          /(?:surname|naam|name)\s+([A-Za-z][A-Za-z'-]{1,24})\s+hai\s*,?\s*([A-Za-z][A-Za-z'-]{1,24})\s+nahi/i
        )
      : null;

    const corrMatch = verbalCorrectionMatch ?? hindiCorrectionMatch;
    if (corrMatch) {
      const correctedTo = capitalize(corrMatch[1].trim());
      const correctedFrom = capitalize(corrMatch[2].trim());
      return {
        matched: true,
        resolutionType: 'VERBAL_NAME_CORRECTION',
        targetWorkflowId: params.activeWorkflow?.id ?? ctx.activeWorkflowId ?? undefined,
        correctedField: 'fullName',
        correctedFrom,
        correctedTo,
        explanation: `Applied speech-aware verbal correction: replacing "${correctedFrom}" with "${correctedTo}" in active workflow without restarting.`,
      };
    }

    // 3. Voice bookmark command ("Save this patient for follow-up", "Bookmark this patient")
    const isBookmarkRequest =
      /\b(save\s+this\s+patient|bookmark\s+this|pin\s+this\s+patient|follow[-\s]?up\s+ke\s+liye\s+save)\b/i.test(
        lower
      );
    if (isBookmarkRequest && ctx.currentPatientRef) {
      const noteMatch = trimmed.match(/(?:for|note[:\s]+)\s+(.+)$/i);
      return {
        matched: true,
        resolutionType: 'WORKFLOW_BOOKMARK',
        targetWorkflowId: params.activeWorkflow?.id ?? ctx.activeWorkflowId ?? undefined,
        bookmarkNote: noteMatch ? noteMatch[1].trim() : 'Saved via voice command for follow-up',
        explanation: `Bookmarked ${ctx.currentPatientRef.fullName} (${ctx.currentPatientRef.vaaniGridPatientId}) in Workflow Memory so staff can switch patients safely.`,
      };
    }

    // 4. Mid-workflow correction on active PROPOSED workflow ("change that to Friday", "move it to 11:30 AM")
    const wf = params.activeWorkflow;
    const isContextualChange =
      /\b(change\s+that|move\s+it|make\s+it|shift\s+it|instead|badal\s+do|ko\s+kar\s+do)\b/i.test(
        lower
      );

    if (wf && wf.status === 'PROPOSED' && wf.proposal && isContextualChange) {
      const dayMatch = trimmed.match(
        /\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday|tomorrow|kal)\b/i
      );
      const timeMatch = trimmed.match(/\b(\d{1,2}(?::\d{2})?\s*(?:am|pm|baje))\b/i);
      if (dayMatch || timeMatch) {
        const normalizedTime = timeMatch
          ? normalizeSimpleTime(timeMatch[1])
          : String(wf.proposal.proposedChanges.slotLabel ?? '10:30 AM');
        const dayLabel = dayMatch
          ? dayMatch[1].toLowerCase() === 'kal'
            ? 'Tomorrow'
            : capitalize(dayMatch[1])
          : undefined;
        const combinedSlot =
          dayLabel && !normalizedTime.toLowerCase().includes(dayLabel.toLowerCase())
            ? `${dayLabel} ${normalizedTime.replace(/^(Tomorrow|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\s+/i, '')}`
            : normalizedTime;

        return {
          matched: true,
          resolutionType: 'INLINE_RESCHEDULE_CHANGE',
          targetWorkflowId: wf.id,
          updatedSlotLabel: combinedSlot,
          updatedDayLabel: dayLabel,
          explanation: `Retained active workflow ${wf.id} context and updated slot to ${combinedSlot}.`,
        };
      }
    }

    return { matched: false };
  }

  recordVerbalCorrection(
    clinicId: string,
    userId: string,
    record: VerbalCorrectionRecord
  ): ScopedSessionContext | null {
    const ctx = this.getContext(clinicId, userId);
    if (!ctx) return null;
    const updated: ScopedSessionContext = {
      ...ctx,
      recentCorrections: [record, ...(ctx.recentCorrections ?? [])].slice(0, 5),
      updatedAt: new Date().toISOString(),
    };
    this.contexts.set(ctx.sessionKey, updated);
    return updated;
  }
}

export function buildFourTypeMemorySummary(params: {
  context: ScopedSessionContext | null;
  voiceModeLabel: string;
  clinicWorkingHours: string;
  slotDurationMinutes: number;
  bookmarksCount: number;
}): FourTypeMemorySummary {
  const { context, voiceModeLabel, clinicWorkingHours, slotDurationMinutes, bookmarksCount } = params;
  return {
    conversationMemory: context?.recentCorrections?.length
      ? `${context.recentCorrections.length} verbal correction(s) tracked · Active follow-up scope`
      : context?.currentPatientRef
        ? `Pronoun & follow-up anchor: ${context.currentPatientRef.fullName}`
        : 'Ready for multi-turn follow-ups & verbal corrections',
    workflowMemory: context?.activeWorkflowId
      ? `Active ${context.activeWorkflowId} · ${bookmarksCount} bookmarked patient(s)`
      : `${bookmarksCount} bookmarked workflow(s) saved for shift continuity`,
    userPreferences: `${voiceModeLabel} · ${context?.language ?? 'hinglish'}`,
    clinicKnowledge: `${clinicWorkingHours} · ${slotDurationMinutes}-min OPD slots`,
    medicalHistoryBoundary: 'FHIR_SYSTEM_OF_RECORD_ONLY',
  };
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
}

function normalizeSimpleTime(raw: string): string {
  const cleaned = raw.trim().toLowerCase();
  const m = cleaned.match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm|baje)$/);
  if (!m) return raw.trim();
  const hour = Number(m[1]);
  const mins = m[2] ?? '00';
  let period = m[3].toUpperCase();
  if (period === 'BAJE') {
    period = hour >= 1 && hour <= 6 ? 'PM' : 'AM';
  }
  return `${hour}:${mins} ${period}`;
}
