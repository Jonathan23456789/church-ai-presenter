// © 2026 Jonathan. All Rights Reserved.
// Shared domain types for Churchly Production OS (Stages 2–10).

// --- Stage 2: Smart Directing & Production ---
export type DirectingMode = 'manual' | 'semi_auto' | 'auto';

export type ServiceSegmentKind =
  | 'opening'
  | 'worship'
  | 'scripture'
  | 'sermon'
  | 'prayer'
  | 'announcement'
  | 'media'
  | 'closing';

export interface DirectingSuggestion {
  id: string;
  segment: ServiceSegmentKind;
  recommendedSceneId: number | null;
  recommendedSceneName: string;
  recommendedCameraId: string;
  recommendedTransition: 'cut' | 'fade' | 'crossfade' | 'dissolve';
  transitionDurationMs: number;
  confidence: number; // 0..1
  reasonAr: string;
  reasonEn: string;
  requiresApproval: boolean;
  createdAt: string;
}

export interface ProductionScenarioStep {
  id: string;
  order: number;
  segment: ServiceSegmentKind;
  labelAr: string;
  labelEn: string;
  sceneId: number | null;
  cameraId: string;
  transition: 'cut' | 'fade' | 'crossfade' | 'dissolve';
  showLowerThird: boolean;
  audioPresetHint?: string;
}

export interface ProductionScenario {
  id: string;
  nameAr: string;
  nameEn: string;
  descriptionAr: string;
  descriptionEn: string;
  isBuiltin: boolean;
  steps: ProductionScenarioStep[];
  updatedAt: string;
}

export interface SmartDirectingState {
  mode: DirectingMode;
  activeScenarioId: string | null;
  activeStepIndex: number;
  guardrailConfirmCriticalCut: boolean;
  autoApplySafeTransitions: boolean;
  operatorOverrideActive: boolean;
  lastSuggestion: DirectingSuggestion | null;
  suggestionsHistory: DirectingSuggestion[];
  updatedAt: string;
}

// --- Stage 3: Professional Graphics & Effects Layers ---
export type GraphicsLayerKind =
  | 'text'
  | 'lower_third'
  | 'title_card'
  | 'shape'
  | 'image'
  | 'background';

export type GraphicsBlendMode = 'normal' | 'screen' | 'multiply' | 'overlay';
export type GraphicsMaskShape = 'none' | 'rounded' | 'circle' | 'ellipse' | 'diagonal';
export type GraphicsAnimationPreset =
  | 'none'
  | 'fade'
  | 'slide-up'
  | 'slide-in'
  | 'zoom-in'
  | 'shimmer';

export interface GraphicsLayerItem {
  id: string;
  name: string;
  kind: GraphicsLayerKind;
  visible: boolean;
  locked: boolean;
  zIndex: number;
  xPct: number; // 0..100
  yPct: number; // 0..100
  widthPct: number; // 5..100
  heightPct: number; // 5..100
  opacity: number; // 0..1
  blendMode: GraphicsBlendMode;
  maskShape: GraphicsMaskShape;
  animationIn: GraphicsAnimationPreset;
  animationOut: GraphicsAnimationPreset;
  durationMs: number;
  text?: string;
  subText?: string;
  textColor?: string;
  fillColor?: string;
  accentColor?: string;
  borderRadius?: number;
  imageUrl?: string;
  fontSizePct?: number; // relative to canvas height
}

export interface LedWallPreset {
  id: string;
  nameAr: string;
  nameEn: string;
  aspectRatio: string; // e.g. '16:9', '32:9', '21:9', '4:3'
  widthPx: number;
  heightPx: number;
  panelsHorizontal: number;
  panelsVertical: number;
  safeMarginPct: number;
  isBuiltin: boolean;
}

export interface GraphicsCompositionPreset {
  id: string;
  nameAr: string;
  nameEn: string;
  category: 'sermon' | 'worship' | 'scripture' | 'announcement' | 'led_wall' | 'custom';
  layers: GraphicsLayerItem[];
  ledWallPresetId?: string | null;
  previewOnly: boolean;
  createdAt: string;
  updatedAt: string;
}

// --- Stage 4: Advanced Multi-Display & Zone Control ---
export type DisplayZoneContentKind =
  | 'live_slide'
  | 'next_slide'
  | 'camera'
  | 'lower_third'
  | 'clock_timer'
  | 'speaker_notes'
  | 'blank'
  | 'custom_text';

export interface DisplayZoneDefinition {
  id: string;
  nameAr: string;
  nameEn: string;
  xPct: number;
  yPct: number;
  widthPct: number;
  heightPct: number;
  zIndex: number;
  visible: boolean;
  contentKind: DisplayZoneContentKind;
  customText?: string;
  backgroundColor?: string;
  transition: 'cut' | 'fade' | 'slide-left' | 'dissolve';
  transitionDurationMs: number;
}

export interface DisplayZoneLayoutPreset {
  id: string;
  nameAr: string;
  nameEn: string;
  targetDisplay: 'primary' | 'secondary' | 'stage' | 'led_wall';
  aspectRatio: string;
  resolution: string;
  isBuiltin: boolean;
  zones: DisplayZoneDefinition[];
  updatedAt: string;
}

export interface DisplayEndpointHealth {
  clientId: string;
  channel: 'primary' | 'secondary' | 'stage' | 'musician';
  connected: boolean;
  lastHeartbeatAt: string;
  reconnectCount: number;
  resolution?: string;
  status: 'healthy' | 'stale' | 'disconnected';
}

// --- Stage 5: Advanced Cameras, PTZ, Color Correction & Instant Replay ---
export type PtzProtocolKind = 'none' | 'http_cgi' | 'onvif_proxy' | 'visca_over_ip';

export interface CameraPtzPreset {
  id: string;
  slot: number; // 1..16
  labelAr: string;
  labelEn: string;
  pan: number; // -1..1
  tilt: number; // -1..1
  zoom: number; // 0..1
}

export interface CameraColorSettings {
  brightness: number; // 50..150 (%)
  contrast: number; // 50..150 (%)
  saturation: number; // 0..200 (%)
  gamma: number; // 0.5..2.0
  exposure: number; // -50..50
  whiteBalanceK: number; // 2800..7500
}

export interface CameraProfileConfig {
  id: string; // 'camera-1' | 'camera-2' | 'camera-3' | custom
  labelAr: string;
  labelEn: string;
  ptzProtocol: PtzProtocolKind;
  ptzEndpointUrl?: string; // validated HTTP/HTTPS only; blocked private metadata IPs
  ptzSupported: boolean;
  hardwareStatus: 'unconfigured' | 'standby_virtual' | 'connected' | 'unreachable';
  speakerTrackingMode: 'off' | 'suggest_only' | 'hardware_auto_blocked';
  videoDelayMs: number; // 0..5000 for A/V lip sync
  color: CameraColorSettings;
  presets: CameraPtzPreset[];
  signalLostAlert: boolean;
  lastSeenAt?: string | null;
}

export interface CameraAngleSuggestion {
  cameraId: string;
  cameraLabelAr: string;
  cameraLabelEn: string;
  reasonAr: string;
  reasonEn: string;
  confidence: number;
}

// --- Stage 6: Live Streaming Analytics & Post-Stream Report ---
export interface StreamHealthSample {
  ts: string;
  bitrateKbps: number;
  targetBitrateKbps: number;
  encodedFps: number;
  droppedFrames: number;
  networkQuality: 'excellent' | 'good' | 'fair' | 'poor' | 'offline';
}

export interface PostStreamReport {
  sessionId: number;
  title: string;
  startedAt: string;
  endedAt: string | null;
  durationSec: number;
  status: string;
  avgBitrateKbps: number;
  peakBitrateKbps: number;
  droppedFrames: number;
  stabilityScorePct: number;
  destinations: Array<{ id: number; name: string; platform: string }>;
  recordingId: number | null;
  recommendationsAr: string[];
  recommendationsEn: string[];
  failoverNoteAr: string;
  failoverNoteEn: string;
}

// --- Stage 7: Smart Audio DSP Extensions ---
export interface SmartAudioBusConfig {
  id: 'master' | 'stream' | 'stage' | 'recording' | 'aux_1';
  labelAr: string;
  labelEn: string;
  gain: number;
  muted: boolean;
  limiterEnabled: boolean;
  delayMs: number; // 0..500 for sync
  assignedChannelIds: string[];
}

export interface SmartAudioDspSettings {
  noiseReductionEnabled: boolean;
  voiceIsolationEnabled: boolean;
  autoGainEnabled: boolean;
  autoDuckingEnabled: boolean;
  duckingThresholdDb: number; // -50..-10
  duckingReductionDb: number; // -24..-3
  duckingSourceChannelId: string;
  feedbackDetectionEnabled: boolean;
  feedbackSensitivity: number; // 1..10
  globalBypass: boolean;
  virtualSoundcheckEnabled: boolean;
  latencyTargetMs: number;
  buses: SmartAudioBusConfig[];
}

// --- Stage 8: AI Content & Service Intelligence ---
export type HymnSectionKind = 'verse' | 'chorus' | 'bridge' | 'intro' | 'outro' | 'tag' | 'unknown';

export interface DetectedHymnSection {
  index: number;
  kind: HymnSectionKind;
  labelAr: string;
  labelEn: string;
  lines: string[];
}

export interface VerseHymnLinkMatch {
  hymnId: number;
  title: string;
  titleEn?: string;
  category: string;
  score: number;
  matchedThemes: string[];
  snippet: string;
}

export interface ScriptureSlideDeckDraft {
  sourceReference: string;
  translationCode: string;
  translationAttribution: string;
  bookNameAr: string;
  bookNameEn: string;
  chapter: number;
  verseStart: number;
  verseEnd: number;
  requiresReviewBeforeLive: true;
  slides: Array<{
    slideNumber: number;
    title: string;
    subtitle: string;
    body: string;
    verseRef: string;
  }>;
}

export interface ReferenceCorrectionSuggestion {
  originalQuery: string;
  correctedQuery: string;
  confidence: number;
  bookCode: string;
  bookNameAr: string;
  bookNameEn: string;
  chapter?: number;
  verseStart?: number;
  verseEnd?: number;
  reasonAr: string;
  reasonEn: string;
}

export interface LiveTranscriptionCapabilities {
  browserWebSpeechAvailable: string;
  serverEngine: 'none' | 'gemini_transcribe' | 'external_asr_blocked';
  geminiKeyConfigured: boolean;
  honestStatusAr: string;
  honestStatusEn: string;
}

// --- Stage 9: Simulation & Testing Mode ---
export interface SimulationEventLog {
  id: string;
  ts: string;
  kind: 'scene' | 'transition' | 'video' | 'audio' | 'display' | 'stream' | 'disconnect' | 'recovery' | 'dry_run';
  severity: 'info' | 'warning' | 'pass' | 'fail';
  messageAr: string;
  messageEn: string;
}

export interface SimulationReadinessCheck {
  id: string;
  area: 'presentation' | 'displays' | 'audio' | 'video' | 'stream' | 'database' | 'ai' | 'recovery';
  status: 'pass' | 'warn' | 'fail' | 'blocked';
  titleAr: string;
  titleEn: string;
  detailAr: string;
  detailEn: string;
}

export interface SimulationSandboxState {
  active: boolean;
  isolatedFromLive: true;
  startedAt: string | null;
  simulatedSceneId: number | null;
  simulatedTransition: string;
  simulatedDisplaysOnline: number;
  simulatedStreamConnected: boolean;
  simulatedAudioClipAlert: boolean;
  lastDryRunAt: string | null;
  lastReadinessReport: {
    generatedAt: string;
    overallScorePct: number;
    passed: number;
    warnings: number;
    failed: number;
    blocked: number;
    checks: SimulationReadinessCheck[];
  } | null;
  events: SimulationEventLog[];
}

// --- Stage 10: Reliability, Monitoring & Plugins ---
export interface StructuredErrorEntry {
  id: number;
  ts: string;
  level: 'info' | 'warn' | 'error' | 'critical';
  module: string;
  code: string;
  message: string;
  metaJson?: string;
}

export interface SystemHealthDiagnostics {
  status: 'healthy' | 'degraded' | 'error';
  timestamp: string;
  uptimeSec: number;
  nodeVersion: string;
  platform: string;
  cpuCount: number;
  loadAvg1m: number;
  memory: {
    rssMb: number;
    heapUsedMb: number;
    heapTotalMb: number;
    systemTotalMb: number;
    systemFreeMb: number;
    usedPct: number;
  };
  eventLoopLagMs: number;
  database: {
    integrity: string;
    tableCount: number;
    sizeBytes: number;
    journalMode: string;
  };
  disk: {
    freeMb: number;
    totalMb: number;
  };
  ffmpeg: {
    available: boolean;
    version: string;
  };
  wsClients: {
    broadcastClients: number;
  };
  gpuTelemetry: {
    available: boolean;
    note: string;
  };
  backupCount: number;
  recentErrorCount: number;
}

export interface PluginManifestRecord {
  id: string;
  name: string;
  version: string;
  author: string;
  description: string;
  capabilities: string[];
  enabled: boolean;
  status: 'installed' | 'enabled' | 'disabled' | 'error';
  installedAt: string;
  updatedAt: string;
}
