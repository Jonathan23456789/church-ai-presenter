import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { closeDb, reopenDb, getDb } from '../server/db';
import {
  createCustomReadingPlan,
  getBibleReadingPlan,
  getCrossReferencesForPassage,
  getParallelBibleChapter,
  listBibleReadingPlans,
  listCommentaries,
  listDictionaryEntries,
  searchBibleByMeaning,
  toggleReadingPlanEntryComplete,
} from '../server/bibleStudyService';
import { normalizeArabic } from '../server/bibleService';
import { getState } from '../server/presentationState';

test('Step 2: Bible Reading Plans, Cross Refs, Commentary, Dictionary, Parallel View & Meaning Search (#8-#13)', async (t) => {
  const prevDbPath = process.env.CHURCHLY_DB_PATH;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'churchly-step2-'));
  const isolatedDbPath = path.join(tmpDir, 'step2_isolated.db');
  process.env.CHURCHLY_DB_PATH = isolatedDbPath;
  const db = reopenDb();

  // Seed WEB translation & extra authentic verses ONLY inside isolated test DB
  db.prepare(
    `INSERT OR IGNORE INTO translations (code, name_ar, name_en, language, direction, license, source_name, source_url, attribution, book_count, chapter_count, verse_count)
     VALUES ('WEB', 'الكتاب الإنجليزي العالمي', 'World English Bible', 'en', 'ltr', 'Public Domain', 'eBible.org', 'https://ebible.org', 'Public Domain WEB', 66, 1189, 31102)`
  ).run();
  db.prepare(
    `INSERT OR IGNORE INTO books (id, code, testament, name_ar, name_en, aliases_ar, aliases_en, chapter_count)
     VALUES (45, 'ROM', 'NT', 'رومية', 'Romans', 'رومية|رو', 'Romans|Rom', 16)`
  ).run();

  const insertVerse = db.prepare(
    `INSERT OR IGNORE INTO verses (translation_code, book_id, book_code, chapter, verse, text, text_normalized)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  );
  const insertFts = db.prepare(
    `INSERT INTO verses_fts (translation_code, book_code, chapter, verse, text, text_normalized)
     VALUES (?, ?, ?, ?, ?, ?)`
  );

  const extraVerses: Array<[string, number, string, number, number, string]> = [
    ['SVD', 43, 'JHN', 3, 17, 'لأنه لم يرسل الله ابنه إلى العالم ليدين العالم، بل ليخلص به العالم.'],
    ['WEB', 43, 'JHN', 3, 16, 'For God so loved the world, that he gave his one and only Son, that whoever believes in him should not perish, but have eternal life.'],
    ['WEB', 19, 'PSA', 23, 1, 'Yahweh is my shepherd; I shall lack nothing.'],
    ['SVD', 45, 'ROM', 5, 8, 'ولكن الله بين محبته لنا، لأنه ونحن بعد خطاة مات المسيح لأجلنا.'],
  ];
  for (const [tr, bkId, bk, ch, vs, txt] of extraVerses) {
    const norm = normalizeArabic(txt);
    insertVerse.run(tr, bkId, bk, ch, vs, txt, norm);
    insertFts.run(tr, bk, ch, vs, txt, norm);
  }

  t.after(() => {
    closeDb();
    if (prevDbPath === undefined) {
      delete process.env.CHURCHLY_DB_PATH;
    } else {
      process.env.CHURCHLY_DB_PATH = prevDbPath;
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  await t.test('#8 Bible Reading Plans: seeded plans, progress tracking, custom plan, zero /present side-effects', () => {
    const beforeSlideTitle = getState().activeTitle;
    const plans = listBibleReadingPlans();
    assert.ok(plans.length >= 3, 'Should seed daily, weekly, and monthly reading plans');
    assert.ok(plans.some((p) => p.cadence === 'daily'));
    assert.ok(plans.some((p) => p.cadence === 'weekly'));
    assert.ok(plans.some((p) => p.cadence === 'monthly'));

    const johnPlan = getBibleReadingPlan(plans[0].id);
    assert.ok(johnPlan && johnPlan.entries && johnPlan.entries.length === 21);
    const firstEntryId = johnPlan.entries[0].id;
    const toggled = toggleReadingPlanEntryComplete(firstEntryId, true);
    assert.equal(toggled.entry.completed, true);
    assert.equal(toggled.plan?.completed_days, 1);
    assert.ok((toggled.plan?.percent_complete || 0) > 0);

    const custom = createCustomReadingPlan({
      title_ar: 'خطة صوم أسبوعية',
      title_en: 'Weekly Fast Plan',
      cadence: 'weekly',
      entries: [
        { book_code: 'PSA', chapter_start: 23, title_ar: 'مزمور ٢٣', title_en: 'Psalm 23' },
        { book_code: 'JHN', chapter_start: 3, title_ar: 'يوحنا ٣', title_en: 'John 3' },
      ],
    });
    assert.equal(custom.is_custom, true);
    assert.equal(custom.entries?.length, 2);
    assert.equal(getState().activeTitle, beforeSlideTitle, 'Reading plan updates never auto-project to /present');
  });

  await t.test('#9 Bible Cross References distinguish verified dataset vs suggestions & never invent missing text', () => {
    const refs = getCrossReferencesForPassage({
      bookCode: 'JHN',
      chapter: 3,
      verse: 16,
      translation: 'SVD',
    });
    assert.ok(refs.some((r) => r.confidence_kind === 'verified_dataset'));
    assert.ok(refs.some((r) => r.confidence_kind === 'thematic_suggestion'));

    const romRef = refs.find((r) => r.to_book_code === 'ROM');
    assert.ok(romRef?.preview_text?.includes('محبته'), 'Includes real SQLite verse preview when present');

    const absentRef = refs.find((r) => r.to_book_code === 'EPH');
    assert.equal(absentRef?.preview_text, '', 'Never fabricates verse text for missing passages');
  });

  await t.test('#10 Bible Commentary Library enforces attribution metadata and is_scripture=false', () => {
    const res = listCommentaries({ bookCode: 'JHN', chapter: 3, page: 1, pageSize: 10 });
    assert.ok(res.items.length >= 2);
    for (const item of res.items) {
      assert.equal(item.is_scripture, false);
      assert.ok(item.author.length > 0);
      assert.ok(item.source_name.length > 0);
      assert.ok(item.license.length > 0);
    }

    const searched = listCommentaries({ q: 'Shepherd' });
    assert.ok(searched.items.some((i) => i.book_code === 'PSA'));
  });

  await t.test('#11 Bible Dictionary searches AR+EN terms, categories & clickable related passages', () => {
    const arRes = listDictionaryEntries({ q: 'النعمة' });
    assert.ok(arRes.items.some((d) => d.slug === 'grace'));
    assert.ok(arRes.items[0].related_refs.length > 0);

    const enRes = listDictionaryEntries({ q: 'Jerusalem', category: 'place' });
    assert.equal(enRes.items.length, 1);
    assert.equal(enRes.items[0].slug, 'jerusalem');
  });

  await t.test('#12 Parallel Bible View strictly aligns verses and NEVER silently substitutes missing translations/verses', () => {
    const parallel = getParallelBibleChapter({
      translations: ['SVD', 'WEB', 'MISSING_TR'],
      bookCode: 'JHN',
      chapter: 3,
    });
    const svdCol = parallel.columns.find((c) => c.translationCode === 'SVD');
    const webCol = parallel.columns.find((c) => c.translationCode === 'WEB');
    const missingCol = parallel.columns.find((c) => c.translationCode === 'MISSING_TR');

    assert.equal(svdCol?.status, 'ok');
    assert.equal(webCol?.status, 'ok');
    assert.equal(missingCol?.status, 'missing_translation');

    const row16 = parallel.rows.find((r) => r.verse === 16);
    assert.ok(row16?.cells.SVD.verse?.text);
    assert.ok(row16?.cells.WEB.verse?.text);
    assert.equal(row16?.cells.MISSING_TR.missing, true);

    const row17 = parallel.rows.find((r) => r.verse === 17);
    assert.ok(row17?.cells.SVD.verse?.text);
    assert.equal(row17?.cells.WEB.verse, null, 'Verse 17 absent in WEB must remain null');
    assert.equal(row17?.cells.WEB.missing, true, 'Missing verse explicitly flagged');

    const missingCh = getParallelBibleChapter({
      translations: ['SVD', 'WEB'],
      bookCode: 'PSA',
      chapter: 99,
    });
    assert.equal(missingCh.columns[0].status, 'missing_chapter');
    assert.equal(missingCh.columns[1].status, 'missing_chapter');
  });

  await t.test('#13 Bible Search by Meaning ranks exact/phrase/semantic hits with AR+EN match explanations', () => {
    const arMeaning = searchBibleByMeaning({ query: 'محبة الله', translation: 'SVD', limit: 10 });
    assert.ok(arMeaning.matchedConcepts.length >= 1);
    assert.ok(arMeaning.hits.some((h) => h.verse.book_code === 'JHN' && h.verse.verse === 16));
    assert.ok(arMeaning.hits.every((h) => h.matchReasonAr.length > 0 && h.matchReasonEn.length > 0));

    const enMeaning = searchBibleByMeaning({ query: 'shepherd', translation: 'WEB', limit: 10 });
    assert.ok(enMeaning.hits.some((h) => h.verse.book_code === 'PSA' && h.verse.verse === 1));
  });
});
