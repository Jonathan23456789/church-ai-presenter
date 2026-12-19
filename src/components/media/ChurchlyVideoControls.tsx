import React, { useEffect, useRef, useState } from 'react';
import {
  Info,
  Loader2,
  Maximize2,
  Minimize2,
  Pause,
  PictureInPicture2,
  Play,
  RectangleHorizontal,
  Repeat,
  RotateCcw,
  SkipBack,
  SkipForward,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { formatDurationClock } from '../../shared/mediaUtils';
import { PLAYBACK_SPEED_OPTIONS } from '../../shared/playbackEngine';
import type { MediaProviderCapabilities, UILanguage } from '../../shared/types';

export interface ChurchlyVideoControlsProps {
  lang: UILanguage;
  capabilities: MediaProviderCapabilities;
  isPlaying: boolean;
  isBuffering?: boolean;
  currentTimeSec: number;
  durationSec: number;
  bufferedFraction?: number;
  volume: number;
  muted: boolean;
  loop?: boolean;
  playbackRate: number;
  isFullscreen?: boolean;
  isTheater?: boolean;
  onPlayPause: () => void;
  onStop: () => void;
  onReplay: () => void;
  onSeekTo: (seconds: number) => void;
  onSeekDelta: (deltaSec: number) => void;
  onVolumeChange: (volume01: number) => void;
  onToggleMute: () => void;
  onToggleLoop?: () => void;
  onPlaybackRateChange: (rate: number) => void;
  onToggleFullscreen?: () => void;
  onToggleTheater?: () => void;
  onTogglePip?: () => void;
  onPrevItem?: () => void;
  onNextItem?: () => void;
  extraRight?: React.ReactNode;
  enableKeyboardShortcuts?: boolean;
  errorText?: string | null;
}

export const ChurchlyVideoControls: React.FC<ChurchlyVideoControlsProps> = ({
  lang,
  capabilities,
  isPlaying,
  isBuffering = false,
  currentTimeSec,
  durationSec,
  bufferedFraction = 0,
  volume,
  muted,
  loop = false,
  playbackRate,
  isFullscreen = false,
  isTheater = false,
  onPlayPause,
  onStop,
  onReplay,
  onSeekTo,
  onSeekDelta,
  onVolumeChange,
  onToggleMute,
  onToggleLoop,
  onPlaybackRateChange,
  onToggleFullscreen,
  onToggleTheater,
  onTogglePip,
  onPrevItem,
  onNextItem,
  extraRight,
  enableKeyboardShortcuts = true,
  errorText = null,
}) => {
  const isAr = lang === 'ar';
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [draggingTime, setDraggingTime] = useState<number | null>(null);
  const [hoverTime, setHoverTime] = useState<number | null>(null);
  const [showSpeedMenu, setShowSpeedMenu] = useState(false);

  const safeDuration = Math.max(0, Number.isFinite(durationSec) ? durationSec : 0);
  const displayTime = draggingTime !== null ? draggingTime : Math.max(0, Math.min(safeDuration || Infinity, currentTimeSec || 0));
  const progressPct = safeDuration > 0 ? Math.max(0, Math.min(100, (displayTime / safeDuration) * 100)) : 0;
  const bufferedPct = Math.max(0, Math.min(100, (bufferedFraction || 0) * 100));

  const lim = isAr ? capabilities.limitationsAr : capabilities.limitationsEn;
  const hasAnyLimitation = Object.keys(lim).length > 0;
  const firstLimitation = Object.values(lim)[0];

  const calcTimeFromClientX = (clientX: number): number => {
    const el = trackRef.current;
    if (!el || safeDuration <= 0) return 0;
    const rect = el.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    return ratio * safeDuration;
  };

  const handleTrackPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!capabilities.seek || safeDuration <= 0) return;
    e.stopPropagation();
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore synthetic events
    }
    const t = calcTimeFromClientX(e.clientX);
    setDraggingTime(t);
  };

  const handleTrackPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!capabilities.seek || safeDuration <= 0) return;
    const t = calcTimeFromClientX(e.clientX);
    setHoverTime(t);
    if (draggingTime !== null) {
      e.stopPropagation();
      setDraggingTime(t);
    }
  };

  const handleTrackPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (draggingTime === null) return;
    e.stopPropagation();
    const target = calcTimeFromClientX(e.clientX);
    setDraggingTime(null);
    onSeekTo(target);
  };

  // Comprehensive keyboard shortcuts (never fires while typing inside input/textarea/select/contentEditable)
  useEffect(() => {
    if (!enableKeyboardShortcuts) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      const key = e.key.toLowerCase();
      if (e.key === ' ' || key === 'k') {
        if (!capabilities.playPause) return;
        e.preventDefault();
        onPlayPause();
      } else if (e.key === 'ArrowRight') {
        if (!capabilities.seek) return;
        e.preventDefault();
        onSeekDelta(e.shiftKey ? 10 : 5);
      } else if (e.key === 'ArrowLeft') {
        if (!capabilities.seek) return;
        e.preventDefault();
        onSeekDelta(e.shiftKey ? -10 : -5);
      } else if (e.key === 'ArrowUp') {
        if (!capabilities.volume) return;
        e.preventDefault();
        onVolumeChange(Math.min(1, Number((volume + 0.05).toFixed(2))));
      } else if (e.key === 'ArrowDown') {
        if (!capabilities.volume) return;
        e.preventDefault();
        onVolumeChange(Math.max(0, Number((volume - 0.05).toFixed(2))));
      } else if (key === 'm') {
        if (!capabilities.mute) return;
        e.preventDefault();
        onToggleMute();
      } else if (key === 'f' && onToggleFullscreen) {
        e.preventDefault();
        onToggleFullscreen();
      } else if (key === 't' && onToggleTheater) {
        e.preventDefault();
        onToggleTheater();
      } else if (e.key === 'Escape') {
        if (showSpeedMenu) {
          setShowSpeedMenu(false);
        } else if (isFullscreen && onToggleFullscreen) {
          onToggleFullscreen();
        } else if (isTheater && onToggleTheater) {
          onToggleTheater();
        }
      } else if (/^[0-9]$/.test(e.key) && capabilities.seek && safeDuration > 0) {
        e.preventDefault();
        const pct = Number(e.key) / 10;
        onSeekTo(safeDuration * pct);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    enableKeyboardShortcuts,
    capabilities,
    volume,
    safeDuration,
    isFullscreen,
    isTheater,
    showSpeedMenu,
    onPlayPause,
    onSeekDelta,
    onSeekTo,
    onVolumeChange,
    onToggleMute,
    onToggleFullscreen,
    onToggleTheater,
  ]);

  const speedOptions = capabilities.supportedRates.length > 0 ? capabilities.supportedRates : [...PLAYBACK_SPEED_OPTIONS];

  return (
    <div
      data-testid="churchly-video-controls"
      data-provider-capabilities={capabilities.provider}
      data-seek-enabled={capabilities.seek ? 'true' : 'false'}
      data-speed-enabled={capabilities.playbackRate ? 'true' : 'false'}
      data-volume-enabled={capabilities.volume ? 'true' : 'false'}
      onClick={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
      className="studio-well rounded-xl p-3 space-y-2.5 border border-[var(--border-hairline)] select-none"
    >
      {/* Touch-friendly Timeline Scrubber */}
      <div className="space-y-1">
        <div
          ref={trackRef}
          dir="ltr"
          role="slider"
          tabIndex={capabilities.seek ? 0 : -1}
          aria-label={isAr ? 'الخط الزمني للفيديو' : 'Video timeline'}
          aria-valuemin={0}
          aria-valuemax={Math.round(safeDuration)}
          aria-valuenow={Math.round(displayTime)}
          aria-disabled={!capabilities.seek || safeDuration <= 0}
          data-testid="cvp-timeline"
          onPointerDown={handleTrackPointerDown}
          onPointerMove={handleTrackPointerMove}
          onPointerUp={handleTrackPointerUp}
          onPointerCancel={() => setDraggingTime(null)}
          onPointerLeave={() => {
            if (draggingTime === null) setHoverTime(null);
          }}
          title={!capabilities.seek ? lim.seek : undefined}
          className={`relative h-8 flex items-center touch-none group ${
            capabilities.seek && safeDuration > 0 ? 'cursor-pointer' : 'cursor-not-allowed opacity-50'
          }`}
        >
          {/* Track Background */}
          <div className="relative w-full h-2 rounded-full bg-[var(--bg-surface)] border border-[var(--border-hairline)] overflow-hidden">
            {/* Buffered Progress */}
            <div
              className="absolute inset-y-0 left-0 bg-white/20 transition-all duration-150"
              style={{ width: `${bufferedPct}%` }}
            />
            {/* Active Played Progress */}
            <div
              className="absolute inset-y-0 left-0 bg-[var(--accent-primary)]"
              style={{ width: `${progressPct}%` }}
            />
          </div>

          {/* Scrub Thumb */}
          <div
            className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-4 h-4 rounded-full bg-[var(--accent-primary)] border-2 border-[#090D18] shadow-md transition-transform group-hover:scale-110"
            style={{ left: `${progressPct}%` }}
          />

          {/* Hover / Drag Time Tooltip */}
          {(draggingTime !== null || hoverTime !== null) && safeDuration > 0 && capabilities.seek && (
            <div
              className="pointer-events-none absolute -top-6 -translate-x-1/2 px-1.5 py-0.5 rounded bg-black/90 border border-white/15 text-[10px] font-mono-tabular text-white"
              style={{
                left: `${Math.max(4, Math.min(96, (((draggingTime ?? hoverTime ?? 0) / safeDuration) * 100)))}%`,
              }}
            >
              {formatDurationClock(draggingTime ?? hoverTime ?? 0)}
            </div>
          )}
        </div>
      </div>

      {/* Primary Controls Row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {/* Left: Transport */}
        <div className="flex flex-wrap items-center gap-1.5">
          {onPrevItem && (
            <button
              type="button"
              onClick={onPrevItem}
              aria-label={isAr ? 'الفيديو السابق' : 'Previous video'}
              className="studio-btn-secondary p-2 min-w-[36px] min-h-[36px] rounded-lg flex items-center justify-center touch-manipulation"
            >
              <SkipBack className="w-4 h-4" />
            </button>
          )}

          <button
            type="button"
            data-testid="cvp-play-pause"
            disabled={!capabilities.playPause}
            onClick={onPlayPause}
            title={!capabilities.playPause ? lim.playPause : isPlaying ? 'Pause (Space / K)' : 'Play (Space / K)'}
            aria-label={isPlaying ? (isAr ? 'إيقاف مؤقت' : 'Pause') : isAr ? 'تشغيل' : 'Play'}
            className="studio-btn-primary inline-flex items-center justify-center gap-1.5 px-3.5 min-h-[36px] font-semibold text-xs rounded-lg disabled:opacity-40 disabled:cursor-not-allowed touch-manipulation"
          >
            {isBuffering ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : isPlaying ? (
              <Pause className="w-4 h-4" />
            ) : (
              <Play className="w-4 h-4" />
            )}
            <span>{isPlaying ? (isAr ? 'إيقاف' : 'Pause') : isAr ? 'تشغيل' : 'Play'}</span>
          </button>

          <button
            type="button"
            data-testid="cvp-stop"
            disabled={!capabilities.stop}
            onClick={onStop}
            title={!capabilities.stop ? lim.stop : isAr ? 'إيقاف كامل' : 'Stop'}
            aria-label={isAr ? 'إيقاف كامل' : 'Stop'}
            className="studio-btn-secondary p-2 min-w-[36px] min-h-[36px] rounded-lg flex items-center justify-center disabled:opacity-40 disabled:cursor-not-allowed touch-manipulation"
          >
            <Square className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            data-testid="cvp-replay"
            disabled={!capabilities.replay}
            onClick={onReplay}
            title={!capabilities.replay ? lim.replay : isAr ? 'إعادة التشغيل' : 'Replay'}
            aria-label={isAr ? 'إعادة التشغيل' : 'Replay'}
            className="studio-btn-secondary p-2 min-w-[36px] min-h-[36px] rounded-lg flex items-center justify-center disabled:opacity-40 disabled:cursor-not-allowed touch-manipulation"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            data-testid="cvp-back-10"
            disabled={!capabilities.seek}
            onClick={() => onSeekDelta(-10)}
            title={!capabilities.seek ? lim.seek : isAr ? 'ترجيع 10 ثوانٍ (Shift+Left)' : 'Back 10s (Shift+Left)'}
            aria-label={isAr ? 'ترجيع 10 ثوانٍ' : 'Seek back 10 seconds'}
            className="studio-btn-secondary px-2 min-h-[36px] rounded-lg text-[11px] font-mono-tabular font-semibold disabled:opacity-40 disabled:cursor-not-allowed touch-manipulation"
          >
            -10s
          </button>

          <button
            type="button"
            data-testid="cvp-fwd-10"
            disabled={!capabilities.seek}
            onClick={() => onSeekDelta(10)}
            title={!capabilities.seek ? lim.seek : isAr ? 'تقديم 10 ثوانٍ (Shift+Right)' : 'Forward 10s (Shift+Right)'}
            aria-label={isAr ? 'تقديم 10 ثوانٍ' : 'Seek forward 10 seconds'}
            className="studio-btn-secondary px-2 min-h-[36px] rounded-lg text-[11px] font-mono-tabular font-semibold disabled:opacity-40 disabled:cursor-not-allowed touch-manipulation"
          >
            +10s
          </button>

          {onNextItem && (
            <button
              type="button"
              onClick={onNextItem}
              aria-label={isAr ? 'الفيديو التالي' : 'Next video'}
              className="studio-btn-secondary p-2 min-w-[36px] min-h-[36px] rounded-lg flex items-center justify-center touch-manipulation"
            >
              <SkipForward className="w-4 h-4" />
            </button>
          )}

          <span
            data-testid="cvp-time-display"
            dir="ltr"
            className="text-xs font-mono-tabular text-[var(--text-secondary)] ms-1"
          >
            {formatDurationClock(displayTime)} / {formatDurationClock(safeDuration)}
          </span>
        </div>

        {/* Right: Volume, Speed, Loop, View Modes */}
        <div className="flex flex-wrap items-center gap-1.5">
          {/* Mute / Volume */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              data-testid="cvp-mute"
              disabled={!capabilities.mute}
              onClick={onToggleMute}
              title={!capabilities.mute ? lim.mute : muted ? 'Unmute (M)' : 'Mute (M)'}
              aria-label={muted ? (isAr ? 'إلغاء الكتم' : 'Unmute') : isAr ? 'كتم الصوت' : 'Mute'}
              className="studio-btn-secondary p-2 min-w-[36px] min-h-[36px] rounded-lg flex items-center justify-center disabled:opacity-40 disabled:cursor-not-allowed touch-manipulation"
            >
              {muted || volume === 0 ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
            <input
              type="range"
              data-testid="cvp-volume"
              min={0}
              max={1}
              step={0.05}
              disabled={!capabilities.volume}
              value={muted ? 0 : volume}
              onChange={(e) => onVolumeChange(Number(e.target.value))}
              title={!capabilities.volume ? lim.volume : isAr ? 'مستوى الصوت (Up/Down)' : 'Volume (Up/Down)'}
              aria-label={isAr ? 'مستوى الصوت' : 'Volume'}
              className="w-20 h-6 accent-[var(--accent-primary)] cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed touch-none"
            />
          </div>

          {/* Playback Speed (0.25x - 2x) */}
          <div className="relative">
            <button
              type="button"
              data-testid="cvp-speed-btn"
              disabled={!capabilities.playbackRate}
              onClick={() => setShowSpeedMenu((s) => !s)}
              title={!capabilities.playbackRate ? lim.playbackRate : isAr ? 'سرعة التشغيل' : 'Playback speed'}
              aria-label={isAr ? 'سرعة التشغيل' : 'Playback speed'}
              className="studio-btn-secondary px-2.5 min-h-[36px] rounded-lg text-xs font-mono-tabular font-semibold disabled:opacity-40 disabled:cursor-not-allowed touch-manipulation"
            >
              {playbackRate}x
            </button>
            {showSpeedMenu && capabilities.playbackRate && (
              <div
                data-testid="cvp-speed-menu"
                className="absolute bottom-full end-0 mb-1.5 z-40 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-xl p-1 min-w-[84px]"
              >
                {speedOptions.map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => {
                      onPlaybackRateChange(r);
                      setShowSpeedMenu(false);
                    }}
                    className={`w-full text-center px-2.5 py-1.5 rounded-lg text-xs font-mono-tabular transition-colors ${
                      Math.abs(playbackRate - r) < 0.01
                        ? 'bg-[var(--accent-tint)] text-[var(--accent-ink)] font-bold'
                        : 'text-[var(--text-primary)] hover:bg-[var(--bg-surface-subtle)]'
                    }`}
                  >
                    {r}x
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Loop */}
          {onToggleLoop && (
            <button
              type="button"
              data-testid="cvp-loop"
              disabled={!capabilities.loop}
              onClick={onToggleLoop}
              title={!capabilities.loop ? lim.loop : isAr ? 'تكرار' : 'Loop'}
              aria-label={isAr ? 'تكرار الفيديو' : 'Toggle loop'}
              className={`p-2 min-w-[36px] min-h-[36px] rounded-lg border flex items-center justify-center transition-colors disabled:opacity-40 disabled:cursor-not-allowed touch-manipulation ${
                loop
                  ? 'bg-[var(--accent-tint)] border-[var(--accent-primary)] text-[var(--accent-ink)]'
                  : 'bg-[var(--bg-surface)] border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Repeat className="w-3.5 h-3.5" />
            </button>
          )}

          {/* Picture in Picture */}
          {onTogglePip && (
            <button
              type="button"
              data-testid="cvp-pip"
              disabled={!capabilities.pip}
              onClick={onTogglePip}
              title={!capabilities.pip ? lim.pip : isAr ? 'صورة داخل صورة' : 'Picture-in-Picture'}
              aria-label={isAr ? 'صورة داخل صورة' : 'Picture-in-Picture'}
              className="studio-btn-secondary p-2 min-w-[36px] min-h-[36px] rounded-lg flex items-center justify-center disabled:opacity-40 disabled:cursor-not-allowed touch-manipulation"
            >
              <PictureInPicture2 className="w-4 h-4" />
            </button>
          )}

          {/* Theater Mode */}
          {onToggleTheater && (
            <button
              type="button"
              data-testid="cvp-theater"
              onClick={onToggleTheater}
              title={isAr ? 'وضع المسرح (T)' : 'Theater mode (T)'}
              aria-label={isAr ? 'وضع المسرح' : 'Theater mode'}
              className={`p-2 min-w-[36px] min-h-[36px] rounded-lg border flex items-center justify-center transition-colors touch-manipulation ${
                isTheater
                  ? 'bg-[var(--accent-tint)] border-[var(--accent-primary)] text-[var(--accent-ink)]'
                  : 'bg-[var(--bg-surface)] border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <RectangleHorizontal className="w-4 h-4" />
            </button>
          )}

          {/* Fullscreen */}
          {onToggleFullscreen && (
            <button
              type="button"
              data-testid="cvp-fullscreen"
              onClick={onToggleFullscreen}
              title={isAr ? 'ملء الشاشة (F)' : 'Fullscreen (F)'}
              aria-label={isAr ? 'ملء الشاشة' : 'Fullscreen'}
              className="studio-btn-secondary p-2 min-w-[36px] min-h-[36px] rounded-lg flex items-center justify-center touch-manipulation"
            >
              {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>
          )}

          {extraRight}
        </div>
      </div>

      {/* Honest Provider Limitation Hint (only shown when a feature is restricted by provider) */}
      {(hasAnyLimitation || errorText) && (
        <div
          data-testid="cvp-capability-note"
          className={`flex items-center gap-1.5 text-[11px] px-2 py-1 rounded-lg border ${
            errorText
              ? 'border-amber-400/35 bg-amber-500/10 text-amber-200'
              : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-muted)]'
          }`}
        >
          <Info className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">{errorText || firstLimitation}</span>
        </div>
      )}
    </div>
  );
};
