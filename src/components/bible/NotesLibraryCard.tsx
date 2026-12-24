// © 2026 Jonathan. All Rights Reserved.
// Group 7 (#42, #43, #44): Enhanced Notes Library Search, Edit, Tagging/Pinning, and Scripture Reference Validator.
import React, { useEffect, useState } from 'react';
import { CheckCircle2, Pencil, Pin, Plus, Search, StickyNote, X } from 'lucide-react';
import { studioFetch } from '../../utils/studioApi';
import type { UILanguage } from '../../shared/types';

interface EnhancedNote {
  id: number;
  segment_title: string;
  note_text: string;
  category: string;
  tags?: string[];
  tags_json?: string;
  is_pinned: number | boolean;
  updated_at: string;
}

function getNoteTags(n: EnhancedNote): string[] {
  if (Array.isArray(n.tags)) return n.tags.map(String).filter(Boolean);
  try {
    const arr = JSON.parse(n.tags_json || '[]');
    return Array.isArray(arr) ? arr.map(String).filter(Boolean) : [];
  } catch {
    return [];
  }
}

export const NotesLibraryCard: React.FC<{ lang: UILanguage }> = ({ lang }) => {
  const isAr = lang === 'ar';
  const [notes, setNotes] = useState<EnhancedNote[]>([]);
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('');
  const [editingId, setEditingId] = useState<number | null>(null);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [tags, setTags] = useState('');
  const [newCat, setNewCat] = useState('general');
  const [pinned, setPinned] = useState(false);

  const [refInput, setRefInput] = useState('');
  const [refResult, setRefResult] = useState<string>('');

  const loadNotes = async () => {
    try {
      const params = new URLSearchParams();
      if (q.trim()) params.set('q', q.trim());
      if (category) params.set('category', category);
      const rows = await studioFetch<EnhancedNote[]>(`/api/notes/library?${params.toString()}`);
      if (Array.isArray(rows)) setNotes(rows);
    } catch {
      // ignore transient error
    }
  };

  useEffect(() => {
    loadNotes();
  }, [q, category]);

  const resetForm = () => {
    setEditingId(null);
    setTitle('');
    setBody('');
    setTags('');
    setNewCat('general');
    setPinned(false);
  };

  const handleSaveNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!body.trim()) return;
    try {
      await studioFetch('/api/notes/library', {
        method: 'POST',
        body: JSON.stringify({
          id: editingId ?? undefined,
          title: title.trim() || (isAr ? 'ملاحظة جديدة' : 'New Note'),
          noteText: body.trim(),
          category: newCat,
          tags: tags.split(',').map((t) => t.trim()).filter(Boolean),
          isPinned: pinned,
        }),
      });
      resetForm();
      loadNotes();
    } catch {
      // ignore transient error
    }
  };

  const handleStartEdit = (n: EnhancedNote) => {
    setEditingId(n.id);
    setTitle(n.segment_title);
    setBody(n.note_text);
    setNewCat(n.category || 'general');
    setTags(getNoteTags(n).join(', '));
    setPinned(Boolean(n.is_pinned));
  };

  const handleTogglePin = async (n: EnhancedNote) => {
    try {
      await studioFetch('/api/notes/library', {
        method: 'POST',
        body: JSON.stringify({
          id: n.id,
          title: n.segment_title,
          noteText: n.note_text,
          category: n.category || 'general',
          tags: getNoteTags(n),
          isPinned: !n.is_pinned,
        }),
      });
      loadNotes();
    } catch {
      // ignore transient error
    }
  };

  const handleValidateRef = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!refInput.trim()) return;
    const res = await fetch('/api/content-ai/correct-reference', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ query: refInput.trim() }),
    });
    if (res.ok) {
      const data = await res.json();
      const s = data?.suggestion;
      if (s && typeof s === 'object') {
        const verseRange =
          s.chapter && s.verseStart
            ? ` ${s.chapter}:${s.verseStart}${s.verseEnd && s.verseEnd !== s.verseStart ? `-${s.verseEnd}` : ''}`
            : s.chapter
            ? ` ${s.chapter}`
            : '';
        const primaryRef = String(s.correctedQuery || s.suggestedRef || s.reference || s.corrected || '').trim();
        const localized = isAr
          ? `${s.bookNameAr || s.bookNameEn || ''}${verseRange}`.trim()
          : `${s.bookNameEn || s.bookNameAr || ''}${verseRange}`.trim();
        const conf = typeof s.confidence === 'number' ? ` (${Math.round(s.confidence * 100)}%)` : '';
        const reason = String(isAr ? s.reasonAr || s.messageAr || '' : s.reasonEn || s.messageEn || '').trim();
        const line = [primaryRef || localized, localized && localized !== primaryRef ? localized : '', reason]
          .filter(Boolean)
          .join(' — ');
        setRefResult(`${line || (isAr ? 'تم التحقق من الشاهد.' : 'Reference validated.')}${conf}`);
      } else {
        setRefResult(isAr ? 'الصيغة صحيحة أو لا توجد اقتراحات تصحيح.' : 'Reference looks valid (no correction needed).');
      }
    } else {
      setRefResult(isAr ? 'تعذر التحقق من الشاهد.' : 'Could not validate reference.');
    }
  };

  return (
    <div data-testid="notes-library-card" className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <section className="studio-surface rounded-2xl p-5 space-y-3 text-xs">
        <h3 className="text-sm font-semibold flex items-center gap-2">
          <StickyNote className="w-4 h-4 text-[var(--accent-ink)]" />
          <span>{isAr ? 'مكتبة الملاحظات والبحث والتصنيف' : 'Enhanced Notes Library & Search'}</span>
        </h3>
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 absolute top-1/2 -translate-y-1/2 start-2.5 text-[var(--text-muted)]" />
            <input
              data-testid="notes-search-input"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={isAr ? 'ابحث في الملاحظات أو الوسوم...' : 'Search notes or tags...'}
              className="w-full bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-lg ps-8 pe-3 py-1.5"
            />
          </div>
          <select
            data-testid="notes-filter-category"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-lg px-2 py-1.5"
          >
            <option value="">{isAr ? 'الكل' : 'All'}</option>
            <option value="general">{isAr ? 'عام' : 'General'}</option>
            <option value="sermon">{isAr ? 'عظة' : 'Sermon'}</option>
            <option value="study">{isAr ? 'دراسة' : 'Study'}</option>
            <option value="worship">{isAr ? 'تسبيح' : 'Worship'}</option>
          </select>
        </div>

        <form onSubmit={handleSaveNote} className="studio-well rounded-xl p-3 space-y-2">
          <div className="flex gap-2">
            <input
              data-testid="note-title-input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={isAr ? 'عنوان الملاحظة' : 'Note title'}
              className="flex-1 bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg px-2.5 py-1.5"
            />
            <select
              data-testid="note-category-select"
              value={newCat}
              onChange={(e) => setNewCat(e.target.value)}
              className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg px-2 py-1.5"
            >
              <option value="general">{isAr ? 'عام' : 'General'}</option>
              <option value="sermon">{isAr ? 'عظة' : 'Sermon'}</option>
              <option value="study">{isAr ? 'دراسة' : 'Study'}</option>
              <option value="worship">{isAr ? 'تسبيح' : 'Worship'}</option>
            </select>
          </div>
          <textarea
            data-testid="note-body-input"
            rows={2}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder={isAr ? 'محتوى الملاحظة...' : 'Write note...'}
            className="w-full bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg px-2.5 py-1.5"
          />
          <div className="flex flex-wrap items-center gap-2">
            <input
              data-testid="note-tags-input"
              value={tags}
              onChange={(e) => setTags(e.target.value)}
              placeholder={isAr ? 'وسوم مفصولة بفاصلة' : 'Tags (comma-separated)'}
              className="flex-1 min-w-[140px] bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg px-2.5 py-1"
            />
            <label className="inline-flex items-center gap-1 cursor-pointer">
              <input
                data-testid="note-pin-checkbox"
                type="checkbox"
                checked={pinned}
                onChange={(e) => setPinned(e.target.checked)}
              />
              <Pin className="w-3 h-3" />
            </label>
            {editingId !== null && (
              <button
                type="button"
                onClick={resetForm}
                className="studio-btn-secondary px-2 py-1 rounded-lg inline-flex items-center gap-1 cursor-pointer"
              >
                <X className="w-3 h-3" /> {isAr ? 'إلغاء' : 'Cancel'}
              </button>
            )}
            <button
              data-testid="note-save-btn"
              type="submit"
              className="studio-btn-primary px-3 py-1 rounded-lg inline-flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> {editingId !== null ? (isAr ? 'تحديث' : 'Update') : isAr ? 'حفظ' : 'Save'}
            </button>
          </div>
        </form>

        <div className="space-y-1.5 max-h-48 overflow-y-auto">
          {notes.map((n) => (
            <div key={n.id} data-testid={`note-item-${n.id}`} className="studio-well rounded-lg px-3 py-2 space-y-0.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold flex items-center gap-1">
                  {n.is_pinned ? <Pin className="w-3 h-3 text-[var(--accent-ink)]" /> : null}
                  {n.segment_title}
                </span>
                <div className="flex items-center gap-1.5">
                  <span className="text-[10px] text-[var(--accent-ink)]">{n.category}</span>
                  <button
                    type="button"
                    aria-label={isAr ? 'تثبيت أو إلغاء التثبيت' : 'Toggle pin'}
                    onClick={() => handleTogglePin(n)}
                    className={`cursor-pointer ${n.is_pinned ? 'text-[var(--accent-ink)]' : 'text-[var(--text-muted)]'}`}
                  >
                    <Pin className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    aria-label={isAr ? 'تعديل الملاحظة' : 'Edit note'}
                    onClick={() => handleStartEdit(n)}
                    className="text-[var(--text-secondary)] hover:text-[var(--accent-ink)] cursor-pointer"
                  >
                    <Pencil className="w-3 h-3" />
                  </button>
                </div>
              </div>
              <p className="text-[var(--text-secondary)] line-clamp-2">{n.note_text}</p>
            </div>
          ))}
          {notes.length === 0 && (
            <p className="text-[var(--text-secondary)] text-center py-3">
              {isAr ? 'لا توجد ملاحظات مطابقة.' : 'No matching notes.'}
            </p>
          )}
        </div>
      </section>

      <section className="studio-surface rounded-2xl p-5 space-y-3 text-xs">
        <h3 className="text-sm font-semibold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-[var(--accent-ink)]" />
          <span>{isAr ? 'التحقق وتصحيح الشاهد الكتابي' : 'Scripture Reference Validator'}</span>
        </h3>
        <p className="text-[var(--text-secondary)]">
          {isAr
            ? 'تحقق من صيغة الشاهد العربي أو الإنجليزي دون تعديل محتواك تلقائياً ودون إنترنت.'
            : 'Validate and suggest corrections for Arabic or English Scripture references offline without modifying your content.'}
        </p>
        <form onSubmit={handleValidateRef} className="flex gap-2">
          <input
            data-testid="ref-validator-input"
            value={refInput}
            onChange={(e) => setRefInput(e.target.value)}
            placeholder={isAr ? 'مثال: يوحنا 3:16 أو jhn 3:16' : 'e.g. jhn 3:16 or John 3:16'}
            className="flex-1 bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-lg px-3 py-2"
          />
          <button data-testid="ref-validator-btn" type="submit" className="studio-btn-primary px-4 py-2 rounded-lg font-semibold cursor-pointer">
            {isAr ? 'تحقق' : 'Validate'}
          </button>
        </form>
        {refResult && (
          <div data-testid="ref-validator-result" dir="auto" className="studio-well rounded-xl p-3 font-medium text-[var(--accent-ink)] break-words">
            {refResult}
          </div>
        )}
      </section>
    </div>
  );
};
