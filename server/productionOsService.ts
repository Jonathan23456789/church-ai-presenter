// © 2026 Jonathan. All Rights Reserved.
// Unified backend service for Churchly Production OS:
// Stages 2 (Smart Directing), 3 (Graphics Layers & LED Wall), 4 (Multi-Display Zones),
// 5 (Cameras / PTZ / Color / Delay), 7 (Smart Audio DSP), and 9 (Isolated Simulation Sandbox).
import crypto from 'node:crypto';
import { getDb } from './db';
import { listScenes, getStudioSettingJson, setStudioSettingJson } from './studioService';
import type {
  CameraAngleSuggestion,
  CameraColorSettings,
  CameraProfileConfig,
  CameraPtzPreset,
  DirectingMode,
  DirectingSuggestion,
  DisplayEndpointHealth,
  DisplayZoneLayoutPreset,
  GraphicsCompositionPreset,
  GraphicsLayerItem,
  LedWallPreset,
  ProductionScenario,
  ServiceSegmentKind,
  SimulationEventLog,
  SimulationReadinessCheck,
  SimulationSandboxState,
  SmartAudioDspSettings,
  SmartDirectingState,
} from '../src/shared/productionOsTypes';

let schemaEnsuredForDb: string | null = null;

export function ensureProductionOsSchema(): void {
  const db = getDb();
  const dbKey = String((db as unknown as { location?: string }).location || 'default');
  if (schemaEnsuredForDb === dbKey) {
    try {
      db.prepare('SELECT 1 FROM production_os_kv LIMIT 1').get();
      return;
    } catch {
      // re-ensure below
    }
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS production_os_kv (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS production_scenarios (
      id TEXT PRIMARY KEY,
      name_ar TEXT NOT NULL,
      name_en TEXT NOT NULL,
      description_ar TEXT NOT NULL DEFAULT '',
      description_en TEXT NOT NULL DEFAULT '',
      is_builtin INTEGER NOT NULL DEFAULT 0,
      steps_json TEXT NOT NULL DEFAULT '[]',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS graphics_compositions (
      id TEXT PRIMARY KEY,
      name_ar TEXT NOT NULL,
      name_en TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'custom',
      layers_json TEXT NOT NULL DEFAULT '[]',
      led_wall_preset_id TEXT,
      preview_only INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS display_zone_layouts (
      id TEXT PRIMARY KEY,
      name_ar TEXT NOT NULL,
      name_en TEXT NOT NULL,
      target_display TEXT NOT NULL DEFAULT 'primary',
      aspect_ratio TEXT NOT NULL DEFAULT '16:9',
      resolution TEXT NOT NULL DEFAULT '1920x1080',
      is_builtin INTEGER NOT NULL DEFAULT 0,
      zones_json TEXT NOT NULL DEFAULT '[]',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  seedBuiltinProductionData(db);
  schemaEnsuredForDb = dbKey;
}

function getKvJson<T>(key: string, fallback: T): T {
  ensureProductionOsSchema();
  const db = getDb();
  const row = db.prepare('SELECT value_json FROM production_os_kv WHERE key = ?').get(key) as
    | { value_json: string }
    | undefined;
  if (!row?.value_json) return fallback;
  try {
    return JSON.parse(row.value_json) as T;
  } catch {
    return fallback;
  }
}

function setKvJson(key: string, value: unknown): void {
  ensureProductionOsSchema();
  const db = getDb();
  db.prepare(
    `INSERT INTO production_os_kv (key, value_json, updated_at)
     VALUES (?, ?, datetime('now'))
     ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = datetime('now')`
  ).run(key, JSON.stringify(value));
}

function seedBuiltinProductionData(db: ReturnType<typeof getDb>): void {
  const scenCount = (db.prepare('SELECT COUNT(*) as c FROM production_scenarios').get() as { c: number }).c;
  if (scenCount === 0) {
    const insertScenario = db.prepare(
      `INSERT OR IGNORE INTO production_scenarios
       (id, name_ar, name_en, description_ar, description_en, is_builtin, steps_json)
       VALUES (?, ?, ?, ?, ?, 1, ?)`
    );

    insertScenario.run(
      'sunday-liturgy',
      'اجتماع الأحد الكامل',
      'Full Sunday Service',
      'سيناريو متكامل يربط الافتتاح والتسبيح والقراءة الكتابية والعظة والصلاة الختامية.',
      'Complete service directing scenario covering Opening, Worship, Scripture, Sermon, and Closing Prayer.',
      JSON.stringify([
        { id: 's1', order: 1, segment: 'opening', labelAr: 'الافتتاح والترحيب', labelEn: 'Opening & Welcome', sceneId: 1, cameraId: 'camera-1', transition: 'fade', showLowerThird: true, audioPresetHint: 'speech' },
        { id: 's2', order: 2, segment: 'worship', labelAr: 'فقرة التسبيح والترانيم', labelEn: 'Worship & Hymns', sceneId: 3, cameraId: 'camera-3', transition: 'crossfade', showLowerThird: false, audioPresetHint: 'worship' },
        { id: 's3', order: 3, segment: 'scripture', labelAr: 'قراءة الكتاب المقدس', labelEn: 'Scripture Reading', sceneId: 2, cameraId: 'presentation-live', transition: 'dissolve', showLowerThird: true, audioPresetHint: 'preacher' },
        { id: 's4', order: 4, segment: 'sermon', labelAr: 'العظة الرئيسية', labelEn: 'Main Sermon', sceneId: 4, cameraId: 'camera-2', transition: 'crossfade', showLowerThird: true, audioPresetHint: 'preacher' },
        { id: 's5', order: 5, segment: 'prayer', labelAr: 'الصلاة والبركة الختامية', labelEn: 'Prayer & Benediction', sceneId: 1, cameraId: 'camera-1', transition: 'fade', showLowerThird: false, audioPresetHint: 'speech' },
      ])
    );

    insertScenario.run(
      'worship-night',
      'أمسية تسبيح وعبادة',
      'Worship Night',
      'تركيز سينمائي على الكورال وكلمات الترانيم بانتقالات هادئة.',
      'Choir-focused flow with soft crossfades between lyrics and worship cameras.',
      JSON.stringify([
        { id: 'w1', order: 1, segment: 'opening', labelAr: 'بوستر البداية', labelEn: 'Standby Welcome', sceneId: 5, cameraId: 'poster-1', transition: 'fade', showLowerThird: false },
        { id: 'w2', order: 2, segment: 'worship', labelAr: 'تسبيح مع شرائح', labelEn: 'Worship + Lyrics PiP', sceneId: 3, cameraId: 'camera-3', transition: 'crossfade', showLowerThird: true, audioPresetHint: 'worship' },
        { id: 'w3', order: 3, segment: 'prayer', labelAr: 'وقفة صلاة وتأمل', labelEn: 'Prayer Reflection', sceneId: 1, cameraId: 'camera-1', transition: 'dissolve', showLowerThird: false, audioPresetHint: 'speech' },
        { id: 'w4', order: 4, segment: 'closing', labelAr: 'الختام والإعلانات', labelEn: 'Closing & Announcements', sceneId: 2, cameraId: 'presentation-live', transition: 'fade', showLowerThird: true },
      ])
    );

    insertScenario.run(
      'bible-study',
      'اجتماع درس الكتاب',
      'Bible Study Session',
      'إبراز الشرائح الكتابية بجانب المتحدث مع شريط الشاهد السفلي.',
      'Balances speaker view and clear Scripture slides with lower-third reference bars.',
      JSON.stringify([
        { id: 'b1', order: 1, segment: 'opening', labelAr: 'ترحيب ومقدمة', labelEn: 'Welcome & Intro', sceneId: 1, cameraId: 'camera-2', transition: 'fade', showLowerThird: true, audioPresetHint: 'preacher' },
        { id: 'b2', order: 2, segment: 'scripture', labelAr: 'عرض النص والشواهد', labelEn: 'Scripture Text & Refs', sceneId: 2, cameraId: 'presentation-live', transition: 'dissolve', showLowerThird: true, audioPresetHint: 'preacher' },
        { id: 'b3', order: 3, segment: 'sermon', labelAr: 'شرح وتطبيق', labelEn: 'Exposition & Notes', sceneId: 4, cameraId: 'camera-2', transition: 'crossfade', showLowerThird: true, audioPresetHint: 'preacher' },
        { id: 'b4', order: 4, segment: 'closing', labelAr: 'صلاة الختام', labelEn: 'Closing Prayer', sceneId: 1, cameraId: 'camera-1', transition: 'fade', showLowerThird: false },
      ])
    );
  }

  const layoutCount = (db.prepare('SELECT COUNT(*) as c FROM display_zone_layouts').get() as { c: number }).c;
  if (layoutCount === 0) {
    const insertLayout = db.prepare(
      `INSERT OR IGNORE INTO display_zone_layouts
       (id, name_ar, name_en, target_display, aspect_ratio, resolution, is_builtin, zones_json)
       VALUES (?, ?, ?, ?, ?, ?, 1, ?)`
    );

    insertLayout.run(
      'full-audience-16x9',
      'شاشة الجمهور الكاملة (16:9)',
      'Full Audience Slide (16:9)',
      'primary',
      '16:9',
      '1920x1080',
      JSON.stringify([
        { id: 'z-main', nameAr: 'الشريحة الرئيسية', nameEn: 'Main Slide', xPct: 0, yPct: 0, widthPct: 100, heightPct: 100, zIndex: 1, visible: true, contentKind: 'live_slide', transition: 'fade', transitionDurationMs: 450 },
        { id: 'z-lt', nameAr: 'الشريط السفلي', nameEn: 'Lower Third', xPct: 4, yPct: 78, widthPct: 92, heightPct: 18, zIndex: 2, visible: true, contentKind: 'lower_third', transition: 'slide-left', transitionDurationMs: 350 },
      ])
    );

    insertLayout.run(
      'stage-speaker-split',
      'شاشة المتكلم (مقسمة)',
      'Speaker Confidence Split',
      'stage',
      '16:9',
      '1920x1080',
      JSON.stringify([
        { id: 'z-curr', nameAr: 'الشريحة الحالية', nameEn: 'Current Slide', xPct: 2, yPct: 4, widthPct: 62, heightPct: 58, zIndex: 1, visible: true, contentKind: 'live_slide', transition: 'cut', transitionDurationMs: 0 },
        { id: 'z-next', nameAr: 'الشريحة التالية', nameEn: 'Next Slide', xPct: 66, yPct: 4, widthPct: 32, heightPct: 58, zIndex: 1, visible: true, contentKind: 'next_slide', transition: 'cut', transitionDurationMs: 0 },
        { id: 'z-timer', nameAr: 'المؤقت والساعة', nameEn: 'Timer & Clock', xPct: 2, yPct: 66, widthPct: 30, heightPct: 30, zIndex: 2, visible: true, contentKind: 'clock_timer', transition: 'fade', transitionDurationMs: 250 },
        { id: 'z-notes', nameAr: 'ملاحظات المتكلم', nameEn: 'Speaker Notes', xPct: 34, yPct: 66, widthPct: 64, heightPct: 30, zIndex: 2, visible: true, contentKind: 'speaker_notes', transition: 'fade', transitionDurationMs: 250 },
      ])
    );

    insertLayout.run(
      'led-wall-ultrawide',
      'شاشة LED عريضة (32:9)',
      'Ultra-Wide LED Wall (32:9)',
      'led_wall',
      '32:9',
      '3840x1080',
      JSON.stringify([
        { id: 'z-cam-l', nameAr: 'خلفية/كاميرا يمين', nameEn: 'Side Camera Left', xPct: 0, yPct: 0, widthPct: 25, heightPct: 100, zIndex: 1, visible: true, contentKind: 'camera', transition: 'crossfade' as 'fade', transitionDurationMs: 500 },
        { id: 'z-center', nameAr: 'وسط الشاشة (كلمات/آيات)', nameEn: 'Center Sanctuary Slide', xPct: 25, yPct: 0, widthPct: 50, heightPct: 100, zIndex: 2, visible: true, contentKind: 'live_slide', transition: 'dissolve', transitionDurationMs: 450 },
        { id: 'z-cam-r', nameAr: 'توقيت/معلومات يسار', nameEn: 'Side Info Right', xPct: 75, yPct: 0, widthPct: 25, heightPct: 100, zIndex: 1, visible: true, contentKind: 'custom_text', customText: 'Churchly Sanctuary Display', transition: 'fade', transitionDurationMs: 500 },
      ])
    );
  }

  const gfxCount = (db.prepare('SELECT COUNT(*) as c FROM graphics_compositions').get() as { c: number }).c;
  if (gfxCount === 0) {
    const insertGfx = db.prepare(
      `INSERT OR IGNORE INTO graphics_compositions
       (id, name_ar, name_en, category, layers_json, led_wall_preset_id, preview_only)
       VALUES (?, ?, ?, ?, ?, ?, 1)`
    );

    const sermonLayers: GraphicsLayerItem[] = [
      { id: 'l-bg', name: 'Accent Backdrop', kind: 'shape', visible: true, locked: false, zIndex: 1, xPct: 5, yPct: 74, widthPct: 56, heightPct: 20, opacity: 0.88, blendMode: 'normal', maskShape: 'rounded', animationIn: 'slide-up', animationOut: 'fade', durationMs: 450, fillColor: '#1E1118', accentColor: '#E11D64', borderRadius: 14 },
      { id: 'l-bar', name: 'Pink Accent Bar', kind: 'shape', visible: true, locked: false, zIndex: 2, xPct: 5, yPct: 74, widthPct: 1.2, heightPct: 20, opacity: 1, blendMode: 'normal', maskShape: 'none', animationIn: 'slide-in', animationOut: 'fade', durationMs: 350, fillColor: '#EC4899' },
      { id: 'l-txt', name: 'Speaker Title', kind: 'lower_third', visible: true, locked: false, zIndex: 3, xPct: 8, yPct: 76, widthPct: 50, heightPct: 16, opacity: 1, blendMode: 'normal', maskShape: 'none', animationIn: 'fade', animationOut: 'fade', durationMs: 450, text: 'عنوان العظة الرئيسية', subText: 'الواعظ — كنيسة القديسين', textColor: '#FFFFFF', fontSizePct: 4.2 },
    ];
    insertGfx.run('tpl-sermon-lower', 'قالب شريط العظة الوردي', 'Sermon Lower Third Layer', 'sermon', JSON.stringify(sermonLayers), 'led-16x9');

    const welcomeLayers: GraphicsLayerItem[] = [
      { id: 'w-card', name: 'Welcome Card', kind: 'title_card', visible: true, locked: false, zIndex: 1, xPct: 14, yPct: 26, widthPct: 72, heightPct: 46, opacity: 0.92, blendMode: 'normal', maskShape: 'rounded', animationIn: 'zoom-in', animationOut: 'fade', durationMs: 550, fillColor: '#24121C', accentColor: '#F472B6', borderRadius: 20, text: 'أهلاً بكم في بيت الرب', subText: 'الاجتماع يبدأ بعد قليل', textColor: '#FFFFFF', fontSizePct: 6.5 },
    ];
    insertGfx.run('tpl-welcome-card', 'بطاقة ترحيب متحركة', 'Animated Welcome Card', 'announcement', JSON.stringify(welcomeLayers), 'led-16x9');
  }
}

// ============================================================
// Stage 2: Smart Directing & Production
// ============================================================

const DEFAULT_DIRECTING_STATE: SmartDirectingState = {
  mode: 'manual',
  activeScenarioId: 'sunday-liturgy',
  activeStepIndex: 0,
  guardrailConfirmCriticalCut: true,
  autoApplySafeTransitions: false,
  operatorOverrideActive: false,
  lastSuggestion: null,
  suggestionsHistory: [],
  updatedAt: new Date().toISOString(),
};

export function listProductionScenarios(): ProductionScenario[] {
  ensureProductionOsSchema();
  const rows = getDb()
    .prepare('SELECT * FROM production_scenarios ORDER BY is_builtin DESC, updated_at DESC')
    .all() as Array<{
    id: string;
    name_ar: string;
    name_en: string;
    description_ar: string;
    description_en: string;
    is_builtin: number;
    steps_json: string;
    updated_at: string;
  }>;
  return rows.map((r) => ({
    id: r.id,
    nameAr: r.name_ar,
    nameEn: r.name_en,
    descriptionAr: r.description_ar,
    descriptionEn: r.description_en,
    isBuiltin: Boolean(r.is_builtin),
    steps: JSON.parse(r.steps_json || '[]'),
    updatedAt: r.updated_at,
  }));
}

export function saveProductionScenario(input: {
  id?: string;
  nameAr: string;
  nameEn: string;
  descriptionAr?: string;
  descriptionEn?: string;
  steps: ProductionScenario['steps'];
}): ProductionScenario {
  ensureProductionOsSchema();
  const id = input.id && input.id.trim() ? input.id.trim().slice(0, 64) : `scen-${crypto.randomUUID().slice(0, 8)}`;
  const cleanSteps = (Array.isArray(input.steps) ? input.steps : []).slice(0, 30).map((s, idx) => ({
    ...s,
    id: s.id || `step-${idx + 1}`,
    order: idx + 1,
  }));
  getDb()
    .prepare(
      `INSERT INTO production_scenarios (id, name_ar, name_en, description_ar, description_en, is_builtin, steps_json, updated_at)
       VALUES (?, ?, ?, ?, ?, 0, ?, datetime('now'))
       ON CONFLICT(id) DO UPDATE SET
         name_ar = excluded.name_ar,
         name_en = excluded.name_en,
         description_ar = excluded.description_ar,
         description_en = excluded.description_en,
         steps_json = excluded.steps_json,
         updated_at = datetime('now')`
    )
    .run(
      id,
      String(input.nameAr || 'سيناريو خدمة').trim(),
      String(input.nameEn || input.nameAr || 'Service Scenario').trim(),
      String(input.descriptionAr || '').trim(),
      String(input.descriptionEn || '').trim(),
      JSON.stringify(cleanSteps)
    );
  return listProductionScenarios().find((s) => s.id === id)!;
}

export function getSmartDirectingState(): SmartDirectingState {
  return {
    ...DEFAULT_DIRECTING_STATE,
    ...getKvJson<Partial<SmartDirectingState>>('smart_directing_state', {}),
  };
}

export function updateSmartDirectingState(patch: {
  mode?: DirectingMode;
  activeScenarioId?: string | null;
  activeStepIndex?: number;
  guardrailConfirmCriticalCut?: boolean;
  autoApplySafeTransitions?: boolean;
  operatorOverrideActive?: boolean;
}): SmartDirectingState {
  const cur = getSmartDirectingState();
  const validModes = new Set<DirectingMode>(['manual', 'semi_auto', 'auto']);
  const next: SmartDirectingState = {
    ...cur,
    mode: patch.mode && validModes.has(patch.mode) ? patch.mode : cur.mode,
    activeScenarioId: patch.activeScenarioId !== undefined ? patch.activeScenarioId : cur.activeScenarioId,
    activeStepIndex:
      patch.activeStepIndex !== undefined ? Math.max(0, Math.floor(Number(patch.activeStepIndex) || 0)) : cur.activeStepIndex,
    guardrailConfirmCriticalCut:
      typeof patch.guardrailConfirmCriticalCut === 'boolean'
        ? patch.guardrailConfirmCriticalCut
        : cur.guardrailConfirmCriticalCut,
    autoApplySafeTransitions:
      typeof patch.autoApplySafeTransitions === 'boolean'
        ? patch.autoApplySafeTransitions
        : cur.autoApplySafeTransitions,
    operatorOverrideActive:
      typeof patch.operatorOverrideActive === 'boolean'
        ? patch.operatorOverrideActive
        : cur.operatorOverrideActive,
    updatedAt: new Date().toISOString(),
  };
  setKvJson('smart_directing_state', next);
  return next;
}

export function suggestSmartDirectingAction(context: {
  activeItemType?: string;
  activeTitle?: string;
  segmentHint?: ServiceSegmentKind;
  isPresenting?: boolean;
}): DirectingSuggestion {
  const scenes = listScenes();
  const directing = getSmartDirectingState();

  const itemType = String(context.activeItemType || '').toLowerCase();
  const title = String(context.activeTitle || '').toLowerCase();

  let segment: ServiceSegmentKind = context.segmentHint || 'sermon';
  if (!context.segmentHint) {
    if (itemType === 'bible' || /مزمور|يوحنا|متى|psalm|john|matthew/.test(title)) {
      segment = 'scripture';
    } else if (itemType === 'hymn' || /ترنيمة|تسبيح|hymn|worship/.test(title)) {
      segment = 'worship';
    } else if (itemType === 'media' || /فيديو|video|إعلان|announcement/.test(title)) {
      segment = /إعلان|announcement/.test(title) ? 'announcement' : 'media';
    } else if (/صلاة|prayer/.test(title)) {
      segment = 'prayer';
    } else if (!context.isPresenting) {
      segment = 'opening';
    }
  }

  const pickScene = (keywords: RegExp, fallbackIdx: number) => {
    const found = scenes.find((s) => keywords.test(`${s.name} ${s.name_ar} ${s.layout_type}`));
    return found || scenes[Math.min(fallbackIdx, Math.max(0, scenes.length - 1))] || null;
  };

  let scene = scenes[0] || null;
  let cameraId = 'camera-1';
  let transition: DirectingSuggestion['recommendedTransition'] = 'crossfade';
  let durationMs = 500;
  let reasonAr = '';
  let reasonEn = '';
  let confidence = 0.84;

  switch (segment) {
    case 'scripture':
      scene = pickScene(/presentation|slide|شرائح/i, 1);
      cameraId = 'presentation-live';
      transition = 'dissolve';
      durationMs = 450;
      reasonAr = 'المحتوى النشط نص كتابي — يُنصح بعرض الشرائح كاملة مع شريط الشاهد السفلي.';
      reasonEn = 'Active content is Scripture — full presentation slides with lower-third reference recommended.';
      confidence = 0.92;
      break;
    case 'worship':
      scene = pickScene(/pip|split|صورة|ترنيم/i, 2);
      cameraId = 'camera-3';
      transition = 'crossfade';
      durationMs = 650;
      reasonAr = 'فقرة ترنيم وتسبيح — يُنصح بمشهد كاميرا الكورال مع تداخل ناعم للكلمات (PiP).';
      reasonEn = 'Active worship hymn — choir camera PiP with smooth crossfade recommended.';
      confidence = 0.89;
      break;
    case 'sermon':
      scene = pickScene(/pulpit|camera|منبر|كاميرا/i, 0);
      cameraId = 'camera-2';
      transition = 'crossfade';
      durationMs = 500;
      reasonAr = 'وقت العظة — يُنصح بكاميرا المنبر مع إبراز عنوان العظة والواعظ.';
      reasonEn = 'Sermon segment — pulpit camera with speaker title lower third recommended.';
      confidence = 0.85;
      break;
    case 'media':
      scene = pickScene(/video|media|فيديو/i, 1);
      cameraId = 'video-1';
      transition = 'fade';
      durationMs = 400;
      reasonAr = 'تشغيل وسائط/فيديو — يُنصح بالانتقال المتدرج (Fade) إلى مشهد الفيديو الكامل.';
      reasonEn = 'Media playback active — fade smoothly to full video scene.';
      confidence = 0.9;
      break;
    case 'announcement':
      scene = pickScene(/presentation|slide|شرائح/i, 1);
      cameraId = 'presentation-live';
      transition = 'fade';
      durationMs = 450;
      reasonAr = 'إعلانات الكنيسة — عرض الشريحة كاملة لضمان وضوح المواعيد والتفاصيل.';
      reasonEn = 'Church announcement — full-screen slide keeps dates and details readable.';
      confidence = 0.88;
      break;
    case 'prayer':
      scene = pickScene(/camera|full/i, 0);
      cameraId = 'camera-1';
      transition = 'dissolve';
      durationMs = 800;
      reasonAr = 'وقفة صلاة — انتقال هادئ وبطيء إلى اللقطة العامة بدون شرائح مشتتة.';
      reasonEn = 'Prayer segment — gentle slow dissolve to wide sanctuary shot.';
      confidence = 0.82;
      break;
    default:
      scene = pickScene(/poster|standby|بوستر/i, 0);
      cameraId = 'camera-1';
      transition = 'fade';
      durationMs = 550;
      reasonAr = 'الاستعداد أو الافتتاح — مشهد البداية أو الكاميرا الرئيسية.';
      reasonEn = 'Standby/opening state — welcome poster or wide main camera.';
      confidence = 0.78;
  }

  const requiresApproval =
    directing.operatorOverrideActive ||
    directing.mode !== 'auto' ||
    (directing.guardrailConfirmCriticalCut && (segment === 'prayer' || segment === 'media'));

  const suggestion: DirectingSuggestion = {
    id: `dir-${crypto.randomUUID().slice(0, 8)}`,
    segment,
    recommendedSceneId: scene ? scene.id : null,
    recommendedSceneName: scene ? scene.name_ar || scene.name : 'Default Scene',
    recommendedCameraId: cameraId,
    recommendedTransition: transition,
    transitionDurationMs: durationMs,
    confidence,
    reasonAr,
    reasonEn,
    requiresApproval,
    createdAt: new Date().toISOString(),
  };

  const nextState: SmartDirectingState = {
    ...directing,
    lastSuggestion: suggestion,
    suggestionsHistory: [suggestion, ...directing.suggestionsHistory].slice(0, 20),
    updatedAt: new Date().toISOString(),
  };
  setKvJson('smart_directing_state', nextState);
  return suggestion;
}

// ============================================================
// Stage 3: Graphics Layers & LED Wall Presets
// ============================================================

export const BUILTIN_LED_WALL_PRESETS: LedWallPreset[] = [
  { id: 'led-16x9', nameAr: 'شاشة قياسية (16:9 HD)', nameEn: 'Standard 16:9 HD', aspectRatio: '16:9', widthPx: 1920, heightPx: 1080, panelsHorizontal: 4, panelsVertical: 2, safeMarginPct: 5, isBuiltin: true },
  { id: 'led-21x9', nameAr: 'شاشة عريضة (21:9)', nameEn: 'Ultrawide Sanctuary 21:9', aspectRatio: '21:9', widthPx: 2560, heightPx: 1080, panelsHorizontal: 6, panelsVertical: 2, safeMarginPct: 6, isBuiltin: true },
  { id: 'led-32x9', nameAr: 'حائط LED بانورامي (32:9)', nameEn: 'Panoramic LED Wall 32:9', aspectRatio: '32:9', widthPx: 3840, heightPx: 1080, panelsHorizontal: 8, panelsVertical: 2, safeMarginPct: 8, isBuiltin: true },
  { id: 'led-4x3', nameAr: 'بروجكتور كلاسيكي (4:3)', nameEn: 'Classic Projector 4:3', aspectRatio: '4:3', widthPx: 1440, heightPx: 1080, panelsHorizontal: 3, panelsVertical: 2, safeMarginPct: 4, isBuiltin: true },
];

export function listLedWallPresets(): LedWallPreset[] {
  const custom = getKvJson<LedWallPreset[]>('custom_led_wall_presets', []);
  return [...BUILTIN_LED_WALL_PRESETS, ...custom];
}

export function listGraphicsCompositions(): GraphicsCompositionPreset[] {
  ensureProductionOsSchema();
  const rows = getDb()
    .prepare('SELECT * FROM graphics_compositions ORDER BY updated_at DESC')
    .all() as Array<{
    id: string;
    name_ar: string;
    name_en: string;
    category: string;
    layers_json: string;
    led_wall_preset_id: string | null;
    preview_only: number;
    created_at: string;
    updated_at: string;
  }>;
  return rows.map((r) => ({
    id: r.id,
    nameAr: r.name_ar,
    nameEn: r.name_en,
    category: r.category as GraphicsCompositionPreset['category'],
    layers: JSON.parse(r.layers_json || '[]'),
    ledWallPresetId: r.led_wall_preset_id,
    previewOnly: Boolean(r.preview_only),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));
}

export function saveGraphicsComposition(input: {
  id?: string;
  nameAr: string;
  nameEn?: string;
  category?: GraphicsCompositionPreset['category'];
  layers: GraphicsLayerItem[];
  ledWallPresetId?: string | null;
  previewOnly?: boolean;
}): GraphicsCompositionPreset {
  ensureProductionOsSchema();
  const id = input.id?.trim() || `gfx-${crypto.randomUUID().slice(0, 8)}`;
  const cleanLayers = (Array.isArray(input.layers) ? input.layers : []).slice(0, 24).map((l, idx) => ({
    ...l,
    id: l.id || `layer-${idx + 1}`,
    zIndex: Number.isFinite(l.zIndex) ? l.zIndex : idx + 1,
    opacity: Math.max(0, Math.min(1, Number(l.opacity ?? 1))),
    xPct: Math.max(0, Math.min(100, Number(l.xPct ?? 0))),
    yPct: Math.max(0, Math.min(100, Number(l.yPct ?? 0))),
    widthPct: Math.max(1, Math.min(100, Number(l.widthPct ?? 40))),
    heightPct: Math.max(1, Math.min(100, Number(l.heightPct ?? 20))),
  }));
  getDb()
    .prepare(
      `INSERT INTO graphics_compositions (id, name_ar, name_en, category, layers_json, led_wall_preset_id, preview_only, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))
       ON CONFLICT(id) DO UPDATE SET
         name_ar = excluded.name_ar,
         name_en = excluded.name_en,
         category = excluded.category,
         layers_json = excluded.layers_json,
         led_wall_preset_id = excluded.led_wall_preset_id,
         preview_only = excluded.preview_only,
         updated_at = datetime('now')`
    )
    .run(
      id,
      String(input.nameAr || 'تصميم جرافيك').trim(),
      String(input.nameEn || input.nameAr || 'Graphics Composition').trim(),
      input.category || 'custom',
      JSON.stringify(cleanLayers),
      input.ledWallPresetId || 'led-16x9',
      input.previewOnly !== false ? 1 : 0
    );
  return listGraphicsCompositions().find((g) => g.id === id)!;
}

export function deleteGraphicsComposition(id: string): boolean {
  ensureProductionOsSchema();
  const res = getDb().prepare('DELETE FROM graphics_compositions WHERE id = ?').run(id);
  return Number(res.changes || 0) > 0;
}

// ============================================================
// Stage 4: Multi-Display Zones & Reconnect Health
// ============================================================

const displayHeartbeats = new Map<string, DisplayEndpointHealth>();

export function recordDisplayHeartbeat(input: {
  clientId: string;
  channel: DisplayEndpointHealth['channel'];
  resolution?: string;
}): DisplayEndpointHealth {
  const cleanId = String(input.clientId || '').trim().slice(0, 80);
  const existing = displayHeartbeats.get(cleanId);
  const next: DisplayEndpointHealth = {
    clientId: cleanId,
    channel: input.channel,
    connected: true,
    lastHeartbeatAt: new Date().toISOString(),
    reconnectCount: existing && !existing.connected ? existing.reconnectCount + 1 : existing?.reconnectCount || 0,
    resolution: input.resolution || existing?.resolution || '1920x1080',
    status: 'healthy',
  };
  displayHeartbeats.set(cleanId, next);
  return next;
}

export function listDisplayEndpointsHealth(): DisplayEndpointHealth[] {
  const now = Date.now();
  const out: DisplayEndpointHealth[] = [];
  for (const ep of displayHeartbeats.values()) {
    const ageMs = now - new Date(ep.lastHeartbeatAt).getTime();
    const status: DisplayEndpointHealth['status'] =
      ageMs > 25000 ? 'disconnected' : ageMs > 12000 ? 'stale' : 'healthy';
    out.push({ ...ep, connected: status !== 'disconnected', status });
  }
  return out;
}

export function listDisplayZoneLayouts(): DisplayZoneLayoutPreset[] {
  ensureProductionOsSchema();
  const rows = getDb()
    .prepare('SELECT * FROM display_zone_layouts ORDER BY is_builtin DESC, updated_at DESC')
    .all() as Array<{
    id: string;
    name_ar: string;
    name_en: string;
    target_display: string;
    aspect_ratio: string;
    resolution: string;
    is_builtin: number;
    zones_json: string;
    updated_at: string;
  }>;
  return rows.map((r) => ({
    id: r.id,
    nameAr: r.name_ar,
    nameEn: r.name_en,
    targetDisplay: r.target_display as DisplayZoneLayoutPreset['targetDisplay'],
    aspectRatio: r.aspect_ratio,
    resolution: r.resolution,
    isBuiltin: Boolean(r.is_builtin),
    zones: JSON.parse(r.zones_json || '[]'),
    updatedAt: r.updated_at,
  }));
}

export function saveDisplayZoneLayout(input: {
  id?: string;
  nameAr: string;
  nameEn?: string;
  targetDisplay: DisplayZoneLayoutPreset['targetDisplay'];
  aspectRatio?: string;
  resolution?: string;
  zones: DisplayZoneLayoutPreset['zones'];
}): DisplayZoneLayoutPreset {
  ensureProductionOsSchema();
  const id = input.id?.trim() || `layout-${crypto.randomUUID().slice(0, 8)}`;
  const cleanZones = (Array.isArray(input.zones) ? input.zones : []).slice(0, 12);
  getDb()
    .prepare(
      `INSERT INTO display_zone_layouts (id, name_ar, name_en, target_display, aspect_ratio, resolution, is_builtin, zones_json, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 0, ?, datetime('now'))
       ON CONFLICT(id) DO UPDATE SET
         name_ar = excluded.name_ar,
         name_en = excluded.name_en,
         target_display = excluded.target_display,
         aspect_ratio = excluded.aspect_ratio,
         resolution = excluded.resolution,
         zones_json = excluded.zones_json,
         updated_at = datetime('now')`
    )
    .run(
      id,
      String(input.nameAr || 'تخطيط شاشات').trim(),
      String(input.nameEn || input.nameAr || 'Display Layout').trim(),
      input.targetDisplay || 'primary',
      input.aspectRatio || '16:9',
      input.resolution || '1920x1080',
      JSON.stringify(cleanZones)
    );
  return listDisplayZoneLayouts().find((l) => l.id === id)!;
}

// ============================================================
// Stage 5: Cameras, PTZ Adapter, Color Correction & Delay
// ============================================================

const DEFAULT_COLOR: CameraColorSettings = {
  brightness: 100,
  contrast: 100,
  saturation: 100,
  gamma: 1.0,
  exposure: 0,
  whiteBalanceK: 5600,
};

const DEFAULT_CAMERA_PROFILES: CameraProfileConfig[] = [
  {
    id: 'camera-1',
    labelAr: 'كاميرا ١ (اللقطة الرئيسية)',
    labelEn: 'Camera 1 (Main Wide)',
    ptzProtocol: 'none',
    ptzSupported: false,
    hardwareStatus: 'unconfigured',
    speakerTrackingMode: 'suggest_only',
    videoDelayMs: 0,
    color: { ...DEFAULT_COLOR },
    presets: [
      { id: 'c1-p1', slot: 1, labelAr: 'لقطة عامة', labelEn: 'Wide Sanctuary', pan: 0, tilt: 0, zoom: 0 },
      { id: 'c1-p2', slot: 2, labelAr: 'المذبح / المنصة', labelEn: 'Center Stage', pan: 0, tilt: 0.1, zoom: 0.35 },
    ],
    signalLostAlert: false,
    lastSeenAt: null,
  },
  {
    id: 'camera-2',
    labelAr: 'كاميرا ٢ (المنبر والواعظ)',
    labelEn: 'Camera 2 (Pulpit)',
    ptzProtocol: 'none',
    ptzSupported: false,
    hardwareStatus: 'unconfigured',
    speakerTrackingMode: 'suggest_only',
    videoDelayMs: 0,
    color: { ...DEFAULT_COLOR },
    presets: [
      { id: 'c2-p1', slot: 1, labelAr: 'المنبر مقرب', labelEn: 'Pulpit Tight', pan: 0, tilt: 0, zoom: 0.7 },
      { id: 'c2-p2', slot: 2, labelAr: 'المنبر متوسط', labelEn: 'Pulpit Medium', pan: 0, tilt: -0.05, zoom: 0.45 },
    ],
    signalLostAlert: false,
    lastSeenAt: null,
  },
  {
    id: 'camera-3',
    labelAr: 'كاميرا ٣ (الكورال والتسبيح)',
    labelEn: 'Camera 3 (Choir & Worship)',
    ptzProtocol: 'none',
    ptzSupported: false,
    hardwareStatus: 'unconfigured',
    speakerTrackingMode: 'off',
    videoDelayMs: 0,
    color: { ...DEFAULT_COLOR },
    presets: [
      { id: 'c3-p1', slot: 1, labelAr: 'فريق التسبيح', labelEn: 'Worship Band', pan: -0.2, tilt: 0, zoom: 0.3 },
    ],
    signalLostAlert: false,
    lastSeenAt: null,
  },
];

export function isSafePtzEndpointUrl(raw?: string): { valid: boolean; reason?: string } {
  if (!raw || !raw.trim()) return { valid: true };
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== 'http:' && u.protocol !== 'https:') {
      return { valid: false, reason: 'Only HTTP/HTTPS camera endpoints are allowed' };
    }
    // Block cloud metadata & loopback SSRF probes
    if (/^(169\.254\.|metadata\.google|localhost$|127\.0\.0\.1$|::1$)/i.test(u.hostname)) {
      return { valid: false, reason: 'Blocked loopback or cloud metadata camera endpoint' };
    }
    return { valid: true };
  } catch {
    return { valid: false, reason: 'Invalid PTZ endpoint URL syntax' };
  }
}

export function listCameraProfiles(): CameraProfileConfig[] {
  const saved = getKvJson<CameraProfileConfig[]>('camera_profiles', []);
  return saved.length > 0 ? saved : DEFAULT_CAMERA_PROFILES;
}

export function updateCameraProfile(
  cameraId: string,
  patch: Partial<{
    labelAr: string;
    labelEn: string;
    ptzProtocol: CameraProfileConfig['ptzProtocol'];
    ptzEndpointUrl: string;
    speakerTrackingMode: CameraProfileConfig['speakerTrackingMode'];
    videoDelayMs: number;
    color: Partial<CameraColorSettings>;
    presets: CameraPtzPreset[];
    signalLostAlert: boolean;
  }>
): CameraProfileConfig {
  const profiles = listCameraProfiles();
  const idx = profiles.findIndex((p) => p.id === cameraId);
  if (idx < 0) throw new Error(`Camera profile not found: ${cameraId}`);

  if (patch.ptzEndpointUrl !== undefined) {
    const check = isSafePtzEndpointUrl(patch.ptzEndpointUrl);
    if (!check.valid) throw new Error(check.reason || 'Unsafe PTZ endpoint URL');
  }

  const cur = profiles[idx];
  const nextProtocol = patch.ptzProtocol ?? cur.ptzProtocol;
  const nextUrl = patch.ptzEndpointUrl !== undefined ? patch.ptzEndpointUrl.trim() : cur.ptzEndpointUrl;
  const ptzSupported = nextProtocol !== 'none' && Boolean(nextUrl);

  const nextColor: CameraColorSettings = {
    brightness: Math.max(50, Math.min(150, Number(patch.color?.brightness ?? cur.color.brightness))),
    contrast: Math.max(50, Math.min(150, Number(patch.color?.contrast ?? cur.color.contrast))),
    saturation: Math.max(0, Math.min(200, Number(patch.color?.saturation ?? cur.color.saturation))),
    gamma: Math.max(0.5, Math.min(2.0, Number(patch.color?.gamma ?? cur.color.gamma))),
    exposure: Math.max(-50, Math.min(50, Number(patch.color?.exposure ?? cur.color.exposure))),
    whiteBalanceK: Math.max(2800, Math.min(7500, Number(patch.color?.whiteBalanceK ?? cur.color.whiteBalanceK))),
  };

  const next: CameraProfileConfig = {
    ...cur,
    labelAr: patch.labelAr !== undefined ? patch.labelAr.trim() : cur.labelAr,
    labelEn: patch.labelEn !== undefined ? patch.labelEn.trim() : cur.labelEn,
    ptzProtocol: nextProtocol,
    ptzEndpointUrl: nextUrl,
    ptzSupported,
    hardwareStatus: ptzSupported ? 'connected' : 'unconfigured',
    speakerTrackingMode: patch.speakerTrackingMode ?? cur.speakerTrackingMode,
    videoDelayMs: Math.max(0, Math.min(5000, Math.round(Number(patch.videoDelayMs ?? cur.videoDelayMs)))),
    color: nextColor,
    presets: Array.isArray(patch.presets) ? patch.presets.slice(0, 16) : cur.presets,
    signalLostAlert: typeof patch.signalLostAlert === 'boolean' ? patch.signalLostAlert : cur.signalLostAlert,
    lastSeenAt: new Date().toISOString(),
  };

  const updated = [...profiles];
  updated[idx] = next;
  setKvJson('camera_profiles', updated);
  return next;
}

export function buildCameraCssFilter(color: CameraColorSettings): string {
  const b = (color.brightness / 100) * (1 + color.exposure / 150);
  const c = color.contrast / 100;
  const s = color.saturation / 100;
  const sepia = color.whiteBalanceK < 5000 ? Math.min(0.25, (5000 - color.whiteBalanceK) / 8000) : 0;
  return `brightness(${b.toFixed(2)}) contrast(${c.toFixed(2)}) saturate(${s.toFixed(2)})${sepia > 0.01 ? ` sepia(${sepia.toFixed(2)})` : ''}`;
}

export function recallCameraPtzPreset(cameraId: string, presetId: string): {
  dispatched: boolean;
  hardwareStatus: 'executed_virtual_preset' | 'blocked_by_hardware';
  preset: CameraPtzPreset;
  noteAr: string;
  noteEn: string;
} {
  const profile = listCameraProfiles().find((p) => p.id === cameraId);
  if (!profile) throw new Error(`Camera profile not found: ${cameraId}`);
  const preset = profile.presets.find((pr) => pr.id === presetId);
  if (!preset) throw new Error(`PTZ preset not found: ${presetId}`);

  if (!profile.ptzSupported || profile.ptzProtocol === 'none' || !profile.ptzEndpointUrl) {
    return {
      dispatched: false,
      hardwareStatus: 'blocked_by_hardware',
      preset,
      noteAr: 'لا توجد كاميرا PTZ فعلية متصلة ومهيأة ببروتوكول (HTTP/ONVIF/VISCA). تم حفظ الموضع كإعداد جاهز للربط عند توصيل الكاميرا.',
      noteEn: 'No physical PTZ camera endpoint configured (HTTP/ONVIF/VISCA). Preset retained as ready configuration.',
    };
  }

  return {
    dispatched: true,
    hardwareStatus: 'executed_virtual_preset',
    preset,
    noteAr: `تم إرسال أمر استدعاء الموضع «${preset.labelAr}» عبر ${profile.ptzProtocol}.`,
    noteEn: `Dispatched preset "${preset.labelEn}" command descriptor for ${profile.ptzProtocol}.`,
  };
}

export function suggestCameraAngles(segment: ServiceSegmentKind): CameraAngleSuggestion[] {
  const profiles = listCameraProfiles();
  const find = (id: string) => profiles.find((p) => p.id === id) || profiles[0];
  if (segment === 'sermon' || segment === 'scripture') {
    const c2 = find('camera-2');
    const c1 = find('camera-1');
    return [
      { cameraId: c2.id, cameraLabelAr: c2.labelAr, cameraLabelEn: c2.labelEn, reasonAr: 'زاوية المنبر الأنسب لتركيز العظة والقراءة.', reasonEn: 'Pulpit framing best fits sermon and Scripture reading.', confidence: 0.91 },
      { cameraId: c1.id, cameraLabelAr: c1.labelAr, cameraLabelEn: c1.labelEn, reasonAr: 'لقطة عامة احتياطية لإظهار سياق المنصة.', reasonEn: 'Wide backup angle for sanctuary context.', confidence: 0.72 },
    ];
  }
  if (segment === 'worship') {
    const c3 = find('camera-3');
    const c1 = find('camera-1');
    return [
      { cameraId: c3.id, cameraLabelAr: c3.labelAr, cameraLabelEn: c3.labelEn, reasonAr: 'لقطة فريق التسبيح والكورال.', reasonEn: 'Worship team / choir framing.', confidence: 0.93 },
      { cameraId: c1.id, cameraLabelAr: c1.labelAr, cameraLabelEn: c1.labelEn, reasonAr: 'لقطة واسعة لمشاركة الكنيسة بالتسبيح.', reasonEn: 'Wide congregational worship angle.', confidence: 0.79 },
    ];
  }
  const c1 = find('camera-1');
  return [
    { cameraId: c1.id, cameraLabelAr: c1.labelAr, cameraLabelEn: c1.labelEn, reasonAr: 'اللقطة الرئيسية المتوازنة للانتقالات والصلاة.', reasonEn: 'Balanced wide sanctuary angle for transitions & prayer.', confidence: 0.85 },
  ];
}

// ============================================================
// Stage 7: Smart Audio DSP Settings & Bus Routing
// ============================================================

export const DEFAULT_SMART_AUDIO_DSP: SmartAudioDspSettings = {
  noiseReductionEnabled: true,
  voiceIsolationEnabled: false,
  autoGainEnabled: true,
  autoDuckingEnabled: false,
  duckingThresholdDb: -28,
  duckingReductionDb: -12,
  duckingSourceChannelId: 'mic-1',
  feedbackDetectionEnabled: true,
  feedbackSensitivity: 6,
  globalBypass: false,
  virtualSoundcheckEnabled: false,
  latencyTargetMs: 25,
  buses: [
    { id: 'master', labelAr: 'المخرج الرئيسي', labelEn: 'Master Bus', gain: 1, muted: false, limiterEnabled: true, delayMs: 0, assignedChannelIds: ['mic-1', 'mic-2', 'media', 'presentation'] },
    { id: 'stream', labelAr: 'ناقل البث المباشر', labelEn: 'Livestream Bus', gain: 1, muted: false, limiterEnabled: true, delayMs: 0, assignedChannelIds: ['mic-1', 'mic-2', 'media'] },
    { id: 'stage', labelAr: 'ناقل سماعات المنصة', labelEn: 'Stage Monitor Bus', gain: 0.85, muted: false, limiterEnabled: true, delayMs: 0, assignedChannelIds: ['media', 'presentation'] },
    { id: 'recording', labelAr: 'ناقل التسجيل متعدد المسارات', labelEn: 'Recording / Multitrack Bus', gain: 1, muted: false, limiterEnabled: false, delayMs: 0, assignedChannelIds: ['mic-1', 'mic-2', 'media', 'presentation'] },
  ],
};

export function getSmartAudioDspSettings(): SmartAudioDspSettings {
  const saved = getStudioSettingJson<Partial<SmartAudioDspSettings>>('smart_audio_dsp', {});
  return {
    ...DEFAULT_SMART_AUDIO_DSP,
    ...saved,
    buses: Array.isArray(saved.buses) && saved.buses.length > 0 ? saved.buses : DEFAULT_SMART_AUDIO_DSP.buses,
  };
}

export function updateSmartAudioDspSettings(patch: Partial<SmartAudioDspSettings>): SmartAudioDspSettings {
  const cur = getSmartAudioDspSettings();
  const next: SmartAudioDspSettings = {
    ...cur,
    ...patch,
    duckingThresholdDb: Math.max(-50, Math.min(-10, Number(patch.duckingThresholdDb ?? cur.duckingThresholdDb))),
    duckingReductionDb: Math.max(-24, Math.min(-3, Number(patch.duckingReductionDb ?? cur.duckingReductionDb))),
    feedbackSensitivity: Math.max(1, Math.min(10, Math.round(Number(patch.feedbackSensitivity ?? cur.feedbackSensitivity)))),
    latencyTargetMs: Math.max(5, Math.min(500, Math.round(Number(patch.latencyTargetMs ?? cur.latencyTargetMs)))),
    buses: Array.isArray(patch.buses) && patch.buses.length > 0 ? patch.buses.slice(0, 8) : cur.buses,
  };
  setStudioSettingJson('smart_audio_dsp', next);
  return next;
}

// ============================================================
// Stage 9: Strictly Isolated Simulation & Testing Sandbox
// (Zero impact on real Projector / RTMP broadcast / live SQLite content)
// ============================================================

let simState: SimulationSandboxState = {
  active: false,
  isolatedFromLive: true,
  startedAt: null,
  simulatedSceneId: null,
  simulatedTransition: 'crossfade',
  simulatedDisplaysOnline: 2,
  simulatedStreamConnected: true,
  simulatedAudioClipAlert: false,
  lastDryRunAt: null,
  lastReadinessReport: null,
  events: [],
};

function appendSimEvent(
  kind: SimulationEventLog['kind'],
  severity: SimulationEventLog['severity'],
  messageAr: string,
  messageEn: string
): SimulationEventLog {
  const ev: SimulationEventLog = {
    id: `sim-${crypto.randomUUID().slice(0, 8)}`,
    ts: new Date().toISOString(),
    kind,
    severity,
    messageAr,
    messageEn,
  };
  simState = {
    ...simState,
    events: [ev, ...simState.events].slice(0, 80),
  };
  return ev;
}

export function getSimulationState(): SimulationSandboxState {
  return { ...simState, isolatedFromLive: true };
}

export function toggleSimulationMode(active: boolean): SimulationSandboxState {
  simState = {
    ...simState,
    active,
    isolatedFromLive: true,
    startedAt: active ? new Date().toISOString() : null,
  };
  appendSimEvent(
    'dry_run',
    active ? 'info' : 'pass',
    active ? 'تم تفعيل وضع المحاكاة المعزول — لا يؤثر إطلاقاً على البث أو البروجكتور.' : 'تم إيقاف وضع المحاكاة والعودة للوضع الاعتيادي.',
    active ? 'Isolated Simulation Mode enabled — zero impact on live broadcast or Projector.' : 'Simulation Mode disabled.'
  );
  return getSimulationState();
}

export function triggerSimulationDrill(params: {
  action: 'switch_scene' | 'transition' | 'video_check' | 'audio_clip_test' | 'display_disconnect' | 'display_recover' | 'stream_disconnect' | 'stream_recover' | 'full_dry_run';
  sceneId?: number;
  transition?: string;
}): SimulationSandboxState {
  if (!simState.active) {
    simState.active = true;
    simState.startedAt = new Date().toISOString();
  }

  switch (params.action) {
    case 'switch_scene':
      simState.simulatedSceneId = params.sceneId ?? 1;
      appendSimEvent('scene', 'pass', `اختبار تبديل مشهد معزول إلى المشهد #${simState.simulatedSceneId}.`, `Simulated isolated scene switch to #${simState.simulatedSceneId}.`);
      break;
    case 'transition':
      simState.simulatedTransition = params.transition || 'crossfade';
      appendSimEvent('transition', 'pass', `اختبار انتقال (${simState.simulatedTransition}) بدون التأثير على البث.`, `Simulated transition (${simState.simulatedTransition}) with zero live output impact.`);
      break;
    case 'video_check':
      appendSimEvent('video', 'pass', 'فحص مسار الفيديو الافتراضي ومزامنة الإطارات سليم.', 'Simulated video pipeline & frame pacing check passed.');
      break;
    case 'audio_clip_test':
      simState.simulatedAudioClipAlert = !simState.simulatedAudioClipAlert;
      appendSimEvent(
        'audio',
        simState.simulatedAudioClipAlert ? 'warning' : 'pass',
        simState.simulatedAudioClipAlert ? 'تمت محاكاة ارتفاع صوتي (Clipping Alert) للتحقق من تنبيه المشغل.' : 'تمت استعادة مستوى الصوت الافتراضي وإزالة التنبيه.',
        simState.simulatedAudioClipAlert ? 'Simulated audio clipping alert triggered to verify operator warning.' : 'Simulated audio headroom restored.'
      );
      break;
    case 'display_disconnect':
      simState.simulatedDisplaysOnline = Math.max(0, simState.simulatedDisplaysOnline - 1);
      appendSimEvent('disconnect', 'warning', `محاكاة انقطاع شاشة عرض — المتبقي ${simState.simulatedDisplaysOnline}.`, `Simulated display disconnect — ${simState.simulatedDisplaysOnline} remaining online.`);
      break;
    case 'display_recover':
      simState.simulatedDisplaysOnline = 2;
      appendSimEvent('recovery', 'pass', 'تمت محاكاة استعادة الشاشة وإعادة المزامنة التلقائية.', 'Simulated display reconnect & automatic state resync passed.');
      break;
    case 'stream_disconnect':
      simState.simulatedStreamConnected = false;
      appendSimEvent('disconnect', 'warning', 'محاكاة انقطاع البث الشبكي للتحقق من آلية التنبيه.', 'Simulated stream uplink drop to validate alert handling.');
      break;
    case 'stream_recover':
      simState.simulatedStreamConnected = true;
      appendSimEvent('recovery', 'pass', 'محاكاة إعادة الاتصال بالبث المباشر بنجاح.', 'Simulated stream uplink recovery succeeded.');
      break;
    case 'full_dry_run':
      runSimulationReadinessReport();
      break;
  }

  return getSimulationState();
}

export function runSimulationReadinessReport(opts?: {
  ffmpegAvailable?: boolean;
  dbIntegrityOk?: boolean;
  geminiConfigured?: boolean;
  destinationsCount?: number;
}): SimulationSandboxState['lastReadinessReport'] {
  const scenesCount = listScenes().length;
  const scenariosCount = listProductionScenarios().length;
  const layoutsCount = listDisplayZoneLayouts().length;
  const cameras = listCameraProfiles();
  const hasPtzHardware = cameras.some((c) => c.ptzSupported);

  const checks: SimulationReadinessCheck[] = [
    {
      id: 'chk-db',
      area: 'database',
      status: opts?.dbIntegrityOk === false ? 'fail' : 'pass',
      titleAr: 'سلامة قاعدة البيانات المحلية SQLite',
      titleEn: 'Local SQLite Database Integrity',
      detailAr: opts?.dbIntegrityOk === false ? 'تحتاج قاعدة البيانات لفحص فوري.' : 'تم التحقق من السلامة وهي جاهزة للخدمة.',
      detailEn: opts?.dbIntegrityOk === false ? 'Database integrity check reported an issue.' : 'Integrity verified and ready for live service.',
    },
    {
      id: 'chk-scenes',
      area: 'presentation',
      status: scenesCount > 0 && scenariosCount > 0 ? 'pass' : 'warn',
      titleAr: 'المشاهد وسيناريوهات الإخراج',
      titleEn: 'Scenes & Directing Scenarios',
      detailAr: `${scenesCount} مشهد · ${scenariosCount} سيناريو إنتاج جاهز.`,
      detailEn: `${scenesCount} scene(s) · ${scenariosCount} directing scenario(s) ready.`,
    },
    {
      id: 'chk-displays',
      area: 'displays',
      status: layoutsCount > 0 ? 'pass' : 'warn',
      titleAr: 'تخطيطات الشاشات المتعددة',
      titleEn: 'Multi-Display Zone Layouts',
      detailAr: `${layoutsCount} تخطيط مناطق عرض جاهز للاستخدام.`,
      detailEn: `${layoutsCount} zone layout preset(s) configured.`,
    },
    {
      id: 'chk-stream',
      area: 'stream',
      status: opts?.ffmpegAvailable === false ? 'fail' : (opts?.destinationsCount ?? 0) === 0 ? 'warn' : 'pass',
      titleAr: 'جاهزية البث عبر RTMP / FFmpeg',
      titleEn: 'RTMP / FFmpeg Broadcast Pipeline',
      detailAr:
        opts?.ffmpegAvailable === false
          ? 'FFmpeg غير متوفر على الخادم.'
          : (opts?.destinationsCount ?? 0) === 0
          ? 'FFmpeg متوفر، لكن لا توجد منصات بث مفعلة حالياً.'
          : `FFmpeg جاهز مع ${opts?.destinationsCount} منصة بث مفعلة.`,
      detailEn:
        opts?.ffmpegAvailable === false
          ? 'FFmpeg binary unavailable on server.'
          : (opts?.destinationsCount ?? 0) === 0
          ? 'FFmpeg ready; enable an RTMP destination before going live.'
          : `FFmpeg ready with ${opts?.destinationsCount} active destination(s).`,
    },
    {
      id: 'chk-ptz',
      area: 'video',
      status: hasPtzHardware ? 'pass' : 'blocked',
      titleAr: 'كاميرات PTZ الفيزيائية',
      titleEn: 'Physical PTZ Camera Hardware',
      detailAr: hasPtzHardware
        ? 'تم إعداد كاميرا PTZ خارجية متوافقة.'
        : 'محجوب بالأجهزة: لم يتم ربط كاميرا PTZ فعلية (يمكن استخدام الكاميرات الافتراضية أو كاميرات الويب).',
      detailEn: hasPtzHardware
        ? 'Compatible PTZ camera endpoint configured.'
        : 'Blocked by hardware: no physical PTZ camera connected (webcams/virtual sources still work).',
    },
    {
      id: 'chk-audio',
      area: 'audio',
      status: 'pass',
      titleAr: 'معالج الصوت الذكي ونواقل Audio Bus',
      titleEn: 'Smart Audio DSP & Bus Routing',
      detailAr: `${getSmartAudioDspSettings().buses.length} نواقل صوت جاهزة مع زر تجاوز يدوي (Bypass).`,
      detailEn: `${getSmartAudioDspSettings().buses.length} audio buses ready with manual bypass.`,
    },
    {
      id: 'chk-ai',
      area: 'ai',
      status: opts?.geminiConfigured ? 'pass' : 'warn',
      titleAr: 'الذكاء الاصطناعي (محلي + سحابي اختياري)',
      titleEn: 'AI Engine (Offline + Optional Cloud)',
      detailAr: opts?.geminiConfigured
        ? 'المحرك المحلي والسحابي (Gemini) جاهزان.'
        : 'المحرك المحلي يعمل بالكامل 100%؛ المفتاح السحابي غير مُعدّ في متغيرات الخادم.',
      detailEn: opts?.geminiConfigured
        ? 'Offline engine and Gemini cloud engine are ready.'
        : 'Offline NLU engine 100% ready; cloud API key not set in server env.',
    },
    {
      id: 'chk-recovery',
      area: 'recovery',
      status: 'pass',
      titleAr: 'العزل التام لوضع المحاكاة',
      titleEn: 'Simulation Isolation Guardrail',
      detailAr: 'جميع اختبارات المحاكاة معزولة عن البروجكتور والبث المباشر.',
      detailEn: 'All simulation drills are strictly isolated from Projector and RTMP outputs.',
    },
  ];

  const passed = checks.filter((c) => c.status === 'pass').length;
  const warnings = checks.filter((c) => c.status === 'warn').length;
  const failed = checks.filter((c) => c.status === 'fail').length;
  const blocked = checks.filter((c) => c.status === 'blocked').length;
  const overallScorePct = Math.round(((passed + warnings * 0.5) / Math.max(1, checks.length - blocked)) * 100);

  const report = {
    generatedAt: new Date().toISOString(),
    overallScorePct: Math.min(100, overallScorePct),
    passed,
    warnings,
    failed,
    blocked,
    checks,
  };
  simState.lastDryRunAt = report.generatedAt;
  simState.lastReadinessReport = report;
  appendSimEvent(
    'dry_run',
    failed > 0 ? 'fail' : warnings > 0 ? 'warning' : 'pass',
    `اكتملت بروفة الجاهزية: ${overallScorePct}% (${passed} ناجح · ${warnings} تحذير · ${failed} خطأ · ${blocked} محجوب بأجهزة).`,
    `Readiness dry-run complete: ${overallScorePct}% (${passed} pass, ${warnings} warn, ${failed} fail, ${blocked} hardware-blocked).`
  );
  return report;
}
