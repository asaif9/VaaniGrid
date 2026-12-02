export type ThemeMode = 'clinic-clinical' | 'high-contrast';

export type ThemePreferenceSource = 'cloud' | 'local-user' | 'local-fallback' | 'system' | 'default';

export interface ThemeDefinition {
  id: ThemeMode;
  name: string;
  subtitle: string;
  aestheticLabel: string;
  description: string;
  contrastBadge: string;
  surfaceSpec: string;
  metaThemeColor: string;
  highlights: string[];
}

export const DEFAULT_THEME_MODE: ThemeMode = 'clinic-clinical';

export const VALID_THEME_MODES: readonly ThemeMode[] = ['clinic-clinical', 'high-contrast'] as const;

export const THEME_DEFINITIONS: Record<ThemeMode, ThemeDefinition> = {
  'clinic-clinical': {
    id: 'clinic-clinical',
    name: 'Clinic Clinical',
    subtitle: 'Cool tones · Spatial Glassmorphism',
    aestheticLabel: 'Liquid Glass',
    description:
      'Cool mist canvas with frosted translucent glass surfaces, hairline specular edges, and calm clinical teal focus points designed for long shift readability.',
    contrastBadge: 'WCAG AA · Cool Spectrum',
    surfaceSpec: 'Frosted glass blur (18px) · Cool ice-slate depth',
    metaThemeColor: '#0F766E',
    highlights: [
      'Translucent Liquid Glass panels over a cool clinical mist field',
      'Low-glare cool slate ink with crisp teal action hierarchy',
      'Respects system reduced-transparency and reduced-motion settings',
    ],
  },
  'high-contrast': {
    id: 'high-contrast',
    name: 'High Contrast',
    subtitle: 'Accessibility focus · Solid surfaces',
    aestheticLabel: 'WCAG AAA Clarity',
    description:
      'Opaque solid surfaces with zero backdrop blur, 2px structural borders, pitch-black ink, deeper primary fills, and high-visibility 3px keyboard focus rings.',
    contrastBadge: 'WCAG AAA · 7:1+ Contrast',
    surfaceSpec: 'Opaque white canvas · 2px solid slate borders',
    metaThemeColor: '#064E3B',
    highlights: [
      'Removes translucency and subtle grays for maximum legibility',
      'High-visibility 3px keyboard focus rings and explicit state indicators',
      'Ideal for bright clinic lighting, glare, and low-vision accessibility',
    ],
  },
};

export interface ThemeScopeIdentity {
  firebaseUid?: string | null;
  staffId?: string | null;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const STORAGE_KEY_PREFIX = 'vaanigrid_theme_pref_v1';
const FALLBACK_STORAGE_KEY = `${STORAGE_KEY_PREFIX}:last`;

export function isValidThemeMode(value: unknown): value is ThemeMode {
  return value === 'clinic-clinical' || value === 'high-contrast';
}

export function parseThemeMode(raw: unknown): ThemeMode | null {
  if (typeof raw !== 'string') return null;
  const normalized = raw.trim().toLowerCase();
  return isValidThemeMode(normalized) ? normalized : null;
}

export function sanitizeThemeMode(raw: unknown, fallback: ThemeMode = DEFAULT_THEME_MODE): ThemeMode {
  return parseThemeMode(raw) ?? fallback;
}

/**
 * Generates a deterministic per-user storage key.
 * Firebase UID takes precedence over local clinic staff profile ID so preferences
 * follow the authenticated user across clinic/role changes.
 */
export function resolveUserThemeStorageKey(identity: ThemeScopeIdentity): string {
  const uid = identity.firebaseUid?.trim();
  if (uid) {
    return `${STORAGE_KEY_PREFIX}:uid:${uid}`;
  }
  const staffId = identity.staffId?.trim();
  if (staffId) {
    return `${STORAGE_KEY_PREFIX}:staff:${staffId}`;
  }
  return FALLBACK_STORAGE_KEY;
}

export function readStoredTheme(
  storage: StorageLike | null | undefined,
  key: string
): ThemeMode | null {
  if (!storage) return null;
  try {
    return parseThemeMode(storage.getItem(key));
  } catch {
    return null;
  }
}

export function writeStoredTheme(
  storage: StorageLike | null | undefined,
  identity: ThemeScopeIdentity,
  mode: ThemeMode
): boolean {
  if (!storage || !isValidThemeMode(mode)) return false;
  const scopedKey = resolveUserThemeStorageKey(identity);
  try {
    storage.setItem(scopedKey, mode);
    storage.setItem(FALLBACK_STORAGE_KEY, mode);
    return true;
  } catch {
    // Gracefully ignore QuotaExceededError / SecurityError in private browsing
    return false;
  }
}

export function clearStoredTheme(
  storage: StorageLike | null | undefined,
  identity: ThemeScopeIdentity
): boolean {
  if (!storage) return false;
  const scopedKey = resolveUserThemeStorageKey(identity);
  try {
    storage.removeItem(scopedKey);
    if (scopedKey !== FALLBACK_STORAGE_KEY) {
      storage.removeItem(FALLBACK_STORAGE_KEY);
    }
    return true;
  } catch {
    return false;
  }
}

export interface ResolveEffectiveThemeInput {
  cloudTheme?: unknown;
  storedUserTheme?: unknown;
  storedFallbackTheme?: unknown;
  prefersSystemHighContrast?: boolean;
  /**
   * When true, a user-specific identity (Firebase UID or clinic staff ID) is active.
   * Per-user isolation ensures another user's last-used fallback does not leak into
   * a distinct user who has not set an explicit preference yet.
   */
  hasDistinctUserIdentity?: boolean;
}

export interface ResolvedThemeState {
  mode: ThemeMode;
  source: ThemePreferenceSource;
}

export function resolveEffectiveTheme(input: ResolveEffectiveThemeInput): ResolvedThemeState {
  const cloud = parseThemeMode(input.cloudTheme);
  if (cloud) {
    return { mode: cloud, source: 'cloud' };
  }

  const userLocal = parseThemeMode(input.storedUserTheme);
  if (userLocal) {
    return { mode: userLocal, source: 'local-user' };
  }

  if (!input.hasDistinctUserIdentity) {
    const fallback = parseThemeMode(input.storedFallbackTheme);
    if (fallback) {
      return { mode: fallback, source: 'local-fallback' };
    }
  }

  if (input.prefersSystemHighContrast) {
    return { mode: 'high-contrast', source: 'system' };
  }

  return { mode: DEFAULT_THEME_MODE, source: 'default' };
}

export function readBootThemePreference(
  storage: StorageLike | null | undefined,
  prefersSystemHighContrast = false
): ThemeMode {
  const fallback = readStoredTheme(storage, FALLBACK_STORAGE_KEY);
  if (fallback) return fallback;
  return prefersSystemHighContrast ? 'high-contrast' : DEFAULT_THEME_MODE;
}

export function applyThemeToDocument(mode: ThemeMode): void {
  if (typeof document === 'undefined') return;
  const safeMode = sanitizeThemeMode(mode);
  const root = document.documentElement;
  if (root.dataset.theme !== safeMode) {
    root.dataset.theme = safeMode;
  }
  const metaTheme = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (metaTheme) {
    const targetColor = THEME_DEFINITIONS[safeMode].metaThemeColor;
    if (metaTheme.content !== targetColor) {
      metaTheme.content = targetColor;
    }
  }
}

export function detectSystemHighContrast(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  try {
    return (
      window.matchMedia('(prefers-contrast: more)').matches ||
      window.matchMedia('(forced-colors: active)').matches
    );
  } catch {
    return false;
  }
}

export function getSafeLocalStorage(): StorageLike | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export { FALLBACK_STORAGE_KEY };
