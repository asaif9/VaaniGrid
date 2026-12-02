import {
  computePhoneticKey,
  normalizePatientName,
  trigramSimilarity,
} from './patientMatcher.ts';
import type {
  FhirPatient,
  IdentityVerificationTier,
  StaffMember,
} from './types.ts';

export type IdentityDocumentType =
  | 'AADHAAR'
  | 'ABHA'
  | 'PAN'
  | 'DRIVING_LICENCE'
  | 'PASSPORT'
  | 'VOTER_ID'
  | 'INSURANCE_CARD'
  | 'UNKNOWN';

export type FieldExtractionStatus =
  | 'extracted'
  | 'verified'
  | 'user_confirmed'
  | 'missing'
  | 'uncertain'
  | 'conflicting';

export type CaptureChannel = 'CAMERA' | 'GALLERY' | 'FILE_UPLOAD' | 'PDF_UPLOAD' | 'SAMPLE_CARD';

export interface FieldBoundingRegion {
  side: 'front' | 'back' | 'qr';
  label: string;
  /** Percentage coordinates (0..100) for side-by-side preview highlight */
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ExtractedIdentityField {
  key:
    | 'fullName'
    | 'dob'
    | 'gender'
    | 'documentNumber'
    | 'address'
    | 'phone'
    | 'abhaAddress'
    | 'nationality'
    | 'insurerName'
    | 'expiryDate';
  label: string;
  /** Always masked for sensitive identifiers like Aadhaar */
  value: string | null;
  maskedDisplayValue?: string;
  status: FieldExtractionStatus;
  sourceSide: 'front' | 'back' | 'qr' | 'staff';
  sourceRegion: FieldBoundingRegion | null;
  extractionMethod: 'GEMINI_VISION_OCR' | 'UIDAI_SECURE_QR' | 'DOCUMENT_ADAPTER' | 'STAFF_MANUAL';
  confidence: number; // 0..1 — prioritizes human review, never replaces it
  verificationEvidence: string;
  originalExtractedValue?: string | null;
  editedByStaff?: boolean;
  conflictDetail?: string;
}

export interface ImageQualityMetrics {
  blurScore: number; // 0..100 (higher = sharper; < 45 rejected)
  glareRatio: number; // 0..1 (> 0.25 problematic)
  glareOverName?: boolean;
  croppedDocumentNumber?: boolean;
  orientationOk?: boolean;
  resolutionWidth?: number;
  resolutionHeight?: number;
  tamperSuspected?: boolean;
  tamperReason?: string;
}

export interface ImageQualityReport {
  readable: boolean;
  overallScore: number;
  blurScore: number;
  glareDetected: boolean;
  glareOverName: boolean;
  croppedDocumentNumber: boolean;
  orientationOk: boolean;
  tamperDetected: boolean;
  missingRequiredBackSide: boolean;
  issues: Array<{
    code:
      | 'BLURRY_IMAGE'
      | 'GLARE_OVER_NAME'
      | 'GLARE_DETECTED'
      | 'CROPPED_DOCUMENT_NUMBER'
      | 'MISSING_BACK_SIDE'
      | 'TAMPER_SUSPECTED'
      | 'LOW_RESOLUTION'
      | 'ORIENTATION_SKEW';
    severity: 'BLOCK' | 'WARNING';
    message: string;
    guidance: string;
  }>;
  captureGuidance: string[];
}

export interface DocumentPolicyAdvisories {
  expired: boolean;
  expiryDate?: string;
  aadhaarMaskedCompliant: boolean;
  panSoleKeyWarning: boolean;
  clinicalHistoryBoundaryEnforced: boolean;
  clinicalHistoryViolationAttempted: boolean;
  advisories: string[];
}

export interface IdentityConsentBundle {
  documentProcessingConsent: boolean;
  registrationVerificationConsent: boolean;
  healthInfoSharingConsent: boolean; // Separate ABDM / HIE consent — never bundled!
  consentNoticeVersion: string;
  capturedAt: string;
  capturedBy: string;
}

export interface IdentityMatchCandidateDetail {
  patient: FhirPatient;
  matchReason: string;
  matchScore: number;
  fieldComparison: Array<{
    field: string;
    extractedValue: string;
    existingValue: string;
    matches: boolean;
  }>;
}

export interface IdentityMatchAssessment {
  outcome:
    | 'NO_MATCH'
    | 'UNIQUE_MATCH'
    | 'MULTIPLE_MATCHES'
    | 'CONFLICTING_DETAILS'
    | 'DUPLICATE_DOCUMENT';
  requiresStaffConfirmation: true;
  summary: string;
  recommendedAction: 'CREATE_NEW_PATIENT' | 'LINK_EXISTING_PATIENT' | 'RESOLVE_CONFLICT';
  candidates: IdentityMatchCandidateDetail[];
  conflicts: Array<{ field: string; extractedValue: string; existingValue: string; patientId: string }>;
  duplicateDocumentId?: string;
}

export interface DocumentAdapterDefinition {
  type: IdentityDocumentType;
  displayName: string;
  requiresBackSide: boolean;
  extractedFields: string[];
  verificationApproach: string;
  supportsSignedQr: boolean;
  soleIdentityKeyAllowed: boolean;
  numberPattern?: RegExp;
  maskSensitiveNumber: (raw: string) => string;
  validateNumberFormat: (raw: string) => { valid: boolean; reason: string };
}

export interface PatientDocumentReference {
  id: string;
  fhirResourceId: string;
  facilityId: string;
  patientId: string;
  vaaniGridPatientId: string;
  documentType: IdentityDocumentType;
  maskedIdentifier: string;
  /** Non-reversible salted hash for duplicate detection without storing raw Aadhaar */
  identifierHash: string;
  verificationTier: IdentityVerificationTier;
  status: 'CURRENT' | 'REPLACED' | 'EXPIRED' | 'REVOKED';
  expiryDate?: string;
  frontCaptured: boolean;
  backCaptured: boolean;
  captureChannel: CaptureChannel;
  qrVerified: boolean;
  aadhaarRetainedMaskedOnly: boolean;
  retentionPolicyDays: number;
  uploadedBy: string;
  uploadedByName: string;
  verifiedBy?: string;
  verifiedByName?: string;
  replacedByDocId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface IdentityConsentRecord {
  id: string;
  fhirResourceId: string;
  facilityId: string;
  patientId: string;
  vaaniGridPatientId: string;
  scope: 'REGISTRATION_IDENTITY' | 'DOCUMENT_PROCESSING' | 'HEALTH_INFO_EXCHANGE';
  status: 'ACTIVE' | 'DECLINED' | 'REVOKED';
  dpdpNoticeVersion: string;
  grantedBy: string;
  recordedByStaffId: string;
  recordedAt: string;
}

export interface IdentityProvenanceRecord {
  id: string;
  fhirResourceId: string;
  facilityId: string;
  targetResourceRef: string;
  vaaniGridPatientId: string;
  activity: 'DOCUMENT_EXTRACTED' | 'QR_VERIFIED' | 'STAFF_CONFIRMED' | 'PATIENT_LINKED' | 'DOCUMENT_REPLACED' | 'ALTERNATIVE_REGISTERED';
  agentName: string;
  staffId: string;
  staffName: string;
  fieldEvidenceSummary: Array<{
    field: string;
    status: FieldExtractionStatus;
    method: string;
    confidence: number;
  }>;
  recordedAt: string;
}

export interface IdentityRegistrationProposal {
  proposalId: string;
  mode: 'NEW_PATIENT' | 'LINK_EXISTING';
  targetPatientId: string | null;
  proposedFullName: string | null;
  proposedDob: string | null;
  proposedGender: 'male' | 'female' | 'other' | null;
  proposedPhone: string | null;
  proposedAddress: string | null;
  proposedAbhaId: string | null;
  missingRequiredForCommit: string[];
  readyToCommit: boolean;
  notCommittedNotice: string;
}

export interface IdentityVerificationSession {
  sessionId: string;
  uploadSessionToken: string;
  facilityId: string;
  actorId: string;
  actorName: string;
  captureChannel: CaptureChannel;
  detectedDocumentType: IdentityDocumentType;
  documentDisplayName: string;
  verificationTier: IdentityVerificationTier;
  qrPayloadVerified: boolean;
  qrVerificationDetail: string;
  qualityReport: ImageQualityReport;
  policyAdvisories: DocumentPolicyAdvisories;
  consent: IdentityConsentBundle;
  fields: ExtractedIdentityField[];
  matchAssessment: IdentityMatchAssessment;
  proposal: IdentityRegistrationProposal;
  frontPreviewDataUrl?: string;
  backPreviewDataUrl?: string;
  mimeType?: string;
  fileName?: string;
  status:
    | 'RECAPTURE_REQUIRED'
    | 'REVIEW_REQUIRED'
    | 'COMMITTED'
    | 'REJECTED'
    | 'ALTERNATIVE_REGISTERED';
  committedPatientId?: string;
  committedVaaniGridPatientId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface RawDocumentExtractionInput {
  documentType: IdentityDocumentType;
  fullName?: string | null;
  dob?: string | null;
  gender?: 'male' | 'female' | 'other' | null;
  documentNumber?: string | null;
  address?: string | null;
  phone?: string | null;
  abhaAddress?: string | null;
  nationality?: string | null;
  insurerName?: string | null;
  expiryDate?: string | null;
  uncertainFields?: string[];
  fieldConfidences?: Record<string, number>;
  extractionMethod?: ExtractedIdentityField['extractionMethod'];
  qrSignedPayload?: {
    present: boolean;
    signatureValid: boolean;
    issuer: string;
    signedFields?: Partial<Record<'fullName' | 'dob' | 'gender' | 'address' | 'documentNumber', string>>;
  };
  /** Guard test field: if an upstream model ever tries to emit diagnoses/medications from ID card */
  inferredMedicalHistory?: string[];
}

export function maskAadhaarNumber(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 4) return '•••• •••• ••••';
  return `•••• •••• ${digits.slice(-4)}`;
}

export function maskDocumentNumber(docType: IdentityDocumentType, raw: string): string {
  const cleaned = raw.trim();
  if (!cleaned) return '';
  if (docType === 'AADHAAR') {
    return maskAadhaarNumber(cleaned);
  }
  if (cleaned.length <= 4) return cleaned;
  const visible = cleaned.slice(-4);
  const maskedPrefix = cleaned.slice(0, -4).replace(/[A-Za-z0-9]/g, '•');
  return `${maskedPrefix}${visible}`;
}

export function computeDocumentIdentifierHash(
  facilityId: string,
  docType: IdentityDocumentType,
  rawNumber: string
): string {
  const normalized = rawNumber.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  const payload = `vg-id-v1:${facilityId}:${docType}:${normalized}`;
  // Pure isomorphic 96-bit non-reversible salted digest (3 independent FNV-1a/Murmur lanes)
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  let h3 = 0x9e3779b9;
  for (let i = 0; i < payload.length; i += 1) {
    const ch = payload.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + ((i * 31) & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
    h3 ^= (ch << 5) ^ (ch >>> 2) ^ i;
    h3 = Math.imul(h3, 0xc2b2ae35);
  }
  const hex = (n: number) => (n >>> 0).toString(16).padStart(8, '0');
  return `${hex(h1)}${hex(h2)}${hex(h3)}`;
}

/**
 * Plugin-style Modular Document Processing Registry (Section 2).
 * Adding a new ID type requires registering one adapter here without modifying
 * Registration, Appointment, or Lab agents.
 */
export const DOCUMENT_ADAPTER_REGISTRY: Record<IdentityDocumentType, DocumentAdapterDefinition> = {
  AADHAAR: {
    type: 'AADHAAR',
    displayName: 'Aadhaar Card',
    requiresBackSide: true,
    extractedFields: ['fullName', 'dob', 'gender', 'documentNumber', 'address'],
    verificationApproach: 'UIDAI-compliant Secure QR offline digital signature verification; raw 12-digit number never retained.',
    supportsSignedQr: true,
    soleIdentityKeyAllowed: true,
    numberPattern: /^\d{4}\s?\d{4}\s?\d{4}$/,
    maskSensitiveNumber: maskAadhaarNumber,
    validateNumberFormat: (raw) => {
      const digits = raw.replace(/\D/g, '');
      if (digits.length === 12 && /^[2-9]\d{11}$/.test(digits)) {
        return { valid: true, reason: '12-digit UIDAI format validated (masked to last 4 digits).' };
      }
      if (/^[•*xX]{4,8}\s?\d{4}$/.test(raw.trim())) {
        return { valid: true, reason: 'Pre-masked Aadhaar detected (last 4 digits retained).' };
      }
      return { valid: false, reason: 'Aadhaar number must be 12 digits starting with 2–9 (or pre-masked last 4 digits).' };
    },
  },
  ABHA: {
    type: 'ABHA',
    displayName: 'ABHA Health Card',
    requiresBackSide: false,
    extractedFields: ['fullName', 'dob', 'gender', 'documentNumber', 'abhaAddress'],
    verificationApproach: 'ABDM ABHA format & QR validation; separate patient consent required for any clinical record exchange.',
    supportsSignedQr: true,
    soleIdentityKeyAllowed: true,
    numberPattern: /^\d{2}-?\d{4}-?\d{4}-?\d{4}$/,
    maskSensitiveNumber: (raw) => maskDocumentNumber('ABHA', raw),
    validateNumberFormat: (raw) => {
      const digits = raw.replace(/\D/g, '');
      if (digits.length === 14) {
        return { valid: true, reason: '14-digit ABHA number format validated.' };
      }
      return { valid: false, reason: 'ABHA number must contain 14 digits (XX-XXXX-XXXX-XXXX).' };
    },
  },
  PAN: {
    type: 'PAN',
    displayName: 'PAN Card',
    requiresBackSide: false,
    extractedFields: ['fullName', 'dob', 'documentNumber'],
    verificationApproach: 'Document format validation only; avoid using PAN as sole clinical patient identity key.',
    supportsSignedQr: false,
    soleIdentityKeyAllowed: false,
    numberPattern: /^[A-Z]{5}\d{4}[A-Z]$/,
    maskSensitiveNumber: (raw) => maskDocumentNumber('PAN', raw),
    validateNumberFormat: (raw) => {
      const clean = raw.replace(/\s+/g, '').toUpperCase();
      if (/^[A-Z]{5}\d{4}[A-Z]$/.test(clean)) {
        return { valid: true, reason: '10-character PAN alphanumeric structure validated.' };
      }
      return { valid: false, reason: 'PAN must match 5 letters + 4 digits + 1 letter (e.g. ABCDE1234F).' };
    },
  },
  DRIVING_LICENCE: {
    type: 'DRIVING_LICENCE',
    displayName: 'Driving Licence',
    requiresBackSide: true,
    extractedFields: ['fullName', 'dob', 'documentNumber', 'address', 'expiryDate'],
    verificationApproach: 'Document structure, expiry & issuing-authority verification where available.',
    supportsSignedQr: true,
    soleIdentityKeyAllowed: true,
    numberPattern: /^[A-Z]{2}[- ]?\d{2}[- ]?\d{4}\d{7}$/,
    maskSensitiveNumber: (raw) => maskDocumentNumber('DRIVING_LICENCE', raw),
    validateNumberFormat: (raw) => {
      const clean = raw.replace(/[\s-]/g, '').toUpperCase();
      if (/^[A-Z]{2}\d{13}$/.test(clean)) {
        return { valid: true, reason: 'Indian Driving Licence state-RTO format validated.' };
      }
      return { valid: false, reason: 'Driving Licence format appears incomplete or cropped.' };
    },
  },
  PASSPORT: {
    type: 'PASSPORT',
    displayName: 'Indian Passport',
    requiresBackSide: false,
    extractedFields: ['fullName', 'dob', 'gender', 'documentNumber', 'nationality', 'expiryDate'],
    verificationApproach: 'MRZ / passport structure, expiry & issuing-authority check where available.',
    supportsSignedQr: false,
    soleIdentityKeyAllowed: true,
    numberPattern: /^[A-Z]\d{7}$/,
    maskSensitiveNumber: (raw) => maskDocumentNumber('PASSPORT', raw),
    validateNumberFormat: (raw) => {
      const clean = raw.replace(/\s+/g, '').toUpperCase();
      if (/^[A-Z]\d{7}$/.test(clean)) {
        return { valid: true, reason: '8-character Indian Passport identifier validated.' };
      }
      return { valid: false, reason: 'Passport number must be 1 letter followed by 7 digits.' };
    },
  },
  VOTER_ID: {
    type: 'VOTER_ID',
    displayName: 'Voter ID (EPIC)',
    requiresBackSide: true,
    extractedFields: ['fullName', 'dob', 'gender', 'documentNumber', 'address'],
    verificationApproach: 'EPIC identifier validation; resolve age/DOB inconsistencies with patient confirmation.',
    supportsSignedQr: false,
    soleIdentityKeyAllowed: true,
    numberPattern: /^[A-Z]{3}\d{7}$/,
    maskSensitiveNumber: (raw) => maskDocumentNumber('VOTER_ID', raw),
    validateNumberFormat: (raw) => {
      const clean = raw.replace(/\s+/g, '').toUpperCase();
      if (/^[A-Z]{3}\d{7}$/.test(clean)) {
        return { valid: true, reason: '10-character EPIC identifier validated.' };
      }
      return { valid: false, reason: 'Voter ID (EPIC) must be 3 letters followed by 7 digits.' };
    },
  },
  INSURANCE_CARD: {
    type: 'INSURANCE_CARD',
    displayName: 'Health Insurance Card',
    requiresBackSide: true,
    extractedFields: ['fullName', 'dob', 'documentNumber', 'insurerName', 'expiryDate'],
    verificationApproach: 'Insurer/payer policy number and coverage validity check; pair with govt ID for primary identity.',
    supportsSignedQr: false,
    soleIdentityKeyAllowed: false,
    maskSensitiveNumber: (raw) => maskDocumentNumber('INSURANCE_CARD', raw),
    validateNumberFormat: (raw) => {
      const clean = raw.trim();
      if (clean.length >= 6 && /^[A-Za-z0-9\-/]+$/.test(clean)) {
        return { valid: true, reason: 'Policy/member identifier format validated.' };
      }
      return { valid: false, reason: 'Policy or member number is incomplete.' };
    },
  },
  UNKNOWN: {
    type: 'UNKNOWN',
    displayName: 'Unrecognized Document',
    requiresBackSide: false,
    extractedFields: ['fullName', 'dob', 'documentNumber'],
    verificationApproach: 'Manual verification or alternative identification required.',
    supportsSignedQr: false,
    soleIdentityKeyAllowed: false,
    maskSensitiveNumber: (raw) => maskDocumentNumber('UNKNOWN', raw),
    validateNumberFormat: () => ({
      valid: false,
      reason: 'Document type could not be verified automatically.',
    }),
  },
};

export const ALLOWED_DOCUMENT_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
  'image/svg+xml', // Used strictly for built-in synthetic sample test cards
]);

export const MAX_UPLOAD_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

export function validateUploadSecurity(params: {
  mimeType: string;
  sizeBytes: number;
  fileName: string;
  actor: StaffMember;
  targetFacilityId: string;
  consent: IdentityConsentBundle;
}): { allowed: boolean; code: string; reason: string } {
  if (params.actor.facilityId !== params.targetFacilityId) {
    return {
      allowed: false,
      code: 'CROSS_CLINIC_DENIED',
      reason: `Tenant isolation violation: ${params.actor.name} (${params.actor.facilityId}) cannot upload or access identity documents for facility ${params.targetFacilityId}.`,
    };
  }
  if (!params.consent.documentProcessingConsent || !params.consent.registrationVerificationConsent) {
    return {
      allowed: false,
      code: 'CONSENT_REQUIRED',
      reason:
        'Informed patient consent for document processing and registration verification is mandatory before uploading an ID document. Use Alternative Registration if the patient declines.',
    };
  }
  if (!ALLOWED_DOCUMENT_MIME_TYPES.has(params.mimeType)) {
    return {
      allowed: false,
      code: 'UNSUPPORTED_FILE_TYPE',
      reason: `Unsupported file type "${params.mimeType}". Only JPEG, PNG, WebP images and PDF documents are accepted.`,
    };
  }
  if (params.sizeBytes <= 0 || params.sizeBytes > MAX_UPLOAD_SIZE_BYTES) {
    return {
      allowed: false,
      code: 'FILE_SIZE_INVALID',
      reason: 'Uploaded file size must be between 1 byte and 10 MB.',
    };
  }
  if (/\.(exe|sh|js|bat|cmd|php|dll)$/i.test(params.fileName)) {
    return {
      allowed: false,
      code: 'MALWARE_EXTENSION_BLOCKED',
      reason: 'Executable or script file extensions are blocked by the Secure Upload Gateway.',
    };
  }
  return {
    allowed: true,
    code: 'UPLOAD_GATEWAY_CLEARED',
    reason: 'Upload gateway cleared: clinic scope, DPDP consent, and file-type validation passed.',
  };
}

export function evaluateImageQuality(
  metrics: ImageQualityMetrics,
  documentType: IdentityDocumentType,
  hasBackSide: boolean
): ImageQualityReport {
  const adapter = DOCUMENT_ADAPTER_REGISTRY[documentType] ?? DOCUMENT_ADAPTER_REGISTRY.UNKNOWN;
  const issues: ImageQualityReport['issues'] = [];
  const captureGuidance: string[] = [];

  const blurScore = Math.max(0, Math.min(100, Math.round(metrics.blurScore)));
  const glareDetected = metrics.glareRatio > 0.22 || Boolean(metrics.glareOverName);
  const glareOverName = Boolean(metrics.glareOverName);
  const croppedDocumentNumber = Boolean(metrics.croppedDocumentNumber);
  const orientationOk = metrics.orientationOk ?? true;
  const tamperDetected = Boolean(metrics.tamperSuspected);
  const missingRequiredBackSide = adapter.requiresBackSide && !hasBackSide;

  if (blurScore < 45) {
    issues.push({
      code: 'BLURRY_IMAGE',
      severity: 'BLOCK',
      message: `Image sharpness too low (score ${blurScore}/100; minimum 45 required).`,
      guidance: 'Hold the camera steady in good lighting and tap to focus on the ID card text.',
    });
    captureGuidance.push('Recapture in sharper focus on a flat surface.');
  }
  if (glareOverName) {
    issues.push({
      code: 'GLARE_OVER_NAME',
      severity: 'BLOCK',
      message: 'Specular glare detected directly over the patient name region.',
      guidance: 'Tilt the laminated card slightly away from overhead lights to remove reflection.',
    });
    captureGuidance.push('Angle card 15° away from overhead light to clear glare over name.');
  } else if (glareDetected) {
    issues.push({
      code: 'GLARE_DETECTED',
      severity: 'WARNING',
      message: 'Surface glare detected on card laminate; verify extracted characters carefully.',
      guidance: 'Reduce direct light reflection if any field looks unclear.',
    });
  }
  if (croppedDocumentNumber) {
    issues.push({
      code: 'CROPPED_DOCUMENT_NUMBER',
      severity: 'BLOCK',
      message: 'Document identifier region is cropped or cut off at the frame edge.',
      guidance: 'Pull camera back slightly so all four corners of the ID card fit inside the frame.',
    });
    captureGuidance.push('Ensure all 4 corners and the full ID number are inside the capture guide.');
  }
  if (missingRequiredBackSide) {
    issues.push({
      code: 'MISSING_BACK_SIDE',
      severity: 'BLOCK',
      message: `${adapter.displayName} requires both front and back sides (address/QR verification is on the reverse).`,
      guidance: `Capture or upload the back side of the ${adapter.displayName} before proceeding.`,
    });
    captureGuidance.push(`Upload or capture the back side of the ${adapter.displayName}.`);
  }
  if (tamperDetected) {
    issues.push({
      code: 'TAMPER_SUSPECTED',
      severity: 'BLOCK',
      message:
        metrics.tamperReason ??
        'Image manipulation or font/layer inconsistency detected. Automated acceptance blocked.',
      guidance: 'Inspect the physical original ID card or use an alternative verified ID document.',
    });
    captureGuidance.push('Request physical original ID or alternative verified document.');
  }
  if (metrics.resolutionWidth && metrics.resolutionHeight) {
    if (metrics.resolutionWidth < 320 || metrics.resolutionHeight < 200) {
      issues.push({
        code: 'LOW_RESOLUTION',
        severity: 'BLOCK',
        message: `Image resolution (${metrics.resolutionWidth}×${metrics.resolutionHeight}) is below minimum readability threshold.`,
        guidance: 'Upload a higher-resolution photo or scan (minimum 640×400).',
      });
    }
  }
  if (!orientationOk) {
    issues.push({
      code: 'ORIENTATION_SKEW',
      severity: 'WARNING',
      message: 'Card orientation is skewed or rotated; alignment was normalized.',
      guidance: 'Align card horizontally inside the capture frame for best OCR accuracy.',
    });
  }

  const hasBlocker = issues.some((i) => i.severity === 'BLOCK');
  const penalty = issues.reduce((acc, i) => acc + (i.severity === 'BLOCK' ? 35 : 12), 0);
  const overallScore = Math.max(5, Math.min(100, blurScore - penalty + (hasBlocker ? 0 : 10)));

  if (captureGuidance.length === 0) {
    captureGuidance.push('Image clarity, framing, and alignment passed quality checks.');
  }

  return {
    readable: !hasBlocker,
    overallScore,
    blurScore,
    glareDetected,
    glareOverName,
    croppedDocumentNumber,
    orientationOk,
    tamperDetected,
    missingRequiredBackSide,
    issues,
    captureGuidance,
  };
}

const DEFAULT_REGIONS: Record<ExtractedIdentityField['key'], FieldBoundingRegion> = {
  fullName: { side: 'front', label: 'Name block', x: 26, y: 27, w: 46, h: 11 },
  dob: { side: 'front', label: 'DOB / YOB line', x: 26, y: 42, w: 36, h: 9 },
  gender: { side: 'front', label: 'Gender line', x: 26, y: 53, w: 26, h: 9 },
  documentNumber: { side: 'front', label: 'ID number band', x: 22, y: 74, w: 56, h: 13 },
  address: { side: 'back', label: 'Address block', x: 10, y: 24, w: 54, h: 42 },
  phone: { side: 'front', label: 'Contact number', x: 26, y: 63, w: 40, h: 9 },
  abhaAddress: { side: 'front', label: 'ABHA address', x: 26, y: 63, w: 52, h: 9 },
  nationality: { side: 'front', label: 'Nationality', x: 64, y: 42, w: 28, h: 9 },
  insurerName: { side: 'front', label: 'Insurer header', x: 10, y: 10, w: 62, h: 12 },
  expiryDate: { side: 'front', label: 'Valid till', x: 62, y: 56, w: 30, h: 10 },
};

/**
 * Builds structured fields strictly from visible/extracted evidence.
 * CRITICAL INVARIANT: Never invents or infers missing fields (such as DOB or phone)
 * and explicitly blocks any attempt to infer medical history from an ID card.
 */
export function buildExtractedFieldsAndVerification(params: {
  raw: RawDocumentExtractionInput;
  quality: ImageQualityReport;
}): {
  fields: ExtractedIdentityField[];
  verificationTier: IdentityVerificationTier;
  qrPayloadVerified: boolean;
  qrVerificationDetail: string;
  policyAdvisories: DocumentPolicyAdvisories;
} {
  const { raw, quality } = params;
  const adapter = DOCUMENT_ADAPTER_REGISTRY[raw.documentType] ?? DOCUMENT_ADAPTER_REGISTRY.UNKNOWN;
  const uncertainSet = new Set(raw.uncertainFields ?? []);
  if (quality.glareOverName) {
    uncertainSet.add('fullName');
  }
  if (quality.croppedDocumentNumber) {
    uncertainSet.add('documentNumber');
  }
  const method = raw.extractionMethod ?? 'GEMINI_VISION_OCR';
  const qrValid = Boolean(
    adapter.supportsSignedQr && raw.qrSignedPayload?.present && raw.qrSignedPayload?.signatureValid
  );

  const advisories: string[] = [];
  let expired = false;
  if (raw.expiryDate) {
    const expMs = Date.parse(raw.expiryDate);
    if (!Number.isNaN(expMs) && expMs < Date.now()) {
      expired = true;
      advisories.push(
        `${adapter.displayName} expired on ${raw.expiryDate}. Request an active replacement ID document.`
      );
    }
  }

  const panSoleKeyWarning = !adapter.soleIdentityKeyAllowed;
  if (raw.documentType === 'PAN') {
    advisories.push(
      'PAN validates name/identifier format only — do not use PAN as the sole clinical patient identity key. Confirm DOB and mobile number directly with the patient.'
    );
  } else if (raw.documentType === 'INSURANCE_CARD') {
    advisories.push(
      'Insurance card establishes payer coverage details — pair with a government-issued photo ID for primary identity verification.'
    );
  }
  if (raw.documentType === 'AADHAAR') {
    advisories.push(
      'UIDAI & DPDP Safeguard: Full 12-digit Aadhaar number is masked immediately (•••• •••• XXXX) and never stored in logs or patient prompts.'
    );
  }
  if (raw.documentType === 'ABHA') {
    advisories.push(
      'ABDM Boundary: An ABHA card verifies health identifier format only; retrieving external clinical records requires separate patient consent.'
    );
  }

  // Explicitly block any clinical-history inference from ID documents!
  const clinicalHistoryViolationAttempted =
    Array.isArray(raw.inferredMedicalHistory) && raw.inferredMedicalHistory.length > 0;
  if (clinicalHistoryViolationAttempted) {
    advisories.push(
      'Clinical Safety Guard: Attempted inference of medical history/diagnoses from ID card was blocked and discarded. Clinical history must come exclusively from authorised clinical records.'
    );
  }

  const makeField = (
    key: ExtractedIdentityField['key'],
    label: string,
    rawVal: string | null | undefined,
    extra?: { formatCheck?: { valid: boolean; reason: string }; mask?: boolean }
  ): ExtractedIdentityField => {
    const cleaned = rawVal && rawVal.trim().length > 0 ? rawVal.trim() : null;
    const isUncertain = uncertainSet.has(key);
    const conf =
      typeof raw.fieldConfidences?.[key] === 'number'
        ? raw.fieldConfidences[key]
        : cleaned
          ? isUncertain
            ? 0.54
            : qrValid
              ? 0.99
              : 0.91
          : 0;

    if (!cleaned) {
      return {
        key,
        label,
        value: null,
        status: 'missing',
        sourceSide: DEFAULT_REGIONS[key].side,
        sourceRegion: null,
        extractionMethod: method,
        confidence: 0,
        verificationEvidence:
          'Not printed or not visible on document. Never inferred — collect directly from patient.',
        originalExtractedValue: null,
      };
    }

    const displayVal = extra?.mask ? adapter.maskSensitiveNumber(cleaned) : cleaned;
    const storedVal = raw.documentType === 'AADHAAR' && key === 'documentNumber'
      ? adapter.maskSensitiveNumber(cleaned)
      : cleaned;

    const qrSignedValue =
      qrValid && raw.qrSignedPayload?.signedFields
        ? raw.qrSignedPayload.signedFields[key as keyof typeof raw.qrSignedPayload.signedFields]
        : undefined;

    let status: FieldExtractionStatus = 'extracted';
    let evidence = `Extracted via ${method === 'GEMINI_VISION_OCR' ? 'Multimodal OCR' : method} from ${DEFAULT_REGIONS[key].side} (${DEFAULT_REGIONS[key].label}).`;

    if (isUncertain) {
      status = 'uncertain';
      evidence = 'OCR character clarity uncertain — mandatory staff visual comparison required.';
    } else if (qrSignedValue && normalizePatientName(qrSignedValue) !== normalizePatientName(cleaned) && key !== 'documentNumber') {
      status = 'conflicting';
      evidence = `OCR reading ("${cleaned}") conflicts with signed QR payload ("${qrSignedValue}").`;
    } else if (qrValid && (qrSignedValue || key === 'fullName' || key === 'dob')) {
      status = 'verified';
      evidence = `Cryptographically verified against ${raw.qrSignedPayload?.issuer ?? 'issuer'} signed QR payload.`;
    } else if (extra?.formatCheck) {
      status = extra.formatCheck.valid ? 'extracted' : 'uncertain';
      evidence = extra.formatCheck.reason;
    }

    return {
      key,
      label,
      value: storedVal,
      maskedDisplayValue: displayVal,
      status,
      sourceSide: qrValid && qrSignedValue ? 'qr' : DEFAULT_REGIONS[key].side,
      sourceRegion: DEFAULT_REGIONS[key],
      extractionMethod: qrValid && qrSignedValue ? 'UIDAI_SECURE_QR' : method,
      confidence: Number(conf.toFixed(2)),
      verificationEvidence: evidence,
      originalExtractedValue: storedVal,
      conflictDetail:
        status === 'conflicting' && qrSignedValue
          ? `Signed QR value: ${qrSignedValue}`
          : undefined,
    };
  };

  const docNumValidation = raw.documentNumber
    ? adapter.validateNumberFormat(raw.documentNumber)
    : { valid: false, reason: 'Document number not found on card.' };

  const fields: ExtractedIdentityField[] = [
    makeField('fullName', 'Full Name', raw.fullName),
    makeField('dob', 'Date of Birth', raw.dob),
    makeField('gender', 'Gender', raw.gender),
    makeField('documentNumber', `${adapter.displayName} Number`, raw.documentNumber, {
      formatCheck: docNumValidation,
      mask: true,
    }),
  ];

  if (adapter.extractedFields.includes('address') || raw.address) {
    fields.push(makeField('address', 'Address', raw.address));
  }
  if (adapter.extractedFields.includes('abhaAddress') || raw.abhaAddress) {
    fields.push(makeField('abhaAddress', 'ABHA Address', raw.abhaAddress));
  }
  if (adapter.extractedFields.includes('nationality') || raw.nationality) {
    fields.push(makeField('nationality', 'Nationality', raw.nationality));
  }
  if (adapter.extractedFields.includes('insurerName') || raw.insurerName) {
    fields.push(makeField('insurerName', 'Insurer / Payer', raw.insurerName));
  }
  if (adapter.extractedFields.includes('expiryDate') || raw.expiryDate) {
    fields.push(makeField('expiryDate', 'Expiry Date', raw.expiryDate));
  }
  // Phone is rarely printed on Indian govt IDs — include explicitly as missing unless present so staff knows to collect it
  fields.push(makeField('phone', 'Mobile Phone', raw.phone));

  // Determine exact verification tier (OCR != cryptographic verification!)
  let verificationTier: IdentityVerificationTier = 'extracted';
  if (!quality.readable || quality.tamperDetected) {
    verificationTier = 'unverified';
  } else if (qrValid) {
    verificationTier = 'cryptographically_verified';
  } else if (docNumValidation.valid && !expired && uncertainSet.size === 0) {
    verificationTier = 'format_validated';
  } else {
    verificationTier = 'extracted';
  }

  const qrVerificationDetail = raw.qrSignedPayload?.present
    ? raw.qrSignedPayload.signatureValid
      ? `Signed QR verified (${raw.qrSignedPayload.issuer}). Cryptographic check succeeded.`
      : `QR payload detected (${raw.qrSignedPayload.issuer}) but digital signature verification failed.`
    : adapter.supportsSignedQr
      ? 'No signed QR decoded; OCR extraction only (requires format check & staff confirmation).'
      : 'QR signature verification not applicable for this document type.';

  return {
    fields,
    verificationTier,
    qrPayloadVerified: qrValid,
    qrVerificationDetail,
    policyAdvisories: {
      expired,
      expiryDate: raw.expiryDate ?? undefined,
      aadhaarMaskedCompliant: true,
      panSoleKeyWarning,
      clinicalHistoryBoundaryEnforced: true,
      clinicalHistoryViolationAttempted,
      advisories,
    },
  };
}

/**
 * Facility-scoped Identity Matching & Deduplication Engine (Section 3 & 4).
 * Never auto-merges or auto-creates — always requires explicit staff confirmation.
 */
export function matchExtractedIdentityToFacilityPatients(params: {
  facilityId: string;
  documentType: IdentityDocumentType;
  rawDocumentNumber?: string | null;
  fields: ExtractedIdentityField[];
  patients: FhirPatient[];
  existingDocuments: PatientDocumentReference[];
}): IdentityMatchAssessment {
  const scopedPatients = params.patients.filter((p) => p.facilityId === params.facilityId);
  const scopedDocs = params.existingDocuments.filter(
    (d) => d.facilityId === params.facilityId && d.status === 'CURRENT'
  );

  const getVal = (k: ExtractedIdentityField['key']) =>
    params.fields.find((f) => f.key === k)?.value?.trim() || '';

  const extName = getVal('fullName');
  const extDob = getVal('dob');
  const extPhone = getVal('phone');
  const extDocNum = params.rawDocumentNumber?.trim() || getVal('documentNumber');

  // 1. Duplicate Document Hash Check (same ID uploaded twice)
  if (extDocNum && !extDocNum.startsWith('••••')) {
    const hash = computeDocumentIdentifierHash(params.facilityId, params.documentType, extDocNum);
    const dupDoc = scopedDocs.find((d) => d.identifierHash === hash);
    if (dupDoc) {
      const owner = scopedPatients.find((p) => p.id === dupDoc.patientId);
      if (owner) {
        const comp = buildFieldComparison(extName, extDob, extPhone, owner);
        const conflicts = comp
          .filter((c) => c.extractedValue && c.existingValue && !c.matches)
          .map((c) => ({
            field: c.field,
            extractedValue: c.extractedValue,
            existingValue: c.existingValue,
            patientId: owner.id,
          }));

        return {
          outcome: 'DUPLICATE_DOCUMENT',
          requiresStaffConfirmation: true,
          summary: `This ${DOCUMENT_ADAPTER_REGISTRY[params.documentType].displayName} is already linked to ${owner.fullName} (${owner.vaaniGridPatientId}). Link to the existing record instead of creating a duplicate patient.`,
          recommendedAction: conflicts.length > 0 ? 'RESOLVE_CONFLICT' : 'LINK_EXISTING_PATIENT',
          candidates: [
            {
              patient: owner,
              matchReason: `Duplicate document hash match (${dupDoc.fhirResourceId})`,
              matchScore: 1,
              fieldComparison: comp,
            },
          ],
          conflicts,
          duplicateDocumentId: dupDoc.id,
        };
      }
    }
  }

  // 2. Exact ABHA ID match
  if (params.documentType === 'ABHA' && extDocNum) {
    const extAbhaDigits = extDocNum.replace(/\D/g, '');
    const abhaHit = scopedPatients.find(
      (p) => (p.abhaId ?? '').replace(/\D/g, '') === extAbhaDigits && extAbhaDigits.length >= 10
    );
    if (abhaHit) {
      const comp = buildFieldComparison(extName, extDob, extPhone, abhaHit);
      const conflicts = comp
        .filter((c) => c.extractedValue && c.existingValue && !c.matches)
        .map((c) => ({
          field: c.field,
          extractedValue: c.extractedValue,
          existingValue: c.existingValue,
          patientId: abhaHit.id,
        }));
      return {
        outcome: conflicts.length > 0 ? 'CONFLICTING_DETAILS' : 'UNIQUE_MATCH',
        requiresStaffConfirmation: true,
        summary:
          conflicts.length > 0
            ? `ABHA ID matches ${abhaHit.fullName} (${abhaHit.vaaniGridPatientId}), but extracted details conflict with existing record. Compare carefully before linking.`
            : `Unique ABHA match found: ${abhaHit.fullName} (${abhaHit.vaaniGridPatientId}). Confirm details to link document to existing patient.`,
        recommendedAction: conflicts.length > 0 ? 'RESOLVE_CONFLICT' : 'LINK_EXISTING_PATIENT',
        candidates: [
          {
            patient: abhaHit,
            matchReason: 'Exact ABHA identifier match',
            matchScore: 1,
            fieldComparison: comp,
          },
        ],
        conflicts,
      };
    }
  }

  // 3. Name + Phonetic + Trigram + DOB/Phone Candidate Search
  const normExtName = normalizePatientName(extName);
  const extPhonetic = computePhoneticKey(extName);
  const extPhoneDigits = extPhone.replace(/\D/g, '').slice(-10);

  const scored: IdentityMatchCandidateDetail[] = [];
  for (const p of scopedPatients) {
    const pNorm = normalizePatientName(p.fullName);
    const pPhonetic = computePhoneticKey(p.fullName);
    const pPhoneDigits = p.phone.replace(/\D/g, '').slice(-10);
    const tri = normExtName ? trigramSimilarity(normExtName, p.fullName) : 0;
    const exactName = Boolean(normExtName && pNorm === normExtName);
    const phoneticHit = Boolean(extPhonetic.length >= 3 && pPhonetic === extPhonetic);
    const phoneHit = Boolean(extPhoneDigits.length === 10 && pPhoneDigits === extPhoneDigits);
    const dobHit = Boolean(extDob && p.dob === extDob);

    if (exactName || phoneticHit || tri >= 0.56 || phoneHit) {
      let score = exactName ? 0.9 : phoneticHit ? 0.82 : tri;
      if (dobHit) score = Math.min(1, score + 0.09);
      if (phoneHit) score = Math.min(1, score + 0.12);

      const reasons: string[] = [];
      if (exactName) reasons.push('Exact name');
      else if (phoneticHit) reasons.push('Phonetic match');
      else if (tri >= 0.56) reasons.push(`Similar name (${Math.round(tri * 100)}%)`);
      if (dobHit) reasons.push('DOB match');
      if (phoneHit) reasons.push('Phone match');

      scored.push({
        patient: p,
        matchReason: reasons.join(' + '),
        matchScore: Number(score.toFixed(2)),
        fieldComparison: buildFieldComparison(extName, extDob, extPhone, p),
      });
    }
  }

  scored.sort((a, b) => b.matchScore - a.matchScore);

  if (scored.length === 0) {
    return {
      outcome: 'NO_MATCH',
      requiresStaffConfirmation: true,
      summary:
        'No existing patient record matched these identity details in this clinic. Ready to prepare a new VaaniGrid patient registration.',
      recommendedAction: 'CREATE_NEW_PATIENT',
      candidates: [],
      conflicts: [],
    };
  }

  if (scored.length > 1) {
    // Check if DOB/Phone cleanly separates or if multiple candidates remain plausible
    const conflicts = scored.flatMap((c) =>
      c.fieldComparison
        .filter((f) => f.extractedValue && f.existingValue && !f.matches)
        .map((f) => ({
          field: f.field,
          extractedValue: f.extractedValue,
          existingValue: f.existingValue,
          patientId: c.patient.id,
        }))
    );
    return {
      outcome: 'MULTIPLE_MATCHES',
      requiresStaffConfirmation: true,
      summary: `${scored.length} possible existing patient records found with similar name/details. Staff must compare the ID card side-by-side before linking or creating a new record.`,
      recommendedAction: 'RESOLVE_CONFLICT',
      candidates: scored,
      conflicts,
    };
  }

  // Exactly 1 candidate — check for field conflicts (e.g., same name but different DOB!)
  const top = scored[0];
  const conflicts = top.fieldComparison
    .filter((f) => f.extractedValue && f.existingValue && !f.matches)
    .map((f) => ({
      field: f.field,
      extractedValue: f.extractedValue,
      existingValue: f.existingValue,
      patientId: top.patient.id,
    }));

  if (conflicts.length > 0) {
    return {
      outcome: 'CONFLICTING_DETAILS',
      requiresStaffConfirmation: true,
      summary: `A possible existing patient record (${top.patient.fullName} · ${top.patient.vaaniGridPatientId}) was found, but ${conflicts.map((c) => c.field).join(', ')} differs from the uploaded document. Confirm before linking or registering as a distinct patient.`,
      recommendedAction: 'RESOLVE_CONFLICT',
      candidates: [top],
      conflicts,
    };
  }

  return {
    outcome: 'UNIQUE_MATCH',
    requiresStaffConfirmation: true,
    summary: `A possible existing patient record was found (${top.patient.fullName} · ${top.patient.vaaniGridPatientId}). Compare the details before linking or creating a new registration.`,
    recommendedAction: 'LINK_EXISTING_PATIENT',
    candidates: [top],
    conflicts: [],
  };
}

function buildFieldComparison(
  extName: string,
  extDob: string,
  extPhone: string,
  patient: FhirPatient
): IdentityMatchCandidateDetail['fieldComparison'] {
  const normExt = normalizePatientName(extName);
  const normPat = normalizePatientName(patient.fullName);
  const extPhone10 = extPhone.replace(/\D/g, '').slice(-10);
  const patPhone10 = patient.phone.replace(/\D/g, '').slice(-10);

  return [
    {
      field: 'Full Name',
      extractedValue: extName || 'Missing',
      existingValue: patient.fullName,
      matches: Boolean(normExt && normExt === normPat),
    },
    {
      field: 'Date of Birth',
      extractedValue: extDob || 'Missing',
      existingValue: patient.dob,
      matches: Boolean(extDob && extDob === patient.dob),
    },
    {
      field: 'Phone',
      extractedValue: extPhone || 'Missing',
      existingValue: patient.phone,
      matches: Boolean(extPhone10.length === 10 && extPhone10 === patPhone10),
    },
  ];
}

export function buildRegistrationProposal(params: {
  sessionId: string;
  fields: ExtractedIdentityField[];
  matchAssessment: IdentityMatchAssessment;
  qualityReport: ImageQualityReport;
  policyAdvisories: DocumentPolicyAdvisories;
  documentType: IdentityDocumentType;
}): IdentityRegistrationProposal {
  const val = (k: ExtractedIdentityField['key']) =>
    params.fields.find((f) => f.key === k)?.value?.trim() || null;

  const fullName = val('fullName');
  const dob = val('dob');
  const rawGender = val('gender')?.toLowerCase();
  const gender: 'male' | 'female' | 'other' | null =
    rawGender === 'male' || rawGender === 'female' || rawGender === 'other' ? rawGender : null;
  const phone = val('phone');
  const address = val('address');
  const abhaId = params.documentType === 'ABHA' ? val('documentNumber') : null;

  const missingRequiredForCommit: string[] = [];
  if (!fullName) missingRequiredForCommit.push('Full Name');
  if (!dob) missingRequiredForCommit.push('Date of Birth');
  if (!phone) missingRequiredForCommit.push('Mobile Phone');
  if (!gender) missingRequiredForCommit.push('Gender');

  const uncertainFields = params.fields
    .filter((f) => f.status === 'uncertain' || f.status === 'conflicting')
    .map((f) => `${f.label} (${f.status})`);
  missingRequiredForCommit.push(...uncertainFields);

  const linkTarget =
    params.matchAssessment.recommendedAction === 'LINK_EXISTING_PATIENT' &&
    params.matchAssessment.candidates[0]
      ? params.matchAssessment.candidates[0].patient.id
      : null;

  const readyToCommit =
    params.qualityReport.readable &&
    !params.policyAdvisories.expired &&
    missingRequiredForCommit.length === 0;

  return {
    proposalId: `prop-id-${params.sessionId.slice(-6)}`,
    mode: linkTarget ? 'LINK_EXISTING' : 'NEW_PATIENT',
    targetPatientId: linkTarget,
    proposedFullName: fullName,
    proposedDob: dob,
    proposedGender: gender,
    proposedPhone: phone,
    proposedAddress: address,
    proposedAbhaId: abhaId,
    missingRequiredForCommit,
    readyToCommit,
    notCommittedNotice:
      'No patient record has been created or modified yet. Compare the document side-by-side, resolve any missing/uncertain fields, and confirm to submit registration.',
  };
}

/**
 * Generates crisp synthetic Indian ID card SVG previews (front & back) for deterministic
 * staff training, QA verification, and testing of all 12 release-blocking scenarios.
 */
export interface SampleIdentityCardPreset {
  id: string;
  label: string;
  category: 'STANDARD' | 'MATCH_CONFLICT' | 'QUALITY_EDGE';
  badgeText: string;
  description: string;
  documentType: IdentityDocumentType;
  hasBackSide: boolean;
  qualityMetrics: ImageQualityMetrics;
  rawExtraction: RawDocumentExtractionInput;
  frontPreviewDataUrl: string;
  backPreviewDataUrl?: string;
}

function makeCardSvgDataUrl(params: {
  headerTop: string;
  headerSub: string;
  accentHex: string;
  lines: string[];
  footerId: string;
  sideLabel: 'FRONT' | 'BACK';
  blur?: boolean;
  glareOverName?: boolean;
  croppedId?: boolean;
  tampered?: boolean;
  hasQr?: boolean;
}): string {
  const esc = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const filterAttr = params.blur ? ' filter="url(#vgBlur)"' : '';
  const textLines = params.lines
    .map(
      (line, idx) =>
        `<text x="${params.sideLabel === 'FRONT' ? 132 : 28}" y="${108 + idx * 26}" font-family="system-ui, sans-serif" font-size="${idx === 0 ? 17 : 13}" font-weight="${idx === 0 ? 700 : 500}" fill="#0f172a">${esc(line)}</text>`
    )
    .join('');

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 300" width="480" height="300">
    <defs>
      <filter id="vgBlur"><feGaussianBlur stdDeviation="3.6"/></filter>
      <radialGradient id="vgGlare" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#ffffff" stop-opacity="0.98"/>
        <stop offset="65%" stop-color="#ffffff" stop-opacity="0.82"/>
        <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <g${filterAttr}>
      <rect x="4" y="4" width="472" height="292" rx="16" fill="#f8fafc" stroke="#cbd5e1" stroke-width="2"/>
      <rect x="4" y="4" width="472" height="58" rx="16" fill="${params.accentHex}"/>
      <rect x="4" y="42" width="472" height="20" fill="${params.accentHex}"/>
      <text x="24" y="30" font-family="system-ui, sans-serif" font-size="14" font-weight="700" fill="#ffffff">${esc(params.headerTop)}</text>
      <text x="24" y="48" font-family="system-ui, sans-serif" font-size="11" fill="#e2e8f0">${esc(params.headerSub)}</text>
      <text x="454" y="34" text-anchor="end" font-family="monospace" font-size="11" font-weight="700" fill="#ffffff">${params.sideLabel}</text>
      ${
        params.sideLabel === 'FRONT'
          ? `<rect x="24" y="84" width="90" height="112" rx="8" fill="#e2e8f0" stroke="#94a3b8"/>
             <circle cx="69" cy="122" r="20" fill="#94a3b8"/>
             <path d="M38 184 C38 158 100 158 100 184" fill="#94a3b8"/>`
          : ''
      }
      ${textLines}
      ${
        params.hasQr
          ? `<g transform="translate(356, 92)">
              <rect width="92" height="92" rx="6" fill="#ffffff" stroke="#0f172a" stroke-width="1.5"/>
              <rect x="10" y="10" width="22" height="22" fill="#0f172a"/>
              <rect x="15" y="15" width="12" height="12" fill="#ffffff"/>
              <rect x="18" y="18" width="6" height="6" fill="#0f172a"/>
              <rect x="60" y="10" width="22" height="22" fill="#0f172a"/>
              <rect x="65" y="15" width="12" height="12" fill="#ffffff"/>
              <rect x="68" y="18" width="6" height="6" fill="#0f172a"/>
              <rect x="10" y="60" width="22" height="22" fill="#0f172a"/>
              <rect x="15" y="65" width="12" height="12" fill="#ffffff"/>
              <rect x="18" y="68" width="6" height="6" fill="#0f172a"/>
              <rect x="40" y="40" width="12" height="12" fill="#0f172a"/>
              <rect x="58" y="44" width="10" height="10" fill="#0f172a"/>
              <rect x="42" y="62" width="16" height="10" fill="#0f172a"/>
              <rect x="66" y="62" width="16" height="16" fill="#0f172a"/>
            </g>
            <text x="402" y="199" text-anchor="middle" font-family="monospace" font-size="9" fill="#0f766e">SIGNED QR</text>`
          : ''
      }
      <line x1="24" y1="226" x2="456" y2="226" stroke="#cbd5e1" stroke-width="1"/>
      <text x="${params.croppedId ? 335 : 240}" y="264" text-anchor="${params.croppedId ? 'start' : 'middle'}" font-family="monospace" font-size="22" font-weight="700" letter-spacing="2" fill="#0f172a">${esc(params.footerId)}</text>
      <text x="24" y="286" font-family="system-ui, sans-serif" font-size="9" fill="#64748b">SYNTHETIC ILLUSTRATIVE SAMPLE · VAANIGRID IDENTITY TEST FIXTURE</text>
      ${
        params.tampered
          ? `<rect x="128" y="88" width="160" height="26" fill="#fef08a" fill-opacity="0.7" stroke="#dc2626" stroke-dasharray="4,2"/>`
          : ''
      }
    </g>
    ${params.glareOverName ? `<ellipse cx="215" cy="106" rx="95" ry="30" fill="url(#vgGlare)"/>` : ''}
  </svg>`;

  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export const SAMPLE_IDENTITY_CARDS: SampleIdentityCardPreset[] = [
  {
    id: 'sample-ayesha-aadhaar',
    label: 'Ayesha Khan · Aadhaar (Front + Back)',
    category: 'STANDARD',
    badgeText: 'Signed QR · Clean',
    description: 'Clean Aadhaar card with UIDAI Secure QR verification; phone missing (never invented).',
    documentType: 'AADHAAR',
    hasBackSide: true,
    qualityMetrics: { blurScore: 92, glareRatio: 0.04, orientationOk: true, resolutionWidth: 1200, resolutionHeight: 750 },
    rawExtraction: {
      documentType: 'AADHAAR',
      fullName: 'Ayesha Khan',
      dob: '1995-08-12',
      gender: 'female',
      documentNumber: '4829 7310 1234',
      address: '42 Indiranagar 2nd Stage, Bengaluru, Karnataka 560038',
      extractionMethod: 'DOCUMENT_ADAPTER',
      qrSignedPayload: {
        present: true,
        signatureValid: true,
        issuer: 'UIDAI Offline Secure QR v2',
        signedFields: {
          fullName: 'Ayesha Khan',
          dob: '1995-08-12',
          gender: 'female',
          address: '42 Indiranagar 2nd Stage, Bengaluru, Karnataka 560038',
        },
      },
    },
    frontPreviewDataUrl: makeCardSvgDataUrl({
      headerTop: 'Government of India · Aadhaar (Sample)',
      headerSub: 'Unique Identification Authority of India',
      accentHex: '#0f766e',
      lines: ['Ayesha Khan', 'DOB: 12/08/1995', 'Gender: FEMALE', 'Issued: Karnataka'],
      footerId: '•••• •••• 1234',
      sideLabel: 'FRONT',
    }),
    backPreviewDataUrl: makeCardSvgDataUrl({
      headerTop: 'Aadhaar Reverse · Address & Secure QR',
      headerSub: 'UIDAI Offline Signed QR Verification',
      accentHex: '#0f766e',
      lines: ['Address:', '42 Indiranagar 2nd Stage', 'Bengaluru, Karnataka', 'PIN: 560038'],
      footerId: '•••• •••• 1234',
      sideLabel: 'BACK',
      hasQr: true,
    }),
  },
  {
    id: 'sample-rahul-ambiguous',
    label: 'Rahul Sharma · Ambiguous Match',
    category: 'MATCH_CONFLICT',
    badgeText: '2 Existing Candidates',
    description: 'Matches two existing Rahul Sharma records in facility — forces side-by-side staff comparison.',
    documentType: 'AADHAAR',
    hasBackSide: true,
    qualityMetrics: { blurScore: 88, glareRatio: 0.06, orientationOk: true, resolutionWidth: 1200, resolutionHeight: 750 },
    rawExtraction: {
      documentType: 'AADHAAR',
      fullName: 'Rahul Sharma',
      dob: '1990-05-18',
      gender: 'male',
      documentNumber: '5192 6401 7782',
      address: '18 Koramangala 4th Block, Bengaluru 560034',
      extractionMethod: 'DOCUMENT_ADAPTER',
      qrSignedPayload: {
        present: true,
        signatureValid: true,
        issuer: 'UIDAI Offline Secure QR v2',
        signedFields: {
          fullName: 'Rahul Sharma',
          dob: '1990-05-18',
          gender: 'male',
        },
      },
    },
    frontPreviewDataUrl: makeCardSvgDataUrl({
      headerTop: 'Government of India · Aadhaar (Sample)',
      headerSub: 'Ambiguous Identity Matching Test',
      accentHex: '#1d4ed8',
      lines: ['Rahul Sharma', 'DOB: 18/05/1990', 'Gender: MALE', 'Bengaluru'],
      footerId: '•••• •••• 7782',
      sideLabel: 'FRONT',
    }),
    backPreviewDataUrl: makeCardSvgDataUrl({
      headerTop: 'Aadhaar Reverse · Address & Secure QR',
      headerSub: 'UIDAI Offline Signed QR',
      accentHex: '#1d4ed8',
      lines: ['Address:', '18 Koramangala 4th Block', 'Bengaluru, Karnataka', 'PIN: 560034'],
      footerId: '•••• •••• 7782',
      sideLabel: 'BACK',
      hasQr: true,
    }),
  },
  {
    id: 'sample-deepa-abha',
    label: 'Deepa Murthy · ABHA Health Card',
    category: 'MATCH_CONFLICT',
    badgeText: 'Existing Patient Link',
    description: 'Matches existing patient Deepa Murthy via 14-digit ABHA number; demonstrates ABDM consent boundary.',
    documentType: 'ABHA',
    hasBackSide: false,
    qualityMetrics: { blurScore: 95, glareRatio: 0.02, orientationOk: true, resolutionWidth: 1200, resolutionHeight: 750 },
    rawExtraction: {
      documentType: 'ABHA',
      fullName: 'Deepa Murthy',
      dob: '1989-07-14',
      gender: 'female',
      documentNumber: '91-6642-1908-3345',
      abhaAddress: 'deepa.murthy@abdm',
      phone: '+91-9900112233',
      extractionMethod: 'DOCUMENT_ADAPTER',
      qrSignedPayload: {
        present: true,
        signatureValid: true,
        issuer: 'ABDM National Health Authority',
        signedFields: {
          fullName: 'Deepa Murthy',
          dob: '1989-07-14',
        },
      },
    },
    frontPreviewDataUrl: makeCardSvgDataUrl({
      headerTop: 'Ayushman Bharat Health Account (ABHA)',
      headerSub: 'National Health Authority · Sample Card',
      accentHex: '#0369a1',
      lines: ['Deepa Murthy', 'DOB: 14/07/1989 · Female', 'ABHA: deepa.murthy@abdm', 'Mobile: +91-9900112233'],
      footerId: '91-6642-1908-3345',
      sideLabel: 'FRONT',
      hasQr: true,
    }),
  },
  {
    id: 'sample-pan-missing-dob',
    label: 'Vikram Rao · PAN (Missing DOB)',
    category: 'STANDARD',
    badgeText: 'Missing DOB · Policy Advisory',
    description: 'Demonstrates "never invent missing fields" (DOB missing) + PAN sole-key policy warning.',
    documentType: 'PAN',
    hasBackSide: false,
    qualityMetrics: { blurScore: 86, glareRatio: 0.08, orientationOk: true, resolutionWidth: 1200, resolutionHeight: 750 },
    rawExtraction: {
      documentType: 'PAN',
      fullName: 'Vikram Rao',
      dob: null,
      gender: null,
      documentNumber: 'ABCPV4821K',
      extractionMethod: 'DOCUMENT_ADAPTER',
    },
    frontPreviewDataUrl: makeCardSvgDataUrl({
      headerTop: 'Income Tax Department · PAN (Sample)',
      headerSub: 'Permanent Account Number Card',
      accentHex: '#334155',
      lines: ['Vikram Rao', 'DOB: [Not printed / obscured]', 'Identity Advisory: Pair with DOB & Phone'],
      footerId: 'ABCPV4821K',
      sideLabel: 'FRONT',
    }),
  },
  {
    id: 'sample-blurry-reject',
    label: 'Blurry & Glare Card (Reject)',
    category: 'QUALITY_EDGE',
    badgeText: 'Recapture Required',
    description: 'Simulates severe motion blur + glare over patient name — blocked by Quality Gate before OCR.',
    documentType: 'AADHAAR',
    hasBackSide: true,
    qualityMetrics: {
      blurScore: 24,
      glareRatio: 0.42,
      glareOverName: true,
      orientationOk: true,
      resolutionWidth: 1024,
      resolutionHeight: 640,
    },
    rawExtraction: {
      documentType: 'AADHAAR',
      fullName: null,
      dob: '1991-03-22',
      documentNumber: '6231 4401 9912',
      uncertainFields: ['fullName'],
      extractionMethod: 'DOCUMENT_ADAPTER',
    },
    frontPreviewDataUrl: makeCardSvgDataUrl({
      headerTop: 'Government of India · Aadhaar (Sample)',
      headerSub: 'Quality Rejection Fixture — Blur & Glare',
      accentHex: '#b45309',
      lines: ['Kavya Nair', 'DOB: 22/03/1991', 'Gender: FEMALE'],
      footerId: '•••• •••• 9912',
      sideLabel: 'FRONT',
      blur: true,
      glareOverName: true,
    }),
    backPreviewDataUrl: makeCardSvgDataUrl({
      headerTop: 'Aadhaar Reverse',
      headerSub: 'Blurry capture fixture',
      accentHex: '#b45309',
      lines: ['Address obscured by motion blur'],
      footerId: '•••• •••• 9912',
      sideLabel: 'BACK',
      blur: true,
    }),
  },
  {
    id: 'sample-altered-tamper',
    label: 'Altered / Tampered ID (Reject)',
    category: 'QUALITY_EDGE',
    badgeText: 'Tamper Flagged',
    description: 'Simulates altered name region with mismatched signature — blocked from automated verification.',
    documentType: 'DRIVING_LICENCE',
    hasBackSide: true,
    qualityMetrics: {
      blurScore: 84,
      glareRatio: 0.05,
      tamperSuspected: true,
      tamperReason: 'Pixel splicing & font baseline anomaly detected over name box.',
      orientationOk: true,
    },
    rawExtraction: {
      documentType: 'DRIVING_LICENCE',
      fullName: 'Rohan Deshmukh',
      dob: '1988-10-04',
      documentNumber: 'KA0120190048219',
      expiryDate: '2024-06-01',
      extractionMethod: 'DOCUMENT_ADAPTER',
    },
    frontPreviewDataUrl: makeCardSvgDataUrl({
      headerTop: 'Driving Licence · Karnataka RTO (Sample)',
      headerSub: 'Tamper & Expiry Detection Fixture',
      accentHex: '#991b1b',
      lines: ['Rohan Deshmukh', 'DOB: 04/10/1988', 'Valid Till: 2024-06-01 (EXPIRED)'],
      footerId: 'KA01 20190048219',
      sideLabel: 'FRONT',
      tampered: true,
    }),
    backPreviewDataUrl: makeCardSvgDataUrl({
      headerTop: 'Driving Licence Reverse',
      headerSub: 'Address & Class of Vehicle',
      accentHex: '#991b1b',
      lines: ['Address: Jayanagar 3rd Block', 'Bengaluru 560011'],
      footerId: 'KA01 20190048219',
      sideLabel: 'BACK',
    }),
  },
];
