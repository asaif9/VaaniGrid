import React, { useState } from 'react';
import {
  Download,
  HardDriveDownload,
  RefreshCw,
  WifiOff,
  X,
} from 'lucide-react';
import { formatCachedTimestamp } from '../domain/offlineCachePolicy';
import { usePWAInstall } from '../hooks/usePWAInstall';
import {
  applyServiceWorkerUpdate,
  useOfflineCacheStatus,
  warmClinicOfflineCache,
} from '../services/offlineCacheService';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="w-full min-h-[38px] inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 transition-colors whitespace-nowrap"
      >
        <Download className="w-3.5 h-3.5 shrink-0" />
        <span>Install VoiceOps App</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="w-full min-h-[38px] inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap"
        >
          <Download className="w-3.5 h-3.5 text-teal-700 shrink-0" />
          <span>Install on iPhone / iPad</span>
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
            role="presentation"
            onClick={(e) => {
              if (e.target === e.currentTarget) setShowIOSGuide(false);
            }}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="ios-install-title"
              className="w-full max-w-sm rounded-2xl vg-modal p-5 space-y-3"
            >
              <div className="flex items-start justify-between gap-3">
                <h3 id="ios-install-title" className="text-base font-semibold text-slate-900">
                  Install VaaniGrid on iOS
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Close install instructions"
                  className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-md text-slate-500 hover:text-slate-900 hover:bg-slate-100"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <ol className="text-xs text-slate-600 space-y-2 list-decimal list-inside leading-relaxed">
                <li>
                  Tap the <strong className="text-slate-900">Share</strong> button in the Safari toolbar.
                </li>
                <li>
                  Scroll down and tap <strong className="text-slate-900">Add to Home Screen</strong>.
                </li>
                <li>
                  Launch <strong className="text-slate-900">VaaniGrid</strong> directly from your home screen for offline-first clinic access.
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full min-h-[40px] rounded-lg bg-teal-700 py-2 text-xs font-medium text-white hover:bg-teal-800 transition-colors"
              >
                Got it
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

interface OfflineStatusBarProps {
  onRetrySync: () => void;
}

export const OfflineStatusBar: React.FC<OfflineStatusBarProps> = ({ onRetrySync }) => {
  const status = useOfflineCacheStatus();

  if (status.isOnline && !status.usingCachedSnapshot && !status.needRefresh) {
    return null;
  }

  if (status.needRefresh) {
    return (
      <div
        role="status"
        className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 rounded-xl border border-teal-200/90 bg-teal-50/85 backdrop-blur-md text-xs text-teal-950 hc:bg-[#E6F4F1] hc:text-black hc:border-2 hc:border-black hc:backdrop-blur-none"
      >
        <span>
          A newer offline cache bundle for VaaniGrid VoiceOps is ready to activate.
        </span>
        <button
          type="button"
          onClick={() => void applyServiceWorkerUpdate()}
          className="min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1 font-medium text-white bg-teal-700 rounded-md hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0 hc:bg-[#064E3B] hc:border-2 hc:border-black"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Update now</span>
        </button>
      </div>
    );
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 rounded-xl border border-amber-300/90 bg-amber-50/85 backdrop-blur-md text-xs text-amber-950 hc:bg-[#FFFBEB] hc:text-black hc:border-2 hc:border-black hc:backdrop-blur-none"
    >
      <div className="flex items-start sm:items-center gap-2 min-w-0">
        <WifiOff className="w-4 h-4 text-amber-800 hc:text-black shrink-0 mt-0.5 sm:mt-0" />
        <span className="leading-snug">
          <strong className="font-semibold">Offline Mode</strong> — Showing cached clinic records
          {status.lastSyncedAt ? ` (synced ${formatCachedTimestamp(status.lastSyncedAt)})` : ''}.
          Voice drafts can be saved locally until connectivity returns.
        </span>
      </div>
      {status.isOnline && (
        <button
          type="button"
          onClick={onRetrySync}
          className="min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1 font-medium text-amber-950 bg-white border border-amber-400 rounded-md hover:bg-amber-100/60 transition-colors whitespace-nowrap shrink-0 hc:border-2 hc:border-black hc:text-black"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Sync live data</span>
        </button>
      )}
    </div>
  );
};

interface OfflineCacheSidebarControlProps {
  facilityId: string;
}

export const OfflineCacheSidebarControl: React.FC<OfflineCacheSidebarControlProps> = ({
  facilityId,
}) => {
  const status = useOfflineCacheStatus();

  return (
    <div className="pb-3 border-b border-slate-200 space-y-2">
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
          <HardDriveDownload className="w-3.5 h-3.5 text-teal-700 shrink-0" />
          <span>Offline Cache</span>
        </span>
        <span className="font-mono tabular-nums text-slate-500">
          {status.swRegistered || status.offlineReady
            ? `${status.cachedTotalEntries} cached`
            : status.isOnline
              ? 'Ready'
              : 'Offline'}
        </span>
      </div>

      <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
        <span className="truncate">
          {status.isOnline
            ? status.lastSyncedAt
              ? `Synced ${formatCachedTimestamp(status.lastSyncedAt)}`
              : 'Caching clinic data…'
            : 'Using local cache'}
        </span>
        <button
          type="button"
          disabled={!status.isOnline || status.warmingCache}
          onClick={() => void warmClinicOfflineCache(facilityId)}
          className="text-teal-700 font-medium hover:text-teal-900 disabled:opacity-40 whitespace-nowrap shrink-0 hc:text-[#064E3B] hc:underline hc:font-semibold"
        >
          {status.warmingCache ? 'Syncing…' : 'Sync cache'}
        </button>
      </div>

      <PWAInstallButton />
    </div>
  );
};
