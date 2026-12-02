import type { FhirPatient, PatientMatchCandidate } from './types';

export interface PatientMatchQuery {
  facilityId: string;
  fullName?: string;
  phone?: string;
  dob?: string;
  abhaId?: string;
}

export interface PatientMatchResult {
  outcome: 'EXACT_MATCH' | 'AMBIGUOUS' | 'NEW_PATIENT';
  matchedPatient?: FhirPatient;
  candidates: FhirPatient[];
  candidateDetails: PatientMatchCandidate[];
  duplicateRisk: boolean;
  missingMandatoryFields: string[];
  clarificationPrompt?: string;
  matchStageUsed: 'EXACT_IDENTIFIER' | 'EXACT_NAME' | 'TRIGRAM_PHONETIC' | 'NONE';
}

const COMMON_TRANSLITERATION_MAP: Array<[RegExp, string]> = [
  [/राहुल/g, 'rahul'],
  [/शर्मा/g, 'sharma'],
  [/सुनीता/g, 'sunita'],
  [/वर्मा/g, 'verma'],
  [/मोहन/g, 'mohan'],
  [/जोशी/g, 'joshi'],
  [/ದೀಪಾ/g, 'deepa'],
  [/ಮೂರ್ತಿ/g, 'murthy'],
  [/ಕಿರಣ್/g, 'kiran'],
  [/ಕುಮಾರ್/g, 'kumar'],
];

/**
 * Stage 1: Normalize Unicode, punctuation, whitespace, and common Indic transliteration variants.
 */
export function normalizePatientName(value: string): string {
  let text = value.normalize('NFKC').trim().toLowerCase();
  for (const [pattern, replacement] of COMMON_TRANSLITERATION_MAP) {
    text = text.replace(pattern, replacement);
  }
  return text
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizePhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  return digits.slice(-10);
}

/**
 * Stage 3: PostgreSQL pg_trgm-style trigram similarity (0..1).
 */
export function trigramSimilarity(a: string, b: string): number {
  const s1 = `  ${normalizePatientName(a)} `;
  const s2 = `  ${normalizePatientName(b)} `;
  const grams = (str: string): Set<string> => {
    const set = new Set<string>();
    for (let i = 0; i <= str.length - 3; i++) {
      set.add(str.slice(i, i + 3));
    }
    return set;
  };
  const g1 = grams(s1);
  const g2 = grams(s2);
  if (g1.size === 0 && g2.size === 0) return 1;
  if (g1.size === 0 || g2.size === 0) return 0;
  let shared = 0;
  for (const g of g1) {
    if (g2.has(g)) shared += 1;
  }
  return Number(((2 * shared) / (g1.size + g2.size)).toFixed(2));
}

/**
 * Stage 4: Indic-friendly Phonetic Key (handles common Hindi/Kannada/English Romanization variants:
 * oo->u, ee->i, ph->f, bh->b, sh->s, th->t, v/w collapse, trailing silent h, doubled letters).
 */
export function computePhoneticKey(name: string): string {
  const norm = normalizePatientName(name);
  if (!norm) return '';
  return norm
    .split(' ')
    .map((word) => {
      let w = word
        .replace(/ph/g, 'f')
        .replace(/bh/g, 'b')
        .replace(/dh/g, 'd')
        .replace(/th/g, 't')
        .replace(/kh/g, 'k')
        .replace(/gh/g, 'g')
        .replace(/sh/g, 's')
        .replace(/ch/g, 'c')
        .replace(/oo/g, 'u')
        .replace(/ee/g, 'i')
        .replace(/aa/g, 'a')
        .replace(/w/g, 'v')
        .replace(/y/g, 'i')
        .replace(/z/g, 's')
        .replace(/h$/g, '')
        .replace(/(.)\1+/g, '$1');
      // Keep leading character + consonant skeleton for strong phonetic grouping
      if (w.length > 2) {
        const head = w[0];
        const tail = w.slice(1).replace(/[aeiou]/g, '');
        w = head + tail;
      }
      return w;
    })
    .join('-');
}

/**
 * 6-Stage Patient Context Agent Matching Strategy:
 * 1. Normalize Unicode, whitespace, punctuation, and transliteration variants.
 * 2. Search exact identifiers (phone / ABHA) within the active facility.
 * 3. Search exact normalized name and pg_trgm trigram similarity.
 * 4. Generate phonetic candidates so spelling variants ("Rahool Sharmah", "Suneeta Varma") are caught.
 * 5. Compare supporting attributes (DOB, verified phone).
 * 6. Never auto-select or auto-merge multiple candidates — always ask staff to confirm.
 */
export function matchPatientInFacility(
  patients: FhirPatient[],
  query: PatientMatchQuery,
  providedGender?: string
): PatientMatchResult {
  const scoped = patients.filter((p) => p.facilityId === query.facilityId);
  const normName = query.fullName ? normalizePatientName(query.fullName) : '';
  const normPhone = query.phone ? normalizePhone(query.phone) : '';
  const normDob = query.dob ? query.dob.trim() : '';
  const normAbha = query.abhaId ? query.abhaId.replace(/\D/g, '') : '';

  // Stage 2: Exact identifier search (ABHA ID or 10-digit phone) within active facility
  if (normAbha.length >= 10) {
    const abhaMatches = scoped.filter((p) => (p.abhaId ?? '').replace(/\D/g, '') === normAbha);
    if (abhaMatches.length === 1) {
      const match = abhaMatches[0];
      return {
        outcome: 'EXACT_MATCH',
        matchedPatient: match,
        candidates: abhaMatches,
        candidateDetails: [
          {
            patient: match,
            matchMethod: 'EXACT_IDENTIFIER',
            similarityScore: 1,
            phoneticKey: computePhoneticKey(match.fullName),
          },
        ],
        duplicateRisk: true,
        missingMandatoryFields: [],
        matchStageUsed: 'EXACT_IDENTIFIER',
      };
    }
  }

  if (normPhone.length === 10) {
    const phoneMatches = scoped.filter((p) => normalizePhone(p.phone) === normPhone);
    if (phoneMatches.length === 1) {
      const match = phoneMatches[0];
      return {
        outcome: 'EXACT_MATCH',
        matchedPatient: match,
        candidates: phoneMatches,
        candidateDetails: [
          {
            patient: match,
            matchMethod: 'EXACT_IDENTIFIER',
            similarityScore: 1,
            phoneticKey: computePhoneticKey(match.fullName),
          },
        ],
        duplicateRisk: true,
        missingMandatoryFields: [],
        matchStageUsed: 'EXACT_IDENTIFIER',
      };
    }
    if (phoneMatches.length > 1 && normDob) {
      const dobRefined = phoneMatches.filter((p) => p.dob === normDob);
      if (dobRefined.length === 1) {
        const match = dobRefined[0];
        return {
          outcome: 'EXACT_MATCH',
          matchedPatient: match,
          candidates: dobRefined,
          candidateDetails: [
            {
              patient: match,
              matchMethod: 'EXACT_IDENTIFIER',
              similarityScore: 1,
              phoneticKey: computePhoneticKey(match.fullName),
            },
          ],
          duplicateRisk: true,
          missingMandatoryFields: [],
          matchStageUsed: 'EXACT_IDENTIFIER',
        };
      }
    }
  }

  // Stage 3 & 4: Exact normalized name, pg_trgm trigram similarity, and phonetic candidate generation
  if (normName) {
    const queryPhonetic = computePhoneticKey(normName);

    const exactMatches = scoped.filter((p) => normalizePatientName(p.fullName) === normName);
    if (exactMatches.length > 0) {
      return resolveCandidatePool(exactMatches, 'EXACT_NAME', 1, query, normDob, normPhone, providedGender);
    }

    // Trigram & phonetic candidate search (prevents duplicate registration on spelling variants!)
    const fuzzyDetails: PatientMatchCandidate[] = [];
    for (const p of scoped) {
      const pPhonetic = computePhoneticKey(p.fullName);
      const triScore = trigramSimilarity(normName, p.fullName);
      const phoneticHit = queryPhonetic.length >= 3 && pPhonetic === queryPhonetic;

      if (phoneticHit || triScore >= 0.52) {
        fuzzyDetails.push({
          patient: p,
          matchMethod: phoneticHit ? 'PHONETIC' : 'TRIGRAM',
          similarityScore: phoneticHit ? Math.max(triScore, 0.88) : triScore,
          phoneticKey: pPhonetic,
        });
      }
    }

    if (fuzzyDetails.length > 0) {
      fuzzyDetails.sort((a, b) => b.similarityScore - a.similarityScore);
      // Stage 5: Narrow by supporting attributes (DOB or phone) if provided
      const refined = fuzzyDetails.filter((d) => {
        const dobOk = !normDob || d.patient.dob === normDob;
        const phoneOk = !normPhone || normalizePhone(d.patient.phone) === normPhone;
        return dobOk && phoneOk;
      });

      if (refined.length === 1 && (normDob || normPhone)) {
        return {
          outcome: 'EXACT_MATCH',
          matchedPatient: refined[0].patient,
          candidates: [refined[0].patient],
          candidateDetails: refined,
          duplicateRisk: true,
          missingMandatoryFields: [],
          matchStageUsed: 'TRIGRAM_PHONETIC',
        };
      }

      // Phonetic/trigram match without verified supporting identifier MUST ask staff to confirm (never auto-merge)
      return {
        outcome: 'AMBIGUOUS',
        candidates: fuzzyDetails.map((d) => d.patient),
        candidateDetails: fuzzyDetails,
        duplicateRisk: true,
        missingMandatoryFields: ['dob_or_phone'],
        clarificationPrompt: `Phonetic/trigram search matched ${fuzzyDetails.length} existing patient record(s) for "${query.fullName}" (phonetic key: ${queryPhonetic}). Please confirm date of birth, phone number, or select the verified patient before proceeding.`,
        matchStageUsed: 'TRIGRAM_PHONETIC',
      };
    }
  }

  // Stage 6: Brand-new patient — validate mandatory demographic fields
  const missingMandatoryFields: string[] = [];
  if (!normName) missingMandatoryFields.push('fullName');
  if (!normPhone || normPhone.length < 10) missingMandatoryFields.push('phone');
  if (!normDob) missingMandatoryFields.push('dob');
  if (!providedGender) missingMandatoryFields.push('gender');

  return {
    outcome: 'NEW_PATIENT',
    candidates: [],
    candidateDetails: [],
    duplicateRisk: false,
    missingMandatoryFields,
    clarificationPrompt:
      missingMandatoryFields.length > 0
        ? `Patient "${query.fullName ?? 'Unknown'}" is not registered yet. Please provide mandatory demographic fields: ${missingMandatoryFields.join(', ')}.`
        : undefined,
    matchStageUsed: 'NONE',
  };
}

function resolveCandidatePool(
  nameMatches: FhirPatient[],
  method: 'EXACT_NAME',
  score: number,
  query: PatientMatchQuery,
  normDob: string,
  normPhone: string,
  providedGender?: string
): PatientMatchResult {
  const details: PatientMatchCandidate[] = nameMatches.map((p) => ({
    patient: p,
    matchMethod: method,
    similarityScore: score,
    phoneticKey: computePhoneticKey(p.fullName),
  }));

  if (nameMatches.length === 1) {
    if (normDob && nameMatches[0].dob !== normDob) {
      const missing: string[] = [];
      if (!normPhone || normPhone.length < 10) missing.push('phone');
      if (!providedGender) missing.push('gender');
      return {
        outcome: 'NEW_PATIENT',
        candidates: [],
        candidateDetails: [],
        duplicateRisk: false,
        missingMandatoryFields: missing,
        clarificationPrompt:
          missing.length > 0
            ? `New patient ${query.fullName} (DOB ${normDob}) requires mandatory fields: ${missing.join(', ')}.`
            : undefined,
        matchStageUsed: 'NONE',
      };
    }

    return {
      outcome: 'EXACT_MATCH',
      matchedPatient: nameMatches[0],
      candidates: nameMatches,
      candidateDetails: details,
      duplicateRisk: true,
      missingMandatoryFields: [],
      matchStageUsed: 'EXACT_NAME',
    };
  }

  // Multiple exact-name matches — narrow down with supporting attributes
  const refined = details.filter((d) => {
    const dobOk = !normDob || d.patient.dob === normDob;
    const phoneOk = !normPhone || normalizePhone(d.patient.phone) === normPhone;
    return dobOk && phoneOk;
  });

  if (refined.length === 1 && (normDob || normPhone)) {
    return {
      outcome: 'EXACT_MATCH',
      matchedPatient: refined[0].patient,
      candidates: [refined[0].patient],
      candidateDetails: refined,
      duplicateRisk: true,
      missingMandatoryFields: [],
      matchStageUsed: 'EXACT_NAME',
    };
  }

  if (refined.length === 0 && (normDob || normPhone)) {
    const missing: string[] = [];
    if (!normPhone || normPhone.length < 10) missing.push('phone');
    if (!normDob) missing.push('dob');
    if (!providedGender) missing.push('gender');
    return {
      outcome: 'NEW_PATIENT',
      candidates: [],
      candidateDetails: [],
      duplicateRisk: false,
      missingMandatoryFields: missing,
      clarificationPrompt:
        missing.length > 0
          ? `No existing ${query.fullName} matched that identifier. Please provide ${missing.join(', ')} to register a new patient.`
          : undefined,
      matchStageUsed: 'NONE',
    };
  }

  return {
    outcome: 'AMBIGUOUS',
    candidates: nameMatches,
    candidateDetails: details,
    duplicateRisk: true,
    missingMandatoryFields: ['dob_or_phone'],
    clarificationPrompt: `Found ${nameMatches.length} registered patients named "${query.fullName}". Please confirm date of birth or registered phone number before proceeding.`,
    matchStageUsed: 'EXACT_NAME',
  };
}

/**
 * Interactive facility-scoped patient search supporting partial names, single-token Indic phonetic
 * variants (e.g. "Rahool" -> both "Rahul Sharma" records), phone prefixes, DOB, and ABHA IDs.
 */
export function searchPatientsInFacility(
  patients: FhirPatient[],
  facilityId: string,
  rawQuery: string
): {
  outcome: 'ALL' | 'EXACT_MATCH' | 'AMBIGUOUS' | 'NEW_PATIENT';
  candidates: FhirPatient[];
  candidateDetails: PatientMatchCandidate[];
} {
  const scoped = patients.filter((p) => p.facilityId === facilityId);
  const trimmed = rawQuery.trim();
  if (!trimmed) {
    return {
      outcome: 'ALL',
      candidates: scoped,
      candidateDetails: [],
    };
  }

  const normQuery = normalizePatientName(trimmed);
  const queryDigits = trimmed.replace(/\D/g, '');
  const queryTokens = normQuery ? normQuery.split(' ').filter(Boolean) : [];
  const queryPhoneticTokens = queryTokens.map((t) => computePhoneticKey(t)).filter(Boolean);

  const scored: PatientMatchCandidate[] = [];

  for (const p of scoped) {
    const pNormName = normalizePatientName(p.fullName);
    const pTokens = pNormName.split(' ').filter(Boolean);
    const pPhoneticTokens = pTokens.map((t) => computePhoneticKey(t));
    const pPhoneticFull = computePhoneticKey(p.fullName);
    const pPhoneDigits = p.phone.replace(/\D/g, '');
    const pAbhaDigits = (p.abhaId ?? '').replace(/\D/g, '');

    let bestScore = 0;
    let method: PatientMatchCandidate['matchMethod'] = 'TRIGRAM';

    // 1. Identifier / DOB matching (exact or partial digits)
    if (trimmed === p.dob || (trimmed.length >= 4 && p.dob.includes(trimmed))) {
      bestScore = Math.max(bestScore, trimmed === p.dob ? 1 : 0.94);
      method = 'EXACT_IDENTIFIER';
    }
    if (queryDigits.length >= 4) {
      if (pPhoneDigits.endsWith(queryDigits) || pPhoneDigits.includes(queryDigits)) {
        bestScore = Math.max(bestScore, queryDigits.length >= 10 ? 1 : 0.95);
        method = 'EXACT_IDENTIFIER';
      }
      if (pAbhaDigits.includes(queryDigits)) {
        bestScore = Math.max(bestScore, 0.98);
        method = 'EXACT_IDENTIFIER';
      }
    }

    // 2. Exact & substring name matching
    if (normQuery) {
      if (pNormName === normQuery) {
        bestScore = Math.max(bestScore, 1);
        method = 'EXACT_NAME';
      } else if (pNormName.includes(normQuery) || pTokens.some((t) => t.startsWith(normQuery))) {
        bestScore = Math.max(bestScore, 0.92);
        method = 'EXACT_NAME';
      }

      // 3. Per-token Indic phonetic matching (handles "Rahool" -> "Rahul Sharma", "Sarmah" -> "Sharma")
      if (queryPhoneticTokens.length > 0) {
        const allQueryTokensMatched = queryPhoneticTokens.every((qt) =>
          pPhoneticTokens.some((pt) => pt === qt || (qt.length >= 3 && pt.startsWith(qt)))
        );
        if (allQueryTokensMatched) {
          const score = 0.89;
          if (score > bestScore) {
            bestScore = score;
            method = 'PHONETIC';
          }
        }
      }

      // 4. Full-string or token-level trigram similarity fallback
      const fullTri = trigramSimilarity(normQuery, p.fullName);
      let bestTokenTri = fullTri;
      for (const qt of queryTokens) {
        if (qt.length < 3) continue;
        for (const pt of pTokens) {
          bestTokenTri = Math.max(bestTokenTri, trigramSimilarity(qt, pt));
        }
      }
      if (bestTokenTri >= 0.5) {
        if (bestTokenTri > bestScore) {
          bestScore = bestTokenTri;
          method = 'TRIGRAM';
        }
      }
    }

    if (bestScore > 0) {
      scored.push({
        patient: p,
        matchMethod: method,
        similarityScore: Number(bestScore.toFixed(2)),
        phoneticKey: pPhoneticFull,
      });
    }
  }

  scored.sort((a, b) => b.similarityScore - a.similarityScore);
  const candidates = scored.map((d) => d.patient);
  return {
    outcome:
      candidates.length === 0 ? 'NEW_PATIENT' : candidates.length === 1 ? 'EXACT_MATCH' : 'AMBIGUOUS',
    candidates,
    candidateDetails: scored,
  };
}
