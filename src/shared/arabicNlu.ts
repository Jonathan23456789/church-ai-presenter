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
 * Multi-layer Egyptian Arabic dialect normalizer:
 * separates attached clitics ("افتحلي" -> "افتح لي"), attached numbers ("تكوين5" -> "تكوين 5"),
 * and glued book/scripture tokens ("سفرالخروج" -> "سفر الخروج").
 */
export function normalizeEgyptianDialect(input: string): string {
  let s = normalizeArabicRich(input);
  if (!s) return '';
  // Separate verb + "لي"/"لنا" Egyptian clitic (never split standalone 'ه' or 'ها' to preserve words like 'ترجمه', 'حطها', 'اعرضها')
  s = s.replace(
    /(^|\s)(افتح|هات|اعرض|اظهر|وري|شغل|دور|ابحث|سجل|ضيف|زود|اقرا|نقل|انقل|رجع|حط|ترجم)(لي|لنا)(?=\s|$|\d)/g,
    '$1$2 $3'
  );
  // Separate glued digits & letters ("تكوين5" -> "تكوين 5", "3يوحنا" -> "3 يوحنا")
  s = s.replace(/([\u0600-\u06FFa-zA-Z])(\d+)/g, '$1 $2');
  s = s.replace(/(\d+)([\u0600-\u06FFa-zA-Z])/g, '$1 $2');
  // Separate glued Scripture markers
  s = s.replace(/(^|\s)(سفر|انجيل|رساله|اصحاح|مزمور|ايه|شريحه)(?=[\u0600-\u06FF]{3,})/g, '$1$2 ');
  // Normalize spoken Egyptian conjunction/question prefixes
  s = s.replace(/(^|\s)عشان(?=\s|$)/g, '$1عن').replace(/(^|\s)بتاع(?=\s|$)/g, '$1عن');
  return s.replace(/\s+/g, ' ').trim();
}

export function normalizePhoneticArabic(input: string): string {
  return normalizeArabicRich(input)
    .replace(/ث/g, 'س')
    .replace(/[ذظ]/g, 'ز')
    .replace(/ض/g, 'د');
}

export const CANONICAL_BIBLE_BOOKS_ORDER: string[] = [
  'GEN', 'EXO', 'LEV', 'NUM', 'DEU', 'JOS', 'JDG', 'RUT', '1SA', '2SA', '1KI', '2KI',
  '1CH', '2CH', 'EZR', 'NEH', 'EST', 'JOB', 'PSA', 'PRO', 'ECC', 'SNG', 'ISA', 'JER',
  'LAM', 'EZK', 'DAN', 'HOS', 'JOL', 'AMO', 'OBA', 'JON', 'MIC', 'NAH', 'HAB', 'ZEP',
  'HAG', 'ZEC', 'MAL',
  'MAT', 'MRK', 'LUK', 'JHN', 'ACT', 'ROM', '1CO', '2CO', 'GAL', 'EPH', 'PHP', 'COL',
  '1TH', '2TH', '1TI', '2TI', 'TIT', 'PHM', 'HEB', 'JAS', '1PE', '2PE', '1JN', '2JN',
  '3JN', 'JUD', 'REV',
];

export function resolveRelativeBookCode(bookCode: string, direction: 'next' | 'prev'): string | null {
  const idx = CANONICAL_BIBLE_BOOKS_ORDER.indexOf(String(bookCode || '').toUpperCase());
  if (idx === -1) return null;
  const targetIdx = direction === 'next' ? idx + 1 : idx - 1;
  if (targetIdx < 0 || targetIdx >= CANONICAL_BIBLE_BOOKS_ORDER.length) return null;
  return CANONICAL_BIBLE_BOOKS_ORDER[targetIdx];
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
  تلاته: 3, ثلاثه: 3, تلات: 3, ثلاث: 3, تالت: 3, التالت: 3, الثالث: 3, التالته: 3, الثالثه: 3,
  اربعه: 4, اربع: 4, رابع: 4, الرابع: 4, الرابعه: 4,
  خمسه: 5, خمس: 5, خامس: 5, الخامس: 5, الخامسه: 5,
  سته: 6, ست: 6, سادس: 6, السادس: 6, السادسه: 6,
  سبعه: 7, سبع: 7, سابع: 7, السابع: 7, السابعه: 7,
  تمانيه: 8, ثمانيه: 8, تمن: 8, تامن: 8, التامن: 8, الثامن: 8, الثامنه: 8,
  تسعه: 9, تسع: 9, تاسع: 9, التاسع: 9, التاسعه: 9,
  عشره: 10, عشر: 10, عاشر: 10, العاشر: 10, العاشره: 10,
};

const ARABIC_TEENS: Record<string, number> = {
  حداشر: 11, حدعشر: 11, 'احد عشر': 11, 'احدي عشر': 11, 'الحادي عشر': 11,
  اتناشر: 12, اتنعشر: 12, 'اثنا عشر': 12, 'اثني عشر': 12, 'الثاني عشر': 12, 'التاني عشر': 12,
  تلتاشر: 13, تلاتاشر: 13, ثلاتاشر: 13, 'ثلاثه عشر': 13, 'تلاته عشر': 13, 'الثالث عشر': 13, 'التالت عشر': 13,
  اربعتاشر: 14, اربعتعشر: 14, 'اربعه عشر': 14, 'الرابع عشر': 14,
  خمستاشر: 15, خمساشر: 15, 'خمسه عشر': 15, 'الخامس عشر': 15,
  ستاشر: 16, ستعشر: 16, سطاشر: 16, 'سته عشر': 16, 'السادس عشر': 16,
  سبعتاشر: 17, سبعتعشر: 17, 'سبعه عشر': 17, 'السابع عشر': 17,
  تمنتاشر: 18, تمنتشر: 18, 'ثمانيه عشر': 18, 'تمانيه عشر': 18, 'الثامن عشر': 18,
  تسعتاشر: 19, تسعتعشر: 19, 'تسعه عشر': 19, 'التاسع عشر': 19,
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
  PSA: ['مزمور', 'المزمور', 'مزامير', 'المزامير', 'سفر المزامير', 'مز'],
  LAM: ['مراثي ارميا', 'مراثي ارميه', 'مراث ارميا', 'مراسي ارميا', 'مراثي', 'المراثي', 'مراث', 'lamentations'],
  JHN: ['يوحنا', 'انجيل يوحنا', 'يوحنا الانجيلي'],
  MAT: ['متي', 'متى', 'انجيل متي', 'انجيل متى'],
  MRK: ['مرقس', 'مرقص', 'انجيل مرقس'],
  LUK: ['لوقا', 'لوقه', 'انجيل لوقا'],
  GEN: ['تكوين', 'التكوين', 'سفر التكوين'],
  EXO: ['خروج', 'الخروج', 'سفر الخروج'],
  LEV: ['لاويين', 'اللاويين', 'لاوين', 'سفر اللاويين'],
  NUM: ['العدد', 'سفر العدد'],
  DEU: ['تثنيه', 'التثنيه', 'تسنيه', 'سفر التثنيه'],
  ROM: ['روميه', 'رومية', 'رساله روميه', 'رسالة رومية'],
  PRO: ['امثال', 'الامثال', 'سفر الامثال'],
  ECC: ['الجامعه', 'جامعه', 'الجامعة'],
  ISA: ['اشعيا', 'اشعياء', 'سفر اشعياء'],
  JER: ['ارميا', 'ارميه', 'سفر ارميا'],
  REV: ['رؤيا', 'الرؤيا', 'سفر الرؤيا', 'رؤيا يوحنا'],
  GAL: ['غلاطيه', 'غلاطية', 'رساله غلاطيه'],
  PHP: ['فيلبي', 'رساله فيلبي'],
  EPH: ['افسس', 'رساله افسس'],
  COL: ['كولوسي', 'كولسي', 'رساله كولوسي'],
  HEB: ['عبرانيين', 'العبرانيين', 'عبرنين', 'رساله العبرانيين'],
  JAS: ['يعقوب', 'رساله يعقوب'],
  JUD: ['يهوذا', 'يهوزا', 'رساله يهوذا'],
  '1CO': ['كورنثوس الاولى', 'كورنثوس الاولي', 'كورنثس الاولى', 'كورنثوس 1', '1 كورنثوس', 'رساله كورنثوس الاولى'],
  '2CO': ['كورنثوس الثانيه', 'كورنثوس التانيه', 'كورنثس التانيه', 'كورنثوس 2', '2 كورنثوس'],
  '1JN': ['يوحنا الاولى', 'يوحنا الاولي', '1 يوحنا'],
  '2JN': ['يوحنا الثانيه', 'يوحنا التانيه', '2 يوحنا'],
  '3JN': ['يوحنا الثالثه', 'يوحنا التالته', '3 يوحنا'],
  '1SA': ['صموئيل الاول', 'صمويل الاول', 'صمؤيل الاول', '1 صموئيل'],
  '2SA': ['صموئيل الثاني', 'صموئيل التاني', 'صمويل التاني', 'صمويل الثاني', '2 صموئيل'],
  '1KI': ['ملوك الاول', 'الملوك الاول', '1 ملوك'],
  '2KI': ['ملوك الثاني', 'ملوك التاني', 'الملوك التاني', '2 ملوك'],
  '1TH': ['تسالونيكي الاولى', 'تسالونيكي الاولي', 'تسالونيكى الاولى', '1 تسالونيكي'],
  '2TH': ['تسالونيكي الثانيه', 'تسالونيكي التانيه', '2 تسالونيكي'],
  '1TI': ['تيموثاوس الاولى', 'تيموثاوس الاولي', 'تيمثاوس الاولى', '1 تيموثاوس'],
  '2TI': ['تيموثاوس الثانيه', 'تيموثاوس التانيه', 'تيمثاوس التانيه', '2 تيموثاوس'],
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
  'ايه', 'الايه', 'في', 'من', 'الي', 'علي', 'لي', 'لنا', 'روح', 'انتقل',
  'open', 'show', 'turn', 'to', 'read', 'go', 'book', 'chapter', 'verse',
]);

function stripCommandsAndNumbersForBookSearch(raw: string): string {
  const tokens = normalizeEgyptianDialect(raw)
    .replace(/:\d+/g, ' ')
    .split(/\s+/)
    .filter((tk) => tk && !/^\d+$/.test(tk) && !ACTION_STRIP_WORDS.has(tk) && !(tk in ARABIC_ONES) && !(tk in ARABIC_TEENS) && !(tk in ARABIC_TENS));
  return tokens.join(' ').trim();
}

/**
 * Matches Bible book names with tolerance for Egyptian spelling & typos (e.g. "مرااث ارميه 5" -> "مراثي إرميا").
 */
export function matchBibleBooksFuzzy(query: string, books: BibleBook[]): BookMatchCandidate[] {
  const normQuery = normalizeEgyptianDialect(query);
  const phoneticQuery = normalizePhoneticArabic(normQuery);
  if (!normQuery || normQuery.length < 2) return [];

  const strippedBookPhrase = stripCommandsAndNumbersForBookSearch(query);
  const collapsedPhrase = collapseRepeatedChars(strippedBookPhrase);
  const phraseWords = strippedBookPhrase.split(/\s+/).filter((w) => w.length >= 2 || /^\d+$/.test(w));
  const collapsedWords = collapsedPhrase.split(/\s+/).filter((w) => w.length >= 2 || /^\d+$/.test(w));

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
        const conf =
          normAlias.length >= 4
            ? Math.min(0.995, 0.955 + Math.min(35, normAlias.length) * 0.001)
            : 0.94;
        if (conf > bestConfidence) {
          bestConfidence = conf;
          bestReason = 'exact_alias';
          bestAlias = alias;
        }
        continue;
      }

      // Phonetic equivalence exact check (e.g. ث->س, ذ->ز)
      const phonAlias = normalizePhoneticArabic(normAlias);
      if (!isShort && phonAlias.length >= 4) {
        const phonEsc = phonAlias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        if (new RegExp(`(^|\\s)${phonEsc}(?=\\s|\\d|:|$)`, 'i').test(phoneticQuery)) {
          if (0.935 > bestConfidence) {
            bestConfidence = 0.935;
            bestReason = 'phonetic_ngram';
            bestAlias = alias;
          }
          continue;
        }
      }

      if (isShort || strippedBookPhrase.length < 3) continue;

      // Compare stripped query phrase against normalized & collapsed alias
      const collapsedAlias = collapseRepeatedChars(normAlias);
      const aliasWords = collapsedAlias.split(/\s+/).filter((w) => w.length >= 2 || /^\d+$/.test(w));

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
        // Penalize extra or missing words (e.g., "1 john" vs "john")
        const coverage = Math.min(aliasWords.length, collapsedWords.length) / Math.max(aliasWords.length, collapsedWords.length);
        const wordScore = wordAvg * (0.7 + 0.3 * coverage);
        if (wordScore >= 0.68 && wordScore > bestConfidence) {
          bestConfidence = Math.min(0.92, Number(wordScore.toFixed(3)));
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
        bestConfidence = Math.min(0.91, Number(blended.toFixed(3)));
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
    | 'followup_display_active_verse'
    | 'followup_bible_verse'
    | 'followup_bible_chapter'
    | 'small_talk'
    | 'churchly_help'
    | 'general_question'
    | 'hymn_online_search'
    | 'hymn_preview_lyrics'
    | 'hymn_split_slides'
    | 'hymn_import_online'
    | 'relative_bible_book'
    | 'service_gap_check'
    | 'memory_recall'
    | 'execute_suggestion_index'
    | 'insert_slide_after'
    | 'delete_current_slide'
    | 'reorder_slide'
    | 'studio_scene_control'
    | 'member_attendance_control'
    | 'media_playback_control'
    | 'video_url_request'
    | 'video_playback_status'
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
    | 'translation_request'
    | 'app_navigation'
    | 'unified_search';
  cleanSearchText: string;
  extractedTopic?: string;
  extractedUrl?: string;
  targetAudience?: string;
  slideCount?: number;
  verseNumber?: number;
  candidateIndex?: number; // 1-based ordinal index for follow-ups ("افتح التاني")
  relativeDirection?: 'next' | 'prev';
  relativeBookHint?: string;
  targetSlidePosition?: number;
  studioAction?: 'switch_scene' | 'update_lower_third' | 'hide_lower_third' | 'mute_audio' | 'unmute_audio';
  memberOperation?: 'search' | 'add' | 'attendance_report' | 'record_attendance';
  targetTranslation?: 'SVD' | 'WEB';
  translationTarget?: 'ar' | 'en';
  textToTranslate?: string;
  navSection?: 'live' | 'liveStudio' | 'bibleHymns' | 'presentations' | 'mediaLibrary' | 'settings';
  navSubTab?: string;
  stanzaTarget?: 'chorus' | number;
  mediaAction?: 'play' | 'pause' | 'stop' | 'replay' | 'seek' | 'volume' | 'mute' | 'unmute' | 'speed' | 'loop';
  mediaTarget?: 'video' | 'audio' | 'hymn';
  loopEnabled?: boolean;
  targetDisplay?: 'primary' | 'secondary';
  seekToSec?: number;
  seekDeltaSec?: number;
  seekPercent?: number;
  volumeLevel?: number;
  volumeDelta?: number;
  playbackRate?: number;
  speedDelta?: 'faster' | 'slower' | 'normal';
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
  const norm = normalizeEgyptianDialect(raw).replace(/[\s.!?؟،؛]+$/g, '').trim();

  const wantsLiveDisplay = /(اعرض|بث|شغل علي الشاشه|طلع|عرض مباشر|خليها تظهر|خليه يظهر|display|show live|present|go live|project)/i.test(norm);
  const wantsPreviewOnly = /(معاينه|جهز في المعاينه|preview|stage)/i.test(norm);
  const wantsAddToPlaylist = /(قائمه الخدمه|برنامج الاجتماع|قائمه الاجتماع|ضيف|اضف|جهز اجتماع|حضر اجتماع|playlist|service order)/i.test(norm);
  const isDestructive = /(امسح|احذف|حذف|شيل الملف|delete|remove file)/i.test(norm);

  // 0. Slide deletion (destructive slide removal requires confirmation)
  if (/(امسح|احذف|شيل)\s+(?:ال)?(شريحه|سلايد)\s*(?:الحاليه|دي|ده|ديه|هذه)?|^(?:delete|remove)\s+(?:the\s+)?(?:current\s+)?slide$/i.test(norm)) {
    return {
      kind: 'delete_current_slide',
      cleanSearchText: raw,
      wantsLiveDisplay: true,
      wantsPreviewOnly: false,
      wantsAddToPlaylist: false,
      isDestructive: true,
      confidence: 0.94,
    };
  }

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
    /(رجع اللي كنت عارضه|اللي كنت عارضه قبل كده|رجع العرض السابق|العرض اللي فات|ارجع للعرض السابق|ارجع للعرض القديم|رجع اللي فات|رجع الترنيمه اللي قبلها|رجع الايه اللي قبلها|restore previous|previous presentation|go back to last item)/i.test(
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

  // 2a. Explicit Local Translation Request ("ترجم للإنجليزي: ...", "translate to Arabic: ...", "يعني إيه بالإنجليزي ...")
  const explicitTranslateAr =
    raw.match(
      /^(?:ممكن\s+|لو\s+سمحت\s+)?(?:ترجم|ترجملي|ترجمي|اعمل\s+ترجم[ةه])\s*(?:النص\s*)?(?:ده\s+|دي\s+)?(?:لـ|لل|ل|إلى|الى)?\s*(?:ال)?(إنجليزي|انجليزي|إنجليزية|انجليزية|english|عربي|عربية|عربيه|arabic)?\s*[:：-]?\s*(.+)$/i
    ) ||
    raw.match(
      /^(?:ممكن\s+|لو\s+سمحت\s+)?(?:حوّل|حول)\s*(?:النص\s*)?(?:ده\s+|دي\s+)?(?:لـ|لل|ل|إلى|الى)\s*(?:ال)?(إنجليزي|انجليزي|إنجليزية|انجليزية|english|عربي|عربية|عربيه|arabic)\s*[:：-]?\s*(.+)$/i
    ) ||
    raw.match(
      /^(?:يعني\s+(?:إيه|ايه)|معناه(?:ا)?\s+(?:إيه|ايه))\s+(?:ب?ال)?(إنجليزي|انجليزي|إنجليزية|انجليزية|english|عربي|عربية|عربيه|arabic)\s*[:：-]?\s*(.+)$/i
    );
  const explicitTranslateEn = raw.match(
    /^(?:please\s+)?translate\s+(?:this\s+)?(?:(?:to|into)\s+(arabic|english)\s*)?[:：-]?\s*(.+)$/i
  );

  if (explicitTranslateAr || explicitTranslateEn) {
    const langHintNorm = normalizeArabicRich(
      (explicitTranslateAr?.[1] || explicitTranslateEn?.[1] || '').trim()
    );
    const extractedBody = (explicitTranslateAr?.[2] || explicitTranslateEn?.[2] || '').trim();
    if (
      extractedBody &&
      !/(ترجمه تانيه|الترجمه التانيه|ترجمه اخري)/i.test(norm)
    ) {
      const arChars = (extractedBody.match(/[\u0600-\u06FF]/g) || []).length;
      const enChars = (extractedBody.match(/[A-Za-z]/g) || []).length;
      const translationTarget: 'ar' | 'en' = /انجليز|english/i.test(langHintNorm)
        ? 'en'
        : /عرب|arabic/i.test(langHintNorm)
        ? 'ar'
        : arChars >= enChars
        ? 'en'
        : 'ar';
      return {
        kind: 'translation_request',
        cleanSearchText: extractedBody,
        textToTranslate: extractedBody,
        translationTarget,
        wantsLiveDisplay: false,
        wantsPreviewOnly: false,
        wantsAddToPlaylist: false,
        isDestructive: false,
        confidence: 0.96,
      };
    }
  }

  // 2a2. App Screen / Section Navigation ("افتح مكتبة الترانيم", "روح على الإعدادات", "افتح تعدد الشاشات")
  const navMatch = norm.match(
    /^(?:افتح|افتح لي|روح\s+علي|روح|انتقل\s+الي|اذهب\s+الي|ارجع\s+الي|اعرض\s+صفحه|open|go\s+to|switch\s+to|show)\s+(?:صفحه\s+|شاشه\s+|قسم\s+)?(الكتاب المقدس|مكتبه الترانيم|صفحه الترانيم|قسم الترانيم|الترا?نيم|مكتبه الوسايط|الوسايط|الاعدادات|اعدادات التطبيق|مخطط الخدمه|وضع الخدمه السريع|تعدد الشاشات|الشاشات والبروجكتور|استوديو البث|البث المباشر|لوحه البث|لوحه التحكم|العروض التقديميه|الخلفيات والثيمات|الثيمات|bible library|hymns library|hymn library|media library|settings|service planner|quick service|displays|live studio|presentations|themes)\s*$/i
  );
  if (navMatch) {
    const target = navMatch[1].toLowerCase();
    let navSection: ParsedNaturalQuery['navSection'] = 'live';
    let navSubTab: string | undefined;
    if (/(ترانيم|hymn)/i.test(target)) {
      navSection = 'bibleHymns';
      navSubTab = 'hymns';
    } else if (/(الكتاب المقدس|bible)/i.test(target)) {
      navSection = 'bibleHymns';
      navSubTab = 'bible';
    } else if (/(الوسايط|الوسائط|media)/i.test(target)) {
      navSection = 'mediaLibrary';
    } else if (/(الاعدادات|settings)/i.test(target)) {
      navSection = 'settings';
    } else if (/(العروض التقديميه|الخلفيات والثيمات|الثيمات|presentations|themes)/i.test(target)) {
      navSection = 'presentations';
    } else if (/(استوديو البث|البث المباشر|live studio)/i.test(target)) {
      navSection = 'liveStudio';
    } else if (/(مخطط الخدمه|service planner)/i.test(target)) {
      navSection = 'live';
      navSubTab = 'servicePlanner';
    } else if (/(وضع الخدمه السريع|quick service)/i.test(target)) {
      navSection = 'live';
      navSubTab = 'quickService';
    } else if (/(تعدد الشاشات|الشاشات والبروجكتور|displays)/i.test(target)) {
      navSection = 'live';
      navSubTab = 'displays';
    } else {
      navSection = 'live';
      navSubTab = 'console';
    }
    return {
      kind: 'app_navigation',
      cleanSearchText: raw,
      navSection,
      navSubTab,
      wantsLiveDisplay: false,
      wantsPreviewOnly: false,
      wantsAddToPlaylist: false,
      isDestructive: false,
      confidence: 0.96,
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

  // Contextual Bible Chapter Follow-up ("والإصحاح اللي بعده؟", "هات الإصحاح اللي بعده", "الإصحاح السابق", "next chapter")
  if (
    /(?:^|\s)(?:و)?(?:ال)?اصحاح\s+(?:اللي\s+)?(?:بعده|بعديه|التالي|بعد كده|قبله|قبليه|السابق)|^(?:next|previous|prev)\s+chapter$/i.test(
      norm
    )
  ) {
    const isPrev = /(قبله|قبليه|السابق|previous|prev)/i.test(norm);
    return {
      kind: 'followup_bible_chapter',
      cleanSearchText: raw,
      relativeDirection: isPrev ? 'prev' : 'next',
      wantsLiveDisplay: /(اعرض|افتح|هات|show|open|display)/i.test(norm) || !isPrev,
      wantsPreviewOnly: false,
      wantsAddToPlaylist: false,
      isDestructive: false,
      confidence: 0.95,
    };
  }

  // Contextual Bible Verse Number Follow-up ("هات الآية 16", "والآية 16؟", "verse 16")
  if (
    /^(?:و)?(?:هات|افتح|اعرض|اقرا|جيب|شوف|open|show|get|read)?\s*(?:لي\s+)?(?:ال)?(?:ايه|عدد|verse)\s*(?:رقم|#)?\s*(\d+|واحد|اتنين|تلاته|اربعه|خمسه|سته|سبعه|تمانيه|تسعه|عشره|ستاشر)\s*[؟?]*$/i.test(
      norm
    )
  ) {
    const nums = parseNumbersInOrder(norm);
    if (nums.length >= 1 && nums[0] > 0) {
      return {
        kind: 'followup_bible_verse',
        cleanSearchText: raw,
        verseNumber: nums[0],
        wantsLiveDisplay: /(اعرض|افتح|هات|show|open|display)/i.test(norm),
        wantsPreviewOnly: false,
        wantsAddToPlaylist: false,
        isDestructive: false,
        confidence: 0.95,
      };
    }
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

  // 2a3. Execute numbered suggestion or make current suggestion appear on screen ("نفّذ الاقتراح الأول", "خليها تظهر على الشاشة")
  if (
    /(نفذ|طبق|شغل|اختر|اختار)\s+(?:ال)?اقتراح\s*(?:ال)?(اول|اولي|تاني|تانيه|ثاني|ثانيه|تالت|تالته|ثالث|ثالثه|رابع|رابعه|\d+)?/i.test(norm) ||
    /^(?:execute|run|apply)\s+(?:the\s+)?(?:first|second|third|suggestion|#?\d+)/i.test(norm)
  ) {
    const nums = parseNumbersInOrder(norm);
    return {
      kind: 'execute_suggestion_index',
      cleanSearchText: raw,
      candidateIndex: nums[0] && nums[0] >= 1 && nums[0] <= 10 ? nums[0] : 1,
      wantsLiveDisplay: true,
      wantsPreviewOnly: false,
      wantsAddToPlaylist: false,
      isDestructive: false,
      confidence: 0.95,
    };
  }

  // 2a4. Recall conversation memory ("ارجع للموضوع اللي كنا بنتكلم فيه", "كنا بنتكلم في إيه")
  if (
    /(ارجع للموضوع اللي كنا بنتكلم فيه|كنا بنتكلم في ايه|ايه الموضوع اللي كنا فيه|اتكلمنا في ايه|ارجع لاخر موضوع|فكرني كنا بنعمل ايه|recall.*topic|what were we discussing|previous conversation topic)/i.test(
      norm
    )
  ) {
    return {
      kind: 'memory_recall',
      cleanSearchText: raw,
      wantsLiveDisplay: false,
      wantsPreviewOnly: false,
      wantsAddToPlaylist: false,
      isDestructive: false,
      confidence: 0.94,
    };
  }

  // 2a5. Service gap check ("إيه اللي ناقص في الاجتماع؟", "ايه اللي باقي في الخطة")
  if (
    /(ايه اللي ناقص في الاجتماع|ايه اللي ناقص في الخدمه|ناقص ايه في الاجتماع|ناقص ايه في الخطه|فحص الاجتماع|مراجعه الاجتماع|what is missing in.*service|check service gaps|missing from service)/i.test(
      norm
    )
  ) {
    return {
      kind: 'service_gap_check',
      cleanSearchText: raw,
      wantsLiveDisplay: false,
      wantsPreviewOnly: false,
      wantsAddToPlaylist: false,
      isDestructive: false,
      confidence: 0.94,
    };
  }

  // 2a6. Relative Bible book navigation ("روح للسفر اللي بعد الخروج", "افتح السفر اللي قبل يوحنا")
  const relBookMatch =
    norm.match(
      /(?:روح|افتح|اعرض|هات|انتقل|go to|open)\s+(?:ل|لي|الي|علي)?\s*(?:ال|ل)?سفر\s+(?:اللي\s+|التي\s+|الذي\s+)?(بعد|قبل)\s+(.+)/i
    ) ||
    norm.match(/(?:(?:السفر|للسفر)\s+(?:اللي\s+)?(بعد|قبل)|(?:next|previous)\s+book\s+(?:after|before))\s+(.+)/i) ||
    norm.match(/^(?:السفر التالي|السفر السابق|next book|previous book)$/i);
  if (relBookMatch) {
    const dirToken = (relBookMatch[1] || norm).toLowerCase();
    const isPrev = /(قبل|سابق|previous|before)/i.test(dirToken);
    const hint = (relBookMatch[2] || '').trim();
    return {
      kind: 'relative_bible_book',
      cleanSearchText: hint || raw,
      relativeDirection: isPrev ? 'prev' : 'next',
      relativeBookHint: hint || undefined,
      wantsLiveDisplay: /(اعرض|افتح|روح|open|show)/i.test(norm),
      wantsPreviewOnly: false,
      wantsAddToPlaylist: false,
      isDestructive: false,
      confidence: 0.95,
    };
  }

  // 2a7. Insert slide after current / Reorder slide
  if (
    /(ضيف|اضف|زود|ادرج)\s+شريحه\s+(?:جديده\s+)?(?:بعد|عقب)\s+(?:الشريحه\s+)?(?:الحاليه|دي|هذه)|^(?:insert|add)\s+(?:a\s+)?slide\s+after/i.test(
      norm
    )
  ) {
    const body = raw
      .replace(/^(?:ضيف|أضف|اضف|زود|ادرج|insert|add)\s+(?:لي\s+)?(?:شريحه|شريحة|سلايد|slide)\s+(?:جديده|جديدة|new\s+)?(?:بعد|عقب|after)\s+(?:الشريحه|الشريحة|السلايد|the)?\s*(?:الحاليه|الحالية|current|this)?\s*(?:بعنوان|بنص|عن|with|:)?\s*/i, '')
      .trim();
    return {
      kind: 'insert_slide_after',
      cleanSearchText: body || 'شريحة جديدة',
      wantsLiveDisplay: true,
      wantsPreviewOnly: false,
      wantsAddToPlaylist: false,
      isDestructive: false,
      confidence: 0.94,
    };
  }

  if (
    /(انقل|حرك|قدم|اخر)\s+(?:ال)?(?:شريحه|سلايد)\s+(?:الحاليه\s+)?(?:ل|الي|بعد|قبل|لفوق|لتحت|up|down|to)/i.test(norm) ||
    /^(?:move|reorder)\s+(?:current\s+)?slide/i.test(norm)
  ) {
    const nums = parseNumbersInOrder(norm);
    return {
      kind: 'reorder_slide',
      cleanSearchText: raw,
      targetSlidePosition: nums[0],
      relativeDirection: /(لفوق|فوق|قبل|سابق|up|prev)/i.test(norm) ? 'prev' : 'next',
      wantsLiveDisplay: true,
      wantsPreviewOnly: false,
      wantsAddToPlaylist: false,
      isDestructive: false,
      confidence: 0.92,
    };
  }

  // 2a8. Live Broadcast Studio control (scenes, lower third, audio mixer)
  if (
    /(حول|انتقل|بدل|افتح|غير)\s+(?:ل|لي|الي|علي)?\s*(?:مشهد|كاميرا المنبر|الكاميرا الرئيسيه|شرائح العرض فقط|صوره داخل صوره|بوستر الترحيب|scene)/i.test(norm) ||
    /(اظهر|اعرض|غير|حدث|اخفي|شيل)\s+(?:ال)?(?:نص السفلي|شريط السفلي|تيتل|lower third)/i.test(norm) ||
    /(اكتم|ميوت|فك كتم|فك الكتم|ارفع صوت|وطي صوت)\s+(?:ال)?(?:مايك|ميكروفون|الميكروفون|المكسر|mic|audio)/i.test(norm) ||
    /^(?:switch scene|show lower third|hide lower third|mute mic|unmute mic)/i.test(norm)
  ) {
    let studioAction: ParsedNaturalQuery['studioAction'] = 'switch_scene';
    if (/(اخفي|شيل|hide)\s+.*(سفلي|lower third)/i.test(norm)) studioAction = 'hide_lower_third';
    else if (/(نص السفلي|شريط السفلي|تيتل|lower third)/i.test(norm)) studioAction = 'update_lower_third';
    else if (/(فك كتم|فك الكتم|unmute)/i.test(norm)) studioAction = 'unmute_audio';
    else if (/(اكتم|ميوت|mute)/i.test(norm)) studioAction = 'mute_audio';

    return {
      kind: 'studio_scene_control',
      cleanSearchText: raw,
      studioAction,
      wantsLiveDisplay: true,
      wantsPreviewOnly: false,
      wantsAddToPlaylist: false,
      isDestructive: false,
      confidence: 0.93,
    };
  }

  // 2a9. Church Members & Attendance Management
  if (
    /(?:^|\s)(سجل حضور|تسجيل حضور|تقرير الحضور|احصائيه الحضور|record attendance|attendance report|خدام الكنيسه|خدام التسبيح|قائمه الخدام|قائمه الاعضاء|اعضاء الكنيسه|اضف خادم|ابحث عن خادم|search members|list members|add member)(?=\s|$)/i.test(
      norm
    )
  ) {
    let memberOperation: ParsedNaturalQuery['memberOperation'] = 'search';
    if (/(سجل حضور|تسجيل حضور|record attendance)/i.test(norm)) memberOperation = 'record_attendance';
    else if (/(تقرير الحضور|احصائيه الحضور|attendance report)/i.test(norm)) memberOperation = 'attendance_report';
    else if (/(اضف|ضيف)\s+(خادم|عضو)/i.test(norm) || /add member/i.test(norm)) memberOperation = 'add';

    return {
      kind: 'member_attendance_control',
      cleanSearchText: raw,
      memberOperation,
      wantsLiveDisplay: false,
      wantsPreviewOnly: false,
      wantsAddToPlaylist: false,
      isDestructive: false,
      confidence: 0.93,
    };
  }

  // 2b. Intelligent Hymn Discovery & Online Follow-ups
  if (
    /(?:مش لاقيها|غير موجوده|دور عليها|ابحث عنها|ابحث|دور)\s*.*(?:اونلاين|انترنت|النت|online|web|internet)|^(?:بحث اونلاين|search online|find online)/i.test(
      norm
    )
  ) {
    const cleanedOnline = raw
      .replace(/^(?:مش\s+لاقيها[؟?]?\s*)?(?:دور|ابحث|هات)(?:ها|هم)?\s+(?:عليها\s+|عنها\s+|علي\s+|على\s+)?(?:أونلاين|اونلاين|عبر الإنترنت|عبر الانترنت|في الإنترنت|في الانترنت|في النت|online|on the internet)\s*(?:عن|على|علي|:)?\s*/i, '')
      .replace(/\s*(?:أونلاين|اونلاين|عبر الإنترنت|عبر الانترنت|online)\s*$/i, '')
      .trim();
    return {
      kind: 'hymn_online_search',
      cleanSearchText: cleanedOnline,
      wantsLiveDisplay: false,
      wantsPreviewOnly: false,
      wantsAddToPlaylist: false,
      isDestructive: false,
      confidence: 0.95,
    };
  }

  if (
    /(?:وريني|اعرض|هات|اقرا|شوف)\s+(?:كلمات|نص)\s+(?:الترنيمه|النشيد|هذه الترنيمه|دي)|^(?:كلمات الترنيمه|الكلمات كامله|show hymn lyrics|show lyrics|preview lyrics|full lyrics)$/i.test(
      norm
    )
  ) {
    return {
      kind: 'hymn_preview_lyrics',
      cleanSearchText: raw,
      wantsLiveDisplay: false,
      wantsPreviewOnly: true,
      wantsAddToPlaylist: false,
      isDestructive: false,
      confidence: 0.94,
    };
  }

  if (
    /(?:قسم|وزع|قطع)\s+(?:(?:ال)?(?:كلام|كلمات|نص)(?:\s+(?:ال)?ترنيمه)?|(?:ال)?ترنيمه)\s+(?:علي|على|الي|ل)?\s*(?:شرايح|شرايط|شرائح|سلايدز|slides)|^(?:split lyrics|split into slides|divide into slides)/i.test(
      norm
    )
  ) {
    return {
      kind: 'hymn_split_slides',
      cleanSearchText: raw,
      wantsLiveDisplay: false,
      wantsPreviewOnly: true,
      wantsAddToPlaylist: false,
      isDestructive: false,
      confidence: 0.94,
    };
  }

  if (
    /(?:احفظ|استورد|ضيف|اضف)\s+(?:ال)?ترنيمه\s+(?:دي\s+|هذه\s+)?(?:في|الي|ل)?\s*(?:ال)?مكتبه|^(?:import hymn|save hymn to library)/i.test(
      norm
    )
  ) {
    return {
      kind: 'hymn_import_online',
      cleanSearchText: raw,
      wantsLiveDisplay: false,
      wantsPreviewOnly: false,
      wantsAddToPlaylist: false,
      isDestructive: false,
      confidence: 0.94,
    };
  }

  // 2c. Demonstrative active verse/hymn/suggestion display ("اعرض الآية دي", "اعرضها على الشاشة", "خليها تظهر على الشاشة", "اعرضه على الشاشة التانية")
  const wantsSecondaryDisplay = /(الشاشه التانيه|الشاشه الثانيه|شاشه تانيه|شاشه ثانيه|secondary screen|second screen|secondary display|second display)/i.test(
    norm
  );
  if (
    /^(?:اعرض|اعرض لي|طلع|هات|شغل)\s+(?:ال)?(?:ايه|ترنيمه|فيديو)\s+(?:دي|ده|ديه|هذه|الحاليه|الموجوده)(?:\s+(?:علي|على)\s+(?:الشاشه(?:\s+(?:التانيه|الثانيه))?|البروجكتور|شاشه الجمهور))?$|^(?:اعرضها|اعرضه|طلعها|اعرض الايه|اعرض الفيديو)(?:\s+(?:علي|على)\s+(?:الشاشه(?:\s+(?:التانيه|الثانيه))?|البروجكتور|شاشه الجمهور))?$|^(?:خليها|خليه|اجعلها)\s+(?:تظهر|يظهر)\s+(?:علي|على)\s+(?:الشاشه(?:\s+(?:التانيه|الثانيه))?|البروجكتور)$/i.test(
      norm
    )
  ) {
    return {
      kind: 'followup_display_active_verse',
      cleanSearchText: raw,
      targetDisplay: wantsSecondaryDisplay ? 'secondary' : 'primary',
      wantsLiveDisplay: true,
      wantsPreviewOnly: false,
      wantsAddToPlaylist: false,
      isDestructive: false,
      confidence: 0.94,
    };
  }

  // 3. Context-dependent slide navigation
  if (
    /(اعرض اللي بعده|روح للشريحه اللي بعدها|الشريحه اللي بعدها|الشريحه اللي بعديها|روح للي بعدها|هات الشريحه اللي بعدها|السلايد اللي بعده|الشريحه التاليه|السلايد التالي|الايه التاليه|الايه اللي بعدها|اللي بعده|التالي|بعده|\bnext slide\b|\bnext verse\b|\bnext\b)/i.test(
      norm
    ) &&
    norm.split(/\s+/).length <= 8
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
    /(اعرض اللي قبله|ارجع للشريحه اللي قبلها|الشريحه اللي قبلها|الشريحه اللي قبليها|ارجع للي قبلها|هات الشريحه اللي قبلها|السلايد اللي قبله|الشريحه السابقه|السلايد السابق|الايه السابقه|الايه اللي قبلها|اللي قبله|ارجع لورا|السابق|\bprevious slide\b|\bprev slide\b|\bgo back\b)/i.test(
      norm
    ) &&
    norm.split(/\s+/).length <= 8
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

  // Stanza / chorus navigation ("المقطع الثاني", "القرار", "روح للمقطع التالت")
  const stanzaMatch =
    /(القرار|قرار|\bchorus\b)/i.test(norm)
      ? 'chorus'
      : /(?:^|\s)(?:ال|ل|لل|ب)?(مقطع|عدد|شريحه|كوبليه|\bstanza\b|\bslide\b)/i.test(norm)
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

  if (/(اوقف العرض|وقف العرض|اقفل العرض|اقفل العرض التقديمي|انهي العرض|اخفي الشاشه|\bstop presentation\b|\bclose presentation\b|\bhide screen\b)/i.test(norm)) {
    return {
      kind: 'context_stop_presentation',
      cleanSearchText: raw,
      wantsLiveDisplay: true,
      wantsPreviewOnly: false,
      wantsAddToPlaylist: false,
      isDestructive: false,
      confidence: 0.95,
    };
  }

  if (/(ابدا العرض|ابدا العرض التقديمي|افتح العرض|افتح العرض التقديمي|شغل العرض|اظهر الشاشه|\bstart presentation\b|\bopen presentation\b|\bshow screen\b)/i.test(norm)) {
    return {
      kind: 'context_show_screen',
      cleanSearchText: raw,
      wantsLiveDisplay: true,
      wantsPreviewOnly: false,
      wantsAddToPlaylist: false,
      isDestructive: false,
      confidence: 0.95,
    };
  }

  // 3b. Direct Video/Media URL recognition ("افتح الفيديو ده https://youtu.be/...", "prepare https://youtube.com/...")
  const urlMatch = raw.match(/https?:\/\/[^\s"'<>]+/i);
  if (urlMatch) {
    const candidateUrl = urlMatch[0].replace(/[.,;!?)،؛]+$/, '');
    const looksLikeMediaUrl =
      /(youtube\.com|youtu\.be|vimeo\.com|facebook\.com|fb\.watch|drive\.google\.com|docs\.google\.com|\.(mp4|webm|mov|m4v|mp3|wav)(\?|$))/i.test(
        candidateUrl
      );
    const mentionsVideoVerb = /(فيديو|رابط|لينك|افتح|حضر|جهز|اعرض|بث|شغل|افحص|\bvideo\b|\bopen\b|\bprepare\b|\bpresent\b|\bplay\b|\binspect\b|\bcheck\b|\burl\b|\blink\b)/i.test(
      norm
    );
    if (looksLikeMediaUrl || mentionsVideoVerb) {
      const explicitInspectOnly = /(افحص|تحقق|حلل|شوف الرابط|\binspect\b|\banalyze\b|\bcheck\b)/i.test(norm) && !wantsLiveDisplay;
      return {
        kind: 'video_url_request',
        cleanSearchText: raw,
        extractedUrl: candidateUrl,
        mediaTarget: 'video',
        targetDisplay: wantsSecondaryDisplay ? 'secondary' : 'primary',
        wantsLiveDisplay: wantsLiveDisplay && !wantsPreviewOnly,
        wantsPreviewOnly: wantsPreviewOnly || explicitInspectOnly || !wantsLiveDisplay,
        wantsAddToPlaylist,
        isDestructive: false,
        confidence: looksLikeMediaUrl ? 0.96 : 0.84,
      };
    }
  }

  // 3c. Video playback state / progress reporting queries
  if (
    /(الفيديو واصل لفين|واصل لفين|وصلنا لفين|بيشتغل ولا واقف|الفيديو شغال|شغال ولا واقف|مدته قد ايه|مده الفيديو|الوقت الحالي للفيديو|كم باقي|باقي قد ايه|حاله الفيديو|حاله التشغيل|what(?:\s*s|'s|\s+is)?\s+playing|playback status|playback state|video status|current time|how long is the video|where is the video)/i.test(
      norm
    )
  ) {
    return {
      kind: 'video_playback_status',
      cleanSearchText: raw,
      mediaTarget: 'video',
      wantsLiveDisplay: false,
      wantsPreviewOnly: false,
      wantsAddToPlaylist: false,
      isDestructive: false,
      confidence: 0.94,
    };
  }

  // 4. Media / Video / Hymn playback control (including Egyptian Arabic contextual follow-ups)
  const extractSecondsFromText = (text: string): number | undefined => {
    // mm:ss or hh:mm:ss timestamp
    const colon = text.match(/\b(?:(\d{1,2}):)?(\d{1,2}):(\d{1,2})\b/);
    if (colon) {
      const h = Number(colon[1] || 0);
      const m = Number(colon[2] || 0);
      const s = Number(colon[3] || 0);
      if (m < 60 && s < 60) return h * 3600 + m * 60 + s;
    }
    const wordNums: Array<[RegExp, number]> = [
      [/(نص دقيقه|نصف دقيقه|half a minute)/i, 30],
      [/(دقيقتين ونص|دقيقتين ونصف)/i, 150],
      [/(دقيقه ونص|دقيقه ونصف)/i, 90],
      [/(دقيقتين|two minutes)/i, 120],
      [/(دقيقه|one minute)/i, 60],
      [/(عشر ثواني|عشره ثواني|ten seconds)/i, 10],
      [/(خمس ثواني|خمسه ثواني|five seconds)/i, 5],
      [/(عشرين ثانيه|twenty seconds)/i, 20],
      [/(تلاتين ثانيه|ثلاثين ثانيه|thirty seconds)/i, 30],
    ];
    for (const [rx, val] of wordNums) {
      if (rx.test(text)) return val;
    }
    const numMatch = text.match(/(\d+(?:\.\d+)?)\s*(ثانيه|ثواني|ثوان|sec|secs|seconds?|s\b|دقيقه|دقائق|دقايق|min|mins|minutes?|m\b)?/i);
    if (numMatch) {
      const n = Number(numMatch[1]);
      if (Number.isFinite(n) && n >= 0) {
        const unit = (numMatch[2] || '').toLowerCase();
        if (/(دقيق|دقائ|دقاي|min|m\b)/.test(unit)) return Math.round(n * 60);
        return Math.round(n);
      }
    }
    return undefined;
  };

  // 4a. Seek forward / backward ("قدمه عشر ثواني", "رجعه 5 ثواني", "skip forward 10 seconds")
  if (/(قدمه|قدم الفيديو|مشي الفيديو|جري الفيديو|رجعه|رجع الفيديو|اخر الفيديو|\bskip forward\b|\bseek forward\b|\bfast forward\b|\bforward\b|\brewind\b|\bgo back\b|\bseek back\b)/i.test(norm)) {
    const isBack = /(رجعه|رجع الفيديو|اخر الفيديو|\brewind\b|\bgo back\b|\bseek back\b)/i.test(norm);
    const sec = extractSecondsFromText(norm) ?? 10;
    return {
      kind: 'media_playback_control',
      cleanSearchText: raw,
      mediaAction: 'seek',
      mediaTarget: /صوت|audio/i.test(norm) ? 'audio' : 'video',
      seekDeltaSec: isBack ? -sec : sec,
      wantsLiveDisplay: false,
      wantsPreviewOnly: false,
      wantsAddToPlaylist: false,
      isDestructive: false,
      confidence: 0.93,
    };
  }

  // 4b. Absolute seek / timestamp / percent ("روح لدقيقة 1:30", "seek to 2:15", "go to 50%", "روح لنص الفيديو")
  if (
    /(روح\s+(?:ل|لي|الي)?\s*(?:نص|نصف)\s+الفيديو|نط\s+ل(?:نص|نصف)\s+الفيديو|\b(?:go|seek|jump)\s+to\s+(?:half|middle|midpoint)(?:\s+of\s+(?:the\s+)?video)?\b)/i.test(
      norm
    )
  ) {
    return {
      kind: 'media_playback_control',
      cleanSearchText: raw,
      mediaAction: 'seek',
      mediaTarget: 'video',
      seekPercent: 50,
      wantsLiveDisplay: false,
      wantsPreviewOnly: false,
      wantsAddToPlaylist: false,
      isDestructive: false,
      confidence: 0.93,
    };
  }
  const hasPercentInRaw = /\d+\s*[%٪]/.test(raw);
  if (/(روح لدقيق|روح ل|انتقل الي|نط ل|وصل ل|عنده|\bseek to\b|\bjump to\b|\bgo to\b)/i.test(norm) && (hasPercentInRaw || /(\d+:\d+|\d+\s*(ثاني|دقيق|sec|min))/i.test(norm))) {
    const pctMatch = raw.match(/(\d+(?:\.\d+)?)\s*[%٪]/);
    if (pctMatch) {
      return {
        kind: 'media_playback_control',
        cleanSearchText: raw,
        mediaAction: 'seek',
        mediaTarget: 'video',
        seekPercent: Math.max(0, Math.min(100, Number(pctMatch[1]))),
        wantsLiveDisplay: false,
        wantsPreviewOnly: false,
        wantsAddToPlaylist: false,
        isDestructive: false,
        confidence: 0.92,
      };
    }
    const targetSec = extractSecondsFromText(norm);
    if (typeof targetSec === 'number') {
      return {
        kind: 'media_playback_control',
        cleanSearchText: raw,
        mediaAction: 'seek',
        mediaTarget: 'video',
        seekToSec: targetSec,
        wantsLiveDisplay: false,
        wantsPreviewOnly: false,
        wantsAddToPlaylist: false,
        isDestructive: false,
        confidence: 0.93,
      };
    }
  }

  // 4c. Volume & Mute (skip studio mic commands which are handled by studio_scene_control)
  const isStudioMic = /(مايك|ميكروفون|mic\b|microphone)/i.test(norm);
  if (!isStudioMic && /(وطي الصوت|علي الصوت|ارفع الصوت|اخفض الصوت|خلي الصوت|اجعل الصوت|الصوت للنص|الصوت علي|الصوت\s+\d+|مستوي الصوت|درجه الصوت|اكتم الصوت|اكتم|شيل الكتم|فك الكتم|الغاء الكتم|الغي الكتم|\bvolume\b|\bturn down\b|\bturn up\b|\blouder\b|\bquieter\b|\bmute\b|\bunmute\b)/i.test(norm)) {
    if (/(شيل الكتم|فك الكتم|الغاء الكتم|الغي الكتم|\bunmute\b)/i.test(norm)) {
      return {
        kind: 'media_playback_control',
        cleanSearchText: raw,
        mediaAction: 'unmute',
        mediaTarget: 'video',
        wantsLiveDisplay: false,
        wantsPreviewOnly: false,
        wantsAddToPlaylist: false,
        isDestructive: false,
        confidence: 0.94,
      };
    }
    if (/(اكتم|\bmute\b)/i.test(norm)) {
      return {
        kind: 'media_playback_control',
        cleanSearchText: raw,
        mediaAction: 'mute',
        mediaTarget: 'video',
        wantsLiveDisplay: false,
        wantsPreviewOnly: false,
        wantsAddToPlaylist: false,
        isDestructive: false,
        confidence: 0.94,
      };
    }
    if (/(للنص|للنصف|نص الصوت|\bhalf\b)/i.test(norm)) {
      return {
        kind: 'media_playback_control',
        cleanSearchText: raw,
        mediaAction: 'volume',
        mediaTarget: 'video',
        volumeLevel: 0.5,
        wantsLiveDisplay: false,
        wantsPreviewOnly: false,
        wantsAddToPlaylist: false,
        isDestructive: false,
        confidence: 0.94,
      };
    }
    if (/(للاخر|اعلي حاجه|\bfull\b|\bmax\b)/i.test(norm)) {
      return {
        kind: 'media_playback_control',
        cleanSearchText: raw,
        mediaAction: 'volume',
        mediaTarget: 'video',
        volumeLevel: 1,
        wantsLiveDisplay: false,
        wantsPreviewOnly: false,
        wantsAddToPlaylist: false,
        isDestructive: false,
        confidence: 0.93,
      };
    }
    const pctVol = norm.match(/(\d{1,3})\s*%?/);
    if (pctVol && /(الصوت علي|الصوت|مستوي الصوت|درجه الصوت|\bvolume\b)/i.test(norm) && !/(وطي|اخفض|علي|ارفع|turn down|turn up)/i.test(norm)) {
      const n = Number(pctVol[1]);
      if (Number.isFinite(n) && n >= 0 && n <= 100) {
        return {
          kind: 'media_playback_control',
          cleanSearchText: raw,
          mediaAction: 'volume',
          mediaTarget: 'video',
          volumeLevel: Number((n / 100).toFixed(2)),
          wantsLiveDisplay: false,
          wantsPreviewOnly: false,
          wantsAddToPlaylist: false,
          isDestructive: false,
          confidence: 0.93,
        };
      }
    }
    const isUp = /(علي|ارفع|\bturn up\b|\blouder\b|\bup\b)/i.test(norm);
    const deltaPct = pctVol ? Math.min(100, Number(pctVol[1])) / 100 : 0.15;
    return {
      kind: 'media_playback_control',
      cleanSearchText: raw,
      mediaAction: 'volume',
      mediaTarget: 'video',
      volumeDelta: isUp ? deltaPct : -deltaPct,
      wantsLiveDisplay: false,
      wantsPreviewOnly: false,
      wantsAddToPlaylist: false,
      isDestructive: false,
      confidence: 0.91,
    };
  }

  // 4d. Playback Speed ("سرعة التشغيل 1.5", "خليه اسرع", "بطأه", "speed 1.25x")
  if (/(سرعه التشغيل|سرعه الفيديو|السرعه|خليه اسرع|اسرع|سرعه|بطاه|ابطا|خليه ابطا|سرعه عاديه|\bplayback speed\b|\bspeed\b|\bfaster\b|\bslower\b|\bslow down\b|\bspeed up\b|\bnormal speed\b)/i.test(norm)) {
    const rateMatch = norm.match(/(0\.25|0\.5|0\.75|1\.25|1\.5|1\.75|2(?:\.0+)?|1(?:\.0+)?)\s*x?/i);
    if (/(عاديه|طبيعيه|\bnormal\b|\breset\b)/i.test(norm)) {
      return {
        kind: 'media_playback_control',
        cleanSearchText: raw,
        mediaAction: 'speed',
        mediaTarget: 'video',
        playbackRate: 1,
        speedDelta: 'normal',
        wantsLiveDisplay: false,
        wantsPreviewOnly: false,
        wantsAddToPlaylist: false,
        isDestructive: false,
        confidence: 0.93,
      };
    }
    if (rateMatch) {
      return {
        kind: 'media_playback_control',
        cleanSearchText: raw,
        mediaAction: 'speed',
        mediaTarget: 'video',
        playbackRate: Number(rateMatch[1]),
        wantsLiveDisplay: false,
        wantsPreviewOnly: false,
        wantsAddToPlaylist: false,
        isDestructive: false,
        confidence: 0.94,
      };
    }
    const slower = /(بطاه|ابطا|\bslower\b|\bslow down\b)/i.test(norm);
    return {
      kind: 'media_playback_control',
      cleanSearchText: raw,
      mediaAction: 'speed',
      mediaTarget: 'video',
      speedDelta: slower ? 'slower' : 'faster',
      wantsLiveDisplay: false,
      wantsPreviewOnly: false,
      wantsAddToPlaylist: false,
      isDestructive: false,
      confidence: 0.9,
    };
  }

  // 4d2. Loop toggle ("شغل التكرار", "وقف التكرار", "enable loop", "turn loop off")
  if (/(?:شغل|فعل|افتح|وقف|اقفل|الغي|ابطل|عطل)\s+(?:ال)?تكرار|خلي\s+(?:ال)?فيديو\s+يتكرر|\b(?:enable|disable|turn\s+on|turn\s+off|toggle)\s+loop\b|^(?:loop\s+(?:on|off)|repeat\s+video)$/i.test(norm)) {
    const disable = /(وقف|اقفل|الغي|ابطل|عطل|\bdisable\b|\bturn\s+off\b|\bloop\s+off\b)/i.test(norm);
    return {
      kind: 'media_playback_control',
      cleanSearchText: raw,
      mediaAction: 'loop',
      mediaTarget: 'video',
      loopEnabled: !disable,
      wantsLiveDisplay: false,
      wantsPreviewOnly: false,
      wantsAddToPlaylist: false,
      isDestructive: false,
      confidence: 0.94,
    };
  }

  // 4e. Replay / Stop / Pause / Play / Resume (including bare follow-ups like "شغله", "وقفه", "كمله", "عيده")
  if (/^(عيده|عيد الفيديو|عيد التشغيل|اعاده تشغيل الفيديو|اعاده الفيديو|من الاول|replay|replay video|restart video|start over)$/i.test(norm)) {
    return {
      kind: 'media_playback_control',
      cleanSearchText: raw,
      mediaAction: 'replay',
      mediaTarget: 'video',
      wantsLiveDisplay: false,
      wantsPreviewOnly: false,
      wantsAddToPlaylist: false,
      isDestructive: false,
      confidence: 0.94,
    };
  }
  if (/^(وقف الفيديو خالص|اقفل الفيديو|ايقاف كامل|stop video|stop playback|stop it)$/i.test(norm)) {
    return {
      kind: 'media_playback_control',
      cleanSearchText: raw,
      mediaAction: 'stop',
      mediaTarget: 'video',
      wantsLiveDisplay: false,
      wantsPreviewOnly: false,
      wantsAddToPlaylist: false,
      isDestructive: false,
      confidence: 0.94,
    };
  }
  if (/^(شغله|شغل الفيديو|كمله|كمل الفيديو|استكمل الفيديو|استكمل|وقفه|وقف الفيديو|اوقف الفيديو|ايقاف الفيديو|ايقاف مؤقت|شغل الصوت|وقف الصوت|اوقف الصوت|play|play it|resume|resume video|pause|pause it|pause video|play video|pause audio|play audio)$/i.test(norm)) {
    return {
      kind: 'media_playback_control',
      cleanSearchText: raw,
      mediaAction: /وقف|اوقف|ايقاف|pause/i.test(norm) ? 'pause' : 'play',
      mediaTarget: /صوت|audio/i.test(norm) ? 'audio' : 'video',
      wantsLiveDisplay: false,
      wantsPreviewOnly: false,
      wantsAddToPlaylist: false,
      isDestructive: false,
      confidence: 0.94,
    };
  }
  if (/^(شغل الترنيمه|ابدا الترنيمه|استكمل الترنيمه|شغل التسبيحه|وقف الترنيمه|اوقف الترنيمه|ايقاف الترنيمه|وقف التسبيحه|pause hymn|play hymn|stop hymn)$/i.test(norm)) {
    return {
      kind: 'media_playback_control',
      cleanSearchText: raw,
      mediaAction: /وقف|اوقف|ايقاف|pause|stop/i.test(norm) ? 'pause' : 'play',
      mediaTarget: 'hymn',
      wantsLiveDisplay: /شغل|ابدا|play/i.test(norm),
      wantsPreviewOnly: false,
      wantsAddToPlaylist: false,
      isDestructive: false,
      confidence: 0.94,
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
      /(?:اعمل|انشي|انشئ|صمم|جهز|حضر|اعرض)\s+(?:لي\s+)?(?:عرض تقديمي|عرض شرايح|عرض شرائح|برزنتيشن|برزينتيشن|شرايح|شرائح|سلايدات|presentation deck|slide deck|presentation)\s+(?:عن|حول|بموضوع|في|about|on|for)\s+(.+)/i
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

  // 7. Verse by quote / fragment / topic ("هات الآية اللي بتقول الرب راعي فلا يعوزني شيء" or "دور على الآية دي: ...")
  const verseFragmentMatch =
    norm.match(/(?:هات|هات لي|ابحث عن|فين|ايه هي|اعرض|جيب|دور\s*(?:لي\s*)?علي)\s+(?:ال)?ايه\s+(?:اللي|التي|الي)\s+(?:بتقول|تقول|فيها|مضمونها|بتتكلم عن|تتكلم عن|عن موضوع|عن)\s+(.+)/i) ||
    norm.match(/(?:دور\s*(?:لي\s*)?علي|ابحث\s*(?:لي\s*)?عن)\s+(?:ال)?ايه\s+(?:دي|ده|هذه|عن)?\s*(.+)/i) ||
    norm.match(/(?:find|search|show|get)\s+(?:the\s+)?verse\s+(?:that says|saying|about|on|with|containing)\s+(.+)/i) ||
    (!/\d/.test(norm) &&
      norm.match(/(?:هات|هات لي|ابحث عن|فين|اعرض|جيب)\s+(?:ال)?ايه\s+((?:\S+\s+){2,}\S+)/i));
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
  if (/^(?:دور علي|دورلي علي|ابحث عن|ابحثلي عن)\s+(?:ال)?ايه\s+(?:دي|ده|ديه|هذه)$/i.test(norm)) {
    return {
      kind: 'verse_fragment',
      cleanSearchText: '',
      wantsLiveDisplay: false,
      wantsPreviewOnly: true,
      wantsAddToPlaylist: false,
      isDestructive: false,
      confidence: 0.9,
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
      .replace(/^(هات|افتح|اعرض|شغل|ابحث|دور|جيب|ضيف|find|search|open|show|play)(?:\s+(?:لي|لنا))?(?:\s+(?:عن|علي|في))?\s+/i, '')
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

  // 10b. Natural Conversational Greetings (strictly short greetings — preserves preaching false-positive guards)
  if (
    /^(?:هاي|هالو|اهلا|اهلا بيك|اهلا بك|اهلا وسهلا|مرحبا|مرحبا بك|ازيك|ازي حضرتك|عامل ايه|عامله ايه|اخبارك|اخبارك ايه|صباح النور|مساء النور|شكرا|شكرا جزيلا|متشكر|متشكرين|تسلم|يسلمو|باي|مع السلامه|hi|hello|hey|hey there|good morning|good afternoon|good evening|how are you|how are you doing|whats up|thanks|thank you|bye|goodbye)(?:\s+(?:يا\s+تشيرشلي|تشيرشلي|churchly|assistant|مساعد))?[؟?!.\s]*$/i.test(
      norm
    )
  ) {
    return {
      kind: 'small_talk',
      cleanSearchText: raw,
      wantsLiveDisplay: false,
      wantsPreviewOnly: false,
      wantsAddToPlaylist: false,
      isDestructive: false,
      confidence: 0.96,
    };
  }

  // 10c. Grounded Churchly Help & Capabilities Q&A ("إزاي أفتح البروجكتور؟", "إيه اللي تقدر تعمله؟", "What can you do?")
  if (
    /(?:تقدر تعمل ايه|ايه اللي تقدر تعمله|ماذا تستطيع|ماذا تفعل|قدرات المساعد|ازاي استخدم|ازاي افتح البروجكتور|ازاي افتح شاشه|ازاي اعمل|ازاي اضيف|ازاي ابث|كيف افتح|كيف استخدم|كيف اشغل|what can you do|how do i|how to use|churchly help|assistant capabilities)/i.test(
      norm
    )
  ) {
    return {
      kind: 'churchly_help',
      cleanSearchText: raw,
      wantsLiveDisplay: false,
      wantsPreviewOnly: false,
      wantsAddToPlaylist: false,
      isDestructive: false,
      confidence: 0.95,
    };
  }

  // 10d. Open Informational Question (routed to local LLM if verified, or honest capability explanation if absent)
  if (
    /^(?:ما هو|ما هي|ايه هو|ايه هي|من هو|لماذا|ليه|كيف|اشرح\s*لي|اشرحلي|فسر\s*لي|فسرلي|كلمني عن|قولي عن|احكيلي عن|what is|who is|why is|why does|how does|explain|tell me about)\s+/i.test(
      norm
    ) &&
    !/(مزمور|المزمور|سفر|انجيل|ترنيمه|الترنيمه|\bايه\b)/i.test(norm)
  ) {
    return {
      kind: 'general_question',
      cleanSearchText: raw,
      wantsLiveDisplay: false,
      wantsPreviewOnly: false,
      wantsAddToPlaylist: false,
      isDestructive: false,
      confidence: 0.88,
    };
  }

  // 11. Explicit Bible reference cues ("افتح المزمور تلاته وعشرين", "اعرض تكوين خمسة خمسة", "مرااث ارميه 5", "افتح سفر المزامير")
  const hasNumbers = parseNumbersInOrder(norm).length > 0;
  if (
    /(مزمور|المزمور|مزامير|اصحاح|الاصحاح|ايه|سفر|انجيل|رساله|افتح|اعرض|تكوين|خروج|لاويين|عدد|تثنيه|يشوع|قضاه|راعوث|صموئيل|ملوك|امثال|جامعه|اشعياء|ارميا|حزقيال|دانيال|متي|مرقس|لوقا|يوحنا|اعمال|روميه|كورنثوس|غلاطيه|افسس|فيلبي|كولوسي|تسالونيكي|تيموثاوس|عبرانيين|يعقوب|بطرس|رؤيا|\bpsalm\b|\bchapter\b|\bverse\b)/i.test(norm) ||
    hasNumbers
  ) {
    return {
      kind: 'bible_reference',
      cleanSearchText: raw,
      wantsLiveDisplay: /(اعرض|افتح|show|open|display)/i.test(norm) || hasNumbers,
      wantsPreviewOnly,
      wantsAddToPlaylist,
      isDestructive: false,
      confidence: 0.87,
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
