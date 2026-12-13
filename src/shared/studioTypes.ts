// © 2026 Jonathan. All Rights Reserved.
import type { UILanguage } from './types';

export type StudioResolution = '1280x720' | '1920x1080';
export type StudioFps = 24 | 30 | 60;

export type SceneLayoutType =
  | 'full_camera'
  | 'full_presentation'
  | 'camera_pip_presentation'
  | 'presentation_pip_camera'
  | 'split_side_by_side'
  | 'poster_standby'
  | 'video_playback'
  | 'black_standby';

export type StudioTransitionType =
  | 'cut'
  | 'fade'
  | 'crossfade'
  | 'slide-left'
  | 'slide-right'
  | 'dissolve'
  | 'wipe-left'
  | 'wipe-right'
  | 'wipe-up'
  | 'wipe-down';

export type TransitionEasing = 'linear' | 'ease-in-out' | 'ease-out' | 'cubic';
export type OverlayScope = 'global' | 'scene';

export interface PreviewProgramSettings {
  confirmProgramSwitch: boolean;
  transitionType: StudioTransitionType;
  transitionDurationMs: number;
  transitionEasing: TransitionEasing;
  fadeToBlackDurationMs: number;
  logoScope: OverlayScope;
  lowerThirdScope: OverlayScope;
  logoSceneIds: number[];
  lowerThirdSceneIds: number[];
}

export type PipCorner = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';

export interface SceneConfig {
  layout: SceneLayoutType;
  primarySourceId: string; // e.g. 'camera-1', 'camera-2', 'camera-3', 'screen-1', 'presentation-live', 'poster-1', 'video-1', 'black'
  secondarySourceId?: string;
  pipCorner?: PipCorner;
  pipWidthPct?: number; // 18..45
  splitRatio?: number; // 0.3..0.7
  backgroundColor?: string;
  posterUrl?: string;
  posterFit?: 'contain' | 'cover';
  overlayOpacity?: number;
  showFrameBorder?: boolean;
  standbyTitle?: string;
  standbySubtitle?: string;
}

export interface BroadcastScene {
  id: number;
  name: string;
  name_ar: string;
  layout_type: SceneLayoutType;
  config: SceneConfig;
  sort_order: number;
  is_builtin: boolean;
  created_at: string;
  updated_at: string;
}

export type LogoCorner = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';

export interface BroadcastLogoConfig {
  enabled: boolean;
  imageUrl: string;
  label: string;
  corner: LogoCorner;
  offsetXPct: number; // 1..15 from edge
  offsetYPct: number; // 1..15 from edge
  widthPct: number; // 4..28 of canvas width
  opacity: number; // 0.1..1
  rounded: boolean;
  dropShadow: boolean;
  respectSafeArea: boolean;
}

export interface BroadcastLogoPreset {
  id: number;
  name: string;
  image_url: string;
  config: BroadcastLogoConfig;
  is_default: boolean;
  created_at: string;
  updated_at: string;
}

export type LowerThirdTemplateStyle =
  | 'sanctuary_glass'
  | 'emerald_gold'
  | 'minimal_bar'
  | 'editorial_card'
  | 'broadcast_pill'
  | 'breaking_banner';

export type LowerThirdAnchor =
  | 'bottom-left'
  | 'bottom-center'
  | 'bottom-right'
  | 'top-left'
  | 'top-center'
  | 'top-right'
  | 'custom';

export type LowerThirdAnimation = 'slide-up' | 'slide-in' | 'fade' | 'scale' | 'wipe';
export type LowerThirdContinuousEffect = 'none' | 'subtle-shimmer' | 'pulse-accent';

export interface LowerThirdGraphic {
  id: string;
  name: string;
  category: 'speaker' | 'scripture' | 'hymn' | 'announcement' | 'custom';
  visible: boolean;
  // Content
  primaryText: string;
  secondaryText: string;
  badgeText: string;
  textDirection: 'auto' | 'rtl' | 'ltr';
  // Typography
  fontFamily: 'IBM Plex Sans Arabic' | 'Amiri' | 'Cairo' | 'Plus Jakarta Sans';
  primaryFontSize: number; // 20..52 (relative to 1080p height)
  secondaryFontSize: number; // 14..34
  fontWeight: 500 | 600 | 700;
  textAlign: 'start' | 'center' | 'end';
  // Style & Colors
  templateStyle: LowerThirdTemplateStyle;
  backgroundType: 'solid' | 'gradient' | 'glass';
  backgroundColor: string;
  gradientColorTo: string;
  gradientAngle: number;
  accentColor: string;
  primaryTextColor: string;
  secondaryTextColor: string;
  backgroundOpacity: number; // 0.15..1
  blurPx: number;
  borderColor: string;
  borderWidth: number;
  borderRadius: number;
  shadowEnabled: boolean;
  showAccentBar: boolean;
  accentBarPosition: 'start' | 'top' | 'bottom';
  paddingX: number;
  paddingY: number;
  // Position & Safe Area
  anchor: LowerThirdAnchor;
  customXPct: number;
  customYPct: number;
  maxWidthPct: number; // 25..92
  safeAreaMarginPct: number; // 2..10
  // Animation & Timing
  entranceAnimation: LowerThirdAnimation;
  exitAnimation: LowerThirdAnimation;
  animationDurationMs: number;
  continuousEffect: LowerThirdContinuousEffect;
  autoHideSeconds: number; // 0 = persistent until hidden
  layerOrder: number;
}

export interface BroadcastGraphicsPreset {
  id: number;
  name: string;
  category: LowerThirdGraphic['category'];
  graphic: LowerThirdGraphic;
  sort_order: number;
  is_builtin: boolean;
  created_at: string;
  updated_at: string;
}

export type StreamPlatform = 'youtube' | 'facebook' | 'custom';

export interface BroadcastDestination {
  id: number;
  name: string;
  platform: StreamPlatform;
  rtmp_url: string;
  has_stream_key: boolean;
  stream_key_masked: string;
  enabled: boolean;
  bitrate_kbps: number;
  resolution: StudioResolution;
  fps: StudioFps;
  status: 'idle' | 'connecting' | 'live' | 'reconnecting' | 'error';
  last_error: string;
  last_connected_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface StudioEncoderSettings {
  resolution: StudioResolution;
  fps: StudioFps;
  videoBitrateKbps: number;
  audioBitrateKbps: 96 | 128 | 192 | 256;
  keyframeIntervalSec: number;
  qualityPreset: 'low_bandwidth' | 'standard_720p' | 'high_1080p' | 'ultra_1080p' | 'custom';
  transitionType: StudioTransitionType;
  transitionDurationMs: number;
  recordWhileStreaming: boolean;
  safeAreaOverlay: boolean;
  lowLatencyMode: boolean;
}

export type StudioRecordingFormat = 'webm' | 'mp4_server';

export interface StudioRecordingSettings {
  format: StudioRecordingFormat;
  resolution: StudioResolution;
  fps: StudioFps;
  videoBitrateKbps: number;
  audioBitrateKbps: 96 | 128 | 192 | 256;
  filenamePrefix: string;
  autoChunkIntervalSec: number;
  autoRecordWithStream: boolean;
}

export interface StudioStorageStats {
  recordingsDir: string;
  totalFiles: number;
  recordingsBytes: number;
  diskFreeBytes: number;
  diskTotalBytes: number;
}

export interface BroadcastRecording {
  id: number;
  title: string;
  filename: string;
  format: 'webm' | 'mp4';
  file_size: number;
  duration_sec: number;
  resolution: StudioResolution;
  fps: StudioFps;
  source_mode: 'local_capture' | 'stream_archive';
  status?: 'completed' | 'recovered' | 'recording';
  thumbnail_url?: string;
  session_id: number | null;
  download_url: string;
  created_at: string;
}

export interface BroadcastSessionRecord {
  id: number;
  title: string;
  started_at: string;
  ended_at: string | null;
  duration_sec: number;
  destinations: Array<{ id: number; name: string; platform: StreamPlatform }>;
  peak_bitrate_kbps: number;
  avg_bitrate_kbps: number;
  dropped_frames: number;
  status: 'live' | 'completed' | 'failed' | 'stopped';
  recording_id: number | null;
  notes: string;
}

export type BroadcastRoleKey = 'director' | 'operator' | 'graphics' | 'viewer';

export type BroadcastPermissionAction =
  | 'manage_inputs'
  | 'switch_scenes'
  | 'edit_graphics'
  | 'manage_logo'
  | 'control_broadcast'
  | 'manage_destinations'
  | 'manage_recordings'
  | 'manage_permissions';

export interface BroadcastRoleConfig {
  id: number;
  role_key: BroadcastRoleKey;
  display_name: string;
  display_name_ar: string;
  permissions: Record<BroadcastPermissionAction, boolean>;
  has_pin: boolean;
  is_active: boolean;
  updated_at: string;
}

export interface BroadcastAuditLog {
  id: number;
  actor_role: BroadcastRoleKey;
  actor_name: string;
  action: string;
  details: string;
  created_at: string;
}

export interface StreamHealthTelemetry {
  streamStatus: 'idle' | 'starting' | 'live' | 'reconnecting' | 'error' | 'stopping';
  recordingStatus: 'idle' | 'recording' | 'paused' | 'stopping' | 'error';
  sessionId: number | null;
  startedAt: string | null;
  elapsedSec: number;
  recordingStartedAt: string | null;
  recordingElapsedSec: number;
  bitrateKbps: number;
  targetBitrateKbps: number;
  encodedFps: number;
  targetFps: number;
  droppedFrames: number;
  totalFrames: number;
  bytesSent: number;
  networkQuality: 'excellent' | 'good' | 'fair' | 'poor' | 'offline';
  ffmpegAvailable: boolean;
  ffmpegVersion: string;
  activeDestinations: Array<{
    id: number;
    name: string;
    platform: StreamPlatform;
    status: BroadcastDestination['status'];
    lastError?: string;
  }>;
  lastError: string;
  warnings: string[];
}

export type AudioChannelKind = 'mic' | 'external' | 'aux' | 'presentation' | 'media' | 'master';
export type AudioChannelPresetType = 'preacher' | 'speech' | 'worship' | 'general' | 'external_mixer' | 'media' | 'master';

export interface AudioChannelDspConfig {
  highPassEnabled: boolean;
  highPassHz: number;
  eqLowDb: number;
  eqMidDb: number;
  eqHighDb: number;
  compressorEnabled: boolean;
  compressorThresholdDb: number;
  compressorRatio: number;
  noiseGateEnabled: boolean;
  noiseGateThresholdDb: number;
}

export interface AudioChannelState {
  id: string;
  kind: AudioChannelKind;
  labelEn: string;
  labelAr: string;
  deviceId?: string;
  enabled: boolean;
  connected: boolean;
  gain: number; // 0..2 (1 = 100%)
  pan: number; // -1 (L) .. 0 (C) .. +1 (R)
  muted: boolean;
  solo: boolean;
  monitorEnabled: boolean;
  levelDb: number; // -60..0
  peakDb: number; // -60..0
  clipping: boolean;
  preset: AudioChannelPresetType;
  noiseSuppression: boolean;
  echoCancellation: boolean;
  autoGainControl: boolean;
  dsp: AudioChannelDspConfig;
  isCustom?: boolean;
}

export interface BroadcastAudioPreset {
  id: number;
  name: string;
  name_ar: string;
  category: string;
  channels: AudioChannelState[];
  is_builtin: boolean;
  created_at: string;
  updated_at: string;
}

export type MultiviewGridLayout = '2x2' | '3x2' | '3x3' | '4x2' | '4x3';
export type MultiviewQualityMode = 'high' | 'balanced' | 'low_cpu';

export interface MultiviewTileConfig {
  id: string;
  sourceId: string;
  labelEn: string;
  labelAr: string;
  audioChannelId?: string;
}

export interface MultiviewConfig {
  layout: MultiviewGridLayout;
  showLabels: boolean;
  showAudioMeters: boolean;
  showResolutionBadges: boolean;
  tileCompactness: 'normal' | 'compact';
  qualityMode: MultiviewQualityMode;
  clickAction: 'preview' | 'confirm_program';
  tiles: MultiviewTileConfig[];
}

export interface VideoSourceEntry {
  id: string;
  kind: 'camera' | 'screen' | 'presentation' | 'image' | 'video' | 'black';
  labelEn: string;
  labelAr: string;
  deviceId?: string;
  mediaUrl?: string;
  status: 'ready' | 'active' | 'offline' | 'permission_denied';
}

export interface StudioOverviewPayload {
  scenes: BroadcastScene[];
  destinations: BroadcastDestination[];
  logoConfig: BroadcastLogoConfig;
  logoPresets: BroadcastLogoPreset[];
  activeLowerThird: LowerThirdGraphic;
  lowerThirdQueue: LowerThirdGraphic[];
  graphicsPresets: BroadcastGraphicsPreset[];
  encoderSettings: StudioEncoderSettings;
  previewProgramSettings: PreviewProgramSettings;
  multiviewConfig: MultiviewConfig;
  recordingSettings: StudioRecordingSettings;
  audioChannels: AudioChannelState[];
  audioPresets: BroadcastAudioPreset[];
  storageStats: StudioStorageStats;
  recordings: BroadcastRecording[];
  sessions: BroadcastSessionRecord[];
  roles: BroadcastRoleConfig[];
  auditLogs: BroadcastAuditLog[];
  health: StreamHealthTelemetry;
}

export interface StudioPreflightResult {
  ready: boolean;
  ffmpegAvailable: boolean;
  ffmpegVersion: string;
  enabledDestinations: number;
  issues: Array<{ code: string; messageAr: string; messageEn: string; severity: 'error' | 'warning' }>;
}

export interface StudioSectionProps {
  lang: UILanguage;
}
