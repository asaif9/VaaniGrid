import React from 'react';
import {
  CheckCircle2,
  Cloud,
  Contrast,
  Layers,
  Monitor,
  RotateCcw,
} from 'lucide-react';
import {
  THEME_DEFINITIONS,
  VALID_THEME_MODES,
  type ThemeMode,
} from '../domain/themePreferences';
import type { UserThemeController } from '../hooks/useUserTheme';

interface ThemePreferenceSectionProps {
  userTheme: UserThemeController;
}

function describeSource(
  source: UserThemeController['source'],
  isCloudSynced: boolean,
  syncingTheme: boolean
): string {
  if (syncingTheme) return 'Syncing to Firestore…';
  if (source === 'cloud' || (isCloudSynced && source === 'local-user')) {
    return 'Synced to your Google account (Firestore)';
  }
  if (source === 'local-user' || source === 'local-fallback') {
    return 'Saved on this device for your profile';
  }
  if (source === 'system') {
    return 'Matched to your OS high-contrast setting';
  }
  return 'Default clinical appearance';
}

export const ThemePreferenceSection: React.FC<ThemePreferenceSectionProps> = ({ userTheme }) => {
  const {
    theme,
    source,
    scopeLabel,
    isCloudSynced,
    syncingTheme,
    setTheme,
    toggleTheme,
    resetToSystemDefault,
  } = userTheme;

  const activeDef = THEME_DEFINITIONS[theme];
  const hasExplicitOverride = source === 'cloud' || source === 'local-user' || source === 'local-fallback';

  const handleRadioKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, currentMode: ThemeMode) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault();
      const idx = VALID_THEME_MODES.indexOf(currentMode);
      const nextIdx =
        e.key === 'ArrowRight' || e.key === 'ArrowDown'
          ? (idx + 1) % VALID_THEME_MODES.length
          : (idx - 1 + VALID_THEME_MODES.length) % VALID_THEME_MODES.length;
      setTheme(VALID_THEME_MODES[nextIdx]);
    }
  };

  return (
    <section
      aria-labelledby="workspace-theme-heading"
      className="vg-panel p-4 sm:p-6 space-y-5"
    >
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4 pb-4 border-b border-slate-200/80 hc:border-slate-900">
        <div className="min-w-0">
          <h2
            id="workspace-theme-heading"
            className="text-base font-semibold text-slate-900 flex items-center gap-2"
          >
            <Contrast className="w-4 h-4 text-teal-700 hc:text-[#064E3B] shrink-0" />
            <span>Workspace Appearance &amp; Accessibility Theme</span>
          </h2>
          <p className="text-xs text-slate-600 mt-1 leading-relaxed">
            Personal visual preference for your active user profile. Toggle instantly between cool-toned Spatial Glassmorphism and WCAG AAA High Contrast mode without affecting other clinic staff.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {hasExplicitOverride && (
            <button
              type="button"
              onClick={resetToSystemDefault}
              className="min-h-[44px] inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white/80 border border-slate-300 rounded-lg hover:bg-white transition-colors whitespace-nowrap hc:bg-white hc:text-black hc:border-2 hc:border-slate-900 hc:hover:bg-slate-100"
            >
              <RotateCcw className="w-3.5 h-3.5 shrink-0" />
              <span>Reset default</span>
            </button>
          )}
          <button
            type="button"
            onClick={toggleTheme}
            className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 transition-colors whitespace-nowrap hc:bg-[#064E3B] hc:hover:bg-[#022C22] hc:border-2 hc:border-black"
          >
            <Contrast className="w-3.5 h-3.5 shrink-0" />
            <span>
              {theme === 'clinic-clinical' ? 'Enable High Contrast' : 'Use Clinic Clinical'}
            </span>
          </button>
        </div>
      </div>

      {/* Clean unboxed user-scoping metadata strip */}
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-600">
        <span className="font-medium text-slate-900">Profile: {scopeLabel}</span>
        <span aria-hidden="true">·</span>
        <span className="inline-flex items-center gap-1">
          {isCloudSynced ? (
            <Cloud className="w-3.5 h-3.5 text-teal-700 hc:text-[#064E3B] shrink-0" />
          ) : (
            <Monitor className="w-3.5 h-3.5 text-slate-500 hc:text-black shrink-0" />
          )}
          <span>{describeSource(source, isCloudSynced, syncingTheme)}</span>
        </span>
        <span aria-hidden="true">·</span>
        <span className="font-mono text-slate-800">
          Active: {activeDef.name} ({activeDef.aestheticLabel})
        </span>
      </div>

      {/* Interactive Theme Radio Group */}
      <div
        role="radiogroup"
        aria-label="Select workspace visual theme"
        className="grid grid-cols-1 md:grid-cols-2 gap-4"
      >
        {VALID_THEME_MODES.map((modeId) => {
          const def = THEME_DEFINITIONS[modeId];
          const isSelected = theme === modeId;
          const isClinical = modeId === 'clinic-clinical';

          return (
            <button
              key={modeId}
              type="button"
              role="radio"
              aria-checked={isSelected}
              data-testid={`theme-option-${modeId}`}
              onClick={() => setTheme(modeId)}
              onKeyDown={(e) => handleRadioKeyDown(e, modeId)}
              className={`group text-left rounded-xl p-4 transition-all flex flex-col gap-3.5 border ${
                isSelected
                  ? 'border-teal-700 bg-teal-50/55 ring-1 ring-teal-700/25 hc:border-2 hc:border-black hc:bg-[#E6F4F1] hc:ring-0'
                  : 'border-slate-200/90 bg-white/60 hover:bg-white/90 hover:border-slate-300 hc:border-2 hc:border-slate-900 hc:bg-white hc:hover:bg-slate-100'
              }`}
            >
              {/* Tactile Visual Surface Preview */}
              <div
                aria-hidden="true"
                className={`w-full rounded-lg p-3 overflow-hidden border ${
                  isClinical
                    ? 'border-sky-200/80 bg-gradient-to-br from-[#dff0fb] via-[#ebf6f7] to-[#e2f3ef]'
                    : 'border-2 border-black bg-white'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <div
                    className={`w-12 h-14 rounded-md shrink-0 p-1.5 flex flex-col gap-1.5 ${
                      isClinical
                        ? 'bg-white/75 border border-white/90 shadow-xs'
                        : 'bg-slate-100 border-2 border-black'
                    }`}
                  >
                    <div
                      className={`h-1.5 w-7 rounded-xs ${
                        isClinical ? 'bg-[#0F766E]' : 'bg-[#064E3B]'
                      }`}
                    />
                    <div
                      className={`h-1.5 w-8 rounded-xs ${
                        isClinical ? 'bg-slate-300' : 'bg-slate-800'
                      }`}
                    />
                    <div
                      className={`h-1.5 w-6 rounded-xs ${
                        isClinical ? 'bg-slate-300' : 'bg-slate-800'
                      }`}
                    />
                  </div>
                  <div
                    className={`flex-1 h-14 rounded-md p-2 flex flex-col justify-between ${
                      isClinical
                        ? 'bg-white/80 border border-white/95 shadow-xs'
                        : 'bg-white border-2 border-black'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div
                        className={`h-2 w-20 rounded-xs ${
                          isClinical ? 'bg-[#0B1F2E]/80' : 'bg-black'
                        }`}
                      />
                      <div
                        className={`h-4 w-12 rounded-xs ${
                          isClinical
                            ? 'bg-[#0F766E]'
                            : 'bg-[#064E3B] ring-2 ring-[#005FCC] ring-offset-1'
                        }`}
                      />
                    </div>
                    <div className="flex items-center gap-1.5">
                      <div
                        className={`h-1.5 flex-1 rounded-xs ${
                          isClinical ? 'bg-slate-300/90' : 'bg-slate-900'
                        }`}
                      />
                      <div
                        className={`h-1.5 w-10 rounded-xs ${
                          isClinical ? 'bg-teal-600/50' : 'bg-black'
                        }`}
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Title + Explicit Active Status */}
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    {isClinical ? (
                      <Layers className="w-4 h-4 text-teal-700 hc:text-[#064E3B] shrink-0" />
                    ) : (
                      <Contrast className="w-4 h-4 text-slate-900 shrink-0" />
                    )}
                    <span className="font-display text-sm font-bold text-slate-900">
                      {def.name}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 mt-0.5">
                    {def.subtitle} · {def.contrastBadge}
                  </p>
                </div>

                <span
                  className={`inline-flex items-center gap-1 text-xs font-semibold whitespace-nowrap shrink-0 ${
                    isSelected
                      ? 'text-teal-800 hc:text-black hc:underline'
                      : 'text-slate-500 group-hover:text-slate-800'
                  }`}
                >
                  {isSelected ? (
                    <>
                      <CheckCircle2 className="w-4 h-4 text-teal-700 hc:text-[#064E3B] shrink-0" />
                      <span>Active</span>
                    </>
                  ) : (
                    <span>Select</span>
                  )}
                </span>
              </div>

              <p className="text-xs text-slate-600 leading-relaxed">{def.description}</p>

              <ul className="space-y-1 text-xs text-slate-700 pt-2 border-t border-slate-200/80 hc:border-slate-900">
                {def.highlights.map((item) => (
                  <li key={item} className="flex items-start gap-2">
                    <span
                      aria-hidden="true"
                      className="text-teal-700 hc:text-black font-bold leading-4"
                    >
                      ·
                    </span>
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </button>
          );
        })}
      </div>
    </section>
  );
};
