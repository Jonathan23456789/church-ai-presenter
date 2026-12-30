import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { getDb } from './db';
import {
  findPresentationSnapshotConflicts,
  getState,
  restoreScopedPresentationSnapshot,
  type PresentationSnapshotFields,
  type PresentationSnapshotKey,
} from './presentationState';
import { recordStudioAudit } from './studioService';
import type {
  AgentPermissionCategory,
  AgentToolName,
  AgentUndoResult,
  AgentUndoStackItem,
  AgentUndoStatus,
} from '../src/shared/agentTypes';
import type { AgentRoleKey } from '../src/shared/types';

const DEFAULT_UNDO_TTL_MS = 30 * 60 * 1000; // 30 minutes
const MAX_UNDO_RECORDS = 40;

const ALLOWED_UPDATE_TABLES: Record<string, ReadonlySet<string>> = {
  media_items: new Set(['title', 'category', 'is_favorite', 'folder_id']),
  service_plans: new Set([
    'name',
    'theme_topic',
    'notes',
    'status',
    'is_template',
    'scheduled_date',
    'total_duration_sec',
    'sections_json',
    'items_json',
  ]),
};

const ALLOWED_INSERT_TABLES: Record<string, ReadonlySet<string>> = {
  announcements: new Set([
    'title',
    'body',
    'event_date',
    'media_id',
    'image_url',
    'display_duration_sec',
    'layout_preset',
    'target_service_plan_id',
    'is_active',
  ]),
  service_plans: new Set([
    'name',
    'theme_topic',
    'notes',
    'status',
    'is_template',
    'scheduled_date',
    'total_duration_sec',
    'sections_json',
    'items_json',
  ]),
};

const ALLOWED_APP_SETTING_KEYS = new Set(['ui_language', 'default_translation']);
const ALLOWED_BROADCAST_SETTING_KEYS = new Set([
  'active_scene_id',
  'active_lower_third',
  'audio_mixer_state',
]);

export type UndoStep =
  | {
      kind: 'presentation';
      keys: PresentationSnapshotKey[];
      before: Partial<PresentationSnapshotFields>;
      expectedAfter: Partial<PresentationSnapshotFields>;
    }
  | {
      kind: 'db_row_update';
      table: 'media_items' | 'service_plans';
      rowId: number;
      fields: string[];
      beforeValues: Record<string, unknown>;
      expectedAfterValues: Record<string, unknown>;
    }
  | {
      kind: 'db_row_insert';
      table: 'announcements' | 'service_plans';
      rowId: number;
      expectedAfterValues: Record<string, unknown>;
    }
  | {
      kind: 'app_settings';
      keys: string[];
      beforeValues: Record<string, string | null>;
      expectedAfterValues: Record<string, string>;
    }
  | {
      kind: 'broadcast_setting';
      key: 'active_scene_id' | 'active_lower_third' | 'audio_mixer_state';
      beforeRaw: string | null;
      expectedAfterRaw: string;
    };

export interface UndoRecord {
  id: string;
  actionId: string;
  tool: AgentToolName;
  category: AgentPermissionCategory;
  label: string;
  reversibility: 'reversible' | 'conditional';
  scopeLabelAr: string;
  scopeLabelEn: string;
  residualNoteAr?: string;
  residualNoteEn?: string;
  ownerSessionId: string | null;
  steps: UndoStep[];
  status: 'available' | 'undone' | 'expired';
  createdAt: string;
  expiresAtMs: number;
  expiresAt: string;
}

export class AgentUndoError extends Error {
  readonly code: string;
  readonly httpStatus: number;
  readonly status: AgentUndoStatus;
  readonly messageAr: string;
  readonly messageEn: string;

  constructor(params: {
    code: string;
    httpStatus: number;
    status: AgentUndoStatus;
    messageAr: string;
    messageEn: string;
  }) {
    super(`${params.messageEn} · ${params.messageAr}`);
    this.name = 'AgentUndoError';
    this.code = params.code;
    this.httpStatus = params.httpStatus;
    this.status = params.status;
    this.messageAr = params.messageAr;
    this.messageEn = params.messageEn;
  }
}

export interface UndoAuthorizationOptions {
  sessionId?: string | null;
  roleKey?: AgentRoleKey;
  allowAnySession?: boolean;
  authorizeTool?: (roleKey: AgentRoleKey, tool: AgentToolName, category: AgentPermissionCategory) => {
    allowed: boolean;
    reasonAr: string;
    reasonEn: string;
  };
}

const undoRegistry = new Map<string, UndoRecord>();

function normalizeScalar(value: unknown): unknown {
  if (value === undefined) return null;
  return value;
}

function valuesEqual(a: unknown, b: unknown): boolean {
  const na = normalizeScalar(a);
  const nb = normalizeScalar(b);
  if (Object.is(na, nb)) return true;
  if (typeof na === 'number' && typeof nb === 'number' && Number.isNaN(na) && Number.isNaN(nb)) {
    return true;
  }
  return JSON.stringify(na) === JSON.stringify(nb);
}

function runInSqliteTransaction<T>(db: DatabaseSync, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore if SQLite already rolled back
    }
    throw err;
  }
}

function assertValidUpdateStep(step: Extract<UndoStep, { kind: 'db_row_update' }>): void {
  const allowedCols = ALLOWED_UPDATE_TABLES[step.table];
  if (!allowedCols) {
    throw new AgentUndoError({
      code: 'UNDO_INVALID_TARGET',
      httpStatus: 422,
      status: 'failed',
      messageAr: 'جدول قاعدة البيانات غير مدعوم للتراجع.',
      messageEn: 'Unsupported database table for undo.',
    });
  }
  if (!Number.isInteger(step.rowId) || step.rowId <= 0 || step.fields.length === 0) {
    throw new AgentUndoError({
      code: 'UNDO_INVALID_TARGET',
      httpStatus: 422,
      status: 'failed',
      messageAr: 'معرف السجل أو الحقول غير صالحة للتراجع.',
      messageEn: 'Invalid undo row identifier or field list.',
    });
  }
  for (const field of step.fields) {
    if (!allowedCols.has(field)) {
      throw new AgentUndoError({
        code: 'UNDO_INVALID_TARGET',
        httpStatus: 422,
        status: 'failed',
        messageAr: `الحقل "${field}" غير مسموح بتعديله عبر التراجع.`,
        messageEn: `Field "${field}" is not allowlisted for undo.`,
      });
    }
  }
}

function assertValidInsertStep(step: Extract<UndoStep, { kind: 'db_row_insert' }>): void {
  const allowedCols = ALLOWED_INSERT_TABLES[step.table];
  if (!allowedCols || !Number.isInteger(step.rowId) || step.rowId <= 0) {
    throw new AgentUndoError({
      code: 'UNDO_INVALID_TARGET',
      httpStatus: 422,
      status: 'failed',
      messageAr: 'هدف حذف السجل غير صالح للتراجع.',
      messageEn: 'Invalid insert-reversal target for undo.',
    });
  }
  for (const field of Object.keys(step.expectedAfterValues)) {
    if (!allowedCols.has(field)) {
      throw new AgentUndoError({
        code: 'UNDO_INVALID_TARGET',
        httpStatus: 422,
        status: 'failed',
        messageAr: `الحقل "${field}" غير مسموح في التحقق من التراجع.`,
        messageEn: `Field "${field}" is not allowlisted for insert undo verification.`,
      });
    }
  }
}

function readRowColumns(
  db: DatabaseSync,
  table: string,
  rowId: number,
  columns: string[]
): Record<string, unknown> | null {
  if (columns.length === 0) return null;
  const colsSql = columns.map((c) => `"${c}"`).join(', ');
  const row = db
    .prepare(`SELECT ${colsSql} FROM "${table}" WHERE id = ?`)
    .get(rowId) as Record<string, unknown> | undefined;
  return row ? { ...row } : null;
}

function pruneExpiredAndOverflow(): void {
  const now = Date.now();
  for (const [id, rec] of undoRegistry.entries()) {
    if (rec.status === 'available' && rec.expiresAtMs <= now) {
      rec.status = 'expired';
    }
  }
  if (undoRegistry.size > MAX_UNDO_RECORDS) {
    const keys = Array.from(undoRegistry.keys());
    const overflow = undoRegistry.size - MAX_UNDO_RECORDS;
    for (let i = 0; i < overflow; i += 1) {
      undoRegistry.delete(keys[i]);
    }
  }
}

function toStackItem(rec: UndoRecord): AgentUndoStackItem {
  return {
    id: rec.id,
    actionId: rec.actionId,
    tool: rec.tool,
    label: rec.label,
    reversibility: rec.reversibility,
    scopeLabelAr: rec.scopeLabelAr,
    scopeLabelEn: rec.scopeLabelEn,
    residualNoteAr: rec.residualNoteAr,
    residualNoteEn: rec.residualNoteEn,
    createdAt: rec.createdAt,
    expiresAt: rec.expiresAt,
  };
}

export function createUndoRecord(params: {
  actionId: string;
  tool: AgentToolName;
  category: AgentPermissionCategory;
  label: string;
  reversibility?: 'reversible' | 'conditional';
  scopeLabelAr: string;
  scopeLabelEn: string;
  residualNoteAr?: string;
  residualNoteEn?: string;
  ownerSessionId?: string | null;
  steps: UndoStep[];
  ttlMs?: number;
}): UndoRecord {
  pruneExpiredAndOverflow();
  const id = `undo_${Date.now()}_${crypto.randomBytes(6).toString('hex')}`;
  const nowMs = Date.now();
  const ttlMs = typeof params.ttlMs === 'number' && params.ttlMs > 0 ? params.ttlMs : DEFAULT_UNDO_TTL_MS;
  const expiresAtMs = nowMs + ttlMs;
  const record: UndoRecord = {
    id,
    actionId: params.actionId,
    tool: params.tool,
    category: params.category,
    label: params.label,
    reversibility: params.reversibility || 'reversible',
    scopeLabelAr: params.scopeLabelAr,
    scopeLabelEn: params.scopeLabelEn,
    residualNoteAr: params.residualNoteAr,
    residualNoteEn: params.residualNoteEn,
    ownerSessionId: params.ownerSessionId || null,
    steps: params.steps,
    status: 'available',
    createdAt: new Date(nowMs).toISOString(),
    expiresAtMs,
    expiresAt: new Date(expiresAtMs).toISOString(),
  };
  undoRegistry.set(id, record);
  pruneExpiredAndOverflow();
  return record;
}

export function listUndoStack(sessionId?: string | null): AgentUndoStackItem[] {
  pruneExpiredAndOverflow();
  const items: AgentUndoStackItem[] = [];
  for (const rec of undoRegistry.values()) {
    if (rec.status !== 'available') continue;
    if (rec.ownerSessionId !== null && rec.ownerSessionId !== (sessionId || null)) {
      continue;
    }
    items.push(toStackItem(rec));
  }
  return items.reverse();
}

export function getLatestUndoId(sessionId?: string | null): string | null {
  const stack = listUndoStack(sessionId);
  return stack[0]?.id || null;
}

export function hasUndoRecord(undoId: string, sessionId?: string | null): boolean {
  pruneExpiredAndOverflow();
  const rec = undoRegistry.get(undoId);
  if (!rec || rec.status !== 'available') return false;
  if (sessionId !== undefined && rec.ownerSessionId !== null && rec.ownerSessionId !== sessionId) {
    return false;
  }
  return true;
}

export function getUndoRecordMeta(undoId: string): AgentUndoStackItem | null {
  pruneExpiredAndOverflow();
  const rec = undoRegistry.get(undoId);
  if (!rec || rec.status !== 'available') return null;
  return toStackItem(rec);
}

/** Expiring helper strictly for tests verifying TTL enforcement. */
export function expireUndoRecordForTests(undoId: string): void {
  const rec = undoRegistry.get(undoId);
  if (rec) {
    rec.expiresAtMs = Date.now() - 1000;
    rec.expiresAt = new Date(rec.expiresAtMs).toISOString();
  }
}

export function clearUndoRegistryForTests(): void {
  undoRegistry.clear();
}

export function captureAppSettings(keys: string[]): Record<string, string | null> {
  const db = getDb();
  const out: Record<string, string | null> = {};
  for (const key of keys) {
    if (!ALLOWED_APP_SETTING_KEYS.has(key)) continue;
    const row = db
      .prepare('SELECT value FROM app_settings WHERE key = ?')
      .get(key) as { value: string } | undefined;
    out[key] = row ? row.value : null;
  }
  return out;
}

export function captureBroadcastSettingRaw(
  key: 'active_scene_id' | 'active_lower_third' | 'audio_mixer_state'
): string | null {
  const db = getDb();
  const row = db
    .prepare('SELECT value FROM broadcast_settings WHERE key = ?')
    .get(key) as { value: string } | undefined;
  return row ? row.value : null;
}

export function captureDbRowValues(
  table: 'media_items' | 'service_plans' | 'announcements',
  rowId: number,
  columns: string[]
): Record<string, unknown> | null {
  const db = getDb();
  return readRowColumns(db, table, rowId, columns);
}

function checkStepConflicts(db: DatabaseSync, step: UndoStep): string[] {
  switch (step.kind) {
    case 'presentation': {
      return findPresentationSnapshotConflicts(step.keys, step.expectedAfter).map(
        (k) => `presentation.${k}`
      );
    }
    case 'db_row_update': {
      assertValidUpdateStep(step);
      const current = readRowColumns(db, step.table, step.rowId, step.fields);
      if (!current) return [`${step.table}#${step.rowId}:deleted`];
      const conflicts: string[] = [];
      for (const field of step.fields) {
        if (!valuesEqual(current[field], step.expectedAfterValues[field])) {
          conflicts.push(`${step.table}.${field}`);
        }
      }
      return conflicts;
    }
    case 'db_row_insert': {
      assertValidInsertStep(step);
      const cols = Object.keys(step.expectedAfterValues);
      const current = readRowColumns(db, step.table, step.rowId, cols);
      if (!current) return [`${step.table}#${step.rowId}:already_deleted`];
      const conflicts: string[] = [];
      for (const field of cols) {
        if (!valuesEqual(current[field], step.expectedAfterValues[field])) {
          conflicts.push(`${step.table}.${field}`);
        }
      }
      if (step.table === 'service_plans') {
        const calRef = db
          .prepare('SELECT COUNT(*) as c FROM calendar_events WHERE service_plan_id = ?')
          .get(step.rowId) as { c: number } | undefined;
        if (Number(calRef?.c || 0) > 0) {
          conflicts.push('calendar_events.service_plan_id');
        }
        const histRef = db
          .prepare('SELECT COUNT(*) as c FROM service_history WHERE service_plan_id = ?')
          .get(step.rowId) as { c: number } | undefined;
        if (Number(histRef?.c || 0) > 0) {
          conflicts.push('service_history.service_plan_id');
        }
      }
      return conflicts;
    }
    case 'app_settings': {
      const conflicts: string[] = [];
      for (const key of step.keys) {
        if (!ALLOWED_APP_SETTING_KEYS.has(key)) {
          conflicts.push(`app_settings.${key}:disallowed`);
          continue;
        }
        const row = db
          .prepare('SELECT value FROM app_settings WHERE key = ?')
          .get(key) as { value: string } | undefined;
        if (!valuesEqual(row ? row.value : null, step.expectedAfterValues[key])) {
          conflicts.push(`app_settings.${key}`);
        }
      }
      return conflicts;
    }
    case 'broadcast_setting': {
      if (!ALLOWED_BROADCAST_SETTING_KEYS.has(step.key)) {
        return [`broadcast_settings.${step.key}:disallowed`];
      }
      const row = db
        .prepare('SELECT value FROM broadcast_settings WHERE key = ?')
        .get(step.key) as { value: string } | undefined;
      const currentRaw = row ? row.value : null;
      if (currentRaw !== step.expectedAfterRaw) {
        return [`broadcast_settings.${step.key}`];
      }
      return [];
    }
  }
}

function applyDbStep(db: DatabaseSync, step: Exclude<UndoStep, { kind: 'presentation' }>): void {
  switch (step.kind) {
    case 'db_row_update': {
      assertValidUpdateStep(step);
      const setParts = step.fields.map((f) => `"${f}" = ?`);
      const params: Array<string | number | null> = step.fields.map((f) => {
        const v = step.beforeValues[f];
        if (v === null || v === undefined) return null;
        return typeof v === 'number' || typeof v === 'string' ? v : String(v);
      });
      if (step.table === 'media_items' || step.table === 'service_plans') {
        setParts.push(`updated_at = datetime('now')`);
      }
      params.push(step.rowId);
      const res = db
        .prepare(`UPDATE "${step.table}" SET ${setParts.join(', ')} WHERE id = ?`)
        .run(...params);
      if (Number(res.changes || 0) !== 1) {
        throw new Error(`Expected 1 updated row in ${step.table}#${step.rowId}`);
      }
      const verified = readRowColumns(db, step.table, step.rowId, step.fields);
      if (!verified) {
        throw new Error(`Post-undo verification failed: ${step.table}#${step.rowId} missing`);
      }
      for (const f of step.fields) {
        if (!valuesEqual(verified[f], step.beforeValues[f])) {
          throw new Error(`Post-undo verification mismatch on ${step.table}.${f}`);
        }
      }
      break;
    }

    case 'db_row_insert': {
      assertValidInsertStep(step);
      const res = db.prepare(`DELETE FROM "${step.table}" WHERE id = ?`).run(step.rowId);
      if (Number(res.changes || 0) !== 1) {
        throw new Error(`Expected 1 deleted row in ${step.table}#${step.rowId}`);
      }
      const check = db
        .prepare(`SELECT id FROM "${step.table}" WHERE id = ?`)
        .get(step.rowId) as { id: number } | undefined;
      if (check) {
        throw new Error(`Post-undo verification failed: ${step.table}#${step.rowId} still exists`);
      }
      break;
    }

    case 'app_settings': {
      for (const key of step.keys) {
        if (!ALLOWED_APP_SETTING_KEYS.has(key)) {
          throw new Error(`Disallowed app_setting key: ${key}`);
        }
        const prev = step.beforeValues[key];
        if (prev === null || prev === undefined) {
          db.prepare('DELETE FROM app_settings WHERE key = ?').run(key);
        } else {
          db.prepare(
            'INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)'
          ).run(key, prev);
        }
        const verified = db
          .prepare('SELECT value FROM app_settings WHERE key = ?')
          .get(key) as { value: string } | undefined;
        if (!valuesEqual(verified ? verified.value : null, prev ?? null)) {
          throw new Error(`Post-undo verification mismatch on app_settings.${key}`);
        }
      }
      break;
    }

    case 'broadcast_setting': {
      if (!ALLOWED_BROADCAST_SETTING_KEYS.has(step.key)) {
        throw new Error(`Disallowed broadcast_setting key: ${step.key}`);
      }
      if (step.beforeRaw === null || step.beforeRaw === undefined) {
        db.prepare('DELETE FROM broadcast_settings WHERE key = ?').run(step.key);
      } else {
        db.prepare(
          "INSERT OR REPLACE INTO broadcast_settings (key, value, updated_at) VALUES (?, ?, datetime('now'))"
        ).run(step.key, step.beforeRaw);
      }
      const verified = db
        .prepare('SELECT value FROM broadcast_settings WHERE key = ?')
        .get(step.key) as { value: string } | undefined;
      if ((verified ? verified.value : null) !== step.beforeRaw) {
        throw new Error(`Post-undo verification mismatch on broadcast_settings.${step.key}`);
      }
      break;
    }
  }
}

export function executeTransactionalUndo(
  undoId: string,
  options?: UndoAuthorizationOptions
): AgentUndoResult {
  pruneExpiredAndOverflow();
  const cleanId = String(undoId || '').trim();
  const rec = undoRegistry.get(cleanId);

  if (!rec) {
    throw new AgentUndoError({
      code: 'UNDO_NOT_FOUND',
      httpStatus: 404,
      status: 'not_found',
      messageAr: 'سجل التراجع غير موجود أو انتهت صلاحيته.',
      messageEn: 'Undo snapshot expired or not found.',
    });
  }

  if (rec.status === 'undone') {
    throw new AgentUndoError({
      code: 'UNDO_ALREADY_USED',
      httpStatus: 410,
      status: 'expired',
      messageAr: 'تم التراجع عن هذه العملية مسبقاً أو انتهت صلاحية السجل.',
      messageEn: 'Undo snapshot expired or not found (already reversed).',
    });
  }

  if (rec.status === 'expired' || rec.expiresAtMs <= Date.now()) {
    rec.status = 'expired';
    throw new AgentUndoError({
      code: 'UNDO_EXPIRED',
      httpStatus: 410,
      status: 'expired',
      messageAr: 'انتهت صلاحية سجل التراجع ولا يمكن إعادة استخدامه.',
      messageEn: 'Undo snapshot expired or not found (TTL elapsed).',
    });
  }

  const effectiveRole: AgentRoleKey | undefined = options?.roleKey;
  if (effectiveRole === 'viewer') {
    recordStudioAudit('viewer', 'AI Agent', 'AGENT_UNDO_BLOCKED', `Viewer blocked from undo ${rec.tool}`);
    throw new AgentUndoError({
      code: 'UNDO_FORBIDDEN',
      httpStatus: 403,
      status: 'forbidden',
      messageAr: 'دور المشاهد (Viewer) لا يملك صلاحية التراجع عن التغييرات.',
      messageEn: 'Read-only viewer role is not permitted to undo changes.',
    });
  }

  if (
    !options?.allowAnySession &&
    rec.ownerSessionId !== null &&
    rec.ownerSessionId !== (options?.sessionId || null)
  ) {
    recordStudioAudit(
      effectiveRole || 'operator',
      'AI Agent',
      'AGENT_UNDO_BLOCKED',
      `Session mismatch on undo ${rec.id} (${rec.tool})`
    );
    throw new AgentUndoError({
      code: 'UNDO_SESSION_MISMATCH',
      httpStatus: 403,
      status: 'forbidden',
      messageAr: 'لا يمكنك التراجع عن عملية تخص جلسة مشغل أخرى.',
      messageEn: 'Cannot undo an action created by another operator session.',
    });
  }

  if (effectiveRole && options?.authorizeTool) {
    const authz = options.authorizeTool(effectiveRole, rec.tool, rec.category);
    if (!authz.allowed) {
      recordStudioAudit(
        effectiveRole,
        'AI Agent',
        'AGENT_UNDO_BLOCKED',
        `Role ${effectiveRole} denied undo for ${rec.tool}`
      );
      throw new AgentUndoError({
        code: 'UNDO_FORBIDDEN',
        httpStatus: 403,
        status: 'forbidden',
        messageAr: `دورك الحالي لا يسمح بالتراجع عن "${rec.tool}".`,
        messageEn: `Current role is not authorized to undo "${rec.tool}".`,
      });
    }
  }

  const db = getDb();
  const reverseSteps = [...rec.steps].reverse();
  const dbSteps = reverseSteps.filter(
    (s): s is Exclude<UndoStep, { kind: 'presentation' }> => s.kind !== 'presentation'
  );
  const presSteps = reverseSteps.filter(
    (s): s is Extract<UndoStep, { kind: 'presentation' }> => s.kind === 'presentation'
  );

  try {
    // Run all DB precondition checks + mutations inside a single IMMEDIATE transaction
    if (dbSteps.length > 0) {
      runInSqliteTransaction(db, () => {
        const allConflicts: string[] = [];
        for (const step of reverseSteps) {
          allConflicts.push(...checkStepConflicts(db, step));
        }
        if (allConflicts.length > 0) {
          throw new AgentUndoError({
            code: 'UNDO_CONFLICT',
            httpStatus: 409,
            status: 'conflict',
            messageAr: `تعذر التراجع بأمان لأن البيانات تعدلت بعد تنفيذ العملية (${allConflicts.join('، ')}). تم الحفاظ على التغييرات الأحدث.`,
            messageEn: `Cannot safely undo because newer changes modified: ${allConflicts.join(', ')}. Newer changes were preserved.`,
          });
        }
        for (const step of dbSteps) {
          applyDbStep(db, step);
        }
      });
    } else {
      const presConflicts: string[] = [];
      for (const step of presSteps) {
        presConflicts.push(...checkStepConflicts(db, step));
      }
      if (presConflicts.length > 0) {
        throw new AgentUndoError({
          code: 'UNDO_CONFLICT',
          httpStatus: 409,
          status: 'conflict',
          messageAr: `تعذر التراجع بأمان لأن حالة العرض تعدلت بعد تنفيذ العملية (${presConflicts.join('، ')}). تم الحفاظ على التغييرات الأحدث.`,
          messageEn: `Cannot safely undo because newer changes modified: ${presConflicts.join(', ')}. Newer changes were preserved.`,
        });
      }
    }

    for (const pStep of presSteps) {
      const restored = restoreScopedPresentationSnapshot({
        keys: pStep.keys,
        before: pStep.before,
        expectedAfter: pStep.expectedAfter,
      });
      if (!restored.ok) {
        throw new AgentUndoError({
          code: restored.verificationFailed ? 'UNDO_VERIFICATION_FAILED' : 'UNDO_CONFLICT',
          httpStatus: restored.verificationFailed ? 422 : 409,
          status: restored.verificationFailed ? 'failed' : 'conflict',
          messageAr: restored.verificationFailed
            ? 'فشل التحقق من مطابقة حالة العرض بعد التراجع.'
            : `تعذر التراجع بأمان لأن حالة العرض تعدلت (${restored.conflictFields.join('، ')}).`,
          messageEn: restored.verificationFailed
            ? 'Post-undo presentation verification failed.'
            : `Cannot safely undo because presentation state changed (${restored.conflictFields.join(', ')}).`,
        });
      }
    }
  } catch (err) {
    if (err instanceof AgentUndoError) {
      recordStudioAudit(
        effectiveRole || 'director',
        'AI Agent',
        err.code === 'UNDO_CONFLICT' ? 'AGENT_UNDO_CONFLICT' : 'AGENT_UNDO_FAILED',
        `${rec.tool} (${rec.id}): ${err.messageEn}`
      );
      throw err;
    }
    const msg = err instanceof Error ? err.message : String(err);
    recordStudioAudit(
      effectiveRole || 'director',
      'AI Agent',
      'AGENT_UNDO_FAILED',
      `${rec.tool} (${rec.id}): ${msg}`
    );
    throw new AgentUndoError({
      code: 'UNDO_FAILED',
      httpStatus: 422,
      status: 'failed',
      messageAr: `فشل التراجع عن العملية (${rec.label}): ${msg}`,
      messageEn: `Failed to undo action (${rec.label}): ${msg}`,
    });
  }

  // Only mark undone AFTER every DB transaction & presentation verification succeeded!
  rec.status = 'undone';
  const nextUndoId = getLatestUndoId(options?.sessionId ?? rec.ownerSessionId);
  const partialReversal = rec.reversibility === 'conditional';
  const summaryAr = partialReversal
    ? `تم التراجع عن حالة العرض لـ (${rec.label})، لكن: ${rec.residualNoteAr || 'تبقى بعض الآثار المحفوظة.'}`
    : `تم التراجع بنجاح عن (${rec.label}) والتحقق من استعادة الحالة السابقة.`;
  const summaryEn = partialReversal
    ? `Reverted display state for (${rec.label}), note: ${rec.residualNoteEn || 'some persisted artifacts remain.'}`
    : `Successfully reversed (${rec.label}) and verified prior state restoration.`;

  recordStudioAudit(
    effectiveRole || 'director',
    'AI Agent',
    'AGENT_UNDO_SUCCEEDED',
    `${rec.tool} (${rec.id})${partialReversal ? ' [conditional]' : ''}`
  );

  return {
    success: true,
    undoId: rec.id,
    actionId: rec.actionId,
    tool: rec.tool,
    label: rec.label,
    status: 'undone',
    code: 'UNDONE',
    summaryAr,
    summaryEn,
    partialReversal,
    residualNoteAr: rec.residualNoteAr,
    residualNoteEn: rec.residualNoteEn,
    nextUndoId,
    verifiedPostState: true,
    state: getState(),
  };
}
