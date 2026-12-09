export type UILanguage = 'ar' | 'en';
export type BibleTranslationCode = 'SVD' | 'WEB';
export type AIMode = 'hybrid' | 'gemini' | 'offline';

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

export interface PresentationSlide {
  id: string;
  itemType: 'bible' | 'hymn' | 'custom' | 'image' | 'video' | 'audio' | 'pptx_slide';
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
  artist?: string;
  subtitleUrl?: string;
  mediaId?: number;
  hymnId?: number;
  pptxSlide?: PptxSlide;
  pptxWidthPt?: number;
  pptxHeightPt?: number;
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
  seekTargetSec?: number;
  commandSeq: number;
}

export interface PreviewDeckState {
  activeTitle: string;
  activeItemType: 'none' | 'bible' | 'hymn' | 'custom' | 'image' | 'video' | 'audio' | 'pptx';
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

export interface ServicePlaylistItem {
  id: string;
  itemType: 'bible' | 'hymn' | 'custom' | 'image' | 'video' | 'audio' | 'pptx';
  title: string;
  subtitle?: string;
  hymnId?: number;
  mediaId?: number;
  bibleRef?: {
    translation: BibleTranslationCode;
    bookCode: string;
    chapter: number;
    verseStart: number;
    verseEnd: number;
    groupSize?: number;
  };
  customSlide?: {
    title: string;
    subtitle?: string;
    body: string;
    secondaryBody?: string;
    direction?: 'rtl' | 'ltr' | 'auto';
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
  activeItemType: 'none' | 'bible' | 'hymn' | 'custom' | 'image' | 'video' | 'audio' | 'pptx';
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
  activeItemType: 'none' | 'bible' | 'hymn' | 'custom' | 'image' | 'video' | 'audio' | 'pptx';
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

export type MediaType = 'presentation' | 'image' | 'video' | 'audio';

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
  category?: string;
  favoriteOnly?: boolean;
  recentOnly?: boolean;
  dateRange?: 'all' | 'today' | '7d' | '30d';
  sizeRange?: 'all' | 'small' | 'medium' | 'large';
  sort?: 'newest' | 'oldest' | 'name' | 'size' | 'recent_opened';
}

