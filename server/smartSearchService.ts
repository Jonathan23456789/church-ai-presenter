// © 2026 Jonathan. All Rights Reserved.
import { getDb } from './db';
import {
  getBooks,
  getChapterVerses,
  getVersesRange,
  searchBible,
} from './bibleService';
import { listHymns } from './hymnService';
import { smartSearchLocalHymns } from './hymnSearchEngine';
import { listMediaItems } from './mediaService';
import {
  computeLocalSemanticScore,
  expandTopicTerms,
  matchBibleBooksFuzzy,
  normalizeArabicRich,
  parseNumbersInOrder,
  tokenizeMeaningfulWords,
} from '../src/shared/arabicNlu';
import type {
  UnifiedSearchHit,
  UnifiedSearchResponse,
} from '../src/shared/agentTypes';
import type { BibleBook, BibleTranslationCode, BibleVerse, Hymn } from '../src/shared/types';

export interface ResolvedBibleLookup {
  book: BibleBook;
  chapter: number;
  verseStart: number;
  verseEnd?: number;
  requestedChapter?: number;
  requestedVerseStart?: number;
  isOutOfRange?: boolean;
  maxVerseInChapter?: number;
  isFullChapter: boolean;
  confidence: number;
  matchReason: string;
  verses: BibleVerse[];
  alternatives: Array<{ book: BibleBook; confidence: number; matchReason: string }>;
}

/**
 * Resolves exact OR fuzzy/misspelled/Egyptian-dialect Bible references against the local 66-book SQLite DB.
 */
export function resolveBibleQuerySmart(
  query: string,
  translation: BibleTranslationCode = 'SVD'
): ResolvedBibleLookup | null {
  const books = getBooks();
  const candidates = matchBibleBooksFuzzy(query, books);
  if (candidates.length === 0) return null;

  const top = candidates[0];
  const norm = normalizeArabicRich(query);

  // Strip the full matched book alias (including ordinals like "الأولى", "الثانية", "1", "2")
  // BEFORE parsing chapter/verse numbers so "كورنثوس الأولى تلاتاشر" parses Chapter 13, not Chapter 1!
  let remainder = ` ${norm} `;
  const normAlias = normalizeArabicRich(top.matchedAlias);
  if (normAlias) {
    const escapedAlias = normAlias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    remainder = remainder.replace(new RegExp(`(^|\\s)${escapedAlias}(?=\\s|\\d|:|$)`, 'i'), ' ');
  }
  // Also strip trailing/standalone book tokens if fuzzy-matched without exact phrase
  const bookTokens = normAlias.split(/\s+/).filter(Boolean);
  for (const tk of bookTokens) {
    if (/^(\d+|اول|الاول|اولي|الاولى|الاولي|تاني|التاني|ثاني|الثاني|تانيه|التانيه|ثانيه|الثانيه|تالت|التالت|ثالث|الثالث|تالته|التالته|ثالثه|الثالثه)$/.test(tk)) {
      remainder = remainder.replace(new RegExp(`(^|\\s)${tk}(?=\\s|\\d|:|$)`, 'g'), ' ');
    }
  }
  const nums = parseNumbersInOrder(remainder.trim());

  let chapter = 1;
  let verseStart = 1;
  let verseEnd: number | undefined;
  let isFullChapter = true;
  let requestedChapter: number | undefined;
  let requestedVerseStart: number | undefined;
  let isOutOfRange = false;

  const maxChap = top.book.chapter_count || 150;
  if (nums.length >= 1) {
    requestedChapter = nums[0];
    if (nums[0] < 1 || nums[0] > maxChap) {
      isOutOfRange = true;
    }
    chapter = Math.max(1, Math.min(maxChap, nums[0]));
  }
  if (nums.length >= 2) {
    requestedVerseStart = nums[1];
    verseStart = Math.max(1, nums[1]);
    verseEnd = nums.length >= 3 && nums[2] >= verseStart ? nums[2] : verseStart;
    isFullChapter = false;
  }

  let maxVerseInChapter: number | undefined;
  let verses: BibleVerse[] = [];
  if (!isOutOfRange) {
    const chapVerses = getChapterVerses(translation, top.book.code, chapter);
    maxVerseInChapter = chapVerses.length > 0 ? chapVerses[chapVerses.length - 1].verse : undefined;
    if (isFullChapter) {
      verses = chapVerses;
    } else {
      if (maxVerseInChapter !== undefined && (verseStart > maxVerseInChapter || verseStart < 1)) {
        isOutOfRange = true;
        verses = [];
      } else {
        verses = getVersesRange(translation, top.book.code, chapter, verseStart, verseEnd || verseStart);
      }
    }
  }

  return {
    book: top.book,
    chapter,
    verseStart,
    verseEnd,
    requestedChapter,
    requestedVerseStart,
    isOutOfRange,
    maxVerseInChapter,
    isFullChapter,
    confidence: top.confidence,
    matchReason: top.matchReason,
    verses,
    alternatives: candidates.slice(1, 4).map((c) => ({
      book: c.book,
      confidence: c.confidence,
      matchReason: c.matchReason,
    })),
  };
}

/**
 * Searches Bible verses by quote/fragment or topic with semantic + token + FTS ranking.
 */
const TOPICAL_PREFERRED_BOOKS = new Set([
  'JHN', '1CO', '1JN', 'ROM', 'EPH', 'GAL', 'COL', 'PHP', 'MAT', 'LUK', 'HEB', '1PE', 'PSA', 'PRO',
]);

export function searchBibleSmart(
  query: string,
  translation: BibleTranslationCode = 'SVD',
  limit = 12
): Array<{ verse: BibleVerse; confidence: number; matchType: 'exact' | 'fuzzy' | 'semantic' }> {
  const db = getDb();
  const normQ = normalizeArabicRich(query);
  if (!normQ) return [];

  const qTokens = tokenizeMeaningfulWords(query);
  const isShortTopicalQuery = qTokens.length <= 2;

  const scoreVerseCandidate = (vNorm: string, bookCode: string, baseScore: number): number => {
    let score = baseScore;
    if (isShortTopicalQuery && qTokens.length > 0) {
      // Count repeated occurrences of the primary keyword(s) in the verse (e.g., "1CO 13:13" repeats "المحبة")
      let occurrences = 0;
      for (const tk of qTokens) {
        if (tk.length < 3) continue;
        const matches = vNorm.match(new RegExp(tk.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'));
        if (matches) occurrences += matches.length;
      }
      if (occurrences >= 2) score += 0.03;

      if (TOPICAL_PREFERRED_BOOKS.has(bookCode)) {
        score += 0.04;
      }
      // Deprioritize negative historical/conflict narratives when searching positive devotional topics
      if (/(بغضته|بغضها|ابغض|حزن أمنون|حزن امنون|اكره|كرهها)/i.test(vNorm)) {
        score -= 0.09;
      }
      // Concise memorable verses score slightly higher than long narrative paragraphs on topical lookups
      if (vNorm.length >= 25 && vNorm.length <= 160) {
        score += 0.015;
      }
    }
    return Math.min(0.995, Math.max(0.1, Number(score.toFixed(4))));
  };

  // 1. Direct FTS & LIKE search (fetch deep window so NT epistles aren't crowded out by OT rowid order)
  const direct = searchBible(query, translation, isShortTopicalQuery ? Math.max(120, limit * 10) : Math.max(24, limit * 3));
  const seenIds = new Set<number>();
  const scored: Array<{ verse: BibleVerse; confidence: number; matchType: 'exact' | 'fuzzy' | 'semantic' }> = [];

  for (const v of direct.verses) {
    seenIds.add(v.id);
    const vNorm = normalizeArabicRich(v.text);
    const exactSub = vNorm.includes(normQ);
    const base = exactSub ? 0.91 : Math.max(0.72, computeLocalSemanticScore(query, v.text));
    scored.push({
      verse: v,
      confidence: scoreVerseCandidate(vNorm, v.book_code, base),
      matchType: exactSub ? 'exact' : 'semantic',
    });
  }

  // 2. Supplement topical queries or sparse direct results using expanded terms via FTS5 index (O(log N) vs full table scan)
  if (scored.length < limit || isShortTopicalQuery) {
    const expanded = Array.from(new Set([...qTokens, ...expandTopicTerms(query)]))
      .map((t) => t.replace(/["'*()]/g, '').trim())
      .filter((t) => t.length >= 3)
      .slice(0, 8);
    if (expanded.length > 0) {
      let rows: BibleVerse[] = [];
      try {
        const ftsOrQuery = expanded.map((t) => `"${t}"`).join(' OR ');
        rows = db
          .prepare(
            `SELECT v.id, v.translation_code, v.book_id, v.book_code,
                    b.name_ar as book_name_ar, b.name_en as book_name_en,
                    v.chapter, v.verse, v.text
             FROM verses_fts f
             JOIN verses v ON v.id = f.rowid
             JOIN books b ON b.id = v.book_id
             WHERE verses_fts MATCH ? AND v.translation_code = ?
             ORDER BY CASE WHEN v.book_code IN ('1CO','1JN','JHN','ROM','PSA','MAT','EPH','GAL','PHP') THEN 0 ELSE 1 END, v.id ASC
             LIMIT 60`
          )
          .all(ftsOrQuery, translation) as unknown as BibleVerse[];
      } catch {
        rows = [];
      }

      if (rows.length === 0 && expanded[0]) {
        rows = db
          .prepare(
            `SELECT v.id, v.translation_code, v.book_id, v.book_code,
                    b.name_ar as book_name_ar, b.name_en as book_name_en,
                    v.chapter, v.verse, v.text
             FROM verses v
             JOIN books b ON b.id = v.book_id
             WHERE v.translation_code = ? AND v.text_normalized LIKE ?
             ORDER BY CASE WHEN v.book_code IN ('1CO','1JN','JHN','ROM','PSA','MAT','EPH','GAL','PHP') THEN 0 ELSE 1 END, v.id ASC
             LIMIT 30`
          )
          .all(translation, `%${expanded[0]}%`) as unknown as BibleVerse[];
      }

      const expandedJoined = expanded.join(' ');
      for (const r of rows) {
        if (seenIds.has(r.id)) continue;
        seenIds.add(r.id);
        const rNorm = normalizeArabicRich(r.text);
        const exactSub = rNorm.includes(normQ);
        const base = exactSub
          ? 0.91
          : Math.max(0.58, computeLocalSemanticScore(expandedJoined, r.text));
        scored.push({
          verse: r,
          confidence: scoreVerseCandidate(rNorm, r.book_code, base),
          matchType: exactSub ? 'exact' : 'semantic',
        });
      }
    }
  }

  return scored.sort((a, b) => b.confidence - a.confidence).slice(0, limit);
}

/**
 * Searches local hymns deeply across titles, slides, and Arabic/English lyrics using fuzzy & semantic similarity.
 */
export function searchHymnsSmart(
  query: string,
  limit = 10
): Array<{ hymn: Hymn; confidence: number; matchType: 'exact' | 'fuzzy' | 'phonetic' | 'semantic'; matchReason: string }> {
  const normQ = normalizeArabicRich(query);
  if (!normQ) return [];

  const smartHits = smartSearchLocalHymns({ query, limit: Math.max(15, limit) });
  const resultsMap = new Map<
    number,
    { hymn: Hymn; confidence: number; matchType: 'exact' | 'fuzzy' | 'phonetic' | 'semantic'; matchReason: string }
  >();

  for (const hit of smartHits) {
    const mt =
      hit.matchReason.includes('exact') || hit.matchReason === 'lyric_phrase'
        ? 'exact'
        : hit.matchReason.includes('phonetic')
        ? 'phonetic'
        : 'fuzzy';
    resultsMap.set(hit.hymn.id, {
      hymn: hit.hymn,
      confidence: Math.min(0.99, hit.score / 100),
      matchType: mt,
      matchReason: hit.matchReason,
    });
  }

  // Deep topical / semantic scan across all hymns (fast because local hymn catalog is in SQLite)
  const expanded = Array.from(new Set([...tokenizeMeaningfulWords(query), ...expandTopicTerms(query)]));
  const allHymns = listHymns();

  for (const h of allHymns) {
    const slideText = (h.slides || []).map((s) => `${s.label} ${s.text_primary} ${s.text_secondary || ''}`).join(' ');
    const fullText = `${h.title} ${h.title_ar || ''} ${h.title_en || ''} ${h.category} ${h.keywords} ${h.lyrics_ar || ''} ${h.lyrics_en || ''} ${slideText}`;
    const fullNorm = normalizeArabicRich(fullText);

    let conf = 0;
    let reason = 'semantic_match';

    if (fullNorm.includes(normQ)) {
      conf = 0.94;
      reason = 'exact_lyric_phrase';
    } else {
      const sem = computeLocalSemanticScore(expanded.join(' '), fullText);
      if (sem >= 0.48) {
        conf = sem;
      }
    }

    const existing = resultsMap.get(h.id);
    if (conf > 0 && (!existing || conf > existing.confidence)) {
      resultsMap.set(h.id, {
        hymn: h,
        confidence: conf,
        matchType: reason === 'exact_lyric_phrase' ? 'exact' : 'semantic',
        matchReason: reason,
      });
    }
  }

  return Array.from(resultsMap.values())
    .sort((a, b) => b.confidence - a.confidence)
    .slice(0, limit);
}

/**
 * Unified Smart Search Engine across Bible, Hymns, Media, PPTX Slides, and Presentation History.
 * 100% offline, deterministic + semantic local search.
 */
export function runUnifiedSmartSearch(params: {
  query: string;
  translation?: BibleTranslationCode;
  limitPerSource?: number;
}): UnifiedSearchResponse {
  const startedAt = Date.now();
  const query = (params.query || '').trim();
  const translation = params.translation || 'SVD';
  const limit = params.limitPerSource || 8;
  const normQ = normalizeArabicRich(query);
  const hits: UnifiedSearchHit[] = [];

  if (!normQ) {
    return {
      query,
      normalizedQuery: normQ,
      totalHits: 0,
      elapsedMs: 0,
      offline: true,
      hits: [],
      bySource: { bible: 0, hymns: 0, media: 0, pptxSlides: 0, history: 0 },
    };
  }

  // 1. Bible Reference + Bible Text Search
  const refLookup = resolveBibleQuerySmart(query, translation);
  let bibleCount = 0;
  if (refLookup && refLookup.verses.length > 0) {
    const first = refLookup.verses[0];
    const bookName = translation === 'SVD' ? refLookup.book.name_ar : refLookup.book.name_en;
    hits.push({
      id: `bible-ref-${first.book_code}-${first.chapter}-${first.verse}`,
      sourceType: 'bible',
      title: `${bookName} ${refLookup.chapter}${refLookup.isFullChapter ? '' : `:${refLookup.verseStart}`}`,
      subtitle: `${translation} · ${refLookup.verses.length} ${refLookup.verses.length === 1 ? 'verse' : 'verses'} (${refLookup.matchReason})`,
      snippet: first.text,
      confidence: refLookup.confidence,
      matchType: refLookup.matchReason === 'exact_alias' ? 'exact' : 'fuzzy',
      data: { verse: first },
    });
    bibleCount += 1;
  }

  const bibleTextHits = searchBibleSmart(query, translation, limit);
  for (const bh of bibleTextHits) {
    const id = `bible-v-${bh.verse.id}`;
    if (hits.some((h) => h.id === id)) continue;
    const bookName = translation === 'SVD' ? bh.verse.book_name_ar || bh.verse.book_code : bh.verse.book_name_en || bh.verse.book_code;
    hits.push({
      id,
      sourceType: 'bible',
      title: `${bookName} ${bh.verse.chapter}:${bh.verse.verse}`,
      subtitle: `${translation} · ${bh.matchType}`,
      snippet: bh.verse.text,
      confidence: bh.confidence,
      matchType: bh.matchType,
      data: { verse: bh.verse },
    });
    bibleCount += 1;
  }

  // 2. Hymns Smart Search
  const hymnHits = searchHymnsSmart(query, limit);
  for (const hh of hymnHits) {
    hits.push({
      id: `hymn-${hh.hymn.id}`,
      sourceType: 'hymn',
      title: hh.hymn.title,
      subtitle: `${hh.hymn.category} · ${hh.hymn.language.toUpperCase()} (${hh.matchReason})`,
      snippet: hh.hymn.slides?.[0]?.text_primary || hh.hymn.lyrics_ar || hh.hymn.lyrics_en || '',
      confidence: hh.confidence,
      matchType: hh.matchType,
      data: { hymn: hh.hymn },
    });
  }

  // 3. Media Center & PPTX Slide-level Search
  const allMedia = listMediaItems();
  let mediaCount = 0;
  let pptxSlidesCount = 0;

  for (const m of allMedia) {
    const metaText = `${m.title} ${m.original_filename} ${m.category} ${m.tags.join(' ')} ${m.description} ${m.artist || ''}`;
    const metaScore = computeLocalSemanticScore(query, metaText);
    if (metaScore >= 0.45) {
      hits.push({
        id: `media-${m.id}`,
        sourceType: 'media',
        title: m.title,
        subtitle: `${m.media_type.toUpperCase()} · ${m.category}`,
        snippet: m.description || m.original_filename,
        confidence: metaScore,
        matchType: normalizeArabicRich(metaText).includes(normQ) ? 'exact' : 'semantic',
        data: { media: m },
      });
      mediaCount += 1;
    }

    if (m.media_type === 'presentation' && m.pptx_deck?.slides) {
      for (const s of m.pptx_deck.slides) {
        const slideBody = `${s.title} ${s.plainText} ${s.notesText}`;
        const slideScore = computeLocalSemanticScore(query, slideBody);
        if (slideScore >= 0.5) {
          hits.push({
            id: `pptx-${m.id}-s${s.slideNumber}`,
            sourceType: 'pptx_slide',
            title: `${m.title} — Slide ${s.slideNumber}`,
            subtitle: s.title || 'PowerPoint Slide',
            snippet: (s.plainText || s.notesText || '').slice(0, 180),
            confidence: slideScore,
            matchType: normalizeArabicRich(slideBody).includes(normQ) ? 'exact' : 'semantic',
            data: { media: m, slideNumber: s.slideNumber },
          });
          pptxSlidesCount += 1;
        }
      }
    }
  }

  // 4. Presentation History Search
  const db = getDb();
  const historyRows = db
    .prepare('SELECT id, item_type, title, reference, content_preview, presented_at FROM presentation_history ORDER BY id DESC LIMIT 40')
    .all() as Array<{
    id: number;
    item_type: string;
    title: string;
    reference: string;
    content_preview: string;
    presented_at: string;
  }>;

  let historyCount = 0;
  for (const hr of historyRows) {
    const hScore = computeLocalSemanticScore(query, `${hr.title} ${hr.reference} ${hr.content_preview}`);
    if (hScore >= 0.52) {
      hits.push({
        id: `history-${hr.id}`,
        sourceType: 'history',
        title: hr.title,
        subtitle: `History (${hr.item_type}) · ${hr.presented_at}`,
        snippet: hr.content_preview,
        confidence: Number((hScore * 0.9).toFixed(3)),
        matchType: 'contextual',
        data: { historyId: hr.id },
      });
      historyCount += 1;
    }
  }

  hits.sort((a, b) => b.confidence - a.confidence);

  return {
    query,
    normalizedQuery: normQ,
    totalHits: hits.length,
    elapsedMs: Date.now() - startedAt,
    offline: true,
    hits: hits.slice(0, 40),
    bySource: {
      bible: bibleCount,
      hymns: hymnHits.length,
      media: mediaCount,
      pptxSlides: pptxSlidesCount,
      history: historyCount,
    },
  };
}
