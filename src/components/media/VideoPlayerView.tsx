import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Captions,
  Download,
  ExternalLink,
  Film,
  ListPlus,
  Maximize2,
  MonitorPlay,
  Plus,
  Star,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  buildSubtitleFilename,
  formatBytes,
  formatDurationClock,
  sanitizeExternalHttpUrlForBrowser,
  validateAndNormalizeVtt,
} from '../../shared/mediaUtils';
import { getProviderCapabilities } from '../../shared/playbackEngine';
import { OfficialEmbedPlayer, type OfficialEmbedPlayerHandle } from './OfficialEmbedPlayer';
import { ChurchlyVideoControls } from './ChurchlyVideoControls';
import { useMixerMediaElement } from '../../context/AudioMixerContext';
import type { MediaItem, MediaPlaybackTelemetry, MediaPlaylist, UILanguage } from '../../shared/types';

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
  const { attachNow: attachVideoToMixer } = useMixerMediaElement('media', videoRef, activeVideo?.id ?? null);
  const embedRef = useRef<OfficialEmbedPlayerHandle | null>(null);
  const playerContainerRef = useRef<HTMLDivElement | null>(null);
  const subtitleInputRef = useRef<HTMLInputElement | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [bufferedFraction, setBufferedFraction] = useState(0);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [loop, setLoop] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [isTheater, setIsTheater] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [subtitlesEnabled, setSubtitlesEnabled] = useState(true);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [statusTone, setStatusTone] = useState<'info' | 'success' | 'error'>('info');
  const [subtitleCueCount, setSubtitleCueCount] = useState<number>(0);
  const [subtitleVttCache, setSubtitleVttCache] = useState<string>('');
  const [subtitleMetaLoading, setSubtitleMetaLoading] = useState(false);
  const [subtitleExporting, setSubtitleExporting] = useState<'srt' | 'vtt' | null>(null);
  const [subtitleLoadError, setSubtitleLoadError] = useState<string | null>(null);
  const [playerErrorText, setPlayerErrorText] = useState<string | null>(null);

  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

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

  // Reset playback state only when active video item changes
  useEffect(() => {
    setIsPlaying(false);
    setIsBuffering(false);
    setCurrentTime(0);
    setDuration(activeVideo?.duration_ms ? activeVideo.duration_ms / 1000 : 0);
    setBufferedFraction(0);
    setPlayerErrorText(null);
  }, [activeVideo?.id]);

  const handleEmbedTelemetry = useCallback(
    (t: MediaPlaybackTelemetry) => {
      if (t.lifecycle === 'PLAYING') {
        setIsPlaying(true);
        setIsBuffering(false);
        setPlayerErrorText(null);
      } else if (t.lifecycle === 'PAUSED' || t.lifecycle === 'ENDED') {
        setIsPlaying(false);
        setIsBuffering(false);
      } else if (t.lifecycle === 'BUFFERING' || t.lifecycle === 'LOADING') {
        setIsBuffering(true);
      } else if (t.lifecycle === 'READY') {
        setIsBuffering(false);
      } else if (t.lifecycle === 'ERROR' || t.lifecycle === 'BLOCKED') {
        setIsPlaying(false);
        setIsBuffering(false);
        setPlayerErrorText(lang === 'ar' ? t.error?.titleAr || null : t.error?.titleEn || null);
      }
      if (typeof t.currentTimeSec === 'number' && Number.isFinite(t.currentTimeSec)) {
        setCurrentTime(t.currentTimeSec);
      }
      if (typeof t.durationSec === 'number' && Number.isFinite(t.durationSec) && t.durationSec > 0) {
        setDuration(t.durationSec);
      }
      if (typeof t.bufferedFraction === 'number' && Number.isFinite(t.bufferedFraction)) {
        setBufferedFraction(t.bufferedFraction);
      }
      if (typeof t.playbackRate === 'number' && Number.isFinite(t.playbackRate)) {
        setPlaybackRate(t.playbackRate);
      }
    },
    [lang]
  );

  const isExternalActive = activeVideo?.storage_status === 'external_embed';
  const capabilities = useMemo(
    () =>
      getProviderCapabilities(
        activeVideo?.provider,
        activeVideo?.playback_strategy,
        { isLocalFile: !isExternalActive }
      ),
    [activeVideo?.provider, activeVideo?.playback_strategy, isExternalActive]
  );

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

  const loadSubtitleMetadata = useCallback(
    async (item: MediaItem | null) => {
      if (!item || item.storage_status === 'external_embed' || !Number.isFinite(item.id) || item.id <= 0) {
        setSubtitleCueCount(0);
        setSubtitleVttCache('');
        setSubtitleLoadError(null);
        return;
      }
      setSubtitleMetaLoading(true);
      setSubtitleLoadError(null);
      try {
        const res = await fetch(`/api/media/${item.id}/subtitles`);
        if (!res.ok) {
          setSubtitleCueCount(0);
          setSubtitleVttCache('');
          return;
        }
        const data = (await res.json()) as { vtt?: string; cues?: Array<unknown> };
        const rawVtt = typeof data.vtt === 'string' ? data.vtt : '';
        if (!rawVtt.trim()) {
          setSubtitleCueCount(0);
          setSubtitleVttCache('');
          return;
        }
        const validated = validateAndNormalizeVtt(rawVtt);
        setSubtitleCueCount(validated.cues.length);
        setSubtitleVttCache(validated.valid ? validated.vtt : '');
        if (!validated.valid) {
          setSubtitleLoadError(
            lang === 'ar' ? 'ملف الترجمة المرفق لا يحتوي على مقاطع صالحة.' : 'Attached subtitle file has no valid cues.'
          );
        }
      } catch {
        setSubtitleCueCount(0);
        setSubtitleVttCache('');
        setSubtitleLoadError(
          lang === 'ar' ? 'تعذر قراءة بيانات الترجمة حالياً.' : 'Unable to load subtitle metadata.'
        );
      } finally {
        setSubtitleMetaLoading(false);
      }
    },
    [lang]
  );

  useEffect(() => {
    void loadSubtitleMetadata(activeVideo);
  }, [activeVideo?.id, activeVideo?.subtitle_url, activeVideo?.storage_status, loadSubtitleMetadata]);

  const triggerTextFileDownload = (content: string, filename: string, mimeType: string) => {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleExportSrt = async () => {
    if (!activeVideo || !Number.isFinite(activeVideo.id) || activeVideo.id <= 0) {
      setStatusTone('error');
      setStatusMsg(lang === 'ar' ? 'معرّف الفيديو غير صالح للتصدير.' : 'Invalid media ID for subtitle export.');
      return;
    }
    setSubtitleExporting('srt');
    setStatusMsg(null);
    try {
      const res = await fetch(`/api/media/${activeVideo.id}/subtitles/export.srt`);
      if (!res.ok) {
        let errDetail = '';
        try {
          const j = (await res.json()) as { error?: string };
          errDetail = j.error || '';
        } catch {
          // non-JSON error
        }
        setStatusTone('error');
        setStatusMsg(
          res.status === 404
            ? lang === 'ar'
              ? 'لا توجد ترجمة مرفقة لهذا الفيديو لتصديرها.'
              : 'No subtitles are attached to this video to export.'
            : errDetail || (lang === 'ar' ? 'فشل تصدير ملف SRT.' : 'Failed to export SRT subtitles.')
        );
        return;
      }
      const srtText = await res.text();
      if (!srtText.trim()) {
        setStatusTone('error');
        setStatusMsg(lang === 'ar' ? 'ملف SRT المُصدّر فارغ.' : 'Exported SRT file is empty.');
        return;
      }
      const filename = buildSubtitleFilename(activeVideo.title, activeVideo.id, 'srt');
      triggerTextFileDownload(srtText, filename, 'application/x-subrip; charset=utf-8');
      setStatusTone('success');
      setStatusMsg(
        lang === 'ar'
          ? `تم تصدير ${subtitleCueCount > 0 ? `${subtitleCueCount} مقطع` : 'الترجمة'} إلى ${filename}`
          : `Exported ${subtitleCueCount > 0 ? `${subtitleCueCount} cues` : 'subtitles'} to ${filename}`
      );
    } catch {
      setStatusTone('error');
      setStatusMsg(lang === 'ar' ? 'حدث خطأ أثناء تصدير ملف SRT.' : 'Network error while exporting SRT subtitles.');
    } finally {
      setSubtitleExporting(null);
    }
  };

  const handleExportVtt = async () => {
    if (!activeVideo || !Number.isFinite(activeVideo.id) || activeVideo.id <= 0) {
      setStatusTone('error');
      setStatusMsg(lang === 'ar' ? 'معرّف الفيديو غير صالح للتصدير.' : 'Invalid media ID for subtitle export.');
      return;
    }
    setSubtitleExporting('vtt');
    setStatusMsg(null);
    try {
      let rawVtt = subtitleVttCache;
      if (!rawVtt) {
        const res = await fetch(`/api/media/${activeVideo.id}/subtitles`);
        if (!res.ok) {
          setStatusTone('error');
          setStatusMsg(
            lang === 'ar' ? 'لا توجد ترجمة مرفقة لهذا الفيديو.' : 'No subtitles are attached to this video.'
          );
          return;
        }
        const data = (await res.json()) as { vtt?: string };
        rawVtt = typeof data.vtt === 'string' ? data.vtt : '';
      }
      const validated = validateAndNormalizeVtt(rawVtt);
      if (!validated.valid) {
        setStatusTone('error');
        setStatusMsg(
          lang === 'ar'
            ? 'لا توجد مقاطع ترجمة صالحة لتصدير ملف VTT.'
            : 'No valid subtitle cues available to export as WebVTT.'
        );
        return;
      }
      const filename = buildSubtitleFilename(activeVideo.title, activeVideo.id, 'vtt');
      triggerTextFileDownload(validated.vtt, filename, 'text/vtt; charset=utf-8');
      setSubtitleCueCount(validated.cues.length);
      setSubtitleVttCache(validated.vtt);
      setStatusTone('success');
      setStatusMsg(
        lang === 'ar'
          ? `تم تصدير ${validated.cues.length} مقطع إلى ${filename}`
          : `Exported ${validated.cues.length} cues to ${filename}`
      );
    } catch {
      setStatusTone('error');
      setStatusMsg(lang === 'ar' ? 'حدث خطأ أثناء تصدير ملف VTT.' : 'Network error while exporting VTT subtitles.');
    } finally {
      setSubtitleExporting(null);
    }
  };

  const handleAttachSubtitle = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !activeVideo) return;
    const fd = new FormData();
    fd.append('subtitle', file);
    try {
      const res = await fetch(`/api/media/${activeVideo.id}/subtitle`, { method: 'POST', body: fd });
      if (res.ok) {
        setSubtitlesEnabled(true);
        setStatusTone('success');
        setStatusMsg(lang === 'ar' ? `تم إرفاق ملف الترجمة "${file.name}".` : `Attached subtitle "${file.name}".`);
        onRefreshMedia();
        await loadSubtitleMetadata(activeVideo);
      } else {
        let errText = lang === 'ar' ? 'فشل رفع ملف الترجمة.' : 'Subtitle upload failed.';
        try {
          const data = (await res.json()) as { error?: string };
          if (data?.error) errText = data.error;
        } catch {
          // non-JSON response
        }
        setStatusTone('error');
        setStatusMsg(errText);
      }
    } catch {
      setStatusTone('error');
      setStatusMsg(lang === 'ar' ? 'تعذر الاتصال بالخادم لرفع الترجمة.' : 'Network error uploading subtitle file.');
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
      {/* Main Video Player Stage (expands to 12 cols in Theater mode) */}
      <section className={`${isTheater ? 'lg:col-span-12' : 'lg:col-span-8'} studio-surface rounded-xl p-4 space-y-3 transition-all`}>
        {activeVideo && (() => {
          const isExternalEmbed = activeVideo.storage_status === 'external_embed';
          const safeEmbedUrl = isExternalEmbed ? sanitizeExternalHttpUrlForBrowser(activeVideo.embed_url) : null;
          const safeSourceUrl = sanitizeExternalHttpUrlForBrowser(activeVideo.source_url);
          const providerLabel = (activeVideo.provider || 'external').replace(/_/g, ' ').toUpperCase();

          const handlePlayPause = () => {
            if (isExternalEmbed) {
              if (isPlaying) {
                if (embedRef.current?.pause()) setIsPlaying(false);
              } else {
                if (embedRef.current?.play()) setIsPlaying(true);
              }
            } else if (videoRef.current) {
              if (videoRef.current.paused) videoRef.current.play().catch(() => {});
              else videoRef.current.pause();
            }
          };

          const handleStop = () => {
            if (isExternalEmbed) {
              if (embedRef.current?.stop()) {
                setIsPlaying(false);
                setCurrentTime(0);
              }
            } else if (videoRef.current) {
              videoRef.current.pause();
              videoRef.current.currentTime = 0;
              setIsPlaying(false);
              setCurrentTime(0);
            }
          };

          const handleReplay = () => {
            if (isExternalEmbed) {
              if (embedRef.current?.replay()) {
                setCurrentTime(0);
                setIsPlaying(true);
              }
            } else if (videoRef.current) {
              videoRef.current.currentTime = 0;
              videoRef.current.play().catch(() => {});
              setCurrentTime(0);
            }
          };

          const handleSeekTo = (sec: number) => {
            const target = Math.max(0, Math.min(duration || Infinity, sec));
            if (isExternalEmbed) {
              if (embedRef.current?.seekTo(target)) setCurrentTime(target);
            } else if (videoRef.current) {
              videoRef.current.currentTime = target;
              setCurrentTime(target);
            }
          };

          const handleSeekDelta = (delta: number) => {
            handleSeekTo(currentTime + delta);
          };

          const handleVolumeChange = (val: number) => {
            const clamped = Math.max(0, Math.min(1, val));
            setVolume(clamped);
            setMuted(clamped === 0);
            if (isExternalEmbed) {
              embedRef.current?.setVolume(clamped);
            } else if (videoRef.current) {
              videoRef.current.volume = clamped;
              videoRef.current.muted = clamped === 0;
            }
          };

          const handleToggleMute = () => {
            const nextMuted = !muted;
            setMuted(nextMuted);
            if (isExternalEmbed) {
              embedRef.current?.setMuted(nextMuted);
            } else if (videoRef.current) {
              videoRef.current.muted = nextMuted;
            }
          };

          const handleSpeedChange = (rate: number) => {
            setPlaybackRate(rate);
            if (isExternalEmbed) {
              embedRef.current?.setPlaybackRate(rate);
            } else if (videoRef.current) {
              videoRef.current.playbackRate = rate;
            }
          };

          return (
            <>
              <div
                ref={playerContainerRef}
                data-theater-mode={isTheater ? 'true' : 'false'}
                className={`relative bg-black rounded-xl overflow-hidden border border-[var(--border-hairline)] flex items-center justify-center ${
                  isTheater ? 'aspect-[21/9] max-h-[72vh]' : 'aspect-video'
                }`}
              >
                {isExternalEmbed ? (
                  <OfficialEmbedPlayer
                    ref={embedRef}
                    key={`vp-embed-${activeVideo.id}-${activeVideo.provider || 'ext'}-${activeVideo.provider_content_id || ''}`}
                    mediaId={activeVideo.id}
                    title={activeVideo.title}
                    provider={activeVideo.provider}
                    providerContentId={activeVideo.provider_content_id}
                    playbackStrategy={activeVideo.playback_strategy}
                    compatibilityStatus={activeVideo.compatibility_status}
                    embedUrl={safeEmbedUrl}
                    sourceUrl={activeVideo.original_url || safeSourceUrl}
                    thumbnailUrl={activeVideo.external_thumbnail_url || activeVideo.thumbnail_url}
                    lang={lang}
                    loop={loop}
                    persistStatus
                    onTelemetry={handleEmbedTelemetry}
                  />
                ) : (
                  <video
                    key={activeVideo.id}
                    ref={videoRef}
                    src={activeVideo.playable_url}
                    poster={activeVideo.thumbnail_url || undefined}
                    playsInline
                    loop={loop}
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
                    onWaiting={() => setIsBuffering(true)}
                    onCanPlay={() => setIsBuffering(false)}
                    onProgress={(e) => {
                      const el = e.currentTarget;
                      if (el.duration > 0 && el.buffered.length > 0) {
                        setBufferedFraction(el.buffered.end(el.buffered.length - 1) / el.duration);
                      }
                    }}
                    onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
                    onPlay={() => {
                      attachVideoToMixer();
                      setIsPlaying(true);
                      setIsBuffering(false);
                    }}
                    onPause={(e) => {
                      setIsPlaying(false);
                      persistProgress(activeVideo.id, e.currentTarget.currentTime, e.currentTarget.duration);
                    }}
                    onEnded={() => {
                      setIsPlaying(false);
                      persistProgress(activeVideo.id, 0, duration);
                      if (!loop && queueIds.length > 1) playByIndexDelta(1);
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
                )}
              </div>

              {/* Hidden subtitle input for local videos */}
              {!isExternalEmbed && (
                <input
                  ref={subtitleInputRef}
                  type="file"
                  accept=".vtt,.srt"
                  onChange={handleAttachSubtitle}
                  className="hidden"
                />
              )}

              {/* Unified Custom Churchly Video Controls (local + official YouTube API + honest capability gating) */}
              <ChurchlyVideoControls
                lang={lang}
                capabilities={capabilities}
                isPlaying={isPlaying}
                isBuffering={isBuffering}
                currentTimeSec={currentTime}
                durationSec={duration || (activeVideo.duration_ms ? activeVideo.duration_ms / 1000 : 0)}
                bufferedFraction={bufferedFraction}
                volume={volume}
                muted={muted}
                loop={loop}
                playbackRate={playbackRate}
                isFullscreen={isFullscreen}
                isTheater={isTheater}
                errorText={playerErrorText}
                onPlayPause={handlePlayPause}
                onStop={handleStop}
                onReplay={handleReplay}
                onSeekTo={handleSeekTo}
                onSeekDelta={handleSeekDelta}
                onVolumeChange={handleVolumeChange}
                onToggleMute={handleToggleMute}
                onToggleLoop={() => setLoop((l) => !l)}
                onPlaybackRateChange={handleSpeedChange}
                onToggleFullscreen={toggleFullscreen}
                onToggleTheater={() => setIsTheater((t) => !t)}
                onTogglePip={togglePip}
                onPrevItem={() => playByIndexDelta(-1)}
                onNextItem={() => playByIndexDelta(1)}
                extraRight={
                  <div className="flex flex-wrap items-center gap-1.5">
                    {!isExternalEmbed && activeVideo.subtitle_url && (
                      <button
                        type="button"
                        onClick={() => setSubtitlesEnabled((s) => !s)}
                        aria-label="Toggle subtitles"
                        className={`p-2 min-h-[36px] rounded-lg border transition-colors ${
                          subtitlesEnabled
                            ? 'bg-[var(--accent-tint)] border-[var(--accent-primary)] text-[var(--accent-ink)]'
                            : 'bg-[var(--bg-surface-subtle)] border-[var(--border-hairline)] text-[var(--text-muted)]'
                        }`}
                      >
                        <Captions className="w-4 h-4" />
                      </button>
                    )}
                    {!isExternalEmbed && (
                      <button
                        type="button"
                        onClick={() => subtitleInputRef.current?.click()}
                        className="studio-btn-secondary inline-flex items-center gap-1 px-2.5 min-h-[36px] text-xs rounded-lg whitespace-nowrap"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>{lang === 'ar' ? 'ترجمة' : 'Subtitles'}</span>
                      </button>
                    )}
                    {onProjectVideo && (
                      <button
                        type="button"
                        onClick={() => onProjectVideo(activeVideo)}
                        className="studio-btn-primary inline-flex items-center gap-1 px-2.5 min-h-[36px] text-xs font-semibold rounded-lg whitespace-nowrap"
                      >
                        <MonitorPlay className="w-3.5 h-3.5" />
                        <span>{lang === 'ar' ? 'عرض على البروجكتور' : 'Project'}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onOpenChurchMode(activeVideo)}
                      className="studio-btn-secondary inline-flex items-center gap-1 px-2.5 min-h-[36px] text-xs font-medium rounded-lg text-[var(--accent-ink)] whitespace-nowrap"
                    >
                      <Maximize2 className="w-3.5 h-3.5" />
                      <span>{lang === 'ar' ? 'وضع الكنيسة' : 'Church Mode'}</span>
                    </button>
                    {isExternalEmbed && safeSourceUrl && (
                      <a
                        href={safeSourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="studio-btn-secondary inline-flex items-center gap-1 px-2.5 min-h-[36px] text-xs rounded-lg whitespace-nowrap"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>{lang === 'ar' ? 'فتح المصدر' : 'Source'}</span>
                      </a>
                    )}
                  </div>
                }
              />

              {statusMsg && (
                <div
                  role={statusTone === 'error' ? 'alert' : 'status'}
                  className={`text-xs font-medium ${
                    statusTone === 'error'
                      ? 'text-[var(--semantic-danger)]'
                      : statusTone === 'success'
                      ? 'text-[var(--semantic-success)]'
                      : 'text-[var(--semantic-warning)]'
                  }`}
                >
                  {statusMsg}
                </div>
              )}

              {/* Subtle Subtitle Export Strip for local videos */}
              {!isExternalEmbed && (
                <div
                  data-testid="video-subtitle-workflow"
                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] text-xs"
                >
                  <div className="flex items-center gap-2 text-[var(--text-secondary)] min-w-0">
                    <Captions className="w-4 h-4 text-[var(--accent-ink)] shrink-0" />
                    <span className="truncate">
                      {subtitleMetaLoading
                        ? lang === 'ar'
                          ? 'جاري فحص ملف الترجمة...'
                          : 'Checking attached subtitles...'
                        : subtitleCueCount > 0
                        ? lang === 'ar'
                          ? `${subtitleCueCount} مقطع ترجمة جاهز للتصدير`
                          : `${subtitleCueCount} subtitle cue${subtitleCueCount === 1 ? '' : 's'} ready for export`
                        : subtitleLoadError
                        ? subtitleLoadError
                        : lang === 'ar'
                        ? 'لا توجد ترجمة مرفقة — ارفع ملف .vtt أو .srt أولاً'
                        : 'No subtitles attached — upload a .vtt or .srt file first'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      data-testid="export-srt-btn"
                      onClick={() => void handleExportSrt()}
                      disabled={subtitleCueCount === 0 || subtitleExporting !== null}
                      aria-label={lang === 'ar' ? 'تصدير الترجمة بصيغة SRT' : 'Export subtitles as SRT'}
                      className="studio-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 text-[11px] rounded-lg disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>
                        {subtitleExporting === 'srt'
                          ? lang === 'ar'
                            ? 'جاري...'
                            : 'Exporting...'
                          : 'SRT'}
                      </span>
                    </button>
                    <button
                      type="button"
                      data-testid="export-vtt-btn"
                      onClick={() => void handleExportVtt()}
                      disabled={subtitleCueCount === 0 || subtitleExporting !== null}
                      aria-label={lang === 'ar' ? 'تصدير الترجمة بصيغة VTT' : 'Export subtitles as VTT'}
                      className="studio-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 text-[11px] rounded-lg disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>
                        {subtitleExporting === 'vtt'
                          ? lang === 'ar'
                            ? 'جاري...'
                            : 'Exporting...'
                          : 'VTT'}
                      </span>
                    </button>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-[var(--border-hairline)]">
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold text-[var(--text-primary)] truncate">{activeVideo.title}</h3>
                  <p className="text-xs text-[var(--text-secondary)] tabular-nums mt-0.5">
                    {isExternalEmbed ? (
                      <>
                        {providerLabel}
                        {activeVideo.creator ? ` · ${activeVideo.creator}` : ''}
                        {' · '}
                        {lang === 'ar' ? 'مصدر خارجي (لا يُحفظ محلياً)' : 'External Embed (Not stored locally)'}
                      </>
                    ) : (
                      <>
                        {activeVideo.file_ext.replace('.', '').toUpperCase()} · {formatBytes(activeVideo.file_size)}
                        {activeVideo.width > 0 ? ` · ${activeVideo.width}×${activeVideo.height}` : ''}
                        {activeVideo.last_position_sec > 2
                          ? ` · ${lang === 'ar' ? 'استئناف من' : 'Resume'} ${formatDurationClock(activeVideo.last_position_sec)}`
                          : ''}
                      </>
                    )}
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
                  {!isExternalEmbed && activeVideo.download_url && (
                    <a
                      href={activeVideo.download_url}
                      className="studio-btn-secondary inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-lg"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>{lang === 'ar' ? 'تنزيل' : 'Download'}</span>
                    </a>
                  )}
                </div>
              </div>
            </>
          );
        })()}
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
                className="text-[11px] text-[var(--accent-ink)] hover:underline font-medium"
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
