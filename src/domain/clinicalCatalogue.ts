import type { ClinicalCatalogueEntry, VocabularyGroundingMatch } from './types';

export const FACILITY_CLINICAL_CATALOGUE: ClinicalCatalogueEntry[] = [
  {
    id: 'cat-cbc',
    facilityId: 'fac-dhm-01',
    catalogueVersion: 'v2026.11',
    category: 'LAB_TEST',
    canonicalName: 'Complete Blood Count (CBC)',
    standardCode: 'LOINC:58410-2',
    aliases: ['cbc', 'complete blood count', 'blood count', 'hemogram', 'khoon ki jaanch'],
    transliterations: {
      hindi: ['सीबीसी', 'खून की जांच', 'हीमोग्राम'],
      kannada: ['ಸಿಬಿಸಿ', 'ರಕ್ತ ಪರೀಕ್ಷೆ'],
    },
  },
  {
    id: 'cat-fbg',
    facilityId: 'fac-dhm-01',
    catalogueVersion: 'v2026.11',
    category: 'LAB_TEST',
    canonicalName: 'Fasting Blood Glucose (FBG)',
    standardCode: 'LOINC:1558-6',
    aliases: ['sugar test', 'fasting blood sugar', 'blood sugar', 'fbs', 'fbg', 'sugar', 'glucose test'],
    transliterations: {
      hindi: ['शुगर टेस्ट', 'ब्लड शुगर', 'फास्टिंग शुगर'],
      kannada: ['ಸಕ್ಕರೆ ಪರೀಕ್ಷೆ', 'ಮಧುಮೇಹ ಪರೀಕ್ಷೆ', 'madhumeha parikshe'],
    },
  },
  {
    id: 'cat-hba1c',
    facilityId: 'fac-dhm-01',
    catalogueVersion: 'v2026.11',
    category: 'LAB_TEST',
    canonicalName: 'Glycated Hemoglobin (HbA1c)',
    standardCode: 'LOINC:4548-4',
    aliases: ['hba1c', 'a1c', '3 month sugar', 'glycated hemoglobin'],
    transliterations: {
      hindi: ['एचबीए1सी', 'तीन महीने की शुगर'],
      kannada: ['ಎಚ್‌ಬಿಎ1ಸಿ'],
    },
  },
  {
    id: 'cat-lipid',
    facilityId: 'fac-dhm-01',
    catalogueVersion: 'v2026.11',
    category: 'LAB_TEST',
    canonicalName: 'Lipid Profile Panel',
    standardCode: 'LOINC:57698-3',
    aliases: ['lipid profile', 'cholesterol test', 'lipid panel', 'cholesterol'],
    transliterations: {
      hindi: ['लिपिड प्रोफाइल', 'कोलेस्ट्रॉल जांच'],
      kannada: ['ಲಿಪಿಡ್ ಪ್ರೊಫೈಲ್', 'ಕೊಲೆಸ್ಟ್ರಾಲ್ ಪರೀಕ್ಷೆ'],
    },
  },
  {
    id: 'cat-thyroid',
    facilityId: 'fac-dhm-01',
    catalogueVersion: 'v2026.11',
    category: 'LAB_TEST',
    canonicalName: 'Thyroid Function Panel (TSH/T3/T4)',
    standardCode: 'LOINC:24348-5',
    aliases: ['thyroid', 'tsh', 'thyroid panel', 'thyroid test'],
    transliterations: {
      hindi: ['थायराइड', 'थायरॉइड जांच'],
      kannada: ['ಥೈರಾಯ್ಡ್ ಪರೀಕ್ಷೆ'],
    },
  },
  {
    id: 'cat-pcm',
    facilityId: 'fac-dhm-01',
    catalogueVersion: 'v2026.11',
    category: 'MEDICINE',
    canonicalName: 'Paracetamol 500mg Tablets',
    standardCode: 'SKU:MED-PCM-500',
    aliases: ['paracetamol', 'paracetamol 500mg', 'dolo', 'crocin', 'pcm 500'],
    transliterations: {
      hindi: ['पैरासिटामोल', 'डोलो'],
      kannada: ['ಪ್ಯಾರಸಿಟಮಾಲ್'],
    },
  },
  {
    id: 'cat-edta',
    facilityId: 'fac-dhm-01',
    catalogueVersion: 'v2026.11',
    category: 'CONSUMABLE',
    canonicalName: 'EDTA Blood Collection Tubes (2mL)',
    standardCode: 'SKU:CON-EDTA-V2',
    aliases: ['edta tubes', 'edta', 'blood tubes', 'purple top tubes'],
    transliterations: {
      hindi: ['ईडीटीए ट्यूब'],
      kannada: ['ಇಡಿಟಿಎ ಟ್ಯೂಬ್'],
    },
  },
  {
    id: 'cat-blr-thyroid',
    facilityId: 'fac-blr-02',
    catalogueVersion: 'v2026.11',
    category: 'LAB_TEST',
    canonicalName: 'Thyroid Function Panel (TSH/T3/T4)',
    standardCode: 'LOINC:24348-5',
    aliases: ['thyroid', 'tsh', 'thyroid panel', 'thyroid test'],
    transliterations: {
      kannada: ['ಥೈರಾಯ್ಡ್ ಪರೀಕ್ಷೆ'],
    },
  },
  {
    id: 'cat-blr-cbc',
    facilityId: 'fac-blr-02',
    catalogueVersion: 'v2026.11',
    category: 'LAB_TEST',
    canonicalName: 'Complete Blood Count (CBC)',
    standardCode: 'LOINC:58410-2',
    aliases: ['cbc', 'complete blood count', 'blood count', 'hemogram'],
    transliterations: {
      kannada: ['ಸಿಬಿಸಿ', 'ರಕ್ತ ಪರೀಕ್ಷೆ'],
      hindi: ['सीबीसी', 'खून की जांच'],
    },
  },
  {
    id: 'cat-blr-fbg',
    facilityId: 'fac-blr-02',
    catalogueVersion: 'v2026.11',
    category: 'LAB_TEST',
    canonicalName: 'Fasting Blood Glucose (FBG)',
    standardCode: 'LOINC:1558-6',
    aliases: ['sugar test', 'fasting blood sugar', 'blood sugar', 'fbs', 'fbg', 'sugar', 'glucose test'],
    transliterations: {
      kannada: ['ಸಕ್ಕರೆ ಪರೀಕ್ಷೆ', 'ಮಧುಮೇಹ ಪರೀಕ್ಷೆ', 'madhumeha parikshe'],
      hindi: ['शुगर टेस्ट', 'ब्लड शुगर'],
    },
  },
  {
    id: 'cat-blr-hba1c',
    facilityId: 'fac-blr-02',
    catalogueVersion: 'v2026.11',
    category: 'LAB_TEST',
    canonicalName: 'Glycated Hemoglobin (HbA1c)',
    standardCode: 'LOINC:4548-4',
    aliases: ['hba1c', 'a1c', '3 month sugar', 'glycated hemoglobin'],
    transliterations: {
      kannada: ['ಎಚ್‌ಬಿಎ1ಸಿ'],
      hindi: ['एचबीए1सी'],
    },
  },
  {
    id: 'cat-blr-lipid',
    facilityId: 'fac-blr-02',
    catalogueVersion: 'v2026.11',
    category: 'LAB_TEST',
    canonicalName: 'Lipid Profile Panel',
    standardCode: 'LOINC:57698-3',
    aliases: ['lipid profile', 'cholesterol test', 'lipid panel', 'cholesterol'],
    transliterations: {
      kannada: ['ಲಿಪಿಡ್ ಪ್ರೊಫೈಲ್', 'ಕೊಲೆಸ್ಟ್ರಾಲ್ ಪರೀಕ್ಷೆ'],
      hindi: ['लिपिड प्रोफाइल'],
    },
  },
  {
    id: 'cat-blr-lft',
    facilityId: 'fac-blr-02',
    catalogueVersion: 'v2026.11',
    category: 'LAB_TEST',
    canonicalName: 'Liver Function Test (LFT)',
    standardCode: 'LOINC:24325-3',
    aliases: ['lft', 'liver function', 'liver panel', 'liver function test'],
    transliterations: {
      kannada: ['ಲಿವರ್ ಪರೀಕ್ಷೆ'],
      hindi: ['लिवर टेस्ट'],
    },
  },
];

function normTerm(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function getFacilityCatalogue(facilityId: string): ClinicalCatalogueEntry[] {
  const scoped = FACILITY_CLINICAL_CATALOGUE.filter((e) => e.facilityId === facilityId);
  return scoped.length > 0 ? scoped : FACILITY_CLINICAL_CATALOGUE;
}

/**
 * Ground spoken clinical terms (lab tests, medicines, consumables) against the
 * facility-controlled catalogue before proposing a clinical action.
 */
export function groundClinicalTerms(
  facilityId: string,
  terms: string[]
): {
  canonicalTerms: string[];
  matches: VocabularyGroundingMatch[];
  unmatchedTerms: string[];
} {
  const catalogue = getFacilityCatalogue(facilityId);
  const matches: VocabularyGroundingMatch[] = [];
  const canonicalTerms: string[] = [];
  const unmatchedTerms: string[] = [];

  for (const rawTerm of terms) {
    const cleaned = normTerm(rawTerm);
    if (!cleaned) continue;

    let matched: VocabularyGroundingMatch | null = null;

    for (const entry of catalogue) {
      if (normTerm(entry.canonicalName) === cleaned) {
        matched = {
          spokenTerm: rawTerm,
          canonicalName: entry.canonicalName,
          standardCode: entry.standardCode,
          category: entry.category,
          matchedVia: 'CANONICAL',
          catalogueVersion: entry.catalogueVersion,
        };
        break;
      }

      if (entry.aliases.some((a) => normTerm(a) === cleaned || cleaned.includes(normTerm(a)))) {
        matched = {
          spokenTerm: rawTerm,
          canonicalName: entry.canonicalName,
          standardCode: entry.standardCode,
          category: entry.category,
          matchedVia: 'ALIAS',
          catalogueVersion: entry.catalogueVersion,
        };
        break;
      }

      const allTranslits = Object.values(entry.transliterations).flat();
      if (allTranslits.some((t) => normTerm(t) === cleaned || cleaned.includes(normTerm(t)))) {
        matched = {
          spokenTerm: rawTerm,
          canonicalName: entry.canonicalName,
          standardCode: entry.standardCode,
          category: entry.category,
          matchedVia: 'TRANSLITERATION',
          catalogueVersion: entry.catalogueVersion,
        };
        break;
      }
    }

    if (matched) {
      matches.push(matched);
      if (!canonicalTerms.includes(matched.canonicalName)) {
        canonicalTerms.push(matched.canonicalName);
      }
    } else {
      const trimmed = rawTerm.trim();
      if (!unmatchedTerms.includes(trimmed)) {
        unmatchedTerms.push(trimmed);
      }
      if (!canonicalTerms.includes(trimmed)) {
        canonicalTerms.push(trimmed);
      }
    }
  }

  return { canonicalTerms, matches, unmatchedTerms };
}
