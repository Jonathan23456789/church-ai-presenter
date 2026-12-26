import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  ExternalLink,
  Globe,
  RefreshCw,
  RotateCcw,
  WifiOff,
  ArrowLeft,
} from 'lucide-react';
import {
  clampPlaybackSpeed,
  classifyGenericMediaError,
  classifyYouTubeError,
  isTrustedEmbedOrigin,
  isTrustedEmbedUrl,
  OFFICIAL_EMBED_ALLOW_ATTR,
  resolvePlaybackPlan,
} from '../../shared/playbackEngine';
import { studioFetch } from '../../utils/studioApi';
import type {
  MediaCompatibilityStatus,
  MediaPlaybackErrorInfo,
  MediaPlaybackLifecycleState,
  MediaPlaybackTelemetry,
  MediaProviderId,
  PlaybackStrategy,
  UILanguage,
} from '../../shared/types';

// Minimal strongly-typed declarations for the official YouTube IFrame Player API
interface YTPlayerInstance {
  destroy: () => void;
  playVideo: () => void;
  pauseVideo: () => void;
  stopVideo: () => void;
  mute: () => void;
  unMute: () => void;
  isMuted: () => boolean;
  setVolume: (vol: number) => void;
  getVolume?: () => number;
  seekTo: (seconds: number, allowSeekAhead?: boolean) => void;
  setPlaybackRate?: (rate: number) => void;
  getPlaybackRate?: () => number;
  getAvailablePlaybackRates?: () => number[];
  getVideoLoadedFraction?: () => number;
  getCurrentTime: () => number;
  getDuration: () => number;
  getPlayerState: () => number;
  getIframe: () => HTMLIFrameElement;
}

interface YTNamespace {
  Player: new (
    element: HTMLElement,
    options: {
      width?: string | number;
      height?: string | number;
      videoId?: string;
      host?: string;
      playerVars?: Record<string, string | number>;
      events?: {
        onReady?: (event: { target: YTPlayerInstance }) => void;
        onStateChange?: (event: { target: YTPlayerInstance; data: number }) => void;
        onError?: (event: { target: YTPlayerInstance; data: number }) => void;
      };
    }
  ) => YTPlayerInstance;
  PlayerState?: {
    UNSTARTED: number;
    ENDED: number;
    PLAYING: number;
    PAUSED: number;
    BUFFERING: number;
    CUED: number;
  };
}

declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let ytApiPromise: Promise<YTNamespace> | null = null;

function loadYouTubeIframeApi(timeoutMs = 10000): Promise<YTNamespace> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Window unavailable'));
  }
  if (window.YT && typeof window.YT.Player === 'function') {
    return Promise.resolve(window.YT);
  }
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise<YTNamespace>((resolve, reject) => {
    let settled = false;
    const timer = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        ytApiPromise = null;
        reject(new Error('YouTube IFrame API load timed out'));
      }
    }, timeoutMs);

    const prevCallback = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      if (typeof prevCallback === 'function') {
        try {
          prevCallback();
        } catch {
          // ignore
        }
      }
      if (!settled && window.YT && typeof window.YT.Player === 'function') {
        settled = true;
        window.clearTimeout(timer);
        resolve(window.YT);
      }
    };

    const existingScript = document.querySelector<HTMLScriptElement>(
      'script[src="https://www.youtube.com/iframe_api"]'
    );
    if (!existingScript) {
      const script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      script.onerror = () => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          ytApiPromise = null;
          reject(new Error('Failed to load YouTube IFrame API script'));
        }
      };
      document.head.appendChild(script);
    }
  });

  return ytApiPromise;
}

export interface OfficialEmbedPlayerHandle {
  play: () => boolean;
  pause: () => boolean;
  stop: () => boolean;
  replay: () => boolean;
  seekTo: (seconds: number) => boolean;
  setVolume: (volume01: number) => boolean;
  setMuted: (muted: boolean) => boolean;
  setPlaybackRate: (rate: number) => boolean;
  getState: () => {
    ready: boolean;
    playing: boolean;
    currentTimeSec: number;
    durationSec: number;
    volume: number;
    muted: boolean;
    playbackRate: number;
    bufferedFraction: number;
  };
}

export interface OfficialEmbedPlayerProps {
  mediaId?: number;
  title: string;
  provider?: MediaProviderId;
  providerContentId?: string | null;
  playbackStrategy?: PlaybackStrategy;
  compatibilityStatus?: MediaCompatibilityStatus;
  embedUrl?: string | null;
  sourceUrl?: string | null;
  thumbnailUrl?: string | null;
  lang?: UILanguage;
  autoplay?: boolean;
  muted?: boolean;
  loop?: boolean;
  /** External playback commands from Projector sync */
  controlPlaying?: boolean;
  controlMuted?: boolean;
  controlVolume?: number;
  controlPlaybackRate?: number;
  controlStopRequested?: boolean;
  controlSeekSec?: number;
  controlCommandSeq?: number;
  /** Pure zero-chrome overlay behavior on audience /present display */
  hideChrome?: boolean;
  className?: string;
  onTelemetry?: (telemetry: MediaPlaybackTelemetry) => void;
  onBackToLibrary?: () => void;
  onExternalModeRequested?: (sourceUrl: string) => void;
  persistStatus?: boolean;
}

export const OfficialEmbedPlayer = forwardRef<OfficialEmbedPlayerHandle, OfficialEmbedPlayerProps>(({
  mediaId,
  title,
  provider = 'direct',
  providerContentId,
  playbackStrategy,
  compatibilityStatus,
  embedUrl,
  sourceUrl,
  thumbnailUrl,
  lang = 'en',
  autoplay = false,
  muted = false,
  loop = false,
  controlPlaying,
  controlMuted,
  controlVolume,
  controlPlaybackRate,
  controlStopRequested,
  controlSeekSec,
  controlCommandSeq,
  hideChrome = false,
  className = '',
  onTelemetry,
  onBackToLibrary,
  onExternalModeRequested,
  persistStatus = false,
}, ref) => {
  const isAr = lang === 'ar';
  const [lifecycle, setLifecycle] = useState<MediaPlaybackLifecycleState>('IDLE');
  const [errorInfo, setErrorInfo] = useState<MediaPlaybackErrorInfo | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const [rechecking, setRechecking] = useState(false);
  const [copied, setCopied] = useState(false);
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine !== false : true
  );
  const [playerInitialized, setPlayerInitialized] = useState(false);
  const [iframeLoaded, setIframeLoaded] = useState(false);
  const [usePlainFallbackIframe, setUsePlainFallbackIframe] = useState(false);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const ytMountRef = useRef<HTMLDivElement | null>(null);
  const ytPlayerRef = useRef<YTPlayerInstance | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const generationRef = useRef(0);
  const mountCountRef = useRef(0);
  const destroyCountRef = useRef(0);
  const lastSeqRef = useRef<number | undefined>(controlCommandSeq);
  const latestCommandSeqRef = useRef<number | undefined>(controlCommandSeq);
  const telemetryRef = useRef(onTelemetry);
  const playerInitializedRef = useRef(false);
  const iframeLoadedRef = useRef(false);
  const latestTitleRef = useRef(title);
  const initialAutoplayRef = useRef(autoplay);
  const initialMutedRef = useRef(muted);
  const prevSourceKeyRef = useRef<string | null>(null);
  const loopRef = useRef(loop);
  loopRef.current = loop;
  const prevAppliedCmdRef = useRef<{
    playing?: boolean;
    muted?: boolean;
    volume?: number;
    playbackRate?: number;
  }>({});

  telemetryRef.current = onTelemetry;
  playerInitializedRef.current = playerInitialized;
  iframeLoadedRef.current = iframeLoaded;
  latestTitleRef.current = title;
  latestCommandSeqRef.current = controlCommandSeq;

  const setDiagAttr = useCallback((name: string, value: string | number) => {
    const el = rootRef.current;
    if (el) {
      el.setAttribute(name, String(value));
    }
  }, []);

  const plan = useMemo(
    () =>
      resolvePlaybackPlan({
        provider,
        storageStatus: 'external_embed',
        playbackStrategy,
        compatibilityStatus,
        embedUrl,
        sourceUrl,
        thumbnailUrl,
        providerContentId,
        origin: typeof window !== 'undefined' ? window.location.origin : null,
      }),
    [provider, playbackStrategy, compatibilityStatus, embedUrl, sourceUrl, thumbnailUrl, providerContentId]
  );

  // Strict media identity key — NEVER includes autoplay, muted, title, compatibilityStatus, or live telemetry/controls
  const sourceIdentityKey = useMemo(
    () =>
      [
        plan.provider,
        plan.useOfficialYouTubeApi ? 'yt-api' : 'direct',
        plan.providerContentId || '',
        plan.playlistId || '',
        plan.useOfficialYouTubeApi ? '' : plan.embedUrl || '',
        isOnline ? 'online' : 'offline',
        usePlainFallbackIframe ? 'plain' : 'sdk',
        retryCount,
      ].join('|'),
    [
      plan.provider,
      plan.useOfficialYouTubeApi,
      plan.providerContentId,
      plan.playlistId,
      plan.embedUrl,
      isOnline,
      usePlainFallbackIframe,
      retryCount,
    ]
  );

  // Capture initial autoplay/muted only when media source identity changes
  if (prevSourceKeyRef.current !== sourceIdentityKey) {
    prevSourceKeyRef.current = sourceIdentityKey;
    initialAutoplayRef.current = autoplay;
    initialMutedRef.current = muted;
  }

  const planRef = useRef(plan);
  planRef.current = plan;

  const reportStatusToServer = useCallback(
    (payload: {
      compatibilityStatus?: MediaCompatibilityStatus;
      error?: MediaPlaybackErrorInfo | null;
      markPlayed?: boolean;
      clearError?: boolean;
    }) => {
      if (!persistStatus || !mediaId) return;
      studioFetch(`/api/media/${mediaId}/playback-status`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }).catch(() => {
        // Never break playback UI if telemetry persistence fails
      });
    },
    [persistStatus, mediaId]
  );

  const reportStatusRef = useRef(reportStatusToServer);
  reportStatusRef.current = reportStatusToServer;

  const emitTelemetry = useCallback(
    (
      nextLifecycle: MediaPlaybackLifecycleState,
      extra?: Partial<Omit<MediaPlaybackTelemetry, 'lifecycle' | 'provider' | 'strategy'>>
    ) => {
      setLifecycle(nextLifecycle);
      if (typeof extra?.playerInitialized === 'boolean') {
        playerInitializedRef.current = extra.playerInitialized;
      }
      if (typeof extra?.iframeLoaded === 'boolean') {
        iframeLoadedRef.current = extra.iframeLoaded;
      }
      telemetryRef.current?.({
        lifecycle: nextLifecycle,
        provider: planRef.current.provider,
        strategy: planRef.current.strategy,
        playerInitialized: extra?.playerInitialized ?? playerInitializedRef.current,
        iframeLoaded: extra?.iframeLoaded ?? iframeLoadedRef.current,
        currentTimeSec: extra?.currentTimeSec,
        durationSec: extra?.durationSec,
        volume: extra?.volume,
        muted: extra?.muted,
        lastEvent: extra?.lastEvent,
        error: extra?.error ?? null,
      });
      if (extra?.lastEvent) {
        setDiagAttr('data-last-yt-event', extra.lastEvent);
      }
      if (typeof extra?.currentTimeSec === 'number' && Number.isFinite(extra.currentTimeSec)) {
        setDiagAttr('data-current-time', extra.currentTimeSec.toFixed(2));
      }
      if (typeof extra?.durationSec === 'number' && Number.isFinite(extra.durationSec)) {
        setDiagAttr('data-duration', extra.durationSec.toFixed(2));
      }
    },
    [setDiagAttr]
  );

  // Track browser online/offline state for honest external embed handling
  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Validate trust & network state on source identity changes ONLY.
  // Never tears down an active player when DB compatibilityStatus updates or previously recorded a transient error.
  useEffect(() => {
    const activePlan = planRef.current;
    setErrorInfo(null);
    setPlayerInitialized(false);
    setIframeLoaded(false);

    if (!isOnline) {
      const err = classifyGenericMediaError('OFFLINE_EXTERNAL_MEDIA', activePlan.provider);
      setErrorInfo(err);
      emitTelemetry('BLOCKED', { error: err, lastEvent: 'offline' });
      return;
    }

    if (!activePlan.embedUrl || !isTrustedEmbedUrl(activePlan.embedUrl)) {
      const err = classifyGenericMediaError('UNTRUSTED_EMBED_URL', activePlan.provider);
      setErrorInfo(err);
      emitTelemetry('ERROR', { error: err, lastEvent: 'untrusted_embed_url' });
      return;
    }

    if (compatibilityStatus === 'EMBEDDING_DISABLED' && retryCount === 0) {
      const err =
        activePlan.provider === 'youtube'
          ? classifyYouTubeError(101)
          : classifyGenericMediaError('VIMEO_EMBED_RESTRICTED', activePlan.provider);
      setErrorInfo(err);
      emitTelemetry('BLOCKED', { error: err, lastEvent: 'stored_embedding_disabled' });
      return;
    }

    // Always allow live mounting attempt for YouTube/Vimeo even if a prior session recorded a transient error.
    emitTelemetry('LOADING', { lastEvent: 'loading_started', playerInitialized: false, iframeLoaded: false });
  }, [sourceIdentityKey, isOnline, emitTelemetry, compatibilityStatus, retryCount]);

  // Reset fallback iframe mode only when media source identity (not fallback toggle itself) changes
  const prevMediaCoreKeyRef = useRef<string | null>(null);
  const mediaCoreKey = `${plan.provider}|${plan.providerContentId || ''}|${plan.playlistId || ''}`;
  useEffect(() => {
    if (prevMediaCoreKeyRef.current !== null && prevMediaCoreKeyRef.current !== mediaCoreKey) {
      setUsePlainFallbackIframe(false);
    }
    prevMediaCoreKeyRef.current = mediaCoreKey;
  }, [mediaCoreKey]);

  const skipMountForStoredDisable = compatibilityStatus === 'EMBEDDING_DISABLED' && retryCount === 0;

  // Official YouTube IFrame Player API lifecycle — strictly keyed by sourceIdentityKey
  useEffect(() => {
    const activePlan = planRef.current;
    if (
      !activePlan.useOfficialYouTubeApi ||
      !isOnline ||
      !activePlan.embedUrl ||
      !isTrustedEmbedUrl(activePlan.embedUrl) ||
      usePlainFallbackIframe ||
      skipMountForStoredDisable
    ) {
      return;
    }

    const myGen = ++generationRef.current;
    let cancelled = false;
    let isReady = false;
    let initTimer: number | undefined;
    let progressTimer: number | undefined;
    let instanceOwned: YTPlayerInstance | null = null;

    const stopProgressTimer = () => {
      if (progressTimer !== undefined) {
        window.clearInterval(progressTimer);
        progressTimer = undefined;
      }
    };

    const startProgressTimer = (player: YTPlayerInstance) => {
      stopProgressTimer();
      progressTimer = window.setInterval(() => {
        if (cancelled || myGen !== generationRef.current) {
          stopProgressTimer();
          return;
        }
        const cur = safeCall(() => player.getCurrentTime());
        const dur = safeCall(() => player.getDuration());
        const st = safeCall(() => player.getPlayerState());
        const buf = safeCall(() => player.getVideoLoadedFraction?.());
        const rate = safeCall(() => player.getPlaybackRate?.());
        if (typeof st === 'number') setDiagAttr('data-player-state', st);
        if (typeof cur === 'number' && Number.isFinite(cur)) {
          setDiagAttr('data-current-time', cur.toFixed(2));
        }
        if (typeof dur === 'number' && Number.isFinite(dur) && dur > 0) {
          setDiagAttr('data-duration', dur.toFixed(2));
        }
        if (st === 1 && typeof cur === 'number' && Number.isFinite(cur)) {
          telemetryRef.current?.({
            lifecycle: 'PLAYING',
            provider: planRef.current.provider,
            strategy: planRef.current.strategy,
            playerInitialized: true,
            iframeLoaded: true,
            currentTimeSec: cur,
            durationSec: typeof dur === 'number' && Number.isFinite(dur) ? dur : 0,
            bufferedFraction: typeof buf === 'number' && Number.isFinite(buf) ? buf : undefined,
            playbackRate: typeof rate === 'number' && Number.isFinite(rate) ? rate : undefined,
            lastEvent: 'yt_time_tick',
            error: null,
          });
        }
      }, 1000);
    };

    const cleanupPlayer = () => {
      stopProgressTimer();
      if (initTimer !== undefined) {
        window.clearTimeout(initTimer);
        initTimer = undefined;
      }
      const target = instanceOwned || ytPlayerRef.current;
      if (target) {
        destroyCountRef.current += 1;
        setDiagAttr('data-destroy-count', destroyCountRef.current);
        setDiagAttr('data-last-yt-event', 'yt_destroy');
        try {
          target.destroy();
        } catch {
          // ignore
        }
        if (ytPlayerRef.current === target) {
          ytPlayerRef.current = null;
        }
        instanceOwned = null;
      }
    };

    const mountPlayer = async () => {
      const container = ytMountRef.current;
      if (!container) return;

      container.innerHTML = '';
      const playerHost = document.createElement('div');
      playerHost.className = 'w-full h-full';
      container.appendChild(playerHost);

      // Timeout safeguard if YouTube API fails to fire onReady for this generation
      initTimer = window.setTimeout(() => {
        if (!cancelled && myGen === generationRef.current && !isReady) {
          setUsePlainFallbackIframe(true);
        }
      }, 10000);

      try {
        const YT = await loadYouTubeIframeApi(9000);
        if (cancelled || myGen !== generationRef.current) return;

        const wantAutoplay = Boolean(initialAutoplayRef.current);
        const wantMuted = Boolean(initialMutedRef.current);

        const playerVars: Record<string, string | number> = {
          rel: 0,
          playsinline: 1,
          modestbranding: 1,
          enablejsapi: 1,
          origin: window.location.origin,
          autoplay: wantAutoplay ? 1 : 0,
          mute: wantMuted ? 1 : 0,
        };
        if (activePlan.playlistId) {
          playerVars.list = activePlan.playlistId;
          if (!activePlan.providerContentId || activePlan.providerContentId === activePlan.playlistId) {
            playerVars.listType = 'playlist';
          }
        }

        const videoId =
          activePlan.providerContentId && activePlan.providerContentId !== activePlan.playlistId
            ? activePlan.providerContentId
            : undefined;

        mountCountRef.current += 1;
        setDiagAttr('data-mount-count', mountCountRef.current);
        setDiagAttr('data-destroy-count', destroyCountRef.current);
        setDiagAttr('data-last-yt-event', 'yt_player_ctor');

        const instance = new YT.Player(playerHost, {
          width: '100%',
          height: '100%',
          videoId,
          host: 'https://www.youtube-nocookie.com',
          playerVars,
          events: {
            onReady: (ev) => {
              if (cancelled || myGen !== generationRef.current) return;
              isReady = true;
              if (initTimer !== undefined) {
                window.clearTimeout(initTimer);
                initTimer = undefined;
              }
              ytPlayerRef.current = ev.target;
              instanceOwned = ev.target;
              // Sync command sequence baseline so stale pre-mount commands do not disrupt newly mounted player
              lastSeqRef.current = latestCommandSeqRef.current;
              prevAppliedCmdRef.current = {
                playing: wantAutoplay,
                muted: wantMuted,
              };

              try {
                const iframe = ev.target.getIframe();
                if (iframe) {
                  iframe.setAttribute('title', latestTitleRef.current);
                  iframe.setAttribute('allow', OFFICIAL_EMBED_ALLOW_ATTR);
                  iframe.removeAttribute('allowfullscreen');
                  iframe.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
                  iframe.setAttribute('data-player-engine', 'youtube-iframe-api');
                  iframe.setAttribute('data-player-gen', String(myGen));
                  iframe.style.width = '100%';
                  iframe.style.height = '100%';
                  iframe.style.border = '0';
                }
              } catch {
                // ignore
              }
              setPlayerInitialized(true);
              setIframeLoaded(true);
              setErrorInfo(null);
              const durationSec = safeCall(() => ev.target.getDuration()) || 0;
              const playerState = safeCall(() => ev.target.getPlayerState());
              if (typeof playerState === 'number') setDiagAttr('data-player-state', playerState);
              emitTelemetry('READY', {
                playerInitialized: true,
                iframeLoaded: true,
                durationSec,
                lastEvent: 'yt_onReady',
              });
              if (wantMuted) {
                safeCall(() => ev.target.mute());
              }
              if (wantAutoplay) {
                safeCall(() => ev.target.playVideo());
              }
              reportStatusRef.current({
                compatibilityStatus: 'READY_TO_EMBED',
                clearError: true,
              });
            },
            onStateChange: (ev) => {
              if (cancelled || myGen !== generationRef.current) return;
              const code = ev.data;
              setDiagAttr('data-player-state', code);
              const currentTimeSec = safeCall(() => ev.target.getCurrentTime()) || 0;
              const durationSec = safeCall(() => ev.target.getDuration()) || 0;
              if (code === 1) {
                prevAppliedCmdRef.current.playing = true;
                startProgressTimer(ev.target);
                emitTelemetry('PLAYING', {
                  playerInitialized: true,
                  iframeLoaded: true,
                  currentTimeSec,
                  durationSec,
                  lastEvent: 'yt_playing',
                });
                reportStatusRef.current({ markPlayed: true, clearError: true });
              } else if (code === 2) {
                prevAppliedCmdRef.current.playing = false;
                stopProgressTimer();
                emitTelemetry('PAUSED', {
                  playerInitialized: true,
                  iframeLoaded: true,
                  currentTimeSec,
                  durationSec,
                  lastEvent: 'yt_paused',
                });
              } else if (code === 3) {
                emitTelemetry('BUFFERING', {
                  playerInitialized: true,
                  iframeLoaded: true,
                  currentTimeSec,
                  durationSec,
                  lastEvent: 'yt_buffering',
                });
              } else if (code === 0) {
                if (loopRef.current) {
                  safeCall(() => ev.target.seekTo(0, true));
                  safeCall(() => ev.target.playVideo());
                  return;
                }
                prevAppliedCmdRef.current.playing = false;
                stopProgressTimer();
                emitTelemetry('ENDED', {
                  playerInitialized: true,
                  iframeLoaded: true,
                  currentTimeSec,
                  durationSec,
                  lastEvent: 'yt_ended',
                });
              }
            },
            onError: (ev) => {
              if (cancelled || myGen !== generationRef.current) return;
              stopProgressTimer();
              if (initTimer !== undefined) {
                window.clearTimeout(initTimer);
                initTimer = undefined;
              }
              setDiagAttr('data-error-code', ev.data);
              const info = classifyYouTubeError(ev.data);
              setErrorInfo(info);
              emitTelemetry(
                ev.data === 101 || ev.data === 150 ? 'BLOCKED' : 'ERROR',
                {
                  playerInitialized: true,
                  iframeLoaded: true,
                  lastEvent: `yt_error_${ev.data}`,
                  error: info,
                }
              );
              // Do NOT permanently poison compatibility_status with EMBEDDING_DISABLED from a live client session
              // because error 150 can be transient, origin-specific, region-specific, or IP/bot-check related.
              reportStatusRef.current({
                compatibilityStatus:
                  ev.data === 101 || ev.data === 150 ? 'TEMPORARILY_UNAVAILABLE' : info.compatibilityStatus,
                error: info,
              });
            },
          },
        });
        instanceOwned = instance;
        ytPlayerRef.current = instance;
      } catch {
        if (cancelled || myGen !== generationRef.current) return;
        stopProgressTimer();
        if (initTimer !== undefined) {
          window.clearTimeout(initTimer);
          initTimer = undefined;
        }
        setUsePlainFallbackIframe(true);
      }
    };

    mountPlayer();

    return () => {
      cancelled = true;
      if (generationRef.current === myGen) {
        generationRef.current += 1;
      }
      cleanupPlayer();
    };
  }, [sourceIdentityKey, isOnline, usePlainFallbackIframe, skipMountForStoredDisable, emitTelemetry, setDiagAttr]);

  // Apply remote playback commands (play/pause/stop/mute/volume/speed/seek) to active YouTube player
  useEffect(() => {
    const player = ytPlayerRef.current;
    if (!player || !playerInitialized) return;
    if (controlCommandSeq === undefined || controlCommandSeq === lastSeqRef.current) return;
    lastSeqRef.current = controlCommandSeq;
    setDiagAttr('data-last-cmd-seq', controlCommandSeq);

    const prev = prevAppliedCmdRef.current;
    if (controlStopRequested) {
      prev.playing = false;
      safeCall(() => player.pauseVideo());
      safeCall(() => player.seekTo(0, true));
      emitTelemetry('PAUSED', {
        playerInitialized: true,
        iframeLoaded: true,
        currentTimeSec: 0,
        lastEvent: 'yt_stopped',
      });
      return;
    }
    if (typeof controlMuted === 'boolean' && controlMuted !== prev.muted) {
      prev.muted = controlMuted;
      safeCall(() => (controlMuted ? player.mute() : player.unMute()));
    }
    if (typeof controlVolume === 'number' && controlVolume !== prev.volume) {
      prev.volume = controlVolume;
      safeCall(() => player.setVolume(Math.max(0, Math.min(100, Math.round(controlVolume * 100)))));
    }
    if (typeof controlPlaybackRate === 'number' && controlPlaybackRate !== prev.playbackRate) {
      const clamped = clampPlaybackSpeed(controlPlaybackRate);
      prev.playbackRate = clamped;
      safeCall(() => player.setPlaybackRate?.(clamped));
    }
    if (typeof controlSeekSec === 'number' && controlSeekSec >= 0) {
      safeCall(() => player.seekTo(controlSeekSec, true));
    }
    if (typeof controlPlaying === 'boolean' && controlPlaying !== prev.playing) {
      prev.playing = controlPlaying;
      safeCall(() => (controlPlaying ? player.playVideo() : player.pauseVideo()));
    }
  }, [
    controlCommandSeq,
    controlPlaying,
    controlMuted,
    controlVolume,
    controlPlaybackRate,
    controlStopRequested,
    controlSeekSec,
    playerInitialized,
    emitTelemetry,
    setDiagAttr,
  ]);

  // Imperative handle for custom Churchly video control bars (NEVER triggers remount/destroy)
  useImperativeHandle(
    ref,
    () => ({
      play: () => {
        const p = ytPlayerRef.current;
        if (!p || !playerInitializedRef.current) return false;
        prevAppliedCmdRef.current.playing = true;
        safeCall(() => p.playVideo());
        return true;
      },
      pause: () => {
        const p = ytPlayerRef.current;
        if (!p || !playerInitializedRef.current) return false;
        prevAppliedCmdRef.current.playing = false;
        safeCall(() => p.pauseVideo());
        return true;
      },
      stop: () => {
        const p = ytPlayerRef.current;
        if (!p || !playerInitializedRef.current) return false;
        prevAppliedCmdRef.current.playing = false;
        safeCall(() => p.pauseVideo());
        safeCall(() => p.seekTo(0, true));
        emitTelemetry('PAUSED', {
          playerInitialized: true,
          iframeLoaded: true,
          currentTimeSec: 0,
          lastEvent: 'yt_stopped',
        });
        return true;
      },
      replay: () => {
        const p = ytPlayerRef.current;
        if (!p || !playerInitializedRef.current) return false;
        prevAppliedCmdRef.current.playing = true;
        safeCall(() => p.seekTo(0, true));
        safeCall(() => p.playVideo());
        return true;
      },
      seekTo: (seconds: number) => {
        const p = ytPlayerRef.current;
        if (!p || !playerInitializedRef.current || !Number.isFinite(seconds)) return false;
        const dur = safeCall(() => p.getDuration()) || Infinity;
        const target = Math.max(0, Math.min(dur, seconds));
        safeCall(() => p.seekTo(target, true));
        setDiagAttr('data-current-time', target.toFixed(2));
        return true;
      },
      setVolume: (volume01: number) => {
        const p = ytPlayerRef.current;
        if (!p || !playerInitializedRef.current || !Number.isFinite(volume01)) return false;
        const clamped = Math.max(0, Math.min(1, volume01));
        prevAppliedCmdRef.current.volume = clamped;
        safeCall(() => p.setVolume(Math.round(clamped * 100)));
        if (clamped === 0) {
          prevAppliedCmdRef.current.muted = true;
          safeCall(() => p.mute());
        } else if (prevAppliedCmdRef.current.muted) {
          prevAppliedCmdRef.current.muted = false;
          safeCall(() => p.unMute());
        }
        return true;
      },
      setMuted: (nextMuted: boolean) => {
        const p = ytPlayerRef.current;
        if (!p || !playerInitializedRef.current) return false;
        prevAppliedCmdRef.current.muted = nextMuted;
        safeCall(() => (nextMuted ? p.mute() : p.unMute()));
        return true;
      },
      setPlaybackRate: (rate: number) => {
        const p = ytPlayerRef.current;
        if (!p || !playerInitializedRef.current || !p.setPlaybackRate) return false;
        const clamped = clampPlaybackSpeed(rate);
        prevAppliedCmdRef.current.playbackRate = clamped;
        safeCall(() => p.setPlaybackRate?.(clamped));
        return true;
      },
      getState: () => {
        const p = ytPlayerRef.current;
        if (!p || !playerInitializedRef.current) {
          return {
            ready: false,
            playing: false,
            currentTimeSec: 0,
            durationSec: 0,
            volume: 1,
            muted: false,
            playbackRate: 1,
            bufferedFraction: 0,
          };
        }
        const st = safeCall(() => p.getPlayerState()) ?? -1;
        const vol100 = safeCall(() => p.getVolume?.());
        return {
          ready: true,
          playing: st === 1,
          currentTimeSec: safeCall(() => p.getCurrentTime()) || 0,
          durationSec: safeCall(() => p.getDuration()) || 0,
          volume: typeof vol100 === 'number' ? Math.max(0, Math.min(1, vol100 / 100)) : 1,
          muted: Boolean(safeCall(() => p.isMuted())),
          playbackRate: safeCall(() => p.getPlaybackRate?.()) || 1,
          bufferedFraction: safeCall(() => p.getVideoLoadedFraction?.()) || 0,
        };
      },
    }),
    [emitTelemetry, setDiagAttr]
  );

  // Strict origin-validated postMessage listener for Vimeo embeds (NEVER wildcard '*')
  useEffect(() => {
    if (!plan.useVimeoPostMessage || !isOnline) return;

    const handleMessage = (event: MessageEvent) => {
      if (!isTrustedEmbedOrigin(event.origin, 'vimeo')) return;
      let data: Record<string, unknown> | null = null;
      if (typeof event.data === 'string') {
        try {
          data = JSON.parse(event.data) as Record<string, unknown>;
        } catch {
          return;
        }
      } else if (event.data && typeof event.data === 'object') {
        data = event.data as Record<string, unknown>;
      }
      if (!data) return;

      const evName = String(data.event || data.method || '');
      if (evName === 'ready') {
        setPlayerInitialized(true);
        emitTelemetry('READY', { playerInitialized: true, iframeLoaded: true, lastEvent: 'vimeo_ready' });
        reportStatusToServer({ compatibilityStatus: 'READY_TO_EMBED', clearError: true });
      } else if (evName === 'play') {
        emitTelemetry('PLAYING', { playerInitialized: true, iframeLoaded: true, lastEvent: 'vimeo_play' });
        reportStatusToServer({ markPlayed: true, clearError: true });
      } else if (evName === 'pause') {
        emitTelemetry('PAUSED', { playerInitialized: true, iframeLoaded: true, lastEvent: 'vimeo_pause' });
      } else if (evName === 'ended' || evName === 'finish') {
        emitTelemetry('ENDED', { playerInitialized: true, iframeLoaded: true, lastEvent: 'vimeo_ended' });
      } else if (evName === 'error') {
        const info = classifyGenericMediaError('VIMEO_EMBED_RESTRICTED', 'vimeo');
        setErrorInfo(info);
        emitTelemetry('ERROR', { playerInitialized: true, iframeLoaded: true, lastEvent: 'vimeo_error', error: info });
        reportStatusToServer({ compatibilityStatus: info.compatibilityStatus, error: info });
      }
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [plan.useVimeoPostMessage, isOnline, emitTelemetry, reportStatusToServer]);

  const handleRetry = () => {
    setErrorInfo(null);
    setUsePlainFallbackIframe(false);
    setRetryCount((c) => c + 1);
  };

  const handleRecheck = async () => {
    if (!mediaId) {
      handleRetry();
      return;
    }
    setRechecking(true);
    try {
      const data = await studioFetch<{
        item?: { compatibility_status?: string };
        analysis?: { compatibilityStatus?: string };
      }>(`/api/media/${mediaId}/recheck`, { method: 'POST' });
      const nextStatus = data?.item?.compatibility_status || data?.analysis?.compatibilityStatus;
      if (nextStatus === 'READY_TO_EMBED') {
        setErrorInfo(null);
        setRetryCount((c) => c + 1);
      }
    } catch {
      // ignore transient recheck error
    } finally {
      setRechecking(false);
    }
  };

  const handleCopyLink = () => {
    const link = plan.sourceUrl || sourceUrl || plan.embedUrl || '';
    if (!link) return;
    navigator.clipboard?.writeText(link).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const handleOpenExternal = () => {
    const link = plan.sourceUrl || sourceUrl;
    if (!link) return;
    if (onExternalModeRequested) {
      onExternalModeRequested(link);
      return;
    }
    const a = document.createElement('a');
    a.href = link;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.click();
  };

  const showFallback = Boolean(errorInfo);
  const openSourceLabel =
    plan.provider === 'youtube'
      ? isAr
        ? 'فتح على YouTube'
        : 'Open on YouTube'
      : isAr
      ? `فتح على ${plan.providerLabel}`
      : `Open on ${plan.providerLabel}`;

  // Update iframe title attribute in place without remounting player
  useEffect(() => {
    const player = ytPlayerRef.current;
    if (!player || !playerInitialized) return;
    safeCall(() => {
      const iframe = player.getIframe();
      if (iframe) iframe.setAttribute('title', title);
    });
  }, [title, playerInitialized]);

  return (
    <div
      ref={rootRef}
      className={`relative w-full h-full bg-[#090D18] overflow-hidden ${className}`}
      data-testid="official-embed-player"
      data-provider={plan.provider}
      data-strategy={plan.strategy}
      data-lifecycle={lifecycle}
      data-player-initialized={playerInitialized ? 'true' : 'false'}
      data-mount-count={mountCountRef.current}
      data-destroy-count={destroyCountRef.current}
    >
      {/* YouTube Official IFrame Player API mount node */}
      {!showFallback && plan.useOfficialYouTubeApi && !usePlainFallbackIframe && (
        <div ref={ytMountRef} className="w-full h-full bg-black" />
      )}

      {/* Direct official embed iframe for Vimeo, Facebook, Google Slides, Google Drive, or YouTube API fallback */}
      {!showFallback &&
        plan.embedUrl &&
        isTrustedEmbedUrl(plan.embedUrl) &&
        (!plan.useOfficialYouTubeApi || usePlainFallbackIframe) && (
          <iframe
            ref={iframeRef}
            key={`${plan.embedUrl}-${retryCount}`}
            src={plan.embedUrl}
            title={title}
            sandbox={plan.sandbox}
            allow={OFFICIAL_EMBED_ALLOW_ATTR}
            referrerPolicy="strict-origin-when-cross-origin"
            data-player-engine={usePlainFallbackIframe ? 'youtube-direct-embed' : `${plan.provider}-embed`}
            onLoad={() => {
              setIframeLoaded(true);
              if (lifecycle === 'LOADING' || lifecycle === 'IDLE') {
                emitTelemetry('READY', {
                  iframeLoaded: true,
                  playerInitialized: plan.useVimeoPostMessage ? playerInitialized : true,
                  lastEvent: 'iframe_loaded',
                });
              }
            }}
            onError={() => {
              const err = classifyGenericMediaError('PLAYER_INITIALIZATION_FAILED', plan.provider);
              setErrorInfo(err);
              emitTelemetry('ERROR', { error: err, lastEvent: 'iframe_error' });
            }}
            className="w-full h-full border-0 bg-black"
          />
        )}

      {/* Calm dark poster while player initializes */}
      {!showFallback && !iframeLoaded && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#141E28] text-[#F2F7FB] pointer-events-none z-10">
          {plan.thumbnailUrl && (
            <img
              src={plan.thumbnailUrl}
              alt=""
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover opacity-30"
            />
          )}
          <div className="relative z-10 flex flex-col items-center gap-2.5 px-4 text-center">
            <Globe className="w-8 h-8 text-[#65D5CB] animate-pulse" />
            <span className="text-xs font-medium tracking-wide">
              {isAr
                ? `جاري تحميل مشغل ${plan.providerLabel} الرسمي...`
                : `Loading official ${plan.providerLabel} player...`}
            </span>
          </div>
        </div>
      )}

      {/* Subtle status indicator for operator views (never shown on pure Projector /present output when healthy) */}
      {!showFallback && !hideChrome && (
        <div className="pointer-events-none absolute top-3 end-3 z-20 px-2.5 py-1 rounded-md bg-[#141E28]/85 border border-[rgba(101,213,203,0.22)] text-[10px] font-semibold tracking-wider text-[#F2F7FB] backdrop-blur-sm flex items-center gap-1.5">
          <span
            className={`w-1.5 h-1.5 rounded-full ${
              lifecycle === 'PLAYING'
                ? 'bg-[#20B8B0]'
                : lifecycle === 'READY' || lifecycle === 'PAUSED'
                ? 'bg-[#F2A65A]'
                : lifecycle === 'BUFFERING' || lifecycle === 'LOADING'
                ? 'bg-[#65D5CB] animate-pulse'
                : 'bg-[#8CA4B8]'
            }`}
          />
          <span>
            {plan.providerLabel.toUpperCase()} · {lifecycle}
          </span>
        </div>
      )}

      {/* Clean recovery fallback UI (replaces harsh browser error screens) */}
      {showFallback && errorInfo && (
        <div
          data-testid="embed-player-fallback"
          data-error-code={errorInfo.code}
          dir={isAr ? 'rtl' : 'ltr'}
          className="absolute inset-0 z-30 flex items-center justify-center bg-[#141E28] p-6"
        >
          {plan.thumbnailUrl && (
            <img
              src={plan.thumbnailUrl}
              alt=""
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover opacity-15 blur-sm"
            />
          )}
          <div className="relative z-10 max-w-lg w-full rounded-2xl border border-[rgba(101,213,203,0.24)] bg-[#202D3A]/95 p-6 text-center shadow-2xl space-y-4">
            <div className="w-12 h-12 mx-auto rounded-full bg-[#F2A65A]/15 border border-[#F2A65A]/40 flex items-center justify-center text-[#F2A65A]">
              {errorInfo.code === 'OFFLINE_EXTERNAL_MEDIA' ? (
                <WifiOff className="w-6 h-6" />
              ) : (
                <AlertTriangle className="w-6 h-6" />
              )}
            </div>

            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#65D5CB]">
                {plan.providerLabel}
              </div>
              <h3 className="text-base font-bold text-white">
                {isAr ? errorInfo.titleAr : errorInfo.titleEn}
              </h3>
              <p className="text-xs leading-relaxed text-slate-300">
                {isAr ? errorInfo.messageAr : errorInfo.messageEn}
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              {errorInfo.retryable && (
                <button
                  type="button"
                  onClick={handleRetry}
                  className="studio-btn-primary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>{isAr ? 'إعادة المحاولة' : 'Retry Playback'}</span>
                </button>
              )}

              {mediaId && errorInfo.suggestedActions.includes('recheck') && (
                <button
                  type="button"
                  onClick={handleRecheck}
                  disabled={rechecking}
                  className="studio-btn-secondary inline-flex items-center gap-1.5 px-3 py-2 text-xs rounded-lg"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${rechecking ? 'animate-spin' : ''}`} />
                  <span>{isAr ? 'إعادة الفحص' : 'Recheck Availability'}</span>
                </button>
              )}

              {plan.sourceUrl && (
                <button
                  type="button"
                  onClick={handleOpenExternal}
                  className="studio-btn-secondary inline-flex items-center gap-1.5 px-3 py-2 text-xs rounded-lg text-[var(--accent-ink)]"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>{openSourceLabel}</span>
                </button>
              )}

              {plan.sourceUrl && (
                <button
                  type="button"
                  onClick={handleCopyLink}
                  className="studio-btn-secondary inline-flex items-center gap-1.5 px-3 py-2 text-xs rounded-lg"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-[#20B8B0]" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copied ? (isAr ? 'تم النسخ' : 'Copied') : isAr ? 'نسخ الرابط' : 'Copy Original Link'}</span>
                </button>
              )}

              {onBackToLibrary && (
                <button
                  type="button"
                  onClick={onBackToLibrary}
                  className="studio-btn-secondary inline-flex items-center gap-1.5 px-3 py-2 text-xs rounded-lg"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>{isAr ? 'العودة للمكتبة' : 'Return to Library'}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
});

OfficialEmbedPlayer.displayName = 'OfficialEmbedPlayer';

function safeCall<T>(fn: () => T): T | undefined {
  try {
    return fn();
  } catch {
    return undefined;
  }
}
