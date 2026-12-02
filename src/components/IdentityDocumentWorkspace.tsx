import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  CreditCard,
  FileCheck2,
  FileUp,
  FlipHorizontal2,
  Mic,
  RefreshCw,
  ScanLine,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  UserPlus,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { FacilitySnapshot } from '../domain/healthOpsStore';
import {
  DOCUMENT_ADAPTER_REGISTRY,
  SAMPLE_IDENTITY_CARDS,
  type CaptureChannel,
  type ExtractedIdentityField,
  type FieldExtractionStatus,
  type IdentityVerificationSession,
  type ImageQualityMetrics,
  type SampleIdentityCardPreset,
} from '../domain/identityDocumentEngine';
import type { FhirPatient, IdentityVerificationTier, StaffMember } from '../domain/types';
import {
  analyzeIdentityDocumentApi,
  commitIdentityRegistrationApi,
  registerAlternativeWithoutIdApi,
} from '../services/api';

interface IdentityDocumentWorkspaceProps {
  snapshot: FacilitySnapshot;
  activeStaff: StaffMember;
  onStateUpdate: (next: FacilitySnapshot) => void;
  onOpenPatientHub: (patientId: string) => void;
  onUsePatientInVoice: (patient: FhirPatient) => void;
}

interface UploadedSideAsset {
  base64: string;
  mimeType: string;
  dataUrl: string;
  fileName: string;
  fileSizeBytes: number;
  quality: ImageQualityMetrics;
}

const VERIFICATION_STEPS: Array<{
  tier: IdentityVerificationTier;
  label: string;
  shortDesc: string;
}> = [
  { tier: 'extracted', label: 'Extracted', shortDesc: 'OCR text read only' },
  { tier: 'format_validated', label: 'Format Validated', shortDesc: 'ID pattern & expiry checked' },
  {
    tier: 'cryptographically_verified',
    label: 'Cryptographically Verified',
    shortDesc: 'Signed QR verified offline',
  },
  { tier: 'staff_confirmed', label: 'Staff Confirmed', shortDesc: 'Verified side-by-side by staff' },
];

const FIELD_STATUS_META: Record<
  FieldExtractionStatus,
  { label: string; colorClass: string }
> = {
  verified: { label: 'Verified (QR)', colorClass: 'text-emerald-700 hc:text-black' },
  user_confirmed: { label: 'User confirmed', colorClass: 'text-teal-800 hc:text-black' },
  extracted: { label: 'Extracted (OCR)', colorClass: 'text-sky-800 hc:text-black' },
  missing: { label: 'Missing', colorClass: 'text-amber-700 hc:text-black' },
  uncertain: { label: 'Uncertain', colorClass: 'text-rose-700 hc:text-black' },
  conflicting: { label: 'Conflicting', colorClass: 'text-red-700 hc:text-black' },
};

async function fileToBase64AndQuality(file: File): Promise<UploadedSideAsset> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not read selected file.'));
    reader.readAsDataURL(file);
  });

  const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;

  // Compute lightweight client-side blur/glare estimate for raster images; PDFs defer to server vision check
  if (file.type === 'application/pdf') {
    return {
      base64,
      mimeType: file.type,
      dataUrl,
      fileName: file.name,
      fileSizeBytes: file.size,
      quality: { blurScore: 86, glareRatio: 0.03, orientationOk: true },
    };
  }

  const quality = await estimateCanvasImageQuality(dataUrl).catch(() => ({
    blurScore: 78,
    glareRatio: 0.08,
    orientationOk: true,
  }));

  return {
    base64,
    mimeType: file.type || 'image/jpeg',
    dataUrl,
    fileName: file.name,
    fileSizeBytes: file.size,
    quality,
  };
}

function estimateCanvasImageQuality(dataUrl: string): Promise<ImageQualityMetrics> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      const targetW = Math.min(320, img.width || 320);
      const targetH = Math.max(120, Math.round(((img.height || 200) / (img.width || 320)) * targetW));
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve({ blurScore: 78, glareRatio: 0.05, orientationOk: true });
        return;
      }
      ctx.drawImage(img, 0, 0, targetW, targetH);
      const { data } = ctx.getImageData(0, 0, targetW, targetH);
      let brightPixels = 0;
      let edgeEnergy = 0;
      const total = targetW * targetH;

      for (let y = 1; y < targetH - 1; y += 2) {
        for (let x = 1; x < targetW - 1; x += 2) {
          const i = (y * targetW + x) * 4;
          const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
          if (lum > 246) brightPixels += 1;
          const right = (y * targetW + (x + 1)) * 4;
          const lumR = 0.299 * data[right] + 0.587 * data[right + 1] + 0.114 * data[right + 2];
          edgeEnergy += Math.abs(lum - lumR);
        }
      }
      const sampled = Math.max(1, total / 4);
      const avgEdge = edgeEnergy / sampled;
      const blurScore = Math.min(98, Math.max(25, Math.round(avgEdge * 4.5 + 32)));
      const glareRatio = Number(Math.min(1, brightPixels / sampled).toFixed(2));
      resolve({
        blurScore,
        glareRatio,
        orientationOk: true,
        resolutionWidth: img.width,
        resolutionHeight: img.height,
      });
    };
    img.onerror = () => reject(new Error('Image decode failed'));
    img.src = dataUrl;
  });
}

export const IdentityDocumentWorkspace: React.FC<IdentityDocumentWorkspaceProps> = ({
  snapshot,
  activeStaff,
  onStateUpdate,
  onOpenPatientHub,
  onUsePatientInVoice,
}) => {
  // DPDP Separate Informed Consent Controls
  const [consentDocProcess, setConsentDocProcess] = useState(true);
  const [consentRegVerify, setConsentRegVerify] = useState(true);
  const [consentExternalHie, setConsentExternalHie] = useState(false);

  // Capture / Upload State
  const [frontAsset, setFrontAsset] = useState<UploadedSideAsset | null>(null);
  const [backAsset, setBackAsset] = useState<UploadedSideAsset | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraSide, setCameraSide] = useState<'front' | 'back'>('front');
  const [cameraFacing, setCameraFacing] = useState<'environment' | 'user'>('environment');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  // Alternative Registration State (Patient Refuses ID)
  const [altModalOpen, setAltModalOpen] = useState(false);
  const [altName, setAltName] = useState('');
  const [altDob, setAltDob] = useState('');
  const [altGender, setAltGender] = useState<'female' | 'male' | 'other'>('female');
  const [altPhone, setAltPhone] = useState('');
  const [altAddress, setAltAddress] = useState('');
  const [altReason, setAltReason] = useState('Patient declined ID card scan — voluntary alternative registration');

  // Analysis & Side-by-Side Verification Session State
  const [activeSession, setActiveSession] = useState<IdentityVerificationSession | null>(null);
  const [rawDocHint, setRawDocHint] = useState<string | undefined>(undefined);
  const [previewSide, setPreviewSide] = useState<'front' | 'back'>('front');
  const [previewZoom, setPreviewZoom] = useState(1);
  const [highlightedFieldKey, setHighlightedFieldKey] = useState<ExtractedIdentityField['key'] | null>(null);

  // Editable Staff-Confirmed Fields
  const [editFullName, setEditFullName] = useState('');
  const [editDob, setEditDob] = useState('');
  const [editGender, setEditGender] = useState<'male' | 'female' | 'other'>('female');
  const [editPhone, setEditPhone] = useState('');
  const [editAddress, setEditAddress] = useState('');
  const [editDocNumber, setEditDocNumber] = useState('');
  const [commitMode, setCommitMode] = useState<'NEW_PATIENT' | 'LINK_EXISTING'>('NEW_PATIENT');
  const [selectedExistingId, setSelectedExistingId] = useState<string>('');
  const [staffConfirmedChecked, setStaffConfirmedChecked] = useState(false);

  // Post-commit receipt
  const [committedReceipt, setCommittedReceipt] = useState<{
    patient: FhirPatient;
    documentRefId?: string;
    maskedIdentifier?: string;
    verificationTier: string;
    readAfterWriteVerified: boolean;
    alternativeRoute?: boolean;
  } | null>(null);

  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Stop camera cleanly on unmount or close
  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraOpen(false);
  }, []);

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  const startCamera = async (side: 'front' | 'back', facing: 'environment' | 'user' = cameraFacing) => {
    setCameraError(null);
    setCameraSide(side);
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError(
        'Camera capture is unavailable in this browser context. Use File Upload or Sample ID cards below.'
      );
      return;
    }
    try {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraOpen(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => {});
        }
      });
    } catch {
      setCameraError(
        'Camera permission was denied or no camera device is attached. Use Drag & Drop Upload or Sample ID fixtures.'
      );
      setCameraOpen(false);
    }
  };

  const captureCameraFrame = async () => {
    const video = videoRef.current;
    if (!video) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 1280;
    canvas.height = video.videoHeight || 720;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.92);
    const base64 = dataUrl.split(',')[1];
    const quality = await estimateCanvasImageQuality(dataUrl).catch(() => ({
      blurScore: 82,
      glareRatio: 0.05,
      orientationOk: true,
    }));
    const asset: UploadedSideAsset = {
      base64,
      mimeType: 'image/jpeg',
      dataUrl,
      fileName: `camera-${cameraSide}-${Date.now()}.jpg`,
      fileSizeBytes: Math.ceil((base64.length * 3) / 4),
      quality,
    };
    if (cameraSide === 'front') {
      setFrontAsset(asset);
    } else {
      setBackAsset(asset);
    }
    stopCamera();
  };

  const populateReviewForm = (session: IdentityVerificationSession, hint?: string) => {
    const getVal = (k: ExtractedIdentityField['key']) =>
      session.fields.find((f) => f.key === k)?.value ?? '';
    setEditFullName(getVal('fullName'));
    setEditDob(getVal('dob'));
    const g = getVal('gender').toLowerCase();
    setEditGender(g === 'male' || g === 'female' || g === 'other' ? g : 'female');
    setEditPhone(getVal('phone'));
    setEditAddress(getVal('address'));
    setEditDocNumber(hint ?? getVal('documentNumber'));
    setPreviewSide('front');
    setPreviewZoom(1);
    setHighlightedFieldKey(null);
    setStaffConfirmedChecked(false);
    setCommittedReceipt(null);

    if (
      session.matchAssessment.recommendedAction === 'LINK_EXISTING_PATIENT' &&
      session.matchAssessment.candidates[0]
    ) {
      setCommitMode('LINK_EXISTING');
      setSelectedExistingId(session.matchAssessment.candidates[0].patient.id);
    } else if (session.matchAssessment.candidates[0]) {
      setCommitMode('NEW_PATIENT');
      setSelectedExistingId(session.matchAssessment.candidates[0].patient.id);
    } else {
      setCommitMode('NEW_PATIENT');
      setSelectedExistingId('');
    }
  };

  const handleAnalyzeSample = async (preset: SampleIdentityCardPreset) => {
    setErrorMsg(null);
    setCommittedReceipt(null);
    if (!consentDocProcess) {
      setErrorMsg(
        'Document processing consent is required before analyzing an ID card. If the patient declines, use "Patient Refuses ID → Alternative Registration".'
      );
      return;
    }
    setBusy(true);
    try {
      const res = await analyzeIdentityDocumentApi({
        facilityId: snapshot.facility.id,
        actorId: activeStaff.id,
        captureChannel: 'SAMPLE_CARD',
        sampleCardId: preset.id,
        consent: {
          documentProcessingConsent: consentDocProcess,
          registrationVerificationConsent: consentRegVerify,
          healthInfoSharingConsent: consentExternalHie,
        },
      });
      onStateUpdate(res.state);
      setActiveSession(res.session);
      setRawDocHint(res.rawDocumentNumberHint);
      populateReviewForm(res.session, res.rawDocumentNumberHint);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Document analysis failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleAnalyzeUploaded = async (channel: CaptureChannel = 'FILE_UPLOAD') => {
    setErrorMsg(null);
    setCommittedReceipt(null);
    if (!frontAsset) {
      setErrorMsg('Please capture or upload the front of the ID card first.');
      return;
    }
    if (!consentDocProcess) {
      setErrorMsg(
        'Patient consent for document processing is required. If declined, use Alternative Registration.'
      );
      return;
    }
    setBusy(true);
    try {
      const res = await analyzeIdentityDocumentApi({
        facilityId: snapshot.facility.id,
        actorId: activeStaff.id,
        captureChannel: frontAsset.mimeType === 'application/pdf' ? 'PDF_UPLOAD' : channel,
        frontImageBase64: frontAsset.base64,
        frontMimeType: frontAsset.mimeType,
        frontPreviewDataUrl: frontAsset.dataUrl,
        backImageBase64: backAsset?.base64,
        backMimeType: backAsset?.mimeType,
        backPreviewDataUrl: backAsset?.dataUrl,
        fileName: frontAsset.fileName,
        fileSizeBytes: frontAsset.fileSizeBytes,
        qualityMetrics: frontAsset.quality,
        consent: {
          documentProcessingConsent: consentDocProcess,
          registrationVerificationConsent: consentRegVerify,
          healthInfoSharingConsent: consentExternalHie,
        },
      });
      onStateUpdate(res.state);
      setActiveSession(res.session);
      setRawDocHint(res.rawDocumentNumberHint);
      populateReviewForm(res.session, res.rawDocumentNumberHint);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to extract ID document fields.');
    } finally {
      setBusy(false);
    }
  };

  const handleFileInput = async (side: 'front' | 'back', file: File | undefined) => {
    if (!file) return;
    setErrorMsg(null);
    try {
      const asset = await fileToBase64AndQuality(file);
      if (side === 'front') setFrontAsset(asset);
      else setBackAsset(asset);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not read uploaded file.');
    }
  };

  const handleCommitRegistration = async () => {
    if (!activeSession) return;
    setErrorMsg(null);
    if (!staffConfirmedChecked) {
      setErrorMsg('Please check the mandatory staff side-by-side confirmation box before committing.');
      return;
    }
    if (!editFullName.trim() || !editDob.trim() || !editPhone.trim()) {
      setErrorMsg('Full Name, Date of Birth, and Mobile Phone are mandatory to register or link a patient.');
      return;
    }
    if (commitMode === 'LINK_EXISTING' && !selectedExistingId) {
      setErrorMsg('Select which existing clinic patient record to link.');
      return;
    }

    setBusy(true);
    try {
      const res = await commitIdentityRegistrationApi({
        sessionId: activeSession.sessionId,
        facilityId: snapshot.facility.id,
        actorId: activeStaff.id,
        staffConfirmed: true,
        mode: commitMode,
        targetPatientId: commitMode === 'LINK_EXISTING' ? selectedExistingId : undefined,
        confirmedFields: {
          fullName: editFullName.trim(),
          dob: editDob.trim(),
          gender: editGender,
          phone: editPhone.trim(),
          address: editAddress.trim() || undefined,
          documentNumber: editDocNumber.trim() || undefined,
          abhaId:
            activeSession.detectedDocumentType === 'ABHA' ? editDocNumber.trim() || undefined : undefined,
        },
        rawDocumentNumberForHash: rawDocHint ?? editDocNumber.trim(),
        healthInfoSharingConsent: consentExternalHie,
      });
      onStateUpdate(res.state);
      setActiveSession(res.session);
      setCommittedReceipt({
        patient: res.patient,
        documentRefId: res.documentReference.fhirResourceId,
        maskedIdentifier: res.documentReference.maskedIdentifier,
        verificationTier: res.documentReference.verificationTier,
        readAfterWriteVerified: res.readAfterWriteVerified,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to commit identity registration.');
    } finally {
      setBusy(false);
    }
  };

  const handleAlternativeRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!altName.trim() || !altDob.trim() || !altPhone.trim()) {
      setErrorMsg('Full name, date of birth, and mobile phone are required for alternative registration.');
      return;
    }
    setBusy(true);
    try {
      const res = await registerAlternativeWithoutIdApi({
        facilityId: snapshot.facility.id,
        actorId: activeStaff.id,
        fullName: altName.trim(),
        dob: altDob.trim(),
        gender: altGender,
        phone: altPhone.trim(),
        address: altAddress.trim() || undefined,
        reason: altReason.trim(),
      });
      onStateUpdate(res.state);
      setAltModalOpen(false);
      setAltName('');
      setAltDob('');
      setAltPhone('');
      setAltAddress('');
      setCommittedReceipt({
        patient: res.patient,
        verificationTier: 'staff_confirmed',
        readAfterWriteVerified: true,
        alternativeRoute: true,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Alternative registration failed.');
    } finally {
      setBusy(false);
    }
  };

  const highlightedRegion = useMemo(() => {
    if (!activeSession || !highlightedFieldKey) return null;
    const f = activeSession.fields.find((fld) => fld.key === highlightedFieldKey);
    if (!f?.sourceRegion) return null;
    if (previewSide === 'front' && f.sourceRegion.side === 'back') return null;
    if (previewSide === 'back' && f.sourceRegion.side !== 'back') return null;
    return f.sourceRegion;
  }, [activeSession, highlightedFieldKey, previewSide]);

  const supportedAdapters = useMemo(
    () =>
      Object.values(DOCUMENT_ADAPTER_REGISTRY).filter((a) => a.type !== 'UNKNOWN'),
    []
  );

  const canAttemptCommit = Boolean(
    activeSession &&
      activeSession.status !== 'COMMITTED' &&
      activeSession.qualityReport.readable &&
      !activeSession.policyAdvisories.expired
  );

  return (
    <div className="space-y-6">
      {/* Top Clinical Safety Boundary Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
            VaaniGrid Identity &amp; Document Agent
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-slate-600">
            Capture or upload patient ID cards to establish demographic identity for{' '}
            <span className="font-medium text-slate-900">{snapshot.facility.name}</span>.
            Identity cards never populate or infer clinical history.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setAltModalOpen((prev) => !prev)}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap hc:border-2 hc:border-black hc:text-black"
          >
            <UserPlus className="w-3.5 h-3.5 text-teal-700" />
            <span>Patient Refuses ID → Alternative Registration</span>
          </button>
        </div>
      </div>

      {/* Explicit Clinical Safety Principle Strip */}
      <div className="vg-subpanel px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-700">
        <div className="flex items-center gap-2 min-w-0">
          <ShieldCheck className="w-4 h-4 text-teal-700 shrink-0" />
          <span>
            <strong className="text-slate-900">Identity Boundary &amp; UIDAI/DPDP Safeguards:</strong>{' '}
            Aadhaar numbers are masked (<span className="font-mono">•••• •••• XXXX</span>) and never retained in full · OCR extraction is never treated as verified identity until staff confirm side-by-side.
          </span>
        </div>
        <span className="font-mono text-[11px] text-slate-500 sm:whitespace-nowrap">
          7 Modular Adapters Active · {snapshot.documentReferences.length} Verified Clinic Docs
        </span>
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="p-3.5 rounded-lg border border-red-200 bg-red-50 text-xs text-red-900 flex items-start justify-between gap-3"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            aria-label="Dismiss error"
            className="text-red-700 hover:text-red-950"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Committed Registration Verified Receipt */}
      {committedReceipt && (
        <section
          role="status"
          className="vg-panel p-5 border-emerald-300 bg-emerald-50/70 hc:bg-white hc:border-2 hc:border-black space-y-3"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <p className="text-xs font-mono font-semibold text-emerald-800 flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                <span>
                  {committedReceipt.alternativeRoute
                    ? 'ALTERNATIVE REGISTRATION COMMITTED (NO ID SCANNED)'
                    : 'CANONICAL IDENTITY REGISTERED & READ-AFTER-WRITE VERIFIED'}
                </span>
              </p>
              <h2 className="text-base font-bold text-slate-900">
                {committedReceipt.patient.fullName} ·{' '}
                <span className="font-mono tabular-nums text-teal-800">
                  {committedReceipt.patient.vaaniGridPatientId}
                </span>
              </h2>
              <p className="text-xs text-slate-700 font-mono">
                {committedReceipt.patient.fhirResourceId}
                {committedReceipt.documentRefId ? ` · ${committedReceipt.documentRefId}` : ''}
                {committedReceipt.maskedIdentifier ? ` · ID ${committedReceipt.maskedIdentifier}` : ''}
                {` · Tier: ${committedReceipt.verificationTier}`}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onOpenPatientHub(committedReceipt.patient.id)}
                className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 whitespace-nowrap"
              >
                <UserCheck className="w-3.5 h-3.5" />
                <span>Open Patient Identity Hub</span>
              </button>
              <button
                type="button"
                onClick={() => onUsePatientInVoice(committedReceipt.patient)}
                className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-slate-900 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
              >
                <Mic className="w-3.5 h-3.5 text-teal-700" />
                <span>Use in Live VoiceOps</span>
              </button>
            </div>
          </div>
          <p className="text-[11px] text-slate-600">
            Canonical reference <span className="font-mono">{committedReceipt.patient.vaaniGridPatientId}</span> is pinned to your VoiceOps session context. Raw ID images and Aadhaar numbers are never forwarded to downstream appointment or lab agents.
          </p>
        </section>
      )}

      {/* Alternative Registration Panel (DPDP Voluntary Non-ID Route) */}
      {altModalOpen && (
        <section className="vg-panel p-5 space-y-4">
          <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Alternative Patient Registration (No ID Card Required)
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Under DPDP Rules &amp; UIDAI voluntary guidelines, patients may decline ID card scanning and register using standard verbal demographics + staff confirmation.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setAltModalOpen(false)}
              aria-label="Close alternative registration"
              className="text-slate-500 hover:text-slate-900"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <form onSubmit={handleAlternativeRegister} className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label htmlFor="alt-name" className="block text-xs font-medium text-slate-700 mb-1">
                Full Name *
              </label>
              <input
                id="alt-name"
                type="text"
                value={altName}
                onChange={(e) => setAltName(e.target.value)}
                placeholder="e.g. Meera Krishnan"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              />
            </div>
            <div>
              <label htmlFor="alt-dob" className="block text-xs font-medium text-slate-700 mb-1">
                Date of Birth *
              </label>
              <input
                id="alt-dob"
                type="date"
                value={altDob}
                onChange={(e) => setAltDob(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white font-mono"
              />
            </div>
            <div>
              <label htmlFor="alt-phone" className="block text-xs font-medium text-slate-700 mb-1">
                Mobile Phone *
              </label>
              <input
                id="alt-phone"
                type="tel"
                value={altPhone}
                onChange={(e) => setAltPhone(e.target.value)}
                placeholder="+91-9900445566"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white font-mono"
              />
            </div>
            <div>
              <label htmlFor="alt-gender" className="block text-xs font-medium text-slate-700 mb-1">
                Gender *
              </label>
              <select
                id="alt-gender"
                value={altGender}
                onChange={(e) => setAltGender(e.target.value as 'female' | 'male' | 'other')}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="female">Female</option>
                <option value="male">Male</option>
                <option value="other">Other</option>
              </select>
            </div>
            <div>
              <label htmlFor="alt-address" className="block text-xs font-medium text-slate-700 mb-1">
                Address (Optional)
              </label>
              <input
                id="alt-address"
                type="text"
                value={altAddress}
                onChange={(e) => setAltAddress(e.target.value)}
                placeholder="City / locality"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              />
            </div>
            <div>
              <label htmlFor="alt-reason" className="block text-xs font-medium text-slate-700 mb-1">
                Consent Audit Note
              </label>
              <input
                id="alt-reason"
                type="text"
                value={altReason}
                onChange={(e) => setAltReason(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              />
            </div>
            <div className="md:col-span-3 flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setAltModalOpen(false)}
                className="min-h-[38px] px-3.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="min-h-[38px] px-4 py-1.5 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-50"
              >
                Register Without ID &amp; Record Declined Scan Consent
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Step 1: DPDP Consent + Capture / Upload + Sample Fixture Deck */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Left: Consent + Camera / Drag-and-Drop Capture */}
        <section className="xl:col-span-7 vg-panel p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
            <div className="flex items-center gap-2">
              <ScanLine className="w-4 h-4 text-teal-700" />
              <h2 className="text-sm font-bold text-slate-900">
                1. Informed Consent &amp; Document Capture
              </h2>
            </div>
            <span className="text-[11px] font-mono text-slate-500">
              JPEG · PNG · WebP · PDF (≤ 10 MB)
            </span>
          </div>

          {/* Separate DPDP Consent Checkboxes */}
          <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 text-xs">
            <p className="font-semibold text-slate-900">
              DPDP Informed Consent (Recorded separately per purpose)
            </p>
            <label className="flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={consentDocProcess}
                onChange={(e) => setConsentDocProcess(e.target.checked)}
                className="mt-0.5 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
              />
              <span className="text-slate-700">
                <strong className="text-slate-900">Document Processing Consent:</strong> Patient consents to scanning this ID card to pre-fill registration demographics (Aadhaar retained masked only).
              </span>
            </label>
            <label className="flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={consentRegVerify}
                onChange={(e) => setConsentRegVerify(e.target.checked)}
                className="mt-0.5 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
              />
              <span className="text-slate-700">
                <strong className="text-slate-900">Registration Verification Consent:</strong> Patient consents to linking this clinic&apos;s verified demographic profile to canonical <span className="font-mono">VG-PAT</span> ID.
              </span>
            </label>
            <label className="flex items-start gap-2.5 cursor-pointer pt-1 border-t border-slate-200/80">
              <input
                type="checkbox"
                checked={consentExternalHie}
                onChange={(e) => setConsentExternalHie(e.target.checked)}
                className="mt-0.5 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
              />
              <span className="text-slate-600">
                <strong className="text-slate-800">Optional Separate ABDM Health-Info Exchange Consent:</strong>{' '}
                Unchecked by default — only enable if patient separately requests external clinical record fetch.
              </span>
            </label>
          </div>

          {/* Live Camera Viewport (when opened) */}
          {cameraError && (
            <div className="p-3 rounded-lg border border-amber-200 bg-amber-50 text-xs text-amber-900">
              {cameraError}
            </div>
          )}

          {cameraOpen && (
            <div className="rounded-xl border border-slate-300 bg-slate-950 overflow-hidden space-y-2 p-3">
              <div className="flex items-center justify-between text-xs text-slate-200">
                <span className="font-mono">
                  Live Camera · Capturing {cameraSide.toUpperCase()} side — hold card steady inside frame
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const nextFacing = cameraFacing === 'environment' ? 'user' : 'environment';
                      setCameraFacing(nextFacing);
                      void startCamera(cameraSide, nextFacing);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-xs"
                  >
                    <FlipHorizontal2 className="w-3.5 h-3.5" />
                    <span>Flip</span>
                  </button>
                  <button
                    type="button"
                    onClick={stopCamera}
                    className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-xs"
                  >
                    Close
                  </button>
                </div>
              </div>
              <div className="relative aspect-[16/10] bg-black rounded-lg overflow-hidden">
                <video ref={videoRef} autoPlay playsInline muted className="w-full h-full object-cover" />
                <div className="pointer-events-none absolute inset-6 border-2 border-dashed border-teal-400/90 rounded-xl" />
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => void captureCameraFrame()}
                  className="min-h-[40px] inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-teal-600 rounded-lg hover:bg-teal-500"
                >
                  <Camera className="w-4 h-4" />
                  <span>Capture {cameraSide.toUpperCase()} Frame</span>
                </button>
              </div>
            </div>
          )}

          {/* Front & Back Side Capture/Upload Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* Front Side Slot */}
            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                void handleFileInput('front', e.dataTransfer.files?.[0]);
              }}
              className="rounded-lg border border-dashed border-slate-300 bg-white/80 p-3.5 space-y-2.5"
            >
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-900">Front Side (Required)</span>
                {frontAsset && (
                  <button
                    type="button"
                    onClick={() => setFrontAsset(null)}
                    className="text-[11px] text-slate-500 hover:text-red-700"
                  >
                    Clear
                  </button>
                )}
              </div>
              {frontAsset ? (
                <div className="space-y-1.5">
                  {frontAsset.mimeType === 'application/pdf' ? (
                    <div className="h-24 rounded border border-slate-200 bg-slate-50 flex items-center justify-center text-xs font-mono text-slate-700 px-2 text-center">
                      PDF · {frontAsset.fileName}
                    </div>
                  ) : (
                    <img
                      src={frontAsset.dataUrl}
                      alt="Uploaded ID front preview"
                      className="w-full h-24 object-contain rounded border border-slate-200 bg-slate-50"
                    />
                  )}
                  <p className="text-[11px] font-mono text-slate-500 truncate">
                    {frontAsset.fileName} · Sharpness {frontAsset.quality.blurScore}/100
                  </p>
                </div>
              ) : (
                <p className="text-xs text-slate-500 leading-snug">
                  Drop JPEG/PNG/WebP/PDF here, use live camera, or browse files.
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void startCamera('front')}
                  className="min-h-[36px] inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap"
                >
                  <Camera className="w-3.5 h-3.5 text-teal-700" />
                  <span>Camera</span>
                </button>
                <label className="min-h-[36px] inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer whitespace-nowrap">
                  <FileUp className="w-3.5 h-3.5 text-teal-700" />
                  <span>Upload File</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,application/pdf"
                    className="sr-only"
                    onChange={(e) => void handleFileInput('front', e.target.files?.[0])}
                  />
                </label>
              </div>
            </div>

            {/* Back Side Slot */}
            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                void handleFileInput('back', e.dataTransfer.files?.[0]);
              }}
              className="rounded-lg border border-dashed border-slate-300 bg-white/80 p-3.5 space-y-2.5"
            >
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-900">Back Side (Aadhaar / DL / Voter)</span>
                {backAsset && (
                  <button
                    type="button"
                    onClick={() => setBackAsset(null)}
                    className="text-[11px] text-slate-500 hover:text-red-700"
                  >
                    Clear
                  </button>
                )}
              </div>
              {backAsset ? (
                <div className="space-y-1.5">
                  {backAsset.mimeType === 'application/pdf' ? (
                    <div className="h-24 rounded border border-slate-200 bg-slate-50 flex items-center justify-center text-xs font-mono text-slate-700 px-2 text-center">
                      PDF · {backAsset.fileName}
                    </div>
                  ) : (
                    <img
                      src={backAsset.dataUrl}
                      alt="Uploaded ID back preview"
                      className="w-full h-24 object-contain rounded border border-slate-200 bg-slate-50"
                    />
                  )}
                  <p className="text-[11px] font-mono text-slate-500 truncate">
                    {backAsset.fileName} · Sharpness {backAsset.quality.blurScore}/100
                  </p>
                </div>
              ) : (
                <p className="text-xs text-slate-500 leading-snug">
                  Required for dual-sided IDs carrying address or Secure QR on back.
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void startCamera('back')}
                  className="min-h-[36px] inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap"
                >
                  <Camera className="w-3.5 h-3.5 text-teal-700" />
                  <span>Camera</span>
                </button>
                <label className="min-h-[36px] inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer whitespace-nowrap">
                  <FileUp className="w-3.5 h-3.5 text-teal-700" />
                  <span>Upload Back</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,application/pdf"
                    className="sr-only"
                    onChange={(e) => void handleFileInput('back', e.target.files?.[0])}
                  />
                </label>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <p className="text-[11px] text-slate-500">
              Supported plugins:{' '}
              {supportedAdapters.map((a) => a.displayName).join(' · ')}
            </p>
            <button
              type="button"
              disabled={busy || !frontAsset}
              onClick={() => void handleAnalyzeUploaded('FILE_UPLOAD')}
              className="min-h-[40px] inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap"
            >
              {busy ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <ScanLine className="w-3.5 h-3.5" />}
              <span>{busy ? 'Extracting & Verifying…' : 'Analyze Uploaded ID Card'}</span>
            </button>
          </div>
        </section>

        {/* Right: Quick Synthetic Sample & Failure-Case Fixtures */}
        <section className="xl:col-span-5 vg-panel p-5 space-y-3.5">
          <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-3">
            <div className="flex items-center gap-2">
              <CreditCard className="w-4 h-4 text-teal-700" />
              <h2 className="text-sm font-bold text-slate-900">
                Sample ID Cards &amp; Edge-Case Fixtures
              </h2>
            </div>
            <span className="font-mono text-[11px] text-slate-500">1-Click Test</span>
          </div>
          <p className="text-xs text-slate-600">
            Test standard extraction, signed Aadhaar QR, duplicate/ambiguous clinic matching, missing DOB, glare/blur rejection, and tamper detection immediately.
          </p>
          <div className="space-y-2">
            {SAMPLE_IDENTITY_CARDS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                disabled={busy}
                onClick={() => void handleAnalyzeSample(preset)}
                className="w-full text-left p-3 rounded-lg border border-slate-200 bg-white/80 hover:border-teal-600 hover:bg-white transition-colors disabled:opacity-50"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-900">{preset.label}</span>
                  <span
                    className={`font-mono text-[11px] font-medium whitespace-nowrap ${
                      preset.category === 'QUALITY_EDGE'
                        ? 'text-amber-700'
                        : preset.category === 'MATCH_CONFLICT'
                          ? 'text-sky-800'
                          : 'text-teal-800'
                    }`}
                  >
                    {preset.badgeText}
                  </span>
                </div>
                <p className="text-[11px] text-slate-600 mt-0.5 leading-snug">{preset.description}</p>
              </button>
            ))}
          </div>
        </section>
      </div>

      {/* Step 2 & 3: Side-by-Side Document Preview, Extracted Field Review & Registration Proposal */}
      {activeSession && (
        <section className="vg-panel p-5 space-y-5">
          {/* Session Header & Verification Tier Progression */}
          <div className="flex flex-col gap-3 border-b border-slate-200 pb-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
                  <span className="font-semibold text-slate-900">
                    {activeSession.documentDisplayName}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="text-slate-600">{activeSession.captureChannel}</span>
                  <span aria-hidden="true">·</span>
                  <span
                    className={`font-semibold ${
                      activeSession.status === 'COMMITTED'
                        ? 'text-emerald-700'
                        : activeSession.status === 'REVIEW_REQUIRED'
                          ? 'text-teal-800'
                          : 'text-rose-700'
                    }`}
                  >
                    {activeSession.status.replace(/_/g, ' ')}
                  </span>
                </div>
                <h2 className="text-base font-bold text-slate-900 mt-1">
                  2. Side-by-Side Document Review &amp; Field Verification
                </h2>
              </div>
              <div className="text-right font-mono text-[11px] text-slate-500">
                <div>Session {activeSession.sessionId}</div>
                <div>{activeSession.qrVerificationDetail}</div>
              </div>
            </div>

            {/* Explicit Verification Tier Progression (OCR != Verified Identity) */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
              {VERIFICATION_STEPS.map((step, idx) => {
                const orderMap: Record<IdentityVerificationTier, number> = {
                  unverified: -1,
                  extracted: 0,
                  format_validated: 1,
                  cryptographically_verified: 2,
                  authority_verified: 2,
                  staff_confirmed: 3,
                };
                const currentIdx = orderMap[activeSession.verificationTier] ?? 0;
                const reached =
                  idx <= currentIdx &&
                  !(step.tier === 'cryptographically_verified' && !activeSession.qrPayloadVerified);
                return (
                  <div
                    key={step.tier}
                    className={`px-3 py-2 rounded-lg border text-xs ${
                      reached
                        ? 'border-teal-300 bg-teal-50/70 text-teal-950 hc:border-2 hc:border-black'
                        : 'border-slate-200 bg-slate-50/60 text-slate-500'
                    }`}
                  >
                    <p className="font-mono text-[11px] font-semibold">
                      Tier {idx + 1} · {step.label}
                    </p>
                    <p className="text-[11px] mt-0.5">{step.shortDesc}</p>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Quality Gate & Policy Warnings */}
          {(activeSession.qualityReport.issues.length > 0 ||
            activeSession.policyAdvisories.advisories.length > 0) && (
            <div
              role="alert"
              className={`rounded-lg border p-4 space-y-2 text-xs ${
                !activeSession.qualityReport.readable || activeSession.policyAdvisories.expired
                  ? 'border-rose-200 bg-rose-50 text-rose-950'
                  : 'border-amber-200 bg-amber-50 text-amber-950'
              }`}
            >
              <p className="font-semibold flex items-center gap-1.5">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                <span>
                  {!activeSession.qualityReport.readable
                    ? 'Document Quality / Tamper Gate Blocked Auto-Registration — Recapture Required'
                    : activeSession.policyAdvisories.expired
                      ? 'Expired Identity Document — Cannot Register Without Valid ID'
                      : 'Document Verification Advisories'}
                </span>
              </p>
              <ul className="list-disc pl-5 space-y-1">
                {activeSession.qualityReport.issues.map((issue) => (
                  <li key={issue.code}>
                    <strong>{issue.message}</strong> — {issue.guidance}
                  </li>
                ))}
                {activeSession.policyAdvisories.advisories.map((adv, idx) => (
                  <li key={idx}>{adv}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Side-by-Side Split: Document Preview (Left) + Extracted Fields & Inline Edits (Right) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left: Uploaded Document Preview with Highlighted Source Region */}
            <div className="lg:col-span-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="inline-flex rounded-lg bg-slate-100 p-0.5 border border-slate-200">
                  <button
                    type="button"
                    onClick={() => setPreviewSide('front')}
                    className={`px-3 py-1 text-xs font-medium rounded-md ${
                      previewSide === 'front' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                    }`}
                  >
                    Front Side
                  </button>
                  <button
                    type="button"
                    disabled={!activeSession.backPreviewDataUrl}
                    onClick={() => setPreviewSide('back')}
                    className={`px-3 py-1 text-xs font-medium rounded-md disabled:opacity-40 ${
                      previewSide === 'back' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                    }`}
                  >
                    Back Side {!activeSession.backPreviewDataUrl ? '(None)' : ''}
                  </button>
                </div>
                <div className="inline-flex items-center gap-1">
                  <button
                    type="button"
                    aria-label="Zoom out preview"
                    onClick={() => setPreviewZoom((z) => Math.max(1, Number((z - 0.2).toFixed(1))))}
                    className="p-1.5 rounded border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                  >
                    <ZoomOut className="w-3.5 h-3.5" />
                  </button>
                  <span className="font-mono text-[11px] tabular-nums text-slate-600 w-10 text-center">
                    {Math.round(previewZoom * 100)}%
                  </span>
                  <button
                    type="button"
                    aria-label="Zoom in preview"
                    onClick={() => setPreviewZoom((z) => Math.min(1.8, Number((z + 0.2).toFixed(1))))}
                    className="p-1.5 rounded border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                  >
                    <ZoomIn className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="rounded-xl border border-slate-300 bg-slate-100 p-3 overflow-auto">
                <div
                  className="relative mx-auto transition-transform origin-top-left"
                  style={{ transform: `scale(${previewZoom})`, width: '100%' }}
                >
                  {(previewSide === 'front'
                    ? activeSession.frontPreviewDataUrl
                    : activeSession.backPreviewDataUrl) ? (
                    <img
                      src={
                        previewSide === 'front'
                          ? activeSession.frontPreviewDataUrl
                          : activeSession.backPreviewDataUrl
                      }
                      alt={`${activeSession.documentDisplayName} ${previewSide} side`}
                      className="w-full rounded-lg border border-slate-200 bg-white block"
                    />
                  ) : (
                    <div className="h-48 flex items-center justify-center text-xs text-slate-500">
                      No preview available for this side.
                    </div>
                  )}

                  {highlightedRegion && (
                    <div
                      aria-label={`Highlighted region: ${highlightedRegion.label}`}
                      className="pointer-events-none absolute border-2 border-teal-600 bg-teal-400/20 rounded"
                      style={{
                        left: `${highlightedRegion.x}%`,
                        top: `${highlightedRegion.y}%`,
                        width: `${highlightedRegion.w}%`,
                        height: `${highlightedRegion.h}%`,
                      }}
                    />
                  )}
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-[11px] text-slate-600 space-y-1">
                <div className="flex items-center justify-between font-mono">
                  <span>Quality Score: {activeSession.qualityReport.overallScore}/100</span>
                  <span>Blur: {activeSession.qualityReport.blurScore}/100</span>
                </div>
                <p>
                  Hover or focus any extracted field on the right to highlight its source region on the card.
                  {activeSession.detectedDocumentType === 'AADHAAR'
                    ? ' First 8 digits of Aadhaar are visually masked by UIDAI policy.'
                    : ''}
                </p>
              </div>
            </div>

            {/* Right: Extracted Fields with Explicit Statuses + Inline Correction */}
            <div className="lg:col-span-7 space-y-4">
              <div className="overflow-x-auto border border-slate-200 rounded-lg">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                      <th className="py-2 px-3 font-medium">Field</th>
                      <th className="py-2 px-3 font-medium">Extracted / Staff Value</th>
                      <th className="py-2 px-3 font-medium">Status &amp; Evidence</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {activeSession.fields.map((field) => {
                      const statusMeta = FIELD_STATUS_META[field.status];
                      return (
                        <tr
                          key={field.key}
                          onMouseEnter={() => {
                            setHighlightedFieldKey(field.key);
                            if (field.sourceRegion?.side === 'back' && activeSession.backPreviewDataUrl) {
                              setPreviewSide('back');
                            } else if (field.sourceRegion?.side === 'front') {
                              setPreviewSide('front');
                            }
                          }}
                          className={`transition-colors ${
                            highlightedFieldKey === field.key ? 'bg-teal-50/50' : 'hover:bg-slate-50/70'
                          }`}
                        >
                          <td className="py-2.5 px-3 align-top">
                            <div className="font-semibold text-slate-900">{field.label}</div>
                            <div className="font-mono text-[10px] text-slate-500">
                              {field.sourceSide} · {Math.round(field.confidence * 100)}%
                            </div>
                          </td>
                          <td className="py-2.5 px-3 align-top">
                            {field.key === 'fullName' ? (
                              <input
                                type="text"
                                aria-label="Confirm full name"
                                value={editFullName}
                                onChange={(e) => setEditFullName(e.target.value)}
                                placeholder="Enter verified full name"
                                className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white"
                              />
                            ) : field.key === 'dob' ? (
                              <input
                                type="date"
                                aria-label="Confirm date of birth"
                                value={editDob}
                                onChange={(e) => setEditDob(e.target.value)}
                                className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white font-mono"
                              />
                            ) : field.key === 'gender' ? (
                              <select
                                aria-label="Confirm gender"
                                value={editGender}
                                onChange={(e) =>
                                  setEditGender(e.target.value as 'male' | 'female' | 'other')
                                }
                                className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white"
                              >
                                <option value="female">Female</option>
                                <option value="male">Male</option>
                                <option value="other">Other</option>
                              </select>
                            ) : field.key === 'phone' ? (
                              <input
                                type="tel"
                                aria-label="Confirm mobile phone"
                                value={editPhone}
                                onChange={(e) => setEditPhone(e.target.value)}
                                placeholder="+91-98XXXXXXXX (ask patient)"
                                className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white font-mono"
                              />
                            ) : field.key === 'address' ? (
                              <input
                                type="text"
                                aria-label="Confirm address"
                                value={editAddress}
                                onChange={(e) => setEditAddress(e.target.value)}
                                placeholder="Address from back side"
                                className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white"
                              />
                            ) : field.key === 'documentNumber' ? (
                              <input
                                type="text"
                                aria-label="Document identifier"
                                value={editDocNumber}
                                readOnly={activeSession.detectedDocumentType === 'AADHAAR'}
                                onChange={(e) => setEditDocNumber(e.target.value)}
                                className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-slate-50 font-mono"
                              />
                            ) : (
                              <span className="font-mono text-slate-700">
                                {field.maskedDisplayValue ?? field.value ?? '—'}
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 align-top">
                            <div className={`font-mono font-semibold ${statusMeta.colorClass}`}>
                              {statusMeta.label}
                            </div>
                            <p className="text-[11px] text-slate-500 mt-0.5 leading-snug">
                              {field.conflictDetail ?? field.verificationEvidence}
                            </p>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Step 3: Existing Clinic Match / Conflict Comparison & Non-Committing Proposal */}
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                    <FileCheck2 className="w-4 h-4 text-teal-700" />
                    <span>3. Clinic Duplicate / Identity Matching &amp; Registration Proposal</span>
                  </h3>
                  <span
                    className={`font-mono text-[11px] font-semibold ${
                      activeSession.matchAssessment.outcome === 'NO_MATCH'
                        ? 'text-teal-800'
                        : activeSession.matchAssessment.outcome === 'CONFLICTING_DETAILS' ||
                            activeSession.matchAssessment.outcome === 'MULTIPLE_MATCHES'
                          ? 'text-amber-800'
                          : 'text-sky-800'
                    }`}
                  >
                    {activeSession.matchAssessment.outcome.replace(/_/g, ' ')}
                  </span>
                </div>

                <p className="text-xs text-slate-700">{activeSession.matchAssessment.summary}</p>

                {activeSession.matchAssessment.candidates.length > 0 && (
                  <div className="space-y-2">
                    {activeSession.matchAssessment.candidates.map((cand) => (
                      <label
                        key={cand.patient.id}
                        className={`block p-3 rounded-lg border cursor-pointer text-xs ${
                          commitMode === 'LINK_EXISTING' && selectedExistingId === cand.patient.id
                            ? 'border-teal-600 bg-teal-50/60'
                            : 'border-slate-200 bg-white'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-start gap-2">
                            <input
                              type="radio"
                              name="identity-match-choice"
                              checked={
                                commitMode === 'LINK_EXISTING' &&
                                selectedExistingId === cand.patient.id
                              }
                              onChange={() => {
                                setCommitMode('LINK_EXISTING');
                                setSelectedExistingId(cand.patient.id);
                              }}
                              className="mt-0.5 text-teal-700"
                            />
                            <div>
                              <p className="font-semibold text-slate-900">
                                Link to existing: {cand.patient.fullName} ·{' '}
                                <span className="font-mono text-teal-800">
                                  {cand.patient.vaaniGridPatientId}
                                </span>
                              </p>
                              <p className="text-[11px] text-slate-600 font-mono">
                                DOB {cand.patient.dob} · {cand.patient.phone} · {cand.matchReason}
                              </p>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.preventDefault();
                              onOpenPatientHub(cand.patient.id);
                            }}
                            className="text-[11px] font-medium text-teal-800 hover:underline whitespace-nowrap"
                          >
                            Inspect Hub
                          </button>
                        </div>
                        <div className="mt-2 grid grid-cols-3 gap-2 text-[11px] border-t border-slate-100 pt-2">
                          {cand.fieldComparison.map((fc) => (
                            <div key={fc.field}>
                              <span className="text-slate-500">{fc.field}: </span>
                              <span
                                className={
                                  fc.matches
                                    ? 'font-mono text-emerald-700'
                                    : 'font-mono font-semibold text-rose-700'
                                }
                              >
                                {fc.existingValue}
                              </span>
                            </div>
                          ))}
                        </div>
                      </label>
                    ))}

                    <label
                      className={`flex items-center gap-2 p-2.5 rounded-lg border cursor-pointer text-xs ${
                        commitMode === 'NEW_PATIENT'
                          ? 'border-teal-600 bg-teal-50/60'
                          : 'border-slate-200 bg-white'
                      }`}
                    >
                      <input
                        type="radio"
                        name="identity-match-choice"
                        checked={commitMode === 'NEW_PATIENT'}
                        onChange={() => setCommitMode('NEW_PATIENT')}
                        className="text-teal-700"
                      />
                      <span className="font-medium text-slate-900">
                        Register as a distinct new patient (assign new canonical VG-PAT ID)
                      </span>
                    </label>
                  </div>
                )}

                {/* Mandatory Non-Committing Notice & Staff Read-Back Checkbox */}
                {activeSession.status !== 'COMMITTED' && (
                  <div className="pt-2 border-t border-slate-200 space-y-3">
                    <p className="text-xs font-medium text-slate-800">
                      {activeSession.proposal.notCommittedNotice}
                    </p>
                    <label className="flex items-start gap-2.5 text-xs cursor-pointer">
                      <input
                        type="checkbox"
                        checked={staffConfirmedChecked}
                        disabled={!canAttemptCommit}
                        onChange={(e) => setStaffConfirmedChecked(e.target.checked)}
                        className="mt-0.5 rounded border-slate-300 text-teal-700"
                      />
                      <span className="text-slate-800">
                        I ({activeStaff.name}, {activeStaff.role.replace('_', ' ')}) have compared the uploaded document side-by-side with the patient and confirm these demographic details are accurate.
                      </span>
                    </label>
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setActiveSession(null);
                          setCommittedReceipt(null);
                        }}
                        className="min-h-[38px] px-3.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
                      >
                        Discard Draft
                      </button>
                      <button
                        type="button"
                        disabled={busy || !canAttemptCommit || !staffConfirmedChecked}
                        onClick={() => void handleCommitRegistration()}
                        className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>
                          {commitMode === 'LINK_EXISTING'
                            ? 'Confirm & Link to Existing Patient'
                            : 'Confirm & Submit Registration'}
                        </span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>
      )}
    </div>
  );
};
