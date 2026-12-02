import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  applyThemeToDocument,
  clearStoredTheme,
  detectSystemHighContrast,
  FALLBACK_STORAGE_KEY,
  getSafeLocalStorage,
  parseThemeMode,
  readStoredTheme,
  resolveEffectiveTheme,
  resolveUserThemeStorageKey,
  type ThemeMode,
  type ThemePreferenceSource,
  writeStoredTheme,
} from '../domain/themePreferences';

export interface UseUserThemeOptions {
  firebaseUid?: string | null;
  cloudTheme?: ThemeMode | null;
  staffId?: string | null;
  scopeLabel?: string;
  onPersistCloudTheme?: (theme: ThemeMode) => Promise<void>;
}

export interface UserThemeController {
  theme: ThemeMode;
  source: ThemePreferenceSource;
  scopeLabel: string;
  isCloudSynced: boolean;
  syncingTheme: boolean;
  setTheme: (next: ThemeMode) => void;
  toggleTheme: () => void;
  resetToSystemDefault: () => void;
}

export function useUserTheme({
  firebaseUid,
  cloudTheme,
  staffId,
  scopeLabel,
  onPersistCloudTheme,
}: UseUserThemeOptions): UserThemeController {
  const [prefersHighContrast, setPrefersHighContrast] = useState<boolean>(() =>
    detectSystemHighContrast()
  );
  const [storageVersion, setStorageVersion] = useState(0);
  const [optimisticTheme, setOptimisticTheme] = useState<{
    scopeKey: string;
    mode: ThemeMode;
  } | null>(null);
  const [syncingTheme, setSyncingTheme] = useState(false);

  const identity = useMemo(
    () => ({ firebaseUid: firebaseUid ?? null, staffId: staffId ?? null }),
    [firebaseUid, staffId]
  );
  const scopeKey = useMemo(() => resolveUserThemeStorageKey(identity), [identity]);
  const hasDistinctUserIdentity = Boolean(identity.firebaseUid || identity.staffId);

  // Listen to OS/browser accessibility contrast preference changes
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const contrastQuery = window.matchMedia('(prefers-contrast: more)');
    const forcedColorsQuery = window.matchMedia('(forced-colors: active)');

    const handleChange = () => {
      setPrefersHighContrast(contrastQuery.matches || forcedColorsQuery.matches);
    };

    contrastQuery.addEventListener?.('change', handleChange);
    forcedColorsQuery.addEventListener?.('change', handleChange);
    return () => {
      contrastQuery.removeEventListener?.('change', handleChange);
      forcedColorsQuery.removeEventListener?.('change', handleChange);
    };
  }, []);

  // Cross-tab synchronization when another tab updates the same user's theme preference
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === scopeKey || event.key === FALLBACK_STORAGE_KEY) {
        setOptimisticTheme(null);
        setStorageVersion((v) => v + 1);
      }
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, [scopeKey]);

  // Clear optimistic override once cloud profile converges or identity switches
  useEffect(() => {
    if (!optimisticTheme) return;
    if (optimisticTheme.scopeKey !== scopeKey || cloudTheme === optimisticTheme.mode) {
      setOptimisticTheme(null);
    }
  }, [scopeKey, cloudTheme, optimisticTheme]);

  const resolved = useMemo(() => {
    // storageVersion triggers re-read when local storage changes across tabs or local writes
    void storageVersion;
    const storage = getSafeLocalStorage();
    const storedUserTheme = readStoredTheme(storage, scopeKey);
    const storedFallbackTheme = readStoredTheme(storage, FALLBACK_STORAGE_KEY);

    if (optimisticTheme && optimisticTheme.scopeKey === scopeKey) {
      return {
        mode: optimisticTheme.mode,
        source: (firebaseUid ? 'cloud' : 'local-user') as ThemePreferenceSource,
      };
    }

    return resolveEffectiveTheme({
      cloudTheme: firebaseUid ? cloudTheme : undefined,
      storedUserTheme,
      storedFallbackTheme,
      prefersSystemHighContrast: prefersHighContrast,
      hasDistinctUserIdentity,
    });
  }, [
    storageVersion,
    scopeKey,
    optimisticTheme,
    firebaseUid,
    cloudTheme,
    prefersHighContrast,
    hasDistinctUserIdentity,
  ]);

  // Synchronize <html data-theme="..."> and <meta name="theme-color">
  useEffect(() => {
    applyThemeToDocument(resolved.mode);
  }, [resolved.mode]);

  const setTheme = useCallback(
    (next: ThemeMode) => {
      const safe = parseThemeMode(next);
      if (!safe) return;

      writeStoredTheme(getSafeLocalStorage(), identity, safe);
      setOptimisticTheme({ scopeKey, mode: safe });
      setStorageVersion((v) => v + 1);

      if (firebaseUid && onPersistCloudTheme) {
        setSyncingTheme(true);
        void onPersistCloudTheme(safe).finally(() => {
          setSyncingTheme(false);
        });
      }
    },
    [identity, scopeKey, firebaseUid, onPersistCloudTheme]
  );

  const toggleTheme = useCallback(() => {
    setTheme(resolved.mode === 'high-contrast' ? 'clinic-clinical' : 'high-contrast');
  }, [resolved.mode, setTheme]);

  const resetToSystemDefault = useCallback(() => {
    const storage = getSafeLocalStorage();
    clearStoredTheme(storage, identity);
    const nextDefault: ThemeMode = prefersHighContrast ? 'high-contrast' : 'clinic-clinical';
    setOptimisticTheme(null);
    setStorageVersion((v) => v + 1);

    if (firebaseUid && onPersistCloudTheme) {
      setSyncingTheme(true);
      void onPersistCloudTheme(nextDefault).finally(() => {
        setSyncingTheme(false);
      });
    }
  }, [identity, prefersHighContrast, firebaseUid, onPersistCloudTheme]);

  return useMemo(
    () => ({
      theme: resolved.mode,
      source: resolved.source,
      scopeLabel: scopeLabel ?? (firebaseUid ? 'Google Account' : 'Active Staff Profile'),
      isCloudSynced: Boolean(firebaseUid),
      syncingTheme,
      setTheme,
      toggleTheme,
      resetToSystemDefault,
    }),
    [
      resolved.mode,
      resolved.source,
      scopeLabel,
      firebaseUid,
      syncingTheme,
      setTheme,
      toggleTheme,
      resetToSystemDefault,
    ]
  );
}
