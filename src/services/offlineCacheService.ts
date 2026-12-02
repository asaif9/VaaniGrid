import { useEffect, useState } from 'react';
import { registerSW } from 'virtual:pwa-register';
import type { FacilitySnapshot } from '../domain/healthOpsStore';
import { VAANIGRID_CACHE_NAMES } from '../domain/offlineCachePolicy';

const SNAPSHOT_STORAGE_PREFIX = 'vaanigrid_offline_snapshot_v1:';

export interface OfflineCacheStatus {
  isOnline: boolean;
  swRegistered: boolean;
  offlineReady: boolean;
  needRefresh: boolean;
  usingCachedSnapshot: boolean;
  cachedFacilityEntries: number;
  cachedTotalEntries: number;
  lastSyncedAt: string | null;
  warmingCache: boolean;
}

interface StoredFacilitySnapshot {
  savedAt: string;
  snapshot: FacilitySnapshot;
}

let state: OfflineCacheStatus = {
  isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
  swRegistered: false,
  offlineReady: false,
  needRefresh: false,
  usingCachedSnapshot: false,
  cachedFacilityEntries: 0,
  cachedTotalEntries: 0,
  lastSyncedAt: null,
  warmingCache: false,
};

let updateServiceWorkerFn: ((reloadPage?: boolean) => Promise<void>) | null = null;
let initialized = false;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) {
    listener();
  }
}

function patchState(partial: Partial<OfflineCacheStatus>): void {
  state = { ...state, ...partial };
  emit();
}

export function getOfflineCacheStatus(): OfflineCacheStatus {
  return state;
}

export function subscribeOfflineCacheStatus(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function saveLocalFacilitySnapshot(facilityId: string, snapshot: FacilitySnapshot): void {
  const savedAt = new Date().toISOString();
  try {
    const payload: StoredFacilitySnapshot = { savedAt, snapshot };
    window.localStorage.setItem(`${SNAPSHOT_STORAGE_PREFIX}${facilityId}`, JSON.stringify(payload));
  } catch {
    // Ignore storage quota issues; Workbox Cache Storage still retains HTTP responses
  }
  patchState({
    lastSyncedAt: savedAt,
    usingCachedSnapshot: false,
  });
}

export function loadLocalFacilitySnapshot(facilityId: string): StoredFacilitySnapshot | null {
  try {
    const raw = window.localStorage.getItem(`${SNAPSHOT_STORAGE_PREFIX}${facilityId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredFacilitySnapshot;
    if (parsed && parsed.snapshot && parsed.snapshot.facility) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export async function loadWorkboxCachedSnapshot(
  facilityId: string
): Promise<FacilitySnapshot | null> {
  if (typeof caches === 'undefined') return null;
  try {
    const cache = await caches.open(VAANIGRID_CACHE_NAMES.clinicState);
    const url = `/api/state?facilityId=${encodeURIComponent(facilityId)}`;
    const match = await cache.match(url);
    if (!match) return null;
    return (await match.json()) as FacilitySnapshot;
  } catch {
    return null;
  }
}

export function markServingCachedSnapshot(savedAt?: string | null): void {
  patchState({
    usingCachedSnapshot: true,
    ...(savedAt ? { lastSyncedAt: savedAt } : {}),
  });
}

export async function refreshWorkboxCacheStats(): Promise<void> {
  if (typeof caches === 'undefined') return;
  try {
    const cacheNames = await caches.keys();
    let facilityEntries = 0;
    let totalEntries = 0;

    for (const name of cacheNames) {
      const cache = await caches.open(name);
      const keys = await cache.keys();
      totalEntries += keys.length;
      if (name === VAANIGRID_CACHE_NAMES.clinicState) {
        facilityEntries = keys.length;
      }
    }

    patchState({
      cachedFacilityEntries: facilityEntries,
      cachedTotalEntries: totalEntries,
    });
  } catch {
    // Ignore cache inspection failures in restricted browser contexts
  }
}

/**
 * Proactively warms Workbox caches for the active clinic so state, patient search,
 * and agent health remain immediately available during sudden clinic Wi-Fi drops.
 */
export async function warmClinicOfflineCache(facilityId: string): Promise<boolean> {
  if (typeof window === 'undefined' || !navigator.onLine) {
    return false;
  }

  patchState({ warmingCache: true });
  try {
    const urls = [
      `/api/state?facilityId=${encodeURIComponent(facilityId)}`,
      `/api/patients/search?facilityId=${encodeURIComponent(facilityId)}&q=`,
      `/api/agents/health?facilityId=${encodeURIComponent(facilityId)}`,
    ];

    const responses = await Promise.allSettled(
      urls.map((url) => fetch(url, { headers: { 'Content-Type': 'application/json' } }))
    );

    // Ensure Cache Storage is hydrated immediately even before SW first-load claim completes
    if (typeof caches !== 'undefined') {
      const stateRes = responses[0];
      if (stateRes.status === 'fulfilled' && stateRes.value.ok) {
        const cache = await caches.open(VAANIGRID_CACHE_NAMES.clinicState);
        await cache.put(urls[0], stateRes.value.clone());
        const snapshot = (await stateRes.value.json()) as FacilitySnapshot;
        saveLocalFacilitySnapshot(facilityId, snapshot);
      }

      const searchRes = responses[1];
      if (searchRes.status === 'fulfilled' && searchRes.value.ok) {
        const cache = await caches.open(VAANIGRID_CACHE_NAMES.patientSearch);
        await cache.put(urls[1], searchRes.value.clone());
      }

      const healthRes = responses[2];
      if (healthRes.status === 'fulfilled' && healthRes.value.ok) {
        const cache = await caches.open(VAANIGRID_CACHE_NAMES.opsMetadata);
        await cache.put(urls[2], healthRes.value.clone());
      }
    }

    await refreshWorkboxCacheStats();
    return true;
  } catch {
    return false;
  } finally {
    patchState({ warmingCache: false });
  }
}

export async function applyServiceWorkerUpdate(): Promise<void> {
  if (updateServiceWorkerFn) {
    await updateServiceWorkerFn(true);
  } else if (typeof window !== 'undefined') {
    window.location.reload();
  }
}

export function initServiceWorker(): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  const handleOnline = () => {
    patchState({ isOnline: true });
  };
  const handleOffline = () => {
    patchState({ isOnline: false });
  };

  window.addEventListener('online', handleOnline);
  window.addEventListener('offline', handleOffline);

  if ('serviceWorker' in navigator) {
    updateServiceWorkerFn = registerSW({
      immediate: true,
      onRegisteredSW(_swUrl, registration) {
        patchState({ swRegistered: true });
        if (registration) {
          void refreshWorkboxCacheStats();
        }
      },
      onOfflineReady() {
        patchState({ offlineReady: true, swRegistered: true });
        void refreshWorkboxCacheStats();
      },
      onNeedRefresh() {
        patchState({ needRefresh: true });
      },
    });
  }

  void refreshWorkboxCacheStats();
}

export function useOfflineCacheStatus(): OfflineCacheStatus {
  const [status, setStatus] = useState<OfflineCacheStatus>(() => getOfflineCacheStatus());

  useEffect(() => {
    setStatus(getOfflineCacheStatus());
    return subscribeOfflineCacheStatus(() => {
      setStatus(getOfflineCacheStatus());
    });
  }, []);

  return status;
}
