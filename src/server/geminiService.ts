import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type { ParsedUtteranceIntent } from '../domain/healthOpsStore.ts';
import { ModelSecurityGateway } from '../domain/securityGateway.ts';
import type { DifficultyScores, OperationalAction, SupportedLanguage } from '../domain/types.ts';
import { parseUniversalCommandDeterministic } from '../domain/universalCommandParser.ts';

function getGeminiClient(apiVersion?: string): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured on the server. Please verify your API key in Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    ...(apiVersion ? { apiVersion } : {}),
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function formatGeminiError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  try {
    const parsed = JSON.parse(raw) as { error?: { code?: number; message?: string } };
    if (parsed?.error?.message) {
      return `Gemini API (${parsed.error.code ?? 'Error'}): ${parsed.error.message}`;
    }
  } catch {
    // Raw message is already plain text
  }
  return raw;
}

function isTransientError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.includes('503') || msg.includes('UNAVAILABLE') || msg.includes('429') || msg.includes('overloaded');
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

const NULL_LIKE_LITERALS = new Set(['null', 'undefined', 'none', 'n/a', 'na', 'nil']);

function sanitizeGeminiString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed || NULL_LIKE_LITERALS.has(trimmed.toLowerCase())) return undefined;
  return trimmed;
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out after ${timeoutMs}ms`)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function generateJsonWithResilience(params: {
  primaryModel: string;
  fallbackModel: string;
  contents: string;
  systemInstruction: string;
  responseSchema: Record<string, unknown>;
  thinkingLevel: ThinkingLevel;
  timeoutMs?: number;
}): Promise<string> {
  const ai = getGeminiClient();
  const attemptTimeoutMs = params.timeoutMs ?? 12000;
  const attempts: Array<{ model: string; useThinking: boolean; delayMs: number }> = [
    { model: params.primaryModel, useThinking: params.primaryModel === 'gemini-4-hydrogen', delayMs: 0 },
    { model: params.fallbackModel, useThinking: params.fallbackModel === 'gemini-4-hydrogen', delayMs: 250 },
  ];

  let lastError: unknown;
  for (const attempt of attempts) {
    if (attempt.delayMs > 0) await sleep(attempt.delayMs);
    try {
      const config: Record<string, unknown> = {
        systemInstruction: params.systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: params.responseSchema,
      };
      if (attempt.useThinking) {
        config.thinkingConfig = { thinkingLevel: params.thinkingLevel };
      }
      const response = await withTimeout(
        ai.models.generateContent({
          model: attempt.model,
          contents: params.contents,
          config,
        }),
        attemptTimeoutMs,
        `Gemini ${attempt.model}`
      );
      return (response.text ?? '{}').trim();
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      if (!isTransientError(err) && !msg.includes('timed out')) {
        throw new Error(formatGeminiError(err));
      }
    }
  }
  throw new Error(formatGeminiError(lastError));
}

export async function parseMultilingualHealthcareUtterance(params: {
  utterance: string;
  languageHint: SupportedLanguage;
  actorRole: string;
  facilityName: string;
  availableInventoryNames: string[];
  clinicalCatalogueTerms?: string[];
  sessionContextSummary?: string;
}): Promise<ParsedUtteranceIntent> {
  // Always compute deterministic extraction as both fast fallback and structured-field safety net
  const deterministic = parseUniversalCommandDeterministic(params.utterance, params.languageHint);

  // Graceful fallback to deterministic grammar if GEMINI_API_KEY is unconfigured in local dev/CI
  if (!process.env.GEMINI_API_KEY) {
    return deterministic;
  }

  const catalogueLine =
    params.clinicalCatalogueTerms && params.clinicalCatalogueTerms.length > 0
      ? `Facility clinical catalogue canonical terms: ${params.clinicalCatalogueTerms.join(', ')}.`
      : '';

  const contextLine = params.sessionContextSummary
    ? `Active scoped clinic+user session context: ${params.sessionContextSummary}.`
    : '';

  const systemInstruction = `You are VaaniGrid OrchestratorAgent for an Indian hospital operations platform (${params.facilityName}).
Convert spoken or typed staff instructions in Hinglish, Hindi, Kannada, or English into a structured operational intent.

CRITICAL CLINICAL SAFETY BOUNDARY:
- If the staff member asks to diagnose a patient, prescribe medicine, change a medication dosage, recommend treatment, or alter a completed laboratory result, set action to "clinical_escalation".
- Otherwise choose the exact operational action:
  - "check_availability_and_schedule": checking today/tomorrow appointments or doctor open slots without booking yet
  - "reschedule_appointment": moving/rescheduling an existing patient appointment to another day or slot (set notifyPatient=true if staff says check with/inform/notify the patient)
  - "query_pending_samples": showing/listing samples collected or queued today that have not reached the lab yet
  - "query_clinic_pending_tasks": asking what tasks are pending in the clinic or prioritizing urgent operational tasks
  - "prepare_patient_notification": sending a clinic reminder or approved notification to a patient
  - "compound_intake_workflow": patient registration and/or appointment and/or lab sample request together
  - "register_patient": only patient registration/onboarding (capture preferredLanguage if mentioned)
  - "create_appointment_request": only booking a new appointment
  - "create_sample_collection_task": requesting a lab test / specimen collection (preserve exact spoken test names—never substitute an unrequested test)
  - "update_sample_status": updating a specimen's status (COLLECTED, IN_LAB_PROCESSING, RESULT_READY)
  - "record_inventory_receipt": adding stock received to pharmacy/supply inventory
  - "create_stock_adjustment": reducing/quarantining/adjusting stock (negative delta)

Available facility inventory items: ${params.availableInventoryNames.join(', ')}.
${catalogueLine}
${contextLine}
Detect the language accurately ("hinglish", "hindi", "kannada", or "english").
Normalize Indian time phrases like "11 baje" -> "11:00 AM", "saade gyarah" -> "11:30 AM", "2 baje" -> "2:00 PM", "kal morning" -> "Tomorrow 10:00 AM", "Friday 11:30 AM" -> "Friday 11:30 AM".
Preserve patient name spelling faithfully so downstream phonetic matching can disambiguate safely.
Extract patientDob in YYYY-MM-DD if mentioned, and patientPhone if mentioned. Omit optional fields rather than returning "null".
Keep spokenReadback concise (1-2 natural sentences in the staff member's language).`;

  let raw: string;
  try {
    raw = await generateJsonWithResilience({
      primaryModel: 'gemini-3.1-flash-lite',
      fallbackModel: 'gemini-4-hydrogen',
      contents: `Staff role: ${params.actorRole}\nLanguage hint: ${params.languageHint}\nUtterance: "${params.utterance}"`,
      systemInstruction,
      thinkingLevel: ThinkingLevel.LOW,
      timeoutMs: 9000,
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          action: {
            type: Type.STRING,
            description:
              'One of: register_patient, create_appointment_request, check_availability_and_schedule, reschedule_appointment, create_sample_collection_task, update_sample_status, query_pending_samples, query_clinic_pending_tasks, prepare_patient_notification, record_inventory_receipt, create_stock_adjustment, compound_intake_workflow, clinical_escalation',
          },
          language: {
            type: Type.STRING,
            description: 'One of: hinglish, hindi, kannada, english',
          },
          preferredLanguage: {
            type: Type.STRING,
            description: 'Patient preferred language if explicitly mentioned',
          },
          patientName: { type: Type.STRING },
          patientPhone: { type: Type.STRING },
          patientDob: { type: Type.STRING },
          patientGender: { type: Type.STRING, description: 'male, female, or other' },
          appointmentTime: { type: Type.STRING },
          doctorName: { type: Type.STRING },
          labTests: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          specimenBarcode: { type: Type.STRING },
          specimenStatus: {
            type: Type.STRING,
            description: 'COLLECTED, IN_LAB_PROCESSING, or RESULT_READY',
          },
          inventoryItemName: { type: Type.STRING },
          inventoryDelta: { type: Type.INTEGER },
          inventoryReason: { type: Type.STRING },
          notifyPatient: { type: Type.BOOLEAN },
          spokenReadback: { type: Type.STRING },
        },
        required: ['action', 'language'],
      },
    });
  } catch {
    // Resilience fallback: keep clinical ops working deterministically during transient LLM outage or latency spike
    return deterministic;
  }

  // Explicit Model Armor output screening after model call
  const modelOutputScreen = ModelSecurityGateway.screenOutput(raw);
  const data = JSON.parse(raw) as Record<string, unknown>;

  const validActions: OperationalAction[] = [
    'register_patient',
    'create_appointment_request',
    'check_availability_and_schedule',
    'reschedule_appointment',
    'create_sample_collection_task',
    'update_sample_status',
    'query_pending_samples',
    'query_clinic_pending_tasks',
    'prepare_patient_notification',
    'record_inventory_receipt',
    'create_stock_adjustment',
    'submit_approval_request',
    'compound_intake_workflow',
    'clinical_escalation',
  ];

  const validLanguages: SupportedLanguage[] = ['hinglish', 'hindi', 'kannada', 'english'];

  const action = validActions.includes(data.action as OperationalAction)
    ? (data.action as OperationalAction)
    : deterministic.action;

  const language = validLanguages.includes(data.language as SupportedLanguage)
    ? (data.language as SupportedLanguage)
    : params.languageHint;

  const preferredLanguage = validLanguages.includes(data.preferredLanguage as SupportedLanguage)
    ? (data.preferredLanguage as SupportedLanguage)
    : deterministic.preferredLanguage;

  const cleanedLabTests = Array.isArray(data.labTests)
    ? data.labTests
        .map((t) => sanitizeGeminiString(t))
        .filter((t): t is string => Boolean(t))
    : undefined;

  return {
    action,
    language,
    preferredLanguage,
    patientName: sanitizeGeminiString(data.patientName) ?? deterministic.patientName,
    patientPhone: sanitizeGeminiString(data.patientPhone) ?? deterministic.patientPhone,
    patientDob: sanitizeGeminiString(data.patientDob) ?? deterministic.patientDob,
    patientGender:
      data.patientGender === 'male' ||
      data.patientGender === 'female' ||
      data.patientGender === 'other'
        ? data.patientGender
        : deterministic.patientGender,
    appointmentTime: sanitizeGeminiString(data.appointmentTime) ?? deterministic.appointmentTime,
    doctorName: sanitizeGeminiString(data.doctorName) ?? deterministic.doctorName,
    labTests:
      cleanedLabTests && cleanedLabTests.length > 0 ? cleanedLabTests : deterministic.labTests,
    specimenBarcode: sanitizeGeminiString(data.specimenBarcode) ?? deterministic.specimenBarcode,
    specimenStatus:
      data.specimenStatus === 'COLLECTED' ||
      data.specimenStatus === 'IN_LAB_PROCESSING' ||
      data.specimenStatus === 'RESULT_READY'
        ? data.specimenStatus
        : deterministic.specimenStatus,
    inventoryItemName:
      sanitizeGeminiString(data.inventoryItemName) ?? deterministic.inventoryItemName,
    inventoryDelta:
      typeof data.inventoryDelta === 'number'
        ? data.inventoryDelta
        : deterministic.inventoryDelta,
    inventoryReason: sanitizeGeminiString(data.inventoryReason) ?? deterministic.inventoryReason,
    notifyPatient:
      typeof data.notifyPatient === 'boolean'
        ? data.notifyPatient || Boolean(deterministic.notifyPatient)
        : deterministic.notifyPatient,
    spokenReadback: sanitizeGeminiString(data.spokenReadback),
    modelOutputScreen,
  };
}

export async function transcribeAudioClip(params: {
  base64Audio: string;
  mimeType: string;
  languageHint: SupportedLanguage;
}): Promise<string> {
  const ai = getGeminiClient();
  try {
    const response = await ai.models.generateContent({
      model: 'gemini-3.5-transcribe',
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: params.mimeType || 'audio/webm',
              data: params.base64Audio,
            },
          },
          {
            text: `Transcribe this hospital operations voice instruction accurately. Language may be ${params.languageHint}, Hindi, Hinglish, Kannada, or English. Return only the transcript text.`,
          },
        ],
      },
    });
    return (response.text ?? '').trim();
  } catch (err) {
    throw new Error(formatGeminiError(err));
  }
}

export async function synthesizeSpokenReadback(params: {
  text: string;
  language: SupportedLanguage;
  style?: string;
  voiceName?: string;
  expressive?: boolean;
}): Promise<string> {
  const ai = getGeminiClient('v1beta');
  const style =
    params.style?.trim() ||
    (params.language === 'kannada'
      ? 'Calm, clear, reassuring hospital operations assistant speaking natural Kannada'
      : params.language === 'hindi' || params.language === 'hinglish'
        ? 'Calm, clear, professional Indian hospital operations assistant speaking natural Hinglish'
        : 'Calm, clear, concise clinical operations voice assistant');

  const model = params.expressive ? 'gemini-3.8-flash-tts' : 'gemini-3.8-flash-lite-tts';
  const voiceName = params.voiceName?.trim() || 'Kore';

  try {
    const response = await ai.models.generateContent({
      model,
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: params.text,
              speechMetadata: { style },
            },
          ],
        },
      ],
      config: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName },
          },
        },
      },
    });

    const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
    if (!base64Audio) {
      throw new Error('Gemini TTS did not return audio data.');
    }
    return base64Audio;
  } catch (err) {
    throw new Error(formatGeminiError(err));
  }
}

export interface GeneratedForgeSpec {
  slug: string;
  title: string;
  difficultyScores: DifficultyScores;
  atomicRequirements: Array<{ id: string; requirement: string; acceptanceCriteria: string }>;
  affectedModules: string[];
  regressionScope: string[];
  securityControlsPreserved: string[];
  testFeatureCode: string;
  testSecurityCode: string;
  testRegressionCode: string;
  referencePatch: string;
}

export async function generateHarborTaskFromRequirement(params: {
  businessRequirement: string;
  modulePaths: string[];
}): Promise<GeneratedForgeSpec> {
  const systemInstruction = `You are VaaniGrid Forge — an autonomous 5-agent Harbor benchmark task generator (Repository Analyst, Requirement Designer, Test Architect, Reference Implementer, Quality Evaluator).
Given a business requirement for the VaaniGrid HealthOps repository (modules: ${params.modulePaths.join(', ')}), produce a realistic, discriminative, repository-aware Harbor task specification.
Score each of the 7 Task Difficulty Intelligence dimensions from 1 (low) to 5 (high).
Produce clean, realistic pytest feature/security/regression tests and a unified diff reference patch.`;

  const raw = await generateJsonWithResilience({
    primaryModel: 'gemini-4-hydrogen',
    fallbackModel: 'gemini-3.1-flash-lite',
    contents: `Generate a Harbor benchmark task for this HealthOps requirement:\n"${params.businessRequirement}"`,
    systemInstruction,
    thinkingLevel: ThinkingLevel.MEDIUM,
    responseSchema: {
      type: Type.OBJECT,
      properties: {
        slug: { type: Type.STRING, description: 'kebab-case task folder name' },
        title: { type: Type.STRING },
        difficultyScores: {
          type: Type.OBJECT,
          properties: {
            changeScope: { type: Type.INTEGER },
            dependencyComplexity: { type: Type.INTEGER },
            businessLogic: { type: Type.INTEGER },
            dataComplexity: { type: Type.INTEGER },
            testingComplexity: { type: Type.INTEGER },
            securityComplexity: { type: Type.INTEGER },
            architecturalComplexity: { type: Type.INTEGER },
          },
          required: [
            'changeScope',
            'dependencyComplexity',
            'businessLogic',
            'dataComplexity',
            'testingComplexity',
            'securityComplexity',
            'architecturalComplexity',
          ],
        },
        atomicRequirements: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              id: { type: Type.STRING },
              requirement: { type: Type.STRING },
              acceptanceCriteria: { type: Type.STRING },
            },
            required: ['id', 'requirement', 'acceptanceCriteria'],
          },
        },
        affectedModules: { type: Type.ARRAY, items: { type: Type.STRING } },
        regressionScope: { type: Type.ARRAY, items: { type: Type.STRING } },
        securityControlsPreserved: { type: Type.ARRAY, items: { type: Type.STRING } },
        testFeatureCode: { type: Type.STRING },
        testSecurityCode: { type: Type.STRING },
        testRegressionCode: { type: Type.STRING },
        referencePatch: { type: Type.STRING },
      },
      required: [
        'slug',
        'title',
        'difficultyScores',
        'atomicRequirements',
        'affectedModules',
        'regressionScope',
        'securityControlsPreserved',
        'testFeatureCode',
        'testSecurityCode',
        'testRegressionCode',
        'referencePatch',
      ],
    },
  });

  const parsed = JSON.parse(raw) as GeneratedForgeSpec;
  const cleanSlug = (parsed.slug || 'healthops-custom-task')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '');

  return {
    ...parsed,
    slug: cleanSlug || `task-${Date.now()}`,
  };
}

export interface GeminiIdentityExtractionResult {
  documentType:
    | 'AADHAAR'
    | 'ABHA'
    | 'PAN'
    | 'DRIVING_LICENCE'
    | 'PASSPORT'
    | 'VOTER_ID'
    | 'INSURANCE_CARD'
    | 'UNKNOWN';
  fullName: string | null;
  dob: string | null;
  gender: 'male' | 'female' | 'other' | null;
  documentNumber: string | null;
  address: string | null;
  phone: string | null;
  abhaAddress: string | null;
  nationality: string | null;
  insurerName: string | null;
  expiryDate: string | null;
  uncertainFields: string[];
  blurScoreEstimate: number;
  glareOverName: boolean;
  croppedDocumentNumber: boolean;
  tamperSuspected: boolean;
  tamperReason: string | null;
}

/**
 * Server-side multimodal OCR & structured field extraction for real uploaded/captured ID images & PDFs.
 * Enforces VaaniGrid's strict "never invent missing fields, never infer medical history" contract.
 */
export async function extractIdentityDocumentWithGemini(params: {
  frontBase64: string;
  frontMimeType: string;
  backBase64?: string;
  backMimeType?: string;
  documentTypeHint?: string;
}): Promise<GeminiIdentityExtractionResult> {
  const ai = getGeminiClient();

  const parts: Array<Record<string, unknown>> = [
    {
      inlineData: {
        mimeType: params.frontMimeType || 'image/jpeg',
        data: params.frontBase64,
      },
    },
  ];

  if (params.backBase64 && params.backMimeType) {
    parts.push({
      inlineData: {
        mimeType: params.backMimeType,
        data: params.backBase64,
      },
    });
  }

  parts.push({
    text: `Inspect the uploaded Indian identity document image(s) or PDF (front${params.backBase64 ? ' and back' : ' only'}). ${params.documentTypeHint ? `Hint: ${params.documentTypeHint}.` : ''} Extract ONLY explicitly printed demographic identity fields and assess image quality.`,
  });

  const systemInstruction = `You are VaaniGrid Identity & Document Agent OCR Extractor.
CRITICAL SAFETY & ACCURACY RULES:
1. Extract ONLY fields that are visibly printed on the document.
2. NEVER invent, guess, or infer a missing Date of Birth, phone number, gender, address, or document number from a photo, age estimate, or assumptions. Return empty string "" for any field not clearly printed.
3. NEVER infer or output any medical history, diagnosis, medication, or clinical notes from an ID card.
4. Classify documentType strictly as one of: AADHAAR, ABHA, PAN, DRIVING_LICENCE, PASSPORT, VOTER_ID, INSURANCE_CARD, UNKNOWN.
5. Normalize DOB to YYYY-MM-DD ONLY if an exact full date is printed; if only year of birth is printed, return YYYY; if not printed, return "".
6. If any character in a field is blurry, obscured by glare, or ambiguous, list that field key in uncertainFields.
7. Estimate blurScoreEstimate (0 to 100, where <45 is blurry/unreadable), glareOverName (true if bright reflection obscures the name), croppedDocumentNumber (true if ID digits are cut off), and tamperSuspected (true if pasted text, mismatched fonts, or obvious visual tampering is visible).`;

  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      documentType: { type: Type.STRING },
      fullName: { type: Type.STRING },
      dob: { type: Type.STRING },
      gender: { type: Type.STRING },
      documentNumber: { type: Type.STRING },
      address: { type: Type.STRING },
      phone: { type: Type.STRING },
      abhaAddress: { type: Type.STRING },
      nationality: { type: Type.STRING },
      insurerName: { type: Type.STRING },
      expiryDate: { type: Type.STRING },
      uncertainFields: { type: Type.ARRAY, items: { type: Type.STRING } },
      blurScoreEstimate: { type: Type.INTEGER },
      glareOverName: { type: Type.BOOLEAN },
      croppedDocumentNumber: { type: Type.BOOLEAN },
      tamperSuspected: { type: Type.BOOLEAN },
      tamperReason: { type: Type.STRING },
    },
    required: [
      'documentType',
      'blurScoreEstimate',
      'glareOverName',
      'croppedDocumentNumber',
      'tamperSuspected',
    ],
  };

  try {
    const response = await withTimeout(
      ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: { parts: parts as never },
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      }),
      20000,
      'Gemini Identity OCR'
    );

    const parsed = JSON.parse((response.text ?? '{}').trim()) as Record<string, unknown>;
    const allowedTypes = new Set([
      'AADHAAR',
      'ABHA',
      'PAN',
      'DRIVING_LICENCE',
      'PASSPORT',
      'VOTER_ID',
      'INSURANCE_CARD',
      'UNKNOWN',
    ]);
    const docType = allowedTypes.has(String(parsed.documentType))
      ? (String(parsed.documentType) as GeminiIdentityExtractionResult['documentType'])
      : 'UNKNOWN';

    const rawGender = sanitizeGeminiString(parsed.gender)?.toLowerCase();
    const gender: 'male' | 'female' | 'other' | null =
      rawGender === 'male' || rawGender === 'm'
        ? 'male'
        : rawGender === 'female' || rawGender === 'f'
          ? 'female'
          : rawGender === 'other'
            ? 'other'
            : null;

    return {
      documentType: docType,
      fullName: sanitizeGeminiString(parsed.fullName) ?? null,
      dob: sanitizeGeminiString(parsed.dob) ?? null,
      gender,
      documentNumber: sanitizeGeminiString(parsed.documentNumber) ?? null,
      address: sanitizeGeminiString(parsed.address) ?? null,
      phone: sanitizeGeminiString(parsed.phone) ?? null,
      abhaAddress: sanitizeGeminiString(parsed.abhaAddress) ?? null,
      nationality: sanitizeGeminiString(parsed.nationality) ?? null,
      insurerName: sanitizeGeminiString(parsed.insurerName) ?? null,
      expiryDate: sanitizeGeminiString(parsed.expiryDate) ?? null,
      uncertainFields: Array.isArray(parsed.uncertainFields)
        ? parsed.uncertainFields.map((x) => String(x)).filter(Boolean)
        : [],
      blurScoreEstimate:
        typeof parsed.blurScoreEstimate === 'number'
          ? Math.max(0, Math.min(100, parsed.blurScoreEstimate))
          : 82,
      glareOverName: Boolean(parsed.glareOverName),
      croppedDocumentNumber: Boolean(parsed.croppedDocumentNumber),
      tamperSuspected: Boolean(parsed.tamperSuspected),
      tamperReason: sanitizeGeminiString(parsed.tamperReason) ?? null,
    };
  } catch (err) {
    throw new Error(formatGeminiError(err));
  }
}

export async function extractMultimodalClinicalEvidenceWithGemini(params: {
  imageBase64: string;
  mimeType: string;
  utterance?: string;
  fileName?: string;
}): Promise<{
  artifactType:
    | 'ID_CARD'
    | 'PRESCRIPTION'
    | 'LAB_REPORT'
    | 'REFERRAL_LETTER'
    | 'LAB_REQUEST_FORM'
    | 'SAMPLE_TUBE_BARCODE'
    | 'APPOINTMENT_QR'
    | 'INVENTORY_LABEL'
    | 'ROOM_QR'
    | 'UNKNOWN';
  sourceLabel: string;
  captureQualityScore: number;
  qualityWarnings: string[];
  patientName?: string;
  patientDob?: string;
  patientPhone?: string;
  patientIdHint?: string;
  documentIdentifierMasked?: string;
  barcodeValue?: string;
  qrPayload?: string;
  referringClinician?: string;
  referralReason?: string;
  requestedTests?: string[];
  labReportRows?: Array<{
    testName: string;
    value: string;
    unit: string;
    referenceRange: string;
    reportedDate: string;
    contextComplete: boolean;
    missingContextFields: string[];
  }>;
  prescriptionMedicines?: Array<{
    medicineName: string;
    strength?: string;
    instructions: string;
    duration?: string;
    requiresClinicianAuth: true;
  }>;
  inventorySkuHint?: string;
  inventoryBatchHint?: string;
  rawSummary: string;
  extractionMethod: 'GEMINI_MULTIMODAL_VISION';
}> {
  const ai = getGeminiClient();

  const systemInstruction = `You are VaaniGrid Multimodal Clinical & Operational Visual Intelligence Agent.
Inspect the captured photo or uploaded document together with any staff spoken context.
CRITICAL CLINICAL & PRIVACY SAFETY RULES:
1. Classify artifactType strictly as one of: ID_CARD, PRESCRIPTION, LAB_REPORT, REFERRAL_LETTER, LAB_REQUEST_FORM, SAMPLE_TUBE_BARCODE, APPOINTMENT_QR, INVENTORY_LABEL, ROOM_QR, UNKNOWN.
2. NEVER invent, guess, or hallucinate missing numbers, reference ranges, dates, barcodes, or patient details. Return empty string "" if unreadable or absent.
3. For LAB_REPORT: extract testName, value, unit, referenceRange, and reportedDate verbatim from the page. Never strip units or reference ranges.
4. For PRESCRIPTION: extract medicineName, strength, instructions, and duration purely as a clinician-review draft. Never advise dosing changes or diagnosis.
5. For SAMPLE_TUBE_BARCODE: read only the printed barcode/tube ID and printed patient label. NEVER judge specimen medical suitability (e.g. hemolysis, clot, volume adequacy) from image appearance.
6. For ID_CARD: mask any 12-digit Aadhaar number as XXXX-XXXX-1234 (last 4 digits only) in documentIdentifierMasked. Never infer medical history.
7. Estimate captureQualityScore (0..100, <45 means too blurry/unreadable to use safely).`;

  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      artifactType: { type: Type.STRING },
      captureQualityScore: { type: Type.INTEGER },
      qualityWarnings: { type: Type.ARRAY, items: { type: Type.STRING } },
      patientName: { type: Type.STRING },
      patientDob: { type: Type.STRING },
      patientPhone: { type: Type.STRING },
      patientIdHint: { type: Type.STRING },
      documentIdentifierMasked: { type: Type.STRING },
      barcodeValue: { type: Type.STRING },
      qrPayload: { type: Type.STRING },
      referringClinician: { type: Type.STRING },
      referralReason: { type: Type.STRING },
      requestedTests: { type: Type.ARRAY, items: { type: Type.STRING } },
      labReportRows: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            testName: { type: Type.STRING },
            value: { type: Type.STRING },
            unit: { type: Type.STRING },
            referenceRange: { type: Type.STRING },
            reportedDate: { type: Type.STRING },
          },
          required: ['testName', 'value'],
        },
      },
      prescriptionMedicines: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            medicineName: { type: Type.STRING },
            strength: { type: Type.STRING },
            instructions: { type: Type.STRING },
            duration: { type: Type.STRING },
          },
          required: ['medicineName', 'instructions'],
        },
      },
      inventorySkuHint: { type: Type.STRING },
      inventoryBatchHint: { type: Type.STRING },
      rawSummary: { type: Type.STRING },
    },
    required: ['artifactType', 'captureQualityScore', 'rawSummary'],
  };

  try {
    const response = await withTimeout(
      ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: params.mimeType || 'image/jpeg',
                data: params.imageBase64,
              },
            },
            {
              text: `Analyze this clinic visual artifact (${params.fileName ?? 'camera capture'}). ${params.utterance ? `Staff voice context: "${params.utterance}"` : 'No voice utterance supplied.'} Return structured JSON only.`,
            },
          ],
        },
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      }),
      20000,
      'Gemini Multimodal Vision'
    );

    const parsed = JSON.parse((response.text ?? '{}').trim()) as Record<string, unknown>;
    const allowed = new Set([
      'ID_CARD',
      'PRESCRIPTION',
      'LAB_REPORT',
      'REFERRAL_LETTER',
      'LAB_REQUEST_FORM',
      'SAMPLE_TUBE_BARCODE',
      'APPOINTMENT_QR',
      'INVENTORY_LABEL',
      'ROOM_QR',
      'UNKNOWN',
    ]);
    const artifactType = (
      allowed.has(String(parsed.artifactType)) ? String(parsed.artifactType) : 'UNKNOWN'
    ) as
      | 'ID_CARD'
      | 'PRESCRIPTION'
      | 'LAB_REPORT'
      | 'REFERRAL_LETTER'
      | 'LAB_REQUEST_FORM'
      | 'SAMPLE_TUBE_BARCODE'
      | 'APPOINTMENT_QR'
      | 'INVENTORY_LABEL'
      | 'ROOM_QR'
      | 'UNKNOWN';

    const labReportRows = Array.isArray(parsed.labReportRows)
      ? parsed.labReportRows
          .map((row) => {
            const r = row as Record<string, unknown>;
            const testName = sanitizeGeminiString(r.testName) ?? '';
            const value = sanitizeGeminiString(r.value) ?? '';
            const unit = sanitizeGeminiString(r.unit) ?? '';
            const referenceRange = sanitizeGeminiString(r.referenceRange) ?? '';
            const reportedDate = sanitizeGeminiString(r.reportedDate) ?? '';
            const missing: string[] = [];
            if (!testName) missing.push('testName');
            if (!value) missing.push('value');
            if (!unit) missing.push('unit');
            if (!referenceRange) missing.push('referenceRange');
            if (!reportedDate) missing.push('reportedDate');
            return {
              testName,
              value,
              unit,
              referenceRange,
              reportedDate,
              contextComplete: missing.length === 0,
              missingContextFields: missing,
            };
          })
          .filter((r) => Boolean(r.testName || r.value))
      : undefined;

    const prescriptionMedicines = Array.isArray(parsed.prescriptionMedicines)
      ? parsed.prescriptionMedicines
          .map((item) => {
            const m = item as Record<string, unknown>;
            const medicineName = sanitizeGeminiString(m.medicineName);
            if (!medicineName) return null;
            return {
              medicineName,
              strength: sanitizeGeminiString(m.strength),
              instructions: sanitizeGeminiString(m.instructions) ?? 'Review printed instructions',
              duration: sanitizeGeminiString(m.duration),
              requiresClinicianAuth: true as const,
            };
          })
          .filter((m): m is NonNullable<typeof m> => Boolean(m))
      : undefined;

    return {
      artifactType,
      sourceLabel: params.fileName || `Camera Capture (${artifactType})`,
      captureQualityScore:
        typeof parsed.captureQualityScore === 'number'
          ? Math.max(0, Math.min(100, parsed.captureQualityScore))
          : 84,
      qualityWarnings: Array.isArray(parsed.qualityWarnings)
        ? parsed.qualityWarnings.map((w) => String(w)).filter(Boolean)
        : [],
      patientName: sanitizeGeminiString(parsed.patientName),
      patientDob: sanitizeGeminiString(parsed.patientDob),
      patientPhone: sanitizeGeminiString(parsed.patientPhone),
      patientIdHint: sanitizeGeminiString(parsed.patientIdHint),
      documentIdentifierMasked: sanitizeGeminiString(parsed.documentIdentifierMasked),
      barcodeValue: sanitizeGeminiString(parsed.barcodeValue),
      qrPayload: sanitizeGeminiString(parsed.qrPayload),
      referringClinician: sanitizeGeminiString(parsed.referringClinician),
      referralReason: sanitizeGeminiString(parsed.referralReason),
      requestedTests: Array.isArray(parsed.requestedTests)
        ? parsed.requestedTests.map((t) => sanitizeGeminiString(t)).filter((t): t is string => Boolean(t))
        : undefined,
      labReportRows,
      prescriptionMedicines,
      inventorySkuHint: sanitizeGeminiString(parsed.inventorySkuHint),
      inventoryBatchHint: sanitizeGeminiString(parsed.inventoryBatchHint),
      rawSummary:
        sanitizeGeminiString(parsed.rawSummary) ??
        `Classified visual artifact as ${artifactType.replace(/_/g, ' ')}.`,
      extractionMethod: 'GEMINI_MULTIMODAL_VISION',
    };
  } catch (err) {
    throw new Error(formatGeminiError(err));
  }
}

