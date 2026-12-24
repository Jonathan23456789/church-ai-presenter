import { getDb, computeHymnContentHash, rebuildHymnsFts } from './db';
import { normalizeArabic } from './bibleService';
import { smartSearchLocalHymns } from './hymnSearchEngine';
import { stripChordProTags } from '../src/shared/chordProUtils';
import type { Hymn, HymnCollection, HymnHistoryItem, HymnImportReport, HymnSlide } from '../src/shared/types';

export interface HymnInput {
  title: string;
  title_ar?: string;
  title_en?: string;
  title_cop?: string;
  lyrics_ar?: string;
  lyrics_en?: string;
  lyrics_cop?: string;
  transliteration?: string;
  language: 'ar' | 'cop' | 'en' | 'bilingual';
  category?: string;
  keywords?: string;
  author?: string;
  source?: string;
  license?: string;
  copyright_info?: string;
  attribution?: string;
  duplicate_of_id?: number | null;
  slides: Array<{
    section_type?: 'verse' | 'chorus' | 'bridge' | 'intro';
    label?: string;
    text_primary: string;
    text_secondary?: string;
  }>;
}

function hydrateSlideLanguages(input: HymnInput) {
  const joinedPrimary = input.slides.map((s) => s.text_primary.trim()).filter(Boolean).join('\n\n');
  const joinedSecondary = input.slides
    .map((s) => (s.text_secondary || '').trim())
    .filter(Boolean)
    .join('\n\n');

  const hasAr = /[\u0600-\u06FF]/.test(joinedPrimary) || /[\u0600-\u06FF]/.test(input.title);
  const hasCop = /[\u2C80-\u2CFF\u0370-\u03FF]/.test(joinedPrimary) || input.language === 'cop';

  const title_ar = (input.title_ar ?? (hasAr ? input.title : '')).trim();
  const title_en = (input.title_en ?? (!hasAr && !hasCop ? input.title : '')).trim();
  const title_cop = (input.title_cop ?? (hasCop ? input.title : '')).trim();

  const lyrics_ar = (
    input.lyrics_ar ??
    (hasAr
      ? joinedPrimary
      : /[\u0600-\u06FF]/.test(joinedSecondary)
      ? joinedSecondary
      : '')
  ).trim();
  const lyrics_en = (
    input.lyrics_en ??
    (!hasAr && !hasCop
      ? joinedPrimary
      : !/[\u0600-\u06FF]/.test(joinedSecondary)
      ? joinedSecondary
      : '')
  ).trim();
  const lyrics_cop = (input.lyrics_cop ?? (hasCop ? joinedPrimary : '')).trim();

  const hashBasis = `${lyrics_ar}\n${lyrics_en}\n${lyrics_cop}\n${joinedPrimary}\n${joinedSecondary}`;
  const content_hash = computeHymnContentHash(hashBasis);

  return {
    title_ar,
    title_en,
    title_cop,
    lyrics_ar,
    lyrics_en,
    lyrics_cop,
    transliteration: (input.transliteration || '').trim(),
    content_hash,
  };
}

export function computeHymnInputContentHash(input: HymnInput): string {
  return hydrateSlideLanguages(input).content_hash;
}

export function listHymns(filters?: {
  q?: string;
  language?: string;
  category?: string;
  favoriteOnly?: boolean;
  recentOnly?: boolean;
  duplicatesOnly?: boolean;
  limit?: number;
}): Hymn[] {
  const db = getDb();

  if (filters?.q && filters.q.trim() && !filters.favoriteOnly && !filters.recentOnly && !filters.duplicatesOnly) {
    return smartSearchLocalHymns({
      query: filters.q.trim(),
      language: filters.language,
      category: filters.category,
      limit: filters.limit,
    }).map((hit) => hit.hymn);
  }

  const conditions: string[] = [];
  const params: Array<string | number> = [];

  if (filters?.language && filters.language !== 'all') {
    if (filters.language === 'ar') {
      conditions.push("(h.language = 'ar' OR h.language = 'bilingual' OR h.lyrics_ar != '')");
    } else if (filters.language === 'en') {
      conditions.push("(h.language = 'en' OR h.language = 'bilingual' OR h.lyrics_en != '')");
    } else {
      conditions.push('h.language = ?');
      params.push(filters.language);
    }
  }
  if (filters?.category && filters.category !== 'all') {
    conditions.push('h.category = ?');
    params.push(filters.category);
  }
  if (filters?.favoriteOnly) {
    conditions.push('h.is_favorite = 1');
  }
  if (filters?.recentOnly) {
    conditions.push('h.last_used_at IS NOT NULL');
  }
  if (filters?.duplicatesOnly) {
    conditions.push(
      '(h.duplicate_of_id IS NOT NULL OR h.id IN (SELECT DISTINCT duplicate_of_id FROM hymns WHERE duplicate_of_id IS NOT NULL))'
    );
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const orderBy = filters?.recentOnly
    ? 'ORDER BY h.last_used_at DESC, h.use_count DESC'
    : 'ORDER BY h.is_favorite DESC, h.id ASC';

  const hymns = db
    .prepare(`SELECT h.* FROM hymns h ${where} ${orderBy}`)
    .all(...params) as unknown as Hymn[];

  const limit = filters?.limit && filters.limit > 0 ? filters.limit : hymns.length;

  if (!filters?.q || !filters.q.trim()) {
    return hymns.slice(0, limit).map((h) => ({
      ...h,
      slides: getHymnSlides(h.id),
    }));
  }

  const allowedIds = new Set(hymns.map((h) => h.id));
  return smartSearchLocalHymns({
    query: filters.q.trim(),
    language: filters.language,
    category: filters.category,
  })
    .filter((hit) => allowedIds.has(hit.hymn.id))
    .slice(0, limit)
    .map((hit) => hit.hymn);
}

export function getHymnSlides(hymnId: number): HymnSlide[] {
  const db = getDb();
  return db
    .prepare('SELECT * FROM hymn_slides WHERE hymn_id = ? ORDER BY slide_order ASC')
    .all(hymnId) as unknown as HymnSlide[];
}

export function getHymnById(id: number): Hymn | null {
  const db = getDb();
  const hymn = db.prepare('SELECT * FROM hymns WHERE id = ?').get(id) as unknown as Hymn | undefined;
  if (!hymn) return null;
  return { ...hymn, slides: getHymnSlides(id) };
}

export function getHymnCategories(): string[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT DISTINCT category FROM hymns ORDER BY category ASC')
    .all() as Array<{ category: string }>;
  return rows.map((r) => r.category);
}

export function createHymn(input: HymnInput, skipFtsRebuild = false): Hymn {
  const db = getDb();
  const title = input.title.trim();
  if (!title) throw new Error('Hymn title is required');
  if (!input.slides || input.slides.length === 0) throw new Error('At least one slide is required');

  const metaLang = hydrateSlideLanguages(input);
  const titleNorm = normalizeArabic(`${title} ${metaLang.title_ar} ${metaLang.title_en}`);
  const keywordsNorm = normalizeArabic(
    `${input.keywords || ''} ${title} ${metaLang.title_ar} ${metaLang.title_en} ${metaLang.transliteration}`
  );

  const res = db
    .prepare(
      `INSERT INTO hymns (
        title, title_normalized, title_ar, title_en, title_cop,
        lyrics_ar, lyrics_en, lyrics_cop, transliteration,
        language, category, keywords, author, source, license, copyright_info, attribution,
        content_hash, duplicate_of_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      title,
      titleNorm,
      metaLang.title_ar,
      metaLang.title_en,
      metaLang.title_cop,
      metaLang.lyrics_ar,
      metaLang.lyrics_en,
      metaLang.lyrics_cop,
      metaLang.transliteration,
      input.language || 'ar',
      (input.category || 'Worship').trim(),
      keywordsNorm,
      (input.author || 'Church Archive').trim(),
      (input.source || 'Church Local Import').trim(),
      (input.license || 'Church Owned / Licensed').trim(),
      (input.copyright_info || input.attribution || input.license || '').trim(),
      (input.attribution || '').trim(),
      metaLang.content_hash,
      input.duplicate_of_id ?? null
    );

  const hymnId = Number(res.lastInsertRowid);
  const insertSlide = db.prepare(
    `INSERT INTO hymn_slides (hymn_id, slide_order, section_type, label, text_primary, text_secondary)
     VALUES (?, ?, ?, ?, ?, ?)`
  );
  input.slides.forEach((s, idx) => {
    insertSlide.run(
      hymnId,
      idx + 1,
      s.section_type || 'verse',
      (s.label || `Slide ${idx + 1}`).trim(),
      stripChordProTags(s.text_primary.trim()),
      stripChordProTags((s.text_secondary || '').trim())
    );
  });

  if (!skipFtsRebuild) {
    rebuildHymnsFts(db);
  }

  return getHymnById(hymnId)!;
}

export function updateHymn(id: number, input: HymnInput): Hymn {
  const db = getDb();
  const existing = getHymnById(id);
  if (!existing) throw new Error('Hymn not found');

  const title = input.title.trim();
  if (!title) throw new Error('Hymn title is required');

  const metaLang = hydrateSlideLanguages(input);
  const titleNorm = normalizeArabic(`${title} ${metaLang.title_ar} ${metaLang.title_en}`);
  const keywordsNorm = normalizeArabic(
    `${input.keywords || ''} ${title} ${metaLang.title_ar} ${metaLang.title_en} ${metaLang.transliteration}`
  );

  db.prepare(
    `UPDATE hymns
     SET title = ?, title_normalized = ?, title_ar = ?, title_en = ?, title_cop = ?,
         lyrics_ar = ?, lyrics_en = ?, lyrics_cop = ?, transliteration = ?,
         language = ?, category = ?, keywords = ?,
         author = ?, source = ?, license = ?, copyright_info = ?, attribution = ?,
         content_hash = ?, updated_at = datetime('now')
     WHERE id = ?`
  ).run(
    title,
    titleNorm,
    metaLang.title_ar,
    metaLang.title_en,
    metaLang.title_cop,
    metaLang.lyrics_ar,
    metaLang.lyrics_en,
    metaLang.lyrics_cop,
    metaLang.transliteration,
    input.language,
    (input.category || 'Worship').trim(),
    keywordsNorm,
    (input.author || '').trim(),
    (input.source || '').trim(),
    (input.license || '').trim(),
    (input.copyright_info || input.attribution || '').trim(),
    (input.attribution || '').trim(),
    metaLang.content_hash,
    id
  );

  db.prepare('DELETE FROM hymn_slides WHERE hymn_id = ?').run(id);
  const insertSlide = db.prepare(
    `INSERT INTO hymn_slides (hymn_id, slide_order, section_type, label, text_primary, text_secondary)
     VALUES (?, ?, ?, ?, ?, ?)`
  );
  input.slides.forEach((s, idx) => {
    insertSlide.run(
      id,
      idx + 1,
      s.section_type || 'verse',
      (s.label || `Slide ${idx + 1}`).trim(),
      stripChordProTags(s.text_primary.trim()),
      stripChordProTags((s.text_secondary || '').trim())
    );
  });

  rebuildHymnsFts(db);
  return getHymnById(id)!;
}

export function updateHymnSlides(
  hymnId: number,
  slides: Array<{
    section_type: 'verse' | 'chorus' | 'bridge' | 'intro';
    label: string;
    text_primary: string;
    text_secondary?: string;
  }>
): Hymn {
  const existing = getHymnById(hymnId);
  if (!existing) throw new Error('Hymn not found');
  const cleaned = slides
    .map((s, idx) => ({
      section_type: s.section_type || 'verse',
      label: (s.label || `Slide ${idx + 1}`).trim(),
      text_primary: (s.text_primary || '').trim(),
      text_secondary: (s.text_secondary || '').trim(),
    }))
    .filter((s) => s.text_primary.length > 0);
  if (cleaned.length === 0) throw new Error('At least one non-empty slide is required');

  return updateHymn(hymnId, {
    title: existing.title,
    title_ar: existing.title_ar,
    title_en: existing.title_en,
    title_cop: existing.title_cop,
    transliteration: existing.transliteration,
    language: existing.language,
    category: existing.category,
    keywords: existing.keywords,
    author: existing.author,
    source: existing.source,
    license: existing.license,
    copyright_info: existing.copyright_info,
    attribution: existing.attribution,
    duplicate_of_id: existing.duplicate_of_id,
    slides: cleaned,
  });
}

export function deleteHymn(id: number): void {
  const db = getDb();
  db.prepare('DELETE FROM hymns WHERE id = ?').run(id);
  rebuildHymnsFts(db);
}

export function toggleHymnFavorite(id: number): { is_favorite: number } {
  const db = getDb();
  const row = db.prepare('SELECT is_favorite FROM hymns WHERE id = ?').get(id) as
    | { is_favorite: number }
    | undefined;
  if (!row) throw new Error('Hymn not found');
  const next = row.is_favorite ? 0 : 1;
  db.prepare('UPDATE hymns SET is_favorite = ? WHERE id = ?').run(next, id);
  return { is_favorite: next };
}

export function recordHymnUse(hymnId: number, slideIndex = 0, sourceTrigger = 'manual'): void {
  const db = getDb();
  const row = db.prepare('SELECT id, title FROM hymns WHERE id = ?').get(hymnId) as
    | { id: number; title: string }
    | undefined;
  if (!row) return;
  db.prepare(
    "UPDATE hymns SET use_count = COALESCE(use_count, 0) + 1, last_used_at = datetime('now') WHERE id = ?"
  ).run(hymnId);
  db.prepare(
    'INSERT INTO hymn_history (hymn_id, title, slide_index, source_trigger) VALUES (?, ?, ?, ?)'
  ).run(hymnId, row.title, slideIndex, sourceTrigger);
}

export function getRecentlyUsedHymns(limit = 20): Hymn[] {
  return listHymns({ recentOnly: true, limit });
}

export function getHymnHistory(limit = 60): HymnHistoryItem[] {
  const db = getDb();
  return db
    .prepare('SELECT * FROM hymn_history ORDER BY id DESC LIMIT ?')
    .all(limit) as unknown as HymnHistoryItem[];
}

export function getImportLogs(limit = 20): Array<HymnImportReport & { id: number; created_at: string }> {
  const db = getDb();
  const rows = db
    .prepare('SELECT id, report_json, created_at FROM hymn_import_logs ORDER BY id DESC LIMIT ?')
    .all(limit) as Array<{ id: number; report_json: string; created_at: string }>;
  return rows.map((r) => ({
    ...(JSON.parse(r.report_json) as HymnImportReport),
    id: r.id,
    created_at: r.created_at,
  }));
}

export function listHymnCollections(): HymnCollection[] {
  const db = getDb();
  const collections = db
    .prepare('SELECT * FROM hymn_collections ORDER BY id DESC')
    .all() as Array<{ id: number; name: string; description: string; created_at: string }>;

  return collections.map((c) => {
    const hymnIds = db
      .prepare('SELECT hymn_id FROM hymn_collection_items WHERE collection_id = ? ORDER BY sort_order ASC, id ASC')
      .all(c.id) as Array<{ hymn_id: number }>;
    return {
      ...c,
      hymnIds: hymnIds.map((r) => r.hymn_id),
    };
  });
}

export function createHymnCollection(name: string, description = ''): HymnCollection {
  const db = getDb();
  const cleanName = name.trim();
  if (!cleanName) throw new Error('Collection name is required');
  const res = db
    .prepare('INSERT INTO hymn_collections (name, description) VALUES (?, ?)')
    .run(cleanName, description.trim());
  const id = Number(res.lastInsertRowid);
  const created = db.prepare('SELECT * FROM hymn_collections WHERE id = ?').get(id) as {
    id: number;
    name: string;
    description: string;
    created_at: string;
  };
  return { ...created, hymnIds: [] };
}

export function updateHymnCollection(id: number, name: string, description = ''): HymnCollection {
  const db = getDb();
  const existing = db.prepare('SELECT * FROM hymn_collections WHERE id = ?').get(id) as
    | { id: number; name: string; description: string; created_at: string }
    | undefined;
  if (!existing) throw new Error('Hymn collection not found');
  const cleanName = name.trim();
  if (!cleanName) throw new Error('Collection name is required');
  db.prepare('UPDATE hymn_collections SET name = ?, description = ? WHERE id = ?').run(
    cleanName,
    description.trim(),
    id
  );
  return listHymnCollections().find((c) => c.id === id)!;
}

export function deleteHymnCollection(id: number): void {
  const db = getDb();
  db.prepare('DELETE FROM hymn_collections WHERE id = ?').run(id);
}

export function addHymnToCollection(collectionId: number, hymnId: number) {
  const db = getDb();
  const existing = db
    .prepare('SELECT id FROM hymn_collection_items WHERE collection_id = ? AND hymn_id = ?')
    .get(collectionId, hymnId) as { id: number } | undefined;
  if (!existing) {
    const maxRow = db
      .prepare('SELECT COALESCE(MAX(sort_order), -1) AS max_order FROM hymn_collection_items WHERE collection_id = ?')
      .get(collectionId) as { max_order: number };
    db.prepare(
      'INSERT INTO hymn_collection_items (collection_id, hymn_id, sort_order) VALUES (?, ?, ?)'
    ).run(collectionId, hymnId, Number(maxRow.max_order) + 1);
  }
  return listHymnCollections().find((c) => c.id === collectionId) || { ok: true };
}

export function removeHymnFromCollection(collectionId: number, hymnId: number) {
  const db = getDb();
  db.prepare('DELETE FROM hymn_collection_items WHERE collection_id = ? AND hymn_id = ?').run(
    collectionId,
    hymnId
  );
  return listHymnCollections().find((c) => c.id === collectionId) || { ok: true };
}

export function reorderHymnCollectionItems(collectionId: number, orderedHymnIds: number[]) {
  const db = getDb();
  const stmt = db.prepare(
    'UPDATE hymn_collection_items SET sort_order = ? WHERE collection_id = ? AND hymn_id = ?'
  );
  orderedHymnIds.forEach((hId, idx) => {
    stmt.run(idx, collectionId, Number(hId));
  });
  return listHymnCollections().find((c) => c.id === collectionId) || { ok: true };
}

function parseCsvRow(line: string): string[] {
  const result: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      result.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  result.push(cur);
  return result;
}

export function importHymnsFromContent(
  format: 'json' | 'csv' | 'txt',
  content: string,
  meta?: { language?: 'ar' | 'cop' | 'en' | 'bilingual'; license?: string; source?: string; author?: string }
): { imported: number; hymns: Hymn[] } {
  const imported: Hymn[] = [];

  if (format === 'json') {
    const parsed = JSON.parse(content);
    const arr = Array.isArray(parsed) ? parsed : [parsed];
    for (const item of arr) {
      if (!item.title) continue;
      const slides = Array.isArray(item.slides)
        ? item.slides
        : String(item.lyrics || item.lyrics_ar || '')
            .split(/\n\s*\n/)
            .filter(Boolean)
            .map((block: string, idx: number) => ({
              section_type: 'verse' as const,
              label: `Slide ${idx + 1}`,
              text_primary: block.trim(),
            }));
      imported.push(
        createHymn(
          {
            title: item.title,
            title_ar: item.title_ar,
            title_en: item.title_en,
            title_cop: item.title_cop,
            lyrics_ar: item.lyrics_ar,
            lyrics_en: item.lyrics_en,
            lyrics_cop: item.lyrics_cop,
            transliteration: item.transliteration,
            language: item.language || meta?.language || 'ar',
            category: item.category || 'Worship',
            keywords: item.keywords || '',
            author: item.author || meta?.author || 'Church Archive',
            source: item.source || meta?.source || 'JSON Import',
            license: item.license || meta?.license || 'Church Owned / Licensed',
            copyright_info: item.copyright_info || item.copyright || '',
            attribution: item.attribution || '',
            slides,
          },
          true
        )
      );
    }
    rebuildHymnsFts(getDb());
    return { imported: imported.length, hymns: imported };
  }

  if (format === 'csv') {
    const lines = content.replace(/\r\n/g, '\n').split('\n').filter((l) => l.trim().length > 0);
    if (lines.length < 2) throw new Error('CSV must include header row and at least one hymn row');
    const headers = parseCsvRow(lines[0]).map((h) => h.trim().toLowerCase());
    for (let i = 1; i < lines.length; i++) {
      const cols = parseCsvRow(lines[i]);
      const row: Record<string, string> = {};
      headers.forEach((h, idx) => {
        row[h] = (cols[idx] || '').trim();
      });
      const title = row.title || row.title_ar || row.name;
      const lyrics = row.lyrics || row.lyrics_ar || row.text || row.slides;
      if (!title || !lyrics) continue;
      const blocks = lyrics.split(/\s*\|\|\s*|\n\s*\n/).filter(Boolean);
      imported.push(
        createHymn(
          {
            title,
            title_ar: row.title_ar,
            title_en: row.title_en,
            title_cop: row.title_cop,
            transliteration: row.transliteration,
            language: (row.language as 'ar' | 'cop' | 'en' | 'bilingual') || meta?.language || 'ar',
            category: row.category || 'Worship',
            keywords: row.keywords || '',
            author: row.author || meta?.author || 'Church Archive',
            source: row.source || meta?.source || 'CSV Import',
            license: row.license || meta?.license || 'Church Owned / Licensed',
            copyright_info: row.copyright_info || row.copyright || '',
            attribution: row.attribution || '',
            slides: blocks.map((b, idx) => ({
              section_type: /chorus|قرار/i.test(b) ? 'chorus' : 'verse',
              label: /chorus|قرار/i.test(b) ? 'Chorus' : `Slide ${idx + 1}`,
              text_primary: b.trim(),
            })),
          },
          true
        )
      );
    }
    rebuildHymnsFts(getDb());
    return { imported: imported.length, hymns: imported };
  }

  // TXT format: supports "---HYMN---" or "===" between hymns
  const hymnBlocks = content.replace(/\r\n/g, '\n').split(/\n={3,}\n|\n---HYMN---\n/).filter((b) => b.trim());
  for (const hBlock of hymnBlocks) {
    const sections = hBlock.trim().split(/\n\s*\n/).filter((s) => s.trim());
    if (sections.length === 0) continue;
    const firstLines = sections[0].split('\n');
    let title = firstLines[0].replace(/^#\s*|^Title:\s*/i, '').trim();
    const restOfFirst = firstLines.slice(1).join('\n').trim();
    const slideTexts = restOfFirst ? [restOfFirst, ...sections.slice(1)] : sections.slice(1);
    if (slideTexts.length === 0) {
      slideTexts.push(title);
      title = title.split('\n')[0].slice(0, 60);
    }
    const isArabic = /[\u0600-\u06FF]/.test(hBlock);
    const slides = slideTexts.map((raw, idx) => {
      const lines = raw.trim().split('\n');
      let label = isArabic ? `العدد ${idx + 1}` : `Verse ${idx + 1}`;
      let section_type: 'verse' | 'chorus' = 'verse';
      if (/^\[(chorus|القرار|قرار)\]/i.test(lines[0])) {
        section_type = 'chorus';
        label = isArabic ? 'القرار' : 'Chorus';
        lines.shift();
      } else if (/^\[(.+)\]/.test(lines[0])) {
        label = lines[0].replace(/^\[|\]$/g, '').trim();
        lines.shift();
      }
      return {
        section_type,
        label,
        text_primary: lines.join('\n').trim(),
      };
    });

    imported.push(
      createHymn(
        {
          title,
          language: meta?.language || (isArabic ? 'ar' : 'en'),
          category: 'Church Import',
          author: meta?.author || 'Church Archive',
          source: meta?.source || 'TXT Import',
          license: meta?.license || 'Church Owned / Licensed',
          slides,
        },
        true
      )
    );
  }
  rebuildHymnsFts(getDb());
  return { imported: imported.length, hymns: imported };
}

export function exportHymns(format: 'json' | 'csv' | 'txt'): { mime: string; filename: string; content: string } {
  const hymns = listHymns();
  if (format === 'json') {
    return {
      mime: 'application/json; charset=utf-8',
      filename: 'church-hymns-export.json',
      content: JSON.stringify(hymns, null, 2),
    };
  }
  if (format === 'csv') {
    const esc = (v: string) => `"${(v || '').replace(/"/g, '""')}"`;
    const rows = [
      'title,title_ar,title_en,title_cop,language,category,author,source,license,copyright_info,attribution,transliteration,lyrics',
    ];
    for (const h of hymns) {
      const lyrics = (h.slides || []).map((s) => `[${s.label}]\n${s.text_primary}`).join(' || ');
      rows.push(
        [
          h.title,
          h.title_ar || '',
          h.title_en || '',
          h.title_cop || '',
          h.language,
          h.category,
          h.author,
          h.source,
          h.license,
          h.copyright_info || '',
          h.attribution,
          h.transliteration || '',
          lyrics,
        ]
          .map(esc)
          .join(',')
      );
    }
    return {
      mime: 'text/csv; charset=utf-8',
      filename: 'church-hymns-export.csv',
      content: rows.join('\n'),
    };
  }
  const txt = hymns
    .map((h) => {
      const slidesStr = (h.slides || []).map((s) => `[${s.label}]\n${s.text_primary}`).join('\n\n');
      return `# ${h.title}\nLicense: ${h.license} | Source: ${h.source} | Author: ${h.author}\n\n${slidesStr}`;
    })
    .join('\n\n---HYMN---\n\n');
  return {
    mime: 'text/plain; charset=utf-8',
    filename: 'church-hymns-export.txt',
    content: txt,
  };
}
