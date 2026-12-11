// © 2026 Jonathan. All Rights Reserved.
import crypto from 'node:crypto';
import { getDb } from './db';
import {
  getChapterVerses,
  getVersesRange,
} from './bibleService';
import { getHymnById } from './hymnService';
import { deleteMediaItem, getMediaById, listMediaItems, updateMediaItem } from './mediaService';
import {
  addPlaylistCue,
  applyPresentationTemplateToLive,
  clearServicePlaylist,
  controlLiveVideo,
  controlStageTimer,
  editLiveSlideText,
  editPreviewSlideText,
  getPresentationHistory,
  getSetting,
  getState,
  goToSlideIndex,
  launchPreparedServicePlan,
  movePlaylistCue,
  navigateSlide,
  presentAnnouncementById,
  presentBibleVerses,
  presentCustomSlide,
  presentHymn,
  presentMediaItem,
  previewBibleVerses,
  previewCustomSlide,
  previewHymn,
  previewMediaItem,
  removePlaylistCue,
  restoreFullSnapshot,
  updatePresentationControls,
  updateSettings,
  updateStageDisplayState,
} from './presentationState';
import {
  createAnnouncement,
  createBackupSnapshot,
  createCalendarEvent,
  getChurchlyReports,
  listAnnouncements,
  listCalendarEvents,
  listPresentationTemplates,
  saveServicePlanV2,
} from './expansionService';
import {
  resolveBibleQuerySmart,
  runUnifiedSmartSearch,
  searchBibleSmart,
  searchHymnsSmart,
} from './smartSearchService';
import {
  AGENT_PERMISSION_DEFINITIONS,
  type AgentAction,
  type AgentActionStatus,
  type AgentActivityStep,
  type AgentCandidate,
  type AgentContextSnapshot,
  type AgentExecutionResult,
  type AgentPermissionCategory,
  type AgentPermissionConfig,
  type AgentPlan,
  type PermissionMode,
  type ServicePlanRecord,
} from '../src/shared/agentTypes';
import {
  normalizeArabicRich,
  parseNaturalAgentIntent,
} from '../src/shared/arabicNlu';
import type { BibleTranslationCode, PresentationState, ServicePlaylistItem, ThemePresetId } from '../src/shared/types';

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
  const plan = listServicePlans().find((p) => p.id === planId);
  if (!plan) throw new Error('Service plan not found');
  if (replaceExisting) {
    clearServicePlaylist();
  }
  let latest = getState();
  for (const cue of plan.items) {
    latest = addPlaylistCue({
      itemType: cue.itemType,
      title: cue.title,
      subtitle: cue.subtitle,
      hymnId: cue.hymnId,
      mediaId: cue.mediaId,
      bibleRef: cue.bibleRef,
      customSlide: cue.customSlide,
    });
  }
  return { plan, state: latest };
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

interface UndoSnapshot {
  id: string;
  label: string;
  stateSnapshot: {
    slides: PresentationState['slides'];
    currentSlideIndex: number;
    activeTitle: string;
    activeItemType: PresentationState['activeItemType'];
    activeHymnId?: number;
    activeMediaId?: number;
    activeBibleContext?: PresentationState['activeBibleContext'];
    isPresenting: boolean;
    isBlackScreen: boolean;
    isBlankScreen: boolean;
    isFrozen: boolean;
    preview: PresentationState['preview'];
    servicePlaylist: PresentationState['servicePlaylist'];
    theme: PresentationState['theme'];
    videoControl: PresentationState['videoControl'];
  };
  createdAt: string;
}

const undoSnapshots = new Map<string, UndoSnapshot>();

function createUndoSnapshot(label: string): string {
  const st = getState();
  const id = `undo_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  undoSnapshots.set(id, {
    id,
    label,
    stateSnapshot: {
      slides: [...st.slides],
      currentSlideIndex: st.currentSlideIndex,
      activeTitle: st.activeTitle,
      activeItemType: st.activeItemType,
      activeHymnId: st.activeHymnId,
      activeMediaId: st.activeMediaId,
      activeBibleContext: st.activeBibleContext ? { ...st.activeBibleContext } : undefined,
      isPresenting: st.isPresenting,
      isBlackScreen: st.isBlackScreen,
      isBlankScreen: st.isBlankScreen,
      isFrozen: st.isFrozen,
      preview: st.preview ? JSON.parse(JSON.stringify(st.preview)) : null,
      servicePlaylist: JSON.parse(JSON.stringify(st.servicePlaylist)),
      theme: { ...st.theme },
      videoControl: { ...st.videoControl },
    },
    createdAt: new Date().toISOString(),
  });
  if (undoSnapshots.size > 40) {
    const oldest = undoSnapshots.keys().next().value;
    if (oldest) undoSnapshots.delete(oldest);
  }
  return id;
}

export function undoAgentAction(undoId: string): { success: boolean; label: string; state: PresentationState } {
  const snap = undoSnapshots.get(undoId);
  if (!snap) {
    throw new Error('Undo snapshot expired or not found');
  }
  const nextState = restoreFullSnapshot(snap.stateSnapshot);
  undoSnapshots.delete(undoId);
  return { success: true, label: snap.label, state: nextState };
}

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
}): Promise<AgentExecutionResult> {
  const startedAt = Date.now();
  const { action, trigger, confirmedDestructive } = params;

  if (action.taskId && cancelledTasks.has(action.taskId)) {
    return {
      success: false,
      actionId: action.id,
      status: 'cancelled',
      category: action.category,
      resultSummary: 'Cancelled by operator.',
      error: 'Task was cancelled before execution.',
      executedAt: new Date().toISOString(),
      durationMs: Date.now() - startedAt,
    };
  }

  // Duplicate execution lock
  if (inFlightActions.has(action.id)) {
    return {
      success: false,
      actionId: action.id,
      status: 'failed',
      category: action.category,
      resultSummary: 'Duplicate execution prevented.',
      error: 'Action is already executing.',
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

  inFlightActions.add(action.id);
  const payload = action.payload || {};
  let undoId: string | undefined;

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
        undoId = createUndoSnapshot(`Preview ${bookCode} ${chapter}`);
        previewBibleVerses(verses, translation, Number(payload.groupSize || 1));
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
        undoId = createUndoSnapshot(`Display ${bookCode} ${chapter}`);
        presentBibleVerses(verses, translation, {
          groupSize: Number(payload.groupSize || 1),
          sourceTrigger: 'agent-v2',
        });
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
        undoId = createUndoSnapshot(`Preview hymn ${hymn.title}`);
        previewHymn(hymn, Number(payload.slideIndex || 0));
        resultSummary = `تم تحميل ترنيمة "${hymn.title}" في شاشة المعاينة.`;
        data = { hymnId: hymn.id, title: hymn.title };
        break;
      }

      case 'display_hymn': {
        const hymnId = Number(payload.hymnId);
        const hymn = getHymnById(hymnId);
        if (!hymn) throw new Error('Hymn not found in local SQLite library');
        undoId = createUndoSnapshot(`Display hymn ${hymn.title}`);
        presentHymn(hymn, Number(payload.slideIndex || 0), 'agent-v2');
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
        undoId = createUndoSnapshot(`Preview media ${item.title}`);
        previewMediaItem(item, Number(payload.slideIndex || 0));
        resultSummary = `تم فتح "${item.title}" في المعاينة.`;
        data = { mediaId: item.id, title: item.title };
        break;
      }

      case 'display_media': {
        const mediaId = Number(payload.mediaId);
        const item = getMediaById(mediaId);
        if (!item) throw new Error('Media item not found');
        undoId = createUndoSnapshot(`Display media ${item.title}`);
        presentMediaItem(item, Number(payload.slideIndex || 0), 'agent-v2');
        resultSummary = `تم عرض "${item.title}" على شاشة الجمهور.`;
        data = { mediaId: item.id, activeTitle: item.title };
        break;
      }

      case 'control_media_playback': {
        undoId = createUndoSnapshot('Media playback control');
        controlLiveVideo({
          playing: typeof payload.playing === 'boolean' ? payload.playing : undefined,
          seekToSec: typeof payload.seekToSec === 'number' ? payload.seekToSec : undefined,
          muted: typeof payload.muted === 'boolean' ? payload.muted : undefined,
        });
        resultSummary = payload.playing === false ? 'تم إيقاف تشغيل الوسائط مؤقتاً.' : 'تم تشغيل الوسائط المباشرة.';
        break;
      }

      case 'navigate_slide': {
        const delta = Number(payload.delta ?? 1);
        const beforeState = getState();
        undoId = createUndoSnapshot('Slide navigation');

        // If at the last slide of active deck and user says "اعرض اللي بعده" with a playlist item queued, advance seamlessly if requested or step slide
        if (delta > 0 && beforeState.currentSlideIndex >= beforeState.slides.length - 1 && beforeState.activeItemType !== 'bible') {
          const nextIdx = beforeState.servicePlaylist.findIndex(
            (c) =>
              (beforeState.activeHymnId && c.hymnId === beforeState.activeHymnId) ||
              (beforeState.activeMediaId && c.mediaId === beforeState.activeMediaId) ||
              normalizeArabicRich(c.title) === normalizeArabicRich(beforeState.activeTitle)
          );
          if (nextIdx >= 0 && nextIdx + 1 < beforeState.servicePlaylist.length) {
            const nextCue = beforeState.servicePlaylist[nextIdx + 1];
            const cueTitle = nextCue.title;
            if (nextCue.itemType === 'hymn' && nextCue.hymnId) {
              const h = getHymnById(nextCue.hymnId);
              if (h) presentHymn(h, 0, 'agent-v2-next-cue');
            } else if (nextCue.itemType === 'bible' && nextCue.bibleRef) {
              const vs = getVersesRange(
                nextCue.bibleRef.translation,
                nextCue.bibleRef.bookCode,
                nextCue.bibleRef.chapter,
                nextCue.bibleRef.verseStart,
                nextCue.bibleRef.verseEnd
              );
              if (vs.length > 0) presentBibleVerses(vs, nextCue.bibleRef.translation, { sourceTrigger: 'agent-v2-next-cue' });
            } else if (nextCue.mediaId) {
              const m = getMediaById(nextCue.mediaId);
              if (m) presentMediaItem(m, 0, 'agent-v2-next-cue');
            }
            resultSummary = `تم الانتقال إلى العنصر التالي في الخدمة: "${cueTitle}".`;
            break;
          }
        }

        const after = navigateSlide(delta);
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
        undoId = createUndoSnapshot(`Go to slide ${targetIdx + 1}`);
        const after = goToSlideIndex(targetIdx);
        resultSummary = `تم الانتقال إلى الشريحة ${after.currentSlideIndex + 1}/${after.slides.length}.`;
        break;
      }

      case 'control_presentation': {
        undoId = createUndoSnapshot('Control presentation');
        updatePresentationControls({
          isPresenting: typeof payload.isPresenting === 'boolean' ? payload.isPresenting : undefined,
          isBlackScreen: typeof payload.isBlackScreen === 'boolean' ? payload.isBlackScreen : undefined,
          isBlankScreen: typeof payload.isBlankScreen === 'boolean' ? payload.isBlankScreen : undefined,
          isFrozen: typeof payload.isFrozen === 'boolean' ? payload.isFrozen : undefined,
        });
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
        undoId = createUndoSnapshot(`Restore ${target.title}`);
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
        resultSummary = `تم استرجاع العرض السابق: "${target.title}".`;
        data = { restoredTitle: target.title, itemType: target.item_type };
        break;
      }

      case 'change_background_theme': {
        undoId = createUndoSnapshot('Change theme preset');
        const preset = (payload.themePreset || 'cinematic_worship') as ThemePresetId;
        updatePresentationControls({ themePreset: preset });
        resultSummary = `تم تغيير مظهر وخلفية العرض إلى "${preset}".`;
        break;
      }

      case 'add_to_service_playlist': {
        undoId = createUndoSnapshot('Add to service playlist');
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
        resultSummary = `تمت إضافة "${title}" إلى قائمة خدمة الاجتماع (${getState().servicePlaylist.length} عناصر).`;
        data = { playlistCount: getState().servicePlaylist.length };
        break;
      }

      case 'edit_service_plan': {
        undoId = createUndoSnapshot('Edit service plan');
        const op = String(payload.operation || 'save');
        if (op === 'save') {
          const st = getState();
          const saved = saveServicePlan({
            name: String(payload.planName || 'خطة خدمة الاجتماع'),
            themeTopic: String(payload.topic || ''),
            notes: String(payload.notes || ''),
            items: st.servicePlaylist,
          });
          resultSummary = `تم حفظ خطة الخدمة "${saved.name}" (${saved.items.length} عناصر).`;
          data = { plan: saved };
        } else if (op === 'clear') {
          clearServicePlaylist();
          resultSummary = 'تم مسح عناصر قائمة الخدمة الحالية.';
        } else if (op === 'remove' && payload.cueId) {
          removePlaylistCue(String(payload.cueId));
          resultSummary = 'تمت إزالة العنصر من قائمة الخدمة.';
        } else if (op === 'move' && payload.cueId) {
          movePlaylistCue(String(payload.cueId), payload.direction === 'up' ? 'up' : 'down');
          resultSummary = 'تم تعديل ترتيب قائمة الخدمة.';
        } else if (op === 'load' && payload.planId) {
          const loaded = loadServicePlanToPlaylist(Number(payload.planId), true);
          resultSummary = `تم تحميل خطة "${loaded.plan.name}" إلى قائمة الاجتماع.`;
        }
        break;
      }

      case 'create_custom_presentation': {
        undoId = createUndoSnapshot('Create custom slide');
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
        break;
      }

      case 'edit_slide_content': {
        undoId = createUndoSnapshot('Edit slide text');
        const idx = Number(payload.slideIndex ?? getState().currentSlideIndex);
        const patch = {
          title: typeof payload.title === 'string' ? payload.title : undefined,
          subtitle: typeof payload.subtitle === 'string' ? payload.subtitle : undefined,
          body: typeof payload.body === 'string' ? payload.body : undefined,
        };
        if (payload.scope === 'preview') editPreviewSlideText(idx, patch);
        else editLiveSlideText(idx, patch);
        resultSummary = `تم تعديل نص الشريحة #${idx + 1}.`;
        break;
      }

      case 'manage_media_metadata': {
        const mediaId = Number(payload.mediaId);
        const updated = updateMediaItem(mediaId, {
          title: payload.title ? String(payload.title) : undefined,
          category: payload.category ? String(payload.category) : undefined,
          isFavorite: typeof payload.isFavorite === 'boolean' ? payload.isFavorite : undefined,
          folderId: payload.folderId !== undefined ? (payload.folderId === null ? null : Number(payload.folderId)) : undefined,
        });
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
        if (Object.keys(filtered).length === 0) {
          throw new Error('No modifiable safe app setting specified (permissions cannot be altered by AI)');
        }
        updateSettings(filtered);
        resultSummary = 'تم تحديث إعدادات الواجهة بنجاح.';
        break;
      }

      case 'manage_service_planner': {
        const op = String(payload.operation || 'create');
        if (op === 'launch' && payload.planId) {
          undoId = createUndoSnapshot('Launch service plan');
          const launchedState = launchPreparedServicePlan(Number(payload.planId), { presentFirst: true });
          const svcTitle = launchedState.stageDisplay?.activeServiceTitle || 'Service Plan';
          resultSummary = `تم تشغيل خدمة "${svcTitle}" مباشرة على شاشات العرض والمنصة.`;
          data = { state: launchedState };
        } else {
          const saved = saveServicePlanV2({
            id: payload.id ? Number(payload.id) : undefined,
            name: String(payload.name || 'خطة خدمة الاجتماع'),
            theme_topic: payload.theme_topic ? String(payload.theme_topic) : '',
            notes: payload.notes ? String(payload.notes) : '',
            status: payload.status === 'prepared' || payload.status === 'completed' ? payload.status : 'draft',
            scheduled_date: payload.scheduled_date ? String(payload.scheduled_date) : undefined,
            sections: Array.isArray(payload.sections) ? (payload.sections as any[]) : [],
          });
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
          undoId = createUndoSnapshot('Present announcement');
          presentAnnouncementById(Number(payload.id), 'live');
          resultSummary = 'تم عرض الإعلان على شاشة الجمهور.';
          data = { announcementId: Number(payload.id) };
        } else {
          const created = createAnnouncement({
            title: String(payload.title || 'إعلان كنيسة'),
            body: String(payload.body || payload.title || 'تفاصيل الإعلان'),
            layout_preset: (payload.layout_preset as any) || 'classic_card',
            display_duration_sec: Number(payload.display_duration_sec || 15),
          });
          if (payload.presentLive) {
            undoId = createUndoSnapshot(`Present announcement ${created.title}`);
            presentAnnouncementById(created.id, 'live');
            resultSummary = `تم إنشاء وعرض الإعلان "${created.title}" للجمهور.`;
          } else {
            presentAnnouncementById(created.id, 'preview');
            resultSummary = `تم إنشاء الإعلان "${created.title}" وتحميله في المعاينة.`;
          }
          data = { announcement: created };
        }
        break;
      }

      case 'apply_presentation_template': {
        undoId = createUndoSnapshot('Apply presentation template');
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
        resultSummary = `تم تطبيق قالب "${matched.name}" على العرض المباشر.`;
        data = { template: matched };
        break;
      }

      case 'control_stage_display': {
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
        resultSummary = `تم إنشاء لقطة نسخة احتياطية آمنة محلياً (${snap.filename}).`;
        data = { snapshot: snap };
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
    return {
      success: true,
      actionId: action.id,
      status: 'completed',
      category: action.category,
      resultSummary,
      undoId,
      data,
      state: getState(),
      permissions: updatedPerms,
      executedAt: new Date().toISOString(),
      durationMs: Date.now() - startedAt,
    };
  } catch (err) {
    const msg = (err as Error).message || 'Execution failed';
    const updatedPerms = recordPermissionExecution(action.category, msg, false);
    return {
      success: false,
      actionId: action.id,
      status: 'failed',
      category: action.category,
      resultSummary: `فشل التنفيذ: ${msg}`,
      error: msg,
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
}): Promise<AgentPlan> {
  const query = (params.query || '').trim();
  const translation: BibleTranslationCode = params.translation === 'WEB' ? 'WEB' : 'SVD';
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

  const pushAction = (
    partial: Omit<AgentAction, 'status' | 'permissionModeAtPlan' | 'selected'>
  ) => {
    const check = makeActionStatus(partial.category, perms, partial.requiresConfirmation);
    actions.push({
      ...partial,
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

  // CASE A: Context Navigation (Next / Prev / Stanza)
  if (parsed.kind === 'context_next' || parsed.kind === 'context_prev') {
    const delta = parsed.kind === 'context_next' ? 1 : -1;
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
  } else if (parsed.kind === 'media_playback_control') {
    const cat = contextUsed.activeItemType === 'audio' ? 'play_audio' : 'play_video';
    pushAction({
      id: `${taskId}_media_ctrl`,
      tool: 'control_media_playback',
      category: cat,
      titleAr: parsed.mediaAction === 'pause' ? 'إيقاف التشغيل مؤقتاً' : 'تشغيل الوسائط',
      titleEn: parsed.mediaAction === 'pause' ? 'Pause Playback' : 'Play Media',
      descriptionAr: 'التحكم في تشغيل الفيديو/الصوت المباشر',
      descriptionEn: 'Control active video/audio playback',
      payload: { playing: parsed.mediaAction !== 'pause' },
      confidence: parsed.confidence,
    });
    responseAr = parsed.mediaAction === 'pause' ? 'جاهز لإيقاف التشغيل.' : 'جاهز لاستئناف التشغيل.';
    responseEn = parsed.mediaAction === 'pause' ? 'Ready to pause playback.' : 'Ready to resume playback.';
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

  // CASE G: Hymn Request by Name or Lyric Fragment ("هات الترنيمة اللي بتقول يا رب أنت تعلم")
  else if (parsed.kind === 'hymn_request') {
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
        (!isLyricQuote ||
          hits[0].matchType === 'exact' ||
          hits[0].matchReason === 'exact_lyric_phrase' ||
          hits[0].confidence >= 0.75)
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
      warnings.push(`No hymn containing "${parsed.cleanSearchText}" exists in the local hymns SQLite database.`);
      responseAr = `لا توجد ترنيمة في المكتبة المحلية تحتوي على "${parsed.cleanSearchText}" (لم يتم تأليف كلمات غير موجودة). يمكنك إضافة الترنيمة لمكتبة الترانيم أو البحث بعبارة أخرى.`;
      responseEn = `No hymn containing "${parsed.cleanSearchText}" was found in your local hymn library (no lyrics fabricated).`;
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
      tool: 'edit_service_plan',
      category: 'edit_service_plans',
      titleAr: `حفظ خطة الخدمة باسم "اجتماع عن ${topic}"`,
      titleEn: `Save Service Plan "Service: ${topic}"`,
      descriptionAr: 'حفظ ترتيب الاجتماع في قاعدة البيانات للرجوع إليه لاحقاً',
      descriptionEn: 'Persist service plan into SQLite Service Plans',
      payload: { operation: 'save', planName: `اجتماع عن ${topic}`, topic },
      confidence: 0.9,
    });

    responseAr = `تم إعداد خطة متكاملة لاجتماع عن **"${topic}"** (${bibleHits.length} آيات مقترحة و ${hymnHits.length} ترانيم) — راجع الخطوات أدناه أو نفّذها.`;
    responseEn = `Prepared a multi-step service plan for **"${topic}"** (${bibleHits.length} Bible verses, ${hymnHits.length} hymns).`;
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
    modelUsed: 'Churchly Local NLU + Semantic SQLite Engine (v2)',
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
    });
    results.push(res);
  }
  return {
    results,
    state: getState(),
    permissions: getPermissionsV2(),
  };
}
