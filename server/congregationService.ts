// © 2026 Jonathan. All Rights Reserved.
// Group 5 (Congregation Interaction #29-#35) & Group 6 (Stage Announcements #39).
// Zero login / PIN / user-account UX. Keeps operator-private & stage-only data strictly isolated from /present.
import crypto from 'node:crypto';
import QRCode from 'qrcode';
import { getDb } from './db';

let schemaFor: string | null = null;

export function ensureCongregationSchema(): void {
  const db = getDb();
  const key = String((db as unknown as { location?: string }).location || 'default');
  if (schemaFor === key) {
    try {
      db.prepare('SELECT 1 FROM congregation_polls LIMIT 1').get();
      return;
    } catch {
      // re-ensure
    }
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS congregation_polls (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      question TEXT NOT NULL,
      options_json TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'draft', -- draft | active | closed
      show_results_live INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS congregation_poll_votes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      poll_id INTEGER NOT NULL,
      option_index INTEGER NOT NULL,
      voter_key TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(poll_id, voter_key),
      FOREIGN KEY (poll_id) REFERENCES congregation_polls(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS congregation_questions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      author_label TEXT NOT NULL DEFAULT '',
      question_text TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending', -- pending | approved | answered | dismissed
      presented_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS congregation_quizzes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      prompt TEXT NOT NULL,
      options_json TEXT NOT NULL,
      correct_index INTEGER NOT NULL DEFAULT 0,
      scripture_ref TEXT NOT NULL DEFAULT '',
      explanation TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'draft', -- draft | active | revealed | closed
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS congregation_quiz_responses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      quiz_id INTEGER NOT NULL,
      option_index INTEGER NOT NULL,
      participant_key TEXT NOT NULL,
      is_correct INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(quiz_id, participant_key),
      FOREIGN KEY (quiz_id) REFERENCES congregation_quizzes(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS stage_announcements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      message TEXT NOT NULL,
      priority TEXT NOT NULL DEFAULT 'normal', -- normal | urgent
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      dismissed_at TEXT
    );
  `);

  schemaFor = key;
}

export interface CongregationPollView {
  id: number;
  question: string;
  options: string[];
  counts: number[];
  totalVotes: number;
  status: 'draft' | 'active' | 'closed';
  showResultsLive: boolean;
  createdAt: string;
  updatedAt: string;
}

export function listPolls(): CongregationPollView[] {
  ensureCongregationSchema();
  const db = getDb();
  const rows = db
    .prepare('SELECT id, question, options_json, status, show_results_live, created_at, updated_at FROM congregation_polls ORDER BY id DESC LIMIT 50')
    .all() as Array<{
    id: number;
    question: string;
    options_json: string;
    status: 'draft' | 'active' | 'closed';
    show_results_live: number;
    created_at: string;
    updated_at: string;
  }>;

  const voteStmt = db.prepare(
    'SELECT option_index, COUNT(*) as c FROM congregation_poll_votes WHERE poll_id = ? GROUP BY option_index'
  );

  return rows.map((r) => {
    const options = safeParseStringArray(r.options_json);
    const counts = new Array<number>(options.length).fill(0);
    const grouped = voteStmt.all(r.id) as Array<{ option_index: number; c: number }>;
    let totalVotes = 0;
    for (const g of grouped) {
      if (g.option_index >= 0 && g.option_index < counts.length) {
        counts[g.option_index] = Number(g.c || 0);
        totalVotes += Number(g.c || 0);
      }
    }
    return {
      id: r.id,
      question: r.question,
      options,
      counts,
      totalVotes,
      status: r.status,
      showResultsLive: Boolean(r.show_results_live),
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    };
  });
}

function safeParseStringArray(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map((x) => String(x || '').trim()).filter(Boolean) : [];
  } catch {
    return [];
  }
}

export function createPoll(input: { question: string; options: string[] }): CongregationPollView {
  ensureCongregationSchema();
  const question = String(input.question || '').trim().slice(0, 280);
  const options = Array.isArray(input.options)
    ? input.options.map((o) => String(o || '').trim().slice(0, 120)).filter(Boolean).slice(0, 8)
    : [];
  if (!question) throw new Error('Poll question is required');
  if (options.length < 2) throw new Error('At least 2 poll options are required');

  const res = getDb()
    .prepare('INSERT INTO congregation_polls (question, options_json, status) VALUES (?, ?, ?)')
    .run(question, JSON.stringify(options), 'draft');
  return getPollById(Number(res.lastInsertRowid))!;
}

export function getPollById(id: number): CongregationPollView | null {
  return listPolls().find((p) => p.id === id) || null;
}

export function setPollStatus(id: number, status: 'draft' | 'active' | 'closed'): CongregationPollView | null {
  ensureCongregationSchema();
  const db = getDb();
  const allowed = new Set(['draft', 'active', 'closed']);
  if (!allowed.has(status)) throw new Error('Invalid poll status');
  const existing = db.prepare('SELECT id FROM congregation_polls WHERE id = ?').get(id);
  if (!existing) return null;
  if (status === 'active') {
    // Only one active poll at a time for clean congregation UX
    db.prepare("UPDATE congregation_polls SET status = 'closed', updated_at = datetime('now') WHERE status = 'active'").run();
  }
  db.prepare("UPDATE congregation_polls SET status = ?, updated_at = datetime('now') WHERE id = ?").run(status, id);
  return getPollById(id);
}

export function deletePoll(id: number): boolean {
  ensureCongregationSchema();
  const res = getDb().prepare('DELETE FROM congregation_polls WHERE id = ?').run(id);
  return Number(res.changes || 0) > 0;
}

export function submitPollVote(pollId: number, optionIndex: number, rawVoterKey: string): CongregationPollView {
  ensureCongregationSchema();
  const db = getDb();
  const poll = getPollById(pollId);
  if (!poll) throw new Error('Poll not found');
  if (poll.status !== 'active') throw new Error('Poll is not currently accepting votes');
  const idx = Math.floor(Number(optionIndex));
  if (!Number.isFinite(idx) || idx < 0 || idx >= poll.options.length) {
    throw new Error('Invalid poll option');
  }
  const voterKey = hashParticipantKey(rawVoterKey);
  db.prepare(
    `INSERT INTO congregation_poll_votes (poll_id, option_index, voter_key)
     VALUES (?, ?, ?)
     ON CONFLICT(poll_id, voter_key) DO UPDATE SET option_index = excluded.option_index`
  ).run(pollId, idx, voterKey);
  return getPollById(pollId)!;
}

function hashParticipantKey(raw: string): string {
  const clean = String(raw || '').trim();
  const seed = clean.length >= 4 ? clean : crypto.randomUUID();
  return crypto.createHash('sha256').update(seed).digest('hex').slice(0, 32);
}

export interface CongregationQuestionRow {
  id: number;
  author_label: string;
  question_text: string;
  status: 'pending' | 'approved' | 'answered' | 'dismissed';
  presented_at: string | null;
  created_at: string;
}

export function listQuestions(status?: string): CongregationQuestionRow[] {
  ensureCongregationSchema();
  const db = getDb();
  if (status && ['pending', 'approved', 'answered', 'dismissed'].includes(status)) {
    return db
      .prepare('SELECT * FROM congregation_questions WHERE status = ? ORDER BY id DESC LIMIT 100')
      .all(status) as unknown as CongregationQuestionRow[];
  }
  return db
    .prepare('SELECT * FROM congregation_questions ORDER BY id DESC LIMIT 100')
    .all() as unknown as CongregationQuestionRow[];
}

export function submitQuestion(input: { authorLabel?: string; questionText: string }): CongregationQuestionRow {
  ensureCongregationSchema();
  const questionText = String(input.questionText || '').trim().slice(0, 400);
  const authorLabel = String(input.authorLabel || '').trim().slice(0, 60) || 'عضو الكنيسة / Guest';
  if (!questionText) throw new Error('Question text is required');
  const res = getDb()
    .prepare('INSERT INTO congregation_questions (author_label, question_text, status) VALUES (?, ?, ?)')
    .run(authorLabel, questionText, 'pending');
  return getDb()
    .prepare('SELECT * FROM congregation_questions WHERE id = ?')
    .get(Number(res.lastInsertRowid)) as unknown as CongregationQuestionRow;
}

export function moderateQuestion(
  id: number,
  status: 'pending' | 'approved' | 'answered' | 'dismissed'
): CongregationQuestionRow | null {
  ensureCongregationSchema();
  if (!['pending', 'approved', 'answered', 'dismissed'].includes(status)) {
    throw new Error('Invalid question status');
  }
  const db = getDb();
  const res = db.prepare('UPDATE congregation_questions SET status = ? WHERE id = ?').run(status, id);
  if (Number(res.changes || 0) === 0) return null;
  return db.prepare('SELECT * FROM congregation_questions WHERE id = ?').get(id) as unknown as CongregationQuestionRow;
}

export interface CongregationQuizView {
  id: number;
  prompt: string;
  options: string[];
  correctIndex: number;
  scriptureRef: string;
  explanation: string;
  status: 'draft' | 'active' | 'revealed' | 'closed';
  counts: number[];
  totalResponses: number;
  correctResponses: number;
  createdAt: string;
}

export function listQuizzes(opts?: { hideAnswerForActive?: boolean }): CongregationQuizView[] {
  ensureCongregationSchema();
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM congregation_quizzes ORDER BY id DESC LIMIT 50')
    .all() as Array<{
    id: number;
    prompt: string;
    options_json: string;
    correct_index: number;
    scripture_ref: string;
    explanation: string;
    status: 'draft' | 'active' | 'revealed' | 'closed';
    created_at: string;
  }>;
  const respStmt = db.prepare(
    'SELECT option_index, COUNT(*) as c, SUM(is_correct) as ok_c FROM congregation_quiz_responses WHERE quiz_id = ? GROUP BY option_index'
  );
  return rows.map((r) => {
    const options = safeParseStringArray(r.options_json);
    const counts = new Array<number>(options.length).fill(0);
    let totalResponses = 0;
    let correctResponses = 0;
    for (const g of respStmt.all(r.id) as Array<{ option_index: number; c: number; ok_c: number }>) {
      if (g.option_index >= 0 && g.option_index < counts.length) {
        counts[g.option_index] = Number(g.c || 0);
        totalResponses += Number(g.c || 0);
        correctResponses += Number(g.ok_c || 0);
      }
    }
    const hideAnswer = Boolean(opts?.hideAnswerForActive && r.status === 'active');
    return {
      id: r.id,
      prompt: r.prompt,
      options,
      correctIndex: hideAnswer ? -1 : r.correct_index,
      scriptureRef: hideAnswer ? '' : r.scripture_ref,
      explanation: hideAnswer ? '' : r.explanation,
      status: r.status,
      counts,
      totalResponses,
      correctResponses,
      createdAt: r.created_at,
    };
  });
}

export function createQuiz(input: {
  prompt: string;
  options: string[];
  correctIndex: number;
  scriptureRef?: string;
  explanation?: string;
}): CongregationQuizView {
  ensureCongregationSchema();
  const prompt = String(input.prompt || '').trim().slice(0, 320);
  const options = Array.isArray(input.options)
    ? input.options.map((o) => String(o || '').trim().slice(0, 120)).filter(Boolean).slice(0, 6)
    : [];
  const correctIndex = Math.floor(Number(input.correctIndex));
  if (!prompt) throw new Error('Quiz prompt is required');
  if (options.length < 2) throw new Error('At least 2 quiz options are required');
  if (!Number.isFinite(correctIndex) || correctIndex < 0 || correctIndex >= options.length) {
    throw new Error('Correct option index out of range');
  }
  const res = getDb()
    .prepare(
      `INSERT INTO congregation_quizzes (prompt, options_json, correct_index, scripture_ref, explanation, status)
       VALUES (?, ?, ?, ?, ?, 'draft')`
    )
    .run(
      prompt,
      JSON.stringify(options),
      correctIndex,
      String(input.scriptureRef || '').trim().slice(0, 80),
      String(input.explanation || '').trim().slice(0, 300)
    );
  return listQuizzes().find((q) => q.id === Number(res.lastInsertRowid))!;
}

export function setQuizStatus(
  id: number,
  status: 'draft' | 'active' | 'revealed' | 'closed'
): CongregationQuizView | null {
  ensureCongregationSchema();
  if (!['draft', 'active', 'revealed', 'closed'].includes(status)) {
    throw new Error('Invalid quiz status');
  }
  const db = getDb();
  const existing = db.prepare('SELECT id FROM congregation_quizzes WHERE id = ?').get(id);
  if (!existing) return null;
  if (status === 'active') {
    db.prepare("UPDATE congregation_quizzes SET status = 'closed', updated_at = datetime('now') WHERE status = 'active'").run();
  }
  db.prepare("UPDATE congregation_quizzes SET status = ?, updated_at = datetime('now') WHERE id = ?").run(status, id);
  return listQuizzes().find((q) => q.id === id) || null;
}

export function deleteQuiz(id: number): boolean {
  ensureCongregationSchema();
  const res = getDb().prepare('DELETE FROM congregation_quizzes WHERE id = ?').run(id);
  return Number(res.changes || 0) > 0;
}

export function submitQuizAnswer(
  quizId: number,
  optionIndex: number,
  rawParticipantKey: string
): { accepted: boolean; isCorrect: boolean; correctIndex: number; scriptureRef: string } {
  ensureCongregationSchema();
  const db = getDb();
  const row = db
    .prepare('SELECT id, options_json, correct_index, scripture_ref, status FROM congregation_quizzes WHERE id = ?')
    .get(quizId) as
    | { id: number; options_json: string; correct_index: number; scripture_ref: string; status: string }
    | undefined;
  if (!row) throw new Error('Quiz not found');
  if (row.status !== 'active') throw new Error('Quiz is not currently accepting answers');
  const options = safeParseStringArray(row.options_json);
  const idx = Math.floor(Number(optionIndex));
  if (!Number.isFinite(idx) || idx < 0 || idx >= options.length) {
    throw new Error('Invalid quiz option');
  }
  const isCorrect = idx === row.correct_index ? 1 : 0;
  const pKey = hashParticipantKey(rawParticipantKey);
  db.prepare(
    `INSERT INTO congregation_quiz_responses (quiz_id, option_index, participant_key, is_correct)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(quiz_id, participant_key) DO UPDATE SET option_index = excluded.option_index, is_correct = excluded.is_correct`
  ).run(quizId, idx, pKey, isCorrect);
  return {
    accepted: true,
    isCorrect: Boolean(isCorrect),
    correctIndex: row.correct_index,
    scriptureRef: row.scripture_ref,
  };
}

export function buildPollResponseSlide(poll: CongregationPollView): {
  title: string;
  subtitle: string;
  body: string;
  reference: string;
} {
  const total = Math.max(1, poll.totalVotes);
  const lines = poll.options.map((opt, idx) => {
    const pct = poll.totalVotes === 0 ? 0 : Math.round((poll.counts[idx] / total) * 100);
    return `${opt} — ${pct}% (${poll.counts[idx]})`;
  });
  return {
    title: poll.question,
    subtitle: `نتائج الاستطلاع · Poll Results (${poll.totalVotes} votes)`,
    body: lines.join('\n'),
    reference: 'Churchly Congregation Interaction',
  };
}

export function buildQuizResponseSlide(quiz: CongregationQuizView): {
  title: string;
  subtitle: string;
  body: string;
  reference: string;
} {
  const correctOpt = quiz.options[quiz.correctIndex] || '';
  const pct = quiz.totalResponses > 0 ? Math.round((quiz.correctResponses / quiz.totalResponses) * 100) : 0;
  return {
    title: quiz.prompt,
    subtitle: `الإجابة الصحيحة · Correct Answer (${pct}% · ${quiz.totalResponses} responses)`,
    body: `${correctOpt}${quiz.explanation ? `\n\n${quiz.explanation}` : ''}`,
    reference: quiz.scriptureRef || 'Scripture Quiz',
  };
}

interface AudienceQrTokenRecord {
  token: string;
  createdAt: string;
  expiresAt: string;
}

const QR_TTL_MS = 24 * 60 * 60 * 1000;

export function getOrInitAudienceQrToken(): AudienceQrTokenRecord {
  const db = getDb();
  const row = db
    .prepare("SELECT value FROM app_settings WHERE key = 'audience_qr_token_json'")
    .get() as { value: string } | undefined;
  if (row?.value) {
    try {
      const parsed = JSON.parse(row.value) as AudienceQrTokenRecord;
      if (parsed.token && parsed.expiresAt && new Date(parsed.expiresAt).getTime() > Date.now()) {
        return parsed;
      }
    } catch {
      // regenerate
    }
  }
  return rotateAudienceQrToken();
}

export function rotateAudienceQrToken(): AudienceQrTokenRecord {
  const now = Date.now();
  const rec: AudienceQrTokenRecord = {
    token: crypto.randomBytes(12).toString('base64url'),
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + QR_TTL_MS).toISOString(),
  };
  getDb()
    .prepare(
      `INSERT INTO app_settings (key, value)
       VALUES ('audience_qr_token_json', ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`
    )
    .run(JSON.stringify(rec));
  return rec;
}

export function validateAudienceQrToken(token?: string): { valid: boolean; reason?: 'expired' | 'invalid' } {
  const clean = String(token || '').trim();
  if (!clean) return { valid: true };
  const active = getOrInitAudienceQrToken();
  const activeBuf = Buffer.from(active.token, 'utf8');
  const providedBuf = Buffer.from(clean, 'utf8');
  if (activeBuf.length !== providedBuf.length || !crypto.timingSafeEqual(activeBuf, providedBuf)) {
    return { valid: false, reason: 'invalid' };
  }
  if (new Date(active.expiresAt).getTime() <= Date.now()) {
    return { valid: false, reason: 'expired' };
  }
  return { valid: true };
}

export async function buildAudienceQrPayload(baseUrl: string): Promise<{
  audienceUrl: string;
  qrDataUrl: string;
  token: string;
  expiresAt: string;
}> {
  const tokenRec = getOrInitAudienceQrToken();
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const audienceUrl = `${cleanBase}/audience?token=${encodeURIComponent(tokenRec.token)}`;
  const qrDataUrl = await QRCode.toDataURL(audienceUrl, {
    width: 320,
    margin: 2,
    color: { dark: '#1a1025', light: '#ffffff' },
  });
  return {
    audienceUrl,
    qrDataUrl,
    token: tokenRec.token,
    expiresAt: tokenRec.expiresAt,
  };
}

// --- Stage Announcements (Group 6 #39, strictly isolated from /present!) ---
export interface StageAnnouncementRow {
  id: number;
  message: string;
  priority: 'normal' | 'urgent';
  active: number;
  created_at: string;
  dismissed_at: string | null;
}

export function listStageAnnouncements(activeOnly = true): StageAnnouncementRow[] {
  ensureCongregationSchema();
  const db = getDb();
  if (activeOnly) {
    return db
      .prepare('SELECT * FROM stage_announcements WHERE active = 1 ORDER BY priority DESC, id DESC LIMIT 20')
      .all() as unknown as StageAnnouncementRow[];
  }
  return db
    .prepare('SELECT * FROM stage_announcements ORDER BY active DESC, priority DESC, id DESC LIMIT 50')
    .all() as unknown as StageAnnouncementRow[];
}

export function createStageAnnouncement(input: {
  message: string;
  priority?: 'normal' | 'urgent';
  active?: boolean;
}): StageAnnouncementRow {
  ensureCongregationSchema();
  const message = String(input.message || '').trim().slice(0, 300);
  if (!message) throw new Error('Announcement message is required');
  const priority = input.priority === 'urgent' ? 'urgent' : 'normal';
  const active = input.active === false ? 0 : 1;
  const res = getDb()
    .prepare('INSERT INTO stage_announcements (message, priority, active) VALUES (?, ?, ?)')
    .run(message, priority, active);
  return getDb()
    .prepare('SELECT * FROM stage_announcements WHERE id = ?')
    .get(Number(res.lastInsertRowid)) as unknown as StageAnnouncementRow;
}

export function updateStageAnnouncement(
  id: number,
  input: { message?: string; priority?: 'normal' | 'urgent'; active?: boolean }
): StageAnnouncementRow | null {
  ensureCongregationSchema();
  const db = getDb();
  const existing = db.prepare('SELECT * FROM stage_announcements WHERE id = ?').get(id) as
    | StageAnnouncementRow
    | undefined;
  if (!existing) return null;
  const message = input.message !== undefined ? String(input.message).trim().slice(0, 300) : existing.message;
  if (!message) throw new Error('Announcement message is required');
  const priority =
    input.priority === 'urgent' ? 'urgent' : input.priority === 'normal' ? 'normal' : existing.priority;
  const active = input.active !== undefined ? (input.active ? 1 : 0) : existing.active;
  const dismissedAt = active === 1 ? null : existing.dismissed_at || new Date().toISOString();
  db.prepare('UPDATE stage_announcements SET message = ?, priority = ?, active = ?, dismissed_at = ? WHERE id = ?').run(
    message,
    priority,
    active,
    dismissedAt,
    id
  );
  return db.prepare('SELECT * FROM stage_announcements WHERE id = ?').get(id) as unknown as StageAnnouncementRow;
}

export function dismissStageAnnouncement(id: number): boolean {
  ensureCongregationSchema();
  const res = getDb()
    .prepare("UPDATE stage_announcements SET active = 0, dismissed_at = datetime('now') WHERE id = ?")
    .run(id);
  return Number(res.changes || 0) > 0;
}

export function deleteStageAnnouncement(id: number): boolean {
  ensureCongregationSchema();
  const res = getDb().prepare('DELETE FROM stage_announcements WHERE id = ?').run(id);
  return Number(res.changes || 0) > 0;
}
