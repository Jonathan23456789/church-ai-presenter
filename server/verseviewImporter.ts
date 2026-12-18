import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import AdmZip from 'adm-zip';
import { XMLParser } from 'fast-xml-parser';
import { computeHymnContentHash, getDb, rebuildHymnsFts } from './db';
import { normalizeArabic } from './bibleService';
import { createHymn, type HymnInput } from './hymnService';
import type { HymnImportIssue, HymnImportReport } from '../src/shared/types';

export interface ParsedHymnCandidate {
  recordIndex: number;
  title: string;
  title_ar?: string;
  title_en?: string;
  title_cop?: string;
  lyrics_ar?: string;
  lyrics_en?: string;
  lyrics_cop?: string;
  transliteration?: string;
  language?: 'ar' | 'cop' | 'en' | 'bilingual';
  category?: string;
  keywords?: string;
  author?: string;
  source?: string;
  license?: string;
  copyright_info?: string;
  attribution?: string;
  slides: Array<{
    section_type: 'verse' | 'chorus' | 'bridge' | 'intro';
    label: string;
    text_primary: string;
    text_secondary?: string;
  }>;
}

export interface ParseResult {
  format: string;
  candidates: ParsedHymnCandidate[];
  errors: HymnImportIssue[];
}

function cleanMarkup(raw: string): string {
  return (raw || '')
    .replace(/\r\n/g, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>\s*<p[^>]*>/gi, '\n\n')
    .replace(/<\/?(p|div|font|b|i|u|span)[^>]*>/gi, '')
    .trim();
}

/**
 * Split VerseVIEW / Tasbeehna lyrics into readable presentation slides.
 * Supports VerseVIEW <slide>, blank lines, [Chorus]/[القرار]/[Verse N], or V1:/C: tags.
 */
export function splitHymnTextToSlides(
  primaryRaw: string,
  secondaryRaw = '',
  isArabic = true
): Array<{
  section_type: 'verse' | 'chorus' | 'bridge' | 'intro';
  label: string;
  text_primary: string;
  text_secondary?: string;
}> {
  const cleanPrimary = cleanMarkup(primaryRaw);
  const cleanSecondary = cleanMarkup(secondaryRaw);

  const primaryBlocks = /<slide\b[^>]*>/i.test(primaryRaw)
    ? primaryRaw
        .split(/<slide\b[^>]*>|<\/slide>/i)
        .map((s) => cleanMarkup(s))
        .filter(Boolean)
    : cleanPrimary
        .split(/\n\s*\n|\s*\|\|\s*/)
        .map((s) => s.trim())
        .filter(Boolean);

  const secondaryBlocks = /<slide\b[^>]*>/i.test(secondaryRaw)
    ? secondaryRaw
        .split(/<slide\b[^>]*>|<\/slide>/i)
        .map((s) => cleanMarkup(s))
        .filter(Boolean)
    : cleanSecondary
        ? cleanSecondary
            .split(/\n\s*\n|\s*\|\|\s*/)
            .map((s) => s.trim())
            .filter(Boolean)
        : [];

  if (primaryBlocks.length === 0 && cleanPrimary) {
    primaryBlocks.push(cleanPrimary);
  }

  let verseCounter = 0;
  return primaryBlocks.map((block, idx) => {
    const lines = block.split('\n').map((l) => l.trimRight());
    const first = (lines[0] || '').trim();
    let section_type: 'verse' | 'chorus' | 'bridge' | 'intro' = 'verse';
    let label = '';

    if (/^\[(chorus|c|قرار|القرار)\]/i.test(first) || /^(chorus|قرار|القرار)\s*[:\-]?$/i.test(first)) {
      section_type = 'chorus';
      label = isArabic ? 'القرار' : 'Chorus';
      lines.shift();
    } else if (/^\[(bridge|جسر)\]/i.test(first)) {
      section_type = 'bridge';
      label = isArabic ? 'جسر' : 'Bridge';
      lines.shift();
    } else if (/^\[(.+)\]$/.test(first)) {
      label = first.replace(/^\[|\]$/g, '').trim();
      if (/chorus|قرار/i.test(label)) section_type = 'chorus';
      lines.shift();
    } else if (/^(?:V|Verse|العدد|مقطع)\s*(\d+)\s*[:\-]?$/i.test(first)) {
      label = first.replace(/[:\-]+$/, '').trim();
      lines.shift();
    } else if (/^(?:C|Chorus)\s*:\s*/i.test(first)) {
      section_type = 'chorus';
      label = isArabic ? 'القرار' : 'Chorus';
      lines[0] = first.replace(/^(?:C|Chorus)\s*:\s*/i, '');
    } else {
      verseCounter += 1;
      label = isArabic ? `العدد ${verseCounter}` : `Verse ${verseCounter}`;
    }

    const body = lines.join('\n').trim() || block.trim();
    const sec = secondaryBlocks[idx] ? secondaryBlocks[idx].trim() : '';

    return {
      section_type,
      label: label || (isArabic ? `مقطع ${idx + 1}` : `Slide ${idx + 1}`),
      text_primary: body,
      ...(sec ? { text_secondary: sec } : {}),
    };
  });
}

function detectLanguage(text: string, hint?: string): 'ar' | 'cop' | 'en' | 'bilingual' {
  const hasAr = /[\u0600-\u06FF]/.test(text);
  const hasCop = /[\u2C80-\u2CFF\u0370-\u03FF]/.test(text);
  const hasLatin = /[A-Za-z]{4,}/.test(text);
  if (hasCop) return 'cop';
  if (hasAr && hasLatin && hint?.toLowerCase().includes('bilingual')) return 'bilingual';
  if (hasAr) return 'ar';
  return 'en';
}

function parseSqliteBuffer(buffer: Buffer, filename: string): ParseResult {
  const tempPath = path.join(
    os.tmpdir(),
    `verseview_import_${Date.now()}_${Math.random().toString(36).slice(2)}.db`
  );
  const candidates: ParsedHymnCandidate[] = [];
  const errors: HymnImportIssue[] = [];

  try {
    fs.writeFileSync(tempPath, buffer);
    const extDb = new DatabaseSync(tempPath, { readOnly: true });

    const tables = (
      extDb.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as Array<{ name: string }>
    ).map((t) => t.name);

    // VerseVIEW SQLite usually uses `songs` or `song`
    const songTable =
      tables.find((t) => /^(songs|song|hymns|lyrics)$/i.test(t)) ||
      tables.find((t) => /song|hymn|lyric/i.test(t));

    if (!songTable) {
      extDb.close();
      return {
        format: 'sqlite',
        candidates: [],
        errors: [
          {
            recordIndex: 0,
            title: filename,
            reason: `No songs/hymns table found in SQLite file (tables: ${tables.join(', ') || 'none'})`,
          },
        ],
      };
    }

    const safeIdent = `"${songTable.replace(/"/g, '""')}"`;
    const cols = (
      extDb.prepare(`PRAGMA table_info(${safeIdent})`).all() as Array<{ name: string }>
    ).map((c) => c.name);
    const colLowerMap = new Map<string, string>();
    cols.forEach((c) => colLowerMap.set(c.toLowerCase(), c));
    const pick = (row: Record<string, unknown>, names: string[]): string => {
      for (const n of names) {
        const real = colLowerMap.get(n.toLowerCase());
        if (real && row[real] !== null && row[real] !== undefined) {
          const val = String(row[real]).trim();
          if (val) return val;
        }
      }
      return '';
    };

    const rows = extDb.prepare(`SELECT * FROM ${safeIdent}`).all() as Array<Record<string, unknown>>;
    rows.forEach((row, idx) => {
      try {
        const rawTitle = pick(row, ['name', 'title', 'title_ar', 'song_title', 'arabic_title']);
        const rawTitle2 = pick(row, ['name2', 'title2', 'title_en', 'english_title', 'sub_title']);
        const rawLyrics = pick(row, ['lyrics', 'lyrics_ar', 'text', 'content', 'song_lyrics', 'body']);
        const rawLyrics2 = pick(row, ['lyrics2', 'lyrics_en', 'transliteration', 'translation']);
        const title = rawTitle || rawTitle2;

        if (!title) {
          errors.push({ recordIndex: idx + 1, title: '(untitled)', reason: 'Missing song title' });
          return;
        }
        if (!rawLyrics && !rawLyrics2) {
          errors.push({ recordIndex: idx + 1, title, reason: 'Missing song lyrics' });
          return;
        }

        const primaryLyrics = rawLyrics || rawLyrics2;
        const secondaryLyrics = rawLyrics && rawLyrics2 ? rawLyrics2 : '';
        const isArabic = /[\u0600-\u06FF]/.test(`${title} ${primaryLyrics}`);
        const slides = splitHymnTextToSlides(primaryLyrics, secondaryLyrics, isArabic);
        if (slides.length === 0) {
          errors.push({ recordIndex: idx + 1, title, reason: 'Could not extract any lyric slides' });
          return;
        }

        const category = pick(row, ['category', 'cat', 'book', 'section']) || 'VerseVIEW Import';
        const author = pick(row, ['author', 'writer', 'composer']) || 'Tasbeehna / VerseVIEW Contributors';
        const copyrightInfo = pick(row, ['copyright', 'copy', 'copyright_info', 'license']);
        const keywords = pick(row, ['tags', 'keywords', 'key', 'search_title']);
        const font = pick(row, ['font', 'font2']);
        const translit = /[\u0600-\u06FF]/.test(primaryLyrics) && secondaryLyrics && !/[\u0600-\u06FF]/.test(secondaryLyrics)
          ? secondaryLyrics
          : '';

        candidates.push({
          recordIndex: idx + 1,
          title,
          title_ar: /[\u0600-\u06FF]/.test(title) ? title : /[\u0600-\u06FF]/.test(rawTitle2) ? rawTitle2 : '',
          title_en: !/[\u0600-\u06FF]/.test(title) ? title : !/[\u0600-\u06FF]/.test(rawTitle2) ? rawTitle2 : '',
          lyrics_ar: /[\u0600-\u06FF]/.test(primaryLyrics) ? cleanMarkup(primaryLyrics) : '',
          lyrics_en: !/[\u0600-\u06FF]/.test(primaryLyrics) ? cleanMarkup(primaryLyrics) : '',
          transliteration: translit ? cleanMarkup(translit) : '',
          language: detectLanguage(`${title} ${primaryLyrics}`, font),
          category,
          keywords,
          author,
          source: `VerseVIEW SQLite (${filename})`,
          license: copyrightInfo || 'Imported from VerseVIEW database',
          copyright_info: copyrightInfo || 'Contributed via VerseVIEW / Tasbeehna archive (verify usage rights)',
          attribution: `${author}${copyrightInfo ? ` · ${copyrightInfo}` : ''}`,
          slides,
        });
      } catch (err) {
        errors.push({
          recordIndex: idx + 1,
          title: `Record #${idx + 1}`,
          reason: (err as Error).message,
        });
      }
    });

    extDb.close();
  } finally {
    if (fs.existsSync(tempPath)) {
      fs.unlinkSync(tempPath);
    }
  }

  return { format: 'sqlite', candidates, errors };
}

function asArray<T>(val: T | T[] | undefined | null): T[] {
  if (val === undefined || val === null) return [];
  return Array.isArray(val) ? val : [val];
}

function extractXmlText(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'string' || typeof val === 'number') return String(val).trim();
  if (typeof val === 'object') {
    const obj = val as Record<string, unknown>;
    if (typeof obj['#text'] === 'string' || typeof obj['#text'] === 'number') {
      return String(obj['#text']).trim();
    }
  }
  return '';
}

function parseXmlContent(xmlText: string, filename: string): ParseResult {
  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '@_',
    trimValues: true,
    parseTagValue: false,
  });
  const doc = parser.parse(xmlText) as Record<string, unknown>;
  const root = (doc.songs || doc.songBook || doc.songbook || doc.hymns || doc) as Record<string, unknown>;
  const songNodes = [
    ...asArray(root.song),
    ...asArray(root.hymn),
    ...asArray(doc.song),
  ] as Array<Record<string, unknown>>;

  const candidates: ParsedHymnCandidate[] = [];
  const errors: HymnImportIssue[] = [];

  songNodes.forEach((node, idx) => {
    try {
      const title =
        extractXmlText(node.name) ||
        extractXmlText(node.title) ||
        extractXmlText(node.title_ar) ||
        extractXmlText(node.name2);
      const title2 = extractXmlText(node.name2) || extractXmlText(node.title2) || extractXmlText(node.title_en);

      if (!title) {
        errors.push({ recordIndex: idx + 1, title: '(untitled)', reason: 'Missing <name> or <title> in XML' });
        return;
      }

      // Handle VerseVIEW <slide> children inside <lyrics> OR raw string inside <lyrics>
      let slides: ParsedHymnCandidate['slides'] = [];
      let rawJoined = '';

      const lyricsNode = node.lyrics as unknown;
      if (lyricsNode && typeof lyricsNode === 'object' && !Array.isArray(lyricsNode)) {
        const lObj = lyricsNode as Record<string, unknown>;
        const slideItems = [...asArray(lObj.slide), ...asArray(lObj.verse), ...asArray(lObj.stanza)];
        if (slideItems.length > 0) {
          slides = slideItems
            .map((sItem, sIdx) => {
              const sObj = typeof sItem === 'object' && sItem !== null ? (sItem as Record<string, unknown>) : {};
              const txt = cleanMarkup(extractXmlText(sItem));
              const typeAttr = String(sObj['@_type'] || sObj['@_section'] || 'verse').toLowerCase();
              const isChorus = /chorus|قرار/i.test(typeAttr) || /^(قرار|\[قرار\]|\[chorus\])/i.test(txt);
              return {
                section_type: (isChorus ? 'chorus' : 'verse') as 'verse' | 'chorus',
                label:
                  extractXmlText(sObj['@_label']) ||
                  (isChorus ? (/[\u0600-\u06FF]/.test(txt) ? 'القرار' : 'Chorus') : `Slide ${sIdx + 1}`),
                text_primary: txt.replace(/^\[(chorus|القرار|قرار)\]\s*/i, '').trim(),
              };
            })
            .filter((s) => s.text_primary.length > 0);
          rawJoined = slides.map((s) => s.text_primary).join('\n\n');
        } else {
          rawJoined = cleanMarkup(extractXmlText(lyricsNode));
        }
      } else {
        rawJoined = cleanMarkup(extractXmlText(lyricsNode) || extractXmlText(node.text));
      }

      const lyrics2 = cleanMarkup(extractXmlText(node.lyrics2) || extractXmlText(node.transliteration));
      if (slides.length === 0 && rawJoined) {
        const isAr = /[\u0600-\u06FF]/.test(`${title} ${rawJoined}`);
        slides = splitHymnTextToSlides(rawJoined, lyrics2, isAr);
      }

      if (slides.length === 0) {
        errors.push({ recordIndex: idx + 1, title, reason: 'Empty lyrics in XML record' });
        return;
      }

      const category = extractXmlText(node.category) || 'VerseVIEW XML';
      const author = extractXmlText(node.author) || 'Tasbeehna / VerseVIEW Contributors';
      const copyrightInfo = extractXmlText(node.copyright) || extractXmlText(node.copy);
      const keywords = extractXmlText(node.tags) || extractXmlText(node.keywords) || extractXmlText(node.key);
      const hasAr = /[\u0600-\u06FF]/.test(`${title} ${rawJoined}`);

      candidates.push({
        recordIndex: idx + 1,
        title,
        title_ar: hasAr ? title : '',
        title_en: !hasAr ? title : title2 && !/[\u0600-\u06FF]/.test(title2) ? title2 : '',
        lyrics_ar: hasAr ? rawJoined : '',
        lyrics_en: !hasAr ? rawJoined : '',
        transliteration: hasAr && lyrics2 && !/[\u0600-\u06FF]/.test(lyrics2) ? lyrics2 : '',
        language: detectLanguage(`${title} ${rawJoined}`),
        category,
        keywords,
        author,
        source: `VerseVIEW XML (${filename})`,
        license: copyrightInfo || 'Imported from VerseVIEW XML',
        copyright_info: copyrightInfo || 'Contributed via VerseVIEW / Tasbeehna archive (verify usage rights)',
        attribution: `${author}${copyrightInfo ? ` · ${copyrightInfo}` : ''}`,
        slides,
      });
    } catch (err) {
      errors.push({
        recordIndex: idx + 1,
        title: `XML Record #${idx + 1}`,
        reason: (err as Error).message,
      });
    }
  });

  return { format: 'xml', candidates, errors };
}

function parseJsonContent(content: string, filename: string): ParseResult {
  const parsed = JSON.parse(content);
  const rawList: Array<Record<string, unknown>> = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.songs)
    ? parsed.songs
    : Array.isArray(parsed?.hymns)
    ? parsed.hymns
    : [parsed];

  const candidates: ParsedHymnCandidate[] = [];
  const errors: HymnImportIssue[] = [];

  rawList.forEach((item, idx) => {
    try {
      const title = String(item.title || item.name || item.title_ar || '').trim();
      if (!title) {
        errors.push({ recordIndex: idx + 1, title: '(untitled)', reason: 'Missing title field in JSON' });
        return;
      }
      const rawLyrics = String(item.lyrics || item.lyrics_ar || item.text || '').trim();
      const isAr = /[\u0600-\u06FF]/.test(`${title} ${rawLyrics}`);
      const slides = Array.isArray(item.slides)
        ? (item.slides as Array<Record<string, unknown>>).map((s, sIdx) => ({
            section_type: ((s.section_type as string) === 'chorus' ? 'chorus' : 'verse') as 'verse' | 'chorus',
            label: String(s.label || `Slide ${sIdx + 1}`),
            text_primary: String(s.text_primary || s.text || '').trim(),
            text_secondary: s.text_secondary ? String(s.text_secondary).trim() : undefined,
          }))
        : splitHymnTextToSlides(rawLyrics, String(item.lyrics_en || item.lyrics2 || ''), isAr);

      const validSlides = slides.filter((s) => s.text_primary.length > 0);
      if (validSlides.length === 0) {
        errors.push({ recordIndex: idx + 1, title, reason: 'No lyric slides found' });
        return;
      }

      candidates.push({
        recordIndex: idx + 1,
        title,
        title_ar: item.title_ar ? String(item.title_ar) : isAr ? title : '',
        title_en: item.title_en ? String(item.title_en) : !isAr ? title : '',
        title_cop: item.title_cop ? String(item.title_cop) : '',
        lyrics_ar: item.lyrics_ar ? String(item.lyrics_ar) : isAr ? validSlides.map((s) => s.text_primary).join('\n\n') : '',
        lyrics_en: item.lyrics_en ? String(item.lyrics_en) : !isAr ? validSlides.map((s) => s.text_primary).join('\n\n') : '',
        transliteration: item.transliteration ? String(item.transliteration) : '',
        language: (item.language as 'ar' | 'cop' | 'en' | 'bilingual') || detectLanguage(`${title} ${rawLyrics}`),
        category: String(item.category || 'Church Import'),
        keywords: String(item.keywords || ''),
        author: String(item.author || 'Church Archive'),
        source: String(item.source || `JSON Import (${filename})`),
        license: String(item.license || 'Church Imported Archive'),
        copyright_info: String(item.copyright_info || item.copyright || item.license || ''),
        attribution: String(item.attribution || ''),
        slides: validSlides,
      });
    } catch (err) {
      errors.push({ recordIndex: idx + 1, title: `JSON #${idx + 1}`, reason: (err as Error).message });
    }
  });

  return { format: 'json', candidates, errors };
}

function parseDelimitedRow(line: string, delimiter: string): string[] {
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
    } else if (ch === delimiter && !inQuotes) {
      result.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  result.push(cur);
  return result;
}

function parseCsvContent(content: string, filename: string, delimiter = ','): ParseResult {
  const lines = content.replace(/\r\n/g, '\n').split('\n').filter((l) => l.trim().length > 0);
  if (lines.length < 2) {
    return {
      format: 'csv',
      candidates: [],
      errors: [{ recordIndex: 0, title: filename, reason: 'CSV must have header row and at least 1 hymn row' }],
    };
  }
  const headers = parseDelimitedRow(lines[0], delimiter).map((h) => h.trim().toLowerCase());
  const candidates: ParsedHymnCandidate[] = [];
  const errors: HymnImportIssue[] = [];

  for (let i = 1; i < lines.length; i++) {
    const cols = parseDelimitedRow(lines[i], delimiter);
    const row: Record<string, string> = {};
    headers.forEach((h, idx) => {
      row[h] = (cols[idx] || '').trim();
    });
    const title = row.title || row.title_ar || row.name || row.song;
    const lyrics = row.lyrics || row.lyrics_ar || row.text || row.slides;
    if (!title || !lyrics) {
      errors.push({
        recordIndex: i,
        title: title || `Row ${i}`,
        reason: 'Missing title or lyrics column',
      });
      continue;
    }
    const isAr = /[\u0600-\u06FF]/.test(`${title} ${lyrics}`);
    candidates.push({
      recordIndex: i,
      title,
      title_ar: row.title_ar || (isAr ? title : ''),
      title_en: row.title_en || (!isAr ? title : ''),
      transliteration: row.transliteration || '',
      language: (row.language as 'ar' | 'cop' | 'en' | 'bilingual') || detectLanguage(`${title} ${lyrics}`),
      category: row.category || 'Church Import',
      keywords: row.keywords || '',
      author: row.author || 'Church Archive',
      source: row.source || `CSV Import (${filename})`,
      license: row.license || 'Church Imported Archive',
      copyright_info: row.copyright_info || row.copyright || '',
      attribution: row.attribution || '',
      slides: splitHymnTextToSlides(lyrics, row.lyrics_en || '', isAr),
    });
  }

  return { format: 'csv', candidates, errors };
}

function parseTxtContent(content: string, filename: string): ParseResult {
  const blocks = content.replace(/\r\n/g, '\n').split(/\n={3,}\n|\n---HYMN---\n/).filter((b) => b.trim());
  const candidates: ParsedHymnCandidate[] = [];
  const errors: HymnImportIssue[] = [];

  blocks.forEach((hBlock, idx) => {
    const sections = hBlock.trim().split(/\n\s*\n/).filter((s) => s.trim());
    if (sections.length === 0) return;
    const firstLines = sections[0].split('\n');
    let title = firstLines[0].replace(/^#\s*|^Title:\s*/i, '').trim();
    const restOfFirst = firstLines.slice(1).join('\n').trim();
    const slideRaw = (restOfFirst ? [restOfFirst, ...sections.slice(1)] : sections.slice(1)).join('\n\n');
    if (!title) {
      errors.push({ recordIndex: idx + 1, title: `TXT #${idx + 1}`, reason: 'Missing hymn title' });
      return;
    }
    const body = slideRaw || title;
    if (slideRaw.length === 0) {
      title = title.split('\n')[0].slice(0, 60);
    }
    const isAr = /[\u0600-\u06FF]/.test(hBlock);
    candidates.push({
      recordIndex: idx + 1,
      title,
      title_ar: isAr ? title : '',
      title_en: !isAr ? title : '',
      language: detectLanguage(hBlock),
      category: 'Church Import',
      author: 'Church Archive',
      source: `TXT Import (${filename})`,
      license: 'Church Imported Archive',
      slides: splitHymnTextToSlides(body, '', isAr),
    });
  });

  return { format: 'txt', candidates, errors };
}

const MAX_ZIP_DEPTH = 2;
const MAX_ZIP_ENTRIES = 60;
const MAX_ZIP_ENTRY_BYTES = 25 * 1024 * 1024;
const MAX_ZIP_TOTAL_BYTES = 80 * 1024 * 1024;

export function parseUploadedBuffer(buffer: Buffer, filename: string, depth = 0): ParseResult {
  const ext = path.extname(filename).toLowerCase();
  const sqliteMagic = buffer.subarray(0, 16).toString('utf8').startsWith('SQLite format 3');

  if (ext === '.zip') {
    if (depth >= MAX_ZIP_DEPTH) {
      return {
        format: 'zip(rejected)',
        candidates: [],
        errors: [{ recordIndex: 0, title: filename, reason: 'Nested ZIP depth exceeds maximum limit' }],
      };
    }
    const zip = new AdmZip(buffer);
    const entries = zip.getEntries();
    if (entries.length > MAX_ZIP_ENTRIES) {
      return {
        format: 'zip(rejected)',
        candidates: [],
        errors: [{ recordIndex: 0, title: filename, reason: `ZIP archive exceeds max entry limit (${MAX_ZIP_ENTRIES})` }],
      };
    }
    const allCandidates: ParsedHymnCandidate[] = [];
    const allErrors: HymnImportIssue[] = [];
    let formatsFound: string[] = [];
    let totalExtractedBytes = 0;

    for (const entry of entries) {
      if (entry.isDirectory) continue;
      const innerName = path.basename(entry.entryName);
      if (innerName.startsWith('.') || innerName.startsWith('__MACOSX')) continue;
      const innerExt = path.extname(innerName).toLowerCase();
      if (!['.db', '.sqlite', '.sqlite3', '.vvsong', '.xml', '.vvxml', '.json', '.csv', '.tsv', '.txt'].includes(innerExt)) {
        continue;
      }
      const declaredSize = Number(entry.header?.size || 0);
      if (declaredSize > MAX_ZIP_ENTRY_BYTES || totalExtractedBytes + declaredSize > MAX_ZIP_TOTAL_BYTES) {
        allErrors.push({
          recordIndex: 0,
          title: innerName,
          reason: 'ZIP entry exceeds safe uncompressed size limit',
        });
        continue;
      }
      const entryBuf = entry.getData();
      totalExtractedBytes += entryBuf.length;
      if (entryBuf.length > MAX_ZIP_ENTRY_BYTES || totalExtractedBytes > MAX_ZIP_TOTAL_BYTES) {
        allErrors.push({
          recordIndex: 0,
          title: innerName,
          reason: 'ZIP archive decompressed payload exceeds safe total limit',
        });
        break;
      }
      const sub = parseUploadedBuffer(entryBuf, innerName, depth + 1);
      formatsFound.push(sub.format);
      allCandidates.push(...sub.candidates);
      allErrors.push(...sub.errors);
    }
    if (formatsFound.length === 0) {
      allErrors.push({
        recordIndex: 0,
        title: filename,
        reason: 'ZIP archive did not contain any supported .db, .sqlite, .xml, .json, .csv, or .txt files',
      });
    }
    return {
      format: `zip(${Array.from(new Set(formatsFound)).join('+') || 'empty'})`,
      candidates: allCandidates,
      errors: allErrors,
    };
  }

  if (sqliteMagic || ['.db', '.sqlite', '.sqlite3', '.vvsong'].includes(ext)) {
    if (!sqliteMagic) {
      return {
        format: 'sqlite',
        candidates: [],
        errors: [{ recordIndex: 0, title: filename, reason: 'File extension is SQLite, but header is not SQLite format 3' }],
      };
    }
    return parseSqliteBuffer(buffer, filename);
  }

  const text = buffer.toString('utf8').replace(/^\uFEFF/, '');
  if (ext === '.xml' || ext === '.vvxml' || text.trimStart().startsWith('<')) {
    return parseXmlContent(text, filename);
  }
  if (ext === '.json' || text.trimStart().startsWith('[') || text.trimStart().startsWith('{')) {
    return parseJsonContent(text, filename);
  }
  if (ext === '.tsv') {
    return parseCsvContent(text, filename, '\t');
  }
  if (ext === '.csv') {
    return parseCsvContent(text, filename, ',');
  }
  return parseTxtContent(text, filename);
}

/**
 * Inspect, deduplicate/preserve variants, import into SQLite, and emit a complete HymnImportReport.
 */
export function importHymnsFromUploadedFile(
  buffer: Buffer,
  filename: string,
  options?: {
    skipExactDuplicates?: boolean;
    defaultSource?: string;
    defaultLicense?: string;
  }
): HymnImportReport {
  const skipExactDuplicates = options?.skipExactDuplicates !== false;
  const parsed = parseUploadedBuffer(buffer, filename);
  const db = getDb();

  // Build in-memory index of existing hymns for duplicate vs variant detection
  const existingRows = db
    .prepare('SELECT id, title, title_normalized, title_ar, title_en, content_hash FROM hymns')
    .all() as Array<{
    id: number;
    title: string;
    title_normalized: string;
    title_ar: string;
    title_en: string;
    content_hash: string;
  }>;

  const byHash = new Map<string, number>();
  const byTitleNorm = new Map<string, number>();
  for (const r of existingRows) {
    if (r.content_hash) byHash.set(r.content_hash, r.id);
    if (r.title_normalized) byTitleNorm.set(r.title_normalized, r.id);
    if (r.title_ar) byTitleNorm.set(normalizeArabic(r.title_ar), r.id);
    if (r.title_en) byTitleNorm.set(normalizeArabic(r.title_en), r.id);
  }

  const duplicates: HymnImportIssue[] = [];
  const variants: HymnImportIssue[] = [];
  const errors: HymnImportIssue[] = [...parsed.errors];
  const importedHymnIds: number[] = [];

  for (const cand of parsed.candidates) {
    try {
      const joinedPrimary = cand.slides.map((s) => s.text_primary).join('\n\n');
      const joinedSecondary = cand.slides.map((s) => s.text_secondary || '').filter(Boolean).join('\n\n');
      const hashBasis = `${cand.lyrics_ar || ''}\n${cand.lyrics_en || ''}\n${cand.lyrics_cop || ''}\n${joinedPrimary}\n${joinedSecondary}`;
      const hash = computeHymnContentHash(hashBasis);
      const normTitle = normalizeArabic(cand.title_ar || cand.title);

      const exactHashOwner = byHash.get(hash);
      const sameTitleOwner = byTitleNorm.get(normTitle);

      if (exactHashOwner && skipExactDuplicates) {
        duplicates.push({
          recordIndex: cand.recordIndex,
          title: cand.title,
          reason: `Exact duplicate of existing hymn #${exactHashOwner} (identical lyrics hash)`,
        });
        continue;
      }

      let duplicateOfId: number | null = null;
      if (sameTitleOwner) {
        duplicateOfId = sameTitleOwner;
        variants.push({
          recordIndex: cand.recordIndex,
          title: cand.title,
          reason: `Preserved as distinct version/variant of existing hymn #${sameTitleOwner}`,
        });
      } else if (exactHashOwner) {
        duplicateOfId = exactHashOwner;
        duplicates.push({
          recordIndex: cand.recordIndex,
          title: cand.title,
          reason: `Imported duplicate copy linked to hymn #${exactHashOwner}`,
        });
      }

      const hymnInput: HymnInput = {
        title: cand.title,
        title_ar: cand.title_ar,
        title_en: cand.title_en,
        title_cop: cand.title_cop,
        lyrics_ar: cand.lyrics_ar,
        lyrics_en: cand.lyrics_en,
        lyrics_cop: cand.lyrics_cop,
        transliteration: cand.transliteration,
        language: cand.language || 'ar',
        category: cand.category || 'VerseVIEW Import',
        keywords: cand.keywords || '',
        author: cand.author || 'Tasbeehna / VerseVIEW Contributors',
        source: options?.defaultSource || cand.source || `Imported (${filename})`,
        license: options?.defaultLicense || cand.license || 'Imported Archive',
        copyright_info: cand.copyright_info || cand.license || '',
        attribution: cand.attribution || '',
        duplicate_of_id: duplicateOfId,
        slides: cand.slides,
      };

      const created = createHymn(hymnInput, true);
      importedHymnIds.push(created.id);
      byHash.set(hash, created.id);
      if (!byTitleNorm.has(normTitle)) byTitleNorm.set(normTitle, created.id);
    } catch (err) {
      errors.push({
        recordIndex: cand.recordIndex,
        title: cand.title,
        reason: (err as Error).message,
      });
    }
  }

  rebuildHymnsFts(db);

  const report: HymnImportReport = {
    filename,
    format: parsed.format,
    totalParsed: parsed.candidates.length + parsed.errors.length,
    importedCount: importedHymnIds.length,
    variantsPreservedCount: variants.length,
    duplicateSkippedCount: skipExactDuplicates ? duplicates.length : 0,
    errorCount: errors.length,
    duplicates,
    variants,
    errors,
    importedHymnIds,
    timestamp: new Date().toISOString(),
  };

  db.prepare(
    `INSERT INTO hymn_import_logs (
       filename, format, total_parsed, imported_count, variants_count, duplicate_skipped_count, error_count, report_json
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    report.filename,
    report.format,
    report.totalParsed,
    report.importedCount,
    report.variantsPreservedCount,
    report.duplicateSkippedCount,
    report.errorCount,
    JSON.stringify(report)
  );

  return report;
}
