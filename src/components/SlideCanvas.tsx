import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { PptxSlideRenderer } from './media/PptxSlideRenderer';
import { PdfCanvasPage } from './media/PdfCanvasPage';
import { OfficialEmbedPlayer } from './media/OfficialEmbedPlayer';
import { resolveFontStyle } from '../shared/presentationThemes';
import {
  getTransitionAnimationSpec,
  resolveEffectiveTransition,
} from '../shared/slideTransitions';
import { sanitizeExternalHttpUrlForBrowser } from '../shared/mediaUtils';
import { compatibilityBadgeMeta } from '../shared/playbackEngine';
import type {
  MediaPlaybackTelemetry,
  PresentationSlide,
  PresentationTheme,
  VideoPlaybackState,
} from '../shared/types';

interface SlideCanvasProps {
  slide?: PresentationSlide;
  slideIndex?: number;
  theme: PresentationTheme;
  isPresenting: boolean;
  isBlackScreen: boolean;
  isBlankScreen: boolean;
  videoControl?: VideoPlaybackState;
  onVideoTelemetry?: (t: { currentTimeSec?: number; durationSec?: number; playing?: boolean }) => void;
  compact?: boolean;
  isFrozen?: boolean;
  previewPulse?: number;
  ambientActive?: boolean;
}

export const SlideCanvas: React.FC<SlideCanvasProps> = ({
  slide,
  slideIndex = 0,
  theme,
  isPresenting,
  isBlackScreen,
  isBlankScreen,
  videoControl,
  onVideoTelemetry,
  compact = false,
  isFrozen = false,
  previewPulse = 0,
  ambientActive = false,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const trackRef = useRef<HTMLTrackElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const lastSeqAppliedRef = useRef<number>(-1);
  const lastTelemetrySentRef = useRef<number>(0);
  const prevSlideIndexRef = useRef<number>(slideIndex);
  const prevSlideIdRef = useRef<string | undefined>(slide?.id);
  const lastTransitionAtRef = useRef<number>(0);

  const [videoBuffering, setVideoBuffering] = useState(false);
  const [videoError, setVideoError] = useState<string | null>(null);
  const [imageError, setImageError] = useState(false);
  const [navigationDelta, setNavigationDelta] = useState<number>(1);
  const [transitionStep, setTransitionStep] = useState<number>(0);
  const [activeSubtitleText, setActiveSubtitleText] = useState<string>('');

  const systemReducedMotion =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Identity key for visual slide transitions (does NOT change during playback/volume telemetry ticks)
  const slideIdentityKey = useMemo(() => {
    if (!slide) return 'empty';
    if (slide.itemType === 'pptx_slide') {
      return `pptx-${slide.id}-${previewPulse}`;
    }
    if (slide.itemType === 'pdf_page') {
      return `pdf-${slide.id}-${slide.pdfUrl || ''}-${slide.pdfPageNumber || 1}-${previewPulse}`;
    }
    if (slide.itemType === 'image') {
      const fitMode = slide.imageFit || theme.imageFit || 'contain';
      return `img-${slide.id}-${fitMode}-${previewPulse}`;
    }
    if (slide.storageStatus === 'external_embed') {
      return `embed-${slide.id}-${slide.provider || 'ext'}-${slide.providerContentId || slide.mediaId || ''}`;
    }
    if (slide.itemType === 'video') {
      return `vid-${slide.id}-${slide.videoUrl || slide.embedUrl || ''}-${previewPulse}`;
    }
    if (slide.itemType === 'audio') {
      return `aud-${slide.id}-${slide.audioUrl || ''}-${previewPulse}`;
    }
    if (slide.itemType === 'announcement') {
      return `ann-${slide.id}-${slide.announcementLayout || 'classic_card'}-${previewPulse}`;
    }
    return `txt-${slide.id}-${slide.body.slice(0, 28)}-${previewPulse}`;
  }, [slide, theme.imageFit, previewPulse]);

  // Track navigation direction (+1 / -1) and rapid click throttling
  useEffect(() => {
    const delta = slideIndex < prevSlideIndexRef.current ? -1 : 1;
    setNavigationDelta(delta);
    prevSlideIndexRef.current = slideIndex;
    if (prevSlideIdRef.current !== slideIdentityKey) {
      prevSlideIdRef.current = slideIdentityKey;
      setTransitionStep((s) => s + 1);
      lastTransitionAtRef.current = performance.now();
    }
  }, [slideIndex, slideIdentityKey]);

  const effective = useMemo(() => {
    const base = resolveEffectiveTransition({
      slide,
      theme,
      systemReducedMotion,
      compact,
      navigationDelta,
      randomSeed: `${slide?.id || 's'}-${transitionStep}`,
    });
    // Rapid-click guard: if operator spams Next/Prev under 140ms, keep transition crisp & non-blocking
    const elapsedSinceLast = performance.now() - lastTransitionAtRef.current;
    if (!compact && transitionStep > 1 && elapsedSinceLast > 0 && elapsedSinceLast < 140 && base.durationSec > 0.22) {
      return {
        ...base,
        durationMs: 180,
        durationSec: 0.18,
      };
    }
    return base;
  }, [slide, theme, systemReducedMotion, compact, navigationDelta, transitionStep]);

  const animSpec = useMemo(() => getTransitionAnimationSpec(effective), [effective]);

  // Reset media error flags whenever active media URL changes
  useEffect(() => {
    setImageError(false);
    setVideoError(null);
    setVideoBuffering(false);
    setActiveSubtitleText('');
    lastSeqAppliedRef.current = -1;
  }, [slide?.id, slide?.videoUrl, slide?.audioUrl, slide?.imageUrl, slide?.subtitleUrl]);

  // Synchronize WebVTT active cue overlay cleanly across browsers including headless Chromium
  useEffect(() => {
    if (compact || slide?.itemType !== 'video' || !slide.subtitleUrl) {
      setActiveSubtitleText('');
      return;
    }
    const trackEl = trackRef.current;
    const textTrack = trackEl?.track || videoRef.current?.textTracks?.[0];
    if (!textTrack) return;
    textTrack.mode = 'hidden';
    const onCueChange = () => {
      const cues = textTrack.activeCues;
      if (!cues || cues.length === 0) {
        setActiveSubtitleText('');
        return;
      }
      const lines: string[] = [];
      for (let i = 0; i < cues.length; i += 1) {
        const c = cues[i] as VTTCue;
        if (c && typeof c.text === 'string' && c.text.trim()) {
          lines.push(c.text.trim());
        }
      }
      setActiveSubtitleText(lines.join('\n'));
    };
    onCueChange();
    textTrack.addEventListener('cuechange', onCueChange);
    trackEl?.addEventListener('load', onCueChange);
    return () => {
      textTrack.removeEventListener('cuechange', onCueChange);
      trackEl?.removeEventListener('load', onCueChange);
    };
  }, [compact, slide?.itemType, slide?.subtitleUrl, slide?.videoUrl]);

  // Apply remote video/audio commands on the Audience / Projector canvas (only when non-compact)
  useEffect(() => {
    if (compact || !videoControl) return;
    if (slide?.itemType !== 'video' && slide?.itemType !== 'audio') return;
    const el: HTMLMediaElement | null = slide.itemType === 'audio' ? audioRef.current : videoRef.current;
    if (!el) return;

    el.volume = Math.max(0, Math.min(1, videoControl.volume ?? 1));
    el.muted = Boolean(videoControl.muted);
    el.loop = Boolean(videoControl.loop);
    if (typeof videoControl.playbackRate === 'number' && Number.isFinite(videoControl.playbackRate)) {
      el.playbackRate = Math.max(0.25, Math.min(2, videoControl.playbackRate));
    }

    if (videoControl.commandSeq !== lastSeqAppliedRef.current) {
      lastSeqAppliedRef.current = videoControl.commandSeq;
      if (videoControl.stopRequested) {
        el.pause();
        try {
          el.currentTime = 0;
        } catch {
          // ignore
        }
        return;
      }
      if (typeof videoControl.seekTargetSec === 'number' && Number.isFinite(videoControl.seekTargetSec)) {
        try {
          el.currentTime = videoControl.seekTargetSec;
        } catch {
          // ignore if metadata not yet loaded
        }
      }
      if (videoControl.playing) {
        el.play().catch((err: Error) => {
          if (err?.name === 'NotAllowedError' && !el.muted) {
            el.muted = true;
            el.play().catch(() => {});
          }
        });
      } else {
        el.pause();
      }
    }
  }, [compact, slide?.itemType, slide?.videoUrl, slide?.audioUrl, videoControl]);

  const onVideoTelemetryRef = useRef(onVideoTelemetry);
  onVideoTelemetryRef.current = onVideoTelemetry;

  // Forward only explicit PLAYING/PAUSED/ENDED state transitions so LOADING/READY/BUFFERING dips never halt playback
  const handleEmbedTelemetry = useCallback((t: MediaPlaybackTelemetry) => {
    const payload: { currentTimeSec?: number; durationSec?: number; playing?: boolean } = {};
    if (typeof t.currentTimeSec === 'number' && Number.isFinite(t.currentTimeSec)) {
      payload.currentTimeSec = t.currentTimeSec;
    }
    if (typeof t.durationSec === 'number' && Number.isFinite(t.durationSec) && t.durationSec > 0) {
      payload.durationSec = t.durationSec;
    }
    if (t.lifecycle === 'PLAYING') {
      payload.playing = true;
    } else if (t.lifecycle === 'PAUSED' || t.lifecycle === 'ENDED') {
      payload.playing = false;
    }
    if (
      payload.currentTimeSec !== undefined ||
      payload.durationSec !== undefined ||
      payload.playing !== undefined
    ) {
      onVideoTelemetryRef.current?.(payload);
    }
  }, []);

  const isTextSlide =
    !slide ||
    slide.itemType === 'bible' ||
    slide.itemType === 'hymn' ||
    slide.itemType === 'custom' ||
    slide.itemType === 'announcement';

  const aspectFrameClass = isTextSlide
    ? 'w-full h-full'
    : theme.aspectRatioMode === '16:9'
    ? 'aspect-[16/9] max-w-full max-h-full w-full'
    : theme.aspectRatioMode === '16:10'
    ? 'aspect-[16/10] max-w-full max-h-full w-full'
    : theme.aspectRatioMode === '4:3'
    ? 'aspect-[4/3] max-w-full max-h-full h-full'
    : 'w-full h-full';

  // Persistent Audio Node kept outside AnimatePresence so visual transitions never disrupt audio playback
  const persistentAudioElement =
    !compact && isPresenting && !isBlackScreen && !isBlankScreen && slide?.itemType === 'audio' && slide.audioUrl ? (
      <audio
        key={slide.audioUrl}
        ref={audioRef}
        src={slide.audioUrl}
        autoPlay={Boolean(videoControl?.playing)}
        muted={Boolean(videoControl?.muted)}
        loop={Boolean(videoControl?.loop)}
        preload="auto"
        onPlaying={() => onVideoTelemetry?.({ playing: true })}
        onPause={() => onVideoTelemetry?.({ playing: false })}
        onEnded={() => onVideoTelemetry?.({ playing: false })}
        onLoadedMetadata={(e) => {
          const el = e.currentTarget;
          if (videoControl) {
            el.volume = Math.max(0, Math.min(1, videoControl.volume ?? 1));
            el.muted = Boolean(videoControl.muted);
            el.loop = Boolean(videoControl.loop);
          }
          onVideoTelemetry?.({ durationSec: el.duration || 0 });
        }}
        onTimeUpdate={(e) => {
          const now = Date.now();
          if (now - lastTelemetrySentRef.current >= 500) {
            lastTelemetrySentRef.current = now;
            onVideoTelemetry?.({
              currentTimeSec: e.currentTarget.currentTime,
              durationSec: e.currentTarget.duration || 0,
              playing: !e.currentTarget.paused,
            });
          }
        }}
      />
    ) : null;

  if (isBlackScreen || !isPresenting) {
    return (
      <div
        data-testid="projector-canvas"
        data-screen-mode={isBlackScreen ? 'black' : 'hidden'}
        data-transition-type={effective.type}
        className="relative w-full h-full bg-black flex items-center justify-center overflow-hidden select-none"
      >
        {compact && (
          <span className="text-xs font-medium text-slate-300">
            {isBlackScreen ? 'Black Screen Active' : 'Presentation Hidden'}
          </span>
        )}
      </div>
    );
  }

  const hasBgImage = Boolean(theme.backgroundImage && theme.backgroundImage !== 'solid');
  const overlayOp = typeof theme.overlayOpacity === 'number' ? theme.overlayOpacity : 0.45;
  const textPositionClass =
    theme.textPosition === 'top'
      ? 'justify-start pt-10 md:pt-16'
      : theme.textPosition === 'bottom'
      ? 'justify-end pb-10 md:pb-16'
      : 'justify-center';
  const textBoxOpacity = typeof theme.textBoxOpacity === 'number' ? theme.textBoxOpacity : 0;
  const alignClass = theme.textAlign === 'start' ? 'items-start text-start' : 'items-center text-center';
  const showRefBar = theme.showReferenceBar !== false;

  const renderAnimatedSlideContent = (s: PresentationSlide) => {
    if (s.itemType === 'pptx_slide' && s.pptxSlide) {
      return (
        <div className="w-full h-full bg-black flex items-center justify-center">
          <PptxSlideRenderer
            slide={s.pptxSlide}
            widthPt={s.pptxWidthPt || 960}
            heightPt={s.pptxHeightPt || 540}
          />
        </div>
      );
    }

    if (s.itemType === 'pdf_page' && s.pdfUrl) {
      return (
        <div className="w-full h-full bg-[#090D18] flex items-center justify-center">
          <PdfCanvasPage
            pdfUrl={s.pdfUrl}
            pageNumber={s.pdfPageNumber || 1}
            compact={compact}
            title={s.title}
          />
        </div>
      );
    }

    if (s.itemType === 'announcement') {
      const preset = s.announcementLayout || 'classic_card';
      const fontStyle = resolveFontStyle(theme.fontFamily, s.direction);
      const accent = theme.accentColor || '#D6B56D';
      const textMain = theme.textColor || '#F8F7F2';
      const isRtl = s.direction === 'rtl';

      if (preset === 'split_image') {
        return (
          <div
            dir={isRtl ? 'rtl' : 'ltr'}
            className={`relative w-full h-full grid ${
              s.imageUrl ? 'grid-cols-12' : 'grid-cols-1'
            } items-center ${compact ? 'p-4 gap-3' : 'p-12 md:p-16 gap-8'}`}
          >
            <div className={`${s.imageUrl ? 'col-span-7' : 'col-span-1'} flex flex-col justify-center text-start ${compact ? 'gap-1.5' : 'gap-4'}`}>
              {(s.announcementDate || s.label) && (
                <span
                  className={`${compact ? 'text-[9px] px-2 py-0.5' : 'text-sm px-3.5 py-1'} self-start rounded-full font-semibold border`}
                  style={{ borderColor: accent, color: accent, backgroundColor: 'rgba(16,26,56,0.65)' }}
                >
                  {s.announcementDate || s.label}
                </span>
              )}
              <h2
                className={`font-bold leading-tight ${compact ? 'text-sm' : 'text-3xl md:text-5xl'}`}
                style={{ color: textMain, fontFamily: fontStyle }}
              >
                {s.title}
              </h2>
              <p
                className={`whitespace-pre-line opacity-90 ${compact ? 'text-[10px] leading-snug line-clamp-3' : 'text-lg md:text-2xl leading-relaxed'}`}
                style={{ color: textMain, fontFamily: fontStyle }}
              >
                {s.body}
              </p>
            </div>
            {s.imageUrl && (
              <div className="col-span-5 h-full max-h-[82%] rounded-2xl overflow-hidden border border-[rgba(214,181,109,0.28)] shadow-2xl bg-[#101A38]">
                <img src={s.imageUrl} alt={s.title} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
              </div>
            )}
          </div>
        );
      }

      if (preset === 'banner_gold') {
        return (
          <div
            dir={isRtl ? 'rtl' : 'ltr'}
            className={`relative w-full h-full flex flex-col justify-end ${compact ? 'p-4' : 'p-12 md:p-16'}`}
          >
            {s.imageUrl && (
              <img
                src={s.imageUrl}
                alt=""
                referrerPolicy="no-referrer"
                className="absolute inset-0 w-full h-full object-cover opacity-50 pointer-events-none"
              />
            )}
            <div
              className={`relative z-10 w-full rounded-2xl border-2 backdrop-blur-md ${
                compact ? 'p-3' : 'p-7 md:p-10'
              }`}
              style={{
                borderColor: accent,
                backgroundColor: 'rgba(16, 26, 56, 0.88)',
              }}
            >
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <h2
                  className={`font-bold ${compact ? 'text-sm' : 'text-2xl md:text-4xl'}`}
                  style={{ color: accent, fontFamily: fontStyle }}
                >
                  {s.title}
                </h2>
                {s.announcementDate && (
                  <span
                    className={`font-mono-tabular font-semibold ${compact ? 'text-[9px]' : 'text-base md:text-lg'}`}
                    style={{ color: textMain }}
                  >
                    {s.announcementDate}
                  </span>
                )}
              </div>
              <p
                className={`whitespace-pre-line mt-2 ${compact ? 'text-[10px] leading-snug line-clamp-2' : 'text-lg md:text-2xl leading-relaxed mt-3'}`}
                style={{ color: textMain, fontFamily: fontStyle }}
              >
                {s.body}
              </p>
            </div>
          </div>
        );
      }

      if (preset === 'minimal_center') {
        return (
          <div
            dir={isRtl ? 'rtl' : 'ltr'}
            className={`relative w-full h-full flex flex-col items-center justify-center text-center ${
              compact ? 'px-5 py-3 gap-1.5' : 'px-16 py-12 gap-5'
            }`}
          >
            {s.imageUrl && (
              <img
                src={s.imageUrl}
                alt=""
                referrerPolicy="no-referrer"
                className="absolute inset-0 w-full h-full object-cover opacity-20 pointer-events-none"
              />
            )}
            <div className="relative z-10 max-w-4xl space-y-4">
              <div className={`w-16 h-0.5 mx-auto`} style={{ backgroundColor: accent }} />
              <h2
                className={`font-bold ${compact ? 'text-sm' : 'text-3xl md:text-5xl'}`}
                style={{ color: textMain, fontFamily: fontStyle }}
              >
                {s.title}
              </h2>
              <p
                className={`whitespace-pre-line opacity-90 ${compact ? 'text-[10px] leading-snug' : 'text-xl md:text-3xl leading-relaxed'}`}
                style={{ color: textMain, fontFamily: fontStyle }}
              >
                {s.body}
              </p>
              {s.announcementDate && (
                <div className={`${compact ? 'text-[9px]' : 'text-base md:text-xl'} font-semibold`} style={{ color: accent }}>
                  {s.announcementDate}
                </div>
              )}
            </div>
          </div>
        );
      }

      // classic_card default
      return (
        <div
          dir={isRtl ? 'rtl' : 'ltr'}
          className={`relative w-full h-full flex items-center justify-center ${compact ? 'p-4' : 'p-12 md:p-16'}`}
        >
          {s.imageUrl && (
            <img
              src={s.imageUrl}
              alt=""
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover opacity-30 pointer-events-none"
            />
          )}
          <div
            className={`relative z-10 max-w-4xl w-full rounded-2xl border backdrop-blur-md text-center ${
              compact ? 'p-3.5 space-y-1' : 'p-8 md:p-12 space-y-4'
            }`}
            style={{
              backgroundColor: 'rgba(20, 31, 61, 0.86)',
              borderColor: 'rgba(214, 181, 109, 0.35)',
            }}
          >
            {s.announcementDate && (
              <div
                className={`font-semibold tracking-wide ${compact ? 'text-[9px]' : 'text-sm md:text-base'}`}
                style={{ color: accent }}
              >
                {s.announcementDate}
              </div>
            )}
            <h2
              className={`font-bold ${compact ? 'text-sm' : 'text-3xl md:text-5xl'}`}
              style={{ color: textMain, fontFamily: fontStyle }}
            >
              {s.title}
            </h2>
            <p
              className={`whitespace-pre-line opacity-95 ${compact ? 'text-[10px] leading-snug line-clamp-3' : 'text-lg md:text-2xl leading-relaxed'}`}
              style={{ color: textMain, fontFamily: fontStyle }}
            >
              {s.body}
            </p>
          </div>
        </div>
      );
    }

    if (s.itemType === 'image' && s.imageUrl) {
      const fitMode = s.imageFit || theme.imageFit || 'contain';
      return (
        <div className="w-full h-full bg-black flex items-center justify-center">
          {imageError ? (
            <div className="text-center text-slate-400 px-6">
              <div className="text-sm font-medium">{s.title}</div>
              <div className="text-xs mt-1 opacity-75">Image unavailable</div>
            </div>
          ) : (
            <img
              src={s.imageUrl}
              alt={s.title}
              referrerPolicy="no-referrer"
              onError={() => setImageError(true)}
              className={`w-full h-full ${fitMode === 'cover' ? 'object-cover' : 'object-contain'}`}
            />
          )}
        </div>
      );
    }

    if (s.storageStatus === 'external_embed' && s.embedUrl) {
      const safeEmbed = sanitizeExternalHttpUrlForBrowser(s.embedUrl);
      const safeSource = sanitizeExternalHttpUrlForBrowser(s.sourceUrl);
      const providerLabel = (s.provider || 'external').replace(/_/g, ' ').toUpperCase();

      if (!safeEmbed) {
        return (
          <div className="w-full h-full bg-black flex flex-col items-center justify-center text-center px-6 gap-2 text-slate-300">
            <div className="text-base font-semibold">{s.title}</div>
            <div className="text-xs text-slate-400">External embed link is unavailable or invalid.</div>
          </div>
        );
      }

      if (compact) {
        const badge = compatibilityBadgeMeta(s.compatibilityStatus, 'en');
        return (
          <div className="relative w-full h-full bg-[#090D18] flex items-center justify-center overflow-hidden">
            {s.imageUrl ? (
              <img
                src={s.imageUrl}
                alt={s.title}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover opacity-80"
              />
            ) : (
              <div className="text-center px-3 space-y-1">
                <div className="text-[10px] font-semibold tracking-wider text-[#D6B56D]">{providerLabel}</div>
                <div className="text-xs font-medium text-white line-clamp-2">{s.title}</div>
              </div>
            )}
            <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 to-transparent px-2.5 py-1.5 flex items-center justify-between text-[10px] text-slate-100">
              <span className="truncate">{s.title}</span>
              <span className={`px-1.5 py-0.5 rounded border font-semibold shrink-0 ms-1 ${badge.toneClass}`}>
                {providerLabel} · {badge.label}
              </span>
            </div>
          </div>
        );
      }

      return (
        <div className="relative w-full h-full bg-black flex items-center justify-center">
          <OfficialEmbedPlayer
            key={`sc-embed-${s.mediaId || s.providerContentId || s.id}`}
            mediaId={s.mediaId}
            title={s.title}
            provider={s.provider}
            providerContentId={s.providerContentId}
            playbackStrategy={s.playbackStrategy}
            compatibilityStatus={s.compatibilityStatus}
            embedUrl={safeEmbed}
            sourceUrl={safeSource || s.sourceUrl}
            thumbnailUrl={s.imageUrl}
            autoplay={Boolean(videoControl?.playing)}
            muted={Boolean(videoControl?.muted)}
            loop={Boolean(videoControl?.loop)}
            controlPlaying={videoControl?.playing}
            controlMuted={videoControl?.muted}
            controlVolume={videoControl?.volume}
            controlPlaybackRate={videoControl?.playbackRate}
            controlStopRequested={videoControl?.stopRequested}
            controlSeekSec={videoControl?.seekTargetSec}
            controlCommandSeq={videoControl?.commandSeq}
            hideChrome
            persistStatus
            onTelemetry={handleEmbedTelemetry}
          />
        </div>
      );
    }

    if (s.itemType === 'video' && s.videoUrl) {
      if (compact) {
        return (
          <div className="relative w-full h-full bg-black flex items-center justify-center">
            <video
              key={`compact-${s.videoUrl}`}
              src={s.videoUrl}
              poster={s.imageUrl || undefined}
              muted
              playsInline
              preload="metadata"
              className="w-full h-full object-contain"
            />
            <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent px-3 py-2 flex items-center justify-between text-[11px] text-slate-200">
              <span className="truncate">{s.title}</span>
              <span className="font-mono-tabular text-[#D6B56D]">
                {videoControl?.playing ? 'PLAYING' : 'PAUSED'}
              </span>
            </div>
          </div>
        );
      }

      return (
        <div className="relative w-full h-full bg-black flex items-center justify-center">
          {videoError ? (
            <div className="text-center text-slate-300 px-8 max-w-xl">
              <div className="text-lg font-semibold mb-2">{s.title}</div>
              <div className="text-sm text-slate-400">{videoError}</div>
            </div>
          ) : (
            <video
              key={s.videoUrl}
              ref={videoRef}
              src={s.videoUrl}
              poster={s.imageUrl || undefined}
              playsInline
              autoPlay={Boolean(videoControl?.playing)}
              muted={Boolean(videoControl?.muted)}
              loop={Boolean(videoControl?.loop)}
              preload="auto"
              onLoadStart={() => setVideoBuffering(true)}
              onCanPlay={() => setVideoBuffering(false)}
              onWaiting={() => setVideoBuffering(true)}
              onPlaying={() => {
                setVideoBuffering(false);
                onVideoTelemetry?.({ playing: true });
              }}
              onPause={() => onVideoTelemetry?.({ playing: false })}
              onEnded={() => onVideoTelemetry?.({ playing: false })}
              onLoadedMetadata={(e) => {
                const el = e.currentTarget;
                setVideoBuffering(false);
                if (videoControl) {
                  el.volume = Math.max(0, Math.min(1, videoControl.volume ?? 1));
                  el.muted = Boolean(videoControl.muted);
                  el.loop = Boolean(videoControl.loop);
                  if (videoControl.currentTimeSec > 0.5 && el.duration > videoControl.currentTimeSec) {
                    el.currentTime = videoControl.currentTimeSec;
                  }
                }
                onVideoTelemetry?.({ durationSec: el.duration || 0 });
              }}
              onTimeUpdate={(e) => {
                const now = Date.now();
                if (now - lastTelemetrySentRef.current >= 500) {
                  lastTelemetrySentRef.current = now;
                  onVideoTelemetry?.({
                    currentTimeSec: e.currentTarget.currentTime,
                    durationSec: e.currentTarget.duration || 0,
                    playing: !e.currentTarget.paused,
                  });
                }
              }}
              onError={() => {
                setVideoBuffering(false);
                setVideoError('تعذر تشغيل هذا الفيديو على المتصفح — تأكد من الصيغة (MP4 / WebM).');
              }}
              className="w-full h-full object-contain"
            >
              {s.subtitleUrl && (
                <track
                  ref={trackRef}
                  kind="subtitles"
                  src={s.subtitleUrl}
                  srcLang="ar"
                  label="Subtitles"
                  default
                />
              )}
            </video>
          )}
          {activeSubtitleText && !videoError && (
            <div
              data-testid="projector-subtitle-overlay"
              dir={/[\u0600-\u06FF]/.test(activeSubtitleText) ? 'rtl' : 'ltr'}
              className="pointer-events-none absolute bottom-10 inset-x-8 z-20 flex justify-center"
            >
              <span className="max-w-4xl whitespace-pre-line rounded-xl bg-black/80 px-5 py-2.5 text-center text-xl md:text-3xl font-semibold text-white shadow-2xl border border-white/15">
                {activeSubtitleText}
              </span>
            </div>
          )}
          {videoBuffering && !videoError && compact && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/30">
              <div className="w-8 h-8 rounded-full border-2 border-[#D6B56D] border-t-transparent animate-spin" />
            </div>
          )}
        </div>
      );
    }

    if (s.itemType === 'audio' && s.audioUrl) {
      const audioCoverBg = s.imageUrl || (hasBgImage ? theme.backgroundImage : '');
      return (
        <div
          className="relative w-full h-full flex flex-col items-center justify-center overflow-hidden"
          style={{ backgroundColor: theme.backgroundColor || '#101A38' }}
        >
          {audioCoverBg && (
            <img
              src={audioCoverBg}
              alt=""
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover pointer-events-none"
            />
          )}
          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              background: `radial-gradient(circle at center, rgba(6,9,16,${Math.max(
                0.25,
                overlayOp - 0.1
              )}) 0%, rgba(4,6,12,${Math.min(0.94, overlayOp + 0.36)}) 100%)`,
            }}
          />
          <div
            dir={s.direction === 'rtl' ? 'rtl' : 'ltr'}
            className={`relative z-10 max-w-4xl w-full text-center flex flex-col items-center ${
              compact ? 'px-4 py-3 gap-2' : 'px-10 py-8 gap-5'
            }`}
          >
            <div className="flex items-end justify-center gap-1.5 h-8" aria-hidden="true">
              {[0.45, 0.85, 0.6, 1, 0.7, 0.5].map((h, idx) => (
                <span
                  key={idx}
                  className={`w-1.5 rounded-full transition-all duration-300 ${
                    videoControl?.playing ? 'animate-pulse' : 'opacity-40'
                  }`}
                  style={{
                    backgroundColor: theme.accentColor || '#D6B56D',
                    height: `${Math.round(h * (compact ? 18 : 32))}px`,
                  }}
                />
              ))}
            </div>

            <div
              className={`font-semibold drop-shadow-[0_3px_14px_rgba(0,0,0,0.8)] ${
                compact ? 'text-base' : 'text-3xl md:text-5xl'
              }`}
              style={{
                color: theme.textColor || '#F8FAFC',
                fontFamily: resolveFontStyle(theme.fontFamily, s.direction),
              }}
            >
              {s.title}
            </div>

            {(s.artist || s.subtitle) && (
              <div
                className={`${compact ? 'text-[11px]' : 'text-base md:text-xl'} opacity-90`}
                style={{ color: theme.accentColor || '#D6B56D' }}
              >
                {s.artist || s.subtitle}
              </div>
            )}
          </div>
        </div>
      );
    }

    // Standard Bible / Hymn / Custom text slide
    const useMorph = effective.useMorphLayout && !compact;
    const isOpaqueSlideSurface =
      effective.type === 'push' ||
      effective.type === 'reveal' ||
      effective.type === 'wipe' ||
      effective.type === 'mask-reveal' ||
      effective.type === 'flip' ||
      effective.type === 'slide-left' ||
      effective.type === 'slide-right' ||
      effective.type === 'slide-up' ||
      effective.type === 'slide-down';

    const bodyLen = (s.body || '').length;
    const secondaryLen = (s.secondaryBody || '').length;
    const hasBilingual = Boolean(s.secondaryBody && s.secondaryBody.trim().length > 0);
    const totalLen = bodyLen + secondaryLen;
    const baseSize = theme.fontSize || 50;

    // Adaptive viewport-safe typography scaling so short verses fill the room and long passages never clip
    let adaptiveFontSize: string;
    if (compact) {
      const compactScale = totalLen > 320 ? 0.24 : totalLen > 180 ? 0.3 : 0.36;
      adaptiveFontSize = `${Math.max(11, Math.round(baseSize * compactScale))}px`;
    } else if (totalLen <= 95) {
      adaptiveFontSize = `clamp(28px, ${hasBilingual ? '4.2vw' : '5.2vw'}, ${Math.round(baseSize * (hasBilingual ? 0.96 : 1.12))}px)`;
    } else if (totalLen <= 210) {
      adaptiveFontSize = `clamp(22px, ${hasBilingual ? '3.1vw' : '3.8vw'}, ${Math.round(baseSize * (hasBilingual ? 0.8 : 0.94))}px)`;
    } else if (totalLen <= 380) {
      adaptiveFontSize = `clamp(18px, ${hasBilingual ? '2.4vw' : '2.9vw'}, ${Math.round(baseSize * 0.72)}px)`;
    } else if (totalLen <= 620) {
      adaptiveFontSize = `clamp(16px, 2.1vw, ${Math.round(baseSize * 0.58)}px)`;
    } else {
      adaptiveFontSize = `clamp(14px, 1.65vw, ${Math.round(baseSize * 0.46)}px)`;
    }

    const useSideBySideBilingual = !compact && hasBilingual && (bodyLen > 70 || secondaryLen > 70);

    return (
      <div
        className="relative w-full h-full flex flex-col justify-between overflow-hidden"
        style={
          isOpaqueSlideSurface
            ? { backgroundColor: theme.backgroundColor || '#101A38' }
            : undefined
        }
      >
        {isOpaqueSlideSurface && hasBgImage && (
          <img
            src={theme.backgroundImage}
            alt=""
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover pointer-events-none"
          />
        )}
        {isOpaqueSlideSurface && (
          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              background: `radial-gradient(circle at center, rgba(6,9,16,${Math.max(
                0.18,
                overlayOp - 0.16
              )}) 0%, rgba(4,6,12,${Math.min(0.92, overlayOp + 0.34)}) 100%)`,
            }}
          />
        )}

        <div
          dir={s.direction === 'rtl' ? 'rtl' : 'ltr'}
          className={`relative z-10 flex-1 min-h-0 flex flex-col ${textPositionClass} ${alignClass} ${
            compact ? 'px-4 py-2.5' : 'px-6 py-5 sm:px-10 sm:py-8 md:px-14 md:py-10'
          }`}
        >
          <motion.div
            layout={useMorph ? 'position' : false}
            layoutId={useMorph ? 'morph-text-plate' : undefined}
            className={`w-full ${compact ? 'max-w-full' : 'max-w-[94%]'} max-h-full flex flex-col ${alignClass} ${
              textBoxOpacity > 0
                ? compact
                  ? 'px-3.5 py-2.5 rounded-xl backdrop-blur-md border border-[rgba(214,181,109,0.18)]'
                  : 'px-7 py-5 md:px-11 md:py-8 rounded-2xl backdrop-blur-md border border-[rgba(214,181,109,0.18)] shadow-2xl'
                : ''
            }`}
            style={
              textBoxOpacity > 0
                ? { backgroundColor: `rgba(8, 12, 20, ${Math.min(0.85, textBoxOpacity)})` }
                : undefined
            }
          >
            {s.subtitle && (
              <motion.div
                layout={useMorph ? 'position' : false}
                layoutId={useMorph ? 'morph-slide-subtitle' : undefined}
                className={`${
                  compact ? 'text-[10px] mb-1' : 'text-sm md:text-xl mb-3'
                } font-semibold tracking-wide shrink-0`}
                style={{ color: theme.accentColor || '#D6B56D' }}
              >
                {s.subtitle}
              </motion.div>
            )}

            <div
              className={`w-full min-h-0 ${
                useSideBySideBilingual
                  ? 'grid grid-cols-1 md:grid-cols-2 gap-5 md:gap-8 items-center text-start'
                  : `flex flex-col ${alignClass}`
              }`}
            >
              <motion.div
                layout={useMorph ? 'position' : false}
                layoutId={useMorph ? 'morph-slide-body' : undefined}
                dir={s.direction === 'rtl' ? 'rtl' : 'ltr'}
                data-testid="projector-slide-body"
                className={`whitespace-pre-line break-words ${
                  s.direction === 'rtl' ? 'leading-[1.62]' : 'leading-[1.42]'
                } font-semibold drop-shadow-[0_3px_14px_rgba(0,0,0,0.75)] ${
                  useSideBySideBilingual ? 'md:border-e md:border-white/15 md:pe-7' : ''
                }`}
                style={{
                  color: theme.textColor || '#F8FAFC',
                  fontFamily: resolveFontStyle(theme.fontFamily, s.direction),
                  fontSize: adaptiveFontSize,
                }}
              >
                {s.body}
              </motion.div>

              {s.secondaryBody && (
                <motion.div
                  layout={useMorph ? 'position' : false}
                  layoutId={useMorph ? 'morph-slide-secondary' : undefined}
                  dir={/[\u0600-\u06FF]/.test(s.secondaryBody) ? 'rtl' : 'ltr'}
                  data-testid="projector-slide-secondary"
                  className={`whitespace-pre-line break-words opacity-92 drop-shadow-[0_2px_10px_rgba(0,0,0,0.75)] ${
                    useSideBySideBilingual ? '' : compact ? 'mt-2' : 'mt-4'
                  } ${
                    /[\u0600-\u06FF]/.test(s.secondaryBody) ? 'leading-[1.62]' : 'leading-[1.42]'
                  }`}
                  style={{
                    color: theme.textColor || '#E2E8F0',
                    fontFamily: resolveFontStyle(
                      theme.fontFamily,
                      /[\u0600-\u06FF]/.test(s.secondaryBody) ? 'rtl' : 'ltr'
                    ),
                    fontSize: useSideBySideBilingual
                      ? adaptiveFontSize
                      : compact
                      ? `${Math.max(10, Math.round(baseSize * 0.24))}px`
                      : `clamp(15px, 2.2vw, ${Math.round(baseSize * 0.62)}px)`,
                  }}
                >
                  {s.secondaryBody}
                </motion.div>
              )}
            </div>
          </motion.div>
        </div>

        {showRefBar && s.reference && (
          <motion.div
            layout={useMorph ? 'position' : false}
            layoutId={useMorph ? 'morph-slide-reference' : undefined}
            dir={s.direction === 'rtl' ? 'rtl' : 'ltr'}
            className={`relative z-10 shrink-0 flex items-center justify-between border-t border-[rgba(214,181,109,0.18)] bg-black/40 backdrop-blur-sm ${
              compact ? 'px-4 py-1 text-[9px]' : 'px-8 md:px-14 py-3 text-sm md:text-lg'
            }`}
          >
            <span className="font-medium text-slate-100 truncate">{s.reference}</span>
            {s.label && s.label !== s.reference && (
              <span className="text-xs md:text-sm opacity-80 truncate" style={{ color: theme.accentColor || '#D6B56D' }}>
                {s.label}
              </span>
            )}
          </motion.div>
        )}
      </div>
    );
  };

  return (
    <div
      data-testid="projector-canvas"
      data-screen-mode={isBlankScreen ? 'blank' : 'live'}
      data-frozen={isFrozen ? 'true' : 'false'}
      data-transition-type={effective.type}
      data-transition-duration={effective.durationMs}
      className={`relative w-full h-full ${ambientActive ? 'bg-transparent' : 'bg-black'} flex items-center justify-center overflow-hidden select-none`}
    >
      {persistentAudioElement}

      <div
        className={`relative overflow-hidden ${aspectFrameClass}`}
        style={{
          backgroundColor: ambientActive ? 'transparent' : theme.backgroundColor || '#101A38',
          perspective: animSpec.perspective ? `${animSpec.perspective}px` : undefined,
        }}
      >
        {/* Persistent Sanctuary Background Base (prevents flickering between text/worship slides) */}
        {!ambientActive && hasBgImage && (
          <img
            src={theme.backgroundImage}
            alt=""
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover pointer-events-none"
          />
        )}
        {!ambientActive && (
          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              background: `radial-gradient(circle at center, rgba(6,9,16,${Math.max(
                0.18,
                overlayOp - 0.16
              )}) 0%, rgba(4,6,12,${Math.min(0.92, overlayOp + 0.34)}) 100%)`,
            }}
          />
        )}

        {/* Unified Animated Foreground Stage */}
        {!isBlankScreen && slide ? (
          <AnimatePresence mode={effective.useMorphLayout ? 'popLayout' : 'sync'} initial={false}>
            <motion.div
              key={slideIdentityKey}
              initial={animSpec.initial}
              animate={animSpec.animate}
              exit={animSpec.exit}
              transition={animSpec.transition}
              style={{
                willChange: 'transform, opacity, filter, clip-path',
                backfaceVisibility: animSpec.perspective ? 'hidden' : undefined,
                transformStyle: animSpec.perspective ? 'preserve-3d' : undefined,
              }}
              className="absolute inset-0 w-full h-full"
            >
              {renderAnimatedSlideContent(slide)}
            </motion.div>
          </AnimatePresence>
        ) : (
          <div className="relative z-10 w-full h-full" />
        )}

        {/* Fade-Through-Black / Fade-Through-White Synchronized Stage Veil */}
        {!isBlankScreen && slide && effective.veilColor && effective.durationSec > 0 && transitionStep > 0 && (
          <motion.div
            key={`veil-${transitionStep}`}
            initial={{ opacity: 0 }}
            animate={{ opacity: [0, 1, 0] }}
            transition={{
              duration: effective.durationSec,
              times: [0, 0.5, 1],
              ease: 'easeInOut',
            }}
            className="absolute inset-0 z-30 pointer-events-none"
            style={{ backgroundColor: effective.veilColor }}
          />
        )}
      </div>
    </div>
  );
};
