// © 2026 Jonathan. All Rights Reserved.
import type {
  AudioChannelDspConfig,
  AudioChannelPresetType,
  AudioChannelState,
  BroadcastLogoConfig,
  BroadcastPermissionAction,
  BroadcastRoleKey,
  LowerThirdGraphic,
  MultiviewConfig,
  MultiviewGridLayout,
  MultiviewTileConfig,
  OverlayScope,
  PreviewProgramSettings,
  SceneConfig,
  StreamPlatform,
  StudioEncoderSettings,
  StudioRecordingSettings,
  StudioResolution,
  TransitionEasing,
} from './studioTypes';

export const DEFAULT_ENCODER_SETTINGS: StudioEncoderSettings = {
  resolution: '1280x720',
  fps: 30,
  videoBitrateKbps: 3000,
  audioBitrateKbps: 128,
  keyframeIntervalSec: 2,
  qualityPreset: 'standard_720p',
  transitionType: 'crossfade',
  transitionDurationMs: 500,
  recordWhileStreaming: true,
  safeAreaOverlay: false,
  lowLatencyMode: true,
};

export const DEFAULT_PREVIEW_PROGRAM_SETTINGS: PreviewProgramSettings = {
  confirmProgramSwitch: false,
  transitionType: 'crossfade',
  transitionDurationMs: 500,
  transitionEasing: 'ease-in-out',
  fadeToBlackDurationMs: 650,
  logoScope: 'global',
  lowerThirdScope: 'global',
  logoSceneIds: [],
  lowerThirdSceneIds: [],
};

export const DEFAULT_RECORDING_SETTINGS: StudioRecordingSettings = {
  format: 'webm',
  resolution: '1280x720',
  fps: 30,
  videoBitrateKbps: 3500,
  audioBitrateKbps: 128,
  filenamePrefix: 'churchly-service',
  autoChunkIntervalSec: 15,
  autoRecordWithStream: false,
};

export const DEFAULT_LOGO_CONFIG: BroadcastLogoConfig = {
  enabled: false,
  imageUrl: '',
  label: 'Church Logo',
  corner: 'top-right',
  offsetXPct: 4,
  offsetYPct: 4,
  widthPct: 9,
  opacity: 0.88,
  rounded: true,
  dropShadow: true,
  respectSafeArea: true,
};

export const DEFAULT_LOWER_THIRD: LowerThirdGraphic = {
  id: 'lt-default',
  name: 'Speaker Lower Third',
  category: 'speaker',
  visible: false,
  primaryText: 'القس يوحنا مرقس · Pastor John Mark',
  secondaryText: 'عظة الأحد — الرجاء الحي · Sunday Service Message',
  badgeText: 'مباشر · LIVE',
  textDirection: 'auto',
  fontFamily: 'IBM Plex Sans Arabic',
  primaryFontSize: 32,
  secondaryFontSize: 20,
  fontWeight: 700,
  textAlign: 'start',
  templateStyle: 'sanctuary_glass',
  backgroundType: 'gradient',
  backgroundColor: '#101A28',
  gradientColorTo: '#135E4C',
  gradientAngle: 120,
  accentColor: '#D1A954',
  primaryTextColor: '#F6F4EE',
  secondaryTextColor: '#D5DBD7',
  backgroundOpacity: 0.92,
  blurPx: 12,
  borderColor: '#D1A954',
  borderWidth: 1,
  borderRadius: 14,
  shadowEnabled: true,
  showAccentBar: true,
  accentBarPosition: 'start',
  paddingX: 24,
  paddingY: 16,
  anchor: 'bottom-right',
  customXPct: 5,
  customYPct: 82,
  maxWidthPct: 58,
  safeAreaMarginPct: 5,
  entranceAnimation: 'slide-up',
  exitAnimation: 'fade',
  animationDurationMs: 420,
  continuousEffect: 'none',
  autoHideSeconds: 0,
  layerOrder: 10,
};

export const DEFAULT_CHANNEL_DSP: AudioChannelDspConfig = {
  highPassEnabled: false,
  highPassHz: 90,
  eqLowDb: 0,
  eqMidDb: 0,
  eqHighDb: 0,
  compressorEnabled: false,
  compressorThresholdDb: -20,
  compressorRatio: 4,
  noiseGateEnabled: false,
  noiseGateThresholdDb: -52,
};

export function buildDefaultAudioChannels(): AudioChannelState[] {
  const mk = (
    id: string,
    kind: AudioChannelState['kind'],
    labelEn: string,
    labelAr: string,
    gain: number,
    preset: AudioChannelPresetType,
    dspPatch: Partial<AudioChannelDspConfig> = {},
    opts: { ns?: boolean; aec?: boolean; agc?: boolean } = {}
  ): AudioChannelState => ({
    id,
    kind,
    labelEn,
    labelAr,
    enabled: true,
    connected: kind === 'presentation' || kind === 'master',
    gain,
    pan: 0,
    muted: false,
    solo: false,
    monitorEnabled: false,
    levelDb: -60,
    peakDb: -60,
    clipping: false,
    preset,
    noiseSuppression: opts.ns ?? (kind === 'mic'),
    echoCancellation: opts.aec ?? (kind === 'mic'),
    autoGainControl: opts.agc ?? false,
    dsp: {
      ...DEFAULT_CHANNEL_DSP,
      ...dspPatch,
    },
  });

  return [
    mk('mic-main', 'mic', 'Main Church Mic', 'الميكروفون الرئيسي', 1.0, 'speech', {
      highPassEnabled: true,
      highPassHz: 95,
      compressorEnabled: true,
      compressorThresholdDb: -18,
      compressorRatio: 4,
      noiseGateEnabled: true,
      noiseGateThresholdDb: -52,
    }),
    mk('mic-preacher', 'mic', 'Preacher Mic', 'ميكروفون الواعظ', 1.1, 'preacher', {
      highPassEnabled: true,
      highPassHz: 110,
      eqLowDb: -1.5,
      eqMidDb: 2.5,
      eqHighDb: 2,
      compressorEnabled: true,
      compressorThresholdDb: -22,
      compressorRatio: 4.5,
      noiseGateEnabled: true,
      noiseGateThresholdDb: -48,
    }),
    mk('mic-worship', 'mic', 'Worship Team Mic', 'ميكروفون التسبيح', 0.95, 'worship', {
      highPassEnabled: true,
      highPassHz: 80,
      eqLowDb: 1.5,
      eqMidDb: 1,
      eqHighDb: 2.5,
      compressorEnabled: true,
      compressorThresholdDb: -16,
      compressorRatio: 3,
    }),
    mk('mic-camera', 'mic', 'Camera Mic', 'ميكروفون الكاميرا', 0.65, 'general', {
      highPassEnabled: true,
      highPassHz: 120,
      compressorEnabled: false,
    }),
    mk(
      'ext-interface',
      'external',
      'External Interface / USB Mixer',
      'مكسر خارجي / واجهة صوت',
      1.0,
      'external_mixer',
      { highPassEnabled: false, compressorEnabled: false },
      { ns: false, aec: false, agc: false }
    ),
    mk('aux-input', 'aux', 'Aux / Background Music', 'مدخل Aux / موسيقى', 0.8, 'media', {}, { ns: false, aec: false }),
    mk('presentation', 'presentation', 'Presentation Audio', 'صوت الشرائح', 1.0, 'media', {}, { ns: false, aec: false }),
    mk('media', 'media', 'Video Playback Audio', 'صوت الفيديو', 0.85, 'media', {}, { ns: false, aec: false }),
    mk(
      'master',
      'master',
      'Master Output Mix',
      'المخرج الصوتي الرئيسي',
      1.0,
      'master',
      { compressorEnabled: true, compressorThresholdDb: -6, compressorRatio: 8 },
      { ns: false, aec: false }
    ),
  ];
}

export function applyAudioChannelPreset(
  channel: AudioChannelState,
  preset: AudioChannelPresetType
): AudioChannelState {
  switch (preset) {
    case 'preacher':
      return {
        ...channel,
        preset,
        noiseSuppression: true,
        echoCancellation: true,
        autoGainControl: false,
        dsp: {
          ...channel.dsp,
          highPassEnabled: true,
          highPassHz: 110,
          eqLowDb: -1.5,
          eqMidDb: 2.5,
          eqHighDb: 2,
          compressorEnabled: true,
          compressorThresholdDb: -22,
          compressorRatio: 4.5,
          noiseGateEnabled: true,
          noiseGateThresholdDb: -48,
        },
      };
    case 'speech':
      return {
        ...channel,
        preset,
        noiseSuppression: true,
        echoCancellation: true,
        autoGainControl: false,
        dsp: {
          ...channel.dsp,
          highPassEnabled: true,
          highPassHz: 95,
          eqLowDb: -1,
          eqMidDb: 2,
          eqHighDb: 1,
          compressorEnabled: true,
          compressorThresholdDb: -19,
          compressorRatio: 4,
          noiseGateEnabled: true,
          noiseGateThresholdDb: -52,
        },
      };
    case 'worship':
      return {
        ...channel,
        preset,
        noiseSuppression: false,
        echoCancellation: false,
        autoGainControl: false,
        dsp: {
          ...channel.dsp,
          highPassEnabled: true,
          highPassHz: 75,
          eqLowDb: 1.5,
          eqMidDb: 0.5,
          eqHighDb: 2.5,
          compressorEnabled: true,
          compressorThresholdDb: -15,
          compressorRatio: 3,
          noiseGateEnabled: false,
        },
      };
    case 'external_mixer':
      return {
        ...channel,
        preset,
        noiseSuppression: false,
        echoCancellation: false,
        autoGainControl: false,
        dsp: {
          ...channel.dsp,
          highPassEnabled: false,
          eqLowDb: 0,
          eqMidDb: 0,
          eqHighDb: 0,
          compressorEnabled: false,
          noiseGateEnabled: false,
        },
      };
    case 'media':
    case 'master':
    case 'general':
    default:
      return {
        ...channel,
        preset,
        dsp: {
          ...channel.dsp,
          highPassEnabled: preset === 'general',
          highPassHz: 90,
          eqLowDb: 0,
          eqMidDb: 0,
          eqHighDb: 0,
          compressorEnabled: preset === 'master',
          noiseGateEnabled: false,
        },
      };
  }
}

export function buildDefaultMultiviewConfig(): MultiviewConfig {
  const tiles: MultiviewTileConfig[] = [
    { id: 'mv-program', sourceId: 'program', labelEn: 'PROGRAM (PGM)', labelAr: 'البث المباشر (PGM)', audioChannelId: 'master' },
    { id: 'mv-preview', sourceId: 'preview', labelEn: 'PREVIEW (PVW)', labelAr: 'المعاينة (PVW)', audioChannelId: 'master' },
    { id: 'mv-cam1', sourceId: 'camera-1', labelEn: 'Camera 1 (Main)', labelAr: 'كاميرا ١ (الرئيسية)', audioChannelId: 'mic-main' },
    { id: 'mv-cam2', sourceId: 'camera-2', labelEn: 'Camera 2 (Pulpit)', labelAr: 'كاميرا ٢ (المنبر)', audioChannelId: 'mic-preacher' },
    { id: 'mv-cam3', sourceId: 'camera-3', labelEn: 'Camera 3 (Choir)', labelAr: 'كاميرا ٣ (التسبيح)', audioChannelId: 'mic-worship' },
    { id: 'mv-slides', sourceId: 'presentation-live', labelEn: 'Bible / Hymns Slides', labelAr: 'شرائح الكتاب والترانيم', audioChannelId: 'presentation' },
    { id: 'mv-screen', sourceId: 'screen-1', labelEn: 'Screen Share', labelAr: 'مشاركة الشاشة', audioChannelId: 'aux-input' },
    { id: 'mv-poster', sourceId: 'poster-1', labelEn: 'Standby Poster', labelAr: 'بوستر الانتظار' },
    { id: 'mv-video', sourceId: 'video-1', labelEn: 'Video Playback', labelAr: 'مشغل الفيديو', audioChannelId: 'media' },
  ];
  return {
    layout: '3x3',
    showLabels: true,
    showAudioMeters: true,
    showResolutionBadges: true,
    tileCompactness: 'normal',
    qualityMode: 'balanced',
    clickAction: 'preview',
    tiles,
  };
}

export function getMultiviewDimensions(layout: MultiviewGridLayout): { cols: number; rows: number; maxTiles: number } {
  switch (layout) {
    case '2x2':
      return { cols: 2, rows: 2, maxTiles: 4 };
    case '3x2':
      return { cols: 3, rows: 2, maxTiles: 6 };
    case '4x2':
      return { cols: 4, rows: 2, maxTiles: 8 };
    case '4x3':
      return { cols: 4, rows: 3, maxTiles: 12 };
    case '3x3':
    default:
      return { cols: 3, rows: 3, maxTiles: 9 };
  }
}

export function reorderMultiviewTiles(
  tiles: MultiviewTileConfig[],
  fromId: string,
  toId: string
): MultiviewTileConfig[] {
  if (fromId === toId) return tiles;
  const fromIdx = tiles.findIndex((t) => t.id === fromId);
  const toIdx = tiles.findIndex((t) => t.id === toId);
  if (fromIdx === -1 || toIdx === -1) return tiles;
  const next = [...tiles];
  const [moved] = next.splice(fromIdx, 1);
  next.splice(toIdx, 0, moved);
  return next;
}

export function applyTransitionEasing(t: number, easing: TransitionEasing = 'ease-in-out'): number {
  const p = Math.max(0, Math.min(1, t));
  switch (easing) {
    case 'linear':
      return p;
    case 'ease-out':
      return 1 - Math.pow(1 - p, 2);
    case 'cubic':
      return p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
    case 'ease-in-out':
    default:
      return p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
  }
}

export function computeWipeClipRect(
  width: number,
  height: number,
  progress: number,
  direction: 'wipe-left' | 'wipe-right' | 'wipe-up' | 'wipe-down'
): { x: number; y: number; w: number; h: number } {
  const p = Math.max(0, Math.min(1, progress));
  switch (direction) {
    case 'wipe-left': {
      const w = Math.round(width * p);
      return { x: width - w, y: 0, w, h: height };
    }
    case 'wipe-right': {
      const w = Math.round(width * p);
      return { x: 0, y: 0, w, h: height };
    }
    case 'wipe-up': {
      const h = Math.round(height * p);
      return { x: 0, y: height - h, w: width, h };
    }
    case 'wipe-down': {
      const h = Math.round(height * p);
      return { x: 0, y: 0, w: width, h };
    }
  }
}

export function shouldShowOverlayForScene(
  scope: OverlayScope,
  allowedSceneIds: number[],
  sceneId: number
): boolean {
  if (scope === 'global') return true;
  if (!Array.isArray(allowedSceneIds) || allowedSceneIds.length === 0) return true;
  return allowedSceneIds.includes(sceneId);
}

export function clampPan(pan: number): number {
  if (!Number.isFinite(pan)) return 0;
  return Math.max(-1, Math.min(1, Math.round(pan * 100) / 100));
}

export function isChannelClipping(peakDb: number, thresholdDb = -0.5): boolean {
  return peakDb >= thresholdDb;
}

export function formatStorageBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function sanitizeRecordingFilenamePrefix(prefix: string): string {
  const clean = (prefix || 'churchly-service')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 42);
  return clean || 'churchly-service';
}

export const QUALITY_PRESETS: Record<
  Exclude<StudioEncoderSettings['qualityPreset'], 'custom'>,
  { resolution: StudioResolution; fps: 30; videoBitrateKbps: number; audioBitrateKbps: 128 | 192; labelEn: string; labelAr: string }
> = {
  low_bandwidth: {
    resolution: '1280x720',
    fps: 30,
    videoBitrateKbps: 1800,
    audioBitrateKbps: 128,
    labelEn: 'Low Bandwidth (720p · 1800 kbps)',
    labelAr: 'إنترنت محدود (720p · 1800 kbps)',
  },
  standard_720p: {
    resolution: '1280x720',
    fps: 30,
    videoBitrateKbps: 3000,
    audioBitrateKbps: 128,
    labelEn: 'Standard Church HD (720p · 3000 kbps)',
    labelAr: 'جودة الكنيسة القياسية (720p · 3000 kbps)',
  },
  high_1080p: {
    resolution: '1920x1080',
    fps: 30,
    videoBitrateKbps: 4500,
    audioBitrateKbps: 192,
    labelEn: 'Full HD (1080p · 4500 kbps)',
    labelAr: 'جودة عالية Full HD (1080p · 4500 kbps)',
  },
  ultra_1080p: {
    resolution: '1920x1080',
    fps: 30,
    videoBitrateKbps: 6000,
    audioBitrateKbps: 192,
    labelEn: 'Ultra Broadcast (1080p · 6000 kbps)',
    labelAr: 'جودة بث فائقة (1080p · 6000 kbps)',
  },
};

export const PLATFORM_RTMP_DEFAULTS: Record<
  StreamPlatform,
  { name: string; defaultUrl: string; hintEn: string; hintAr: string }
> = {
  youtube: {
    name: 'YouTube Live',
    defaultUrl: 'rtmp://a.rtmp.youtube.com/live2',
    hintEn: 'Paste the Stream Key from YouTube Studio -> Go Live.',
    hintAr: 'انسخ مفتاح البث (Stream Key) من YouTube Studio -> البث المباشر.',
  },
  facebook: {
    name: 'Facebook Live',
    defaultUrl: 'rtmps://live-api-s.facebook.com:443/rtmp/',
    hintEn: 'Paste the Persistent Stream Key from Facebook Live Producer.',
    hintAr: 'انسخ مفتاح البث الدائم من Facebook Live Producer (يدعم RTMPS المشفر).',
  },
  custom: {
    name: 'Custom RTMP / RTMPS',
    defaultUrl: 'rtmp://',
    hintEn: 'Enter any valid rtmp:// or rtmps:// ingest server URL and key.',
    hintAr: 'أدخل رابط خادم rtmp:// أو rtmps:// ومفتاح البث الخاص بالمنصة.',
  },
};

export function parseResolutionDimensions(resolution: StudioResolution): { width: number; height: number } {
  return resolution === '1920x1080' ? { width: 1920, height: 1080 } : { width: 1280, height: 720 };
}

export function maskStreamKey(key: string): string {
  const clean = (key || '').trim();
  if (!clean) return '';
  if (clean.length <= 4) return '••••';
  return `••••••••${clean.slice(-4)}`;
}

export function validateRtmpUrl(rawUrl: string): { valid: boolean; normalized: string; error?: string } {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) {
    return { valid: false, normalized: '', error: 'RTMP server URL is required' };
  }
  if (/[\r\n\0|]/.test(trimmed)) {
    return { valid: false, normalized: '', error: 'RTMP URL contains forbidden control or separator characters' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, normalized: '', error: 'Invalid RTMP URL format' };
  }
  if (parsed.protocol !== 'rtmp:' && parsed.protocol !== 'rtmps:') {
    return { valid: false, normalized: '', error: 'URL must start with rtmp:// or rtmps://' };
  }
  if (!parsed.hostname) {
    return { valid: false, normalized: '', error: 'RTMP hostname is required' };
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const normalizedHost = host.startsWith('::ffff:') ? host.slice(7) : host;
  if (
    host === 'localhost' ||
    host === '::1' ||
    normalizedHost === '127.0.0.1' ||
    normalizedHost === '0.0.0.0' ||
    normalizedHost.startsWith('127.') ||
    normalizedHost.startsWith('169.254.') ||
    normalizedHost.startsWith('10.') ||
    normalizedHost.startsWith('192.168.') ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(normalizedHost) ||
    host.startsWith('fe80:') ||
    host.startsWith('fc') ||
    host.startsWith('fd')
  ) {
    return { valid: false, normalized: '', error: 'Private or loopback RTMP destinations are blocked for safety' };
  }
  return { valid: true, normalized: trimmed };
}

export function buildFullRtmpTarget(rtmpUrl: string, streamKey: string): string {
  const base = rtmpUrl.trim().replace(/\/+$/, '');
  const key = streamKey.trim().replace(/^\/+/, '').replace(/[\r\n\0]/g, '');
  if (/[\r\n\0]/.test(base) || /[|]/.test(base) || /[|]/.test(key)) {
    throw new Error('RTMP URL or stream key contains forbidden separator/control characters');
  }
  return `${base}/${key}`;
}

export function computeBitrateHealth(
  measuredKbps: number,
  targetKbps: number,
  droppedFrames: number,
  totalFrames: number
): 'excellent' | 'good' | 'fair' | 'poor' {
  if (targetKbps <= 0) return 'good';
  const ratio = measuredKbps / targetKbps;
  const dropRatio = totalFrames > 20 ? droppedFrames / totalFrames : 0;
  if (dropRatio > 0.08 || ratio < 0.45) return 'poor';
  if (dropRatio > 0.03 || ratio < 0.72) return 'fair';
  if (ratio >= 0.88 && dropRatio <= 0.01) return 'excellent';
  return 'good';
}

export function computePiPRect(
  canvasWidth: number,
  canvasHeight: number,
  corner: SceneConfig['pipCorner'] = 'bottom-right',
  widthPct = 28,
  marginPct = 4
): { x: number; y: number; w: number; h: number } {
  const clampedPct = Math.max(16, Math.min(48, widthPct));
  const w = Math.round((canvasWidth * clampedPct) / 100);
  const h = Math.round((w * 9) / 16);
  const mx = Math.round((canvasWidth * marginPct) / 100);
  const my = Math.round((canvasHeight * marginPct) / 100);
  switch (corner) {
    case 'top-left':
      return { x: mx, y: my, w, h };
    case 'top-right':
      return { x: canvasWidth - w - mx, y: my, w, h };
    case 'bottom-left':
      return { x: mx, y: canvasHeight - h - my, w, h };
    case 'bottom-right':
    default:
      return { x: canvasWidth - w - mx, y: canvasHeight - h - my, w, h };
  }
}

export function computeLogoRect(
  canvasWidth: number,
  canvasHeight: number,
  naturalWidth: number,
  naturalHeight: number,
  config: BroadcastLogoConfig
): { x: number; y: number; w: number; h: number } {
  const safeExtra = config.respectSafeArea ? 2 : 0;
  const widthPct = Math.max(3, Math.min(35, config.widthPct));
  const w = Math.round((canvasWidth * widthPct) / 100);
  const ratio = naturalWidth > 0 && naturalHeight > 0 ? naturalHeight / naturalWidth : 1;
  const h = Math.max(16, Math.round(w * ratio));
  const ox = Math.round((canvasWidth * (config.offsetXPct + safeExtra)) / 100);
  const oy = Math.round((canvasHeight * (config.offsetYPct + safeExtra)) / 100);
  switch (config.corner) {
    case 'top-left':
      return { x: ox, y: oy, w, h };
    case 'bottom-left':
      return { x: ox, y: canvasHeight - h - oy, w, h };
    case 'bottom-right':
      return { x: canvasWidth - w - ox, y: canvasHeight - h - oy, w, h };
    case 'top-right':
    default:
      return { x: canvasWidth - w - ox, y: oy, w, h };
  }
}

export function computeLowerThirdPosition(
  canvasWidth: number,
  canvasHeight: number,
  boxWidth: number,
  boxHeight: number,
  graphic: LowerThirdGraphic
): { x: number; y: number } {
  const marginX = Math.round((canvasWidth * Math.max(2, Math.min(12, graphic.safeAreaMarginPct))) / 100);
  const marginY = Math.round((canvasHeight * Math.max(2, Math.min(12, graphic.safeAreaMarginPct))) / 100);
  switch (graphic.anchor) {
    case 'top-left':
      return { x: marginX, y: marginY };
    case 'top-center':
      return { x: Math.round((canvasWidth - boxWidth) / 2), y: marginY };
    case 'top-right':
      return { x: canvasWidth - boxWidth - marginX, y: marginY };
    case 'bottom-left':
      return { x: marginX, y: canvasHeight - boxHeight - marginY };
    case 'bottom-center':
      return { x: Math.round((canvasWidth - boxWidth) / 2), y: canvasHeight - boxHeight - marginY };
    case 'custom': {
      const cx = Math.round((canvasWidth * Math.max(0, Math.min(90, graphic.customXPct))) / 100);
      const cy = Math.round((canvasHeight * Math.max(0, Math.min(90, graphic.customYPct))) / 100);
      return {
        x: Math.max(0, Math.min(canvasWidth - boxWidth, cx)),
        y: Math.max(0, Math.min(canvasHeight - boxHeight, cy)),
      };
    }
    case 'bottom-right':
    default:
      return { x: canvasWidth - boxWidth - marginX, y: canvasHeight - boxHeight - marginY };
  }
}

export function formatStudioClock(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const DEFAULT_ROLE_PERMISSIONS: Record<
  BroadcastRoleKey,
  {
    displayName: string;
    displayNameAr: string;
    permissions: Record<BroadcastPermissionAction, boolean>;
  }
> = {
  director: {
    displayName: 'Broadcast Director (Admin)',
    displayNameAr: 'مدير البث المباشر (صلاحية كاملة)',
    permissions: {
      manage_inputs: true,
      switch_scenes: true,
      edit_graphics: true,
      manage_logo: true,
      control_broadcast: true,
      manage_destinations: true,
      manage_recordings: true,
      manage_permissions: true,
    },
  },
  operator: {
    displayName: 'Broadcast & Slide Operator',
    displayNameAr: 'مشغل البث والمشاهد',
    permissions: {
      manage_inputs: true,
      switch_scenes: true,
      edit_graphics: true,
      manage_logo: true,
      control_broadcast: true,
      manage_destinations: false,
      manage_recordings: true,
      manage_permissions: false,
    },
  },
  graphics: {
    displayName: 'Graphics & Audio Operator',
    displayNameAr: 'مسؤول الجرافيكس والصوت',
    permissions: {
      manage_inputs: true,
      switch_scenes: false,
      edit_graphics: true,
      manage_logo: true,
      control_broadcast: false,
      manage_destinations: false,
      manage_recordings: false,
      manage_permissions: false,
    },
  },
  viewer: {
    displayName: 'Monitor / Viewer Only',
    displayNameAr: 'مراقب (قراءة ومشاهدة فقط)',
    permissions: {
      manage_inputs: false,
      switch_scenes: false,
      edit_graphics: false,
      manage_logo: false,
      control_broadcast: false,
      manage_destinations: false,
      manage_recordings: false,
      manage_permissions: false,
    },
  },
};
