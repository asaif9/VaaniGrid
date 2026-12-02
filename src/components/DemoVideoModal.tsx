import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Film,
  Pause,
  Play,
  Subtitles,
  X,
} from 'lucide-react';
import {
  computeChapterProgress,
  DEMO_CAPTIONS_URL,
  DEMO_POSTER_URL,
  DEMO_TOTAL_DURATION_SEC,
  DEMO_VIDEO_CHAPTERS,
  DEMO_VIDEO_URL,
  findActiveDemoChapter,
  formatDemoTime,
  getAdjacentDemoChapter,
  type DemoTargetTab,
  type DemoVideoChapter,
} from '../domain/demoVideoChapters';

interface DemoVideoModalProps {
  isOpen: boolean;
  onClose: () => void;
  onNavigateTab: (tab: DemoTargetTab) => void;
}

const PLAYBACK_RATES = [0.75, 1, 1.25, 1.5] as const;

export const DemoVideoModal: React.FC<DemoVideoModalProps> = (props) => {
  if (!props.isOpen) return null;
  return <DemoVideoDialog {...props} />;
};

const DemoVideoDialog: React.FC<DemoVideoModalProps> = ({ onClose, onNavigateTab }) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(DEMO_TOTAL_DURATION_SEC);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [captionsEnabled, setCaptionsEnabled] = useState(true);

  const activeChapter: DemoVideoChapter = useMemo(
    () => findActiveDemoChapter(currentTime),
    [currentTime]
  );

  const prevChapter = useMemo(
    () => getAdjacentDemoChapter(activeChapter.id, 'prev'),
    [activeChapter.id]
  );
  const nextChapter = useMemo(
    () => getAdjacentDemoChapter(activeChapter.id, 'next'),
    [activeChapter.id]
  );
  const activeChapterProgress = useMemo(
    () => computeChapterProgress(currentTime, activeChapter),
    [currentTime, activeChapter]
  );

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onClose]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.playbackRate = playbackRate;
  }, [playbackRate]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !video.textTracks || video.textTracks.length === 0) return;
    for (let i = 0; i < video.textTracks.length; i += 1) {
      video.textTracks[i].mode = captionsEnabled ? 'showing' : 'hidden';
    }
  }, [captionsEnabled]);

  const jumpToChapter = (chapter: DemoVideoChapter, autoPlay = true) => {
    const video = videoRef.current;
    if (!video) return;
    video.currentTime = chapter.startSec + 0.05;
    setCurrentTime(chapter.startSec);
    if (autoPlay) {
      void video.play().catch(() => {
        // Ignore autoplay restriction if user gesture wasn't active
      });
    }
  };

  const togglePlayPause = () => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      void video.play().catch(() => {});
    } else {
      video.pause();
    }
  };

  const handleOpenFeatureTab = () => {
    const video = videoRef.current;
    if (video && !video.paused) {
      video.pause();
    }
    onNavigateTab(activeChapter.targetTab);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 sm:p-5 hc:bg-black/80"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="demo-video-modal-title"
        className="w-full max-w-6xl max-h-[92vh] rounded-2xl bg-white border border-slate-200 shadow-2xl hc:border-2 hc:border-black hc:shadow-none flex flex-col overflow-hidden"
      >
        {/* Top Modal Header */}
        <div className="px-4 sm:px-6 py-3.5 border-b border-slate-200/80 hc:border-slate-900 flex items-center justify-between gap-3 bg-white/60 hc:bg-white">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-teal-700 text-white flex items-center justify-center shrink-0 hc:bg-[#064E3B] hc:border hc:border-black">
              <Film className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2
                id="demo-video-modal-title"
                className="text-sm sm:text-base font-bold text-slate-900 truncate"
              >
                VaaniGrid VoiceOps — Humanized Product Walkthrough
              </h2>
              <p className="text-xs text-slate-600 truncate">
                Full narrated feature tour · 8 chapters · {formatDemoTime(duration)} HD (1280×720)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <a
              href={DEMO_VIDEO_URL}
              download="VaaniGrid-VoiceOps-Humanized-Demo.mp4"
              className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-teal-900 bg-teal-50/90 border border-teal-200 rounded-lg hover:bg-teal-100 transition-colors whitespace-nowrap hc:bg-[#E6F4F1] hc:text-black hc:border-2 hc:border-[#064E3B]"
            >
              <Download className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">Download MP4</span>
              <span className="sm:hidden">MP4</span>
            </a>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close product demo video"
              className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-100 border border-transparent hover:border-slate-200 transition-colors hc:text-black hc:border-2 hc:border-slate-900"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Main 2-Column Body: Video + Transcript Left, Interactive Chapter List Right */}
        <div className="flex-1 overflow-y-auto grid grid-cols-1 lg:grid-cols-12 min-h-0">
          {/* Left Column: Video Player + Controls + Current Chapter Narrative */}
          <div className="lg:col-span-8 p-4 sm:p-5 space-y-4 border-b lg:border-b-0 lg:border-r border-slate-200/80 hc:border-slate-900">
            {/* 16:9 Video Stage */}
            <div className="relative rounded-xl overflow-hidden bg-slate-950 border border-slate-300/80 hc:border-2 hc:border-black shadow-sm aspect-video">
              <video
                ref={videoRef}
                src={DEMO_VIDEO_URL}
                poster={DEMO_POSTER_URL}
                controls
                playsInline
                preload="metadata"
                onPlay={() => setIsPlaying(true)}
                onPause={() => setIsPlaying(false)}
                onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
                onLoadedMetadata={(e) => {
                  const d = e.currentTarget.duration;
                  if (Number.isFinite(d) && d > 0) setDuration(d);
                  if (e.currentTarget.textTracks && e.currentTarget.textTracks.length > 0) {
                    e.currentTarget.textTracks[0].mode = captionsEnabled ? 'showing' : 'hidden';
                  }
                }}
                className="w-full h-full object-contain bg-slate-950"
              >
                <track
                  kind="captions"
                  src={DEMO_CAPTIONS_URL}
                  srcLang="en"
                  label="English narration captions"
                  default
                />
              </video>
            </div>

            {/* Quick Playback & Chapter Navigation Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={togglePlayPause}
                  className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 transition-colors hc:bg-[#064E3B] hc:border-2 hc:border-black"
                >
                  {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  <span>{isPlaying ? 'Pause' : currentTime > 0.5 ? 'Resume' : 'Play Walkthrough'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => prevChapter && jumpToChapter(prevChapter)}
                  disabled={!prevChapter}
                  aria-label="Previous chapter"
                  className="min-h-[38px] inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-40 transition-colors hc:text-black hc:border-2 hc:border-slate-900"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Prev</span>
                </button>

                <button
                  type="button"
                  onClick={() => nextChapter && jumpToChapter(nextChapter)}
                  disabled={!nextChapter}
                  aria-label="Next chapter"
                  className="min-h-[38px] inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-40 transition-colors hc:text-black hc:border-2 hc:border-slate-900"
                >
                  <span className="hidden sm:inline">Next</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>

                <span className="font-mono text-xs text-slate-600 tabular-nums px-1">
                  {formatDemoTime(currentTime)} / {formatDemoTime(duration)}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCaptionsEnabled((v) => !v)}
                  aria-pressed={captionsEnabled}
                  className={`min-h-[38px] inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                    captionsEnabled
                      ? 'bg-teal-50 text-teal-900 border-teal-300 hc:bg-[#064E3B] hc:text-white hc:border-black'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50 hc:text-black hc:border-slate-900'
                  }`}
                >
                  <Subtitles className="w-3.5 h-3.5" />
                  <span>Captions {captionsEnabled ? 'On' : 'Off'}</span>
                </button>

                <div
                  role="group"
                  aria-label="Playback speed"
                  className="inline-flex items-center rounded-lg border border-slate-300 bg-white overflow-hidden hc:border-2 hc:border-slate-900"
                >
                  {PLAYBACK_RATES.map((rate) => {
                    const active = playbackRate === rate;
                    return (
                      <button
                        key={rate}
                        type="button"
                        onClick={() => setPlaybackRate(rate)}
                        className={`min-h-[36px] px-2 text-xs font-mono font-medium transition-colors ${
                          active
                            ? 'bg-teal-700 text-white hc:bg-[#064E3B]'
                            : 'text-slate-700 hover:bg-slate-100 hc:text-black'
                        }`}
                      >
                        {rate}x
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Active Chapter Narrative & Feature Highlights */}
            <div className="vg-subpanel p-4 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-xs font-mono text-teal-800 hc:text-black">
                    <span className="font-semibold">
                      Chapter {String(activeChapter.number).padStart(2, '0')} of {DEMO_VIDEO_CHAPTERS.length}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {formatDemoTime(activeChapter.startSec)} – {formatDemoTime(activeChapter.endSec)}
                    </span>
                  </div>
                  <h3 className="text-sm font-bold text-slate-900 mt-0.5">{activeChapter.title}</h3>
                </div>

                <button
                  type="button"
                  onClick={handleOpenFeatureTab}
                  className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-teal-900 bg-white border border-teal-300 rounded-lg hover:bg-teal-50 transition-colors whitespace-nowrap hc:text-black hc:border-2 hc:border-[#064E3B]"
                >
                  <span>Try {activeChapter.targetTabLabel}</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              </div>

              <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">
                &ldquo;{activeChapter.transcript}&rdquo;
              </p>

              <ul className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                {activeChapter.highlights.map((item) => (
                  <li
                    key={item}
                    className="flex items-start gap-1.5 text-[11px] text-slate-700 bg-white/80 rounded-lg p-2 border border-slate-200/80 hc:bg-white hc:border-slate-900"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 text-teal-700 shrink-0 mt-0.5 hc:text-[#064E3B]" />
                    <span className="leading-snug">{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {/* Right Column: Interactive 8-Chapter Timeline Index */}
          <aside
            aria-label="Demo video chapters"
            className="lg:col-span-4 p-4 sm:p-5 bg-white/40 hc:bg-slate-50 space-y-3"
          >
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200/80 hc:border-slate-900">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                Walkthrough Chapters
              </h3>
              <span className="font-mono text-[11px] text-slate-500">
                {DEMO_VIDEO_CHAPTERS.length} sections
              </span>
            </div>

            <div className="space-y-2">
              {DEMO_VIDEO_CHAPTERS.map((chapter) => {
                const isActive = chapter.id === activeChapter.id;
                return (
                  <button
                    key={chapter.id}
                    type="button"
                    onClick={() => jumpToChapter(chapter, true)}
                    aria-current={isActive ? 'true' : undefined}
                    className={`w-full text-left p-3 rounded-xl border transition-colors ${
                      isActive
                        ? 'bg-teal-600/12 border-teal-600/40 text-slate-900 hc:bg-[#064E3B] hc:text-white hc:border-2 hc:border-black'
                        : 'bg-white/80 border-slate-200/90 text-slate-800 hover:bg-white hover:border-teal-500/50 hc:bg-white hc:text-black hc:border-slate-900'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <span
                          className={`w-6 h-6 rounded-md text-[11px] font-mono font-bold flex items-center justify-center shrink-0 mt-0.5 ${
                            isActive
                              ? 'bg-teal-700 text-white hc:bg-white hc:text-black'
                              : 'bg-slate-100 text-slate-700 hc:bg-slate-200 hc:text-black'
                          }`}
                        >
                          {String(chapter.number).padStart(2, '0')}
                        </span>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold leading-snug">{chapter.title}</div>
                          <div
                            className={`text-[11px] mt-0.5 leading-snug line-clamp-2 ${
                              isActive ? 'text-slate-700 hc:text-slate-100' : 'text-slate-500 hc:text-slate-800'
                            }`}
                          >
                            {chapter.subtitle}
                          </div>
                        </div>
                      </div>
                      <span
                        className={`font-mono text-[11px] tabular-nums shrink-0 ${
                          isActive ? 'text-teal-900 font-semibold hc:text-white' : 'text-slate-500 hc:text-black'
                        }`}
                      >
                        {formatDemoTime(chapter.startSec)}
                      </span>
                    </div>

                    {isActive && (
                      <div className="mt-2.5 h-1.5 w-full rounded-full bg-teal-950/15 overflow-hidden hc:bg-white/30">
                        <div
                          className="h-full bg-teal-700 transition-all duration-300 hc:bg-white"
                          style={{ width: `${Math.max(4, activeChapterProgress)}%` }}
                        />
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
};
