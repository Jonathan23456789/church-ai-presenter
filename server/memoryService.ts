// © 2026 Jonathan. All Rights Reserved.
import { getDb } from './db';
import { normalizeArabicRich } from '../src/shared/arabicNlu';
import type { AiMemoryCategory, AiMemoryRecord } from '../src/shared/types';

const SECRET_PATTERNS: RegExp[] = [
  /AIza[0-9A-Za-z\-_]{16,}/g,
  /sk-[0-9A-Za-z\-_]{16,}/g,
  /sk-ant-[0-9A-Za-z\-_]{16,}/g,
  /Bearer\s+[0-9A-Za-z\-_.=]{16,}/gi,
  /(?:api[_-]?key|secret|password|passwd|pin|token)\s*[:=]\s*['"]?[0-9A-Za-z\-_.]{6,}['"]?/gi,
];

export function containsSensitiveSecret(text: string): boolean {
  if (!text) return false;
  return SECRET_PATTERNS.some((rx) => {
    rx.lastIndex = 0;
    return rx.test(text);
  });
}

export function redactSensitiveText(text: string): string {
  let clean = String(text || '');
  for (const rx of SECRET_PATTERNS) {
    rx.lastIndex = 0;
    clean = clean.replace(rx, '[REDACTED]');
  }
  return clean;
}

function mapMemoryRow(r: Record<string, any>): AiMemoryRecord {
  return {
    id: Number(r.id),
    category: (r.category || 'fact') as AiMemoryCategory,
    memoryKey: String(r.memory_key || ''),
    memoryValue: String(r.memory_value || ''),
    contextTags: String(r.context_tags || ''),
    importance: Number(r.importance ?? 0.7),
    usageCount: Number(r.usage_count ?? 1),
    shareWithCloud: Boolean(Number(r.share_with_cloud ?? 0)),
    createdAt: String(r.created_at || ''),
    updatedAt: String(r.updated_at || ''),
  };
}

export function saveAiMemory(input: {
  category: AiMemoryCategory;
  memoryKey: string;
  memoryValue: string;
  contextTags?: string;
  importance?: number;
  shareWithCloud?: boolean;
}): AiMemoryRecord {
  const db = getDb();
  const key = redactSensitiveText((input.memoryKey || '').trim()).slice(0, 120);
  const value = redactSensitiveText((input.memoryValue || '').trim()).slice(0, 800);
  const tags = redactSensitiveText((input.contextTags || '').trim()).slice(0, 200);
  if (!key || !value) {
    throw new Error('Memory key and value are required');
  }

  const importance = Math.max(0.1, Math.min(1, Number(input.importance ?? 0.75)));
  const existing = db
    .prepare('SELECT * FROM ai_memories WHERE category = ? AND memory_key = ? LIMIT 1')
    .get(input.category, key) as Record<string, any> | undefined;

  if (existing) {
    const nextImportance = Math.min(1, Math.max(Number(existing.importance || 0.7), importance));
    db.prepare(
      `UPDATE ai_memories
       SET memory_value = ?,
           context_tags = ?,
           importance = ?,
           usage_count = usage_count + 1,
           share_with_cloud = COALESCE(?, share_with_cloud),
           updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      value,
      tags || String(existing.context_tags || ''),
      nextImportance,
      typeof input.shareWithCloud === 'boolean' ? (input.shareWithCloud ? 1 : 0) : null,
      existing.id
    );
    const updated = db.prepare('SELECT * FROM ai_memories WHERE id = ?').get(existing.id) as Record<string, any>;
    return mapMemoryRow(updated);
  }

  const res = db
    .prepare(
      `INSERT INTO ai_memories (category, memory_key, memory_value, context_tags, importance, usage_count, share_with_cloud)
       VALUES (?, ?, ?, ?, ?, 1, ?)`
    )
    .run(input.category, key, value, tags, importance, input.shareWithCloud ? 1 : 0);

  const created = db.prepare('SELECT * FROM ai_memories WHERE id = ?').get(res.lastInsertRowid) as Record<string, any>;
  return mapMemoryRow(created);
}

export function listAiMemories(filter?: {
  category?: AiMemoryCategory;
  query?: string;
  shareWithCloudOnly?: boolean;
  limit?: number;
}): AiMemoryRecord[] {
  const db = getDb();
  let sql = 'SELECT * FROM ai_memories WHERE 1=1';
  const params: Array<string | number> = [];
  if (filter?.category) {
    sql += ' AND category = ?';
    params.push(filter.category);
  }
  if (filter?.shareWithCloudOnly) {
    sql += ' AND share_with_cloud = 1';
  }
  if (filter?.query && filter.query.trim()) {
    const q = `%${filter.query.trim()}%`;
    sql += ' AND (memory_key LIKE ? OR memory_value LIKE ? OR context_tags LIKE ?)';
    params.push(q, q, q);
  }
  sql += ' ORDER BY importance DESC, usage_count DESC, updated_at DESC LIMIT ?';
  params.push(Math.max(1, Math.min(200, Number(filter?.limit ?? 50))));

  const rows = db.prepare(sql).all(...params) as Array<Record<string, any>>;
  return rows.map(mapMemoryRow);
}

export function retrieveRelevantMemories(
  query: string,
  options?: { limit?: number; shareWithCloudOnly?: boolean }
): AiMemoryRecord[] {
  const all = listAiMemories({
    shareWithCloudOnly: options?.shareWithCloudOnly,
    limit: 120,
  });
  if (all.length === 0) return [];
  const normQ = normalizeArabicRich(query || '');
  const tokens = normQ.split(/\s+/).filter((t) => t.length >= 2);

  const scored = all.map((m) => {
    const haystack = normalizeArabicRich(`${m.memoryKey} ${m.memoryValue} ${m.contextTags} ${m.category}`);
    let lexical = 0;
    for (const tok of tokens) {
      if (haystack.includes(tok)) lexical += 0.35;
    }
    const frequencyBoost = Math.min(0.25, m.usageCount * 0.03);
    const score = lexical + m.importance * 0.4 + frequencyBoost;
    return { memory: m, score };
  });

  scored.sort((a, b) => b.score - a.score);
  const limit = Math.max(1, Math.min(20, Number(options?.limit ?? 6)));
  return scored.slice(0, limit).map((s) => s.memory);
}

export function updateAiMemoryShareFlag(id: number, shareWithCloud: boolean): AiMemoryRecord | null {
  const db = getDb();
  db.prepare("UPDATE ai_memories SET share_with_cloud = ?, updated_at = datetime('now') WHERE id = ?").run(
    shareWithCloud ? 1 : 0,
    id
  );
  const row = db.prepare('SELECT * FROM ai_memories WHERE id = ?').get(id) as Record<string, any> | undefined;
  return row ? mapMemoryRow(row) : null;
}

export function deleteAiMemory(id: number): void {
  getDb().prepare('DELETE FROM ai_memories WHERE id = ?').run(id);
}

export function clearAiMemories(category?: AiMemoryCategory): void {
  const db = getDb();
  if (category) {
    db.prepare('DELETE FROM ai_memories WHERE category = ?').run(category);
  } else {
    db.prepare('DELETE FROM ai_memories').run();
  }
}

export function recordConversationTurn(input: {
  sessionId?: string;
  role: 'user' | 'assistant' | 'system';
  providerId: string;
  modelId?: string;
  content: string;
  intent?: string;
  metadata?: Record<string, unknown>;
}): void {
  const db = getDb();
  const cleanContent = redactSensitiveText(input.content || '').slice(0, 4000);
  if (!cleanContent) return;
  db.prepare(
    `INSERT INTO ai_conversations (session_id, role, provider_id, model_id, content, intent, metadata_json)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    (input.sessionId || 'default').slice(0, 80),
    input.role,
    input.providerId || 'offline',
    input.modelId || '',
    cleanContent,
    input.intent || '',
    JSON.stringify(input.metadata || {})
  );
}

export function listConversationHistory(sessionId = 'default', limit = 30) {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT id, session_id, role, provider_id, model_id, content, intent, metadata_json, created_at
       FROM ai_conversations
       WHERE session_id = ?
       ORDER BY id DESC
       LIMIT ?`
    )
    .all(sessionId, Math.max(1, Math.min(100, limit))) as Array<Record<string, any>>;

  return rows.reverse().map((r) => ({
    id: Number(r.id),
    sessionId: String(r.session_id),
    role: String(r.role) as 'user' | 'assistant' | 'system',
    providerId: String(r.provider_id),
    modelId: String(r.model_id || ''),
    content: String(r.content || ''),
    intent: String(r.intent || ''),
    metadata: (() => {
      try {
        return JSON.parse(String(r.metadata_json || '{}'));
      } catch {
        return {};
      }
    })(),
    createdAt: String(r.created_at || ''),
  }));
}

export function clearConversationHistory(sessionId = 'default'): void {
  const cleanId = String(sessionId || 'default').slice(0, 80);
  getDb().prepare('DELETE FROM ai_conversations WHERE session_id = ?').run(cleanId);
}

export function getRecentConversationTurns(sessionId = 'default', limit = 8) {
  return listConversationHistory(sessionId, limit);
}

export function recordProviderUsage(input: {
  providerId: string;
  modelId?: string;
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
  latencyMs?: number;
  success: boolean;
  errorMessage?: string;
}): void {
  const db = getDb();
  db.prepare(
    `INSERT INTO ai_provider_usage (provider_id, model_id, prompt_tokens, completion_tokens, total_tokens, latency_ms, success, error_message)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    input.providerId,
    input.modelId || '',
    Math.max(0, Number(input.promptTokens || 0)),
    Math.max(0, Number(input.completionTokens || 0)),
    Math.max(0, Number(input.totalTokens || 0)),
    Math.max(0, Number(input.latencyMs || 0)),
    input.success ? 1 : 0,
    redactSensitiveText(input.errorMessage || '').slice(0, 300)
  );
}

export function getProviderUsageStats() {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT provider_id,
              COUNT(*) AS calls,
              COALESCE(SUM(total_tokens), 0) AS total_tokens,
              COALESCE(ROUND(AVG(latency_ms)), 0) AS avg_latency_ms,
              SUM(CASE WHEN success = 0 THEN 1 ELSE 0 END) AS failures
       FROM ai_provider_usage
       GROUP BY provider_id
       ORDER BY calls DESC`
    )
    .all() as Array<Record<string, any>>;

  return rows.map((r) => ({
    providerId: String(r.provider_id),
    calls: Number(r.calls || 0),
    totalTokens: Number(r.total_tokens || 0),
    avgLatencyMs: Number(r.avg_latency_ms || 0),
    failures: Number(r.failures || 0),
  }));
}

export function learnFromActionExecution(params: {
  tool: string;
  payload: Record<string, unknown>;
  summary: string;
}): void {
  try {
    const { tool, payload, summary } = params;
    if ((tool === 'display_bible' || tool === 'open_bible_chapter') && payload.bookCode) {
      const code = String(payload.bookCode).toUpperCase();
      saveAiMemory({
        category: 'frequent_book',
        memoryKey: `book:${code}`,
        memoryValue: `تم استخدام سفر ${code} (${summary})`,
        contextTags: `bible,${code},scripture`,
        importance: 0.78,
      });
    } else if ((tool === 'display_hymn' || tool === 'open_hymn') && payload.hymnId) {
      saveAiMemory({
        category: 'favorite_hymn',
        memoryKey: `hymn:${payload.hymnId}`,
        memoryValue: summary.slice(0, 180),
        contextTags: `hymn,${payload.hymnId}`,
        importance: 0.76,
      });
    } else if (tool === 'update_app_setting') {
      if (payload.default_translation) {
        saveAiMemory({
          category: 'preference',
          memoryKey: 'default_translation',
          memoryValue: `الترجمة المفضلة للخدمة: ${payload.default_translation}`,
          contextTags: 'preference,translation,bible',
          importance: 0.85,
        });
      }
      if (payload.ui_language) {
        saveAiMemory({
          category: 'preference',
          memoryKey: 'ui_language',
          memoryValue: `لغة الواجهة المفضلة: ${payload.ui_language}`,
          contextTags: 'preference,language',
          importance: 0.82,
        });
      }
    } else if (tool !== 'recall_conversation_memory') {
      saveAiMemory({
        category: 'frequent_command',
        memoryKey: `tool:${tool}`,
        memoryValue: summary.slice(0, 200),
        contextTags: `command,${tool}`,
        importance: 0.65,
      });
    }
  } catch {
    // Non-fatal memory hook
  }
}
