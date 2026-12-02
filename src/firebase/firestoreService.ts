import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Timestamp,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from './firebase';
import { handleFirestoreError, OperationType } from './firestoreError';
import type { ClinicOperationalProfile } from '../domain/clinicConfig';
import type { StaffRole, SupportedLanguage, WorkflowRun } from '../domain/types';
import type { OfflineWorkflowDraft } from '../domain/voiceOpsEngine';
import { sanitizeThemeMode, type ThemeMode } from '../domain/themePreferences';
import { PrivacyRedactionService } from '../domain/securityGateway';

// Blueprint-synchronized validation constants (verbatim match with firebase-blueprint.json & firestore.rules)
const ID_PATTERN = /^[a-zA-Z0-9_\-]+$/;
const TIME_PATTERN = /^[0-2][0-9]:[0-5][0-9]$/;
const VALID_FACILITIES = new Set(['fac-blr-02', 'fac-dhm-01']);
const VALID_LANGUAGES = new Set<SupportedLanguage>(['hinglish', 'hindi', 'kannada', 'english']);
const VALID_ROLES = new Set<StaffRole>([
  'RECEPTIONIST',
  'NURSE',
  'DOCTOR',
  'LAB_TECHNICIAN',
  'PHARMACIST',
  'INVENTORY_MANAGER',
  'HOSPITAL_ADMIN',
]);

export type CloudInputMode = 'CONTINUOUS' | 'PUSH_TO_TALK' | 'MANUAL';

export interface CloudUserProfile {
  uid: string;
  displayName: string;
  photoURL?: string;
  preferredFacilityId: string;
  preferredStaffRole: StaffRole;
  preferredLanguage: SupportedLanguage;
  inputMode: CloudInputMode;
  preferredTheme?: ThemeMode;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface CloudClinicConfigRecord {
  facilityId: string;
  ownerId: string;
  clinicName: string;
  workingHoursStart: string;
  workingHoursEnd: string;
  appointmentDurationMinutes: 15 | 30;
  languages: SupportedLanguage[];
  clinicianApprovalRequiredForLabs: boolean;
  cancellationCutoffHours: number;
  escalationContact: string;
  deploymentPreference: 'GCP_NATIVE' | 'HYBRID';
  voiceVerificationStrategy: 'GEMINI_LIVE_SELECTIVE' | 'GEMINI_LIVE_PARALLEL_STT';
  pilotTier: 'SMALL' | 'MEDIUM' | 'BUSY';
  activeStaffCount: number;
}

export interface CloudWorkflowHistoryEntry {
  workflowId: string;
  ownerId: string;
  facilityId: string;
  language: SupportedLanguage;
  utteranceRedacted: string;
  status: 'PROPOSED' | 'CLARIFICATION' | 'AWAITING_APPROVAL' | 'COMPLETED' | 'CANCELLED' | 'DENIED';
  idempotencyKey?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

function sanitizeId(raw: string, fallbackPrefix: string, maxLen = 128): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_\-]/g, '-').slice(0, maxLen);
  if (cleaned.length >= 1 && ID_PATTERN.test(cleaned)) {
    return cleaned;
  }
  return `${fallbackPrefix}-${Date.now().toString(36)}`.slice(0, maxLen);
}

function clampString(raw: string, minLen: number, maxLen: number, fallback: string): string {
  const trimmed = raw.trim().slice(0, maxLen);
  return trimmed.length >= minLen ? trimmed : fallback.slice(0, maxLen);
}

function sanitizeFacilityId(fid: string): 'fac-blr-02' | 'fac-dhm-01' {
  return VALID_FACILITIES.has(fid) ? (fid as 'fac-blr-02' | 'fac-dhm-01') : 'fac-blr-02';
}

function sanitizeLanguage(lang: string): SupportedLanguage {
  return VALID_LANGUAGES.has(lang as SupportedLanguage) ? (lang as SupportedLanguage) : 'hinglish';
}

function sanitizeRole(role: string): StaffRole {
  return VALID_ROLES.has(role as StaffRole) ? (role as StaffRole) : 'RECEPTIONIST';
}

/**
 * Ensures /users/{uid} exists BEFORE any subcollection write (Master Gate invariant)
 * and syncs verified email into split-collection /users/{uid}/private/account.
 */
export async function ensureUserProfileAndPrivateAccount(
  user: User,
  defaults: {
    preferredFacilityId: string;
    preferredStaffRole: StaffRole;
    preferredLanguage: SupportedLanguage;
    inputMode: CloudInputMode;
  }
): Promise<CloudUserProfile> {
  const uid = sanitizeId(user.uid, 'usr');
  const profilePath = `users/${uid}`;
  const profileRef = doc(db, 'users', uid);

  let existingProfile: CloudUserProfile | null = null;
  try {
    const snap = await getDoc(profileRef);
    if (snap.exists()) {
      existingProfile = snap.data() as CloudUserProfile;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, profilePath);
  }

  const safeDisplayName = clampString(user.displayName ?? 'Clinic Staff', 1, 100, 'Clinic Staff');
  const safePhoto = user.photoURL ? user.photoURL.slice(0, 512) : undefined;

  if (!existingProfile) {
    const payload: Record<string, unknown> = {
      uid,
      displayName: safeDisplayName,
      preferredFacilityId: sanitizeFacilityId(defaults.preferredFacilityId),
      preferredStaffRole: sanitizeRole(defaults.preferredStaffRole),
      preferredLanguage: sanitizeLanguage(defaults.preferredLanguage),
      inputMode: defaults.inputMode,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (safePhoto) payload.photoURL = safePhoto;

    try {
      await setDoc(profileRef, payload);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, profilePath);
    }
    existingProfile = {
      uid,
      displayName: safeDisplayName,
      photoURL: safePhoto,
      preferredFacilityId: sanitizeFacilityId(defaults.preferredFacilityId),
      preferredStaffRole: sanitizeRole(defaults.preferredStaffRole),
      preferredLanguage: sanitizeLanguage(defaults.preferredLanguage),
      inputMode: defaults.inputMode,
    };
  } else {
    const patch: Record<string, unknown> = {
      displayName: safeDisplayName,
      updatedAt: serverTimestamp(),
    };
    if (safePhoto) patch.photoURL = safePhoto;
    try {
      await updateDoc(profileRef, patch);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, profilePath);
    }
  }

  // Sync split-collection private account PII if email is verified
  if (user.email && user.emailVerified) {
    const privatePath = `users/${uid}/private/account`;
    const privateRef = doc(db, 'users', uid, 'private', 'account');
    try {
      const privSnap = await getDoc(privateRef);
      const safeEmail = clampString(user.email, 3, 254, user.email);
      if (!privSnap.exists()) {
        await setDoc(privateRef, {
          uid,
          email: safeEmail,
          emailVerified: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        await updateDoc(privateRef, {
          email: safeEmail,
          emailVerified: true,
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, privatePath);
    }
  }

  return existingProfile;
}

export async function updateUserPreferences(
  uid: string,
  patch: Partial<
    Pick<
      CloudUserProfile,
      'preferredFacilityId' | 'preferredStaffRole' | 'preferredLanguage' | 'inputMode' | 'preferredTheme'
    >
  >
): Promise<void> {
  const safeUid = sanitizeId(uid, 'usr');
  const path = `users/${safeUid}`;
  const updatePayload: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (patch.preferredFacilityId) {
    updatePayload.preferredFacilityId = sanitizeFacilityId(patch.preferredFacilityId);
  }
  if (patch.preferredStaffRole) {
    updatePayload.preferredStaffRole = sanitizeRole(patch.preferredStaffRole);
  }
  if (patch.preferredLanguage) {
    updatePayload.preferredLanguage = sanitizeLanguage(patch.preferredLanguage);
  }
  if (patch.inputMode) {
    updatePayload.inputMode = patch.inputMode;
  }
  if (patch.preferredTheme) {
    updatePayload.preferredTheme = sanitizeThemeMode(patch.preferredTheme);
  }

  try {
    await updateDoc(doc(db, 'users', safeUid), updatePayload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeUserVoiceDrafts(
  uid: string,
  onData: (drafts: OfflineWorkflowDraft[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `users/${uid}/voiceDrafts`;
  const q = query(collection(db, 'users', uid, 'voiceDrafts'), where('ownerId', '==', uid));
  return onSnapshot(
    q,
    (snapshot) => {
      const list: OfflineWorkflowDraft[] = [];
      snapshot.forEach((docSnap) => {
        const d = docSnap.data();
        if (d.syncStatus === 'ARCHIVED') return;
        const createdIso =
          d.createdAt && typeof d.createdAt.toDate === 'function'
            ? (d.createdAt as Timestamp).toDate().toISOString()
            : new Date().toISOString();
        list.push({
          draftId: String(d.draftId ?? docSnap.id),
          facilityId: String(d.facilityId ?? 'fac-blr-02'),
          staffId: String(d.staffId ?? 'stf-blr-rec-01'),
          staffName: String(d.staffName ?? 'Clinic Staff'),
          language: sanitizeLanguage(String(d.language ?? 'hinglish')),
          utterance: String(d.utterance ?? ''),
          patientName: typeof d.patientName === 'string' ? d.patientName : undefined,
          appointmentTime: typeof d.appointmentTime === 'string' ? d.appointmentTime : undefined,
          labTests: Array.isArray(d.labTests) ? (d.labTests as string[]) : [],
          savedAt: createdIso,
          syncStatus: d.syncStatus === 'SYNCED' ? 'SYNCED' : 'PENDING_SYNC',
        });
      });
      list.sort((a, b) => b.savedAt.localeCompare(a.savedAt));
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function saveVoiceDraftToFirestore(
  uid: string,
  draft: OfflineWorkflowDraft
): Promise<void> {
  const safeUid = sanitizeId(uid, 'usr');
  const safeDraftId = sanitizeId(draft.draftId, 'draft');
  const path = `users/${safeUid}/voiceDrafts/${safeDraftId}`;
  const safeLabTests = (draft.labTests ?? [])
    .map((t) => t.trim().slice(0, 120))
    .filter((t) => t.length >= 1)
    .slice(0, 10);

  const payload: Record<string, unknown> = {
    draftId: safeDraftId,
    ownerId: safeUid,
    facilityId: sanitizeFacilityId(draft.facilityId),
    staffId: sanitizeId(draft.staffId, 'stf', 64),
    staffName: clampString(draft.staffName, 1, 100, 'Clinic Staff'),
    language: sanitizeLanguage(draft.language),
    utterance: clampString(draft.utterance, 1, 1000, 'Draft workflow'),
    labTests: safeLabTests,
    syncStatus: draft.syncStatus === 'PENDING_SYNC' ? 'PENDING_SYNC' : 'SYNCED',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (draft.patientName?.trim()) {
    payload.patientName = draft.patientName.trim().slice(0, 120);
  }
  if (draft.appointmentTime?.trim()) {
    payload.appointmentTime = draft.appointmentTime.trim().slice(0, 40);
  }

  try {
    await setDoc(doc(db, 'users', safeUid, 'voiceDrafts', safeDraftId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteVoiceDraftFromFirestore(
  uid: string,
  draftId: string
): Promise<void> {
  const safeUid = sanitizeId(uid, 'usr');
  const safeDraftId = sanitizeId(draftId, 'draft');
  const path = `users/${safeUid}/voiceDrafts/${safeDraftId}`;
  try {
    await deleteDoc(doc(db, 'users', safeUid, 'voiceDrafts', safeDraftId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeUserClinicConfigs(
  uid: string,
  onData: (configs: Record<string, CloudClinicConfigRecord>) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `users/${uid}/clinicConfigs`;
  const q = query(collection(db, 'users', uid, 'clinicConfigs'), where('ownerId', '==', uid));
  return onSnapshot(
    q,
    (snapshot) => {
      const map: Record<string, CloudClinicConfigRecord> = {};
      snapshot.forEach((docSnap) => {
        const d = docSnap.data() as CloudClinicConfigRecord;
        map[d.facilityId] = d;
      });
      onData(map);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function saveClinicConfigToFirestore(
  uid: string,
  profile: ClinicOperationalProfile
): Promise<void> {
  const safeUid = sanitizeId(uid, 'usr');
  const safeFacilityId = sanitizeFacilityId(profile.facilityId);
  const path = `users/${safeUid}/clinicConfigs/${safeFacilityId}`;
  const docRef = doc(db, 'users', safeUid, 'clinicConfigs', safeFacilityId);

  const safeLanguages = Array.from(
    new Set(profile.languages.filter((l) => VALID_LANGUAGES.has(l)))
  ).slice(0, 4);
  if (safeLanguages.length === 0) safeLanguages.push('hinglish');

  const baseFields = {
    clinicName: clampString(profile.clinicName, 2, 120, 'VaaniGrid Clinic'),
    workingHoursStart: TIME_PATTERN.test(profile.workingHoursStart)
      ? profile.workingHoursStart
      : '09:00',
    workingHoursEnd: TIME_PATTERN.test(profile.workingHoursEnd) ? profile.workingHoursEnd : '21:00',
    appointmentDurationMinutes: profile.appointmentDurationMinutes === 30 ? 30 : 15,
    languages: safeLanguages,
    clinicianApprovalRequiredForLabs: Boolean(profile.clinicianApprovalRequiredForLabs),
    cancellationCutoffHours: Math.max(0, Math.min(48, Math.round(profile.cancellationCutoffHours))),
    escalationContact: clampString(profile.escalationContact, 2, 120, 'Clinic Medical Director'),
    deploymentPreference:
      profile.deploymentPreference === 'HYBRID' ? 'HYBRID' : 'GCP_NATIVE',
    voiceVerificationStrategy:
      profile.voiceVerificationStrategy === 'GEMINI_LIVE_PARALLEL_STT'
        ? 'GEMINI_LIVE_PARALLEL_STT'
        : 'GEMINI_LIVE_SELECTIVE',
    pilotTier:
      profile.pilotTier === 'SMALL' || profile.pilotTier === 'BUSY' ? profile.pilotTier : 'MEDIUM',
    activeStaffCount: Math.max(1, Math.min(250, Math.round(profile.activeStaffCount))),
    updatedAt: serverTimestamp(),
  };

  try {
    const existing = await getDoc(docRef);
    if (!existing.exists()) {
      await setDoc(docRef, {
        facilityId: safeFacilityId,
        ownerId: safeUid,
        ...baseFields,
        createdAt: serverTimestamp(),
      });
    } else {
      await updateDoc(docRef, baseFields);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeUserWorkflowHistory(
  uid: string,
  onData: (entries: CloudWorkflowHistoryEntry[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `users/${uid}/workflowHistory`;
  const q = query(collection(db, 'users', uid, 'workflowHistory'), where('ownerId', '==', uid));
  return onSnapshot(
    q,
    (snapshot) => {
      const items: CloudWorkflowHistoryEntry[] = [];
      snapshot.forEach((docSnap) => {
        items.push(docSnap.data() as CloudWorkflowHistoryEntry);
      });
      items.sort((a, b) => {
        const ta = a.updatedAt?.toMillis?.() ?? 0;
        const tb = b.updatedAt?.toMillis?.() ?? 0;
        return tb - ta;
      });
      onData(items.slice(0, 20));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function recordWorkflowHistoryToFirestore(
  uid: string,
  workflow: WorkflowRun
): Promise<void> {
  const safeUid = sanitizeId(uid, 'usr');
  const safeWfId = sanitizeId(workflow.id, 'wf');
  const path = `users/${safeUid}/workflowHistory/${safeWfId}`;
  const docRef = doc(db, 'users', safeUid, 'workflowHistory', safeWfId);

  const allowedStatus = new Set([
    'PROPOSED',
    'CLARIFICATION',
    'AWAITING_APPROVAL',
    'COMPLETED',
    'CANCELLED',
    'DENIED',
  ]);
  const safeStatus = allowedStatus.has(workflow.status)
    ? (workflow.status as CloudWorkflowHistoryEntry['status'])
    : 'PROPOSED';

  const redacted = PrivacyRedactionService.inspectAndRedact(workflow.utterance).redactedText;
  const safeUtterance = clampString(redacted, 1, 600, 'Clinic workflow');
  const safeIdemKey = workflow.proposal?.idempotencyKey?.slice(0, 160);

  try {
    const snap = await getDoc(docRef);
    if (!snap.exists()) {
      const payload: Record<string, unknown> = {
        workflowId: safeWfId,
        ownerId: safeUid,
        facilityId: sanitizeFacilityId(workflow.facilityId),
        language: sanitizeLanguage(workflow.language),
        utteranceRedacted: safeUtterance,
        status: safeStatus,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (safeIdemKey) payload.idempotencyKey = safeIdemKey;
      await setDoc(docRef, payload);
    } else {
      const prevStatus = snap.data().status;
      if (prevStatus === 'COMPLETED' || prevStatus === 'CANCELLED') {
        return; // Terminal state locked in Firestore rules
      }
      const patch: Record<string, unknown> = {
        status: safeStatus,
        updatedAt: serverTimestamp(),
      };
      if (safeIdemKey) patch.idempotencyKey = safeIdemKey;
      await updateDoc(docRef, patch);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}
