import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import { getDb } from './db';
import { normalizeArabic } from './bibleService';
import { computeHymnInputContentHash, createHymn, listHymns } from './hymnService';
import {
  getAudioTracksForHymnIds,
  getSimilarHymns,
  hymnToUniversalResult,
  recordSearchHistory,
  smartSearchLocalHymns,
} from './hymnSearchEngine';
import { ensureSeededHymnAudioIndexed } from './audioRecognitionService';
import { splitHymnTextToSlides } from './verseviewImporter';
import type {
  Hymn,
  HymnSlide,
  MissingHymnRequest,
  ProviderStatusInfo,
  UniversalHymnResult,
  UniversalSearchResponse,
} from '../src/shared/types';

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
const REQUEST_TIMEOUT_MS = 7500;
const CACHE_TTL_HOURS = 6;

type ProgressCallback = (provider: ProviderStatusInfo) => void;

const TOPIC_MAP: Array<{ keys: string[]; ar: string[]; en: string[]; cop?: string[] }> = [
  { keys: ['love', 'محبة', 'محبه', 'حب', 'الحب'], ar: ['محبة', 'حب'], en: ['love', 'charity'] },
  { keys: ['hope', 'رجاء', 'أمل', 'امل'], ar: ['رجاء', 'امل'], en: ['hope', 'trust'] },
  {
    keys: ['forgiveness', 'forgive', 'غفران', 'مغفرة', 'مغفره', 'توبة'],
    ar: ['غفران', 'مغفرة', 'توبة'],
    en: ['forgiveness', 'mercy', 'pardon'],
  },
  {
    keys: ['salvation', 'save', 'خلاص', 'فداء', 'نجاة'],
    ar: ['خلاص', 'فداء'],
    en: ['salvation', 'redeemer', 'saved'],
  },
  {
    keys: ['cross', 'صليب', 'الصليب', 'جلجثة'],
    ar: ['صليب', 'الصليب'],
    en: ['cross', 'calvary'],
    cop: ['stavros', 'cross'],
  },
  { keys: ['jesus', 'christ', 'يسوع', 'المسيح'], ar: ['يسوع', 'المسيح'], en: ['jesus', 'christ'] },
  {
    keys: ['worship', 'praise', 'تسبيح', 'عبادة', 'عباده', 'سجود', 'تمجيد'],
    ar: ['تسبيح', 'عبادة', 'سجود'],
    en: ['worship', 'praise', 'adoration'],
  },
  { keys: ['grace', 'نعمة', 'نعمه'], ar: ['نعمة'], en: ['grace'] },
  { keys: ['peace', 'سلام'], ar: ['سلام'], en: ['peace'] },
  { keys: ['holy', 'قدوس', 'قداسة'], ar: ['قدوس'], en: ['holy'], cop: ['agios', 'holy'] },
];

const PHONETIC_HINTS: Array<[RegExp, string]> = [
  [/\b(lik|leek)\s+wahdak\b/i, 'ليك وحدك'],
  [/\bwahdak\b/i, 'وحدك'],
  [/\bya\s+rab\b/i, 'يا رب'],
  [/\byasou|yasoa|yaso3\b/i, 'يسوع'],
  [/\bsalib|saleeb\b/i, 'صليب'],
  [/\bagios\b/i, 'أجيوس قدوس'],
  [/\beporo\b/i, 'إبؤرو يا ملك السلام'],
  [/\btishori|ti\s*shori\b/i, 'تي شوري'],
  [/\bten\s*ou\s*osht\b/i, 'تين أو أوشت'],
];

function decodeHtmlEntities(str: string): string {
  return (str || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#039;|&#39;|&rsquo;|&lsquo;/g, "'")
    .replace(/&ldquo;|&rdquo;/g, '"')
    .replace(/&nbsp;/g, ' ')
    .replace(/&middot;/g, '·')
    .replace(/&mdash;/g, '—')
    .replace(/&ndash;/g, '–')
    .replace(/&#(\d+);/g, (_m, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => String.fromCharCode(parseInt(hex, 16)));
}

function stripTags(html: string): string {
  return decodeHtmlEntities(
    (html || '')
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|li|h[1-6]|tr)>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
  )
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function cleanSearchQuery(raw: string): string {
  return (raw || '')
    .replace(
      /^(شغل\s+ترنيمة|شغل\s+ترنيمه|شغل\s+الترنيمة|هات\s+ترنيمة\s+عن|هات\s+ترنيمة|هات\s+الترنيمة\s+اللي\s+فيها|هات\s+الترنيمة|دور\s+علي\s+ترنيمة|دور\s+على\s+ترنيمة|دور\s+على\s+ترنيمه|ابحث\s+عن\s+ترنيمة\s+فيها\s+كلمة|ابحث\s+عن\s+ترنيمة|ابحث\s+عن\s+ترنيمه|ابحث\s+بكلمات|ترنيمة\s+عن|find\s+the\s+hymn\s+that\s+starts\s+with|find\s+a\s+hymn\s+about|search\s+for\s+a\s+hymn\s+about|search\s+for\s+a\s+hymn|find\s+hymn|play\s+hymn)\s*/i,
      ''
    )
    .replace(/^(عن|about)\s+/i, '')
    .replace(/(باللغة القبطية|بالقبطي|بالعربي|بالإنجليزية|أونلاين|اونلاين|in coptic|in arabic|in english|online)$/i, '')
    .replace(/[؟?!."«»']/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildSearchVariants(rawQuery: string): {
  cleaned: string;
  normalized: string;
  variants: string[];
  topicTerms: string[];
  wantCoptic: boolean;
} {
  const wantCoptic = /(قبط|coptic|قبطي|قبطية|قبطيه)/i.test(rawQuery);
  const cleaned = cleanSearchQuery(rawQuery) || rawQuery.trim();
  const normalized = normalizeArabic(cleaned);
  const variants = new Set<string>([cleaned]);

  if (normalized && normalized !== cleaned) variants.add(normalized);

  // Common Egyptian Arabic & worship hymn spelling variants
  if (cleaned.includes('ليك')) variants.add(cleaned.replace(/ليك/g, 'لك'));
  if (cleaned.includes('لك ')) variants.add(cleaned.replace(/لك /g, 'ليك '));
  if (cleaned.includes('اللي ')) variants.add(cleaned.replace(/اللي /g, 'الذي '));
  if (cleaned.includes('علشان')) variants.add(cleaned.replace(/علشان/g, 'لأجل'));
  if (cleaned.includes('يا رب')) variants.add(cleaned.replace(/يا رب/g, 'يارب'));
  if (cleaned.includes('يارب')) variants.add(cleaned.replace(/يارب/g, 'يا رب'));
  if (/(?:^|\s)نفس(?=\s|$)/.test(cleaned)) variants.add(cleaned.replace(/(^|\s)نفس(?=\s|$)/g, '$1نفسي'));
  if (/نفسي/.test(cleaned)) variants.add(cleaned.replace(/نفسي/g, 'نفس'));
  if (/^بارك(?=\s|$)/.test(cleaned)) variants.add(cleaned.replace(/^بارك(?=\s|$)/, 'باركي'));
  if (/^باركي(?=\s|$)/.test(cleaned)) variants.add(cleaned.replace(/^باركي(?=\s|$)/, 'بارك'));

  // Phonetic Latin -> Arabic hints
  for (const [re, ar] of PHONETIC_HINTS) {
    if (re.test(cleaned)) variants.add(ar);
  }

  // Topic synonyms
  const topicTerms = new Set<string>();
  const lower = cleaned.toLowerCase();
  for (const entry of TOPIC_MAP) {
    if (entry.keys.some((k) => lower.includes(k) || normalized.includes(normalizeArabic(k)))) {
      entry.ar.forEach((t) => topicTerms.add(t));
      entry.en.forEach((t) => topicTerms.add(t));
      if (wantCoptic && entry.cop) entry.cop.forEach((t) => topicTerms.add(t));
    }
  }

  return {
    cleaned,
    normalized,
    variants: Array.from(variants).filter(Boolean),
    topicTerms: Array.from(topicTerms),
    wantCoptic,
  };
}

function isIpPrivateOrReserved(ip: string): boolean {
  const clean = (ip || '').replace(/^\[|\]$/g, '').split('%')[0].toLowerCase();
  if (!net.isIP(clean)) return true;
  if (net.isIPv4(clean)) {
    const parts = clean.split('.').map(Number);
    const [a, b] = parts;
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true; // Multicast & reserved
    return false;
  }
  // Unwrap IPv4-mapped IPv6 dotted (::ffff:127.0.0.1) or compact hex (::ffff:7f00:1)
  if (clean.startsWith('::ffff:')) {
    const tail = clean.slice('::ffff:'.length);
    if (net.isIPv4(tail)) {
      return isIpPrivateOrReserved(tail);
    }
    const hexMatch = tail.match(/^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (hexMatch) {
      const hi = parseInt(hexMatch[1], 16);
      const lo = parseInt(hexMatch[2], 16);
      const v4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
      return isIpPrivateOrReserved(v4);
    }
    return true;
  }
  return (
    clean === '::1' ||
    clean === '::' ||
    clean.startsWith('fc') ||
    clean.startsWith('fd') ||
    clean.startsWith('fe80:') ||
    clean.startsWith('ff')
  );
}

export async function assertSafePublicHttpUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Invalid URL format');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Only http:// and https:// URLs are permitted');
  }
  if (parsed.username || parsed.password) {
    throw new Error('URLs with embedded credentials are not allowed');
  }
  if (parsed.port && parsed.port !== '80' && parsed.port !== '443') {
    throw new Error('Only standard HTTP/HTTPS ports (80, 443) are allowed');
  }
  const host = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal'
  ) {
    throw new Error('Access to local or internal network hosts is blocked');
  }
  if (net.isIP(host)) {
    if (isIpPrivateOrReserved(host)) {
      throw new Error('Access to private or loopback IP addresses is blocked');
    }
    return parsed;
  }
  const resolved = await dns.lookup(host, { all: true });
  if (!resolved.length || resolved.some((r) => isIpPrivateOrReserved(r.address))) {
    throw new Error('Target hostname resolves to a restricted private or loopback IP');
  }
  return parsed;
}

async function fetchText(url: string, timeoutMs = REQUEST_TIMEOUT_MS): Promise<{ status: number; text: string }> {
  let currentUrl = url;
  for (let hop = 0; hop < 5; hop++) {
    await assertSafePublicHttpUrl(currentUrl);
    const res = await fetch(currentUrl, {
      redirect: 'manual',
      headers: {
        'User-Agent': USER_AGENT,
        'Accept-Language': 'ar-EG,ar;q=0.9,en-US;q=0.8,en;q=0.7',
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location) {
        return { status: res.status, text: '' };
      }
      currentUrl = new URL(location, currentUrl).toString();
      continue;
    }
    const text = await res.text();
    return { status: res.status, text };
  }
  throw new Error('Too many HTTP redirects');
}

// --- Provider 1: Local SQLite, Smart Fuzzy Search & Audio Library ---
async function searchLocalProvider(
  variants: string[],
  langFilter: string,
  wantCoptic: boolean
): Promise<{ status: ProviderStatusInfo; results: UniversalHymnResult[] }> {
  const start = Date.now();
  ensureSeededHymnAudioIndexed();
  const bestHitById = new Map<number, ReturnType<typeof smartSearchLocalHymns>[number]>();

  for (const term of variants) {
    const hits = smartSearchLocalHymns({
      query: term,
      language: wantCoptic ? 'cop' : langFilter !== 'all' ? langFilter : undefined,
      limit: 12,
    });
    for (const hit of hits) {
      const prev = bestHitById.get(hit.hymn.id);
      if (!prev || hit.score > prev.score) {
        bestHitById.set(hit.hymn.id, hit);
      }
    }
  }

  // Fallback without language filter if topic/Coptic returned empty
  if (bestHitById.size === 0) {
    for (const term of variants) {
      for (const hit of smartSearchLocalHymns({ query: term, limit: 8 })) {
        const prev = bestHitById.get(hit.hymn.id);
        if (!prev || hit.score > prev.score) {
          bestHitById.set(hit.hymn.id, hit);
        }
      }
    }
  }

  const ranked = Array.from(bestHitById.values()).sort((a, b) => b.score - a.score);
  const results: UniversalHymnResult[] = ranked.map((hit) =>
    hymnToUniversalResult(
      hit.hymn,
      Math.max(0.45, Math.min(0.99, hit.score / 100)),
      hit.audioTracks,
      hit.matchReason
    )
  );

  return {
    status: {
      providerId: 'local_sqlite',
      providerName: 'Local SQLite & Audio DB',
      status: 'ok',
      resultCount: results.length,
      latencyMs: Date.now() - start,
      message: 'Offline-ready local & imported VerseVIEW database + audio profiles',
    },
    results,
  };
}

// --- Provider 2: St-Takla.org Arabic & Coptic Hymns ---
async function searchStTaklaProvider(query: string): Promise<{ status: ProviderStatusInfo; results: UniversalHymnResult[] }> {
  const start = Date.now();
  try {
    const searchUrl = `https://st-takla.org/songs-lyrics/search?q=${encodeURIComponent(query)}`;
    const { status, text } = await fetchText(searchUrl);
    if (status >= 400) {
      return {
        status: {
          providerId: 'st_takla',
          providerName: 'St-Takla.org (Arabic / Coptic)',
          status: status === 403 || status === 429 ? 'restricted' : 'error',
          resultCount: 0,
          latencyMs: Date.now() - start,
          message: `HTTP ${status}`,
        },
        results: [],
      };
    }

    const matches: UniversalHymnResult[] = [];
    const seenUrls = new Set<string>();
    const linkRegex = /<a[^>]+href=["'](\/lyrics\/ar\/songs\/[^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
    let m: RegExpExecArray | null;
    while ((m = linkRegex.exec(text)) !== null && matches.length < 10) {
      const relUrl = m[1];
      if (seenUrls.has(relUrl) || relUrl.includes('/subject/')) continue;
      seenUrls.add(relUrl);

      const rawText = stripTags(m[2]).replace(/^\d+\s+/, '').trim();
      if (!rawText) continue;
      const lines = rawText.split(/\s*·\s*|\n/).filter(Boolean);
      const title = lines[0] || rawText.slice(0, 60);
      const snippet = lines.slice(1).join(' · ') || rawText;
      const isAr = /[\u0600-\u06FF]/.test(`${title} ${snippet}`);

      matches.push({
        id: `sttakla-${crypto.createHash('md5').update(relUrl).digest('hex').slice(0, 10)}`,
        providerId: 'st_takla',
        providerName: 'St-Takla.org (Taranim Archive)',
        title,
        title_ar: isAr ? title : '',
        title_en: !isAr ? title : '',
        language: isAr ? 'ar' : 'en',
        snippet: snippet.slice(0, 200),
        sourceUrl: `https://st-takla.org${relUrl}`,
        translationsAvailable: isAr ? ['Arabic'] : ['English'],
        copyrightStatus: 'St-Takla.org public hymn lyrics (verify worship/church usage rights)',
        license: 'St-Takla.org Reference',
        canImportLyrics: true,
        matchScore: Math.max(0.65, 0.92 - matches.length * 0.03),
      });
    }

    return {
      status: {
        providerId: 'st_takla',
        providerName: 'St-Takla.org (Arabic / Coptic)',
        status: 'ok',
        resultCount: matches.length,
        latencyMs: Date.now() - start,
      },
      results: matches,
    };
  } catch (err) {
    return {
      status: {
        providerId: 'st_takla',
        providerName: 'St-Takla.org (Arabic / Coptic)',
        status: 'offline',
        resultCount: 0,
        latencyMs: Date.now() - start,
        message: (err as Error).message,
      },
      results: [],
    };
  }
}

// --- Provider 3: Hymnal.net (English & Multilingual Classic/New Hymns) ---
async function searchHymnalNetProvider(query: string): Promise<{ status: ProviderStatusInfo; results: UniversalHymnResult[] }> {
  const start = Date.now();
  try {
    const searchUrl = `https://www.hymnal.net/en/search/all/all/${encodeURIComponent(query)}`;
    const { status, text } = await fetchText(searchUrl);
    if (status >= 400) {
      return {
        status: {
          providerId: 'hymnal_net',
          providerName: 'Hymnal.net',
          status: status === 403 || status === 429 ? 'restricted' : 'error',
          resultCount: 0,
          latencyMs: Date.now() - start,
          message: `HTTP ${status}`,
        },
        results: [],
      };
    }

    const matches: UniversalHymnResult[] = [];
    const seen = new Set<string>();
    const linkRegex = /<a[^>]+href=["'](\/en\/hymn\/[^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
    let m: RegExpExecArray | null;
    while ((m = linkRegex.exec(text)) !== null && matches.length < 10) {
      const href = m[1];
      if (seen.has(href)) continue;
      seen.add(href);

      const cleanBlock = stripTags(m[2]);
      const parts = cleanBlock.split('\n').map((s) => s.trim()).filter(Boolean);
      const title = parts.find((p) => !/^Hymns?\s*\d+|^NS\s*\d+/i.test(p) && !/·/.test(p)) || parts[0] || href;
      const snippet = parts.slice(1).join(' — ').slice(0, 200);

      matches.push({
        id: `hymnalnet-${crypto.createHash('md5').update(href).digest('hex').slice(0, 10)}`,
        providerId: 'hymnal_net',
        providerName: 'Hymnal.net',
        title,
        title_en: title,
        language: 'en',
        snippet: snippet || title,
        sourceUrl: `https://www.hymnal.net${href}`,
        translationsAvailable: ['English', 'Multilingual alternates on page'],
        copyrightStatus: 'Hymnal.net (check hymn copyright metadata on page)',
        license: 'Hymnal.net Listing',
        canImportLyrics: true,
        matchScore: Math.max(0.65, 0.91 - matches.length * 0.03),
      });
    }

    return {
      status: {
        providerId: 'hymnal_net',
        providerName: 'Hymnal.net',
        status: 'ok',
        resultCount: matches.length,
        latencyMs: Date.now() - start,
      },
      results: matches,
    };
  } catch (err) {
    return {
      status: {
        providerId: 'hymnal_net',
        providerName: 'Hymnal.net',
        status: 'offline',
        resultCount: 0,
        latencyMs: Date.now() - start,
        message: (err as Error).message,
      },
      results: [],
    };
  }
}

// --- Provider 4: Tasbeha.org Coptic Hymn Library (Coptic + Arabic + English) ---
async function searchTasbehaOrgProvider(query: string): Promise<{ status: ProviderStatusInfo; results: UniversalHymnResult[] }> {
  const start = Date.now();
  try {
    const searchUrl = `https://www.tasbeha.org/hymn_library/search?q=${encodeURIComponent(query)}`;
    const { status, text } = await fetchText(searchUrl);
    if (status >= 400) {
      return {
        status: {
          providerId: 'tasbeha_org',
          providerName: 'Tasbeha.org (Coptic / Arabic / English)',
          status: status === 403 || status === 429 ? 'restricted' : 'error',
          resultCount: 0,
          latencyMs: Date.now() - start,
          message: `HTTP ${status}`,
        },
        results: [],
      };
    }

    const matches: UniversalHymnResult[] = [];
    const seen = new Set<string>();
    const rowRegex =
      /<li[^>]*class=['"][^'"]*cp-row[^'"]*['"][^>]*>[\s\S]*?href=['"](\/hymn_library\/view\/[^'"]+)['"][^>]*>([\s\S]*?)<\/a>([\s\S]*?)<\/li>/gi;
    let m: RegExpExecArray | null;
    while ((m = rowRegex.exec(text)) !== null && matches.length < 10) {
      const href = m[1];
      if (seen.has(href)) continue;
      seen.add(href);
      const enTitle = stripTags(m[2]);
      const arSpan = m[3].match(/class=['"][^'"]*cp-ar[^'"]*['"][^>]*>([\s\S]*?)<\/span>/i);
      const arTitle = arSpan ? stripTags(arSpan[1]) : '';
      const combinedTitle = arTitle ? `${arTitle} (${enTitle})` : enTitle;

      matches.push({
        id: `tasbeha-${crypto.createHash('md5').update(href).digest('hex').slice(0, 10)}`,
        providerId: 'tasbeha_org',
        providerName: 'Tasbeha.org (Coptic Hymn Library)',
        title: combinedTitle,
        title_ar: arTitle,
        title_en: enTitle,
        language: arTitle ? 'bilingual' : 'cop',
        snippet: arTitle ? `${enTitle} — ${arTitle}` : enTitle,
        sourceUrl: `https://www.tasbeha.org${href}`,
        translationsAvailable: ['Coptic', 'English', ...(arTitle ? ['Arabic'] : [])],
        copyrightStatus: 'Tasbeha.org Coptic Hymn Library (Public liturgical texts)',
        license: 'Tasbeha.org Liturgical Archive',
        canImportLyrics: true,
        category: 'Coptic Liturgical',
        matchScore: Math.max(0.68, 0.9 - matches.length * 0.03),
      });
    }

    return {
      status: {
        providerId: 'tasbeha_org',
        providerName: 'Tasbeha.org (Coptic / Arabic / English)',
        status: 'ok',
        resultCount: matches.length,
        latencyMs: Date.now() - start,
      },
      results: matches,
    };
  } catch (err) {
    return {
      status: {
        providerId: 'tasbeha_org',
        providerName: 'Tasbeha.org (Coptic / Arabic / English)',
        status: 'offline',
        resultCount: 0,
        latencyMs: Date.now() - start,
        message: (err as Error).message,
      },
      results: [],
    };
  }
}

// --- Provider 5: NFGM Tongues of Songs (Arabic + Transliteration Index + PDF/PPTX links) ---
let nfgmIndexCache: { fetchedAt: number; items: Array<{ title: string; translit: string; arTitle: string; langs: string; pdfUrl?: string; pptxUrl?: string }> } | null = null;

async function searchNfgmProvider(variants: string[]): Promise<{ status: ProviderStatusInfo; results: UniversalHymnResult[] }> {
  const start = Date.now();
  try {
    if (!nfgmIndexCache || Date.now() - nfgmIndexCache.fetchedAt > 3600 * 1000) {
      const { status, text } = await fetchText('https://nfgm.org/tongues-of-songs', 8500);
      if (status >= 400) {
        return {
          status: {
            providerId: 'nfgm_tongues',
            providerName: 'NFGM Tongues of Songs',
            status: 'error',
            resultCount: 0,
            latencyMs: Date.now() - start,
            message: `HTTP ${status}`,
          },
          results: [],
        };
      }

      const items: typeof nfgmIndexCache extends null ? never : NonNullable<typeof nfgmIndexCache>['items'] = [];
      const cardRegex = /<div class="accrodion"[^>]*>[\s\S]*?<h4[^>]*>([\s\S]*?)<\/h4>([\s\S]*?)<\/div>\s*<\/div>\s*<\/div>\s*<\/div>/gi;
      let m: RegExpExecArray | null;
      while ((m = cardRegex.exec(text)) !== null) {
        const heading = stripTags(m[1]);
        const body = m[2];
        const parts = heading.split(/\s*-\s*/);
        const translit = parts.length > 1 ? parts[0].trim() : '';
        const arTitle = parts.length > 1 ? parts.slice(1).join(' - ').trim() : heading;
        const langMatch = body.match(/class="help-them__text">([^<]+)</i);
        const pdfMatch = body.match(/href="(download\.php\?[^"]*type=pdf[^"]*|files\/[^"]+\.pdf)"/i);
        const pptxMatch = body.match(/href="(download\.php\?[^"]*\.pptx[^"]*)"/i);

        items.push({
          title: heading,
          translit,
          arTitle,
          langs: langMatch ? stripTags(langMatch[1]) : 'Arabic & Transliteration',
          pdfUrl: pdfMatch ? `https://nfgm.org/${decodeHtmlEntities(pdfMatch[1])}` : undefined,
          pptxUrl: pptxMatch ? `https://nfgm.org/${decodeHtmlEntities(pptxMatch[1])}` : undefined,
        });
      }
      nfgmIndexCache = { fetchedAt: Date.now(), items };
    }

    const normVariants = variants.map((v) => normalizeArabic(v)).filter((v) => v.length >= 2);
    const hits: UniversalHymnResult[] = [];
    for (const item of nfgmIndexCache.items) {
      const hay = normalizeArabic(`${item.title} ${item.arTitle} ${item.translit}`);
      if (normVariants.some((v) => hay.includes(v))) {
        const attachments: Array<{ label: string; url: string }> = [];
        if (item.pdfUrl) attachments.push({ label: 'PDF Sheet', url: item.pdfUrl });
        if (item.pptxUrl) attachments.push({ label: 'PowerPoint (.pptx)', url: item.pptxUrl });

        hits.push({
          id: `nfgm-${crypto.createHash('md5').update(item.title).digest('hex').slice(0, 10)}`,
          providerId: 'nfgm_tongues',
          providerName: 'NFGM Tongues of Songs',
          title: item.arTitle || item.title,
          title_ar: /[\u0600-\u06FF]/.test(item.arTitle) ? item.arTitle : '',
          transliteration: item.translit,
          language: /[\u0600-\u06FF]/.test(item.title) ? 'bilingual' : 'en',
          snippet: `${item.langs}${item.translit ? ` · ${item.translit}` : ''}`,
          sourceUrl: 'https://nfgm.org/tongues-of-songs',
          translationsAvailable: item.langs.split(/,|and/i).map((x) => x.trim()).filter(Boolean),
          copyrightStatus: 'NFGM Tongues of Songs (downloadable PDF/PPTX resources on official site)',
          license: 'NFGM Resource Catalog',
          canImportLyrics: false,
          attachmentUrls: attachments,
          matchScore: 0.85,
        });
        if (hits.length >= 8) break;
      }
    }

    return {
      status: {
        providerId: 'nfgm_tongues',
        providerName: 'NFGM Tongues of Songs',
        status: 'ok',
        resultCount: hits.length,
        latencyMs: Date.now() - start,
        message: `Indexed ${nfgmIndexCache.items.length} Tongues of Songs entries`,
      },
      results: hits,
    };
  } catch (err) {
    return {
      status: {
        providerId: 'nfgm_tongues',
        providerName: 'NFGM Tongues of Songs',
        status: 'offline',
        resultCount: 0,
        latencyMs: Date.now() - start,
        message: (err as Error).message,
      },
      results: [],
    };
  }
}

// --- Provider 6: Silk Road Hymns (WordPress REST API) ---
async function searchSilkRoadProvider(query: string): Promise<{ status: ProviderStatusInfo; results: UniversalHymnResult[] }> {
  const start = Date.now();
  try {
    const apiUrl = `https://silkroadhymns.org/wp-json/wp/v2/search?search=${encodeURIComponent(query)}&per_page=8`;
    const res = await fetch(apiUrl, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    const status = res.status;
    const text = await res.text();
    if (status >= 400) {
      return {
        status: {
          providerId: 'silk_road',
          providerName: 'Silk Road Hymns',
          status: status === 403 || status === 429 ? 'restricted' : 'error',
          resultCount: 0,
          latencyMs: Date.now() - start,
          message: `HTTP ${status}`,
        },
        results: [],
      };
    }

    const arr = JSON.parse(text) as Array<{
      id: number;
      title: string;
      url: string;
      subtype?: string;
    }>;
    const results: UniversalHymnResult[] = arr.map((item, idx) => ({
      id: `silkroad-${item.id}`,
      providerId: 'silk_road',
      providerName: 'Silk Road Hymns',
      title: decodeHtmlEntities(item.title),
      language: /[\u0600-\u06FF]/.test(item.title) ? 'ar' : 'bilingual',
      snippet: `Silk Road Hymns (${item.subtype || 'page'}) — Click Retrieve to load full multilingual text & attribution.`,
      sourceUrl: item.url,
      translationsAvailable: ['Multilingual'],
      copyrightStatus: 'Silk Road Hymns (author/publisher copyright listed on song page)',
      license: 'Silk Road Hymns Attribution',
      canImportLyrics: true,
      matchScore: Math.max(0.65, 0.86 - idx * 0.03),
    }));

    return {
      status: {
        providerId: 'silk_road',
        providerName: 'Silk Road Hymns',
        status: 'ok',
        resultCount: results.length,
        latencyMs: Date.now() - start,
      },
      results,
    };
  } catch (err) {
    return {
      status: {
        providerId: 'silk_road',
        providerName: 'Silk Road Hymns',
        status: 'offline',
        resultCount: 0,
        latencyMs: Date.now() - start,
        message: (err as Error).message,
      },
      results: [],
    };
  }
}

// --- Provider 7: VerseVIEW Online Check (Transparently reports capability vs local VerseVIEW DB) ---
async function checkVerseViewOnlineProvider(): Promise<{ status: ProviderStatusInfo; results: UniversalHymnResult[] }> {
  const start = Date.now();
  return {
    status: {
      providerId: 'verseview_online',
      providerName: 'VerseVIEW Online Portal',
      status: 'restricted',
      resultCount: 0,
      latencyMs: Date.now() - start,
      message: 'verseview.com does not expose a public song-search API & verseview.info uses self-signed SSL; imported VerseVIEW DBs are searched in Local SQLite.',
    },
    results: [],
  };
}

function toHymnSlides(rawText: string, isArabic: boolean): HymnSlide[] {
  return splitHymnTextToSlides(rawText, '', isArabic).map((s, idx) => ({
    ...s,
    slide_order: idx + 1,
  }));
}

// --- Full Page / Lyric Extractors (when user selects a result or pastes a URL) ---
export async function extractHymnFromPageUrl(
  rawUrl: string,
  providerHint?: string
): Promise<UniversalHymnResult> {
  const safeUrl = await assertSafePublicHttpUrl(rawUrl);
  const urlStr = safeUrl.toString();
  const host = safeUrl.hostname.toLowerCase();

  // Silk Road Hymns WP REST API fast path
  if (host.includes('silkroadhymns.org') || providerHint === 'silk_road') {
    const slug = safeUrl.pathname.replace(/\/$/, '').split('/').pop() || '';
    if (slug) {
      const apiFetch = await fetch(`https://silkroadhymns.org/wp-json/wp/v2/pages?slug=${encodeURIComponent(slug)}`, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      const apiRes = { status: apiFetch.status, text: await apiFetch.text() };
      if (apiRes.status === 200) {
        const pages = JSON.parse(apiRes.text) as Array<{
          id: number;
          title?: { rendered?: string };
          content?: { rendered?: string };
          link?: string;
        }>;
        if (pages[0]?.content?.rendered) {
          const title = decodeHtmlEntities(pages[0].title?.rendered || slug);
          const cleanBody = stripTags(pages[0].content.rendered);
          const lyricsIdx = cleanBody.search(/Lyrics\s*:?/i);
          const metaPart = lyricsIdx > 0 ? cleanBody.slice(0, lyricsIdx) : '';
          const lyricsPart = lyricsIdx >= 0 ? cleanBody.slice(lyricsIdx + 6).trim() : cleanBody;
          const authorMatch = metaPart.match(/(?:Composer|Lyricist|Publisher)[^:\n]*:\s*([^\n]+)/i);
          const slides = toHymnSlides(lyricsPart, /[\u0600-\u06FF]/.test(lyricsPart));
          return {
            id: `silkroad-${pages[0].id}`,
            providerId: 'silk_road',
            providerName: 'Silk Road Hymns',
            title,
            language: /[\u0600-\u06FF]/.test(lyricsPart) ? 'bilingual' : 'en',
            snippet: lyricsPart.slice(0, 180),
            sourceUrl: pages[0].link || urlStr,
            translationsAvailable: ['Multilingual'],
            copyrightStatus: metaPart.slice(0, 220).trim() || 'Silk Road Hymns attribution on page',
            license: 'Silk Road Hymns Attribution',
            canImportLyrics: true,
            author: authorMatch?.[1]?.trim() || 'Silk Road Hymns',
            slides,
            matchScore: 1,
          };
        }
      }
    }
  }

  const { status, text } = await fetchText(urlStr, 9000);
  if (status >= 400) {
    throw new Error(`Source website returned HTTP ${status} and did not permit automated extraction`);
  }

  // 1. Hymnal.net parser (Schema.org JSON-LD + hreflang translations)
  if (host.includes('hymnal.net') || providerHint === 'hymnal_net') {
    const ldMatches = [...text.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];
    let title = stripTags(text.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '').split('|')[0].trim();
    let lyricsText = '';
    let author = '';
    for (const m of ldMatches) {
      try {
        const obj = JSON.parse(m[1]) as {
          name?: string;
          author?: { name?: string } | string;
          lyrics?: { text?: string };
        };
        if (obj.lyrics?.text) {
          lyricsText = decodeHtmlEntities(obj.lyrics.text).trim();
          if (obj.name) title = decodeHtmlEntities(obj.name);
          if (typeof obj.author === 'string') author = obj.author;
          else if (obj.author?.name) author = obj.author.name;
          break;
        }
      } catch {
        // ignore invalid JSON-LD
      }
    }
    const translations = [...text.matchAll(/<link[^>]+rel=["']alternate["'][^>]+hreflang=["']([^"']+)["']/gi)].map(
      (m) => m[1]
    );
    if (!lyricsText) {
      throw new Error('Could not find permitted lyrics text on Hymnal.net page');
    }
    const slides = toHymnSlides(lyricsText, false);
    return {
      id: `hymnalnet-${crypto.createHash('md5').update(urlStr).digest('hex').slice(0, 10)}`,
      providerId: 'hymnal_net',
      providerName: 'Hymnal.net',
      title,
      title_en: title,
      language: 'en',
      snippet: lyricsText.slice(0, 180),
      sourceUrl: urlStr,
      translationsAvailable: translations.length ? translations : ['English'],
      copyrightStatus: 'Retrieved from Hymnal.net public hymn page (verify license for public projection)',
      license: 'Hymnal.net Source',
      canImportLyrics: true,
      author: author || 'Hymnal.net Archive',
      slides,
      matchScore: 1,
    };
  }

  // 2. St-Takla.org parser (`sh-slide` / `sh-verse` blocks)
  if (host.includes('st-takla.org') || providerHint === 'st_takla') {
    const h1Title = stripTags(
      text.match(/<strong[^>]*class=["'][^"']*sc-title-full[^"']*["'][^>]*>([\s\S]*?)<\/strong>/i)?.[1] ||
        text.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1] ||
        text.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ||
        ''
    )
      .replace(/^كلمات\s+ترنيمة\s+/i, '')
      .split('|')[0]
      .trim();

    const slides: HymnSlide[] = [];
    const slideRegex = /<p[^>]*class=["'][^"']*sh-slide[^"']*["'][^>]*>([\s\S]*?)<\/p>/gi;
    let sm: RegExpExecArray | null;
    let idx = 0;
    while ((sm = slideRegex.exec(text)) !== null) {
      const inner = sm[1];
      const tagMatch = inner.match(/<span[^>]*class=["'][^"']*sh-slide-tag[^"']*["'][^>]*>([\s\S]*?)<\/span>/i);
      const numMatch = inner.match(/<span[^>]*class=["'][^"']*sh-slide-num[^"']*["'][^>]*>([\s\S]*?)<\/span>/i);
      const lines = [...inner.matchAll(/<span[^>]*class=["'][^"']*sh-line[^"']*["'][^>]*>([\s\S]*?)<\/span>/gi)]
        .map((lm) => stripTags(lm[1]))
        .filter(Boolean);
      const body = lines.join('\n').trim();
      if (!body) continue;

      idx += 1;
      const tag = tagMatch ? stripTags(tagMatch[1]) : '';
      const isChorus = /قرار|chorus/i.test(tag);
      slides.push({
        slide_order: idx,
        section_type: isChorus ? 'chorus' : 'verse',
        label: isChorus ? 'القرار' : numMatch ? `العدد ${stripTags(numMatch[1])}` : `المقطع ${idx}`,
        text_primary: body,
      });
    }

    if (slides.length === 0) {
      throw new Error('Could not extract stanza slides from St-Takla page');
    }

    const isAr = /[\u0600-\u06FF]/.test(slides.map((s) => s.text_primary).join(' '));
    return {
      id: `sttakla-${crypto.createHash('md5').update(urlStr).digest('hex').slice(0, 10)}`,
      providerId: 'st_takla',
      providerName: 'St-Takla.org (Taranim Archive)',
      title: h1Title || 'ترنيمة من موقع الأنبا تكلا',
      title_ar: isAr ? h1Title : '',
      title_en: !isAr ? h1Title : '',
      language: isAr ? 'ar' : 'en',
      snippet: slides[0].text_primary.slice(0, 180),
      sourceUrl: urlStr,
      translationsAvailable: isAr ? ['Arabic'] : ['English'],
      copyrightStatus: 'Retrieved from St-Takla.org public lyrics archive',
      license: 'St-Takla.org Archive',
      canImportLyrics: true,
      slides,
      matchScore: 1,
    };
  }

  // 3. Tasbeha.org parser (`hp-prose` / `sync-para`)
  if (host.includes('tasbeha.org') || providerHint === 'tasbeha_org') {
    const enTitle = stripTags(text.match(/<h1[^>]*class=["'][^"']*hp-en[^"']*["'][^>]*>([\s\S]*?)<\/h1>/i)?.[1] || '');
    const arTitle = stripTags(text.match(/<span[^>]*class=["'][^"']*hp-ar[^"']*["'][^>]*>([\s\S]*?)<\/span>/i)?.[1] || '');
    const title = arTitle ? `${arTitle} (${enTitle})` : enTitle || 'Coptic Hymn';

    const slides: HymnSlide[] = [];
    const paraRegex = /<div[^>]*class=["'][^"']*sync-para[^"']*["'][^>]*>([\s\S]*?)<\/div>\s*<\/div>/gi;
    let pm: RegExpExecArray | null;
    let idx = 0;
    while ((pm = paraRegex.exec(text)) !== null) {
      const chunk = pm[0];
      const enText = stripTags(chunk.match(/class=["'][^"']*hp-prose-en[^"']*["'][^>]*>([\s\S]*?)<\/div>/i)?.[1] || '');
      const arText = stripTags(chunk.match(/class=["'][^"']*hp-prose-ar[^"']*["'][^>]*>([\s\S]*?)<\/div>/i)?.[1] || '');
      const copText = stripTags(chunk.match(/class=["'][^"']*hp-prose-cop[^"']*["'][^>]*>([\s\S]*?)<\/div>/i)?.[1] || '');
      const primary = arText || enText || copText;
      const secondary = arText && enText ? enText : '';
      if (!primary) continue;
      idx += 1;
      slides.push({
        slide_order: idx,
        section_type: 'verse',
        label: arText ? `المقطع ${idx}` : `Stanza ${idx}`,
        text_primary: primary,
        ...(secondary ? { text_secondary: secondary } : {}),
      });
    }

    if (slides.length === 0) {
      const mainRaw = stripTags(text.match(/<div[^>]*class=["'][^"']*sync-body[^"']*["'][^>]*>([\s\S]*?)<\/main>/i)?.[1] || '');
      if (mainRaw) {
        slides.push(...toHymnSlides(mainRaw, /[\u0600-\u06FF]/.test(mainRaw)));
      }
    }

    if (slides.length === 0) {
      throw new Error('Could not extract lyrics blocks from Tasbeha.org page');
    }

    return {
      id: `tasbeha-${crypto.createHash('md5').update(urlStr).digest('hex').slice(0, 10)}`,
      providerId: 'tasbeha_org',
      providerName: 'Tasbeha.org (Coptic Hymn Library)',
      title,
      title_ar: arTitle,
      title_en: enTitle,
      language: arTitle ? 'bilingual' : 'cop',
      snippet: slides[0].text_primary.slice(0, 180),
      sourceUrl: urlStr,
      translationsAvailable: ['Coptic', 'English', ...(arTitle ? ['Arabic'] : [])],
      copyrightStatus: 'Tasbeha.org Coptic Hymn Library',
      license: 'Tasbeha.org Liturgical Archive',
      canImportLyrics: true,
      category: 'Coptic Liturgical',
      slides,
      matchScore: 1,
    };
  }

  // 4. Generic permitted HTML hymn page extraction (User-Provided URLs)
  const title =
    stripTags(
      text.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1] ||
        text.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ||
        ''
    )
      .split('|')[0]
      .trim() || host;

  const mainContentHtml =
    text.match(/<article[^>]*>([\s\S]*?)<\/article>/i)?.[1] ||
    text.match(/<main[^>]*>([\s\S]*?)<\/main>/i)?.[1] ||
    text.match(/<body[^>]*>([\s\S]*?)<\/body>/i)?.[1] ||
    text;
  const bodyText = stripTags(mainContentHtml);
  const slides = toHymnSlides(bodyText, /[\u0600-\u06FF]/.test(bodyText)).slice(0, 24);
  if (slides.length === 0) {
    throw new Error('No readable lyrics could be extracted from the provided URL');
  }
  const isAr = /[\u0600-\u06FF]/.test(bodyText);
  const isNfgm = host.includes('nfgm.org') || providerHint === 'nfgm_tongues';
  return {
    id: `url-${crypto.createHash('md5').update(urlStr).digest('hex').slice(0, 10)}`,
    providerId: isNfgm ? 'nfgm_tongues' : 'user_url',
    providerName: isNfgm ? 'NFGM Tongues of Songs' : host,
    title,
    title_ar: isAr ? title : '',
    title_en: !isAr ? title : '',
    language: isAr ? 'ar' : 'en',
    snippet: slides[0].text_primary.slice(0, 180),
    sourceUrl: urlStr,
    translationsAvailable: [isAr ? 'Arabic' : 'English'],
    copyrightStatus: isNfgm
      ? 'NFGM Tongues of Songs (downloadable PDF/PPTX resources on official site)'
      : `Extracted from ${host} (verify permissions before redistribution)`,
    license: isNfgm ? 'NFGM Resource Catalog' : 'User-Provided URL',
    canImportLyrics: !isNfgm,
    slides,
    matchScore: 1,
  };
}

// --- Main Universal Orchestrator ---
export async function runUniversalHymnSearch(params: {
  query: string;
  language?: 'all' | 'ar' | 'en' | 'cop';
  allowOnline?: boolean;
  onProgress?: ProgressCallback;
}): Promise<UniversalSearchResponse> {
  const query = params.query.trim();
  const langFilter = params.language || 'all';
  const allowOnline = params.allowOnline !== false;
  const { cleaned, normalized, variants, topicTerms, wantCoptic } = buildSearchVariants(query);

  const cacheKey = crypto
    .createHash('sha256')
    .update(`${normalized}::${langFilter}::${allowOnline ? 'online' : 'offline'}`)
    .digest('hex');

  const db = getDb();
  const cachedRow = db
    .prepare(
      "SELECT results_json, providers_status_json FROM universal_search_cache WHERE cache_key = ? AND expires_at > datetime('now')"
    )
    .get(cacheKey) as { results_json: string; providers_status_json: string } | undefined;

  if (cachedRow) {
    ensureSeededHymnAudioIndexed();
    const providers = JSON.parse(cachedRow.providers_status_json) as ProviderStatusInfo[];
    const rawResults = JSON.parse(cachedRow.results_json) as UniversalHymnResult[];
    const localIds = rawResults.map((r) => r.localHymnId).filter((x): x is number => typeof x === 'number');
    const tracksMap = getAudioTracksForHymnIds(localIds);
    const results = rawResults.map((r) => ({
      ...r,
      sourceOrigin: r.sourceOrigin || (r.providerId === 'local_sqlite' ? 'local' : 'online'),
      audioTracks: r.localHymnId ? tracksMap.get(r.localHymnId) || r.audioTracks || [] : r.audioTracks,
      confidencePct: r.confidencePct ?? Math.round((r.matchScore || 0.8) * 100),
    }));
    const excludeIds = localIds;
    const similarHymns = getSimilarHymns({
      seedHymnId: excludeIds[0],
      query: cleaned,
      language: langFilter,
      excludeIds,
      limit: 4,
    });
    recordSearchHistory({
      query,
      searchType: 'text',
      language: langFilter,
      resultCount: results.length,
      topTitle: results[0]?.title || '',
    });
    providers.forEach((p) => params.onProgress?.(p));
    return {
      query,
      normalizedQuery: normalized,
      expandedTerms: Array.from(new Set([...variants, ...topicTerms])),
      internetAvailable: providers.some((p) => p.providerId !== 'local_sqlite' && p.status === 'ok'),
      fromCache: true,
      fallbackUsed: false,
      results,
      similarHymns,
      providers,
      timestamp: new Date().toISOString(),
    };
  }

  const allLocalVariants = Array.from(new Set([...variants, ...topicTerms]));
  const emit = (p: ProviderStatusInfo) => params.onProgress?.(p);

  const localRes = await searchLocalProvider(allLocalVariants, langFilter, wantCoptic);
  emit(localRes.status);

  const providersStatus: ProviderStatusInfo[] = [localRes.status];
  let allResults: UniversalHymnResult[] = [...localRes.results];
  let fallbackUsed = false;

  if (allowOnline) {
    const primaryTerm = variants[0] || cleaned;
    const onlineTasks: Array<Promise<{ status: ProviderStatusInfo; results: UniversalHymnResult[] }>> = [
      searchStTaklaProvider(primaryTerm).then((r) => {
        emit(r.status);
        return r;
      }),
      searchHymnalNetProvider(primaryTerm).then((r) => {
        emit(r.status);
        return r;
      }),
      searchTasbehaOrgProvider(primaryTerm).then((r) => {
        emit(r.status);
        return r;
      }),
      searchNfgmProvider(allLocalVariants).then((r) => {
        emit(r.status);
        return r;
      }),
      searchSilkRoadProvider(primaryTerm).then((r) => {
        emit(r.status);
        return r;
      }),
      checkVerseViewOnlineProvider().then((r) => {
        emit(r.status);
        return r;
      }),
    ];

    const settled = await Promise.allSettled(onlineTasks);
    for (const item of settled) {
      if (item.status === 'fulfilled') {
        providersStatus.push(item.value.status);
        allResults.push(
          ...item.value.results.map((r) => ({
            ...r,
            sourceOrigin: 'online' as const,
            confidencePct: Math.round((r.matchScore || 0.75) * 100),
          }))
        );
      }
    }

    // Topic / Coptic cross-language enhancement
    const tasbehaStatus = providersStatus.find((p) => p.providerId === 'tasbeha_org');
    const englishTopic = topicTerms.find((t) => /^[a-z]+$/i.test(t));
    if (englishTopic && (wantCoptic || (tasbehaStatus && tasbehaStatus.resultCount === 0))) {
      try {
        const tbTopic = await searchTasbehaOrgProvider(englishTopic);
        if (tbTopic.results.length > 0) {
          allResults.push(
            ...tbTopic.results.map((r) => ({
              ...r,
              sourceOrigin: 'online' as const,
              confidencePct: Math.round((r.matchScore || 0.75) * 100),
            }))
          );
          if (tasbehaStatus) {
            tasbehaStatus.resultCount += tbTopic.results.length;
            tasbehaStatus.message = `Matched via topic term "${englishTopic}"`;
          }
        }
      } catch {
        // graceful offline fallback
      }
    }

    // Fallback search pass
    if (allResults.length < 2) {
      fallbackUsed = true;
      const altTerms = [
        ...variants.slice(1),
        ...topicTerms.slice(0, 2),
        cleaned.split(' ').slice(0, 3).join(' '),
      ].filter((t) => t && t !== primaryTerm && t.length >= 2);

      for (const alt of altTerms.slice(0, 2)) {
        const [stAlt, hnAlt, tbAlt] = await Promise.allSettled([
          searchStTaklaProvider(alt),
          searchHymnalNetProvider(alt),
          searchTasbehaOrgProvider(alt),
        ]);
        for (const res of [stAlt, hnAlt, tbAlt]) {
          if (res.status === 'fulfilled') {
            allResults.push(
              ...res.value.results.map((x) => ({
                ...x,
                sourceOrigin: 'online' as const,
                matchScore: x.matchScore * 0.9,
                confidencePct: Math.round(x.matchScore * 90),
              }))
            );
          }
        }
        if (allResults.length >= 4) break;
      }
    }
  }

  // Filter by requested language if strictly set (keeping bilingual items)
  if (langFilter !== 'all') {
    const filtered = allResults.filter(
      (r) =>
        r.language === langFilter ||
        r.language === 'bilingual' ||
        (langFilter === 'cop' && /tasbeha|coptic|قبط/i.test(`${r.providerName} ${r.category || ''} ${r.title}`))
    );
    if (filtered.length > 0) allResults = filtered;
  }

  // Deduplicate cleanly without duplicating hymns across local + online
  const deduped: UniversalHymnResult[] = [];
  const seenUrls = new Set<string>();
  const seenTitles = new Set<string>();
  const isArabicQuery = /[\u0600-\u06FF]/.test(cleaned);
  const arabicPriorityScore = (r: UniversalHymnResult) => {
    if (!isArabicQuery) return 0;
    if (r.providerId === 'st_takla') return 0.08;
    if (r.providerId === 'tasbeha_org' || r.providerId === 'nfgm_tongues') return 0.05;
    if (/[\u0600-\u06FF]/.test(r.title)) return 0.03;
    return 0;
  };
  const sortedAll = allResults.sort((a, b) => {
    const scoreA = a.matchScore + arabicPriorityScore(a);
    const scoreB = b.matchScore + arabicPriorityScore(b);
    if (Math.abs(scoreB - scoreA) > 0.04) return scoreB - scoreA;
    if (a.sourceOrigin === 'local' && b.sourceOrigin !== 'local') return -1;
    if (b.sourceOrigin === 'local' && a.sourceOrigin !== 'local') return 1;
    return 0;
  });

  for (const r of sortedAll) {
    const origin = r.sourceOrigin || (r.providerId === 'local_sqlite' ? 'local' : 'online');
    const cleanTitleKey = normalizeArabic(r.title.replace(/\([^)]*\)/g, '').trim());
    if (r.sourceUrl && seenUrls.has(r.sourceUrl)) continue;
    if (cleanTitleKey && seenTitles.has(`${cleanTitleKey}::${r.language}`)) continue;
    if (r.sourceUrl) seenUrls.add(r.sourceUrl);
    if (cleanTitleKey) seenTitles.add(`${cleanTitleKey}::${r.language}`);
    deduped.push({
      ...r,
      sourceOrigin: origin,
      confidencePct: r.confidencePct ?? Math.round((r.matchScore || 0.8) * 100),
    });
  }

  const internetAvailable = providersStatus.some((p) => p.providerId !== 'local_sqlite' && p.status === 'ok');
  if (allowOnline && !internetAvailable && localRes.results.length > 0) {
    fallbackUsed = true;
  }

  const excludeIds = deduped.map((r) => r.localHymnId).filter((x): x is number => typeof x === 'number');
  const similarHymns = getSimilarHymns({
    seedHymnId: excludeIds[0],
    query: cleaned,
    language: langFilter,
    excludeIds,
    limit: 4,
  });

  recordSearchHistory({
    query,
    searchType: 'text',
    language: langFilter,
    resultCount: deduped.length,
    topTitle: deduped[0]?.title || '',
  });

  // Cache when at least one search executed cleanly
  db.prepare(
    `INSERT OR REPLACE INTO universal_search_cache (cache_key, query, results_json, providers_status_json, expires_at)
     VALUES (?, ?, ?, ?, datetime('now', '+${CACHE_TTL_HOURS} hours'))`
  ).run(cacheKey, query, JSON.stringify(deduped), JSON.stringify(providersStatus));

  return {
    query,
    normalizedQuery: normalized,
    expandedTerms: Array.from(new Set([...variants, ...topicTerms])),
    internetAvailable,
    fromCache: false,
    fallbackUsed,
    results: deduped,
    similarHymns,
    providers: providersStatus,
    timestamp: new Date().toISOString(),
  };
}

export function importUniversalResultToLibrary(item: UniversalHymnResult): { hymn: Hymn; alreadyExisted: boolean } {
  if (!item.slides || item.slides.length === 0) {
    throw new Error('Cannot import hymn without retrieved lyrics/slides');
  }
  const db = getDb();
  const joined = item.slides.map((s) => s.text_primary).join('\n\n');
  const isAr = /[\u0600-\u06FF]/.test(joined);

  const normTitle = normalizeArabic(item.title_ar || item.title);
  const existingVariant = db.prepare('SELECT id FROM hymns WHERE title_normalized = ?').get(normTitle) as
    | { id: number }
    | undefined;

  const hymnInput = {
    title: item.title,
    title_ar: item.title_ar || (isAr ? item.title : ''),
    title_en: item.title_en || (!isAr ? item.title : ''),
    title_cop: item.title_cop || '',
    transliteration: item.transliteration || '',
    language: item.language,
    category: item.category || item.providerName,
    keywords: `${item.title} ${item.transliteration || ''} ${item.author || ''}`,
    author: item.author || item.providerName,
    source: item.sourceUrl ? `${item.providerName} (${item.sourceUrl})` : item.providerName,
    license: item.license || 'Imported Online Hymn',
    copyright_info: item.copyrightStatus || '',
    attribution: `${item.author || item.providerName}${item.sourceUrl ? ` · ${item.sourceUrl}` : ''}`,
    duplicate_of_id: existingVariant?.id || null,
    slides: item.slides,
  };

  const hash = computeHymnInputContentHash(hymnInput);
  const existingExact = db.prepare('SELECT id FROM hymns WHERE content_hash = ?').get(hash) as
    | { id: number }
    | undefined;

  if (existingExact) {
    const found = listHymns().find((h) => h.id === existingExact.id);
    if (found) return { hymn: found, alreadyExisted: true };
  }

  const created = createHymn(hymnInput);

  return { hymn: created, alreadyExisted: false };
}

export function submitMissingHymnRequest(input: {
  query: string;
  language?: string;
  notes?: string;
  requesterUrl?: string;
}): MissingHymnRequest {
  const db = getDb();
  const res = db
    .prepare(
      'INSERT INTO missing_hymn_requests (query, language, notes, requester_url) VALUES (?, ?, ?, ?)'
    )
    .run(
      input.query.trim(),
      (input.language || 'ar').trim(),
      (input.notes || '').trim(),
      (input.requesterUrl || '').trim()
    );
  return db
    .prepare('SELECT * FROM missing_hymn_requests WHERE id = ?')
    .get(Number(res.lastInsertRowid)) as unknown as MissingHymnRequest;
}

export function listMissingHymnRequests(limit = 30): MissingHymnRequest[] {
  return getDb()
    .prepare('SELECT * FROM missing_hymn_requests ORDER BY id DESC LIMIT ?')
    .all(limit) as unknown as MissingHymnRequest[];
}
