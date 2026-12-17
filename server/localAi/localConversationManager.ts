// © 2026 Jonathan. All Rights Reserved.
import { getDb } from '../db';
import { clearConversationHistory, getRecentConversationTurns } from '../memoryService';
import type { BibleTranslationCode } from '../../src/shared/types';

export interface SessionBibleRef {
  bookCode: string;
  bookNameAr?: string;
  bookNameEn?: string;
  chapter: number;
  verseStart?: number;
  verseEnd?: number;
  translation: BibleTranslationCode;
}

export interface SessionHymnRef {
  hymnId: number;
  title: string;
}

export interface SessionMediaRef {
  mediaId: number;
  title: string;
}

export interface LocalConversationSessionState {
  sessionId: string;
  lastQuery: string;
  lastIntent: string;
  lastTopic: string;
  lastBibleRef: SessionBibleRef | null;
  lastHymn: SessionHymnRef | null;
  lastMedia: SessionMediaRef | null;
  rollingSummary: string;
  turnCount: number;
  updatedAt: string;
}

function safeJsonParse<T>(raw: unknown): T | null {
  if (!raw || typeof raw !== 'string') return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function getConversationSessionState(sessionId = 'default'): LocalConversationSessionState {
  const cleanId = String(sessionId || 'default').slice(0, 80);
  const db = getDb();
  const row = db.prepare('SELECT * FROM ai_sessions WHERE session_id = ?').get(cleanId) as
    | Record<string, unknown>
    | undefined;
  if (!row) {
    return {
      sessionId: cleanId,
      lastQuery: '',
      lastIntent: '',
      lastTopic: '',
      lastBibleRef: null,
      lastHymn: null,
      lastMedia: null,
      rollingSummary: '',
      turnCount: 0,
      updatedAt: '',
    };
  }
  return {
    sessionId: String(row.session_id),
    lastQuery: String(row.last_query || ''),
    lastIntent: String(row.last_intent || ''),
    lastTopic: String(row.last_topic || ''),
    lastBibleRef: safeJsonParse<SessionBibleRef>(row.last_bible_json),
    lastHymn: safeJsonParse<SessionHymnRef>(row.last_hymn_json),
    lastMedia: safeJsonParse<SessionMediaRef>(row.last_media_json),
    rollingSummary: String(row.rolling_summary || ''),
    turnCount: Number(row.turn_count || 0),
    updatedAt: String(row.updated_at || ''),
  };
}

export function updateConversationSessionState(
  sessionId = 'default',
  patch: Partial<{
    lastQuery: string;
    lastIntent: string;
    lastTopic: string;
    lastBibleRef: SessionBibleRef | null;
    lastHymn: SessionHymnRef | null;
    lastMedia: SessionMediaRef | null;
    rollingSummary: string;
    incrementTurn: boolean;
  }>
): LocalConversationSessionState {
  const cleanId = String(sessionId || 'default').slice(0, 80);
  const current = getConversationSessionState(cleanId);
  const nextBible = patch.lastBibleRef !== undefined ? patch.lastBibleRef : current.lastBibleRef;
  const nextHymn = patch.lastHymn !== undefined ? patch.lastHymn : current.lastHymn;
  const nextMedia = patch.lastMedia !== undefined ? patch.lastMedia : current.lastMedia;
  const nextQuery = patch.lastQuery !== undefined ? patch.lastQuery.slice(0, 500) : current.lastQuery;
  const nextIntent = patch.lastIntent !== undefined ? patch.lastIntent.slice(0, 80) : current.lastIntent;
  const nextTopic = patch.lastTopic !== undefined ? patch.lastTopic.slice(0, 120) : current.lastTopic;
  const nextTurnCount = current.turnCount + (patch.incrementTurn ? 1 : 0);

  let rolling = patch.rollingSummary !== undefined ? patch.rollingSummary : current.rollingSummary;
  if (patch.rollingSummary === undefined && patch.lastQuery) {
    const pieces: string[] = [];
    if (nextBible) {
      pieces.push(`Bible:${nextBible.bookCode} ${nextBible.chapter}${nextBible.verseStart ? `:${nextBible.verseStart}` : ''}`);
    }
    if (nextHymn) pieces.push(`Hymn:${nextHymn.title}`);
    if (nextMedia) pieces.push(`Media:${nextMedia.title}`);
    if (nextTopic) pieces.push(`Topic:${nextTopic}`);
    rolling = pieces.join(' | ').slice(0, 500);
  }

  const db = getDb();
  db.prepare(
    `INSERT INTO ai_sessions
      (session_id, last_query, last_intent, last_topic, last_bible_json, last_hymn_json, last_media_json, rolling_summary, turn_count, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
     ON CONFLICT(session_id) DO UPDATE SET
       last_query = excluded.last_query,
       last_intent = excluded.last_intent,
       last_topic = excluded.last_topic,
       last_bible_json = excluded.last_bible_json,
       last_hymn_json = excluded.last_hymn_json,
       last_media_json = excluded.last_media_json,
       rolling_summary = excluded.rolling_summary,
       turn_count = excluded.turn_count,
       updated_at = datetime('now')`
  ).run(
    cleanId,
    nextQuery,
    nextIntent,
    nextTopic,
    nextBible ? JSON.stringify(nextBible) : '',
    nextHymn ? JSON.stringify(nextHymn) : '',
    nextMedia ? JSON.stringify(nextMedia) : '',
    rolling,
    nextTurnCount
  );

  return getConversationSessionState(cleanId);
}

export function clearConversationSession(sessionId = 'default'): void {
  const cleanId = String(sessionId || 'default').slice(0, 80);
  clearConversationHistory(cleanId);
  getDb().prepare('DELETE FROM ai_sessions WHERE session_id = ?').run(cleanId);
}

export function getConversationContextSummary(sessionId = 'default', limit = 8) {
  const state = getConversationSessionState(sessionId);
  const turns = getRecentConversationTurns(sessionId, limit);
  return { state, turns };
}
