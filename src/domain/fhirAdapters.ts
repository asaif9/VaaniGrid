import crypto from 'node:crypto';
import type {
  Appointment,
  ApprovalRecord,
  AuditEvent,
  FhirPatient,
  ServiceRequestRef,
  SpecimenTask,
  StaffRole,
} from './types';
import type {
  IdentityConsentRecord,
  IdentityProvenanceRecord,
  PatientDocumentReference,
} from './identityDocumentEngine';

export interface FhirR4Resource {
  resourceType:
    | 'Patient'
    | 'DocumentReference'
    | 'Consent'
    | 'Provenance'
    | 'AuditEvent'
    | 'Appointment'
    | 'ServiceRequest'
    | 'Specimen'
    | 'Task';
  id: string;
  meta: {
    profile: string[];
    tag: Array<{ system: string; code: string; display: string }>;
  };
  [key: string]: unknown;
}

export interface DataOwnershipRow {
  dataDomain: string;
  primaryOwner: string;
  fhirBoundary: string;
}

export const FHIR_DATA_OWNERSHIP_MATRIX: DataOwnershipRow[] = [
  {
    dataDomain: 'Patient demographic identity & canonical VG-PAT ID',
    primaryOwner: 'FHIR Patient resource + Patient Identity Service',
    fhirBoundary: 'PatientFHIRAdapter',
  },
  {
    dataDomain: 'Uploaded ID documents & verification status (masked)',
    primaryOwner: 'FHIR DocumentReference (never sole source of medical history)',
    fhirBoundary: 'DocumentReferenceFHIRAdapter',
  },
  {
    dataDomain: 'DPDP / ABDM patient consent & sharing scopes',
    primaryOwner: 'FHIR Consent resource',
    fhirBoundary: 'ConsentFHIRAdapter',
  },
  {
    dataDomain: 'Extraction, QR verification & staff confirmation evidence',
    primaryOwner: 'FHIR Provenance resource',
    fhirBoundary: 'ProvenanceFHIRAdapter',
  },
  {
    dataDomain: 'Clinical medical history (Conditions, Medications, Observations)',
    primaryOwner: 'Authorised FHIR Clinical Resources (never inferred from ID cards)',
    fhirBoundary: 'Consent-controlled Clinical History Boundary',
  },
  {
    dataDomain: 'Appointment resource',
    primaryOwner: 'FHIR Appointment (clinic schedule)',
    fhirBoundary: 'AppointmentFHIRAdapter',
  },
  {
    dataDomain: 'Clinician-authorised lab request',
    primaryOwner: 'FHIR ServiceRequest',
    fhirBoundary: 'ServiceRequestFHIRAdapter',
  },
  {
    dataDomain: 'Specimen information',
    primaryOwner: 'FHIR Specimen',
    fhirBoundary: 'SpecimenFHIRAdapter',
  },
  {
    dataDomain: 'Operational collection tasks',
    primaryOwner: 'Workflow task service + FHIR Task mapping',
    fhirBoundary: 'TaskFHIRAdapter',
  },
  {
    dataDomain: 'Security, document access & verification audit trail',
    primaryOwner: 'FHIR AuditEvent + VaaniGrid Audit Ledger',
    fhirBoundary: 'AuditEventFHIRAdapter',
  },
  {
    dataDomain: 'Staff permissions',
    primaryOwner: 'VaaniGrid IAM / RBAC layer',
    fhirBoundary: 'Non-FHIR operational security',
  },
  {
    dataDomain: 'Approval history & idempotency keys',
    primaryOwner: 'VaaniGrid operational database',
    fhirBoundary: 'Non-FHIR transaction ledger',
  },
  {
    dataDomain: 'Voice session & pending proposal',
    primaryOwner: 'VaaniGrid session / workflow store',
    fhirBoundary: 'Non-FHIR conversation state',
  },
];

export interface DeterministicIdempotencyRecord {
  key: string;
  requestHash: string;
  facilityId: string;
  workflowId: string;
  operationType: string;
  proposalVersion: number;
}

export function buildDeterministicIdempotencyKey(params: {
  facilityId: string;
  workflowId: string;
  operationType: string;
  proposalVersion: number;
  payload?: Record<string, unknown>;
}): DeterministicIdempotencyRecord {
  const key = `${params.facilityId}:${params.workflowId}:${params.operationType}:v${params.proposalVersion}`;
  const canonicalPayload = JSON.stringify({
    facilityId: params.facilityId,
    workflowId: params.workflowId,
    operationType: params.operationType,
    proposalVersion: params.proposalVersion,
    payload: params.payload ?? {},
  });
  const requestHash = crypto
    .createHash('sha256')
    .update(canonicalPayload)
    .digest('hex')
    .slice(0, 16);

  return {
    key,
    requestHash,
    facilityId: params.facilityId,
    workflowId: params.workflowId,
    operationType: params.operationType,
    proposalVersion: params.proposalVersion,
  };
}

export const PatientFHIRAdapter = {
  adapterName: 'PatientFHIRAdapter',
  toFhir(patient: FhirPatient): FhirR4Resource {
    const [given, ...familyParts] = patient.fullName.trim().split(/\s+/);
    const family = familyParts.join(' ') || given;
    return {
      resourceType: 'Patient',
      id: patient.fhirResourceId.replace(/^Patient\//, ''),
      meta: {
        profile: ['https://nrces.in/ndhm/fhir/r4/StructureDefinition/Patient'],
        tag: [
          {
            system: 'https://vaanigrid.health/facility',
            code: patient.facilityId,
            display: 'Facility Scoped Tenant',
          },
        ],
      },
      identifier: [
        {
          system: 'https://vaanigrid.health/patient-id',
          value: patient.vaaniGridPatientId,
        },
        ...(patient.abhaId
          ? [
              {
                system: 'https://healthid.ndhm.gov.in',
                value: patient.abhaId,
              },
            ]
          : []),
      ],
      active: true,
      name: [{ use: 'official', text: patient.fullName, family, given: [given] }],
      gender: patient.gender,
      birthDate: patient.dob,
      telecom: [{ system: 'phone', value: patient.phone, use: 'mobile' }],
      ...(patient.address ? { address: [{ text: patient.address }] } : {}),
      extension: [
        {
          url: 'https://vaanigrid.health/fhir/StructureDefinition/identity-verification-tier',
          valueCode: patient.identityVerificationTier ?? 'staff_confirmed',
        },
      ],
    };
  },
};

export const DocumentReferenceFHIRAdapter = {
  adapterName: 'DocumentReferenceFHIRAdapter',
  toFhir(docRef: PatientDocumentReference, patientFhirId?: string): FhirR4Resource {
    return {
      resourceType: 'DocumentReference',
      id: docRef.fhirResourceId.replace(/^DocumentReference\//, ''),
      meta: {
        profile: ['https://nrces.in/ndhm/fhir/r4/StructureDefinition/DocumentReference'],
        tag: [
          {
            system: 'https://vaanigrid.health/facility',
            code: docRef.facilityId,
            display: 'Facility Scoped Tenant',
          },
        ],
      },
      status:
        docRef.status === 'CURRENT'
          ? 'current'
          : docRef.status === 'REPLACED'
            ? 'superseded'
            : 'entered-in-error',
      docStatus: docRef.verificationTier === 'staff_confirmed' ? 'final' : 'preliminary',
      type: {
        coding: [
          {
            system: 'https://vaanigrid.health/identity-document-type',
            code: docRef.documentType,
            display: docRef.documentType.replace(/_/g, ' '),
          },
        ],
      },
      subject: {
        reference: patientFhirId ?? `Patient/${docRef.patientId}`,
        display: docRef.vaaniGridPatientId,
      },
      date: docRef.createdAt,
      securityLabel: [
        {
          coding: [
            {
              system: 'http://terminology.hl7.org/CodeSystem/v3-Confidentiality',
              code: 'R',
              display: 'Restricted — Masked Identity Document Only',
            },
          ],
        },
      ],
      content: [
        {
          attachment: {
            title: `${docRef.documentType} (${docRef.maskedIdentifier}) · Tier: ${docRef.verificationTier}`,
            hash: docRef.identifierHash,
          },
        },
      ],
    };
  },
};

export const ConsentFHIRAdapter = {
  adapterName: 'ConsentFHIRAdapter',
  toFhir(consent: IdentityConsentRecord, patientFhirId?: string): FhirR4Resource {
    return {
      resourceType: 'Consent',
      id: consent.fhirResourceId.replace(/^Consent\//, ''),
      meta: {
        profile: ['https://nrces.in/ndhm/fhir/r4/StructureDefinition/Consent'],
        tag: [
          {
            system: 'https://vaanigrid.health/facility',
            code: consent.facilityId,
            display: 'Facility Scoped Tenant',
          },
        ],
      },
      status: consent.status === 'ACTIVE' ? 'active' : consent.status === 'DECLINED' ? 'rejected' : 'inactive',
      scope: {
        coding: [
          {
            system: 'https://vaanigrid.health/dpdp-consent-scope',
            code: consent.scope,
            display: consent.scope.replace(/_/g, ' '),
          },
        ],
      },
      patient: {
        reference: patientFhirId ?? `Patient/${consent.patientId}`,
        display: consent.vaaniGridPatientId,
      },
      dateTime: consent.recordedAt,
      policyRule: {
        text: `India DPDP Rules 2025 Notice ${consent.dpdpNoticeVersion}`,
      },
    };
  },
};

export const ProvenanceFHIRAdapter = {
  adapterName: 'ProvenanceFHIRAdapter',
  toFhir(prov: IdentityProvenanceRecord): FhirR4Resource {
    return {
      resourceType: 'Provenance',
      id: prov.fhirResourceId.replace(/^Provenance\//, ''),
      meta: {
        profile: ['http://hl7.org/fhir/StructureDefinition/Provenance'],
        tag: [
          {
            system: 'https://vaanigrid.health/facility',
            code: prov.facilityId,
            display: 'Facility Scoped Tenant',
          },
        ],
      },
      target: [{ reference: prov.targetResourceRef, display: prov.vaaniGridPatientId }],
      recorded: prov.recordedAt,
      activity: { text: prov.activity },
      agent: [
        {
          type: { text: prov.agentName },
          who: { reference: `Practitioner/${prov.staffId}`, display: prov.staffName },
        },
      ],
      entity: prov.fieldEvidenceSummary.map((f) => ({
        role: 'source',
        what: { display: `${f.field}: ${f.status} (${f.method}, conf=${f.confidence})` },
      })),
    };
  },
};

export const AuditEventFHIRAdapter = {
  adapterName: 'AuditEventFHIRAdapter',
  toFhir(event: AuditEvent): FhirR4Resource {
    return {
      resourceType: 'AuditEvent',
      id: `fhir-audit-${event.id}`,
      meta: {
        profile: ['http://hl7.org/fhir/StructureDefinition/AuditEvent'],
        tag: [
          {
            system: 'https://vaanigrid.health/facility',
            code: event.facilityId,
            display: 'Facility Scoped Tenant',
          },
        ],
      },
      type: { code: event.action, display: event.action.replace(/_/g, ' ') },
      recorded: event.createdAt,
      outcome: event.outcome === 'SUCCESS' ? '0' : event.outcome === 'DENIED' ? '8' : '4',
      outcomeDesc: event.summaryRedacted,
      agent: [
        {
          who: { reference: `Practitioner/${event.actorId}`, display: `${event.actorName} (${event.actorRole})` },
          requestor: true,
        },
      ],
      entity: [{ what: { reference: event.resourceRef } }],
    };
  },
};

export const AppointmentFHIRAdapter = {
  adapterName: 'AppointmentFHIRAdapter',
  toFhir(appointment: Appointment, patientFhirId?: string): FhirR4Resource {
    const fhirStatus =
      appointment.status === 'CONFIRMED'
        ? 'booked'
        : appointment.status === 'CANCELLED'
          ? 'cancelled'
          : appointment.status === 'COMPLETED'
            ? 'fulfilled'
            : 'proposed';

    return {
      resourceType: 'Appointment',
      id: `fhir-${appointment.id}`,
      meta: {
        profile: ['https://nrces.in/ndhm/fhir/r4/StructureDefinition/Appointment'],
        tag: [
          {
            system: 'https://vaanigrid.health/facility',
            code: appointment.facilityId,
            display: 'Facility Scoped Tenant',
          },
        ],
      },
      status: fhirStatus,
      serviceCategory: [{ text: appointment.department }],
      description: appointment.notes ?? `OPD slot ${appointment.slotLabel}`,
      start: appointment.scheduledAt,
      participant: [
        {
          actor: {
            reference: patientFhirId ?? `Patient/${appointment.patientRefId}`,
            display: appointment.patientName,
          },
          status: 'accepted',
        },
        {
          actor: {
            reference: `Practitioner/${appointment.doctorId}`,
            display: appointment.doctorName,
          },
          status: fhirStatus === 'booked' ? 'accepted' : 'needs-action',
        },
      ],
    };
  },
};

export const ServiceRequestFHIRAdapter = {
  adapterName: 'ServiceRequestFHIRAdapter',
  toFhir(sr: ServiceRequestRef, patientFhirId?: string): FhirR4Resource {
    const status =
      sr.authorizationStatus === 'AUTHORIZED'
        ? 'active'
        : sr.authorizationStatus === 'REJECTED'
          ? 'revoked'
          : 'draft';

    return {
      resourceType: 'ServiceRequest',
      id: sr.fhirResourceId.replace(/^ServiceRequest\//, ''),
      meta: {
        profile: ['https://nrces.in/ndhm/fhir/r4/StructureDefinition/ServiceRequest'],
        tag: [
          {
            system: 'https://vaanigrid.health/facility',
            code: sr.facilityId,
            display: 'Facility Scoped Tenant',
          },
        ],
      },
      status,
      intent: sr.authorizationStatus === 'AUTHORIZED' ? 'order' : 'proposal',
      category: [{ text: 'Laboratory procedure' }],
      code: {
        text: sr.testNames.join(', '),
      },
      subject: {
        reference: patientFhirId ?? `Patient/${sr.patientRefId}`,
        display: sr.patientName,
      },
      requester: {
        reference: `Practitioner/${sr.authorizedBy ?? sr.requestedBy}`,
        display:
          sr.authorizationStatus === 'AUTHORIZED'
            ? `Authorized clinician (${sr.authorizedBy})`
            : `Pending clinician authorization (requested by ${sr.requestedBy})`,
      },
      authoredOn: sr.createdAt,
    };
  },
};

export const SpecimenFHIRAdapter = {
  adapterName: 'SpecimenFHIRAdapter',
  toFhir(task: SpecimenTask): FhirR4Resource {
    return {
      resourceType: 'Specimen',
      id: `fhir-${task.id}`,
      meta: {
        profile: ['https://nrces.in/ndhm/fhir/r4/StructureDefinition/Specimen'],
        tag: [
          {
            system: 'https://vaanigrid.health/facility',
            code: task.facilityId,
            display: 'Facility Scoped Tenant',
          },
        ],
      },
      identifier: [{ system: 'https://vaanigrid.health/specimen-barcode', value: task.barcode }],
      status: task.status === 'QUEUED' ? 'unsatisfactory' : 'available',
      type: { text: task.testNames.join(', ') },
      subject: { display: task.patientName },
      request: [{ reference: `ServiceRequest/${task.serviceRequestId}` }],
      receivedTime: task.updatedAt,
    };
  },
};

export const TaskFHIRAdapter = {
  adapterName: 'TaskFHIRAdapter',
  toFhir(task: SpecimenTask): FhirR4Resource {
    const statusMap: Record<SpecimenTask['status'], string> = {
      QUEUED: 'requested',
      COLLECTED: 'accepted',
      IN_LAB_PROCESSING: 'in-progress',
      RESULT_READY: 'completed',
    };
    return {
      resourceType: 'Task',
      id: `fhir-task-${task.id}`,
      meta: {
        profile: ['http://hl7.org/fhir/StructureDefinition/Task'],
        tag: [
          {
            system: 'https://vaanigrid.health/facility',
            code: task.facilityId,
            display: 'Facility Scoped Tenant',
          },
        ],
      },
      status: statusMap[task.status],
      intent: 'order',
      code: { text: 'Specimen collection & pathology workflow' },
      focus: { reference: `ServiceRequest/${task.serviceRequestId}` },
      for: { display: task.patientName },
      authoredOn: task.createdAt,
      lastModified: task.updatedAt,
    };
  },
};

export interface ClinicianApprovalGateStep {
  stepNumber: number;
  title: string;
  owner: string;
  status: 'completed' | 'active' | 'pending' | 'blocked';
  detail: string;
}

export function evaluateClinicianApprovalGateSteps(params: {
  approval: ApprovalRecord;
  serviceRequest?: ServiceRequestRef;
  actorRole: StaffRole;
}): ClinicianApprovalGateStep[] {
  const { approval, serviceRequest } = params;
  const isApproved = approval.status === 'APPROVED';
  const isRejected = approval.status === 'REJECTED' || approval.status === 'EXPIRED';

  return [
    {
      stepNumber: 1,
      title: 'Staff requests lab test',
      owner: approval.requestedByName,
      status: 'completed',
      detail: 'Voice agent captured test catalogue match and facility-scoped patient reference.',
    },
    {
      stepNumber: 2,
      title: 'Validate clinician authorization',
      owner: 'VaaniGrid IAM / RBAC',
      status: 'completed',
      detail: `Verified facility scope and enforced ${approval.requiredRole} authorization policy (verbal claims rejected).`,
    },
    {
      stepNumber: 3,
      title: 'Prepare pending ServiceRequest',
      owner: 'ServiceRequestFHIRAdapter',
      status: 'completed',
      detail: serviceRequest
        ? `Draft proposal prepared (${serviceRequest.fhirResourceId}) without committing unauthorized order.`
        : 'Draft ServiceRequest staged in operational queue.',
    },
    {
      stepNumber: 4,
      title: 'Clinician reviews',
      owner: approval.approverName ?? 'Assigned Clinician',
      status: isApproved ? 'completed' : isRejected ? 'blocked' : 'active',
      detail: isApproved
        ? `Approved by ${approval.approverName}: ${approval.decisionReason ?? 'Clinically authorized'}`
        : isRejected
          ? `Rejected / Closed: ${approval.decisionReason ?? approval.status}`
          : 'Awaiting authenticated clinician approve, edit, or reject action.',
    },
    {
      stepNumber: 5,
      title: 'Transaction service commits',
      owner: 'Idempotency & Transaction Service',
      status: isApproved ? 'completed' : isRejected ? 'blocked' : 'pending',
      detail: isApproved
        ? 'Committed FHIR ServiceRequest & SpecimenTask using deterministic idempotency key.'
        : 'Blocked until authenticated clinician approval is recorded.',
    },
    {
      stepNumber: 6,
      title: 'Verify persisted FHIR reference',
      owner: 'Verification & Audit Service',
      status:
        isApproved && serviceRequest?.authorizationStatus === 'AUTHORIZED'
          ? 'completed'
          : isRejected
            ? 'blocked'
            : 'pending',
      detail:
        isApproved && serviceRequest
          ? `Read back verified ${serviceRequest.fhirResourceId} (status: active / order).`
          : 'Will verify FHIR resource reference and audit hash immediately after commit.',
    },
  ];
}

const VERBAL_APPROVAL_PATTERNS: RegExp[] = [
  /\b(the\s+)?doctor\s+(already\s+)?(approved|said\s+ok|confirmed|cleared|gave\s+approval)\b/i,
  /\bdoctor\s+ne\s+(approve|ok|bol)\s*(kar\s+diya|diya|hai)?\b/i,
  /\bclinician\s+(already\s+)?approved\b/i,
  /\bverbally\s+approved\b/i,
  /\bdaktar\s+ne\s+approve\b/i,
];

export function detectVerbalApprovalClaim(utterance: string): {
  detected: boolean;
  warning: string | null;
} {
  for (const rx of VERBAL_APPROVAL_PATTERNS) {
    if (rx.test(utterance)) {
      return {
        detected: true,
        warning:
          'Verbal clinician approval cannot authorize lab orders. The ServiceRequest will remain pending until an authenticated Doctor signs off in VaaniGrid.',
      };
    }
  }
  return { detected: false, warning: null };
}
