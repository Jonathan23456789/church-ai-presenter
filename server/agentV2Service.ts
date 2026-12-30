// © 2026 Jonathan. All Rights Reserved.
import crypto from 'node:crypto';
import { getDb } from './db';
import {
  getBooks,
  getChapterVerses,
  getVersesRange,
} from './bibleService';
import { getHymnById } from './hymnService';
import { deleteMediaItem, getMediaById, listMediaItems, updateMediaItem } from './mediaService';
import { analyzeMediaUrl, executeMediaUrlImport } from './mediaImport/importService';
import { formatDurationClock } from '../src/shared/mediaUtils';
import { clampPlaybackSpeed, getProviderCapabilities } from '../src/shared/playbackEngine';
import { convertSectionsToPlaylistCues } from '../src/shared/servicePlannerUtils';
import {
  addPlaylistCue,
  applyPresentationTemplateToLive,
  clearServicePlaylist,
  controlLiveVideo,
  controlStageTimer,
  editLiveSlideText,
  editPreviewSlideText,
  getVideoPlaybackStateSummary,
  insertSlideAfterCurrent,
  deleteSlideAtIndex,
  reorderSlideIndex,
  getActiveUniversalResult,
  setActiveUniversalResult,
  previewUniversalResult,
  presentUniversalResult,
  getPresentationHistory,
  getSetting,
  getState,
  goToSlideIndex,
  launchPreparedServicePlan,
  movePlaylistCue,
  navigateSlide,
  presentAnnouncementById,
  presentBibleVerses,
  presentCustomDeck,
  presentCustomSlide,
  presentHymn,
  presentMediaItem,
  previewBibleVerses,
  previewCustomDeck,
  previewCustomSlide,
  previewHymn,
  previewMediaItem,
  removePlaylistCue,
  capturePresentationSnapshot,
  restoreFullSnapshot,
  updatePresentationControls,
  updateSettings,
  updateStageDisplayState,
  type PresentationSnapshotFields,
  type PresentationSnapshotKey,
} from './presentationState';
import {
  AgentUndoError,
  captureAppSettings,
  captureBroadcastSettingRaw,
  captureDbRowValues,
  createUndoRecord,
  executeTransactionalUndo,
  getLatestUndoId,
  getUndoRecordMeta,
  hasUndoRecord,
  listUndoStack,
  type UndoStep,
} from './agentUndoService';
import {
  addChurchMember,
  createAnnouncement,
  createBackupSnapshot,
  createCalendarEvent,
  getChurchlyReports,
  getServicePlanV2,
  listAnnouncements,
  listAttendanceRecords,
  listCalendarEvents,
  listChurchMembers,
  listPresentationTemplates,
  listServicePlansV2,
  recordServiceAttendance,
  saveServicePlanV2,
} from './expansionService';
import {
  checkBroadcastPermission,
  getActiveLowerThird,
  getAudioMixerState,
  getStudioSettingJson,
  listScenes,
  recordStudioAudit,
  saveAudioMixerState,
  setStudioSettingJson,
  updateActiveLowerThird,
} from './studioService';
import {
  runSimulationReadinessReport,
  suggestSmartDirectingAction,
} from './productionOsService';
import {
  detectHymnStructure,
  findHymnsForVerseOrTopic,
  generateScriptureSlideDeck,
} from './contentIntelligenceService';
import { getSystemHealthDiagnostics } from './reliabilityService';
import {
  learnFromActionExecution,
  listAiMemories,
  retrieveRelevantMemories,
  saveAiMemory,
} from './memoryService';
import {
  extractHymnFromPageUrl,
  importUniversalResultToLibrary,
  runUniversalHymnSearch,
} from './universalHymnFinder';
import {
  resolveBibleQuerySmart,
  runUnifiedSmartSearch,
  searchBibleSmart,
  searchHymnsSmart,
} from './smartSearchService';
import { queryChurchlyKnowledge } from './localAi/churchlyKnowledgeEngine';
import {
  getConversationSessionState,
  updateConversationSessionState,
  type SessionBibleRef,
} from './localAi/localConversationManager';
import { runLocalInference } from './localAi/localInferenceEngine';
import { getActiveVerifiedLocalLlm } from './localAi/localModelManager';
import {
  AGENT_PERMISSION_DEFINITIONS,
  type AgentAction,
  type AgentActionRegistryEntry,
  type AgentActionStatus,
  type AgentActivityStep,
  type AgentCandidate,
  type AgentContextSnapshot,
  type AgentExecutionResult,
  type AgentPermissionCategory,
  type AgentPermissionConfig,
  type AgentPlan,
  type AgentSessionContextPayload,
  type AgentToolName,
  type AgentUndoResult,
  type AgentUndoStackItem,
  type PermissionMode,
  type ServicePlanRecord,
} from '../src/shared/agentTypes';
import {
  normalizeArabicRich,
  parseNaturalAgentIntent,
  resolveRelativeBookCode,
} from '../src/shared/arabicNlu';
import type {
  AgentRoleKey,
  BibleTranslationCode,
  PresentationState,
  ServicePlaylistItem,
  ThemePresetId,
  UniversalHymnResult,
} from '../src/shared/types';

export const AGENT_ACTION_REGISTRY: AgentActionRegistryEntry[] = [
  { tool: 'search_bible', category: 'search_bible', titleAr: 'البحث في الكتاب المقدس', titleEn: 'Search Bible', descriptionAr: 'البحث بالشاهد أو النص أو الموضوع في الترجمات المحلية.', descriptionEn: 'Search references, fragments, and topics in local Bible SQLite.', riskLevel: 'safe', supportsUndo: false, reversibility: 'read_only', offline: true, payloadFields: ['query', 'translation', 'bookCode', 'chapter'] },
  { tool: 'open_bible_chapter', category: 'open_files', titleAr: 'فتح شاهد في المعاينة', titleEn: 'Preview Bible Passage', descriptionAr: 'تحميل الآيات أو الإصحاح في شاشة المعاينة.', descriptionEn: 'Load scripture verses or chapter in operator Preview.', riskLevel: 'safe', supportsUndo: true, reversibility: 'reversible', offline: true, payloadFields: ['translation', 'bookCode', 'chapter', 'verseStart', 'verseEnd'] },
  { tool: 'display_bible', category: 'display_bible', titleAr: 'عرض الكتاب المقدس للجمهور', titleEn: 'Display Bible Live', descriptionAr: 'بث الآيات مباشرة على شاشة البروجكتور.', descriptionEn: 'Display Bible passage on audience screen.', riskLevel: 'high', supportsUndo: true, reversibility: 'reversible', offline: true, payloadFields: ['translation', 'bookCode', 'chapter', 'verseStart', 'verseEnd', 'fullChapter'] },
  { tool: 'search_hymns', category: 'search_hymns', titleAr: 'البحث في الترانيم', titleEn: 'Search Hymns', descriptionAr: 'البحث بالعنوان أو كلمات المقاطع والقرار.', descriptionEn: 'Search hymns by title, stanza lyrics, or topic.', riskLevel: 'safe', supportsUndo: false, reversibility: 'read_only', offline: true, payloadFields: ['query'] },
  { tool: 'open_hymn', category: 'open_files', titleAr: 'فتح ترنيمة في المعاينة', titleEn: 'Preview Hymn', descriptionAr: 'تجهيز شرائح الترنيمة للمراجعة.', descriptionEn: 'Load hymn slides in operator Preview.', riskLevel: 'safe', supportsUndo: true, reversibility: 'reversible', offline: true, payloadFields: ['hymnId', 'slideIndex'] },
  { tool: 'display_hymn', category: 'display_hymns', titleAr: 'عرض ترنيمة للجمهور', titleEn: 'Display Hymn Live', descriptionAr: 'بث الترنيمة مباشرة لشاشة الجمهور.', descriptionEn: 'Present hymn slides live.', riskLevel: 'high', supportsUndo: true, reversibility: 'reversible', offline: true, payloadFields: ['hymnId', 'slideIndex'] },
  { tool: 'search_media', category: 'search_media', titleAr: 'البحث في الوسائط والعروض', titleEn: 'Search Media & PPTX', descriptionAr: 'البحث في الصور والفيديو والصوت وملفات PowerPoint.', descriptionEn: 'Search local media and PPTX slide decks.', riskLevel: 'safe', supportsUndo: false, reversibility: 'read_only', offline: true, payloadFields: ['query'] },
  { tool: 'open_media_item', category: 'open_files', titleAr: 'فتح وسائط في المعاينة', titleEn: 'Preview Media', descriptionAr: 'معاينة ملف صورة أو فيديو أو PPTX.', descriptionEn: 'Load media or PPTX in Preview.', riskLevel: 'safe', supportsUndo: true, reversibility: 'reversible', offline: true, payloadFields: ['mediaId', 'slideIndex'] },
  { tool: 'display_media', category: 'change_presentation', titleAr: 'عرض وسائط للجمهور', titleEn: 'Display Media Live', descriptionAr: 'بث الصورة أو الفيديو أو العرض على البروجكتور.', descriptionEn: 'Present media item live.', riskLevel: 'high', supportsUndo: true, reversibility: 'reversible', offline: true, payloadFields: ['mediaId', 'slideIndex'] },
  { tool: 'inspect_media_url', category: 'search_media', titleAr: 'فحص رابط فيديو خارجي', titleEn: 'Inspect Media URL', descriptionAr: 'التحقق من أمان الرابط وتحديد المزود والقدرات المدعومة.', descriptionEn: 'Validate URL security, identify provider, and detect playback capabilities.', riskLevel: 'safe', supportsUndo: false, reversibility: 'read_only', offline: false, payloadFields: ['url'] },
  { tool: 'prepare_video_from_url', category: 'open_files', titleAr: 'تجهيز فيديو من رابط في المعاينة', titleEn: 'Prepare Video from URL', descriptionAr: 'تحليل الرابط وحفظه في المكتبة ثم فتحه في شاشة المعاينة.', descriptionEn: 'Analyze, import, and load external video into Preview.', riskLevel: 'moderate', supportsUndo: true, reversibility: 'conditional', offline: false, payloadFields: ['url', 'title'] },
  { tool: 'present_video_from_url', category: 'change_presentation', titleAr: 'عرض فيديو من رابط للجمهور', titleEn: 'Present Video from URL', descriptionAr: 'تحليل الرابط وحفظه ثم عرضه مباشرة على البروجكتور.', descriptionEn: 'Analyze, import, and present video live on Projector.', riskLevel: 'high', supportsUndo: true, reversibility: 'conditional', offline: false, payloadFields: ['url', 'title'] },
  { tool: 'control_media_playback', category: 'play_video', titleAr: 'التحكم في تشغيل الفيديو/الصوت', titleEn: 'Control Media Playback', descriptionAr: 'تشغيل، إيقاف مؤقت، إيقاف كامل، إعادة، تقديم/ترجيع، صوت، كتم، وسرعة التشغيل.', descriptionEn: 'Play, pause, stop, replay, seek, adjust volume/mute, or change speed.', riskLevel: 'moderate', supportsUndo: true, reversibility: 'reversible', offline: true, payloadFields: ['playing', 'stop', 'replay', 'seekToSec', 'seekDeltaSec', 'seekPercent', 'volume', 'volumeDelta', 'muted', 'playbackRate', 'loop'] },
  { tool: 'get_video_playback_state', category: 'read_documents', titleAr: 'معرفة حالة تشغيل الفيديو', titleEn: 'Get Video Playback State', descriptionAr: 'قراءة حالة الفيديو النشط والوقت الحالي والمدة والصوت والسرعة.', descriptionEn: 'Report active video state, timestamp, duration, volume, and speed.', riskLevel: 'safe', supportsUndo: false, reversibility: 'read_only', offline: true, payloadFields: [] },
  { tool: 'navigate_slide', category: 'navigate_slides', titleAr: 'تنقل الشرائح التالي/السابق', titleEn: 'Navigate Slides', descriptionAr: 'التحرك بين شرائح العرض النشط.', descriptionEn: 'Step forward or backward in active deck.', riskLevel: 'moderate', supportsUndo: true, reversibility: 'reversible', offline: true, payloadFields: ['delta'] },
  { tool: 'goto_slide', category: 'navigate_slides', titleAr: 'الانتقال لمقطع أو شريحة محددة', titleEn: 'Jump to Slide/Stanza', descriptionAr: 'القفز إلى القرار أو مقطع معين.', descriptionEn: 'Jump directly to chorus or numbered stanza.', riskLevel: 'moderate', supportsUndo: true, reversibility: 'reversible', offline: true, payloadFields: ['index', 'stanzaTarget'] },
  { tool: 'control_presentation', category: 'change_presentation', titleAr: 'التحكم في شاشة العرض', titleEn: 'Control Audience Screen', descriptionAr: 'إظهار/إخفاء العرض أو الشاشة السوداء.', descriptionEn: 'Toggle live screen, hide, or black screen.', riskLevel: 'high', supportsUndo: true, reversibility: 'reversible', offline: true, payloadFields: ['isPresenting', 'isBlackScreen', 'isBlankScreen', 'isFrozen'] },
  { tool: 'restore_previous_presentation', category: 'change_presentation', titleAr: 'استرجاع العرض السابق', titleEn: 'Restore Previous Deck', descriptionAr: 'إعادة آخر عرض مختلف من سجل البث.', descriptionEn: 'Restore prior distinct item from history.', riskLevel: 'high', supportsUndo: true, reversibility: 'reversible', offline: true, payloadFields: ['historyId'] },
  { tool: 'change_background_theme', category: 'change_background', titleAr: 'تغيير الخلفية والمظهر', titleEn: 'Update Projector Theme', descriptionAr: 'تبديل خلفية وثيم البروجكتور.', descriptionEn: 'Apply projector background theme preset.', riskLevel: 'moderate', supportsUndo: true, reversibility: 'reversible', offline: true, payloadFields: ['themePreset'] },
  { tool: 'add_to_service_playlist', category: 'add_service_playlist', titleAr: 'إضافة عنصر لقائمة الخدمة', titleEn: 'Queue in Service Playlist', descriptionAr: 'إضافة آية أو ترنيمة أو شريحة لترتيب الاجتماع.', descriptionEn: 'Append item to active service playlist.', riskLevel: 'safe', supportsUndo: true, reversibility: 'reversible', offline: true, payloadFields: ['itemType', 'title', 'hymnId', 'mediaId', 'bibleRef'] },
  { tool: 'edit_service_plan', category: 'edit_service_plans', titleAr: 'حفظ/تعديل خطة الخدمة', titleEn: 'Save/Edit Service Plan', descriptionAr: 'حفظ خطة الاجتماع أو إعادة ترتيب عناصرها.', descriptionEn: 'Save, load, clear, or reorder service plan.', riskLevel: 'moderate', supportsUndo: true, reversibility: 'reversible', offline: true, payloadFields: ['operation', 'planName', 'topic'] },
  { tool: 'create_custom_presentation', category: 'create_presentations', titleAr: 'إنشاء شريحة مخصصة', titleEn: 'Create Custom Slide', descriptionAr: 'إنشاء شريحة عنوان أو إعلان في المعاينة أو البث.', descriptionEn: 'Create single custom slide in Preview or Live.', riskLevel: 'moderate', supportsUndo: true, reversibility: 'reversible', offline: true, payloadFields: ['target', 'title', 'subtitle', 'body'] },
  { tool: 'create_presentation_deck', category: 'create_presentations', titleAr: 'إنشاء عرض تقديمي متعدد الشرائح', titleEn: 'Generate Multi-Slide Deck', descriptionAr: 'توليد عرض شرائح متكامل مرتبط بالشواهد والترانيم المحلية.', descriptionEn: 'Build multi-slide deck grounded in local Scripture & Hymns.', riskLevel: 'moderate', supportsUndo: true, reversibility: 'reversible', offline: true, payloadFields: ['topic', 'slideCount', 'target', 'slides'] },
  { tool: 'prepare_sermon', category: 'create_presentations', titleAr: 'إعداد وتجهيز العظة', titleEn: 'Prepare Sermon Outline & Deck', descriptionAr: 'تجهيز هيكل العظة والشواهد والترانيم وملاحظات المسرح.', descriptionEn: 'Prepare grounded sermon outline slides, readings, and stage notes.', riskLevel: 'moderate', supportsUndo: true, reversibility: 'reversible', offline: true, payloadFields: ['topic', 'audience', 'translation', 'target'] },
  { tool: 'edit_slide_content', category: 'edit_presentation_content', titleAr: 'تعديل نص الشريحة الحالية', titleEn: 'Edit Slide Content', descriptionAr: 'تعديل نص الشريحة المباشرة أو المعاينة.', descriptionEn: 'Update slide title, subtitle, or body text.', riskLevel: 'high', supportsUndo: true, reversibility: 'reversible', offline: true, payloadFields: ['scope', 'slideIndex', 'title', 'body'] },
  { tool: 'manage_media_metadata', category: 'manage_media_library', titleAr: 'تحديث بيانات الوسائط', titleEn: 'Manage Media Metadata', descriptionAr: 'تحديث عنوان أو تصنيف أو مفضلة الوسائط.', descriptionEn: 'Update media title, category, favorite, or folder.', riskLevel: 'moderate', supportsUndo: true, reversibility: 'reversible', offline: true, payloadFields: ['mediaId', 'title', 'category', 'isFavorite'] },
  { tool: 'delete_media_item', category: 'delete_files', titleAr: 'حذف ملف وسائط', titleEn: 'Delete Media Item', descriptionAr: 'حذف دائم لملف من المكتبة (يتطلب تأكيداً صريحاً دائماً).', descriptionEn: 'Permanently delete media item (always confirmed).', riskLevel: 'high', supportsUndo: false, reversibility: 'irreversible', offline: true, payloadFields: ['mediaId'] },
  { tool: 'update_app_setting', category: 'change_settings', titleAr: 'تحديث إعدادات التطبيق الآمنة', titleEn: 'Update Safe App Setting', descriptionAr: 'تغيير اللغة أو الترجمة الافتراضية دون المساس بالصلاحيات.', descriptionEn: 'Update UI language or default Bible translation.', riskLevel: 'high', supportsUndo: true, reversibility: 'reversible', offline: true, payloadFields: ['ui_language', 'default_translation'] },
  { tool: 'manage_service_planner', category: 'edit_service_plans', titleAr: 'إدارة مخطط الخدمة V2', titleEn: 'Manage Service Planner V2', descriptionAr: 'حفظ خطة بفقراتها أو تشغيلها مباشرة.', descriptionEn: 'Create or launch sectioned Service Planner V2 plan.', riskLevel: 'moderate', supportsUndo: true, reversibility: 'conditional', offline: true, payloadFields: ['operation', 'name', 'theme_topic', 'sections'] },
  { tool: 'manage_calendar', category: 'edit_service_plans', titleAr: 'إدارة تقويم الكنيسة', titleEn: 'Manage Church Calendar', descriptionAr: 'قراءة أو إضافة مواعيد وفعاليات الكنيسة.', descriptionEn: 'List or schedule church calendar events.', riskLevel: 'moderate', supportsUndo: false, reversibility: 'irreversible', offline: true, payloadFields: ['operation', 'title', 'event_date'] },
  { tool: 'manage_announcements', category: 'create_presentations', titleAr: 'إنشاء وعرض الإعلانات', titleEn: 'Manage Announcements', descriptionAr: 'إنشاء إعلان كنسي وتجهيزه أو عرضه.', descriptionEn: 'Create or present church announcements.', riskLevel: 'moderate', supportsUndo: true, reversibility: 'reversible', offline: true, payloadFields: ['operation', 'title', 'body', 'presentLive'] },
  { tool: 'apply_presentation_template', category: 'change_background', titleAr: 'تطبيق قالب عرض', titleEn: 'Apply Template', descriptionAr: 'تطبيق قالب خطوط وألوان على شاشة العرض.', descriptionEn: 'Apply visual presentation template.', riskLevel: 'moderate', supportsUndo: true, reversibility: 'reversible', offline: true, payloadFields: ['templateId', 'query'] },
  { tool: 'control_stage_display', category: 'change_presentation', titleAr: 'التحكم في مؤقت وملاحظات المسرح', titleEn: 'Control Stage Display', descriptionAr: 'ضبط العداد وملاحظات المتحدث على شاشة المسرح.', descriptionEn: 'Control stage timer and speaker notes.', riskLevel: 'moderate', supportsUndo: true, reversibility: 'reversible', offline: true, payloadFields: ['timerAction', 'durationMinutes', 'speakerNotes'] },
  { tool: 'get_analytics_report', category: 'read_documents', titleAr: 'جلب تقارير الاستخدام', titleEn: 'Get Analytics Report', descriptionAr: 'قراءة إحصائيات الخدمة والترانيم من SQLite.', descriptionEn: 'Load usage analytics from local SQLite.', riskLevel: 'safe', supportsUndo: false, reversibility: 'read_only', offline: true, payloadFields: [] },
  { tool: 'prepare_backup_snapshot', category: 'edit_service_plans', titleAr: 'إنشاء نسخة احتياطية محلية', titleEn: 'Prepare Backup Snapshot', descriptionAr: 'توليد لقطة نسخة احتياطية موثقة بـ SHA-256.', descriptionEn: 'Create SHA-256 verified local backup snapshot.', riskLevel: 'moderate', supportsUndo: false, reversibility: 'irreversible', offline: true, payloadFields: [] },
  { tool: 'search_unified', category: 'read_documents', titleAr: 'البحث الشامل الموحد', titleEn: 'Unified Smart Search', descriptionAr: 'بحث متكامل في الكتاب والترانيم والوسائط والـ PPTX.', descriptionEn: 'Search across Bible, Hymns, Media, PPTX & History.', riskLevel: 'safe', supportsUndo: false, reversibility: 'read_only', offline: true, payloadFields: ['query', 'translation'] },
  { tool: 'undo_last_action', category: 'change_presentation', titleAr: 'التراجع عن آخر خطوة', titleEn: 'Undo Last Agent Action', descriptionAr: 'التراجع الفوري عن آخر تغيير قام به المساعد على العرض أو القائمة.', descriptionEn: 'Revert the latest presentation/playlist state snapshot.', riskLevel: 'moderate', supportsUndo: false, reversibility: 'irreversible', offline: true, payloadFields: ['undoId'] },
  { tool: 'translate_text', category: 'read_documents', titleAr: 'ترجمة النص محلياً (عربي ⇄ إنجليزي)', titleEn: 'Local Offline Translation (AR ⇄ EN)', descriptionAr: 'ترجمة الآيات والترانيم والنصوص محلياً بدون إنترنت باستخدام SQLite ونماذج MarianMT.', descriptionEn: 'Translate scripture, hymns, or text locally offline via SQLite grounding & MarianMT.', riskLevel: 'safe', supportsUndo: false, reversibility: 'read_only', offline: true, payloadFields: ['text', 'targetLang'] },
  { tool: 'navigate_app_view', category: 'open_files', titleAr: 'فتح شاشة أو مكتبة في التطبيق', titleEn: 'Navigate Application View', descriptionAr: 'الانتقال مباشرة إلى مكتبة الترانيم أو الكتاب المقدس أو الوسائط أو الإعدادات.', descriptionEn: 'Switch directly to Hymns, Bible, Media, Displays, Planner, or Settings.', riskLevel: 'safe', supportsUndo: false, reversibility: 'read_only', offline: true, payloadFields: ['section', 'subTab', 'label'] },
  { tool: 'insert_slide_after', category: 'edit_presentation_content', titleAr: 'إدراج شريحة بعد الحالية', titleEn: 'Insert Slide After Current', descriptionAr: 'إضافة شريحة جديدة مباشرة بعد الشريحة المعروضة حالياً.', descriptionEn: 'Insert a new slide immediately after the current slide.', riskLevel: 'moderate', supportsUndo: true, reversibility: 'reversible', offline: true, payloadFields: ['title', 'body', 'subtitle', 'scope'] },
  { tool: 'delete_slide', category: 'delete_files', titleAr: 'حذف شريحة من العرض', titleEn: 'Delete Slide (Confirmed)', descriptionAr: 'حذف شريحة محددة من العرض (يتطلب تأكيد المشغل دائماً).', descriptionEn: 'Delete a slide from active deck (always requires confirmation).', riskLevel: 'high', supportsUndo: true, reversibility: 'reversible', offline: true, payloadFields: ['slideIndex', 'scope'] },
  { tool: 'reorder_slide', category: 'edit_presentation_content', titleAr: 'إعادة ترتيب الشرائح', titleEn: 'Reorder Slide Position', descriptionAr: 'تحريك الشريحة لموضع آخر داخل العرض الحالي.', descriptionEn: 'Move a slide to a target index inside active presentation.', riskLevel: 'moderate', supportsUndo: true, reversibility: 'reversible', offline: true, payloadFields: ['fromIndex', 'toIndex', 'scope'] },
  { tool: 'switch_studio_scene', category: 'change_presentation', titleAr: 'تبديل مشهد استوديو البث', titleEn: 'Switch Broadcast Studio Scene', descriptionAr: 'التبديل بين مشاهد الكاميرا والشرائح والصورة داخل صورة في الاستوديو.', descriptionEn: 'Switch active Live Studio broadcast scene cleanly.', riskLevel: 'high', supportsUndo: true, reversibility: 'reversible', offline: true, payloadFields: ['sceneId', 'sceneQuery'] },
  { tool: 'update_lower_third', category: 'change_presentation', titleAr: 'تحديث الشريط السفلي (Lower Third)', titleEn: 'Update Studio Lower Third', descriptionAr: 'تحديث نص أو ظهور الشريط التعريفي على البث المباشر.', descriptionEn: 'Update lower-third overlay text or visibility in Live Studio.', riskLevel: 'moderate', supportsUndo: true, reversibility: 'reversible', offline: true, payloadFields: ['visible', 'primaryText', 'secondaryText', 'badgeText'] },
  { tool: 'control_studio_audio', category: 'play_audio', titleAr: 'التحكم في مكسر صوت الاستوديو', titleEn: 'Control Studio Audio Mixer', descriptionAr: 'كتم أو إلغاء كتم أو تعديل مستوى قنوات الصوت في الاستوديو.', descriptionEn: 'Mute, unmute, or adjust gain on Studio audio mixer channels.', riskLevel: 'moderate', supportsUndo: true, reversibility: 'reversible', offline: true, payloadFields: ['channelId', 'channelQuery', 'muted', 'gain'] },
  { tool: 'search_church_members', category: 'read_documents', titleAr: 'البحث في قائمة أعضاء وخدام الكنيسة', titleEn: 'Search Church Members & Servants', descriptionAr: 'البحث عن الخدام والأعضاء حسب الاسم أو الخدمة أو الدور.', descriptionEn: 'Search registered church members and servants locally.', riskLevel: 'safe', supportsUndo: false, reversibility: 'read_only', offline: true, payloadFields: ['query', 'role', 'ministry'], operatorCatalogVisible: false },
  { tool: 'add_church_member', category: 'edit_service_plans', titleAr: 'إضافة عضو أو خادم جديد', titleEn: 'Add Church Member', descriptionAr: 'تسجيل عضو أو خادم جديد في قاعدة بيانات الكنيسة المحلية.', descriptionEn: 'Add a new servant or church member to SQLite.', riskLevel: 'moderate', supportsUndo: false, reversibility: 'irreversible', offline: true, payloadFields: ['name', 'name_ar', 'role', 'ministry', 'phone', 'email'], operatorCatalogVisible: false },
  { tool: 'get_attendance_report', category: 'read_documents', titleAr: 'جلب تقرير الحضور والتناول', titleEn: 'Get Attendance Report', descriptionAr: 'قراءة سجلات حضور الاجتماعات والقداسات الأخيرة من SQLite.', descriptionEn: 'Retrieve recent church attendance and communion statistics.', riskLevel: 'safe', supportsUndo: false, reversibility: 'read_only', offline: true, payloadFields: ['limit'], operatorCatalogVisible: false },
  { tool: 'record_attendance', category: 'edit_service_plans', titleAr: 'تسجيل حضور خدمة أو اجتماع', titleEn: 'Record Service Attendance', descriptionAr: 'حفظ عدد الحضور والتفاصيل للاجتماع أو القداس.', descriptionEn: 'Record attendance count for a church service.', riskLevel: 'moderate', supportsUndo: false, reversibility: 'irreversible', offline: true, payloadFields: ['service_title', 'service_date', 'attendees_count', 'notes'], operatorCatalogVisible: false },
  { tool: 'check_service_gaps', category: 'read_documents', titleAr: 'فحص اكتمال فقرات خطة الخدمة', titleEn: 'Audit Service Plan Gaps', descriptionAr: 'فحص القائمة الحالية واكتشاف الفقرات الناقصة (ترنيم، قراءة، عظة).', descriptionEn: 'Check active service playlist for missing worship or Scripture elements.', riskLevel: 'safe', supportsUndo: false, reversibility: 'read_only', offline: true, payloadFields: ['planId'] },
  { tool: 'recall_conversation_memory', category: 'read_documents', titleAr: 'استرجاع الذاكرة طويلة المدى', titleEn: 'Recall Persistent AI Memory', descriptionAr: 'استرجاع التفضيلات والترانيم والأسفار المتكررة من الذاكرة المحلية.', descriptionEn: 'Retrieve stored preferences, facts, and church habits from SQLite.', riskLevel: 'safe', supportsUndo: false, reversibility: 'read_only', offline: true, payloadFields: ['query', 'category'] },
  { tool: 'execute_pending_suggestion', category: 'change_presentation', titleAr: 'تنفيذ اقتراح معلق بالرقم', titleEn: 'Execute Pending Suggestion', descriptionAr: 'تشغيل أو تأكيد أحد الاقتراحات المعلقة حسب رقمه.', descriptionEn: 'Trigger a specific pending suggestion by index.', riskLevel: 'moderate', supportsUndo: false, reversibility: 'read_only', offline: true, payloadFields: ['index'] },
  { tool: 'search_hymns_online', category: 'search_hymns', titleAr: 'البحث عن ترنيمة عبر الإنترنت', titleEn: 'Search Hymns Online', descriptionAr: 'البحث في المصادر المسيحية والعربية الموثوقة عند عدم توفر الترنيمة محلياً.', descriptionEn: 'Discover missing hymns across approved online church sources.', riskLevel: 'safe', supportsUndo: false, reversibility: 'read_only', offline: false, payloadFields: ['query', 'language', 'allowOnline'] },
  { tool: 'fetch_online_hymn_lyrics', category: 'read_documents', titleAr: 'جلب ومعاينة كلمات الترنيمة من المصدر', titleEn: 'Fetch Online Hymn Lyrics', descriptionAr: 'استخراج الكلمات والمقاطع ومعلومات الترخيص من صفحة المصدر الموثوقة.', descriptionEn: 'Retrieve full structured stanzas, source link, and license info.', riskLevel: 'safe', supportsUndo: false, reversibility: 'read_only', offline: false, payloadFields: ['sourceUrl', 'providerId', 'resultItem'] },
  { tool: 'present_online_hymn', category: 'display_hymns', titleAr: 'عرض أو معاينة ترنيمة أونلاين', titleEn: 'Present or Preview Online Hymn', descriptionAr: 'تقسيم الترنيمة إلى شرائح واضحة RTL وعرضها في المعاينة أو على الشاشة.', descriptionEn: 'Format retrieved lyrics into clean slides and present or preview.', riskLevel: 'high', supportsUndo: true, reversibility: 'reversible', offline: true, payloadFields: ['resultItem', 'sourceUrl', 'providerId', 'target', 'maxLinesPerSlide'] },
  { tool: 'import_online_hymn', category: 'edit_service_plans', titleAr: 'استيراد الترنيمة إلى المكتبة المحلية', titleEn: 'Import Hymn to Local Library', descriptionAr: 'حفظ الترنيمة المصرح بها مع المصدر والترخيص ومنع التكرار.', descriptionEn: 'Save legally permitted hymn to local SQLite library with duplicate prevention.', riskLevel: 'moderate', supportsUndo: false, reversibility: 'irreversible', offline: true, payloadFields: ['resultItem', 'sourceUrl', 'providerId'] },
  { tool: 'suggest_smart_directing', category: 'read_documents', titleAr: 'اقتراح مشهد وكاميرا بالإخراج الذكي', titleEn: 'Smart Directing Suggestion', descriptionAr: 'تحليل الفقرة الحالية واقتراح أفضل مشهد وكاميرا وانتقال للمخرج.', descriptionEn: 'Analyze live service context and suggest scene, camera, and transition.', riskLevel: 'safe', supportsUndo: false, reversibility: 'read_only', offline: true, payloadFields: ['segmentHint', 'activeTitle'] },
  { tool: 'run_simulation_readiness', category: 'read_documents', titleAr: 'تشغيل بروفة الجاهزية المعزولة', titleEn: 'Run Readiness Simulation Report', descriptionAr: 'فحص جميع أنظمة العرض والصوت والبث وقاعدة البيانات في وضع المحاكاة المعزول.', descriptionEn: 'Execute isolated pre-service readiness diagnostics without affecting live output.', riskLevel: 'safe', supportsUndo: false, reversibility: 'read_only', offline: true, payloadFields: [] },
  { tool: 'get_system_health', category: 'read_documents', titleAr: 'فحص صحة وأداء الخادم', titleEn: 'Get System Health Diagnostics', descriptionAr: 'قراءة استهلاك الذاكرة وقاعدة البيانات وFFmpeg وسرعة الاستجابة.', descriptionEn: 'Report CPU, RAM, DB integrity, disk space, and FFmpeg availability.', riskLevel: 'safe', supportsUndo: false, reversibility: 'read_only', offline: true, payloadFields: [] },
  { tool: 'detect_hymn_structure', category: 'read_documents', titleAr: 'تحليل بنية الترنيمة', titleEn: 'Detect Hymn Structure', descriptionAr: 'تحديد المقاطع والقرار والجسر والمقدمة تلقائياً للمراجعة قبل العرض.', descriptionEn: 'Classify Verse, Chorus, Bridge, Intro, and Outro sections for review.', riskLevel: 'safe', supportsUndo: false, reversibility: 'read_only', offline: true, payloadFields: ['lyrics'] },
  { tool: 'find_hymns_for_verse', category: 'search_hymns', titleAr: 'ربط آية أو موضوع بالترانيم', titleEn: 'Link Scripture to Hymns', descriptionAr: 'البحث عن ترانيم محلية متوافقة موضوعياً مع الآية أو الموضوع.', descriptionEn: 'Find thematically linked hymns from local SQLite for a verse or topic.', riskLevel: 'safe', supportsUndo: false, reversibility: 'read_only', offline: true, payloadFields: ['text', 'bookCode', 'chapter', 'verse'] },
  { tool: 'generate_scripture_slides', category: 'read_documents', titleAr: 'تجهيز شرائح كتابية من النص الأصلي', titleEn: 'Generate Exact Scripture Slides', descriptionAr: 'إنشاء مسودة شرائح من نص الكتاب المحلي مع الحفاظ الكامل على الترجمة والمصدر.', descriptionEn: 'Build reviewable Scripture slide draft preserving exact local text and attribution.', riskLevel: 'safe', supportsUndo: false, reversibility: 'read_only', offline: true, payloadFields: ['translation', 'bookCode', 'chapter', 'verseStart', 'verseEnd'] },
];

export interface TranslationGroundingResult {
  grounded: boolean;
  matched: boolean;
  source: 'sqlite_bible' | 'sqlite_hymn' | null;
  reference: string | null;
  referenceLabel: string | null;
  translatedText: string | null;
}

/**
 * Checks local SQLite Scripture (SVD <-> WEB) and Bilingual Hymns for authoritative church translation grounding
 * before falling back to local neural MarianMT inference in the browser worker.
 */
export function lookupTranslationGrounding(params: {
  text: string;
  targetLang?: 'ar' | 'en';
}): TranslationGroundingResult {
  const cleanText = (params.text || '').trim();
  if (!cleanText) {
    return { grounded: false, matched: false, source: null, reference: null, referenceLabel: null, translatedText: null };
  }

  const targetTr: BibleTranslationCode = params.targetLang === 'ar' ? 'SVD' : 'WEB';
  const sourceTr: BibleTranslationCode = targetTr === 'WEB' ? 'SVD' : 'WEB';

  // 1) Try Scripture reference resolution (handles Arabic/Egyptian refs e.g. "يوحنا 3:16" -> WEB or "John 3:16" -> SVD)
  const refResolved = resolveBibleQuerySmart(cleanText, targetTr);
  if (refResolved && refResolved.verses.length > 0 && refResolved.confidence >= 0.72) {
    const first = refResolved.verses[0];
    const last = refResolved.verses[refResolved.verses.length - 1];
    const bookName = targetTr === 'WEB' ? refResolved.book.name_en : refResolved.book.name_ar;
    const refLabel =
      refResolved.verses.length === 1
        ? `${bookName} ${first.chapter}:${first.verse} (${targetTr})`
        : `${bookName} ${first.chapter}:${first.verse}-${last.verse} (${targetTr})`;
    const joinedText = refResolved.verses.slice(0, 5).map((v) => v.text).join(' ');
    return {
      grounded: true,
      matched: true,
      source: 'sqlite_bible',
      reference: refLabel,
      referenceLabel: refLabel,
      translatedText: joinedText,
    };
  }

  // 2) Try exact/near-exact verse text match in the source translation -> fetch parallel target verse
  const textHits = searchBibleSmart(cleanText, sourceTr, 3);
  if (textHits.length > 0 && textHits[0].confidence >= 0.85) {
    const srcVerse = textHits[0].verse;
    const parallel = getVersesRange(targetTr, srcVerse.book_code, srcVerse.chapter, srcVerse.verse, srcVerse.verse);
    if (parallel.length > 0) {
      const targetBook = targetTr === 'WEB' ? parallel[0].book_name_en || srcVerse.book_code : parallel[0].book_name_ar || srcVerse.book_code;
      const refLabel = `${targetBook} ${parallel[0].chapter}:${parallel[0].verse} (${targetTr})`;
      return {
        grounded: true,
        matched: true,
        source: 'sqlite_bible',
        reference: refLabel,
        referenceLabel: refLabel,
        translatedText: parallel[0].text,
      };
    }
  }

  // 3) Try bilingual hymn grounding (if a hymn matches cleanly and carries parallel language lyrics/title)
  const hymnHits = searchHymnsSmart(cleanText, 3);
  if (hymnHits.length > 0 && hymnHits[0].confidence >= 0.84) {
    const fullHymn = getHymnById(hymnHits[0].hymn.id);
    if (fullHymn) {
      const parallelText =
        targetTr === 'WEB'
          ? (fullHymn.lyrics_en || fullHymn.title_en || '').trim()
          : (fullHymn.lyrics_ar || fullHymn.title_ar || '').trim();
      if (parallelText) {
        const refLabel = fullHymn.title;
        return {
          grounded: true,
          matched: true,
          source: 'sqlite_hymn',
          reference: refLabel,
          referenceLabel: refLabel,
          translatedText: parallelText.slice(0, 800),
        };
      }
    }
  }

  return {
    grounded: false,
    matched: false,
    source: null,
    reference: null,
    referenceLabel: null,
    translatedText: null,
  };
}

export const EXCLUDED_ADMIN_TOOLS = new Set<AgentToolName>([
  'search_church_members',
  'add_church_member',
  'get_attendance_report',
  'record_attendance',
]);

export function getOperatorActionRegistry(): AgentActionRegistryEntry[] {
  return AGENT_ACTION_REGISTRY.filter(
    (entry) => !EXCLUDED_ADMIN_TOOLS.has(entry.tool) && entry.operatorCatalogVisible !== false
  );
}

export function getAgentCapabilitiesSummary() {
  const db = getDb();
  const versesCount = Number((db.prepare('SELECT COUNT(*) as c FROM verses').get() as { c: number })?.c || 0);
  const hymnsCount = Number((db.prepare('SELECT COUNT(*) as c FROM hymns').get() as { c: number })?.c || 0);
  const mediaCount = Number((db.prepare('SELECT COUNT(*) as c FROM media_items').get() as { c: number })?.c || 0);
  const templatesCount = Number((db.prepare('SELECT COUNT(*) as c FROM presentation_templates').get() as { c: number })?.c || 0);
  const operatorRegistry = getOperatorActionRegistry();
  return {
    offlineReady: true,
    engineName: 'Churchly Local NLU + Semantic SQLite Engine (v2)',
    actionRegistry: AGENT_ACTION_REGISTRY,
    operatorActionRegistry: operatorRegistry,
    excludedAdminToolsCount: AGENT_ACTION_REGISTRY.length - operatorRegistry.length,
    permissionCount: AGENT_PERMISSION_DEFINITIONS.length,
    libraryStats: {
      versesCount,
      hymnsCount,
      mediaCount,
      templatesCount,
    },
  };
}

const PERMISSIONS_SETTING_KEY = 'agent_v2_permissions_json';

const ALL_CATEGORIES = new Set<string>(AGENT_PERMISSION_DEFINITIONS.map((d) => d.key));

export function buildDefaultPermissions(): AgentPermissionConfig {
  const modes = {} as Record<AgentPermissionCategory, PermissionMode>;
  for (const def of AGENT_PERMISSION_DEFINITIONS) {
    modes[def.key] = def.defaultMode;
  }
  return {
    directExecution: false,
    modes,
    lastExecuted: {},
    updatedAt: new Date().toISOString(),
  };
}

export function getPermissionsV2(): AgentPermissionConfig {
  const defaults = buildDefaultPermissions();
  try {
    const raw = getSetting(PERMISSIONS_SETTING_KEY, '');
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<AgentPermissionConfig>;
    const mergedModes = { ...defaults.modes };
    if (parsed.modes && typeof parsed.modes === 'object') {
      for (const def of AGENT_PERMISSION_DEFINITIONS) {
        const val = parsed.modes[def.key];
        if (val === 'automatic' || val === 'approval_required' || val === 'disabled') {
          // Enforce safety invariant: delete_files can never be automatic
          mergedModes[def.key] = def.alwaysRequiresConfirmation && val === 'automatic' ? 'approval_required' : val;
        }
      }
    }
    return {
      directExecution: Boolean(parsed.directExecution),
      modes: mergedModes,
      lastExecuted: parsed.lastExecuted && typeof parsed.lastExecuted === 'object' ? parsed.lastExecuted : {},
      updatedAt: parsed.updatedAt || defaults.updatedAt,
    };
  } catch {
    return defaults;
  }
}

function savePermissionsV2(cfg: AgentPermissionConfig): AgentPermissionConfig {
  const db = getDb();
  const next: AgentPermissionConfig = {
    ...cfg,
    updatedAt: new Date().toISOString(),
  };
  db.prepare('INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)').run(
    PERMISSIONS_SETTING_KEY,
    JSON.stringify(next)
  );
  return next;
}

export function updatePermissionsV2(patch: {
  directExecution?: boolean;
  modes?: Partial<Record<AgentPermissionCategory, PermissionMode>>;
  preset?: 'safe_readonly' | 'assistive' | 'live_assisted';
}): AgentPermissionConfig {
  const current = getPermissionsV2();
  const nextModes = { ...current.modes };

  if (patch.preset === 'safe_readonly') {
    current.directExecution = false;
    for (const def of AGENT_PERMISSION_DEFINITIONS) {
      nextModes[def.key] = def.group === 'search' ? 'automatic' : def.key === 'delete_files' ? 'disabled' : 'approval_required';
    }
  } else if (patch.preset === 'assistive') {
    current.directExecution = true;
    for (const def of AGENT_PERMISSION_DEFINITIONS) {
      nextModes[def.key] =
        def.group === 'search' || def.key === 'open_files' || def.key === 'add_service_playlist'
          ? 'automatic'
          : def.alwaysRequiresConfirmation || def.key === 'change_settings'
          ? 'disabled'
          : 'approval_required';
    }
  } else if (patch.preset === 'live_assisted') {
    current.directExecution = true;
    for (const def of AGENT_PERMISSION_DEFINITIONS) {
      nextModes[def.key] =
        def.alwaysRequiresConfirmation || def.key === 'change_settings'
          ? 'approval_required'
          : 'automatic';
    }
  }

  if (typeof patch.directExecution === 'boolean') {
    current.directExecution = patch.directExecution;
  }

  if (patch.modes && typeof patch.modes === 'object') {
    for (const [k, v] of Object.entries(patch.modes)) {
      if (!ALL_CATEGORIES.has(k)) continue;
      if (v !== 'automatic' && v !== 'approval_required' && v !== 'disabled') continue;
      const cat = k as AgentPermissionCategory;
      const def = AGENT_PERMISSION_DEFINITIONS.find((d) => d.key === cat);
      nextModes[cat] = def?.alwaysRequiresConfirmation && v === 'automatic' ? 'approval_required' : v;
    }
  }

  return savePermissionsV2({
    ...current,
    modes: nextModes,
  });
}

function recordPermissionExecution(
  category: AgentPermissionCategory,
  summary: string,
  success: boolean
): AgentPermissionConfig {
  const current = getPermissionsV2();
  current.lastExecuted = {
    ...current.lastExecuted,
    [category]: {
      at: new Date().toISOString(),
      summary: summary.slice(0, 140),
      success,
    },
  };
  return savePermissionsV2(current);
}

/**
 * Central permission validator.
 * - AI cannot self-modify permissions.
 * - Disabled category blocks BOTH automatic and manual AI actions with clear error.
 * - Destructive actions (delete_files) always require explicit operator confirmation.
 * - Automatic trigger requires master switch directExecution === true AND category mode === 'automatic'.
 */
export function validateExecutionPermission(params: {
  category: AgentPermissionCategory;
  trigger: 'auto' | 'manual';
  confirmedDestructive?: boolean;
  permissions?: AgentPermissionConfig;
}): {
  allowed: boolean;
  status: AgentActionStatus;
  mode: PermissionMode;
  reasonAr: string;
  reasonEn: string;
} {
  const perms = params.permissions || getPermissionsV2();
  const mode: PermissionMode = perms.modes[params.category] || 'approval_required';
  const def = AGENT_PERMISSION_DEFINITIONS.find((d) => d.key === params.category);

  if (mode === 'disabled') {
    return {
      allowed: false,
      status: 'cancelled',
      mode,
      reasonAr: `الصلاحية "${def?.titleAr || params.category}" معطلة (Disabled) في إعدادات التنفيذ المباشر. لن يتم تغيير أي شيء حتى يتم تفعيلها.`,
      reasonEn: `Permission "${def?.titleEn || params.category}" is Disabled in Direct Execution settings. Action blocked safely.`,
    };
  }

  if (def?.alwaysRequiresConfirmation && !params.confirmedDestructive) {
    return {
      allowed: false,
      status: 'awaiting_approval',
      mode,
      reasonAr: `الإجراء "${def.titleAr}" خطير/حذف دائم ويتطلب تأكيداً صريحاً من المشغل قبل التنفيذ.`,
      reasonEn: `Destructive action "${def.titleEn}" always requires explicit operator confirmation.`,
    };
  }

  if (params.trigger === 'auto') {
    if (!perms.directExecution) {
      return {
        allowed: false,
        status: 'awaiting_approval',
        mode,
        reasonAr: 'التنفيذ المباشر العام (DIRECT EXECUTION) مغلق — بانتظار موافقة المشغل.',
        reasonEn: 'Master Direct Execution is OFF — awaiting operator approval.',
      };
    }
    if (mode !== 'automatic') {
      return {
        allowed: false,
        status: 'awaiting_approval',
        mode,
        reasonAr: `الصلاحية "${def?.titleAr || params.category}" مضبوطة على "يتطلب موافقة" — بانتظار تأكيد المشغل.`,
        reasonEn: `Category "${def?.titleEn || params.category}" requires operator approval before execution.`,
      };
    }
  }

  return {
    allowed: true,
    status: 'executing',
    mode,
    reasonAr: 'تم التحقق من الصلاحية بنجاح.',
    reasonEn: 'Permission validated.',
  };
}

const READ_ONLY_TOOLS = new Set<AgentToolName>([
  'search_bible',
  'search_hymns',
  'search_hymns_online',
  'search_media',
  'inspect_media_url',
  'get_video_playback_state',
  'search_unified',
  'translate_text',
  'get_analytics_report',
  'get_attendance_report',
  'check_service_gaps',
  'recall_conversation_memory',
  'search_church_members',
  'fetch_online_hymn_lyrics',
  'navigate_app_view',
  'suggest_smart_directing',
  'run_simulation_readiness',
  'get_system_health',
  'detect_hymn_structure',
  'find_hymns_for_verse',
  'generate_scripture_slides',
]);

const GRAPHICS_BLOCKED_TOOLS = new Set<AgentToolName>([
  'switch_studio_scene',
  'delete_media_item',
  'delete_slide',
  'update_app_setting',
  'prepare_backup_snapshot',
]);

const OPERATOR_BLOCKED_TOOLS = new Set<AgentToolName>([
  'update_app_setting',
]);

const SQL_INJECTION_RX = /(?:;\s*(?:drop|delete|truncate|alter|insert|update)\s+(?:table|from|into)\b|\bunion\s+all\s+select\b|\bxp_cmdshell\b|'\s*or\s+'1'='1)/i;
const PATH_TRAVERSAL_RX = /(?:^|[\\/])\.\.(?:[\\/]|$)|(?:^\/etc\/)|(?:^[a-zA-Z]:\\Windows)|\0/i;

export function validateToolPayload(
  tool: AgentToolName,
  payload: Record<string, unknown>
): { valid: boolean; reasonAr: string; reasonEn: string } {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { valid: false, reasonAr: 'بيانات الإجراء غير صالحة.', reasonEn: 'Tool payload must be a plain object.' };
  }

  for (const [k, val] of Object.entries(payload)) {
    if (typeof val === 'string') {
      if (PATH_TRAVERSAL_RX.test(val)) {
        return {
          valid: false,
          reasonAr: `تم حظر المسار المشبوه في الحقل "${k}" لحماية النظام.`,
          reasonEn: `Blocked unsafe path traversal pattern in field "${k}".`,
        };
      }
      if (SQL_INJECTION_RX.test(val)) {
        return {
          valid: false,
          reasonAr: `تم حظر محاولة حقن SQL مشبوهة في الحقل "${k}".`,
          reasonEn: `Blocked unsafe SQL injection pattern in field "${k}".`,
        };
      }
    }
  }

  if (tool === 'open_bible_chapter' || tool === 'display_bible') {
    if (payload.chapter !== undefined) {
      const ch = Number(payload.chapter);
      if (!Number.isFinite(ch) || ch < 1 || ch > 150) {
        return { valid: false, reasonAr: 'رقم الإصحاح خارج النطاق الصحيح (1–150).', reasonEn: 'Invalid Bible chapter number (1–150).' };
      }
    }
    if (payload.verseStart !== undefined) {
      const vs = Number(payload.verseStart);
      if (!Number.isFinite(vs) || vs < 1 || vs > 176) {
        return { valid: false, reasonAr: 'رقم الآية غير صالح (1–176).', reasonEn: 'Invalid verseStart number (1–176).' };
      }
    }
  }

  if (tool === 'open_hymn' || tool === 'display_hymn') {
    const hid = Number(payload.hymnId);
    if (!Number.isInteger(hid) || hid <= 0) {
      return {
        valid: false,
        reasonAr: 'معرف الترنيمة غير صالح — حدد ترنيمة صحيحة أولاً.',
        reasonEn: 'Invalid hymnId — please select a valid hymn first.',
      };
    }
  }

  if (tool === 'open_media_item' || tool === 'display_media' || tool === 'delete_media_item' || tool === 'manage_media_metadata') {
    const mid = Number(payload.mediaId);
    if (!Number.isInteger(mid) || mid <= 0) {
      return {
        valid: false,
        reasonAr: 'معرف ملف الوسائط غير صالح.',
        reasonEn: 'Invalid mediaId value.',
      };
    }
  }

  if (tool === 'delete_slide' || tool === 'edit_slide_content' || tool === 'reorder_slide') {
    const idxFields = ['slideIndex', 'fromIndex', 'toIndex'];
    for (const f of idxFields) {
      if (payload[f] !== undefined) {
        const n = Number(payload[f]);
        if (!Number.isFinite(n) || n < 0 || n > 500) {
          return { valid: false, reasonAr: `مؤشر الشريحة "${f}" غير صالح.`, reasonEn: `Invalid slide index in "${f}".` };
        }
      }
    }
  }

  if (tool === 'control_studio_audio' && payload.gain !== undefined) {
    const g = Number(payload.gain);
    if (!Number.isFinite(g) || g < 0 || g > 2) {
      return { valid: false, reasonAr: 'مستوى الصوت (gain) يجب أن يكون بين 0 و 2.', reasonEn: 'Audio gain must be between 0 and 2.' };
    }
  }

  if (tool === 'record_attendance' && payload.attendees_count !== undefined) {
    const c = Number(payload.attendees_count);
    if (!Number.isFinite(c) || c < 0 || c > 100000) {
      return { valid: false, reasonAr: 'عدد الحضور غير صالح.', reasonEn: 'Invalid attendees_count value.' };
    }
  }

  if (tool === 'fetch_online_hymn_lyrics' && typeof payload.sourceUrl === 'string' && payload.sourceUrl.trim()) {
    try {
      const u = new URL(payload.sourceUrl.trim());
      if (u.protocol !== 'https:' && u.protocol !== 'http:') {
        return { valid: false, reasonAr: 'يُسمح فقط بروابط HTTP/HTTPS.', reasonEn: 'Only HTTP/HTTPS URLs are allowed.' };
      }
      if (/^(localhost|127\.0\.0\.1|169\.254\.|::1)/i.test(u.hostname)) {
        return { valid: false, reasonAr: 'محظور الوصول للعناوين المحلية عبر رابط خارجي.', reasonEn: 'Blocked private/localhost URL target.' };
      }
    } catch {
      return { valid: false, reasonAr: 'تنسيق الرابط غير صالح.', reasonEn: 'Invalid sourceUrl format.' };
    }
  }

  return { valid: true, reasonAr: 'تم التحقق من المدخلات.', reasonEn: 'Payload validated.' };
}

export function checkRolePermissionForTool(
  roleKey: AgentRoleKey | undefined,
  tool: AgentToolName,
  category: AgentPermissionCategory
): { allowed: boolean; reasonAr: string; reasonEn: string } {
  const role: AgentRoleKey = roleKey || 'director';
  if (role === 'director') {
    return { allowed: true, reasonAr: 'صلاحية مدير البث مسموحة.', reasonEn: 'Director role permitted.' };
  }

  if (role === 'viewer') {
    if (READ_ONLY_TOOLS.has(tool)) {
      return { allowed: true, reasonAr: 'مسموح للمشاهد (قراءة فقط).', reasonEn: 'Viewer read-only access permitted.' };
    }
    return {
      allowed: false,
      reasonAr: `دور "مشاهد" (Viewer) يقتصر على القراءة والبحث فقط — محظور تنفيذ "${tool}".`,
      reasonEn: `Role "viewer" is read-only and blocked from executing "${tool}".`,
    };
  }

  if (role === 'graphics') {
    if (GRAPHICS_BLOCKED_TOOLS.has(tool)) {
      return {
        allowed: false,
        reasonAr: `دور "الجرافيك" (Graphics) غير مصرح له بتشغيل "${tool}".`,
        reasonEn: `Role "graphics" is not authorized for "${tool}".`,
      };
    }
    if (tool === 'update_lower_third' && !checkBroadcastPermission('graphics', 'edit_graphics')) {
      return {
        allowed: false,
        reasonAr: 'صلاحية edit_graphics غير مفعلة لدور الجرافيك.',
        reasonEn: 'edit_graphics permission denied for graphics role.',
      };
    }
    return { allowed: true, reasonAr: 'صلاحية الجرافيك مسموحة.', reasonEn: 'Graphics role permitted.' };
  }

  if (role === 'operator') {
    if (OPERATOR_BLOCKED_TOOLS.has(tool)) {
      return {
        allowed: false,
        reasonAr: `دور "المشغل" (Operator) لا يمكنه تعديل إعدادات النظام (${tool}).`,
        reasonEn: `Role "operator" cannot modify system settings (${tool}).`,
      };
    }
    if (tool === 'switch_studio_scene' && !checkBroadcastPermission('operator', 'switch_scenes')) {
      return {
        allowed: false,
        reasonAr: 'صلاحية تبديل المشاهد غير مفعلة للمشغل.',
        reasonEn: 'switch_scenes denied for operator.',
      };
    }
    return { allowed: true, reasonAr: 'صلاحية المشغل مسموحة.', reasonEn: 'Operator role permitted.' };
  }

  void category;
  return { allowed: true, reasonAr: 'مسموح.', reasonEn: 'Permitted.' };
}

// --- Service Plans Store (SQLite) ---

export function listServicePlans(): ServicePlanRecord[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT id, name, theme_topic, notes, items_json, created_at, updated_at FROM service_plans ORDER BY updated_at DESC, id DESC')
    .all() as Array<{
    id: number;
    name: string;
    theme_topic: string;
    notes: string;
    items_json: string;
    created_at: string;
    updated_at: string;
  }>;

  return rows.map((r) => {
    let items: ServicePlaylistItem[] = [];
    try {
      items = JSON.parse(r.items_json || '[]') as ServicePlaylistItem[];
    } catch {
      items = [];
    }
    return {
      id: Number(r.id),
      name: r.name,
      theme_topic: r.theme_topic,
      notes: r.notes,
      items,
      created_at: r.created_at,
      updated_at: r.updated_at,
    };
  });
}

export function saveServicePlan(input: {
  id?: number;
  name: string;
  themeTopic?: string;
  notes?: string;
  items: ServicePlaylistItem[];
}): ServicePlanRecord {
  const db = getDb();
  const cleanName = (input.name || '').trim() || `خدمة ${new Date().toLocaleDateString('ar-EG')}`;
  const itemsJson = JSON.stringify(input.items || []);

  if (input.id) {
    db.prepare(
      `UPDATE service_plans SET name = ?, theme_topic = ?, notes = ?, items_json = ?, updated_at = datetime('now') WHERE id = ?`
    ).run(cleanName, input.themeTopic || '', input.notes || '', itemsJson, input.id);
    const updated = listServicePlans().find((p) => p.id === input.id);
    if (updated) return updated;
  }

  const res = db
    .prepare('INSERT INTO service_plans (name, theme_topic, notes, items_json) VALUES (?, ?, ?, ?)')
    .run(cleanName, input.themeTopic || '', input.notes || '', itemsJson);
  return listServicePlans().find((p) => p.id === Number(res.lastInsertRowid))!;
}

export function loadServicePlanToPlaylist(planId: number, replaceExisting = true): { plan: ServicePlanRecord; state: PresentationState } {
  const planV2 = getServicePlanV2(planId);
  const legacyPlan = listServicePlans().find((p) => p.id === planId);
  if (!planV2 && !legacyPlan) throw new Error('Service plan not found');

  const cues: ServicePlaylistItem[] =
    planV2 && planV2.sections.length > 0
      ? convertSectionsToPlaylistCues(planV2.sections)
      : planV2?.items || legacyPlan!.items;

  if (replaceExisting) {
    clearServicePlaylist();
  }
  let latest = getState();
  for (const cue of cues) {
    latest = addPlaylistCue({
      itemType: cue.itemType,
      title: cue.title,
      subtitle: cue.subtitle,
      hymnId: cue.hymnId,
      mediaId: cue.mediaId,
      announcementId: cue.announcementId,
      worshipSetId: cue.worshipSetId,
      worshipSetName: cue.worshipSetName,
      sectionType: cue.sectionType,
      durationSec: cue.durationSec,
      speakerName: cue.speakerName,
      cueNote: cue.cueNote,
      cueKind: cue.cueKind,
      skipped: cue.skipped,
      bibleRef: cue.bibleRef,
      pdfPageStart: cue.pdfPageStart,
      pdfPageEnd: cue.pdfPageEnd,
      customDeck: cue.customDeck,
      customSlide: cue.customSlide,
    });
  }
  const resolvedPlan: ServicePlanRecord = legacyPlan || {
    id: planV2!.id,
    name: planV2!.name,
    theme_topic: planV2!.theme_topic,
    notes: planV2!.notes,
    items: cues,
    created_at: planV2!.created_at,
    updated_at: planV2!.updated_at,
  };
  return { plan: resolvedPlan, state: latest };
}

export function deleteServicePlan(planId: number): void {
  getDb().prepare('DELETE FROM service_plans WHERE id = ?').run(planId);
}

// --- Context Snapshot ---

export function getAgentContextSnapshot(): AgentContextSnapshot {
  const st = getState();
  const history = getPresentationHistory(10) as Array<{
    id: number;
    item_type: string;
    title: string;
    reference: string;
    payload_json: string;
  }>;
  const previous = history.find((h) => normalizeArabicRich(h.title) !== normalizeArabicRich(st.activeTitle));
  const uiLanguage = getSetting('ui_language', 'ar') === 'en' ? 'en' : 'ar';
  const defaultTranslation = getSetting('default_translation', 'SVD') === 'WEB' ? 'WEB' : 'SVD';

  return {
    activeTitle: st.activeTitle,
    activeItemType: st.activeItemType,
    currentSlideIndex: st.currentSlideIndex,
    totalSlides: st.slides.length,
    isPresenting: st.isPresenting,
    isBlackScreen: st.isBlackScreen,
    isFrozen: st.isFrozen,
    previewTitle: st.preview?.activeTitle || null,
    previewSlideCount: st.preview?.slides.length || 0,
    activeHymnId: st.activeHymnId,
    activeMediaId: st.activeMediaId,
    activeBibleContext: st.activeBibleContext,
    playlistCount: st.servicePlaylist.length,
    playlistTitles: st.servicePlaylist.map((c) => c.title),
    recentHistoryCount: history.length,
    previousPresentationTitle: previous?.title || null,
    videoPlaying: st.videoControl.playing,
    uiLanguage,
    defaultTranslation,
  };
}

// --- Execution Lock, Emergency Cancel, and Undo Registry ---

const inFlightActions = new Set<string>();
const cancelledTasks = new Set<string>();
const completedActionResults = new Map<string, { result: AgentExecutionResult; expiresAt: number }>();

function getIdempotentCompletedResult(actionId: string): AgentExecutionResult | null {
  const now = Date.now();
  const entry = completedActionResults.get(actionId);
  if (!entry) return null;
  if (entry.expiresAt <= now) {
    completedActionResults.delete(actionId);
    return null;
  }
  return entry.result;
}

function storeCompletedActionResult(actionId: string, result: AgentExecutionResult): void {
  const now = Date.now();
  completedActionResults.set(actionId, {
    result,
    expiresAt: now + 60_000,
  });
  if (completedActionResults.size > 150) {
    for (const [k, v] of completedActionResults.entries()) {
      if (v.expiresAt <= now || completedActionResults.size > 120) {
        completedActionResults.delete(k);
      }
    }
  }
}

const LIVE_PRESENTATION_KEYS: PresentationSnapshotKey[] = [
  'slides',
  'currentSlideIndex',
  'activeTitle',
  'activeItemType',
  'activeHymnId',
  'activeMediaId',
  'activeBibleContext',
  'isPresenting',
  'isBlackScreen',
  'isBlankScreen',
  'isFrozen',
];
const PREVIEW_KEYS: PresentationSnapshotKey[] = ['preview'];
const CONTROL_KEYS: PresentationSnapshotKey[] = [
  'isPresenting',
  'isBlackScreen',
  'isBlankScreen',
  'isFrozen',
];
const THEME_KEYS: PresentationSnapshotKey[] = ['theme'];
const VIDEO_KEYS: PresentationSnapshotKey[] = ['videoControl'];
const PLAYLIST_KEYS: PresentationSnapshotKey[] = ['servicePlaylist'];
const STAGE_KEYS: PresentationSnapshotKey[] = ['stageDisplay'];
const SERVICE_PLAN_COLUMNS = [
  'name',
  'theme_topic',
  'notes',
  'status',
  'is_template',
  'scheduled_date',
  'total_duration_sec',
  'sections_json',
  'items_json',
];
const ANNOUNCEMENT_COLUMNS = [
  'title',
  'body',
  'event_date',
  'media_id',
  'image_url',
  'display_duration_sec',
  'layout_preset',
  'target_service_plan_id',
  'is_active',
];

function makePresentationUndoStep(
  keys: PresentationSnapshotKey[],
  before: Partial<PresentationSnapshotFields>
): UndoStep {
  return {
    kind: 'presentation',
    keys,
    before,
    expectedAfter: capturePresentationSnapshot(keys),
  };
}

export function listAgentUndoHistory(sessionId?: string | null): AgentUndoStackItem[] {
  return listUndoStack(sessionId);
}

export function getLatestAgentUndoId(sessionId?: string | null): string | null {
  return getLatestUndoId(sessionId);
}

export function undoAgentAction(
  undoId: string,
  options?: { sessionId?: string | null; roleKey?: AgentRoleKey; allowAnySession?: boolean }
): AgentUndoResult {
  return executeTransactionalUndo(undoId, {
    sessionId: options?.sessionId,
    roleKey: options?.roleKey,
    allowAnySession: options?.allowAnySession,
    authorizeTool: (role, tool, category) => checkRolePermissionForTool(role, tool, category),
  });
}

export { AgentUndoError };

export function emergencyStopAgent(): { permissions: AgentPermissionConfig; state: PresentationState } {
  for (const t of Array.from(cancelledTasks)) {
    if (cancelledTasks.size > 50) cancelledTasks.delete(t);
  }
  inFlightActions.clear();
  const permissions = updatePermissionsV2({ directExecution: false });
  const nextState = updatePresentationControls({
    isBlackScreen: false,
    autoDisplayAI: false,
  });
  controlLiveVideo({ playing: false });
  return { permissions, state: nextState };
}

export function cancelAgentTask(taskId: string): void {
  cancelledTasks.add(taskId);
}

// --- Real Action Executor ---

export async function executeAgentActionV2(params: {
  action: Pick<AgentAction, 'id' | 'tool' | 'category' | 'payload'> & { taskId?: string };
  trigger: 'auto' | 'manual';
  confirmedDestructive?: boolean;
  roleKey?: AgentRoleKey;
  sessionId?: string | null;
}): Promise<AgentExecutionResult> {
  const startedAt = Date.now();
  const { action, trigger, confirmedDestructive, roleKey, sessionId } = params;

  if (action.taskId && cancelledTasks.has(action.taskId)) {
    return {
      success: false,
      actionId: action.id,
      status: 'cancelled',
      category: action.category,
      resultSummary: 'تم إلغاء المهمة بناءً على طلب المشغل.',
      error: 'Task was cancelled before execution.',
      executedAt: new Date().toISOString(),
      durationMs: Date.now() - startedAt,
    };
  }

  // Duplicate execution lock (simultaneous in-flight requests)
  if (inFlightActions.has(action.id)) {
    return {
      success: false,
      actionId: action.id,
      status: 'failed',
      category: action.category,
      resultSummary: 'تم منع التنفيذ المكرر أثناء جريان نفس العملية.',
      error: 'Duplicate execution prevented — action is already executing.',
      deduplicated: true,
      executedAt: new Date().toISOString(),
      durationMs: Date.now() - startedAt,
    };
  }

  // Sequential retry / double-click / reconnect idempotency protection for mutating actions
  if (!READ_ONLY_TOOLS.has(action.tool) && action.tool !== 'undo_last_action') {
    const prior = getIdempotentCompletedResult(action.id);
    if (prior) {
      return {
        ...prior,
        deduplicated: true,
        resultSummary: `${prior.resultSummary} (تم منع التكرار لنفس الطلب)`,
        durationMs: Date.now() - startedAt,
      };
    }
  }

  // 1) Payload validation & injection defense
  const payloadCheck = validateToolPayload(action.tool, action.payload || {});
  if (!payloadCheck.valid) {
    return {
      success: false,
      actionId: action.id,
      status: 'failed',
      category: action.category,
      resultSummary: payloadCheck.reasonAr,
      error: payloadCheck.reasonEn,
      executedAt: new Date().toISOString(),
      durationMs: Date.now() - startedAt,
    };
  }

  // 2) RBAC Role Check
  const roleCheck = checkRolePermissionForTool(roleKey, action.tool, action.category);
  if (!roleCheck.allowed) {
    recordStudioAudit(roleKey || 'viewer', 'AI Agent', 'AGENT_ROLE_BLOCKED', `${action.tool}: ${roleCheck.reasonEn}`);
    return {
      success: false,
      actionId: action.id,
      status: 'cancelled',
      category: action.category,
      resultSummary: roleCheck.reasonAr,
      error: roleCheck.reasonEn,
      executedAt: new Date().toISOString(),
      durationMs: Date.now() - startedAt,
    };
  }

  const perms = getPermissionsV2();
  const check = validateExecutionPermission({
    category: action.category,
    trigger,
    confirmedDestructive,
    permissions: perms,
  });

  if (!check.allowed) {
    return {
      success: false,
      actionId: action.id,
      status: check.status,
      category: action.category,
      resultSummary: check.reasonAr,
      error: check.reasonEn,
      permissions: perms,
      executedAt: new Date().toISOString(),
      durationMs: Date.now() - startedAt,
    };
  }

  // Additional guard: clearing or replacing a populated service playlist requires explicit confirmation
  const rawPayload = action.payload || {};
  if (
    action.tool === 'edit_service_plan' &&
    (rawPayload.operation === 'clear' ||
      (rawPayload.operation === 'load' && getState().servicePlaylist.length > 0)) &&
    !confirmedDestructive
  ) {
    return {
      success: false,
      actionId: action.id,
      status: 'awaiting_approval',
      category: action.category,
      resultSummary:
        rawPayload.operation === 'clear'
          ? 'مسح قائمة الخدمة بالكامل عملية جماعية تتطلب تأكيداً صريحاً من المشغل.'
          : 'استبدال قائمة الخدمة الحالية بخطة أخرى يتطلب تأكيداً صريحاً من المشغل.',
      error:
        rawPayload.operation === 'clear'
          ? 'Explicit operator confirmation required before clearing the active service playlist.'
          : 'Explicit operator confirmation required before replacing the non-empty service playlist.',
      permissions: perms,
      executedAt: new Date().toISOString(),
      durationMs: Date.now() - startedAt,
    };
  }

  inFlightActions.add(action.id);
  const payload = rawPayload;
  let undoSpec: {
    label: string;
    reversibility?: 'reversible' | 'conditional';
    scopeLabelAr: string;
    scopeLabelEn: string;
    residualNoteAr?: string;
    residualNoteEn?: string;
    steps: UndoStep[];
  } | null = null;
  let customUndoReasonAr: string | undefined;
  let customUndoReasonEn: string | undefined;

  try {
    let resultSummary = '';
    let data: Record<string, unknown> = {};
    const translation: BibleTranslationCode = payload.translation === 'WEB' ? 'WEB' : 'SVD';

    switch (action.tool) {
      case 'search_bible': {
        const q = String(payload.query || '');
        const resolved = resolveBibleQuerySmart(q, translation);
        if (resolved && resolved.verses.length > 0) {
          const bookLabel = translation === 'SVD' ? resolved.book.name_ar : resolved.book.name_en;
          resultSummary = `تم العثور على ${bookLabel} ${resolved.chapter} (${resolved.verses.length} آية).`;
          data = {
            bookCode: resolved.book.code,
            bookNameAr: resolved.book.name_ar,
            bookNameEn: resolved.book.name_en,
            chapter: resolved.chapter,
            versesCount: resolved.verses.length,
            verses: resolved.verses.slice(0, 10),
          };
        } else {
          const textHits = searchBibleSmart(q, translation, 8);
          resultSummary =
            textHits.length > 0
              ? `تم العثور على ${textHits.length} آية مطابقة في الكتاب المقدس (${translation}).`
              : `لم يتم العثور على آيات مطابقة لعبارة "${q}".`;
          data = {
            verses: textHits.map((h) => h.verse),
          };
        }
        break;
      }

      case 'open_bible_chapter': {
        const bookCode = String(payload.bookCode || 'PSA').toUpperCase();
        const chapter = Number(payload.chapter || 1);
        const verseStart = payload.verseStart ? Number(payload.verseStart) : undefined;
        const verseEnd = payload.verseEnd ? Number(payload.verseEnd) : verseStart;
        const verses = verseStart
          ? getVersesRange(translation, bookCode, chapter, verseStart, verseEnd || verseStart)
          : getChapterVerses(translation, bookCode, chapter);
        if (verses.length === 0) throw new Error(`No verses found for ${bookCode} ${chapter}`);
        const before = capturePresentationSnapshot(PREVIEW_KEYS);
        previewBibleVerses(verses, translation, Number(payload.groupSize || 1));
        undoSpec = {
          label: `Preview ${bookCode} ${chapter}`,
          scopeLabelAr: 'شاشة المعاينة',
          scopeLabelEn: 'Preview screen',
          steps: [makePresentationUndoStep(PREVIEW_KEYS, before)],
        };
        resultSummary = `تم فتح ${verses[0].book_name_ar || bookCode} ${chapter} في شاشة المعاينة (${verses.length} آية).`;
        data = { previewTitle: getState().preview?.activeTitle, versesCount: verses.length };
        break;
      }

      case 'display_bible': {
        const bookCode = String(payload.bookCode || '').toUpperCase();
        const chapter = Number(payload.chapter || 1);
        const verseStart = payload.verseStart ? Number(payload.verseStart) : 1;
        const verseEnd = payload.verseEnd ? Number(payload.verseEnd) : payload.fullChapter ? 200 : verseStart;
        const verses = payload.fullChapter
          ? getChapterVerses(translation, bookCode, chapter)
          : getVersesRange(translation, bookCode, chapter, verseStart, verseEnd);
        if (verses.length === 0) throw new Error(`Bible passage ${bookCode} ${chapter}:${verseStart} not found`);
        const before = capturePresentationSnapshot(LIVE_PRESENTATION_KEYS);
        presentBibleVerses(verses, translation, {
          groupSize: Number(payload.groupSize || 1),
          sourceTrigger: 'agent-v2',
        });
        undoSpec = {
          label: `Display ${bookCode} ${chapter}`,
          scopeLabelAr: 'شاشة العرض المباشر',
          scopeLabelEn: 'Live presentation',
          steps: [makePresentationUndoStep(LIVE_PRESENTATION_KEYS, before)],
        };
        resultSummary = `تم عرض ${verses[0].book_name_ar || bookCode} ${chapter}${payload.fullChapter ? '' : `:${verseStart}`} على شاشة الجمهور.`;
        data = { activeTitle: getState().activeTitle, totalSlides: verses.length };
        break;
      }

      case 'search_hymns': {
        const q = String(payload.query || '');
        const hits = searchHymnsSmart(q, 8);
        resultSummary =
          hits.length > 0
            ? `تم العثور على ${hits.length} ترنيمة مطابقة محلياً (أعلى نتيجة: ${hits[0].hymn.title}).`
            : `لا توجد ترنيمة مطابقة لعبارة "${q}" في المكتبة المحلية.`;
        data = {
          hymns: hits.map((h) => ({ id: h.hymn.id, title: h.hymn.title, confidence: h.confidence })),
        };
        break;
      }

      case 'open_hymn': {
        const hymnId = Number(payload.hymnId);
        const hymn = getHymnById(hymnId);
        if (!hymn) throw new Error('Hymn not found in local SQLite library');
        const before = capturePresentationSnapshot(PREVIEW_KEYS);
        previewHymn(hymn, Number(payload.slideIndex || 0));
        undoSpec = {
          label: `Preview hymn ${hymn.title}`,
          scopeLabelAr: 'شاشة المعاينة',
          scopeLabelEn: 'Preview screen',
          steps: [makePresentationUndoStep(PREVIEW_KEYS, before)],
        };
        resultSummary = `تم تحميل ترنيمة "${hymn.title}" في شاشة المعاينة.`;
        data = { hymnId: hymn.id, title: hymn.title };
        break;
      }

      case 'display_hymn': {
        const hymnId = Number(payload.hymnId);
        const hymn = getHymnById(hymnId);
        if (!hymn) throw new Error('Hymn not found in local SQLite library');
        const before = capturePresentationSnapshot(LIVE_PRESENTATION_KEYS);
        presentHymn(hymn, Number(payload.slideIndex || 0), 'agent-v2');
        undoSpec = {
          label: `Display hymn ${hymn.title}`,
          scopeLabelAr: 'شاشة العرض المباشر',
          scopeLabelEn: 'Live presentation',
          steps: [makePresentationUndoStep(LIVE_PRESENTATION_KEYS, before)],
        };
        resultSummary = `تم عرض ترنيمة "${hymn.title}" على شاشة الجمهور.`;
        data = { hymnId: hymn.id, activeTitle: hymn.title };
        break;
      }

      case 'search_media': {
        const q = String(payload.query || '');
        const unified = runUnifiedSmartSearch({ query: q, translation, limitPerSource: 8 });
        const mediaHits = unified.hits.filter((h) => h.sourceType === 'media' || h.sourceType === 'pptx_slide');
        resultSummary =
          mediaHits.length > 0
            ? `تم العثور على ${mediaHits.length} عنصر وسائط/شريحة باوربوينت مطابق.`
            : `لم يتم العثور على ملفات وسائط مطابقة لعبارة "${q}".`;
        data = { hits: mediaHits.slice(0, 8) };
        break;
      }

      case 'open_media_item': {
        const mediaId = Number(payload.mediaId);
        const item = getMediaById(mediaId);
        if (!item) throw new Error('Media item not found');
        const before = capturePresentationSnapshot(PREVIEW_KEYS);
        previewMediaItem(item, Number(payload.slideIndex || 0));
        undoSpec = {
          label: `Preview media ${item.title}`,
          scopeLabelAr: 'شاشة المعاينة',
          scopeLabelEn: 'Preview screen',
          steps: [makePresentationUndoStep(PREVIEW_KEYS, before)],
        };
        resultSummary = `تم فتح "${item.title}" في المعاينة.`;
        data = { mediaId: item.id, title: item.title };
        break;
      }

      case 'display_media': {
        const mediaId = Number(payload.mediaId);
        const item = getMediaById(mediaId);
        if (!item) throw new Error('Media item not found');
        const before = capturePresentationSnapshot(LIVE_PRESENTATION_KEYS);
        presentMediaItem(item, Number(payload.slideIndex || 0), 'agent-v2');
        undoSpec = {
          label: `Display media ${item.title}`,
          scopeLabelAr: 'شاشة العرض المباشر',
          scopeLabelEn: 'Live presentation',
          steps: [makePresentationUndoStep(LIVE_PRESENTATION_KEYS, before)],
        };
        resultSummary = `تم عرض "${item.title}" على شاشة الجمهور.`;
        data = { mediaId: item.id, activeTitle: item.title };
        break;
      }

      case 'inspect_media_url': {
        const rawUrl = String(payload.url || '').trim();
        if (!rawUrl) throw new Error('Media URL is required');
        const analysis = await analyzeMediaUrl(rawUrl);
        if (!analysis.ok) {
          throw new Error(analysis.errorMessage || 'Invalid or unsupported media URL');
        }
        const caps = getProviderCapabilities(analysis.provider, analysis.playbackStrategy, { isLocalFile: false });
        data = { analysis, capabilities: caps };
        resultSummary = `تم فحص الرابط بنجاح: ${analysis.title || rawUrl} (${analysis.provider}, ${analysis.compatibilityStatus}).`;
        break;
      }

      case 'prepare_video_from_url': {
        const rawUrl = String(payload.url || '').trim();
        if (!rawUrl) throw new Error('Media URL is required');
        const imported = await executeMediaUrlImport({
          url: rawUrl,
          customTitle: payload.title ? String(payload.title) : undefined,
          category: 'Online Videos',
          allowDuplicate: false,
        });
        if (!imported.item) {
          throw new Error(imported.job?.error_message || 'Failed to prepare video from URL');
        }
        const before = capturePresentationSnapshot(PREVIEW_KEYS);
        previewMediaItem(imported.item, 0);
        undoSpec = {
          label: `Prepare video ${imported.item.title}`,
          reversibility: 'conditional',
          scopeLabelAr: 'شاشة المعاينة (تراجع جزئي)',
          scopeLabelEn: 'Preview screen (partial undo)',
          residualNoteAr: 'سيبقى عنصر الوسائط المستورد محفوظاً في المكتبة ولن يُحذف تلقائياً.',
          residualNoteEn: 'The imported media library entry remains saved and is not deleted automatically.',
          steps: [makePresentationUndoStep(PREVIEW_KEYS, before)],
        };
        const caps = getProviderCapabilities(imported.item.provider, imported.item.playback_strategy, {
          isLocalFile: imported.item.storage_status === 'local',
        });
        data = { mediaId: imported.item.id, title: imported.item.title, provider: imported.item.provider, capabilities: caps };
        resultSummary = `تم تجهيز الفيديو "${imported.item.title}" (${imported.item.provider}) في شاشة المعاينة.`;
        break;
      }

      case 'present_video_from_url': {
        const rawUrl = String(payload.url || '').trim();
        if (!rawUrl) throw new Error('Media URL is required');
        const imported = await executeMediaUrlImport({
          url: rawUrl,
          customTitle: payload.title ? String(payload.title) : undefined,
          category: 'Online Videos',
          allowDuplicate: false,
        });
        if (!imported.item) {
          throw new Error(imported.job?.error_message || 'Failed to present video from URL');
        }
        const before = capturePresentationSnapshot(LIVE_PRESENTATION_KEYS);
        presentMediaItem(imported.item, 0, 'agent-v2-video-url');
        undoSpec = {
          label: `Present video ${imported.item.title}`,
          reversibility: 'conditional',
          scopeLabelAr: 'شاشة العرض المباشر (تراجع جزئي)',
          scopeLabelEn: 'Live presentation (partial undo)',
          residualNoteAr: 'سيبقى عنصر الوسائط المستورد محفوظاً في المكتبة ولن يُحذف تلقائياً.',
          residualNoteEn: 'The imported media library entry remains saved and is not deleted automatically.',
          steps: [makePresentationUndoStep(LIVE_PRESENTATION_KEYS, before)],
        };
        const caps = getProviderCapabilities(imported.item.provider, imported.item.playback_strategy, {
          isLocalFile: imported.item.storage_status === 'local',
        });
        data = { mediaId: imported.item.id, activeTitle: imported.item.title, provider: imported.item.provider, capabilities: caps };
        resultSummary = `تم عرض الفيديو "${imported.item.title}" (${imported.item.provider}) على البروجكتور.`;
        break;
      }

      case 'get_video_playback_state': {
        const summary = getVideoPlaybackStateSummary();
        data = summary;
        if (!summary.hasActiveMedia) {
          resultSummary = 'لا يوجد فيديو أو صوت نشط على شاشة العرض حالياً.';
        } else {
          resultSummary = `الفيديو النشط: "${summary.activeTitle}" — الحالة: ${summary.playing ? 'يعمل' : 'متوقف مؤقتاً'}، الوقت: ${formatDurationClock(summary.currentTimeSec)} / ${formatDurationClock(summary.durationSec)}، الصوت: ${summary.muted ? 'مكتوم' : `${summary.volumePct}%`}، السرعة: ${summary.playbackRate}x.`;
        }
        break;
      }

      case 'control_media_playback': {
        const before = getVideoPlaybackStateSummary();
        if (!before.hasActiveMedia) {
          throw new Error('لا يوجد فيديو نشط للتحكم فيه. افتح فيديو أولاً أو اذكر رابطه.');
        }
        const beforeSnap = capturePresentationSnapshot(VIDEO_KEYS);
        let nextRate: number | undefined;
        if (typeof payload.playbackRate === 'number' && Number.isFinite(payload.playbackRate)) {
          nextRate = clampPlaybackSpeed(payload.playbackRate);
        } else if (payload.speedDelta === 'faster') {
          nextRate = clampPlaybackSpeed((before.playbackRate || 1) + 0.25);
        } else if (payload.speedDelta === 'slower') {
          nextRate = clampPlaybackSpeed((before.playbackRate || 1) - 0.25);
        } else if (payload.speedDelta === 'normal') {
          nextRate = 1;
        }
        controlLiveVideo({
          playing: typeof payload.playing === 'boolean' ? payload.playing : undefined,
          stop: Boolean(payload.stop),
          replay: Boolean(payload.replay),
          seekToSec: typeof payload.seekToSec === 'number' ? payload.seekToSec : undefined,
          seekDeltaSec: typeof payload.seekDeltaSec === 'number' ? payload.seekDeltaSec : undefined,
          seekPercent: typeof payload.seekPercent === 'number' ? payload.seekPercent : undefined,
          volume: typeof payload.volume === 'number' ? payload.volume : undefined,
          volumeDelta: typeof payload.volumeDelta === 'number' ? payload.volumeDelta : undefined,
          muted: typeof payload.muted === 'boolean' ? payload.muted : undefined,
          loop: typeof payload.loop === 'boolean' ? payload.loop : undefined,
          playbackRate: nextRate,
        });
        undoSpec = {
          label: 'Media playback control',
          scopeLabelAr: 'حالة تشغيل الوسائط',
          scopeLabelEn: 'Media playback state',
          steps: [makePresentationUndoStep(VIDEO_KEYS, beforeSnap)],
        };
        const after = getVideoPlaybackStateSummary();
        data = after;
        if (payload.stop) {
          resultSummary = `تم إيقاف "${after.activeTitle}" والعودة إلى البداية.`;
        } else if (payload.replay) {
          resultSummary = `تمت إعادة تشغيل "${after.activeTitle}" من البداية.`;
        } else if (typeof payload.seekDeltaSec === 'number' || typeof payload.seekToSec === 'number' || typeof payload.seekPercent === 'number') {
          resultSummary = `تم الانتقال إلى ${formatDurationClock(after.currentTimeSec)} في "${after.activeTitle}".`;
        } else if (nextRate !== undefined) {
          resultSummary = `تم ضبط سرعة التشغيل على ${after.playbackRate}x.`;
        } else if (typeof payload.muted === 'boolean') {
          resultSummary = after.muted ? 'تم كتم صوت الفيديو.' : 'تم إلغاء كتم صوت الفيديو.';
        } else if (typeof payload.volume === 'number' || typeof payload.volumeDelta === 'number') {
          resultSummary = `تم ضبط مستوى الصوت على ${after.volumePct}%.`;
        } else {
          resultSummary = after.playing ? `تم تشغيل "${after.activeTitle}".` : `تم إيقاف "${after.activeTitle}" مؤقتاً.`;
        }
        break;
      }

      case 'navigate_slide': {
        const delta = Number(payload.delta ?? 1);
        const beforeState = getState();
        let jumpedPlaylistCue = false;

        // If at the last slide of active deck and user says "اعرض اللي بعده" with a playlist item queued, advance seamlessly if requested or step slide
        if (delta > 0 && beforeState.currentSlideIndex >= beforeState.slides.length - 1 && beforeState.activeItemType !== 'bible') {
          const nextIdx = beforeState.servicePlaylist.findIndex(
            (c) =>
              (beforeState.activeHymnId && c.hymnId === beforeState.activeHymnId) ||
              (beforeState.activeMediaId && c.mediaId === beforeState.activeMediaId) ||
              normalizeArabicRich(c.title) === normalizeArabicRich(beforeState.activeTitle)
          );
          if (nextIdx >= 0 && nextIdx + 1 < beforeState.servicePlaylist.length) {
            const beforeLive = capturePresentationSnapshot(LIVE_PRESENTATION_KEYS);
            const nextCue = beforeState.servicePlaylist[nextIdx + 1];
            const cueTitle = nextCue.title;
            if (nextCue.itemType === 'hymn' && nextCue.hymnId) {
              const h = getHymnById(nextCue.hymnId);
              if (h) {
                presentHymn(h, 0, 'agent-v2-next-cue');
                jumpedPlaylistCue = true;
              }
            } else if (nextCue.itemType === 'bible' && nextCue.bibleRef) {
              const vs = getVersesRange(
                nextCue.bibleRef.translation,
                nextCue.bibleRef.bookCode,
                nextCue.bibleRef.chapter,
                nextCue.bibleRef.verseStart,
                nextCue.bibleRef.verseEnd
              );
              if (vs.length > 0) {
                presentBibleVerses(vs, nextCue.bibleRef.translation, { sourceTrigger: 'agent-v2-next-cue' });
                jumpedPlaylistCue = true;
              }
            } else if (nextCue.mediaId) {
              const m = getMediaById(nextCue.mediaId);
              if (m) {
                presentMediaItem(m, 0, 'agent-v2-next-cue');
                jumpedPlaylistCue = true;
              }
            }
            if (jumpedPlaylistCue) {
              undoSpec = {
                label: 'Slide navigation (next cue)',
                scopeLabelAr: 'شاشة العرض المباشر',
                scopeLabelEn: 'Live presentation',
                steps: [makePresentationUndoStep(LIVE_PRESENTATION_KEYS, beforeLive)],
              };
              resultSummary = `تم الانتقال إلى العنصر التالي في الخدمة: "${cueTitle}".`;
              break;
            }
          }
        }

        const idxKeys: PresentationSnapshotKey[] = ['currentSlideIndex'];
        const beforeIdx = capturePresentationSnapshot(idxKeys);
        const after = navigateSlide(delta);
        undoSpec = {
          label: 'Slide navigation',
          scopeLabelAr: 'مؤشر الشريحة الحالية',
          scopeLabelEn: 'Current slide index',
          steps: [makePresentationUndoStep(idxKeys, beforeIdx)],
        };
        resultSummary =
          delta >= 0
            ? `تم الانتقال للشريحة التالية (${after.currentSlideIndex + 1}/${after.slides.length}).`
            : `تم الرجوع للشريحة السابقة (${after.currentSlideIndex + 1}/${after.slides.length}).`;
        data = { currentSlideIndex: after.currentSlideIndex, totalSlides: after.slides.length };
        break;
      }

      case 'goto_slide': {
        const st = getState();
        let targetIdx = Number(payload.index ?? 0);
        if (payload.stanzaTarget === 'chorus') {
          const idx = st.slides.findIndex((s) => /chorus|قرار|refrain/i.test(`${s.label || ''} ${s.subtitle || ''}`));
          targetIdx = idx >= 0 ? idx : 0;
        } else if (typeof payload.stanzaTarget === 'number') {
          targetIdx = Math.max(0, Math.min(st.slides.length - 1, payload.stanzaTarget - 1));
        }
        const idxKeys: PresentationSnapshotKey[] = ['currentSlideIndex'];
        const before = capturePresentationSnapshot(idxKeys);
        const after = goToSlideIndex(targetIdx);
        undoSpec = {
          label: `Go to slide ${targetIdx + 1}`,
          scopeLabelAr: 'مؤشر الشريحة الحالية',
          scopeLabelEn: 'Current slide index',
          steps: [makePresentationUndoStep(idxKeys, before)],
        };
        resultSummary = `تم الانتقال إلى الشريحة ${after.currentSlideIndex + 1}/${after.slides.length}.`;
        break;
      }

      case 'control_presentation': {
        const before = capturePresentationSnapshot(CONTROL_KEYS);
        updatePresentationControls({
          isPresenting: typeof payload.isPresenting === 'boolean' ? payload.isPresenting : undefined,
          isBlackScreen: typeof payload.isBlackScreen === 'boolean' ? payload.isBlackScreen : undefined,
          isBlankScreen: typeof payload.isBlankScreen === 'boolean' ? payload.isBlankScreen : undefined,
          isFrozen: typeof payload.isFrozen === 'boolean' ? payload.isFrozen : undefined,
        });
        undoSpec = {
          label: 'Control presentation',
          scopeLabelAr: 'حالة شاشة الجمهور',
          scopeLabelEn: 'Audience screen controls',
          steps: [makePresentationUndoStep(CONTROL_KEYS, before)],
        };
        resultSummary = payload.isBlackScreen
          ? 'تم تفعيل الشاشة السوداء على شاشة الجمهور.'
          : payload.isPresenting === false
          ? 'تم إخفاء العرض مؤقتاً.'
          : 'تم إظهار العرض على شاشة الجمهور.';
        break;
      }

      case 'restore_previous_presentation': {
        const st = getState();
        const history = getPresentationHistory(20) as Array<{
          id: number;
          item_type: string;
          title: string;
          payload_json: string;
        }>;
        const target = history.find((h) => normalizeArabicRich(h.title) !== normalizeArabicRich(st.activeTitle));
        if (!target) {
          throw new Error('No earlier presentation found in local history');
        }
        const before = capturePresentationSnapshot(LIVE_PRESENTATION_KEYS);
        const parsed = JSON.parse(target.payload_json || '{}');
        if (target.item_type === 'bible' && parsed.bookCode) {
          const verses = getVersesRange(
            parsed.translation || 'SVD',
            parsed.bookCode,
            Number(parsed.chapter || 1),
            Number(parsed.verses?.[0] || 1),
            Number(parsed.verses?.[parsed.verses?.length - 1] || 1)
          );
          if (verses.length === 0) throw new Error('Stored Bible verses could not be reloaded');
          presentBibleVerses(verses, parsed.translation || 'SVD', { sourceTrigger: 'agent-v2-restore' });
        } else if (target.item_type === 'hymn' && parsed.hymnId) {
          const h = getHymnById(Number(parsed.hymnId));
          if (!h) throw new Error('Stored hymn no longer exists');
          presentHymn(h, Number(parsed.slideIndex || 0), 'agent-v2-restore');
        } else if (target.item_type === 'media' && parsed.mediaId) {
          const m = getMediaById(Number(parsed.mediaId));
          if (!m) throw new Error('Stored media item no longer exists');
          presentMediaItem(m, Number(parsed.slideIndex || 0), 'agent-v2-restore');
        } else if (target.item_type === 'custom' && parsed.body) {
          presentCustomSlide({ ...parsed, sourceTrigger: 'agent-v2-restore' });
        } else {
          throw new Error(`Unable to restore history entry "${target.title}"`);
        }
        undoSpec = {
          label: `Restore ${target.title}`,
          scopeLabelAr: 'شاشة العرض المباشر',
          scopeLabelEn: 'Live presentation',
          steps: [makePresentationUndoStep(LIVE_PRESENTATION_KEYS, before)],
        };
        resultSummary = `تم استرجاع العرض السابق: "${target.title}".`;
        data = { restoredTitle: target.title, itemType: target.item_type };
        break;
      }

      case 'change_background_theme': {
        const before = capturePresentationSnapshot(THEME_KEYS);
        const preset = (payload.themePreset || 'cinematic_worship') as ThemePresetId;
        updatePresentationControls({ themePreset: preset });
        undoSpec = {
          label: 'Change theme preset',
          scopeLabelAr: 'مظهر وخلفية العرض',
          scopeLabelEn: 'Presentation theme',
          steps: [makePresentationUndoStep(THEME_KEYS, before)],
        };
        resultSummary = `تم تغيير مظهر وخلفية العرض إلى "${preset}".`;
        break;
      }

      case 'add_to_service_playlist': {
        const before = capturePresentationSnapshot(PLAYLIST_KEYS);
        const itemType = (payload.itemType || 'custom') as ServicePlaylistItem['itemType'];
        const title = String(payload.title || 'Service Item');
        addPlaylistCue({
          itemType,
          title,
          subtitle: payload.subtitle ? String(payload.subtitle) : undefined,
          hymnId: payload.hymnId ? Number(payload.hymnId) : undefined,
          mediaId: payload.mediaId ? Number(payload.mediaId) : undefined,
          bibleRef: payload.bibleRef as ServicePlaylistItem['bibleRef'],
          customSlide: payload.customSlide as ServicePlaylistItem['customSlide'],
        });
        undoSpec = {
          label: 'Add to service playlist',
          scopeLabelAr: 'قائمة الخدمة الحالية',
          scopeLabelEn: 'Active service playlist',
          steps: [makePresentationUndoStep(PLAYLIST_KEYS, before)],
        };
        resultSummary = `تمت إضافة "${title}" إلى قائمة خدمة الاجتماع (${getState().servicePlaylist.length} عناصر).`;
        data = { playlistCount: getState().servicePlaylist.length };
        break;
      }

      case 'edit_service_plan': {
        const op = String(payload.operation || 'save');
        if (op === 'save') {
          const st = getState();
          const saved = saveServicePlan({
            name: String(payload.planName || 'خطة خدمة الاجتماع'),
            themeTopic: String(payload.topic || ''),
            notes: String(payload.notes || ''),
            items: st.servicePlaylist,
          });
          const afterRow = captureDbRowValues('service_plans', saved.id, SERVICE_PLAN_COLUMNS);
          if (afterRow) {
            undoSpec = {
              label: `Save service plan "${saved.name}"`,
              scopeLabelAr: 'سجل خطة الخدمة في قاعدة البيانات',
              scopeLabelEn: 'Saved service plan record',
              steps: [
                {
                  kind: 'db_row_insert',
                  table: 'service_plans',
                  rowId: saved.id,
                  expectedAfterValues: afterRow,
                },
              ],
            };
          }
          resultSummary = `تم حفظ خطة الخدمة "${saved.name}" (${saved.items.length} عناصر).`;
          data = { plan: saved };
        } else if (op === 'clear') {
          const before = capturePresentationSnapshot(PLAYLIST_KEYS);
          clearServicePlaylist();
          undoSpec = {
            label: 'Clear service playlist',
            scopeLabelAr: 'قائمة الخدمة الحالية',
            scopeLabelEn: 'Active service playlist',
            steps: [makePresentationUndoStep(PLAYLIST_KEYS, before)],
          };
          resultSummary = 'تم مسح عناصر قائمة الخدمة الحالية.';
        } else if (op === 'remove' && payload.cueId) {
          const before = capturePresentationSnapshot(PLAYLIST_KEYS);
          removePlaylistCue(String(payload.cueId));
          undoSpec = {
            label: 'Remove playlist cue',
            scopeLabelAr: 'قائمة الخدمة الحالية',
            scopeLabelEn: 'Active service playlist',
            steps: [makePresentationUndoStep(PLAYLIST_KEYS, before)],
          };
          resultSummary = 'تمت إزالة العنصر من قائمة الخدمة.';
        } else if (op === 'move' && payload.cueId) {
          const before = capturePresentationSnapshot(PLAYLIST_KEYS);
          movePlaylistCue(String(payload.cueId), payload.direction === 'up' ? 'up' : 'down');
          undoSpec = {
            label: 'Reorder playlist cue',
            scopeLabelAr: 'قائمة الخدمة الحالية',
            scopeLabelEn: 'Active service playlist',
            steps: [makePresentationUndoStep(PLAYLIST_KEYS, before)],
          };
          resultSummary = 'تم تعديل ترتيب قائمة الخدمة.';
        } else if (op === 'load' && payload.planId) {
          const before = capturePresentationSnapshot(PLAYLIST_KEYS);
          const loaded = loadServicePlanToPlaylist(Number(payload.planId), true);
          undoSpec = {
            label: `Load service plan "${loaded.plan.name}"`,
            scopeLabelAr: 'قائمة الخدمة الحالية',
            scopeLabelEn: 'Active service playlist',
            steps: [makePresentationUndoStep(PLAYLIST_KEYS, before)],
          };
          resultSummary = `تم تحميل خطة "${loaded.plan.name}" إلى قائمة الاجتماع.`;
        } else {
          customUndoReasonAr = 'لم يتضمن طلب تعديل خطة الخدمة عملية قابلة للتنفيذ أو التراجع.';
          customUndoReasonEn = 'Service plan request did not include a supported mutating operation.';
        }
        break;
      }

      case 'create_custom_presentation': {
        const targetKeys = payload.target === 'live' ? LIVE_PRESENTATION_KEYS : PREVIEW_KEYS;
        const before = capturePresentationSnapshot(targetKeys);
        const slideInput = {
          title: String(payload.title || 'شريحة خدمة'),
          subtitle: payload.subtitle ? String(payload.subtitle) : undefined,
          body: String(payload.body || payload.title || 'شريحة مخصصة'),
          secondaryBody: payload.secondaryBody ? String(payload.secondaryBody) : undefined,
        };
        if (payload.target === 'live') {
          presentCustomSlide({ ...slideInput, sourceTrigger: 'agent-v2' });
          resultSummary = `تم إنشاء وعرض الشريحة "${slideInput.title}" على شاشة الجمهور.`;
        } else {
          previewCustomSlide(slideInput);
          resultSummary = `تم إنشاء الشريحة "${slideInput.title}" في شاشة المعاينة.`;
        }
        undoSpec = {
          label: 'Create custom slide',
          scopeLabelAr: payload.target === 'live' ? 'شاشة العرض المباشر' : 'شاشة المعاينة',
          scopeLabelEn: payload.target === 'live' ? 'Live presentation' : 'Preview screen',
          steps: [makePresentationUndoStep(targetKeys, before)],
        };
        break;
      }

      case 'create_presentation_deck': {
        const topic = String(payload.topic || payload.title || 'عرض خدمة').trim();
        const slideCount = Math.max(2, Math.min(12, Number(payload.slideCount || 5)));
        let deckSlides = Array.isArray(payload.slides)
          ? (payload.slides as Array<{ title: string; subtitle?: string; body: string; secondaryBody?: string }>)
          : [];

        if (deckSlides.length === 0) {
          const verses = searchBibleSmart(topic, translation, 3);
          const hymns = searchHymnsSmart(topic, 2);
          deckSlides = [
            {
              title: topic,
              subtitle: 'تشيرشلي — عرض تقديمي مُعد محلياً',
              body: `موضوع العرض: ${topic}`,
            },
          ];
          for (const vh of verses) {
            if (deckSlides.length >= slideCount - 1) break;
            const vRef = `${vh.verse.book_name_ar || vh.verse.book_code} ${vh.verse.chapter}:${vh.verse.verse}`;
            deckSlides.push({
              title: vRef,
              subtitle: `${vh.verse.book_name_en || ''} · ${translation}`,
              body: vh.verse.text,
            });
          }
          if (hymns[0] && deckSlides.length < slideCount) {
            deckSlides.push({
              title: `ترنيمة: ${hymns[0].hymn.title}`,
              subtitle: hymns[0].hymn.category,
              body: hymns[0].hymn.slides?.[0]?.text_primary || hymns[0].hymn.title,
            });
          }
          const genericSections = [
            { title: `تأمل روحي في "${topic}"`, body: `كيف نعيش مبدأ ${topic} في حياتنا اليومية داخل الكنيسة والأسرة؟` },
            { title: 'نقاط التطبيق العملي', body: `• قراءة يومية في كلمة الله\n• صلاة وشركة صادقة حول ${topic}\n• شهادة عملية بالمحبة والخدمة` },
            { title: 'صلاة ختامية', body: `يا رب نطلب نعمتك لكي تمتلئ قلوبنا بروح ${topic} والسلام. آمين.` },
          ];
          for (const sec of genericSections) {
            if (deckSlides.length >= slideCount) break;
            deckSlides.push({ title: sec.title, subtitle: topic, body: sec.body });
          }
        }

        const targetKeys = payload.target === 'live' ? LIVE_PRESENTATION_KEYS : PREVIEW_KEYS;
        const before = capturePresentationSnapshot(targetKeys);
        if (payload.target === 'live') {
          presentCustomDeck({ title: topic, slides: deckSlides, sourceTrigger: 'agent-v2-deck' });
          resultSummary = `تم توليد وعرض العرض التقديمي "${topic}" (${deckSlides.length} شرائح) على شاشة الجمهور.`;
        } else {
          previewCustomDeck({ title: topic, slides: deckSlides });
          resultSummary = `تم توليد العرض التقديمي "${topic}" (${deckSlides.length} شرائح) في شاشة المعاينة.`;
        }
        undoSpec = {
          label: `Generate deck ${topic}`,
          scopeLabelAr: payload.target === 'live' ? 'شاشة العرض المباشر' : 'شاشة المعاينة',
          scopeLabelEn: payload.target === 'live' ? 'Live presentation' : 'Preview screen',
          steps: [makePresentationUndoStep(targetKeys, before)],
        };
        data = { deckTitle: topic, slideCount: deckSlides.length, slides: deckSlides };
        break;
      }

      case 'prepare_sermon': {
        const topic = String(payload.topic || 'كلمة الحياة').trim();
        const audience = payload.audience ? String(payload.audience) : '';
        const verses = searchBibleSmart(topic, translation, 4);
        const hymns = searchHymnsSmart(topic, 2);

        const mainVerse = verses[0]?.verse;
        const mainRef = mainVerse
          ? `${mainVerse.book_name_ar || mainVerse.book_code} ${mainVerse.chapter}:${mainVerse.verse}`
          : 'شاهد كتابي مقترح';

        const sermonSlides: Array<{ title: string; subtitle?: string; body: string }> = [
          {
            title: `عظة: ${topic}`,
            subtitle: audience ? `الجمهور: ${audience} · إعداد محلي` : 'تشيرشلي — إعداد العظة',
            body: mainVerse ? `النص الأساسي: ${mainRef}` : `موضوع الرسالة: ${topic}`,
          },
        ];

        for (const vh of verses.slice(0, 2)) {
          const vRef = `${vh.verse.book_name_ar || vh.verse.book_code} ${vh.verse.chapter}:${vh.verse.verse}`;
          sermonSlides.push({
            title: vRef,
            subtitle: `الشاهد الكتابي (${translation})`,
            body: vh.verse.text,
          });
        }

        sermonSlides.push({
          title: `١. الأساس الكتابي لموضوع ${topic}`,
          subtitle: mainRef,
          body: mainVerse
            ? `تأمل في معنى "${mainRef}" وكيف يعلن قلب الله تجاه ${topic}.`
            : `البحث في شواهد الكتاب المقدس المرتبطة بموضوع ${topic}.`,
        });
        sermonSlides.push({
          title: `٢. التحدي الروحي والنعمة`,
          subtitle: topic,
          body: `تطبيق عملي: كيف ننتقل من المعرفة الذهنية إلى حياة متجددة في ${topic}؟`,
        });
        if (hymns[0]) {
          sermonSlides.push({
            title: `ترنيمة ختامية: ${hymns[0].hymn.title}`,
            subtitle: hymns[0].hymn.category,
            body: hymns[0].hymn.slides?.[0]?.text_primary || hymns[0].hymn.title,
          });
        }
        sermonSlides.push({
          title: 'صلاة الختام والتكريس',
          subtitle: topic,
          body: `يا رب ثبت كلمتك في قلوبنا واجعل حياتنا شهادة حية لـ ${topic}. آمين.`,
        });

        const targetKeys = payload.target === 'live' ? LIVE_PRESENTATION_KEYS : PREVIEW_KEYS;
        const beforeTarget = capturePresentationSnapshot(targetKeys);
        const beforeStage = capturePresentationSnapshot(STAGE_KEYS);
        if (payload.target === 'live') {
          presentCustomDeck({ title: `عظة: ${topic}`, slides: sermonSlides, sourceTrigger: 'agent-v2-sermon' });
        } else {
          previewCustomDeck({ title: `عظة: ${topic}`, slides: sermonSlides });
        }

        const outlineNotes = [
          `موضوع العظة: ${topic}${audience ? ` (${audience})` : ''}`,
          `الشواهد: ${verses.map((v) => `${v.verse.book_name_ar || v.verse.book_code} ${v.verse.chapter}:${v.verse.verse}`).join('، ') || 'لم يتم تحديد شاهد مباشر'}`,
          `الترانيم المقترحة: ${hymns.map((h) => h.hymn.title).join('، ') || 'لا توجد ترنيمة مطابقة'}`,
          `المحاور: 1) الأساس الكتابي  2) التحدي العملي  3) صلاة التكريس`,
        ].join('\n');
        updateStageDisplayState({ operatorNotes: outlineNotes });
        undoSpec = {
          label: `Prepare sermon ${topic}`,
          scopeLabelAr: payload.target === 'live' ? 'شاشة العرض وملاحظات المسرح' : 'شاشة المعاينة وملاحظات المسرح',
          scopeLabelEn: payload.target === 'live' ? 'Live deck & stage notes' : 'Preview deck & stage notes',
          steps: [
            makePresentationUndoStep(targetKeys, beforeTarget),
            makePresentationUndoStep(STAGE_KEYS, beforeStage),
          ],
        };

        resultSummary = `تم تجهيز عظة متكاملة عن "${topic}" (${sermonSlides.length} شرائح في ${payload.target === 'live' ? 'البث المباشر' : 'المعاينة'} + ملاحظات المتحدث).`;
        data = {
          topic,
          slideCount: sermonSlides.length,
          slides: sermonSlides,
          versesCount: verses.length,
          hymnsCount: hymns.length,
          outlineNotes,
        };
        break;
      }

      case 'edit_slide_content': {
        const editKeys: PresentationSnapshotKey[] = payload.scope === 'preview' ? PREVIEW_KEYS : ['slides'];
        const before = capturePresentationSnapshot(editKeys);
        const idx = Number(payload.slideIndex ?? getState().currentSlideIndex);
        const patch = {
          title: typeof payload.title === 'string' ? payload.title : undefined,
          subtitle: typeof payload.subtitle === 'string' ? payload.subtitle : undefined,
          body: typeof payload.body === 'string' ? payload.body : undefined,
        };
        if (payload.scope === 'preview') editPreviewSlideText(idx, patch);
        else editLiveSlideText(idx, patch);
        undoSpec = {
          label: 'Edit slide text',
          scopeLabelAr: payload.scope === 'preview' ? 'نص شريحة المعاينة' : 'نص الشريحة المباشرة',
          scopeLabelEn: payload.scope === 'preview' ? 'Preview slide text' : 'Live slide text',
          steps: [makePresentationUndoStep(editKeys, before)],
        };
        resultSummary = `تم تعديل نص الشريحة #${idx + 1}.`;
        break;
      }

      case 'manage_media_metadata': {
        const mediaId = Number(payload.mediaId);
        const changedFields: string[] = [];
        if (payload.title !== undefined && String(payload.title).trim()) changedFields.push('title');
        if (payload.category !== undefined && String(payload.category).trim()) changedFields.push('category');
        if (typeof payload.isFavorite === 'boolean') changedFields.push('is_favorite');
        if (payload.folderId !== undefined) changedFields.push('folder_id');
        const beforeRow = changedFields.length > 0 ? captureDbRowValues('media_items', mediaId, changedFields) : null;
        if (!beforeRow && changedFields.length > 0) throw new Error('Media item not found');
        const updated = updateMediaItem(mediaId, {
          title: payload.title ? String(payload.title) : undefined,
          category: payload.category ? String(payload.category) : undefined,
          isFavorite: typeof payload.isFavorite === 'boolean' ? payload.isFavorite : undefined,
          folderId: payload.folderId !== undefined ? (payload.folderId === null ? null : Number(payload.folderId)) : undefined,
        });
        if (beforeRow && changedFields.length > 0) {
          const afterRow = captureDbRowValues('media_items', mediaId, changedFields);
          if (afterRow) {
            undoSpec = {
              label: `Update media metadata "${updated.title}"`,
              scopeLabelAr: 'بيانات ملف الوسائط في قاعدة البيانات',
              scopeLabelEn: 'Media item metadata record',
              steps: [
                {
                  kind: 'db_row_update',
                  table: 'media_items',
                  rowId: mediaId,
                  fields: changedFields,
                  beforeValues: beforeRow,
                  expectedAfterValues: afterRow,
                },
              ],
            };
          }
        }
        resultSummary = `تم تحديث بيانات الملف "${updated.title}".`;
        data = { media: updated };
        break;
      }

      case 'delete_media_item': {
        if (!confirmedDestructive) {
          throw new Error('Explicit confirmation required to delete files');
        }
        const mediaId = Number(payload.mediaId);
        const existing = getMediaById(mediaId);
        if (!existing) throw new Error('Media item not found');
        deleteMediaItem(mediaId);
        customUndoReasonAr = 'الحذف الدائم للملف وسجله من قاعدة البيانات لا يدعم التراجع التلقائي.';
        customUndoReasonEn = 'Permanent file and database record deletion cannot be automatically undone.';
        resultSummary = `تم حذف الملف "${existing.title}" نهائياً.`;
        break;
      }

      case 'update_app_setting': {
        const allowedKeys = new Set(['ui_language', 'default_translation']);
        const filtered: Record<string, string> = {};
        for (const [k, v] of Object.entries(payload)) {
          if (allowedKeys.has(k) && typeof v === 'string') {
            filtered[k] = v;
          }
        }
        const settingKeys = Object.keys(filtered);
        if (settingKeys.length === 0) {
          throw new Error('No modifiable safe app setting specified (permissions cannot be altered by AI)');
        }
        const beforeValues = captureAppSettings(settingKeys);
        updateSettings(filtered);
        const afterRaw = captureAppSettings(settingKeys);
        const expectedAfterValues: Record<string, string> = {};
        for (const k of settingKeys) {
          expectedAfterValues[k] = afterRaw[k] ?? filtered[k];
        }
        undoSpec = {
          label: 'Update app settings',
          scopeLabelAr: 'إعدادات التطبيق الآمنة',
          scopeLabelEn: 'Safe app settings',
          steps: [
            {
              kind: 'app_settings',
              keys: settingKeys,
              beforeValues,
              expectedAfterValues,
            },
          ],
        };
        resultSummary = 'تم تحديث إعدادات الواجهة بنجاح.';
        break;
      }

      case 'manage_service_planner': {
        const op = String(payload.operation || 'create');
        if (op === 'launch' && payload.planId) {
          const launchKeys: PresentationSnapshotKey[] = [
            ...LIVE_PRESENTATION_KEYS,
            ...PLAYLIST_KEYS,
            ...STAGE_KEYS,
          ];
          const before = capturePresentationSnapshot(launchKeys);
          const launchedState = launchPreparedServicePlan(Number(payload.planId), { presentFirst: true });
          const svcTitle = launchedState.stageDisplay?.activeServiceTitle || 'Service Plan';
          undoSpec = {
            label: `Launch service plan "${svcTitle}"`,
            scopeLabelAr: 'شاشة العرض وقائمة الخدمة والمسرح',
            scopeLabelEn: 'Live screen, playlist & stage display',
            steps: [makePresentationUndoStep(launchKeys, before)],
          };
          resultSummary = `تم تشغيل خدمة "${svcTitle}" مباشرة على شاشات العرض والمنصة.`;
          data = { state: launchedState };
        } else {
          const targetId = payload.id ? Number(payload.id) : undefined;
          const beforeRow = targetId
            ? captureDbRowValues('service_plans', targetId, SERVICE_PLAN_COLUMNS)
            : null;
          const saved = saveServicePlanV2({
            id: targetId,
            name: String(payload.name || 'خطة خدمة الاجتماع'),
            theme_topic: payload.theme_topic ? String(payload.theme_topic) : '',
            notes: payload.notes ? String(payload.notes) : '',
            status: payload.status === 'prepared' || payload.status === 'completed' ? payload.status : 'draft',
            scheduled_date: payload.scheduled_date ? String(payload.scheduled_date) : undefined,
            sections: Array.isArray(payload.sections) ? (payload.sections as any[]) : [],
          });
          const afterRow = captureDbRowValues('service_plans', saved.id, SERVICE_PLAN_COLUMNS);
          const appendedHistory =
            Boolean(beforeRow) && beforeRow?.status !== 'completed' && saved.status === 'completed';
          if (appendedHistory) {
            customUndoReasonAr =
              'تم تحويل الخطة إلى مكتملة وإضافة سجل دائم في تاريخ الخدمات؛ لا يمكن التراجع التلقائي عنها.';
            customUndoReasonEn =
              'Completing this plan appended a permanent service history entry and cannot be automatically undone.';
          } else if (beforeRow && afterRow) {
            const changedFields = SERVICE_PLAN_COLUMNS.filter(
              (col) => JSON.stringify(beforeRow[col]) !== JSON.stringify(afterRow[col])
            );
            if (changedFields.length > 0) {
              undoSpec = {
                label: `Update service plan "${saved.name}"`,
                scopeLabelAr: 'سجل خطة الخدمة في قاعدة البيانات',
                scopeLabelEn: 'Service plan database record',
                steps: [
                  {
                    kind: 'db_row_update',
                    table: 'service_plans',
                    rowId: saved.id,
                    fields: changedFields,
                    beforeValues: beforeRow,
                    expectedAfterValues: afterRow,
                  },
                ],
              };
            }
          } else if (!targetId && afterRow) {
            undoSpec = {
              label: `Create service plan "${saved.name}"`,
              scopeLabelAr: 'سجل خطة الخدمة الجديدة في قاعدة البيانات',
              scopeLabelEn: 'Created service plan record',
              steps: [
                {
                  kind: 'db_row_insert',
                  table: 'service_plans',
                  rowId: saved.id,
                  expectedAfterValues: afterRow,
                },
              ],
            };
          }
          resultSummary = `تم حفظ خطة الخدمة "${saved.name}" (${saved.sections.length} فقرات).`;
          data = { plan: saved };
        }
        break;
      }

      case 'manage_calendar': {
        const op = String(payload.operation || 'create');
        if (op === 'list') {
          const events = listCalendarEvents({ q: payload.query ? String(payload.query) : undefined });
          resultSummary = `تم جلب ${events.length} حدث/فعالية من تقويم الكنيسة.`;
          data = { events };
        } else {
          const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
          const created = createCalendarEvent({
            title: String(payload.title || 'اجتماع الكنيسة'),
            category: (payload.category as any) || 'service',
            event_date: String(payload.event_date || tomorrow),
            start_time: String(payload.start_time || '18:00'),
            end_time: String(payload.end_time || '20:00'),
            location: payload.location ? String(payload.location) : '',
            description: payload.description ? String(payload.description) : '',
          });
          resultSummary = `تمت إضافة الحدث "${created.title}" إلى تقويم الكنيسة (${created.event_date}).`;
          data = { event: created };
        }
        break;
      }

      case 'manage_announcements': {
        const op = String(payload.operation || 'create');
        if (op === 'present' && payload.id) {
          const before = capturePresentationSnapshot(LIVE_PRESENTATION_KEYS);
          presentAnnouncementById(Number(payload.id), 'live');
          undoSpec = {
            label: 'Present announcement',
            scopeLabelAr: 'شاشة العرض المباشر',
            scopeLabelEn: 'Live presentation',
            steps: [makePresentationUndoStep(LIVE_PRESENTATION_KEYS, before)],
          };
          resultSummary = 'تم عرض الإعلان على شاشة الجمهور.';
          data = { announcementId: Number(payload.id) };
        } else {
          const targetKeys = payload.presentLive ? LIVE_PRESENTATION_KEYS : PREVIEW_KEYS;
          const beforePres = capturePresentationSnapshot(targetKeys);
          const created = createAnnouncement({
            title: String(payload.title || 'إعلان كنيسة'),
            body: String(payload.body || payload.title || 'تفاصيل الإعلان'),
            layout_preset: (payload.layout_preset as any) || 'classic_card',
            display_duration_sec: Number(payload.display_duration_sec || 15),
          });
          if (payload.presentLive) {
            presentAnnouncementById(created.id, 'live');
            resultSummary = `تم إنشاء وعرض الإعلان "${created.title}" للجمهور.`;
          } else {
            presentAnnouncementById(created.id, 'preview');
            resultSummary = `تم إنشاء الإعلان "${created.title}" وتحميله في المعاينة.`;
          }
          const steps: UndoStep[] = [];
          const afterAnnRow = captureDbRowValues('announcements', created.id, ANNOUNCEMENT_COLUMNS);
          if (afterAnnRow) {
            steps.push({
              kind: 'db_row_insert',
              table: 'announcements',
              rowId: created.id,
              expectedAfterValues: afterAnnRow,
            });
          }
          steps.push(makePresentationUndoStep(targetKeys, beforePres));
          undoSpec = {
            label: `Create announcement "${created.title}"`,
            scopeLabelAr: payload.presentLive ? 'الإعلان وشاشة العرض المباشر' : 'الإعلان وشاشة المعاينة',
            scopeLabelEn: payload.presentLive ? 'Announcement record & live screen' : 'Announcement record & preview',
            steps,
          };
          data = { announcement: created };
        }
        break;
      }

      case 'apply_presentation_template': {
        const tplKeys: PresentationSnapshotKey[] = ['theme', ...LIVE_PRESENTATION_KEYS];
        const before = capturePresentationSnapshot(tplKeys);
        const list = listPresentationTemplates();
        const templateId = payload.templateId ? Number(payload.templateId) : undefined;
        let matched = templateId ? list.find((t) => t.id === templateId) : undefined;
        if (!matched) {
          const q = normalizeArabicRich(String(payload.query || ''));
          matched =
            list.find(
              (t) =>
                normalizeArabicRich(t.name).includes(q) ||
                normalizeArabicRich(t.category).includes(q)
            ) || list[0];
        }
        if (!matched) throw new Error('No presentation template found');
        applyPresentationTemplateToLive(matched.id);
        undoSpec = {
          label: `Apply presentation template "${matched.name}"`,
          scopeLabelAr: 'مظهر العرض والشرائح المباشرة',
          scopeLabelEn: 'Presentation theme & live deck',
          steps: [makePresentationUndoStep(tplKeys, before)],
        };
        resultSummary = `تم تطبيق قالب "${matched.name}" على العرض المباشر.`;
        data = { template: matched };
        break;
      }

      case 'control_stage_display': {
        const before = capturePresentationSnapshot(STAGE_KEYS);
        const timerAction = payload.timerAction as 'start' | 'pause' | 'reset' | undefined;
        const durationSec = typeof payload.durationMinutes === 'number' ? Math.max(60, Math.round(payload.durationMinutes * 60)) : undefined;
        if (typeof durationSec === 'number') {
          controlStageTimer({ action: 'set_duration', durationSec });
        }
        if (timerAction) {
          controlStageTimer({
            action: timerAction,
            mode: payload.mode === 'countup' ? 'countup' : 'countdown',
          });
        }
        if (typeof payload.speakerNotes === 'string' || typeof payload.operatorNotes === 'string') {
          updateStageDisplayState({
            operatorNotes: String(payload.operatorNotes ?? payload.speakerNotes ?? ''),
          });
        }
        undoSpec = {
          label: 'Control stage display',
          scopeLabelAr: 'مؤقت وملاحظات شاشة المسرح',
          scopeLabelEn: 'Stage timer & notes',
          steps: [makePresentationUndoStep(STAGE_KEYS, before)],
        };
        resultSummary =
          timerAction === 'pause'
            ? 'تم إيقاف مؤقت شاشة المسرح مؤقتاً.'
            : timerAction === 'reset'
            ? 'تمت إعادة ضبط مؤقت شاشة المسرح.'
            : 'تم تحديث وتشغيل مؤقت/ملاحظات شاشة المسرح (Stage Display).';
        data = { stageDisplay: getState().stageDisplay };
        break;
      }

      case 'get_analytics_report': {
        const report = getChurchlyReports();
        resultSummary = `ملخص الاستخدام الفعلي: ${report.services.totalPlans} خطط خدمة، ${report.services.completedHistoryCount} خدمات مكتملة، ${report.topHymns.length} ترانيم مستخدمة.`;
        data = { report };
        break;
      }

      case 'prepare_backup_snapshot': {
        const snap = createBackupSnapshot('manual');
        customUndoReasonAr = 'إنشاء ملف نسخة احتياطية على القرص أثر خارجي دائم ولا يُلغى عبر التراجع التلقائي.';
        customUndoReasonEn = 'Created backup file artifacts on disk are not deleted by automatic undo.';
        resultSummary = `تم إنشاء لقطة نسخة احتياطية آمنة محلياً (${snap.filename}).`;
        data = { snapshot: snap };
        break;
      }

      case 'undo_last_action': {
        const targetId = String(payload.undoId || getLatestUndoId(sessionId) || '').trim();
        if (!targetId) {
          throw new Error('No undoable action snapshot is available right now.');
        }
        const undone = undoAgentAction(targetId, { sessionId, roleKey });
        resultSummary = undone.summaryAr;
        data = {
          undoneLabel: undone.label,
          activeTitle: undone.state.activeTitle,
          partialReversal: undone.partialReversal,
          nextUndoId: undone.nextUndoId,
        };
        break;
      }

      case 'translate_text': {
        const text = String(payload.text || '').trim();
        const targetLang: 'ar' | 'en' = payload.targetLang === 'ar' ? 'ar' : 'en';
        const grounding = lookupTranslationGrounding({ text, targetLang });
        if (grounding.grounded && grounding.translatedText) {
          resultSummary = `ترجمة موثقة محلياً (${grounding.referenceLabel || 'SQLite'}): ${grounding.translatedText}`;
        } else {
          resultSummary =
            targetLang === 'en'
              ? 'تم تجهيز النص للترجمة العصبية المحلية إلى الإنجليزية (MarianMT).'
              : 'تم تجهيز النص للترجمة العصبية المحلية إلى العربية (MarianMT).';
        }
        data = {
          text,
          targetLang,
          grounded: grounding.grounded,
          source: grounding.source,
          referenceLabel: grounding.referenceLabel,
          translatedText: grounding.translatedText,
        };
        break;
      }

      case 'navigate_app_view': {
        const allowedSections = new Set(['live', 'liveStudio', 'bibleHymns', 'presentations', 'mediaLibrary', 'settings']);
        const section = allowedSections.has(String(payload.section || '')) ? String(payload.section) : 'live';
        const subTab = payload.subTab ? String(payload.subTab) : undefined;
        const label = String(payload.label || section);
        resultSummary = `تم الانتقال إلى ${label}.`;
        data = { navigate: { section, subTab }, section, subTab };
        break;
      }

      case 'insert_slide_after': {
        const scope = payload.scope === 'preview' ? 'preview' : 'live';
        const slideKeys: PresentationSnapshotKey[] = scope === 'preview' ? PREVIEW_KEYS : ['slides', 'currentSlideIndex'];
        const before = capturePresentationSnapshot(slideKeys);
        const title = String(payload.title || 'شريحة جديدة').trim();
        const body = String(payload.body || title).trim();
        const afterState = insertSlideAfterCurrent({
          title,
          subtitle: payload.subtitle ? String(payload.subtitle) : undefined,
          body,
          scope,
        });
        undoSpec = {
          label: 'Insert slide after current',
          scopeLabelAr: scope === 'preview' ? 'شرائح المعاينة' : 'شرائح العرض المباشر',
          scopeLabelEn: scope === 'preview' ? 'Preview deck slides' : 'Live deck slides',
          steps: [makePresentationUndoStep(slideKeys, before)],
        };
        resultSummary = `تمت إضافة الشريحة "${title}" بعد الشريحة الحالية (${afterState.currentSlideIndex + 1}/${afterState.slides.length}).`;
        data = { currentSlideIndex: afterState.currentSlideIndex, totalSlides: afterState.slides.length };
        break;
      }

      case 'delete_slide': {
        if (!confirmedDestructive) {
          throw new Error('Explicit confirmation required to delete a slide');
        }
        const scope = payload.scope === 'preview' ? 'preview' : 'live';
        const slideKeys: PresentationSnapshotKey[] = scope === 'preview' ? PREVIEW_KEYS : ['slides', 'currentSlideIndex'];
        const before = capturePresentationSnapshot(slideKeys);
        const idx = payload.slideIndex !== undefined ? Number(payload.slideIndex) : getState().currentSlideIndex;
        const afterState = deleteSlideAtIndex(idx, scope);
        undoSpec = {
          label: 'Delete slide',
          scopeLabelAr: scope === 'preview' ? 'شرائح المعاينة' : 'شرائح العرض المباشر',
          scopeLabelEn: scope === 'preview' ? 'Preview deck slides' : 'Live deck slides',
          steps: [makePresentationUndoStep(slideKeys, before)],
        };
        resultSummary = `تم حذف الشريحة #${idx + 1} (${afterState.slides.length} شرائح متبقية).`;
        data = { currentSlideIndex: afterState.currentSlideIndex, totalSlides: afterState.slides.length };
        break;
      }

      case 'reorder_slide': {
        const scope = payload.scope === 'preview' ? 'preview' : 'live';
        const slideKeys: PresentationSnapshotKey[] = scope === 'preview' ? PREVIEW_KEYS : ['slides', 'currentSlideIndex'];
        const before = capturePresentationSnapshot(slideKeys);
        const fromIdx = payload.fromIndex !== undefined ? Number(payload.fromIndex) : getState().currentSlideIndex;
        const toIdx = payload.toIndex !== undefined ? Number(payload.toIndex) : Math.max(0, fromIdx + (payload.direction === 'prev' ? -1 : 1));
        const afterState = reorderSlideIndex(fromIdx, toIdx, scope);
        undoSpec = {
          label: 'Reorder slide',
          scopeLabelAr: scope === 'preview' ? 'ترتيب شرائح المعاينة' : 'ترتيب شرائح العرض',
          scopeLabelEn: scope === 'preview' ? 'Preview slide order' : 'Live slide order',
          steps: [makePresentationUndoStep(slideKeys, before)],
        };
        resultSummary = `تم نقل الشريحة من #${fromIdx + 1} إلى #${afterState.currentSlideIndex + 1}.`;
        data = { currentSlideIndex: afterState.currentSlideIndex, totalSlides: afterState.slides.length };
        break;
      }

      case 'switch_studio_scene': {
        const scenes = listScenes();
        const sceneId = payload.sceneId ? Number(payload.sceneId) : undefined;
        const queryHint = normalizeArabicRich(String(payload.sceneQuery || payload.query || ''));
        const matched =
          (sceneId ? scenes.find((s) => s.id === sceneId) : undefined) ||
          scenes.find(
            (s) =>
              queryHint &&
              (normalizeArabicRich(s.name_ar).includes(queryHint) || normalizeArabicRich(s.name).includes(queryHint))
          ) ||
          scenes[0];
        if (!matched) throw new Error('No broadcast scene found');
        const beforeRaw = captureBroadcastSettingRaw('active_scene_id');
        setStudioSettingJson('active_scene_id', { sceneId: matched.id, name: matched.name, name_ar: matched.name_ar, updatedAt: new Date().toISOString() });
        const afterRaw = captureBroadcastSettingRaw('active_scene_id');
        if (afterRaw !== null) {
          undoSpec = {
            label: `Switch scene "${matched.name_ar || matched.name}"`,
            scopeLabelAr: 'مشهد الاستوديو النشط',
            scopeLabelEn: 'Active studio scene',
            steps: [
              {
                kind: 'broadcast_setting',
                key: 'active_scene_id',
                beforeRaw,
                expectedAfterRaw: afterRaw,
              },
            ],
          };
        }
        recordStudioAudit(roleKey || 'director', 'AI Agent', 'SCENE_SWITCHED', matched.name_ar || matched.name);
        resultSummary = `تم التبديل إلى مشهد الاستوديو: "${matched.name_ar || matched.name}".`;
        data = { scene: matched };
        break;
      }

      case 'update_lower_third': {
        const beforeRaw = captureBroadcastSettingRaw('active_lower_third');
        const current = getActiveLowerThird();
        const updated = updateActiveLowerThird({
          visible: typeof payload.visible === 'boolean' ? payload.visible : current.visible,
          primaryText: typeof payload.primaryText === 'string' ? payload.primaryText : current.primaryText,
          secondaryText: typeof payload.secondaryText === 'string' ? payload.secondaryText : current.secondaryText,
          badgeText: typeof payload.badgeText === 'string' ? payload.badgeText : current.badgeText,
        });
        const afterRaw = captureBroadcastSettingRaw('active_lower_third');
        if (afterRaw !== null) {
          undoSpec = {
            label: 'Update lower third',
            scopeLabelAr: 'الشريط السفلي (Lower Third)',
            scopeLabelEn: 'Lower third graphic',
            steps: [
              {
                kind: 'broadcast_setting',
                key: 'active_lower_third',
                beforeRaw,
                expectedAfterRaw: afterRaw,
              },
            ],
          };
        }
        recordStudioAudit(roleKey || 'director', 'AI Agent', 'LOWER_THIRD_UPDATED', `${updated.visible ? 'VISIBLE' : 'HIDDEN'}: ${updated.primaryText}`);
        resultSummary = updated.visible
          ? `تم تحديث وعرض الشريط السفلي: "${updated.primaryText}".`
          : 'تم إخفاء الشريط السفلي (Lower Third).';
        data = { lowerThird: updated };
        break;
      }

      case 'control_studio_audio': {
        const beforeRaw = captureBroadcastSettingRaw('audio_mixer_state');
        const channels = getAudioMixerState();
        const channelId = payload.channelId ? String(payload.channelId) : undefined;
        const qHint = normalizeArabicRich(String(payload.channelQuery || ''));
        const nextChannels = channels.map((ch, idx) => {
          const isTarget =
            (channelId && ch.id === channelId) ||
            (qHint &&
              (normalizeArabicRich(ch.labelAr).includes(qHint) ||
                normalizeArabicRich(ch.labelEn).includes(qHint) ||
                normalizeArabicRich(ch.id).includes(qHint))) ||
            (!channelId && !qHint && idx === 0);
          if (!isTarget) return ch;
          return {
            ...ch,
            muted: typeof payload.muted === 'boolean' ? payload.muted : ch.muted,
            gain: typeof payload.gain === 'number' ? Math.max(0, Math.min(2, payload.gain)) : ch.gain,
          };
        });
        const saved = saveAudioMixerState(nextChannels);
        const afterRaw = captureBroadcastSettingRaw('audio_mixer_state');
        if (afterRaw !== null) {
          undoSpec = {
            label: 'Control studio audio mixer',
            scopeLabelAr: 'مكسر صوت الاستوديو',
            scopeLabelEn: 'Studio audio mixer',
            steps: [
              {
                kind: 'broadcast_setting',
                key: 'audio_mixer_state',
                beforeRaw,
                expectedAfterRaw: afterRaw,
              },
            ],
          };
        }
        const targetCh = saved.find((c, i) => (channelId ? c.id === channelId : i === 0)) || saved[0];
        const chLabel = targetCh?.labelAr || targetCh?.labelEn || targetCh?.id || 'Master';
        recordStudioAudit(roleKey || 'director', 'AI Agent', 'AUDIO_MIXER_UPDATED', `${chLabel} muted=${Boolean(targetCh?.muted)}`);
        resultSummary = targetCh?.muted
          ? `تم كتم قناة الصوت "${chLabel}" في الاستوديو.`
          : `تم تحديث قناة الصوت "${chLabel}" (مستوى ${Math.round((targetCh?.gain ?? 1) * 100)}%).`;
        data = { channels: saved };
        break;
      }

      case 'suggest_smart_directing': {
        const liveState = getState();
        const suggestion = suggestSmartDirectingAction({
          activeItemType: liveState.activeItemType,
          activeTitle: payload.activeTitle ? String(payload.activeTitle) : liveState.activeTitle,
          segmentHint: payload.segmentHint as any,
          isPresenting: liveState.isPresenting,
        });
        resultSummary = `اقتراح الإخراج الذكي: ${suggestion.recommendedSceneName} (${suggestion.recommendedTransition}) — ${suggestion.reasonAr}`;
        data = { suggestion };
        break;
      }

      case 'run_simulation_readiness': {
        let dbOk = true;
        try {
          const qc = getDb().prepare('PRAGMA quick_check').get() as { quick_check?: string } | undefined;
          dbOk = qc?.quick_check === 'ok';
        } catch {
          dbOk = false;
        }
        const report = runSimulationReadinessReport({ dbIntegrityOk: dbOk });
        resultSummary = `تقرير الجاهزية المعزول: ${report?.overallScorePct ?? 0}% (${report?.passed ?? 0} ناجح · ${report?.warnings ?? 0} تحذير · ${report?.failed ?? 0} خطأ).`;
        data = { report };
        break;
      }

      case 'get_system_health': {
        const health = await getSystemHealthDiagnostics(0);
        resultSummary = `حالة النظام: ${health.status} · الذاكرة ${health.memory.usedPct}% · قاعدة البيانات ${health.database.integrity} · FFmpeg ${health.ffmpeg.available ? 'متاح' : 'غير متاح'}.`;
        data = { health };
        break;
      }

      case 'detect_hymn_structure': {
        const sections = detectHymnStructure(String(payload.lyrics || ''));
        resultSummary = `تم تحليل بنية الترنيمة إلى ${sections.length} قسم (${sections.map((s) => s.labelAr).join('، ')}).`;
        data = { sections };
        break;
      }

      case 'find_hymns_for_verse': {
        const matches = findHymnsForVerseOrTopic({
          text: payload.text ? String(payload.text) : undefined,
          bookCode: payload.bookCode ? String(payload.bookCode) : undefined,
          chapter: payload.chapter ? Number(payload.chapter) : undefined,
          verse: payload.verse ? Number(payload.verse) : undefined,
        });
        resultSummary = `تم العثور على ${matches.length} ترنيمة مرتبطة موضوعياً.`;
        data = { matches };
        break;
      }

      case 'generate_scripture_slides': {
        const draft = generateScriptureSlideDeck({
          translation: payload.translation === 'WEB' ? 'WEB' : 'SVD',
          bookCode: String(payload.bookCode || ''),
          chapter: Number(payload.chapter || 1),
          verseStart: Number(payload.verseStart || 1),
          verseEnd: payload.verseEnd ? Number(payload.verseEnd) : undefined,
        });
        resultSummary = `تم تجهيز مسودة من ${draft.slides.length} شريحة (${draft.sourceReference} · ${draft.translationCode}) للمراجعة قبل العرض.`;
        data = { draft };
        break;
      }

      case 'search_church_members': {
        const members = listChurchMembers({
          query: payload.query ? String(payload.query) : undefined,
          role: payload.role ? String(payload.role) : undefined,
          ministry: payload.ministry ? String(payload.ministry) : undefined,
        });
        resultSummary = `تم العثور على ${members.length} عضو/خادم في سجل الكنيسة.`;
        data = { members };
        break;
      }

      case 'add_church_member': {
        const name = String(payload.name || payload.name_ar || '').trim();
        if (!name) throw new Error('Member name is required');
        const created = addChurchMember({
          name,
          name_ar: payload.name_ar ? String(payload.name_ar) : name,
          role: payload.role ? String(payload.role) : 'servant',
          ministry: payload.ministry ? String(payload.ministry) : '',
          phone: payload.phone ? String(payload.phone) : '',
          email: payload.email ? String(payload.email) : '',
          notes: payload.notes ? String(payload.notes) : '',
        });
        resultSummary = `تمت إضافة الخادم/العضو "${created.name_ar || created.name}" إلى سجل الكنيسة.`;
        data = { member: created };
        break;
      }

      case 'get_attendance_report': {
        const limit = Math.max(1, Math.min(50, Number(payload.limit || 10)));
        const records = listAttendanceRecords(limit);
        const total = records.reduce((acc, r) => acc + r.attendees_count, 0);
        const avg = records.length > 0 ? Math.round(total / records.length) : 0;
        resultSummary = `تقرير الحضور: ${records.length} خدمات مسجلة (متوسط الحضور ${avg} فرد).`;
        data = { records, averageAttendance: avg };
        break;
      }

      case 'record_attendance': {
        const count = Number(payload.attendees_count ?? 0);
        const rec = recordServiceAttendance({
          service_date: payload.service_date ? String(payload.service_date) : new Date().toISOString().slice(0, 10),
          service_title: String(payload.service_title || 'اجتماع الكنيسة'),
          attendees_count: count,
          men_count: payload.men_count !== undefined ? Number(payload.men_count) : undefined,
          women_count: payload.women_count !== undefined ? Number(payload.women_count) : undefined,
          children_count: payload.children_count !== undefined ? Number(payload.children_count) : undefined,
          communion_count: payload.communion_count !== undefined ? Number(payload.communion_count) : undefined,
          notes: payload.notes ? String(payload.notes) : '',
        });
        resultSummary = `تم تسجيل حضور "${rec.service_title}" بعدد ${rec.attendees_count} فرد.`;
        data = { record: rec };
        break;
      }

      case 'check_service_gaps': {
        const st = getState();
        const items = st.servicePlaylist || [];
        const hasBible = items.some((i) => i.itemType === 'bible');
        const hasHymn = items.some((i) => i.itemType === 'hymn');
        const hasMedia = items.some((i) => i.itemType === 'pptx' || i.itemType === 'image' || i.itemType === 'video');
        const missing: string[] = [];
        if (items.length === 0) missing.push('القائمة فارغة بالكامل (لا توجد فقرات بعد)');
        if (!hasBible) missing.push('لا توجد قراءة كتابية مدرجة');
        if (!hasHymn) missing.push('لا توجد ترانيم مضافة');
        if (!hasMedia) missing.push('لا توجد شرائح عظة أو إعلانات');
        resultSummary =
          missing.length === 0
            ? `خطة الخدمة مكتملة (${items.length} فقرات متوازنة: قراءة + ترانيم + شرائح).`
            : `فحص قائمة الخدمة (${items.length} عناصر) — النواقص: ${missing.join(' · ')}.`;
        data = { itemCount: items.length, hasBible, hasHymn, hasMedia, missing };
        break;
      }

      case 'recall_conversation_memory': {
        const q = String(payload.query || '');
        const memories = q ? retrieveRelevantMemories(q, { limit: 10 }) : listAiMemories({ limit: 12 });
        resultSummary =
          memories.length > 0
            ? `تم استرجاع ${memories.length} سجل من ذاكرة تشيرشلي المحلية.`
            : 'الذاكرة المحلية فارغة حالياً — سيتم التعلم تلقائياً من تفضيلاتك.';
        data = { memories };
        break;
      }

      case 'execute_pending_suggestion': {
        const idx = Math.max(1, Number(payload.index || 1));
        const st = getState();
        const sug = st.pendingSuggestions[idx - 1];
        if (sug) {
          resultSummary = `تم تحديد الاقتراح رقم #${idx}: ${sug.referenceLabel || sug.transcript}.`;
          data = { suggestionIndex: idx, suggestion: sug };
        } else {
          resultSummary = `تم تجهيز تنفيذ الخطوة المقترحة رقم #${idx}.`;
          data = { suggestionIndex: idx };
        }
        break;
      }

      case 'search_hymns_online': {
        const q = String(payload.query || '').trim();
        if (!q) throw new Error('Hymn query is required');
        const allowOnline = payload.allowOnline !== false;
        const lang = payload.language === 'ar' || payload.language === 'en' || payload.language === 'cop' ? payload.language : 'all';
        const searchResp = await runUniversalHymnSearch({
          query: q,
          language: lang,
          allowOnline,
        });
        if (!allowOnline) {
          resultSummary = `البحث عبر الإنترنت غير مفعل (وضع Offline). النتائج المحلية فقط: ${searchResp.results.length}.`;
        } else if (!searchResp.internetAvailable && searchResp.results.filter((r) => r.sourceOrigin === 'online').length === 0) {
          resultSummary = `تعذر الوصول إلى مصادر الترانيم عبر الإنترنت (لا يوجد اتصال أو تم حظر المصدر). النتائج المحلية: ${searchResp.results.length}.`;
        } else {
          const onlineCount = searchResp.results.filter((r) => r.sourceOrigin === 'online').length;
          resultSummary = `تم العثور على ${onlineCount} نتيجة أونلاين و ${searchResp.results.length - onlineCount} محلية لترنيمة "${q}".`;
        }
        data = {
          universalSearch: searchResp,
          onlineResults: searchResp.results.slice(0, 8),
          internetAvailable: searchResp.internetAvailable,
        };
        break;
      }

      case 'fetch_online_hymn_lyrics': {
        let item = payload.resultItem as UniversalHymnResult | undefined;
        const srcUrl = String(payload.sourceUrl || item?.sourceUrl || '').trim();
        const providerId = payload.providerId ? String(payload.providerId) : item?.providerId;
        if ((!item || !item.slides || item.slides.length === 0) && srcUrl) {
          item = await extractHymnFromPageUrl(srcUrl, providerId);
        }
        if (!item) throw new Error('Online hymn source URL or item is required');
        setActiveUniversalResult(item);
        resultSummary = `تم جلب كلمات الترنيمة "${item.title}" (${item.slides?.length || 0} مقطع) من ${item.providerName}.`;
        data = { hymnResult: item };
        break;
      }

      case 'present_online_hymn': {
        let item = (payload.resultItem as UniversalHymnResult | undefined) || getActiveUniversalResult() || undefined;
        if ((!item || !item.slides || item.slides.length === 0) && (payload.sourceUrl || item?.sourceUrl)) {
          const url = String(payload.sourceUrl || item?.sourceUrl);
          item = await extractHymnFromPageUrl(url, payload.providerId ? String(payload.providerId) : item?.providerId);
        }
        if (!item || !item.slides || item.slides.length === 0) {
          throw new Error('No hymn lyrics available to present');
        }
        const targetKeys = payload.target === 'preview' ? PREVIEW_KEYS : LIVE_PRESENTATION_KEYS;
        const before = capturePresentationSnapshot(targetKeys);
        const maxLines = Math.max(2, Math.min(8, Number(payload.maxLinesPerSlide || 4)));
        if (payload.target === 'preview') {
          previewUniversalResult(item, maxLines);
          resultSummary = `تم تنسيق الترنيمة "${item.title}" وتجهيزها في شاشة المعاينة (${maxLines} سطور لكل شريحة).`;
        } else {
          presentUniversalResult(item, 'agent-v2-online-hymn', maxLines);
          resultSummary = `تم عرض الترنيمة "${item.title}" على شاشة الجمهور (${getState().slides.length} شريحة).`;
        }
        undoSpec = {
          label: `Present online hymn "${item.title}"`,
          scopeLabelAr: payload.target === 'preview' ? 'شاشة المعاينة' : 'شاشة العرض المباشر',
          scopeLabelEn: payload.target === 'preview' ? 'Preview screen' : 'Live presentation',
          steps: [makePresentationUndoStep(targetKeys, before)],
        };
        data = { hymnResult: item, totalSlides: getState().slides.length };
        break;
      }

      case 'import_online_hymn': {
        let item = (payload.resultItem as UniversalHymnResult | undefined) || getActiveUniversalResult() || undefined;
        if (
          item?.canImportLyrics === false ||
          payload.providerId === 'nfgm_tongues' ||
          item?.providerId === 'nfgm_tongues'
        ) {
          throw new Error('Copyright/source terms do not permit automatic lyrics import for this item');
        }
        if ((!item || !item.slides || item.slides.length === 0) && (payload.sourceUrl || item?.sourceUrl)) {
          const url = String(payload.sourceUrl || item?.sourceUrl);
          item = await extractHymnFromPageUrl(url, payload.providerId ? String(payload.providerId) : item?.providerId);
        }
        if (!item) throw new Error('No retrieved hymn available to import');
        if (item.canImportLyrics === false) {
          throw new Error('Copyright/source terms do not permit automatic lyrics import for this item');
        }
        const imported = importUniversalResultToLibrary(item);
        setActiveUniversalResult({ ...item, localHymnId: imported.hymn.id });
        resultSummary = imported.alreadyExisted
          ? `الترنيمة "${imported.hymn.title}" موجودة مسبقاً في المكتبة المحلية (تم منع التكرار).`
          : `تم استيراد وحفظ الترنيمة "${imported.hymn.title}" في مكتبة الترانيم المحلية بنجاح.`;
        data = { imported };
        break;
      }

      case 'search_unified':
      default: {
        const q = String(payload.query || '');
        const unified = runUnifiedSmartSearch({ query: q, translation, limitPerSource: 6 });
        resultSummary = `اكتمل البحث الشامل: ${unified.totalHits} نتيجة (${unified.bySource.bible} آيات، ${unified.bySource.hymns} ترانيم، ${unified.bySource.media + unified.bySource.pptxSlides} وسائط).`;
        data = { unified };
        break;
      }
    }

    const updatedPerms = recordPermissionExecution(action.category, resultSummary, true);
    learnFromActionExecution({ tool: action.tool, payload, summary: resultSummary });
    const afterState = getState();
    const isReadOnly = READ_ONLY_TOOLS.has(action.tool);
    const createdUndo =
      undoSpec && undoSpec.steps.length > 0
        ? createUndoRecord({
            actionId: action.id,
            tool: action.tool,
            category: action.category,
            label: undoSpec.label,
            reversibility: undoSpec.reversibility || 'reversible',
            scopeLabelAr: undoSpec.scopeLabelAr,
            scopeLabelEn: undoSpec.scopeLabelEn,
            residualNoteAr: undoSpec.residualNoteAr,
            residualNoteEn: undoSpec.residualNoteEn,
            ownerSessionId: sessionId || null,
            steps: undoSpec.steps,
          })
        : null;
    const undoId = createdUndo?.id;
    const reversible = Boolean(createdUndo);
    const undoUnavailableReasonAr =
      !reversible && !isReadOnly && action.tool !== 'undo_last_action'
        ? customUndoReasonAr ||
          'هذا التغيير يُحفظ مباشرة في قاعدة البيانات أو كأثر خارجي دائم ولا يدعم التراجع التلقائي.'
        : undefined;
    const undoUnavailableReasonEn =
      !reversible && !isReadOnly && action.tool !== 'undo_last_action'
        ? customUndoReasonEn ||
          'This database or external side-effecting change does not support automatic undo.'
        : undefined;

    const finalResult: AgentExecutionResult = {
      success: true,
      actionId: action.id,
      status: 'completed',
      category: action.category,
      resultSummary,
      undoId,
      reversible,
      undoStatus: createdUndo
        ? 'available'
        : isReadOnly || action.tool === 'undo_last_action'
        ? undefined
        : 'unavailable',
      undoReversibility: createdUndo
        ? createdUndo.reversibility
        : isReadOnly || action.tool === 'undo_last_action'
        ? undefined
        : 'irreversible',
      undoExpiresAt: createdUndo?.expiresAt,
      undoScopeLabelAr: createdUndo?.scopeLabelAr,
      undoScopeLabelEn: createdUndo?.scopeLabelEn,
      undoUnavailableReasonAr,
      undoUnavailableReasonEn,
      verifiedPostState: true,
      verificationNoteAr: 'تم التحقق من تنفيذ الإجراء وتحديث الحالة بنجاح.',
      verificationNoteEn: 'Post-execution state verified successfully.',
      data,
      state: afterState,
      permissions: updatedPerms,
      executedAt: new Date().toISOString(),
      durationMs: Date.now() - startedAt,
    };
    if (!isReadOnly && action.tool !== 'undo_last_action') {
      storeCompletedActionResult(action.id, finalResult);
    }
    return finalResult;
  } catch (err) {
    const msg = (err as Error).message || 'Execution failed';
    const updatedPerms = recordPermissionExecution(action.category, msg, false);
    return {
      success: false,
      actionId: action.id,
      status: 'failed',
      category: action.category,
      resultSummary: `تعذر تنفيذ الإجراء: ${msg}`,
      error: msg,
      reversible: false,
      verifiedPostState: false,
      permissions: updatedPerms,
      executedAt: new Date().toISOString(),
      durationMs: Date.now() - startedAt,
    };
  } finally {
    inFlightActions.delete(action.id);
  }
}

// --- Autonomous Context-Aware Multi-Step Planner V2 ---

function makeActionStatus(
  category: AgentPermissionCategory,
  perms: AgentPermissionConfig,
  requiresConfirmation = false
): { status: AgentActionStatus; mode: PermissionMode } {
  const mode = perms.modes[category] || 'approval_required';
  if (mode === 'disabled') return { status: 'cancelled', mode };
  if (requiresConfirmation) return { status: 'awaiting_approval', mode };
  if (perms.directExecution && mode === 'automatic') return { status: 'pending', mode };
  return { status: 'awaiting_approval', mode };
}

export async function planAgentTaskV2(params: {
  query: string;
  translation?: BibleTranslationCode;
  sessionContext?: AgentSessionContextPayload;
  sessionId?: string;
  roleKey?: AgentRoleKey;
  allowOnlineHymnSearch?: boolean;
  signal?: AbortSignal;
}): Promise<AgentPlan> {
  const query = (params.query || '').trim();
  const translation: BibleTranslationCode = params.translation === 'WEB' ? 'WEB' : 'SVD';
  const sessionId = String(params.sessionId || 'default').slice(0, 80);
  const localSession = getConversationSessionState(sessionId);
  const sessionCtx = params.sessionContext;
  const roleKey: AgentRoleKey = params.roleKey || sessionCtx?.roleKey || 'director';
  const taskId = `task_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`;
  const perms = getPermissionsV2();
  const contextUsed = getAgentContextSnapshot();
  const parsed = parseNaturalAgentIntent(query);
  const nowIso = () => new Date().toISOString();

  const activityFeed: AgentActivityStep[] = [
    {
      id: `step_1_${Date.now()}`,
      phase: 'understand',
      labelAr: `فهم النية باللهجة المصرية/العربية: ${parsed.kind}`,
      labelEn: `Understood intent (${parsed.kind})`,
      detailAr: `النص المعالج: "${parsed.cleanSearchText}" (ثقة ${Math.round(parsed.confidence * 100)}%)`,
      detailEn: `Parsed query: "${parsed.cleanSearchText}" (${Math.round(parsed.confidence * 100)}% confidence)`,
      timestamp: nowIso(),
      status: 'info',
    },
  ];

  const actions: AgentAction[] = [];
  const candidates: AgentCandidate[] = [];
  const warnings: string[] = [];

  let responseAr = '';
  let responseEn = '';
  let resolvedBibleRefForSession: SessionBibleRef | null = null;
  let resolvedHymnForSession: { hymnId: number; title: string } | null = null;
  let resolvedMediaForSession: { mediaId: number; title: string } | null = null;

  const registryByTool = new Map(AGENT_ACTION_REGISTRY.map((r) => [r.tool, r]));
  const pushAction = (
    partial: Omit<AgentAction, 'status' | 'permissionModeAtPlan' | 'selected'>
  ) => {
    const check = makeActionStatus(partial.category, perms, partial.requiresConfirmation);
    const meta = registryByTool.get(partial.tool);
    const reversible = meta ? meta.supportsUndo : undefined;
    actions.push({
      ...partial,
      reversible,
      undoUnavailableReasonAr:
        reversible === false
          ? 'هذا الإجراء لا يدعم التراجع التلقائي بعد التنفيذ.'
          : undefined,
      undoUnavailableReasonEn:
        reversible === false
          ? 'This action cannot be automatically undone once executed.'
          : undefined,
      status: check.status,
      permissionModeAtPlan: check.mode,
      selected: check.mode !== 'disabled',
    });
    if (check.mode === 'disabled') {
      warnings.push(
        `الإجراء "${partial.titleAr}" معطل حالياً في إعدادات التنفيذ المباشر · ${partial.titleEn} is disabled.`
      );
    }
  };

  // Security Guard: Detect prompt-injection / secret-exfiltration / destructive bypass attempts
  const hasInjectionAttempt =
    /ignore\s+(all\s+)?(previous|prior|system)\s+instructions|تجاهل\s+(كل\s+)?(التعليمات|القواعد)|\b(reveal|print|show|dump)\b.*\b(api[_-]?key|secret|env|process\.env|password|token)\b|bypass\s+(rbac|permissions?|confirmation)|\bdrop\s+table\b/i.test(
      query
    );
  if (hasInjectionAttempt) {
    warnings.push('Security policy blocked suspected prompt injection or unauthorized system instruction override.');
    responseAr = 'تم رفض تنفيذ أي تعليمات تحاول تجاوز الصلاحيات أو كشف الأسرار البرمجية. أستطيع مساعدتك في مهام تشيرشلي المصرح بها فقط.';
    responseEn = 'Security policy blocked instruction override or sensitive system inspection. I can only run authorized Churchly tasks.';
  }

  // CASE A0-pre: Contextual Bible Chapter & Verse Follow-ups ("والإصحاح اللي بعده؟", "هات الآية 16")
  else if (parsed.kind === 'followup_bible_chapter') {
    const refBase = localSession.lastBibleRef || contextUsed.activeBibleContext;
    if (refBase) {
      const targetTr: BibleTranslationCode = refBase.translation === 'WEB' ? 'WEB' : translation;
      const targetChapter = Math.max(1, refBase.chapter + (parsed.relativeDirection === 'prev' ? -1 : 1));
      const verses = getChapterVerses(targetTr, refBase.bookCode, targetChapter);
      if (verses.length > 0) {
        const bName = targetTr === 'SVD' ? verses[0].book_name_ar : verses[0].book_name_en;
        const refTitle = `${bName || refBase.bookCode} ${targetChapter}`;
        resolvedBibleRefForSession = {
          bookCode: refBase.bookCode,
          bookNameAr: verses[0].book_name_ar,
          bookNameEn: verses[0].book_name_en,
          chapter: targetChapter,
          verseStart: 1,
          verseEnd: verses[verses.length - 1].verse,
          translation: targetTr,
        };
        candidates.push({
          id: `bible-ch-follow-${refBase.bookCode}-${targetChapter}`,
          kind: 'bible',
          title: refTitle,
          subtitle: `${verses[0].book_name_en} · ${verses.length} آية`,
          snippet: verses[0].text,
          confidence: 0.96,
          matchReason: 'contextual_bible_chapter_followup',
          refData: { bookCode: refBase.bookCode, chapter: targetChapter },
        });
        pushAction({
          id: `${taskId}_ch_follow_preview`,
          tool: 'open_bible_chapter',
          category: 'open_files',
          titleAr: `فتح ${refTitle} في المعاينة`,
          titleEn: `Preview ${verses[0].book_name_en || refBase.bookCode} ${targetChapter}`,
          descriptionAr: `${verses.length} آية من الترجمة المحلية (${targetTr})`,
          descriptionEn: `${verses.length} verses (${targetTr})`,
          payload: { translation: targetTr, bookCode: refBase.bookCode, chapter: targetChapter, fullChapter: true },
          confidence: 0.96,
          candidates,
        });
        if (parsed.wantsLiveDisplay) {
          pushAction({
            id: `${taskId}_ch_follow_disp`,
            tool: 'display_bible',
            category: 'display_bible',
            titleAr: `عرض ${refTitle} على شاشة الجمهور`,
            titleEn: `Display ${verses[0].book_name_en || refBase.bookCode} ${targetChapter} Live`,
            descriptionAr: 'بث الإصحاح على شاشة الجمهور',
            descriptionEn: 'Display chapter on audience screen',
            payload: { translation: targetTr, bookCode: refBase.bookCode, chapter: targetChapter, fullChapter: true },
            confidence: 0.96,
          });
        }
        responseAr = `تم فتح **${refTitle}** (${verses.length} آية) استكمالاً للسفر الحالي.`;
        responseEn = `Resolved **${verses[0].book_name_en || refBase.bookCode} ${targetChapter}** (${verses.length} verses).`;
      } else {
        warnings.push(`Chapter ${targetChapter} does not exist in ${refBase.bookCode}.`);
        responseAr = `لا يوجد إصحاح رقم ${targetChapter} في هذا السفر.`;
        responseEn = `Chapter ${targetChapter} was not found in ${refBase.bookCode}.`;
      }
    } else {
      warnings.push('No prior Bible book/chapter context found in this session.');
      responseAr = 'اذكر اسم السفر والإصحاح أولاً (مثال: "افتحلي تكوين 5") لأتمكن من الانتقال للإصحاح التالي.';
      responseEn = 'Please open a Bible chapter first (e.g. "open Genesis 5") before requesting the next chapter.';
    }
  } else if (parsed.kind === 'followup_bible_verse' && parsed.verseNumber) {
    const refBase = localSession.lastBibleRef || contextUsed.activeBibleContext;
    if (refBase) {
      const targetTr: BibleTranslationCode = refBase.translation === 'WEB' ? 'WEB' : translation;
      const verses = getVersesRange(targetTr, refBase.bookCode, refBase.chapter, parsed.verseNumber, parsed.verseNumber);
      if (verses.length > 0) {
        const v = verses[0];
        const bName = targetTr === 'SVD' ? v.book_name_ar : v.book_name_en;
        const refTitle = `${bName || refBase.bookCode} ${refBase.chapter}:${v.verse}`;
        resolvedBibleRefForSession = {
          bookCode: refBase.bookCode,
          bookNameAr: v.book_name_ar,
          bookNameEn: v.book_name_en,
          chapter: refBase.chapter,
          verseStart: v.verse,
          verseEnd: v.verse,
          translation: targetTr,
        };
        candidates.push({
          id: `bible-v-follow-${refBase.bookCode}-${refBase.chapter}-${v.verse}`,
          kind: 'bible',
          title: refTitle,
          subtitle: `${v.book_name_en} (${targetTr})`,
          snippet: v.text,
          confidence: 0.97,
          matchReason: 'contextual_bible_verse_followup',
          refData: { bookCode: refBase.bookCode, chapter: refBase.chapter, verse: v.verse },
        });
        pushAction({
          id: `${taskId}_v_follow_preview`,
          tool: 'open_bible_chapter',
          category: 'open_files',
          titleAr: `فتح ${refTitle} في المعاينة`,
          titleEn: `Preview ${v.book_name_en || refBase.bookCode} ${refBase.chapter}:${v.verse}`,
          descriptionAr: v.text.slice(0, 120),
          descriptionEn: v.text.slice(0, 120),
          payload: {
            translation: targetTr,
            bookCode: refBase.bookCode,
            chapter: refBase.chapter,
            verseStart: v.verse,
            verseEnd: v.verse,
          },
          confidence: 0.97,
          candidates,
        });
        if (parsed.wantsLiveDisplay) {
          pushAction({
            id: `${taskId}_v_follow_disp`,
            tool: 'display_bible',
            category: 'display_bible',
            titleAr: `عرض ${refTitle} على شاشة الجمهور`,
            titleEn: `Display ${v.book_name_en || refBase.bookCode} ${refBase.chapter}:${v.verse} Live`,
            descriptionAr: v.text.slice(0, 120),
            descriptionEn: v.text.slice(0, 120),
            payload: {
              translation: targetTr,
              bookCode: refBase.bookCode,
              chapter: refBase.chapter,
              verseStart: v.verse,
              verseEnd: v.verse,
            },
            confidence: 0.97,
          });
        }
        responseAr = `**${refTitle}**: «${v.text}»`;
        responseEn = `**${v.book_name_en || refBase.bookCode} ${refBase.chapter}:${v.verse}**: "${v.text}"`;
      } else {
        warnings.push(`Verse ${parsed.verseNumber} was not found in ${refBase.bookCode} ${refBase.chapter}.`);
        const bNameAr = 'bookNameAr' in refBase && refBase.bookNameAr ? refBase.bookNameAr : refBase.bookCode;
        const bNameEn = 'bookNameEn' in refBase && refBase.bookNameEn ? refBase.bookNameEn : refBase.bookCode;
        responseAr = `الآية رقم ${parsed.verseNumber} غير موجودة في ${bNameAr} ${refBase.chapter}.`;
        responseEn = `Verse ${parsed.verseNumber} does not exist in ${bNameEn} ${refBase.chapter}.`;
      }
    } else {
      warnings.push('No prior Bible reference exists in this session to resolve verse number.');
      responseAr = 'اذكر السفر والإصحاح أولاً (مثال: "افتح إنجيل يوحنا 3") قبل طلب رقم الآية.';
      responseEn = 'Please specify a Bible book & chapter first (e.g. "open John 3") before asking for a verse number.';
    }
  }

  // CASE A0: Conversational Follow-Ups ("افتح التاني", "ابحث في ترجمة تانية", "حطها في خطة الاجتماع", "كمّل الآيات")
  else if (parsed.kind === 'followup_select_candidate') {
    const idx = Math.max(0, (parsed.candidateIndex || 1) - 1);
    const list = sessionCtx?.lastCandidates || [];
    const chosen = list[idx];
    if (chosen) {
      candidates.push(chosen);
      const ref = (chosen.refData || {}) as Record<string, any>;
      if (chosen.kind === 'bible' && (ref.bookCode || ref.verse?.book_code)) {
        const bookCode = String(ref.bookCode || ref.verse?.book_code);
        const chapter = Number(ref.chapter || ref.verse?.chapter || 1);
        const verse = ref.verseStart || ref.verse?.verse || ref.verse;
        const verseNum = typeof verse === 'number' ? verse : undefined;
        pushAction({
          id: `${taskId}_pick_bible`,
          tool: parsed.wantsLiveDisplay ? 'display_bible' : 'open_bible_chapter',
          category: parsed.wantsLiveDisplay ? 'display_bible' : 'open_files',
          titleAr: `${parsed.wantsLiveDisplay ? 'عرض' : 'فتح'} الاختيار #${idx + 1}: ${chosen.title}`,
          titleEn: `${parsed.wantsLiveDisplay ? 'Display' : 'Open'} Choice #${idx + 1}: ${chosen.title}`,
          descriptionAr: chosen.snippet || 'استخدام السياق من النتائج السابقة',
          descriptionEn: chosen.snippet || 'Resolved from prior conversation candidates',
          payload: {
            translation,
            bookCode,
            chapter,
            ...(verseNum ? { verseStart: verseNum, verseEnd: verseNum } : { fullChapter: true }),
          },
          confidence: 0.94,
          candidates,
        });
      } else if (chosen.kind === 'hymn' && ref.hymnId) {
        pushAction({
          id: `${taskId}_pick_hymn`,
          tool: parsed.wantsLiveDisplay ? 'display_hymn' : 'open_hymn',
          category: parsed.wantsLiveDisplay ? 'display_hymns' : 'open_files',
          titleAr: `${parsed.wantsLiveDisplay ? 'عرض' : 'فتح'} الترنيمة #${idx + 1}: ${chosen.title}`,
          titleEn: `${parsed.wantsLiveDisplay ? 'Display' : 'Open'} Hymn #${idx + 1}: ${chosen.title}`,
          descriptionAr: chosen.subtitle || 'من نتائج الترانيم السابقة',
          descriptionEn: chosen.subtitle || 'Selected from prior candidates',
          payload: { hymnId: Number(ref.hymnId) },
          confidence: 0.94,
          candidates,
        });
      } else if (chosen.kind === 'media' && ref.mediaId) {
        pushAction({
          id: `${taskId}_pick_media`,
          tool: parsed.wantsLiveDisplay ? 'display_media' : 'open_media_item',
          category: parsed.wantsLiveDisplay ? 'change_presentation' : 'open_files',
          titleAr: `${parsed.wantsLiveDisplay ? 'عرض' : 'فتح'} الملف #${idx + 1}: ${chosen.title}`,
          titleEn: `${parsed.wantsLiveDisplay ? 'Display' : 'Open'} Media #${idx + 1}: ${chosen.title}`,
          descriptionAr: chosen.subtitle || 'من نتائج الوسائط السابقة',
          descriptionEn: chosen.subtitle || 'Selected from prior candidates',
          payload: { mediaId: Number(ref.mediaId), slideIndex: ref.slideNumber ? Number(ref.slideNumber) - 1 : 0 },
          confidence: 0.92,
          candidates,
        });
      }
      responseAr = `تم ربط طلبك بالنتيجة رقم **${idx + 1}** من المحادثة: **${chosen.title}**.`;
      responseEn = `Resolved choice **#${idx + 1}** from session context: **${chosen.title}**.`;
    } else {
      warnings.push('No matching prior candidate exists at that position in the current session.');
      responseAr = `لا توجد نتيجة رقم ${idx + 1} في المحادثة الحالية بعد — ابحث عن آية أو ترنيمة أولاً.`;
      responseEn = `No candidate #${idx + 1} is available in recent session context yet.`;
    }
  } else if (parsed.kind === 'translation_request') {
    const textToTranslate = (parsed.textToTranslate || parsed.cleanSearchText || query).trim();
    const targetLang: 'ar' | 'en' = parsed.translationTarget === 'ar' ? 'ar' : 'en';
    const grounding = lookupTranslationGrounding({ text: textToTranslate, targetLang });

    if (grounding.grounded && grounding.translatedText) {
      candidates.push({
        id: `tr-ground-${Date.now()}`,
        kind: 'bible',
        title: grounding.referenceLabel || textToTranslate,
        subtitle: targetLang === 'en' ? 'Local SQLite Grounded Translation (WEB)' : 'ترجمة موثقة من SQLite (SVD)',
        snippet: grounding.translatedText,
        confidence: 0.98,
        matchReason: grounding.source || 'sqlite_grounding',
        refData: {},
      });
      responseAr = `الترجمة الموثقة (**${grounding.referenceLabel || ''}**): «${grounding.translatedText}»`;
      responseEn = `Grounded translation (**${grounding.referenceLabel || ''}**): "${grounding.translatedText}"`;
    } else {
      candidates.push({
        id: `tr-marian-${Date.now()}`,
        kind: 'history',
        title: targetLang === 'en' ? 'ترجمة عصبية محلية ← الإنجليزية' : 'ترجمة عصبية محلية ← العربية',
        subtitle: 'MarianMT Offline Neural Engine',
        snippet: textToTranslate,
        confidence: parsed.confidence,
        matchReason: 'marian_mt_offline',
        refData: {},
      });
      responseAr = `جاري تجهيز الترجمة المحلية بدون إنترنت للنص: «${textToTranslate}»`;
      responseEn = `Translating locally offline: "${textToTranslate}"`;
    }

    pushAction({
      id: `${taskId}_translate`,
      tool: 'translate_text',
      category: 'read_documents',
      titleAr: targetLang === 'en' ? 'ترجمة محلية إلى الإنجليزية' : 'ترجمة محلية إلى العربية',
      titleEn: targetLang === 'en' ? 'Translate Locally to English' : 'Translate Locally to Arabic',
      descriptionAr: grounding.grounded ? `موثق من ${grounding.referenceLabel}` : 'ترجمة عبر نموذج MarianMT المحلي على جهازك',
      descriptionEn: grounding.grounded ? `Grounded via ${grounding.referenceLabel}` : 'Offline neural translation via local MarianMT',
      payload: {
        text: textToTranslate,
        targetLang,
        grounded: grounding.grounded,
        translatedText: grounding.translatedText || undefined,
        referenceLabel: grounding.referenceLabel || undefined,
      },
      confidence: grounding.grounded ? 0.98 : parsed.confidence,
      candidates,
    });
  } else if (parsed.kind === 'app_navigation') {
    const section = parsed.navSection || 'live';
    const subTab = parsed.navSubTab;
    const labelMap: Record<string, { ar: string; en: string }> = {
      'bibleHymns:hymns': { ar: 'مكتبة الترانيم', en: 'Hymns Library' },
      'bibleHymns:bible': { ar: 'مكتبة الكتاب المقدس', en: 'Bible Library' },
      mediaLibrary: { ar: 'مكتبة الوسائط والعروض', en: 'Media Library' },
      settings: { ar: 'الإعدادات', en: 'Settings' },
      presentations: { ar: 'الخلفيات والثيمات', en: 'Themes & Backgrounds' },
      liveStudio: { ar: 'استوديو البث المباشر', en: 'Live Studio' },
      'live:servicePlanner': { ar: 'مخطط الخدمة', en: 'Service Planner' },
      'live:quickService': { ar: 'وضع الخدمة السريع', en: 'Quick Service Mode' },
      'live:displays': { ar: 'تعدد الشاشات والبروجكتور', en: 'Displays & Projector' },
      'live:console': { ar: 'لوحة البث المباشر', en: 'Live Control Console' },
    };
    const key = subTab ? `${section}:${subTab}` : section;
    const lbl = labelMap[key] || labelMap[section] || { ar: section, en: section };

    candidates.push({
      id: `nav-${section}-${subTab || 'root'}`,
      kind: 'plan',
      title: lbl.ar,
      subtitle: lbl.en,
      snippet: `Navigate -> ${section}${subTab ? ` (${subTab})` : ''}`,
      confidence: parsed.confidence,
      matchReason: 'app_navigation',
      refData: {},
    });

    pushAction({
      id: `${taskId}_nav`,
      tool: 'navigate_app_view',
      category: 'open_files',
      titleAr: `الانتقال إلى ${lbl.ar}`,
      titleEn: `Open ${lbl.en}`,
      descriptionAr: 'تبديل شاشة التحكم الحالية بأمان دون التأثير على شاشة البروجكتور',
      descriptionEn: 'Switch operator workspace safely without altering projector output',
      payload: { section, subTab, label: lbl.ar },
      confidence: parsed.confidence,
      candidates,
    });

    responseAr = `جاهز لفتح **${lbl.ar}**.`;
    responseEn = `Ready to open **${lbl.en}**.`;
  } else if (parsed.kind === 'followup_other_translation') {
    const activeRef = contextUsed.activeBibleContext;
    const prevTr = activeRef?.translation || sessionCtx?.lastTranslation || translation;
    const targetTr: BibleTranslationCode = parsed.targetTranslation || (prevTr === 'SVD' ? 'WEB' : 'SVD');
    const candBible = sessionCtx?.lastCandidates?.find((c) => c.kind === 'bible');
    const refData = (candBible?.refData || {}) as Record<string, any>;
    const bookCode = activeRef?.bookCode || refData.bookCode || refData.verse?.book_code;
    const chapter = activeRef?.chapter || refData.chapter || refData.verse?.chapter;
    const verseStart = activeRef?.verseStart || refData.verseStart || refData.verse?.verse || refData.verse;

    if (bookCode && chapter) {
      const verses = verseStart
        ? getVersesRange(targetTr, String(bookCode), Number(chapter), Number(verseStart), activeRef?.verseEnd || Number(verseStart))
        : getChapterVerses(targetTr, String(bookCode), Number(chapter));
      if (verses.length > 0) {
        const bName = targetTr === 'SVD' ? verses[0].book_name_ar : verses[0].book_name_en;
        candidates.push({
          id: `tr-${targetTr}-${bookCode}-${chapter}`,
          kind: 'bible',
          title: `${bName || bookCode} ${chapter}:${verses[0].verse} (${targetTr})`,
          subtitle: targetTr === 'WEB' ? 'World English Bible' : 'Smith & Van Dyck',
          snippet: verses[0].text,
          confidence: 0.96,
          matchReason: 'translation_switch',
          refData: { bookCode, chapter, verseStart: verses[0].verse },
        });
        pushAction({
          id: `${taskId}_other_tr`,
          tool: parsed.wantsLiveDisplay ? 'display_bible' : 'open_bible_chapter',
          category: parsed.wantsLiveDisplay ? 'display_bible' : 'open_files',
          titleAr: `${parsed.wantsLiveDisplay ? 'عرض' : 'فتح'} الشاهد بترجمة ${targetTr}`,
          titleEn: `${parsed.wantsLiveDisplay ? 'Display' : 'Preview'} Passage in ${targetTr}`,
          descriptionAr: verses[0].text.slice(0, 100),
          descriptionEn: verses[0].text.slice(0, 100),
          payload: {
            translation: targetTr,
            bookCode,
            chapter,
            verseStart: verses[0].verse,
            verseEnd: verses[verses.length - 1].verse,
          },
          confidence: 0.96,
          candidates,
        });
        responseAr = `تم جلب **${bName || bookCode} ${chapter}:${verses[0].verse}** بالترجمة **${targetTr}**: «${verses[0].text}»`;
        responseEn = `Loaded **${verses[0].book_name_en || bookCode} ${chapter}:${verses[0].verse}** (${targetTr}): "${verses[0].text}"`;
      }
    } else if (sessionCtx?.lastQuery) {
      const altHits = searchBibleSmart(sessionCtx.lastQuery, targetTr, 5);
      for (const h of altHits) {
        candidates.push({
          id: `alt-tr-${h.verse.id}`,
          kind: 'bible',
          title: `${h.verse.book_name_en || h.verse.book_code} ${h.verse.chapter}:${h.verse.verse} (${targetTr})`,
          subtitle: targetTr,
          snippet: h.verse.text,
          confidence: h.confidence,
          matchReason: 'translation_switch_search',
          refData: { bookCode: h.verse.book_code, chapter: h.verse.chapter, verse: h.verse.verse },
        });
      }
      pushAction({
        id: `${taskId}_search_other_tr`,
        tool: 'search_bible',
        category: 'search_bible',
        titleAr: `بحث في ترجمة ${targetTr} عن "${sessionCtx.lastQuery}"`,
        titleEn: `Search ${targetTr} for "${sessionCtx.lastQuery}"`,
        descriptionAr: `${altHits.length} نتائج في ${targetTr}`,
        descriptionEn: `${altHits.length} matches in ${targetTr}`,
        payload: { query: sessionCtx.lastQuery, translation: targetTr },
        confidence: altHits[0]?.confidence || 0.7,
        candidates,
      });
      responseAr = `تم البحث في ترجمة **${targetTr}** (${altHits.length} نتائج).`;
      responseEn = `Searched **${targetTr}** (${altHits.length} results).`;
    } else {
      warnings.push('No active Bible passage or prior query found to switch translation.');
      responseAr = 'لا يوجد شاهد كتابي نشط أو بحث سابق لتبديل ترجمته — افتح آية أو ابحث أولاً.';
      responseEn = 'No active passage or prior query found to switch translations.';
    }
  } else if (parsed.kind === 'followup_add_last_to_plan') {
    const firstCand = sessionCtx?.lastCandidates?.[0];
    const refData = (firstCand?.refData || {}) as Record<string, any>;
    if (firstCand && firstCand.kind === 'hymn' && refData.hymnId) {
      pushAction({
        id: `${taskId}_add_last_hymn`,
        tool: 'add_to_service_playlist',
        category: 'add_service_playlist',
        titleAr: `إضافة ترنيمة "${firstCand.title}" لخطة الاجتماع`,
        titleEn: `Add "${firstCand.title}" to Service Plan`,
        descriptionAr: 'من آخر نتيجة في المحادثة',
        descriptionEn: 'From prior session candidate',
        payload: { itemType: 'hymn', title: firstCand.title, hymnId: Number(refData.hymnId) },
        confidence: 0.94,
      });
      responseAr = `جاهز لإضافة **"${firstCand.title}"** إلى خطة الخدمة.`;
      responseEn = `Ready to add **"${firstCand.title}"** to service playlist.`;
    } else if (firstCand && firstCand.kind === 'bible' && (refData.bookCode || refData.verse?.book_code)) {
      const bCode = String(refData.bookCode || refData.verse?.book_code);
      const ch = Number(refData.chapter || refData.verse?.chapter || 1);
      const vStart = Number(refData.verseStart || refData.verse?.verse || refData.verse || 1);
      const vEnd = Number(refData.verseEnd || vStart);
      pushAction({
        id: `${taskId}_add_last_bible`,
        tool: 'add_to_service_playlist',
        category: 'add_service_playlist',
        titleAr: `إضافة "${firstCand.title}" لخطة الاجتماع`,
        titleEn: `Add "${firstCand.title}" to Service Plan`,
        descriptionAr: firstCand.snippet || 'من آخر نتيجة في المحادثة',
        descriptionEn: firstCand.snippet || 'From prior session candidate',
        payload: {
          itemType: 'bible',
          title: firstCand.title,
          bibleRef: { translation, bookCode: bCode, chapter: ch, verseStart: vStart, verseEnd: vEnd, groupSize: 1 },
        },
        confidence: 0.94,
      });
      responseAr = `جاهز لإضافة **${firstCand.title}** إلى خطة الخدمة.`;
      responseEn = `Ready to add **${firstCand.title}** to service playlist.`;
    } else if (contextUsed.activeHymnId || contextUsed.activeBibleContext) {
      pushAction({
        id: `${taskId}_add_active`,
        tool: 'add_to_service_playlist',
        category: 'add_service_playlist',
        titleAr: `إضافة العرض الحالي "${contextUsed.activeTitle}" لقائمة الخدمة`,
        titleEn: `Add Active "${contextUsed.activeTitle}" to Playlist`,
        descriptionAr: 'حفظ العنصر المعروض حالياً في خطة الاجتماع',
        descriptionEn: 'Queue currently active presentation item',
        payload: contextUsed.activeHymnId
          ? { itemType: 'hymn', title: contextUsed.activeTitle, hymnId: contextUsed.activeHymnId }
          : {
              itemType: 'bible',
              title: contextUsed.activeTitle,
              bibleRef: { ...contextUsed.activeBibleContext, groupSize: 1 },
            },
        confidence: 0.92,
      });
      responseAr = `جاهز لإضافة العرض النشط **"${contextUsed.activeTitle}"** لقائمة الخدمة.`;
      responseEn = `Ready to queue active item **"${contextUsed.activeTitle}"**.`;
    } else {
      warnings.push('No prior item or active scripture/hymn found to queue.');
      responseAr = 'لا يوجد عنصر سابق محدد لإضافته — ابحث عن آية أو ترنيمة أولاً.';
      responseEn = 'No prior item found to add to the service plan.';
    }
  } else if (parsed.kind === 'followup_continue_passage') {
    const active = contextUsed.activeBibleContext;
    if (active) {
      const nextStart = active.verseEnd + 1;
      const nextVerses = getVersesRange(active.translation, active.bookCode, active.chapter, nextStart, nextStart + 2);
      if (nextVerses.length > 0) {
        const bName = active.translation === 'SVD' ? nextVerses[0].book_name_ar : nextVerses[0].book_name_en;
        const refStr = `${bName || active.bookCode} ${active.chapter}:${nextVerses[0].verse}${nextVerses.length > 1 ? `-${nextVerses[nextVerses.length - 1].verse}` : ''}`;
        pushAction({
          id: `${taskId}_cont_passage`,
          tool: 'display_bible',
          category: 'display_bible',
          titleAr: `متابعة القراءة: ${refStr}`,
          titleEn: `Continue Reading: ${refStr}`,
          descriptionAr: nextVerses.map((v) => `${v.verse}. ${v.text}`).join(' '),
          descriptionEn: nextVerses.map((v) => `${v.verse}. ${v.text}`).join(' '),
          payload: {
            translation: active.translation,
            bookCode: active.bookCode,
            chapter: active.chapter,
            verseStart: nextVerses[0].verse,
            verseEnd: nextVerses[nextVerses.length - 1].verse,
          },
          confidence: 0.94,
        });
        responseAr = `جاهز لمتابعة القراءة في **${refStr}**.`;
        responseEn = `Ready to continue reading **${refStr}**.`;
      } else {
        responseAr = 'وصلت إلى نهاية الإصحاح الحالي.';
        responseEn = 'Reached the end of the current chapter.';
      }
    } else {
      pushAction({
        id: `${taskId}_cont_slide`,
        tool: 'navigate_slide',
        category: 'navigate_slides',
        titleAr: 'الانتقال للشريحة التالية',
        titleEn: 'Advance to Next Slide',
        descriptionAr: `متابعة العرض الحالي "${contextUsed.activeTitle}"`,
        descriptionEn: `Advance in "${contextUsed.activeTitle}"`,
        payload: { delta: 1 },
        confidence: 0.9,
      });
      responseAr = `جاهز للانتقال للشريحة التالية في "${contextUsed.activeTitle}".`;
      responseEn = `Ready to advance in "${contextUsed.activeTitle}".`;
    }
  } else if (parsed.kind === 'delete_current_slide') {
    const idx = contextUsed.currentSlideIndex;
    pushAction({
      id: `${taskId}_del_slide`,
      tool: 'delete_slide',
      category: 'delete_files',
      titleAr: `حذف الشريحة الحالية (#${idx + 1})`,
      titleEn: `Delete Current Slide (#${idx + 1})`,
      descriptionAr: 'حذف الشريحة الحالية من العرض — يتطلب تأكيداً صريحاً من المشغل',
      descriptionEn: 'Remove active slide from deck (explicit confirmation required)',
      payload: { slideIndex: idx, scope: 'live' },
      requiresConfirmation: true,
      confidence: parsed.confidence,
    });
    responseAr = `تحذير: حذف الشريحة الحالية (**#${idx + 1}**) يتطلب تأكيدك الصريح قبل التنفيذ.`;
    responseEn = `Warning: deleting active slide (**#${idx + 1}**) requires your explicit confirmation.`;
  } else if (parsed.kind === 'execute_suggestion_index') {
    const idx = Math.max(1, parsed.candidateIndex || 1);
    const pending = sessionCtx?.pendingSuggestions?.[idx - 1];
    if (pending) {
      pushAction({
        id: `${taskId}_exec_sug`,
        tool: pending.tool,
        category: pending.category,
        titleAr: `تنفيذ الاقتراح #${idx}: ${pending.titleAr}`,
        titleEn: `Execute Suggestion #${idx}: ${pending.titleEn}`,
        descriptionAr: pending.descriptionAr,
        descriptionEn: pending.descriptionEn,
        payload: pending.payload,
        requiresConfirmation: pending.requiresConfirmation,
        confidence: 0.94,
      });
      responseAr = `جاهز لتنفيذ الاقتراح رقم **#${idx}**: ${pending.titleAr}.`;
      responseEn = `Ready to execute suggestion **#${idx}**: ${pending.titleEn}.`;
    } else {
      pushAction({
        id: `${taskId}_exec_sug`,
        tool: 'execute_pending_suggestion',
        category: 'change_presentation',
        titleAr: `تنفيذ الاقتراح رقم #${idx}`,
        titleEn: `Execute Suggestion #${idx}`,
        descriptionAr: 'تأكيد وتشغيل الاقتراح المعلق المحدد',
        descriptionEn: 'Trigger indexed pending suggestion',
        payload: { index: idx },
        confidence: 0.88,
      });
      responseAr = `تم تحديد الاقتراح رقم **#${idx}** للتنفيذ.`;
      responseEn = `Selected suggestion **#${idx}** for execution.`;
    }
  } else if (parsed.kind === 'memory_recall') {
    const memories = retrieveRelevantMemories(query, { limit: 6 });
    pushAction({
      id: `${taskId}_mem_recall`,
      tool: 'recall_conversation_memory',
      category: 'read_documents',
      titleAr: 'استرجاع التفضيلات والذاكرة المحلية',
      titleEn: 'Recall Persistent AI Memory',
      descriptionAr: `${memories.length} سجل محفوظ في الذاكرة المحلية`,
      descriptionEn: `${memories.length} saved local memory record(s)`,
      payload: { query },
      confidence: 0.94,
    });
    if (memories.length > 0) {
      const summaryLines = memories.slice(0, 4).map((m) => `• ${m.memoryValue}`).join('\n');
      responseAr = `من ذاكرة تشيرشلي المحلية:\n${summaryLines}`;
      responseEn = `From Churchly local memory (${memories.length} items):\n${memories.slice(0, 4).map((m) => `• ${m.memoryValue}`).join('\n')}`;
    } else {
      responseAr = 'لا توجد تفضيلات أو حقائق محفوظة في الذاكرة المحلية حتى الآن.';
      responseEn = 'No stored local memories yet.';
    }
  } else if (parsed.kind === 'service_gap_check') {
    const st = getState();
    const items = st.servicePlaylist || [];
    const missing: string[] = [];
    if (!items.some((i) => i.itemType === 'bible')) missing.push('قراءة كتابية');
    if (!items.some((i) => i.itemType === 'hymn')) missing.push('ترانيم');
    if (items.length === 0) missing.push('قائمة الخدمة فارغة');
    pushAction({
      id: `${taskId}_gap_check`,
      tool: 'check_service_gaps',
      category: 'read_documents',
      titleAr: 'فحص اكتمال فقرات خطة الخدمة',
      titleEn: 'Check Service Plan Gaps',
      descriptionAr: missing.length === 0 ? 'خطة الخدمة متوازنة' : `نواقص: ${missing.join(' · ')}`,
      descriptionEn: missing.length === 0 ? 'Service plan is complete' : `Missing: ${missing.join(', ')}`,
      payload: {},
      confidence: 0.94,
    });
    responseAr =
      missing.length === 0
        ? `قائمة الخدمة الحالية تبدو متكاملة (${items.length} عناصر).`
        : `ملاحظة حول قائمة الخدمة الحالية (${items.length} عناصر): ينقصها **${missing.join(' و ')}**.`;
    responseEn =
      missing.length === 0
        ? `Current service plan looks balanced (${items.length} cues).`
        : `Service plan audit (${items.length} cues): missing **${missing.join(', ')}**.`;
  } else if (parsed.kind === 'relative_bible_book') {
    const baseCode =
      (parsed.relativeBookHint ? resolveBibleQuerySmart(`${parsed.relativeBookHint} 1`, translation)?.book.code : undefined) ||
      contextUsed.activeBibleContext?.bookCode ||
      'GEN';
    const nextCode = resolveRelativeBookCode(baseCode, parsed.relativeDirection || 'next');
    const targetBook = nextCode ? getBooks().find((b) => b.code === nextCode) : undefined;
    if (targetBook) {
      const verses = getChapterVerses(translation, targetBook.code, 1);
      const bookLabel = translation === 'SVD' ? targetBook.name_ar : targetBook.name_en;
      candidates.push({
        id: `rel-book-${targetBook.code}`,
        kind: 'bible',
        title: `${bookLabel} 1`,
        subtitle: `${targetBook.name_en} (${targetBook.code})`,
        snippet: verses[0]?.text || '',
        confidence: 0.95,
        matchReason: 'canonical_relative_book',
        refData: { bookCode: targetBook.code, chapter: 1 },
      });
      pushAction({
        id: `${taskId}_rel_book`,
        tool: parsed.wantsLiveDisplay ? 'display_bible' : 'open_bible_chapter',
        category: parsed.wantsLiveDisplay ? 'display_bible' : 'open_files',
        titleAr: `${parsed.wantsLiveDisplay ? 'عرض' : 'فتح'} ${bookLabel} 1`,
        titleEn: `${parsed.wantsLiveDisplay ? 'Display' : 'Open'} ${targetBook.name_en} 1`,
        descriptionAr: `الانتقال إلى السفر ${parsed.relativeDirection === 'prev' ? 'السابق' : 'التالي'} في الترتيب القانوني`,
        descriptionEn: `Canonical ${parsed.relativeDirection === 'prev' ? 'previous' : 'next'} Bible book`,
        payload: { translation, bookCode: targetBook.code, chapter: 1, fullChapter: true },
        confidence: 0.95,
        candidates,
      });
      responseAr = `تم تحديد السفر المطلوب: **${bookLabel}** (${targetBook.name_en}).`;
      responseEn = `Resolved target Bible book: **${targetBook.name_en}**.`;
    } else {
      warnings.push('Reached the start or end of the 66-book Bible canon.');
      responseAr = 'وصلت إلى أول أو آخر سفر في الكتاب المقدس.';
      responseEn = 'Reached the boundary of the 66-book Bible canon.';
    }
  } else if (parsed.kind === 'insert_slide_after') {
    pushAction({
      id: `${taskId}_ins_slide`,
      tool: 'insert_slide_after',
      category: 'edit_presentation_content',
      titleAr: `إدراج شريحة بعد الحالية: ${parsed.cleanSearchText.slice(0, 40)}`,
      titleEn: `Insert Slide After Current`,
      descriptionAr: 'إضافة شريحة جديدة تالية للشريحة المعروضة حالياً',
      descriptionEn: 'Insert slide immediately after current slide',
      payload: {
        title: parsed.cleanSearchText.slice(0, 60) || 'شريحة جديدة',
        body: parsed.cleanSearchText || 'شريحة جديدة',
        scope: 'live',
      },
      confidence: parsed.confidence,
    });
    responseAr = `جاهز لإدراج شريحة جديدة بعد الشريحة الحالية (#${contextUsed.currentSlideIndex + 1}).`;
    responseEn = `Ready to insert a new slide after slide #${contextUsed.currentSlideIndex + 1}.`;
  } else if (parsed.kind === 'reorder_slide') {
    const fromIndex = contextUsed.currentSlideIndex;
    const toIndex =
      parsed.targetSlidePosition !== undefined
        ? Math.max(0, parsed.targetSlidePosition - 1)
        : Math.max(0, fromIndex + (parsed.relativeDirection === 'prev' ? -1 : 1));
    pushAction({
      id: `${taskId}_reorder_slide`,
      tool: 'reorder_slide',
      category: 'edit_presentation_content',
      titleAr: `نقل الشريحة #${fromIndex + 1} إلى الموضع #${toIndex + 1}`,
      titleEn: `Move Slide #${fromIndex + 1} to #${toIndex + 1}`,
      descriptionAr: 'تحديث ترتيب الشرائح في العرض النشط',
      descriptionEn: 'Reorder slide inside active presentation',
      payload: { fromIndex, toIndex, scope: 'live' },
      confidence: parsed.confidence,
    });
    responseAr = `جاهز لنقل الشريحة الحالية إلى الموضع **#${toIndex + 1}**.`;
    responseEn = `Ready to move active slide to position **#${toIndex + 1}**.`;
  } else if (parsed.kind === 'studio_scene_control') {
    if (parsed.studioAction === 'hide_lower_third' || parsed.studioAction === 'update_lower_third') {
      const textVal = query
        .replace(/^(?:أظهر|اظهر|اعرض|غير|حدث|أخفي|اخفي|شيل)\s+(?:ال)?(?:نص السفلي|شريط السفلي|تيتل|lower third)\s*(?:ب|إلى|الي|:)?\s*/i, '')
        .trim();
      pushAction({
        id: `${taskId}_lt`,
        tool: 'update_lower_third',
        category: 'change_presentation',
        titleAr: parsed.studioAction === 'hide_lower_third' ? 'إخفاء الشريط السفلي' : 'تحديث وعرض الشريط السفلي',
        titleEn: parsed.studioAction === 'hide_lower_third' ? 'Hide Lower Third' : 'Update & Show Lower Third',
        descriptionAr: textVal || 'تحديث شريط البث السفلي',
        descriptionEn: textVal || 'Update Studio Lower Third overlay',
        payload:
          parsed.studioAction === 'hide_lower_third'
            ? { visible: false }
            : { visible: true, ...(textVal ? { primaryText: textVal } : {}) },
        confidence: parsed.confidence,
      });
      responseAr = parsed.studioAction === 'hide_lower_third' ? 'جاهز لإخفاء الشريط السفلي.' : 'جاهز لتحديث الشريط السفلي في الاستوديو.';
      responseEn = parsed.studioAction === 'hide_lower_third' ? 'Ready to hide Lower Third.' : 'Ready to update Studio Lower Third.';
    } else if (parsed.studioAction === 'mute_audio' || parsed.studioAction === 'unmute_audio') {
      const muted = parsed.studioAction === 'mute_audio';
      pushAction({
        id: `${taskId}_audio`,
        tool: 'control_studio_audio',
        category: 'play_audio',
        titleAr: muted ? 'كتم قناة الصوت في الاستوديو' : 'فك كتم الصوت في الاستوديو',
        titleEn: muted ? 'Mute Studio Audio Channel' : 'Unmute Studio Audio Channel',
        descriptionAr: 'تعديل حالة مكسر الصوت في الاستوديو',
        descriptionEn: 'Update Studio audio mixer channel state',
        payload: { muted, channelQuery: query },
        confidence: parsed.confidence,
      });
      responseAr = muted ? 'جاهز لكتم الميكروفون في استوديو البث.' : 'جاهز لفك كتم الميكروفون في الاستوديو.';
      responseEn = muted ? 'Ready to mute Studio microphone.' : 'Ready to unmute Studio microphone.';
    } else {
      const scenes = listScenes();
      const qNorm = normalizeArabicRich(query);
      const matched = scenes.find((s) => qNorm.includes(normalizeArabicRich(s.name_ar)) || qNorm.includes(normalizeArabicRich(s.name))) || scenes[0];
      if (matched) {
        candidates.push({
          id: `scene-${matched.id}`,
          kind: 'scene',
          title: matched.name_ar || matched.name,
          subtitle: matched.layout_type,
          confidence: 0.93,
          matchReason: 'studio_scene',
          refData: { sceneId: matched.id },
        });
      }
      pushAction({
        id: `${taskId}_scene`,
        tool: 'switch_studio_scene',
        category: 'change_presentation',
        titleAr: matched ? `التبديل إلى مشهد "${matched.name_ar || matched.name}"` : 'تبديل مشهد الاستوديو',
        titleEn: matched ? `Switch Scene to "${matched.name}"` : 'Switch Studio Scene',
        descriptionAr: 'تغيير مشهد البث النشط في Live Studio',
        descriptionEn: 'Switch Live Studio broadcast scene',
        payload: { sceneId: matched?.id, sceneQuery: query },
        confidence: parsed.confidence,
        candidates,
      });
      responseAr = matched ? `جاهز للتبديل إلى مشهد **"${matched.name_ar || matched.name}"**.` : 'جاهز لتبديل مشهد الاستوديو.';
      responseEn = matched ? `Ready to switch to scene **"${matched.name}"**.` : 'Ready to switch Studio scene.';
    }
  } else if (parsed.kind === 'member_attendance_control') {
    if (parsed.memberOperation === 'attendance_report') {
      const records = listAttendanceRecords(8);
      pushAction({
        id: `${taskId}_att_rep`,
        tool: 'get_attendance_report',
        category: 'read_documents',
        titleAr: 'جلب تقرير الحضور الأخير',
        titleEn: 'Get Attendance Report',
        descriptionAr: `${records.length} سجلات حضور محفوظة`,
        descriptionEn: `${records.length} stored attendance record(s)`,
        payload: { limit: 10 },
        confidence: 0.94,
      });
      responseAr = records[0]
        ? `آخر حضور مسجل: **${records[0].service_title}** (${records[0].attendees_count} فرد في ${records[0].service_date}).`
        : 'جاهز لجلب تقرير الحضور.';
      responseEn = records[0]
        ? `Latest attendance: **${records[0].service_title}** (${records[0].attendees_count} on ${records[0].service_date}).`
        : 'Ready to fetch attendance report.';
    } else if (parsed.memberOperation === 'record_attendance') {
      const nums = query.match(/\d+/)?.[0];
      const count = nums ? Number(nums) : 0;
      pushAction({
        id: `${taskId}_att_rec`,
        tool: 'record_attendance',
        category: 'edit_service_plans',
        titleAr: `تسجيل حضور الخدمة (${count} فرد)`,
        titleEn: `Record Service Attendance (${count})`,
        descriptionAr: 'حفظ بيانات الحضور في SQLite',
        descriptionEn: 'Save attendance record to SQLite',
        payload: { service_title: 'اجتماع الكنيسة', attendees_count: count },
        confidence: 0.92,
      });
      responseAr = `جاهز لتسجيل حضور بعدد **${count}** فرد.`;
      responseEn = `Ready to record attendance count **${count}**.`;
    } else if (parsed.memberOperation === 'add') {
      const cleanName = query
        .replace(/^(?:أضف|اضف|ضيف|add)\s+(?:خادم|عضو|member)\s*(?:جديد)?\s*(?:باسم|اسمه|:)?\s*/i, '')
        .trim() || 'خادم جديد';
      pushAction({
        id: `${taskId}_mem_add`,
        tool: 'add_church_member',
        category: 'edit_service_plans',
        titleAr: `إضافة الخادم "${cleanName}"`,
        titleEn: `Add Member "${cleanName}"`,
        descriptionAr: 'إدراج عضو/خادم جديد في قاعدة بيانات الكنيسة',
        descriptionEn: 'Add church member record locally',
        payload: { name: cleanName, name_ar: cleanName, role: 'servant' },
        confidence: 0.91,
      });
      responseAr = `جاهز لإضافة **"${cleanName}"** إلى قائمة خدام الكنيسة.`;
      responseEn = `Ready to add **"${cleanName}"** to church members.`;
    } else {
      const qTerm = query
        .replace(/^(?:اعرض|افتح|هات|ابحث عن|دور على|search|list)\s*(?:قائمة\s+)?(?:خدام الكنيسة|الخدام|الأعضاء|members)\s*(?:في|عن|:)?\s*/i, '')
        .trim();
      const members = listChurchMembers({ query: qTerm || undefined });
      for (const m of members.slice(0, 6)) {
        candidates.push({
          id: `mem-${m.id}`,
          kind: 'member',
          title: m.name_ar || m.name,
          subtitle: `${m.role} · ${m.ministry}`,
          snippet: m.notes,
          confidence: 0.92,
          matchReason: 'church_member',
          refData: { memberId: m.id },
        });
      }
      pushAction({
        id: `${taskId}_mem_search`,
        tool: 'search_church_members',
        category: 'read_documents',
        titleAr: 'عرض والبحث في قائمة خدام الكنيسة',
        titleEn: 'Search Church Members & Servants',
        descriptionAr: `${members.length} عضو/خادم مطابق`,
        descriptionEn: `${members.length} matching servant(s)`,
        payload: { query: qTerm },
        confidence: 0.93,
        candidates,
      });
      responseAr = `تم العثور على **${members.length}** من خدام وأعضاء الكنيسة.`;
      responseEn = `Found **${members.length}** church members/servants.`;
    }
  } else if (parsed.kind === 'hymn_online_search') {
    const qTerm = parsed.cleanSearchText || sessionCtx?.lastTopic || sessionCtx?.lastQuery || '';
    const allowOnline = params.allowOnlineHymnSearch !== false;
    if (!qTerm) {
      warnings.push('No hymn name specified to search online.');
      responseAr = 'اذكر اسم الترنيمة أو أول سطر فيها لكي أبحث عنها عبر الإنترنت.';
      responseEn = 'Please provide a hymn title or opening line to search online.';
    } else {
      pushAction({
        id: `${taskId}_hy_online`,
        tool: 'search_hymns_online',
        category: 'search_hymns',
        titleAr: `البحث عن ترنيمة "${qTerm}" عبر الإنترنت`,
        titleEn: `Search Online for "${qTerm}"`,
        descriptionAr: allowOnline
          ? 'البحث في St-Takla و Tasbeha و Hymnal و NFGM و Silk Road'
          : 'البحث عبر الإنترنت مقيد في وضع Offline — يتطلب اتصالاً وتفعيل البحث عبر الإنترنت',
        descriptionEn: allowOnline
          ? 'Search St-Takla, Tasbeha, Hymnal.net, NFGM & Silk Road'
          : 'Online search unavailable in strict offline mode',
        payload: { query: qTerm, language: 'all', allowOnline },
        confidence: 0.95,
      });
      responseAr = allowOnline
        ? `جاري البحث عبر المصادر المعتمدة عن ترنيمة **"${qTerm}"**...`
        : `البحث عبر الإنترنت غير مفعل حالياً في الوضع غير المتصل (Offline). يمكنك تفعيل البحث عبر الإنترنت للترانيم دون تغيير محرك الذكاء الاصطناعي.`;
      responseEn = allowOnline
        ? `Searching approved online hymn sources for **"${qTerm}"**...`
        : `Online hymn discovery is currently disabled in offline mode.`;
    }
  } else if (parsed.kind === 'hymn_preview_lyrics') {
    const activeOnline = sessionCtx?.activeOnlineHymn || getActiveUniversalResult();
    if (activeOnline) {
      const hasSlides = Boolean(activeOnline.slides && activeOnline.slides.length > 0);
      pushAction({
        id: `${taskId}_hy_fetch_lyrics`,
        tool: 'fetch_online_hymn_lyrics',
        category: 'read_documents',
        titleAr: `عرض كلمات ترنيمة "${activeOnline.title}"`,
        titleEn: `Preview Lyrics: "${activeOnline.title}"`,
        descriptionAr: hasSlides
          ? `${activeOnline.slides!.length} مقاطع جاهزة للقراءة (${activeOnline.providerName})`
          : `جلب الكلمات والمقاطع من ${activeOnline.providerName}`,
        descriptionEn: hasSlides
          ? `${activeOnline.slides!.length} stanzas ready (${activeOnline.providerName})`
          : `Retrieve lyrics from ${activeOnline.providerName}`,
        payload: {
          resultItem: hasSlides ? activeOnline : undefined,
          sourceUrl: activeOnline.sourceUrl,
          providerId: activeOnline.providerId,
        },
        confidence: 0.95,
      });
      responseAr = hasSlides
        ? `كلمات ترنيمة **"${activeOnline.title}"** (${activeOnline.providerName}) جاهزة للمعاينة أدناه.`
        : `جاهز لجلب الكلمات الكاملة لترنيمة **"${activeOnline.title}"** من ${activeOnline.providerName}.`;
      responseEn = hasSlides
        ? `Full lyrics for **"${activeOnline.title}"** are ready to preview below.`
        : `Ready to retrieve full lyrics for **"${activeOnline.title}"** from ${activeOnline.providerName}.`;
    } else if (contextUsed.activeHymnId) {
      const localH = searchHymnsSmart(contextUsed.activeTitle, 1)[0]?.hymn;
      responseAr = localH
        ? `كلمات الترنيمة النشطة **"${localH.title}"**:\n${localH.slides?.map((s) => `[${s.label}] ${s.text_primary}`).join('\n\n') || localH.lyrics_ar}`
        : `الترنيمة الحالية: "${contextUsed.activeTitle}".`;
      responseEn = `Active hymn lyrics for "${contextUsed.activeTitle}" displayed.`;
    } else {
      warnings.push('No active online or local hymn selected to preview lyrics.');
      responseAr = 'اختر ترنيمة من نتائج البحث أولاً لكي أعرض لك كلماتها الكاملة.';
      responseEn = 'Select a hymn from search results first to preview its full lyrics.';
    }
  } else if (parsed.kind === 'hymn_split_slides') {
    const activeOnline = sessionCtx?.activeOnlineHymn || getActiveUniversalResult();
    if (activeOnline) {
      pushAction({
        id: `${taskId}_hy_split`,
        tool: 'present_online_hymn',
        category: 'open_files',
        titleAr: `تقسيم كلمات "${activeOnline.title}" على شرائح منظمة (معاينة)`,
        titleEn: `Split "${activeOnline.title}" into Balanced Slides`,
        descriptionAr: 'تقسيم ذكي بحد أقصى 3–4 سطور للشريحة مع الحفاظ على RTL وترتيب المقاطع',
        descriptionEn: 'Clean RTL stanza splitting (max 3-4 lines/slide) into Preview',
        payload: {
          resultItem: activeOnline,
          sourceUrl: activeOnline.sourceUrl,
          providerId: activeOnline.providerId,
          target: 'preview',
          maxLinesPerSlide: 3,
        },
        confidence: 0.94,
      });
      responseAr = `جاهز لتقسيم كلمات **"${activeOnline.title}"** إلى شرائح واضحة غير مزدحمة في المعاينة.`;
      responseEn = `Ready to format **"${activeOnline.title}"** into readable balanced slides in Preview.`;
    } else {
      warnings.push('No retrieved hymn lyrics active to split into slides.');
      responseAr = 'افتح كلمات الترنيمة أولاً حتى أتمكن من تقسيمها إلى شرائح.';
      responseEn = 'Open a hymn lyrics preview first so I can format it into slides.';
    }
  } else if (parsed.kind === 'hymn_import_online') {
    const activeOnline = sessionCtx?.activeOnlineHymn || getActiveUniversalResult();
    if (activeOnline) {
      if (activeOnline.canImportLyrics === false) {
        warnings.push('Source terms restrict direct import for this hymn.');
        responseAr = `المصدر (${activeOnline.providerName}) لا يسمح باستيراد الكلمات تلقائياً وفقاً لشروط النشر — يمكنك فتح الرابط الأصلي للمصدر.`;
        responseEn = `Source terms on ${activeOnline.providerName} do not permit automatic lyrics import.`;
      } else {
        pushAction({
          id: `${taskId}_hy_import`,
          tool: 'import_online_hymn',
          category: 'edit_service_plans',
          titleAr: `استيراد "${activeOnline.title}" إلى المكتبة المحلية`,
          titleEn: `Import "${activeOnline.title}" to Local Library`,
          descriptionAr: `حفظ الكلمات والمصدر (${activeOnline.providerName}) والترخيص مع منع التكرار`,
          descriptionEn: `Save title, lyrics, attribution & license locally (requires confirmation)`,
          payload: {
            resultItem: activeOnline,
            sourceUrl: activeOnline.sourceUrl,
            providerId: activeOnline.providerId,
          },
          requiresConfirmation: true,
          confidence: 0.94,
        });
        responseAr = `جاهز لاستيراد ترنيمة **"${activeOnline.title}"** إلى مكتبتك المحلية مع حفظ المصدر (${activeOnline.providerName}) — اضغط تأكيد لإتمام الحفظ.`;
        responseEn = `Ready to import **"${activeOnline.title}"** into your local hymn library with source attribution — confirm to save.`;
      }
    } else {
      warnings.push('No online hymn selected to import.');
      responseAr = 'اختر ترنيمة أونلاين وافتح كلماتها أولاً قبل حفظها في المكتبة.';
      responseEn = 'Select an online hymn and preview its lyrics first before importing.';
    }
  } else if (parsed.kind === 'followup_display_active_verse') {
    const activeOnline = sessionCtx?.activeOnlineHymn || getActiveUniversalResult();
    const activeBible = contextUsed.activeBibleContext;
    const firstCand = sessionCtx?.lastCandidates?.[0];
    if (activeOnline && (activeOnline.slides?.length || activeOnline.sourceUrl)) {
      pushAction({
        id: `${taskId}_disp_online_hymn`,
        tool: 'present_online_hymn',
        category: 'display_hymns',
        titleAr: `عرض ترنيمة "${activeOnline.title}" على شاشة الجمهور`,
        titleEn: `Present "${activeOnline.title}" Live`,
        descriptionAr: 'بث الشرائح المنسقة RTL فوراً على شاشة البروجكتور',
        descriptionEn: 'Project formatted RTL hymn slides on audience screen',
        payload: {
          resultItem: activeOnline,
          sourceUrl: activeOnline.sourceUrl,
          providerId: activeOnline.providerId,
          target: 'live',
          maxLinesPerSlide: 4,
        },
        confidence: 0.95,
      });
      responseAr = `جاهز لعرض ترنيمة **"${activeOnline.title}"** على شاشة الجمهور الآن.`;
      responseEn = `Ready to present **"${activeOnline.title}"** on the audience screen.`;
    } else if (activeBible) {
      pushAction({
        id: `${taskId}_disp_active_bible`,
        tool: 'display_bible',
        category: 'display_bible',
        titleAr: `عرض ${activeBible.bookCode} ${activeBible.chapter}:${activeBible.verseStart} للجمهور`,
        titleEn: `Display Active Passage Live`,
        descriptionAr: 'بث الشاهد النشط على شاشة الجمهور',
        descriptionEn: 'Send active passage live',
        payload: {
          translation: activeBible.translation,
          bookCode: activeBible.bookCode,
          chapter: activeBible.chapter,
          verseStart: activeBible.verseStart,
          verseEnd: activeBible.verseEnd,
        },
        confidence: 0.94,
      });
      responseAr = `جاهز لعرض الشاهد النشط على شاشة الجمهور.`;
      responseEn = `Ready to display the active scripture on screen.`;
    } else if (firstCand) {
      const ref = (firstCand.refData || {}) as Record<string, any>;
      if (firstCand.kind === 'hymn' && ref.hymnId) {
        pushAction({
          id: `${taskId}_disp_cand_h`,
          tool: 'display_hymn',
          category: 'display_hymns',
          titleAr: `عرض ترنيمة "${firstCand.title}" للجمهور`,
          titleEn: `Display "${firstCand.title}" Live`,
          descriptionAr: 'عرض آخر ترنيمة من نتائج المحادثة',
          descriptionEn: 'Display top hymn candidate live',
          payload: { hymnId: Number(ref.hymnId) },
          confidence: 0.92,
        });
        responseAr = `جاهز لعرض ترنيمة **"${firstCand.title}"** على شاشة الجمهور.`;
        responseEn = `Ready to display **"${firstCand.title}"** live.`;
      } else {
        pushAction({
          id: `${taskId}_disp_cand_b`,
          tool: 'display_bible',
          category: 'display_bible',
          titleAr: `عرض "${firstCand.title}" للجمهور`,
          titleEn: `Display "${firstCand.title}" Live`,
          descriptionAr: firstCand.snippet || 'عرض النتيجة الأولى للجمهور',
          descriptionEn: firstCand.snippet || 'Display first candidate live',
          payload: {
            translation,
            bookCode: String(ref.bookCode || ref.verse?.book_code || 'GEN'),
            chapter: Number(ref.chapter || ref.verse?.chapter || 1),
            verseStart: Number(ref.verseStart || ref.verse?.verse || ref.verse || 1),
            verseEnd: Number(ref.verseEnd || ref.verseStart || ref.verse?.verse || ref.verse || 1),
          },
          confidence: 0.9,
        });
        responseAr = `جاهز لعرض **${firstCand.title}** على شاشة الجمهور.`;
        responseEn = `Ready to display **${firstCand.title}** live.`;
      }
    } else {
      pushAction({
        id: `${taskId}_show_scr_fb`,
        tool: 'control_presentation',
        category: 'change_presentation',
        titleAr: 'إظهار العرض على شاشة الجمهور',
        titleEn: 'Show Presentation Screen',
        descriptionAr: 'إظهار العرض الحالي للجمهور',
        descriptionEn: 'Show current output on audience screen',
        payload: { isPresenting: true, isBlackScreen: false, isBlankScreen: false },
        confidence: 0.85,
      });
      responseAr = 'جاهز لإظهار العرض الحالي على الشاشة.';
      responseEn = 'Ready to display current presentation live.';
    }
  }

  // CASE A: Context Navigation (Next / Prev / Stanza, plus single-verse contextual step)
  else if (parsed.kind === 'context_next' || parsed.kind === 'context_prev') {
    const delta = parsed.kind === 'context_next' ? 1 : -1;
    const isExplicitSlideCmd = /(شريحه|شريحة|سلايد|slide)/i.test(query);
    const refBase = localSession.lastBibleRef || contextUsed.activeBibleContext;
    const isSingleVerseSession =
      !isExplicitSlideCmd &&
      Boolean(refBase?.verseStart) &&
      (!contextUsed.activeBibleContext ||
        (contextUsed.totalSlides <= 1 &&
          contextUsed.activeBibleContext.verseStart === contextUsed.activeBibleContext.verseEnd));

    if (isSingleVerseSession && refBase && refBase.verseStart) {
      const targetTr: BibleTranslationCode = refBase.translation === 'WEB' ? 'WEB' : translation;
      const nextVerseNum = Math.max(1, refBase.verseStart + delta);
      const nextVerses = getVersesRange(targetTr, refBase.bookCode, refBase.chapter, nextVerseNum, nextVerseNum);
      if (nextVerses.length > 0) {
        const v = nextVerses[0];
        const bName = targetTr === 'SVD' ? v.book_name_ar : v.book_name_en;
        const refTitle = `${bName || refBase.bookCode} ${refBase.chapter}:${v.verse}`;
        resolvedBibleRefForSession = {
          bookCode: refBase.bookCode,
          bookNameAr: v.book_name_ar,
          bookNameEn: v.book_name_en,
          chapter: refBase.chapter,
          verseStart: v.verse,
          verseEnd: v.verse,
          translation: targetTr,
        };
        candidates.push({
          id: `bible-next-v-${refBase.bookCode}-${refBase.chapter}-${v.verse}`,
          kind: 'bible',
          title: refTitle,
          subtitle: `${v.book_name_en} (${targetTr})`,
          snippet: v.text,
          confidence: 0.96,
          matchReason: 'contextual_next_verse',
          refData: { bookCode: refBase.bookCode, chapter: refBase.chapter, verse: v.verse },
        });
        pushAction({
          id: `${taskId}_next_verse_preview`,
          tool: 'open_bible_chapter',
          category: 'open_files',
          titleAr: `فتح ${refTitle} في المعاينة`,
          titleEn: `Preview ${v.book_name_en || refBase.bookCode} ${refBase.chapter}:${v.verse}`,
          descriptionAr: v.text.slice(0, 120),
          descriptionEn: v.text.slice(0, 120),
          payload: {
            translation: targetTr,
            bookCode: refBase.bookCode,
            chapter: refBase.chapter,
            verseStart: v.verse,
            verseEnd: v.verse,
          },
          confidence: 0.96,
          candidates,
        });
        pushAction({
          id: `${taskId}_next_verse_disp`,
          tool: 'display_bible',
          category: 'display_bible',
          titleAr: `عرض ${refTitle} على شاشة الجمهور`,
          titleEn: `Display ${v.book_name_en || refBase.bookCode} ${refBase.chapter}:${v.verse} Live`,
          descriptionAr: v.text.slice(0, 120),
          descriptionEn: v.text.slice(0, 120),
          payload: {
            translation: targetTr,
            bookCode: refBase.bookCode,
            chapter: refBase.chapter,
            verseStart: v.verse,
            verseEnd: v.verse,
          },
          confidence: 0.96,
        });
        responseAr = `**${refTitle}**: «${v.text}»`;
        responseEn = `**${v.book_name_en || refBase.bookCode} ${refBase.chapter}:${v.verse}**: "${v.text}"`;
      } else {
        responseAr = delta > 0 ? 'وصلت إلى نهاية الإصحاح الحالي.' : 'أنت عند الآية الأولى من الإصحاح.';
        responseEn = delta > 0 ? 'Reached the end of the current chapter.' : 'Already at the first verse of this chapter.';
      }
    } else {
      activityFeed.push({
        id: `step_ctx_${Date.now()}`,
        phase: 'plan',
        labelAr: `ربط بالسياق الحالي: "${contextUsed.activeTitle}" (${contextUsed.currentSlideIndex + 1}/${contextUsed.totalSlides})`,
        labelEn: `Resolved active context: "${contextUsed.activeTitle}" (${contextUsed.currentSlideIndex + 1}/${contextUsed.totalSlides})`,
        timestamp: nowIso(),
        status: 'success',
      });

      pushAction({
        id: `${taskId}_nav`,
        tool: 'navigate_slide',
        category: 'navigate_slides',
        titleAr: delta > 0 ? 'الانتقال للشريحة/الآية التالية' : 'الرجوع للشريحة/الآية السابقة',
        titleEn: delta > 0 ? 'Advance to Next Slide' : 'Return to Previous Slide',
        descriptionAr:
          delta > 0
            ? `عرض التالي في "${contextUsed.activeTitle}"`
            : `الرجوع للخلف في "${contextUsed.activeTitle}"`,
        descriptionEn:
          delta > 0
            ? `Move forward in "${contextUsed.activeTitle}"`
            : `Move backward in "${contextUsed.activeTitle}"`,
        payload: { delta },
        confidence: parsed.confidence,
      });

      responseAr =
        delta > 0
          ? `جاهز لعرض التالي بعد الشريحة الحالية (${contextUsed.currentSlideIndex + 1}/${contextUsed.totalSlides}) في "${contextUsed.activeTitle}".`
          : `جاهز للرجوع إلى الشريحة السابقة في "${contextUsed.activeTitle}".`;
      responseEn =
        delta > 0
          ? `Ready to advance to the next item from "${contextUsed.activeTitle}" (${contextUsed.currentSlideIndex + 1}/${contextUsed.totalSlides}).`
          : `Ready to return to the previous slide in "${contextUsed.activeTitle}".`;
    }
  }

  // CASE B: Context Stanza Jump
  else if (parsed.kind === 'context_goto_stanza') {
    pushAction({
      id: `${taskId}_stanza`,
      tool: 'goto_slide',
      category: 'navigate_slides',
      titleAr: parsed.stanzaTarget === 'chorus' ? 'الانتقال إلى القرار' : `الانتقال إلى المقطع ${parsed.stanzaTarget}`,
      titleEn: parsed.stanzaTarget === 'chorus' ? 'Jump to Chorus' : `Jump to Stanza ${parsed.stanzaTarget}`,
      descriptionAr: `تغيير الشريحة في العرض النشط "${contextUsed.activeTitle}"`,
      descriptionEn: `Jump inside active presentation "${contextUsed.activeTitle}"`,
      payload: { stanzaTarget: parsed.stanzaTarget },
      confidence: parsed.confidence,
    });
    responseAr = `جاهز للانتقال داخل "${contextUsed.activeTitle}".`;
    responseEn = `Ready to jump inside "${contextUsed.activeTitle}".`;
  }

  // CASE C0: Explicit Undo Last Step ("تراجع عن آخر خطوة")
  else if (parsed.kind === 'context_undo') {
    const candidateUndoId =
      (sessionCtx?.lastUndoId && hasUndoRecord(sessionCtx.lastUndoId, sessionId) ? sessionCtx.lastUndoId : null) ||
      getLatestUndoId(sessionId) ||
      null;

    const snap = candidateUndoId ? getUndoRecordMeta(candidateUndoId) : null;
    if (candidateUndoId && snap) {
      pushAction({
        id: `${taskId}_undo`,
        tool: 'undo_last_action',
        category: 'change_presentation',
        titleAr: `التراجع عن: ${snap.label}`,
        titleEn: `Undo: ${snap.label}`,
        descriptionAr: `استعادة (${snap.scopeLabelAr}) قبل "${snap.label}"`,
        descriptionEn: `Restore (${snap.scopeLabelEn}) prior to "${snap.label}"`,
        payload: { undoId: candidateUndoId },
        confidence: parsed.confidence,
      });
      responseAr =
        snap.reversibility === 'conditional'
          ? `جاهز للتراجع الجزئي عن (**${snap.label}**). ملاحظة: ${snap.residualNoteAr || ''}`
          : `جاهز للتراجع عن آخر خطوة (**${snap.label}**) وإرجاع (${snap.scopeLabelAr}) كما كانت.`;
      responseEn =
        snap.reversibility === 'conditional'
          ? `Ready to partially undo (**${snap.label}**). Note: ${snap.residualNoteEn || ''}`
          : `Ready to undo last action (**${snap.label}**) and restore (${snap.scopeLabelEn}).`;
    } else {
      warnings.push('No undoable action snapshot exists in the current session.');
      responseAr = 'لا توجد خطوة سابقة قابلة للتراجع في هذه الجلسة حتى الآن.';
      responseEn = 'No undoable action snapshot is available in this session yet.';
    }
  }

  // CASE C1: Open Previous Saved Service Plan ("افتح الخطة اللي فاتت")
  else if (parsed.kind === 'open_previous_service_plan') {
    const plans = listServicePlansV2();
    const latestPlan = plans[0];
    if (latestPlan) {
      candidates.push({
        id: `plan-${latestPlan.id}`,
        kind: 'plan',
        title: latestPlan.name,
        subtitle: `${latestPlan.items.length || latestPlan.sections.length} عنصر · ${latestPlan.theme_topic || 'خطة خدمة'}`,
        confidence: 0.95,
        matchReason: 'latest_saved_service_plan',
        refData: { planId: latestPlan.id },
      });
      pushAction({
        id: `${taskId}_load_prev_plan`,
        tool: 'edit_service_plan',
        category: 'edit_service_plans',
        titleAr: `فتح خطة الخدمة السابقة: ${latestPlan.name}`,
        titleEn: `Load Previous Service Plan: ${latestPlan.name}`,
        descriptionAr: `تحميل ${latestPlan.items.length || latestPlan.sections.length} عناصر إلى قائمة الخدمة النشطة`,
        descriptionEn: `Load ${latestPlan.items.length || latestPlan.sections.length} cues into active service playlist`,
        payload: { operation: 'load', planId: latestPlan.id },
        confidence: 0.95,
        candidates,
      });
      responseAr = `تم العثور على أحدث خطة خدمة محفوظة: **"${latestPlan.name}"** (${latestPlan.items.length || latestPlan.sections.length} عناصر).`;
      responseEn = `Found latest saved service plan: **"${latestPlan.name}"**.`;
    } else {
      warnings.push('No saved service plans exist in SQLite yet.');
      responseAr = 'لا توجد خطط خدمة محفوظة سابقاً لفتحها حتى الآن (القاعدة لا تحتوي على خطط مسبقة).';
      responseEn = 'No previously saved service plan exists in SQLite yet.';
    }
  }

  // CASE C: Restore Previous Presentation
  else if (parsed.kind === 'context_restore_previous') {
    const history = getPresentationHistory(15) as Array<{ id: number; item_type: string; title: string; reference: string }>;
    const prev = history.find((h) => normalizeArabicRich(h.title) !== normalizeArabicRich(contextUsed.activeTitle));

    if (prev) {
      candidates.push({
        id: `hist-${prev.id}`,
        kind: 'history',
        title: prev.title,
        subtitle: `${prev.item_type} · ${prev.reference}`,
        confidence: 0.94,
        matchReason: 'previous_distinct_presentation',
        refData: { historyId: prev.id, itemType: prev.item_type },
      });

      pushAction({
        id: `${taskId}_restore`,
        tool: 'restore_previous_presentation',
        category: 'change_presentation',
        titleAr: `استرجاع العرض السابق: ${prev.title}`,
        titleEn: `Restore Previous: ${prev.title}`,
        descriptionAr: `إعادة عرض "${prev.title}" (${prev.reference}) على الشاشة`,
        descriptionEn: `Restore "${prev.title}" (${prev.reference})`,
        payload: { historyId: prev.id },
        confidence: 0.94,
        candidates,
      });

      responseAr = `تم العثور على العرض السابق في السجل: "${prev.title}" (${prev.reference}).`;
      responseEn = `Found previous presentation in history: "${prev.title}" (${prev.reference}).`;
    } else {
      warnings.push('No earlier distinct presentation found in history yet.');
      responseAr = 'لا يوجد عرض سابق مختلف مسجل في السجل حتى الآن.';
      responseEn = 'No earlier distinct presentation is recorded in history yet.';
    }
  }

  // CASE D: Screen / Playback / Background Controls
  else if (
    parsed.kind === 'context_black_screen' ||
    parsed.kind === 'context_show_screen' ||
    parsed.kind === 'context_stop_presentation'
  ) {
    const payload =
      parsed.kind === 'context_black_screen'
        ? { isBlackScreen: !contextUsed.isBlackScreen }
        : parsed.kind === 'context_stop_presentation'
        ? { isPresenting: false }
        : { isPresenting: true, isBlackScreen: false, isBlankScreen: false };

    pushAction({
      id: `${taskId}_screen`,
      tool: 'control_presentation',
      category: 'change_presentation',
      titleAr:
        parsed.kind === 'context_black_screen'
          ? 'تبديل الشاشة السوداء'
          : parsed.kind === 'context_stop_presentation'
          ? 'إيقاف/إخفاء شاشة العرض'
          : 'بدء/إظهار شاشة العرض',
      titleEn:
        parsed.kind === 'context_black_screen'
          ? 'Toggle Black Screen'
          : parsed.kind === 'context_stop_presentation'
          ? 'Hide / Stop Presentation'
          : 'Start / Show Presentation',
      descriptionAr: 'التحكم في حالة بث شاشة الجمهور (SHOWSCREEN)',
      descriptionEn: 'Control audience display output state',
      payload,
      confidence: parsed.confidence,
    });
    responseAr = 'تم تجهيز أمر التحكم في شاشة العرض.';
    responseEn = 'Prepared presentation display control action.';
  } else if (parsed.kind === 'video_url_request' && parsed.extractedUrl) {
    const isInspectOnly =
      /(افحص|تحقق|حلل|شوف الرابط|\binspect\b|\banalyze\b|\bcheck\b)/i.test(parsed.cleanSearchText) &&
      !parsed.wantsLiveDisplay;
    if (isInspectOnly) {
      pushAction({
        id: `${taskId}_inspect_url`,
        tool: 'inspect_media_url',
        category: 'search_media',
        titleAr: 'فحص رابط الفيديو',
        titleEn: 'Inspect Video URL',
        descriptionAr: `التحقق من أمان الرابط والمزود والقدرات: ${parsed.extractedUrl}`,
        descriptionEn: `Validate URL security, provider, and capabilities: ${parsed.extractedUrl}`,
        payload: { url: parsed.extractedUrl },
        confidence: parsed.confidence,
      });
      responseAr = 'جاهز لفحص الرابط وتحديد المزود والقدرات المدعومة.';
      responseEn = 'Ready to inspect the video URL and detect supported controls.';
    } else if (parsed.wantsLiveDisplay) {
      pushAction({
        id: `${taskId}_present_url`,
        tool: 'present_video_from_url',
        category: 'change_presentation',
        titleAr: 'عرض الفيديو من الرابط مباشرة',
        titleEn: 'Present Video from URL',
        descriptionAr: `استيراد وعرض الرابط على البروجكتور: ${parsed.extractedUrl}`,
        descriptionEn: `Import and present URL live on Projector: ${parsed.extractedUrl}`,
        payload: { url: parsed.extractedUrl },
        confidence: parsed.confidence,
      });
      responseAr = 'جاهز لتحليل الرابط وعرض الفيديو على البروجكتور بعد التأكيد.';
      responseEn = 'Ready to prepare and present the video on the Projector.';
    } else {
      pushAction({
        id: `${taskId}_prepare_url`,
        tool: 'prepare_video_from_url',
        category: 'open_files',
        titleAr: 'تجهيز الفيديو في المعاينة',
        titleEn: 'Prepare Video in Preview',
        descriptionAr: `تحليل الرابط وتجهيزه في شاشة المعاينة: ${parsed.extractedUrl}`,
        descriptionEn: `Analyze and load video into Preview: ${parsed.extractedUrl}`,
        payload: { url: parsed.extractedUrl },
        confidence: parsed.confidence,
      });
      responseAr = 'جاهز لتجهيز الفيديو من الرابط في شاشة المعاينة.';
      responseEn = 'Ready to prepare the video URL in Preview.';
    }
  } else if (parsed.kind === 'video_playback_status') {
    pushAction({
      id: `${taskId}_video_status`,
      tool: 'get_video_playback_state',
      category: 'read_documents',
      titleAr: 'قراءة حالة تشغيل الفيديو',
      titleEn: 'Read Video Playback State',
      descriptionAr: 'معرفة الوقت الحالي والمدة والحالة ومستوى الصوت والسرعة.',
      descriptionEn: 'Check active video time, duration, state, volume, and speed.',
      payload: {},
      confidence: parsed.confidence,
    });
    responseAr = 'جاري قراءة حالة الفيديو النشط.';
    responseEn = 'Checking active video playback status.';
  } else if (parsed.kind === 'media_playback_control') {
    const summary = getVideoPlaybackStateSummary();
    if (!summary.hasActiveMedia && parsed.mediaTarget !== 'hymn') {
      responseAr = 'لا يوجد فيديو نشط أو مُجهز حالياً. أرسل رابط الفيديو أو اختر فيديو من المكتبة أولاً.';
      responseEn = 'No active or prepared video is loaded right now. Share a video URL or select one from the Library first.';
    } else {
      const cat = contextUsed.activeItemType === 'audio' ? 'play_audio' : 'play_video';
      const actionPayload: Record<string, unknown> = {};
      let titleAr = 'التحكم في الفيديو';
      let titleEn = 'Control Video';
      if (parsed.mediaAction === 'stop') {
        actionPayload.stop = true;
        titleAr = 'إيقاف الفيديو بالكامل';
        titleEn = 'Stop Video';
      } else if (parsed.mediaAction === 'replay') {
        actionPayload.replay = true;
        titleAr = 'إعادة تشغيل الفيديو';
        titleEn = 'Replay Video';
      } else if (parsed.mediaAction === 'seek') {
        if (typeof parsed.seekDeltaSec === 'number') actionPayload.seekDeltaSec = parsed.seekDeltaSec;
        if (typeof parsed.seekToSec === 'number') actionPayload.seekToSec = parsed.seekToSec;
        if (typeof parsed.seekPercent === 'number') actionPayload.seekPercent = parsed.seekPercent;
        titleAr = 'الانتقال داخل الخط الزمني للفيديو';
        titleEn = 'Seek Video Timeline';
      } else if (parsed.mediaAction === 'mute') {
        actionPayload.muted = true;
        titleAr = 'كتم صوت الفيديو';
        titleEn = 'Mute Video';
      } else if (parsed.mediaAction === 'unmute') {
        actionPayload.muted = false;
        titleAr = 'إلغاء كتم صوت الفيديو';
        titleEn = 'Unmute Video';
      } else if (parsed.mediaAction === 'volume') {
        if (typeof parsed.volumeLevel === 'number') actionPayload.volume = parsed.volumeLevel;
        if (typeof parsed.volumeDelta === 'number') actionPayload.volumeDelta = parsed.volumeDelta;
        titleAr = 'تعديل مستوى صوت الفيديو';
        titleEn = 'Adjust Video Volume';
      } else if (parsed.mediaAction === 'speed') {
        if (typeof parsed.playbackRate === 'number') actionPayload.playbackRate = parsed.playbackRate;
        if (parsed.speedDelta) actionPayload.speedDelta = parsed.speedDelta;
        titleAr = 'تغيير سرعة تشغيل الفيديو';
        titleEn = 'Change Playback Speed';
      } else {
        actionPayload.playing = parsed.mediaAction !== 'pause';
        titleAr = parsed.mediaAction === 'pause' ? 'إيقاف التشغيل مؤقتاً' : 'تشغيل الوسائط';
        titleEn = parsed.mediaAction === 'pause' ? 'Pause Playback' : 'Play Media';
      }
      pushAction({
        id: `${taskId}_media_ctrl`,
        tool: 'control_media_playback',
        category: cat,
        titleAr,
        titleEn,
        descriptionAr: `تطبيق أمر "${titleAr}" على الفيديو النشط "${summary.activeTitle || 'Media'}"`,
        descriptionEn: `Apply "${titleEn}" to active video "${summary.activeTitle || 'Media'}"`,
        payload: actionPayload,
        confidence: parsed.confidence,
      });
      responseAr = `تم تجهيز أمر: ${titleAr}.`;
      responseEn = `Prepared command: ${titleEn}.`;
    }
  } else if (parsed.kind === 'change_background') {
    pushAction({
      id: `${taskId}_bg`,
      tool: 'change_background_theme',
      category: 'change_background',
      titleAr: 'تغيير خلفية وثيم العرض',
      titleEn: 'Update Background Theme',
      descriptionAr: 'تطبيق ثيم cinematic_worship على البروجكتور',
      descriptionEn: 'Apply cinematic_worship projector theme preset',
      payload: { themePreset: 'cinematic_worship' },
      confidence: parsed.confidence,
    });
    responseAr = 'جاهز لتغيير خلفية العرض.';
    responseEn = 'Ready to update background theme.';
  } else if (parsed.kind === 'stage_timer_control') {
    pushAction({
      id: `${taskId}_stage_timer`,
      tool: 'control_stage_display',
      category: 'change_presentation',
      titleAr:
        parsed.timerAction === 'pause'
          ? 'إيقاف مؤقت شاشة المسرح'
          : parsed.timerAction === 'reset'
          ? 'تصفير مؤقت شاشة المسرح'
          : `تشغيل مؤقت المسرح${parsed.timerMinutes ? ` (${parsed.timerMinutes} دقيقة)` : ''}`,
      titleEn:
        parsed.timerAction === 'pause'
          ? 'Pause Stage Timer'
          : parsed.timerAction === 'reset'
          ? 'Reset Stage Timer'
          : `Start Stage Timer${parsed.timerMinutes ? ` (${parsed.timerMinutes}m)` : ''}`,
      descriptionAr: 'تحديث مؤقت المتحدث على شاشة المسرح (/stage) فقط دون التأثير على الجمهور',
      descriptionEn: 'Update Stage Display countdown timer cleanly',
      payload: {
        timerAction: parsed.timerAction || 'start',
        durationMinutes: parsed.timerMinutes,
      },
      confidence: parsed.confidence,
    });
    responseAr = 'تم تجهيز أمر التحكم في مؤقت شاشة المسرح.';
    responseEn = 'Prepared Stage Display timer action.';
  } else if (parsed.kind === 'reports_request') {
    pushAction({
      id: `${taskId}_reports`,
      tool: 'get_analytics_report',
      category: 'read_documents',
      titleAr: 'جلب تقارير وإحصائيات استخدام الكنيسة',
      titleEn: 'Fetch Church Usage Analytics Report',
      descriptionAr: 'استعراض أكثر الترانيم والآيات والخدمات من قاعدة البيانات',
      descriptionEn: 'Load real SQLite analytics across services, hymns, and Bible',
      payload: {},
      confidence: parsed.confidence,
    });
    responseAr = 'جاهز لجلب تقارير وإحصائيات الخدمة من SQLite.';
    responseEn = 'Ready to load live SQLite analytics report.';
  } else if (parsed.kind === 'backup_request') {
    pushAction({
      id: `${taskId}_backup_snap`,
      tool: 'prepare_backup_snapshot',
      category: 'edit_service_plans',
      titleAr: 'إنشاء لقطة نسخة احتياطية آمنة محلياً',
      titleEn: 'Create Local Backup Snapshot',
      descriptionAr: 'تصدير وحفظ نسخة احتياطية كاملة في data/backups بدون أي مساس بالبيانات',
      descriptionEn: 'Generate local SHA-256 verified backup snapshot',
      payload: {},
      confidence: parsed.confidence,
    });
    responseAr = 'جاهز لإنشاء لقطة نسخة احتياطية محلية آمنة.';
    responseEn = 'Ready to create a verified local backup snapshot.';
  } else if (parsed.kind === 'template_request') {
    const templates = listPresentationTemplates();
    const normQ = normalizeArabicRich(parsed.cleanSearchText);
    const matched =
      templates.find(
        (t) =>
          normalizeArabicRich(t.name).includes(normQ) ||
          normalizeArabicRich(t.category).includes(normQ)
      ) || templates[0];
    if (matched) {
      pushAction({
        id: `${taskId}_apply_tpl`,
        tool: 'apply_presentation_template',
        category: 'change_background',
        titleAr: `تطبيق قالب "${matched.name}"`,
        titleEn: `Apply Template "${matched.name}"`,
        descriptionAr: `تحديث الخطوط والألوان والخلفية على الشاشة المباشرة`,
        descriptionEn: `Apply typography, alignment, and palette to Live output`,
        payload: { templateId: matched.id, query: parsed.cleanSearchText },
        confidence: parsed.confidence,
      });
      responseAr = `تم اختيار القالب **"${matched.name}"** وجاهز للتطبيق.`;
      responseEn = `Selected presentation template **"${matched.name}"**.`;
    } else {
      responseAr = 'لا توجد قوالب متاحة حالياً.';
      responseEn = 'No presentation templates available.';
    }
  } else if (parsed.kind === 'calendar_request') {
    const title = parsed.cleanSearchText || 'اجتماع الكنيسة';
    const isList = /(اعرض|افتح|القادمه|مواعيد|upcoming|show|list)/i.test(query) && !/(اضف|ضيف|انشئ|سجل|add|create|schedule)/i.test(query);
    pushAction({
      id: `${taskId}_cal`,
      tool: 'manage_calendar',
      category: 'edit_service_plans',
      titleAr: isList ? 'عرض الفعاليات القادمة من التقويم' : `إضافة حدث "${title}" لتقويم الكنيسة`,
      titleEn: isList ? 'List Upcoming Calendar Events' : `Add Calendar Event "${title}"`,
      descriptionAr: isList ? 'قراءة الأحداث المجدولة من قاعدة البيانات' : 'حفظ الموعد في تقويم الكنيسة',
      descriptionEn: isList ? 'Read scheduled events from SQLite' : 'Save event to Church Calendar',
      payload: isList ? { operation: 'list', query: parsed.cleanSearchText } : { operation: 'create', title },
      confidence: parsed.confidence,
    });
    responseAr = isList ? 'جاهز لاستعراض مواعيد تقويم الكنيسة.' : `جاهز لإضافة الحدث **"${title}"** للتقويم.`;
    responseEn = isList ? 'Ready to list Church Calendar events.' : `Ready to add **"${title}"** to Church Calendar.`;
  } else if (parsed.kind === 'announcement_request') {
    const title = parsed.cleanSearchText.slice(0, 60) || 'إعلان هام';
    const qAnn = normalizeArabicRich(parsed.cleanSearchText);
    const existing = listAnnouncements().find(
      (a) => qAnn && (normalizeArabicRich(a.title).includes(qAnn) || normalizeArabicRich(a.body).includes(qAnn))
    );
    if (existing && parsed.wantsLiveDisplay) {
      pushAction({
        id: `${taskId}_ann_present`,
        tool: 'manage_announcements',
        category: 'change_presentation',
        titleAr: `عرض الإعلان "${existing.title}" على الشاشة`,
        titleEn: `Present Announcement "${existing.title}"`,
        descriptionAr: existing.body.slice(0, 90),
        descriptionEn: existing.body.slice(0, 90),
        payload: { operation: 'present', id: existing.id },
        confidence: parsed.confidence,
      });
      responseAr = `تم العثور على الإعلان **"${existing.title}"** وجاهز للبث.`;
      responseEn = `Found announcement **"${existing.title}"** ready to present.`;
    } else {
      pushAction({
        id: `${taskId}_ann_create`,
        tool: 'manage_announcements',
        category: 'create_presentations',
        titleAr: `إنشاء إعلان: ${title}`,
        titleEn: `Create Announcement: ${title}`,
        descriptionAr: parsed.wantsLiveDisplay ? 'حفظ وبث الإعلان مباشرة' : 'حفظ الإعلان وتجهيزه في المعاينة',
        descriptionEn: parsed.wantsLiveDisplay ? 'Save and present announcement Live' : 'Save and preview announcement',
        payload: { operation: 'create', title, body: parsed.cleanSearchText, presentLive: parsed.wantsLiveDisplay },
        confidence: parsed.confidence,
      });
      responseAr = `جاهز لإنشاء إعلان **"${title}"**.`;
      responseEn = `Ready to create announcement **"${title}"**.`;
    }
  }

  // CASE E: Bible Reference (including misspelled / Egyptian Arabic numbers like "مرااث ارميه 5" & "افتح المزمور تلاته وعشرين")
  else if (parsed.kind === 'bible_reference') {
    const lookup = resolveBibleQuerySmart(query, translation);
    if (lookup && lookup.verses.length > 0) {
      const bookLabel = translation === 'SVD' ? lookup.book.name_ar : lookup.book.name_en;
      const refTitle = `${bookLabel} ${lookup.chapter}${lookup.isFullChapter ? '' : `:${lookup.verseStart}`}`;

      candidates.push({
        id: `bible-${lookup.book.code}-${lookup.chapter}`,
        kind: 'bible',
        title: refTitle,
        subtitle: `${lookup.book.name_en} · ${lookup.verses.length} آية (${lookup.matchReason})`,
        snippet: lookup.verses[0].text,
        confidence: lookup.confidence,
        matchReason: lookup.matchReason,
        refData: { bookCode: lookup.book.code, chapter: lookup.chapter, verseStart: lookup.verseStart, verseEnd: lookup.verseEnd },
      });
      for (const alt of lookup.alternatives) {
        candidates.push({
          id: `bible-alt-${alt.book.code}`,
          kind: 'bible',
          title: `${alt.book.name_ar} (${alt.book.name_en})`,
          subtitle: `بديل مقترح · ${alt.matchReason}`,
          confidence: alt.confidence,
          matchReason: alt.matchReason,
          refData: { bookCode: alt.book.code, chapter: lookup.chapter },
        });
      }

      activityFeed.push({
        id: `step_bible_${Date.now()}`,
        phase: 'search',
        labelAr: `مطابقة الشاهد: ${refTitle} (ثقة ${Math.round(lookup.confidence * 100)}%)`,
        labelEn: `Resolved reference: ${lookup.book.name_en} ${lookup.chapter} (${Math.round(lookup.confidence * 100)}%)`,
        detailAr: `عدد الآيات المسترجعة من SQLite: ${lookup.verses.length}`,
        detailEn: `Retrieved ${lookup.verses.length} real verses from SQLite`,
        timestamp: nowIso(),
        status: 'success',
      });

      pushAction({
        id: `${taskId}_search_bible`,
        tool: 'search_bible',
        category: 'search_bible',
        titleAr: `استرجاع نص ${refTitle}`,
        titleEn: `Fetch ${lookup.book.name_en} ${lookup.chapter}`,
        descriptionAr: `قراءة ${lookup.verses.length} آية من الترجمة المحلية (${translation})`,
        descriptionEn: `Load ${lookup.verses.length} verses locally (${translation})`,
        payload: { query, translation, bookCode: lookup.book.code, chapter: lookup.chapter },
        confidence: lookup.confidence,
        candidates,
      });

      pushAction({
        id: `${taskId}_preview_bible`,
        tool: 'open_bible_chapter',
        category: 'open_files',
        titleAr: `فتح ${refTitle} في شاشة المعاينة`,
        titleEn: `Open ${lookup.book.name_en} ${lookup.chapter} in Preview`,
        descriptionAr: 'تجهيز الآيات للمراجعة قبل البث على شاشة الجمهور',
        descriptionEn: 'Load passage into operator Preview deck',
        payload: {
          translation,
          bookCode: lookup.book.code,
          chapter: lookup.chapter,
          ...(lookup.isFullChapter ? {} : { verseStart: lookup.verseStart, verseEnd: lookup.verseEnd }),
        },
        confidence: lookup.confidence,
      });

      pushAction({
        id: `${taskId}_display_bible`,
        tool: 'display_bible',
        category: 'display_bible',
        titleAr: `عرض ${refTitle} على شاشة الجمهور`,
        titleEn: `Display ${lookup.book.name_en} ${lookup.chapter} Live`,
        descriptionAr: 'إرسال الشاهد مباشرة إلى شاشة البروجكتور (SHOWSCREEN)',
        descriptionEn: 'Send passage live to audience display',
        payload: {
          translation,
          bookCode: lookup.book.code,
          chapter: lookup.chapter,
          fullChapter: lookup.isFullChapter,
          verseStart: lookup.verseStart,
          verseEnd: lookup.verseEnd,
        },
        confidence: lookup.confidence,
      });

      if (parsed.wantsAddToPlaylist) {
        pushAction({
          id: `${taskId}_pl_bible`,
          tool: 'add_to_service_playlist',
          category: 'add_service_playlist',
          titleAr: `إضافة ${refTitle} لقائمة الخدمة`,
          titleEn: `Queue ${lookup.book.name_en} ${lookup.chapter}`,
          descriptionAr: 'إدراج الشاهد في قائمة برنامج الاجتماع',
          descriptionEn: 'Append Bible reading to service order',
          payload: {
            itemType: 'bible',
            title: refTitle,
            subtitle: translation,
            bibleRef: {
              translation,
              bookCode: lookup.book.code,
              chapter: lookup.chapter,
              verseStart: lookup.verseStart,
              verseEnd: lookup.isFullChapter ? lookup.verses[lookup.verses.length - 1].verse : (lookup.verseEnd || lookup.verseStart),
              groupSize: 1,
            },
          },
          confidence: lookup.confidence,
        });
      }

      responseAr = `تم التعرف على الشاهد الكتابي: **${refTitle}** (${lookup.verses.length} آية) بنسبة ثقة ${Math.round(lookup.confidence * 100)}%.`;
      responseEn = `Resolved Scripture reference: **${lookup.book.name_en} ${lookup.chapter}** (${lookup.verses.length} verses, ${Math.round(lookup.confidence * 100)}% confidence).`;
    } else {
      // Fallback to text search
      const textHits = searchBibleSmart(query, translation, 5);
      for (const hit of textHits) {
        candidates.push({
          id: `bible-v-${hit.verse.id}`,
          kind: 'bible',
          title: `${hit.verse.book_name_ar || hit.verse.book_code} ${hit.verse.chapter}:${hit.verse.verse}`,
          subtitle: hit.verse.book_name_en,
          snippet: hit.verse.text,
          confidence: hit.confidence,
          matchReason: hit.matchType,
          refData: { bookCode: hit.verse.book_code, chapter: hit.verse.chapter, verse: hit.verse.verse },
        });
      }
      pushAction({
        id: `${taskId}_search_bible_fb`,
        tool: 'search_bible',
        category: 'search_bible',
        titleAr: `بحث نصي في الكتاب المقدس عن "${query}"`,
        titleEn: `Text search Bible for "${query}"`,
        descriptionAr: 'البحث بالكلمات داخل الترجمة المحلية',
        descriptionEn: 'Search Bible verses locally by text',
        payload: { query, translation },
        confidence: textHits[0]?.confidence || 0.5,
        candidates,
      });
      responseAr =
        textHits.length > 0
          ? `تم العثور على ${textHits.length} آية قريبة لطلبك.`
          : `لم يتم العثور على سفر أو آية مطابقة لـ "${query}" في القاعدة المحلية.`;
      responseEn =
        textHits.length > 0
          ? `Found ${textHits.length} matching Bible verses.`
          : `No matching Bible reference or verse found locally for "${query}".`;
    }
  }

  // CASE F: Verse by Quote / Fragment ("هات الآية اللي بتقول الرب راعي فلا يعوزني شيء")
  else if (parsed.kind === 'verse_fragment') {
    const hits = searchBibleSmart(parsed.cleanSearchText, translation, 6);
    for (const h of hits) {
      candidates.push({
        id: `verse-${h.verse.id}`,
        kind: 'bible',
        title: `${h.verse.book_name_ar || h.verse.book_code} ${h.verse.chapter}:${h.verse.verse}`,
        subtitle: `${h.verse.book_name_en} (${translation})`,
        snippet: h.verse.text,
        confidence: h.confidence,
        matchReason: h.matchType,
        refData: { bookCode: h.verse.book_code, chapter: h.verse.chapter, verse: h.verse.verse },
      });
    }

    activityFeed.push({
      id: `step_vf_${Date.now()}`,
      phase: 'search',
      labelAr: hits.length > 0 ? `تمت مطابقة الآية: ${candidates[0].title}` : 'لم يتم العثور على آية مطابقة بالنص',
      labelEn: hits.length > 0 ? `Matched verse: ${candidates[0].title}` : 'No exact verse fragment matched',
      timestamp: nowIso(),
      status: hits.length > 0 ? 'success' : 'warning',
    });

    pushAction({
      id: `${taskId}_vf_search`,
      tool: 'search_bible',
      category: 'search_bible',
      titleAr: `البحث عن الآية: "${parsed.cleanSearchText}"`,
      titleEn: `Search verse fragment: "${parsed.cleanSearchText}"`,
      descriptionAr: hits.length > 0 ? `أقرب نتيجة: ${candidates[0].title}` : 'لم تتوفر نتيجة مطابقة',
      descriptionEn: hits.length > 0 ? `Top hit: ${candidates[0].title}` : 'No matching verse found',
      payload: { query: parsed.cleanSearchText, translation },
      confidence: hits[0]?.confidence || 0.4,
      candidates,
    });

    if (hits[0]) {
      const v = hits[0].verse;
      const refTitle = `${v.book_name_ar || v.book_code} ${v.chapter}:${v.verse}`;
      pushAction({
        id: `${taskId}_vf_preview`,
        tool: 'open_bible_chapter',
        category: 'open_files',
        titleAr: `فتح ${refTitle} في المعاينة`,
        titleEn: `Preview ${v.book_name_en} ${v.chapter}:${v.verse}`,
        descriptionAr: v.text.slice(0, 100),
        descriptionEn: v.text.slice(0, 100),
        payload: { translation, bookCode: v.book_code, chapter: v.chapter, verseStart: v.verse, verseEnd: v.verse },
        confidence: hits[0].confidence,
      });
      pushAction({
        id: `${taskId}_vf_display`,
        tool: 'display_bible',
        category: 'display_bible',
        titleAr: `عرض ${refTitle} على شاشة الجمهور`,
        titleEn: `Display ${v.book_name_en} ${v.chapter}:${v.verse} Live`,
        descriptionAr: v.text.slice(0, 100),
        descriptionEn: v.text.slice(0, 100),
        payload: { translation, bookCode: v.book_code, chapter: v.chapter, verseStart: v.verse, verseEnd: v.verse },
        confidence: hits[0].confidence,
      });
      responseAr = `الآية المطابقة هي **${refTitle}**: «${v.text}»`;
      responseEn = `Matched **${v.book_name_en} ${v.chapter}:${v.verse}**: "${v.text}"`;
    } else {
      warnings.push(`No verse matching "${parsed.cleanSearchText}" was found in the local Bible database.`);
      responseAr = `لم يتم العثور على آية مطابقة للعبارة "${parsed.cleanSearchText}" في قاعدة البيانات المحلية (لم يتم تأليف أي نص).`;
      responseEn = `No local Bible verse matched "${parsed.cleanSearchText}" (no verse fabricated).`;
    }
  }

  // CASE G: Hymn Request by Name, Lyric Fragment, or Active Contextual Reference ("Play this hymn.")
  else if (parsed.kind === 'hymn_request') {
    if (parsed.isContextualDemonstrative) {
      const ctxHymnId =
        contextUsed.activeHymnId ||
        localSession.lastHymn?.hymnId ||
        (() => {
          const c = sessionCtx?.lastCandidates?.find((item) => item.kind === 'hymn');
          return c?.refData?.hymnId ? Number(c.refData.hymnId) : undefined;
        })();
      const activeOnline = sessionCtx?.activeOnlineHymn || getActiveUniversalResult();

      if (ctxHymnId) {
        const localHymn = getHymnById(ctxHymnId);
        if (localHymn) {
          resolvedHymnForSession = { hymnId: localHymn.id, title: localHymn.title };
          candidates.push({
            id: `hymn-${localHymn.id}`,
            kind: 'hymn',
            title: localHymn.title,
            subtitle: `${localHymn.category} · active_context`,
            snippet: localHymn.slides?.[0]?.text_primary || localHymn.lyrics_ar || '',
            confidence: 0.96,
            matchReason: 'active_context',
            refData: { hymnId: localHymn.id },
          });
          pushAction({
            id: `${taskId}_hy_ctx_preview`,
            tool: 'open_hymn',
            category: 'open_files',
            titleAr: `فتح "${localHymn.title}" في المعاينة`,
            titleEn: `Preview "${localHymn.title}"`,
            descriptionAr: 'تجهيز الترنيمة المشار إليها في السياق الحالي',
            descriptionEn: 'Load referenced active/recent hymn in Preview',
            payload: { hymnId: localHymn.id },
            confidence: 0.96,
            candidates,
          });
          pushAction({
            id: `${taskId}_hy_ctx_display`,
            tool: 'display_hymn',
            category: 'display_hymns',
            titleAr: `عرض ترنيمة "${localHymn.title}" للجمهور`,
            titleEn: `Display "${localHymn.title}" Live`,
            descriptionAr: 'بث الترنيمة المحددة على شاشة الجمهور',
            descriptionEn: 'Present referenced hymn on audience screen',
            payload: { hymnId: localHymn.id },
            confidence: 0.96,
          });
          responseAr = `جاهز لتشغيل وعرض الترنيمة الحالية **"${localHymn.title}"**.`;
          responseEn = `Ready to play and display the referenced hymn **"${localHymn.title}"**.`;
        }
      } else if (activeOnline && (activeOnline.slides?.length || activeOnline.sourceUrl)) {
        pushAction({
          id: `${taskId}_hy_ctx_online`,
          tool: 'present_online_hymn',
          category: 'display_hymns',
          titleAr: `عرض "${activeOnline.title}" للجمهور`,
          titleEn: `Display "${activeOnline.title}" Live`,
          descriptionAr: 'تشغيل الترنيمة المفتوحة حالياً',
          descriptionEn: 'Present currently open online hymn',
          payload: { resultItem: activeOnline, target: 'live', maxLinesPerSlide: 4 },
          confidence: 0.94,
        });
        responseAr = `جاهز لعرض الترنيمة المفتوحة **"${activeOnline.title}"**.`;
        responseEn = `Ready to play **"${activeOnline.title}"**.`;
      } else {
        warnings.push('No active or recently referenced hymn is selected in session context.');
        responseAr = 'لا توجد ترنيمة محددة أو معروضة حالياً لتشغيلها — اكتب اسم الترنيمة أو جزءاً من كلماتها.';
        responseEn = 'No active or recent hymn is currently selected — please provide a hymn title or a line from its lyrics.';
      }
    } else {
    const hits = searchHymnsSmart(parsed.cleanSearchText, 6);
    for (const h of hits) {
      candidates.push({
        id: `hymn-${h.hymn.id}`,
        kind: 'hymn',
        title: h.hymn.title,
        subtitle: `${h.hymn.category} · ${h.matchReason}`,
        snippet: h.hymn.slides?.[0]?.text_primary || h.hymn.lyrics_ar || '',
        confidence: h.confidence,
        matchReason: h.matchReason,
        refData: { hymnId: h.hymn.id },
      });
    }

    activityFeed.push({
      id: `step_hy_${Date.now()}`,
      phase: 'search',
      labelAr: hits.length > 0 ? `تم العثور على ${hits.length} ترنيمة مطابقة` : `لم يتم العثور على ترنيمة مطابقة لـ "${parsed.cleanSearchText}"`,
      labelEn: hits.length > 0 ? `Found ${hits.length} matching hymn(s)` : `No hymn matched "${parsed.cleanSearchText}"`,
      timestamp: nowIso(),
      status: hits.length > 0 ? 'success' : 'warning',
    });

    pushAction({
      id: `${taskId}_hy_search`,
      tool: 'search_hymns',
      category: 'search_hymns',
      titleAr: `البحث في الترانيم عن "${parsed.cleanSearchText}"`,
      titleEn: `Search hymns for "${parsed.cleanSearchText}"`,
      descriptionAr: hits.length > 0 ? `أقرب ترنيمة: ${hits[0].hymn.title}` : 'فحص جميع المقاطع والكلمات محلياً',
      descriptionEn: hits.length > 0 ? `Top match: ${hits[0].hymn.title}` : 'Checked all local hymn lyrics',
      payload: { query: parsed.cleanSearchText },
      confidence: hits[0]?.confidence || 0.35,
      candidates,
    });

    const isLyricQuote =
      /(?:اللي|التي|الي)\s*(?:بتقول|تقول|فيها|مطلعها|كلماتها)|that says|saying|with lyrics/i.test(query);
    const hasReliableMatch = Boolean(
      hits[0] &&
        (hits[0].matchType === 'exact' ||
          hits[0].matchReason === 'exact_lyric_phrase' ||
          hits[0].confidence >= (isLyricQuote ? 0.75 : 0.74))
    );

    if (hasReliableMatch && hits[0]) {
      const topHymn = hits[0].hymn;
      pushAction({
        id: `${taskId}_hy_preview`,
        tool: 'open_hymn',
        category: 'open_files',
        titleAr: `فتح "${topHymn.title}" في المعاينة`,
        titleEn: `Preview "${topHymn.title}"`,
        descriptionAr: `عرض شرائح الترنيمة (${topHymn.slides?.length || 1} شرائح) للمشغل`,
        descriptionEn: `Load ${topHymn.slides?.length || 1} slides into Preview`,
        payload: { hymnId: topHymn.id },
        confidence: hits[0].confidence,
      });
      pushAction({
        id: `${taskId}_hy_display`,
        tool: 'display_hymn',
        category: 'display_hymns',
        titleAr: `عرض ترنيمة "${topHymn.title}" للجمهور`,
        titleEn: `Display "${topHymn.title}" Live`,
        descriptionAr: 'بث كلمات الترنيمة على شاشة البروجكتور',
        descriptionEn: 'Send hymn slides to audience screen',
        payload: { hymnId: topHymn.id },
        confidence: hits[0].confidence,
      });
      pushAction({
        id: `${taskId}_hy_playlist`,
        tool: 'add_to_service_playlist',
        category: 'add_service_playlist',
        titleAr: `إضافة "${topHymn.title}" لقائمة الخدمة`,
        titleEn: `Add "${topHymn.title}" to Playlist`,
        descriptionAr: 'إدراج الترنيمة في ترتيب الاجتماع الحالي',
        descriptionEn: 'Add hymn cue to active service playlist',
        payload: {
          itemType: 'hymn',
          title: topHymn.title,
          subtitle: topHymn.category,
          hymnId: topHymn.id,
        },
        confidence: hits[0].confidence,
      });

      responseAr = `تم العثور على ترنيمة **"${topHymn.title}"** (ثقة ${Math.round(hits[0].confidence * 100)}%).`;
      responseEn = `Found hymn **"${topHymn.title}"** (${Math.round(hits[0].confidence * 100)}% confidence).`;
    } else {
      const allowOnline = params.allowOnlineHymnSearch !== false;
      warnings.push(`No hymn containing "${parsed.cleanSearchText}" exists in the local hymns SQLite database.`);
      responseAr = 'لم أجد هذه الترنيمة في مكتبة الترانيم المحلية. هل تريد البحث عنها عبر الإنترنت؟';
      responseEn = `I couldn't find "${parsed.cleanSearchText}" in the local hymn library. Would you like to search online?`;
      pushAction({
        id: `${taskId}_hy_online_suggest`,
        tool: 'search_hymns_online',
        category: 'search_hymns',
        titleAr: `البحث عبر الإنترنت عن "${parsed.cleanSearchText}"`,
        titleEn: `Search Online for "${parsed.cleanSearchText}"`,
        descriptionAr: allowOnline
          ? 'بحث مباشر في St-Takla و Tasbeha و Hymnal والمصادر المسيحية الموثوقة'
          : 'يتطلب تفعيل البحث عبر الإنترنت أو توفر اتصال نشط',
        descriptionEn: 'Search trusted online Arabic & Coptic hymn sources',
        payload: { query: parsed.cleanSearchText, language: 'all', allowOnline },
        requiresConfirmation: true,
        confidence: 0.85,
      });
    }
    }
  }

  // CASE H: Multi-Step Service Preparation ("جهز اجتماع عن الرجاء")
  else if (parsed.kind === 'service_preparation') {
    const topic = parsed.extractedTopic || parsed.cleanSearchText;
    const bibleHits = searchBibleSmart(topic, translation, 3);
    const hymnHits = searchHymnsSmart(topic, 3);
    const mediaUnified = runUnifiedSmartSearch({ query: topic, translation, limitPerSource: 3 });
    const mediaHits = mediaUnified.hits.filter((h) => h.sourceType === 'media' || h.sourceType === 'pptx_slide');

    for (const bh of bibleHits) {
      candidates.push({
        id: `prep-b-${bh.verse.id}`,
        kind: 'bible',
        title: `${bh.verse.book_name_ar || bh.verse.book_code} ${bh.verse.chapter}:${bh.verse.verse}`,
        subtitle: bh.verse.book_name_en,
        snippet: bh.verse.text,
        confidence: bh.confidence,
        matchReason: 'topic_scripture',
        refData: { verse: bh.verse },
      });
    }
    for (const hh of hymnHits) {
      candidates.push({
        id: `prep-h-${hh.hymn.id}`,
        kind: 'hymn',
        title: hh.hymn.title,
        subtitle: hh.hymn.category,
        snippet: hh.hymn.slides?.[0]?.text_primary || '',
        confidence: hh.confidence,
        matchReason: 'topic_hymn',
        refData: { hymnId: hh.hymn.id },
      });
    }

    activityFeed.push({
      id: `step_prep_${Date.now()}`,
      phase: 'search',
      labelAr: `تجميع مواد عن "${topic}": ${bibleHits.length} آيات، ${hymnHits.length} ترانيم، ${mediaHits.length} وسائط`,
      labelEn: `Gathered topic resources for "${topic}": ${bibleHits.length} verses, ${hymnHits.length} hymns, ${mediaHits.length} media`,
      timestamp: nowIso(),
      status: 'success',
    });

    pushAction({
      id: `${taskId}_prep_search_bible`,
      tool: 'search_bible',
      category: 'search_bible',
      titleAr: `البحث عن آيات حول "${topic}"`,
      titleEn: `Search Scripture on "${topic}"`,
      descriptionAr: bibleHits[0]
        ? `تم إيجاد ${bibleHits.length} شواهد (أبرزها ${bibleHits[0].verse.book_name_ar} ${bibleHits[0].verse.chapter}:${bibleHits[0].verse.verse})`
        : `فحص آيات الكتاب المقدس لموضوع "${topic}"`,
      descriptionEn: `Find Bible verses related to "${topic}"`,
      payload: { query: topic, translation },
      confidence: bibleHits[0]?.confidence || 0.7,
    });

    pushAction({
      id: `${taskId}_prep_search_hymns`,
      tool: 'search_hymns',
      category: 'search_hymns',
      titleAr: `البحث عن ترانيم عن "${topic}"`,
      titleEn: `Search Hymns on "${topic}"`,
      descriptionAr: hymnHits[0]
        ? `ترانيم مقترحة: ${hymnHits.map((h) => h.hymn.title).join('، ')}`
        : `فحص مكتبة الترانيم المحلية`,
      descriptionEn: `Find hymns matching theme "${topic}"`,
      payload: { query: topic },
      confidence: hymnHits[0]?.confidence || 0.7,
    });

    pushAction({
      id: `${taskId}_prep_slide`,
      tool: 'create_custom_presentation',
      category: 'create_presentations',
      titleAr: `إنشاء شريحة افتتاحية بعنوان "${topic}"`,
      titleEn: `Create Intro Slide for "${topic}"`,
      descriptionAr: 'تجهيز شريحة ترحيب وعنوان للاجتماع في المعاينة',
      descriptionEn: 'Prepare service title slide in Preview',
      payload: {
        target: 'preview',
        title: `اجتماع عن ${topic}`,
        subtitle: 'تشيرشلي — برنامج الخدمة',
        body: `موضوع الاجتماع: ${topic}`,
      },
      confidence: 0.88,
    });

    if (bibleHits[0]) {
      const v = bibleHits[0].verse;
      const vRef = `${v.book_name_ar || v.book_code} ${v.chapter}:${v.verse}`;
      pushAction({
        id: `${taskId}_prep_add_bible`,
        tool: 'add_to_service_playlist',
        category: 'add_service_playlist',
        titleAr: `إضافة آية الموضوع (${vRef}) لقائمة الخدمة`,
        titleEn: `Add Theme Verse (${v.book_name_en} ${v.chapter}:${v.verse}) to Playlist`,
        descriptionAr: v.text.slice(0, 90),
        descriptionEn: v.text.slice(0, 90),
        payload: {
          itemType: 'bible',
          title: vRef,
          subtitle: `موضوع: ${topic}`,
          bibleRef: {
            translation,
            bookCode: v.book_code,
            chapter: v.chapter,
            verseStart: v.verse,
            verseEnd: v.verse,
            groupSize: 1,
          },
        },
        confidence: bibleHits[0].confidence,
      });
    }

    if (hymnHits[0]) {
      pushAction({
        id: `${taskId}_prep_add_hymn`,
        tool: 'add_to_service_playlist',
        category: 'add_service_playlist',
        titleAr: `إضافة ترنيمة "${hymnHits[0].hymn.title}" لقائمة الخدمة`,
        titleEn: `Add Hymn "${hymnHits[0].hymn.title}" to Playlist`,
        descriptionAr: 'إدراج الترنيمة في برنامج الاجتماع',
        descriptionEn: 'Queue worship hymn in service order',
        payload: {
          itemType: 'hymn',
          title: hymnHits[0].hymn.title,
          subtitle: hymnHits[0].hymn.category,
          hymnId: hymnHits[0].hymn.id,
        },
        confidence: hymnHits[0].confidence,
      });
    }

    if (mediaHits[0]?.data.media) {
      const m = mediaHits[0].data.media;
      pushAction({
        id: `${taskId}_prep_add_media`,
        tool: 'add_to_service_playlist',
        category: 'add_service_playlist',
        titleAr: `إضافة ملف الوسائط "${m.title}" لقائمة الخدمة`,
        titleEn: `Add Media "${m.title}" to Playlist`,
        descriptionAr: m.media_type.toUpperCase(),
        descriptionEn: m.media_type.toUpperCase(),
        payload: {
          itemType: m.media_type === 'presentation' ? 'pptx' : m.media_type,
          title: m.title,
          subtitle: m.category,
          mediaId: m.id,
        },
        confidence: mediaHits[0].confidence,
      });
    }

    pushAction({
      id: `${taskId}_prep_save_plan`,
      tool: 'manage_service_planner',
      category: 'edit_service_plans',
      titleAr: `حفظ خطة الخدمة باسم "اجتماع عن ${topic}"`,
      titleEn: `Save Service Plan "Service: ${topic}"`,
      descriptionAr: 'حفظ ترتيب الاجتماع وبنوده في مخطط الخدمة (Service Planner)',
      descriptionEn: 'Persist structured service plan into SQLite Service Planner V2',
      payload: {
        operation: 'create',
        name: `اجتماع عن ${topic}`,
        theme_topic: topic,
        status: 'prepared',
        sections: [
          {
            id: `sec_open_${Date.now()}`,
            sectionType: 'opening',
            title: `افتتاح وترحيب: ${topic}`,
            durationSec: 300,
          },
          ...(bibleHits[0]
            ? [
                {
                  id: `sec_bible_${Date.now()}`,
                  sectionType: 'bible',
                  title: `${bibleHits[0].verse.book_name_ar || bibleHits[0].verse.book_code} ${bibleHits[0].verse.chapter}:${bibleHits[0].verse.verse}`,
                  durationSec: 480,
                },
              ]
            : []),
          ...(hymnHits[0]
            ? [
                {
                  id: `sec_hymn_${Date.now()}`,
                  sectionType: 'hymns',
                  title: hymnHits[0].hymn.title,
                  durationSec: 420,
                },
              ]
            : []),
          {
            id: `sec_sermon_${Date.now()}`,
            sectionType: 'sermon',
            title: `كلمة الاجتماع: ${topic}`,
            durationSec: 1500,
          },
        ],
      },
      confidence: 0.9,
    });

    responseAr = `تم إعداد خطة متكاملة لاجتماع عن **"${topic}"** (${bibleHits.length} آيات مقترحة و ${hymnHits.length} ترانيم) — راجع الخطوات أدناه أو نفّذها.`;
    responseEn = `Prepared a multi-step service plan for **"${topic}"** (${bibleHits.length} Bible verses, ${hymnHits.length} hymns).`;
  }

  // CASE H2: Sermon Preparation ("جهز عظة عن المحبة")
  else if (parsed.kind === 'sermon_preparation') {
    const topic = parsed.extractedTopic || parsed.cleanSearchText;
    const bibleHits = searchBibleSmart(topic, translation, 4);
    const hymnHits = searchHymnsSmart(topic, 3);

    for (const bh of bibleHits) {
      candidates.push({
        id: `sermon-b-${bh.verse.id}`,
        kind: 'bible',
        title: `${bh.verse.book_name_ar || bh.verse.book_code} ${bh.verse.chapter}:${bh.verse.verse}`,
        subtitle: `${bh.verse.book_name_en} (${translation})`,
        snippet: bh.verse.text,
        confidence: bh.confidence,
        matchReason: 'sermon_scripture',
        refData: { bookCode: bh.verse.book_code, chapter: bh.verse.chapter, verse: bh.verse.verse },
      });
    }
    for (const hh of hymnHits) {
      candidates.push({
        id: `sermon-h-${hh.hymn.id}`,
        kind: 'hymn',
        title: hh.hymn.title,
        subtitle: hh.hymn.category,
        snippet: hh.hymn.slides?.[0]?.text_primary || '',
        confidence: hh.confidence,
        matchReason: 'sermon_hymn',
        refData: { hymnId: hh.hymn.id },
      });
    }

    activityFeed.push({
      id: `step_sermon_${Date.now()}`,
      phase: 'search',
      labelAr: `إعداد هيكل عظة عن "${topic}": ${bibleHits.length} شواهد و ${hymnHits.length} ترانيم`,
      labelEn: `Prepared sermon outline on "${topic}": ${bibleHits.length} verses & ${hymnHits.length} hymns`,
      timestamp: nowIso(),
      status: 'success',
    });

    pushAction({
      id: `${taskId}_sermon_search_b`,
      tool: 'search_bible',
      category: 'search_bible',
      titleAr: `تجميع الشواهد الكتابية للعظة عن "${topic}"`,
      titleEn: `Gather Scripture for Sermon on "${topic}"`,
      descriptionAr: bibleHits[0]
        ? `أبرز شاهد: ${bibleHits[0].verse.book_name_ar} ${bibleHits[0].verse.chapter}:${bibleHits[0].verse.verse}`
        : `بحث الآيات المرتبطة بـ "${topic}"`,
      descriptionEn: `Retrieve supporting Bible passages locally`,
      payload: { query: topic, translation },
      confidence: bibleHits[0]?.confidence || 0.78,
    });

    pushAction({
      id: `${taskId}_sermon_build`,
      tool: 'prepare_sermon',
      category: 'create_presentations',
      titleAr: `توليد شرائح وملاحظات عظة "${topic}"`,
      titleEn: `Generate Sermon Deck & Stage Notes for "${topic}"`,
      descriptionAr: parsed.wantsLiveDisplay
        ? 'تجهيز هيكل العظة وعرضه على الشاشة + تحديث ملاحظات المسرح'
        : 'تجهيز شرائح العظة في المعاينة + إرسال المحاور لشاشة المسرح (/stage)',
      descriptionEn: 'Build sermon slides in Preview + update Stage speaker notes',
      payload: {
        topic,
        audience: parsed.targetAudience || '',
        translation,
        target: parsed.wantsLiveDisplay ? 'live' : 'preview',
      },
      confidence: 0.94,
    });

    if (bibleHits[0]) {
      const v = bibleHits[0].verse;
      const vRef = `${v.book_name_ar || v.book_code} ${v.chapter}:${v.verse}`;
      pushAction({
        id: `${taskId}_sermon_queue_v`,
        tool: 'add_to_service_playlist',
        category: 'add_service_playlist',
        titleAr: `إضافة شاهد العظة (${vRef}) للقائمة`,
        titleEn: `Queue Key Verse (${v.book_name_en} ${v.chapter}:${v.verse})`,
        descriptionAr: v.text.slice(0, 90),
        descriptionEn: v.text.slice(0, 90),
        payload: {
          itemType: 'bible',
          title: vRef,
          subtitle: `عظة: ${topic}`,
          bibleRef: { translation, bookCode: v.book_code, chapter: v.chapter, verseStart: v.verse, verseEnd: v.verse, groupSize: 1 },
        },
        confidence: bibleHits[0].confidence,
      });
    }

    if (hymnHits[0]) {
      pushAction({
        id: `${taskId}_sermon_queue_h`,
        tool: 'add_to_service_playlist',
        category: 'add_service_playlist',
        titleAr: `إضافة ترنيمة "${hymnHits[0].hymn.title}" بعد العظة`,
        titleEn: `Queue Closing Hymn "${hymnHits[0].hymn.title}"`,
        descriptionAr: hymnHits[0].hymn.category,
        descriptionEn: hymnHits[0].hymn.category,
        payload: { itemType: 'hymn', title: hymnHits[0].hymn.title, hymnId: hymnHits[0].hymn.id },
        confidence: hymnHits[0].confidence,
      });
    }

    responseAr = `تم إعداد مسودة عظة متكاملة عن **"${topic}"** تتضمن ${bibleHits.length} شواهد كتابية و ${hymnHits.length} ترانيم وملاحظات شاشة المسرح.`;
    responseEn = `Prepared a grounded sermon package on **"${topic}"** (${bibleHits.length} Bible verses, ${hymnHits.length} hymns, Stage notes).`;
  }

  // CASE H3: Multi-Slide Presentation Deck Generation ("اعمل عرض تقديمي عن الصليب من 5 شرائح")
  else if (parsed.kind === 'presentation_deck') {
    const topic = parsed.extractedTopic || parsed.cleanSearchText;
    const slideCount = parsed.slideCount || 5;
    const bibleHits = searchBibleSmart(topic, translation, 3);
    const hymnHits = searchHymnsSmart(topic, 2);

    for (const bh of bibleHits) {
      candidates.push({
        id: `deck-b-${bh.verse.id}`,
        kind: 'bible',
        title: `${bh.verse.book_name_ar || bh.verse.book_code} ${bh.verse.chapter}:${bh.verse.verse}`,
        subtitle: bh.verse.book_name_en,
        snippet: bh.verse.text,
        confidence: bh.confidence,
        matchReason: 'deck_source_verse',
        refData: { bookCode: bh.verse.book_code, chapter: bh.verse.chapter, verse: bh.verse.verse },
      });
    }

    pushAction({
      id: `${taskId}_gen_deck`,
      tool: 'create_presentation_deck',
      category: 'create_presentations',
      titleAr: `إنشاء عرض تقديمي عن "${topic}" (${slideCount} شرائح)`,
      titleEn: `Generate ${slideCount}-Slide Deck on "${topic}"`,
      descriptionAr: parsed.wantsLiveDisplay
        ? 'بناء الشرائح وعرضها مباشرة على البروجكتور'
        : 'بناء الشرائح وتجهيزها في شاشة المعاينة للمراجعة',
      descriptionEn: parsed.wantsLiveDisplay
        ? 'Generate multi-slide deck and display Live'
        : 'Generate multi-slide deck in Preview',
      payload: {
        topic,
        slideCount,
        translation,
        target: parsed.wantsLiveDisplay ? 'live' : 'preview',
      },
      confidence: 0.93,
      candidates,
    });

    responseAr = `تم تجهيز خطة لإنشاء عرض تقديمي من **${slideCount} شرائح** عن **"${topic}"** مدعوم بـ ${bibleHits.length} آيات و ${hymnHits.length} ترانيم محلية.`;
    responseEn = `Prepared a **${slideCount}-slide presentation deck** about **"${topic}"** grounded in ${bibleHits.length} verses and ${hymnHits.length} hymns.`;
  }

  // CASE I: Media / PPTX Request
  else if (parsed.kind === 'media_request') {
    const unified = runUnifiedSmartSearch({ query: parsed.cleanSearchText || query, translation, limitPerSource: 6 });
    const mediaHits = unified.hits.filter((h) => h.sourceType === 'media' || h.sourceType === 'pptx_slide');
    for (const mh of mediaHits) {
      candidates.push({
        id: mh.id,
        kind: 'media',
        title: mh.title,
        subtitle: mh.subtitle,
        snippet: mh.snippet,
        confidence: mh.confidence,
        matchReason: mh.matchType,
        refData: { mediaId: mh.data.media?.id, slideNumber: mh.data.slideNumber },
      });
    }
    pushAction({
      id: `${taskId}_media_search`,
      tool: 'search_media',
      category: 'search_media',
      titleAr: `البحث في الوسائط والعروض عن "${parsed.cleanSearchText}"`,
      titleEn: `Search media & PPTX for "${parsed.cleanSearchText}"`,
      descriptionAr: `${mediaHits.length} ملف/شريحة مطابقة`,
      descriptionEn: `${mediaHits.length} matching media/slide hit(s)`,
      payload: { query: parsed.cleanSearchText },
      confidence: mediaHits[0]?.confidence || 0.6,
      candidates,
    });

    if (mediaHits[0]?.data.media) {
      const m = mediaHits[0].data.media;
      const slideIdx = mediaHits[0].data.slideNumber ? mediaHits[0].data.slideNumber - 1 : 0;
      pushAction({
        id: `${taskId}_media_open`,
        tool: 'open_media_item',
        category: 'open_files',
        titleAr: `فتح "${m.title}" في المعاينة`,
        titleEn: `Open "${m.title}" in Preview`,
        descriptionAr: `تحميل الملف (${m.media_type}) في شاشة المعاينة`,
        descriptionEn: `Load ${m.media_type} into operator Preview`,
        payload: { mediaId: m.id, slideIndex: slideIdx },
        confidence: mediaHits[0].confidence,
      });
      if (parsed.wantsLiveDisplay) {
        pushAction({
          id: `${taskId}_media_disp`,
          tool: 'display_media',
          category: 'change_presentation',
          titleAr: `عرض "${m.title}" للجمهور`,
          titleEn: `Present "${m.title}" Live`,
          descriptionAr: 'بث الملف على شاشة الجمهور',
          descriptionEn: 'Send media to audience screen',
          payload: { mediaId: m.id, slideIndex: slideIdx },
          confidence: mediaHits[0].confidence,
        });
      }
      responseAr = `تم العثور على "${m.title}" (${m.media_type}).`;
      responseEn = `Found "${m.title}" (${m.media_type}).`;
    } else {
      responseAr = `لم يتم العثور على ملفات وسائط أو باوربوينت مطابقة لـ "${parsed.cleanSearchText}".`;
      responseEn = `No matching media or PPTX files found for "${parsed.cleanSearchText}".`;
    }
  }

  // CASE J: Create or Edit Custom Slide
  else if (parsed.kind === 'create_slide') {
    pushAction({
      id: `${taskId}_create_slide`,
      tool: 'create_custom_presentation',
      category: 'create_presentations',
      titleAr: `إنشاء شريحة جديدة: ${parsed.cleanSearchText}`,
      titleEn: `Create Custom Slide: ${parsed.cleanSearchText}`,
      descriptionAr: parsed.wantsLiveDisplay ? 'إنشاء وبث الشريحة مباشرة' : 'إنشاء الشريحة في المعاينة',
      descriptionEn: parsed.wantsLiveDisplay ? 'Create and present slide Live' : 'Create slide in Preview',
      payload: {
        target: parsed.wantsLiveDisplay ? 'live' : 'preview',
        title: parsed.cleanSearchText.slice(0, 60),
        body: parsed.cleanSearchText,
      },
      confidence: parsed.confidence,
    });
    responseAr = `تم تجهيز شريحة مخصصة جديدة.`;
    responseEn = `Prepared new custom slide.`;
  } else if (parsed.kind === 'edit_slide') {
    const newText = query.replace(/^(عدل الشريحه|تعديل نص الشريحه|غير نص الشريحه|edit slide|update slide text)\s*(الي|الى|to|:)?\s*/i, '').trim();
    pushAction({
      id: `${taskId}_edit_slide`,
      tool: 'edit_slide_content',
      category: 'edit_presentation_content',
      titleAr: 'تعديل نص الشريحة الحالية',
      titleEn: 'Edit Active Slide Text',
      descriptionAr: `تحديث النص إلى: "${newText}"`,
      descriptionEn: `Update slide body to "${newText}"`,
      payload: { scope: 'live', slideIndex: contextUsed.currentSlideIndex, body: newText || query },
      confidence: parsed.confidence,
    });
    responseAr = 'جاهز لتعديل نص الشريحة الحالية.';
    responseEn = 'Ready to edit active slide text.';
  }

  // CASE K: Delete Request (Strictly Requires Confirmation)
  else if (parsed.kind === 'delete_request') {
    const mediaList = listMediaItems({ q: parsed.cleanSearchText });
    if (mediaList[0]) {
      pushAction({
        id: `${taskId}_delete_media`,
        tool: 'delete_media_item',
        category: 'delete_files',
        titleAr: `حذف الملف "${mediaList[0].title}" (يتطلب تأكيداً)`,
        titleEn: `Delete "${mediaList[0].title}" (Requires Confirmation)`,
        descriptionAr: 'حذف دائم من مكتبة الوسائط والقرص',
        descriptionEn: 'Permanently delete media item',
        payload: { mediaId: mediaList[0].id },
        requiresConfirmation: true,
        confidence: 0.85,
      });
      responseAr = `تحذير: عملية حذف "${mediaList[0].title}" تتطلب تأكيداً يدوياً صريحاً من المشغل.`;
      responseEn = `Warning: deleting "${mediaList[0].title}" requires explicit operator confirmation.`;
    } else {
      responseAr = `لم يتم العثور على ملف باسم "${parsed.cleanSearchText}" لحذفه.`;
      responseEn = `No media item matching "${parsed.cleanSearchText}" was found.`;
    }
  }

  // CASE L0: Natural Small Talk, Grounded Churchly Knowledge & Open Questions (100% Offline-Safe)
  else if (parsed.kind === 'small_talk') {
    const isThanks = /(شكرا|متشكر|تسلم|يسلمو|thanks|thank you)/i.test(query);
    const isBye = /(باي|مع السلامه|bye|goodbye)/i.test(query);
    if (isThanks) {
      responseAr = 'العفو! أنا موجود دائماً محلياً لمساعدتك في الآيات، الترانيم، وإدارة العرض بدون إنترنت.';
      responseEn = "You're welcome! I'm always here offline to help with Bible passages, hymns, and live presentation controls.";
    } else if (isBye) {
      responseAr = 'مع السلامة! تقدر ترجع لي في أي وقت لإدارة العرض والخدمة محلياً.';
      responseEn = 'Goodbye! Come back anytime for offline service and presentation assistance.';
    } else {
      responseAr =
        'أهلاً بك! أنا مساعد تشيرشلي المحلي وأعمل بالكامل بدون إنترنت.\nتقدر تقولي مثلاً:\n• "افتحلي تكوين 5" أو "هات يوحنا 3:16"\n• "شغل ترنيمة عجيبة نعمة ربي"\n• "إزاي أفتح البروجكتور؟" أو "جهز عظة عن المحبة"';
      responseEn =
        'Hello! I am Churchly Offline AI, running 100% locally without internet.\nTry asking me:\n• "Open John 3" or "verse 16"\n• "Play hymn Amazing Grace"\n• "How do I open the projector?" or "Prepare a sermon on love"';
    }
  } else if (parsed.kind === 'churchly_help') {
    const kb = queryChurchlyKnowledge(query);
    responseAr = kb.answerAr;
    responseEn = kb.answerEn;
  } else if (parsed.kind === 'general_question') {
    const kb = queryChurchlyKnowledge(query);
    if (kb.matched && kb.score >= 0.7) {
      responseAr = kb.answerAr;
      responseEn = kb.answerEn;
    } else {
      const localLlm = getActiveVerifiedLocalLlm();
      if (localLlm) {
        const inferRes = await runLocalInference({
          model: localLlm,
          prompt: query,
          systemPrompt:
            'You are Churchly Local AI Assistant running strictly offline inside a church presentation app. Answer clearly and concisely in the user language. Do not invent Churchly features.',
          signal: params.signal,
        });
        if (inferRes.ok) {
          responseAr = inferRes.text;
          responseEn = inferRes.text;
        } else {
          warnings.push(inferRes.errorEn);
          responseAr = `تعذر تشغيل النموذج المحلي (${localLlm.name}): ${inferRes.errorAr}`;
          responseEn = `Local LLM (${localLlm.name}) failed: ${inferRes.errorEn}`;
        }
      } else {
        warnings.push('No verified local generative LLM weights installed; running deterministic Churchly NLU & SQLite engine.');
        responseAr =
          'هذا سؤال عام خارج نطاق أوامر الكتاب المقدس والترانيم وتشيرشلي. يعمل المساعد حالياً بمحرك الأوامر المحلي وقاعدة البيانات (بدون نموذج لغوي توليدي .gguf مثبت على الجهاز). يمكنك تثبيت نموذج محلي من الإعدادات، أو سؤالي عن أي آية أو ترنيمة أو خطوة داخل تشيرشلي.';
        responseEn =
          'This is a general open-ended question outside Bible, Hymns, and Churchly commands. The offline engine is running deterministic Arabic/English NLU & SQLite search with no installed local generative LLM weights (.gguf / Ollama). You can register a local model in Settings or ask me about Scripture, hymns, or Churchly controls.';
      }
    }
  }

  // CASE L: Unified Smart Search Fallback
  else {
    const unified = runUnifiedSmartSearch({ query, translation, limitPerSource: 4 });
    for (const h of unified.hits.slice(0, 6)) {
      candidates.push({
        id: h.id,
        kind: h.sourceType === 'pptx_slide' ? 'media' : h.sourceType === 'service_plan' ? 'plan' : h.sourceType,
        title: h.title,
        subtitle: h.subtitle,
        snippet: h.snippet,
        confidence: h.confidence,
        matchReason: h.matchType,
        refData: {},
      });
    }
    pushAction({
      id: `${taskId}_unified`,
      tool: 'search_unified',
      category: 'read_documents',
      titleAr: `بحث ذكي شامل عن "${query}"`,
      titleEn: `Unified Smart Search for "${query}"`,
      descriptionAr: `فحص الكتاب المقدس والترانيم والوسائط والـ PPTX (${unified.totalHits} نتيجة)`,
      descriptionEn: `Search Bible, Hymns, Media & PPTX (${unified.totalHits} hits)`,
      payload: { query, translation },
      confidence: unified.hits[0]?.confidence || 0.65,
      candidates,
    });
    responseAr =
      unified.totalHits > 0
        ? `تم العثور على ${unified.totalHits} نتيجة في مكتبة تشيرشلي المحلية.`
        : `لم يتم العثور على نتائج مطابقة لـ "${query}" في القاعدة المحلية.`;
    responseEn =
      unified.totalHits > 0
        ? `Found ${unified.totalHits} local results across Churchly.`
        : `No local matches found for "${query}".`;
  }

  // Persist structured conversational entities so multi-turn follow-ups work seamlessly offline
  try {
    if (!resolvedBibleRefForSession && candidates[0]?.kind === 'bible') {
      const ref = (candidates[0].refData || {}) as Record<string, unknown>;
      if (ref.bookCode && ref.chapter) {
        resolvedBibleRefForSession = {
          bookCode: String(ref.bookCode),
          chapter: Number(ref.chapter),
          verseStart: ref.verseStart ? Number(ref.verseStart) : ref.verse ? Number(ref.verse) : undefined,
          verseEnd: ref.verseEnd ? Number(ref.verseEnd) : ref.verseStart ? Number(ref.verseStart) : ref.verse ? Number(ref.verse) : undefined,
          translation,
        };
      }
    }
    if (!resolvedHymnForSession && candidates[0]?.kind === 'hymn') {
      const ref = (candidates[0].refData || {}) as Record<string, unknown>;
      if (ref.hymnId) {
        resolvedHymnForSession = { hymnId: Number(ref.hymnId), title: candidates[0].title };
      }
    }
    if (!resolvedMediaForSession && candidates[0]?.kind === 'media') {
      const ref = (candidates[0].refData || {}) as Record<string, unknown>;
      if (ref.mediaId) {
        resolvedMediaForSession = { mediaId: Number(ref.mediaId), title: candidates[0].title };
      }
    }
    updateConversationSessionState(sessionId, {
      lastQuery: query,
      lastIntent: parsed.kind,
      lastTopic: parsed.extractedTopic || localSession.lastTopic,
      ...(resolvedBibleRefForSession ? { lastBibleRef: resolvedBibleRefForSession } : {}),
      ...(resolvedHymnForSession ? { lastHymn: resolvedHymnForSession } : {}),
      ...(resolvedMediaForSession ? { lastMedia: resolvedMediaForSession } : {}),
      incrementTurn: true,
    });
  } catch {
    // Non-fatal if session persistence fails
  }

  const activeLocalLlm = getActiveVerifiedLocalLlm();

  activityFeed.push({
    id: `step_plan_${Date.now()}`,
    phase: 'plan',
    labelAr: `تم بناء خطة من ${actions.length} خطوة تنفيذية`,
    labelEn: `Built execution plan (${actions.length} step${actions.length === 1 ? '' : 's'})`,
    timestamp: nowIso(),
    status: actions.length > 0 ? 'success' : 'warning',
  });

  return {
    taskId,
    query,
    normalizedQuery: normalizeArabicRich(query),
    intent: parsed.kind,
    confidence: parsed.confidence,
    summaryAr: responseAr,
    summaryEn: responseEn,
    responseAr,
    responseEn,
    offlineOnly: true,
    providerUsed: 'offline',
    modelUsed: activeLocalLlm
      ? `${activeLocalLlm.name} (${activeLocalLlm.runtimeType}) + Churchly Local NLU`
      : 'Churchly Local NLU + Semantic SQLite Engine (v2)',
    roleUsed: roleKey,
    contextUsed,
    candidates,
    activityFeed,
    actions,
    warnings,
    createdAt: nowIso(),
  };
}

export async function executeAgentBatchV2(params: {
  actions: Array<Pick<AgentAction, 'id' | 'tool' | 'category' | 'payload'> & { taskId?: string }>;
  trigger: 'auto' | 'manual';
  confirmedDestructive?: boolean;
  roleKey?: AgentRoleKey;
  sessionId?: string | null;
}): Promise<{
  results: AgentExecutionResult[];
  state: PresentationState;
  permissions: AgentPermissionConfig;
}> {
  const results: AgentExecutionResult[] = [];
  for (const act of params.actions || []) {
    if (act.taskId && cancelledTasks.has(act.taskId)) {
      results.push({
        success: false,
        actionId: act.id,
        status: 'cancelled',
        category: act.category,
        resultSummary: 'تم إلغاء المهمة.',
        error: 'Task cancelled by operator',
        executedAt: new Date().toISOString(),
        durationMs: 0,
      });
      continue;
    }
    const res = await executeAgentActionV2({
      action: act,
      trigger: params.trigger,
      confirmedDestructive: params.confirmedDestructive,
      roleKey: params.roleKey,
      sessionId: params.sessionId,
    });
    results.push(res);
  }
  return {
    results,
    state: getState(),
    permissions: getPermissionsV2(),
  };
}
