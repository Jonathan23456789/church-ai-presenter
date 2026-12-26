import { useEffect, useState } from 'react';
import type { BibleBook } from '../shared/types';

let cachedBooks: BibleBook[] | null = null;
let inflightBooks: Promise<BibleBook[]> | null = null;

export function useBibleBooks(initialBooks?: BibleBook[]): BibleBook[] {
  const [books, setBooks] = useState<BibleBook[]>(() => initialBooks && initialBooks.length > 0 ? initialBooks : cachedBooks || []);

  useEffect(() => {
    if (initialBooks && initialBooks.length > 0) {
      cachedBooks = initialBooks;
      setBooks(initialBooks);
      return;
    }
    if (cachedBooks && cachedBooks.length > 0) {
      setBooks(cachedBooks);
      return;
    }
    let active = true;
    if (!inflightBooks) {
      inflightBooks = fetch('/api/bible/books')
        .then((r) => (r.ok ? r.json() : []))
        .then((rows) => {
          const list = Array.isArray(rows) ? (rows as BibleBook[]) : [];
          if (list.length > 0) cachedBooks = list;
          return list;
        })
        .catch(() => [])
        .finally(() => {
          inflightBooks = null;
        });
    }
    void inflightBooks.then((list) => {
      if (active && list.length > 0) {
        setBooks(list);
      }
    });
    return () => {
      active = false;
    };
  }, [initialBooks]);

  return books;
}
