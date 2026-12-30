import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Disc3,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Globe,
  HardDrive,
  ListPlus,
  Maximize2,
  MonitorPlay,
  X,
} from 'lucide-react';
import {
  formatBytes,
  sanitizeExternalHttpUrlForBrowser,
  selectViewerForMediaItem,
} from '../../shared/mediaUtils';
import { PowerPointViewer } from './PowerPointViewer';
import { PdfWorkspaceModal } from './PdfWorkspaceModal';
import { OfficialEmbedPlayer, type OfficialEmbedPlayerHandle } from './OfficialEmbedPlayer';
import { ChurchlyVideoControls } from './ChurchlyVideoControls';
import { compatibilityBadgeMeta, getProviderCapabilities } from '../../shared/playbackEngine';
import { useMixerMediaElement } from '../../context/AudioMixerContext';
import type { MediaItem, MediaPlaybackTelemetry, ServicePlaylistItem, UILanguage } from '../../shared/types';

interface UniversalMediaViewerProps {
  item: MediaItem;
  lang: UILanguage;
  onClose: () => void;
  onProjectToScreen: (item: MediaItem, slideIndex?: number) => void;
  onPreviewMedia: (item: MediaItem, slideIndex?: number) => void;
  onAddToQueue?: (item: MediaItem) => void;
  onAddPlaylistCue?: (cue: Omit<ServicePlaylistItem, 'id' | 'addedAt'>) => void;
  onOpenChurchMode: (item: MediaItem, slideIndex?: number) => void;
  allPdfItems?: MediaItem[];
  onRefreshLibrary?: () => void;
  onRefreshPresentation?: () => void;
}

export const UniversalMediaViewer: React.FC<UniversalMediaViewerProps> = ({
  item,
  lang,
  onClose,
  onProjectToScreen,
  onPreviewMedia,
  onAddToQueue,
  onAddPlaylistCue,
  onOpenChurchMode,
  allPdfItems = [],
  onRefreshLibrary,
  onRefreshPresentation,
}) => {
  const isAr = lang === 'ar';
  const viewerKind = selectViewerForMediaItem(item);
  const compatBadge = compatibilityBadgeMeta(item.compatibility_status, lang);
  const embedRef = useRef<OfficialEmbedPlayerHandle | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const { attachNow: attachViewerVideoToMixer } = useMixerMediaElement('media', videoRef, `${item.id}-${viewerKind}`);
  const { attachNow: attachViewerAudioToMixer } = useMixerMediaElement('media', audioRef, `${item.id}-${viewerKind}`);
  const stageRef = useRef<HTMLDivElement | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(item.duration_ms ? item.duration_ms / 1000 : 0);
  const [bufferedFraction, setBufferedFraction] = useState(0);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [loop, setLoop] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [isTheater, setIsTheater] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);

  useEffect(() => {
    setIsPlaying(false);
    setIsBuffering(false);
    setCurrentTime(0);
    setDuration(item.duration_ms ? item.duration_ms / 1000 : 0);
    setBufferedFraction(0);
    setErrorText(null);
  }, [item.id]);

  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  const handleEmbedTelemetry = useCallback(
    (t: MediaPlaybackTelemetry) => {
      if (t.lifecycle === 'PLAYING') {
        setIsPlaying(true);
        setIsBuffering(false);
        setErrorText(null);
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
        setErrorText(isAr ? t.error?.titleAr || null : t.error?.titleEn || null);
      }
      if (typeof t.currentTimeSec === 'number' && Number.isFinite(t.currentTimeSec)) setCurrentTime(t.currentTimeSec);
      if (typeof t.durationSec === 'number' && Number.isFinite(t.durationSec) && t.durationSec > 0) setDuration(t.durationSec);
      if (typeof t.bufferedFraction === 'number' && Number.isFinite(t.bufferedFraction)) setBufferedFraction(t.bufferedFraction);
      if (typeof t.playbackRate === 'number' && Number.isFinite(t.playbackRate)) setPlaybackRate(t.playbackRate);
    },
    [isAr]
  );

  const capabilities = useMemo(
    () =>
      getProviderCapabilities(item.provider, item.playback_strategy, {
        isLocalFile: viewerKind === 'video',
      }),
    [item.provider, item.playback_strategy, viewerKind]
  );

  // Delegate PPTX and PDF to Churchly's dedicated full-featured workspaces
  if (viewerKind === 'pptx') {
    return (
      <PowerPointViewer
        item={item}
        lang={lang}
        onClose={onClose}
        onProjectToScreen={(deck, idx) => onProjectToScreen(deck, idx)}
        onOpenChurchMode={(deck, idx) => onOpenChurchMode(deck, idx)}
        onPreviewDeck={(deck, idx) => onPreviewMedia(deck, idx)}
        onAddToQueue={onAddToQueue}
        onRefreshLibrary={onRefreshLibrary}
      />
    );
  }

  if (viewerKind === 'pdf') {
    return (
      <PdfWorkspaceModal
        item={item}
        lang={lang}
        allPdfItems={allPdfItems}
        onClose={onClose}
        onProjectToScreen={(pdfItem, pageIdx) => onProjectToScreen(pdfItem, pageIdx)}
        onPreviewMedia={onPreviewMedia}
        onAddToQueue={
          onAddPlaylistCue
            ? onAddPlaylistCue
            : onAddToQueue
            ? () => onAddToQueue(item)
            : undefined
        }
        onRefreshPresentation={onRefreshPresentation}
        onRefreshLibrary={onRefreshLibrary}
      />
    );
  }

  const isLocal = (item.storage_status || 'local') === 'local';
  const safeEmbedUrl = sanitizeExternalHttpUrlForBrowser(item.embed_url);
  const safeSourceUrl = sanitizeExternalHttpUrlForBrowser(item.source_url);
  const providerLabel = (item.provider || 'local').replace(/_/g, ' ').toUpperCase();

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={item.title}
      data-testid="universal-media-viewer"
      data-viewer-kind={viewerKind}
      className="fixed inset-0 z-50 bg-black/90 backdrop-blur-sm flex flex-col"
    >
      {/* Top Action Bar */}
      <header className="px-4 md:px-6 py-3 bg-[#141E28] border-b border-[rgba(101,213,203,0.18)] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onClose}
            className="studio-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg whitespace-nowrap"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>{isAr ? 'العودة للمكتبة' : 'Back to Library'}</span>
          </button>

          <div className="min-w-0">
            <h2 className="text-sm font-bold text-[#F2F7FB] truncate">{item.title}</h2>
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#BDD0DF] mt-0.5">
              <span className="inline-flex items-center gap-1">
                {isLocal ? <HardDrive className="w-3 h-3 text-[#65D5CB]" /> : <Globe className="w-3 h-3 text-[#F2A65A]" />}
                <span>
                  {isLocal
                    ? isAr ? 'ملف محلي' : 'Local File'
                    : `${providerLabel} · ${isAr ? 'تضمين خارجي' : 'External Embed'}`}
                </span>
              </span>
              {item.creator && <span>· {item.creator}</span>}
              {!isLocal && item.compatibility_status && (
                <span className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold ${compatBadge.toneClass}`}>
                  {compatBadge.label}
                </span>
              )}
              {isLocal && item.file_size > 0 && <span className="font-mono-tabular">· {formatBytes(item.file_size)}</span>}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onProjectToScreen(item, 0)}
            data-testid="universal-viewer-project-btn"
            className="studio-btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg whitespace-nowrap"
          >
            <MonitorPlay className="w-3.5 h-3.5" />
            <span>{isAr ? 'إرسال للبروجكتور' : 'Send to Projector'}</span>
          </button>

          <button
            type="button"
            onClick={() => onPreviewMedia(item, 0)}
            className="studio-btn-secondary inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs rounded-lg whitespace-nowrap"
          >
            <Eye className="w-3.5 h-3.5" />
            <span>{isAr ? 'شاشة المعاينة' : 'Stage Preview'}</span>
          </button>

          {onAddToQueue && (
            <button
              type="button"
              onClick={() => onAddToQueue(item)}
              className="studio-btn-secondary inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs rounded-lg whitespace-nowrap"
            >
              <ListPlus className="w-3.5 h-3.5" />
              <span>{isAr ? 'إضافة للقائمة' : 'Add to Queue'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => onOpenChurchMode(item, 0)}
            className="studio-btn-secondary inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs rounded-lg text-[var(--accent-ink)] whitespace-nowrap"
          >
            <Maximize2 className="w-3.5 h-3.5" />
            <span>{isAr ? 'وضع الكنيسة' : 'Church Mode'}</span>
          </button>

          {safeSourceUrl && (
            <a
              href={safeSourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="studio-btn-secondary inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs rounded-lg whitespace-nowrap"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>{isAr ? 'فتح المصدر' : 'Open Source'}</span>
            </a>
          )}

          {isLocal && item.download_url && (
            <a
              href={item.download_url}
              className="studio-btn-secondary inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs rounded-lg whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{isAr ? 'تنزيل' : 'Download'}</span>
            </a>
          )}

          <button
            type="button"
            onClick={onClose}
            aria-label={isAr ? 'إغلاق العارض' : 'Close viewer'}
            className="p-2 rounded-lg text-slate-300 hover:text-white hover:bg-white/10"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Main Content Stage */}
      <main className="flex-1 min-h-0 flex items-center justify-center p-4 md:p-6 overflow-auto">
        {(viewerKind === 'embed_video' || viewerKind === 'embed_presentation') && (
          <div className={`w-full ${isTheater ? 'max-w-none' : 'max-w-6xl'} flex flex-col gap-3`}>
            <div
              ref={stageRef}
              className="relative w-full aspect-video max-h-[72vh] rounded-xl overflow-hidden border border-white/15 bg-[#090D18] shadow-2xl"
            >
              <OfficialEmbedPlayer
                ref={embedRef}
                key={`umv-embed-${item.id}-${item.provider || 'ext'}-${item.provider_content_id || ''}`}
                mediaId={item.id}
                title={item.title}
                provider={item.provider}
                providerContentId={item.provider_content_id}
                playbackStrategy={item.playback_strategy}
                compatibilityStatus={item.compatibility_status}
                embedUrl={safeEmbedUrl}
                sourceUrl={item.original_url || safeSourceUrl}
                thumbnailUrl={item.external_thumbnail_url || item.thumbnail_url}
                lang={lang}
                loop={loop}
                persistStatus
                onTelemetry={handleEmbedTelemetry}
                onBackToLibrary={onClose}
              />
            </div>
            {viewerKind === 'embed_video' && (
              <ChurchlyVideoControls
                lang={lang}
                capabilities={capabilities}
                isPlaying={isPlaying}
                isBuffering={isBuffering}
                currentTimeSec={currentTime}
                durationSec={duration}
                bufferedFraction={bufferedFraction}
                volume={volume}
                muted={muted}
                loop={loop}
                playbackRate={playbackRate}
                isFullscreen={isFullscreen}
                isTheater={isTheater}
                errorText={errorText}
                onPlayPause={() => {
                  if (isPlaying) {
                    if (embedRef.current?.pause()) setIsPlaying(false);
                  } else if (embedRef.current?.play()) setIsPlaying(true);
                }}
                onStop={() => {
                  if (embedRef.current?.stop()) {
                    setIsPlaying(false);
                    setCurrentTime(0);
                  }
                }}
                onReplay={() => {
                  if (embedRef.current?.replay()) {
                    setCurrentTime(0);
                    setIsPlaying(true);
                  }
                }}
                onSeekTo={(sec) => {
                  if (embedRef.current?.seekTo(sec)) setCurrentTime(sec);
                }}
                onSeekDelta={(delta) => {
                  const target = Math.max(0, Math.min(duration || Infinity, currentTime + delta));
                  if (embedRef.current?.seekTo(target)) setCurrentTime(target);
                }}
                onVolumeChange={(v) => {
                  setVolume(v);
                  setMuted(v === 0);
                  embedRef.current?.setVolume(v);
                }}
                onToggleMute={() => {
                  const next = !muted;
                  setMuted(next);
                  embedRef.current?.setMuted(next);
                }}
                onToggleLoop={() => setLoop((l) => !l)}
                onPlaybackRateChange={(r) => {
                  setPlaybackRate(r);
                  embedRef.current?.setPlaybackRate(r);
                }}
                onToggleTheater={() => setIsTheater((t) => !t)}
                onToggleFullscreen={() => {
                  if (!document.fullscreenElement) stageRef.current?.requestFullscreen().catch(() => {});
                  else document.exitFullscreen().catch(() => {});
                }}
              />
            )}
          </div>
        )}

        {viewerKind === 'video' && (
          <div className={`w-full ${isTheater ? 'max-w-none' : 'max-w-6xl'} flex flex-col gap-3`}>
            <div
              ref={stageRef}
              className="relative w-full aspect-video max-h-[72vh] rounded-xl overflow-hidden bg-black border border-white/10 shadow-2xl flex items-center justify-center"
            >
              <video
                ref={videoRef}
                src={item.playable_url}
                poster={item.thumbnail_url || undefined}
                playsInline
                loop={loop}
                onLoadedMetadata={(e) => {
                  const el = e.currentTarget;
                  setDuration(el.duration || 0);
                  el.playbackRate = playbackRate;
                  el.volume = volume;
                  el.muted = muted;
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
                  attachViewerVideoToMixer();
                  setIsPlaying(true);
                  setIsBuffering(false);
                }}
                onPause={() => setIsPlaying(false)}
                onEnded={() => setIsPlaying(false)}
                className="w-full h-full object-contain"
              >
                {item.subtitle_url && (
                  <track kind="subtitles" src={item.subtitle_url} label="Subtitles" default />
                )}
              </video>
            </div>
            <ChurchlyVideoControls
              lang={lang}
              capabilities={capabilities}
              isPlaying={isPlaying}
              isBuffering={isBuffering}
              currentTimeSec={currentTime}
              durationSec={duration}
              bufferedFraction={bufferedFraction}
              volume={volume}
              muted={muted}
              loop={loop}
              playbackRate={playbackRate}
              isFullscreen={isFullscreen}
              isTheater={isTheater}
              onPlayPause={() => {
                if (!videoRef.current) return;
                if (videoRef.current.paused) videoRef.current.play().catch(() => {});
                else videoRef.current.pause();
              }}
              onStop={() => {
                if (!videoRef.current) return;
                videoRef.current.pause();
                videoRef.current.currentTime = 0;
                setCurrentTime(0);
              }}
              onReplay={() => {
                if (!videoRef.current) return;
                videoRef.current.currentTime = 0;
                videoRef.current.play().catch(() => {});
              }}
              onSeekTo={(sec) => {
                if (videoRef.current) videoRef.current.currentTime = sec;
                setCurrentTime(sec);
              }}
              onSeekDelta={(delta) => {
                const target = Math.max(0, Math.min(duration || Infinity, currentTime + delta));
                if (videoRef.current) videoRef.current.currentTime = target;
                setCurrentTime(target);
              }}
              onVolumeChange={(v) => {
                setVolume(v);
                setMuted(v === 0);
                if (videoRef.current) {
                  videoRef.current.volume = v;
                  videoRef.current.muted = v === 0;
                }
              }}
              onToggleMute={() => {
                const next = !muted;
                setMuted(next);
                if (videoRef.current) videoRef.current.muted = next;
              }}
              onToggleLoop={() => setLoop((l) => !l)}
              onPlaybackRateChange={(r) => {
                setPlaybackRate(r);
                if (videoRef.current) videoRef.current.playbackRate = r;
              }}
              onToggleTheater={() => setIsTheater((t) => !t)}
              onToggleFullscreen={() => {
                if (!document.fullscreenElement) stageRef.current?.requestFullscreen().catch(() => {});
                else document.exitFullscreen().catch(() => {});
              }}
              onTogglePip={() => {
                const v = videoRef.current as (HTMLVideoElement & { requestPictureInPicture?: () => Promise<void> }) | null;
                if (!v || !v.requestPictureInPicture) return;
                if (document.pictureInPictureElement) document.exitPictureInPicture().catch(() => {});
                else v.requestPictureInPicture().catch(() => {});
              }}
            />
          </div>
        )}

        {viewerKind === 'image' && (
          <img
            src={item.stream_url}
            alt={item.title}
            referrerPolicy="no-referrer"
            className="max-w-full max-h-full object-contain rounded-xl shadow-2xl"
          />
        )}

        {viewerKind === 'audio' && (
          <div className="max-w-lg w-full studio-surface rounded-2xl p-8 text-center space-y-5 border border-white/10">
            <div className="w-36 h-36 mx-auto rounded-2xl overflow-hidden bg-[#0D1017] border border-white/10 flex items-center justify-center">
              {item.cover_url ? (
                <img src={item.cover_url} alt="" className="w-full h-full object-cover" />
              ) : (
                <Disc3 className="w-16 h-16 text-[var(--accent-ink)]" />
              )}
            </div>
            <div className="space-y-1">
              <h3 className="text-lg font-bold text-white">{item.title}</h3>
              {item.artist && <p className="text-xs text-slate-300">{item.artist}</p>}
            </div>
            <audio
              ref={audioRef}
              src={item.stream_url}
              controls
              onPlay={attachViewerAudioToMixer}
              className="w-full"
            />
          </div>
        )}

        {viewerKind === 'document' && (
          <div className="max-w-4xl w-full max-h-full bg-[#12161F] border border-white/15 rounded-2xl p-6 md:p-8 flex flex-col gap-4 overflow-hidden shadow-2xl">
            <div className="flex items-center justify-between gap-3 border-b border-white/10 pb-3">
              <div className="flex items-center gap-2 text-[var(--accent-ink)]">
                <FileText className="w-5 h-5" />
                <span className="text-sm font-bold text-white">{item.title}</span>
              </div>
              <span className="text-xs text-slate-400 font-mono-tabular uppercase">
                {item.file_ext.replace('.', '')} {item.file_size > 0 ? `· ${formatBytes(item.file_size)}` : ''}
              </span>
            </div>
            <div
              dir="auto"
              className="flex-1 overflow-y-auto whitespace-pre-line text-sm md:text-base leading-relaxed text-slate-100 pe-2"
            >
              {item.source_metadata?.docxPreviewText ||
                (isAr
                  ? 'لا يتوفر نص معاينة مستخرج لهذا المستند. يمكنك تنزيل الملف لفتحه محلياً.'
                  : 'No extracted text preview is available for this document. Download the file to open it locally.')}
            </div>
          </div>
        )}

        {viewerKind === 'fallback' && (
          <div className="max-w-md w-full studio-surface rounded-2xl p-8 text-center space-y-4 border border-white/15">
            <Globe className="w-12 h-12 mx-auto text-[var(--accent-ink)]" />
            <div className="space-y-1.5">
              <h3 className="text-base font-bold text-white">{item.title}</h3>
              <p className="text-xs text-slate-300 leading-relaxed">
                {isAr
                  ? 'لا يتوفر عارض مباشر لهذا النوع من الروابط داخل المتصفح. يمكنك فتح المصدر الأصلي في نافذة جديدة.'
                  : 'Inline preview is unavailable for this item. Open the original source directly in a new tab.'}
              </p>
            </div>
            {safeSourceUrl && (
              <a
                href={safeSourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="studio-btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>{isAr ? 'فتح المصدر الأصلي' : 'Open Source'}</span>
              </a>
            )}
          </div>
        )}
      </main>
    </div>
  );
};
