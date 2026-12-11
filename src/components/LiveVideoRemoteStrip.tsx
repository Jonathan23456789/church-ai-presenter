import React from 'react';
import { Pause, Play, Repeat, Volume2, VolumeX } from 'lucide-react';
import { formatDurationClock } from '../shared/mediaUtils';
import type { UILanguage, VideoPlaybackState } from '../shared/types';

interface LiveVideoRemoteStripProps {
  lang: UILanguage;
  videoControl: VideoPlaybackState;
  isAudio?: boolean;
  onControl: (cmd: {
    playing?: boolean;
    seekToSec?: number;
    volume?: number;
    muted?: boolean;
    loop?: boolean;
  }) => void;
}

export const LiveVideoRemoteStrip: React.FC<LiveVideoRemoteStripProps> = ({
  lang,
  videoControl,
  isAudio = false,
  onControl,
}) => {
  const duration = Math.max(1, videoControl.durationSec || 0);
  const current = Math.min(videoControl.currentTimeSec || 0, duration);

  return (
    <div
      data-testid="live-video-remote"
      className="studio-well rounded-xl p-3 space-y-2.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => onControl({ playing: !videoControl.playing })}
            className="studio-btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg whitespace-nowrap cursor-pointer"
          >
            {videoControl.playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            <span>
              {videoControl.playing
                ? lang === 'ar'
                  ? isAudio
                    ? 'إيقاف الصوت'
                    : 'إيقاف الفيديو'
                  : isAudio
                  ? 'Pause Audio'
                  : 'Pause Video'
                : lang === 'ar'
                ? isAudio
                  ? 'تشغيل الصوت'
                  : 'تشغيل الفيديو'
                : isAudio
                ? 'Play Audio'
                : 'Play Video'}
            </span>
          </button>

          <span className="text-xs font-mono-tabular text-[var(--text-secondary)]">
            {formatDurationClock(current)} / {formatDurationClock(videoControl.durationSec || 0)}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onControl({ muted: !videoControl.muted })}
            aria-label={videoControl.muted ? 'Unmute projector video' : 'Mute projector video'}
            className="p-1.5 bg-[var(--bg-surface)] border border-[var(--border-hairline)] hover:border-[var(--border-strong)] rounded-lg text-[var(--text-primary)] transition-colors cursor-pointer"
          >
            {videoControl.muted || videoControl.volume === 0 ? (
              <VolumeX className="w-3.5 h-3.5" />
            ) : (
              <Volume2 className="w-3.5 h-3.5" />
            )}
          </button>

          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={videoControl.muted ? 0 : videoControl.volume}
            onChange={(e) => {
              const v = Number(e.target.value);
              onControl({ volume: v, muted: v === 0 });
            }}
            aria-label="Projector video volume"
            className="w-20 accent-[var(--accent-primary)] cursor-pointer"
          />

          <button
            type="button"
            onClick={() => onControl({ loop: !videoControl.loop })}
            aria-label="Toggle loop"
            className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-lg border transition-colors cursor-pointer ${
              videoControl.loop
                ? 'bg-[var(--accent-tint)] border-[var(--accent-primary)] text-[var(--accent-primary)] font-semibold'
                : 'bg-[var(--bg-surface)] border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Repeat className="w-3 h-3" />
            <span>{lang === 'ar' ? 'تكرار' : 'Loop'}</span>
          </button>
        </div>
      </div>

      <input
        type="range"
        min={0}
        max={duration}
        step={0.2}
        value={current}
        onChange={(e) => onControl({ seekToSec: Number(e.target.value) })}
        aria-label="Projector video timeline"
        className="w-full accent-[var(--accent-primary)] cursor-pointer"
      />
    </div>
  );
};
