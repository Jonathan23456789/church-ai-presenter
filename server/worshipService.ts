import { getDb } from './db';
import { validateChordPro } from '../src/shared/chordProUtils';
import type { HymnChordSheet, WorshipSet, WorshipSetItem } from '../src/shared/types';

// --- Chord Sheets (#18) — Private Musician Data, Never Shown on Projector ---

export function getHymnChordSheet(hymnId: number): HymnChordSheet | null {
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM hymn_chord_sheets WHERE hymn_id = ?')
    .get(hymnId) as HymnChordSheet | undefined;
  return row || null;
}

export function listHymnIdsWithChordSheets(): number[] {
  const db = getDb();
  const rows = db
    .prepare("SELECT hymn_id FROM hymn_chord_sheets WHERE TRIM(content_chordpro) != ''")
    .all() as Array<{ hymn_id: number }>;
  return rows.map((r) => r.hymn_id);
}

export function upsertHymnChordSheet(input: {
  hymnId: number;
  contentChordpro: string;
  bpm?: number;
  timeSignature?: string;
  arrangementNotes?: string;
}): { sheet: HymnChordSheet; warnings: string[]; chordCount: number } {
  const db = getDb();
  const hymnExists = db.prepare('SELECT id FROM hymns WHERE id = ?').get(input.hymnId);
  if (!hymnExists) {
    throw new Error('Hymn not found');
  }

  const content = String(input.contentChordpro ?? '').replace(/\r\n/g, '\n');
  const validation = validateChordPro(content);
  if (!validation.valid) {
    throw new Error(validation.errors[0] || 'Invalid ChordPro syntax');
  }

  const bpmRaw = Number(input.bpm || 0);
  const bpm = Number.isFinite(bpmRaw) ? Math.max(0, Math.min(300, Math.round(bpmRaw))) : 0;
  const timeSignature = String(input.timeSignature || '4/4').trim().slice(0, 16) || '4/4';
  const arrangementNotes = String(input.arrangementNotes || '').trim();

  db.prepare(
    `INSERT INTO hymn_chord_sheets (
      hymn_id, format, content_chordpro, bpm, time_signature, arrangement_notes, updated_at
    ) VALUES (?, 'chordpro', ?, ?, ?, ?, datetime('now'))
    ON CONFLICT(hymn_id) DO UPDATE SET
      format = 'chordpro',
      content_chordpro = excluded.content_chordpro,
      bpm = excluded.bpm,
      time_signature = excluded.time_signature,
      arrangement_notes = excluded.arrangement_notes,
      updated_at = datetime('now')`
  ).run(input.hymnId, content, bpm, timeSignature, arrangementNotes);

  return {
    sheet: getHymnChordSheet(input.hymnId)!,
    warnings: validation.warnings,
    chordCount: validation.chordCount,
  };
}

export function deleteHymnChordSheet(hymnId: number): boolean {
  const db = getDb();
  const info = db.prepare('DELETE FROM hymn_chord_sheets WHERE hymn_id = ?').run(hymnId);
  return info.changes > 0;
}

// --- Reusable Worship Sets (#20) ---

function loadWorshipSetItems(setId: number): WorshipSetItem[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT
        wsi.id,
        wsi.set_id,
        wsi.hymn_id,
        wsi.sort_order,
        wsi.target_bpm,
        wsi.notes,
        h.title AS hymn_title,
        h.title_en AS hymn_title_en,
        h.language AS hymn_language,
        h.category AS hymn_category,
        CASE WHEN cs.id IS NOT NULL AND TRIM(cs.content_chordpro) != '' THEN 1 ELSE 0 END AS has_chord_sheet,
        COALESCE(cs.bpm, 0) AS chord_bpm
      FROM worship_set_items wsi
      LEFT JOIN hymns h ON h.id = wsi.hymn_id
      LEFT JOIN hymn_chord_sheets cs ON cs.hymn_id = wsi.hymn_id
      WHERE wsi.set_id = ?
      ORDER BY wsi.sort_order ASC, wsi.id ASC`
    )
    .all(setId) as unknown as Array<
    Omit<WorshipSetItem, 'has_chord_sheet' | 'hymn_title' | 'hymn_language' | 'hymn_category'> & {
      has_chord_sheet: number;
      hymn_title: string | null;
      hymn_language: WorshipSetItem['hymn_language'] | null;
      hymn_category: string | null;
    }
  >;

  return rows.map((r) => ({
    ...r,
    hymn_title: r.hymn_title || `Missing Hymn #${r.hymn_id}`,
    hymn_language: r.hymn_language || 'ar',
    hymn_category: r.hymn_category || '',
    has_chord_sheet: Boolean(r.has_chord_sheet),
    is_available: Boolean(r.hymn_title),
  }));
}

export function getWorshipSetById(id: number): WorshipSet | null {
  const db = getDb();
  const row = db.prepare('SELECT * FROM worship_sets WHERE id = ?').get(id) as
    | Omit<WorshipSet, 'items'>
    | undefined;
  if (!row) return null;
  return {
    ...row,
    items: loadWorshipSetItems(id),
  };
}

export function listWorshipSets(): WorshipSet[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM worship_sets ORDER BY updated_at DESC, id DESC')
    .all() as Array<Omit<WorshipSet, 'items'>>;
  return rows.map((row) => ({
    ...row,
    items: loadWorshipSetItems(row.id),
  }));
}

export function createWorshipSet(input: {
  name: string;
  notes?: string;
  servicePlanId?: number | null;
  items?: Array<{ hymnId: number; targetBpm?: number; notes?: string }>;
}): WorshipSet {
  const db = getDb();
  const name = String(input.name || '').trim();
  if (!name) throw new Error('Worship set name is required');

  const res = db
    .prepare(
      'INSERT INTO worship_sets (name, service_plan_id, notes) VALUES (?, ?, ?)'
    )
    .run(name, input.servicePlanId ?? null, String(input.notes || '').trim());
  const setId = Number(res.lastInsertRowid);

  if (Array.isArray(input.items) && input.items.length > 0) {
    const insertItem = db.prepare(
      'INSERT INTO worship_set_items (set_id, hymn_id, sort_order, target_bpm, notes) VALUES (?, ?, ?, ?, ?)'
    );
    input.items.forEach((item, idx) => {
      const hymnExists = db.prepare('SELECT id FROM hymns WHERE id = ?').get(Number(item.hymnId));
      if (!hymnExists) return;
      const bpm = Math.max(0, Math.min(300, Math.round(Number(item.targetBpm || 0))));
      insertItem.run(setId, Number(item.hymnId), idx, bpm, String(item.notes || '').trim());
    });
  }

  return getWorshipSetById(setId)!;
}

export function updateWorshipSet(
  id: number,
  input: {
    name?: string;
    notes?: string;
    servicePlanId?: number | null;
    items?: Array<{ hymnId: number; targetBpm?: number; notes?: string }>;
  }
): WorshipSet {
  const db = getDb();
  const existing = getWorshipSetById(id);
  if (!existing) throw new Error('Worship set not found');

  const nextName =
    typeof input.name === 'string' && input.name.trim() ? input.name.trim() : existing.name;
  const nextNotes =
    typeof input.notes === 'string' ? input.notes.trim() : existing.notes;
  const nextPlanId =
    input.servicePlanId !== undefined ? input.servicePlanId : existing.service_plan_id;

  db.prepare(
    "UPDATE worship_sets SET name = ?, service_plan_id = ?, notes = ?, updated_at = datetime('now') WHERE id = ?"
  ).run(nextName, nextPlanId, nextNotes, id);

  if (Array.isArray(input.items)) {
    db.prepare('DELETE FROM worship_set_items WHERE set_id = ?').run(id);
    const insertItem = db.prepare(
      'INSERT INTO worship_set_items (set_id, hymn_id, sort_order, target_bpm, notes) VALUES (?, ?, ?, ?, ?)'
    );
    input.items.forEach((item, idx) => {
      const hymnExists = db.prepare('SELECT id FROM hymns WHERE id = ?').get(Number(item.hymnId));
      if (!hymnExists) return;
      const bpm = Math.max(0, Math.min(300, Math.round(Number(item.targetBpm || 0))));
      insertItem.run(id, Number(item.hymnId), idx, bpm, String(item.notes || '').trim());
    });
  }

  return getWorshipSetById(id)!;
}

export function reorderWorshipSetItems(setId: number, orderedItemIds: number[]): WorshipSet {
  const db = getDb();
  const existing = getWorshipSetById(setId);
  if (!existing) throw new Error('Worship set not found');
  const stmt = db.prepare('UPDATE worship_set_items SET sort_order = ? WHERE id = ? AND set_id = ?');
  orderedItemIds.forEach((itemId, idx) => {
    stmt.run(idx, Number(itemId), setId);
  });
  db.prepare("UPDATE worship_sets SET updated_at = datetime('now') WHERE id = ?").run(setId);
  return getWorshipSetById(setId)!;
}

export function deleteWorshipSet(id: number): void {
  const db = getDb();
  db.prepare('DELETE FROM worship_sets WHERE id = ?').run(id);
}
