export const VAANIGRID_CACHE_NAMES = {
  clinicState: 'vaanigrid-clinic-state-v1',
  patientSearch: 'vaanigrid-patient-search-v1',
  opsMetadata: 'vaanigrid-ops-meta-v1',
  googleFontsCss: 'vaanigrid-google-fonts-css-v1',
  googleFontsAssets: 'vaanigrid-google-fonts-assets-v1',
  staticMedia: 'vaanigrid-static-media-v1',
} as const;

export const VAANIGRID_MANIFEST_CONFIG = {
  id: '/',
  name: 'VaaniGrid VoiceOps',
  short_name: 'VaaniGrid',
  description:
    'Offline-resilient multilingual voice-first clinical operations assistant for Indian clinics and hospitals.',
  theme_color: '#0F766E',
  background_color: '#F8FAFC',
  display: 'standalone' as const,
  start_url: '/',
  scope: '/',
  icons: [
    {
      src: '/pwa-192x192.png',
      sizes: '192x192',
      type: 'image/png',
      purpose: 'any',
    },
    {
      src: '/pwa-512x512.png',
      sizes: '512x512',
      type: 'image/png',
      purpose: 'any',
    },
    {
      src: '/pwa-maskable-512x512.png',
      sizes: '512x512',
      type: 'image/png',
      purpose: 'maskable',
    },
  ],
};

export interface ClinicRuntimeCacheRule {
  id: string;
  description: string;
  urlPattern: RegExp;
  handler: 'NetworkFirst' | 'StaleWhileRevalidate' | 'CacheFirst';
  cacheName: string;
  networkTimeoutSeconds?: number;
  maxEntries: number;
  maxAgeSeconds: number;
  statuses: number[];
}

export const CLINIC_RUNTIME_CACHE_RULES: ClinicRuntimeCacheRule[] = [
  {
    id: 'clinic-state-snapshot',
    description: 'Facility patients, appointments, approvals, lab tasks, inventory, and clinic config',
    urlPattern: /\/api\/state(?:\?.*)?$/i,
    handler: 'NetworkFirst',
    cacheName: VAANIGRID_CACHE_NAMES.clinicState,
    networkTimeoutSeconds: 4,
    maxEntries: 12,
    maxAgeSeconds: 60 * 60 * 24, // 24 hours
    statuses: [0, 200],
  },
  {
    id: 'facility-patient-search',
    description: 'Facility-scoped phonetic patient search responses',
    urlPattern: /\/api\/patients\/search(?:\?.*)?$/i,
    handler: 'StaleWhileRevalidate',
    cacheName: VAANIGRID_CACHE_NAMES.patientSearch,
    maxEntries: 60,
    maxAgeSeconds: 60 * 60 * 12, // 12 hours
    statuses: [0, 200],
  },
  {
    id: 'ops-metadata-readonly',
    description: 'Agent health metrics, scoped session context, and de-identified analytics',
    urlPattern: /\/api\/(?:agents\/health|voice\/session-context|analytics\/summary)(?:\?.*)?$/i,
    handler: 'NetworkFirst',
    cacheName: VAANIGRID_CACHE_NAMES.opsMetadata,
    networkTimeoutSeconds: 3,
    maxEntries: 24,
    maxAgeSeconds: 60 * 60 * 6, // 6 hours
    statuses: [0, 200],
  },
  {
    id: 'google-fonts-stylesheets',
    description: 'Google Fonts CSS stylesheets',
    urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
    handler: 'CacheFirst',
    cacheName: VAANIGRID_CACHE_NAMES.googleFontsCss,
    maxEntries: 10,
    maxAgeSeconds: 60 * 60 * 24 * 365, // 1 year
    statuses: [0, 200],
  },
  {
    id: 'google-fonts-webfonts',
    description: 'Google Fonts binary font files',
    urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
    handler: 'CacheFirst',
    cacheName: VAANIGRID_CACHE_NAMES.googleFontsAssets,
    maxEntries: 20,
    maxAgeSeconds: 60 * 60 * 24 * 365, // 1 year
    statuses: [0, 200],
  },
  {
    id: 'static-local-assets',
    description: 'Local icons, illustrations, and static clinic media',
    urlPattern: /\/(?:assets\/|pwa-\d+x\d+\.png|pwa-maskable-\d+x\d+\.png|apple-touch-icon\.png|icon\.svg)/i,
    handler: 'StaleWhileRevalidate',
    cacheName: VAANIGRID_CACHE_NAMES.staticMedia,
    maxEntries: 40,
    maxAgeSeconds: 60 * 60 * 24 * 30, // 30 days
    statuses: [0, 200],
  },
];

const NEVER_CACHE_PATH_PATTERNS = [
  /\/api\/voice\/orchestrate/i,
  /\/api\/voice\/transcribe/i,
  /\/api\/voice\/tts/i,
  /\/api\/workflows\//i,
  /\/api\/approvals\//i,
  /\/api\/clinic-config\//i,
  /\/api\/agents\/evaluate/i,
  /\/api\/forge\//i,
  /\/ws\//i,
];

/**
 * Safety invariant: only GET requests to explicitly allowlisted read-only clinic data endpoints
 * may be cached by Workbox. Mutating clinical writes, confirmations, approvals, and live sockets
 * are never cached so stale responses can never masquerade as committed transactions.
 */
export function isCacheableClinicApiRequest(url: string, method = 'GET'): boolean {
  if (method.toUpperCase() !== 'GET') {
    return false;
  }
  if (NEVER_CACHE_PATH_PATTERNS.some((re) => re.test(url))) {
    return false;
  }
  return CLINIC_RUNTIME_CACHE_RULES.some((rule) => rule.urlPattern.test(url));
}

export function matchRuntimeCacheRule(
  url: string,
  method = 'GET'
): ClinicRuntimeCacheRule | null {
  if (!isCacheableClinicApiRequest(url, method)) {
    return null;
  }
  return CLINIC_RUNTIME_CACHE_RULES.find((rule) => rule.urlPattern.test(url)) ?? null;
}

export function buildWorkboxRuntimeCachingConfig() {
  return CLINIC_RUNTIME_CACHE_RULES.map((rule) => ({
    urlPattern: rule.urlPattern,
    handler: rule.handler,
    method: 'GET' as const,
    options: {
      cacheName: rule.cacheName,
      ...(typeof rule.networkTimeoutSeconds === 'number'
        ? { networkTimeoutSeconds: rule.networkTimeoutSeconds }
        : {}),
      expiration: {
        maxEntries: rule.maxEntries,
        maxAgeSeconds: rule.maxAgeSeconds,
      },
      cacheableResponse: {
        statuses: rule.statuses,
      },
    },
  }));
}

export function formatCachedTimestamp(iso: string | null): string {
  if (!iso) return 'Not cached yet';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Recently cached';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}
