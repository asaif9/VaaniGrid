import React from 'react';
import { Bookmark, History, RotateCcw } from 'lucide-react';
import type {
  FourTypeMemorySummary,
  ScopedSessionContext,
} from '../../domain/sessionContextManager';

interface SessionContextBannerProps {
  context: ScopedSessionContext | null;
  contextResolutionNote?: string;
  memorySummary?: FourTypeMemorySummary;
  onQuickFollowUp: (utterance: string) => void;
  onBookmarkPatient?: () => void;
  onResetContext: () => void;
  busy?: boolean;
}

export const SessionContextBanner = React.memo(function SessionContextBanner({
  context,
  contextResolutionNote,
  memorySummary,
  onQuickFollowUp,
  onBookmarkPatient,
  onResetContext,
  busy = false,
}: SessionContextBannerProps) {
  if (!context && !contextResolutionNote && !memorySummary) return null;

  const hasCandidates = Boolean(context && context.candidatePatients.length > 1);
  const hasActivePatient = Boolean(context?.currentPatientRef);

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/80 px-3.5 py-2.5 text-xs text-slate-700 hc:bg-white hc:border-slate-900 hc:border-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-0.5">
          <History className="h-3.5 w-3.5 shrink-0 text-teal-700 hc:text-black" />
          <span className="font-semibold text-slate-900 hc:text-black">Scoped Session Context</span>
          {context && (
            <span className="truncate text-slate-500 hc:text-black">
              {context.clinicId} · {context.userRole}
              {hasActivePatient
                ? ` · Patient: ${context.currentPatientRef!.fullName} (${context.currentPatientRef!.vaaniGridPatientId})`
                : hasCandidates
                  ? ` · ${context.candidatePatients.length} patient candidates awaiting choice`
                  : ' · Active workflow tracked'}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {hasActivePatient && onBookmarkPatient && (
            <button
              type="button"
              onClick={onBookmarkPatient}
              disabled={busy}
              className="inline-flex min-h-[32px] shrink-0 items-center gap-1 rounded-md border border-teal-200 bg-white px-2 py-1 text-[11px] font-medium text-teal-800 transition-colors hover:bg-teal-50 disabled:opacity-50 whitespace-nowrap hc:border-slate-900 hc:text-black"
            >
              <Bookmark className="h-3 w-3" />
              Save Follow-Up
            </button>
          )}
          {context && (
            <button
              type="button"
              onClick={onResetContext}
              disabled={busy}
              className="inline-flex min-h-[32px] shrink-0 items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-slate-600 transition-colors hover:bg-slate-200/70 hover:text-slate-900 disabled:opacity-50 whitespace-nowrap hc:text-black"
            >
              <RotateCcw className="h-3 w-3" />
              Reset context
            </button>
          )}
        </div>
      </div>

      {/* 4-Type Operational Memory Separation Line */}
      {memorySummary && (
        <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-slate-500 hc:text-slate-900">
          <span>
            <strong className="text-slate-700 hc:text-black">Conversation:</strong>{' '}
            {memorySummary.conversationMemory}
          </span>
          <span aria-hidden="true">·</span>
          <span>
            <strong className="text-slate-700 hc:text-black">Workflow:</strong>{' '}
            {memorySummary.workflowMemory}
          </span>
          <span aria-hidden="true">·</span>
          <span>
            <strong className="text-slate-700 hc:text-black">Prefs:</strong>{' '}
            {memorySummary.userPreferences}
          </span>
          <span aria-hidden="true">·</span>
          <span>
            <strong className="text-slate-700 hc:text-black">Clinic Rules:</strong>{' '}
            {memorySummary.clinicKnowledge}
          </span>
          <span aria-hidden="true">·</span>
          <span className="text-teal-800 font-medium hc:text-black">
            Medical history: FHIR EHR only
          </span>
        </div>
      )}

      {contextResolutionNote && (
        <p className="mt-1.5 text-[11px] font-medium text-teal-800 hc:text-black">
          {contextResolutionNote}
        </p>
      )}

      {context && (hasCandidates || hasActivePatient) && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] text-slate-500 hc:text-black">Natural follow-ups:</span>
          {hasCandidates ? (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() => onQuickFollowUp('the first one')}
                className="min-h-[32px] rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-800 transition-colors hover:border-teal-500 hover:text-teal-800 disabled:opacity-50 hc:border-slate-900 hc:text-black"
              >
                &ldquo;the first one&rdquo;
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => onQuickFollowUp('the second one')}
                className="min-h-[32px] rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-800 transition-colors hover:border-teal-500 hover:text-teal-800 disabled:opacity-50 hc:border-slate-900 hc:text-black"
              >
                &ldquo;the second one&rdquo;
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() => onQuickFollowUp('Actually change that to Friday 11:30 AM')}
                className="min-h-[32px] rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-800 transition-colors hover:border-teal-500 hover:text-teal-800 disabled:opacity-50 hc:border-slate-900 hc:text-black"
              >
                &ldquo;change that to Friday 11:30 AM&rdquo;
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => onQuickFollowUp('The surname is Khan, not Kaur')}
                className="min-h-[32px] rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-800 transition-colors hover:border-teal-500 hover:text-teal-800 disabled:opacity-50 hc:border-slate-900 hc:text-black"
              >
                &ldquo;The surname is Khan, not Kaur&rdquo;
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => onQuickFollowUp('Save this patient for follow-up')}
                className="min-h-[32px] rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-800 transition-colors hover:border-teal-500 hover:text-teal-800 disabled:opacity-50 hc:border-slate-900 hc:text-black"
              >
                &ldquo;Save this patient for follow-up&rdquo;
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
});
