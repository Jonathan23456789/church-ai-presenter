import { ThinkingLevel, Type } from '@google/genai';
import { normalizeArabic, resolveBibleReference, searchBible } from './bibleService';
import { listHymns } from './hymnService';
import {
  executeWithRetryAndFallback,
  FALLBACK_ANALYZE_MODELS,
  FALLBACK_TRANSCRIBE_MODELS,
  GeminiApiError,
  getServerGeminiClient,
  PRIMARY_ANALYZE_MODEL,
  PRIMARY_TRANSCRIBE_MODEL,
} from './geminiClient';
import type {
  AIMode,
  AiRequestStatus,
  BibleTranslationCode,
  BilingualApiError,
  DirectCommandType,
  Hymn,
  IntentCategory,
} from '../src/shared/types';

export interface IntentClassificationOutput {
  intent: IntentCategory;
  command: DirectCommandType;
  confidence: number;
  reason: string;
  engineUsed: 'gemini' | 'offline';
  modelUsed?: string;
  fallbackUsed?: boolean;
  geminiWarning?: BilingualApiError;
  bibleQuery?: string;
  chapterNumber?: number;
  hymnQuery?: string;
  matchedHymn?: Hymn | null;
  matchedHymns?: Hymn[];
  stanzaTarget?: 'chorus' | number;
  searchResultIndex?: number;
  isAmbiguous?: boolean;
}

const STANZA_ORDINALS: Array<[RegExp, number]> = [
  [/(الاول|الاولي|اول|\b1\b|\bfirst\b)/, 1],
  [/(الثاني|التاني|الثانيه|التانيه|تاني|\b2\b|\bsecond\b)/, 2],
  [/(الثالث|التالت|الثالثه|التالته|تالت|\b3\b|\bthird\b)/, 3],
  [/(الرابع|الرابعه|رابع|\b4\b|\bfourth\b)/, 4],
  [/(الخامس|الخامسه|خامس|\b5\b|\bfifth\b)/, 5],
  [/(السادس|السادسه|سادس|\b6\b|\bsixth\b)/, 6],
];

export function parseStanzaTarget(normText: string): 'chorus' | number | undefined {
  if (/(القرار|قرار|\bchorus\b|\brefrain\b)/i.test(normText)) {
    return 'chorus';
  }
  const hasStanzaWord = /(المقطع|مقطع|العدد|كوبليه|الشريحه|\bverse\b|\bstanza\b|\bslide\b)/i.test(normText);
  if (!hasStanzaWord) return undefined;
  for (const [re, num] of STANZA_ORDINALS) {
    if (re.test(normText)) return num;
  }
  const digitMatch = normText.match(/\b(\d{1,2})\b/);
  if (digitMatch) return Number(digitMatch[1]);
  return undefined;
}

export async function transcribeAudioBase64(
  base64Audio: string,
  mimeType: string,
  languageHint: 'ar-EG' | 'en' | 'auto' = 'ar-EG',
  onStatus?: (status: AiRequestStatus) => void
): Promise<{ transcript: string; modelUsed: string; fallbackUsed: boolean; attempts: number }> {
  const ai = getServerGeminiClient();
  if (!ai) {
    throw new GeminiApiError({
      httpStatus: 401,
      code: 'MISSING_API_KEY',
      retryable: false,
      messageAr:
        'مفتاح Gemini API غير مُعدّ في إعدادات الخادم (Settings > Secrets). استخدم التعرف الصوتي المباشر للمتصفح أو أضف المفتاح.',
      messageEn:
        'GEMINI_API_KEY is not configured in server Settings > Secrets. Use browser speech recognition or configure the key.',
      attempts: 0,
      modelsTried: [],
    });
  }
  const langPrompt =
    languageHint === 'en'
      ? 'Transcribe this church meeting audio in English accurately. Return only the transcript text.'
      : 'Transcribe this church meeting audio accurately (it may be Egyptian Arabic, Modern Standard Arabic, Coptic hymn titles, or English). Return only the spoken transcript text with no commentary.';

  const exec = await executeWithRetryAndFallback({
    operation: 'transcribe',
    primaryModel: PRIMARY_TRANSCRIBE_MODEL,
    fallbackModels: FALLBACK_TRANSCRIBE_MODELS,
    onStatus,
    executeForModel: async (model) => {
      const response = await ai.models.generateContent({
        model,
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: mimeType || 'audio/webm',
                data: base64Audio,
              },
            },
            { text: langPrompt },
          ],
        },
      });
      return (response.text || '').trim();
    },
  });

  return {
    transcript: exec.result,
    modelUsed: exec.modelUsed,
    fallbackUsed: exec.fallbackUsed,
    attempts: exec.attempts,
  };
}

/**
 * Pure deterministic Egyptian Arabic + MSA + English context-aware rule classifier.
 * Works 100% offline and can also be unit-tested cleanly.
 */
export function classifyIntentOffline(
  transcript: string,
  recentTranscripts: string[] = []
): IntentClassificationOutput {
  const raw = (transcript || '').trim();
  const norm = normalizeArabic(raw);

  if (!norm || norm.length < 2) {
    return {
      intent: 'UNCERTAIN',
      command: 'NONE',
      confidence: 0.25,
      reason: 'Speech input was too short to classify reliably.',
      engineUsed: 'offline',
    };
  }

  // 1. Direct explicit slide/presentation commands (highest priority when unambiguous)
  const nextPatterns = [
    /(الايه التاليه|الايه اللي بعدها|السلايد التالي|الشريحه التاليه|المقطع التالي|التالي|اللي بعده|بعده)/,
    /\b(next slide|next verse|go forward|advance slide)\b/i,
  ];
  if (nextPatterns.some((re) => re.test(norm))) {
    return {
      intent: 'DIRECT_COMMAND',
      command: 'NEXT_SLIDE',
      confidence: 0.94,
      reason: 'Explicit command to advance to the next verse or slide.',
      engineUsed: 'offline',
    };
  }

  const prevPatterns = [
    /(ارجع للايه السابقه|الايه السابقه|السلايد السابق|الشريحه السابقه|المقطع السابق|ارجع لورا|السابق|اللي قبله)/,
    /\b(previous slide|previous verse|go back|last slide)\b/i,
  ];
  if (prevPatterns.some((re) => re.test(norm))) {
    return {
      intent: 'DIRECT_COMMAND',
      command: 'PREV_SLIDE',
      confidence: 0.94,
      reason: 'Explicit command to return to the previous verse or slide.',
      engineUsed: 'offline',
    };
  }

  if (/(شاشه سودا|شاشه سوداء|\bblack screen\b)/i.test(norm)) {
    return {
      intent: 'DIRECT_COMMAND',
      command: 'BLACK_SCREEN',
      confidence: 0.95,
      reason: 'Explicit command to toggle black screen.',
      engineUsed: 'offline',
    };
  }

  if (/(اخفي الشاشه|اخف الشاشه|اوقف العرض|اقفل العرض|وقف العرض|\bstop presentation\b|\bhide screen\b)/i.test(norm)) {
    return {
      intent: 'DIRECT_COMMAND',
      command: /اوقف|اقفل|وقف|stop/i.test(norm) ? 'STOP_PRESENTATION' : 'HIDE_SCREEN',
      confidence: 0.93,
      reason: 'Explicit command to stop or hide presentation screen.',
      engineUsed: 'offline',
    };
  }

  if (/(ابدا العرض|شغل العرض|اظهر الشاشه|\bstart presentation\b|\bshow screen\b)/i.test(norm)) {
    return {
      intent: 'DIRECT_COMMAND',
      command: 'START_PRESENTATION',
      confidence: 0.93,
      reason: 'Explicit command to start or reveal presentation screen.',
      engineUsed: 'offline',
    };
  }

  // Check "اعرض المقطع الثاني" / "المقطع التاني" / "اعرض القرار" / "show verse 2"
  const stanzaTarget = parseStanzaTarget(norm);
  const hasBibleCue =
    /(انجيل|سفر|رساله|اصحاح|الاصحاح|مزمور|ايه|الايه|\bchapter\b|\bpsalm\b|\bbible\b)/i.test(norm) ||
    Boolean(resolveBibleReference(raw));
  const hasHymnCue =
    /(ترنيمه|نرنم|نصلي بترنيمه|رتلوا|افتح ترنيمه|اعرض ترنيمه|شغل ترنيمه|تسبيحه|تسبحه|لحن|هات ترنيمه|\bhymn\b|\bsing\b|\bworship song\b)/i.test(
      norm
    );

  if (stanzaTarget !== undefined && !hasHymnCue && !hasBibleCue) {
    return {
      intent: 'DIRECT_COMMAND',
      command: 'GOTO_STANZA',
      confidence: 0.93,
      reason:
        stanzaTarget === 'chorus'
          ? 'Explicit command to jump to the hymn chorus.'
          : `Explicit command to display stanza #${stanzaTarget}.`,
      engineUsed: 'offline',
      stanzaTarget,
    };
  }

  // Check "اعرض الاية" / "show the verse" (referring to pending or current)
  if (/^(اعرض الايه|اعرضها|عرض الايه|show the verse|show verse)$/i.test(norm)) {
    return {
      intent: 'DIRECT_COMMAND',
      command: 'SHOW_VERSE',
      confidence: 0.91,
      reason: 'Explicit command to display the referenced or active verse.',
      engineUsed: 'offline',
      bibleQuery: recentTranscripts.slice(-2).join(' '),
    };
  }

  // Check "اعرض الإصحاح الثالث" (chapter command using context or explicit chapter)
  const chapterCmdMatch = norm.match(/(?:اعرض|افتح)\s+(?:الاصحاح|اصحاح|chapter)\s+(.+)/i);
  if (chapterCmdMatch && !resolveBibleReference(norm)) {
    return {
      intent: 'DIRECT_COMMAND',
      command: 'OPEN_CHAPTER',
      confidence: 0.87,
      reason: 'Explicit command to open a specific chapter in the current book.',
      engineUsed: 'offline',
      bibleQuery: raw,
    };
  }

  // 1b. Universal Hymn Finder explicit commands: show search result / save hymn / multi-source search
  const showResultMatch =
    norm.match(/(?:اعرض|افتح|شغل)\s+(?:النتيجه|نتيجه)\s*(الاولي|الاول|التانيه|الثانيه|التالته|الثالثه|الرابعه|\d+)/i) ||
    norm.match(/\b(?:show|open|present)\s+(?:the\s+)?(first|1st|second|2nd|third|3rd|fourth|4th|\d+)\s+(?:search\s+)?result\b/i);
  if (
    showResultMatch ||
    /^(اعرض الترنيمه علي الشاشه|اعرضها علي الشاشه|present this hymn on screen|present the hymn)$/i.test(norm)
  ) {
    let idx = 1;
    const token = (showResultMatch?.[1] || '').toLowerCase();
    if (/التانيه|الثانيه|second|2/.test(token)) idx = 2;
    else if (/التالته|الثالثه|third|3/.test(token)) idx = 3;
    else if (/الرابعه|fourth|4/.test(token)) idx = 4;
    else if (/^\d+$/.test(token)) idx = Math.max(1, Number(token));

    return {
      intent: 'DIRECT_COMMAND',
      command: 'SHOW_SEARCH_RESULT',
      confidence: 0.94,
      reason: `Explicit command to display Universal Search result #${idx} on the presentation screen.`,
      engineUsed: 'offline',
      searchResultIndex: idx,
    };
  }

  if (
    /(احفظ الترنيمه في مكتبتي|احفظ الترنيمه|احفظها في المكتبه|\bsave hymn to library\b|\bsave this hymn\b|\bsave the hymn\b)/i.test(
      norm
    )
  ) {
    return {
      intent: 'DIRECT_COMMAND',
      command: 'SAVE_ACTIVE_HYMN',
      confidence: 0.94,
      reason: 'Explicit command to save the active hymn to the local SQLite library.',
      engineUsed: 'offline',
    };
  }

  // 2. Check hymn lyric search ("ابحث عن ترنيمة فيها كلمة يسوع") vs explicit Universal Search ("هات ترنيمة ليك وحدك")
  const lyricSearchMatch = norm.match(
    /(?:ابحث عن ترنيمه|دور علي ترنيمه|ترنيمه)\s+(?:فيها|تحتوي علي|تحتوي|بتقول|بها|كلماتها)\s*(?:كلمه|كلمات|عباره)?\s+(.+)/i
  ) || norm.match(/(?:search hymn|find hymn)\s+(?:with|containing|lyrics)\s+(.+)/i);

  if (lyricSearchMatch) {
    const phrase = lyricSearchMatch[1].trim();
    const matches = listHymns({ q: phrase, limit: 5 });
    return {
      intent: 'HYMN_REQUEST',
      command: matches.length === 0 ? 'UNIVERSAL_SEARCH' : 'NONE',
      confidence: matches.length === 1 ? 0.88 : matches.length > 1 ? 0.78 : 0.72,
      reason:
        matches.length === 0
          ? `No stored hymn matched "${phrase}" — searching online & multi-source hymn libraries.`
          : matches.length === 1
          ? `Found 1 hymn containing "${phrase}": "${matches[0].title}". Awaiting confirmation.`
          : `Found ${matches.length} hymns matching "${phrase}". Confirmation required before displaying.`,
      engineUsed: 'offline',
      hymnQuery: phrase,
      matchedHymn: matches[0] || null,
      matchedHymns: matches,
      isAmbiguous: matches.length !== 1,
    };
  }

  const universalSearchTrigger =
    norm.match(
      /^(?:هات الترنيمه اللي فيها|هات ترنيمه عن|هات ترنيمه|دور علي ترنيمه|ابحث عن ترنيمه|ابحث بكلمات)\s+(.+)/i
    ) ||
    norm.match(
      /^(?:find the hymn that starts with|find a hymn about|search for a hymn about|search for a hymn|find hymn)\s+(.+)/i
    );

  if (universalSearchTrigger) {
    const queryText = (universalSearchTrigger[1] || raw).trim();
    return {
      intent: 'HYMN_REQUEST',
      command: 'UNIVERSAL_SEARCH',
      confidence: 0.91,
      reason: `Explicit Universal Hymn Finder search for "${queryText}" across local & online hymn sources.`,
      engineUsed: 'offline',
      hymnQuery: raw,
      isAmbiguous: true,
    };
  }

  const allHymns = listHymns();
  const scoredHymns: Array<{ hymn: Hymn; score: number }> = [];
  const cleanedCueText = norm
    .replace(
      /(خلونا نصلي بترنيمه|نصلي بترنيمه|اعرض ترنيمه|افتح ترنيمه|شغل ترنيمه|هات ترنيمه|نرنم ترنيمه|ترنيمه|المقطع الاول|المقطع الثاني|المقطع التاني|المقطع الثالث|القرار)/g,
      ' '
    )
    .replace(/\s+/g, ' ')
    .trim();

  for (const h of allHymns) {
    const candidatesTitles = [h.title, h.title_ar || '', h.title_en || '', h.title_cop || '']
      .map((t) => normalizeArabic(t).replace(/\(.*?\)/g, '').trim())
      .filter((t) => t.length >= 2);

    let score = 0;
    for (const hTitleClean of candidatesTitles) {
      if (cleanedCueText && (hTitleClean === cleanedCueText || norm.includes(hTitleClean))) {
        score = Math.max(score, hTitleClean === cleanedCueText ? 0.98 : 0.93);
      } else if (cleanedCueText.length >= 3) {
        const words = hTitleClean.split(' ').filter((w) => w.length >= 2);
        const qWords = cleanedCueText.split(' ').filter((w) => w.length >= 2);
        if (words.length > 0 && qWords.length > 0) {
          const hits = qWords.filter((w) => words.includes(w) || hTitleClean.includes(w)).length;
          const ratio = hits / Math.max(words.length, qWords.length);
          if (hits >= Math.min(2, qWords.length) && ratio >= 0.45) {
            score = Math.max(score, 0.72 + ratio * 0.2);
          }
        }
      }
    }

    // Check first lines / full lyrics if cue phrase is present
    if (score < 0.85) {
      const searchTarget = cleanedCueText.length >= 4 ? cleanedCueText : norm;
      for (const s of h.slides || []) {
        const slideNorm = normalizeArabic(`${s.text_primary} ${s.text_secondary || ''}`);
        const firstLine = normalizeArabic(s.text_primary.split('\n')[0] || '');
        if (firstLine.length >= 8 && searchTarget.includes(firstLine.slice(0, Math.min(18, firstLine.length)))) {
          score = Math.max(score, 0.89);
        } else if (cleanedCueText.length >= 4 && slideNorm.includes(cleanedCueText)) {
          score = Math.max(score, 0.82);
        }
      }
    }

    if (score > 0.65) {
      scoredHymns.push({ hymn: h, score });
    }
  }

  scoredHymns.sort((a, b) => b.score - a.score);
  const topScore = scoredHymns[0]?.score || 0;
  const nearTop = scoredHymns.filter((x) => x.score >= Math.max(0.72, topScore - 0.12)).map((x) => x.hymn);
  const bestHymn = scoredHymns[0]?.hymn || null;
  const ambiguousHymnMatch = nearTop.length > 1 || (bestHymn !== null && topScore < 0.9);

  if (hasHymnCue) {
    const isDirectHymnCmd = /(افتح ترنيمه|اعرض ترنيمه|شغل ترنيمه|\bopen hymn\b|\bshow hymn\b)/i.test(norm);
    return {
      intent: isDirectHymnCmd && !ambiguousHymnMatch && bestHymn ? 'DIRECT_COMMAND' : 'HYMN_REQUEST',
      command: isDirectHymnCmd && !ambiguousHymnMatch && bestHymn ? 'OPEN_HYMN' : 'NONE',
      confidence: bestHymn ? topScore : 0.68,
      reason: !bestHymn
        ? 'Speaker requested a hymn, but no matching hymn was found in the library.'
        : ambiguousHymnMatch
        ? `Multiple or partial hymn matches found for "${bestHymn.title}" — confirmation required before displaying.`
        : `Matched hymn request for "${bestHymn.title}".`,
      engineUsed: 'offline',
      hymnQuery: cleanedCueText || raw,
      matchedHymn: bestHymn,
      matchedHymns: nearTop.slice(0, 5),
      stanzaTarget,
      isAmbiguous: ambiguousHymnMatch || !bestHymn,
    };
  }

  // 3. Check explicit Bible reference cues vs preaching quotation!
  const parsedRef = resolveBibleReference(raw);
  const hasExplicitOpenCue =
    /(افتحوا|افتح|نفتح|اقراوا|تعالوا نقرا|بصوا في|انظروا|اعرض|هات|شاهد|في رساله|في انجيل|في سفر|في مزمور|\bturn to\b|\bopen\b|\bread from\b|\bgo to\b)/i.test(
      norm
    );
  const hasPreachingDiscourse =
    /(لان |هكذا |كما يقول |يقول الكتاب|المسيح |الخلاص |الايمان |يا احبائي|يا اخوتي|بنفهم من|معنى كده|يعني ايه|في حياتنا|for god so|the bible says|think about)/i.test(
      norm
    );

  if (parsedRef) {
    const isDirectOpenBook = /(افتح انجيل|افتح سفر|افتح رساله|\bopen the book\b)/i.test(norm) && !/\d/.test(norm);
    if (isDirectOpenBook) {
      return {
        intent: 'DIRECT_COMMAND',
        command: 'OPEN_BOOK',
        confidence: 0.9,
        reason: `Explicit command to open ${parsedRef.book.name_en} (${parsedRef.book.name_ar}).`,
        engineUsed: 'offline',
        bibleQuery: raw,
      };
    }
    return {
      intent: 'BIBLE_REFERENCE',
      command: hasExplicitOpenCue ? 'SHOW_VERSE' : 'NONE',
      confidence: hasExplicitOpenCue ? 0.93 : 0.82,
      reason: hasExplicitOpenCue
        ? `Speaker explicitly asked to turn to ${parsedRef.book.name_en} ${parsedRef.chapter}:${parsedRef.verseStart}.`
        : `Detected scripture reference ${parsedRef.book.name_en} ${parsedRef.chapter}:${parsedRef.verseStart}.`,
      engineUsed: 'offline',
      bibleQuery: raw,
    };
  }

  // 4. Detect sermon quotation (Preaching) — e.g. quoting John 3:16 verbatim without citing a reference!
  const quotedWords = norm.split(' ').filter((w) => w.length >= 3);
  if (hasPreachingDiscourse || quotedWords.length >= 5) {
    // Check if the utterance strongly quotes a Bible verse while preaching
    const svdHits = searchBible(raw, 'SVD', 3).verses;
    const webHits = svdHits.length === 0 ? searchBible(raw, 'WEB', 3).verses : [];
    const hit = svdHits[0] || webHits[0];

    if (hit && !hasExplicitOpenCue) {
      return {
        intent: 'PREACHING',
        command: 'NONE',
        confidence: 0.89,
        reason: `Preaching discourse quoting/alluding to ${hit.book_code} ${hit.chapter}:${hit.verse} — held safely without interrupting the screen.`,
        engineUsed: 'offline',
        bibleQuery: `${hit.book_code} ${hit.chapter}:${hit.verse}`,
      };
    }

    if (hasPreachingDiscourse) {
      return {
        intent: 'PREACHING',
        command: 'NONE',
        confidence: 0.86,
        reason: 'Sermon / preaching speech detected; no presentation change triggered.',
        engineUsed: 'offline',
      };
    }
  }

  // 5. General church conversation / greetings
  const generalPatterns = [
    /(مساء الخير|صباح الخير|اهلا بكم|ازيكم|عاملين ايه|اخباركم|اعلانات الكنيسه|الاجتماع الجاي|بعد الاجتماع|ربنا يبارككم|كل سنه وانتم طيبين)/,
    /\b(good morning|good evening|welcome everyone|announcements|how are you|god bless you)\b/i,
  ];
  if (generalPatterns.some((re) => re.test(norm))) {
    return {
      intent: 'GENERAL_SPEECH',
      command: 'NONE',
      confidence: 0.9,
      reason: 'General greeting or church conversation; no presentation action needed.',
      engineUsed: 'offline',
    };
  }

  // 6. Uncertain fallback
  return {
    intent: 'UNCERTAIN',
    command: 'NONE',
    confidence: 0.45,
    reason: 'Utterance intent is ambiguous; awaiting operator confirmation.',
    engineUsed: 'offline',
  };
}

/**
 * Hybrid / Gemini-powered context-aware Egyptian Arabic + English intent classification.
 */
export async function analyzeUtterance(params: {
  transcript: string;
  aiMode: AIMode;
  translation: BibleTranslationCode;
  recentTranscripts?: string[];
  currentContextTitle?: string;
  onStatus?: (status: AiRequestStatus) => void;
}): Promise<IntentClassificationOutput> {
  const { transcript, aiMode, recentTranscripts = [], currentContextTitle = '', onStatus } = params;
  const offlineResult = classifyIntentOffline(transcript, recentTranscripts);

  if (aiMode === 'offline') {
    return offlineResult;
  }

  const ai = getServerGeminiClient();
  if (!ai) {
    if (aiMode === 'gemini') {
      throw new GeminiApiError({
        httpStatus: 401,
        code: 'MISSING_API_KEY',
        retryable: false,
        messageAr:
          'مفتاح Gemini API غير مُعدّ في إعدادات الخادم (Settings > Secrets). يمكنك التحويل إلى الوضع المحلي (Offline) بدون فقدان بياناتك.',
        messageEn:
          'GEMINI_API_KEY is missing in server Settings > Secrets. You can switch AI Mode to Offline Local Engine without losing your input.',
        attempts: 0,
        modelsTried: [],
      });
    }
    // In hybrid mode when offline/no key, return local offline classification
    return offlineResult;
  }

  const hymnsSample = listHymns()
    .slice(0, 30)
    .map((h) => `${h.id}:${h.title}`)
    .join(' | ');

  const systemInstruction = `You are the context-aware AI assistant for "Church AI Presenter" used in an Egyptian evangelical church.
Your job is to classify live spoken utterances (Egyptian Arabic, Modern Standard Arabic, or English) into exactly one intent:
- PREACHING: The speaker is preaching, teaching, explaining, or quoting Scripture naturally inside a sermon (e.g. "لأن الله هكذا أحب العالم حتى بذل ابنه الوحيد...") WITHOUT asking the operator or congregation to open/display it. Never auto-present on PREACHING.
- BIBLE_REFERENCE: The speaker explicitly cites or asks people to open a Bible passage (e.g. "افتحوا إنجيل يوحنا الإصحاح الثالث والعدد السادس عشر", "نفتح مزمور 23", "Turn to Romans 8:28").
- HYMN_REQUEST: The speaker asks to sing or pray with a hymn (e.g. "خلونا نصلي بترنيمة عجيبة نعمة ربي").
- DIRECT_COMMAND: Explicit operator/speaker presentation control ("اعرض الآية", "الآية التالية", "ارجع للآية السابقة", "افتح ترنيمة...", "ابدأ العرض", "أوقف العرض", "اخفِ الشاشة", "شاشة سوداء", "افتح إنجيل يوحنا", "اعرض الإصحاح الثالث", "Next slide", "Previous slide", "Show the verse").
- GENERAL_SPEECH: Ordinary conversation, greetings, announcements.
- UNCERTAIN: Ambiguous or incomplete speech where confirmation is required.

Return structured JSON matching the schema. If a Bible reference is mentioned or quoted, provide normalized English/Arabic query in bibleQuery (e.g. "John 3:16"). If a hymn is mentioned, provide hymnTitleQuery.`;

  const prompt = `Recent speech context: ${recentTranscripts.slice(-4).join(' || ') || 'None'}
Currently displayed item: ${currentContextTitle || 'None'}
Available hymn titles sample: ${hymnsSample}
Local heuristic hint: ${offlineResult.intent} (${offlineResult.reason})

New spoken utterance:
"""${transcript}"""`;

  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      intent: {
        type: Type.STRING,
        description:
          'One of PREACHING, BIBLE_REFERENCE, HYMN_REQUEST, DIRECT_COMMAND, GENERAL_SPEECH, UNCERTAIN',
      },
      command: {
        type: Type.STRING,
        description:
          'One of SHOW_VERSE, NEXT_SLIDE, PREV_SLIDE, OPEN_HYMN, START_PRESENTATION, STOP_PRESENTATION, HIDE_SCREEN, SHOW_SCREEN, BLACK_SCREEN, OPEN_BOOK, OPEN_CHAPTER, UNIVERSAL_SEARCH, SHOW_SEARCH_RESULT, SAVE_ACTIVE_HYMN, NONE',
      },
      confidence: {
        type: Type.NUMBER,
        description: 'Confidence score between 0.0 and 1.0',
      },
      reason: {
        type: Type.STRING,
        description: 'Concise explanation of why this intent was chosen based on sermon context',
      },
      bibleQuery: {
        type: Type.STRING,
        description: 'Normalized Bible reference if detected, e.g. John 3:16 or Psalm 23',
      },
      hymnTitleQuery: {
        type: Type.STRING,
        description: 'Hymn title or lyric phrase if a hymn was requested',
      },
    },
    required: ['intent', 'command', 'confidence', 'reason'],
  };

  let execResult: {
    result: { text?: string };
    modelUsed: string;
    fallbackUsed: boolean;
  };

  try {
    execResult = await executeWithRetryAndFallback({
      operation: 'analyze',
      primaryModel: PRIMARY_ANALYZE_MODEL,
      fallbackModels: FALLBACK_ANALYZE_MODELS,
      onStatus,
      executeForModel: async (model) => {
        const supportsLowThinking = model === 'gemini-4-hydrogen';
        return ai.models.generateContent({
          model,
          contents: prompt,
          config: {
            systemInstruction,
            ...(supportsLowThinking
              ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
              : {}),
            responseMimeType: 'application/json',
            responseSchema,
          },
        });
      },
    });
  } catch (err) {
    if (aiMode === 'hybrid' && err instanceof GeminiApiError) {
      return {
        ...offlineResult,
        geminiWarning: err.toPayload(),
      };
    }
    throw err;
  }

  let parsed: {
    intent?: IntentCategory;
    command?: DirectCommandType;
    confidence?: number;
    reason?: string;
    bibleQuery?: string;
    hymnTitleQuery?: string;
  } = {};

  try {
    parsed = JSON.parse((execResult.result.text || '{}').trim());
  } catch {
    parsed = {};
  }

  const validIntents: IntentCategory[] = [
    'PREACHING',
    'BIBLE_REFERENCE',
    'HYMN_REQUEST',
    'DIRECT_COMMAND',
    'GENERAL_SPEECH',
    'UNCERTAIN',
  ];
  const intent = validIntents.includes(parsed.intent as IntentCategory)
    ? (parsed.intent as IntentCategory)
    : offlineResult.intent;
  const command = parsed.command || offlineResult.command;
  const confidence =
    typeof parsed.confidence === 'number'
      ? Math.max(0, Math.min(1, parsed.confidence))
      : offlineResult.confidence;

  let matchedHymn = offlineResult.matchedHymn || null;
  let matchedHymns = offlineResult.matchedHymns || (matchedHymn ? [matchedHymn] : []);
  if (!matchedHymn && parsed.hymnTitleQuery) {
    const hits = listHymns({ q: parsed.hymnTitleQuery, limit: 5 });
    matchedHymn = hits[0] || null;
    matchedHymns = hits;
  }

  // Preserve explicit deterministic Universal Finder / result / save commands unless Gemini flagged PREACHING
  const finalCommand =
    intent !== 'PREACHING' &&
    (offlineResult.command === 'UNIVERSAL_SEARCH' ||
      offlineResult.command === 'SHOW_SEARCH_RESULT' ||
      offlineResult.command === 'SAVE_ACTIVE_HYMN')
      ? offlineResult.command
      : command;

  return {
    intent,
    command: finalCommand,
    confidence,
    reason: parsed.reason || offlineResult.reason,
    engineUsed: 'gemini',
    modelUsed: execResult.modelUsed,
    fallbackUsed: execResult.fallbackUsed,
    bibleQuery: parsed.bibleQuery || offlineResult.bibleQuery,
    hymnQuery: parsed.hymnTitleQuery || offlineResult.hymnQuery,
    matchedHymn,
    matchedHymns,
    stanzaTarget: offlineResult.stanzaTarget,
    searchResultIndex: offlineResult.searchResultIndex,
    isAmbiguous: offlineResult.isAmbiguous || matchedHymns.length > 1,
  };
}
