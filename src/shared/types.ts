export type UILanguage = 'ar' | 'en';
export type BibleTranslationCode = 'SVD' | 'WEB';
export type AiProviderId = 'offline' | 'gemini' | 'openai' | 'anthropic' | 'copilot';
export type AIMode = AiProviderId | 'hybrid';
export type AgentRoleKey = 'director' | 'operator' | 'graphics' | 'viewer';

export interface AiProviderModelInfo {
  id: string;
  label: string;
  descriptionAr: string;
  descriptionEn: string;
  supportsStreaming: boolean;
  supportsTools: boolean;
}

export interface AiProviderDescriptor {
  id: AiProviderId;
  nameAr: string;
  nameEn: string;
  isOffline: boolean;
  configured: boolean;
  status: 'ready' | 'missing_credentials' | 'offline_locked' | 'error';
  statusDetail: string;
  defaultModel: string;
  models: AiProviderModelInfo[];
  envVarHint?: string;
}

export type AiMemoryCategory =
  | 'preference'
  | 'fact'
  | 'workflow'
  | 'frequent_book'
  | 'favorite_hymn'
  | 'frequent_command'
  | 'conversation_summary';

export interface AiMemoryRecord {
  id: number;
  category: AiMemoryCategory;
  memoryKey: string;
  memoryValue: string;
  contextTags: string;
  importance: number;
  usageCount: number;
  shareWithCloud: boolean;
  createdAt: string;
  updatedAt: string;
}

export type IntentCategory =
  | 'PREACHING'
  | 'BIBLE_REFERENCE'
  | 'HYMN_REQUEST'
  | 'DIRECT_COMMAND'
  | 'GENERAL_SPEECH'
  | 'UNCERTAIN';

export type DirectCommandType =
  | 'SHOW_VERSE'
  | 'NEXT_SLIDE'
  | 'PREV_SLIDE'
  | 'OPEN_HYMN'
  | 'START_PRESENTATION'
  | 'STOP_PRESENTATION'
  | 'HIDE_SCREEN'
  | 'SHOW_SCREEN'
  | 'BLACK_SCREEN'
  | 'OPEN_BOOK'
  | 'OPEN_CHAPTER'
  | 'GOTO_STANZA'
  | 'UNIVERSAL_SEARCH'
  | 'SHOW_SEARCH_RESULT'
  | 'SAVE_ACTIVE_HYMN'
  | 'NONE';

export interface BibleTranslation {
  code: string;
  name_ar: string;
  name_en: string;
  language: string;
  direction: 'rtl' | 'ltr';
  license: string;
  source_name: string;
  source_url: string;
  attribution: string;
  book_count: number;
  chapter_count: number;
  verse_count: number;
}

export interface BibleBook {
  id: number;
  code: string;
  testament: 'OT' | 'NT';
  name_ar: string;
  name_en: string;
  aliases_ar: string;
  aliases_en: string;
  chapter_count: number;
}

export interface BibleVerse {
  id: number;
  translation_code: string;
  book_id: number;
  book_code: string;
  book_name_ar?: string;
  book_name_en?: string;
  chapter: number;
  verse: number;
  text: string;
}

export interface HymnSlide {
  id?: number;
  hymn_id?: number;
  slide_order: number;
  section_type: 'verse' | 'chorus' | 'bridge' | 'intro';
  label: string;
  text_primary: string;
  text_secondary?: string;
}

export interface Hymn {
  id: number;
  title: string;
  title_ar?: string;
  title_en?: string;
  title_cop?: string;
  lyrics_ar?: string;
  lyrics_en?: string;
  lyrics_cop?: string;
  transliteration?: string;
  language: 'ar' | 'cop' | 'en' | 'bilingual';
  category: string;
  keywords: string;
  author: string;
  source: string;
  license: string;
  copyright_info?: string;
  attribution: string;
  duplicate_of_id?: number | null;
  content_hash?: string;
  use_count?: number;
  last_used_at?: string | null;
  is_favorite: number;
  created_at: string;
  slides?: HymnSlide[];
}

export interface HymnHistoryItem {
  id: number;
  hymn_id: number;
  title: string;
  slide_index: number;
  source_trigger: string;
  presented_at: string;
}

export interface HymnImportIssue {
  recordIndex: number;
  title: string;
  reason: string;
}

export interface HymnImportReport {
  filename: string;
  format: string;
  totalParsed: number;
  importedCount: number;
  variantsPreservedCount: number;
  duplicateSkippedCount: number;
  errorCount: number;
  duplicates: HymnImportIssue[];
  variants: HymnImportIssue[];
  errors: HymnImportIssue[];
  importedHymnIds: number[];
  timestamp: string;
}

export type TransitionCategory = 'elegant' | 'motion' | 'cinematic' | 'special';

export type TransitionType =
  // Elegant
  | 'fade'
  | 'crossfade'
  | 'dissolve'
  | 'fade-through-black'
  | 'fade-through-white'
  // Motion
  | 'slide-left'
  | 'slide-right'
  | 'slide-up'
  | 'slide-down'
  | 'push'
  | 'reveal'
  // Cinematic
  | 'zoom-in'
  | 'zoom-out'
  | 'blur'
  | 'smooth-scale'
  | 'mask-reveal'
  // Special
  | 'none'
  | 'morph'
  | 'flip'
  | 'wipe'
  // Legacy aliases kept for persisted themes / compatibility
  | 'instant'
  | 'zoom';

export type TransitionDirection = 'auto' | 'left' | 'right' | 'up' | 'down';

export type TransitionPresetId =
  | 'worship'
  | 'bible'
  | 'presentation'
  | 'cinematic'
  | 'minimal';

export interface SlideTransitionOverride {
  type: TransitionType;
  durationMs?: number;
  direction?: TransitionDirection;
}

export type ThemePresetId =
  | 'elegant_dark'
  | 'cinematic_worship'
  | 'minimal_modern'
  | 'nature_spiritual'
  | 'classic_church';
export type ImageFitMode = 'contain' | 'cover';
export type AspectRatioMode = 'auto' | '16:9' | '16:10' | '4:3';
export type ProjectorTextPosition = 'top' | 'center' | 'bottom';
export type ProjectorFontFamily = 'amiri' | 'cairo' | 'jakarta' | 'classic-serif';

export type AnnouncementLayoutPreset =
  | 'classic_card'
  | 'split_image'
  | 'banner_gold'
  | 'minimal_center';

export interface PresentationSlide {
  id: string;
  itemType:
    | 'bible'
    | 'hymn'
    | 'custom'
    | 'image'
    | 'video'
    | 'audio'
    | 'pptx_slide'
    | 'pdf_page'
    | 'announcement';
  title: string;
  subtitle?: string;
  body: string;
  secondaryBody?: string;
  direction: 'rtl' | 'ltr' | 'auto';
  reference?: string;
  label?: string;
  imageUrl?: string;
  imageFit?: ImageFitMode;
  videoUrl?: string;
  audioUrl?: string;
  pdfUrl?: string;
  pdfPageNumber?: number;
  pdfTotalPages?: number;
  announcementLayout?: AnnouncementLayoutPreset;
  announcementDate?: string;
  artist?: string;
  subtitleUrl?: string;
  mediaId?: number;
  hymnId?: number;
  pptxSlide?: PptxSlide;
  pptxWidthPt?: number;
  pptxHeightPt?: number;
  embedUrl?: string;
  sourceUrl?: string;
  provider?: MediaProviderId;
  providerContentId?: string;
  storageStatus?: MediaStorageStatus;
  playbackStrategy?: PlaybackStrategy;
  compatibilityStatus?: MediaCompatibilityStatus;
  transitionOverride?: SlideTransitionOverride;
}

export interface PresentationTheme {
  presetId: ThemePresetId;
  backgroundImage: string;
  backgroundColor: string;
  textColor: string;
  accentColor: string;
  fontSize: number;
  fontFamily: ProjectorFontFamily;
  textAlign: 'center' | 'start';
  textPosition: ProjectorTextPosition;
  textBoxOpacity: number;
  transitionType: TransitionType;
  fadeDurationMs: number;
  transitionDirection?: TransitionDirection;
  transitionPreset?: TransitionPresetId | 'custom';
  smartMediaTransitions?: boolean;
  randomTransitionMode?: boolean;
  reducedMotion?: boolean;
  overlayOpacity: number;
  imageFit: ImageFitMode;
  aspectRatioMode: AspectRatioMode;
  showReferenceBar: boolean;
}

export interface VideoPlaybackState {
  mediaId?: number;
  playing: boolean;
  currentTimeSec: number;
  durationSec: number;
  volume: number;
  muted: boolean;
  loop: boolean;
  playbackRate?: number;
  seekTargetSec?: number;
  stopRequested?: boolean;
  commandSeq: number;
}

export interface MediaProviderCapabilities {
  provider: MediaProviderId;
  strategy: PlaybackStrategy;
  playPause: boolean;
  stop: boolean;
  replay: boolean;
  seek: boolean;
  playbackRate: boolean;
  volume: boolean;
  mute: boolean;
  fullscreen: boolean;
  theater: boolean;
  pip: boolean;
  loop: boolean;
  stateReporting: boolean;
  supportedRates: number[];
  limitationsEn: Partial<Record<'playPause' | 'stop' | 'replay' | 'seek' | 'playbackRate' | 'volume' | 'mute' | 'pip' | 'loop', string>>;
  limitationsAr: Partial<Record<'playPause' | 'stop' | 'replay' | 'seek' | 'playbackRate' | 'volume' | 'mute' | 'pip' | 'loop', string>>;
}

export interface PreviewDeckState {
  activeTitle: string;
  activeItemType:
    | 'none'
    | 'bible'
    | 'hymn'
    | 'custom'
    | 'image'
    | 'video'
    | 'audio'
    | 'pptx'
    | 'pdf'
    | 'announcement';
  slides: PresentationSlide[];
  currentSlideIndex: number;
  hymnId?: number;
  mediaId?: number;
  bibleContext?: {
    translation: BibleTranslationCode;
    bookCode: string;
    chapter: number;
    verseStart: number;
    verseEnd: number;
  };
  updatedAt: string;
}

export type ServiceCueKind = 'audio' | 'video' | 'speaker' | 'lighting' | 'stage' | 'general';

export interface ServicePlaylistItem {
  id: string;
  itemType: 'bible' | 'hymn' | 'custom' | 'image' | 'video' | 'audio' | 'pptx' | 'pdf' | 'announcement';
  title: string;
  subtitle?: string;
  hymnId?: number;
  mediaId?: number;
  announcementId?: number;
  worshipSetId?: number;
  worshipSetName?: string;
  sectionType?: ServiceSectionType;
  durationSec?: number;
  speakerName?: string;
  cueNote?: string;
  cueKind?: ServiceCueKind;
  skipped?: boolean;
  bibleRef?: {
    translation: BibleTranslationCode;
    bookCode: string;
    chapter: number;
    verseStart: number;
    verseEnd: number;
    groupSize?: number;
  };
  pdfPageStart?: number;
  pdfPageEnd?: number;
  customDeck?: {
    title: string;
    slides: Array<{
      itemType?: 'bible' | 'custom';
      title: string;
      subtitle?: string;
      body: string;
      secondaryBody?: string;
      reference?: string;
      label?: string;
      direction?: 'rtl' | 'ltr' | 'auto';
    }>;
    bibleContext?: {
      translation: BibleTranslationCode;
      bookCode: string;
      chapter: number;
      verseStart: number;
      verseEnd: number;
    };
  };
  customSlide?: {
    title: string;
    subtitle?: string;
    body: string;
    secondaryBody?: string;
    direction?: 'rtl' | 'ltr' | 'auto';
    imageUrl?: string;
    announcementLayout?: AnnouncementLayoutPreset;
    announcementDate?: string;
  };
  addedAt: string;
}

export type MultiDisplayMode = 'mirror' | 'independent';

export interface DisplayConfig {
  multiDisplayMode: MultiDisplayMode;
  primaryDisplayLabel: string;
  secondaryDisplayLabel: string;
  rememberDisplays: boolean;
}

export interface SecondaryOutputState {
  activeTitle: string;
  activeItemType:
    | 'none'
    | 'bible'
    | 'hymn'
    | 'custom'
    | 'image'
    | 'video'
    | 'audio'
    | 'pptx'
    | 'pdf'
    | 'announcement';
  slides: PresentationSlide[];
  currentSlideIndex: number;
  isPresenting: boolean;
  isBlackScreen: boolean;
  isBlankScreen: boolean;
  updatedAt: string;
}

export interface HymnAudioTrack {
  id: number;
  hymn_id: number;
  title: string;
  mime_type: string;
  source_type: 'seeded_melody' | 'uploaded_audio' | 'recorded_audio';
  license: string;
  duration_ms: number;
  sample_rate: number;
  language: string;
  stream_url: string;
  created_at: string;
}

export interface AudioFeaturePayload {
  sampleRate: number;
  durationMs: number;
  activeDurationMs: number;
  voicedFrameCount: number;
  meanHarmonicity: number;
  snrDb: number;
  signalQuality: 'ok' | 'too_short' | 'too_noisy';
  contourMidi: number[];
  compressedNotes: number[];
  intervals: number[];
  chromaFrames: number[][];
  chromaMean: number[];
  mfccMean: number[];
  fingerprints: Array<{ hash: number; timeBin: number }>;
}

export interface AudioRecognitionMatch {
  hymnId: number;
  trackId: number;
  trackTitle: string;
  title: string;
  title_ar?: string;
  title_en?: string;
  title_cop?: string;
  language: 'ar' | 'cop' | 'en' | 'bilingual';
  category: string;
  author: string;
  license: string;
  snippet: string;
  confidencePct: number;
  matchBreakdown: {
    melodyScore: number;
    chromaScore: number;
    intervalScore: number;
    fingerprintScore: number;
    mfccScore: number;
  };
  matchedSegmentHint?: string;
  sourceOrigin: 'local';
  audioTracks: HymnAudioTrack[];
  hymn: Hymn;
}

export interface AudioRecognitionResponse {
  ok: boolean;
  signalQuality: 'ok' | 'too_short' | 'too_noisy' | 'low_confidence';
  durationMs: number;
  activeDurationMs: number;
  detectedPitchRangeHz?: [number, number];
  messageAr: string;
  messageEn: string;
  matches: AudioRecognitionMatch[];
  similarHymns: UniversalHymnResult[];
  timestamp: string;
}

export interface SearchSuggestionItem {
  text: string;
  type: 'recent' | 'title' | 'lyric' | 'topic';
  language?: string;
  hymnId?: number;
}

export interface UniversalHymnResult {
  id: string;
  providerId: string;
  providerName: string;
  sourceOrigin?: 'local' | 'online';
  title: string;
  title_ar?: string;
  title_en?: string;
  title_cop?: string;
  language: 'ar' | 'cop' | 'en' | 'bilingual';
  snippet: string;
  sourceUrl: string;
  translationsAvailable: string[];
  copyrightStatus: string;
  license: string;
  canImportLyrics: boolean;
  author?: string;
  composer?: string;
  category?: string;
  transliteration?: string;
  localHymnId?: number;
  slides?: HymnSlide[];
  audioTracks?: HymnAudioTrack[];
  attachmentUrls?: Array<{ label: string; url: string }>;
  matchScore: number;
  confidencePct?: number;
  matchReason?: string;
}

export interface ProviderStatusInfo {
  providerId: string;
  providerName: string;
  status: 'ok' | 'offline' | 'restricted' | 'error' | 'searching';
  resultCount: number;
  latencyMs: number;
  message?: string;
}

export interface UniversalSearchResponse {
  query: string;
  normalizedQuery: string;
  expandedTerms: string[];
  internetAvailable: boolean;
  fromCache: boolean;
  fallbackUsed: boolean;
  results: UniversalHymnResult[];
  similarHymns?: UniversalHymnResult[];
  providers: ProviderStatusInfo[];
  timestamp: string;
}

export interface MissingHymnRequest {
  id: number;
  query: string;
  language: string;
  notes: string;
  requester_url: string;
  status: string;
  created_at: string;
}

export interface PendingSuggestion {
  id: string;
  transcript: string;
  intent: IntentCategory;
  command: DirectCommandType;
  confidence: number;
  reason: string;
  referenceLabel?: string;
  slides: PresentationSlide[];
  hymnId?: number;
  universalResult?: UniversalHymnResult;
  bibleRef?: {
    translation: BibleTranslationCode;
    bookCode: string;
    chapter: number;
    verseStart: number;
    verseEnd: number;
  };
  createdAt: string;
}

export interface ConnectedRemoteClient {
  id: string;
  deviceName: string;
  connectedAt: string;
}

export interface PresentationState {
  syncVersion: number;
  updatedAt: string;
  isPresenting: boolean;
  isBlackScreen: boolean;
  isBlankScreen: boolean;
  isFrozen: boolean;
  isMicListening: boolean;
  autoDisplayAI: boolean;
  currentSlideIndex: number;
  slides: PresentationSlide[];
  activeTitle: string;
  activeItemType:
    | 'none'
    | 'bible'
    | 'hymn'
    | 'custom'
    | 'image'
    | 'video'
    | 'audio'
    | 'pptx'
    | 'pdf'
    | 'announcement';
  activeHymnId?: number;
  activeMediaId?: number;
  activeBibleContext?: {
    translation: BibleTranslationCode;
    bookCode: string;
    chapter: number;
    verseStart: number;
    verseEnd: number;
  };
  videoControl: VideoPlaybackState;
  preview: PreviewDeckState | null;
  secondaryOutput: SecondaryOutputState | null;
  displayConfig: DisplayConfig;
  servicePlaylist: ServicePlaylistItem[];
  activeCueId?: string | null;
  serviceCues?: ServiceCueItem[];
  speakerHandoff?: SpeakerHandoffState;
  serviceTimeline?: ServiceTimelineState;
  emergencyInterruptedCount?: number;
  stageDisplay?: StageDisplayState;
  musicianStage?: MusicianStageState;
  projectorQrOverlay?: ProjectorQrOverlay | null;
  theme: PresentationTheme;
  pairingCode: string;
  connectedProjectors: number;
  connectedRemotes: ConnectedRemoteClient[];
  pendingSuggestions: PendingSuggestion[];
  lastTranscript: string;
  lastIntent?: {
    intent: IntentCategory;
    confidence: number;
    reason: string;
    command: DirectCommandType;
    timestamp: string;
  };
}

export type AiStatusPhase = 'queued' | 'calling' | 'retrying' | 'fallback' | 'succeeded' | 'failed';

export interface AiRequestStatus {
  requestId: string;
  operation: 'analyze' | 'transcribe';
  phase: AiStatusPhase;
  model: string;
  primaryModel: string;
  attempt: number;
  maxAttempts: number;
  delayMs?: number;
  queuePosition?: number;
  queueLength?: number;
  statusCode?: number;
  messageAr: string;
  messageEn: string;
  timestamp: string;
}

export interface BilingualApiError {
  httpStatus: number;
  code: string;
  retryable: boolean;
  messageAr: string;
  messageEn: string;
  attempts: number;
  modelsTried: string[];
}

export interface VoiceAnalysisResponse {
  transcript: string;
  intent: IntentCategory;
  command: DirectCommandType;
  confidence: number;
  reason: string;
  engineUsed: 'gemini' | 'offline';
  modelUsed?: string;
  fallbackUsed?: boolean;
  geminiWarning?: BilingualApiError;
  autoExecuted: boolean;
  suggestion?: PendingSuggestion;
  universalSearch?: UniversalSearchResponse;
  state: PresentationState;
}

// --- Media Center Types ---

export type MediaType = 'presentation' | 'pdf' | 'document' | 'image' | 'video' | 'audio';

export type MediaProviderId =
  | 'local'
  | 'direct'
  | 'youtube'
  | 'vimeo'
  | 'facebook'
  | 'google_drive'
  | 'dropbox'
  | 'onedrive'
  | 'google_slides';

export type MediaStorageStatus = 'local' | 'external_embed' | 'external_link';

export type PlaybackStrategy =
  | 'NATIVE_VIDEO'
  | 'OFFICIAL_EMBED'
  | 'AUTHORIZED_CLOUD_PREVIEW'
  | 'IMAGE_VIEWER'
  | 'PRESENTATION_VIEWER'
  | 'PDF_VIEWER'
  | 'EXTERNAL_BROWSER_FALLBACK';

export type MediaCompatibilityStatus =
  | 'READY_TO_IMPORT'
  | 'READY_TO_EMBED'
  | 'AUTHENTICATION_REQUIRED'
  | 'RESTRICTED'
  | 'EMBEDDING_DISABLED'
  | 'UNSUPPORTED'
  | 'TEMPORARILY_UNAVAILABLE'
  | 'INVALID_URL';

export type MediaPlaybackLifecycleState =
  | 'IDLE'
  | 'LOADING'
  | 'READY'
  | 'PLAYING'
  | 'PAUSED'
  | 'BUFFERING'
  | 'ENDED'
  | 'BLOCKED'
  | 'ERROR';

export type MediaPlaybackErrorCode =
  | 'YOUTUBE_INVALID_PARAM'
  | 'YOUTUBE_HTML5_ERROR'
  | 'YOUTUBE_VIDEO_UNAVAILABLE'
  | 'YOUTUBE_EMBED_DISABLED'
  | 'YOUTUBE_CONFIG_ERROR'
  | 'YOUTUBE_AUTH_REQUIRED'
  | 'VIMEO_EMBED_RESTRICTED'
  | 'PROVIDER_RESTRICTED'
  | 'OFFLINE_EXTERNAL_MEDIA'
  | 'NETWORK_UNAVAILABLE'
  | 'PLAYER_INITIALIZATION_FAILED'
  | 'PLAYER_TIMEOUT'
  | 'UNTRUSTED_EMBED_URL'
  | 'UNSUPPORTED_PLAYBACK_STRATEGY';

export type MediaRecoveryActionId =
  | 'retry'
  | 'recheck'
  | 'open_source'
  | 'copy_link'
  | 'return_library'
  | 'external_mode';

export interface MediaPlaybackErrorInfo {
  code: MediaPlaybackErrorCode;
  providerCode?: number | string;
  provider?: MediaProviderId;
  titleEn: string;
  titleAr: string;
  messageEn: string;
  messageAr: string;
  retryable: boolean;
  userActionRequired: boolean;
  compatibilityStatus: MediaCompatibilityStatus;
  suggestedActions: MediaRecoveryActionId[];
  occurredAt: string;
}

export interface MediaPlaybackTelemetry {
  lifecycle: MediaPlaybackLifecycleState;
  provider: MediaProviderId;
  strategy: PlaybackStrategy;
  currentTimeSec?: number;
  durationSec?: number;
  volume?: number;
  muted?: boolean;
  playbackRate?: number;
  bufferedFraction?: number;
  playerInitialized?: boolean;
  iframeLoaded?: boolean;
  lastEvent?: string;
  error?: MediaPlaybackErrorInfo | null;
}

export interface MediaPlaybackPlan {
  strategy: PlaybackStrategy;
  provider: MediaProviderId;
  providerLabel: string;
  providerContentId: string | null;
  playlistId?: string | null;
  mediaUrl: string | null;
  embedUrl: string | null;
  sourceUrl: string | null;
  thumbnailUrl: string | null;
  isOfflineSafe: boolean;
  requiresOriginForApi: boolean;
  useOfficialYouTubeApi: boolean;
  useVimeoPostMessage: boolean;
  sandbox?: string;
  allow: string;
  compatibilityStatus: MediaCompatibilityStatus;
}

export type MediaProcessingStatus =
  | 'pending'
  | 'analyzing'
  | 'fetching_metadata'
  | 'downloading'
  | 'processing'
  | 'generating_preview'
  | 'ready'
  | 'failed';

export type MediaImportErrorCode =
  | 'INVALID_URL'
  | 'UNSUPPORTED_PLATFORM'
  | 'SSRF_BLOCKED'
  | 'PRIVATE_OR_AUTH_REQUIRED'
  | 'PERMISSION_DENIED'
  | 'DOWNLOAD_PROHIBITED'
  | 'NOT_FOUND_OR_EXPIRED'
  | 'NETWORK_ERROR'
  | 'UNSUPPORTED_FORMAT'
  | 'FILE_TOO_LARGE'
  | 'SECURITY_REJECTED'
  | 'PROCESSING_ERROR'
  | 'STORAGE_ERROR'
  | 'RATE_LIMITED';

export type MediaViewerKind =
  | 'video'
  | 'embed_video'
  | 'embed_presentation'
  | 'image'
  | 'pptx'
  | 'pdf'
  | 'document'
  | 'audio'
  | 'fallback';

export interface MediaSourceMetadata {
  providerVideoId?: string;
  resolution?: string;
  captionsAvailable?: boolean;
  embedProviderName?: string;
  warnings?: string[];
  docxPreviewText?: string;
  antivirusScanStatus?: 'unavailable' | 'clean' | 'infected';
  antivirusScanner?: string;
  originalContentType?: string;
}

export interface EmbedConfiguration {
  embedUrl: string;
  provider: MediaProviderId;
  providerName: string;
  viewerKind: 'embed_video' | 'embed_presentation';
  aspectRatio?: '16:9' | '4:3';
  allowFullscreen: boolean;
  referrerPolicy: 'strict-origin-when-cross-origin' | 'no-referrer';
}

export interface MediaAnalysisResult {
  ok: boolean;
  originalUrl: string;
  normalizedUrl: string;
  provider: MediaProviderId;
  providerName: string;
  mediaType: MediaType | null;
  storageStatus: MediaStorageStatus;
  canDownload: boolean;
  canEmbed: boolean;
  requiresAuth: boolean;
  title: string;
  description: string;
  creator: string;
  thumbnailUrl: string | null;
  embedConfig: EmbedConfiguration | null;
  mimeType: string;
  fileExt: string;
  fileSizeBytes: number | null;
  durationMs: number;
  width: number;
  height: number;
  warnings: string[];
  providerContentId?: string | null;
  playbackStrategy?: PlaybackStrategy;
  compatibilityStatus?: MediaCompatibilityStatus;
  duplicateItemId?: number | null;
  duplicateTitle?: string | null;
  errorCode?: MediaImportErrorCode;
  errorMessage?: string;
  errorMessageAr?: string;
  canEmbedFallback?: boolean;
}

export interface MediaImportJob {
  id: string;
  source_url: string;
  normalized_url: string;
  provider: MediaProviderId;
  media_type: MediaType | null;
  storage_status: MediaStorageStatus | null;
  status:
    | 'pending'
    | 'analyzing'
    | 'fetching_metadata'
    | 'downloading'
    | 'processing'
    | 'completed'
    | 'failed';
  stage_label: string;
  bytes_downloaded: number;
  total_bytes: number | null;
  media_item_id: number | null;
  error_code: MediaImportErrorCode | null;
  error_message: string | null;
  can_embed_fallback: number;
  attempts: number;
  requested_by: string;
  created_at: string;
  updated_at: string;
}

export interface MediaProviderCapabilityInfo {
  id: MediaProviderId;
  displayName: string;
  supportsDownload: boolean;
  supportsEmbed: boolean;
  supportsMetadata: boolean;
  requiresAuthForPrivate: boolean;
  envVars: Array<{ name: string; configured: boolean; optional: boolean }>;
  notes: string;
}

export interface MediaFolder {
  id: number;
  name: string;
  parent_id: number | null;
  color: string;
  item_count?: number;
  created_at: string;
}

export interface PptxTextRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  fontSizePt?: number;
  fontFamily?: string;
  color?: string;
}

export interface PptxParagraph {
  align: 'left' | 'center' | 'right' | 'justify';
  rtl?: boolean;
  bullet?: boolean;
  runs: PptxTextRun[];
}

export interface PptxTableCell {
  text: string;
  fillColor?: string;
  textColor?: string;
  bold?: boolean;
}

export interface PptxShapeElement {
  id: string;
  kind: 'shape' | 'image' | 'table' | 'line';
  xPct: number;
  yPct: number;
  wPct: number;
  hPct: number;
  rotationDeg?: number;
  geom?: string;
  fillColor?: string;
  gradientCss?: string;
  borderColor?: string;
  borderWidthPt?: number;
  imageUrl?: string;
  paragraphs?: PptxParagraph[];
  verticalAlign?: 'top' | 'middle' | 'bottom';
  tableRows?: PptxTableCell[][];
}

export interface PptxSlide {
  slideNumber: number;
  title: string;
  backgroundColor: string;
  backgroundGradientCss?: string;
  backgroundImageUrl?: string;
  elements: PptxShapeElement[];
  notesText: string;
  transitionType?: string;
  transitionMs?: number;
  plainText: string;
}

export interface PptxDeck {
  format: 'pptx' | 'ppt';
  slideCount: number;
  widthPt: number;
  heightPt: number;
  slides: PptxSlide[];
  warnings: string[];
  hasLimitedSupport?: boolean;
}

export interface MediaItem {
  id: number;
  title: string;
  original_filename: string;
  media_type: MediaType;
  mime_type: string;
  file_ext: string;
  file_size: number;
  folder_id: number | null;
  folder_name?: string;
  category: string;
  tags: string[];
  description: string;
  artist?: string;
  duration_ms: number;
  width: number;
  height: number;
  slide_count: number;
  last_position_sec: number;
  is_favorite: number;
  use_count: number;
  last_opened_at: string | null;
  created_at: string;
  updated_at: string;
  stream_url: string;
  playable_url: string;
  download_url: string;
  thumbnail_url: string | null;
  cover_url: string | null;
  subtitle_url: string | null;
  pptx_deck?: PptxDeck | null;
  source_url?: string;
  original_url?: string;
  provider?: MediaProviderId;
  provider_content_id?: string;
  storage_status?: MediaStorageStatus;
  playback_strategy?: PlaybackStrategy;
  compatibility_status?: MediaCompatibilityStatus;
  processing_status?: MediaProcessingStatus;
  embed_url?: string;
  external_thumbnail_url?: string | null;
  creator?: string;
  content_hash?: string;
  owner_role?: string;
  last_played_at?: string | null;
  last_error_json?: string;
  file_missing?: boolean;
  source_metadata?: MediaSourceMetadata;
}

export interface MediaPlaylistItem {
  id: number;
  playlist_id: number;
  media_id: number | null;
  hymn_audio_track_id: number | null;
  sort_order: number;
  title: string;
  media_type: MediaType;
  duration_ms: number;
  stream_url: string;
  thumbnail_url: string | null;
  artist?: string;
}

export interface MediaPlaylist {
  id: number;
  name: string;
  media_type: 'video' | 'audio' | 'mixed';
  description: string;
  created_at: string;
  items: MediaPlaylistItem[];
}

export interface MediaStorageStats {
  totalFiles: number;
  totalBytes: number;
  localCount?: number;
  externalEmbedCount?: number;
  byProvider?: Record<string, number>;
  byType: Record<MediaType, { count: number; bytes: number }>;
  foldersCount: number;
  favoritesCount: number;
  playlistsCount: number;
  diskFreeBytes: number | null;
  diskTotalBytes: number | null;
}

export interface MediaSearchFilters {
  q?: string;
  mediaType?: MediaType | 'all';
  folderId?: number | 'all' | 'unfiled';
  provider?: MediaProviderId | 'all';
  storageStatus?: MediaStorageStatus | 'all';
  category?: string;
  favoriteOnly?: boolean;
  recentOnly?: boolean;
  dateRange?: 'all' | 'today' | '7d' | '30d';
  sizeRange?: 'all' | 'small' | 'medium' | 'large';
  sort?: 'newest' | 'oldest' | 'name' | 'size' | 'recent_opened';
}

// --- Professional Expansion Modules Types ---

export type ServiceSectionType =
  | 'opening'
  | 'hymns'
  | 'prayer'
  | 'bible'
  | 'sermon'
  | 'announcements'
  | 'video'
  | 'image'
  | 'pdf'
  | 'custom';

export interface ServicePlanSection {
  id: string;
  sectionType: ServiceSectionType;
  title: string;
  subtitle?: string;
  durationSec: number;
  notes?: string;
  speakerName?: string;
  cueNote?: string;
  cueKind?: ServiceCueKind;
  skipped?: boolean;
  worshipSetId?: number;
  worshipSetName?: string;
  cue?: Omit<ServicePlaylistItem, 'id' | 'addedAt'>;
}

export type ServicePlanStatus = 'draft' | 'prepared' | 'completed';

export interface ServicePlanV2 {
  id: number;
  name: string;
  theme_topic: string;
  notes: string;
  status: ServicePlanStatus;
  is_template: boolean;
  scheduled_date: string;
  total_duration_sec: number;
  sections: ServicePlanSection[];
  items: ServicePlaylistItem[];
  created_at: string;
  updated_at: string;
}

export interface StageTimerState {
  running: boolean;
  mode: 'countdown' | 'countup';
  durationSec: number;
  elapsedSec: number;
  startedAtMs: number | null;
  updatedAt: string;
}

export interface StageSectionSummary {
  id: string;
  sectionType: ServiceSectionType;
  title: string;
  durationSec: number;
  speakerName?: string;
  skipped?: boolean;
}

export interface ServiceCueItem {
  id: string;
  segmentId?: string;
  title: string;
  note: string;
  cueKind: ServiceCueKind;
  targetTimeOffsetSec?: number;
  triggeredAt: string;
  dismissed: boolean;
  dismissedAt?: string | null;
}

export interface SpeakerHandoffAlert {
  id: string;
  fromSpeaker: string;
  toSpeaker: string;
  segmentTitle: string;
  message: string;
  triggeredAt: string;
  acknowledged: boolean;
  acknowledgedAt?: string | null;
}

export interface SpeakerHandoffState {
  currentSpeaker: string;
  nextSpeaker: string;
  nextSegmentTitle: string;
  activeHandoff: SpeakerHandoffAlert | null;
}

export interface ServiceTimelineState {
  serviceStartedAtMs: number | null;
  activeSegmentStartedAtMs: number | null;
  totalPlannedSec: number;
  activeSegmentPlannedSec: number;
  currentSegmentIndex: number;
  previousSegmentTitle: string;
  currentSegmentTitle: string;
  nextSegmentTitle: string;
  completedPlannedSec: number;
}

export type QrAccessType = 'connect_audience' | 'stage_worship' | 'stage_speaker';

export type DeliveryStatus = 'draft' | 'published' | 'received' | 'pending' | 'failed';

export type NoteVisibility =
  | 'private_service'
  | 'worship_leader'
  | 'speaker'
  | 'stage_general'
  | 'public_approved';

export interface ProjectorQrOverlay {
  visible: boolean;
  accessType: QrAccessType;
  tokenId?: string;
  url: string;
  qrDataUrl: string;
  title: string;
  instruction: string;
  serviceTitle?: string;
  updatedAt: string;
}

export interface LiveServiceNote {
  id: number;
  service_plan_id: number | null;
  segment_id: string;
  segment_title: string;
  note_text: string;
  timestamp_sec: number;
  visibility?: NoteVisibility;
  category?: string;
  service_section_id?: string;
  updated_by_role?: string;
  created_at: string;
  updated_at: string;
}

export interface ServiceRecoverySession {
  id: number;
  session_key: string;
  service_plan_id: number | null;
  service_title: string;
  active_cue_id: string | null;
  active_section_index: number;
  active_item_type: string;
  active_title: string;
  bible_ref_json: string;
  hymn_id: number | null;
  media_id: number | null;
  slide_index: number;
  playback_sec: number;
  slides_json: string;
  playlist_json: string;
  stage_snapshot_json: string;
  status: 'active' | 'resolved' | 'clean_exit';
  updated_at: string;
}

export interface StageDisplayState {
  timer: StageTimerState;
  operatorNotes: string;
  activeServicePlanId: number | null;
  activeServiceTitle: string;
  currentSectionIndex: number;
  sectionsSummary: StageSectionSummary[];
  speakerHandoff?: SpeakerHandoffState;
}

export type CalendarEventCategory =
  | 'service'
  | 'prayer'
  | 'youth'
  | 'bible_study'
  | 'rehearsal'
  | 'special';

export interface CalendarEvent {
  id: number;
  title: string;
  event_date: string; // YYYY-MM-DD
  start_time: string; // HH:MM
  end_time: string; // HH:MM
  location: string;
  description: string;
  category: CalendarEventCategory;
  service_plan_id: number | null;
  service_plan_name?: string | null;
  created_at: string;
  updated_at: string;
}

export interface AnnouncementItem {
  id: number;
  title: string;
  body: string;
  event_date: string;
  media_id: number | null;
  image_url: string;
  display_duration_sec: number;
  layout_preset: AnnouncementLayoutPreset;
  target_service_plan_id: number | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export type PresentationTemplateCategory =
  | 'bible'
  | 'hymn'
  | 'sermon'
  | 'announcement'
  | 'opening'
  | 'transition'
  | 'prayer'
  | 'occasion'
  | 'custom';

export interface PresentationTemplateRecord {
  id: number;
  name: string;
  category: PresentationTemplateCategory;
  is_builtin: boolean;
  config: Partial<PresentationTheme>;
  created_at: string;
  updated_at: string;
}

export interface ServiceHistoryEntry {
  id: number;
  service_plan_id: number | null;
  title: string;
  scheduled_date: string;
  completed_at: string;
  total_duration_sec: number;
  sections: ServicePlanSection[];
  status: string;
  notes: string;
  created_at: string;
}

export interface BibleUsageStat {
  ref_label: string;
  book_code: string;
  chapter: number;
  verse_start: number;
  verse_end: number;
  translation_code: string;
  usage_count: number;
  last_used_at: string;
}

export interface ChurchlyReportsData {
  generatedAt: string;
  services: {
    totalPlans: number;
    draftCount: number;
    preparedCount: number;
    completedHistoryCount: number;
    totalPlannedMinutes: number;
    averageServiceMinutes: number;
  };
  topHymns: Array<{
    id: number;
    title: string;
    category: string;
    language: string;
    use_count: number;
    last_used_at: string | null;
  }>;
  topBiblePassages: BibleUsageStat[];
  recentMedia: Array<{
    id: number;
    title: string;
    media_type: MediaType;
    use_count: number;
    last_opened_at: string | null;
  }>;
  upcomingEvents: CalendarEvent[];
  recentServices: ServiceHistoryEntry[];
  counts: {
    hymnsTotal: number;
    mediaTotal: number;
    announcementsTotal: number;
    templatesTotal: number;
    calendarEventsTotal: number;
    presentationsLogged: number;
  };
}

export interface ChurchlyBackupBundle {
  format: 'churchly-backup-v1';
  version: 1;
  exportedAt: string;
  checksumSha256: string;
  counts: {
    service_plans: number;
    service_history: number;
    calendar_events: number;
    announcements: number;
    presentation_templates: number;
    hymns: number;
    bible_usage_history: number;
    favorite_verses: number;
    verse_collections: number;
    media_items: number;
    app_settings: number;
    connect_publications?: number;
    connect_notifications?: number;
    bible_verse_highlights?: number;
    bible_study_collections?: number;
    church_rooms?: number;
    ecosystem_templates?: number;
  };
  data: {
    app_settings: Array<{ key: string; value: string }>;
    service_plans: Array<Record<string, unknown>>;
    service_history: Array<Record<string, unknown>>;
    calendar_events: Array<Record<string, unknown>>;
    announcements: Array<Record<string, unknown>>;
    presentation_templates: Array<Record<string, unknown>>;
    bible_usage_history: Array<Record<string, unknown>>;
    favorite_verses: Array<Record<string, unknown>>;
    verse_collections: Array<Record<string, unknown>>;
    verse_collection_items: Array<Record<string, unknown>>;
    custom_hymns: Array<Record<string, unknown>>;
    connect_publications?: Array<Record<string, unknown>>;
    connect_notifications?: Array<Record<string, unknown>>;
    bible_verse_highlights?: Array<Record<string, unknown>>;
    bible_study_collections?: Array<Record<string, unknown>>;
    bible_study_collection_items?: Array<Record<string, unknown>>;
    church_rooms?: Array<Record<string, unknown>>;
    ecosystem_templates?: Array<Record<string, unknown>>;
  };
}

export interface BackupValidationPreview {
  valid: boolean;
  kind: 'json_bundle' | 'sqlite_db' | 'unknown';
  checksumValid?: boolean;
  exportedAt?: string;
  counts?: Record<string, number>;
  warnings: string[];
  error?: string;
}

export interface BackupSnapshotRecord {
  id: number;
  filename: string;
  backup_type: 'manual' | 'auto' | 'pre_restore';
  size_bytes: number;
  summary: Record<string, number>;
  checksum: string;
  created_at: string;
}

export interface BilingualVerseComparisonRow {
  verse: number;
  svdText: string;
  webText: string;
  bookNameAr: string;
  bookNameEn: string;
}

export interface ChurchMemberRecord {
  id: number;
  name: string;
  name_ar: string;
  phone: string;
  email: string;
  role: string;
  ministry: string;
  is_active: boolean;
  notes: string;
  created_at: string;
}

export interface AttendanceRecord {
  id: number;
  service_date: string;
  service_title: string;
  attendees_count: number;
  men_count: number;
  women_count: number;
  children_count: number;
  communion_count: number;
  notes: string;
  created_at: string;
}

// --- Bible Reading & Study (#8 - #14) ---

export type BibleReadingCadence = 'daily' | 'weekly' | 'monthly';

export interface BibleReadingPlanEntry {
  id: number;
  plan_id: number;
  day_number: number;
  title_ar: string;
  title_en: string;
  book_code: string;
  book_name_ar?: string;
  book_name_en?: string;
  chapter_start: number;
  verse_start: number;
  chapter_end: number;
  verse_end: number;
  completed: boolean;
  completed_at: string | null;
}

export interface BibleReadingPlan {
  id: number;
  slug: string;
  title_ar: string;
  title_en: string;
  description_ar: string;
  description_en: string;
  cadence: BibleReadingCadence;
  total_days: number;
  category: string;
  is_custom: boolean;
  completed_days: number;
  percent_complete: number;
  objectives_ar?: string;
  objectives_en?: string;
  entries?: BibleReadingPlanEntry[];
}

export type BibleInterpretationMethodSlug =
  | 'literal_grammatical'
  | 'historical'
  | 'literary'
  | 'linguistic'
  | 'contextual'
  | 'typological'
  | 'allegorical'
  | 'symbolic'
  | 'canonical';

export type BibleTraditionGroup = 'patristic' | 'orthodox' | 'catholic' | 'protestant' | 'general';

export interface BibleInterpretationMethod {
  id: number;
  slug: BibleInterpretationMethodSlug | string;
  name_ar: string;
  name_en: string;
  summary_ar: string;
  summary_en: string;
  approach_ar: string;
  approach_en: string;
  observations_ar: string;
  observations_en: string;
  limitations_ar: string;
  limitations_en: string;
  sort_order: number;
}

export interface BibleTheologicalTradition {
  id: number;
  slug: string;
  group_kind: BibleTraditionGroup;
  name_ar: string;
  name_en: string;
  emphasis_ar: string;
  emphasis_en: string;
  diversity_note_ar: string;
  diversity_note_en: string;
  context_ar: string;
  context_en: string;
  sort_order: number;
}

export type BibleResearchCategory =
  | 'method'
  | 'historical'
  | 'linguistic'
  | 'tradition'
  | 'patristic'
  | 'difference';

export type BibleResearchEntryKind = 'direct_quote' | 'summary' | 'metadata';

export interface BibleResearchRef {
  book_code: string;
  chapter: number;
  verse_start: number;
  verse_end?: number;
  label_ar?: string;
  label_en?: string;
}

export interface BibleResearchEntry {
  id: number;
  book_code: string;
  chapter: number;
  verse_start: number;
  verse_end: number;
  category: BibleResearchCategory;
  method_slug: string | null;
  tradition_slug: string | null;
  entry_kind: BibleResearchEntryKind;
  is_patristic: boolean;
  title_ar: string;
  title_en: string;
  body_ar: string;
  body_en: string;
  observations_ar: string;
  observations_en: string;
  limitations_ar: string;
  limitations_en: string;
  author: string;
  work_title: string;
  era: string;
  source_name: string;
  license: string;
  supporting_refs: BibleResearchRef[];
  is_scripture: false;
}

export interface BibleResearchBundle {
  bookCode: string;
  chapter: number;
  verseStart: number;
  verseEnd: number;
  coverageStatus: 'curated' | 'limited' | 'none';
  coverageNoteAr: string;
  coverageNoteEn: string;
  methods: BibleInterpretationMethod[];
  traditions: BibleTheologicalTradition[];
  entries: BibleResearchEntry[];
  classicCommentariesCount: number;
}

export interface BibleLinkedPassage {
  id: string;
  book_code: string;
  chapter: number;
  verse_start: number;
  verse_end: number;
  translation: BibleTranslationCode;
  label?: string;
}

export type CrossRefRelationKind = 'parallel' | 'prophecy' | 'quotation' | 'thematic' | 'contrast';
export type CrossRefConfidenceKind = 'verified_dataset' | 'thematic_suggestion';

export interface BibleCrossReference {
  id: number;
  from_book_code: string;
  from_chapter: number;
  from_verse: number;
  to_book_code: string;
  to_book_name_ar?: string;
  to_book_name_en?: string;
  to_chapter: number;
  to_verse_start: number;
  to_verse_end: number;
  relation_kind: CrossRefRelationKind;
  confidence_kind: CrossRefConfidenceKind;
  source_name: string;
  note_ar: string;
  note_en: string;
  preview_text?: string;
}

export interface BibleCommentaryEntry {
  id: number;
  book_code: string;
  chapter: number;
  verse_start: number;
  verse_end: number;
  language: 'ar' | 'en';
  title: string;
  commentary_text: string;
  source_name: string;
  author: string;
  edition: string;
  license: string;
  is_scripture: false;
}

export type BibleDictionaryCategory = 'person' | 'place' | 'term' | 'concept' | 'event';

export interface BibleDictionaryRelatedRef {
  book_code: string;
  chapter: number;
  verse_start: number;
  verse_end: number;
  label_ar: string;
  label_en: string;
}

export interface BibleDictionaryEntry {
  id: number;
  slug: string;
  term_ar: string;
  term_en: string;
  aliases: string;
  category: BibleDictionaryCategory;
  summary_ar: string;
  summary_en: string;
  related_refs: BibleDictionaryRelatedRef[];
  source_name: string;
  edition: string;
  license: string;
}

export type ParallelColumnStatus =
  | 'ok'
  | 'missing_translation'
  | 'missing_book'
  | 'missing_chapter';

export interface ParallelBibleColumn {
  translationCode: string;
  nameAr: string;
  nameEn: string;
  language: string;
  direction: 'rtl' | 'ltr';
  status: ParallelColumnStatus;
  statusMessageAr: string;
  statusMessageEn: string;
}

export interface ParallelBibleCell {
  verse: BibleVerse | null;
  missing: boolean;
}

export interface ParallelBibleVerseRow {
  verse: number;
  cells: Record<string, ParallelBibleCell>;
}

export interface ParallelBibleResponse {
  bookCode: string;
  bookNameAr: string;
  bookNameEn: string;
  chapter: number;
  availableTranslations: BibleTranslation[];
  requestedTranslations: string[];
  columns: ParallelBibleColumn[];
  rows: ParallelBibleVerseRow[];
}

export interface BibleMeaningSearchHit {
  verse: BibleVerse;
  matchKind: 'exact' | 'phrase' | 'semantic';
  confidence: number;
  matchReasonAr: string;
  matchReasonEn: string;
  matchedConcept?: string;
}

// --- Worship Workspace, Chord Sheets & Musician Stage (#15, #16, #18, #19, #20) ---

export interface HymnCollection {
  id: number;
  name: string;
  description: string;
  created_at: string;
  hymnIds: number[];
}

export interface HymnChordSheet {
  id: number;
  hymn_id: number;
  format: 'chordpro';
  content_chordpro: string;
  bpm: number;
  time_signature: string;
  arrangement_notes: string;
  updated_at: string;
}

export interface WorshipSetItem {
  id: number;
  set_id: number;
  hymn_id: number;
  sort_order: number;
  target_bpm: number;
  notes: string;
  hymn_title: string;
  hymn_title_en?: string;
  hymn_language: 'ar' | 'cop' | 'en' | 'bilingual';
  hymn_category: string;
  has_chord_sheet: boolean;
  chord_bpm: number;
  is_available?: boolean;
}

export interface WorshipSet {
  id: number;
  name: string;
  service_plan_id: number | null;
  notes: string;
  created_at: string;
  updated_at: string;
  items: WorshipSetItem[];
}

export interface MusicianStageSetSummaryItem {
  id: number;
  hymnId: number;
  title: string;
  targetBpm: number;
  hasChordSheet: boolean;
  sortOrder: number;
  notes?: string;
}

export interface MusicianStageState {
  activeWorshipSetId: number | null;
  activeWorshipSetTitle: string;
  items: MusicianStageSetSummaryItem[];
  currentItemIndex: number;
  currentHymnId: number | null;
  currentHymnTitle: string;
  nextHymnTitle: string;
  bpm: number;
  timeSignature: string;
  chordSheet: HymnChordSheet | null;
  cuePreviewMode: 'next3words' | 'nextSection';
  nextWordsPreview: string;
  nextSectionLabel: string;
  nextSectionPreview: string;
}

// --- Phase 3: PDF Studio, PPTX Editor, Bible Study Sessions & Verified Assistant ---

export interface PdfPageInfo {
  pageNumber: number;
  widthPt: number;
  heightPt: number;
  rotationDeg: number;
}

export interface PdfDocumentInspection {
  mediaId: number;
  title: string;
  originalFilename: string;
  pageCount: number;
  fileSize: number;
  fileMissing: boolean;
  pages: PdfPageInfo[];
  metadata: {
    title?: string;
    author?: string;
    subject?: string;
    creator?: string;
  };
  capabilities: {
    view: boolean;
    thumbnails: boolean;
    zoomAndFit: boolean;
    textSelectionAndCopy: boolean;
    searchInDocument: boolean;
    rotatePagesToCopy: boolean;
    reorderPagesToCopy: boolean;
    extractPagesToCopy: boolean;
    mergeDocumentsToCopy: boolean;
    inPlaceTextStreamRewrite: boolean;
    burnedInFreehandAnnotations: boolean;
  };
  limitationsNoteAr: string;
  limitationsNoteEn: string;
}

export interface MediaUsageReferences {
  mediaId: number;
  referenced: boolean;
  servicePlans: Array<{ id: number; name: string; status: string }>;
  playlists: Array<{ id: number; name: string }>;
  activeQueueCount: number;
}

export interface BibleStudyNote {
  id: number;
  session_id: number;
  translation: BibleTranslationCode;
  book_code: string;
  chapter: number;
  verse_start: number;
  verse_end: number;
  reference_label: string;
  verse_text: string;
  note_text: string;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface BibleStudyOutlineBlock {
  id: string;
  kind: 'scripture' | 'teaching' | 'application';
  title: string;
  body: string;
  referenceLabel?: string;
  bookCode?: string;
  chapter?: number;
  verseStart?: number;
  verseEnd?: number;
  translation?: BibleTranslationCode;
}

export interface BibleStudySession {
  id: number;
  title: string;
  topic: string;
  is_linked?: boolean;
  book_code: string;
  chapter: number;
  verse_start: number;
  verse_end: number;
  translation: BibleTranslationCode;
  linked_passages?: BibleLinkedPassage[];
  general_notes: string;
  outline_blocks: BibleStudyOutlineBlock[];
  ai_insights: BibleStudyAssistantResult[];
  notes: BibleStudyNote[];
  created_at: string;
  updated_at: string;
}

export interface BibleStudyAssistantResult {
  id: string;
  query: string;
  passageReference: string;
  translation: BibleTranslationCode;
  providerUsed: 'local' | 'gemini';
  explicitCloudOptIn: boolean;
  activeContext?: {
    bookCode: string;
    chapter: number;
    verseStart: number;
    verseEnd: number;
    translation: BibleTranslationCode;
    methodSlug?: string;
    traditionSlug?: string;
  };
  scripturePassages: BibleVerse[];
  aiAnalysis: {
    summary: string;
    themes: string[];
    historicalContext: string;
    interpretivePerspectives?: Array<{
      label: string;
      category: string;
      kind: BibleResearchEntryKind;
      text: string;
      author: string;
      sourceName: string;
    }>;
    sources?: Array<{
      author: string;
      workTitle: string;
      sourceName: string;
      entryKind: string;
      license: string;
    }>;
    verifiedCrossRefs: Array<{
      bookCode: string;
      bookNameAr: string;
      bookNameEn: string;
      chapter: number;
      verseStart: number;
      verseEnd: number;
      previewText: string;
      relationKind: string;
      noteAr: string;
      noteEn: string;
    }>;
    commentaryExcerpts: Array<{
      title: string;
      author: string;
      sourceName: string;
      text: string;
      language: 'ar' | 'en';
    }>;
    dictionaryTerms: Array<{
      termAr: string;
      termEn: string;
      category: string;
      summaryAr: string;
      summaryEn: string;
    }>;
    disclaimerAr: string;
    disclaimerEn: string;
  };
  verifiedRefsOnly: true;
  createdAt: string;
}


