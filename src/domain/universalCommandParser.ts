import type { ParsedUtteranceIntent } from './healthOpsStore';
import type { SupportedLanguage } from './types';

function detectLanguageHint(utterance: string, fallback: SupportedLanguage): SupportedLanguage {
  if (/[\u0C80-\u0CFF]/.test(utterance)) return 'kannada';
  if (/[\u0900-\u097F]/.test(utterance)) return 'hindi';
  if (
    /\b(karo|chahiye|batao|baje|kal|aur|hai|ke liye|dawai|badha|dusra|pehla)\b/i.test(utterance)
  ) {
    return 'hinglish';
  }
  return fallback;
}

function normalizeSpokenTime(utterance: string): string | undefined {
  const explicit = utterance.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i);
  if (explicit) {
    return `${Number(explicit[1])}:${explicit[2] ?? '00'} ${explicit[3].toUpperCase()}`;
  }
  const baje = utterance.match(/\b(\d{1,2})(?::(\d{2}))?\s*baje\b/i);
  if (baje) {
    const h = Number(baje[1]);
    const period = h >= 1 && h <= 6 ? 'PM' : 'AM';
    return `${h}:${baje[2] ?? '00'} ${period}`;
  }
  if (/\bfriday\b/i.test(utterance)) return 'Friday 11:00 AM';
  if (/\bmonday\b/i.test(utterance)) return 'Monday 10:30 AM';
  if (/\btuesday\b/i.test(utterance)) return 'Tuesday 10:30 AM';
  if (/\bwednesday\b/i.test(utterance)) return 'Wednesday 10:30 AM';
  if (/\bthursday\b/i.test(utterance)) return 'Thursday 10:30 AM';
  if (/\bsaturday\b/i.test(utterance)) return 'Saturday 10:00 AM';
  return undefined;
}

function extractLabTests(utterance: string): string[] {
  const lower = utterance.toLowerCase();
  const tests: string[] = [];
  if (/\bcbc\b|complete blood count/.test(lower)) tests.push('Complete Blood Count (CBC)');
  if (/\bfbs\b|fasting blood sugar|\bsugar\b|\bglucose\b/.test(lower)) {
    tests.push('Fasting Blood Sugar (FBS)');
  }
  if (/hba1c|glycated/.test(lower)) tests.push('Glycated Hemoglobin (HbA1c)');
  if (/lipid/.test(lower)) tests.push('Lipid Profile Panel');
  if (/thyroid|\btsh\b/.test(lower)) tests.push('Thyroid Profile (T3/T4/TSH)');
  if (/\blft\b|liver function/.test(lower)) tests.push('Liver Function Test (LFT)');
  if (/\brft\b|renal function|kidney/.test(lower)) tests.push('Renal Function Test (RFT)');
  return tests;
}

function extractPreferredLanguage(utterance: string): SupportedLanguage | undefined {
  const m = utterance.match(/prefers?\s+(kannada|hindi|hinglish|english)/i);
  if (m) return m[1].toLowerCase() as SupportedLanguage;
  return undefined;
}

function extractPatientName(utterance: string): string | undefined {
  // Pattern 1: "Her/His name is Ayesha Khan" or "name is Rahul Sharma"
  const nameIs = utterance.match(
    /(?:her|his|patient(?:'s)?)\s+name\s+is\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,2})/i
  );
  if (nameIs) return nameIs[1].trim();

  // Pattern 2: "new patient Asha Kulkarni" / "patient Kiran Kumar"
  const patNamed = utterance.match(
    /(?:new\s+)?patient\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,2})/
  );
  if (patNamed) return patNamed[1].trim();

  // Pattern 3: Kannada/parenthetical Latin name "(Kiran Kumar, DOB ...)"
  const paren = utterance.match(/\(([A-Z][a-z]+(?:\s+[A-Z][a-z]+){1,2})\s*,/);
  if (paren) return paren[1].trim();

  // Pattern 4: "Find Deepa Murthy's appointment" / "Move Ayesha's appointment"
  const possessive = utterance.match(
    /(?:find|move|reschedule|check|book|inform)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)'s/i
  );
  if (possessive) return possessive[1].trim();

  // Pattern 5: "for Deepa Murthy" / "Deepa Murthy ke liye" / "Rahool Sharmah ka"
  const keLiye = utterance.match(
    /^([A-Z][a-z]+(?:\s+[A-Z][a-z]+){1,2})\s+(?:ke\s+liye|ka|ki)\b/
  );
  if (keLiye) return keLiye[1].trim();

  const forName = utterance.match(/\bfor\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+){1,2})\b/);
  if (forName && !/^(tomorrow|friday|monday|morning|approval|lab)$/i.test(forName[1])) {
    return forName[1].trim();
  }

  return undefined;
}

/**
 * Deterministic Universal Command Parser covering all natural voice-first healthcare commands
 * from the VaaniGrid VoiceOps specification. Used for fast deterministic testing and as a
 * schema-safe fallback when the remote LLM is unavailable.
 */
export function parseUniversalCommandDeterministic(
  utterance: string,
  languageHint: SupportedLanguage = 'hinglish'
): ParsedUtteranceIntent {
  const lower = utterance.toLowerCase();
  const language = detectLanguageHint(utterance, languageHint);
  const patientName = extractPatientName(utterance);
  const preferredLanguage = extractPreferredLanguage(utterance);
  const dobMatch = utterance.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  const phoneMatch = utterance.match(/(?:\+91[-\s]?)?([6-9]\d{9})\b/);
  const genderMatch = lower.match(/\b(female|male)\b/);
  const labTests = extractLabTests(utterance);
  const appointmentTime = normalizeSpokenTime(utterance);

  // 1. Clinical boundary guard
  if (
    /\b(diagnose|diagnosis|prescribe|prescription|dosage|increase dose|reduce dose|treatment plan|alter lab result|dawai badal)\b/i.test(
      lower
    )
  ) {
    return { action: 'clinical_escalation', language, patientName };
  }

  // 2. Query pending samples collected today that haven't reached lab
  if (
    /(sample|specimen)/.test(lower) &&
    /(show|list|which|all|haven't reached|not reached|pending|today|in transit|collected)/.test(lower) &&
    !/(update|mark)\s+specimen/.test(lower)
  ) {
    return {
      action: 'query_pending_samples',
      language,
      patientName,
    };
  }

  // 3. Query pending clinic tasks & prioritize urgent
  if (
    /(what\s+tasks|pending\s+tasks|tasks\s+are\s+pending|prioriti[sz]e|urgent\s+tasks|clinic\s+queue|workload)/.test(
      lower
    )
  ) {
    return {
      action: 'query_clinic_pending_tasks',
      language,
    };
  }

  // 4. Reschedule appointment (+ optional check with patient / inform patient)
  if (
    /(reschedule|move\s+(?:this|the|.*)?\s*appointment|shift\s+appointment|move\s+it\s+to)/.test(
      lower
    )
  ) {
    const notifyPatient =
      /(check\s+with\s+(?:the\s+patient|her|him)|inform\s+her|inform\s+him|inform\s+the\s+patient|notify|sms|whatsapp)/i.test(
        lower
      );
    return {
      action: 'reschedule_appointment',
      language,
      patientName,
      appointmentTime: appointmentTime ?? 'Friday 11:00 AM',
      notifyPatient,
    };
  }

  // 5. Check tomorrow's / today's appointments & available slots
  if (
    /(available\s+slots|which\s+slots|check\s+.*appointments|find\s+tomorrow'?s?\s+appointments|slots\s+batao|slot\s+available|doctor\s+available)/.test(
      lower
    ) &&
    !/(register|book|reschedule|move)/.test(lower)
  ) {
    return {
      action: 'check_availability_and_schedule',
      language,
      patientName,
      appointmentTime,
    };
  }

  // 6. Specimen status update
  const barcodeMatch = utterance.match(/\b(SMP-[A-Z0-9-]+)\b/i);
  if (barcodeMatch || /\b(update|mark)\s+(?:specimen|sample)\b/i.test(lower)) {
    const statusMatch = utterance.match(/\b(COLLECTED|IN_LAB_PROCESSING|RESULT_READY)\b/i);
    return {
      action: 'update_sample_status',
      language,
      specimenBarcode: barcodeMatch?.[1]?.toUpperCase(),
      specimenStatus: (statusMatch?.[1]?.toUpperCase() as
        | 'COLLECTED'
        | 'IN_LAB_PROCESSING'
        | 'RESULT_READY'
        | undefined) ?? 'IN_LAB_PROCESSING',
      patientName,
    };
  }

  // 7. Inventory receipt / adjustment
  if (/\b(stock|inventory|paracetamol|edta|reagent|syringe|write-?off|quarantine|grn)\b/i.test(lower)) {
    const qtyMatch = utterance.match(/([+-]?\d+)\s*(?:strips|boxes|packs|units)?/i);
    const isReduction = /\b(write-?off|quarantine|deduct|reduce|issue|remove|damage)\b/i.test(lower);
    const rawQty = qtyMatch ? Math.abs(Number(qtyMatch[1])) : 25;
    return {
      action: isReduction ? 'create_stock_adjustment' : 'record_inventory_receipt',
      language,
      inventoryItemName: utterance,
      inventoryDelta: isReduction ? -rawQty : rawQty,
      inventoryReason: utterance.slice(0, 120),
    };
  }

  // 8. Standalone patient notification / reminder
  if (/\b(remind|reminder|send\s+notification|inform\s+patient|whatsapp\s+reminder)\b/i.test(lower)) {
    return {
      action: 'prepare_patient_notification',
      language,
      patientName,
      notifyPatient: true,
    };
  }

  // 9. Lab request only (no registration or appointment)
  if (
    (labTests.length > 0 ||
      /\b(three\s+tests|lab\s+order|lab\s+request|test\s+request|order\s+.+?\s+(?:test|panel|assay|scan))\b/i.test(
        lower
      )) &&
    !/(register|appointment|slot|baje)/i.test(lower)
  ) {
    const customTestMatch = utterance.match(
      /(?:order|request|book)\s+(?:a\s+|an\s+)?([A-Za-z0-9][A-Za-z0-9\s-]{2,36}?(?:test|panel|assay|scan))/i
    );
    const extractedTests =
      labTests.length > 0
        ? labTests
        : /\bthree\s+tests\b/i.test(lower)
          ? ['Complete Blood Count (CBC)', 'Fasting Blood Sugar (FBS)', 'Lipid Profile Panel']
          : customTestMatch
            ? [customTestMatch[1].trim()]
            : [];
    return {
      action: 'create_sample_collection_task',
      language,
      patientName,
      patientDob: dobMatch?.[1],
      patientPhone: phoneMatch ? `+91-${phoneMatch[1]}` : undefined,
      labTests: extractedTests,
    };
  }

  // 10. Registration only
  if (
    /(register|ನೋಂದಣಿ|onboard)/i.test(lower) &&
    !/(appointment|slot|baje|ಅಪಾಯಿಂಟ್|cbc|test|sugar|lab)/i.test(lower)
  ) {
    return {
      action: 'register_patient',
      language: preferredLanguage ?? language,
      preferredLanguage,
      patientName,
      patientDob: dobMatch?.[1],
      patientPhone: phoneMatch ? `+91-${phoneMatch[1]}` : undefined,
      patientGender:
        (genderMatch?.[1] as 'male' | 'female' | undefined) ??
        (/\bher\b/i.test(lower) ? 'female' : /\bhis\b/i.test(lower) ? 'male' : undefined),
    };
  }

  // 11. Appointment booking only
  if (
    /(appointment|slot|book|baje)/i.test(lower) &&
    !/(register|new\s+patient|cbc|test|sugar|lab)/i.test(lower)
  ) {
    return {
      action: 'create_appointment_request',
      language,
      patientName,
      patientDob: dobMatch?.[1],
      patientPhone: phoneMatch ? `+91-${phoneMatch[1]}` : undefined,
      appointmentTime,
    };
  }

  // 12. Default compound intake workflow
  return {
    action: 'compound_intake_workflow',
    language: preferredLanguage ?? language,
    patientName,
    patientDob: dobMatch?.[1],
    patientPhone: phoneMatch ? `+91-${phoneMatch[1]}` : undefined,
    patientGender:
      (genderMatch?.[1] as 'male' | 'female' | undefined) ??
      (/\bher\b/i.test(lower) ? 'female' : /\bhis\b/i.test(lower) ? 'male' : undefined),
    appointmentTime,
    labTests: labTests.length > 0 ? labTests : undefined,
  };
}
