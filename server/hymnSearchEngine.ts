import { getDb } from './db';
import { normalizeArabic } from './bibleService';
import type { Hymn, HymnAudioTrack, HymnSlide, SearchSuggestionItem, UniversalHymnResult } from '../src/shared/types';

// --- Cross-Script Phonetic & Transliteration Bridge (Arabic <-> English <-> Coptic) ---

const ARABIC_TO_LATIN: Record<string, string> = {
  ا: 'a',
  أ: 'a',
  إ: 'e',
  آ: 'a',
  ب: 'b',
  ت: 't',
  ث: 'th',
  ج: 'g',
  ح: 'h',
  خ: 'kh',
  د: 'd',
  ذ: 'z',
  ر: 'r',
  ز: 'z',
  س: 's',
  ش: 'sh',
  ص: 's',
  ض: 'd',
  ط: 't',
  ظ: 'z',
  ع: 'a',
  غ: 'gh',
  ف: 'f',
  ق: 'k',
  ك: 'k',
  ل: 'l',
  م: 'm',
  ن: 'n',
  ه: 'h',
  ة: 'a',
  و: 'o',
  ي: 'i',
  ى: 'a',
  ؤ: 'o',
  ئ: 'e',
  ء: '',
};

export function transliterateArabicToLatin(text: string): string {
  const norm = normalizeArabic(text);
  let out = '';
  for (const ch of norm) {
    if (ARABIC_TO_LATIN[ch] !== undefined) out += ARABIC_TO_LATIN[ch];
    else out += ch;
  }
  return out.replace(/\s+/g, ' ').trim();
}

/**
 * Normalizes Franco-Arabic / Latin phonetic spelling into consonant/vowel skeleton
 * so "amzing grce", "امزينج جريس", "eporo", "إبؤرو", "3ageeba", "عجيبة" align closely!
 */
export function phoneticSkeleton(input: string): string {
  let s = (input || '').toLowerCase();
  if (/[\u0600-\u06FF]/.test(s)) {
    s = transliterateArabicToLatin(s);
  }
  return s
    .replace(/3/g, 'a')
    .replace(/7/g, 'h')
    .replace(/5/g, 'kh')
    .replace(/2/g, 'a')
    .replace(/ph/g, 'f')
    .replace(/th/g, 't')
    .replace(/sh/g, 's')
    .replace(/ch/g, 'k')
    .replace(/gh/g, 'g')
    .replace(/ee|ea|ie|y/g, 'i')
    .replace(/oo|ou|u/g, 'o')
    .replace(/c/g, 'k')
    .replace(/j/g, 'g')
    .replace(/z/g, 's')
    .replace(/p/g, 'b')
    .replace(/v/g, 'f')
    .replace(/q/g, 'k')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/(.)\1+/g, '$1') // collapse doubled letters ("ll" -> "l", "ss" -> "s")
    .replace(/\s+/g, ' ')
    .trim();
}

const CROSS_SCRIPT_LEXICON: Array<string[]> = [
  ['amazing grace', 'عجيبة نعمة', 'نعمة عجيبة', 'امزينج جريس', 'عجيبه نعمه'],
  ['holy holy holy', 'قدوس قدوس قدوس', 'اجيوس', 'agios', 'هولي هولي'],
  ['rock of ages', 'صخر الدهور', 'روك اوف ايجز'],
  ['it is well', 'سلام يملأ نفسي', 'سلام في نفسي', 'هنيئا لنفسي'],
  ['what a friend we have in jesus', 'يا له من صديق وفي', 'يا الهي ما اعجب حبك'],
  ['mighty fortress', 'حصننا الحصين', 'الله لنا ملجا'],
  ['blessed assurance', 'طوبى لي يسوع لي', 'يقين مبارك'],
  ['to god be the glory', 'المجد لله', 'لمن كل المجد'],
  ['be thou my vision', 'كن انت رؤيتي', 'كن رؤياي'],
  ['come thou fount', 'يا ينبوع كل بركة'],
  ['psalm 23', 'مزمور ٢٣', 'مزمور 23', 'الرب راعي'],
  ['psalm 103', 'مزمور ١٠٣', 'مزمور 103', 'باركي يا نفسي الرب'],
  ['psalm 148', 'مزمور ١٤٨', 'مزمور 148', 'سبحوا الرب من السماوات'],
  ['eporo', 'ابؤرو', 'يا ملك السلام', 'king of peace', 'تي هيريني'],
  ['agios', 'اجيوس', 'قدوس الله', 'trisagion', 'اثيئوس'],
  ['ten ou osht', 'تين او اوشت', 'نسجد لك', 'we worship you'],
  ['ti shori', 'تي شوري', 'المجمرة الذهب', 'golden censer'],
  ['ni ethnos tiro', 'ني اثنوس تيرو', 'يا جميع الامم', 'all you nations'],
  ['amen alleluia', 'امين الليلويا', 'ذوكسا باتري', 'doxa patri'],
  ['lik wahdak', 'ليك وحدك', 'لك وحدك'],
  ['ya rab ana mehtag leek', 'يا رب انا محتاج ليك', 'انا محتاج لك'],
];

export function expandCrossScriptTerms(rawQuery: string): string[] {
  const norm = normalizeArabic(rawQuery);
  const lower = rawQuery.trim().toLowerCase();
  const skel = phoneticSkeleton(rawQuery);
  const out = new Set<string>();

  for (const group of CROSS_SCRIPT_LEXICON) {
    const matchesGroup = group.some((entry) => {
      const eNorm = normalizeArabic(entry);
      const eSkel = phoneticSkeleton(entry);
      return (
        norm.includes(eNorm) ||
        eNorm.includes(norm) ||
        lower.includes(entry) ||
        (skel.length >= 4 && (eSkel.includes(skel) || skel.includes(eSkel) || damerauLevenshtein(skel, eSkel) <= 2))
      );
    });
    if (matchesGroup) {
      for (const entry of group) out.add(entry);
    }
  }
  return Array.from(out);
}

// --- Typo-Tolerant Edit Distance & 3-Gram Similarity ---

export function damerauLevenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  if (Math.abs(m - n) > 6 && Math.max(m, n) > 12) return Math.abs(m - n);

  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        val = Math.min(val, dp[i - 2][j - 2] + cost);
      }
      dp[i][j] = val;
    }
  }
  return dp[m][n];
}

function wordFuzzySimilarity(qWord: string, targetWords: string[]): number {
  if (!qWord || targetWords.length === 0) return 0;
  let best = 0;
  for (const tw of targetWords) {
    if (!tw) continue;
    if (tw === qWord) return 1;
    if (tw.includes(qWord) || qWord.includes(tw)) {
      best = Math.max(best, 0.88);
      continue;
    }
    if (Math.abs(tw.length - qWord.length) <= 3 && qWord.length >= 3) {
      const dist = damerauLevenshtein(qWord, tw);
      const maxLen = Math.max(qWord.length, tw.length);
      const sim = 1 - dist / maxLen;
      if (sim >= 0.65) best = Math.max(best, sim * 0.85);
    }
  }
  return best;
}

function trigramDice(a: string, b: string): number {
  if (a.length < 3 || b.length < 3) return 0;
  const setA = new Set<string>();
  const setB = new Set<string>();
  for (let i = 0; i <= a.length - 3; i++) setA.add(a.slice(i, i + 3));
  for (let i = 0; i <= b.length - 3; i++) setB.add(b.slice(i, i + 3));
  let inter = 0;
  for (const g of setA) if (setB.has(g)) inter++;
  return (2 * inter) / Math.max(1, setA.size + setB.size);
}

export interface SmartHymnHit {
  hymn: Hymn;
  score: number; // 0..100
  confidencePct: number;
  matchReason: string;
  audioTracks: HymnAudioTrack[];
}

export function getAudioTracksForHymnIds(hymnIds: number[]): Map<number, HymnAudioTrack[]> {
  const map = new Map<number, HymnAudioTrack[]>();
  if (hymnIds.length === 0) return map;
  const db = getDb();
  const placeholders = hymnIds.map(() => '?').join(',');
  const rows = db
    .prepare(
      `SELECT id, hymn_id, title, mime_type, source_type, license, duration_ms, sample_rate, language, created_at
       FROM hymn_audio_tracks
       WHERE hymn_id IN (${placeholders})
       ORDER BY id ASC`
    )
    .all(...hymnIds) as Array<Omit<HymnAudioTrack, 'stream_url'>>;

  for (const r of rows) {
    const track: HymnAudioTrack = {
      ...r,
      stream_url: `/api/audio/${r.id}`,
    };
    const arr = map.get(r.hymn_id) || [];
    arr.push(track);
    map.set(r.hymn_id, arr);
  }
  return map;
}

export function smartSearchLocalHymns(params: {
  query: string;
  language?: string;
  category?: string;
  limit?: number;
}): SmartHymnHit[] {
  const db = getDb();
  const rawQuery = (params.query || '').trim();
  const limit = params.limit && params.limit > 0 ? params.limit : 25;

  const conditions: string[] = [];
  const sqlParams: Array<string | number> = [];

  if (params.language && params.language !== 'all') {
    if (params.language === 'ar') {
      conditions.push("(h.language = 'ar' OR h.language = 'bilingual' OR h.lyrics_ar != '')");
    } else if (params.language === 'en') {
      conditions.push("(h.language = 'en' OR h.language = 'bilingual' OR h.lyrics_en != '')");
    } else {
      conditions.push('h.language = ?');
      sqlParams.push(params.language);
    }
  }
  if (params.category && params.category !== 'all') {
    conditions.push('h.category = ?');
    sqlParams.push(params.category);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const allRows = db
    .prepare(`SELECT h.* FROM hymns h ${where} ORDER BY h.is_favorite DESC, h.id ASC`)
    .all(...sqlParams) as unknown as Hymn[];

  const slideStmt = db.prepare(
    'SELECT * FROM hymn_slides WHERE hymn_id = ? ORDER BY slide_order ASC'
  );
  const slidesByHymn = new Map<number, HymnSlide[]>();
  for (const h of allRows) {
    slidesByHymn.set(h.id, slideStmt.all(h.id) as unknown as HymnSlide[]);
  }

  if (!rawQuery) {
    const tracksMap = getAudioTracksForHymnIds(allRows.slice(0, limit).map((x) => x.id));
    return allRows.slice(0, limit).map((h) => ({
      hymn: { ...h, slides: slidesByHymn.get(h.id) || [] },
      score: 100,
      confidencePct: 100,
      matchReason: 'all',
      audioTracks: tracksMap.get(h.id) || [],
    }));
  }

  const normQ = normalizeArabic(rawQuery);
  const skelQ = phoneticSkeleton(rawQuery);
  const expandedAliases = expandCrossScriptTerms(rawQuery);
  const queryWords = normQ.split(/\s+/).filter((w) => w.length >= 2);
  const skelWords = skelQ.split(/\s+/).filter((w) => w.length >= 2);

  // Boost from FTS5 exact/prefix matches when available
  const ftsBoost = new Set<number>();
  try {
    const ftsTokens = queryWords.map((w) => `"${w.replace(/"/g, '')}"*`).join(' OR ');
    if (ftsTokens) {
      const ftsRows = db
        .prepare('SELECT hymn_id FROM hymns_fts WHERE hymns_fts MATCH ? LIMIT 40')
        .all(ftsTokens) as Array<{ hymn_id: number }>;
      ftsRows.forEach((r) => ftsBoost.add(r.hymn_id));
    }
  } catch {
    // ignore FTS syntax edge cases cleanly
  }

  const scored: Array<{ hymn: Hymn; score: number; reason: string }> = [];

  for (const h of allRows) {
    const slides = slidesByHymn.get(h.id) || [];
    const slideJoined = slides.map((s) => `${s.text_primary} ${s.text_secondary || ''}`).join(' ');

    const titleRaw = `${h.title} ${h.title_ar || ''} ${h.title_en || ''} ${h.title_cop || ''}`;
    const titleNorm = normalizeArabic(titleRaw);
    const bodyNorm = normalizeArabic(
      `${h.lyrics_ar || ''} ${h.lyrics_en || ''} ${h.lyrics_cop || ''} ${h.transliteration || ''} ${h.keywords} ${h.category} ${h.author} ${slideJoined}`
    );
    const combinedNorm = `${titleNorm} ${bodyNorm}`;
    const titleWords = titleNorm.split(/\s+/).filter(Boolean);
    const allWords = Array.from(new Set(combinedNorm.split(/\s+/).filter((w) => w.length >= 2)));
    const combinedSkel = phoneticSkeleton(`${titleRaw} ${h.transliteration || ''} ${h.keywords} ${slideJoined}`);
    const skelTargetWords = Array.from(new Set(combinedSkel.split(/\s+/).filter((w) => w.length >= 2)));

    let score = 0;
    let reason = '';

    // 1. Exact or substring title match
    if (titleNorm === normQ) {
      score = 100;
      reason = 'exact_title';
    } else if (titleNorm.includes(normQ) && normQ.length >= 2) {
      score = 92;
      reason = 'partial_title';
    } else if (bodyNorm.includes(normQ) && normQ.length >= 3) {
      score = 86;
      reason = 'lyric_phrase';
    }

    // 2. Cross-script transliteration & Franco-Arabic alias match
    if (score < 88 && expandedAliases.length > 0) {
      for (const alias of expandedAliases) {
        const aNorm = normalizeArabic(alias);
        if (titleNorm.includes(aNorm)) {
          score = Math.max(score, 87);
          reason = 'cross_script_title';
          break;
        }
        if (bodyNorm.includes(aNorm)) {
          score = Math.max(score, 78);
          reason = 'cross_script_lyrics';
        }
      }
    }

    // 3. Phonetic skeleton match (catches transliterated / Franco-Arabic / misspellings)
    if (score < 84 && skelQ.length >= 4) {
      if (phoneticSkeleton(titleRaw).includes(skelQ)) {
        score = Math.max(score, 84);
        reason = reason || 'phonetic_title';
      } else if (combinedSkel.includes(skelQ)) {
        score = Math.max(score, 76);
        reason = reason || 'phonetic_lyrics';
      } else {
        const tri = trigramDice(skelQ, phoneticSkeleton(titleRaw));
        if (tri >= 0.45) {
          score = Math.max(score, Math.round(52 + tri * 36));
          reason = reason || 'phonetic_fuzzy';
        }
      }
    }

    // 4. Multi-word partial / remembered words & typo-tolerant Damerau-Levenshtein matching
    if (score < 80 && queryWords.length > 0) {
      let wordScoreSum = 0;
      for (const qw of queryWords) {
        const titleSim = wordFuzzySimilarity(qw, titleWords);
        const bodySim = titleSim >= 0.9 ? titleSim : wordFuzzySimilarity(qw, allWords);
        wordScoreSum += Math.max(titleSim * 1.15, bodySim);
      }
      const avgWordSim = wordScoreSum / queryWords.length;
      if (avgWordSim >= 0.58) {
        const s = Math.round(Math.min(82, avgWordSim * 78));
        if (s > score) {
          score = s;
          reason = reason || 'fuzzy_words';
        }
      }
    }

    // 5. Phonetic word fuzzy fallback (e.g. "amzing grce" -> "amazing grace")
    if (score < 70 && skelWords.length > 0) {
      let skelSum = 0;
      for (const sw of skelWords) {
        skelSum += wordFuzzySimilarity(sw, skelTargetWords);
      }
      const avgSkel = skelSum / skelWords.length;
      if (avgSkel >= 0.62) {
        const s = Math.round(Math.min(76, avgSkel * 74));
        if (s > score) {
          score = s;
          reason = reason || 'typo_phonetic';
        }
      }
    }

    if (ftsBoost.has(h.id) && score > 0) {
      score = Math.min(100, score + 4);
    }

    if (score >= 42) {
      scored.push({ hymn: { ...h, slides }, score, reason: reason || 'fuzzy_match' });
    }
  }

  scored.sort((a, b) => b.score - a.score || b.hymn.is_favorite - a.hymn.is_favorite || a.hymn.id - b.hymn.id);
  const top = scored.slice(0, limit);
  const tracksMap = getAudioTracksForHymnIds(top.map((x) => x.hymn.id));

  return top.map((item) => ({
    hymn: item.hymn,
    score: item.score,
    confidencePct: Math.min(100, item.score),
    matchReason: item.reason,
    audioTracks: tracksMap.get(item.hymn.id) || [],
  }));
}

export function hymnToUniversalResult(
  h: Hymn,
  matchScore = 0.85,
  audioTracks: HymnAudioTrack[] = [],
  matchReason?: string
): UniversalHymnResult {
  const isVerseView = /verseview|tasbeehna/i.test(`${h.source} ${h.category}`);
  return {
    id: `local-${h.id}`,
    providerId: 'local_sqlite',
    providerName: isVerseView ? 'VerseVIEW / Local SQLite Archive' : 'Local SQLite Hymn Library',
    sourceOrigin: 'local',
    title: h.title,
    title_ar: h.title_ar,
    title_en: h.title_en,
    title_cop: h.title_cop,
    language: h.language,
    snippet: (h.slides?.[0]?.text_primary || '').slice(0, 180),
    sourceUrl: '',
    translationsAvailable: [
      ...(h.lyrics_ar ? ['Arabic'] : []),
      ...(h.lyrics_en ? ['English'] : []),
      ...(h.lyrics_cop ? ['Coptic'] : []),
    ],
    copyrightStatus: h.copyright_info || h.license,
    license: h.license,
    canImportLyrics: true,
    author: h.author,
    category: h.category,
    transliteration: h.transliteration,
    localHymnId: h.id,
    slides: h.slides,
    audioTracks,
    matchScore,
    confidencePct: Math.round(Math.max(0, Math.min(1, matchScore)) * 100),
    matchReason,
  };
}

export function getSimilarHymns(params: {
  seedHymnId?: number;
  category?: string;
  language?: string;
  query?: string;
  excludeIds?: number[];
  limit?: number;
}): UniversalHymnResult[] {
  const db = getDb();
  const limit = params.limit || 4;
  const exclude = new Set<number>(params.excludeIds || []);
  if (params.seedHymnId) exclude.add(params.seedHymnId);

  let targetCategory = params.category || '';
  let targetTokens: string[] = [];

  if (params.seedHymnId) {
    const seed = db
      .prepare('SELECT category, keywords, title, language FROM hymns WHERE id = ?')
      .get(params.seedHymnId) as { category: string; keywords: string; title: string; language: string } | undefined;
    if (seed) {
      targetCategory = targetCategory || seed.category;
      targetTokens = normalizeArabic(`${seed.keywords} ${seed.title} ${seed.category}`).split(/\s+/).filter((w) => w.length >= 3);
    }
  }
  if (params.query) {
    targetTokens.push(...normalizeArabic(params.query).split(/\s+/).filter((w) => w.length >= 3));
  }

  const all = db
    .prepare('SELECT * FROM hymns ORDER BY is_favorite DESC, use_count DESC, id ASC')
    .all() as unknown as Hymn[];
  const slideStmt = db.prepare('SELECT * FROM hymn_slides WHERE hymn_id = ? ORDER BY slide_order ASC');

  const scored: Array<{ h: Hymn; score: number }> = [];
  for (const h of all) {
    if (exclude.has(h.id)) continue;
    let sc = 0;
    if (targetCategory && h.category === targetCategory) sc += 5;
    if (params.language && params.language !== 'all' && h.language === params.language) sc += 2;
    const hTokens = normalizeArabic(`${h.title} ${h.keywords} ${h.category}`).split(/\s+/);
    for (const tk of targetTokens) {
      if (hTokens.some((ht) => ht === tk || ht.includes(tk))) sc += 1.5;
    }
    if (h.is_favorite) sc += 0.5;
    if (sc > 0) scored.push({ h: { ...h, slides: slideStmt.all(h.id) as unknown as HymnSlide[] }, score: sc });
  }

  // Always offer helpful fallback hymns from library if nothing scored > 0
  const chosen =
    scored.length > 0
      ? scored.sort((a, b) => b.score - a.score).slice(0, limit).map((x) => x.h)
      : all
          .filter((h) => !exclude.has(h.id))
          .slice(0, limit)
          .map((h) => ({ ...h, slides: slideStmt.all(h.id) as unknown as HymnSlide[] }));

  const tracksMap = getAudioTracksForHymnIds(chosen.map((c) => c.id));
  return chosen.map((h, i) =>
    hymnToUniversalResult(
      h,
      Math.max(0.55, 0.82 - i * 0.05),
      tracksMap.get(h.id) || [],
      'similar_hymn'
    )
  );
}

export function recordSearchHistory(params: {
  query: string;
  searchType: 'text' | 'audio' | 'voice';
  language?: string;
  resultCount: number;
  topTitle?: string;
}): void {
  const q = params.query.trim();
  if (!q) return;
  const db = getDb();
  // Deduplicate immediate identical recent search
  db.prepare('DELETE FROM hymn_search_history WHERE LOWER(query) = LOWER(?) AND search_type = ?').run(
    q,
    params.searchType
  );
  db.prepare(
    'INSERT INTO hymn_search_history (query, search_type, language, result_count, top_title) VALUES (?, ?, ?, ?, ?)'
  ).run(q, params.searchType, params.language || 'all', params.resultCount, params.topTitle || '');
}

export function getRecentSearches(limit = 10): Array<{ id: number; query: string; search_type: string; result_count: number; top_title: string; created_at: string }> {
  return getDb()
    .prepare('SELECT id, query, search_type, result_count, top_title, created_at FROM hymn_search_history ORDER BY id DESC LIMIT ?')
    .all(limit) as Array<{ id: number; query: string; search_type: string; result_count: number; top_title: string; created_at: string }>;
}

export function getSearchSuggestions(prefix = '', limit = 10): SearchSuggestionItem[] {
  const db = getDb();
  const q = prefix.trim();
  const normQ = normalizeArabic(q);
  const items: SearchSuggestionItem[] = [];
  const seen = new Set<string>();

  // 1. Matching recent searches
  const recents = getRecentSearches(12);
  for (const r of recents) {
    if (!normQ || normalizeArabic(r.query).includes(normQ)) {
      const key = normalizeArabic(r.query);
      if (!seen.has(key)) {
        seen.add(key);
        items.push({ text: r.query, type: 'recent' });
      }
    }
    if (items.length >= 4) break;
  }

  // 2. Smart matching hymn titles & first lines
  const smartHits = q
    ? smartSearchLocalHymns({ query: q, limit: 8 })
    : (db.prepare('SELECT * FROM hymns ORDER BY is_favorite DESC, use_count DESC, id ASC LIMIT 8').all() as unknown as Hymn[]).map(
        (h) => ({ hymn: h, score: 100, confidencePct: 100, matchReason: 'popular', audioTracks: [] })
      );

  for (const hit of smartHits) {
    const key = normalizeArabic(hit.hymn.title);
    if (!seen.has(key)) {
      seen.add(key);
      items.push({
        text: hit.hymn.title,
        type: 'title',
        language: hit.hymn.language,
        hymnId: hit.hymn.id,
      });
    }
    if (items.length >= limit) break;
  }

  return items.slice(0, limit);
}
