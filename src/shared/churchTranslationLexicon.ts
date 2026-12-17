// © 2026 Jonathan. All Rights Reserved.
import type { MarianModelId, TranslationDirection } from './agentTypes';

const ARABIC_CHAR_RE = /[\u0600-\u06FF]/g;
const LATIN_CHAR_RE = /[A-Za-z]/g;

/**
 * Detects translation direction automatically from character script counts,
 * or locks to explicit target language ('ar' -> en-ar, 'en' -> ar-en).
 */
export function detectTranslationDirection(
  text: string,
  explicitTarget?: 'ar' | 'en'
): TranslationDirection {
  if (explicitTarget === 'en') return 'ar-en';
  if (explicitTarget === 'ar') return 'en-ar';

  const arCount = (text.match(ARABIC_CHAR_RE) || []).length;
  const enCount = (text.match(LATIN_CHAR_RE) || []).length;
  return arCount >= enCount ? 'ar-en' : 'en-ar';
}

export function getMarianModelForDirection(direction: TranslationDirection): MarianModelId {
  return direction === 'ar-en' ? 'Xenova/opus-mt-ar-en' : 'Xenova/opus-mt-en-ar';
}

/**
 * Bridges common Egyptian Arabic conversational particles to clean Modern Standard Arabic
 * prior to MarianMT `ar -> en` translation while keeping Arabic proper nouns and scripture intact.
 */
const EGYPTIAN_TO_MSA_MT_MAP: Array<[RegExp, string]> = [
  [/(?<![\p{L}\p{N}_])(?:عايزين|عاوزين)(?![\p{L}\p{N}_])/gu, 'نريد'],
  [/(?<![\p{L}\p{N}_])(?:عايز|عاوز)(?![\p{L}\p{N}_])/gu, 'أريد'],
  [/(?<![\p{L}\p{N}_])(?:دلوقتي|دلوقت)(?![\p{L}\p{N}_])/gu, 'الآن'],
  [/(?<![\p{L}\p{N}_])(?:عشان|علشان)(?![\p{L}\p{N}_])/gu, 'لكي'],
  [/(?<![\p{L}\p{N}_])(?:النهاردة|النهارده)(?![\p{L}\p{N}_])/gu, 'اليوم'],
  [/(?<![\p{L}\p{N}_])(?:بكره|بكرة)(?![\p{L}\p{N}_])/gu, 'غداً'],
  [/(?<![\p{L}\p{N}_])امبارح(?![\p{L}\p{N}_])/gu, 'أمس'],
  [/(?<![\p{L}\p{N}_])(?:إزاي|ازاي)(?![\p{L}\p{N}_])/gu, 'كيف'],
  [/(?<![\p{L}\p{N}_])(?:إحنا|احنا)(?![\p{L}\p{N}_])/gu, 'نحن'],
  [/(?<![\p{L}\p{N}_])هما(?![\p{L}\p{N}_])/gu, 'هم'],
  [/(?<![\p{L}\p{N}_])كده(?![\p{L}\p{N}_])/gu, 'هكذا'],
  [/(?<![\p{L}\p{N}_])(?:لسه|لسة)(?![\p{L}\p{N}_])/gu, 'ما زال'],
  [/(?<![\p{L}\p{N}_])متنساش(?![\p{L}\p{N}_])/gu, 'لا تنس'],
  [/(?<![\p{L}\p{N}_])(?:خلينا|خلونا)(?![\p{L}\p{N}_])/gu, 'دعونا'],
  [/(?<![\p{L}\p{N}_])(?:هاتلي|هات)(?![\p{L}\p{N}_])/gu, 'أحضر'],
  [/(?<![\p{L}\p{N}_])(?:شوفلي|شوف)(?![\p{L}\p{N}_])/gu, 'انظر'],
  [/(?<![\p{L}\p{N}_])(?:دورلي|دور\s+على)(?![\p{L}\p{N}_])/gu, 'ابحث عن'],
  [/(?<![\p{L}\p{N}_])اللي(?![\p{L}\p{N}_])/gu, 'الذي'],
  [/(?<![\p{L}\p{N}_])بتاع(?![\p{L}\p{N}_])/gu, 'الخاص بـ'],
  [/(?<![\p{L}\p{N}_])(?:بتاعة|بتاعه)(?![\p{L}\p{N}_])/gu, 'الخاصة بـ'],
  [/(?<![\p{L}\p{N}_])(?:أوي|اوي)(?![\p{L}\p{N}_])/gu, 'جداً'],
  [/(?<![\p{L}\p{N}_])(?:شوية|شويه)(?![\p{L}\p{N}_])/gu, 'قليلاً'],
  [/(?<![\p{L}\p{N}_])(?:مفيش|مافيش)(?![\p{L}\p{N}_])/gu, 'لا يوجد'],
  [/(?<![\p{L}\p{N}_])لازم(?![\p{L}\p{N}_])/gu, 'يجب'],
  [/(?<![\p{L}\p{N}_])(?:برضه|برضو)(?![\p{L}\p{N}_])/gu, 'أيضاً'],
  [/(?<![\p{L}\p{N}_])السلايد(?![\p{L}\p{N}_])/gu, 'الشريحة'],
  [/(?<![\p{L}\p{N}_])(?:البرزنتيشن|البرزينتيشن)(?![\p{L}\p{N}_])/gu, 'العرض التقديمي'],
];

export function normalizeEgyptianToMsaForMt(text: string): string {
  let out = (text || '').replace(/\s+/g, ' ').trim();
  for (const [re, replacement] of EGYPTIAN_TO_MSA_MT_MAP) {
    out = out.replace(re, replacement);
  }
  return out;
}

/**
 * Splits long multi-sentence paragraphs into bounded translation chunks (~220 chars max)
 * while protecting Scripture verse citations like "John 3:16" or "يوحنا 3:16" from being broken mid-reference.
 */
export function splitIntoTranslationChunks(text: string, maxChars = 220): string[] {
  const cleaned = (text || '').replace(/\r\n/g, '\n').trim();
  if (!cleaned) return [];

  const rawSentences = cleaned
    .split(/(?<=[.!؟?؛\n])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const chunks: string[] = [];
  let buffer = '';

  for (const sentence of rawSentences) {
    if (sentence.length > maxChars) {
      if (buffer) {
        chunks.push(buffer);
        buffer = '';
      }
      const clauses = sentence.split(/(?<=[،,;])\s+/);
      let subBuf = '';
      for (const clause of clauses) {
        if (subBuf && subBuf.length + clause.length + 1 > maxChars) {
          chunks.push(subBuf);
          subBuf = clause;
        } else {
          subBuf = subBuf ? `${subBuf} ${clause}` : clause;
        }
      }
      if (subBuf) chunks.push(subBuf);
      continue;
    }

    if (buffer && buffer.length + sentence.length + 1 > maxChars) {
      chunks.push(buffer);
      buffer = sentence;
    } else {
      buffer = buffer ? `${buffer} ${sentence}` : sentence;
    }
  }
  if (buffer) chunks.push(buffer);

  return chunks;
}

const AR_EN_BIBLICAL_POSTFIX: Array<[RegExp, string]> = [
  [/\bthe flutes\b/gi, 'the Psalms'],
  [/\bflutes\b/gi, 'Psalms'],
  [/\bpsalms\b/gi, 'Psalms'],
  [/\bgospel of (?:yahya|john)\b/gi, 'Gospel of John'],
  [/\bYahya\b/gi, 'John'],
  [/\bIssa\b/gi, 'Jesus'],
  [/\bAl-Masih\b/gi, 'Christ'],
  [/\bholy spirit\b/gi, 'Holy Spirit'],
  [/\bchanting\s+book\b/gi, 'hymn book'],
  [/\bslides?\s+board\b/gi, 'presentation screen'],
];

const EN_AR_BIBLICAL_POSTFIX: Array<[RegExp, string]> = [
  [/(?<![\p{L}\p{N}_])مزامير\s+داود(?![\p{L}\p{N}_])/gu, 'المزامير'],
  [/(?<![\p{L}\p{N}_])(?:إنجيل\s+جون|انجيل\s+جون|بشارة\s+جون)(?![\p{L}\p{N}_])/gu, 'إنجيل يوحنا'],
  [/(?<![\p{L}\p{N}_])رسالة\s+بولس\s+إلى\s+الرومان(?![\p{L}\p{N}_])/gu, 'رسالة رومية'],
  [/(?<![\p{L}\p{N}_])سفر\s+التكوينات(?![\p{L}\p{N}_])/gu, 'سفر التكوين'],
  [/(?<![\p{L}\p{N}_])الروح\s+المقدسة(?![\p{L}\p{N}_])/gu, 'الروح القدس'],
  [/(?<![\p{L}\p{N}_])أغنية\s+العبادة(?![\p{L}\p{N}_])/gu, 'ترنيمة العبادة'],
];

/**
 * Applies domain-specific Christian/Biblical/church terminology refinements to neural MT output.
 */
export function applyChurchGlossaryPostFix(
  translatedText: string,
  direction: TranslationDirection
): string {
  let out = (translatedText || '').replace(/\s+/g, ' ').trim();
  const rules = direction === 'ar-en' ? AR_EN_BIBLICAL_POSTFIX : EN_AR_BIBLICAL_POSTFIX;
  for (const [re, replacement] of rules) {
    out = out.replace(re, replacement);
  }
  return out;
}
