import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  FileText,
  FlaskConical,
  Loader2,
  ScanBarcode,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import {
  getMultimodalPresetsForFacility,
  type MultimodalStage,
  type MultimodalVerificationReport,
} from '../../domain/multimodalIntelligenceEngine';
import type { FacilitySnapshot } from '../../domain/healthOpsStore';
import type { ScopedSessionContext } from '../../domain/sessionContextManager';
import type { SupportedLanguage } from '../../domain/types';
import {
  confirmMultimodalReportApi,
  orchestrateMultimodalApi,
} from '../../services/api';

interface Props {
  facilityId: string;
  actorId: string;
  language: SupportedLanguage;
  currentUtterance: string;
  accessibilityMode?: boolean;
  onStateChange: (
    nextState: FacilitySnapshot,
    nextSessionContext?: ScopedSessionContext | null
  ) => void;
  onSpeakSummary?: (text: string) => void;
}

const STAGES: Array<{ id: MultimodalStage; label: string; hint: string }> = [
  { id: 'SPEAK', label: '1. Speak', hint: 'Voice or typed intent' },
  { id: 'SHOW', label: '2. Show', hint: 'Camera, upload, or barcode' },
  { id: 'CONFIRM', label: '3. Confirm', hint: 'Staff verifies evidence' },
  { id: 'DONE', label: '4. Done', hint: 'Audited & verified' },
];

const PATTERN_LABELS: Record<MultimodalVerificationReport['pattern'], string> = {
  VOICE_ONLY: 'Voice Only',
  IMAGE_ONLY: 'Image Only',
  VOICE_AND_IMAGE: 'Voice + Image',
  VOICE_IMAGE_WORKFLOW: 'Voice + Image + Workflow',
};

function stageIndex(stage: MultimodalStage): number {
  return STAGES.findIndex((s) => s.id === stage);
}

export const MultimodalCaptureTray: React.FC<Props> = ({
  facilityId,
  actorId,
  language,
  currentUtterance,
  accessibilityMode = false,
  onStateChange,
  onSpeakSummary,
}) => {
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeReport, setActiveReport] = useState<MultimodalVerificationReport | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  // Live camera capture state
  const [cameraOpen, setCameraOpen] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const presets = useMemo(() => getMultimodalPresetsForFacility(facilityId), [facilityId]);

  // Reset active report when clinic changes so data never leaks across tenants
  useEffect(() => {
    setActiveReport(null);
    setPreviewUrl(null);
    setError(null);
  }, [facilityId]);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraOpen(false);
  };

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };
  }, []);

  const openCamera = async () => {
    setError(null);
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError('Camera is not available in this browser. Upload an image/PDF or use a sample preset.');
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
        audio: false,
      });
      streamRef.current = stream;
      setCameraOpen(true);
      setExpanded(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => {});
        }
      });
    } catch {
      setError('Camera permission denied or unavailable. Upload an image/PDF or try a test preset.');
    }
  };

  const captureFromCamera = async () => {
    if (!videoRef.current) return;
    const video = videoRef.current;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 960;
    canvas.height = video.videoHeight || 640;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.86);
    stopCamera();
    const base64 = dataUrl.split(',')[1] ?? '';
    await runImageUpload(base64, 'image/jpeg', 'camera-capture.jpg', dataUrl);
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      setError('File exceeds 10 MB limit. Please capture or upload a smaller image/PDF.');
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = String(reader.result ?? '');
      const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : '';
      if (!base64) {
        setError('Could not read uploaded file.');
        return;
      }
      setExpanded(true);
      await runImageUpload(base64, file.type || 'image/jpeg', file.name, dataUrl);
    };
    reader.readAsDataURL(file);
  };

  const runImageUpload = async (
    imageBase64: string,
    mimeType: string,
    fileName: string,
    localPreview: string
  ) => {
    setBusy(true);
    setError(null);
    try {
      const res = await orchestrateMultimodalApi({
        facilityId,
        actorId,
        utterance: currentUtterance,
        language,
        imageBase64,
        mimeType,
        fileName,
      });
      setActiveReport(res.report);
      setPreviewUrl(mimeType.startsWith('image/') ? localPreview : null);
      onStateChange(res.state);
      onSpeakSummary?.(res.report.spokenSummary);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Multimodal image analysis failed.');
    } finally {
      setBusy(false);
    }
  };

  const runPreset = async (presetId: string) => {
    setBusy(true);
    setError(null);
    setExpanded(true);
    try {
      const res = await orchestrateMultimodalApi({
        facilityId,
        actorId,
        language,
        presetId,
      });
      setActiveReport(res.report);
      setPreviewUrl(res.previewDataUrl ?? null);
      onStateChange(res.state);
      onSpeakSummary?.(res.report.spokenSummary);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Multimodal verification failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmReport = async () => {
    if (!activeReport || activeReport.confirmed) return;
    setConfirming(true);
    setError(null);
    try {
      const res = await confirmMultimodalReportApi(activeReport.id, {
        facilityId,
        actorId,
      });
      setActiveReport(res.report);
      onStateChange(res.state, res.sessionContext);
      onSpeakSummary?.(res.report.spokenSummary);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Confirmation failed.');
    } finally {
      setConfirming(false);
    }
  };

  const currentStage: MultimodalStage = activeReport
    ? activeReport.stage
    : currentUtterance.trim().length > 0
      ? 'SHOW'
      : 'SPEAK';
  const activeStageIdx = stageIndex(currentStage);

  const isHardStop =
    activeReport?.sampleVerification?.outcome === 'PATIENT_MISMATCH_STOP';

  return (
    <section
      aria-label="Speak, Show, Confirm, Done Multimodal Operations"
      className="rounded-xl border border-slate-200 bg-white hc:bg-white hc:border-slate-900 hc:border-2 shadow-xs overflow-hidden"
    >
      {/* Compact Header & 4-Stage Progress Rail */}
      <div className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-200/70 hc:border-slate-900 bg-slate-50/70 hc:bg-slate-100">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <Sparkles className="w-4 h-4 text-teal-700 hc:text-black shrink-0" />
          <span
            className={`font-semibold text-slate-900 ${
              accessibilityMode ? 'text-base' : 'text-xs'
            }`}
          >
            Multimodal Ops
          </span>
          <span className="text-slate-400 hc:text-slate-700" aria-hidden="true">
            ·
          </span>
          <ol className="flex flex-wrap items-center gap-1.5 text-[11px] font-medium">
            {STAGES.map((st, idx) => {
              const reached = idx <= activeStageIdx;
              const isCurrent = idx === activeStageIdx;
              return (
                <li
                  key={st.id}
                  className={`flex items-center gap-1 whitespace-nowrap ${
                    isCurrent
                      ? 'text-teal-800 font-semibold hc:text-black hc:underline'
                      : reached
                        ? 'text-slate-700 hc:text-black'
                        : 'text-slate-400 hc:text-slate-600'
                  }`}
                >
                  <span>{st.label}</span>
                  {idx < STAGES.length - 1 && (
                    <span className="text-slate-300 hc:text-slate-500" aria-hidden="true">
                      →
                    </span>
                  )}
                </li>
              );
            })}
          </ol>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => void openCamera()}
            disabled={busy}
            className="min-h-9 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 hc:border-slate-900 hc:text-black"
          >
            <Camera className="w-3.5 h-3.5 text-teal-700 hc:text-black" />
            <span>Show Camera</span>
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={busy}
            className="min-h-9 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 hc:border-slate-900 hc:text-black"
          >
            <Upload className="w-3.5 h-3.5 text-teal-700 hc:text-black" />
            <span>Upload Doc</span>
          </button>
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="min-h-9 px-2.5 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 hc:bg-black hc:text-white"
          >
            <ScanBarcode className="w-3.5 h-3.5" />
            <span>{expanded ? 'Hide Visual Lab' : 'Visual Scenarios (6)'}</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,application/pdf"
            className="hidden"
            onChange={(e) => void handleFileSelected(e)}
          />
        </div>
      </div>

      {/* Live Camera Viewfinder */}
      {cameraOpen && (
        <div className="p-3 bg-slate-950 text-white flex flex-col sm:flex-row items-center gap-3">
          <video
            ref={videoRef}
            playsInline
            muted
            className="w-full sm:w-64 h-44 object-cover rounded-lg border border-slate-700 bg-black"
          />
          <div className="flex-1 space-y-2 text-xs">
            <p className="font-semibold text-white">
              Frame ID card, prescription, lab request, or specimen tube barcode clearly
            </p>
            <p className="text-slate-300">
              Avoid glare over text. Visual captures are staged for staff confirmation and never auto-commit clinical orders.
            </p>
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                onClick={() => void captureFromCamera()}
                className="min-h-10 px-4 py-2 rounded-lg bg-teal-600 hover:bg-teal-500 text-white font-semibold whitespace-nowrap shrink-0"
              >
                Capture & Verify
              </button>
              <button
                type="button"
                onClick={stopCamera}
                className="min-h-10 px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium whitespace-nowrap shrink-0"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 6 Deterministic 1-Tap Multimodal Scenarios */}
      {expanded && (
        <div className="p-3 space-y-2.5 bg-white/60 hc:bg-white">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] font-medium text-slate-600 hc:text-black">
              Test Voice + Camera + Workflow scenarios (facility-scoped, proposal-only until staff confirms):
            </p>
            {busy && (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-700 hc:text-black">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Analyzing visual evidence...
              </span>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {presets.map((preset) => {
              const isDanger = preset.id.includes('mismatch');
              const isSelected = activeReport?.extracted.sourceLabel === preset.payload.sourceLabel;
              return (
                <button
                  key={preset.id}
                  type="button"
                  disabled={busy}
                  onClick={() => void runPreset(preset.id)}
                  className={`text-left p-2.5 rounded-lg border transition-colors min-h-11 ${
                    isSelected
                      ? 'border-teal-600 bg-teal-50/70 hc:border-black hc:bg-slate-100'
                      : isDanger
                        ? 'border-rose-200 bg-rose-50/50 hover:bg-rose-50 hc:border-rose-900 hc:bg-white'
                        : 'border-slate-200 bg-white hover:bg-slate-50 hc:border-slate-900'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900 hc:text-black truncate">
                      {preset.title}
                    </span>
                    {isDanger ? (
                      <ShieldAlert className="w-3.5 h-3.5 text-rose-700 shrink-0" />
                    ) : preset.artifactType === 'SAMPLE_TUBE_BARCODE' ? (
                      <FlaskConical className="w-3.5 h-3.5 text-sky-700 shrink-0" />
                    ) : (
                      <FileText className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                    )}
                  </div>
                  <p className="text-[11px] text-slate-600 hc:text-slate-900 mt-0.5 truncate">
                    {preset.subtitle}
                  </p>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="mx-3 mb-3 px-3 py-2 rounded-lg border border-rose-200 bg-rose-50 text-rose-900 text-xs flex items-center justify-between gap-2 hc:border-rose-900 hc:bg-white"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            aria-label="Dismiss error"
            className="p-1 text-rose-700 hover:text-rose-900"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Active Multimodal Verification Report Card */}
      {activeReport && (
        <div
          className={`p-3.5 border-t ${
            isHardStop
              ? 'border-rose-300 bg-rose-50/60 hc:bg-white hc:border-rose-900'
              : activeReport.confirmed
                ? 'border-emerald-200 bg-emerald-50/40 hc:bg-white hc:border-slate-900'
                : 'border-slate-200 bg-white hc:border-slate-900'
          }`}
        >
          <div className="flex flex-col md:flex-row gap-3.5">
            {previewUrl && (
              <div className="w-full md:w-56 shrink-0">
                <img
                  src={previewUrl}
                  alt={activeReport.extracted.sourceLabel}
                  className="w-full h-32 md:h-36 object-contain rounded-lg border border-slate-200 bg-slate-50 hc:border-slate-900"
                />
                <p className="text-[11px] text-slate-500 hc:text-slate-800 mt-1 truncate">
                  {activeReport.extracted.sourceLabel} · Quality {activeReport.extracted.captureQualityScore}/100
                </p>
              </div>
            )}

            <div className="flex-1 min-w-0 space-y-2.5">
              {/* Top metadata line (Zero-Pill clean typography) */}
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-medium text-slate-600 hc:text-black">
                    <span className="font-semibold text-teal-800 hc:text-black">
                      {PATTERN_LABELS[activeReport.pattern]}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{activeReport.artifactType.replace(/_/g, ' ')}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">{activeReport.id}</span>
                  </div>
                  <p
                    className={`mt-1 font-medium text-slate-900 hc:text-black ${
                      accessibilityMode ? 'text-base leading-relaxed' : 'text-sm leading-snug'
                    }`}
                  >
                    {activeReport.spokenSummary}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setActiveReport(null);
                    setPreviewUrl(null);
                  }}
                  aria-label="Close multimodal verification card"
                  className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 hc:text-black"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Matched Canonical Patient & Pending Items */}
              {activeReport.matchedPatient && (
                <div className="rounded-lg border border-slate-200/90 bg-slate-50/70 px-3 py-2 text-xs space-y-1 hc:bg-white hc:border-slate-900">
                  <div className="flex flex-wrap items-center gap-2 text-slate-900 font-semibold">
                    <span>{activeReport.matchedPatient.fullName}</span>
                    <span className="font-mono text-teal-800 hc:text-black">
                      {activeReport.matchedPatient.vaaniGridPatientId}
                    </span>
                    <span className="text-slate-500 font-normal hc:text-slate-800">
                      DOB {activeReport.matchedPatient.dob} · {activeReport.matchedPatient.phone}
                    </span>
                  </div>
                  {activeReport.pendingItems.length > 0 && (
                    <ul className="space-y-0.5 text-slate-700 hc:text-black">
                      {activeReport.pendingItems.map((item, idx) => (
                        <li key={idx}>• {item}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {/* Sample Barcode Hard-Stop or Match Box */}
              {activeReport.sampleVerification && (
                <div
                  className={`rounded-lg border px-3 py-2 text-xs space-y-1 ${
                    isHardStop
                      ? 'border-rose-300 bg-rose-100/70 text-rose-950 hc:border-rose-900 hc:bg-white'
                      : 'border-sky-200 bg-sky-50/70 text-slate-900 hc:border-slate-900 hc:bg-white'
                  }`}
                >
                  <div className="flex items-center gap-1.5 font-semibold">
                    {isHardStop ? (
                      <AlertTriangle className="w-4 h-4 text-rose-700 shrink-0" />
                    ) : (
                      <ShieldCheck className="w-4 h-4 text-sky-700 shrink-0" />
                    )}
                    <span>
                      Lab Visual Agent · Barcode {activeReport.sampleVerification.barcode} (
                      {activeReport.sampleVerification.outcome.replace(/_/g, ' ')})
                    </span>
                  </div>
                  <p className="text-[11px] opacity-90">
                    {activeReport.sampleVerification.safetyNotice}
                  </p>
                </div>
              )}

              {/* Prescription Draft-Only Safety Guard */}
              {activeReport.prescriptionSafetyGuard && (
                <div className="rounded-lg border border-amber-300 bg-amber-50/70 px-3 py-2 text-xs text-amber-950 space-y-1.5 hc:border-slate-900 hc:bg-white hc:text-black">
                  <div className="font-semibold flex items-center gap-1.5">
                    <ShieldAlert className="w-4 h-4 text-amber-700 hc:text-black shrink-0" />
                    <span>Clinician-Review Draft Only · Auto-Commit Blocked</span>
                  </div>
                  <p className="text-[11px]">{activeReport.prescriptionSafetyGuard.notice}</p>
                  {activeReport.extracted.prescriptionMedicines && (
                    <ul className="divide-y divide-amber-200/70 hc:divide-slate-300">
                      {activeReport.extracted.prescriptionMedicines.map((med, i) => (
                        <li key={i} className="py-1 flex flex-wrap justify-between gap-2">
                          <span className="font-semibold">
                            {med.medicineName} {med.strength ?? ''}
                          </span>
                          <span className="text-slate-700 hc:text-black">
                            {med.instructions} {med.duration ? `· ${med.duration}` : ''}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {/* Lab Report Context Integrity Table */}
              {activeReport.labContextIntegrity && activeReport.extracted.labReportRows && (
                <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-2.5 text-xs space-y-1.5 hc:border-slate-900 hc:bg-white">
                  <div className="font-semibold text-slate-900">
                    Lab Report Source Context Check ·{' '}
                    <span
                      className={
                        activeReport.labContextIntegrity.allRowsComplete
                          ? 'text-emerald-700 hc:text-black'
                          : 'text-rose-700 hc:text-rose-900'
                      }
                    >
                      {activeReport.labContextIntegrity.allRowsComplete
                        ? 'Units, Ref Ranges & Date Preserved'
                        : `${activeReport.labContextIntegrity.incompleteCount} Incomplete Row(s)`}
                    </span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-[11px] tabular-nums">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500 hc:text-black">
                          <th className="py-1 pr-2">Test</th>
                          <th className="py-1 pr-2">Value & Unit</th>
                          <th className="py-1 pr-2">Reference Range</th>
                          <th className="py-1">Date</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200/70">
                        {activeReport.extracted.labReportRows.map((row, idx) => (
                          <tr key={idx}>
                            <td className="py-1 pr-2 font-medium text-slate-900">{row.testName}</td>
                            <td className="py-1 pr-2 font-mono">
                              {row.value} {row.unit || '(missing unit)'}
                            </td>
                            <td className="py-1 pr-2">
                              {row.referenceRange || '(missing range)'}
                            </td>
                            <td className="py-1">{row.reportedDate || '(missing date)'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Lab Request vs Clinic Catalogue Comparison */}
              {activeReport.catalogueComparison && (
                <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-2.5 text-xs space-y-1 hc:border-slate-900 hc:bg-white">
                  <div className="font-semibold text-slate-900">
                    Clinic Catalogue Comparison (Comparison Only — No Auto-Order)
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px]">
                    <span className="text-emerald-800 hc:text-black">
                      Matched ({activeReport.catalogueComparison.matched.length}):{' '}
                      {activeReport.catalogueComparison.matched
                        .map((m) => `${m.canonicalName} [${m.standardCode}]`)
                        .join(', ') || 'None'}
                    </span>
                    {activeReport.catalogueComparison.unmatched.length > 0 && (
                      <span className="text-amber-800 font-semibold hc:text-black">
                        Uncatalogued ({activeReport.catalogueComparison.unmatched.length}):{' '}
                        {activeReport.catalogueComparison.unmatched.join(', ')}
                      </span>
                    )}
                  </div>
                </div>
              )}

              {/* Multi-Agent Delegation Trace (compact single-line items) */}
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600 hc:text-black">
                {activeReport.agentPlan.map((step, idx) => (
                  <span key={idx} className="inline-flex items-center gap-1">
                    <span className="font-semibold text-slate-800 hc:text-black">{step.agent}:</span>
                    <span>{step.action}</span>
                  </span>
                ))}
              </div>

              {/* Action Footer ("Confirm" -> "Done") */}
              <div className="pt-1 flex flex-wrap items-center justify-between gap-2">
                {activeReport.confirmed ? (
                  <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-800 hc:text-black">
                    <CheckCircle2 className="w-4 h-4 text-emerald-700 hc:text-black" />
                    <span>
                      Done · Confirmed by {activeReport.confirmedBy} (Audit {activeReport.auditRef})
                    </span>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={
                      confirming ||
                      activeReport.proposedActionType === 'RECAPTURE_DOCUMENT'
                    }
                    onClick={() => void handleConfirmReport()}
                    className={`min-h-10 px-4 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                      isHardStop
                        ? 'bg-rose-700 hover:bg-rose-800 text-white hc:bg-black'
                        : 'bg-teal-700 hover:bg-teal-800 text-white hc:bg-black'
                    } disabled:opacity-50`}
                  >
                    {confirming ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    )}
                    <span>{activeReport.proposedActionLabel}</span>
                  </button>
                )}

                <span className="text-[11px] text-slate-500 hc:text-slate-800">
                  Zero autonomous writes · Staff confirmation mandatory
                </span>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
