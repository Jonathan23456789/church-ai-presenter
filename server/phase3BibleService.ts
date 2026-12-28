// © 2026 Jonathan. All Rights Reserved.
// Phase 3 Bible Study Sessions, Linked Notes, Slide Deck Generation,
// and Verified Offline-First AI Bible Study Assistant.
import crypto from 'node:crypto';
import { getDb } from './db';
import {
  getBooks,
  getChapterVerses,
  getVersesRange,
  resolveBibleReference,
  searchBible,
} from './bibleService';
import {
  getCrossReferencesForPassage,
  listCommentaries,
  listDictionaryEntries,
  searchBibleByMeaning,
} from './bibleStudyService';
import {
  getPassageResearchBundle,
  listInterpretationMethods,
  listTheologicalTraditions,
} from './bibleResearchService';
import { getServerGeminiClient, PRIMARY_ANALYZE_MODEL } from './geminiClient';
import { assertOutboundAllowed, getOfflinePolicySummary } from './localAi/offlinePolicyManager';
import type {
  BibleLinkedPassage,
  BibleStudyAssistantResult,
  BibleStudyNote,
  BibleStudyOutlineBlock,
  BibleStudySession,
  BibleTranslationCode,
  BibleVerse,
  PresentationSlide,
  UILanguage,
} from '../src/shared/types';

let phase3BibleSchemaReady = false;

export function ensurePhase3BibleSchema(): void {
  const db = getDb();
  if (phase3BibleSchemaReady) {
    try {
      db.prepare('SELECT 1 FROM bible_study_sessions LIMIT 1').get();
      return;
    } catch {
      phase3BibleSchemaReady = false;
    }
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS bible_study_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      topic TEXT NOT NULL DEFAULT '',
      book_code TEXT NOT NULL DEFAULT 'JHN',
      chapter INTEGER NOT NULL DEFAULT 3,
      verse_start INTEGER NOT NULL DEFAULT 16,
      verse_end INTEGER NOT NULL DEFAULT 16,
      translation TEXT NOT NULL DEFAULT 'SVD',
      general_notes TEXT NOT NULL DEFAULT '',
      outline_blocks_json TEXT NOT NULL DEFAULT '[]',
      ai_insights_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS bible_study_notes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id INTEGER NOT NULL,
      translation TEXT NOT NULL DEFAULT 'SVD',
      book_code TEXT NOT NULL,
      chapter INTEGER NOT NULL,
      verse_start INTEGER NOT NULL,
      verse_end INTEGER NOT NULL,
      reference_label TEXT NOT NULL DEFAULT '',
      verse_text TEXT NOT NULL DEFAULT '',
      note_text TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (session_id) REFERENCES bible_study_sessions(id) ON DELETE CASCADE
    );
  `);

  // Safe additive migrations for optional & multi-passage Bible links on study sessions
  try {
    const cols = new Set(
      (db.prepare('PRAGMA table_info(bible_study_sessions)').all() as Array<{ name: string }>).map((c) => c.name)
    );
    if (!cols.has('is_linked')) {
      db.exec('ALTER TABLE bible_study_sessions ADD COLUMN is_linked INTEGER NOT NULL DEFAULT 1;');
    }
    if (!cols.has('linked_passages_json')) {
      db.exec("ALTER TABLE bible_study_sessions ADD COLUMN linked_passages_json TEXT NOT NULL DEFAULT '[]';");
    }
  } catch {
    // ignore if table not ready
  }

  phase3BibleSchemaReady = true;
}

function parseJsonSafe<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function mapSessionRow(row: Record<string, any>, notes: BibleStudyNote[]): BibleStudySession {
  const isLinked = row.is_linked === undefined || row.is_linked === null
    ? Boolean(row.book_code && Number(row.chapter) > 0)
    : Boolean(row.is_linked) && Boolean(row.book_code && Number(row.chapter) > 0);
  const linkedPassages = parseJsonSafe<BibleLinkedPassage[]>(row.linked_passages_json, []);
  return {
    id: Number(row.id),
    title: String(row.title || ''),
    topic: String(row.topic || ''),
    is_linked: isLinked || linkedPassages.length > 0,
    book_code: isLinked ? String(row.book_code || '') : '',
    chapter: isLinked ? Number(row.chapter || 1) : 0,
    verse_start: isLinked ? Number(row.verse_start || 1) : 0,
    verse_end: isLinked ? Number(row.verse_end || 1) : 0,
    translation: (row.translation === 'WEB' ? 'WEB' : 'SVD') as BibleTranslationCode,
    linked_passages: Array.isArray(linkedPassages) ? linkedPassages : [],
    general_notes: String(row.general_notes || ''),
    outline_blocks: parseJsonSafe<BibleStudyOutlineBlock[]>(row.outline_blocks_json, []),
    ai_insights: parseJsonSafe<BibleStudyAssistantResult[]>(row.ai_insights_json, []),
    notes,
    created_at: String(row.created_at || ''),
    updated_at: String(row.updated_at || ''),
  };
}

function listNotesForSession(sessionId: number): BibleStudyNote[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM bible_study_notes WHERE session_id = ? ORDER BY sort_order ASC, id ASC')
    .all(sessionId) as Array<Record<string, any>>;
  return rows.map((r) => ({
    id: Number(r.id),
    session_id: Number(r.session_id),
    translation: (r.translation === 'WEB' ? 'WEB' : 'SVD') as BibleTranslationCode,
    book_code: String(r.book_code),
    chapter: Number(r.chapter),
    verse_start: Number(r.verse_start),
    verse_end: Number(r.verse_end),
    reference_label: String(r.reference_label || ''),
    verse_text: String(r.verse_text || ''),
    note_text: String(r.note_text || ''),
    sort_order: Number(r.sort_order || 0),
    created_at: String(r.created_at || ''),
    updated_at: String(r.updated_at || ''),
  }));
}

export function listStudySessions(): BibleStudySession[] {
  ensurePhase3BibleSchema();
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM bible_study_sessions ORDER BY updated_at DESC, id DESC')
    .all() as Array<Record<string, any>>;
  return rows.map((r) => mapSessionRow(r, listNotesForSession(Number(r.id))));
}

export function getStudySession(sessionId: number): BibleStudySession | null {
  ensurePhase3BibleSchema();
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM bible_study_sessions WHERE id = ?')
    .get(sessionId) as Record<string, any> | undefined;
  if (!row) return null;
  return mapSessionRow(row, listNotesForSession(sessionId));
}

export function createStudySession(input: {
  title: string;
  topic?: string;
  isLinked?: boolean;
  bookCode?: string;
  chapter?: number;
  verseStart?: number;
  verseEnd?: number;
  translation?: BibleTranslationCode;
  linkedPassages?: BibleLinkedPassage[];
  generalNotes?: string;
  outlineBlocks?: BibleStudyOutlineBlock[];
}): BibleStudySession {
  ensurePhase3BibleSchema();
  const title = (input.title || '').trim();
  if (!title) throw new Error('Study session title is required');

  const translation: BibleTranslationCode = input.translation === 'WEB' ? 'WEB' : 'SVD';
  const linkedPassages = Array.isArray(input.linkedPassages)
    ? input.linkedPassages
        .filter((p) => p && p.book_code && Number(p.chapter) > 0)
        .map((p, idx) => {
          const vs = Math.max(1, Number(p.verse_start || 1));
          const ve = Math.max(vs, Number(p.verse_end || vs));
          return {
            id: String(p.id || `lp-${Date.now()}-${idx}`),
            book_code: String(p.book_code).toUpperCase().slice(0, 6),
            chapter: Math.max(1, Number(p.chapter)),
            verse_start: vs,
            verse_end: ve,
            translation: (p.translation === 'WEB' ? 'WEB' : 'SVD') as BibleTranslationCode,
            label: p.label ? String(p.label).slice(0, 80) : undefined,
          };
        })
    : [];

  const explicitlyUnlinked = input.isLinked === false;
  const hasPrimary = !explicitlyUnlinked && Boolean(input.bookCode && Number(input.chapter) > 0);
  const effectiveBookCode = hasPrimary
    ? String(input.bookCode).toUpperCase().slice(0, 6)
    : linkedPassages[0]?.book_code || '';
  const effectiveChapter = hasPrimary
    ? Math.max(1, Number(input.chapter))
    : linkedPassages[0]?.chapter || 0;
  const effectiveVerseStart = hasPrimary
    ? Math.max(1, Number(input.verseStart || 1))
    : linkedPassages[0]?.verse_start || 0;
  const effectiveVerseEnd = hasPrimary
    ? Math.max(effectiveVerseStart, Number(input.verseEnd || effectiveVerseStart))
    : linkedPassages[0]?.verse_end || 0;
  const isLinkedFlag = !explicitlyUnlinked && Boolean(effectiveBookCode && effectiveChapter > 0) ? 1 : 0;

  const db = getDb();
  const res = db
    .prepare(
      `INSERT INTO bible_study_sessions
       (title, topic, is_linked, book_code, chapter, verse_start, verse_end, translation, linked_passages_json, general_notes, outline_blocks_json, ai_insights_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]')`
    )
    .run(
      title,
      String(input.topic || '').trim(),
      isLinkedFlag,
      isLinkedFlag ? effectiveBookCode : '',
      isLinkedFlag ? effectiveChapter : 0,
      isLinkedFlag ? effectiveVerseStart : 0,
      isLinkedFlag ? effectiveVerseEnd : 0,
      translation,
      JSON.stringify(explicitlyUnlinked ? [] : linkedPassages),
      String(input.generalNotes || ''),
      JSON.stringify(Array.isArray(input.outlineBlocks) ? input.outlineBlocks : [])
    );

  return getStudySession(Number(res.lastInsertRowid))!;
}

export function updateStudySession(
  sessionId: number,
  updates: {
    title?: string;
    topic?: string;
    isLinked?: boolean;
    bookCode?: string;
    chapter?: number;
    verseStart?: number;
    verseEnd?: number;
    translation?: BibleTranslationCode;
    linkedPassages?: BibleLinkedPassage[];
    generalNotes?: string;
    outlineBlocks?: BibleStudyOutlineBlock[];
    aiInsights?: BibleStudyAssistantResult[];
  }
): BibleStudySession {
  ensurePhase3BibleSchema();
  const existing = getStudySession(sessionId);
  if (!existing) throw new Error('Study session not found');

  const title = updates.title !== undefined ? updates.title.trim() || existing.title : existing.title;
  const topic = updates.topic !== undefined ? updates.topic.trim() : existing.topic;
  const translation = updates.translation ? (updates.translation === 'WEB' ? 'WEB' : 'SVD') : existing.translation;
  const generalNotes = updates.generalNotes !== undefined ? String(updates.generalNotes) : existing.general_notes;
  const outlineBlocks = updates.outlineBlocks !== undefined ? updates.outlineBlocks : existing.outline_blocks;
  const aiInsights = updates.aiInsights !== undefined ? updates.aiInsights : existing.ai_insights;

  let nextLinkedPassages =
    updates.linkedPassages !== undefined
      ? updates.linkedPassages
          .filter((p) => p && p.book_code && Number(p.chapter) > 0)
          .map((p, idx) => {
            const vs = Math.max(1, Number(p.verse_start || 1));
            const ve = Math.max(vs, Number(p.verse_end || vs));
            return {
              id: String(p.id || `lp-${Date.now()}-${idx}`),
              book_code: String(p.book_code).toUpperCase().slice(0, 6),
              chapter: Math.max(1, Number(p.chapter)),
              verse_start: vs,
              verse_end: ve,
              translation: (p.translation === 'WEB' ? 'WEB' : 'SVD') as BibleTranslationCode,
              label: p.label ? String(p.label).slice(0, 80) : undefined,
            };
          })
      : existing.linked_passages || [];

  let isLinked = updates.isLinked !== undefined ? updates.isLinked : Boolean(existing.is_linked);
  let bookCode = updates.bookCode !== undefined ? String(updates.bookCode || '').toUpperCase().slice(0, 6) : existing.book_code;
  let chapter = updates.chapter !== undefined ? Math.max(0, Number(updates.chapter)) : existing.chapter;
  let verseStart = updates.verseStart !== undefined ? Math.max(0, Number(updates.verseStart)) : existing.verse_start;
  let verseEnd =
    updates.verseEnd !== undefined ? Math.max(verseStart, Number(updates.verseEnd)) : Math.max(verseStart, existing.verse_end);

  if (!isLinked) {
    bookCode = '';
    chapter = 0;
    verseStart = 0;
    verseEnd = 0;
    if (updates.linkedPassages === undefined) nextLinkedPassages = [];
  } else if (!bookCode || chapter <= 0) {
    if (nextLinkedPassages.length > 0) {
      bookCode = nextLinkedPassages[0].book_code;
      chapter = nextLinkedPassages[0].chapter;
      verseStart = nextLinkedPassages[0].verse_start;
      verseEnd = nextLinkedPassages[0].verse_end;
    } else {
      isLinked = false;
      bookCode = '';
      chapter = 0;
      verseStart = 0;
      verseEnd = 0;
    }
  } else {
    verseStart = Math.max(1, verseStart);
    verseEnd = Math.max(verseStart, verseEnd);
  }

  getDb()
    .prepare(
      `UPDATE bible_study_sessions
       SET title = ?, topic = ?, is_linked = ?, book_code = ?, chapter = ?, verse_start = ?, verse_end = ?,
           translation = ?, linked_passages_json = ?, general_notes = ?, outline_blocks_json = ?, ai_insights_json = ?,
           updated_at = datetime('now')
       WHERE id = ?`
    )
    .run(
      title,
      topic,
      isLinked ? 1 : 0,
      bookCode,
      chapter,
      verseStart,
      verseEnd,
      translation,
      JSON.stringify(nextLinkedPassages),
      generalNotes,
      JSON.stringify(outlineBlocks),
      JSON.stringify(aiInsights),
      sessionId
    );

  return getStudySession(sessionId)!;
}

export function deleteStudySession(sessionId: number): void {
  ensurePhase3BibleSchema();
  getDb().prepare('DELETE FROM bible_study_sessions WHERE id = ?').run(sessionId);
}

export function addStudySessionNote(
  sessionId: number,
  input: {
    translation?: BibleTranslationCode;
    bookCode: string;
    chapter: number;
    verseStart: number;
    verseEnd?: number;
    noteText: string;
  }
): BibleStudySession {
  ensurePhase3BibleSchema();
  const session = getStudySession(sessionId);
  if (!session) throw new Error('Study session not found');

  const translation: BibleTranslationCode = input.translation === 'WEB' ? 'WEB' : 'SVD';
  const bookCode = String(input.bookCode || session.book_code).toUpperCase();
  const chapter = Math.max(1, Number(input.chapter));
  const verseStart = Math.max(1, Number(input.verseStart));
  const verseEnd = Math.max(verseStart, Number(input.verseEnd || verseStart));

  const verses = getVersesRange(translation, bookCode, chapter, verseStart, verseEnd);
  if (verses.length === 0) {
    throw new Error(`Bible passage ${bookCode} ${chapter}:${verseStart}-${verseEnd} not found in local database`);
  }

  const bookName = translation === 'SVD' ? verses[0].book_name_ar || bookCode : verses[0].book_name_en || bookCode;
  const referenceLabel =
    verseStart === verseEnd
      ? `${bookName} ${chapter}:${verseStart}`
      : `${bookName} ${chapter}:${verseStart}-${verseEnd}`;
  const verseText = verses.map((v) => `(${v.verse}) ${v.text}`).join(' ');

  const db = getDb();
  const maxOrder = (
    db.prepare('SELECT COALESCE(MAX(sort_order), 0) AS m FROM bible_study_notes WHERE session_id = ?').get(sessionId) as {
      m: number;
    }
  ).m;

  db.prepare(
    `INSERT INTO bible_study_notes
     (session_id, translation, book_code, chapter, verse_start, verse_end, reference_label, verse_text, note_text, sort_order)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    sessionId,
    translation,
    bookCode,
    chapter,
    verseStart,
    verseEnd,
    referenceLabel,
    verseText,
    String(input.noteText || '').trim(),
    Number(maxOrder || 0) + 1
  );

  db.prepare("UPDATE bible_study_sessions SET updated_at = datetime('now') WHERE id = ?").run(sessionId);
  return getStudySession(sessionId)!;
}

export function updateStudySessionNote(noteId: number, noteText: string): BibleStudySession {
  ensurePhase3BibleSchema();
  const db = getDb();
  const existing = db
    .prepare('SELECT session_id FROM bible_study_notes WHERE id = ?')
    .get(noteId) as { session_id: number } | undefined;
  if (!existing) throw new Error('Study note not found');

  db.prepare(
    "UPDATE bible_study_notes SET note_text = ?, updated_at = datetime('now') WHERE id = ?"
  ).run(String(noteText || '').trim(), noteId);
  db.prepare("UPDATE bible_study_sessions SET updated_at = datetime('now') WHERE id = ?").run(existing.session_id);
  return getStudySession(existing.session_id)!;
}

export function deleteStudySessionNote(noteId: number): BibleStudySession | null {
  ensurePhase3BibleSchema();
  const db = getDb();
  const existing = db
    .prepare('SELECT session_id FROM bible_study_notes WHERE id = ?')
    .get(noteId) as { session_id: number } | undefined;
  if (!existing) return null;
  db.prepare('DELETE FROM bible_study_notes WHERE id = ?').run(noteId);
  db.prepare("UPDATE bible_study_sessions SET updated_at = datetime('now') WHERE id = ?").run(existing.session_id);
  return getStudySession(existing.session_id);
}

/**
 * Generates an ordered PresentationSlide[] sequence from a Bible Study Session
 * while strictly keeping verbatim Scripture slides (`itemType: 'bible'`)
 * visually and structurally separate from Teaching/Study Note slides (`itemType: 'custom'`).
 */
export function buildStudySessionPresentationSlides(
  sessionId: number,
  options?: { lang?: UILanguage; includeNotes?: boolean; includeOutline?: boolean }
): {
  session: BibleStudySession;
  slides: PresentationSlide[];
  bibleContext: {
    translation: BibleTranslationCode;
    bookCode: string;
    chapter: number;
    verseStart: number;
    verseEnd: number;
  };
} {
  const session = getStudySession(sessionId);
  if (!session) throw new Error('Study session not found');
  const isAr = (options?.lang || (session.translation === 'SVD' ? 'ar' : 'en')) === 'ar';
  const includeNotes = options?.includeNotes !== false;
  const includeOutline = options?.includeOutline !== false;

  const slides: PresentationSlide[] = [];

  // 1. Primary passage Scripture slides (only if session is linked to Scripture!)
  if (session.is_linked && session.book_code && session.chapter > 0) {
    const mainVerses = getVersesRange(
      session.translation,
      session.book_code,
      session.chapter,
      session.verse_start || 1,
      session.verse_end || session.verse_start || 1
    );
    mainVerses.forEach((v, idx) => {
      const refLabel = `${session.translation === 'SVD' ? v.book_name_ar : v.book_name_en} ${v.chapter}:${v.verse}`;
      slides.push({
        id: `study-v-${session.id}-${v.book_code}-${v.chapter}-${v.verse}-${idx}`,
        itemType: 'bible',
        title: session.title,
        subtitle: `${refLabel} · ${session.translation}`,
        body: v.text,
        reference: refLabel,
        label: isAr ? 'نص كتابي' : 'Scripture',
        direction: session.translation === 'SVD' ? 'rtl' : 'ltr',
      });
    });
  }

  // 1b. Additional linked passages (multi-passage sessions)
  for (const lp of session.linked_passages || []) {
    if (
      session.book_code === lp.book_code &&
      session.chapter === lp.chapter &&
      session.verse_start === lp.verse_start &&
      session.verse_end === lp.verse_end
    ) {
      continue;
    }
    const extraVerses = getVersesRange(lp.translation, lp.book_code, lp.chapter, lp.verse_start, lp.verse_end);
    if (extraVerses.length > 0) {
      const refLabel =
        lp.label ||
        `${lp.translation === 'SVD' ? extraVerses[0].book_name_ar : extraVerses[0].book_name_en} ${lp.chapter}:${lp.verse_start}${lp.verse_end > lp.verse_start ? `-${lp.verse_end}` : ''}`;
      slides.push({
        id: `study-lp-${session.id}-${lp.id}`,
        itemType: 'bible',
        title: session.title,
        subtitle: `${refLabel} · ${lp.translation}`,
        body: extraVerses.map((vv) => `(${vv.verse}) ${vv.text}`).join(' '),
        reference: refLabel,
        label: isAr ? 'نص كتابي' : 'Scripture',
        direction: lp.translation === 'SVD' ? 'rtl' : 'ltr',
      });
    }
  }

  // 2. Linked passage notes (each clearly separates Scripture slide from Study Note slide)
  for (const n of session.notes) {
    const noteVerses = getVersesRange(n.translation, n.book_code, n.chapter, n.verse_start, n.verse_end);
    if (noteVerses.length > 0) {
      const refLabel =
        n.reference_label ||
        `${n.translation === 'SVD' ? noteVerses[0].book_name_ar : noteVerses[0].book_name_en} ${n.chapter}:${n.verse_start}`;
      slides.push({
        id: `study-note-scripture-${n.id}`,
        itemType: 'bible',
        title: refLabel,
        subtitle: `${n.translation} · ${isAr ? 'شاهد الدراسة' : 'Study Scripture'}`,
        body: noteVerses.map((vv) => `(${vv.verse}) ${vv.text}`).join(' '),
        reference: refLabel,
        label: isAr ? 'نص كتابي' : 'Scripture',
        direction: n.translation === 'SVD' ? 'rtl' : 'ltr',
      });
    }
    if (includeNotes && n.note_text.trim()) {
      slides.push({
        id: `study-note-comment-${n.id}`,
        itemType: 'custom',
        title: n.reference_label || session.title,
        subtitle: isAr ? 'ملاحظة دراسية (ليست نصاً كتابياً)' : 'Study Note (Commentary — Not Scripture)',
        body: n.note_text.trim(),
        reference: session.title,
        label: isAr ? 'ملاحظة دراسة' : 'Study Note',
        direction: /[\u0600-\u06FF]/.test(n.note_text) ? 'rtl' : 'ltr',
      });
    }
  }

  // 3. Outline blocks
  if (includeOutline) {
    for (const block of session.outline_blocks) {
      if (!block.body?.trim() && !block.title?.trim()) continue;
      slides.push({
        id: `study-outline-${block.id}`,
        itemType: block.kind === 'scripture' ? 'bible' : 'custom',
        title: block.title || session.title,
        subtitle:
          block.kind === 'scripture'
            ? block.referenceLabel || (isAr ? 'نص كتابي' : 'Scripture')
            : block.kind === 'application'
            ? isAr
              ? 'تطبيق عملي'
              : 'Life Application'
            : isAr
            ? 'نقطة تعليمية'
            : 'Teaching Point',
        body: block.body || block.title,
        reference: block.referenceLabel || session.title,
        label:
          block.kind === 'scripture'
            ? isAr
              ? 'شاهد'
              : 'Scripture'
            : isAr
            ? 'ملخص'
            : 'Outline',
        direction: /[\u0600-\u06FF]/.test(`${block.title} ${block.body}`) ? 'rtl' : 'ltr',
      });
    }
  }

  if (slides.length === 0) {
    slides.push({
      id: `study-title-${session.id}`,
      itemType: 'custom',
      title: session.title,
      subtitle: session.topic || (isAr ? 'دراسة كتابية' : 'Bible Study Session'),
      body: session.general_notes || session.title,
      reference: session.title,
      direction: /[\u0600-\u06FF]/.test(session.title) ? 'rtl' : 'ltr',
    });
  }

  return {
    session,
    slides,
    bibleContext: {
      translation: session.translation,
      bookCode: session.book_code,
      chapter: session.chapter,
      verseStart: session.verse_start,
      verseEnd: session.verse_end,
    },
  };
}

// ============================================================================
// AI BIBLE STUDY ASSISTANT (100% Offline-First, Zero Fabricated Quotes/Refs)
// ============================================================================

/**
 * Validates any candidate reference against SQLite books + verses.
 * Returns null if the book/chapter/verse does not exist in SQLite!
 */
function verifyVerseCitationInDb(
  translation: BibleTranslationCode,
  bookCode: string,
  chapter: number,
  verseStart: number,
  verseEnd?: number
): BibleVerse[] | null {
  const code = String(bookCode || '').toUpperCase();
  const books = getBooks();
  const book = books.find((b) => b.code === code);
  if (!book || chapter < 1 || chapter > book.chapter_count || verseStart < 1) {
    return null;
  }
  const end = Math.max(verseStart, verseEnd || verseStart);
  const rows = getVersesRange(translation, code, chapter, verseStart, end);
  return rows.length > 0 ? rows : null;
}

export async function runBibleStudyAssistant(input: {
  query: string;
  bookCode?: string;
  chapter?: number;
  verseStart?: number;
  verseEnd?: number;
  translation?: BibleTranslationCode;
  lang?: UILanguage;
  providerMode?: 'local' | 'gemini';
  explicitCloudOptIn?: boolean;
  methodSlug?: string;
  traditionSlug?: string;
  conversationSummary?: string;
}): Promise<BibleStudyAssistantResult> {
  const query = String(input.query || '').trim();
  if (!query) throw new Error('Study question or topic is required');

  const translation: BibleTranslationCode = input.translation === 'WEB' ? 'WEB' : 'SVD';
  const isAr = (input.lang || (translation === 'SVD' ? 'ar' : 'en')) === 'ar';
  if (input.providerMode === 'gemini' && input.explicitCloudOptIn !== true) {
    throw Object.assign(
      new Error(
        isAr
          ? 'يلزم تأكيد الموافقة الصريحة على الاتصال السحابي قبل استخدام Gemini.'
          : 'Explicit cloud opt-in is required before calling Cloud Gemini.'
      ),
      { httpStatus: 403, code: 'CLOUD_OPT_IN_REQUIRED' }
    );
  }
  const requestedCloud = input.providerMode === 'gemini' && input.explicitCloudOptIn === true;

  // 1. Always retrieve authoritative Scripture from SQLite (never synthetic text!)
  const resolvedQueryRef = resolveBibleReference(query);
  const activeBookCode = String(
    resolvedQueryRef?.book.code || input.bookCode || 'JHN'
  ).toUpperCase();
  const activeChapter = Math.max(1, Number(resolvedQueryRef?.chapter || input.chapter || 3));
  const activeVerseStart = Math.max(1, Number(resolvedQueryRef?.verseStart || input.verseStart || 16));
  const activeVerseEnd = Math.max(
    activeVerseStart,
    Number(resolvedQueryRef?.verseEnd || input.verseEnd || activeVerseStart)
  );

  let primaryVerses = verifyVerseCitationInDb(
    translation,
    activeBookCode,
    activeChapter,
    activeVerseStart,
    activeVerseEnd
  );
  if (!primaryVerses) {
    primaryVerses = getChapterVerses(translation, activeBookCode, activeChapter).slice(0, 3);
  }

  // Also search SQLite verses matching the user's question/topic (exact + meaning search)
  const exactSearch = searchBible(query, translation, 5);
  const meaningHits = searchBibleByMeaning({ query, translation, limit: 6 });

  const verseMap = new Map<string, BibleVerse>();
  for (const v of primaryVerses || []) {
    verseMap.set(`${v.translation_code}-${v.book_code}-${v.chapter}-${v.verse}`, v);
  }
  for (const v of exactSearch.verses.slice(0, 4)) {
    verseMap.set(`${v.translation_code}-${v.book_code}-${v.chapter}-${v.verse}`, v);
  }
  for (const hit of meaningHits.hits.slice(0, 4)) {
    const v = hit.verse;
    verseMap.set(`${v.translation_code}-${v.book_code}-${v.chapter}-${v.verse}`, v);
  }
  const verifiedScripturePassages = Array.from(verseMap.values());

  // 2. Fetch local cross-references & validate every target reference against SQLite verses!
  const rawCrossRefs = getCrossReferencesForPassage({
    bookCode: activeBookCode,
    chapter: activeChapter,
    verse: activeVerseStart,
    translation,
  });
  const verifiedCrossRefs = rawCrossRefs
    .map((cr) => {
      const targetVerses = verifyVerseCitationInDb(
        translation,
        cr.to_book_code,
        cr.to_chapter,
        cr.to_verse_start,
        cr.to_verse_end
      );
      if (!targetVerses || targetVerses.length === 0) return null;
      return {
        bookCode: cr.to_book_code,
        bookNameAr: targetVerses[0].book_name_ar || cr.to_book_name_ar || cr.to_book_code,
        bookNameEn: targetVerses[0].book_name_en || cr.to_book_name_en || cr.to_book_code,
        chapter: cr.to_chapter,
        verseStart: cr.to_verse_start,
        verseEnd: cr.to_verse_end,
        previewText: targetVerses.map((tv) => tv.text).join(' '),
        relationKind: cr.relation_kind,
        noteAr: cr.note_ar,
        noteEn: cr.note_en,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  // 3. Local commentaries, dictionary concepts & curated research (methods / traditions / patristic)
  const commRes = listCommentaries({
    bookCode: activeBookCode,
    chapter: activeChapter,
    verse: activeVerseStart,
    page: 1,
    pageSize: 4,
  });
  const dictRes = listDictionaryEntries({ q: query, page: 1, pageSize: 4 });
  const researchBundle = getPassageResearchBundle({
    bookCode: activeBookCode,
    chapter: activeChapter,
    verseStart: activeVerseStart,
    verseEnd: activeVerseEnd,
  });
  const activeMethodSlug = input.methodSlug && input.methodSlug !== 'all' ? input.methodSlug : undefined;
  const activeTraditionSlug = input.traditionSlug && input.traditionSlug !== 'all' ? input.traditionSlug : undefined;
  const selectedMethodObj = activeMethodSlug
    ? listInterpretationMethods().find((m) => m.slug === activeMethodSlug)
    : undefined;
  const selectedTraditionObj = activeTraditionSlug
    ? listTheologicalTraditions().find((t) => t.slug === activeTraditionSlug)
    : undefined;

  const hasExplicitFilter = Boolean(activeMethodSlug || activeTraditionSlug);
  const filteredResearchEntries = researchBundle.entries.filter((e) => {
    if (activeMethodSlug && activeTraditionSlug) {
      return e.method_slug === activeMethodSlug || e.tradition_slug === activeTraditionSlug;
    }
    if (activeMethodSlug) return e.method_slug === activeMethodSlug;
    if (activeTraditionSlug) return e.tradition_slug === activeTraditionSlug;
    return true;
  });
  // Never silently substitute unrelated methods/traditions when an explicit lens has 0 local entries.
  const researchForResponse = hasExplicitFilter
    ? filteredResearchEntries
    : researchBundle.entries.slice(0, 6);

  const interpretivePerspectives = researchForResponse.map((e) => ({
    label: isAr ? e.title_ar : e.title_en,
    category: e.category,
    kind: e.entry_kind,
    text: isAr ? e.body_ar : e.body_en,
    author: e.author,
    sourceName: e.source_name,
  }));

  const sourcesList = [
    ...commRes.items.map((c) => ({
      author: c.author,
      workTitle: c.title,
      sourceName: c.source_name,
      entryKind: 'concise_commentary',
      license: c.license,
    })),
    ...researchForResponse.map((e) => ({
      author: e.author,
      workTitle: e.work_title,
      sourceName: e.source_name,
      entryKind: e.entry_kind,
      license: e.license,
    })),
  ];

  const firstPrimary = primaryVerses?.[0];
  const passageReference = firstPrimary
    ? `${translation === 'SVD' ? firstPrimary.book_name_ar : firstPrimary.book_name_en} ${activeChapter}:${activeVerseStart}${
        activeVerseEnd > activeVerseStart ? `-${activeVerseEnd}` : ''
      }`
    : `${activeBookCode} ${activeChapter}:${activeVerseStart}`;

  const disclaimerAr =
    'هذه الإجابة تحليل دراسي مساعد ومفصول تماماً عن نص الكتاب المقدس الموثّق أعلاه. جميع الشواهد المذكورة تم التحقق من وجودها في قاعدة بيانات Churchly.';
  const disclaimerEn =
    'This study analysis is AI/local-assisted and strictly separated from the authoritative Scripture above. Every reference shown has been verified against Churchly’s local SQLite Bible.';

  // =========================================================================
  // EXPLICIT CLOUD GEMINI OPT-IN PATH (never silent fallback!)
  // =========================================================================
  if (requestedCloud) {
    // Respect Strict Offline Lock unless global setting allows cloud AI
    const policy = getOfflinePolicySummary();
    if (policy.strictOfflineActive) {
      assertOutboundAllowed({
        url: 'https://generativelanguage.googleapis.com/v1beta/models/gemini',
        category: 'cloud_llm',
        source: 'bible-study-assistant',
      });
    }
    const client = getServerGeminiClient();
    if (!client) {
      throw new Error(
        isAr
          ? 'مفتاح Gemini API غير مُعدّ في الخادم. يمكنك الاستمرار بالمحرك الدراسي المحلي أو إضافة GEMINI_API_KEY.'
          : 'GEMINI_API_KEY is not configured on the server. Continue using the 100% Offline Local Study Engine or configure GEMINI_API_KEY.'
      );
    }

    const groundedVersesText = verifiedScripturePassages
      .slice(0, 6)
      .map(
        (v) =>
          `[${v.book_code} ${v.chapter}:${v.verse} (${v.translation_code})]: ${v.text}`
      )
      .join('\n');

    const prompt = `You are a careful, reverent Bible study assistant for a Christian church presentation app.
Strict rules:
1. NEVER fabricate or invent Scripture quotes or Bible references. Only cite references present in this verified context or real canonical 66-book Bible references.
2. Answer in ${isAr ? 'Arabic' : 'English'} clearly and pastorally.
3. Return strict JSON with keys:
   "summary": string,
   "themes": string[] (max 4 short themes),
   "historicalContext": string,
   "citedReferences": Array<{ "bookCode": string (3-letter e.g. JHN), "chapter": number, "verse": number }>

Passage Reference: ${passageReference}
Verified Scripture Context:
${groundedVersesText}

User Question: ${query}`;

    const resp = await client.models.generateContent({
      model: PRIMARY_ANALYZE_MODEL,
      contents: prompt,
      config: { responseMimeType: 'application/json' },
    });

    const rawText = resp.text || '{}';
    const parsed = parseJsonSafe<{
      summary?: string;
      themes?: string[];
      historicalContext?: string;
      citedReferences?: Array<{ bookCode?: string; chapter?: number; verse?: number }>;
    }>(rawText, {});

    // Validate every cited reference from Gemini directly against SQLite!
    const cloudVerifiedRefs = [...verifiedCrossRefs];
    for (const cr of parsed.citedReferences || []) {
      const code = String(cr.bookCode || '').toUpperCase();
      const ch = Number(cr.chapter || 0);
      const vs = Number(cr.verse || 0);
      const checked = verifyVerseCitationInDb(translation, code, ch, vs, vs);
      if (
        checked &&
        checked.length > 0 &&
        !cloudVerifiedRefs.some(
          (x) => x.bookCode === code && x.chapter === ch && x.verseStart === vs
        )
      ) {
        cloudVerifiedRefs.push({
          bookCode: code,
          bookNameAr: checked[0].book_name_ar || code,
          bookNameEn: checked[0].book_name_en || code,
          chapter: ch,
          verseStart: vs,
          verseEnd: vs,
          previewText: checked[0].text,
          relationKind: 'thematic',
          noteAr: 'شاهد متحقق منه عبر قاعدة البيانات المحلية',
          noteEn: 'Verified against local SQLite Bible',
        });
      }
    }

    return {
      id: `bsa-${crypto.randomUUID().slice(0, 8)}`,
      query,
      passageReference,
      translation,
      providerUsed: 'gemini',
      explicitCloudOptIn: true,
      activeContext: {
        bookCode: activeBookCode,
        chapter: activeChapter,
        verseStart: activeVerseStart,
        verseEnd: activeVerseEnd,
        translation,
        methodSlug: activeMethodSlug,
        traditionSlug: activeTraditionSlug,
      },
      scripturePassages: verifiedScripturePassages,
      aiAnalysis: {
        summary:
          String(parsed.summary || '').trim() ||
          (isAr ? 'تم تحليل النص بناءً على الشواهد المتحققة.' : 'Passage analyzed based on verified Scripture.'),
        themes: Array.isArray(parsed.themes) ? parsed.themes.slice(0, 5).map(String) : [],
        historicalContext: String(parsed.historicalContext || '').trim(),
        interpretivePerspectives,
        sources: sourcesList,
        verifiedCrossRefs: cloudVerifiedRefs,
        commentaryExcerpts: commRes.items.map((c) => ({
          title: c.title,
          author: c.author,
          sourceName: c.source_name,
          text: c.commentary_text,
          language: c.language,
        })),
        dictionaryTerms: dictRes.items.map((d) => ({
          termAr: d.term_ar,
          termEn: d.term_en,
          category: d.category,
          summaryAr: d.summary_ar,
          summaryEn: d.summary_en,
        })),
        disclaimerAr,
        disclaimerEn,
      },
      verifiedRefsOnly: true,
      createdAt: new Date().toISOString(),
    };
  }

  // =========================================================================
  // 100% OFFLINE LOCAL STUDY ENGINE (Default)
  // =========================================================================
  const localThemes = new Set<string>(meaningHits.matchedConcepts || []);
  for (const d of dictRes.items) {
    localThemes.add(isAr ? d.term_ar : d.term_en);
  }
  if (verifiedCrossRefs.length > 0 && localThemes.size === 0) {
    localThemes.add(isAr ? 'روابط كتابية متحققة' : 'Verified Cross-References');
  }

  const commSnippets = commRes.items.map((c) => c.commentary_text).filter(Boolean);
  const crossRefSummary =
    verifiedCrossRefs.length > 0
      ? isAr
        ? `ترتبط هذه الآيات بشواهد كتابية متحققة أبرزها: ${verifiedCrossRefs
            .slice(0, 3)
            .map((r) => `${r.bookNameAr} ${r.chapter}:${r.verseStart}`)
            .join('، ')}.`
        : `This passage connects to verified cross-references including ${verifiedCrossRefs
            .slice(0, 3)
            .map((r) => `${r.bookNameEn} ${r.chapter}:${r.verseStart}`)
            .join(', ')}.`
      : '';

  const localSummaryParts: string[] = [];
  if (isAr) {
    localSummaryParts.push(`دراسة محلية (Offline) للشاهد ${passageReference} بخصوص: "${query}".`);
    if (commSnippets.length > 0) {
      localSummaryParts.push(commSnippets[0]);
    } else if (verifiedScripturePassages.length > 0) {
      localSummaryParts.push(
        `يعتمد التحليل على ${verifiedScripturePassages.length} آيات متحققة من النص الكتابي المحلي (${translation}).`
      );
    }
    if (crossRefSummary) localSummaryParts.push(crossRefSummary);
  } else {
    localSummaryParts.push(`Offline study analysis for ${passageReference} regarding: "${query}".`);
    if (commSnippets.length > 0) {
      localSummaryParts.push(commSnippets[0]);
    } else if (verifiedScripturePassages.length > 0) {
      localSummaryParts.push(
        `Grounded in ${verifiedScripturePassages.length} verified verse(s) directly from the local ${translation} database.`
      );
    }
    if (crossRefSummary) localSummaryParts.push(crossRefSummary);
  }

  const historicalContext =
    commRes.items.length > 0
      ? commRes.items.map((c) => `${c.title} (${c.author}): ${c.commentary_text}`).join('\n')
      : dictRes.items.length > 0
      ? dictRes.items
          .map((d) => `${isAr ? d.term_ar : d.term_en}: ${isAr ? d.summary_ar : d.summary_en}`)
          .join('\n')
      : isAr
      ? `السفر: ${firstPrimary?.book_name_ar || activeBookCode} · الإصحاح ${activeChapter}. راجع الشواهد المترابطة أو فعّل الوضع السحابي اختيارياً للتفسير الموسع.`
      : `Book: ${firstPrimary?.book_name_en || activeBookCode} · Chapter ${activeChapter}. Inspect verified cross-references below or optionally opt in to Cloud Gemini for extended commentary.`;

  const lensNote =
    selectedMethodObj || selectedTraditionObj
      ? isAr
        ? `المنظور المختار: ${[selectedMethodObj?.name_ar, selectedTraditionObj?.name_ar].filter(Boolean).join(' · ')}.`
        : `Active lens: ${[selectedMethodObj?.name_en, selectedTraditionObj?.name_en].filter(Boolean).join(' · ')}.`
      : '';
  if (lensNote) localSummaryParts.push(lensNote);
  if (selectedMethodObj) {
    localSummaryParts.push(isAr ? selectedMethodObj.approach_ar : selectedMethodObj.approach_en);
  }
  if (selectedTraditionObj) {
    localSummaryParts.push(isAr ? selectedTraditionObj.emphasis_ar : selectedTraditionObj.emphasis_en);
  }
  if (hasExplicitFilter && filteredResearchEntries.length === 0) {
    localSummaryParts.push(
      isAr
        ? 'لا توجد مداخل محلية مفهرسة لهذا المنهج/التقليد تحديداً على هذا الإصحاح بعد — يعرض الإطار المنهجي العام فقط دون استبداله بمداخل من مناهج أخرى.'
        : 'No local curated entries are indexed for this specific method/tradition on this chapter yet — only the general framework description is shown without substituting unrelated perspectives.'
    );
  }

  return {
    id: `bsa-${crypto.randomUUID().slice(0, 8)}`,
    query,
    passageReference,
    translation,
    providerUsed: 'local',
    explicitCloudOptIn: false,
    activeContext: {
      bookCode: activeBookCode,
      chapter: activeChapter,
      verseStart: activeVerseStart,
      verseEnd: activeVerseEnd,
      translation,
      methodSlug: activeMethodSlug,
      traditionSlug: activeTraditionSlug,
    },
    scripturePassages: verifiedScripturePassages,
    aiAnalysis: {
      summary: localSummaryParts.join('\n\n'),
      themes: Array.from(localThemes).slice(0, 6),
      historicalContext,
      interpretivePerspectives,
      sources: sourcesList,
      verifiedCrossRefs,
      commentaryExcerpts: commRes.items.map((c) => ({
        title: c.title,
        author: c.author,
        sourceName: c.source_name,
        text: c.commentary_text,
        language: c.language,
      })),
      dictionaryTerms: dictRes.items.map((d) => ({
        termAr: d.term_ar,
        termEn: d.term_en,
        category: d.category,
        summaryAr: d.summary_ar,
        summaryEn: d.summary_en,
      })),
      disclaimerAr,
      disclaimerEn,
    },
    verifiedRefsOnly: true,
    createdAt: new Date().toISOString(),
  };
}
