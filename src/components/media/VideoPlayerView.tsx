import React, { useEffect, useRef, useState } from 'react';
import {
  Captions,
  Download,
  Film,
  ListPlus,
  Maximize2,
  Pause,
  PictureInPicture2,
  Play,
  Plus,
  SkipBack,
  SkipForward,
  Star,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  MonitorPlay,
} from 'lucide-react';
import { formatBytes, formatDurationClock } from '../../shared/mediaUtils';
import type { MediaItem, MediaPlaylist, UILanguage } from '../../shared/types';

interface VideoPlayerViewProps {
  items: MediaItem[];
  playlists: MediaPlaylist[];
  lang: UILanguage;
  selectedIds: Set<number>;
  onToggleSelect: (id: number) => void;
  onToggleFavorite: (item: MediaItem) => void;
  onProjectVideo?: (item: MediaItem) => void;
  onOpenChurchMode: (item: MediaItem) => void;
  onRefreshMedia: () => void;
  onMarkOpened: (item: MediaItem) => void;
}

export const VideoPlayerView: React.FC<VideoPlayerViewProps> = ({
  items,
  playlists,
  lang,
  selectedIds,
  onToggleSelect,
  onToggleFavorite,
  onProjectVideo,
  onOpenChurchMode,
  onRefreshMedia,
  onMarkOpened,
}) => {
  const videoPlaylists = playlists.filter((p) => p.media_type === 'video' || p.media_type === 'mixed');
  const [activeVideo, setActiveVideo] = useState<MediaItem | null>(items[0] || null);
  const [activePlaylistId, setActivePlaylistId] = useState<number | null>(null);
  const [newPlaylistName, setNewPlaylistName] = useState('');

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const playerContainerRef = useRef<HTMLDivElement | null>(null);
  const subtitleInputRef = useRef<HTMLInputElement | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [subtitlesEnabled, setSubtitlesEnabled] = useState(true);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    if (items.length > 0 && (!activeVideo || !items.some((x) => x.id === activeVideo.id))) {
      setActiveVideo(items[0]);
    } else if (activeVideo) {
      const updated = items.find((x) => x.id === activeVideo.id);
      if (updated) setActiveVideo(updated);
    }
  }, [items]);

  const activePlaylist = videoPlaylists.find((p) => p.id === activePlaylistId) || null;
  const queueIds = activePlaylist
    ? activePlaylist.items.filter((pi) => pi.media_id).map((pi) => pi.media_id!)
    : items.map((i) => i.id);

  const playByIndexDelta = (delta: 1 | -1) => {
    if (!activeVideo || queueIds.length === 0) return;
    const idx = queueIds.indexOf(activeVideo.id);
    const nextIdx = (idx + delta + queueIds.length) % queueIds.length;
    const target = items.find((x) => x.id === queueIds[nextIdx]);
    if (target) {
      selectVideo(target, true);
    }
  };

  const persistProgress = async (mediaId: number, sec: number, durSec: number) => {
    if (!Number.isFinite(sec) || sec <= 0) return;
    try {
      await fetch(`/api/media/${mediaId}/progress`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          positionSec: sec,
          durationMs: durSec > 0 ? Math.round(durSec * 1000) : undefined,
        }),
      });
    } catch {
      // ignore offline transient
    }
  };

  const selectVideo = (v: MediaItem, autoplay = false) => {
    if (activeVideo && videoRef.current) {
      persistProgress(activeVideo.id, videoRef.current.currentTime, videoRef.current.duration);
    }
    setActiveVideo(v);
    setStatusMsg(null);
    onMarkOpened(v);
    if (autoplay) {
      window.setTimeout(() => {
        videoRef.current?.play().catch(() => {});
      }, 150);
    }
  };

  // Auto-generate video poster thumbnail if missing
  const capturePosterIfNeeded = async (v: MediaItem, el: HTMLVideoElement) => {
    if (v.thumbnail_url || el.videoWidth === 0 || el.videoHeight === 0) return;
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 480;
      canvas.height = Math.max(180, Math.round((480 * el.videoHeight) / el.videoWidth));
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(el, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
      await fetch(`/api/media/${v.id}/thumbnail`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dataUrl }),
      });
      onRefreshMedia();
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    const v = videoRef.current;
    if (!v || !activeVideo) return;
    const timer = window.setInterval(() => {
      if (!v.paused && v.currentTime > 0) {
        persistProgress(activeVideo.id, v.currentTime, v.duration);
      }
    }, 4000);
    return () => clearInterval(timer);
  }, [activeVideo?.id]);

  // Keyboard shortcuts scoped cleanly when not typing in inputs
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!activeVideo) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
        return;
      }
      const v = videoRef.current;
      if (!v) return;

      const key = e.key.toLowerCase();
      if (e.key === ' ' || key === 'k') {
        e.preventDefault();
        if (v.paused) v.play().catch(() => {});
        else v.pause();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        v.currentTime = Math.min(v.duration || 0, v.currentTime + 5);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        v.currentTime = Math.max(0, v.currentTime - 5);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        const nextVol = Math.min(1, +(v.volume + 0.1).toFixed(2));
        v.volume = nextVol;
        setVolume(nextVol);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        const nextVol = Math.max(0, +(v.volume - 0.1).toFixed(2));
        v.volume = nextVol;
        setVolume(nextVol);
      } else if (key === 'm') {
        v.muted = !v.muted;
        setMuted(v.muted);
      } else if (key === 'f') {
        toggleFullscreen();
      } else if (key === 'p') {
        togglePip();
      } else if (key === 'n') {
        playByIndexDelta(1);
      } else if (key === 'b') {
        playByIndexDelta(-1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeVideo?.id, queueIds.join(',')]);

  const toggleFullscreen = () => {
    const el = playerContainerRef.current;
    if (!el) return;
    if (!document.fullscreenElement) {
      el.requestFullscreen().catch(() => {});
    } else {
      document.exitFullscreen().catch(() => {});
    }
  };

  const togglePip = async () => {
    const v = videoRef.current as (HTMLVideoElement & { requestPictureInPicture?: () => Promise<void> }) | null;
    if (!v || !document.pictureInPictureEnabled || !v.requestPictureInPicture) {
      setStatusMsg(lang === 'ar' ? 'خاصية صورة داخل صورة غير مدعومة في هذا المتصفح.' : 'Picture-in-Picture is not supported in this browser.');
      return;
    }
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else {
        await v.requestPictureInPicture();
      }
    } catch {
      // ignore
    }
  };

  const handleAttachSubtitle = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !activeVideo) return;
    const fd = new FormData();
    fd.append('subtitle', file);
    const res = await fetch(`/api/media/${activeVideo.id}/subtitle`, { method: 'POST', body: fd });
    if (res.ok) {
      setSubtitlesEnabled(true);
      setStatusMsg(lang === 'ar' ? `تم إرفاق ملف الترجمة "${file.name}".` : `Attached subtitle "${file.name}".`);
      onRefreshMedia();
    } else {
      const data = await res.json();
      setStatusMsg(data.error || 'Subtitle upload failed');
    }
  };

  const handleCreatePlaylist = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPlaylistName.trim()) return;
    const res = await fetch('/api/media/playlists', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: newPlaylistName.trim(), mediaType: 'video' }),
    });
    if (res.ok) {
      const created = (await res.json()) as MediaPlaylist;
      setNewPlaylistName('');
      setActivePlaylistId(created.id);
      onRefreshMedia();
    }
  };

  const handleAddToPlaylist = async (playlistId: number, mediaId: number) => {
    await fetch(`/api/media/playlists/${playlistId}/items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mediaId }),
    });
    onRefreshMedia();
  };

  const handleDeletePlaylist = async (playlistId: number) => {
    await fetch(`/api/media/playlists/${playlistId}`, { method: 'DELETE' });
    if (activePlaylistId === playlistId) setActivePlaylistId(null);
    onRefreshMedia();
  };

  if (items.length === 0) {
    return (
      <div className="studio-surface rounded-xl p-10 text-center space-y-2">
        <p className="text-sm font-medium text-[var(--text-primary)]">
          {lang === 'ar' ? 'لا توجد فيديوهات في هذه القائمة.' : 'No videos uploaded or matching your filters.'}
        </p>
        <p className="text-xs text-[var(--text-muted)]">
          {lang === 'ar'
            ? 'ارفع ملفات MP4 أو WEBM أو MOV لتشغيلها مع الترجمة وحفظ نقطة التوقف وقوائم التشغيل.'
            : 'Upload MP4, WEBM, or MOV videos for full playback, subtitles, speed control, and playlists.'}
        </p>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      {/* Main Video Player Stage (8 cols) */}
      <section className="lg:col-span-8 studio-surface rounded-xl p-4 space-y-3">
        {activeVideo && (
          <>
            <div
              ref={playerContainerRef}
              className="relative bg-black rounded-xl overflow-hidden border border-[var(--border-hairline)] aspect-video flex items-center justify-center"
            >
              <video
                key={activeVideo.id}
                ref={videoRef}
                src={activeVideo.playable_url}
                poster={activeVideo.thumbnail_url || undefined}
                playsInline
                preload="metadata"
                onLoadedMetadata={(e) => {
                  const el = e.currentTarget;
                  setDuration(el.duration || 0);
                  el.playbackRate = playbackRate;
                  el.volume = volume;
                  el.muted = muted;
                  if (activeVideo.last_position_sec > 2 && activeVideo.last_position_sec < (el.duration || Infinity) - 2) {
                    el.currentTime = activeVideo.last_position_sec;
                  }
                }}
                onLoadedData={(e) => {
                  capturePosterIfNeeded(activeVideo, e.currentTarget);
                }}
                onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
                onPlay={() => setIsPlaying(true)}
                onPause={(e) => {
                  setIsPlaying(false);
                  persistProgress(activeVideo.id, e.currentTarget.currentTime, e.currentTarget.duration);
                }}
                onEnded={() => {
                  setIsPlaying(false);
                  persistProgress(activeVideo.id, 0, duration);
                  if (queueIds.length > 1) playByIndexDelta(1);
                }}
                className="w-full h-full object-contain"
              >
                {activeVideo.subtitle_url && subtitlesEnabled && (
                  <track
                    kind="subtitles"
                    src={activeVideo.subtitle_url}
                    srcLang="ar"
                    label="Subtitles"
                    default
                  />
                )}
              </video>
            </div>

            {/* Seek Timeline */}
            <div className="space-y-1.5">
              <input
                type="range"
                min={0}
                max={Math.max(1, duration)}
                step={0.1}
                value={Math.min(currentTime, Math.max(1, duration))}
                onChange={(e) => {
                  const t = Number(e.target.value);
                  if (videoRef.current) videoRef.current.currentTime = t;
                  setCurrentTime(t);
                }}
                aria-label="Video timeline"
                className="w-full accent-[var(--accent-primary)] cursor-pointer"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => playByIndexDelta(-1)}
                    aria-label="Previous video"
                    className="studio-btn-secondary p-2 rounded-lg"
                  >
                    <SkipBack className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const v = videoRef.current;
                      if (!v) return;
                      if (v.paused) v.play().catch(() => {});
                      else v.pause();
                    }}
                    aria-label={isPlaying ? 'Pause' : 'Play'}
                    className="studio-btn-primary inline-flex items-center gap-1.5 px-3.5 py-2 font-semibold text-xs rounded-lg"
                  >
                    {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                    <span>{isPlaying ? (lang === 'ar' ? 'إيقاف' : 'Pause') : lang === 'ar' ? 'تشغيل' : 'Play'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => playByIndexDelta(1)}
                    aria-label="Next video"
                    className="studio-btn-secondary p-2 rounded-lg"
                  >
                    <SkipForward className="w-4 h-4" />
                  </button>
                  <span className="text-xs font-mono-tabular text-[var(--text-secondary)] ms-2">
                    {formatDurationClock(currentTime)} / {formatDurationClock(duration || activeVideo.duration_ms / 1000)}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {/* Volume */}
                  <button
                    type="button"
                    onClick={() => {
                      if (!videoRef.current) return;
                      videoRef.current.muted = !muted;
                      setMuted(!muted);
                    }}
                    aria-label={muted ? 'Unmute' : 'Mute'}
                    className="studio-btn-secondary p-2 rounded-lg text-[var(--text-secondary)]"
                  >
                    {muted || volume === 0 ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                  </button>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={muted ? 0 : volume}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      if (videoRef.current) {
                        videoRef.current.volume = val;
                        videoRef.current.muted = val === 0;
                      }
                      setVolume(val);
                      setMuted(val === 0);
                    }}
                    aria-label="Volume"
                    className="w-20 accent-[var(--accent-primary)]"
                  />

                  {/* Playback Speed */}
                  <select
                    value={playbackRate}
                    onChange={(e) => {
                      const rate = Number(e.target.value);
                      setPlaybackRate(rate);
                      if (videoRef.current) videoRef.current.playbackRate = rate;
                    }}
                    aria-label="Playback speed"
                    className="bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-lg px-2 py-1.5 text-xs text-[var(--text-primary)] font-mono-tabular"
                  >
                    {[0.5, 0.75, 1, 1.25, 1.5, 2].map((r) => (
                      <option key={r} value={r}>
                        {r}x
                      </option>
                    ))}
                  </select>

                  {/* Subtitles Attach / Toggle */}
                  <input
                    ref={subtitleInputRef}
                    type="file"
                    accept=".vtt,.srt"
                    onChange={handleAttachSubtitle}
                    className="hidden"
                  />
                  {activeVideo.subtitle_url && (
                    <button
                      type="button"
                      onClick={() => setSubtitlesEnabled((s) => !s)}
                      aria-label="Toggle subtitles"
                      className={`p-2 rounded-lg border transition-colors ${
                        subtitlesEnabled
                          ? 'bg-[var(--accent-tint)] border-[var(--accent-primary)] text-[var(--accent-primary)]'
                          : 'bg-[var(--bg-surface-subtle)] border-[var(--border-hairline)] text-[var(--text-muted)]'
                      }`}
                    >
                      <Captions className="w-4 h-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => subtitleInputRef.current?.click()}
                    className="studio-btn-secondary inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-lg whitespace-nowrap"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>{lang === 'ar' ? 'ترجمة SRT/VTT' : 'Subtitles'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={togglePip}
                    aria-label="Picture in Picture"
                    className="studio-btn-secondary p-2 rounded-lg"
                  >
                    <PictureInPicture2 className="w-4 h-4" />
                  </button>

                  {onProjectVideo && (
                    <button
                      type="button"
                      onClick={() => onProjectVideo(activeVideo)}
                      className="studio-btn-primary inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg whitespace-nowrap"
                    >
                      <MonitorPlay className="w-3.5 h-3.5" />
                      <span>{lang === 'ar' ? 'عرض على البروجكتور' : 'Project Video'}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => onOpenChurchMode(activeVideo)}
                    className="studio-btn-secondary inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg text-[var(--accent-primary)] whitespace-nowrap"
                  >
                    <Maximize2 className="w-3.5 h-3.5" />
                    <span>{lang === 'ar' ? 'عرض الكنيسة' : 'Church Mode'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={toggleFullscreen}
                    aria-label="Fullscreen video"
                    className="studio-btn-secondary p-2 rounded-lg"
                  >
                    <Maximize2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>

            {statusMsg && <div className="text-xs text-[var(--semantic-warning)] font-medium">{statusMsg}</div>}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-[var(--border-hairline)]">
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-[var(--text-primary)] truncate">{activeVideo.title}</h3>
                <p className="text-xs text-[var(--text-secondary)] tabular-nums mt-0.5">
                  {activeVideo.file_ext.replace('.', '').toUpperCase()} · {formatBytes(activeVideo.file_size)}
                  {activeVideo.width > 0 ? ` · ${activeVideo.width}×${activeVideo.height}` : ''}
                  {activeVideo.last_position_sec > 2
                    ? ` · ${lang === 'ar' ? 'استئناف من' : 'Resume'} ${formatDurationClock(activeVideo.last_position_sec)}`
                    : ''}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {activePlaylist && (
                  <button
                    type="button"
                    onClick={() => handleAddToPlaylist(activePlaylist.id, activeVideo.id)}
                    className="studio-btn-secondary inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-lg"
                  >
                    <ListPlus className="w-3.5 h-3.5" />
                    <span>{lang === 'ar' ? 'إضافة للقائمة' : 'Add to Playlist'}</span>
                  </button>
                )}
                <a
                  href={activeVideo.download_url}
                  className="studio-btn-secondary inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-lg"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{lang === 'ar' ? 'تنزيل' : 'Download'}</span>
                </a>
              </div>
            </div>
          </>
        )}
      </section>

      {/* Right Rail: Video Library & Playlists (4 cols) */}
      <aside className="lg:col-span-4 space-y-4">
        {/* Playlists Card */}
        <div className="studio-surface rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-[var(--text-primary)]">
              {lang === 'ar' ? 'قوائم تشغيل الفيديو' : 'Video Playlists'}
            </h3>
            {activePlaylistId && (
              <button
                type="button"
                onClick={() => setActivePlaylistId(null)}
                className="text-[11px] text-[var(--accent-primary)] hover:underline font-medium"
              >
                {lang === 'ar' ? 'عرض كل الفيديوهات' : 'All Videos'}
              </button>
            )}
          </div>

          <form onSubmit={handleCreatePlaylist} className="flex gap-2">
            <input
              type="text"
              value={newPlaylistName}
              onChange={(e) => setNewPlaylistName(e.target.value)}
              placeholder={lang === 'ar' ? 'اسم قائمة تشغيل جديدة...' : 'New playlist name...'}
              className="flex-1 bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-lg px-3 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
            />
            <button
              type="submit"
              aria-label="Create video playlist"
              className="studio-btn-primary px-3 py-1.5 rounded-lg text-xs font-semibold"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </form>

          {videoPlaylists.length > 0 && (
            <div className="space-y-1.5 max-h-36 overflow-y-auto">
              {videoPlaylists.map((pl) => (
                <div
                  key={pl.id}
                  className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg border text-xs transition-colors ${
                    activePlaylistId === pl.id
                      ? 'bg-[var(--accent-tint)] border-[var(--accent-primary)]'
                      : 'bg-[var(--bg-surface-subtle)] border-[var(--border-hairline)]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setActivePlaylistId(pl.id)}
                    className="flex-1 text-start truncate text-[var(--text-primary)] font-medium"
                  >
                    {pl.name} ({pl.items.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeletePlaylist(pl.id)}
                    aria-label={`Delete playlist ${pl.name}`}
                    className="text-[var(--text-muted)] hover:text-[var(--semantic-danger)]"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Video Queue */}
        <div className="studio-surface rounded-xl p-4 space-y-2.5 max-h-[460px] overflow-y-auto">
          <div className="text-xs font-semibold text-[var(--text-secondary)]">
            {activePlaylist
              ? `${activePlaylist.name} (${activePlaylist.items.length})`
              : `${lang === 'ar' ? 'مكتبة الفيديو' : 'Video Library'} (${items.length})`}
          </div>
          {items.map((vid) => {
            const active = activeVideo?.id === vid.id;
            const checked = selectedIds.has(vid.id);
            return (
              <div
                key={vid.id}
                className={`p-2.5 rounded-lg border flex items-center gap-2.5 transition-colors ${
                  active
                    ? 'bg-[var(--accent-tint)] border-[var(--accent-primary)]'
                    : 'bg-[var(--bg-surface-subtle)] border-[var(--border-hairline)] hover:border-[var(--border-strong)]'
                }`}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => onToggleSelect(vid.id)}
                  aria-label={`Select ${vid.title}`}
                  className="w-3.5 h-3.5 accent-[var(--accent-primary)] shrink-0"
                />
                <button
                  type="button"
                  onClick={() => selectVideo(vid, true)}
                  className="flex items-center gap-2.5 flex-1 text-start min-w-0"
                >
                  <div className="w-16 h-10 rounded bg-black overflow-hidden shrink-0 flex items-center justify-center border border-[var(--border-hairline)]">
                    {vid.thumbnail_url ? (
                      <img src={vid.thumbnail_url} alt="" className="w-full h-full object-cover" />
                    ) : (
                      <Film className="w-4 h-4 text-slate-400" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-medium text-[var(--text-primary)] truncate">{vid.title}</div>
                    <div className="text-[11px] text-[var(--text-secondary)] tabular-nums truncate">
                      {vid.file_ext.replace('.', '').toUpperCase()} · {formatBytes(vid.file_size)}
                    </div>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => onToggleFavorite(vid)}
                  aria-label={`Favorite ${vid.title}`}
                  className={`p-1 shrink-0 ${vid.is_favorite ? 'text-[var(--semantic-warning)]' : 'text-[var(--text-muted)]'}`}
                >
                  <Star className="w-3.5 h-3.5" fill={vid.is_favorite ? 'currentColor' : 'none'} />
                </button>
              </div>
            );
          })}
        </div>
      </aside>
    </div>
  );
};
