import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { auth, googleProvider } from './firebase';
import {
  deleteVoiceDraftFromFirestore,
  ensureUserProfileAndPrivateAccount,
  recordWorkflowHistoryToFirestore,
  saveClinicConfigToFirestore,
  saveVoiceDraftToFirestore,
  subscribeUserClinicConfigs,
  subscribeUserVoiceDrafts,
  subscribeUserWorkflowHistory,
  updateUserPreferences,
  type CloudClinicConfigRecord,
  type CloudInputMode,
  type CloudUserProfile,
  type CloudWorkflowHistoryEntry,
} from './firestoreService';
import type { ClinicOperationalProfile } from '../domain/clinicConfig';
import type { StaffRole, SupportedLanguage, WorkflowRun } from '../domain/types';
import type { OfflineWorkflowDraft } from '../domain/voiceOpsEngine';

interface FirebaseContextValue {
  user: User | null;
  authReady: boolean;
  signingIn: boolean;
  authError: string | null;
  cloudError: string | null;
  userProfile: CloudUserProfile | null;
  cloudDrafts: OfflineWorkflowDraft[];
  cloudClinicConfigs: Record<string, CloudClinicConfigRecord>;
  cloudWorkflowHistory: CloudWorkflowHistoryEntry[];
  signInWithGoogle: () => Promise<void>;
  signOutUser: () => Promise<void>;
  saveCloudDraft: (draft: OfflineWorkflowDraft) => Promise<void>;
  removeCloudDraft: (draftId: string) => Promise<void>;
  saveCloudClinicConfig: (profile: ClinicOperationalProfile) => Promise<void>;
  recordCloudWorkflow: (workflow: WorkflowRun) => Promise<void>;
  updatePreferences: (
    patch: Partial<
      Pick<
        CloudUserProfile,
        'preferredFacilityId' | 'preferredStaffRole' | 'preferredLanguage' | 'inputMode' | 'preferredTheme'
      >
    >
  ) => Promise<void>;
}

const FirebaseContext = createContext<FirebaseContextValue | null>(null);

export const FirebaseProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [cloudError, setCloudError] = useState<string | null>(null);

  const [userProfile, setUserProfile] = useState<CloudUserProfile | null>(null);
  const [cloudDrafts, setCloudDrafts] = useState<OfflineWorkflowDraft[]>([]);
  const [cloudClinicConfigs, setCloudClinicConfigs] = useState<
    Record<string, CloudClinicConfigRecord>
  >({});
  const [cloudWorkflowHistory, setCloudWorkflowHistory] = useState<CloudWorkflowHistoryEntry[]>([]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
      if (!firebaseUser) {
        setUserProfile(null);
        setCloudDrafts([]);
        setCloudClinicConfigs({});
        setCloudWorkflowHistory([]);
        setCloudError(null);
      }
    });
    return () => unsub();
  }, []);

  // Attach Firestore listeners ONLY when auth is ready AND user is authenticated & verified
  useEffect(() => {
    if (!authReady || !user) return;

    let active = true;
    const unsubs: Array<() => void> = [];

    const bootstrap = async () => {
      try {
        setCloudError(null);
        const profile = await ensureUserProfileAndPrivateAccount(user, {
          preferredFacilityId: 'fac-blr-02',
          preferredStaffRole: 'RECEPTIONIST',
          preferredLanguage: 'hinglish',
          inputMode: 'CONTINUOUS' as CloudInputMode,
        });
        if (!active) return;
        setUserProfile(profile);

        const handleSubError = (err: Error) => {
          if (active) setCloudError(err.message);
        };

        unsubs.push(
          subscribeUserVoiceDrafts(
            user.uid,
            (drafts) => {
              if (active) setCloudDrafts(drafts);
            },
            handleSubError
          )
        );

        unsubs.push(
          subscribeUserClinicConfigs(
            user.uid,
            (configs) => {
              if (active) setCloudClinicConfigs(configs);
            },
            handleSubError
          )
        );

        unsubs.push(
          subscribeUserWorkflowHistory(
            user.uid,
            (history) => {
              if (active) setCloudWorkflowHistory(history);
            },
            handleSubError
          )
        );
      } catch (err) {
        if (active) {
          setCloudError(err instanceof Error ? err.message : 'Unable to sync with Firestore.');
        }
      }
    };

    void bootstrap();

    return () => {
      active = false;
      unsubs.forEach((fn) => fn());
    };
  }, [authReady, user]);

  const signInWithGoogle = useCallback(async () => {
    setSigningIn(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google Sign-In failed.';
      if (!msg.includes('popup-closed-by-user')) {
        setAuthError(msg);
      }
    } finally {
      setSigningIn(false);
    }
  }, []);

  const signOutUser = useCallback(async () => {
    setAuthError(null);
    try {
      await signOut(auth);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Sign-out failed.');
    }
  }, []);

  const saveCloudDraft = useCallback(
    async (draft: OfflineWorkflowDraft) => {
      if (!user) return;
      try {
        await saveVoiceDraftToFirestore(user.uid, { ...draft, syncStatus: 'SYNCED' });
      } catch (err) {
        setCloudError(err instanceof Error ? err.message : 'Failed to save draft to Firestore.');
      }
    },
    [user]
  );

  const removeCloudDraft = useCallback(
    async (draftId: string) => {
      if (!user) return;
      try {
        await deleteVoiceDraftFromFirestore(user.uid, draftId);
      } catch (err) {
        setCloudError(err instanceof Error ? err.message : 'Failed to remove draft from Firestore.');
      }
    },
    [user]
  );

  const saveCloudClinicConfig = useCallback(
    async (profile: ClinicOperationalProfile) => {
      if (!user) return;
      try {
        await saveClinicConfigToFirestore(user.uid, profile);
      } catch (err) {
        setCloudError(
          err instanceof Error ? err.message : 'Failed to save clinic configuration to Firestore.'
        );
      }
    },
    [user]
  );

  const recordCloudWorkflow = useCallback(
    async (workflow: WorkflowRun) => {
      if (!user) return;
      try {
        await recordWorkflowHistoryToFirestore(user.uid, workflow);
      } catch (err) {
        setCloudError(err instanceof Error ? err.message : 'Failed to log workflow to Firestore.');
      }
    },
    [user]
  );

  const updatePreferences = useCallback(
    async (
      patch: Partial<
        Pick<
          CloudUserProfile,
          'preferredFacilityId' | 'preferredStaffRole' | 'preferredLanguage' | 'inputMode' | 'preferredTheme'
        >
      >
    ) => {
      if (!user) return;
      try {
        await updateUserPreferences(user.uid, patch);
        setUserProfile((prev) => (prev ? { ...prev, ...patch } : prev));
      } catch (err) {
        setCloudError(err instanceof Error ? err.message : 'Failed to update preferences.');
      }
    },
    [user]
  );

  return (
    <FirebaseContext.Provider
      value={{
        user,
        authReady,
        signingIn,
        authError,
        cloudError,
        userProfile,
        cloudDrafts,
        cloudClinicConfigs,
        cloudWorkflowHistory,
        signInWithGoogle,
        signOutUser,
        saveCloudDraft,
        removeCloudDraft,
        saveCloudClinicConfig,
        recordCloudWorkflow,
        updatePreferences,
      }}
    >
      {children}
    </FirebaseContext.Provider>
  );
};

export function useFirebase(): FirebaseContextValue {
  const ctx = useContext(FirebaseContext);
  if (!ctx) {
    throw new Error('useFirebase must be used inside a FirebaseProvider.');
  }
  return ctx;
}
