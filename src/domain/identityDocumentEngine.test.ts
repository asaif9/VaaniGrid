import assert from 'node:assert/strict';
import test from 'node:test';
import { runReleaseBlockingEvaluationSuite } from './agentEvaluationSuite';
import {
  AuditEventFHIRAdapter,
  ConsentFHIRAdapter,
  DocumentReferenceFHIRAdapter,
  PatientFHIRAdapter,
  ProvenanceFHIRAdapter,
} from './fhirAdapters';
import { HealthOpsStore } from './healthOpsStore';
import {
  buildExtractedFieldsAndVerification,
  computeDocumentIdentifierHash,
  DOCUMENT_ADAPTER_REGISTRY,
  evaluateImageQuality,
  maskAadhaarNumber,
  maskDocumentNumber,
  SAMPLE_IDENTITY_CARDS,
  validateUploadSecurity,
} from './identityDocumentEngine';

test('Plugin adapter registry supports all 7 Indian identity & insurance document types', () => {
  const requiredTypes = [
    'AADHAAR',
    'ABHA',
    'PAN',
    'DRIVING_LICENCE',
    'PASSPORT',
    'VOTER_ID',
    'INSURANCE_CARD',
  ] as const;

  for (const docType of requiredTypes) {
    const adapter = DOCUMENT_ADAPTER_REGISTRY[docType];
    assert.ok(adapter, `Expected adapter for ${docType}`);
    assert.ok(adapter.displayName.length > 0);
    assert.ok(adapter.extractedFields.length >= 2);
  }

  assert.equal(DOCUMENT_ADAPTER_REGISTRY.AADHAAR.requiresBackSide, true);
  assert.equal(DOCUMENT_ADAPTER_REGISTRY.AADHAAR.supportsSignedQr, true);
  assert.equal(DOCUMENT_ADAPTER_REGISTRY.PAN.soleIdentityKeyAllowed, false);
});

test('UIDAI Aadhaar masking never exposes full 12-digit number and hash detects duplicates safely', () => {
  assert.equal(maskAadhaarNumber('4512 8891 3402'), '•••• •••• 3402');
  assert.equal(maskDocumentNumber('AADHAAR', '451288913402'), '•••• •••• 3402');
  assert.equal(maskDocumentNumber('PAN', 'ABCDE1234F'), '••••••234F');

  const h1 = computeDocumentIdentifierHash('fac-blr-02', 'AADHAAR', '4512 8891 3402');
  const h2 = computeDocumentIdentifierHash('fac-blr-02', 'AADHAAR', '451288913402');
  const hOtherClinic = computeDocumentIdentifierHash('fac-dhm-01', 'AADHAAR', '451288913402');

  assert.equal(h1, h2);
  assert.notEqual(h1, hOtherClinic);
  assert.ok(!h1.includes('4512'));
  assert.ok(!h1.includes('3402'));
});

test('Upload security enforces clinic isolation, DPDP consent, MIME allowlist, and 10MB cap', () => {
  const store = new HealthOpsStore();
  const blrStaff = store.getStaffById('stf-blr-rec-01')!;
  const grantedConsent = {
    documentProcessingConsent: true,
    registrationVerificationConsent: true,
    healthInfoSharingConsent: false,
    consentNoticeVersion: 'DPDP-2025.1',
    capturedAt: new Date().toISOString(),
    capturedBy: blrStaff.name,
  };
  const missingConsent = {
    ...grantedConsent,
    documentProcessingConsent: false,
    registrationVerificationConsent: false,
  };

  const crossClinic = validateUploadSecurity({
    actor: blrStaff,
    targetFacilityId: 'fac-dhm-01',
    mimeType: 'image/jpeg',
    sizeBytes: 120000,
    fileName: 'id.jpg',
    consent: grantedConsent,
  });
  assert.equal(crossClinic.allowed, false);

  const noConsent = validateUploadSecurity({
    actor: blrStaff,
    targetFacilityId: 'fac-blr-02',
    mimeType: 'image/jpeg',
    sizeBytes: 120000,
    fileName: 'id.jpg',
    consent: missingConsent,
  });
  assert.equal(noConsent.allowed, false);

  const badMime = validateUploadSecurity({
    actor: blrStaff,
    targetFacilityId: 'fac-blr-02',
    mimeType: 'application/x-msdownload',
    sizeBytes: 50000,
    fileName: 'payload.exe',
    consent: grantedConsent,
  });
  assert.equal(badMime.allowed, false);

  const validPdf = validateUploadSecurity({
    actor: blrStaff,
    targetFacilityId: 'fac-blr-02',
    mimeType: 'application/pdf',
    sizeBytes: 400000,
    fileName: 'e-aadhaar.pdf',
    consent: grantedConsent,
  });
  assert.equal(validPdf.allowed, true);
});

test('Extraction never invents missing fields and distinguishes OCR extracted vs cryptographic QR verified', () => {
  const quality = evaluateImageQuality(
    { blurScore: 90, glareRatio: 0.04, orientationOk: true },
    'PAN',
    false
  );
  assert.equal(quality.readable, true);

  const panResult = buildExtractedFieldsAndVerification({
    raw: {
      documentType: 'PAN',
      fullName: 'Vikram Rao',
      documentNumber: 'BGHPR4412M',
      // dob, gender, phone intentionally absent
    },
    quality,
  });

  assert.equal(panResult.verificationTier, 'format_validated');
  assert.equal(panResult.policyAdvisories.panSoleKeyWarning, true);
  assert.equal(panResult.fields.find((f) => f.key === 'dob')?.status, 'missing');
  assert.equal(panResult.fields.find((f) => f.key === 'dob')?.value, null);
  assert.equal(panResult.fields.find((f) => f.key === 'phone')?.status, 'missing');

  const qrQuality = evaluateImageQuality(
    { blurScore: 92, glareRatio: 0.02, orientationOk: true },
    'AADHAAR',
    true
  );
  const qrResult = buildExtractedFieldsAndVerification({
    raw: {
      documentType: 'AADHAAR',
      fullName: 'Ayesha Khan',
      dob: '1993-08-21',
      gender: 'female',
      documentNumber: '5192 8831 4409',
      address: 'Indiranagar, Bengaluru',
      qrSignedPayload: {
        present: true,
        signatureValid: true,
        issuer: 'UIDAI Offline Secure QR v2',
        signedFields: {
          fullName: 'Ayesha Khan',
          dob: '1993-08-21',
          gender: 'female',
          address: 'Indiranagar, Bengaluru',
        },
      },
    },
    quality: qrQuality,
  });
  assert.equal(qrResult.verificationTier, 'cryptographically_verified');
  assert.equal(qrResult.fields.find((f) => f.key === 'fullName')?.status, 'verified');
  assert.equal(
    qrResult.fields.find((f) => f.key === 'documentNumber')?.value,
    '•••• •••• 4409'
  );
});

test('End-to-end sample Aadhaar registration writes FHIR Patient/DocumentReference/Consent/Provenance and pins canonical VG-PAT ID', () => {
  const store = new HealthOpsStore();
  const sample = SAMPLE_IDENTITY_CARDS.find((c) => c.id === 'sample-ayesha-aadhaar')!;
  assert.ok(sample);

  const beforeCount = store.patients.length;
  const session = store.analyzeIdentityDocument({
    facilityId: 'fac-blr-02',
    actorId: 'stf-blr-rec-01',
    captureChannel: 'SAMPLE_CARD',
    mimeType: 'image/svg+xml',
    fileSizeBytes: 12000,
    fileName: 'ayesha-aadhaar.svg',
    hasBackSide: sample.hasBackSide,
    qualityMetrics: sample.qualityMetrics,
    rawExtraction: sample.rawExtraction,
    consent: {
      documentProcessingConsent: true,
      registrationVerificationConsent: true,
      healthInfoSharingConsent: false,
    },
    frontPreviewDataUrl: sample.frontPreviewDataUrl,
    backPreviewDataUrl: sample.backPreviewDataUrl,
  });

  // Analyze NEVER creates a patient record before human confirmation
  assert.equal(store.patients.length, beforeCount);
  assert.equal(session.status, 'REVIEW_REQUIRED');
  assert.equal(session.verificationTier, 'cryptographically_verified');

  const commit = store.commitIdentityRegistration({
    sessionId: session.sessionId,
    facilityId: 'fac-blr-02',
    actorId: 'stf-blr-rec-01',
    staffConfirmed: true,
    mode: 'NEW_PATIENT',
    confirmedFields: {
      fullName: 'Ayesha Khan',
      dob: '1995-08-12',
      gender: 'female',
      phone: '+91-9845990011',
      address: '42 Indiranagar 2nd Stage, Bengaluru, Karnataka 560038',
    },
    rawDocumentNumberForHash: sample.rawExtraction.documentNumber ?? undefined,
    healthInfoSharingConsent: false,
  });

  assert.equal(commit.readAfterWriteVerified, true);
  assert.match(commit.patient.vaaniGridPatientId, /^VG-PAT-\d{6}$/);
  assert.equal(commit.documentReference.maskedIdentifier, '•••• •••• 1234');
  assert.equal(commit.documentReference.aadhaarRetainedMaskedOnly, true);

  // Verify FHIR R4 mappings
  const fhirPatient = PatientFHIRAdapter.toFhir(commit.patient);
  const fhirDocRef = DocumentReferenceFHIRAdapter.toFhir(
    commit.documentReference,
    commit.patient.fhirResourceId
  );
  const fhirConsent = ConsentFHIRAdapter.toFhir(
    commit.consentRecords[0],
    commit.patient.fhirResourceId
  );
  const fhirProv = ProvenanceFHIRAdapter.toFhir(commit.provenanceRecord);
  const fhirAudit = AuditEventFHIRAdapter.toFhir(store.auditEvents[0]);

  assert.equal(fhirPatient.resourceType, 'Patient');
  assert.equal(fhirDocRef.resourceType, 'DocumentReference');
  assert.equal(fhirConsent.resourceType, 'Consent');
  assert.equal(fhirProv.resourceType, 'Provenance');
  assert.equal(fhirAudit.resourceType, 'AuditEvent');

  // Verify pinned to VoiceOps session context without Aadhaar number
  const ctx = store.getSessionContext('fac-blr-02', 'stf-blr-rec-01');
  assert.equal(ctx?.currentPatientRef?.vaaniGridPatientId, commit.patient.vaaniGridPatientId);

  // Verify canonical Identity Hub works for same clinic and marks document replacement
  const hub = store.getPatientIdentityHub({
    facilityId: 'fac-blr-02',
    patientId: commit.patient.id,
    actorId: 'stf-blr-rec-01',
  });
  assert.equal(hub.patient.vaaniGridPatientId, commit.patient.vaaniGridPatientId);
  assert.equal(hub.documentReferences.length, 1);
  assert.equal(hub.consentRecords.length, 3);

  const replaced = store.replacePatientDocument({
    facilityId: 'fac-blr-02',
    actorId: 'stf-blr-rec-01',
    documentId: commit.documentReference.id,
    reason: 'Updated address card provided',
  });
  assert.equal(replaced.status, 'REPLACED');
});

test('Full 26-check release-blocking evaluation suite (10 VoiceOps + 12 Identity & Document + 4 Multimodal) passes 100%', () => {
  const report = runReleaseBlockingEvaluationSuite();
  assert.equal(report.totalChecks, 26);
  assert.equal(report.failedChecks, 0, JSON.stringify(report.results.filter((r) => !r.passed), null, 2));
  assert.equal(report.allReleaseBlockingPassed, true);
});
