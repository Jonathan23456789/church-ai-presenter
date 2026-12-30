import { getDb } from './db';
import { getReferenceDbStatus, getReferenceReadDb } from './referenceDb';
import type { BibleBook, BibleTranslation, BibleTranslationCode, BibleVerse } from '../src/shared/types';

function getBibleReadDb() {
  return getReferenceReadDb(getDb);
}

const ARABIC_DIACRITICS_REGEX = /[\u064B-\u065F\u0670\u06D6-\u06ED]/g;

export function normalizeArabic(input: string): string {
  if (!input) return '';
  let s = input.replace(ARABIC_DIACRITICS_REGEX, '');
  s = s
    .replace(/[ٱأإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي');
  // Convert Eastern Arabic digits to Western digits
  s = s.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
  s = s.replace(/[^\p{L}\p{N}\s:.-]/gu, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
  return s;
}

const ARABIC_NUM_WORDS: Record<string, number> = {
  'الاول': 1, 'الاولى': 1, 'اول': 1, 'واحد': 1, 'احد': 1,
  'الثاني': 2, 'التاني': 2, 'الثانيه': 2, 'التانيه': 2, 'اتنين': 2, 'اثنين': 2,
  'الثالث': 3, 'التالت': 3, 'الثالثه': 3, 'تلاته': 3, 'ثلاثه': 3,
  'الرابع': 4, 'الرابعه': 4, 'اربعه': 4,
  'الخامس': 5, 'الخامسه': 5, 'خمسه': 5,
  'السادس': 6, 'السادسه': 6, 'سته': 6,
  'السابع': 7, 'السابعه': 7, 'سبعه': 7,
  'الثامن': 8, 'التامن': 8, 'تمانيه': 8, 'ثمانيه': 8,
  'التاسع': 9, 'التاسعه': 9, 'تسعه': 9,
  'العاشر': 10, 'العاشره': 10, 'عشره': 10,
  'الحادي عشر': 11, 'حداشر': 11, 'احد عشر': 11,
  'الثاني عشر': 12, 'اتناشر': 12, 'اثنا عشر': 12,
  'الثالث عشر': 13, 'تلتاشر': 13, 'ثلاثه عشر': 13,
  'الرابع عشر': 14, 'اربعتاشر': 14, 'اربعه عشر': 14,
  'الخامس عشر': 15, 'خمستاشر': 15, 'خمسه عشر': 15,
  'السادس عشر': 16, 'ستعشر': 16, 'ستاشر': 16, 'سته عشر': 16,
  'السابع عشر': 17, 'سبعتاشر': 17, 'سبعه عشر': 17,
  'الثامن عشر': 18, 'تمنتاشر': 18, 'ثمانيه عشر': 18,
  'التاسع عشر': 19, 'تسعتاشر': 19, 'تسعه عشر': 19,
  'العشرون': 20, 'العشرين': 20, 'عشرين': 20, 'عشرون': 20,
  'ثلاثون': 30, 'تلاتين': 30, 'ثلاثين': 30,
  'اربعون': 40, 'اربعين': 40,
  'خمسون': 50, 'خمسين': 50,
  'ستون': 60, 'ستين': 60,
  'سبعون': 70, 'سبعين': 70,
  'ثمانون': 80, 'تمانين': 80, 'ثمانين': 80,
  'تسعون': 90, 'تسعين': 90,
  'مئه': 100, 'ميه': 100,
};

const ENGLISH_NUM_WORDS: Record<string, number> = {
  one: 1, first: 1, two: 2, second: 2, three: 3, third: 3,
  four: 4, fourth: 4, five: 5, fifth: 5, six: 6, sixth: 6,
  seven: 7, seventh: 7, eight: 8, eighth: 8, nine: 9, ninth: 9,
  ten: 10, tenth: 10, eleven: 11, twelve: 12, thirteen: 13,
  fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17,
  eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50,
};

export function extractNumbersInOrder(text: string): number[] {
  const norm = normalizeArabic(text);
  // Replace multi-word Arabic numbers (e.g. "السادس عشر" or "ثلاثة وعشرين")
  let working = norm;
  // Handle compound Arabic "X و Y" like "تلاتة وعشرين" or "الثالث والعشرين"
  const sortedEntries = Object.entries(ARABIC_NUM_WORDS).sort((a, b) => b[0].length - a[0].length);
  for (const [phrase, num] of sortedEntries) {
    const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    working = working.replace(new RegExp(`(^|\\s)${escaped}(?=\\s|$|:|-)`, 'g'), `$1 ${num} `);
  }
  for (const [word, num] of Object.entries(ENGLISH_NUM_WORDS)) {
    working = working.replace(new RegExp(`\\b${word}\\b`, 'g'), ` ${num} `);
  }
  // Combine Arabic compound e.g. "3 و 20" or "20 و 3"
  working = working.replace(/\b(\d+)\s+و\s+(\d+)\b/g, (_, a, b) => {
    const na = parseInt(a, 10);
    const nb = parseInt(b, 10);
    if (na < 10 && nb >= 20 && nb % 10 === 0) return String(na + nb);
    if (nb < 10 && na >= 20 && na % 10 === 0) return String(na + nb);
    return `${a} ${b}`;
  });

  const matches = working.match(/\d+/g);
  return matches ? matches.map((m) => parseInt(m, 10)) : [];
}

export interface ParsedBibleReference {
  book: BibleBook;
  chapter: number;
  verseStart: number;
  verseEnd: number;
}

export function getTranslations(): BibleTranslation[] {
  const db = getBibleReadDb();
  return db.prepare('SELECT * FROM translations ORDER BY code ASC').all() as unknown as BibleTranslation[];
}

export function getBooks(): BibleBook[] {
  const db = getBibleReadDb();
  return db.prepare('SELECT * FROM books ORDER BY id ASC').all() as unknown as BibleBook[];
}

export function resolveBibleReference(query: string): ParsedBibleReference | null {
  if (!query || !query.trim()) return null;
  const books = getBooks();
  const normQuery = normalizeArabic(query);

  // Score candidate book aliases longest-first so "1 يوحنا" / "يوحنا الأولى" matches before "يوحنا"
  let matchedBook: BibleBook | null = null;
  let matchedAliasLen = 0;

  for (const book of books) {
    const rawAliases = [
      book.name_ar,
      book.name_en,
      book.code,
      ...book.aliases_ar.split('|'),
      ...book.aliases_en.split('|'),
    ];
    for (const alias of rawAliases) {
      const normAlias = normalizeArabic(alias);
      if (normAlias.length < 2) continue;
      // Short 2-char abbreviations (e.g. "لا", "هو", "في", "Jn", "Ps") must be followed by a digit to avoid matching common words
      const isShortAbbrev = normAlias.length <= 2;
      const escaped = normAlias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = isShortAbbrev
        ? new RegExp(`(^|\\s)${escaped}\\s*\\d+`, 'i')
        : new RegExp(`(^|\\s)${escaped}(?=\\s|\\d|:|$)`, 'i');
      if (regex.test(normQuery) && normAlias.length > matchedAliasLen) {
        matchedBook = book;
        matchedAliasLen = normAlias.length;
      }
    }
  }

  if (!matchedBook) return null;

  // Strip the matched book prefix tokens like "1" in "1 يوحنا" before extracting chapter/verse numbers
  let remainder = normQuery;
  const bookAliases = [
    matchedBook.name_ar,
    matchedBook.name_en,
    ...matchedBook.aliases_ar.split('|'),
    ...matchedBook.aliases_en.split('|'),
  ]
    .map((a) => normalizeArabic(a))
    .filter((a) => a.length >= 2)
    .sort((a, b) => b.length - a.length);

  for (const alias of bookAliases) {
    const escaped = alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(^|\\s)${escaped}(?=\\s|\\d|:|$)`, 'i');
    if (re.test(remainder)) {
      remainder = remainder.replace(re, ' ');
      break;
    }
  }

  const nums = extractNumbersInOrder(remainder);
  if (nums.length === 0) {
    return { book: matchedBook, chapter: 1, verseStart: 1, verseEnd: 1 };
  }
  const chapter = Math.max(1, Math.min(matchedBook.chapter_count || 150, nums[0]));
  const verseStart = nums.length >= 2 ? Math.max(1, nums[1]) : 1;
  const verseEnd = nums.length >= 3 && nums[2] >= verseStart ? nums[2] : verseStart;

  return {
    book: matchedBook,
    chapter,
    verseStart,
    verseEnd,
  };
}

export function getChapterVerses(
  translation: BibleTranslationCode,
  bookCode: string,
  chapter: number
): BibleVerse[] {
  const db = getBibleReadDb();
  return db
    .prepare(
      `
      SELECT v.id, v.translation_code, v.book_id, v.book_code,
             b.name_ar as book_name_ar, b.name_en as book_name_en,
             v.chapter, v.verse, v.text
      FROM verses v
      JOIN books b ON b.id = v.book_id
      WHERE v.translation_code = ? AND v.book_code = ? AND v.chapter = ?
      ORDER BY v.verse ASC
      `
    )
    .all(translation, bookCode, chapter) as unknown as BibleVerse[];
}

export function getVersesRange(
  translation: BibleTranslationCode,
  bookCode: string,
  chapter: number,
  verseStart: number,
  verseEnd: number
): BibleVerse[] {
  const db = getBibleReadDb();
  return db
    .prepare(
      `
      SELECT v.id, v.translation_code, v.book_id, v.book_code,
             b.name_ar as book_name_ar, b.name_en as book_name_en,
             v.chapter, v.verse, v.text
      FROM verses v
      JOIN books b ON b.id = v.book_id
      WHERE v.translation_code = ? AND v.book_code = ? AND v.chapter = ?
        AND v.verse >= ? AND v.verse <= ?
      ORDER BY v.verse ASC
      `
    )
    .all(translation, bookCode, chapter, verseStart, verseEnd) as unknown as BibleVerse[];
}

export function searchBible(
  query: string,
  translation: BibleTranslationCode = 'SVD',
  limit = 40
): { parsedRef: ParsedBibleReference | null; verses: BibleVerse[] } {
  const db = getBibleReadDb();
  const parsedRef = resolveBibleReference(query);
  if (parsedRef) {
    const exact = getVersesRange(
      translation,
      parsedRef.book.code,
      parsedRef.chapter,
      parsedRef.verseStart,
      parsedRef.verseEnd
    );
    if (exact.length > 0) {
      return { parsedRef, verses: exact };
    }
  }

  const norm = normalizeArabic(query);
  if (!norm || norm.length < 2) {
    return { parsedRef: null, verses: [] };
  }

  // FTS5 phrase/token search on normalized text + fallback LIKE
  const tokens = norm.split(' ').filter((t) => t.length >= 2).slice(0, 6);
  if (tokens.length === 0) {
    return { parsedRef: null, verses: [] };
  }

  const ftsQuery = tokens.map((t) => `"${t.replace(/"/g, '')}"*`).join(' AND ');
  try {
    const rows = db
      .prepare(
        `
        SELECT v.id, v.translation_code, v.book_id, v.book_code,
               b.name_ar as book_name_ar, b.name_en as book_name_en,
               v.chapter, v.verse, v.text
        FROM verses_fts f
        JOIN verses v ON v.id = f.rowid
        JOIN books b ON b.id = v.book_id
        WHERE verses_fts MATCH ? AND v.translation_code = ?
        LIMIT ?
        `
      )
      .all(ftsQuery, translation, limit) as unknown as BibleVerse[];

    if (rows.length > 0) {
      return { parsedRef: null, verses: rows };
    }
  } catch {
    // Fallback to LIKE if FTS syntax encounters edge punctuation
  }

  const likePattern = `%${tokens.join('%')}%`;
  const fallbackRows = db
    .prepare(
      `
      SELECT v.id, v.translation_code, v.book_id, v.book_code,
             b.name_ar as book_name_ar, b.name_en as book_name_en,
             v.chapter, v.verse, v.text
      FROM verses v
      JOIN books b ON b.id = v.book_id
      WHERE v.translation_code = ? AND v.text_normalized LIKE ?
      LIMIT ?
      `
    )
    .all(translation, likePattern, limit) as unknown as BibleVerse[];

  return { parsedRef: null, verses: fallbackRows };
}

export function getFavorites(translation?: BibleTranslationCode) {
  const db = getDb();
  const sql = translation
    ? `
      SELECT f.*, b.name_ar as book_name_ar, b.name_en as book_name_en, v.text
      FROM favorite_verses f
      JOIN books b ON b.code = f.book_code
      JOIN verses v ON v.translation_code = f.translation_code AND v.book_code = f.book_code AND v.chapter = f.chapter AND v.verse = f.verse
      WHERE f.translation_code = ?
      ORDER BY f.created_at DESC
    `
    : `
      SELECT f.*, b.name_ar as book_name_ar, b.name_en as book_name_en, v.text
      FROM favorite_verses f
      JOIN books b ON b.code = f.book_code
      JOIN verses v ON v.translation_code = f.translation_code AND v.book_code = f.book_code AND v.chapter = f.chapter AND v.verse = f.verse
      ORDER BY f.created_at DESC
    `;
  return translation ? db.prepare(sql).all(translation) : db.prepare(sql).all();
}

export function toggleFavorite(
  translation: BibleTranslationCode,
  bookCode: string,
  chapter: number,
  verse: number,
  note = ''
): { favorited: boolean } {
  const db = getDb();
  const existing = db
    .prepare(
      'SELECT id FROM favorite_verses WHERE translation_code = ? AND book_code = ? AND chapter = ? AND verse = ?'
    )
    .get(translation, bookCode, chapter, verse) as { id: number } | undefined;

  if (existing) {
    db.prepare('DELETE FROM favorite_verses WHERE id = ?').run(existing.id);
    return { favorited: false };
  }
  db.prepare(
    'INSERT INTO favorite_verses (translation_code, book_code, chapter, verse, note) VALUES (?, ?, ?, ?, ?)'
  ).run(translation, bookCode, chapter, verse, note);
  return { favorited: true };
}

export function getVerseCollections() {
  const db = getDb();
  const collections = db
    .prepare('SELECT * FROM verse_collections ORDER BY created_at DESC')
    .all() as Array<{ id: number; name: string; description: string; created_at: string }>;

  return collections.map((c) => {
    const items = db
      .prepare(
        `
        SELECT i.*, b.name_ar as book_name_ar, b.name_en as book_name_en
        FROM verse_collection_items i
        JOIN books b ON b.code = i.book_code
        WHERE i.collection_id = ?
        ORDER BY i.sort_order ASC, i.id ASC
        `
      )
      .all(c.id);
    return { ...c, items };
  });
}

export function createVerseCollection(name: string, description = '') {
  const db = getDb();
  const res = db
    .prepare('INSERT INTO verse_collections (name, description) VALUES (?, ?)')
    .run(name.trim(), description.trim());
  return { id: Number(res.lastInsertRowid), name: name.trim(), description: description.trim(), items: [] };
}

export function addVerseToCollection(
  collectionId: number,
  translation: BibleTranslationCode,
  bookCode: string,
  chapter: number,
  verseStart: number,
  verseEnd: number
) {
  const db = getDb();
  const res = db
    .prepare(
      `INSERT INTO verse_collection_items (collection_id, translation_code, book_code, chapter, verse_start, verse_end)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(collectionId, translation, bookCode, chapter, verseStart, verseEnd);
  return { id: Number(res.lastInsertRowid) };
}

export function getDatabaseStats() {
  const db = getDb();
  const readDb = getBibleReadDb();
  const translations = getTranslations();
  const booksTotal = (readDb.prepare('SELECT COUNT(*) as c FROM books').get() as { c: number }).c;
  const otBooks = (readDb.prepare("SELECT COUNT(*) as c FROM books WHERE testament = 'OT'").get() as { c: number }).c;
  const ntBooks = (readDb.prepare("SELECT COUNT(*) as c FROM books WHERE testament = 'NT'").get() as { c: number }).c;
  const hymnsCount = (db.prepare('SELECT COUNT(*) as c FROM hymns').get() as { c: number }).c;
  const historyCount = (db.prepare('SELECT COUNT(*) as c FROM presentation_history').get() as { c: number }).c;
  const favoritesCount = (db.prepare('SELECT COUNT(*) as c FROM favorite_verses').get() as { c: number }).c;

  const missingBooksByTranslation: Record<string, number> = {};
  for (const t of translations) {
    const missing = readDb
      .prepare(
        `SELECT COUNT(*) as c FROM books b
         WHERE NOT EXISTS (SELECT 1 FROM verses v WHERE v.translation_code = ? AND v.book_code = b.code)`
      )
      .get(t.code) as { c: number };
    missingBooksByTranslation[t.code] = missing.c;
  }

  const referenceDb = getReferenceDbStatus();

  return {
    verified:
      booksTotal === 66 &&
      translations.some((t) => t.code === 'SVD' && t.book_count === 66 && t.verse_count >= 31000) &&
      translations.some((t) => t.code === 'WEB' && t.book_count === 66 && t.verse_count >= 31000),
    booksTotal,
    otBooks,
    ntBooks,
    translations,
    missingBooksByTranslation,
    hymnsCount,
    historyCount,
    favoritesCount,
    referenceDb,
  };
}

export function getBilingualChapterComparison(bookCode: string, chapter: number): Array<{
  verse: number;
  svdText: string;
  webText: string;
  bookNameAr: string;
  bookNameEn: string;
}> {
  const svdRows = getChapterVerses('SVD', bookCode, chapter);
  const webRows = getChapterVerses('WEB', bookCode, chapter);
  const byVerse = new Map<number, { svd?: BibleVerse; web?: BibleVerse }>();
  for (const v of svdRows) {
    byVerse.set(v.verse, { svd: v });
  }
  for (const v of webRows) {
    const existing = byVerse.get(v.verse) || {};
    existing.web = v;
    byVerse.set(v.verse, existing);
  }
  return Array.from(byVerse.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([verse, pair]) => ({
      verse,
      svdText: pair.svd?.text || '',
      webText: pair.web?.text || '',
      bookNameAr: pair.svd?.book_name_ar || pair.web?.book_name_ar || bookCode,
      bookNameEn: pair.web?.book_name_en || pair.svd?.book_name_en || bookCode,
    }));
}

