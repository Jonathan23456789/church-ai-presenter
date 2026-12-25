import './helpers/isolatedDbSetup';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { normalizeArabic, resolveBibleReference, searchBible, getDatabaseStats } from '../server/bibleService';
import { classifyIntentOffline } from '../server/intentService';
import {
  importHymnsFromContent,
  listHymns,
  deleteHymn,
  updateHymnSlides,
  getHymnById,
} from '../server/hymnService';
import { importHymnsFromUploadedFile } from '../server/verseviewImporter';
import { getDb } from '../server/db';

test('Database contains complete 66-book SVD and WEB translations', () => {
  const stats = getDatabaseStats();
  assert.equal(stats.verified, true);
  assert.equal(stats.booksTotal, 66);
  assert.equal(stats.otBooks, 39);
  assert.equal(stats.ntBooks, 27);
  const svd = stats.translations.find((t) => t.code === 'SVD');
  const web = stats.translations.find((t) => t.code === 'WEB');
  assert.ok(svd && svd.book_count === 66 && svd.chapter_count === 1189 && svd.verse_count >= 31100);
  assert.ok(web && web.book_count === 66 && web.chapter_count === 1189 && web.verse_count >= 31090);
});

test('Arabic normalization strips diacritics and normalizes Alef/Taa-Marbuta', () => {
  assert.equal(normalizeArabic('لِأَنَّهُ هَكَذَا أَحَبَّ ٱللهُ'), 'لانه هكذا احب الله');
});

test('Spoken Egyptian Arabic Bible reference resolves John 3:16 accurately', () => {
  const ref = resolveBibleReference('افتحوا إنجيل يوحنا الإصحاح الثالث والعدد السادس عشر');
  assert.ok(ref);
  assert.equal(ref.book.code, 'JHN');
  assert.equal(ref.chapter, 3);
  assert.equal(ref.verseStart, 16);

  const searchRes = searchBible('افتحوا إنجيل يوحنا الإصحاح الثالث والعدد السادس عشر', 'SVD');
  assert.equal(searchRes.verses.length, 1);
  assert.ok(normalizeArabic(searchRes.verses[0].text).includes('احب الله العالم'));
});

test('AI offline intent engine distinguishes PREACHING, BIBLE_REFERENCE, HYMN_REQUEST, lyric search, and stanza commands', () => {
  const preaching = classifyIntentOffline('لأن الله هكذا أحب العالم حتى بذل ابنه الوحيد لكي لا يهلك كل من يؤمن به');
  assert.equal(preaching.intent, 'PREACHING');
  assert.equal(preaching.command, 'NONE');

  const refCmd = classifyIntentOffline('افتحوا إنجيل يوحنا الإصحاح الثالث والعدد السادس عشر');
  assert.equal(refCmd.intent, 'BIBLE_REFERENCE');

  const hymnReq = classifyIntentOffline('خلونا نصلي بترنيمة عجيبة نعمة ربي');
  assert.equal(hymnReq.intent, 'HYMN_REQUEST');
  assert.ok(hymnReq.matchedHymn);

  const lyricSearch = classifyIntentOffline('ابحث عن ترنيمة فيها كلمة يسوع');
  assert.equal(lyricSearch.intent, 'HYMN_REQUEST');
  assert.equal(lyricSearch.command, 'NONE');
  assert.ok(lyricSearch.matchedHymns && lyricSearch.matchedHymns.length >= 1);

  const stanzaCmd = classifyIntentOffline('اعرض المقطع الثاني');
  assert.equal(stanzaCmd.intent, 'DIRECT_COMMAND');
  assert.equal(stanzaCmd.command, 'GOTO_STANZA');
  assert.equal(stanzaCmd.stanzaTarget, 2);

  const chorusCmd = classifyIntentOffline('اعرض القرار');
  assert.equal(chorusCmd.intent, 'DIRECT_COMMAND');
  assert.equal(chorusCmd.command, 'GOTO_STANZA');
  assert.equal(chorusCmd.stanzaTarget, 'chorus');

  const nextCmd = classifyIntentOffline('الآية التالية');
  assert.equal(nextCmd.intent, 'DIRECT_COMMAND');
  assert.equal(nextCmd.command, 'NEXT_SLIDE');

  const general = classifyIntentOffline('مساء الخير يا إخوة وأهلاً بكم');
  assert.equal(general.intent, 'GENERAL_SPEECH');
});

test('Hymn TXT import creates slides cleanly and can be edited & deleted', () => {
  const sampleTxt = `# ترنيمة اختبارية\n\n[العدد ١]\nهللويا للرب\nمجدك في السماء\n\n[القرار]\nنسبحك يا إلهنا`;
  const res = importHymnsFromContent('txt', sampleTxt, { language: 'ar', license: 'Church Owned' });
  assert.equal(res.imported, 1);
  const id = res.hymns[0].id;
  const found = listHymns({ q: 'ترنيمة اختبارية' });
  assert.ok(found.length >= 1);
  assert.equal(found[0].slides?.length, 2);

  // Manual slide division edit
  const updated = updateHymnSlides(id, [
    { section_type: 'verse', label: 'العدد ١', text_primary: 'هللويا للرب' },
    { section_type: 'verse', label: 'العدد ٢', text_primary: 'مجدك في السماء' },
    { section_type: 'chorus', label: 'القرار', text_primary: 'نسبحك يا إلهنا' },
  ]);
  assert.equal(updated.slides?.length, 3);
  assert.equal(getHymnById(id)?.slides?.[1].label, 'العدد ٢');

  deleteHymn(id);
});

test('VerseVIEW SQLite & XML importer parses bilingual fields, skips exact duplicates, and preserves distinct variants', () => {
  const tmpSqlite = path.join(os.tmpdir(), `vv_test_${Date.now()}.db`);
  const ext = new DatabaseSync(tmpSqlite);
  ext.exec(`
    CREATE TABLE songs (
      id INTEGER PRIMARY KEY,
      name TEXT,
      name2 TEXT,
      lyrics TEXT,
      lyrics2 TEXT,
      category TEXT,
      author TEXT,
      copyright TEXT
    );
  `);
  ext.prepare(
    'INSERT INTO songs (name, name2, lyrics, lyrics2, category, author, copyright) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(
    'ترنيمة اختبار فيرس فيو',
    'VerseVIEW Test Hymn',
    'يا رب السماوات\n\n[القرار]\nنرفع اسمك فوق كل اسم',
    'Ya Rab El Samawat\n\nNarfa Esmak',
    'تسبيح',
    'Test Contributor',
    'Test Attribution Only'
  );
  // Missing lyrics (corrupted record)
  ext.prepare('INSERT INTO songs (name, lyrics) VALUES (?, ?)').run('ترنيمة ناقصة', '');
  ext.close();

  const buf1 = fs.readFileSync(tmpSqlite);
  const report1 = importHymnsFromUploadedFile(buf1, 'verseview_test.db');
  assert.equal(report1.format, 'sqlite');
  assert.equal(report1.importedCount, 1);
  assert.equal(report1.errorCount, 1);

  // Re-importing exact same SQLite skips duplicate
  const reportDup = importHymnsFromUploadedFile(buf1, 'verseview_test_dup.db');
  assert.equal(reportDup.importedCount, 0);
  assert.equal(reportDup.duplicateSkippedCount, 1);

  // Importing XML with same Arabic title but modified lyrics preserves it as a distinct variant!
  const xmlSample = `<?xml version="1.0" encoding="UTF-8"?>
  <songs>
    <song>
      <name>ترنيمة اختبار فيرس فيو</name>
      <name2>VerseVIEW Test Hymn (Alt)</name2>
      <category>تسبيح</category>
      <copyright>Alt Version</copyright>
      <lyrics>
        <slide>يا رب السماوات والأرض كلها</slide>
        <slide type="chorus">نسبح اسمك إلى الأبد</slide>
      </lyrics>
    </song>
  </songs>`;
  const reportXml = importHymnsFromUploadedFile(Buffer.from(xmlSample, 'utf8'), 'verseview_variant.xml');
  assert.equal(reportXml.format, 'xml');
  assert.equal(reportXml.importedCount, 1);
  assert.equal(reportXml.variantsPreservedCount, 1);

  // Cleanup imported test hymns & import logs so DB stays clean
  for (const id of [...report1.importedHymnIds, ...reportXml.importedHymnIds]) {
    deleteHymn(id);
  }
  getDb()
    .prepare("DELETE FROM hymn_import_logs WHERE filename IN ('verseview_test.db', 'verseview_test_dup.db', 'verseview_variant.xml')")
    .run();
  if (fs.existsSync(tmpSqlite)) fs.unlinkSync(tmpSqlite);
});

import {
  assertSafePublicHttpUrl,
  buildSearchVariants,
  cleanSearchQuery,
  runUniversalHymnSearch,
} from '../server/universalHymnFinder';

test('Universal Hymn Finder query cleaner & variant builder handles Egyptian Arabic, Franco, and topics', () => {
  assert.equal(cleanSearchQuery('هات ترنيمة ليك وحدك'), 'ليك وحدك');
  assert.equal(cleanSearchQuery('Find the hymn that starts with Amazing Grace'), 'Amazing Grace');

  const arVariants = buildSearchVariants('هات ترنيمة ليك وحدك');
  assert.ok(arVariants.variants.includes('ليك وحدك'));
  assert.ok(arVariants.variants.includes('لك وحدك'));

  const franco = buildSearchVariants('lik wahdak');
  assert.ok(franco.variants.includes('ليك وحدك'));

  const copticTopic = buildSearchVariants('هات ترنيمة عن الصليب باللغة القبطية');
  assert.equal(copticTopic.wantCoptic, true);
  assert.ok(copticTopic.topicTerms.includes('صليب') && copticTopic.topicTerms.includes('cross'));
});

test('SSRF protection blocks localhost, loopback, private IPs, metadata endpoints, and non-HTTP schemes', async () => {
  await assert.rejects(() => assertSafePublicHttpUrl('http://127.0.0.1:3000/api/health'));
  await assert.rejects(() => assertSafePublicHttpUrl('http://localhost:8000/health'));
  await assert.rejects(() => assertSafePublicHttpUrl('http://169.254.169.254/latest/meta-data/'));
  await assert.rejects(() => assertSafePublicHttpUrl('http://192.168.1.50/admin'));
  await assert.rejects(() => assertSafePublicHttpUrl('file:///etc/passwd'));
  await assert.rejects(() => assertSafePublicHttpUrl('https://st-takla.org:8443/songs'));
});

test('Universal Hymn Finder offline mode searches local SQLite cleanly and voice commands classify accurately', async () => {
  const res = await runUniversalHymnSearch({
    query: 'عجيبة نعمة ربي',
    language: 'all',
    allowOnline: false,
  });
  assert.ok(res.results.length >= 1);
  assert.equal(res.providers[0].providerId, 'local_sqlite');
  assert.equal(res.providers[0].status, 'ok');

  const uCmd = classifyIntentOffline('هات ترنيمة ليك وحدك');
  assert.equal(uCmd.intent, 'HYMN_REQUEST');
  assert.equal(uCmd.command, 'UNIVERSAL_SEARCH');

  const uEnCmd = classifyIntentOffline('Find the hymn that starts with Amazing Grace');
  assert.equal(uEnCmd.intent, 'HYMN_REQUEST');
  assert.equal(uEnCmd.command, 'UNIVERSAL_SEARCH');

  const showFirst = classifyIntentOffline('اعرض النتيجة الأولى');
  assert.equal(showFirst.intent, 'DIRECT_COMMAND');
  assert.equal(showFirst.command, 'SHOW_SEARCH_RESULT');
  assert.equal(showFirst.searchResultIndex, 1);

  const saveCmd = classifyIntentOffline('احفظ الترنيمة في مكتبتي');
  assert.equal(saveCmd.intent, 'DIRECT_COMMAND');
  assert.equal(saveCmd.command, 'SAVE_ACTIVE_HYMN');

  // Preaching safety check
  const sermon = classifyIntentOffline('لأن الله هكذا أحب العالم وبنتكلم النهاردة عن الغفران والمحبة');
  assert.equal(sermon.intent, 'PREACHING');
  assert.equal(sermon.command, 'NONE');
});

import {
  DEFAULT_BACKOFF_DELAYS_MS,
  executeWithRetryAndFallback,
  extractGeminiErrorDetails,
  formatFriendlyGeminiError,
  GeminiApiError,
  GeminiRequestQueue,
  isRetryableGeminiStatus,
} from '../server/geminiClient';

test('Gemini error extractor & bilingual formatter strip raw JSON and detect 503/429/500/504 vs 400/403', () => {
  const raw503 = new Error(
    '{"error":{"code":503,"message":"The model is overloaded. Please try again later.","status":"UNAVAILABLE"}}'
  );
  const details503 = extractGeminiErrorDetails(raw503);
  assert.equal(details503.statusCode, 503);
  assert.equal(details503.apiStatus, 'UNAVAILABLE');
  assert.equal(details503.retryable, true);

  assert.equal(isRetryableGeminiStatus(503), true);
  assert.equal(isRetryableGeminiStatus(429), true);
  assert.equal(isRetryableGeminiStatus(500), true);
  assert.equal(isRetryableGeminiStatus(504), true);
  assert.equal(isRetryableGeminiStatus(400), false);
  assert.equal(isRetryableGeminiStatus(403), false);

  const friendly = formatFriendlyGeminiError(raw503, {
    attempts: 4,
    modelsTried: ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'],
  });
  assert.equal(friendly.httpStatus, 503);
  assert.ok(friendly.messageAr.includes('Gemini') && !friendly.messageAr.includes('{'));
  assert.ok(friendly.messageEn.includes('503') && !friendly.messageEn.includes('"error"'));
});

test('Gemini retry logic uses [1s, 2s, 4s, 8s] exponential backoff, max 4 primary attempts, and automatic model fallback', async () => {
  const recordedDelays: number[] = [];
  const callLog: Array<{ model: string; attempt: number }> = [];
  const statusPhases: string[] = [];

  const res = await executeWithRetryAndFallback({
    operation: 'analyze',
    primaryModel: 'gemini-4-hydrogen',
    fallbackModels: ['gemini-3.1-flash-lite'],
    backoffDelaysMs: DEFAULT_BACKOFF_DELAYS_MS,
    maxAttempts: 4,
    fallbackMaxAttempts: 2,
    queue: null,
    sleep: async (ms) => {
      recordedDelays.push(ms);
    },
    onStatus: (st) => {
      statusPhases.push(st.phase);
    },
    executeForModel: async (model, attempt) => {
      callLog.push({ model, attempt });
      if (model === 'gemini-4-hydrogen') {
        const codes = [503, 429, 500, 504];
        const code = codes[(attempt - 1) % codes.length];
        throw Object.assign(new Error(`{"error":{"code":${code},"status":"UNAVAILABLE"}}`), {
          status: code,
        });
      }
      return { ok: true, model };
    },
  });

  assert.equal(res.modelUsed, 'gemini-3.1-flash-lite');
  assert.equal(res.fallbackUsed, true);
  assert.equal(res.attempts, 5);
  assert.deepEqual(recordedDelays, [1000, 2000, 4000, 8000]);
  assert.equal(callLog.filter((c) => c.model === 'gemini-4-hydrogen').length, 4);
  assert.equal(callLog.filter((c) => c.model === 'gemini-3.1-flash-lite').length, 1);
  assert.ok(statusPhases.includes('retrying'));
  assert.ok(statusPhases.includes('fallback'));
  assert.ok(statusPhases.includes('succeeded'));
});

test('Gemini retry stops cleanly when both primary & fallback exhaust attempts and fails fast on 400 errors', async () => {
  let primaryCalls = 0;
  let fallbackCalls = 0;

  await assert.rejects(
    () =>
      executeWithRetryAndFallback({
        operation: 'analyze',
        primaryModel: 'gemini-4-hydrogen',
        fallbackModels: ['gemini-3.1-flash-lite'],
        maxAttempts: 4,
        fallbackMaxAttempts: 2,
        queue: null,
        sleep: async () => {},
        executeForModel: async (model) => {
          if (model === 'gemini-4-hydrogen') primaryCalls += 1;
          else fallbackCalls += 1;
          throw new Error('{"error":{"code":503,"status":"UNAVAILABLE"}}');
        },
      }),
    (err: unknown) => {
      assert.ok(err instanceof GeminiApiError);
      assert.equal(err.httpStatus, 503);
      assert.ok(err.messageAr.length > 10 && !err.messageAr.includes('{'));
      assert.ok(err.messageEn.length > 10 && !err.messageEn.includes('"error"'));
      return true;
    }
  );
  assert.equal(primaryCalls, 4);
  assert.equal(fallbackCalls, 2);

  // Non-retryable 400 error fails on attempt 1 immediately without retrying or falling back
  let badReqCalls = 0;
  await assert.rejects(
    () =>
      executeWithRetryAndFallback({
        operation: 'analyze',
        primaryModel: 'gemini-4-hydrogen',
        fallbackModels: ['gemini-3.1-flash-lite'],
        maxAttempts: 4,
        queue: null,
        sleep: async () => {
          throw new Error('Should not sleep on 400');
        },
        executeForModel: async () => {
          badReqCalls += 1;
          throw Object.assign(new Error('Invalid argument'), { status: 400 });
        },
      }),
    (err: unknown) => err instanceof GeminiApiError && err.httpStatus === 400
  );
  assert.equal(badReqCalls, 1);
});

test('GeminiRequestQueue serializes concurrent calls to prevent API overload', async () => {
  const queue = new GeminiRequestQueue({ maxConcurrent: 1, maxQueueSize: 10 });
  let currentActive = 0;
  let maxObservedActive = 0;
  const order: number[] = [];
  const queuedPositions: number[] = [];

  await Promise.all(
    [1, 2, 3, 4].map((idx) =>
      queue.enqueue(
        async () => {
          currentActive += 1;
          maxObservedActive = Math.max(maxObservedActive, currentActive);
          await new Promise((r) => setTimeout(r, 8));
          order.push(idx);
          currentActive -= 1;
          return idx;
        },
        (pos) => queuedPositions.push(pos)
      )
    )
  );

  assert.equal(maxObservedActive, 1);
  assert.deepEqual(order, [1, 2, 3, 4]);
  assert.deepEqual(queuedPositions, [1, 2, 3]);
});


