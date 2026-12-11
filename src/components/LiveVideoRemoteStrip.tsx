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
      className="bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg p-3 space-y-2"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onControl({ playing: !videoControl.playing })}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#D6B56D] text-slate-950 rounded-md hover:bg-amber-400 whitespace-nowrap"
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

          <span className="text-xs font-mono-tabular text-slate-300">
            {formatDurationClock(current)} / {formatDurationClock(videoControl.durationSec || 0)}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onControl({ muted: !videoControl.muted })}
            aria-label={videoControl.muted ? 'Unmute projector video' : 'Mute projector video'}
            className="p-1.5 bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-md text-slate-200 hover:border-white/25"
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
            className="w-20 accent-[#D6B56D]"
          />

          <button
            type="button"
            onClick={() => onControl({ loop: !videoControl.loop })}
            aria-label="Toggle loop"
            className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded-md border ${
              videoControl.loop
                ? 'bg-[#D6B56D]/15 border-[#D6B56D] text-[#D6B56D]'
                : 'bg-[#141F3D] border-[rgba(214,181,109,0.18)] text-slate-400'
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
        className="w-full accent-[#D6B56D] cursor-pointer"
      />
    </div>
  );
};
