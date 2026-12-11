import React, { useRef, useState } from 'react';
import {
  Disc3,
  Download,
  Eye,
  ImagePlus,
  ListMusic,
  ListPlus,
  MonitorPlay,
  Music,
  Pause,
  Play,
  Plus,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Star,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { formatBytes, formatDurationClock } from '../../shared/mediaUtils';
import { AnimatedTabBar } from '../ui/MotionPrimitives';
import type { HymnAudioTrack, MediaItem, MediaPlaylist, UILanguage } from '../../shared/types';

export interface ActiveAudioTrack {
  key: string;
  mediaId?: number;
  hymnAudioTrackId?: number;
  hymnId?: number;
  title: string;
  artist: string;
  streamUrl: string;
  coverUrl?: string | null;
  durationMs?: number;
  subtitleMeta?: string;
  downloadUrl?: string;
}

export type HymnAudioExtended = HymnAudioTrack & {
  hymn_title: string;
  hymn_title_en: string;
  hymn_category: string;
  hymn_author: string;
};

interface AudioPlayerViewProps {
  items: MediaItem[];
  hymnTracks: HymnAudioExtended[];
  playlists: MediaPlaylist[];
  lang: UILanguage;
  selectedIds: Set<number>;
  onToggleSelect: (id: number) => void;
  onToggleFavorite: (item: MediaItem) => void;
  onRefreshMedia: () => void;
  onMarkOpened: (item: MediaItem) => void;
  onProjectAudio?: (item: MediaItem) => void;
  onPreviewAudio?: (item: MediaItem) => void;
  activeTrack: ActiveAudioTrack | null;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  muted: boolean;
  playbackRate: number;
  repeatMode: 'off' | 'all' | 'one';
  shuffle: boolean;
  recentlyPlayedKeys: string[];
  onPlayTrack: (track: ActiveAudioTrack, queue: ActiveAudioTrack[]) => void;
  onTogglePlay: () => void;
  onSeek: (sec: number) => void;
  onVolumeChange: (val: number) => void;
  onToggleMute: () => void;
  onRateChange: (rate: number) => void;
  onCycleRepeat: () => void;
  onToggleShuffle: () => void;
  onNext: () => void;
  onPrev: () => void;
}

export function mediaItemToAudioTrack(item: MediaItem): ActiveAudioTrack {
  return {
    key: `media-${item.id}`,
    mediaId: item.id,
    title: item.title,
    artist: item.artist || item.category || 'Media Library',
    streamUrl: item.stream_url,
    coverUrl: item.cover_url,
    durationMs: item.duration_ms,
    subtitleMeta: `${item.file_ext.replace('.', '').toUpperCase()} · ${formatBytes(item.file_size)}`,
    downloadUrl: item.download_url,
  };
}

export function hymnTrackToAudioTrack(ht: HymnAudioExtended): ActiveAudioTrack {
  return {
    key: `hymn-${ht.id}`,
    hymnAudioTrackId: ht.id,
    hymnId: ht.hymn_id,
    title: `${ht.hymn_title} — ${ht.title}`,
    artist: ht.hymn_author || ht.hymn_category || 'Hymns Library',
    streamUrl: ht.stream_url,
    coverUrl: null,
    durationMs: ht.duration_ms,
    subtitleMeta: `${ht.language.toUpperCase()} · ${ht.license}`,
    downloadUrl: ht.stream_url,
  };
}

export const AudioPlayerView: React.FC<AudioPlayerViewProps> = ({
  items,
  hymnTracks,
  playlists,
  lang,
  selectedIds,
  onToggleSelect,
  onToggleFavorite,
  onRefreshMedia,
  onMarkOpened,
  onProjectAudio,
  onPreviewAudio,
  activeTrack,
  isPlaying,
  currentTime,
  duration,
  volume,
  muted,
  playbackRate,
  repeatMode,
  shuffle,
  recentlyPlayedKeys,
  onPlayTrack,
  onTogglePlay,
  onSeek,
  onVolumeChange,
  onToggleMute,
  onRateChange,
  onCycleRepeat,
  onToggleShuffle,
  onNext,
  onPrev,
}) => {
  const audioPlaylists = playlists.filter((p) => p.media_type === 'audio' || p.media_type === 'mixed');
  const [sourceFilter, setSourceFilter] = useState<'uploaded' | 'hymns' | 'recent'>('uploaded');
  const [activePlaylistId, setActivePlaylistId] = useState<number | null>(null);
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const coverInputRef = useRef<HTMLInputElement | null>(null);

  const uploadedQueue = items.map(mediaItemToAudioTrack);
  const hymnQueue = hymnTracks.map(hymnTrackToAudioTrack);
  const allCombinedQueue = [...uploadedQueue, ...hymnQueue];

  const activePlaylist = audioPlaylists.find((p) => p.id === activePlaylistId) || null;
  const activePlaylistQueue: ActiveAudioTrack[] = activePlaylist
    ? activePlaylist.items.map((pi) => ({
        key: pi.media_id ? `media-${pi.media_id}` : `hymn-${pi.hymn_audio_track_id}`,
        mediaId: pi.media_id || undefined,
        hymnAudioTrackId: pi.hymn_audio_track_id || undefined,
        title: pi.title,
        artist: pi.artist || 'Playlist Track',
        streamUrl: pi.stream_url,
        coverUrl: pi.media_id ? `/api/media/${pi.media_id}/cover` : null,
        durationMs: pi.duration_ms,
      }))
    : [];

  const handleUploadCover = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !activeTrack?.mediaId) return;
    const fd = new FormData();
    fd.append('cover', file);
    const res = await fetch(`/api/media/${activeTrack.mediaId}/cover`, { method: 'POST', body: fd });
    if (res.ok) onRefreshMedia();
  };

  const handleCreatePlaylist = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPlaylistName.trim()) return;
    const res = await fetch('/api/media/playlists', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: newPlaylistName.trim(), mediaType: 'audio' }),
    });
    if (res.ok) {
      const created = (await res.json()) as MediaPlaylist;
      setNewPlaylistName('');
      setActivePlaylistId(created.id);
      onRefreshMedia();
    }
  };

  const handleAddTrackToActivePlaylist = async (track: ActiveAudioTrack) => {
    if (!activePlaylist) return;
    await fetch(`/api/media/playlists/${activePlaylist.id}/items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mediaId: track.mediaId ?? null,
        hymnAudioTrackId: track.hymnAudioTrackId ?? null,
      }),
    });
    onRefreshMedia();
  };

  const handleRemovePlaylistItem = async (itemId: number) => {
    if (!activePlaylist) return;
    await fetch(`/api/media/playlists/${activePlaylist.id}/items/${itemId}`, { method: 'DELETE' });
    onRefreshMedia();
  };

  const handleDeletePlaylist = async (playlistId: number) => {
    await fetch(`/api/media/playlists/${playlistId}`, { method: 'DELETE' });
    if (activePlaylistId === playlistId) setActivePlaylistId(null);
    onRefreshMedia();
  };

  const effectiveDuration = duration || (activeTrack?.durationMs ? activeTrack.durationMs / 1000 : 0);

  const recentTracks = recentlyPlayedKeys
    .map((k) => allCombinedQueue.find((t) => t.key === k))
    .filter((t): t is ActiveAudioTrack => Boolean(t));

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      {/* Main Audio Player Console & Track List (8 cols) */}
      <section className="lg:col-span-8 space-y-4">
        {/* Now Playing Deck */}
        <div className="studio-surface rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center gap-4">
            <div className="relative w-24 h-24 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] overflow-hidden flex items-center justify-center shrink-0">
              {activeTrack?.coverUrl ? (
                <img
                  src={activeTrack.coverUrl}
                  alt={activeTrack.title}
                  onError={(e) => {
                    e.currentTarget.style.display = 'none';
                  }}
                  className="w-full h-full object-cover"
                />
              ) : (
                <Disc3 className={`w-10 h-10 text-[var(--accent-primary)] ${isPlaying ? 'animate-spin' : ''}`} style={{ animationDuration: '6s' }} />
              )}
            </div>

            <div className="flex-1 min-w-0 space-y-1">
              <div className="text-xs text-[var(--accent-primary)] font-medium">
                {activeTrack
                  ? isPlaying
                    ? lang === 'ar'
                      ? 'قيد التشغيل الآن (يدعم التشغيل في الخلفية)'
                      : 'Now Playing (Background playback active)'
                    : lang === 'ar'
                    ? 'متوقف مؤقتاً'
                    : 'Paused'
                  : lang === 'ar'
                  ? 'اختر مقطعاً صوتياً للتشغيل'
                  : 'Select an audio track to play'}
              </div>
              <h3 className="text-base font-semibold text-[var(--text-primary)] truncate">
                {activeTrack?.title || (lang === 'ar' ? 'مشغل الصوتيات الكنسي' : 'Sanctuary Audio Player')}
              </h3>
              <p className="text-xs text-[var(--text-secondary)] truncate tabular-nums">
                {activeTrack
                  ? `${activeTrack.artist}${activeTrack.subtitleMeta ? ` · ${activeTrack.subtitleMeta}` : ''}`
                  : lang === 'ar'
                  ? 'MP3 · WAV · M4A · AAC · OGG · FLAC'
                  : 'Supports MP3, WAV, M4A, AAC, OGG, FLAC + Hymns Library'}
              </p>

              {activeTrack?.mediaId && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <input
                    ref={coverInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={handleUploadCover}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => coverInputRef.current?.click()}
                    className="studio-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 text-[11px] rounded-md"
                  >
                    <ImagePlus className="w-3 h-3" />
                    <span>{lang === 'ar' ? 'صورة غلاف مخصصة' : 'Custom Cover'}</span>
                  </button>
                  {activeTrack.downloadUrl && (
                    <a
                      href={activeTrack.downloadUrl}
                      className="studio-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 text-[11px] rounded-md"
                    >
                      <Download className="w-3 h-3" />
                      <span>{lang === 'ar' ? 'تنزيل الأصل' : 'Download'}</span>
                    </a>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Progress Scrubber */}
          <div className="space-y-1.5">
            <input
              type="range"
              min={0}
              max={Math.max(1, effectiveDuration)}
              step={0.2}
              value={Math.min(currentTime, Math.max(1, effectiveDuration))}
              onChange={(e) => onSeek(Number(e.target.value))}
              aria-label="Audio progress"
              className="w-full accent-[var(--accent-primary)] cursor-pointer"
            />
            <div className="flex items-center justify-between text-[11px] font-mono-tabular text-[var(--text-muted)]">
              <span>{formatDurationClock(currentTime)}</span>
              <span>{formatDurationClock(effectiveDuration)}</span>
            </div>
          </div>

          {/* Transport Controls */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onToggleShuffle}
                aria-label="Toggle shuffle"
                className={`p-2 rounded-lg border transition-colors ${
                  shuffle
                    ? 'bg-[var(--accent-tint)] border-[var(--accent-primary)] text-[var(--accent-primary)]'
                    : 'bg-[var(--bg-surface-subtle)] border-[var(--border-hairline)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Shuffle className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={onPrev}
                aria-label="Previous track"
                className="studio-btn-secondary p-2 rounded-lg"
              >
                <SkipBack className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!activeTrack && allCombinedQueue[0]) {
                    onPlayTrack(allCombinedQueue[0], allCombinedQueue);
                  } else {
                    onTogglePlay();
                  }
                }}
                aria-label={isPlaying ? 'Pause audio' : 'Play audio'}
                className="studio-btn-primary inline-flex items-center gap-1.5 px-4 py-2 font-semibold text-xs rounded-lg"
              >
                {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                <span>{isPlaying ? (lang === 'ar' ? 'إيقاف' : 'Pause') : lang === 'ar' ? 'تشغيل' : 'Play'}</span>
              </button>
              <button
                type="button"
                onClick={onNext}
                aria-label="Next track"
                className="studio-btn-secondary p-2 rounded-lg"
              >
                <SkipForward className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={onCycleRepeat}
                aria-label={`Repeat mode ${repeatMode}`}
                className={`p-2 rounded-lg border transition-colors ${
                  repeatMode !== 'off'
                    ? 'bg-[var(--accent-tint)] border-[var(--accent-primary)] text-[var(--accent-primary)]'
                    : 'bg-[var(--bg-surface-subtle)] border-[var(--border-hairline)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                {repeatMode === 'one' ? <Repeat1 className="w-4 h-4" /> : <Repeat className="w-4 h-4" />}
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onToggleMute}
                aria-label={muted ? 'Unmute audio' : 'Mute audio'}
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
                onChange={(e) => onVolumeChange(Number(e.target.value))}
                aria-label="Audio volume"
                className="w-24 accent-[var(--accent-primary)]"
              />
              <select
                value={playbackRate}
                onChange={(e) => onRateChange(Number(e.target.value))}
                aria-label="Audio playback speed"
                className="bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-lg px-2 py-1.5 text-xs text-[var(--text-primary)] font-mono-tabular"
              >
                {[0.5, 0.75, 1, 1.25, 1.5, 2].map((r) => (
                  <option key={r} value={r}>
                    {r}x
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Audio Source Subtabs: Uploaded Audio | Hymns Library Audio (Zero duplication) | Recently Played */}
        <div className="studio-surface rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <AnimatedTabBar
              layoutId="churchly-audio-source-tabs"
              activeId={sourceFilter}
              onChange={setSourceFilter}
              tabs={[
                {
                  id: 'uploaded',
                  label: lang === 'ar' ? `الصوتيات المرفوعة (${items.length})` : `Uploaded Audio (${items.length})`,
                },
                {
                  id: 'hymns',
                  label: lang === 'ar' ? `صوتيات مكتبة الترانيم (${hymnTracks.length})` : `Hymns Library Audio (${hymnTracks.length})`,
                },
                {
                  id: 'recent',
                  label: lang === 'ar' ? `شُغِّلت حديثاً (${recentTracks.length})` : `Recently Played (${recentTracks.length})`,
                },
              ]}
            />
          </div>

          {sourceFilter === 'uploaded' && (
            items.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)] py-8 text-center">
                {lang === 'ar'
                  ? 'لا توجد ملفات صوتية مرفوعة بعد. ارفع MP3 أو WAV أو M4A أو AAC أو OGG أو FLAC.'
                  : 'No audio files uploaded yet. Upload MP3, WAV, M4A, AAC, OGG, or FLAC tracks above.'}
              </p>
            ) : (
              <div className="space-y-2 max-h-[380px] overflow-y-auto">
                {items.map((aud) => {
                  const track = mediaItemToAudioTrack(aud);
                  const active = activeTrack?.key === track.key;
                  const checked = selectedIds.has(aud.id);
                  return (
                    <div
                      key={aud.id}
                      className={`p-3 rounded-lg border flex items-center gap-3 transition-colors ${
                        active
                          ? 'bg-[var(--accent-tint)] border-[var(--accent-primary)]'
                          : 'bg-[var(--bg-surface-subtle)] border-[var(--border-hairline)] hover:border-[var(--border-strong)]'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => onToggleSelect(aud.id)}
                        aria-label={`Select ${aud.title}`}
                        className="w-3.5 h-3.5 accent-[var(--accent-primary)]"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          onMarkOpened(aud);
                          onPlayTrack(track, uploadedQueue);
                        }}
                        className="flex items-center gap-3 flex-1 text-start min-w-0"
                      >
                        <div className="w-9 h-9 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] overflow-hidden flex items-center justify-center shrink-0">
                          {aud.cover_url ? (
                            <img src={aud.cover_url} alt="" className="w-full h-full object-cover" />
                          ) : (
                            <Music className="w-4 h-4 text-[var(--accent-primary)]" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-semibold text-[var(--text-primary)] truncate">{aud.title}</div>
                          <div className="text-[11px] text-[var(--text-secondary)] tabular-nums truncate">
                            {aud.artist || aud.category} · {aud.file_ext.replace('.', '').toUpperCase()} · {formatBytes(aud.file_size)}
                          </div>
                        </div>
                      </button>
                      {onPreviewAudio && (
                        <button
                          type="button"
                          onClick={() => onPreviewAudio(aud)}
                          title={lang === 'ar' ? 'معاينة على الخلفية' : 'Preview on stage'}
                          aria-label={`Preview audio ${aud.title}`}
                          className="p-1.5 text-[var(--accent-secondary)] hover:opacity-80"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                      )}
                      {onProjectAudio && (
                        <button
                          type="button"
                          onClick={() => onProjectAudio(aud)}
                          title={lang === 'ar' ? 'تشغيل على شاشة العرض' : 'Project audio'}
                          aria-label={`Project audio ${aud.title}`}
                          className="p-1.5 text-[var(--accent-primary)] hover:opacity-80"
                        >
                          <MonitorPlay className="w-4 h-4" />
                        </button>
                      )}
                      {activePlaylist && (
                        <button
                          type="button"
                          onClick={() => handleAddTrackToActivePlaylist(track)}
                          aria-label={`Add ${aud.title} to playlist`}
                          className="p-1.5 text-[var(--text-muted)] hover:text-[var(--accent-primary)]"
                        >
                          <ListPlus className="w-4 h-4" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onToggleFavorite(aud)}
                        aria-label={`Favorite ${aud.title}`}
                        className={`p-1.5 ${aud.is_favorite ? 'text-[var(--semantic-warning)]' : 'text-[var(--text-muted)]'}`}
                      >
                        <Star className="w-4 h-4" fill={aud.is_favorite ? 'currentColor' : 'none'} />
                      </button>
                    </div>
                  );
                })}
              </div>
            )
          )}

          {sourceFilter === 'hymns' && (
            <div className="space-y-2 max-h-[380px] overflow-y-auto">
              <div className="text-[11px] text-[var(--text-muted)]">
                {lang === 'ar'
                  ? 'مرتبطة مباشرة بقاعدة بيانات مكتبة الترانيم بدون تكرار الملفات.'
                  : 'Streamed directly from your Hymns Library SQLite tracks with zero file duplication.'}
              </div>
              {hymnTracks.map((ht) => {
                const track = hymnTrackToAudioTrack(ht);
                const active = activeTrack?.key === track.key;
                return (
                  <div
                    key={ht.id}
                    className={`p-3 rounded-lg border flex items-center justify-between gap-3 transition-colors ${
                      active
                        ? 'bg-[var(--accent-tint)] border-[var(--accent-primary)]'
                        : 'bg-[var(--bg-surface-subtle)] border-[var(--border-hairline)] hover:border-[var(--border-strong)]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onPlayTrack(track, hymnQueue)}
                      className="flex items-center gap-3 flex-1 text-start min-w-0"
                    >
                      <Play className="w-4 h-4 text-[var(--accent-primary)] shrink-0" />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold text-[var(--text-primary)] truncate">
                          {ht.hymn_title} — {ht.title}
                        </div>
                        <div className="text-[11px] text-[var(--text-secondary)] tabular-nums truncate">
                          {ht.hymn_category} · {ht.language.toUpperCase()} · {formatDurationClock(ht.duration_ms / 1000)}
                        </div>
                      </div>
                    </button>
                    {activePlaylist && (
                      <button
                        type="button"
                        onClick={() => handleAddTrackToActivePlaylist(track)}
                        aria-label={`Add ${ht.hymn_title} to playlist`}
                        className="p-1.5 text-[var(--text-muted)] hover:text-[var(--accent-primary)]"
                      >
                        <ListPlus className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {sourceFilter === 'recent' && (
            recentTracks.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)] py-8 text-center">
                {lang === 'ar' ? 'لم يتم تشغيل مقاطع صوتية في هذه الجلسة بعد.' : 'No tracks played yet in this session.'}
              </p>
            ) : (
              <div className="space-y-2 max-h-[380px] overflow-y-auto">
                {recentTracks.map((t) => (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => onPlayTrack(t, recentTracks)}
                    className="w-full p-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface-subtle)] hover:border-[var(--border-strong)] flex items-center gap-3 text-start transition-colors"
                  >
                    <Play className="w-4 h-4 text-[var(--accent-primary)] shrink-0" />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-medium text-[var(--text-primary)] truncate">{t.title}</div>
                      <div className="text-[11px] text-[var(--text-secondary)] truncate">{t.artist}</div>
                    </div>
                  </button>
                ))}
              </div>
            )
          )}
        </div>
      </section>

      {/* Audio Playlists Sidebar (4 cols) */}
      <aside className="lg:col-span-4 studio-surface rounded-xl p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold text-[var(--text-primary)] inline-flex items-center gap-1.5">
            <ListMusic className="w-4 h-4 text-[var(--accent-primary)]" />
            <span>{lang === 'ar' ? 'قوائم التشغيل الصوتية' : 'Audio Playlists'}</span>
          </h3>
        </div>

        <form onSubmit={handleCreatePlaylist} className="flex gap-2">
          <input
            type="text"
            value={newPlaylistName}
            onChange={(e) => setNewPlaylistName(e.target.value)}
            placeholder={lang === 'ar' ? 'اسم قائمة صوتية جديدة...' : 'New audio playlist...'}
            className="flex-1 bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-lg px-3 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
          />
          <button
            type="submit"
            aria-label="Create audio playlist"
            className="studio-btn-primary px-3 py-1.5 rounded-lg text-xs font-semibold"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        </form>

        {audioPlaylists.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)] py-4 text-center">
            {lang === 'ar'
              ? 'أنشئ قائمة تشغيل لتجميع الترانيم والتسجيلات الصوتية.'
              : 'Create a playlist to combine uploaded audio and Hymns Library tracks.'}
          </p>
        ) : (
          <div className="space-y-2">
            {audioPlaylists.map((pl) => {
              const selected = activePlaylistId === pl.id;
              return (
                <div
                  key={pl.id}
                  className={`p-3 rounded-lg border space-y-2 transition-colors ${
                    selected
                      ? 'bg-[var(--accent-tint)] border-[var(--accent-primary)]'
                      : 'bg-[var(--bg-surface-subtle)] border-[var(--border-hairline)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setActivePlaylistId(selected ? null : pl.id)}
                      className="flex-1 text-start text-xs font-semibold text-[var(--text-primary)] truncate"
                    >
                      {pl.name} ({pl.items.length})
                    </button>
                    <button
                      type="button"
                      disabled={pl.items.length === 0}
                      onClick={() => {
                        const q: ActiveAudioTrack[] = pl.items.map((pi) => ({
                          key: pi.media_id ? `media-${pi.media_id}` : `hymn-${pi.hymn_audio_track_id}`,
                          mediaId: pi.media_id || undefined,
                          hymnAudioTrackId: pi.hymn_audio_track_id || undefined,
                          title: pi.title,
                          artist: pi.artist || pl.name,
                          streamUrl: pi.stream_url,
                          durationMs: pi.duration_ms,
                        }));
                        if (q[0]) onPlayTrack(q[0], q);
                      }}
                      className="studio-btn-primary px-2.5 py-1 text-[11px] font-semibold rounded disabled:opacity-40"
                    >
                      {lang === 'ar' ? 'تشغيل' : 'Play'}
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

                  {selected && (
                    <div className="space-y-1 pt-1 border-t border-[var(--border-hairline)]">
                      {pl.items.length === 0 ? (
                        <div className="text-[11px] text-[var(--text-muted)]">
                          {lang === 'ar'
                            ? 'اضغط زر (+) بجانب أي مقطع لإضافته هنا.'
                            : 'Click the (+) icon beside any track to add it here.'}
                        </div>
                      ) : (
                        pl.items.map((pi) => (
                          <div key={pi.id} className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-secondary)]">
                            <button
                              type="button"
                              onClick={() => {
                                const targetTrack: ActiveAudioTrack = {
                                  key: pi.media_id ? `media-${pi.media_id}` : `hymn-${pi.hymn_audio_track_id}`,
                                  mediaId: pi.media_id || undefined,
                                  hymnAudioTrackId: pi.hymn_audio_track_id || undefined,
                                  title: pi.title,
                                  artist: pi.artist || pl.name,
                                  streamUrl: pi.stream_url,
                                  durationMs: pi.duration_ms,
                                };
                                onPlayTrack(targetTrack, activePlaylistQueue);
                              }}
                              className="flex-1 text-start truncate hover:text-[var(--accent-primary)]"
                            >
                              {pi.title}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRemovePlaylistItem(pi.id)}
                              aria-label="Remove from playlist"
                              className="text-[var(--text-muted)] hover:text-[var(--semantic-danger)]"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </aside>
    </div>
  );
};
