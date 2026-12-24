// © 2026 Jonathan. All Rights Reserved.
// Stage 8: AI for Content & Service Intelligence
// Strict integrity rule: NEVER fabricate Bible verses, alter translations, or drop attribution.
import { getDb } from './db';
import { getBooks, getTranslations, getVersesRange } from './bibleService';
import { expandTopicTerms, normalizeArabicRich } from '../src/shared/arabicNlu';
import type { BibleTranslationCode } from '../src/shared/types';
import type {
  DetectedHymnSection,
  HymnSectionKind,
  LiveTranscriptionCapabilities,
  ReferenceCorrectionSuggestion,
  ScriptureSlideDeckDraft,
  VerseHymnLinkMatch,
} from '../src/shared/productionOsTypes';

// --- 1. Hymn Structure Detector (Verse / Chorus / Bridge / Intro / Outro / Tag) ---

const SECTION_HEADER_RULES: Array<{ kind: HymnSectionKind; rx: RegExp; labelAr: string; labelEn: string }> = [
  { kind: 'chorus', rx: /^(?:القرار|قرار|اللازمة|لازمة|chorus|refrain)(?=$|[\s:.-])[:\s-]*/i, labelAr: 'القرار', labelEn: 'Chorus' },
  { kind: 'bridge', rx: /^(?:الجسر|جسر|كوبري|bridge)(?=$|[\s:.-])[:\s-]*/i, labelAr: 'الجسر', labelEn: 'Bridge' },
  { kind: 'intro', rx: /^(?:مقدمة|المقدمة|intro|introduction)(?=$|[\s:.-])[:\s-]*/i, labelAr: 'المقدمة', labelEn: 'Intro' },
  { kind: 'outro', rx: /^(?:خاتمة|الخاتمة|ختام|outro|ending)(?=$|[\s:.-])[:\s-]*/i, labelAr: 'الخاتمة', labelEn: 'Outro' },
  { kind: 'tag', rx: /^(?:تكرار|ختام مكرر|tag|coda)(?=$|[\s:.-])[:\s-]*/i, labelAr: 'تكرار ختامي', labelEn: 'Tag' },
  { kind: 'verse', rx: /^(?:مقطع|المقطع|كوبليه|عدد|verse|stanza|v)(?:\s*[\d٠-٩]+)?(?=$|[\s:.-])[:\s.-]*/i, labelAr: 'مقطع', labelEn: 'Verse' },
];

export function detectHymnStructure(lyrics: string): DetectedHymnSection[] {
  const rawBlocks = String(lyrics || '')
    .replace(/\r\n/g, '\n')
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);

  const normalizedFrequency = new Map<string, number>();
  for (const b of rawBlocks) {
    const key = normalizeArabicRich(b);
    normalizedFrequency.set(key, (normalizedFrequency.get(key) || 0) + 1);
  }

  let verseCounter = 0;
  return rawBlocks.map((block, index) => {
    const lines = block
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    const firstLine = lines[0] || '';
    const normKey = normalizeArabicRich(block);

    for (const rule of SECTION_HEADER_RULES) {
      if (rule.rx.test(firstLine)) {
        const strippedFirst = firstLine.replace(rule.rx, '').trim();
        const bodyLines = strippedFirst ? [strippedFirst, ...lines.slice(1)] : lines.slice(1);
        let labelAr = rule.labelAr;
        let labelEn = rule.labelEn;
        if (rule.kind === 'verse') {
          verseCounter += 1;
          labelAr = `مقطع ${verseCounter}`;
          labelEn = `Verse ${verseCounter}`;
        }
        return {
          index,
          kind: rule.kind,
          labelAr,
          labelEn,
          lines: bodyLines.length > 0 ? bodyLines : lines,
        };
      }
    }

    // Repeated identical stanza strongly indicates a Chorus
    if ((normalizedFrequency.get(normKey) || 0) > 1) {
      return {
        index,
        kind: 'chorus' as HymnSectionKind,
        labelAr: 'القرار (مكرر)',
        labelEn: 'Chorus (repeated)',
        lines,
      };
    }

    verseCounter += 1;
    return {
      index,
      kind: 'verse' as HymnSectionKind,
      labelAr: `مقطع ${verseCounter}`,
      labelEn: `Verse ${verseCounter}`,
      lines,
    };
  });
}

// --- 2. Verse-to-Hymn Thematic Linker (Grounds strictly in real SQLite hymns) ---

export function findHymnsForVerseOrTopic(input: {
  text?: string;
  bookCode?: string;
  chapter?: number;
  verse?: number;
  limit?: number;
}): VerseHymnLinkMatch[] {
  const db = getDb();
  const limit = Math.min(12, Math.max(1, Number(input.limit || 6)));
  let seedText = String(input.text || '').trim();

  // If a verse reference was provided, enrich seed text from REAL local SQLite verse (never fabricate)
  if (!seedText && input.bookCode && input.chapter) {
    const v = input.verse || 1;
    const rows = getVersesRange('SVD', input.bookCode.toUpperCase(), Number(input.chapter), v, v);
    if (rows.length > 0) {
      seedText = rows[0].text;
    }
  }

  const expanded = expandTopicTerms(seedText || input.bookCode || '');
  const terms = Array.from(
    new Set(
      [...expanded, ...normalizeArabicRich(seedText).split(/\s+/)]
        .map((t) => normalizeArabicRich(t))
        .filter((t) => t.length >= 2)
    )
  ).slice(0, 18);

  const hymns = db
    .prepare(`
      SELECT
        h.id,
        h.title,
        h.language,
        h.category,
        h.keywords,
        COALESCE(GROUP_CONCAT(s.text_primary, ' '), '') AS primary_lyrics,
        COALESCE(GROUP_CONCAT(s.text_secondary, ' '), '') AS secondary_lyrics
      FROM hymns h
      LEFT JOIN hymn_slides s ON s.hymn_id = h.id
      GROUP BY h.id
      ORDER BY h.is_favorite DESC, h.id ASC
      LIMIT 250
    `)
    .all() as Array<{
    id: number;
    title: string;
    language?: string;
    category?: string;
    keywords?: string;
    primary_lyrics?: string;
    secondary_lyrics?: string;
  }>;

  const matches: VerseHymnLinkMatch[] = [];
  for (const h of hymns) {
    const haystack = normalizeArabicRich(
      `${h.title} ${h.category || ''} ${h.keywords || ''} ${h.primary_lyrics || ''} ${h.secondary_lyrics || ''}`
    );
    const matchedThemes: string[] = [];
    let score = 0;

    for (const term of terms) {
      if (haystack.includes(term)) {
        matchedThemes.push(term);
        score += normalizeArabicRich(h.title).includes(term) ? 2.5 : 1.0;
      }
    }

    if (score > 0) {
      const rawLyrics = String(h.primary_lyrics || h.secondary_lyrics || '').replace(/\s+/g, ' ').trim();
      matches.push({
        hymnId: h.id,
        title: h.title,
        titleEn: h.language === 'en' ? h.title : '',
        category: h.category || 'general',
        score: Number(score.toFixed(2)),
        matchedThemes: matchedThemes.slice(0, 5),
        snippet: rawLyrics.slice(0, 140),
      });
    }
  }

  return matches.sort((a, b) => b.score - a.score).slice(0, limit);
}

// --- 3. Scripture-to-Slide Deck Generator (Zero Fabrication, Preserves Exact Attribution) ---

export function generateScriptureSlideDeck(params: {
  translation?: BibleTranslationCode;
  bookCode: string;
  chapter: number;
  verseStart: number;
  verseEnd?: number;
  versesPerSlide?: number;
}): ScriptureSlideDeckDraft {
  const tr: BibleTranslationCode = params.translation === 'WEB' ? 'WEB' : 'SVD';
  const bookCode = String(params.bookCode || '').trim().toUpperCase();
  const chapter = Math.max(1, Number(params.chapter || 1));
  const verseStart = Math.max(1, Number(params.verseStart || 1));
  const verseEnd = Math.max(verseStart, Number(params.verseEnd || verseStart));
  const perSlide = Math.max(1, Math.min(4, Number(params.versesPerSlide || 2)));

  const books = getBooks();
  const book = books.find((b) => b.code === bookCode);
  const trMeta = getTranslations().find((t) => t.code === tr);

  const verses = getVersesRange(tr, bookCode, chapter, verseStart, verseEnd);
  if (verses.length === 0) {
    throw new Error(
      `No Scripture text found locally for ${bookCode} ${chapter}:${verseStart}-${verseEnd} in translation ${tr}. Churchly never fabricates Bible verses.`
    );
  }

  const bookNameAr = book?.name_ar || bookCode;
  const bookNameEn = book?.name_en || bookCode;
  const attribution = trMeta
    ? `${trMeta.name_en} (${trMeta.code}) — Verified Local SQLite Corpus`
    : `${tr} — Verified Local SQLite Corpus`;

  const slides: ScriptureSlideDeckDraft['slides'] = [];
  for (let i = 0; i < verses.length; i += perSlide) {
    const chunk = verses.slice(i, i + perSlide);
    const first = chunk[0];
    const last = chunk[chunk.length - 1];
    const refRange = first.verse === last.verse ? `${chapter}:${first.verse}` : `${chapter}:${first.verse}-${last.verse}`;
    const label = tr === 'WEB' ? `${bookNameEn} ${refRange}` : `${bookNameAr} ${refRange}`;

    slides.push({
      slideNumber: slides.length + 1,
      title: label,
      subtitle: `${tr} · ${trMeta?.name_ar || tr}`,
      body: chunk.map((v) => `(${v.verse}) ${v.text}`).join('\n'),
      verseRef: `${bookCode} ${refRange}`,
    });
  }

  const fullRange = verseStart === verseEnd ? `${chapter}:${verseStart}` : `${chapter}:${verseStart}-${verseEnd}`;
  return {
    sourceReference: `${bookCode} ${fullRange}`,
    translationCode: tr,
    translationAttribution: attribution,
    bookNameAr,
    bookNameEn,
    chapter,
    verseStart,
    verseEnd,
    requiresReviewBeforeLive: true,
    slides,
  };
}

// --- 4. Scripture Reference Typo Correction (Levenshtein against Real Book Names) ---

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[m][n];
}

export function suggestScriptureReferenceCorrection(rawQuery: string): ReferenceCorrectionSuggestion | null {
  const clean = String(rawQuery || '')
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .trim();
  if (!clean) return null;

  const m = clean.match(/^(.+?)\s+(\d+)(?:\s*[:.,]\s*(\d+)(?:\s*[-–]\s*(\d+))?)?$/);
  const bookPartRaw = m ? m[1].trim() : clean;
  const bookNorm = normalizeArabicRich(bookPartRaw);
  const chapter = m ? Number(m[2]) : undefined;
  const verseStart = m && m[3] ? Number(m[3]) : undefined;
  const verseEnd = m && m[4] ? Number(m[4]) : verseStart;

  const books = getBooks();
  let best: { book: (typeof books)[number]; dist: number; sim: number } | null = null;

  for (const b of books) {
    const candidates = [b.name_ar, b.name_en, b.code].map((x) => normalizeArabicRich(x)).filter(Boolean);
    for (const c of candidates) {
      const dist = levenshtein(bookNorm, c);
      const maxLen = Math.max(bookNorm.length, c.length, 1);
      const sim = 1 - dist / maxLen;
      if (!best || sim > best.sim) {
        best = { book: b, dist, sim };
      }
    }
  }

  if (!best || best.sim < 0.45) return null;
  const suffix = chapter ? ` ${chapter}${verseStart ? `:${verseStart}${verseEnd && verseEnd !== verseStart ? `-${verseEnd}` : ''}` : ''}` : '';
  const isLatin = /^[a-zA-Z]/.test(bookPartRaw);
  const correctedBook = isLatin ? best.book.name_en : best.book.name_ar;

  return {
    originalQuery: rawQuery,
    correctedQuery: `${correctedBook}${suffix}`,
    confidence: Number(best.sim.toFixed(2)),
    bookCode: best.book.code,
    bookNameAr: best.book.name_ar,
    bookNameEn: best.book.name_en,
    chapter,
    verseStart,
    verseEnd,
    reasonAr: best.dist === 0 ? 'مطابقة مباشرة لاسم السفر.' : `تصحيح إملائي مقترح للسفر «${best.book.name_ar}».`,
    reasonEn: best.dist === 0 ? 'Exact Bible book match.' : `Suggested typo correction to "${best.book.name_en}".`,
  };
}

// --- 5. Honest Live Transcription / Translation Capabilities ---

export function getLiveTranscriptionCapabilities(): LiveTranscriptionCapabilities {
  const geminiKeyConfigured = Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY');
  return {
    browserWebSpeechAvailable: 'browser_dependent',
    serverEngine: geminiKeyConfigured ? 'gemini_transcribe' : 'none',
    geminiKeyConfigured,
    honestStatusAr: geminiKeyConfigured
      ? 'تحويل الصوت لنص عبر Gemini مهيأ في الخادم (يتطلب موافقة قبل الإرسال السحابي). كما يعمل الإملاء الفوري في المتصفحات الداعمة لـ Web Speech API.'
      : 'لا يوجد محرك تفريغ صوتي سحابي نشط في متغيرات الخادم (GEMINI_API_KEY غير مُعدّ). تتوفر الترجمة المحلية للنصوص والآيات من SQLite وWeb Speech API حسب دعم المتصفح.',
    honestStatusEn: geminiKeyConfigured
      ? 'Server-side Gemini transcription is configured via environment key. Browser Web Speech API is also supported where available.'
      : 'No server-side ASR credential (GEMINI_API_KEY) is active. Local SQLite Scripture parallel translation and browser Web Speech API remain available where supported.',
  };
}
