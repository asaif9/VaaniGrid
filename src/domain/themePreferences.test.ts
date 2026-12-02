import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearStoredTheme,
  DEFAULT_THEME_MODE,
  FALLBACK_STORAGE_KEY,
  isValidThemeMode,
  parseThemeMode,
  readBootThemePreference,
  readStoredTheme,
  resolveEffectiveTheme,
  resolveUserThemeStorageKey,
  sanitizeThemeMode,
  THEME_DEFINITIONS,
  writeStoredTheme,
  type StorageLike,
} from './themePreferences';

function createMemoryStorage(initial: Record<string, string> = {}): StorageLike {
  const store = new Map<string, string>(Object.entries(initial));
  return {
    getItem(key: string): string | null {
      return store.has(key) ? store.get(key)! : null;
    },
    setItem(key: string, value: string): void {
      store.set(key, value);
    },
    removeItem(key: string): void {
      store.delete(key);
    },
  };
}

function createThrowingStorage(): StorageLike {
  return {
    getItem() {
      throw new Error('SecurityError: storage denied');
    },
    setItem() {
      throw new Error('QuotaExceededError: storage full');
    },
    removeItem() {
      throw new Error('SecurityError: storage denied');
    },
  };
}

test('Theme definitions expose Clinic Clinical (Liquid Glass) and High Contrast (WCAG AAA) modes', () => {
  assert.equal(DEFAULT_THEME_MODE, 'clinic-clinical');
  assert.equal(THEME_DEFINITIONS['clinic-clinical'].name, 'Clinic Clinical');
  assert.equal(THEME_DEFINITIONS['clinic-clinical'].aestheticLabel, 'Liquid Glass');
  assert.equal(THEME_DEFINITIONS['high-contrast'].name, 'High Contrast');
  assert.match(THEME_DEFINITIONS['high-contrast'].contrastBadge, /AAA/);
});

test('Parser and sanitizer reject invalid or corrupted theme values safely', () => {
  assert.equal(isValidThemeMode('clinic-clinical'), true);
  assert.equal(isValidThemeMode('high-contrast'), true);
  assert.equal(isValidThemeMode('dark-neon'), false);
  assert.equal(parseThemeMode('  HIGH-CONTRAST  '), 'high-contrast');
  assert.equal(parseThemeMode('{"corrupt":true}'), null);
  assert.equal(parseThemeMode(null), null);
  assert.equal(sanitizeThemeMode('unknown'), 'clinic-clinical');
});

test('Per-user storage scoping isolates distinct staff members and prioritizes Firebase UID', () => {
  const storage = createMemoryStorage();
  const meena = { staffId: 'stf-blr-rec-01' };
  const drRao = { staffId: 'stf-blr-doc-01' };
  const cloudUser = { firebaseUid: 'uid-abc-123', staffId: 'stf-blr-rec-01' };

  assert.equal(resolveUserThemeStorageKey(meena), 'vaanigrid_theme_pref_v1:staff:stf-blr-rec-01');
  assert.equal(resolveUserThemeStorageKey(drRao), 'vaanigrid_theme_pref_v1:staff:stf-blr-doc-01');
  assert.equal(resolveUserThemeStorageKey(cloudUser), 'vaanigrid_theme_pref_v1:uid:uid-abc-123');

  assert.equal(writeStoredTheme(storage, meena, 'high-contrast'), true);
  assert.equal(readStoredTheme(storage, resolveUserThemeStorageKey(meena)), 'high-contrast');
  assert.equal(readStoredTheme(storage, resolveUserThemeStorageKey(drRao)), null);
  // Boot fallback mirrors latest explicit choice to prevent flash on reload
  assert.equal(readStoredTheme(storage, FALLBACK_STORAGE_KEY), 'high-contrast');

  // Dr. Rao has not chosen a theme yet, so Meena's preference does not leak into Dr. Rao's profile
  const drRaoResolved = resolveEffectiveTheme({
    storedUserTheme: readStoredTheme(storage, resolveUserThemeStorageKey(drRao)),
    storedFallbackTheme: readStoredTheme(storage, FALLBACK_STORAGE_KEY),
    hasDistinctUserIdentity: true,
    prefersSystemHighContrast: false,
  });
  assert.deepEqual(drRaoResolved, { mode: 'clinic-clinical', source: 'default' });

  // Clearing Meena's preference resets only her scoped entry
  assert.equal(clearStoredTheme(storage, meena), true);
  assert.equal(readStoredTheme(storage, resolveUserThemeStorageKey(meena)), null);
});

test('Preference resolution follows strict precedence: cloud > user local > system high-contrast > default', () => {
  assert.deepEqual(
    resolveEffectiveTheme({
      cloudTheme: 'high-contrast',
      storedUserTheme: 'clinic-clinical',
      prefersSystemHighContrast: false,
      hasDistinctUserIdentity: true,
    }),
    { mode: 'high-contrast', source: 'cloud' }
  );

  assert.deepEqual(
    resolveEffectiveTheme({
      cloudTheme: undefined,
      storedUserTheme: 'clinic-clinical',
      prefersSystemHighContrast: true,
      hasDistinctUserIdentity: true,
    }),
    { mode: 'clinic-clinical', source: 'local-user' }
  );

  assert.deepEqual(
    resolveEffectiveTheme({
      cloudTheme: undefined,
      storedUserTheme: null,
      prefersSystemHighContrast: true,
      hasDistinctUserIdentity: true,
    }),
    { mode: 'high-contrast', source: 'system' }
  );

  assert.deepEqual(
    resolveEffectiveTheme({
      cloudTheme: undefined,
      storedUserTheme: null,
      storedFallbackTheme: 'high-contrast',
      prefersSystemHighContrast: false,
      hasDistinctUserIdentity: false,
    }),
    { mode: 'high-contrast', source: 'local-fallback' }
  );
});

test('Storage edge cases (throwing private-mode storage and boot fallback) never crash', () => {
  const broken = createThrowingStorage();
  assert.equal(readStoredTheme(broken, FALLBACK_STORAGE_KEY), null);
  assert.equal(writeStoredTheme(broken, { staffId: 'stf-1' }, 'high-contrast'), false);
  assert.equal(clearStoredTheme(broken, { staffId: 'stf-1' }), false);
  assert.equal(readBootThemePreference(broken, true), 'high-contrast');
  assert.equal(readBootThemePreference(broken, false), 'clinic-clinical');
});
