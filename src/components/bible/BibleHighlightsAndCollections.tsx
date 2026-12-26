// © 2026 Jonathan. All Rights Reserved.
// Persistent Bible Verse Highlights & Study Collections (strictly separates quoted scripture from user study notes).
import React, { useCallback, useEffect, useState } from 'react';
import { Bookmark, FolderPlus, Highlighter, Trash2 } from 'lucide-react';
import { studioFetch } from '../../utils/studioApi';
import { useBibleBooks } from '../../hooks/useBibleBooks';
import type { UILanguage } from '../../shared/types';

interface HighlightRow {
  id: number;
  translation: string;
  book_code: string;
  chapter: number;
  verse: number;
  color: string;
  note: string;
}

interface StudyCollectionRow {
  id: number;
  name: string;
  topic: string;
  description: string;
  items: Array<{
    id: number;
    translation: string;
    book_code: string;
    chapter: number;
    verse_start: number;
    verse_end: number;
    verse_text: string;
    study_note: string;
  }>;
}

const COLOR_DOT: Record<string, string> = {
  pink: 'bg-[#FF7066]',
  gold: 'bg-[#F2A65A]',
  blue: 'bg-[#176B87]',
  green: 'bg-[#20B8B0]',
  purple: 'bg-[#65D5CB]',
};

export const BibleHighlightsAndCollections: React.FC<{ lang: UILanguage }> = ({ lang }) => {
  const isAr = lang === 'ar';
  const books = useBibleBooks();
  const [highlights, setHighlights] = useState<HighlightRow[]>([]);
  const [collections, setCollections] = useState<StudyCollectionRow[]>([]);
  const [colName, setColName] = useState('');
  const [colTopic, setColTopic] = useState('');
  const [hlBook, setHlBook] = useState('JHN');
  const [hlChapter, setHlChapter] = useState(3);
  const [hlVerse, setHlVerse] = useState(16);
  const [hlVerseCount, setHlVerseCount] = useState(36);
  const [hlColor, setHlColor] = useState('pink');
  const [hlNote, setHlNote] = useState('');

  const load = useCallback(async () => {
    const [hRes, cRes] = await Promise.all([fetch('/api/bible/highlights'), fetch('/api/bible/study-collections')]);
    if (hRes.ok) setHighlights(await hRes.json());
    if (cRes.ok) setCollections(await cRes.json());
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    fetch(`/api/bible/chapter?translation=SVD&book=${encodeURIComponent(hlBook)}&chapter=${hlChapter}`)
      .then((r) => (r.ok ? r.json() : []))
      .then((rows) => {
        if (Array.isArray(rows) && rows.length > 0) {
          setHlVerseCount(rows.length);
          setHlVerse((prev) => Math.min(Math.max(1, prev), rows.length));
        }
      })
      .catch(() => {});
  }, [hlBook, hlChapter]);

  const currentBook = books.find((b) => b.code === hlBook);
  const maxChapters = Math.max(1, currentBook?.chapter_count || 1);

  const addHighlight = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await studioFetch('/api/bible/highlights', {
        method: 'POST',
        body: JSON.stringify({ translation: 'SVD', bookCode: hlBook, chapter: hlChapter, verse: hlVerse, color: hlColor, note: hlNote }),
      });
      setHlNote('');
      load();
    } catch {
      // ignore transient error
    }
  };

  const createCol = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!colName.trim()) return;
    try {
      await studioFetch('/api/bible/study-collections', {
        method: 'POST',
        body: JSON.stringify({ name: colName.trim(), topic: colTopic.trim() }),
      });
      setColName('');
      setColTopic('');
      load();
    } catch {
      // ignore transient error
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 mt-5" data-testid="bible-highlights-collections">
      <div className="studio-surface rounded-2xl p-5 space-y-3">
        <h3 className="text-sm font-bold flex items-center gap-2">
          <Highlighter className="w-4 h-4 text-[var(--accent-ink)]" />
          {isAr ? 'الآيات المميزة (Highlights)' : 'Verse Highlights'}
        </h3>
        <form onSubmit={addHighlight} className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
          {books.length > 0 ? (
            <select
              value={hlBook}
              onChange={(e) => {
                setHlBook(e.target.value);
                setHlChapter(1);
                setHlVerse(1);
              }}
              aria-label={isAr ? 'السفر' : 'Book'}
              className="studio-input rounded-lg px-2 py-1.5"
            >
              {books.map((b) => (
                <option key={b.code} value={b.code}>
                  {isAr ? b.name_ar : b.name_en}
                </option>
              ))}
            </select>
          ) : (
            <input value={hlBook} onChange={(e) => setHlBook(e.target.value.toUpperCase())} placeholder="JHN" className="studio-input rounded-lg px-2 py-1.5" />
          )}
          <select
            value={Math.min(hlChapter, maxChapters)}
            onChange={(e) => {
              setHlChapter(Number(e.target.value) || 1);
              setHlVerse(1);
            }}
            aria-label={isAr ? 'الإصحاح' : 'Chapter'}
            className="studio-input rounded-lg px-2 py-1.5 font-mono-tabular"
          >
            {Array.from({ length: maxChapters }, (_, i) => i + 1).map((ch) => (
              <option key={ch} value={ch}>
                {isAr ? `إصحاح ${ch}` : `Ch ${ch}`}
              </option>
            ))}
          </select>
          <select
            value={Math.min(hlVerse, Math.max(1, hlVerseCount))}
            onChange={(e) => setHlVerse(Number(e.target.value) || 1)}
            aria-label={isAr ? 'الآية' : 'Verse'}
            className="studio-input rounded-lg px-2 py-1.5 font-mono-tabular"
          >
            {Array.from({ length: Math.max(1, hlVerseCount, hlVerse) }, (_, i) => i + 1).map((vs) => (
              <option key={vs} value={vs}>
                {isAr ? `آية ${vs}` : `v.${vs}`}
              </option>
            ))}
          </select>
          <select value={hlColor} onChange={(e) => setHlColor(e.target.value)} className="studio-input rounded-lg px-2 py-1.5">
            <option value="pink">{isAr ? 'مرجاني' : 'Coral'}</option>
            <option value="gold">{isAr ? 'برتقالي دافئ' : 'Warm Orange'}</option>
            <option value="blue">{isAr ? 'أزرق محيطي' : 'Ocean Blue'}</option>
            <option value="green">{isAr ? 'تركواز' : 'Turquoise'}</option>
            <option value="purple">{isAr ? 'أكوا' : 'Soft Aqua'}</option>
          </select>
          <input
            value={hlNote}
            onChange={(e) => setHlNote(e.target.value)}
            placeholder={isAr ? 'ملاحظة دراسية (منفصلة عن نص الكتاب)...' : 'Study note (kept separate from Scripture)...'}
            className="col-span-2 sm:col-span-3 studio-input rounded-lg px-2.5 py-1.5"
          />
          <button type="submit" className="studio-btn-primary rounded-lg px-2 py-1.5 font-semibold" data-testid="add-highlight-btn">
            {isAr ? 'حفظ' : 'Save'}
          </button>
        </form>
        <div className="space-y-1.5 max-h-56 overflow-auto">
          {highlights.map((h) => (
            <div key={h.id} className="studio-well rounded-lg px-3 py-2 flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${COLOR_DOT[h.color] || 'bg-[#20B8B0]'}`} />
                <span className="font-semibold shrink-0">{h.book_code} {h.chapter}:{h.verse}</span>
                {h.note && <span className="text-[var(--text-secondary)] truncate">{h.note}</span>}
              </div>
              <button
                type="button"
                onClick={async () => { await studioFetch(`/api/bible/highlights/${h.id}`, { method: 'DELETE' }).catch(() => {}); load(); }}
                className="text-[var(--semantic-danger)]"
                aria-label="Delete highlight"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      </div>

      <div className="studio-surface rounded-2xl p-5 space-y-3">
        <h3 className="text-sm font-bold flex items-center gap-2">
          <Bookmark className="w-4 h-4 text-[var(--accent-ink)]" />
          {isAr ? 'مجموعات الدراسة الكتابية' : 'Bible Study Collections'}
        </h3>
        <form onSubmit={createCol} className="flex gap-2 text-xs">
          <input value={colName} onChange={(e) => setColName(e.target.value)} placeholder={isAr ? 'اسم المجموعة...' : 'Collection name...'} className="flex-1 studio-input rounded-lg px-2.5 py-1.5" data-testid="study-col-name-input" />
          <input value={colTopic} onChange={(e) => setColTopic(e.target.value)} placeholder={isAr ? 'الموضوع' : 'Topic'} className="w-28 studio-input rounded-lg px-2.5 py-1.5" />
          <button type="submit" className="studio-btn-primary rounded-lg px-3 py-1.5 font-semibold inline-flex items-center gap-1" data-testid="study-col-create-btn">
            <FolderPlus className="w-3.5 h-3.5" />
            {isAr ? 'إنشاء' : 'Create'}
          </button>
        </form>
        <div className="space-y-2 max-h-56 overflow-auto">
          {collections.map((c) => (
            <div key={c.id} className="studio-well rounded-lg px-3 py-2 flex items-center justify-between gap-2 text-xs">
              <div className="min-w-0">
                <div className="font-bold truncate">{c.name}</div>
                <div className="text-[11px] text-[var(--text-secondary)]">{c.topic || (isAr ? 'عام' : 'General')} · {c.items.length} {isAr ? 'آية' : 'passages'}</div>
              </div>
              <button
                type="button"
                onClick={async () => { await studioFetch(`/api/bible/study-collections/${c.id}`, { method: 'DELETE' }).catch(() => {}); load(); }}
                className="text-[var(--semantic-danger)]"
                aria-label="Delete study collection"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
