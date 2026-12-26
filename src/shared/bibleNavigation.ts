import type { BibleBook, BibleTranslationCode, UILanguage } from './types';

export type BibleReadingDisplayMode = 'chapter' | 'single' | 'verseByVerse';

export interface BibleChapterStepTarget {
  bookCode: string;
  chapter: number;
  verse: number;
}

export interface BibleVerseStepTarget {
  bookCode: string;
  chapter: number;
  verse: number | 'last';
  needsChapterLoad: boolean;
}

export function getBookChapterCount(books: BibleBook[], bookCode: string): number {
  const book = books.find((b) => b.code === bookCode);
  return Math.max(1, book?.chapter_count || 1);
}

export function canStepBibleChapter(
  books: BibleBook[],
  bookCode: string,
  chapter: number,
  delta: -1 | 1
): boolean {
  if (books.length === 0) {
    return delta < 0 ? chapter > 1 : false;
  }
  const idx = books.findIndex((b) => b.code === bookCode);
  if (idx < 0) {
    return delta < 0 ? chapter > 1 : false;
  }
  if (delta < 0) {
    return chapter > 1 || idx > 0;
  }
  const maxCh = Math.max(1, books[idx].chapter_count || 1);
  return chapter < maxCh || idx < books.length - 1;
}

export function getStepBibleChapterTarget(
  books: BibleBook[],
  bookCode: string,
  chapter: number,
  delta: -1 | 1
): BibleChapterStepTarget | null {
  if (delta < 0) {
    if (chapter > 1) {
      return { bookCode, chapter: chapter - 1, verse: 1 };
    }
    const idx = books.findIndex((b) => b.code === bookCode);
    if (idx > 0) {
      const prevBook = books[idx - 1];
      return {
        bookCode: prevBook.code,
        chapter: Math.max(1, prevBook.chapter_count || 1),
        verse: 1,
      };
    }
    return null;
  }

  const maxCh = getBookChapterCount(books, bookCode);
  if (chapter < maxCh) {
    return { bookCode, chapter: chapter + 1, verse: 1 };
  }
  const idx = books.findIndex((b) => b.code === bookCode);
  if (idx >= 0 && idx < books.length - 1) {
    const nextBook = books[idx + 1];
    return { bookCode: nextBook.code, chapter: 1, verse: 1 };
  }
  return null;
}

export function canStepBibleVerse(
  books: BibleBook[],
  bookCode: string,
  chapter: number,
  verse: number,
  chapterVerseCount: number,
  delta: -1 | 1
): boolean {
  if (delta < 0) {
    return verse > 1 || canStepBibleChapter(books, bookCode, chapter, -1);
  }
  const safeCount = Math.max(1, chapterVerseCount);
  return verse < safeCount || canStepBibleChapter(books, bookCode, chapter, 1);
}

export function getStepBibleVerseTarget(
  books: BibleBook[],
  bookCode: string,
  chapter: number,
  verse: number,
  chapterVerseCount: number,
  delta: -1 | 1
): BibleVerseStepTarget | null {
  const safeCount = Math.max(1, chapterVerseCount);
  const safeVerse = Math.max(1, Math.min(verse, safeCount));

  if (delta > 0) {
    if (safeVerse < safeCount) {
      return {
        bookCode,
        chapter,
        verse: safeVerse + 1,
        needsChapterLoad: false,
      };
    }
    const nextCh = getStepBibleChapterTarget(books, bookCode, chapter, 1);
    if (!nextCh) return null;
    return {
      bookCode: nextCh.bookCode,
      chapter: nextCh.chapter,
      verse: 1,
      needsChapterLoad: true,
    };
  }

  if (safeVerse > 1) {
    return {
      bookCode,
      chapter,
      verse: safeVerse - 1,
      needsChapterLoad: false,
    };
  }
  const prevCh = getStepBibleChapterTarget(books, bookCode, chapter, -1);
  if (!prevCh) return null;
  return {
    bookCode: prevCh.bookCode,
    chapter: prevCh.chapter,
    verse: 'last',
    needsChapterLoad: true,
  };
}

export function formatBibleRefLabel(
  books: BibleBook[],
  bookCode: string,
  chapter: number,
  verseStart: number,
  verseEnd: number | undefined,
  translation: BibleTranslationCode,
  lang: UILanguage
): string {
  const bk = books.find((b) => b.code === bookCode);
  const bookName = bk
    ? translation === 'SVD'
      ? bk.name_ar
      : lang === 'ar' && bk.name_ar
      ? bk.name_ar
      : bk.name_en
    : bookCode;
  const range = verseEnd && verseEnd > verseStart ? `${verseStart}-${verseEnd}` : `${verseStart}`;
  return `${bookName} ${chapter}:${range}`;
}
