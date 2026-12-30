// © 2026 Jonathan. All Rights Reserved.
import type {
  BibleVerse,
  Hymn,
  MediaItem,
  PresentationState,
  ServicePlaylistItem,
  UILanguage,
  UniversalHymnResult,
} from './types';

export type PermissionMode = 'automatic' | 'approval_required' | 'disabled';

export type AgentPermissionCategory =
  | 'search_hymns'
  | 'search_bible'
  | 'search_media'
  | 'read_documents'
  | 'open_files'
  | 'navigate_slides'
  | 'change_presentation'
  | 'display_hymns'
  | 'display_bible'
  | 'play_audio'
  | 'play_video'
  | 'change_background'
  | 'add_service_playlist'
  | 'edit_service_plans'
  | 'create_presentations'
  | 'edit_presentation_content'
  | 'manage_media_library'
  | 'delete_files'
  | 'change_settings';

export interface PermissionDefinition {
  key: AgentPermissionCategory;
  group: 'search' | 'presentation' | 'media' | 'planning' | 'system';
  titleAr: string;
  titleEn: string;
  descriptionAr: string;
  descriptionEn: string;
  defaultMode: PermissionMode;
  alwaysRequiresConfirmation?: boolean;
  riskLevel: 'safe' | 'moderate' | 'high';
}

export const AGENT_PERMISSION_DEFINITIONS: PermissionDefinition[] = [
  {
    key: 'search_hymns',
    group: 'search',
    titleAr: 'البحث في الترانيم',
    titleEn: 'Search Hymns',
    descriptionAr: 'البحث المحلي في العناوين والكلمات والألحان داخل مكتبة الترانيم.',
    descriptionEn: 'Search local hymn titles, lyrics, and indexed verses.',
    defaultMode: 'automatic',
    riskLevel: 'safe',
  },
  {
    key: 'search_bible',
    group: 'search',
    titleAr: 'البحث في الكتاب المقدس',
    titleEn: 'Search Bible Passages',
    descriptionAr: 'استرجاع الشواهد والإصحاحات والبحث بالكلمات داخل الترجمات المحلية.',
    descriptionEn: 'Look up references, chapters, and verse fragments in local Bible translations.',
    defaultMode: 'automatic',
    riskLevel: 'safe',
  },
  {
    key: 'search_media',
    group: 'search',
    titleAr: 'البحث في الوسائط والعروض',
    titleEn: 'Search Media & Presentations',
    descriptionAr: 'البحث في الصور والفيديوهات والصوتيات وملفات PowerPoint ونصوص شرائحها.',
    descriptionEn: 'Search images, videos, audio, and PowerPoint slide content.',
    defaultMode: 'automatic',
    riskLevel: 'safe',
  },
  {
    key: 'read_documents',
    group: 'search',
    titleAr: 'قراءة وفحص المستندات',
    titleEn: 'Read & Inspect Documents',
    descriptionAr: 'قراءة نصوص الشرائح والملاحظات وسجل العروض والملفات المحلية.',
    descriptionEn: 'Inspect slide text, speaker notes, history, and local documents.',
    defaultMode: 'automatic',
    riskLevel: 'safe',
  },
  {
    key: 'open_files',
    group: 'media',
    titleAr: 'فتح الملفات في المعاينة',
    titleEn: 'Open Files in Preview',
    descriptionAr: 'فتح عرض تقديمي أو ملف وسائط أو ترنيمة في شاشة المعاينة للمشغل دون بث مباشر.',
    descriptionEn: 'Open a presentation, media item, or hymn in operator Preview without going Live.',
    defaultMode: 'automatic',
    riskLevel: 'safe',
  },
  {
    key: 'navigate_slides',
    group: 'presentation',
    titleAr: 'تنقل شرائح العرض',
    titleEn: 'Navigate Slides',
    descriptionAr: 'الانتقال للشريحة أو الآية التالية والسابقة أو لمقطع محدد في العرض النشط.',
    descriptionEn: 'Move to next, previous, or specific slide/stanza on the active presentation.',
    defaultMode: 'approval_required',
    riskLevel: 'moderate',
  },
  {
    key: 'change_presentation',
    group: 'presentation',
    titleAr: 'التحكم في العرض النشط',
    titleEn: 'Control Active Presentation',
    descriptionAr: 'بدء أو إيقاف العرض، الشاشة السوداء، أو استرجاع العرض السابق من السجل.',
    descriptionEn: 'Start/stop presentation, toggle black screen, or restore previous presentation.',
    defaultMode: 'approval_required',
    riskLevel: 'high',
  },
  {
    key: 'display_hymns',
    group: 'presentation',
    titleAr: 'عرض الترانيم للجمهور',
    titleEn: 'Display Hymns Live',
    descriptionAr: 'بث شرائح الترنيمة مباشرة إلى شاشة الجمهور (SHOWSCREEN).',
    descriptionEn: 'Send hymn slides directly to the audience display screen.',
    defaultMode: 'approval_required',
    riskLevel: 'high',
  },
  {
    key: 'display_bible',
    group: 'presentation',
    titleAr: 'عرض الآيات للجمهور',
    titleEn: 'Display Bible Live',
    descriptionAr: 'بث الآيات أو الإصحاحات مباشرة إلى شاشة الجمهور (SHOWSCREEN).',
    descriptionEn: 'Send Bible passages directly to the audience display screen.',
    defaultMode: 'approval_required',
    riskLevel: 'high',
  },
  {
    key: 'play_audio',
    group: 'media',
    titleAr: 'تشغيل وإيقاف الصوتيات',
    titleEn: 'Control Audio Playback',
    descriptionAr: 'تشغيل أو إيقاف المسارات الصوتية والتحكم في الصوت.',
    descriptionEn: 'Play, pause, or control local audio tracks.',
    defaultMode: 'approval_required',
    riskLevel: 'moderate',
  },
  {
    key: 'play_video',
    group: 'media',
    titleAr: 'تشغيل وإيقاف الفيديو',
    titleEn: 'Control Video Playback',
    descriptionAr: 'تشغيل أو إيقاف أو تقديم مقاطع الفيديو المعروضة.',
    descriptionEn: 'Play, pause, or seek active video playback.',
    defaultMode: 'approval_required',
    riskLevel: 'moderate',
  },
  {
    key: 'change_background',
    group: 'presentation',
    titleAr: 'تغيير خلفيات وثيم العرض',
    titleEn: 'Change Backgrounds & Themes',
    descriptionAr: 'تغيير مظهر البروجكتور أو نمط الخلفية والانتقالات.',
    descriptionEn: 'Change projector theme preset, background, or transitions.',
    defaultMode: 'approval_required',
    riskLevel: 'moderate',
  },
  {
    key: 'add_service_playlist',
    group: 'planning',
    titleAr: 'إضافة عناصر لقائمة الخدمة',
    titleEn: 'Add to Service Playlist',
    descriptionAr: 'إضافة ترانيم أو آيات أو وسائط إلى قائمة ترتيب الاجتماع.',
    descriptionEn: 'Add hymns, verses, or media cues to the active service order.',
    defaultMode: 'automatic',
    riskLevel: 'safe',
  },
  {
    key: 'edit_service_plans',
    group: 'planning',
    titleAr: 'إدارة وتعديل خطط الخدمة',
    titleEn: 'Edit Service Plans',
    descriptionAr: 'إنشاء خطط خدمة جديدة أو حفظها أو إعادة ترتيبها أو إزالة عناصر منها.',
    descriptionEn: 'Create, save, reorder, or remove items from service plans and playlists.',
    defaultMode: 'approval_required',
    riskLevel: 'moderate',
  },
  {
    key: 'create_presentations',
    group: 'planning',
    titleAr: 'إنشاء شرائح وعروض جديدة',
    titleEn: 'Create Slide Decks',
    descriptionAr: 'إنشاء شريحة إعلان أو عنوان مخصصة للعرض أو المعاينة.',
    descriptionEn: 'Create new custom announcement or title slides.',
    defaultMode: 'approval_required',
    riskLevel: 'moderate',
  },
  {
    key: 'edit_presentation_content',
    group: 'presentation',
    titleAr: 'تعديل نصوص الشرائح',
    titleEn: 'Edit Slide Text',
    descriptionAr: 'تعديل نص الشريحة الحالية في المعاينة أو البث المباشر.',
    descriptionEn: 'Modify text content on active preview or live slides.',
    defaultMode: 'approval_required',
    riskLevel: 'high',
  },
  {
    key: 'manage_media_library',
    group: 'media',
    titleAr: 'إدارة مكتبة الوسائط',
    titleEn: 'Manage Media Library',
    descriptionAr: 'تحديث بيانات الملفات أو المفضلة أو تنظيم المجلدات.',
    descriptionEn: 'Update media metadata, favorites, or folder organization.',
    defaultMode: 'approval_required',
    riskLevel: 'moderate',
  },
  {
    key: 'delete_files',
    group: 'media',
    titleAr: 'حذف الملفات والعناصر',
    titleEn: 'Delete Files & Items',
    descriptionAr: 'حذف دائم للملفات أو الترانيم — يتطلب تأكيداً صريحاً من المشغل دائماً.',
    descriptionEn: 'Permanent deletion of files or items — always requires explicit confirmation.',
    defaultMode: 'disabled',
    alwaysRequiresConfirmation: true,
    riskLevel: 'high',
  },
  {
    key: 'change_settings',
    group: 'system',
    titleAr: 'تغيير إعدادات التطبيق',
    titleEn: 'Change App Settings',
    descriptionAr: 'تعديل لغة الواجهة أو الترجمة الافتراضية دون المساس بصلاحيات الوكيل.',
    descriptionEn: 'Modify UI language or default Bible translation (never modifies AI permissions).',
    defaultMode: 'disabled',
    riskLevel: 'high',
  },
];

export interface PermissionLastExecuted {
  at: string;
  summary: string;
  success: boolean;
}

export interface AgentPermissionConfig {
  directExecution: boolean;
  modes: Record<AgentPermissionCategory, PermissionMode>;
  lastExecuted: Partial<Record<AgentPermissionCategory, PermissionLastExecuted>>;
  updatedAt: string;
}

export type AgentActionStatus =
  | 'suggested'
  | 'pending'
  | 'searching'
  | 'validating'
  | 'awaiting_approval'
  | 'executing'
  | 'completed'
  | 'failed'
  | 'cancelled';

export type AgentToolName =
  | 'search_bible'
  | 'open_bible_chapter'
  | 'display_bible'
  | 'search_hymns'
  | 'search_hymns_online'
  | 'fetch_online_hymn_lyrics'
  | 'present_online_hymn'
  | 'import_online_hymn'
  | 'open_hymn'
  | 'display_hymn'
  | 'search_media'
  | 'open_media_item'
  | 'display_media'
  | 'inspect_media_url'
  | 'prepare_video_from_url'
  | 'present_video_from_url'
  | 'control_media_playback'
  | 'get_video_playback_state'
  | 'navigate_slide'
  | 'goto_slide'
  | 'control_presentation'
  | 'restore_previous_presentation'
  | 'change_background_theme'
  | 'add_to_service_playlist'
  | 'edit_service_plan'
  | 'create_custom_presentation'
  | 'create_presentation_deck'
  | 'prepare_sermon'
  | 'edit_slide_content'
  | 'insert_slide_after'
  | 'delete_slide'
  | 'reorder_slide'
  | 'switch_studio_scene'
  | 'update_lower_third'
  | 'control_studio_audio'
  | 'search_church_members'
  | 'add_church_member'
  | 'get_attendance_report'
  | 'record_attendance'
  | 'check_service_gaps'
  | 'recall_conversation_memory'
  | 'execute_pending_suggestion'
  | 'manage_media_metadata'
  | 'delete_media_item'
  | 'update_app_setting'
  | 'search_unified'
  | 'manage_service_planner'
  | 'manage_calendar'
  | 'manage_announcements'
  | 'apply_presentation_template'
  | 'control_stage_display'
  | 'get_analytics_report'
  | 'prepare_backup_snapshot'
  | 'translate_text'
  | 'navigate_app_view'
  | 'suggest_smart_directing'
  | 'run_simulation_readiness'
  | 'get_system_health'
  | 'detect_hymn_structure'
  | 'find_hymns_for_verse'
  | 'generate_scripture_slides'
  | 'undo_last_action';

export type AgentToolReversibility = 'read_only' | 'reversible' | 'conditional' | 'irreversible';

export type AgentUndoStatus =
  | 'available'
  | 'undone'
  | 'expired'
  | 'conflict'
  | 'forbidden'
  | 'not_found'
  | 'unavailable'
  | 'failed';

export interface AgentUndoStackItem {
  id: string;
  actionId: string;
  tool: AgentToolName;
  label: string;
  reversibility: 'reversible' | 'conditional';
  scopeLabelAr: string;
  scopeLabelEn: string;
  residualNoteAr?: string;
  residualNoteEn?: string;
  createdAt: string;
  expiresAt: string;
}

export interface AgentUndoResult {
  success: boolean;
  undoId: string;
  actionId?: string;
  tool?: AgentToolName;
  label: string;
  status: AgentUndoStatus;
  code: string;
  summaryAr: string;
  summaryEn: string;
  partialReversal?: boolean;
  residualNoteAr?: string;
  residualNoteEn?: string;
  nextUndoId?: string | null;
  verifiedPostState: boolean;
  state: PresentationState;
}

export interface AgentActionRegistryEntry {
  tool: AgentToolName;
  category: AgentPermissionCategory;
  titleAr: string;
  titleEn: string;
  descriptionAr: string;
  descriptionEn: string;
  riskLevel: 'safe' | 'moderate' | 'high';
  supportsUndo: boolean;
  reversibility?: AgentToolReversibility;
  offline: boolean;
  payloadFields: string[];
  operatorCatalogVisible?: boolean;
}

export interface AgentSessionContextPayload {
  lastQuery?: string;
  lastTopic?: string;
  lastIntent?: string;
  lastTranslation?: 'SVD' | 'WEB';
  lastUndoId?: string;
  lastCandidates?: AgentCandidate[];
  recentQueries?: string[];
  pendingSuggestions?: AgentAction[];
  roleKey?: 'director' | 'operator' | 'graphics' | 'viewer';
  activeOnlineHymn?: UniversalHymnResult | null;
  onlineSearchResults?: UniversalHymnResult[];
}

export interface AgentCandidate {
  id: string;
  kind: 'bible' | 'hymn' | 'media' | 'history' | 'plan' | 'member' | 'scene';
  title: string;
  subtitle?: string;
  snippet?: string;
  confidence: number; // 0..1
  matchReason: string;
  refData: Record<string, unknown>;
}

export interface AgentAction {
  id: string;
  tool: AgentToolName;
  category: AgentPermissionCategory;
  titleAr: string;
  titleEn: string;
  descriptionAr: string;
  descriptionEn: string;
  payload: Record<string, unknown>;
  status: AgentActionStatus;
  requiresConfirmation?: boolean;
  permissionModeAtPlan?: PermissionMode;
  confidence?: number;
  selected: boolean;
  resultSummary?: string;
  error?: string;
  undoId?: string;
  reversible?: boolean;
  undoStatus?: AgentUndoStatus;
  undoReversibility?: 'reversible' | 'conditional' | 'irreversible';
  undoExpiresAt?: string;
  undoScopeLabelAr?: string;
  undoScopeLabelEn?: string;
  undoUnavailableReasonAr?: string;
  undoUnavailableReasonEn?: string;
  verifiedPostState?: boolean;
  verificationNoteAr?: string;
  verificationNoteEn?: string;
  deduplicated?: boolean;
  executedAt?: string;
  durationMs?: number;
  candidates?: AgentCandidate[];
}

export interface AgentActivityStep {
  id: string;
  phase: 'understand' | 'search' | 'validate' | 'plan' | 'execute' | 'undo' | 'stop';
  labelAr: string;
  labelEn: string;
  detailAr?: string;
  detailEn?: string;
  timestamp: string;
  status: 'info' | 'success' | 'warning' | 'error';
}

export interface AgentContextSnapshot {
  activeTitle: string;
  activeItemType: PresentationState['activeItemType'];
  currentSlideIndex: number;
  totalSlides: number;
  isPresenting: boolean;
  isBlackScreen: boolean;
  isFrozen: boolean;
  previewTitle: string | null;
  previewSlideCount: number;
  activeHymnId?: number;
  activeMediaId?: number;
  activeBibleContext?: PresentationState['activeBibleContext'];
  playlistCount: number;
  playlistTitles: string[];
  recentHistoryCount: number;
  previousPresentationTitle?: string | null;
  videoPlaying: boolean;
  uiLanguage: UILanguage;
  defaultTranslation: string;
}

export interface AgentPlan {
  taskId: string;
  query: string;
  normalizedQuery: string;
  intent: string;
  confidence: number;
  summaryAr: string;
  summaryEn: string;
  responseAr: string;
  responseEn: string;
  offlineOnly: boolean;
  providerUsed?: 'offline' | 'gemini' | 'openai' | 'anthropic' | 'copilot';
  modelUsed: string;
  roleUsed?: 'director' | 'operator' | 'graphics' | 'viewer';
  tokenUsage?: { inputTokens?: number; outputTokens?: number; totalTokens?: number };
  latencyMs?: number;
  contextUsed: AgentContextSnapshot;
  candidates: AgentCandidate[];
  activityFeed: AgentActivityStep[];
  actions: AgentAction[];
  warnings: string[];
  createdAt: string;
}

export interface AgentExecutionResult {
  success: boolean;
  actionId: string;
  status: AgentActionStatus;
  category: AgentPermissionCategory;
  resultSummary: string;
  error?: string;
  undoId?: string;
  reversible?: boolean;
  undoStatus?: AgentUndoStatus;
  undoReversibility?: 'reversible' | 'conditional' | 'irreversible';
  undoExpiresAt?: string;
  undoScopeLabelAr?: string;
  undoScopeLabelEn?: string;
  undoUnavailableReasonAr?: string;
  undoUnavailableReasonEn?: string;
  verifiedPostState?: boolean;
  verificationNoteAr?: string;
  verificationNoteEn?: string;
  deduplicated?: boolean;
  data?: Record<string, unknown>;
  state?: PresentationState;
  permissions?: AgentPermissionConfig;
  executedAt: string;
  durationMs: number;
}

export interface UnifiedSearchHit {
  id: string;
  sourceType: 'bible' | 'hymn' | 'media' | 'pptx_slide' | 'history' | 'service_plan';
  title: string;
  subtitle: string;
  snippet: string;
  confidence: number;
  matchType: 'exact' | 'fuzzy' | 'phonetic' | 'semantic' | 'contextual';
  data: {
    verse?: BibleVerse;
    hymn?: Hymn;
    media?: MediaItem;
    slideNumber?: number;
    historyId?: number;
    planId?: number;
  };
}

export interface UnifiedSearchResponse {
  query: string;
  normalizedQuery: string;
  totalHits: number;
  elapsedMs: number;
  offline: true;
  hits: UnifiedSearchHit[];
  bySource: {
    bible: number;
    hymns: number;
    media: number;
    pptxSlides: number;
    history: number;
  };
}

export interface ServicePlanRecord {
  id: number;
  name: string;
  theme_topic: string;
  notes: string;
  items: ServicePlaylistItem[];
  created_at: string;
  updated_at: string;
}

export interface DeviceAiCapabilities {
  webGpuSupported: boolean;
  webGpuAdapterName: string | null;
  wasmSupported: boolean;
  wasmSimdSupported?: boolean;
  crossOriginIsolated?: boolean;
  deviceMemoryGb?: number | null;
  cacheApiSupported?: boolean;
  webWorkerSupported: boolean;
  indexedDbSupported: boolean;
  opfsSupported: boolean;
  speechSynthesisSupported: boolean;
  arabicTtsVoicesCount: number;
  englishTtsVoicesCount: number;
  speechRecognitionBrowserApi: boolean;
  mediaRecorderSupported: boolean;
  storageQuotaMb: number | null;
  storageUsedMb: number | null;
  online: boolean;
}

export interface LocalModelEntry {
  id: string;
  name: string;
  kind: 'builtin_nlu' | 'local_lexicon_pack' | 'webgpu_llm' | 'whisper_wasm';
  status: 'active' | 'installed' | 'available' | 'unsupported';
  sizeBytes: number;
  descriptionAr: string;
  descriptionEn: string;
  installedAt?: string;
  notes?: string;
}


export type TranslationDirection = 'ar-en' | 'en-ar';

export type MarianModelId = 'Xenova/opus-mt-ar-en' | 'Xenova/opus-mt-en-ar';

export type TranslationEngineStatus = 'idle' | 'loading' | 'translating' | 'ready' | 'error';

export type OfflineTranslationReadinessState =
  | 'GROUNDED_READY'
  | 'NEURAL_READY'
  | 'NEURAL_ASSETS_MISSING'
  | 'MODEL_LOAD_FAILED'
  | 'NOT_VERIFIED';

export interface MarianAssetVerificationResult {
  modelId: MarianModelId;
  state: 'NEURAL_READY' | 'NEURAL_ASSETS_MISSING' | 'MODEL_LOAD_FAILED' | 'NOT_VERIFIED';
  manifestFound: boolean;
  presentFiles: string[];
  missingFiles: string[];
  missingWeightFiles: string[];
  expectedTotalBytes: number;
  missingBytes: number;
  checkedAt: string;
  messageAr: string;
  messageEn: string;
}

export interface OfflineTranslationReadinessSnapshot {
  state: OfflineTranslationReadinessState;
  groundedAvailable: boolean;
  models: Record<MarianModelId, MarianAssetVerificationResult>;
  missingSummaryFiles: string[];
  messageAr: string;
  messageEn: string;
  cloudOptInRequired: true;
  checkedAt: string;
}

export interface LocalTranslationResult {
  sourceText: string;
  translatedText: string;
  direction: TranslationDirection;
  modelId: MarianModelId | 'sqlite-grounding';
  groundedSource?: 'bible' | 'hymn' | null;
  groundedReference?: string;
  durationMs: number;
  chunkCount: number;
  warnings: string[];
}

