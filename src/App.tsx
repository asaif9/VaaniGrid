import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BookOpen,
  ClipboardCheck,
  Cloud,
  FlaskConical,
  LogIn,
  LogOut,
  Menu,
  Mic,
  PlayCircle,
  ScanLine,
  SlidersHorizontal,
  Users,
  X,
} from 'lucide-react';
import type { FacilitySnapshot } from './domain/healthOpsStore';
import type { FhirPatient, StaffRole, SupportedLanguage } from './domain/types';
import { fetchFacilityState, pinPatientToVoiceSessionApi } from './services/api';
import { useFirebase } from './firebase/FirebaseProvider';
import { LiveVoiceOpsWorkspace, type QueuedVoiceCommand } from './components/LiveVoiceOpsWorkspace';
import { IdentityDocumentWorkspace } from './components/IdentityDocumentWorkspace';
import { PatientIdentityHubModal } from './components/PatientIdentityHubModal';
import { PatientsView } from './components/PatientsView';
import { LabPharmacyView } from './components/LabPharmacyView';
import { ApprovalsFhirView } from './components/ApprovalsFhirView';
import { ClinicConfigEconomicsView } from './components/ClinicConfigEconomicsView';
import { AgentHealthEvalsView } from './components/AgentHealthEvalsView';
import { VoiceCommandReferenceModal } from './components/VoiceCommandReferenceModal';
import { DemoVideoModal } from './components/DemoVideoModal';
import {
  OfflineCacheSidebarControl,
  OfflineStatusBar,
} from './components/PWAOfflineControls';
import { warmClinicOfflineCache } from './services/offlineCacheService';
import { useUserTheme } from './hooks/useUserTheme';
import type { ThemeMode } from './domain/themePreferences';

type NavTab = 'voice' | 'identity' | 'patients' | 'lab' | 'approvals' | 'agents' | 'config';

const NAV_ITEMS: Array<{
  id: NavTab;
  label: string;
  section: 'Clinic VoiceOps' | 'Operations & Economics';
  breadcrumb: string;
  shortTitle: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    id: 'voice',
    label: 'Live VoiceOps',
    section: 'Clinic VoiceOps',
    breadcrumb: 'VaaniGrid VoiceOps / Live Voice Assistant',
    shortTitle: 'Live VoiceOps',
    icon: Mic,
  },
  {
    id: 'identity',
    label: 'Identity & ID Agent',
    section: 'Clinic VoiceOps',
    breadcrumb: 'VaaniGrid VoiceOps / Identity & Document Agent',
    shortTitle: 'Identity Agent',
    icon: ScanLine,
  },
  {
    id: 'patients',
    label: 'Patients & Schedule',
    section: 'Clinic VoiceOps',
    breadcrumb: 'VaaniGrid VoiceOps / Patients & Schedule',
    shortTitle: 'Patients & Schedule',
    icon: Users,
  },
  {
    id: 'lab',
    label: 'Lab & Samples',
    section: 'Clinic VoiceOps',
    breadcrumb: 'VaaniGrid VoiceOps / Lab & Sample Tasks',
    shortTitle: 'Lab & Samples',
    icon: FlaskConical,
  },
  {
    id: 'approvals',
    label: 'Approvals & FHIR',
    section: 'Operations & Economics',
    breadcrumb: 'VaaniGrid VoiceOps / Clinician Approvals & FHIR',
    shortTitle: 'Approvals & FHIR',
    icon: ClipboardCheck,
  },
  {
    id: 'agents',
    label: 'Agent Health & Evals',
    section: 'Operations & Economics',
    breadcrumb: 'VaaniGrid VoiceOps / Agent Health & Safety Evaluations',
    shortTitle: 'Agent Health',
    icon: Activity,
  },
  {
    id: 'config',
    label: 'Clinic Config & Economics',
    section: 'Operations & Economics',
    breadcrumb: 'VaaniGrid VoiceOps / Clinic Config & Unit Economics',
    shortTitle: 'Config & Economics',
    icon: SlidersHorizontal,
  },
];

export function App() {
  const {
    user,
    authReady,
    signingIn,
    authError,
    cloudError,
    userProfile,
    cloudDrafts,
    signInWithGoogle,
    signOutUser,
    updatePreferences,
  } = useFirebase();

  const [activeTab, setActiveTab] = useState<NavTab>('voice');
  const [facilityId, setFacilityId] = useState<string>('fac-blr-02');
  const [snapshot, setSnapshot] = useState<FacilitySnapshot | null>(null);
  const [activeStaffId, setActiveStaffId] = useState<string>('stf-blr-rec-01');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [voiceGuideOpen, setVoiceGuideOpen] = useState(false);
  const [demoVideoOpen, setDemoVideoOpen] = useState(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('demo') === '1';
  });
  const [hubPatientId, setHubPatientId] = useState<string | null>(null);
  const [queuedVoiceCommand, setQueuedVoiceCommand] = useState<QueuedVoiceCommand | null>(null);
  const [dismissedBanner, setDismissedBanner] = useState(false);
  const restoredProfileRef = useRef<string | null>(null);
  const fetchSeqRef = useRef<number>(0);

  // Global '?' shortcut to open the context-aware Voice Command Reference modal
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== '?' || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) {
        return;
      }
      e.preventDefault();
      setVoiceGuideOpen((prev) => !prev);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Restore user's preferred facility & role once when their Firestore profile loads
  useEffect(() => {
    if (!userProfile) {
      restoredProfileRef.current = null;
      return;
    }
    if (restoredProfileRef.current === userProfile.uid) return;
    restoredProfileRef.current = userProfile.uid;
    if (userProfile.preferredFacilityId && userProfile.preferredFacilityId !== facilityId) {
      setFacilityId(userProfile.preferredFacilityId);
    }
  }, [userProfile, facilityId]);

  const [syncNonce, setSyncNonce] = useState(0);

  useEffect(() => {
    let mounted = true;
    const reqSeq = ++fetchSeqRef.current;
    setLoading(true);
    setLoadError(null);
    fetchFacilityState(facilityId)
      .then((data) => {
        if (!mounted || reqSeq !== fetchSeqRef.current) return;
        setSnapshot(data);
        setActiveStaffId((prevStaffId) => {
          const stillInFacility = data.staff.some((s) => s.id === prevStaffId);
          if (stillInFacility) return prevStaffId;
          const preferredByRole = userProfile?.preferredStaffRole
            ? data.staff.find((s) => s.role === userProfile.preferredStaffRole)
            : undefined;
          return preferredByRole?.id ?? data.staff[0]?.id ?? prevStaffId;
        });
        if (navigator.onLine) {
          void warmClinicOfflineCache(facilityId);
        }
      })
      .catch((err) => {
        if (!mounted || reqSeq !== fetchSeqRef.current) return;
        setLoadError(
          err instanceof Error ? err.message : 'Unable to connect to VaaniGrid VoiceOps server.'
        );
      })
      .finally(() => {
        if (mounted && reqSeq === fetchSeqRef.current) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [facilityId, userProfile?.preferredStaffRole, syncNonce]);

  // Automatically resync live clinic state when connectivity returns
  useEffect(() => {
    const handleOnline = () => {
      setSyncNonce((n) => n + 1);
    };
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, []);

  useEffect(() => {
    if (authError || cloudError) {
      setDismissedBanner(false);
    }
  }, [authError, cloudError]);

  const activeStaff =
    snapshot?.staff.find((s) => s.id === activeStaffId) ?? snapshot?.staff[0] ?? null;

  const activeNavMeta = NAV_ITEMS.find((n) => n.id === activeTab) ?? NAV_ITEMS[0];
  const pendingApprovalCount =
    snapshot?.approvals.filter((a) => a.status === 'PENDING').length ?? 0;

  const handleFacilityChange = (nextFacilityId: string) => {
    setFacilityId(nextFacilityId);
    if (user) {
      void updatePreferences({ preferredFacilityId: nextFacilityId });
    }
  };

  const handleStaffIdChange = (nextStaffId: string) => {
    setActiveStaffId(nextStaffId);
    const chosen = snapshot?.staff.find((s) => s.id === nextStaffId);
    if (user && chosen) {
      void updatePreferences({ preferredStaffRole: chosen.role });
    }
  };

  const handleSwitchStaffRole = (role: StaffRole) => {
    if (!snapshot) return;
    const match = snapshot.staff.find((s) => s.role === role);
    if (match) {
      handleStaffIdChange(match.id);
    }
  };

  const handlePersistCloudTheme = useCallback(
    async (preferredTheme: ThemeMode) => {
      await updatePreferences({ preferredTheme });
    },
    [updatePreferences]
  );

  const userTheme = useUserTheme({
    firebaseUid: user?.uid ?? null,
    cloudTheme: userProfile?.preferredTheme ?? null,
    staffId: activeStaff?.id ?? activeStaffId,
    scopeLabel: user?.displayName ?? activeStaff?.name ?? 'Clinic Staff',
    onPersistCloudTheme: handlePersistCloudTheme,
  });

  const handleTryVoiceCommand = useCallback(
    (params: { utterance: string; language: SupportedLanguage; requiredRole?: StaffRole }) => {
      if (params.requiredRole && snapshot) {
        const match = snapshot.staff.find((s) => s.role === params.requiredRole);
        if (match) {
          setActiveStaffId(match.id);
          if (user) {
            void updatePreferences({ preferredStaffRole: match.role });
          }
        }
      }
      setActiveTab('voice');
      setQueuedVoiceCommand({
        utterance: params.utterance,
        language: params.language,
        nonce: Date.now(),
      });
    },
    [snapshot, user, updatePreferences]
  );

  const handleClearQueuedCommand = useCallback(() => {
    setQueuedVoiceCommand(null);
  }, []);

  const handleUsePatientInVoice = useCallback(
    async (patient: FhirPatient) => {
      if (snapshot && activeStaff) {
        try {
          const res = await pinPatientToVoiceSessionApi(patient.id, {
            facilityId: snapshot.facility.id,
            actorId: activeStaff.id,
          });
          setSnapshot(res.state);
        } catch {
          // Even if pin fails, still switch to VoiceOps cleanly
        }
      }
      setActiveTab('voice');
    },
    [snapshot, activeStaff]
  );

  const combinedFirebaseError = authError ?? cloudError;

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full">
      <div className="px-5 py-4 border-b border-slate-200/80 hc:border-slate-900 flex items-center justify-between">
        <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap">
          VaaniGrid VoiceOps
        </span>
        <button
          type="button"
          onClick={() => setMobileNavOpen(false)}
          aria-label="Close navigation menu"
          className="lg:hidden min-h-[36px] min-w-[36px] inline-flex items-center justify-center text-slate-500 hover:text-slate-900 rounded-md"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="flex-1 px-3 py-3 space-y-3.5 overflow-y-auto" aria-label="Main navigation">
        {(['Clinic VoiceOps', 'Operations & Economics'] as const).map((sectionName) => (
          <div key={sectionName} className="space-y-0.5">
            <p className="px-2.5 pb-0.5 text-xs font-semibold text-slate-500 hc:text-black">{sectionName}</p>
            {NAV_ITEMS.filter((item) => item.section === sectionName).map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(item.id);
                    setMobileNavOpen(false);
                  }}
                  aria-current={isActive ? 'page' : undefined}
                  className={`w-full min-h-[44px] lg:min-h-[38px] flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl text-sm font-medium transition-colors whitespace-nowrap ${
                    isActive
                      ? 'bg-teal-600/12 text-teal-900 border border-teal-600/20 hc:bg-[#064E3B] hc:text-white hc:border-2 hc:border-black'
                      : 'text-slate-700 hover:bg-white/70 hover:text-slate-900 border border-transparent hc:text-black hc:hover:bg-slate-100 hc:hover:border-slate-900'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        isActive
                          ? 'text-teal-700 hc:text-white'
                          : 'text-slate-500 hc:text-black'
                      }`}
                    />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.id === 'approvals' && pendingApprovalCount > 0 && (
                    <span
                      className={`font-mono text-xs font-semibold tabular-nums shrink-0 ${
                        isActive ? 'text-amber-800 hc:text-white' : 'text-amber-700 hc:text-black'
                      }`}
                    >
                      {pendingApprovalCount}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        ))}
        <div className="pt-2 border-t border-slate-200/70 hc:border-slate-900 space-y-1">
          <button
            type="button"
            onClick={() => {
              setMobileNavOpen(false);
              setDemoVideoOpen(true);
            }}
            className="w-full min-h-[44px] lg:min-h-[38px] flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl text-sm font-medium text-teal-900 bg-teal-600/10 hover:bg-teal-600/15 border border-teal-600/20 transition-colors whitespace-nowrap hc:bg-[#E6F4F1] hc:text-black hc:border-2 hc:border-[#064E3B]"
          >
            <span className="flex items-center gap-2.5 min-w-0">
              <PlayCircle className="w-4 h-4 text-teal-700 hc:text-[#064E3B] shrink-0" />
              <span className="truncate">Product Demo Video</span>
            </span>
            <span className="font-mono text-[11px] text-teal-800 hc:text-black shrink-0">3:26</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setMobileNavOpen(false);
              setVoiceGuideOpen(true);
            }}
            className="w-full min-h-[44px] lg:min-h-[38px] flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl text-sm font-medium text-slate-700 hover:bg-white/70 hover:text-slate-900 transition-colors whitespace-nowrap hc:text-black hc:hover:bg-slate-100"
          >
            <span className="flex items-center gap-2.5 min-w-0">
              <BookOpen className="w-4 h-4 text-teal-700 hc:text-[#064E3B] shrink-0" />
              <span className="truncate">Voice Command Guide</span>
            </span>
            <span className="font-mono text-[11px] text-slate-500 hc:text-black shrink-0">?</span>
          </button>
        </div>
      </nav>

      {/* Firebase Google Auth + Offline Cache + Clinic & Role Context Switcher */}
      <div className="p-4 border-t border-slate-200/80 hc:border-slate-900 space-y-3 bg-white/45 hc:bg-slate-100">
        <OfflineCacheSidebarControl facilityId={facilityId} />

        {/* Cloud Identity & Firestore Sync Card */}
        <div className="pb-3 border-b border-slate-200/80 hc:border-slate-900 space-y-2">
          {user ? (
            <div className="space-y-2">
              <div className="flex items-center gap-2.5 min-w-0">
                {user.photoURL ? (
                  <img
                    src={user.photoURL}
                    alt={user.displayName ?? 'Signed-in staff'}
                    referrerPolicy="no-referrer"
                    className="w-8 h-8 rounded-full border border-slate-200 shrink-0 object-cover"
                  />
                ) : (
                  <div className="w-8 h-8 rounded-full bg-teal-700 text-white text-xs font-semibold flex items-center justify-center shrink-0">
                    {(user.displayName ?? user.email ?? 'U').slice(0, 1).toUpperCase()}
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-slate-900 truncate">
                    {user.displayName ?? 'Clinic Staff'}
                  </p>
                  <p className="text-[11px] text-teal-700 flex items-center gap-1 truncate">
                    <Cloud className="w-3 h-3 shrink-0" />
                    <span>Firestore synced · {cloudDrafts.length} drafts</span>
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void signOutUser()}
                className="w-full min-h-[38px] inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors"
              >
                <LogOut className="w-3.5 h-3.5 text-slate-500" />
                <span>Sign out</span>
              </button>
            </div>
          ) : (
            <div className="space-y-1.5">
              <p className="text-[11px] text-slate-600 leading-snug">
                Sign in with Google to sync clinic drafts, configs, and history to Firestore.
              </p>
              <button
                type="button"
                onClick={() => void signInWithGoogle()}
                disabled={!authReady || signingIn}
                className="w-full min-h-[40px] inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-slate-900 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-50 transition-colors"
              >
                <LogIn className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                <span>{signingIn ? 'Signing in…' : 'Sign in with Google'}</span>
              </button>
            </div>
          )}
        </div>

        {snapshot && activeStaff && (
          <>
            <div>
              <label htmlFor="facility-select" className="block text-xs font-medium text-slate-600 mb-1">
                Active Clinic Scope
              </label>
              <select
                id="facility-select"
                value={facilityId}
                onChange={(e) => handleFacilityChange(e.target.value)}
                className="w-full min-h-[38px] px-2.5 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-md"
              >
                {snapshot.facilities.map((fac) => (
                  <option key={fac.id} value={fac.id}>
                    {fac.name} ({fac.facilityCode})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="staff-role-select" className="block text-xs font-medium text-slate-600 mb-1">
                Authenticated Clinic Role
              </label>
              <select
                id="staff-role-select"
                value={activeStaff.id}
                onChange={(e) => handleStaffIdChange(e.target.value)}
                className="w-full min-h-[38px] px-2.5 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-md"
              >
                {snapshot.staff.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.name} · {st.role.replace('_', ' ')}
                  </option>
                ))}
              </select>
            </div>
          </>
        )}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex vg-canvas">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 vg-sidebar z-20">
        {renderSidebarContent()}
      </aside>

      {/* Mobile & Tablet Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/35 backdrop-blur-xs hc:bg-black/70 hc:backdrop-blur-none"
            onClick={() => setMobileNavOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative w-72 max-w-[85vw] vg-sidebar h-full z-50">
            {renderSidebarContent()}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Clean 3-Zone Responsive Top Header Bar */}
        <header className="sticky top-0 z-10 h-14 vg-header px-3 sm:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden min-h-[40px] min-w-[40px] inline-flex items-center justify-center -ml-1 text-slate-600 hover:text-slate-900 rounded-md shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h1 className="text-sm font-semibold text-slate-900 truncate whitespace-nowrap">
              <span className="hidden sm:inline">{activeNavMeta.breadcrumb}</span>
              <span className="sm:hidden">{activeNavMeta.shortTitle}</span>
            </h1>
          </div>

          <div className="hidden xl:flex items-center gap-2 text-xs text-slate-600 whitespace-nowrap truncate">
            {snapshot && activeStaff && (
              <>
                <span className="font-medium text-slate-900">{activeStaff.name}</span>
                <span aria-hidden="true">·</span>
                <span>{activeStaff.role.replace('_', ' ')}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono text-slate-500">{snapshot.facility.facilityCode}</span>
              </>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setDemoVideoOpen(true)}
              aria-label="Watch Product Demo Video"
              title="Watch narrated product walkthrough (3:26)"
              className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center gap-1.5 px-2 sm:px-3 py-1.5 text-xs font-semibold text-teal-900 bg-teal-50/90 border border-teal-200 rounded-lg hover:bg-teal-100 hover:border-teal-600 transition-colors whitespace-nowrap shrink-0 hc:bg-[#E6F4F1] hc:text-black hc:border-2 hc:border-[#064E3B] hc:hover:bg-slate-100"
            >
              <PlayCircle className="w-3.5 h-3.5 text-teal-700 hc:text-[#064E3B] shrink-0" />
              <span className="hidden sm:inline">Watch Demo</span>
            </button>

            <button
              type="button"
              onClick={() => setVoiceGuideOpen(true)}
              aria-label="Open Voice Command Reference"
              title="Voice Command Reference (?)"
              className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center gap-1.5 px-2 sm:px-3 py-1.5 text-xs font-medium text-slate-800 bg-white/80 border border-slate-300/80 rounded-lg hover:bg-white hover:border-teal-600 transition-colors whitespace-nowrap shrink-0 hc:bg-white hc:text-black hc:border-2 hc:border-slate-900 hc:hover:bg-slate-100"
            >
              <BookOpen className="w-3.5 h-3.5 text-teal-700 hc:text-[#064E3B] shrink-0" />
              <span className="hidden sm:inline">Voice Guide</span>
            </button>

            {user ? (
              <button
                type="button"
                onClick={() => void signOutUser()}
                title={`Signed in as ${user.displayName ?? user.email ?? 'Google User'} — Click to sign out`}
                className="min-h-[36px] inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-teal-900 bg-teal-50/80 border border-teal-200 rounded-lg hover:bg-teal-100 transition-colors whitespace-nowrap hc:bg-[#E6F4F1] hc:text-black hc:border-2 hc:border-[#064E3B]"
              >
                <Cloud className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline max-w-[120px] truncate">
                  {user.displayName ?? 'Cloud Synced'}
                </span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void signInWithGoogle()}
                disabled={!authReady || signingIn}
                className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-white/80 border border-slate-300/80 rounded-lg hover:bg-white disabled:opacity-50 transition-colors whitespace-nowrap hc:bg-white hc:text-black hc:border-2 hc:border-slate-900"
              >
                <LogIn className="w-3.5 h-3.5 text-teal-700 hc:text-[#064E3B] shrink-0" />
                <span className="hidden sm:inline">{signingIn ? 'Signing in…' : 'Google Sign-In'}</span>
                <span className="sm:hidden">Sign in</span>
              </button>
            )}

            {activeTab === 'voice' ? (
              <button
                type="button"
                onClick={() => setActiveTab('config')}
                className="min-h-[36px] px-3 py-1.5 text-xs font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800 transition-colors whitespace-nowrap hc:bg-[#064E3B] hc:hover:bg-[#022C22] hc:border-2 hc:border-black"
              >
                <span className="hidden sm:inline">Clinic Economics</span>
                <span className="sm:hidden">Config</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setActiveTab('voice')}
                className="min-h-[36px] px-3 py-1.5 text-xs font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800 transition-colors whitespace-nowrap hc:bg-[#064E3B] hc:hover:bg-[#022C22] hc:border-2 hc:border-black"
              >
                <span className="hidden sm:inline">Open VoiceOps</span>
                <span className="sm:hidden">Voice</span>
              </button>
            )}
          </div>
        </header>

        {/* Viewport Workspace Canvas */}
        <main className="flex-1 p-3 sm:p-5 lg:p-6 max-w-[1360px] w-full mx-auto space-y-4">
          <OfflineStatusBar onRetrySync={() => setSyncNonce((n) => n + 1)} />

          {combinedFirebaseError && !dismissedBanner && (
            <div
              role="alert"
              className="flex items-start justify-between gap-3 p-3.5 rounded-lg border border-amber-200 bg-amber-50 text-xs text-amber-900"
            >
              <div className="flex items-start gap-2 min-w-0">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <span className="break-words">{combinedFirebaseError}</span>
              </div>
              <button
                type="button"
                onClick={() => setDismissedBanner(true)}
                aria-label="Dismiss notification"
                className="text-amber-800 hover:text-amber-950 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {loadError ? (
            <div role="alert" className="p-4 rounded-lg border border-red-200 bg-red-50 text-sm text-red-800">
              {loadError}
            </div>
          ) : loading || !snapshot || !activeStaff ? (
            <div className="bg-white border border-slate-200 rounded-lg p-8 text-sm text-slate-500">
              Loading clinic VoiceOps workspace...
            </div>
          ) : (
            <>
              {activeTab === 'voice' && (
                <LiveVoiceOpsWorkspace
                  snapshot={snapshot}
                  activeStaff={activeStaff}
                  onStateUpdate={setSnapshot}
                  onNavigateTab={setActiveTab}
                  onSwitchStaffRole={handleSwitchStaffRole}
                  queuedVoiceCommand={queuedVoiceCommand}
                  onConsumedQueuedCommand={handleClearQueuedCommand}
                />
              )}
              {activeTab === 'identity' && (
                <IdentityDocumentWorkspace
                  snapshot={snapshot}
                  activeStaff={activeStaff}
                  onStateUpdate={setSnapshot}
                  onOpenPatientHub={(pid) => setHubPatientId(pid)}
                  onUsePatientInVoice={(patient) => void handleUsePatientInVoice(patient)}
                />
              )}
              {activeTab === 'patients' && (
                <PatientsView
                  snapshot={snapshot}
                  activeStaff={activeStaff}
                  onStateUpdate={setSnapshot}
                  onOpenPatientHub={(pid) => setHubPatientId(pid)}
                  onScanPatientId={() => setActiveTab('identity')}
                />
              )}
              {activeTab === 'lab' && (
                <LabPharmacyView
                  snapshot={snapshot}
                  activeStaff={activeStaff}
                  onStateUpdate={setSnapshot}
                />
              )}
              {activeTab === 'approvals' && (
                <ApprovalsFhirView
                  snapshot={snapshot}
                  activeStaff={activeStaff}
                  onStateUpdate={setSnapshot}
                  onSwitchStaffRole={handleSwitchStaffRole}
                />
              )}
              {activeTab === 'agents' && <AgentHealthEvalsView snapshot={snapshot} />}
              {activeTab === 'config' && (
                <ClinicConfigEconomicsView
                  snapshot={snapshot}
                  activeStaff={activeStaff}
                  onStateUpdate={setSnapshot}
                  onSwitchStaffRole={handleSwitchStaffRole}
                  userTheme={userTheme}
                />
              )}
            </>
          )}
        </main>
      </div>

      {/* Canonical Patient Identity Hub Modal */}
      {snapshot && activeStaff && (
        <PatientIdentityHubModal
          isOpen={Boolean(hubPatientId)}
          facilityId={snapshot.facility.id}
          patientId={hubPatientId}
          activeStaff={activeStaff}
          onClose={() => setHubPatientId(null)}
          onStateUpdate={setSnapshot}
          onUseInVoiceOps={(patient) => void handleUsePatientInVoice(patient)}
          onScanNewDocument={() => setActiveTab('identity')}
        />
      )}

      {/* Context-Aware Interactive Voice Command Reference Modal */}
      <VoiceCommandReferenceModal
        isOpen={voiceGuideOpen}
        onClose={() => setVoiceGuideOpen(false)}
        activeTab={activeTab === 'identity' ? 'patients' : activeTab}
        activeStaff={activeStaff}
        availableRoles={snapshot?.staff.map((s) => s.role) ?? []}
        clinicName={snapshot?.facility.name ?? 'VaaniGrid Clinic'}
        defaultLanguage={snapshot?.clinicProfile.defaultLanguage ?? 'hinglish'}
        onTryCommand={handleTryVoiceCommand}
      />

      {/* Narrated Humanized Product Walkthrough Video Modal */}
      <DemoVideoModal
        isOpen={demoVideoOpen}
        onClose={() => setDemoVideoOpen(false)}
        onNavigateTab={(tab) => setActiveTab(tab)}
      />
    </div>
  );
}

export default App;
