import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Mic,
  Play,
  RotateCcw,
  Search,
  ShieldCheck,
  UserCheck,
  X,
} from 'lucide-react';
import type { StaffMember, StaffRole, SupportedLanguage } from '../domain/types';
import {
  getTabCommandSummary,
  getTabVoiceGuide,
  getVoiceCommandsForTab,
  isRolePermittedForCommand,
  VOICE_REFERENCE_TABS,
  type VoiceCommandCategory,
  type VoiceCommandExample,
  type VoiceReferenceTabId,
} from '../domain/voiceCommandReference';

interface VoiceCommandReferenceModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeTab: VoiceReferenceTabId;
  activeStaff: StaffMember | null;
  availableRoles: StaffRole[];
  clinicName: string;
  defaultLanguage: SupportedLanguage;
  onTryCommand: (params: {
    utterance: string;
    language: SupportedLanguage;
    requiredRole?: StaffRole;
  }) => void;
}

const LANGUAGE_OPTIONS: Array<{ id: SupportedLanguage; label: string }> = [
  { id: 'hinglish', label: 'Hinglish' },
  { id: 'english', label: 'English' },
  { id: 'hindi', label: 'Hindi' },
  { id: 'kannada', label: 'Kannada' },
];

const CATEGORY_OPTIONS: Array<{ id: VoiceCommandCategory | 'ALL'; label: string }> = [
  { id: 'ALL', label: 'All operations' },
  { id: 'READ_ONLY', label: 'Read-only' },
  { id: 'CONFIRMATION', label: 'Confirmation' },
  { id: 'CLINICIAN_GATED', label: 'Clinician-gated' },
  { id: 'SESSION_FOLLOWUP', label: 'Follow-ups' },
  { id: 'SAFETY_GUARDRAIL', label: 'Safety guardrails' },
];

function formatRoleLabel(role: StaffRole): string {
  switch (role) {
    case 'RECEPTIONIST':
      return 'Receptionist';
    case 'NURSE':
      return 'Nurse';
    case 'PHARMACIST':
      return 'Pharmacist';
    case 'LAB_TECHNICIAN':
      return 'Lab Tech';
    case 'INVENTORY_MANAGER':
      return 'Inventory Mgr';
    case 'DOCTOR':
      return 'Doctor';
    case 'HOSPITAL_ADMIN':
      return 'Hospital Admin';
  }
}

function getCategoryTextTone(category: VoiceCommandCategory): string {
  switch (category) {
    case 'READ_ONLY':
      return 'text-teal-800';
    case 'CLINICIAN_GATED':
      return 'text-amber-800';
    case 'SAFETY_GUARDRAIL':
      return 'text-rose-700';
    case 'SESSION_FOLLOWUP':
      return 'text-sky-800';
    default:
      return 'text-slate-700';
  }
}

export const VoiceCommandReferenceModal: React.FC<VoiceCommandReferenceModalProps> = (props) => {
  if (!props.isOpen) return null;
  return <VoiceCommandReferenceDialog {...props} />;
};

const VoiceCommandReferenceDialog: React.FC<VoiceCommandReferenceModalProps> = ({
  onClose,
  activeTab,
  activeStaff,
  availableRoles,
  clinicName,
  defaultLanguage,
  onTryCommand,
}) => {
  const [selectedTab, setSelectedTab] = useState<VoiceReferenceTabId | 'ALL'>(activeTab);
  const [language, setLanguage] = useState<SupportedLanguage>(defaultLanguage);
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<VoiceCommandCategory | 'ALL'>('ALL');
  const [myRoleOnly, setMyRoleOnly] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  // Focus close button, lock background scroll, and bind Escape while dialog is mounted
  useEffect(() => {
    const focusTimer = window.setTimeout(() => {
      closeButtonRef.current?.focus();
    }, 20);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, [onClose]);

  const currentRole: StaffRole = activeStaff?.role ?? 'RECEPTIONIST';

  const effectiveTab: VoiceReferenceTabId = selectedTab === 'ALL' ? activeTab : selectedTab;
  const tabGuide = useMemo(() => getTabVoiceGuide(effectiveTab), [effectiveTab]);
  const tabSummary = useMemo(
    () => getTabCommandSummary(effectiveTab, currentRole),
    [effectiveTab, currentRole]
  );

  const commands = useMemo(
    () =>
      getVoiceCommandsForTab({
        tab: effectiveTab,
        includeAllTabs: selectedTab === 'ALL',
        language,
        searchQuery,
        roleFilter: myRoleOnly ? currentRole : 'ALL',
        categoryFilter,
      }),
    [effectiveTab, selectedTab, language, searchQuery, myRoleOnly, currentRole, categoryFilter]
  );

  const handleCopyPhrase = async (cmd: VoiceCommandExample) => {
    const phrase = cmd.examples[language];
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(phrase);
      }
    } catch {
      // Clipboard API may be restricted in iframe sandboxes; still confirm selection visually
    }
    setCopiedId(cmd.id);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedId(null);
    }, 1800);
  };

  const pickSwitchRole = (cmd: VoiceCommandExample): StaffRole => {
    return cmd.allowedRoles.find((r) => availableRoles.includes(r)) ?? cmd.allowedRoles[0];
  };

  const handleTry = (cmd: VoiceCommandExample) => {
    const permitted = isRolePermittedForCommand(cmd, currentRole);
    onTryCommand({
      utterance: cmd.examples[language],
      language,
      requiredRole: permitted ? undefined : pickSwitchRole(cmd),
    });
    onClose();
  };

  const hasActiveFilters =
    searchQuery.trim().length > 0 || categoryFilter !== 'ALL' || myRoleOnly;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/40 backdrop-blur-xs hc:bg-black/75 hc:backdrop-blur-none p-0 sm:p-4"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="voice-reference-modal-title"
        className="w-full sm:max-w-3xl lg:max-w-4xl max-h-[92dvh] sm:max-h-[88vh] vg-modal sm:rounded-2xl rounded-t-2xl flex flex-col overflow-hidden"
      >
        {/* Modal Header */}
        <div className="px-4 sm:px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <Mic className="w-3.5 h-3.5 text-teal-700 shrink-0" />
              <span className="truncate">{clinicName}</span>
              {activeStaff && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="whitespace-nowrap">
                    {activeStaff.name} ({formatRoleLabel(activeStaff.role)})
                  </span>
                </>
              )}
            </div>
            <h2
              id="voice-reference-modal-title"
              className="mt-1 font-display text-lg sm:text-xl font-bold text-slate-900 tracking-tight"
            >
              Voice Command Reference
            </h2>
          </div>

          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Close Voice Command Reference"
            className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Context Tab Bar + Language & Search Toolbar */}
        <div className="px-4 sm:px-6 py-2.5 sm:py-3 bg-slate-50/70 border-b border-slate-200 space-y-2 sm:space-y-3 shrink-0">
          {/* Tab Context Switcher */}
          <div
            className="flex items-center gap-1 overflow-x-auto pb-0.5 -mx-1 px-1"
            role="tablist"
            aria-label="Workspace tabs"
          >
            {VOICE_REFERENCE_TABS.map((tab) => {
              const isSelected = selectedTab === tab.tabId;
              const isCurrentWorkspace = activeTab === tab.tabId;
              return (
                <button
                  key={tab.tabId}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => setSelectedTab(tab.tabId)}
                  className={`min-h-[34px] px-2.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 ${
                    isSelected
                      ? 'bg-teal-700 text-white hc:bg-[#064E3B] hc:border-2 hc:border-black'
                      : 'text-slate-700 hover:bg-slate-200/70 hover:text-slate-900 hc:text-black hc:border hc:border-transparent hc:hover:border-slate-900'
                  }`}
                >
                  {tab.shortTabLabel}
                  {isCurrentWorkspace ? ' · Active' : ''}
                </button>
              );
            })}
            <button
              type="button"
              role="tab"
              aria-selected={selectedTab === 'ALL'}
              onClick={() => setSelectedTab('ALL')}
              className={`min-h-[34px] px-2.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 ${
                selectedTab === 'ALL'
                  ? 'bg-teal-700 text-white hc:bg-[#064E3B] hc:border-2 hc:border-black'
                  : 'text-slate-700 hover:bg-slate-200/70 hover:text-slate-900 hc:text-black hc:border hc:border-transparent hc:hover:border-slate-900'
              }`}
            >
              All Tabs
            </button>
          </div>

          {/* Search + Language + Filter Controls */}
          <div className="flex flex-col md:flex-row md:items-center gap-2">
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search voice commands, intents, or phrases..."
                aria-label="Search voice commands"
                className="w-full min-h-[38px] pl-9 pr-3 py-1.5 text-xs text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-700"
              />
            </div>

            <div className="flex items-center justify-between sm:justify-start gap-2 shrink-0 overflow-x-auto">
              {/* Language Segmented Control */}
              <div
                className="inline-flex items-center p-0.5 bg-slate-200/70 rounded-lg shrink-0 hc:bg-white hc:border-2 hc:border-black"
                role="group"
                aria-label="Spoken example language"
              >
                {LANGUAGE_OPTIONS.map((lang) => (
                  <button
                    key={lang.id}
                    type="button"
                    onClick={() => setLanguage(lang.id)}
                    aria-pressed={language === lang.id}
                    className={`min-h-[32px] px-2 sm:px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      language === lang.id
                        ? 'bg-white text-slate-900 shadow-xs hc:bg-[#064E3B] hc:text-white hc:shadow-none'
                        : 'text-slate-600 hover:text-slate-900 hc:text-black hc:hover:bg-slate-100'
                    }`}
                  >
                    {lang.label}
                  </button>
                ))}
              </div>

              {/* My Role Only Filter */}
              <button
                type="button"
                onClick={() => setMyRoleOnly((prev) => !prev)}
                aria-pressed={myRoleOnly}
                className={`min-h-[34px] inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                  myRoleOnly
                    ? 'bg-teal-50 border-teal-600 text-teal-800'
                    : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <UserCheck className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">My role only</span>
                <span className="sm:hidden">My role</span>
              </button>
            </div>
          </div>

          {/* Operation Category Filter Row */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {CATEGORY_OPTIONS.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCategoryFilter(cat.id)}
                aria-pressed={categoryFilter === cat.id}
                className={`min-h-[32px] px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  categoryFilter === cat.id
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-200/60 hover:text-slate-900'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 space-y-4">
          {/* Active Tab Onboarding Brief */}
          <section className="pb-4 border-b border-slate-200 space-y-2">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900">
                {selectedTab === 'ALL'
                  ? 'All VaaniGrid VoiceOps Capabilities'
                  : `Supported Voice Operations — ${tabGuide.tabLabel}`}
              </h3>
              <p className="text-xs font-mono tabular-nums text-slate-500">
                {commands.length} {commands.length === 1 ? 'command' : 'commands'} shown
                {selectedTab !== 'ALL' && (
                  <>
                    {' '}
                    · {tabSummary.permittedForRole}/{tabSummary.totalForTab} for{' '}
                    {formatRoleLabel(currentRole)}
                  </>
                )}
              </p>
            </div>
            <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">
              {selectedTab === 'ALL'
                ? 'Browse every supported clinic voice workflow across patient registration, appointment scheduling, lab coordination, clinician approvals, and clinical safety boundaries.'
                : tabGuide.onboardingSummary}
            </p>
            <p className="text-xs text-slate-500 leading-relaxed">
              <span className="font-medium text-slate-700">Tip:</span>{' '}
              {selectedTab === 'ALL'
                ? 'Select any command below and click "Try in VoiceOps" to load and test it live with your active clinic records.'
                : tabGuide.workflowTip}
            </p>
          </section>

          {/* Command List */}
          {commands.length === 0 ? (
            <div className="py-10 text-center space-y-3">
              <p className="text-sm font-medium text-slate-900">
                No voice commands match your current filters.
              </p>
              <p className="text-xs text-slate-500">
                Clear your search or switch to All Tabs to explore every supported voice operation.
              </p>
              <div className="flex items-center justify-center gap-2 pt-1">
                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setCategoryFilter('ALL');
                      setMyRoleOnly(false);
                    }}
                    className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Reset filters</span>
                  </button>
                )}
                {selectedTab !== 'ALL' && (
                  <button
                    type="button"
                    onClick={() => setSelectedTab('ALL')}
                    className="min-h-[38px] px-3.5 py-2 text-xs font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800 transition-colors"
                  >
                    View all tabs
                  </button>
                )}
              </div>
            </div>
          ) : (
            <ul className="divide-y divide-slate-200" aria-label="Supported voice commands">
              {commands.map((cmd) => {
                const permitted = isRolePermittedForCommand(cmd, currentRole);
                const examplePhrase = cmd.examples[language];
                const isCopied = copiedId === cmd.id;
                const fallbackRole = pickSwitchRole(cmd);

                return (
                  <li key={cmd.id} className="py-4 first:pt-1 last:pb-1 space-y-2.5">
                    <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
                      <div className="min-w-0 space-y-1">
                        <h4 className="text-sm font-semibold text-slate-900">
                          {cmd.title}
                        </h4>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                          <span className={`font-medium ${getCategoryTextTone(cmd.category)}`}>
                            {cmd.categoryLabel}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{cmd.capabilityLabel}</span>
                          <span aria-hidden="true">·</span>
                          {permitted ? (
                            <span className="text-emerald-700 font-medium">
                              Available for {formatRoleLabel(currentRole)}
                            </span>
                          ) : (
                            <span className="text-amber-700 font-medium">
                              Requires {cmd.allowedRoles.map(formatRoleLabel).join(' or ')}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0 pt-0.5">
                        <button
                          type="button"
                          onClick={() => void handleCopyPhrase(cmd)}
                          aria-label={`Copy phrase for ${cmd.title}`}
                          className="min-h-[36px] inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap"
                        >
                          {isCopied ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                              <span className="text-emerald-700">Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                              <span>Copy</span>
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleTry(cmd)}
                          aria-label={`Try ${cmd.title} in VoiceOps`}
                          className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800 transition-colors whitespace-nowrap hc:bg-[#064E3B] hc:hover:bg-[#022C22] hc:border-2 hc:border-black"
                        >
                          <Play className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            {permitted
                              ? 'Try in VoiceOps'
                              : `Switch to ${formatRoleLabel(fallbackRole)} & Try`}
                          </span>
                        </button>
                      </div>
                    </div>

                    <p className="text-xs text-slate-600 leading-relaxed">{cmd.description}</p>

                    <div className="rounded-lg bg-slate-50 border border-slate-200/80 px-3.5 py-2.5 space-y-1">
                      <p className="text-xs sm:text-[13px] font-medium text-slate-900 leading-snug">
                        “{examplePhrase}”
                      </p>
                      <p className="text-[11px] text-slate-500 flex items-start gap-1.5">
                        <ShieldCheck className="w-3.5 h-3.5 text-teal-700 shrink-0 mt-0.5" />
                        <span>{cmd.safetyBehavior}</span>
                      </p>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Compact Single-Line Onboarding Footer (sm+) */}
        <div className="hidden sm:flex px-6 py-3 bg-slate-50 border-t border-slate-200 items-center justify-between gap-4 shrink-0 text-xs text-slate-600">
          <div className="flex items-center gap-2 whitespace-nowrap truncate">
            <span className="font-medium text-slate-800">Voice flow:</span>
            <span>1. Speak or type</span>
            <span aria-hidden="true">·</span>
            <span>2. Review preview</span>
            <span aria-hidden="true">·</span>
            <span>3. Confirm or escalate</span>
          </div>
          <span className="font-mono text-[11px] text-slate-500 whitespace-nowrap shrink-0">
            Press ? to open · Esc to close
          </span>
        </div>
      </div>
    </div>
  );
};
