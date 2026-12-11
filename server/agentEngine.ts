// © 2026 Jonathan. All Rights Reserved.
import { getDb } from './db';

export interface AgentPermissionConfig {
  directExecution: boolean;
  categories: Record<string, boolean>;
}

export interface AgentAction {
  id: string;
  category: string;
  descriptionAr: string;
  descriptionEn: string;
  payload: Record<string, any>;
  status: 'pending' | 'approved' | 'rejected' | 'executing' | 'completed' | 'failed';
  resultSummary?: string;
}

export interface AgentPlan {
  taskId: string;
  query: string;
  summaryAr: string;
  summaryEn: string;
  actions: AgentAction[];
}

export const DEFAULT_PERMISSION_CONFIG: AgentPermissionConfig = {
  directExecution: false,
  categories: {
    search_hymns: true,
    search_bible: true,
    search_media: true,
    read_documents: true,
    open_files: true,
    navigate_slides: true,
    change_presentation: false,
    display_hymns: false,
    display_bible: false,
    play_audio: true,
    play_video: true,
    change_background: false,
    add_service_playlist: true,
    edit_service_plans: false,
    create_presentations: false,
    edit_presentation_content: false,
    manage_media_library: false,
    delete_files: false, // always requires explicit confirmation
    change_settings: false,
    manage_ai_permissions: false,
  },
};

let currentPermissions: AgentPermissionConfig = { ...DEFAULT_PERMISSION_CONFIG };

export function getAgentPermissions(): AgentPermissionConfig {
  return currentPermissions;
}

export function updateAgentPermissions(patch: Partial<AgentPermissionConfig>): AgentPermissionConfig {
  if (patch.directExecution !== undefined) {
    currentPermissions.directExecution = Boolean(patch.directExecution);
  }
  if (patch.categories) {
    currentPermissions.categories = {
      ...currentPermissions.categories,
      ...patch.categories,
    };
  }
  return currentPermissions;
}

/**
 * Validates whether an action category is permitted to execute automatically under current settings.
 */
export function isActionAutoPermitted(category: string): boolean {
  if (!currentPermissions.directExecution) return false;
  // Destructive actions like delete_files always require explicit confirmation regardless of settings
  if (category === 'delete_files') return false;
  return Boolean(currentPermissions.categories[category]);
}

/**
 * Plans multi-step agent actions based on a natural language query against local SQLite libraries.
 */
export async function planAgentTask(query: string, translationCode: string = 'SVD'): Promise<AgentPlan> {
  const db = getDb();
  const qLower = query.toLowerCase();
  const actions: AgentAction[] = [];
  let summaryAr = `تحليل الطلب وإنشاء خططة عمل محلية لـ: "${query}"`;
  let summaryEn = `Analyzing request and planning local execution for: "${query}"`;

  // 1. Detect if query mentions hymns or worship songs
  if (/ترنيمة|ترانيم|hymn|song|مزمور|صلوات/i.test(query)) {
    const term = query.replace(/(ترنيمة|ترانيم|عن|في|hymn|song|search)/gi, '').trim() || query;
    const stmt = db.prepare(`
      SELECT id, title, category FROM hymns 
      WHERE title LIKE ? OR lyrics_ar LIKE ? OR lyrics_en LIKE ? OR keywords LIKE ?
      LIMIT 3
    `);
    const matches = stmt.all(`%${term}%`, `%${term}%`, `%${term}%`, `%${term}%`) as any[];

    if (matches.length > 0) {
      actions.push({
        id: `act_${Date.now()}_1`,
        category: 'search_hymns',
        descriptionAr: `البحث في مكتبة الترانيم المحلية عن: "${term}"`,
        descriptionEn: `Search local hymn library for: "${term}"`,
        payload: { query: term, matches: matches.map(m => m.title) },
        status: 'pending',
      });
      actions.push({
        id: `act_${Date.now()}_2`,
        category: 'add_service_playlist',
        descriptionAr: `إضافة الترنيمة المقترحة (${matches[0].title}) إلى قائمة خدمة الاجتماع`,
        descriptionEn: `Add suggested hymn (${matches[0].title}) to service playlist`,
        payload: { hymnId: matches[0].id, title: matches[0].title },
        status: 'pending',
      });
    } else {
      actions.push({
        id: `act_${Date.now()}_1`,
        category: 'search_hymns',
        descriptionAr: `بحث شامل في قاعدة بيانات الترانيم المحلية عن: "${query}"`,
        descriptionEn: `Comprehensive local hymn search for: "${query}"`,
        payload: { query },
        status: 'pending',
      });
    }
  }

  // 2. Detect if query mentions Bible references or scripture
  if (/إصحاح|آية|سفر|bible|verse|john|psalm|يوحنا|مزمور|تكوين|متى/i.test(query)) {
    actions.push({
      id: `act_${Date.now()}_3`,
      category: 'search_bible',
      descriptionAr: `البحث في آيات الكتاب المقدس (${translationCode})`,
      descriptionEn: `Search Holy Bible verses (${translationCode})`,
      payload: { query, translation: translationCode },
      status: 'pending',
    });
  }

  // 3. Detect if query mentions media, PPTX, presentations, images, audio
  if (/عرض|بوربوينت|pptx|صورة|صوتية|فيديو|presentation|image|audio|video|media/i.test(query)) {
    actions.push({
      id: `act_${Date.now()}_4`,
      category: 'search_media',
      descriptionAr: `البحث في ملفات مركز الوسائط والروض التقديمية (PPTX)`,
      descriptionEn: `Search media center and presentations (PPTX)`,
      payload: { query },
      status: 'pending',
    });
  }

  // Fallback default action if no specific intent matched
  if (actions.length === 0) {
    actions.push({
      id: `act_${Date.now()}_5`,
      category: 'read_documents',
      descriptionAr: `فحص القواعد المحلية ومكتبة الكنيسة للطلب: "${query}"`,
      descriptionEn: `Inspect local databases and church library for: "${query}"`,
      payload: { query },
      status: 'pending',
    });
  }

  // Check auto-permission status for each action
  for (const act of actions) {
    if (isActionAutoPermitted(act.category)) {
      act.status = 'approved';
    }
  }

  return {
    taskId: `task_${Date.now()}`,
    query,
    summaryAr,
    summaryEn,
    actions,
  };
}
