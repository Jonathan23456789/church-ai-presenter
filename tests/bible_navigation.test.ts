import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canStepBibleChapter,
  canStepBibleVerse,
  formatBibleRefLabel,
  getBookChapterCount,
  getStepBibleChapterTarget,
  getStepBibleVerseTarget,
} from '../src/shared/bibleNavigation';
import type { BibleBook } from '../src/shared/types';

const SAMPLE_BOOKS: BibleBook[] = [
  { id: 1, code: 'GEN', name_ar: 'التكوين', name_en: 'Genesis', testament: 'OT', chapter_count: 50, aliases_ar: '', aliases_en: '' },
  { id: 2, code: 'EXO', name_ar: 'الخروج', name_en: 'Exodus', testament: 'OT', chapter_count: 40, aliases_ar: '', aliases_en: '' },
  { id: 3, code: 'REV', name_ar: 'الرؤيا', name_en: 'Revelation', testament: 'NT', chapter_count: 22, aliases_ar: '', aliases_en: '' },
];

test('getBookChapterCount returns book chapter count with safe fallback', () => {
  assert.equal(getBookChapterCount(SAMPLE_BOOKS, 'GEN'), 50);
  assert.equal(getBookChapterCount(SAMPLE_BOOKS, 'EXO'), 40);
  assert.equal(getBookChapterCount(SAMPLE_BOOKS, 'UNKNOWN'), 1);
});

test('Chapter stepping handles intra-book, cross-book rollover, and Genesis/Revelation boundaries', () => {
  assert.equal(canStepBibleChapter(SAMPLE_BOOKS, 'GEN', 1, -1), false);
  assert.equal(getStepBibleChapterTarget(SAMPLE_BOOKS, 'GEN', 1, -1), null);

  assert.equal(canStepBibleChapter(SAMPLE_BOOKS, 'GEN', 5, 1), true);
  assert.deepEqual(getStepBibleChapterTarget(SAMPLE_BOOKS, 'GEN', 5, 1), {
    bookCode: 'GEN',
    chapter: 6,
    verse: 1,
  });

  // Genesis 50 -> Exodus 1 rollover
  assert.deepEqual(getStepBibleChapterTarget(SAMPLE_BOOKS, 'GEN', 50, 1), {
    bookCode: 'EXO',
    chapter: 1,
    verse: 1,
  });

  // Exodus 1 prev -> Genesis 50 rollover
  assert.deepEqual(getStepBibleChapterTarget(SAMPLE_BOOKS, 'EXO', 1, -1), {
    bookCode: 'GEN',
    chapter: 50,
    verse: 1,
  });

  // Last chapter of Revelation cannot step forward
  assert.equal(canStepBibleChapter(SAMPLE_BOOKS, 'REV', 22, 1), false);
  assert.equal(getStepBibleChapterTarget(SAMPLE_BOOKS, 'REV', 22, 1), null);
});

test('Verse stepping handles same-chapter, end-of-chapter rollover, and backward "last" verse rollover', () => {
  // Genesis 5:3 -> Genesis 5:4
  assert.deepEqual(getStepBibleVerseTarget(SAMPLE_BOOKS, 'GEN', 5, 3, 32, 1), {
    bookCode: 'GEN',
    chapter: 5,
    verse: 4,
    needsChapterLoad: false,
  });

  // Genesis 5:32 (last verse) -> Genesis 6:1
  assert.deepEqual(getStepBibleVerseTarget(SAMPLE_BOOKS, 'GEN', 5, 32, 32, 1), {
    bookCode: 'GEN',
    chapter: 6,
    verse: 1,
    needsChapterLoad: true,
  });

  // Genesis 6:1 prev -> Genesis 5:last
  assert.deepEqual(getStepBibleVerseTarget(SAMPLE_BOOKS, 'GEN', 6, 1, 22, -1), {
    bookCode: 'GEN',
    chapter: 5,
    verse: 'last',
    needsChapterLoad: true,
  });

  // Genesis 50:26 -> Exodus 1:1
  assert.deepEqual(getStepBibleVerseTarget(SAMPLE_BOOKS, 'GEN', 50, 26, 26, 1), {
    bookCode: 'EXO',
    chapter: 1,
    verse: 1,
    needsChapterLoad: true,
  });

  // Exodus 1:1 prev -> Genesis 50:last
  assert.deepEqual(getStepBibleVerseTarget(SAMPLE_BOOKS, 'EXO', 1, 1, 22, -1), {
    bookCode: 'GEN',
    chapter: 50,
    verse: 'last',
    needsChapterLoad: true,
  });

  // Boundaries
  assert.equal(canStepBibleVerse(SAMPLE_BOOKS, 'GEN', 1, 1, 31, -1), false);
  assert.equal(getStepBibleVerseTarget(SAMPLE_BOOKS, 'GEN', 1, 1, 31, -1), null);
  assert.equal(canStepBibleVerse(SAMPLE_BOOKS, 'REV', 22, 21, 21, 1), false);
  assert.equal(getStepBibleVerseTarget(SAMPLE_BOOKS, 'REV', 22, 21, 21, 1), null);
});

test('formatBibleRefLabel renders Arabic and English reference strings accurately', () => {
  assert.equal(formatBibleRefLabel(SAMPLE_BOOKS, 'GEN', 5, 3, 3, 'SVD', 'ar'), 'التكوين 5:3');
  assert.equal(formatBibleRefLabel(SAMPLE_BOOKS, 'GEN', 5, 3, 6, 'WEB', 'en'), 'Genesis 5:3-6');
});
