import { getDb } from './db';
import type {
  LiveServiceNote,
  PresentationSlide,
  PresentationState,
  ServicePlaylistItem,
  ServiceRecoverySession,
  StageDisplayState,
} from '../src/shared/types';

export function listLiveServiceNotes(filters?: {
  servicePlanId?: number | null;
  segmentId?: string;
  q?: string;
  limit?: number;
}): LiveServiceNote[] {
  const db = getDb();
  const clauses: string[] = [];
  const params: Array<string | number> = [];

  if (typeof filters?.servicePlanId === 'number' && filters.servicePlanId > 0) {
    clauses.push('service_plan_id = ?');
    params.push(filters.servicePlanId);
  }
  if (filters?.segmentId && filters.segmentId.trim()) {
    clauses.push('segment_id = ?');
    params.push(filters.segmentId.trim());
  }
  if (filters?.q && filters.q.trim()) {
    const like = `%${filters.q.trim()}%`;
    clauses.push('(note_text LIKE ? OR segment_title LIKE ?)');
    params.push(like, like);
  }

  const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const limit = Math.min(200, Math.max(1, Number(filters?.limit || 80)));
  return db
    .prepare(
      `SELECT id, service_plan_id, segment_id, segment_title, note_text, timestamp_sec, created_at, updated_at
       FROM live_service_notes
       ${where}
       ORDER BY updated_at DESC, id DESC
       LIMIT ?`
    )
    .all(...params, limit) as unknown as LiveServiceNote[];
}

export function upsertLiveServiceNote(input: {
  id?: number;
  service_plan_id?: number | null;
  segment_id?: string;
  segment_title?: string;
  note_text: string;
  timestamp_sec?: number;
}): LiveServiceNote {
  const db = getDb();
  const noteText = String(input.note_text ?? '');
  const servicePlanId =
    typeof input.service_plan_id === 'number' && input.service_plan_id > 0
      ? input.service_plan_id
      : null;
  const segmentId = String(input.segment_id || '').trim();
  const segmentTitle = String(input.segment_title || '').trim();
  const timestampSec = Math.max(0, Math.round(Number(input.timestamp_sec) || 0));

  if (input.id && input.id > 0) {
    const existing = db
      .prepare('SELECT id FROM live_service_notes WHERE id = ?')
      .get(input.id) as { id: number } | undefined;
    if (existing) {
      db.prepare(
        `UPDATE live_service_notes
         SET service_plan_id = ?, segment_id = ?, segment_title = ?, note_text = ?, timestamp_sec = ?, updated_at = datetime('now')
         WHERE id = ?`
      ).run(servicePlanId, segmentId, segmentTitle, noteText, timestampSec, input.id);
      return db
        .prepare('SELECT * FROM live_service_notes WHERE id = ?')
        .get(input.id) as unknown as LiveServiceNote;
    }
  }

  const info = db
    .prepare(
      `INSERT INTO live_service_notes (service_plan_id, segment_id, segment_title, note_text, timestamp_sec)
       VALUES (?, ?, ?, ?, ?)`
    )
    .run(servicePlanId, segmentId, segmentTitle, noteText, timestampSec);
  return db
    .prepare('SELECT * FROM live_service_notes WHERE id = ?')
    .get(Number(info.lastInsertRowid)) as unknown as LiveServiceNote;
}

export function deleteLiveServiceNote(id: number): boolean {
  const db = getDb();
  const res = db.prepare('DELETE FROM live_service_notes WHERE id = ?').run(id);
  return Number(res.changes || 0) > 0;
}

const ACTIVE_SESSION_KEY = 'active_console';

export interface RecoveryCheckpointPayload {
  servicePlanId: number | null;
  serviceTitle: string;
  activeCueId: string | null;
  activeSectionIndex: number;
  activeItemType: PresentationState['activeItemType'];
  activeTitle: string;
  activeBibleContext?: PresentationState['activeBibleContext'];
  activeHymnId?: number;
  activeMediaId?: number;
  slideIndex: number;
  playbackSec: number;
  slides: PresentationSlide[];
  playlist: ServicePlaylistItem[];
  stageDisplay?: StageDisplayState;
}

/**
 * Single-row checkpoint upsert so crashes/refreshes never spawn duplicate recovery sessions.
 * Explicitly excludes camera/mic/broadcast/recording hardware flags (per safety spec).
 */
export function upsertRecoveryCheckpoint(payload: RecoveryCheckpointPayload): ServiceRecoverySession | null {
  try {
    const db = getDb();
    // Sanitize stage snapshot: paused timer so clocks don't auto-run unexpectedly, no hardware toggles
    const sanitizedStage: StageDisplayState | null = payload.stageDisplay
      ? {
          ...payload.stageDisplay,
          timer: {
            ...payload.stageDisplay.timer,
            running: false,
            startedAtMs: null,
          },
        }
      : null;

    db.prepare(
      `INSERT INTO service_recovery_sessions (
        session_key, service_plan_id, service_title, active_cue_id, active_section_index,
        active_item_type, active_title, bible_ref_json, hymn_id, media_id,
        slide_index, playback_sec, slides_json, playlist_json, stage_snapshot_json, status, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', datetime('now'))
      ON CONFLICT(session_key) DO UPDATE SET
        service_plan_id = excluded.service_plan_id,
        service_title = excluded.service_title,
        active_cue_id = excluded.active_cue_id,
        active_section_index = excluded.active_section_index,
        active_item_type = excluded.active_item_type,
        active_title = excluded.active_title,
        bible_ref_json = excluded.bible_ref_json,
        hymn_id = excluded.hymn_id,
        media_id = excluded.media_id,
        slide_index = excluded.slide_index,
        playback_sec = excluded.playback_sec,
        slides_json = excluded.slides_json,
        playlist_json = excluded.playlist_json,
        stage_snapshot_json = excluded.stage_snapshot_json,
        status = 'active',
        updated_at = datetime('now')`
    ).run(
      ACTIVE_SESSION_KEY,
      payload.servicePlanId ?? null,
      payload.serviceTitle || '',
      payload.activeCueId ?? null,
      Math.max(0, Math.round(payload.activeSectionIndex || 0)),
      payload.activeItemType || 'none',
      payload.activeTitle || '',
      payload.activeBibleContext ? JSON.stringify(payload.activeBibleContext) : '',
      payload.activeHymnId ?? null,
      payload.activeMediaId ?? null,
      Math.max(0, Math.round(payload.slideIndex || 0)),
      Math.max(0, Number(payload.playbackSec || 0)),
      JSON.stringify((payload.slides || []).slice(0, 60)),
      JSON.stringify((payload.playlist || []).slice(0, 120)),
      sanitizedStage ? JSON.stringify(sanitizedStage) : '{}'
    );

    return getRecoverySessionByKey(ACTIVE_SESSION_KEY);
  } catch {
    return null;
  }
}

export function getRecoverySessionByKey(sessionKey = ACTIVE_SESSION_KEY): ServiceRecoverySession | null {
  try {
    const db = getDb();
    const row = db
      .prepare('SELECT * FROM service_recovery_sessions WHERE session_key = ?')
      .get(sessionKey) as ServiceRecoverySession | undefined;
    return row || null;
  } catch {
    return null;
  }
}

export function getPendingRecoverySession(): ServiceRecoverySession | null {
  try {
    const db = getDb();
    const row = db
      .prepare(
        `SELECT * FROM service_recovery_sessions
         WHERE session_key = ? AND status = 'active'
         ORDER BY updated_at DESC LIMIT 1`
      )
      .get(ACTIVE_SESSION_KEY) as ServiceRecoverySession | undefined;
    if (!row) return null;
    // Do not prompt recovery if it was only the untouched default welcome screen with empty playlist and no plan
    const playlist = safeParseJson<ServicePlaylistItem[]>(row.playlist_json, []);
    const slides = safeParseJson<PresentationSlide[]>(row.slides_json, []);
    const hasMeaningfulState =
      Boolean(row.service_plan_id) ||
      playlist.length > 0 ||
      Boolean(row.hymn_id) ||
      Boolean(row.media_id) ||
      Boolean(row.bible_ref_json) ||
      (slides.length > 0 && slides[0]?.id !== 'welcome-slide');
    return hasMeaningfulState ? row : null;
  } catch {
    return null;
  }
}

export function markRecoverySessionStatus(
  status: 'resolved' | 'clean_exit',
  sessionId?: number
): ServiceRecoverySession | null {
  try {
    const db = getDb();
    if (sessionId && sessionId > 0) {
      db.prepare(
        `UPDATE service_recovery_sessions SET status = ?, updated_at = datetime('now') WHERE id = ?`
      ).run(status, sessionId);
    } else {
      db.prepare(
        `UPDATE service_recovery_sessions SET status = ?, updated_at = datetime('now') WHERE session_key = ?`
      ).run(status, ACTIVE_SESSION_KEY);
    }
    return getRecoverySessionByKey(ACTIVE_SESSION_KEY);
  } catch {
    return null;
  }
}

export function safeParseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw || !raw.trim()) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}
