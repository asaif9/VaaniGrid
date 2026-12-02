import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Bookmark,
  ChevronDown,
  ChevronUp,
  Sparkles,
  Trash2,
  Volume2,
} from 'lucide-react';
import type { PrioritizedClinicTask } from '../../domain/proactiveEngine';
import type { WorkflowBookmark } from '../../domain/sessionContextManager';
import type { SupportedLanguage } from '../../domain/types';
import { buildDailyClinicVoiceSummary } from '../../domain/voiceOpsEngine';

interface Props {
  facilityName: string;
  language: SupportedLanguage;
  patientCount: number;
  activeAppointmentsCount: number;
  pendingApprovalsCount: number;
  openSpecimensCount: number;
  tasks: PrioritizedClinicTask[];
  bookmarks: WorkflowBookmark[];
  onRunSuggestedCommand: (command: string) => void;
  onResumeBookmark: (bookmark: WorkflowBookmark) => void;
  onRemoveBookmark: (bookmarkId: string) => void;
  onSpeakDailySummary: (summaryText: string) => void;
}

const PRIORITY_STYLE: Record<PrioritizedClinicTask['priority'], string> = {
  URGENT: 'text-rose-800 font-bold hc:text-rose-950',
  HIGH: 'text-amber-800 font-semibold hc:text-black',
  MEDIUM: 'text-sky-800 font-medium hc:text-black',
  LOW: 'text-slate-600 font-medium hc:text-black',
};

export const ProactiveClinicAssistantBar: React.FC<Props> = ({
  facilityName,
  language,
  patientCount,
  activeAppointmentsCount,
  pendingApprovalsCount,
  openSpecimensCount,
  tasks,
  bookmarks,
  onRunSuggestedCommand,
  onResumeBookmark,
  onRemoveBookmark,
  onSpeakDailySummary,
}) => {
  const [expanded, setExpanded] = useState(false);

  const urgentCount = useMemo(
    () => tasks.filter((t) => t.priority === 'URGENT' || t.priority === 'HIGH').length,
    [tasks]
  );

  const dailySummaryText = useMemo(
    () =>
      buildDailyClinicVoiceSummary({
        facilityName,
        patientCount,
        activeAppointmentsCount,
        pendingApprovalsCount,
        openSpecimensCount,
        urgentTasksCount: urgentCount,
        language,
      }),
    [
      facilityName,
      patientCount,
      activeAppointmentsCount,
      pendingApprovalsCount,
      openSpecimensCount,
      urgentCount,
      language,
    ]
  );

  const topTask = tasks[0];

  return (
    <section
      aria-label="Proactive Clinic Intelligence & Workflow Bookmarks"
      className="rounded-xl border border-slate-200/80 bg-white/80 backdrop-blur-sm hc:bg-white hc:border-slate-900 hc:border-2 shadow-xs overflow-hidden"
    >
      {/* Compact Always-Visible Summary Strip */}
      <div className="px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 bg-slate-50/70 hc:bg-slate-100">
        <div className="flex flex-wrap items-center gap-2 min-w-0 text-xs">
          <Sparkles className="w-3.5 h-3.5 text-teal-700 hc:text-black shrink-0" />
          <span className="font-semibold text-slate-900 hc:text-black whitespace-nowrap">
            Proactive Clinic Queue
          </span>
          <span className="text-slate-400" aria-hidden="true">
            ·
          </span>
          <span className="tabular-nums text-slate-700 hc:text-black whitespace-nowrap">
            {urgentCount} urgent/high · {tasks.length} open
          </span>
          {bookmarks.length > 0 && (
            <>
              <span className="hidden sm:inline text-slate-400" aria-hidden="true">
                ·
              </span>
              <span className="inline-flex items-center gap-1 text-teal-800 font-medium hc:text-black whitespace-nowrap">
                <Bookmark className="w-3 h-3" />
                {bookmarks.length} bookmarked
              </span>
            </>
          )}
          {topTask && (
            <span className="hidden lg:inline text-slate-600 hc:text-black truncate max-w-md">
              — Next: <strong className="text-slate-900">{topTask.title}</strong> ({topTask.dueLabel})
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => onSpeakDailySummary(dailySummaryText)}
            className="min-h-8 px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 hc:border-slate-900 hc:text-black"
          >
            <Volume2 className="w-3.5 h-3.5 text-teal-700 hc:text-black" />
            <span>Daily Voice Brief</span>
          </button>
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="min-h-8 px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap shrink-0 hc:border-slate-900 hc:text-black"
          >
            <span>{expanded ? 'Collapse' : 'View Queue'}</span>
            {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Expanded Priority Queue + Workflow Bookmarks */}
      {expanded && (
        <div className="p-3 border-t border-slate-200/70 hc:border-slate-900 space-y-3 bg-white">
          {/* Workflow Bookmarks Row (Switch Patients Safely) */}
          {bookmarks.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 hc:text-black">
                Saved Workflow Bookmarks (Pause & Resume Safely)
              </div>
              <div className="flex flex-wrap gap-2">
                {bookmarks.map((bm) => (
                  <div
                    key={bm.bookmarkId}
                    className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg border border-teal-200 bg-teal-50/50 text-xs hc:border-slate-900 hc:bg-white"
                  >
                    <button
                      type="button"
                      onClick={() => onResumeBookmark(bm)}
                      className="text-left hover:underline font-medium text-slate-900 hc:text-black"
                    >
                      <span>{bm.patientName}</span>{' '}
                      <span className="font-mono text-[11px] text-teal-800 hc:text-black">
                        {bm.vaaniGridPatientId}
                      </span>
                      <span className="text-slate-500 hc:text-slate-800"> · {bm.note}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemoveBookmark(bm.bookmarkId)}
                      aria-label={`Remove bookmark for ${bm.patientName}`}
                      className="p-0.5 text-slate-400 hover:text-rose-700 hc:text-black"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Prioritized Operational Tasks */}
          {tasks.length === 0 ? (
            <p className="text-xs text-slate-600 hc:text-black">
              All operational SLAs, approvals, and inventory thresholds are currently nominal.
            </p>
          ) : (
            <div className="divide-y divide-slate-200/80 hc:divide-slate-900">
              {tasks.slice(0, 6).map((task) => (
                <div
                  key={task.id}
                  className="py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <AlertCircle className="w-3.5 h-3.5 text-slate-500 hc:text-black shrink-0" />
                      <span className={PRIORITY_STYLE[task.priority]}>{task.priority}</span>
                      <span className="text-slate-400" aria-hidden="true">
                        ·
                      </span>
                      <span className="font-semibold text-slate-900 hc:text-black">
                        {task.title}
                      </span>
                      <span className="text-slate-400" aria-hidden="true">
                        ·
                      </span>
                      <span className="text-slate-600 hc:text-black tabular-nums">
                        {task.dueLabel}
                      </span>
                    </div>
                    <p className="text-slate-600 hc:text-black text-[11px]">
                      {task.recommendedAction} · Owner: {task.ownerRole.replace(/_/g, ' ')}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onRunSuggestedCommand(task.suggestedVoiceCommand)}
                    className="min-h-8 px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800 text-[11px] font-medium whitespace-nowrap shrink-0 self-start sm:self-center hc:border-slate-900 hc:bg-white hc:text-black"
                  >
                    Inspect via VoiceOps
                  </button>
                </div>
              ))}
            </div>
          )}

          <p className="text-[11px] text-slate-500 hc:text-slate-800">
            Proactive Clinic Intelligence Agent surfaces recommendations only — never autonomously changes appointments, orders, or records.
          </p>
        </div>
      )}
    </section>
  );
};
