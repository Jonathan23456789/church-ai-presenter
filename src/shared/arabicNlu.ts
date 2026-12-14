// © 2026 Jonathan. All Rights Reserved.
import type { BibleBook } from './types';

const ARABIC_DIACRITICS_REGEX = /[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g;

/**
 * Rich Arabic & bilingual text normalization (preserves spaces, normalizes Alef/Hamza/Ta-Marbuta/Alif-Maqsura & digits).
 */
export function normalizeArabicRich(input: string): string {
  if (!input) return '';
  return input
    .normalize('NFKC')
    .replace(ARABIC_DIACRITICS_REGEX, '')
    .replace(/[ٱأإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[^\p{L}\p{N}\s:.-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/**
 * Collapses accidental doubled Arabic/Latin letters caused by speech/typing typos (e.g. "مرااث" -> "مراث").
 */
export function collapseRepeatedChars(input: string): string {
  return normalizeArabicRich(input).replace(/([^\d\s])\1+/g, '$1');
}

const ARABIC_STOPWORDS = new Set([
  'في', 'من', 'الي', 'علي', 'عن', 'و', 'او', 'ثم', 'ان', 'أن', 'ما', 'لا', 'لم', 'لن',
  'هذا', 'هذه', 'ذلك', 'تلك', 'اللي', 'الي', 'بتقول', 'بتاع', 'بتاعه', 'عشان', 'علشان',
  'عايز', 'عاوز', 'ممكن', 'لو', 'سمحت', 'يا', 'رب', 'هات', 'هاتلي', 'افتح', 'افتحلي',
  'اعرض', 'اعرضلي', 'شغل', 'ابحث', 'دور', 'ايه', 'الايه', 'ترنيمه', 'الترنيمه', 'سفر',
  'انجيل', 'رساله', 'اصحاح', 'الاصحاح', 'عدد', 'العدد', 'فصل', 'مقطع', 'المقطع', 'شريحه',
  'the', 'a', 'an', 'in', 'on', 'of', 'to', 'for', 'and', 'with', 'about', 'that', 'this',
  'show', 'open', 'find', 'search', 'display', 'play', 'verse', 'hymn', 'song', 'chapter',
]);

export function tokenizeMeaningfulWords(input: string): string[] {
  return normalizeArabicRich(input)
    .split(/\s+/)
    .map((w) => w.replace(/^ال(?=[ا-ي]{3,})/, ''))
    .filter((w) => w.length >= 2 && !ARABIC_STOPWORDS.has(w));
}

const ARABIC_ONES: Record<string, number> = {
  صفر: 0,
  واحد: 1, واحده: 1, احد: 1, اول: 1, الاول: 1, الاولى: 1, الاولي: 1,
  اتنين: 2, اثنين: 2, اتنان: 2, اثنان: 2, تاني: 2, التاني: 2, الثاني: 2, التانيه: 2, الثانيه: 2,
  تلاته: 3, ثلاثه: 3, تالت: 3, التالت: 3, الثالث: 3, التالته: 3, الثالثه: 3,
  اربعه: 4, اربع: 4, رابع: 4, الرابع: 4, الرابعه: 4,
  خمسه: 5, خمس: 5, خامس: 5, الخامس: 5, الخامسه: 5,
  سته: 6, ست: 6, سادس: 6, السادس: 6, السادسه: 6,
  سبعه: 7, سبع: 7, سابع: 7, السابع: 7, السابعه: 7,
  تمانيه: 8, ثمانيه: 8, تامن: 8, التامن: 8, الثامن: 8, الثامنه: 8,
  تسعه: 9, تسع: 9, تاسع: 9, التاسع: 9, التاسعه: 9,
  عشره: 10, عشر: 10, عاشر: 10, العاشر: 10, العاشره: 10,
};

const ARABIC_TEENS: Record<string, number> = {
  حداشر: 11, 'احد عشر': 11, 'احدي عشر': 11, 'الحادي عشر': 11,
  اتناشر: 12, 'اثنا عشر': 12, 'اثني عشر': 12, 'الثاني عشر': 12, 'التاني عشر': 12,
  تلتاشر: 13, 'ثلاثه عشر': 13, 'تلاته عشر': 13, 'الثالث عشر': 13, 'التالت عشر': 13,
  اربعتاشر: 14, 'اربعه عشر': 14, 'الرابع عشر': 14,
  خمستاشر: 15, 'خمسه عشر': 15, 'الخامس عشر': 15,
  ستاشر: 16, ستعشر: 16, 'سته عشر': 16, 'السادس عشر': 16,
  سبعتاشر: 17, 'سبعه عشر': 17, 'السابع عشر': 17,
  تمنتاشر: 18, 'ثمانيه عشر': 18, 'تمانيه عشر': 18, 'الثامن عشر': 18,
  تسعتاشر: 19, 'تسعه عشر': 19, 'التاسع عشر': 19,
};

const ARABIC_TENS: Record<string, number> = {
  عشرين: 20, عشرون: 20, العشرين: 20, العشرون: 20,
  تلاتين: 30, ثلاثين: 30, ثلاثون: 30, التلاتين: 30, الثلاثين: 30,
  اربعين: 40, اربعون: 40, الاربعين: 40,
  خمسين: 50, خمسون: 50, الخمسين: 50,
  ستين: 60, ستون: 60, الستين: 60,
  سبعين: 70, سبعون: 70, السبعين: 70,
  تمانين: 80, ثمانين: 80, ثمانون: 80, التمانين: 80, الثمانين: 80,
  تسعين: 90, تسعون: 90, التسعين: 90,
};

const ARABIC_HUNDREDS: Record<string, number> = {
  ميه: 100, مئه: 100, مايه: 100, ميت: 100,
  ميتين: 200, مئتين: 200,
};

const ENGLISH_NUMBERS: Record<string, number> = {
  one: 1, first: 1, two: 2, second: 2, three: 3, third: 3, four: 4, fourth: 4,
  five: 5, fifth: 5, six: 6, sixth: 6, seven: 7, seventh: 7, eight: 8, eighth: 8,
  nine: 9, ninth: 9, ten: 10, tenth: 10, eleven: 11, twelve: 12, thirteen: 13,
  fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
  twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80,
  ninety: 90, hundred: 100,
};

/**
 * Parses Arabic (MSA + Egyptian dialect) & English numbers in order, including compounds
 * like "تلاته وعشرين" -> [23], "ميه وتمنتاشر" -> [118], "خمسه" -> [5].
 */
export function parseNumbersInOrder(input: string): number[] {
  let working = normalizeArabicRich(input);

  // Replace teens & hundreds longest-first
  for (const dict of [ARABIC_HUNDREDS, ARABIC_TEENS, ARABIC_TENS, ARABIC_ONES]) {
    const entries = Object.entries(dict).sort((a, b) => b[0].length - a[0].length);
    for (const [phrase, num] of entries) {
      const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      // Also match optional leading "و" attached (e.g., "وعشرين" -> "و 20")
      working = working.replace(new RegExp(`(^|\\s)و${escaped}(?=\\s|$|:|-)`, 'g'), `$1 و ${num} `);
      working = working.replace(new RegExp(`(^|\\s)${escaped}(?=\\s|$|:|-)`, 'g'), `$1 ${num} `);
    }
  }

  for (const [word, num] of Object.entries(ENGLISH_NUMBERS)) {
    working = working.replace(new RegExp(`\\b${word}\\b`, 'g'), ` ${num} `);
  }

  // Merge hundreds + compound Arabic "100 و 23" or "3 و 20" or "20 و 3"
  let changed = true;
  while (changed) {
    const before = working;
    working = working.replace(/\b(\d+)\s+و\s+(\d+)\b/g, (_, a, b) => {
      const na = parseInt(a, 10);
      const nb = parseInt(b, 10);
      if (na < 10 && nb >= 20 && nb < 100 && nb % 10 === 0) return String(na + nb);
      if (nb < 10 && na >= 20 && na < 100 && na % 10 === 0) return String(na + nb);
      if (na >= 100 && na % 100 === 0 && nb < 100) return String(na + nb);
      return `${a} ${b}`;
    });
    changed = working !== before;
  }

  const matches = working.match(/\d+/g);
  return matches ? matches.map((m) => parseInt(m, 10)) : [];
}

export function damerauLevenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  if (Math.abs(m - n) > 8 && Math.max(m, n) > 16) return Math.abs(m - n);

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

export function trigramDice(a: string, b: string): number {
  const na = normalizeArabicRich(a);
  const nb = normalizeArabicRich(b);
  if (na.length < 2 || nb.length < 2) return 0;
  if (na === nb) return 1;
  const gramSize = Math.min(3, Math.min(na.length, nb.length));
  const setA = new Set<string>();
  const setB = new Set<string>();
  for (let i = 0; i <= na.length - gramSize; i++) setA.add(na.slice(i, i + gramSize));
  for (let i = 0; i <= nb.length - gramSize; i++) setB.add(nb.slice(i, i + gramSize));
  let inter = 0;
  for (const g of setA) if (setB.has(g)) inter++;
  return (2 * inter) / Math.max(1, setA.size + setB.size);
}

/**
 * Extra Egyptian dialect & common Bible book spelling variants that augment DB aliases.
 */
const EXTRA_BOOK_ALIASES: Record<string, string[]> = {
  PSA: ['مزمور', 'المزمور', 'مزامير', 'المزامير', 'مز'],
  LAM: ['مراثي ارميا', 'مراثي ارميه', 'مراث ارميا', 'مراثي', 'المراثي', 'مراث', 'lamentations'],
  JHN: ['يوحنا', 'انجيل يوحنا', 'يوحنا الانجيلي'],
  MAT: ['متي', 'متى', 'انجيل متي', 'انجيل متى'],
  MRK: ['مرقس', 'مرقص', 'انجيل مرقس'],
  LUK: ['لوقا', 'لوقه', 'انجيل لوقا'],
  GEN: ['تكوين', 'التكوين', 'سفر التكوين'],
  EXO: ['خروج', 'الخروج', 'سفر الخروج'],
  ROM: ['روميه', 'رومية', 'رساله روميه', 'رسالة رومية'],
  PRO: ['امثال', 'الامثال', 'سفر الامثال'],
  ECC: ['الجامعه', 'جامعه', 'الجامعة'],
  ISA: ['اشعيا', 'اشعياء', 'سفر اشعياء'],
  JER: ['ارميا', 'ارميه', 'سفر ارميا'],
  REV: ['رؤيا', 'الرؤيا', 'سفر الرؤيا', 'رؤيا يوحنا'],
  PHP: ['فيلبي', 'رساله فيلبي'],
  EPH: ['افسس', 'رساله افسس'],
  HEB: ['عبرانيين', 'العبرانيين', 'رساله العبرانيين'],
  JAS: ['يعقوب', 'رساله يعقوب'],
};

export interface BookMatchCandidate {
  book: BibleBook;
  confidence: number; // 0..1
  matchReason: 'exact_alias' | 'fuzzy_typo' | 'phonetic_ngram';
  matchedAlias: string;
}

const ACTION_STRIP_WORDS = new Set([
  'افتح', 'افتحوا', 'افتحلي', 'اعرض', 'اعرضلي', 'هات', 'هاتلي', 'شغل', 'اقرا', 'اقراوا',
  'نفتح', 'بصوا', 'انظروا', 'سفر', 'انجيل', 'رساله', 'اصحاح', 'الاصحاح', 'فصل', 'عدد', 'العدد',
  'ايه', 'الايه', 'في', 'من', 'الي', 'علي', 'open', 'show', 'turn', 'to', 'read', 'go', 'book', 'chapter', 'verse',
]);

function stripCommandsAndNumbersForBookSearch(raw: string): string {
  const tokens = normalizeArabicRich(raw)
    .replace(/:\d+/g, ' ')
    .split(/\s+/)
    .filter((tk) => tk && !/^\d+$/.test(tk) && !ACTION_STRIP_WORDS.has(tk) && !(tk in ARABIC_ONES) && !(tk in ARABIC_TEENS) && !(tk in ARABIC_TENS));
  return tokens.join(' ').trim();
}

/**
 * Matches Bible book names with tolerance for Egyptian spelling & typos (e.g. "مرااث ارميه 5" -> "مراثي إرميا").
 */
export function matchBibleBooksFuzzy(query: string, books: BibleBook[]): BookMatchCandidate[] {
  const normQuery = normalizeArabicRich(query);
  if (!normQuery || normQuery.length < 2) return [];

  const strippedBookPhrase = stripCommandsAndNumbersForBookSearch(query);
  const collapsedPhrase = collapseRepeatedChars(strippedBookPhrase);
  const phraseWords = strippedBookPhrase.split(/\s+/).filter((w) => w.length >= 2);
  const collapsedWords = collapsedPhrase.split(/\s+/).filter((w) => w.length >= 2);

  const candidates: BookMatchCandidate[] = [];

  for (const book of books) {
    const rawAliases = Array.from(
      new Set([
        book.name_ar,
        book.name_en,
        book.code,
        ...book.aliases_ar.split('|'),
        ...book.aliases_en.split('|'),
        ...(EXTRA_BOOK_ALIASES[book.code] || []),
      ])
    ).filter((a) => a && a.trim().length >= 2);

    let bestConfidence = 0;
    let bestReason: BookMatchCandidate['matchReason'] = 'fuzzy_typo';
    let bestAlias = book.name_ar;

    for (const alias of rawAliases) {
      const normAlias = normalizeArabicRich(alias);
      if (normAlias.length < 2) continue;
      const isShort = normAlias.length <= 2;
      const escaped = normAlias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const exactRegex = isShort
        ? new RegExp(`(^|\\s)${escaped}\\s*\\d+`, 'i')
        : new RegExp(`(^|\\s)${escaped}(?=\\s|\\d|:|$)`, 'i');

      if (exactRegex.test(normQuery)) {
        const conf = normAlias.length >= 4 ? 0.98 : 0.9;
        if (conf > bestConfidence) {
          bestConfidence = conf;
          bestReason = 'exact_alias';
          bestAlias = alias;
        }
        continue;
      }

      if (isShort || strippedBookPhrase.length < 3) continue;

      // Compare stripped query phrase against normalized & collapsed alias
      const collapsedAlias = collapseRepeatedChars(normAlias);
      const aliasWords = collapsedAlias.split(/\s+/).filter((w) => w.length >= 2);

      // Word-pair fuzzy similarity (critical for "مرااث ارميه" vs "مراثي ارميا")
      if (collapsedWords.length > 0 && aliasWords.length > 0) {
        let sum = 0;
        for (const aw of aliasWords) {
          let wBest = 0;
          for (const qw of collapsedWords) {
            if (aw === qw) {
              wBest = 1;
              break;
            }
            const dist = damerauLevenshtein(aw, qw);
            const maxLen = Math.max(aw.length, qw.length);
            const sim = Math.max(0, 1 - dist / maxLen);
            if (sim > wBest) wBest = sim;
          }
          sum += wBest;
        }
        const wordAvg = sum / aliasWords.length;
        // Penalize extra unmatched query words slightly
        const coverage = Math.min(1, aliasWords.length / Math.max(1, collapsedWords.length));
        const wordScore = wordAvg * (0.75 + 0.25 * coverage);
        if (wordScore >= 0.68 && wordScore > bestConfidence) {
          bestConfidence = Math.min(0.95, Number(wordScore.toFixed(3)));
          bestReason = 'fuzzy_typo';
          bestAlias = alias;
        }
      }

      // Whole-phrase edit distance + trigram dice
      const wholeDist = damerauLevenshtein(collapsedPhrase, collapsedAlias);
      const wholeSim = 1 - wholeDist / Math.max(collapsedPhrase.length, collapsedAlias.length);
      const dice = trigramDice(collapsedPhrase, collapsedAlias);
      const blended = Math.max(wholeSim, dice * 0.95);
      if (blended >= 0.64 && blended > bestConfidence) {
        bestConfidence = Math.min(0.94, Number(blended.toFixed(3)));
        bestReason = 'phonetic_ngram';
        bestAlias = alias;
      }
    }

    // Special disambiguation penalty: if query has multiple words (e.g. "مرااث ارميه") and alias only matched one word ("ارميا" without "مراثي"), prefer multi-word match ("مراثي إرميا")
    if (phraseWords.length >= 2 && bestConfidence > 0) {
      const bookWordCount = normalizeArabicRich(book.name_ar).split(/\s+/).length;
      if (bookWordCount === 1 && phraseWords.length >= 2) {
        bestConfidence = Math.max(0, bestConfidence - 0.12);
      }
    }

    if (bestConfidence >= 0.62) {
      candidates.push({
        book,
        confidence: bestConfidence,
        matchReason: bestReason,
        matchedAlias: bestAlias,
      });
    }
  }

  return candidates.sort((a, b) => b.confidence - a.confidence).slice(0, 5);
}

export interface ParsedNaturalQuery {
  kind:
    | 'context_next'
    | 'context_prev'
    | 'context_goto_stanza'
    | 'context_restore_previous'
    | 'context_black_screen'
    | 'context_show_screen'
    | 'context_stop_presentation'
    | 'context_undo'
    | 'followup_select_candidate'
    | 'followup_other_translation'
    | 'followup_add_last_to_plan'
    | 'followup_continue_passage'
    | 'media_playback_control'
    | 'change_background'
    | 'bible_reference'
    | 'verse_fragment'
    | 'hymn_request'
    | 'service_preparation'
    | 'open_previous_service_plan'
    | 'sermon_preparation'
    | 'presentation_deck'
    | 'media_request'
    | 'create_slide'
    | 'edit_slide'
    | 'delete_request'
    | 'calendar_request'
    | 'announcement_request'
    | 'stage_timer_control'
    | 'reports_request'
    | 'template_request'
    | 'backup_request'
    | 'unified_search';
  cleanSearchText: string;
  extractedTopic?: string;
  targetAudience?: string;
  slideCount?: number;
  candidateIndex?: number; // 1-based ordinal index for follow-ups ("افتح التاني")
  targetTranslation?: 'SVD' | 'WEB';
  stanzaTarget?: 'chorus' | number;
  mediaAction?: 'play' | 'pause' | 'stop';
  timerAction?: 'start' | 'pause' | 'reset';
  timerMinutes?: number;
  wantsLiveDisplay: boolean;
  wantsPreviewOnly: boolean;
  wantsAddToPlaylist: boolean;
  isDestructive: boolean;
  confidence: number;
}

/**
 * Classifies natural Egyptian Arabic, MSA, and English user intents cleanly and offline.
 */
export function parseNaturalAgentIntent(rawQuery: string): ParsedNaturalQuery {
  const raw = (rawQuery || '').trim();
  const norm = normalizeArabicRich(raw);

  const wantsLiveDisplay = /(اعرض|بث|شغل علي الشاشه|طلع|عرض مباشر|display|show live|present|go live|project)/i.test(norm);
  const wantsPreviewOnly = /(معاينه|جهز في المعاينه|preview|stage)/i.test(norm);
  const wantsAddToPlaylist = /(قائمه الخدمه|برنامج الاجتماع|قائمه الاجتماع|ضيف|اضف|جهز اجتماع|حضر اجتماع|playlist|service order)/i.test(norm);
  const isDestructive = /(امسح|احذف|حذف|شيل الملف|delete|remove file)/i.test(norm);

  // 1. Delete requests (always marked destructive)
  if (isDestructive && /(ملف|فيديو|صوره|صوت|ترنيمه|عرض|file|media|hymn|item)/i.test(norm)) {
    return {
      kind: 'delete_request',
      cleanSearchText: raw.replace(/^(امسح|احذف|حذف|delete|remove)\s+/i, '').trim(),
      wantsLiveDisplay: false,
      wantsPreviewOnly: false,
      wantsAddToPlaylist: false,
      isDestructive: true,
      confidence: 0.9,
    };
  }

  // 2. Context-dependent undo & restore previous presentation
  if (
    /(تراجع عن اخر خطوه|تراجع عن الخطوه|الغاء اخر خطوه|الغ اخر خطوه|الغي اخر خطوه|^تراجع$|^تراجع الان$|undo last step|undo last action|^undo$)/i.test(
      norm
    )
  ) {
    return {
      kind: 'context_undo',
      cleanSearchText: raw,
      wantsLiveDisplay: true,
      wantsPreviewOnly: false,
      wantsAddToPlaylist: false,
      isDestructive: false,
      confidence: 0.96,
    };
  }

  if (
    /(رجع اللي كنت عارضه|اللي كنت عارضه قبل كده|رجع العرض السابق|العرض اللي فات|ارجع للعرض القديم|رجع اللي فات|رجع الترنيمه اللي قبلها|رجع الايه اللي قبلها|restore previous|previous presentation|go back to last item)/i.test(
      norm
    )
  ) {
    return {
      kind: 'context_restore_previous',
      cleanSearchText: raw,
      wantsLiveDisplay: true,
      wantsPreviewOnly: false,
      wantsAddToPlaylist: false,
      isDestructive: false,
      confidence: 0.95,
    };
  }

  if (
    /(افتح|هات|شغل|اعرض|رجع)\s+(?:ال)?خطه\s+(?:اللي فاتت|السابقه|الاخيره|الخدمه السابقه)|^(?:open|load)\s+(?:the\s+)?(?:previous|last)\s+(?:service\s+)?plan$/i.test(
      norm
    )
  ) {
    return {
      kind: 'open_previous_service_plan',
      cleanSearchText: raw,
      wantsLiveDisplay: false,
      wantsPreviewOnly: true,
      wantsAddToPlaylist: false,
      isDestructive: false,
      confidence: 0.95,
    };
  }

  // 2b. Follow-up conversational commands ("افتح التاني", "ابحث في ترجمة تانية", "حطها في خطة الاجتماع", "كمّل الآيات")
  if (
    /(ترجمه تانيه|الترجمه التانيه|الترجمه الاخري|ترجمه اخري|بالانجليزي|بالعربي|الفانديك|فان دايك|other translation|another translation|in english|in arabic|\bweb translation\b|\bsvd\b)/i.test(
      norm
    ) &&
    norm.split(/\s+/).length <= 8
  ) {
    const targetTranslation: 'SVD' | 'WEB' | undefined =
      /(انجليزي|english|\bweb\b)/i.test(norm)
        ? 'WEB'
        : /(عربي|فانديك|الفانديك|فان دايك|arabic|\bsvd\b)/i.test(norm)
        ? 'SVD'
        : undefined;
    return {
      kind: 'followup_other_translation',
      cleanSearchText: raw,
      targetTranslation,
      wantsLiveDisplay,
      wantsPreviewOnly: !wantsLiveDisplay,
      wantsAddToPlaylist: false,
      isDestructive: false,
      confidence: 0.93,
    };
  }

  if (
    /(حطها|ضيفها|اضفها|حط النتيجه|اضف النتيجه|حط\s+(?:الترنيمه|الايه|النتيجه|العنصر|الملف)?\s*(?:دي|ده|ديه|هذه|هذا)|ضيف\s+(?:الترنيمه|الايه|النتيجه|العنصر|الملف)?\s*(?:دي|ده|ديه|هذه|هذا)|اضف\s+(?:الترنيمه|الايه|النتيجه|العنصر|الملف)?\s*(?:دي|ده|ديه|هذه|هذا))\s*(?:في|الي|ل)\s*(?:خطه الاجتماع|قائمه الخدمه|الخدمه|الاجتماع|البرنامج|البلان)/i.test(
      norm
    ) ||
    /^(add it to playlist|add it to service plan|queue it)$/i.test(norm)
  ) {
    return {
      kind: 'followup_add_last_to_plan',
      cleanSearchText: raw,
      wantsLiveDisplay: false,
      wantsPreviewOnly: false,
      wantsAddToPlaylist: true,
      isDestructive: false,
      confidence: 0.94,
    };
  }

  if (
    /(كمل الايات|كمل القراءه|كمل الاصحاح|اللي بعده في الاصحاح|باقي الايات|continue passage|continue reading|next verses)/i.test(
      norm
    ) &&
    norm.split(/\s+/).length <= 7
  ) {
    return {
      kind: 'followup_continue_passage',
      cleanSearchText: raw,
      wantsLiveDisplay: true,
      wantsPreviewOnly: false,
      wantsAddToPlaylist: false,
      isDestructive: false,
      confidence: 0.92,
    };
  }

  // Follow-up ordinal pick ("افتح التاني", "اعرض التالتة", "هات الأول") — not when specifying a verse/stanza/chapter
  if (
    /(افتح|اعرض|هات|اختار|شغل|open|show|pick|select)\s+(?:ال)?(اول|اولي|تاني|تانيه|ثاني|ثانيه|تالت|تالته|ثالث|ثالثه|رابع|رابعه|خامس|خامسه|نتيجه|النتيجه|first|second|third|fourth|fifth)/i.test(
      norm
    ) &&
    !/(مقطع|كوبليه|شريحه|اصحاح|مزمور|سفر|انجيل|stanza|slide|chapter)/i.test(norm)
  ) {
    const nums = parseNumbersInOrder(norm);
    const candidateIndex = nums[0] && nums[0] >= 1 && nums[0] <= 10 ? nums[0] : 1;
    return {
      kind: 'followup_select_candidate',
      cleanSearchText: raw,
      candidateIndex,
      wantsLiveDisplay: /(اعرض|شغل|show|present)/i.test(norm),
      wantsPreviewOnly: !/(اعرض|شغل|show|present)/i.test(norm),
      wantsAddToPlaylist: false,
      isDestructive: false,
      confidence: 0.93,
    };
  }

  // 3. Context-dependent slide navigation
  if (
    /(اعرض اللي بعده|اللي بعده|الشريحه التاليه|السلايد التالي|الايه التاليه|الايه اللي بعدها|التالي|بعده|\bnext slide\b|\bnext verse\b|\bnext\b)/i.test(
      norm
    ) &&
    norm.split(/\s+/).length <= 6
  ) {
    return {
      kind: 'context_next',
      cleanSearchText: raw,
      wantsLiveDisplay: true,
      wantsPreviewOnly: false,
      wantsAddToPlaylist: false,
      isDestructive: false,
      confidence: 0.96,
    };
  }

  if (
    /(اعرض اللي قبله|اللي قبله|الشريحه السابقه|السلايد السابق|الايه السابقه|ارجع لورا|السابق|\bprevious slide\b|\bprev slide\b|\bgo back\b)/i.test(
      norm
    ) &&
    norm.split(/\s+/).length <= 6
  ) {
    return {
      kind: 'context_prev',
      cleanSearchText: raw,
      wantsLiveDisplay: true,
      wantsPreviewOnly: false,
      wantsAddToPlaylist: false,
      isDestructive: false,
      confidence: 0.95,
    };
  }

  // Stanza / chorus navigation ("المقطع الثاني", "القرار")
  const stanzaMatch =
    /(القرار|قرار|\bchorus\b)/i.test(norm)
      ? 'chorus'
      : /(المقطع|العدد|الشريحه|كوبليه|\bstanza\b|\bslide\b)/i.test(norm)
      ? parseNumbersInOrder(norm)[0]
      : undefined;
  if (stanzaMatch !== undefined && !/(ترنيمه|سفر|انجيل|مزمور|اصحاح)/i.test(norm)) {
    return {
      kind: 'context_goto_stanza',
      cleanSearchText: raw,
      stanzaTarget: stanzaMatch,
      wantsLiveDisplay: true,
      wantsPreviewOnly: false,
      wantsAddToPlaylist: false,
      isDestructive: false,
      confidence: 0.92,
    };
  }

  if (/(شاشه سودا|شاشه سوداء|\bblack screen\b)/i.test(norm)) {
    return {
      kind: 'context_black_screen',
      cleanSearchText: raw,
      wantsLiveDisplay: true,
      wantsPreviewOnly: false,
      wantsAddToPlaylist: false,
      isDestructive: false,
      confidence: 0.95,
    };
  }

  if (/(اوقف العرض|اقفل العرض|اخفي الشاشه|\bstop presentation\b|\bhide screen\b)/i.test(norm)) {
    return {
      kind: 'context_stop_presentation',
      cleanSearchText: raw,
      wantsLiveDisplay: true,
      wantsPreviewOnly: false,
      wantsAddToPlaylist: false,
      isDestructive: false,
      confidence: 0.94,
    };
  }

  if (/(ابدا العرض|اظهر الشاشه|\bstart presentation\b|\bshow screen\b)/i.test(norm)) {
    return {
      kind: 'context_show_screen',
      cleanSearchText: raw,
      wantsLiveDisplay: true,
      wantsPreviewOnly: false,
      wantsAddToPlaylist: false,
      isDestructive: false,
      confidence: 0.94,
    };
  }

  // 4. Media playback control (when not searching for a new song/file)
  if (/^(شغل الفيديو|وقف الفيديو|ايقاف الفيديو|شغل الصوت|وقف الصوت|pause video|play video|pause audio|play audio)$/i.test(norm)) {
    return {
      kind: 'media_playback_control',
      cleanSearchText: raw,
      mediaAction: /وقف|ايقاف|pause|stop/i.test(norm) ? 'pause' : 'play',
      wantsLiveDisplay: false,
      wantsPreviewOnly: false,
      wantsAddToPlaylist: false,
      isDestructive: false,
      confidence: 0.92,
    };
  }

  // 5. Background / theme change
  if (/(غير الخلفيه|خلفيه العرض|ثيم العرض|ثيم البروجكتور|change background|change theme)/i.test(norm)) {
    return {
      kind: 'change_background',
      cleanSearchText: raw,
      wantsLiveDisplay: true,
      wantsPreviewOnly: false,
      wantsAddToPlaylist: false,
      isDestructive: false,
      confidence: 0.88,
    };
  }

  // 5b. Stage display timer control ("شغل التايمر 25 دقيقة", "وقف العداد", "start timer 15 min")
  if (/(تايمر|العداد|موقت|مؤقت|الوقت علي المسرح|stage timer|\btimer\b|\bcountdown\b)/i.test(norm)) {
    const nums = parseNumbersInOrder(norm);
    const timerAction: 'start' | 'pause' | 'reset' = /(تصفير|صفر|اعاده|reset)/i.test(norm)
      ? 'reset'
      : /(وقف|ايقاف|pause|stop)/i.test(norm)
      ? 'pause'
      : 'start';
    return {
      kind: 'stage_timer_control',
      cleanSearchText: raw,
      timerAction,
      timerMinutes: nums[0] && nums[0] > 0 && nums[0] <= 240 ? nums[0] : undefined,
      wantsLiveDisplay: false,
      wantsPreviewOnly: false,
      wantsAddToPlaylist: false,
      isDestructive: false,
      confidence: 0.93,
    };
  }

  // 5c. Reports & Analytics request ("افتح التقارير", "تقرير الاستخدام", "show analytics")
  if (/(تقارير|تقرير الاستخدام|احصاييات|الاكثر استخداما|reports|analytics|usage stats)/i.test(norm)) {
    return {
      kind: 'reports_request',
      cleanSearchText: raw,
      wantsLiveDisplay: false,
      wantsPreviewOnly: false,
      wantsAddToPlaylist: false,
      isDestructive: false,
      confidence: 0.92,
    };
  }

  // 5d. Backup snapshot preparation ("اعمل نسخة احتياطية", "create backup snapshot")
  if (/(نسخه احتياطيه|باك اب|باكاب|backup|snapshot)/i.test(norm)) {
    return {
      kind: 'backup_request',
      cleanSearchText: raw,
      wantsLiveDisplay: false,
      wantsPreviewOnly: false,
      wantsAddToPlaylist: false,
      isDestructive: false,
      confidence: 0.92,
    };
  }

  // 5e. Presentation template request ("طبق قالب", "استخدم قالب العظه", "apply template")
  if (/(قالب|القوالب|ثيم العظه|template|layout preset)/i.test(norm) && !/(اعلان|announcement)/i.test(norm)) {
    const cleaned = norm
      .replace(/(طبق|استخدم|غير|افتح|apply|use|open)\s+(قالب|القالب|template)\s*/gi, '')
      .trim();
    return {
      kind: 'template_request',
      cleanSearchText: cleaned || raw,
      wantsLiveDisplay: true,
      wantsPreviewOnly: false,
      wantsAddToPlaylist: false,
      isDestructive: false,
      confidence: 0.9,
    };
  }

  // 5f. Church Calendar event request ("أضف حدث في التقويم", "الفعاليات القادمه", "add calendar event")
  if (/(تقويم|التقويم|فعاليه|الفعاليات|ميعاد|مواعيد|موعد|اجنده|calendar|upcoming events|schedule event)/i.test(norm)) {
    const cleaned = raw
      .replace(/^([أا]ضف|ضيف|[أا]نشئ|سجل|احفظ|اعرض|افتح|add|create|schedule|show)\s+(حدث|فعاليه|فعالية|موعد|ميعاد|في التقويم|event|calendar)\s*(بعنوان|عن|:)?\s*/i, '')
      .trim();
    return {
      kind: 'calendar_request',
      cleanSearchText: cleaned || raw,
      wantsLiveDisplay: false,
      wantsPreviewOnly: false,
      wantsAddToPlaylist: false,
      isDestructive: false,
      confidence: 0.91,
    };
  }

  // 5g. Announcement request ("اعمل إعلان", "أضف إعلان", "اعرض الإعلان", "create announcement")
  if (/(اعلان|الاعلانات|announcement)/i.test(norm)) {
    const cleaned = raw
      .replace(/^(اعمل|[أا]نشئ|[أا]ضف|ضيف|اعرض|شغل|create|add|new|show|present)\s+([إا]علان|ال[إا]علان|ال[إا]علانات|announcement)\s*(جديد|بعنوان|عن|:)?\s*/i, '')
      .trim();
    return {
      kind: 'announcement_request',
      cleanSearchText: cleaned || raw,
      wantsLiveDisplay: wantsLiveDisplay || /(اعرض|بث|show|present)/i.test(norm),
      wantsPreviewOnly: !wantsLiveDisplay,
      wantsAddToPlaylist,
      isDestructive: false,
      confidence: 0.92,
    };
  }

  // 5h. Multi-slide Presentation Deck Generation ("اعمل عرض تقديمي عن الصليب من 5 شرائح", "أنشئ عرض شرائح عن الرجاء")
  const deckMatch =
    norm.match(
      /(?:اعمل|انشئ|صمم|جهز|حضر|اعرض)\s+(?:لي\s+)?(?:عرض تقديمي|عرض شرائح|برزنتيشن|برزينتيشن|شرائح|سلايدات|presentation deck|slide deck|presentation)\s+(?:عن|حول|بموضوع|في|about|on|for)\s+(.+)/i
    ) ||
    norm.match(/(?:create|build|generate|make)\s+(?:a\s+)?(?:\d+\s*-?\s*slide\s+)?(?:presentation|slide deck|slides)\s+(?:about|on|for)\s+(.+)/i);
  if (deckMatch) {
    const rawRest = deckMatch[1].trim();
    const nums = parseNumbersInOrder(norm);
    const slideCount = nums.find((n) => n >= 2 && n <= 12) || 5;
    const topic = rawRest
      .replace(/(?:من|بعدد|في|with|of)?\s*(?:\d+|اتنين|اثنين|تلاته|تلات|ثلاثه|ثلاث|اربعه|اربع|خمسه|خمس|سته|ست|سبعه|سبع|تمانيه|ثمانيه|تمان|تسعه|تسع|عشره|عشر)\s*(?:شرايح|شرائح|شريحه|سلايد|سلايدات|slides?)/gi, '')
      .trim() || rawRest;
    return {
      kind: 'presentation_deck',
      cleanSearchText: topic,
      extractedTopic: topic,
      slideCount,
      wantsLiveDisplay,
      wantsPreviewOnly: !wantsLiveDisplay,
      wantsAddToPlaylist,
      isDestructive: false,
      confidence: 0.94,
    };
  }

  // 5i. Sermon Preparation ("جهز عظة عن المحبة", "حضر لي عظة للشباب عن الغفران", "prepare sermon on grace")
  const sermonMatch =
    norm.match(
      /(?:جهز|حضر|اعد|اكتب|ساع?دني في|اعمل)\s+(?:لي\s+)?(?:عظه|العظه|تامل|درس كتاب|رساله وعظيه)(?:\s+(?:ل?ل?شباب|ل?ل?اطفال|ل?ل?اسره|ل?ل?خدام|ل?ل?كنيسه|عام))?\s+(?:عن|حول|بموضوع|في)\s+(.+)/i
    ) ||
    norm.match(/(?:prepare|write|outline|build)\s+(?:a\s+)?(?:sermon|homily|message|bible study)(?:\s+(?:for\s+)?(?:youth|kids|church|family))?\s+(?:about|on|for)\s+(.+)/i);
  if (sermonMatch) {
    const topic = sermonMatch[1].trim();
    const audMatch = norm.match(/(شباب|اطفال|اسره|خدام|youth|kids|family)/i);
    return {
      kind: 'sermon_preparation',
      cleanSearchText: topic,
      extractedTopic: topic,
      targetAudience: audMatch ? audMatch[1] : undefined,
      wantsLiveDisplay,
      wantsPreviewOnly: !wantsLiveDisplay,
      wantsAddToPlaylist,
      isDestructive: false,
      confidence: 0.95,
    };
  }

  // 6. Service / Meeting Preparation ("جهز اجتماع عن الرجاء" / "جهز اجتماع للشباب عن الرجاء")
  const servicePrepMatch =
    norm.match(/(?:جهز|حضر|اعد|رتب|ابني|اعمل)\s+(?:لي\s+)?(?:اجتماع|خدمه|برنامج|اجتماع صلاه|اجتماع شباب)(?:\s+(?:ل?ل?شباب|ل?ل?اطفال|ل?ل?كبار|عام|الصلاه|الاحد))?\s+(?:عن|حول|بموضوع|في)\s+(.+)/i) ||
    norm.match(/(?:prepare|build|plan|create)\s+(?:a\s+)?(?:service|meeting|worship set|program)(?:\s+(?:for\s+)?(?:youth|kids|adults|sunday))?\s+(?:about|on|for)\s+(.+)/i);
  if (servicePrepMatch) {
    const topic = servicePrepMatch[1].trim();
    const audMatch = norm.match(/(شباب|اطفال|كبار|صلاه|الاحد|youth|kids|adults|sunday)/i);
    return {
      kind: 'service_preparation',
      cleanSearchText: topic,
      extractedTopic: topic,
      targetAudience: audMatch ? audMatch[1] : undefined,
      wantsLiveDisplay: false,
      wantsPreviewOnly: false,
      wantsAddToPlaylist: true,
      isDestructive: false,
      confidence: 0.94,
    };
  }

  // 7. Verse by quote / fragment / topic ("هات الآية اللي بتقول الرب راعي فلا يعوزني شيء" or "هات الآية اللي بتتكلم عن المحبة")
  const verseFragmentMatch =
    norm.match(/(?:هات|هاتلي|ابحث عن|فين|ايه هي|اعرض|جيب|دور علي|دورلي علي)\s+(?:ال)?ايه\s+(?:اللي|التي|الي)\s+(?:بتقول|تقول|فيها|مضمونها|بتتكلم عن|تتكلم عن|عن موضوع|عن)\s+(.+)/i) ||
    norm.match(/(?:find|search|show|get)\s+(?:the\s+)?verse\s+(?:that says|saying|about|on|with|containing)\s+(.+)/i) ||
    (!/\d/.test(norm) &&
      norm.match(/(?:هات|هاتلي|ابحث عن|فين|اعرض|جيب)\s+(?:ال)?ايه\s+((?:\S+\s+){2,}\S+)/i));
  if (verseFragmentMatch) {
    const fragment = verseFragmentMatch[1].trim();
    return {
      kind: 'verse_fragment',
      cleanSearchText: fragment,
      wantsLiveDisplay: wantsLiveDisplay || /^(هات|اعرض|show)/i.test(norm),
      wantsPreviewOnly,
      wantsAddToPlaylist,
      isDestructive: false,
      confidence: 0.95,
    };
  }

  // 8. Hymn by lyric / name ("هات الترنيمة اللي بتقول يا رب أنت تعلم", "دورلي على ترنيمة عن القيامة")
  const hymnLyricMatch =
    norm.match(/(?:هات|هاتلي|ابحث عن|دور علي|دورلي علي|افتح|اعرض|شغل|جيب)\s+(?:ال)?ترنيمه\s+(?:اللي|التي|الي)\s+(?:بتقول|تقول|فيها|مطلعها|كلماتها)\s+(.+)/i) ||
    norm.match(/(?:find|search|open|show|play)\s+(?:the\s+)?hymn\s+(?:that says|saying|starting with|with lyrics|containing)\s+(.+)/i);
  if (hymnLyricMatch) {
    const lyric = hymnLyricMatch[1].trim();
    return {
      kind: 'hymn_request',
      cleanSearchText: lyric,
      wantsLiveDisplay: /(اعرض|شغل|show|present)/i.test(norm),
      wantsPreviewOnly,
      wantsAddToPlaylist,
      isDestructive: false,
      confidence: 0.95,
    };
  }

  if (/(ترنيمه|ترانيم|تسبيحه|لحن|\bhymn\b|\bsong\b)/i.test(norm)) {
    const cleaned = norm
      .replace(/^(هات|هاتلي|افتح|افتحلي|اعرض|اعرضلي|شغل|ابحث عن|ابحثلي عن|دور|دورلي|جيب|جبلي|ضيف|find|search|open|show|play)(?:\s+(?:عن|علي|في))?\s+/i, '')
      .replace(/(ترنيمه|الترنيمه|ترانيم|hymn|song)\s*/gi, '')
      .replace(/^(عن|بخصوص|حول|في)\s+/i, '')
      .replace(/(علي الشاشه|في المعاينه|لقائمه الخدمه|to playlist)/gi, '')
      .trim();
    return {
      kind: 'hymn_request',
      cleanSearchText: cleaned || raw,
      wantsLiveDisplay,
      wantsPreviewOnly,
      wantsAddToPlaylist,
      isDestructive: false,
      confidence: 0.9,
    };
  }

  // 9. Custom slide creation / editing
  if (/(اعمل شريحه|انشئ شريحه|شريحه جديده|اعلان جديد|create slide|new slide|announcement slide)/i.test(norm)) {
    const cleaned = raw.replace(/^(اعمل شريحه|انشئ شريحه|شريحه جديده|اعلان جديد|create slide|new slide)\s*(بعنوان|عن|:)?\s*/i, '').trim();
    return {
      kind: 'create_slide',
      cleanSearchText: cleaned || raw,
      wantsLiveDisplay,
      wantsPreviewOnly: !wantsLiveDisplay,
      wantsAddToPlaylist,
      isDestructive: false,
      confidence: 0.88,
    };
  }

  if (/(عدل الشريحه|تعديل نص الشريحه|غير نص الشريحه|edit slide|update slide text)/i.test(norm)) {
    return {
      kind: 'edit_slide',
      cleanSearchText: raw,
      wantsLiveDisplay: true,
      wantsPreviewOnly: false,
      wantsAddToPlaylist: false,
      isDestructive: false,
      confidence: 0.88,
    };
  }

  // 10. Media / PPTX / PDF / Video / Image / Audio request
  if (/(بوربوينت|باوربوينت|pptx|\bpdf\b|بي دي اف|ملف عرض|عرض تقديمي|صوره|صور|فيديو|مقطع|صوت|ترنيمه صوتيه|presentation|powerpoint|image|video|audio|media)/i.test(norm)) {
    const cleaned = norm
      .replace(/(هات|ابحث عن|افتح|اعرض|شغل|دور علي|ملف|بوربوينت|باوربوينت|pptx|pdf|بي دي اف|عرض تقديمي|صوره|فيديو|صوت|media|presentation|video|image|audio)/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return {
      kind: 'media_request',
      cleanSearchText: cleaned || raw,
      wantsLiveDisplay,
      wantsPreviewOnly: !wantsLiveDisplay,
      wantsAddToPlaylist,
      isDestructive: false,
      confidence: 0.89,
    };
  }

  // 11. Explicit Bible reference cues ("افتح المزمور تلاته وعشرين", "مرااث ارميه 5")
  const hasNumbers = parseNumbersInOrder(norm).length > 0;
  if (
    /(مزمور|المزمور|مزامير|اصحاح|الاصحاح|ايه|سفر|انجيل|رساله|افتح|اعرض|\bpsalm\b|\bchapter\b|\bverse\b)/i.test(norm) ||
    hasNumbers
  ) {
    return {
      kind: 'bible_reference',
      cleanSearchText: raw,
      wantsLiveDisplay: /(اعرض|افتح|show|open|display)/i.test(norm),
      wantsPreviewOnly,
      wantsAddToPlaylist,
      isDestructive: false,
      confidence: 0.85,
    };
  }

  // 12. Default unified smart search
  return {
    kind: 'unified_search',
    cleanSearchText: raw,
    wantsLiveDisplay,
    wantsPreviewOnly,
    wantsAddToPlaylist,
    isDestructive: false,
    confidence: 0.72,
  };
}

/**
 * Computes TF-IDF / token-overlap + trigram semantic score between a query and a document string.
 */
export function computeLocalSemanticScore(query: string, docText: string): number {
  const qNorm = normalizeArabicRich(query);
  const dNorm = normalizeArabicRich(docText);
  if (!qNorm || !dNorm) return 0;
  if (dNorm.includes(qNorm)) return 0.96;

  const qTokens = tokenizeMeaningfulWords(qNorm);
  const dTokens = tokenizeMeaningfulWords(dNorm);
  if (qTokens.length === 0 || dTokens.length === 0) {
    return trigramDice(qNorm, dNorm) * 0.75;
  }

  let matched = 0;
  for (const qt of qTokens) {
    let bestWord = 0;
    for (const dt of dTokens) {
      if (dt === qt) {
        bestWord = 1;
        break;
      }
      if (dt.includes(qt) || qt.includes(dt)) {
        bestWord = Math.max(bestWord, 0.86);
        continue;
      }
      if (Math.abs(dt.length - qt.length) <= 2 && qt.length >= 3) {
        const sim = 1 - damerauLevenshtein(qt, dt) / Math.max(qt.length, dt.length);
        if (sim >= 0.7) bestWord = Math.max(bestWord, sim * 0.82);
      }
    }
    matched += bestWord;
  }

  const coverage = matched / qTokens.length;
  const dice = trigramDice(qNorm.slice(0, 60), dNorm.slice(0, 120));
  return Math.min(0.95, Number((coverage * 0.8 + dice * 0.2).toFixed(3)));
}

/**
 * Expands topical concepts (e.g., "الرجاء" -> hope / رجاء / امل / تعزية / ثقة / انتظار الرب) for offline topical matching.
 */
const TOPIC_EXPANSIONS: Array<string[]> = [
  ['الرجاء', 'رجاء', 'hope', 'امل', 'انتظر الرب', 'يتكلون علي الرب', 'المراحم', 'تعزيه', 'ثقه', 'ايمان'],
  ['المحبه', 'محبه', 'حب', 'love', 'محبة الله', 'احب العالم', 'غفران', 'رحمه'],
  ['السلام', 'سلام', 'peace', 'امان', 'راحة', 'ملك السلام', 'سلامي اترك لكم'],
  ['الشكر', 'شكر', 'تسبيح', 'حمد', 'praise', 'thanksgiving', 'باركي يا نفسي', 'هللويا'],
  ['الصليب', 'صليب', 'فداء', 'نعمه', 'cross', 'redemption', 'grace', 'دم يسوع', 'صخر الدهور'],
  ['الصلاه', 'صلاه', 'صلاة', 'prayer', 'ارفع عيني', 'اسمع يا رب', 'علمني اصلي'],
  ['القيامه', 'قيامه', 'المسيح قام', 'resurrection', 'حي هو الرب', 'غلب الموت'],
  ['الميلاد', 'ميلاد', 'تجسد', 'christmas', 'ولد لكم', 'عمانوئيل'],
  ['الايمان', 'ايمان', 'faith', 'ثقه', 'تؤمن', 'تصديق', 'الرب راعي'],
  ['التوبه', 'توبه', 'غفران', 'توبوا', 'خطيه', 'repentance', 'forgiveness', 'يرحم'],
  ['النعمة', 'نعمه', 'النعمة', 'grace', 'عجيبه نعمه ربي', 'هبه الله'],
  ['الروح القدس', 'الروح', 'تعزيه', 'المعزي', 'holy spirit', 'روح الله'],
  ['الشباب', 'شباب', 'القوه', 'الامانه', 'لا يستهن احد بحداثتك', 'youth'],
];

export function expandTopicTerms(topic: string): string[] {
  const norm = normalizeArabicRich(topic);
  const terms = new Set<string>(tokenizeMeaningfulWords(norm));
  if (norm) terms.add(norm);

  for (const group of TOPIC_EXPANSIONS) {
    if (group.some((g) => norm.includes(normalizeArabicRich(g)) || normalizeArabicRich(g).includes(norm))) {
      for (const item of group) {
        terms.add(normalizeArabicRich(item));
      }
    }
  }
  return Array.from(terms).filter((t) => t.length >= 2);
}
