import React from 'react';
import { Pause, Play, Repeat, RotateCcw, Square, Volume2, VolumeX } from 'lucide-react';
import { formatDurationClock } from '../shared/mediaUtils';
import { PLAYBACK_SPEED_OPTIONS } from '../shared/playbackEngine';
import type { UILanguage, VideoPlaybackState } from '../shared/types';

interface LiveVideoRemoteStripProps {
  lang: UILanguage;
  videoControl: VideoPlaybackState;
  isAudio?: boolean;
  onControl: (cmd: {
    action?: string;
    playing?: boolean;
    stop?: boolean;
    replay?: boolean;
    seekToSec?: number;
    seekDeltaSec?: number;
    volume?: number;
    muted?: boolean;
    loop?: boolean;
    playbackRate?: number;
  }) => void;
}

export const LiveVideoRemoteStrip: React.FC<LiveVideoRemoteStripProps> = ({
  lang,
  videoControl,
  isAudio = false,
  onControl,
}) => {
  const isAr = lang === 'ar';
  const duration = Math.max(1, videoControl.durationSec || 0);
  const current = Math.min(videoControl.currentTimeSec || 0, duration);
  const speed = videoControl.playbackRate ?? 1;

  return (
    <div
      data-testid="live-video-remote"
      className="studio-well rounded-xl p-3 space-y-2.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-testid="remote-video-play-pause"
            onClick={() => onControl({ playing: !videoControl.playing })}
            className="studio-btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg whitespace-nowrap cursor-pointer touch-manipulation"
          >
            {videoControl.playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            <span>
              {videoControl.playing
                ? isAr
                  ? isAudio
                    ? 'إيقاف الصوت'
                    : 'إيقاف مؤقت'
                  : isAudio
                  ? 'Pause Audio'
                  : 'Pause'
                : isAr
                ? isAudio
                  ? 'تشغيل الصوت'
                  : 'تشغيل'
                : isAudio
                ? 'Play Audio'
                : 'Play'}
            </span>
          </button>

          <button
            type="button"
            data-testid="remote-video-stop"
            onClick={() => onControl({ stop: true })}
            aria-label={isAr ? 'إيقاف كامل' : 'Stop'}
            title={isAr ? 'إيقاف كامل' : 'Stop'}
            className="p-1.5 bg-[var(--bg-surface)] border border-[var(--border-hairline)] hover:border-[var(--border-strong)] rounded-lg text-[var(--text-primary)] cursor-pointer touch-manipulation"
          >
            <Square className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            data-testid="remote-video-replay"
            onClick={() => onControl({ replay: true })}
            aria-label={isAr ? 'إعادة التشغيل' : 'Replay'}
            title={isAr ? 'إعادة التشغيل' : 'Replay'}
            className="p-1.5 bg-[var(--bg-surface)] border border-[var(--border-hairline)] hover:border-[var(--border-strong)] rounded-lg text-[var(--text-primary)] cursor-pointer touch-manipulation"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            data-testid="remote-video-back-10"
            onClick={() => onControl({ seekDeltaSec: -10 })}
            className="px-2 py-1 text-[11px] font-mono-tabular font-semibold bg-[var(--bg-surface)] border border-[var(--border-hairline)] hover:border-[var(--border-strong)] rounded-lg text-[var(--text-primary)] cursor-pointer touch-manipulation"
          >
            -10s
          </button>
          <button
            type="button"
            data-testid="remote-video-fwd-10"
            onClick={() => onControl({ seekDeltaSec: 10 })}
            className="px-2 py-1 text-[11px] font-mono-tabular font-semibold bg-[var(--bg-surface)] border border-[var(--border-hairline)] hover:border-[var(--border-strong)] rounded-lg text-[var(--text-primary)] cursor-pointer touch-manipulation"
          >
            +10s
          </button>

          <span className="text-xs font-mono-tabular text-[var(--text-secondary)] ms-1" dir="ltr">
            {formatDurationClock(current)} / {formatDurationClock(videoControl.durationSec || 0)}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="remote-video-mute"
            onClick={() => onControl({ muted: !videoControl.muted })}
            aria-label={videoControl.muted ? 'Unmute projector video' : 'Mute projector video'}
            className="p-1.5 bg-[var(--bg-surface)] border border-[var(--border-hairline)] hover:border-[var(--border-strong)] rounded-lg text-[var(--text-primary)] transition-colors cursor-pointer touch-manipulation"
          >
            {videoControl.muted || videoControl.volume === 0 ? (
              <VolumeX className="w-3.5 h-3.5" />
            ) : (
              <Volume2 className="w-3.5 h-3.5" />
            )}
          </button>

          <input
            type="range"
            data-testid="remote-video-volume"
            min={0}
            max={1}
            step={0.05}
            value={videoControl.muted ? 0 : videoControl.volume}
            onChange={(e) => {
              const v = Number(e.target.value);
              onControl({ volume: v, muted: v === 0 });
            }}
            aria-label="Projector video volume"
            className="w-20 accent-[var(--accent-primary)] cursor-pointer touch-none"
          />

          <select
            data-testid="remote-video-speed"
            value={speed}
            onChange={(e) => onControl({ playbackRate: Number(e.target.value) })}
            aria-label={isAr ? 'سرعة التشغيل' : 'Playback speed'}
            className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg px-1.5 py-1 text-[11px] font-mono-tabular text-[var(--text-primary)] cursor-pointer"
          >
            {PLAYBACK_SPEED_OPTIONS.map((r) => (
              <option key={r} value={r}>
                {r}x
              </option>
            ))}
          </select>

          <button
            type="button"
            data-testid="remote-video-loop"
            onClick={() => onControl({ loop: !videoControl.loop })}
            aria-label="Toggle loop"
            className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-lg border transition-colors cursor-pointer touch-manipulation ${
              videoControl.loop
                ? 'bg-[var(--accent-tint)] border-[var(--accent-primary)] text-[var(--accent-ink)] font-semibold'
                : 'bg-[var(--bg-surface)] border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Repeat className="w-3 h-3" />
            <span>{isAr ? 'تكرار' : 'Loop'}</span>
          </button>
        </div>
      </div>

      <input
        type="range"
        data-testid="remote-video-timeline"
        min={0}
        max={duration}
        step={0.2}
        value={current}
        onChange={(e) => onControl({ seekToSec: Number(e.target.value) })}
        aria-label="Projector video timeline"
        className="w-full accent-[var(--accent-primary)] cursor-pointer touch-none"
      />
    </div>
  );
};
