// © 2026 Jonathan. All Rights Reserved.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Camera,
  CircleDot,
  Image as ImageIcon,
  Layers,
  LayoutGrid,
  Pause,
  Play,
  Radio,
  Shield,
  ShieldAlert,
  Sliders,
  Sparkles,
  Square,
  Wifi,
} from 'lucide-react';
import type {
  AudioChannelKind,
  AudioChannelPresetType,
  AudioChannelState,
  BroadcastAudioPreset,
  BroadcastLogoConfig,
  BroadcastPermissionAction,
  BroadcastRoleKey,
  BroadcastScene,
  LowerThirdGraphic,
  MultiviewConfig,
  PreviewProgramSettings,
  SceneConfig,
  SceneLayoutType,
  StreamHealthTelemetry,
  StreamPlatform,
  StudioEncoderSettings,
  StudioFps,
  StudioOverviewPayload,
  StudioPreflightResult,
  StudioRecordingSettings,
  StudioResolution,
  StudioStorageStats,
  StudioTransitionType,
} from '../../shared/studioTypes';
import {
  DEFAULT_ENCODER_SETTINGS,
  DEFAULT_LOGO_CONFIG,
  DEFAULT_LOWER_THIRD,
  DEFAULT_PREVIEW_PROGRAM_SETTINGS,
  DEFAULT_RECORDING_SETTINGS,
  applyAudioChannelPreset,
  buildDefaultAudioChannels,
  buildDefaultMultiviewConfig,
  formatStudioClock,
  parseResolutionDimensions,
  shouldShowOverlayForScene,
} from '../../shared/studioUtils';
import type { MediaItem, PresentationState, UILanguage } from '../../shared/types';
import { StudioAudioMixer } from '../../utils/studioAudioMixer';
import { ensureStudioServerSession, loadSavedStudioActor, studioFetch, type StudioActorSession } from '../../utils/studioApi';
import {
  compositeProgramFrame,
  getCachedStudioImage,
  renderPresentationSlideToCanvas,
  type StudioDrawableSource,
} from '../../utils/studioSlideRenderer';
import { AnimatedModal, AnimatedTabBar, LiveBeacon, SectionTransition } from '../ui/MotionPrimitives';
import { useToast } from '../ui/ToastProvider';
import { StudioMonitorsAndSwitcher } from '../studio/StudioMonitorsAndSwitcher';
import { StudioMultiviewTab } from '../studio/StudioMultiviewTab';
import { StudioInputsAndMixer, type CameraSlotState } from '../studio/StudioInputsAndMixer';
import { StudioLogoTab } from '../studio/StudioLogoTab';
import { StudioGraphicsEditorTab } from '../studio/StudioGraphicsEditorTab';
import { StudioDestinationsAndEncoderTab } from '../studio/StudioDestinationsAndEncoderTab';
import { StudioRecordingsAndMonitorTab } from '../studio/StudioRecordingsAndMonitorTab';
import { StudioPermissionsTab } from '../studio/StudioPermissionsTab';
import { StudioProductionOsTab } from '../studio/StudioProductionOsTab';

export type StudioTabKey =
  | 'switcher'
  | 'multiview'
  | 'inputs'
  | 'logo'
  | 'graphics'
  | 'destinations'
  | 'recordings'
  | 'production_os'
  | 'permissions';

interface LiveStudioSectionProps {
  lang: UILanguage;
  state: PresentationState;
  onNext: () => void;
  onPrev: () => void;
  onUpdateControls: (updates: Record<string, unknown>) => Promise<void>;
  onOpenProjector: () => void;
}

const INITIAL_HEALTH: StreamHealthTelemetry = {
  streamStatus: 'idle',
  recordingStatus: 'idle',
  sessionId: null,
  startedAt: null,
  elapsedSec: 0,
  recordingStartedAt: null,
  recordingElapsedSec: 0,
  bitrateKbps: 0,
  targetBitrateKbps: 3000,
  encodedFps: 0,
  targetFps: 30,
  droppedFrames: 0,
  totalFrames: 0,
  bytesSent: 0,
  networkQuality: 'offline',
  ffmpegAvailable: true,
  ffmpegVersion: '',
  activeDestinations: [],
  lastError: '',
  warnings: [],
};

const INITIAL_STORAGE_STATS: StudioStorageStats = {
  recordingsDir: '',
  totalFiles: 0,
  recordingsBytes: 0,
  diskFreeBytes: 0,
  diskTotalBytes: 0,
};

const INITIAL_CAMERA_SLOTS: CameraSlotState[] = [
  { id: 'camera-1', labelEn: 'Camera 1 (Main)', labelAr: 'كاميرا ١ (الرئيسية)', deviceId: '', active: false, synthetic: false, error: '' },
  { id: 'camera-2', labelEn: 'Camera 2 (Pulpit)', labelAr: 'كاميرا ٢ (المنبر)', deviceId: '', active: false, synthetic: false, error: '' },
  { id: 'camera-3', labelEn: 'Camera 3 (Choir)', labelAr: 'كاميرا ٣ (التسبيح)', deviceId: '', active: false, synthetic: false, error: '' },
];

function pickSupportedRecorderMime(): string {
  const candidates = [
    'video/webm;codecs=vp8,opus',
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=h264,opus',
    'video/webm',
  ];
  for (const mime of candidates) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return '';
}

function buildQuickSourceSceneConfig(sourceId: string): SceneConfig {
  if (sourceId === 'black') {
    return { layout: 'black_standby', primarySourceId: 'black' };
  }
  if (sourceId === 'presentation-live') {
    return { layout: 'full_presentation', primarySourceId: 'presentation-live' };
  }
  if (sourceId === 'poster-1') {
    return { layout: 'poster_standby', primarySourceId: 'poster-1' };
  }
  if (sourceId === 'video-1') {
    return { layout: 'video_playback', primarySourceId: 'video-1' };
  }
  return { layout: 'full_camera', primarySourceId: sourceId };
}

export const LiveStudioSection: React.FC<LiveStudioSectionProps> = ({
  lang,
  state,
  onNext,
  onPrev,
  onUpdateControls,
  onOpenProjector,
}) => {
  const isAr = lang === 'ar';
  const { pushToast } = useToast();
  const toast = useMemo(
    () => ({
      success: (msg: string) => pushToast(msg, 'success'),
      error: (msg: string) => pushToast(msg, 'error'),
      info: (msg: string) => pushToast(msg, 'info'),
    }),
    [pushToast]
  );

  const [activeTab, setActiveTab] = useState<StudioTabKey>('switcher');
  const [actor, setActor] = useState<StudioActorSession>(() => loadSavedStudioActor());
  const [overview, setOverview] = useState<StudioOverviewPayload | null>(null);
  const [health, setHealth] = useState<StreamHealthTelemetry>(INITIAL_HEALTH);
  const [preflight, setPreflight] = useState<StudioPreflightResult | null>(null);
  const [mediaItems, setMediaItems] = useState<MediaItem[]>([]);

  // Preview -> Program Switcher state & overrides
  const [previewSceneId, setPreviewSceneId] = useState<number>(2);
  const [programSceneId, setProgramSceneId] = useState<number>(1);
  const [previewSceneOverride, setPreviewSceneOverride] = useState<SceneConfig | null>(null);
  const [programSceneOverride, setProgramSceneOverride] = useState<SceneConfig | null>(null);
  const [previewProgramSettings, setPreviewProgramSettings] = useState<PreviewProgramSettings>(
    DEFAULT_PREVIEW_PROGRAM_SETTINGS
  );
  const [fadeToBlackActive, setFadeToBlackActive] = useState(false);
  const [transitionInProgress, setTransitionInProgress] = useState(false);
  const [pendingProgramConfirm, setPendingProgramConfirm] = useState<{
    titleEn: string;
    titleAr: string;
    descEn: string;
    descAr: string;
    run: () => void;
  } | null>(null);

  const [broadcastTitle, setBroadcastTitle] = useState(
    isAr ? 'البث المباشر لخدمة الكنيسة' : 'Churchly Live Worship Service'
  );

  // Multiview & Storage Config
  const [multiviewConfig, setMultiviewConfig] = useState<MultiviewConfig>(() => buildDefaultMultiviewConfig());
  const [recordingSettings, setRecordingSettings] = useState<StudioRecordingSettings>(DEFAULT_RECORDING_SETTINGS);
  const [storageStats, setStorageStats] = useState<StudioStorageStats>(INITIAL_STORAGE_STATS);

  // Graphics state + undo/redo + auto-hide
  const [lowerThird, setLowerThird] = useState<LowerThirdGraphic>(DEFAULT_LOWER_THIRD);
  const [ltUndoStack, setLtUndoStack] = useState<LowerThirdGraphic[]>([]);
  const [ltRedoStack, setLtRedoStack] = useState<LowerThirdGraphic[]>([]);
  const [autoHideRemaining, setAutoHideRemaining] = useState<number | null>(null);
  const ltShownAtRef = useRef<number | null>(null);
  const ltAnimProgressRef = useRef<number>(0);

  // Logo & Encoder state
  const [logoConfig, setLogoConfig] = useState<BroadcastLogoConfig>(DEFAULT_LOGO_CONFIG);
  const [encoderSettings, setEncoderSettings] = useState<StudioEncoderSettings>(DEFAULT_ENCODER_SETTINGS);

  // Devices & Multi-Cam / Media Sources state
  const [videoDevices, setVideoDevices] = useState<MediaDeviceInfo[]>([]);
  const [audioDevices, setAudioDevices] = useState<MediaDeviceInfo[]>([]);
  const [cameraSlots, setCameraSlots] = useState<CameraSlotState[]>(INITIAL_CAMERA_SLOTS);
  const [screenActive, setScreenActive] = useState(false);
  const [screenError, setScreenError] = useState('');
  const [posterUrl, setPosterUrl] = useState('');
  const [videoClipUrl, setVideoClipUrl] = useState('');

  // Pro Audio Mixer state
  const [audioChannels, setAudioChannels] = useState<AudioChannelState[]>(() => buildDefaultAudioChannels());
  const [audioPresets, setAudioPresets] = useState<BroadcastAudioPreset[]>([]);

  // Independent Local Recording state
  const [recordingState, setRecordingState] = useState<'idle' | 'recording' | 'paused'>('idle');
  const [localRecordingSec, setLocalRecordingSec] = useState(0);
  const [estimatedRecordingBytes, setEstimatedRecordingBytes] = useState(0);
  const [recordingError, setRecordingError] = useState('');

  const supportedMimeLabel = useMemo(() => pickSupportedRecorderMime() || 'video/webm', []);

  // Refs for canvases, hardware streams, WebSocket & MediaRecorders
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const programCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const programOutputCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const presentationCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const transitionFromCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const scratchCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const camera1VideoRef = useRef<HTMLVideoElement | null>(null);
  const camera2VideoRef = useRef<HTMLVideoElement | null>(null);
  const camera3VideoRef = useRef<HTMLVideoElement | null>(null);
  const screenVideoRef = useRef<HTMLVideoElement | null>(null);
  const clipVideoRef = useRef<HTMLVideoElement | null>(null);
  const slideVideoRef = useRef<HTMLVideoElement | null>(null);

  const cameraStreamsRef = useRef<Record<string, MediaStream | null>>({});
  const screenStreamRef = useRef<MediaStream | null>(null);
  const audioChannelStreamsRef = useRef<Record<string, MediaStream | null>>({});
  const sourcesSnapshotRef = useRef<Map<string, StudioDrawableSource>>(new Map());

  const audioMixerRef = useRef<StudioAudioMixer | null>(null);
  const broadcastWsRef = useRef<WebSocket | null>(null);
  const streamRecorderRef = useRef<MediaRecorder | null>(null);
  const localRecorderRef = useRef<MediaRecorder | null>(null);

  // Chunked & Pausable Recording Refs
  const localRecActiveMsRef = useRef<number>(0);
  const localRecSegmentStartRef = useRef<number>(0);
  const localRecUploadIdRef = useRef<string>('');
  const localRecChunkIdxRef = useRef<number>(0);
  const localRecBufferRef = useRef<Blob[]>([]);
  const localRecBufferBytesRef = useRef<number>(0);
  const localRecLastFlushRef = useRef<number>(0);
  const localRecUploadChainRef = useRef<Promise<void>>(Promise.resolve());

  const transitionAnimRef = useRef<{
    active: boolean;
    type: StudioTransitionType;
    easing: PreviewProgramSettings['transitionEasing'];
    startMs: number;
    durationMs: number;
  }>({ active: false, type: 'crossfade', easing: 'ease-in-out', startMs: 0, durationMs: 500 });

  const fadeToBlackProgressRef = useRef<number>(0);
  const overviewLoadedRef = useRef(false);
  const ltSyncTimerRef = useRef<number | null>(null);
  const audioSyncTimerRef = useRef<number | null>(null);
  const pvwSettingsSyncTimerRef = useRef<number | null>(null);

  const getCameraVideoEl = (camId: CameraSlotState['id']) => {
    if (camId === 'camera-2') return camera2VideoRef.current;
    if (camId === 'camera-3') return camera3VideoRef.current;
    return camera1VideoRef.current;
  };

  const loadOverview = useCallback(
    async (forceSync = false) => {
      try {
        const data = await studioFetch<StudioOverviewPayload>('/api/studio/overview', {}, actor);
        setOverview(data);
        setHealth(data.health);
        setStorageStats(data.storageStats || INITIAL_STORAGE_STATS);
        setAudioPresets(data.audioPresets || []);

        if (!overviewLoadedRef.current || forceSync) {
          setLogoConfig(data.logoConfig);
          setEncoderSettings(data.encoderSettings);
          setLowerThird(data.activeLowerThird);
          setPreviewProgramSettings(data.previewProgramSettings || DEFAULT_PREVIEW_PROGRAM_SETTINGS);
          setMultiviewConfig(data.multiviewConfig || buildDefaultMultiviewConfig());
          setRecordingSettings(data.recordingSettings || DEFAULT_RECORDING_SETTINGS);
          if (Array.isArray(data.audioChannels) && data.audioChannels.length > 0) {
            setAudioChannels(data.audioChannels);
            audioMixerRef.current?.syncChannelConfigs(data.audioChannels);
          }
          ltAnimProgressRef.current = data.activeLowerThird.visible ? 1 : 0;
          overviewLoadedRef.current = true;
        }
        if (data.scenes.length > 0) {
          setProgramSceneId((prev) => (data.scenes.some((s) => s.id === prev) ? prev : data.scenes[0].id));
          setPreviewSceneId((prev) =>
            data.scenes.some((s) => s.id === prev) ? prev : data.scenes[1]?.id || data.scenes[0].id
          );
        }
      } catch (err) {
        toast.error((err as Error).message);
      }
    },
    [actor, toast]
  );

  const loadMediaLibrary = useCallback(async () => {
    try {
      const res = await fetch('/api/media');
      if (res.ok) {
        const items = (await res.json()) as MediaItem[];
        setMediaItems(items);
      }
    } catch {
      // ignore
    }
  }, []);

  const refreshDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      const vids = list.filter((d) => d.kind === 'videoinput');
      const auds = list.filter((d) => d.kind === 'audioinput');
      setVideoDevices(vids);
      setAudioDevices(auds);
      if (vids.length > 0) {
        setCameraSlots((prev) =>
          prev.map((slot, idx) => ({
            ...slot,
            deviceId: slot.deviceId || vids[idx]?.deviceId || vids[0]?.deviceId || '',
          }))
        );
      }
    } catch {
      // ignore restricted enumerateDevices errors
    }
  }, []);

  useEffect(() => {
    loadOverview(true);
  }, [loadOverview]);

  useEffect(() => {
    loadMediaLibrary();
    refreshDevices();
    navigator.mediaDevices?.addEventListener?.('devicechange', refreshDevices);
    return () => {
      navigator.mediaDevices?.removeEventListener?.('devicechange', refreshDevices);
      if (ltSyncTimerRef.current !== null) window.clearTimeout(ltSyncTimerRef.current);
      if (audioSyncTimerRef.current !== null) window.clearTimeout(audioSyncTimerRef.current);
      if (pvwSettingsSyncTimerRef.current !== null) window.clearTimeout(pvwSettingsSyncTimerRef.current);
    };
  }, [loadMediaLibrary, refreshDevices]);

  // WebSocket /ws/broadcast connection for live telemetry & chunk streaming (authenticated via automatic HttpOnly cookie)
  useEffect(() => {
    let cancelled = false;
    let ws: WebSocket | null = null;
    ensureStudioServerSession().then(() => {
      if (cancelled) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      ws = new WebSocket(`${protocol}//${window.location.host}/ws/broadcast`);
      broadcastWsRef.current = ws;
      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data));
          if (msg.type === 'studio:health' && msg.health) {
            setHealth(msg.health);
          }
        } catch {
          // ignore
        }
      };
    });
    return () => {
      cancelled = true;
      ws?.close();
      broadcastWsRef.current = null;
    };
  }, []);

  // Initialize offscreen canvases + AudioMixer + clean up media tracks on unmount
  useEffect(() => {
    programOutputCanvasRef.current = document.createElement('canvas');
    programOutputCanvasRef.current.width = 1280;
    programOutputCanvasRef.current.height = 720;
    presentationCanvasRef.current = document.createElement('canvas');
    presentationCanvasRef.current.width = 1280;
    presentationCanvasRef.current.height = 720;
    transitionFromCanvasRef.current = document.createElement('canvas');
    transitionFromCanvasRef.current.width = 1280;
    transitionFromCanvasRef.current.height = 720;
    scratchCanvasRef.current = document.createElement('canvas');
    scratchCanvasRef.current.width = 1280;
    scratchCanvasRef.current.height = 720;

    audioMixerRef.current = new StudioAudioMixer();

    return () => {
      Object.values(cameraStreamsRef.current).forEach((s) => s?.getTracks().forEach((t) => t.stop()));
      screenStreamRef.current?.getTracks().forEach((t) => t.stop());
      Object.values(audioChannelStreamsRef.current).forEach((s) => s?.getTracks().forEach((t) => t.stop()));
      if (streamRecorderRef.current && streamRecorderRef.current.state !== 'inactive') {
        streamRecorderRef.current.stop();
      }
      if (localRecorderRef.current && localRecorderRef.current.state !== 'inactive') {
        localRecorderRef.current.stop();
      }
      audioMixerRef.current?.dispose();
    };
  }, []);

  // Sync program canvas resolution to encoderSettings
  useEffect(() => {
    const { width, height } = parseResolutionDimensions(encoderSettings.resolution);
    if (programOutputCanvasRef.current) {
      programOutputCanvasRef.current.width = width;
      programOutputCanvasRef.current.height = height;
    }
    if (programCanvasRef.current) {
      programCanvasRef.current.width = width;
      programCanvasRef.current.height = height;
    }
    if (transitionFromCanvasRef.current) {
      transitionFromCanvasRef.current.width = width;
      transitionFromCanvasRef.current.height = height;
    }
    if (scratchCanvasRef.current) {
      scratchCanvasRef.current.width = width;
      scratchCanvasRef.current.height = height;
    }
  }, [encoderSettings.resolution]);

  // Bind media clip audio to mixer when videoClipUrl changes
  useEffect(() => {
    const el = clipVideoRef.current;
    if (!el) return;
    if (videoClipUrl) {
      el.src = videoClipUrl;
      el.loop = true;
      el.play().catch(() => {});
      audioMixerRef.current?.attachMediaElement('media', el);
    } else {
      el.pause();
      el.removeAttribute('src');
    }
  }, [videoClipUrl]);

  // Bind live Churchly video slide to hidden slideVideoRef when active slide is a video
  const activeSlide = state.slides[state.currentSlideIndex];
  useEffect(() => {
    const el = slideVideoRef.current;
    if (!el) return;
    if (activeSlide?.itemType === 'video' && activeSlide.videoUrl) {
      if (el.src !== new URL(activeSlide.videoUrl, window.location.origin).href) {
        el.src = activeSlide.videoUrl;
      }
      el.loop = Boolean(state.videoControl?.loop);
      if (state.videoControl?.playing) el.play().catch(() => {});
      else el.pause();
      audioMixerRef.current?.attachMediaElement('presentation', el);
    } else {
      el.pause();
    }
  }, [activeSlide?.itemType, activeSlide?.videoUrl, state.videoControl?.playing, state.videoControl?.loop]);

  // Compute current operator permissions
  const currentPermissions = useMemo<Record<BroadcastPermissionAction, boolean>>(() => {
    const found = overview?.roles.find((r) => r.role_key === actor.role);
    if (found) return found.permissions;
    return {
      manage_inputs: true,
      switch_scenes: true,
      edit_graphics: true,
      manage_logo: true,
      control_broadcast: true,
      manage_destinations: true,
      manage_recordings: true,
      manage_permissions: true,
    };
  }, [overview?.roles, actor.role]);

  const scenes = overview?.scenes || [];
  const previewScene = scenes.find((s) => s.id === previewSceneId) || scenes[0];
  const programScene = scenes.find((s) => s.id === programSceneId) || scenes[0];

  const getDrawableSourcesSnapshot = useCallback(() => {
    return sourcesSnapshotRef.current;
  }, []);

  // Live compositor loop reading from a single ref snapshot
  const loopStateRef = useRef({
    previewScene,
    programScene,
    previewSceneOverride,
    programSceneOverride,
    previewProgramSettings,
    fadeToBlackActive,
    state,
    logoConfig,
    lowerThird,
    encoderSettings,
    cameraSlots,
    screenActive,
    posterUrl,
    videoClipUrl,
    lang,
  });
  loopStateRef.current = {
    previewScene,
    programScene,
    previewSceneOverride,
    programSceneOverride,
    previewProgramSettings,
    fadeToBlackActive,
    state,
    logoConfig,
    lowerThird,
    encoderSettings,
    cameraSlots,
    screenActive,
    posterUrl,
    videoClipUrl,
    lang,
  };

  useEffect(() => {
    let rafId = 0;
    let lastDrawMs = 0;
    let lastSlideKey = '';
    let lastSlideRedrawMs = 0;
    let lastTransitionUiActive = false;

    const renderFrame = (nowMs: number) => {
      rafId = requestAnimationFrame(renderFrame);
      const snap = loopStateRef.current;
      const frameIntervalMs = 1000 / Math.max(24, snap.encoderSettings.fps || 30);
      if (nowMs - lastDrawMs < frameIntervalMs - 2) return;
      const dtMs = lastDrawMs > 0 ? Math.min(100, nowMs - lastDrawMs) : frameIntervalMs;
      lastDrawMs = nowMs;

      // Smooth lower-third entrance/exit progress
      const targetProgress = snap.lowerThird.visible ? 1 : 0;
      const step = 0.08;
      if (ltAnimProgressRef.current < targetProgress) {
        ltAnimProgressRef.current = Math.min(1, ltAnimProgressRef.current + step);
      } else if (ltAnimProgressRef.current > targetProgress) {
        ltAnimProgressRef.current = Math.max(0, ltAnimProgressRef.current - step);
      }

      // Smooth Fade-to-Black ramp
      const ftbDur = Math.max(120, snap.previewProgramSettings.fadeToBlackDurationMs || 650);
      const ftbStep = dtMs / ftbDur;
      if (snap.fadeToBlackActive) {
        fadeToBlackProgressRef.current = Math.min(1, fadeToBlackProgressRef.current + ftbStep);
      } else {
        fadeToBlackProgressRef.current = Math.max(0, fadeToBlackProgressRef.current - ftbStep);
      }

      // 1. Render Churchly Live Presentation Slide onto offscreen canvas (dirty-checked)
      const presCanvas = presentationCanvasRef.current;
      if (presCanvas) {
        const curSlide = snap.state.slides[snap.state.currentSlideIndex];
        const slideKey = `${snap.state.syncVersion}|${snap.state.currentSlideIndex}|${snap.state.isPresenting}|${snap.state.isBlackScreen}|${snap.state.isBlankScreen}|${curSlide?.id || ''}|${snap.lang}`;
        const isVideoSlide = curSlide?.itemType === 'video';
        if (isVideoSlide || slideKey !== lastSlideKey || nowMs - lastSlideRedrawMs > 1200) {
          const pCtx = presCanvas.getContext('2d');
          if (pCtx) {
            renderPresentationSlideToCanvas(pCtx, presCanvas.width, presCanvas.height, curSlide, snap.state.theme, {
              isPresenting: snap.state.isPresenting,
              isBlackScreen: snap.state.isBlackScreen,
              isBlankScreen: snap.state.isBlankScreen,
              activeVideoEl: slideVideoRef.current,
              lang: snap.lang,
            });
            lastSlideKey = slideKey;
            lastSlideRedrawMs = nowMs;
          }
        }
      }

      // 2. Build shared drawable sources map (Camera 1-3, Screen, Slides, Poster, Video, Black)
      const posterSrc =
        snap.posterUrl || snap.programSceneOverride?.posterUrl || snap.programScene?.config.posterUrl;
      const posterImg = posterSrc ? getCachedStudioImage(posterSrc) : null;

      const cam1 = snap.cameraSlots.find((c) => c.id === 'camera-1');
      const cam2 = snap.cameraSlots.find((c) => c.id === 'camera-2');
      const cam3 = snap.cameraSlots.find((c) => c.id === 'camera-3');

      const sources = new Map<string, StudioDrawableSource>([
        [
          'camera-1',
          {
            id: 'camera-1',
            kind: 'camera',
            label: snap.lang === 'ar' ? 'كاميرا ١ (الرئيسية)' : 'Camera 1 (Main)',
            videoEl: cam1?.active ? camera1VideoRef.current : null,
            syntheticPattern: !cam1?.active && Boolean(cam1?.synthetic),
            connected: Boolean(cam1?.active || cam1?.synthetic),
          },
        ],
        [
          'camera-2',
          {
            id: 'camera-2',
            kind: 'camera',
            label: snap.lang === 'ar' ? 'كاميرا ٢ (المنبر)' : 'Camera 2 (Pulpit)',
            videoEl: cam2?.active ? camera2VideoRef.current : null,
            syntheticPattern: !cam2?.active && Boolean(cam2?.synthetic),
            connected: Boolean(cam2?.active || cam2?.synthetic),
          },
        ],
        [
          'camera-3',
          {
            id: 'camera-3',
            kind: 'camera',
            label: snap.lang === 'ar' ? 'كاميرا ٣ (التسبيح)' : 'Camera 3 (Choir)',
            videoEl: cam3?.active ? camera3VideoRef.current : null,
            syntheticPattern: !cam3?.active && Boolean(cam3?.synthetic),
            connected: Boolean(cam3?.active || cam3?.synthetic),
          },
        ],
        [
          'screen-1',
          {
            id: 'screen-1',
            kind: 'screen',
            label: snap.lang === 'ar' ? 'مشاركة الشاشة' : 'Screen Share',
            videoEl: snap.screenActive ? screenVideoRef.current : null,
            connected: snap.screenActive,
          },
        ],
        [
          'presentation-live',
          {
            id: 'presentation-live',
            kind: 'presentation',
            label: snap.lang === 'ar' ? 'شرائح Churchly' : 'Churchly Live Slides',
            canvasEl: presCanvas,
            connected: true,
          },
        ],
        [
          'poster-1',
          {
            id: 'poster-1',
            kind: 'image',
            label: snap.lang === 'ar' ? 'بوستر الانتظار' : 'Standby Poster',
            imageEl: posterImg,
            connected: Boolean(posterImg),
          },
        ],
        [
          'video-1',
          {
            id: 'video-1',
            kind: 'video',
            label: snap.lang === 'ar' ? 'فيديو البث' : 'Video Clip',
            videoEl: snap.videoClipUrl ? clipVideoRef.current : null,
            connected: Boolean(snap.videoClipUrl),
          },
        ],
        [
          'black',
          {
            id: 'black',
            kind: 'black',
            label: 'Black',
            connected: true,
          },
        ],
      ]);
      sourcesSnapshotRef.current = sources;

      const timeSec = nowMs / 1000;
      const defaultSceneCfg: SceneConfig = {
        layout: 'full_presentation',
        primarySourceId: 'presentation-live',
      };

      const activePvwCfg = snap.previewSceneOverride || snap.previewScene?.config || defaultSceneCfg;
      const activePgmCfg = snap.programSceneOverride || snap.programScene?.config || defaultSceneCfg;
      const pvwSceneNum = snap.previewScene?.id || 0;
      const pgmSceneNum = snap.programScene?.id || 0;

      // 3. Draw Preview Canvas
      const pvCanvas = previewCanvasRef.current;
      if (pvCanvas) {
        const pvCtx = pvCanvas.getContext('2d');
        if (pvCtx && scratchCanvasRef.current) {
          compositeProgramFrame(pvCtx, pvCanvas.width, pvCanvas.height, {
            sceneConfig: activePvwCfg,
            sources,
            scratchCanvas: scratchCanvasRef.current,
            logoConfig: snap.logoConfig,
            lowerThird: snap.lowerThird,
            lowerThirdProgress: ltAnimProgressRef.current,
            showLogoOverlay: shouldShowOverlayForScene(
              snap.previewProgramSettings.logoScope,
              snap.previewProgramSettings.logoSceneIds,
              pvwSceneNum
            ),
            showLowerThirdOverlay: shouldShowOverlayForScene(
              snap.previewProgramSettings.lowerThirdScope,
              snap.previewProgramSettings.lowerThirdSceneIds,
              pvwSceneNum
            ),
            showSafeAreaGuides: snap.encoderSettings.safeAreaOverlay,
            timeSec,
            lang: snap.lang,
          });
        }
      }

      // 4. Draw Program Canvas (Always-on offscreen output + mirror to visible PGM monitor when mounted)
      const outCanvas = programOutputCanvasRef.current;
      if (outCanvas) {
        const outCtx = outCanvas.getContext('2d');
        if (outCtx && scratchCanvasRef.current && transitionFromCanvasRef.current) {
          let transitionPayload: {
            type: StudioTransitionType;
            progress: number;
            easing?: PreviewProgramSettings['transitionEasing'];
            fromCanvas: HTMLCanvasElement;
          } | null = null;

          if (transitionAnimRef.current.active) {
            const elapsed = nowMs - transitionAnimRef.current.startMs;
            const p = Math.min(1, elapsed / Math.max(50, transitionAnimRef.current.durationMs));
            transitionPayload = {
              type: transitionAnimRef.current.type,
              progress: p,
              easing: transitionAnimRef.current.easing,
              fromCanvas: transitionFromCanvasRef.current,
            };
            if (p >= 1) {
              transitionAnimRef.current.active = false;
            }
          }

          if (lastTransitionUiActive !== transitionAnimRef.current.active) {
            lastTransitionUiActive = transitionAnimRef.current.active;
            setTransitionInProgress(lastTransitionUiActive);
          }

          compositeProgramFrame(outCtx, outCanvas.width, outCanvas.height, {
            sceneConfig: activePgmCfg,
            sources,
            transition: transitionPayload,
            scratchCanvas: scratchCanvasRef.current,
            logoConfig: snap.logoConfig,
            lowerThird: snap.lowerThird,
            lowerThirdProgress: ltAnimProgressRef.current,
            showLogoOverlay: shouldShowOverlayForScene(
              snap.previewProgramSettings.logoScope,
              snap.previewProgramSettings.logoSceneIds,
              pgmSceneNum
            ),
            showLowerThirdOverlay: shouldShowOverlayForScene(
              snap.previewProgramSettings.lowerThirdScope,
              snap.previewProgramSettings.lowerThirdSceneIds,
              pgmSceneNum
            ),
            fadeToBlackProgress: fadeToBlackProgressRef.current,
            showSafeAreaGuides: false,
            timeSec,
            lang: snap.lang,
          });

          const pgCanvas = programCanvasRef.current;
          if (pgCanvas) {
            if (pgCanvas.width !== outCanvas.width || pgCanvas.height !== outCanvas.height) {
              pgCanvas.width = outCanvas.width;
              pgCanvas.height = outCanvas.height;
            }
            const pgCtx = pgCanvas.getContext('2d');
            if (pgCtx) {
              pgCtx.clearRect(0, 0, pgCanvas.width, pgCanvas.height);
              pgCtx.drawImage(outCanvas, 0, 0, pgCanvas.width, pgCanvas.height);
            }
          }
        }
      }
    };

    rafId = requestAnimationFrame(renderFrame);
    return () => cancelAnimationFrame(rafId);
  }, []);

  // Poll Pro Audio Mixer VU meters & clipping latch at 10Hz
  useEffect(() => {
    const id = window.setInterval(() => {
      const mixer = audioMixerRef.current;
      if (!mixer) return;
      const meters = mixer.sampleMeters();
      setAudioChannels((prev) =>
        prev.map((ch) => ({
          ...ch,
          levelDb: meters[ch.id]?.levelDb ?? -60,
          peakDb: meters[ch.id]?.peakDb ?? -60,
          clipping: meters[ch.id]?.clipping ?? false,
        }))
      );
    }, 100);
    return () => window.clearInterval(id);
  }, []);

  // Local recording clock ticker (supports pause / resume cleanly)
  useEffect(() => {
    if (recordingState === 'idle') {
      setLocalRecordingSec(0);
      return;
    }
    if (recordingState === 'paused') {
      setLocalRecordingSec(Math.floor(localRecActiveMsRef.current / 1000));
      return;
    }
    const id = window.setInterval(() => {
      const totalMs = localRecActiveMsRef.current + (Date.now() - localRecSegmentStartRef.current);
      setLocalRecordingSec(Math.floor(totalMs / 1000));
    }, 400);
    return () => window.clearInterval(id);
  }, [recordingState]);

  // Lower-third auto-hide countdown
  useEffect(() => {
    if (!lowerThird.visible || lowerThird.autoHideSeconds <= 0) {
      setAutoHideRemaining(null);
      ltShownAtRef.current = null;
      return;
    }
    if (!ltShownAtRef.current) {
      ltShownAtRef.current = Date.now();
    }
    const id = window.setInterval(() => {
      if (!ltShownAtRef.current) return;
      const elapsed = Math.floor((Date.now() - ltShownAtRef.current) / 1000);
      const rem = lowerThird.autoHideSeconds - elapsed;
      if (rem <= 0) {
        setAutoHideRemaining(null);
        ltShownAtRef.current = null;
        const hidden: LowerThirdGraphic = { ...lowerThird, visible: false };
        setLowerThird(hidden);
        studioFetch('/api/studio/graphics/active', { method: 'PUT', body: JSON.stringify(hidden) }, actor).catch(() => {});
      } else {
        setAutoHideRemaining(rem);
      }
    }, 500);
    return () => window.clearInterval(id);
  }, [lowerThird, actor]);

  // --- Preview -> Program Switching & Safety Guard ---
  const executeWithProgramGuard = useCallback(
    (titleEn: string, titleAr: string, descEn: string, descAr: string, run: () => void) => {
      if (previewProgramSettings.confirmProgramSwitch) {
        setPendingProgramConfirm({ titleEn, titleAr, descEn, descAr, run });
        return;
      }
      run();
    },
    [previewProgramSettings.confirmProgramSwitch]
  );

  const triggerProgramTransition = useCallback(
    (
      targetSceneId: number,
      type: StudioTransitionType,
      durationMs: number,
      nextOverride: SceneConfig | null = null
    ) => {
      if (!currentPermissions.switch_scenes) {
        toast.error(isAr ? 'ليس لديك صلاحية تبديل المشاهد' : 'Role lacks scene switching permission');
        return;
      }
      if (type !== 'cut' && programOutputCanvasRef.current && transitionFromCanvasRef.current) {
        const fCtx = transitionFromCanvasRef.current.getContext('2d');
        if (fCtx) {
          transitionFromCanvasRef.current.width = programOutputCanvasRef.current.width;
          transitionFromCanvasRef.current.height = programOutputCanvasRef.current.height;
          fCtx.drawImage(programOutputCanvasRef.current, 0, 0);
          transitionAnimRef.current = {
            active: true,
            type,
            easing: previewProgramSettings.transitionEasing,
            startMs: performance.now(),
            durationMs,
          };
          setTransitionInProgress(true);
        }
      } else {
        transitionAnimRef.current.active = false;
        setTransitionInProgress(false);
      }
      setProgramSceneOverride(nextOverride);
      setProgramSceneId(targetSceneId);
    },
    [currentPermissions.switch_scenes, isAr, previewProgramSettings.transitionEasing, toast]
  );

  const performCut = useCallback(() => {
    const prevProgId = programSceneId;
    const prevProgOverride = programSceneOverride;
    triggerProgramTransition(previewSceneId, 'cut', 0, previewSceneOverride);
    setPreviewSceneId(prevProgId);
    setPreviewSceneOverride(prevProgOverride);
  }, [previewSceneId, previewSceneOverride, programSceneId, programSceneOverride, triggerProgramTransition]);

  const performAuto = useCallback(() => {
    const prevProgId = programSceneId;
    const prevProgOverride = programSceneOverride;
    triggerProgramTransition(
      previewSceneId,
      previewProgramSettings.transitionType,
      previewProgramSettings.transitionDurationMs,
      previewSceneOverride
    );
    setPreviewSceneId(prevProgId);
    setPreviewSceneOverride(prevProgOverride);
  }, [
    previewProgramSettings.transitionDurationMs,
    previewProgramSettings.transitionType,
    previewSceneId,
    previewSceneOverride,
    programSceneId,
    programSceneOverride,
    triggerProgramTransition,
  ]);

  const performFade = useCallback(() => {
    const prevProgId = programSceneId;
    const prevProgOverride = programSceneOverride;
    triggerProgramTransition(
      previewSceneId,
      'fade',
      previewProgramSettings.transitionDurationMs,
      previewSceneOverride
    );
    setPreviewSceneId(prevProgId);
    setPreviewSceneOverride(prevProgOverride);
  }, [
    previewProgramSettings.transitionDurationMs,
    previewSceneId,
    previewSceneOverride,
    programSceneId,
    programSceneOverride,
    triggerProgramTransition,
  ]);

  const handleCut = useCallback(() => {
    executeWithProgramGuard(
      'Confirm Program Cut',
      'تأكيد القطع للبث المباشر (CUT)',
      'Switch Preview into live Program output immediately?',
      'هل تريد نقل شاشة المعاينة إلى البث المباشر فوراً؟',
      performCut
    );
  }, [executeWithProgramGuard, performCut]);

  const handleAutoTransition = useCallback(() => {
    executeWithProgramGuard(
      'Confirm Program Transition (AUTO)',
      'تأكيد الانتقال للبث المباشر (AUTO)',
      'Execute configured transition from Preview to live Program?',
      'هل تريد تنفيذ الانتقال المحدد من المعاينة إلى البث المباشر؟',
      performAuto
    );
  }, [executeWithProgramGuard, performAuto]);

  const handleFadeTransition = useCallback(() => {
    executeWithProgramGuard(
      'Confirm Fade Transition',
      'تأكيد التلاشي للبث المباشر',
      'Fade current live Program through black into Preview?',
      'هل تريد تنفيذ تلاشي عبر الأسود نحو المعاينة؟',
      performFade
    );
  }, [executeWithProgramGuard, performFade]);

  const handleTakeTransition = useCallback(() => {
    executeWithProgramGuard(
      'Confirm TAKE to Program',
      'تأكيد TAKE إلى البث المباشر',
      'Push Preview scene straight to Program output without swapping Preview?',
      'هل تريد دفع المعاينة إلى البث المباشر مع إبقاء المعاينة كما هي؟',
      () =>
        triggerProgramTransition(
          previewSceneId,
          previewProgramSettings.transitionType,
          previewProgramSettings.transitionDurationMs,
          previewSceneOverride
        )
    );
  }, [
    executeWithProgramGuard,
    previewProgramSettings.transitionDurationMs,
    previewProgramSettings.transitionType,
    previewSceneId,
    previewSceneOverride,
    triggerProgramTransition,
  ]);

  const handleEmergencyBlack = useCallback(() => {
    const blackScene = scenes.find((s) => s.layout_type === 'black_standby');
    executeWithProgramGuard(
      'Confirm Emergency BLACK',
      'تأكيد شاشة الطوارئ السوداء',
      'Cut live Program output to Black immediately?',
      'هل تريد قطع البث المباشر إلى شاشة سوداء فوراً؟',
      () => {
        if (blackScene) {
          triggerProgramTransition(blackScene.id, 'cut', 0, null);
        } else {
          triggerProgramTransition(programSceneId, 'cut', 0, { layout: 'black_standby', primarySourceId: 'black' });
        }
      }
    );
  }, [executeWithProgramGuard, programSceneId, scenes, triggerProgramTransition]);

  const handleToggleFadeToBlack = useCallback(() => {
    const next = !fadeToBlackActive;
    executeWithProgramGuard(
      next ? 'Confirm Fade to Black (FTB)' : 'Restore Program from Black',
      next ? 'تأكيد التعتيم التدريجي (FTB)' : 'استعادة البث من التعتيم',
      next
        ? 'Smoothly fade the live Program output to complete black?'
        : 'Restore the live Program video output from black?',
      next ? 'هل تريد تعتيم البث المباشر تدريجياً إلى الأسود؟' : 'هل تريد استعادة البث المباشر من التعتيم؟',
      () => setFadeToBlackActive(next)
    );
  }, [executeWithProgramGuard, fadeToBlackActive]);

  const handleSelectPreviewScene = useCallback((sceneId: number) => {
    setPreviewSceneOverride(null);
    setPreviewSceneId(sceneId);
  }, []);

  const handleSelectPreviewSource = useCallback(
    (sourceId: string) => {
      const matched = scenes.find(
        (s) =>
          s.config.primarySourceId === sourceId &&
          (s.layout_type === 'full_camera' ||
            s.layout_type === 'full_presentation' ||
            s.layout_type === 'poster_standby' ||
            s.layout_type === 'video_playback' ||
            s.layout_type === 'black_standby')
      );
      if (matched) {
        setPreviewSceneOverride(null);
        setPreviewSceneId(matched.id);
      } else {
        setPreviewSceneOverride(buildQuickSourceSceneConfig(sourceId));
      }
    },
    [scenes]
  );

  const handleTakeSourceToProgram = useCallback(
    (sourceId: string) => {
      if (sourceId === 'program') return;
      if (sourceId === 'preview') {
        handleAutoTransition();
        return;
      }
      const matched = scenes.find(
        (s) =>
          s.config.primarySourceId === sourceId &&
          (s.layout_type === 'full_camera' ||
            s.layout_type === 'full_presentation' ||
            s.layout_type === 'poster_standby' ||
            s.layout_type === 'video_playback' ||
            s.layout_type === 'black_standby')
      );
      executeWithProgramGuard(
        'Confirm Multiview Take Live',
        'تأكيد البث المباشر من العرض المتعدد',
        `Switch live Program output to ${sourceId}?`,
        `هل تريد نقل المصدر (${sourceId}) مباشرةً إلى البث الحي؟`,
        () => {
          if (matched) {
            triggerProgramTransition(
              matched.id,
              previewProgramSettings.transitionType,
              previewProgramSettings.transitionDurationMs,
              null
            );
          } else {
            triggerProgramTransition(
              programSceneId,
              previewProgramSettings.transitionType,
              previewProgramSettings.transitionDurationMs,
              buildQuickSourceSceneConfig(sourceId)
            );
          }
        }
      );
    },
    [
      executeWithProgramGuard,
      handleAutoTransition,
      previewProgramSettings.transitionDurationMs,
      previewProgramSettings.transitionType,
      programSceneId,
      scenes,
      triggerProgramTransition,
    ]
  );

  const handleUpdatePreviewProgramSettings = useCallback(
    (patch: Partial<PreviewProgramSettings>) => {
      setPreviewProgramSettings((prev) => {
        const next = { ...prev, ...patch };
        if (pvwSettingsSyncTimerRef.current !== null) {
          window.clearTimeout(pvwSettingsSyncTimerRef.current);
        }
        pvwSettingsSyncTimerRef.current = window.setTimeout(() => {
          pvwSettingsSyncTimerRef.current = null;
          studioFetch('/api/studio/preview-program', { method: 'PUT', body: JSON.stringify(next) }, actor).catch(
            () => {}
          );
        }, 200);
        return next;
      });
      if (patch.transitionType !== undefined || patch.transitionDurationMs !== undefined) {
        setEncoderSettings((prev) => ({
          ...prev,
          ...(patch.transitionType !== undefined ? { transitionType: patch.transitionType } : {}),
          ...(patch.transitionDurationMs !== undefined ? { transitionDurationMs: patch.transitionDurationMs } : {}),
        }));
      }
    },
    [actor]
  );

  // Global broadcast keyboard shortcuts (safely blocked in inputs/modals)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toUpperCase() || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
        return;
      }
      if (pendingProgramConfirm) {
        if (e.key === 'Escape') {
          e.preventDefault();
          setPendingProgramConfirm(null);
        }
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        handleCut();
      } else if (e.code === 'Enter') {
        e.preventDefault();
        handleAutoTransition();
      } else if (e.key === 'b' || e.key === 'B') {
        e.preventDefault();
        handleEmergencyBlack();
      } else if (e.key === 'Escape' && fadeToBlackActive) {
        e.preventDefault();
        setFadeToBlackActive(false);
      } else if (/^[1-9]$/.test(e.key)) {
        const idx = Number(e.key) - 1;
        if (scenes[idx]) {
          e.preventDefault();
          handleSelectPreviewScene(scenes[idx].id);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    fadeToBlackActive,
    handleAutoTransition,
    handleCut,
    handleEmergencyBlack,
    handleSelectPreviewScene,
    pendingProgramConfirm,
    scenes,
  ]);

  // --- Multi-Camera, Screen Share & Pro Audio Controls ---
  const handleSelectCameraDevice = (camId: CameraSlotState['id'], deviceId: string) => {
    setCameraSlots((prev) => prev.map((c) => (c.id === camId ? { ...c, deviceId } : c)));
  };

  const handleToggleCameraSlot = async (camId: CameraSlotState['id']) => {
    const slot = cameraSlots.find((c) => c.id === camId);
    if (!slot) return;
    if (slot.active) {
      cameraStreamsRef.current[camId]?.getTracks().forEach((t) => t.stop());
      cameraStreamsRef.current[camId] = null;
      const videoEl = getCameraVideoEl(camId);
      if (videoEl) videoEl.srcObject = null;
      setCameraSlots((prev) => prev.map((c) => (c.id === camId ? { ...c, active: false, error: '' } : c)));
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraSlots((prev) =>
        prev.map((c) =>
          c.id === camId
            ? { ...c, error: isAr ? 'المتصفح لا يدعم الوصول للكاميرا' : 'Browser camera API unavailable' }
            : c
        )
      );
      return;
    }
    try {
      const { width, height } = parseResolutionDimensions(encoderSettings.resolution);
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          deviceId: slot.deviceId ? { exact: slot.deviceId } : undefined,
          width: { ideal: width },
          height: { ideal: height },
        },
        audio: false,
      });
      cameraStreamsRef.current[camId] = stream;
      const videoEl = getCameraVideoEl(camId);
      if (videoEl) {
        videoEl.srcObject = stream;
        await videoEl.play().catch(() => {});
      }
      setCameraSlots((prev) =>
        prev.map((c) => (c.id === camId ? { ...c, active: true, synthetic: false, error: '' } : c))
      );
      refreshDevices();
    } catch (err) {
      setCameraSlots((prev) =>
        prev.map((c) =>
          c.id === camId
            ? { ...c, error: (err as Error).message || (isAr ? 'تعذر تشغيل الكاميرا' : 'Unable to start camera') }
            : c
        )
      );
    }
  };

  const handleToggleSyntheticCameraSlot = (camId: CameraSlotState['id']) => {
    const slot = cameraSlots.find((c) => c.id === camId);
    if (!slot) return;
    if (slot.active) {
      cameraStreamsRef.current[camId]?.getTracks().forEach((t) => t.stop());
      cameraStreamsRef.current[camId] = null;
      const videoEl = getCameraVideoEl(camId);
      if (videoEl) videoEl.srcObject = null;
    }
    setCameraSlots((prev) =>
      prev.map((c) => (c.id === camId ? { ...c, active: false, synthetic: !c.synthetic, error: '' } : c))
    );
  };

  const handleToggleScreenShare = async () => {
    if (screenActive) {
      screenStreamRef.current?.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
      if (screenVideoRef.current) screenVideoRef.current.srcObject = null;
      setScreenActive(false);
      return;
    }
    setScreenError('');
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setScreenError(isAr ? 'مشاركة الشاشة غير مدعومة في هذا المتصفح' : 'Screen capture unsupported');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      stream.getVideoTracks()[0]?.addEventListener('ended', () => {
        setScreenActive(false);
        screenStreamRef.current = null;
      });
      screenStreamRef.current = stream;
      if (screenVideoRef.current) {
        screenVideoRef.current.srcObject = stream;
        await screenVideoRef.current.play().catch(() => {});
      }
      setScreenActive(true);
    } catch (err) {
      setScreenError((err as Error).message);
    }
  };

  // --- Pro Audio Mixer State Sync & Hardware Connections ---
  const scheduleAudioStateSave = useCallback(
    (channelsToSave: AudioChannelState[]) => {
      if (audioSyncTimerRef.current !== null) {
        window.clearTimeout(audioSyncTimerRef.current);
      }
      audioSyncTimerRef.current = window.setTimeout(() => {
        audioSyncTimerRef.current = null;
        studioFetch(
          '/api/studio/audio/state',
          { method: 'PUT', body: JSON.stringify({ channels: channelsToSave }) },
          actor
        ).catch(() => {});
      }, 280);
    },
    [actor]
  );

  const handleUpdateAudioChannel = useCallback(
    (id: string, patch: Partial<AudioChannelState>) => {
      setAudioChannels((prev) => {
        const next = prev.map((c) => (c.id === id ? { ...c, ...patch } : c));
        audioMixerRef.current?.syncChannelConfigs(next);
        scheduleAudioStateSave(next);
        return next;
      });
    },
    [scheduleAudioStateSave]
  );

  const handleConnectAudioChannelStream = async (id: string, deviceId?: string) => {
    if (!navigator.mediaDevices?.getUserMedia) {
      toast.error(isAr ? 'واجهة الميكروفون غير متاحة' : 'Audio capture API unavailable');
      return;
    }
    try {
      const cfg = audioChannels.find((c) => c.id === id);
      const chosenDevice = deviceId ?? cfg?.deviceId;
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          deviceId: chosenDevice ? { exact: chosenDevice } : undefined,
          noiseSuppression: cfg?.noiseSuppression ?? false,
          echoCancellation: cfg?.echoCancellation ?? false,
          autoGainControl: cfg?.autoGainControl ?? false,
        },
        video: false,
      });
      audioChannelStreamsRef.current[id]?.getTracks().forEach((t) => t.stop());
      audioChannelStreamsRef.current[id] = stream;
      audioMixerRef.current?.attachStreamSource(id, stream);
      handleUpdateAudioChannel(id, { connected: true, deviceId: chosenDevice });
      refreshDevices();
    } catch (err) {
      toast.error((err as Error).message || (isAr ? 'تعذر توصيل مصدر الصوت' : 'Audio input permission denied'));
    }
  };

  const handleDisconnectAudioChannelStream = (id: string) => {
    audioChannelStreamsRef.current[id]?.getTracks().forEach((t) => t.stop());
    audioChannelStreamsRef.current[id] = null;
    audioMixerRef.current?.attachStreamSource(id, null);
    handleUpdateAudioChannel(id, { connected: false });
  };

  const handleAddAudioChannel = (input: {
    labelEn: string;
    labelAr: string;
    kind: AudioChannelKind;
    deviceId?: string;
  }) => {
    const basePreset: AudioChannelPresetType =
      input.kind === 'external' ? 'external_mixer' : input.kind === 'mic' ? 'speech' : 'media';
    const template = applyAudioChannelPreset(
      {
        ...buildDefaultAudioChannels()[0],
        id: `custom-${Date.now()}`,
        kind: input.kind,
        labelEn: input.labelEn,
        labelAr: input.labelAr,
        deviceId: input.deviceId,
        enabled: true,
        connected: false,
        gain: 1,
        pan: 0,
        muted: false,
        solo: false,
        monitorEnabled: false,
        levelDb: -60,
        peakDb: -60,
        clipping: false,
        isCustom: true,
      },
      basePreset
    );
    setAudioChannels((prev) => {
      const masterIdx = prev.findIndex((c) => c.kind === 'master' || c.id === 'master');
      const next =
        masterIdx === -1
          ? [...prev, template]
          : [...prev.slice(0, masterIdx), template, ...prev.slice(masterIdx)];
      audioMixerRef.current?.syncChannelConfigs(next);
      scheduleAudioStateSave(next);
      return next;
    });
    toast.success(isAr ? 'تمت إضافة القناة الصوتية' : 'Audio channel added');
  };

  const handleRemoveAudioChannel = (id: string) => {
    audioChannelStreamsRef.current[id]?.getTracks().forEach((t) => t.stop());
    delete audioChannelStreamsRef.current[id];
    audioMixerRef.current?.attachStreamSource(id, null);
    setAudioChannels((prev) => {
      const next = prev.filter((c) => c.id !== id);
      audioMixerRef.current?.syncChannelConfigs(next);
      scheduleAudioStateSave(next);
      return next;
    });
  };

  const handleApplyChannelPreset = (id: string, preset: AudioChannelPresetType) => {
    setAudioChannels((prev) => {
      const next = prev.map((c) => (c.id === id ? applyAudioChannelPreset(c, preset) : c));
      audioMixerRef.current?.syncChannelConfigs(next);
      scheduleAudioStateSave(next);
      return next;
    });
  };

  const handleLoadMixerPreset = (preset: BroadcastAudioPreset) => {
    if (!Array.isArray(preset.channels) || preset.channels.length === 0) return;
    setAudioChannels(preset.channels);
    audioMixerRef.current?.syncChannelConfigs(preset.channels);
    scheduleAudioStateSave(preset.channels);
    toast.success(isAr ? `تم تحميل قالب الصوت: ${preset.name_ar || preset.name}` : `Loaded preset: ${preset.name}`);
  };

  const handleSaveMixerPreset = async (name: string) => {
    await studioFetch(
      '/api/studio/audio/presets',
      {
        method: 'POST',
        body: JSON.stringify({ name, name_ar: name, category: 'custom', channels: audioChannels }),
      },
      actor
    );
    await loadOverview();
    toast.success(isAr ? 'تم حفظ قالب الميكسر الصوتي' : 'Mixer preset saved');
  };

  const handleDeleteMixerPreset = async (id: number) => {
    await studioFetch(`/api/studio/audio/presets/${id}`, { method: 'DELETE' }, actor);
    await loadOverview();
  };

  const handleMuteAllInputs = () => {
    setAudioChannels((prev) => {
      const next = prev.map((c) => (c.kind === 'master' || c.id === 'master' ? c : { ...c, muted: true }));
      audioMixerRef.current?.syncChannelConfigs(next);
      scheduleAudioStateSave(next);
      return next;
    });
    toast.info(isAr ? 'تم كتم جميع مداخل الصوت' : 'All input channels muted');
  };

  const handleResetMixer = () => {
    const defaults = buildDefaultAudioChannels();
    setAudioChannels(defaults);
    audioMixerRef.current?.syncChannelConfigs(defaults);
    scheduleAudioStateSave(defaults);
    toast.info(isAr ? 'تمت إعادة ضبط الميكسر للقيم الافتراضية' : 'Audio mixer reset to defaults');
  };

  // --- Shared Capture Pipeline (Broadcast Stream + Independent Chunked Pausable Recorder) ---
  const buildCombinedCaptureStream = (fpsOverride?: number): MediaStream => {
    const pgCanvas = programOutputCanvasRef.current || programCanvasRef.current;
    if (!pgCanvas) throw new Error('Program canvas unavailable');
    const canvasStream = pgCanvas.captureStream(fpsOverride || encoderSettings.fps || 30);
    const mixedAudio = audioMixerRef.current?.getMixedStream();
    if (mixedAudio && mixedAudio.getAudioTracks().length > 0) {
      mixedAudio.getAudioTracks().forEach((track) => canvasStream.addTrack(track));
    }
    return canvasStream;
  };

  const flushBufferedRecordingChunk = useCallback(
    (force = false) => {
      if (localRecBufferRef.current.length === 0) return;
      const now = Date.now();
      const intervalMs = Math.max(2, recordingSettings.autoChunkIntervalSec || 15) * 1000;
      const shouldFlush =
        force || localRecBufferBytesRef.current >= 512 * 1024 || now - localRecLastFlushRef.current >= intervalMs;
      if (!shouldFlush) return;

      const chunkBlob = new Blob(localRecBufferRef.current, { type: supportedMimeLabel });
      localRecBufferRef.current = [];
      localRecBufferBytesRef.current = 0;
      localRecLastFlushRef.current = now;

      const uploadId = localRecUploadIdRef.current;
      const chunkIdx = localRecChunkIdxRef.current++;

      localRecUploadChainRef.current = localRecUploadChainRef.current
        .then(async () => {
          const fd = new FormData();
          fd.append('chunk', chunkBlob, `chunk_${chunkIdx}.webm`);
          fd.append('uploadId', uploadId);
          fd.append('chunkIndex', String(chunkIdx));
          await studioFetch('/api/studio/recording/chunk', { method: 'POST', body: fd }, actor);
        })
        .catch((err) => {
          setRecordingError((err as Error).message);
        });
    },
    [actor, recordingSettings.autoChunkIntervalSec, supportedMimeLabel]
  );

  const handleStartLocalRecording = useCallback(() => {
    if (recordingState !== 'idle') return;
    try {
      setRecordingError('');
      const stream = buildCombinedCaptureStream(recordingSettings.fps);
      const mime = pickSupportedRecorderMime();
      const recorder = new MediaRecorder(stream, {
        ...(mime ? { mimeType: mime } : {}),
        videoBitsPerSecond: (recordingSettings.videoBitrateKbps || 3500) * 1000,
        audioBitsPerSecond: (recordingSettings.audioBitrateKbps || 128) * 1000,
      });

      localRecUploadIdRef.current = `rec_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      localRecChunkIdxRef.current = 0;
      localRecBufferRef.current = [];
      localRecBufferBytesRef.current = 0;
      localRecLastFlushRef.current = Date.now();
      localRecUploadChainRef.current = Promise.resolve();
      localRecActiveMsRef.current = 0;
      localRecSegmentStartRef.current = Date.now();
      setEstimatedRecordingBytes(0);

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          localRecBufferRef.current.push(ev.data);
          localRecBufferBytesRef.current += ev.data.size;
          setEstimatedRecordingBytes((prev) => prev + ev.data.size);
          flushBufferedRecordingChunk(false);
        }
      };
      recorder.start(500);
      localRecorderRef.current = recorder;
      setRecordingState('recording');
      toast.success(isAr ? 'بدأ التسجيل المستقل بجودة عالية' : 'Studio recording started');
    } catch (err) {
      const msg = (err as Error).message;
      setRecordingError(msg);
      toast.error(msg);
    }
  }, [
    flushBufferedRecordingChunk,
    isAr,
    recordingSettings.audioBitrateKbps,
    recordingSettings.fps,
    recordingSettings.videoBitrateKbps,
    recordingState,
    toast,
  ]);

  const handlePauseLocalRecording = useCallback(() => {
    const rec = localRecorderRef.current;
    if (!rec || rec.state !== 'recording') return;
    try {
      rec.pause();
      localRecActiveMsRef.current += Date.now() - localRecSegmentStartRef.current;
      setRecordingState('paused');
      toast.info(isAr ? 'تم إيقاف التسجيل مؤقتاً' : 'Recording paused');
    } catch (err) {
      toast.error((err as Error).message);
    }
  }, [isAr, toast]);

  const handleResumeLocalRecording = useCallback(() => {
    const rec = localRecorderRef.current;
    if (!rec || rec.state !== 'paused') return;
    try {
      rec.resume();
      localRecSegmentStartRef.current = Date.now();
      setRecordingState('recording');
      toast.success(isAr ? 'تم استئناف التسجيل' : 'Recording resumed');
    } catch (err) {
      toast.error((err as Error).message);
    }
  }, [isAr, toast]);

  const handleStopLocalRecording = useCallback(() => {
    const rec = localRecorderRef.current;
    if (!rec) return;

    const totalActiveMs =
      recordingState === 'recording'
        ? localRecActiveMsRef.current + (Date.now() - localRecSegmentStartRef.current)
        : localRecActiveMsRef.current;
    const durationSec = Math.max(1, Math.round(totalActiveMs / 1000));

    rec.onstop = async () => {
      try {
        flushBufferedRecordingChunk(true);
        await localRecUploadChainRef.current;
        if (localRecChunkIdxRef.current > 0) {
          await studioFetch(
            '/api/studio/recording/finalize',
            {
              method: 'POST',
              body: JSON.stringify({
                uploadId: localRecUploadIdRef.current,
                title: `${broadcastTitle} (${new Date().toLocaleTimeString()})`,
                durationSec,
                format: recordingSettings.format,
                resolution: recordingSettings.resolution,
                fps: recordingSettings.fps,
                filenamePrefix: recordingSettings.filenamePrefix,
              }),
            },
            actor
          );
          toast.success(isAr ? 'تم حفظ التسجيل في المكتبة بنجاح' : 'Recording finalized & saved to library');
        } else {
          setRecordingError(isAr ? 'لم يتم التقاط أي بيانات صالحة للتسجيل' : 'No media chunks captured');
        }
        await loadOverview();
      } catch (err) {
        const msg = (err as Error).message;
        setRecordingError(msg);
        toast.error(msg);
      } finally {
        setRecordingState('idle');
        localRecorderRef.current = null;
      }
    };

    if (rec.state !== 'inactive') {
      rec.stop();
    } else {
      setRecordingState('idle');
    }
  }, [
    actor,
    broadcastTitle,
    flushBufferedRecordingChunk,
    isAr,
    loadOverview,
    recordingSettings.filenamePrefix,
    recordingSettings.format,
    recordingSettings.fps,
    recordingSettings.resolution,
    recordingState,
    toast,
  ]);

  const handleStartLiveStream = async () => {
    let broadcastStartedOnServer = false;
    try {
      if (!broadcastWsRef.current || broadcastWsRef.current.readyState !== WebSocket.OPEN) {
        throw new Error(
          isAr
            ? 'اتصال البث المباشر (WebSocket) غير جاهز — أعد المحاولة بعد ثوانٍ.'
            : 'Broadcast WebSocket is not connected yet — please retry in a moment.'
        );
      }

      const stream = buildCombinedCaptureStream(encoderSettings.fps);
      const hasAudio = stream.getAudioTracks().length > 0;
      const startedHealth = await studioFetch<StreamHealthTelemetry>(
        '/api/studio/broadcast/start',
        { method: 'POST', body: JSON.stringify({ title: broadcastTitle, hasAudio }) },
        actor
      );
      broadcastStartedOnServer = true;
      setHealth(startedHealth);

      const mime = pickSupportedRecorderMime();
      const recorder = new MediaRecorder(stream, {
        ...(mime ? { mimeType: mime } : {}),
        videoBitsPerSecond: encoderSettings.videoBitrateKbps * 1000,
        audioBitsPerSecond: encoderSettings.audioBitrateKbps * 1000,
      });
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0 && broadcastWsRef.current?.readyState === WebSocket.OPEN) {
          broadcastWsRef.current.send(ev.data);
        }
      };
      recorder.onerror = () => {
        toast.error(isAr ? 'حدث خطأ في ترميز الفيديو بالمتصفح — تم إيقاف البث.' : 'Browser MediaRecorder error — stopping broadcast.');
        studioFetch<StreamHealthTelemetry>('/api/studio/broadcast/stop', { method: 'POST' }, actor)
          .then((stopped) => setHealth(stopped))
          .catch(() => {});
        streamRecorderRef.current = null;
      };
      recorder.start(250);
      streamRecorderRef.current = recorder;

      if (recordingSettings.autoRecordWithStream && recordingState === 'idle' && currentPermissions.manage_recordings) {
        handleStartLocalRecording();
      }

      toast.success(isAr ? 'جاري بدء البث المباشر...' : 'Starting live broadcast...');
      loadOverview();
    } catch (err) {
      if (broadcastStartedOnServer) {
        studioFetch<StreamHealthTelemetry>('/api/studio/broadcast/stop', { method: 'POST' }, actor)
          .then((stopped) => setHealth(stopped))
          .catch(() => {});
      }
      toast.error((err as Error).message);
    }
  };

  const handleStopLiveStream = async () => {
    try {
      if (streamRecorderRef.current && streamRecorderRef.current.state !== 'inactive') {
        streamRecorderRef.current.stop();
      }
      streamRecorderRef.current = null;
      const stopped = await studioFetch<StreamHealthTelemetry>('/api/studio/broadcast/stop', { method: 'POST' }, actor);
      setHealth(stopped);
      toast.info(isAr ? 'تم إنهاء البث المباشر' : 'Live broadcast stopped');
      loadOverview();
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  // --- Persist helpers for Logo, LowerThird ---
  const persistLogoConfig = async (next: BroadcastLogoConfig) => {
    setLogoConfig(next);
    try {
      await studioFetch('/api/studio/logos/config', { method: 'PUT', body: JSON.stringify(next) }, actor);
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const persistActiveLowerThird = useCallback(
    async (graphic: LowerThirdGraphic, immediate = false) => {
      if (ltSyncTimerRef.current !== null) {
        window.clearTimeout(ltSyncTimerRef.current);
        ltSyncTimerRef.current = null;
      }
      if (immediate) {
        await studioFetch('/api/studio/graphics/active', { method: 'PUT', body: JSON.stringify(graphic) }, actor).catch(
          () => {}
        );
        return;
      }
      ltSyncTimerRef.current = window.setTimeout(() => {
        ltSyncTimerRef.current = null;
        studioFetch('/api/studio/graphics/active', { method: 'PUT', body: JSON.stringify(graphic) }, actor).catch(
          () => {}
        );
      }, 220);
    },
    [actor]
  );

  const handleLowerThirdChange = (next: LowerThirdGraphic, pushUndo = true) => {
    if (pushUndo) {
      setLtUndoStack((prev) => [...prev.slice(-24), lowerThird]);
      setLtRedoStack([]);
    }
    setLowerThird(next);
    void persistActiveLowerThird(next, false);
  };

  const handleShowLowerThirdLive = async (graphicOverride?: LowerThirdGraphic) => {
    const target: LowerThirdGraphic = {
      ...(graphicOverride || lowerThird),
      visible: true,
    };
    ltShownAtRef.current = Date.now();
    ltAnimProgressRef.current = Math.max(ltAnimProgressRef.current, 0.15);
    setLtUndoStack((prev) => [...prev.slice(-24), lowerThird]);
    setLtRedoStack([]);
    setLowerThird(target);
    await persistActiveLowerThird(target, true);
  };

  const handleHideLowerThirdLive = async () => {
    const target: LowerThirdGraphic = { ...lowerThird, visible: false };
    ltShownAtRef.current = null;
    setLtUndoStack((prev) => [...prev.slice(-24), lowerThird]);
    setLtRedoStack([]);
    setLowerThird(target);
    await persistActiveLowerThird(target, true);
  };

  const isStreaming =
    health.streamStatus === 'live' ||
    health.streamStatus === 'starting' ||
    health.streamStatus === 'reconnecting';
  const isRecordingActive = recordingState !== 'idle';

  const mediaImages = useMemo(() => mediaItems.filter((m) => m.media_type === 'image'), [mediaItems]);
  const mediaVideos = useMemo(() => mediaItems.filter((m) => m.media_type === 'video'), [mediaItems]);
  const masterAudio = audioChannels.find((c) => c.kind === 'master' || c.id === 'master');

  const studioTabs: Array<{ id: StudioTabKey; label: string; icon: typeof Layers; testId: string }> = [
    { id: 'switcher', label: isAr ? 'شاشات البث والمشاهد' : 'Monitors & Scenes', icon: Layers, testId: 'studio-tab-switcher' },
    { id: 'multiview', label: isAr ? 'العرض المتعدد' : 'Multiview', icon: LayoutGrid, testId: 'studio-tab-multiview' },
    { id: 'inputs', label: isAr ? 'المداخل والصوت' : 'Inputs & Audio', icon: Camera, testId: 'studio-tab-inputs' },
    { id: 'logo', label: isAr ? 'الشعار المباشر' : 'Live Logo', icon: ImageIcon, testId: 'studio-tab-logo' },
    { id: 'graphics', label: isAr ? 'الجرافيكس والعناوين' : 'Lower Thirds', icon: Sparkles, testId: 'studio-tab-graphics' },
    { id: 'destinations', label: isAr ? 'منصات البث والجودة' : 'Destinations & Quality', icon: Sliders, testId: 'studio-tab-destinations' },
    { id: 'recordings', label: isAr ? 'التسجيلات والمراقب' : 'Recordings & Health', icon: Activity, testId: 'studio-tab-recordings' },
    { id: 'production_os', label: isAr ? 'الإنتاج الذكي' : 'Production OS', icon: Sparkles, testId: 'studio-tab-production-os' },
    { id: 'permissions', label: isAr ? 'الصلاحيات والسجل' : 'Permissions & Logs', icon: Shield, testId: 'studio-tab-permissions' },
  ];

  return (
    <div className="space-y-4">
      {/* Hidden backing video elements for multi-cam, screen, clip & video slide compositing */}
      <video ref={camera1VideoRef} muted playsInline className="hidden" />
      <video ref={camera2VideoRef} muted playsInline className="hidden" />
      <video ref={camera3VideoRef} muted playsInline className="hidden" />
      <video ref={screenVideoRef} muted playsInline className="hidden" />
      <video ref={clipVideoRef} playsInline crossOrigin="anonymous" className="hidden" />
      <video ref={slideVideoRef} playsInline crossOrigin="anonymous" className="hidden" />

      {/* Top Studio Master Bar */}
      <header className="studio-surface rounded-2xl p-3.5 sm:p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl studio-btn-primary flex items-center justify-center shrink-0">
            <Radio className="w-5 h-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm sm:text-base font-bold text-[var(--text-primary)] truncate">
                {isAr ? 'استوديو البث المباشر' : 'Live Broadcast Studio'}
              </h2>
              <span
                data-testid="studio-air-status-badge"
                className={`inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-0.5 rounded-md border ${
                  isStreaming
                    ? 'bg-[var(--semantic-live)]/12 border-[var(--semantic-live)]/35 text-[var(--semantic-live)]'
                    : 'bg-[var(--bg-surface-subtle)] border-[var(--border-hairline)] text-[var(--text-secondary)]'
                }`}
              >
                <LiveBeacon active={isStreaming} />
                <span>{isStreaming ? (isAr ? 'على الهواء' : 'ON AIR') : isAr ? 'جاهز' : 'STANDBY'}</span>
              </span>
              {isRecordingActive && (
                <span
                  data-testid="studio-header-rec-badge"
                  className="inline-flex items-center gap-1 text-[11px] font-mono-tabular font-bold px-2 py-0.5 rounded-md bg-[var(--semantic-danger)]/15 text-[var(--semantic-danger)] border border-[var(--semantic-danger)]/30"
                >
                  {recordingState === 'paused' ? 'PAUSED' : 'REC'} {formatStudioClock(localRecordingSec)}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2 text-[11px] sm:text-xs text-[var(--text-muted)] mt-0.5">
              <span>{isAr ? `${actor.actorName} (${actor.role})` : `${actor.actorName} (${actor.role})`}</span>
              <span>·</span>
              <span className="font-mono-tabular">
                {encoderSettings.resolution} · {encoderSettings.fps}fps · {encoderSettings.videoBitrateKbps}kbps
              </span>
              {isStreaming && (
                <>
                  <span>·</span>
                  <span className="font-mono-tabular font-bold text-[var(--semantic-live)]">
                    {formatStudioClock(health.elapsedSec)}
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            aria-label={isAr ? 'عنوان البث المباشر' : 'Broadcast Session Title'}
            value={broadcastTitle}
            onChange={(e) => setBroadcastTitle(e.target.value)}
            className="w-full sm:w-48 px-3 py-2 min-h-[44px] rounded-xl studio-well text-xs text-[var(--text-primary)]"
          />

          {recordingState !== 'idle' && (
            <button
              type="button"
              disabled={!currentPermissions.manage_recordings}
              data-testid="studio-header-pause-btn"
              onClick={recordingState === 'recording' ? handlePauseLocalRecording : handleResumeLocalRecording}
              className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[44px] rounded-xl studio-btn-secondary text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              {recordingState === 'recording' ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              <span>{recordingState === 'recording' ? (isAr ? 'إيقاف مؤقت' : 'Pause') : isAr ? 'استئناف' : 'Resume'}</span>
            </button>
          )}

          <button
            type="button"
            disabled={!currentPermissions.manage_recordings}
            data-testid="studio-header-record-btn"
            onClick={() => {
              if (isRecordingActive) {
                setPendingProgramConfirm({
                  titleEn: 'Stop Local Recording?',
                  titleAr: 'إنهاء التسجيل المحلي؟',
                  descEn: 'Finalize and save the current local studio recording to your Media Library?',
                  descAr: 'هل تريد إنهاء التسجيل المحلي الحالي وحفظه في مكتبة الوسائط؟',
                  run: handleStopLocalRecording,
                });
              } else {
                handleStartLocalRecording();
              }
            }}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[44px] rounded-xl text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 ${
              isRecordingActive ? 'bg-[var(--semantic-danger-solid)] text-white' : 'studio-btn-secondary'
            }`}
          >
            {isRecordingActive ? <Square className="w-3.5 h-3.5" /> : <CircleDot className="w-3.5 h-3.5 text-[var(--semantic-live)]" />}
            <span>
              {isRecordingActive
                ? `${isAr ? 'إيقاف التسجيل' : 'Stop Rec'} ${formatStudioClock(localRecordingSec)}`
                : isAr
                ? 'تسجيل محلي'
                : 'Record Local'}
            </span>
          </button>

          <button
            type="button"
            disabled={!currentPermissions.control_broadcast}
            data-testid="studio-header-stream-btn"
            onClick={() => {
              if (isStreaming) {
                setPendingProgramConfirm({
                  titleEn: 'End Live Broadcast?',
                  titleAr: 'إنهاء البث المباشر؟',
                  descEn: 'You are currently ON AIR. Ending the broadcast will disconnect active viewers and destinations.',
                  descAr: 'أنت الآن على الهواء مباشرة. سيؤدي إنهاء البث إلى فصل البث عن المنصات والمشاهدين.',
                  run: handleStopLiveStream,
                });
              } else {
                handleStartLiveStream();
              }
            }}
            className={`inline-flex items-center gap-1.5 px-4 py-2 min-h-[44px] rounded-xl text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 ${
              isStreaming
                ? 'bg-[var(--semantic-danger-solid)] text-white shadow-[var(--shadow-sm)]'
                : 'studio-btn-primary shadow-[var(--shadow-sm)]'
            }`}
          >
            <Wifi className="w-3.5 h-3.5" />
            <span>
              {isStreaming ? (isAr ? 'إيقاف البث المباشر' : 'End Live Stream') : isAr ? 'بدء البث المباشر' : 'Go Live'}
            </span>
          </button>
        </div>
      </header>

      {/* Studio Navigation Tabs */}
      <AnimatedTabBar
        layoutId="churchly-studio-tabs"
        tabs={studioTabs}
        activeId={activeTab}
        onChange={setActiveTab}
      />

      <SectionTransition transitionKey={activeTab}>
        {activeTab === 'switcher' && (
          <StudioMonitorsAndSwitcher
            lang={lang}
            previewCanvasRef={previewCanvasRef}
            programCanvasRef={programCanvasRef}
            scenes={scenes}
            previewSceneId={previewSceneId}
            programSceneId={programSceneId}
            previewSceneOverride={previewSceneOverride}
            programSceneOverride={programSceneOverride}
            previewProgramSettings={previewProgramSettings}
            safeAreaOverlay={encoderSettings.safeAreaOverlay}
            fadeToBlackActive={fadeToBlackActive}
            transitionInProgress={transitionInProgress}
            encoderResolution={encoderSettings.resolution}
            encoderFps={encoderSettings.fps}
            health={health}
            masterAudio={masterAudio}
            isLiveStreaming={isStreaming}
            recordingState={recordingState}
            localRecordingSec={localRecordingSec}
            state={state}
            canSwitchScenes={currentPermissions.switch_scenes}
            canManageRecordings={currentPermissions.manage_recordings}
            canManageInputs={currentPermissions.manage_inputs}
            onSelectPreviewScene={handleSelectPreviewScene}
            onSelectPreviewSource={handleSelectPreviewSource}
            onTakeSceneLiveDirect={(sceneId) =>
              executeWithProgramGuard(
                'Confirm Direct Take Live',
                'تأكيد البث المباشر للمشهد',
                'Immediately push selected scene to live Program output?',
                'هل تريد دفع المشهد المختار إلى البث المباشر؟',
                () =>
                  triggerProgramTransition(
                    sceneId,
                    previewProgramSettings.transitionType,
                    previewProgramSettings.transitionDurationMs,
                    null
                  )
              )
            }
            onCut={handleCut}
            onAutoTransition={handleAutoTransition}
            onFadeTransition={handleFadeTransition}
            onTakeTransition={handleTakeTransition}
            onEmergencyBlack={handleEmergencyBlack}
            onToggleFadeToBlack={handleToggleFadeToBlack}
            onUpdatePreviewProgramSettings={handleUpdatePreviewProgramSettings}
            onToggleSafeArea={() =>
              setEncoderSettings((next) => ({ ...next, safeAreaOverlay: !next.safeAreaOverlay }))
            }
            onToggleMasterMute={() => {
              if (masterAudio) {
                handleUpdateAudioChannel(masterAudio.id, { muted: !masterAudio.muted });
              }
            }}
            onStartRecording={handleStartLocalRecording}
            onPauseRecording={handlePauseLocalRecording}
            onResumeRecording={handleResumeLocalRecording}
            onStopRecording={handleStopLocalRecording}
            onCreateScene={async (payload: {
              name: string;
              name_ar: string;
              layout_type: SceneLayoutType;
              config: SceneConfig;
            }) => {
              const created = await studioFetch<BroadcastScene>(
                '/api/studio/scenes',
                { method: 'POST', body: JSON.stringify(payload) },
                actor
              );
              await loadOverview();
              setPreviewSceneOverride(null);
              setPreviewSceneId(created.id);
              toast.success(isAr ? 'تم إنشاء المشهد' : 'Custom scene created');
            }}
            onUpdateScene={async (id, payload) => {
              await studioFetch(`/api/studio/scenes/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }, actor);
              await loadOverview();
              toast.success(isAr ? 'تم تحديث المشهد' : 'Scene updated');
            }}
            onDeleteScene={async (id) => {
              await studioFetch(`/api/studio/scenes/${id}`, { method: 'DELETE' }, actor);
              await loadOverview();
              toast.info(isAr ? 'تم حذف المشهد' : 'Scene deleted');
            }}
            onNextSlide={onNext}
            onPrevSlide={onPrev}
            onToggleSlideBlack={() => onUpdateControls({ isBlackScreen: !state.isBlackScreen })}
            onOpenProjector={onOpenProjector}
          />
        )}

        {activeTab === 'multiview' && (
          <StudioMultiviewTab
            lang={lang}
            config={multiviewConfig}
            scenes={scenes}
            previewSceneId={previewSceneId}
            programSceneId={programSceneId}
            audioChannels={audioChannels}
            encoderResolution={encoderSettings.resolution}
            encoderFps={encoderSettings.fps}
            getDrawableSourcesSnapshot={getDrawableSourcesSnapshot}
            previewCanvasRef={previewCanvasRef}
            programOutputCanvasRef={programOutputCanvasRef}
            canSwitchScenes={currentPermissions.switch_scenes}
            onUpdateConfig={setMultiviewConfig}
            onSaveConfig={async (next) => {
              const saved = await studioFetch<MultiviewConfig>(
                '/api/studio/multiview',
                { method: 'PUT', body: JSON.stringify(next) },
                actor
              );
              setMultiviewConfig(saved);
              toast.success(isAr ? 'تم حفظ تخطيط العرض المتعدد' : 'Multiview layout saved');
            }}
            onSendSourceToPreview={(sourceId) => {
              if (sourceId !== 'program' && sourceId !== 'preview') {
                handleSelectPreviewSource(sourceId);
                toast.info(isAr ? `تم تجهيز ${sourceId} في المعاينة` : `Loaded ${sourceId} into Preview`);
              }
            }}
            onTakeSourceToProgram={handleTakeSourceToProgram}
          />
        )}

        {activeTab === 'inputs' && (
          <StudioInputsAndMixer
            lang={lang}
            videoDevices={videoDevices}
            audioDevices={audioDevices}
            cameraSlots={cameraSlots}
            screenActive={screenActive}
            screenError={screenError}
            posterUrl={posterUrl}
            videoClipUrl={videoClipUrl}
            mediaImages={mediaImages}
            mediaVideos={mediaVideos}
            audioChannels={audioChannels}
            audioPresets={audioPresets}
            canManageInputs={currentPermissions.manage_inputs}
            onRefreshDevices={refreshDevices}
            onSelectCameraDevice={handleSelectCameraDevice}
            onToggleCameraSlot={handleToggleCameraSlot}
            onToggleSyntheticCameraSlot={handleToggleSyntheticCameraSlot}
            onToggleScreenShare={handleToggleScreenShare}
            onChangePosterUrl={setPosterUrl}
            onUploadPosterFile={async (file) => {
              const fd = new FormData();
              fd.append('logo', file);
              const res = await studioFetch<{ imageUrl: string }>(
                '/api/studio/logos/upload',
                { method: 'POST', body: fd },
                actor
              );
              setPosterUrl(res.imageUrl);
              toast.success(isAr ? 'تم رفع بوستر الانتظار' : 'Standby poster uploaded');
            }}
            onChangeVideoClipUrl={setVideoClipUrl}
            onUpdateAudioChannel={handleUpdateAudioChannel}
            onConnectAudioChannelStream={handleConnectAudioChannelStream}
            onDisconnectAudioChannelStream={handleDisconnectAudioChannelStream}
            onAddAudioChannel={handleAddAudioChannel}
            onRemoveAudioChannel={handleRemoveAudioChannel}
            onApplyChannelPreset={handleApplyChannelPreset}
            onLoadMixerPreset={handleLoadMixerPreset}
            onSaveMixerPreset={handleSaveMixerPreset}
            onDeleteMixerPreset={handleDeleteMixerPreset}
            onMuteAllInputs={handleMuteAllInputs}
            onResetMixer={handleResetMixer}
            onResetClipIndicators={() => {
              audioMixerRef.current?.resetClipIndicators();
              setAudioChannels((prev) => prev.map((c) => ({ ...c, clipping: false })));
            }}
            onPlayAudioTestTone={(id) => audioMixerRef.current?.playTestTone(id)}
          />
        )}

        {activeTab === 'logo' && (
          <StudioLogoTab
            lang={lang}
            logoConfig={logoConfig}
            logoPresets={overview?.logoPresets || []}
            mediaImages={mediaImages}
            canManageLogo={currentPermissions.manage_logo}
            onUpdateLogo={persistLogoConfig}
            onUploadLogoFile={async (file) => {
              const fd = new FormData();
              fd.append('logo', file);
              const res = await studioFetch<{ imageUrl: string }>(
                '/api/studio/logos/upload',
                { method: 'POST', body: fd },
                actor
              );
              await persistLogoConfig({ ...logoConfig, imageUrl: res.imageUrl, enabled: true, label: file.name });
              toast.success(isAr ? 'تم رفع الشعار وتفعيله' : 'Logo uploaded & enabled');
            }}
            onSavePreset={async (name, config) => {
              await studioFetch(
                '/api/studio/logos/presets',
                { method: 'POST', body: JSON.stringify({ name, image_url: config.imageUrl, config }) },
                actor
              );
              await loadOverview();
              toast.success(isAr ? 'تم حفظ قالب الشعار' : 'Logo preset saved');
            }}
            onDeletePreset={async (id) => {
              await studioFetch(`/api/studio/logos/presets/${id}`, { method: 'DELETE' }, actor);
              await loadOverview();
            }}
          />
        )}

        {activeTab === 'graphics' && (
          <StudioGraphicsEditorTab
            lang={lang}
            activeGraphic={lowerThird}
            queue={overview?.lowerThirdQueue || []}
            presets={overview?.graphicsPresets || []}
            state={state}
            canUndo={ltUndoStack.length > 0}
            canRedo={ltRedoStack.length > 0}
            canEditGraphics={currentPermissions.edit_graphics}
            autoHideRemainingSec={autoHideRemaining}
            onChangeGraphic={(next) => handleLowerThirdChange(next, true)}
            onShowLive={handleShowLowerThirdLive}
            onHideLive={handleHideLowerThirdLive}
            onUndo={() => {
              const prev = ltUndoStack[ltUndoStack.length - 1];
              if (!prev) return;
              setLtUndoStack((s) => s.slice(0, -1));
              setLtRedoStack((s) => [...s, lowerThird]);
              handleLowerThirdChange(prev, false);
            }}
            onRedo={() => {
              const next = ltRedoStack[ltRedoStack.length - 1];
              if (!next) return;
              setLtRedoStack((s) => s.slice(0, -1));
              setLtUndoStack((s) => [...s, lowerThird]);
              handleLowerThirdChange(next, false);
            }}
            onUpdateQueue={async (nextQueue) => {
              await studioFetch(
                '/api/studio/graphics/queue',
                { method: 'PUT', body: JSON.stringify({ queue: nextQueue }) },
                actor
              );
              await loadOverview();
            }}
            onSavePreset={async (name, graphic) => {
              await studioFetch(
                '/api/studio/graphics/presets',
                { method: 'POST', body: JSON.stringify({ name, category: graphic.category, graphic }) },
                actor
              );
              await loadOverview();
              toast.success(isAr ? 'تم حفظ قالب الشريط' : 'Lower-third preset saved');
            }}
            onDeletePreset={async (id) => {
              await studioFetch(`/api/studio/graphics/presets/${id}`, { method: 'DELETE' }, actor);
              await loadOverview();
            }}
          />
        )}

        {activeTab === 'destinations' && (
          <StudioDestinationsAndEncoderTab
            lang={lang}
            destinations={overview?.destinations || []}
            encoderSettings={encoderSettings}
            preflight={preflight}
            canManageDestinations={currentPermissions.manage_destinations}
            canControlBroadcast={currentPermissions.control_broadcast}
            onRunPreflight={async () => {
              const report = await studioFetch<StudioPreflightResult>('/api/studio/preflight', {}, actor);
              setPreflight(report);
            }}
            onCreateDestination={async (payload: {
              name: string;
              platform: StreamPlatform;
              rtmp_url: string;
              stream_key: string;
              enabled: boolean;
              bitrate_kbps: number;
              resolution: StudioResolution;
              fps: StudioFps;
            }) => {
              await studioFetch('/api/studio/destinations', { method: 'POST', body: JSON.stringify(payload) }, actor);
              await loadOverview();
              toast.success(isAr ? 'تمت إضافة منصة البث' : 'Destination saved with encrypted key');
            }}
            onUpdateDestination={async (id, payload) => {
              await studioFetch(`/api/studio/destinations/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }, actor);
              await loadOverview();
            }}
            onDeleteDestination={async (id) => {
              await studioFetch(`/api/studio/destinations/${id}`, { method: 'DELETE' }, actor);
              await loadOverview();
              toast.info(isAr ? 'تم حذف منصة البث' : 'Destination deleted');
            }}
            onSaveEncoderSettings={async (next) => {
              const saved = await studioFetch<StudioEncoderSettings>(
                '/api/studio/encoder',
                { method: 'POST', body: JSON.stringify(next) },
                actor
              );
              setEncoderSettings(saved);
              toast.success(isAr ? 'تم حفظ إعدادات الجودة' : 'Encoder settings saved');
            }}
          />
        )}

        {activeTab === 'recordings' && (
          <StudioRecordingsAndMonitorTab
            lang={lang}
            health={health}
            recordings={overview?.recordings || []}
            sessions={overview?.sessions || []}
            recordingSettings={recordingSettings}
            storageStats={storageStats}
            supportedMimeLabel={supportedMimeLabel}
            recordingState={recordingState}
            localRecordingSec={localRecordingSec}
            estimatedRecordingBytes={estimatedRecordingBytes}
            recordingError={recordingError}
            canManageRecordings={currentPermissions.manage_recordings}
            onStartLocalRecording={handleStartLocalRecording}
            onPauseLocalRecording={handlePauseLocalRecording}
            onResumeLocalRecording={handleResumeLocalRecording}
            onStopLocalRecording={handleStopLocalRecording}
            onSaveRecordingSettings={async (next) => {
              const saved = await studioFetch<StudioRecordingSettings>(
                '/api/studio/recording-settings',
                { method: 'PUT', body: JSON.stringify(next) },
                actor
              );
              setRecordingSettings(saved);
              toast.success(isAr ? 'تم حفظ إعدادات التسجيل' : 'Recording settings saved');
            }}
            onRenameRecording={async (id, title) => {
              await studioFetch(
                `/api/studio/recordings/${id}`,
                { method: 'PATCH', body: JSON.stringify({ title }) },
                actor
              );
              await loadOverview();
              toast.success(isAr ? 'تم تعديل اسم التسجيل' : 'Recording renamed');
            }}
            onDeleteRecording={async (id) => {
              await studioFetch(`/api/studio/recordings/${id}`, { method: 'DELETE' }, actor);
              await loadOverview();
              toast.info(isAr ? 'تم حذف التسجيل' : 'Recording deleted');
            }}
          />
        )}

        {activeTab === 'production_os' && (
          <StudioProductionOsTab
            lang={lang}
            onTakeSceneLiveDirect={(sceneId) => {
              setProgramSceneId(sceneId);
              setProgramSceneOverride(null);
            }}
          />
        )}

        {activeTab === 'permissions' && (
          <StudioPermissionsTab
            lang={lang}
            roles={overview?.roles || []}
            auditLogs={overview?.auditLogs || []}
            activeActor={actor}
            onUpdateRolePermissions={async (roleKey: BroadcastRoleKey, patch) => {
              await studioFetch(`/api/studio/permissions/${roleKey}`, { method: 'PATCH', body: JSON.stringify(patch) }, actor);
              await loadOverview();
              toast.success(isAr ? 'تم تحديث الصلاحيات' : 'Role permissions updated');
            }}
          />
        )}
      </SectionTransition>

      {/* Program Output Protection Confirmation Modal */}
      <AnimatedModal open={Boolean(pendingProgramConfirm)} onClose={() => setPendingProgramConfirm(null)}>
        {pendingProgramConfirm && (
          <div
            data-testid="program-guard-confirm-modal"
            className="w-full max-w-md studio-surface rounded-2xl p-5 space-y-4 shadow-[var(--shadow-lg)] border border-[var(--semantic-danger)]/40"
          >
            <div className="flex items-center gap-2.5 text-[var(--semantic-danger)]">
              <ShieldAlert className="w-5 h-5 shrink-0" />
              <h4 className="text-sm font-bold text-[var(--text-primary)]">
                {isAr ? pendingProgramConfirm.titleAr : pendingProgramConfirm.titleEn}
              </h4>
            </div>
            <p className="text-xs text-[var(--text-secondary)]">
              {isAr ? pendingProgramConfirm.descAr : pendingProgramConfirm.descEn}
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                data-testid="program-guard-cancel-btn"
                onClick={() => setPendingProgramConfirm(null)}
                className="px-3.5 py-2 rounded-xl studio-btn-secondary text-xs font-semibold cursor-pointer"
              >
                {isAr ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="button"
                data-testid="program-guard-confirm-btn"
                onClick={() => {
                  const fn = pendingProgramConfirm.run;
                  setPendingProgramConfirm(null);
                  fn();
                }}
                className="px-4 py-2 rounded-xl bg-[var(--semantic-live)] text-white text-xs font-bold cursor-pointer"
              >
                {isAr ? 'تأكيد النقل للبث' : 'Confirm Switch'}
              </button>
            </div>
          </div>
        )}
      </AnimatedModal>
    </div>
  );
};
