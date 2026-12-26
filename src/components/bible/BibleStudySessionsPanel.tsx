// © 2026 Jonathan. All Rights Reserved.
// Bible Study Sessions & Flexible Passage-Linked Notes Workspace:
// - Persistent study sessions & verse-linked notes in SQLite
// - Optional & flexible Bible linking (unlinked general study/sermon allowed, attach/change/remove link, multi-passage)
// - Structured Teaching / Application / Scripture outline blocks
// - One-click Send to Preview (PVW without touching PGM), Queue, or Live Projector
// - Strictly preserves verbatim Scripture vs custom teaching/note slides
import React, { useCallback, useEffect, useState } from 'react';
import {
  BookOpen,
  Check,
  Copy,
  Eye,
  FilePlus2,
  Link2,
  ListPlus,
  MonitorPlay,
  NotebookPen,
  Plus,
  Save,
  Trash2,
  Unlink,
  X,
} from 'lucide-react';
import { studioFetch } from '../../utils/studioApi';
import { useBibleBooks } from '../../hooks/useBibleBooks';
import type {
  BibleLinkedPassage,
  BibleStudyOutlineBlock,
  BibleStudySession,
  BibleTranslationCode,
  UILanguage,
} from '../../shared/types';

interface BibleStudySessionsPanelProps {
  lang: UILanguage;
  currentBookCode: string;
  currentBookLabel: string;
  currentChapter: number;
  currentVerseStart: number;
  currentVerseEnd: number;
  currentTranslation: BibleTranslationCode;
  onNavigatePassage: (bookCode: string, chapter: number, verse?: number, pushHistory?: boolean) => void;
  onRefreshState?: () => void;
  initialDraftTitle?: string;
  initialDraftNotes?: string;
  onConsumeInitialDraft?: () => void;
}

export const BibleStudySessionsPanel: React.FC<BibleStudySessionsPanelProps> = ({
  lang,
  currentBookCode,
  currentBookLabel,
  currentChapter,
  currentVerseStart,
  currentVerseEnd,
  currentTranslation,
  onNavigatePassage,
  onRefreshState,
  initialDraftTitle,
  initialDraftNotes,
  onConsumeInitialDraft,
}) => {
  const isAr = lang === 'ar';
  const books = useBibleBooks();
  const [sessions, setSessions] = useState<BibleStudySession[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ text: string; isError?: boolean } | null>(null);
  const [copiedGuide, setCopiedGuide] = useState(false);

  // Create session form (optional Bible linking)
  const [newTitle, setNewTitle] = useState('');
  const [newTopic, setNewTopic] = useState('');
  const [newIsLinked, setNewIsLinked] = useState(true);
  const [newBookCode, setNewBookCode] = useState(currentBookCode || 'JHN');
  const [newChapter, setNewChapter] = useState(currentChapter || 1);
  const [newVerseStart, setNewVerseStart] = useState(currentVerseStart || 1);
  const [newVerseEnd, setNewVerseEnd] = useState(currentVerseEnd || currentVerseStart || 1);

  // Active session draft edits
  const [editTitle, setEditTitle] = useState('');
  const [editTopic, setEditTopic] = useState('');
  const [editGeneralNotes, setEditGeneralNotes] = useState('');
  const [outlineBlocks, setOutlineBlocks] = useState<BibleStudyOutlineBlock[]>([]);

  // Active session flexible Bible link editor
  const [showLinkEditor, setShowLinkEditor] = useState(false);
  const [editIsLinked, setEditIsLinked] = useState(true);
  const [editBookCode, setEditBookCode] = useState(currentBookCode || 'JHN');
  const [editChapter, setEditChapter] = useState(currentChapter || 1);
  const [editVerseStart, setEditVerseStart] = useState(currentVerseStart || 1);
  const [editVerseEnd, setEditVerseEnd] = useState(currentVerseEnd || 1);
  const [editLinkedPassages, setEditLinkedPassages] = useState<BibleLinkedPassage[]>([]);

  // Add secondary passage picker
  const [addPBook, setAddPBook] = useState(currentBookCode || 'JHN');
  const [addPChapter, setAddPChapter] = useState(currentChapter || 1);
  const [addPVStart, setAddPVStart] = useState(currentVerseStart || 1);
  const [addPVEnd, setAddPVEnd] = useState(currentVerseEnd || 1);

  // Quick note attached to current selected verses
  const [newNoteText, setNewNoteText] = useState('');
  const [editingNoteId, setEditingNoteId] = useState<number | null>(null);
  const [editingNoteText, setEditingNoteText] = useState('');

  // New outline block quick input
  const [newBlockKind, setNewBlockKind] = useState<'teaching' | 'application'>('teaching');
  const [newBlockTitle, setNewBlockTitle] = useState('');
  const [newBlockBody, setNewBlockBody] = useState('');

  useEffect(() => {
    if (initialDraftTitle) {
      setNewTitle(initialDraftTitle);
      if (initialDraftNotes) {
        setNewNoteText(initialDraftNotes);
      }
      setNewIsLinked(true);
      setNewBookCode(currentBookCode || 'JHN');
      setNewChapter(currentChapter || 1);
      setNewVerseStart(currentVerseStart || 1);
      setNewVerseEnd(currentVerseEnd || currentVerseStart || 1);
      onConsumeInitialDraft?.();
    }
  }, [
    initialDraftTitle,
    initialDraftNotes,
    currentBookCode,
    currentChapter,
    currentVerseStart,
    currentVerseEnd,
    onConsumeInitialDraft,
  ]);

  const flash = (text: string, isError = false) => {
    setNotice({ text, isError });
    window.setTimeout(() => setNotice(null), 5000);
  };

  const getBookLabel = (code: string) => {
    const found = books.find((b) => b.code === code);
    if (!found) return code;
    return isAr ? found.name_ar : found.name_en;
  };

  const getMaxChapter = (code: string) => {
    const found = books.find((b) => b.code === code);
    return found?.chapter_count || 150;
  };

  const formatRef = (code: string, ch: number, vs: number, ve: number) => {
    if (!code || ch <= 0) return isAr ? 'غير مرتبط بنص كتابي' : 'Unlinked session';
    const label = getBookLabel(code);
    if (vs <= 0) return `${label} ${ch}`;
    return ve > vs ? `${label} ${ch}:${vs}-${ve}` : `${label} ${ch}:${vs}`;
  };

  const loadSessions = useCallback(async (preferId?: number) => {
    try {
      const list = await studioFetch<BibleStudySession[]>('/api/bible/study-sessions');
      const rows = Array.isArray(list) ? list : [];
      setSessions(rows);
      setSelectedId((cur) => {
        if (preferId && rows.some((s) => s.id === preferId)) return preferId;
        if (cur && rows.some((s) => s.id === cur)) return cur;
        return rows[0]?.id ?? null;
      });
    } catch {
      setSessions([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSessions();
  }, [loadSessions]);

  const activeSession = sessions.find((s) => s.id === selectedId) || null;

  useEffect(() => {
    if (!activeSession) {
      setEditTitle('');
      setEditTopic('');
      setEditGeneralNotes('');
      setOutlineBlocks([]);
      setEditIsLinked(false);
      setEditLinkedPassages([]);
      setShowLinkEditor(false);
      return;
    }
    const linked = activeSession.is_linked !== false && Boolean(activeSession.book_code && activeSession.chapter > 0);
    setEditTitle(activeSession.title);
    setEditTopic(activeSession.topic);
    setEditGeneralNotes(activeSession.general_notes);
    setOutlineBlocks(Array.isArray(activeSession.outline_blocks) ? activeSession.outline_blocks : []);
    setEditIsLinked(linked);
    setEditBookCode(linked ? activeSession.book_code : currentBookCode || 'JHN');
    setEditChapter(linked ? activeSession.chapter : currentChapter || 1);
    setEditVerseStart(linked ? Math.max(1, activeSession.verse_start || 1) : 1);
    setEditVerseEnd(linked ? Math.max(1, activeSession.verse_end || activeSession.verse_start || 1) : 1);
    setEditLinkedPassages(Array.isArray(activeSession.linked_passages) ? activeSession.linked_passages : []);
    setShowLinkEditor(false);
  }, [activeSession, currentBookCode, currentChapter]);

  const currentPassageRangeLabel =
    currentVerseEnd > currentVerseStart
      ? `${currentBookLabel} ${currentChapter}:${currentVerseStart}-${currentVerseEnd}`
      : `${currentBookLabel} ${currentChapter}:${currentVerseStart}`;

  const handleCreateSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    setBusy(true);
    try {
      const payload = newIsLinked
        ? {
            title: newTitle.trim(),
            topic: newTopic.trim(),
            isLinked: true,
            bookCode: newBookCode,
            chapter: Math.max(1, Number(newChapter) || 1),
            verseStart: Math.max(1, Number(newVerseStart) || 1),
            verseEnd: Math.max(Number(newVerseStart) || 1, Number(newVerseEnd) || Number(newVerseStart) || 1),
            translation: currentTranslation,
            linkedPassages: [],
          }
        : {
            title: newTitle.trim(),
            topic: newTopic.trim(),
            isLinked: false,
            bookCode: '',
            chapter: 0,
            verseStart: 0,
            verseEnd: 0,
            translation: currentTranslation,
            linkedPassages: [],
          };
      const created = await studioFetch<BibleStudySession>('/api/bible/study-sessions', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setNewTitle('');
      setNewTopic('');
      await loadSessions(created.id);
      flash(
        newIsLinked
          ? isAr ? 'تم إنشاء جلسة الدراسة وحفظها.' : 'Bible study session created.'
          : isAr ? 'تم إنشاء جلسة دراسة عامة (غير مرتبطة بآية).' : 'General study session created (unlinked).'
      );
    } catch (err) {
      flash((err as Error).message || 'Failed to create study session.', true);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveSessionMeta = async (
    overrides?: Partial<{
      outlineBlocks: BibleStudyOutlineBlock[];
      isLinked: boolean;
      bookCode: string;
      chapter: number;
      verseStart: number;
      verseEnd: number;
      linkedPassages: BibleLinkedPassage[];
    }>
  ) => {
    if (!activeSession) return;
    setBusy(true);
    try {
      const nextLinked = overrides?.isLinked ?? editIsLinked;
      const nextBook = overrides?.bookCode ?? editBookCode;
      const nextCh = overrides?.chapter ?? editChapter;
      const nextVS = overrides?.verseStart ?? editVerseStart;
      const nextVE = overrides?.verseEnd ?? editVerseEnd;
      const nextMulti = overrides?.linkedPassages ?? editLinkedPassages;

      const updated = await studioFetch<BibleStudySession>(
        `/api/bible/study-sessions/${activeSession.id}`,
        {
          method: 'PUT',
          body: JSON.stringify({
            title: editTitle.trim() || activeSession.title,
            topic: editTopic.trim(),
            generalNotes: editGeneralNotes,
            outlineBlocks: overrides?.outlineBlocks ?? outlineBlocks,
            isLinked: nextLinked,
            bookCode: nextLinked ? nextBook : '',
            chapter: nextLinked ? Math.max(1, Number(nextCh) || 1) : 0,
            verseStart: nextLinked ? Math.max(1, Number(nextVS) || 1) : 0,
            verseEnd: nextLinked ? Math.max(Number(nextVS) || 1, Number(nextVE) || Number(nextVS) || 1) : 0,
            linkedPassages: nextMulti,
          }),
        }
      );
      setSessions((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
      flash(isAr ? 'تم حفظ تغييرات الجلسة.' : 'Study session saved.');
    } catch (err) {
      flash((err as Error).message || 'Failed to save session.', true);
    } finally {
      setBusy(false);
    }
  };

  const handleAddLinkedPassage = async () => {
    if (!activeSession) return;
    const vs = Math.max(1, Number(addPVStart) || 1);
    const ve = Math.max(vs, Number(addPVEnd) || vs);
    const ch = Math.max(1, Number(addPChapter) || 1);
    const item: BibleLinkedPassage = {
      id: `lp-${Date.now()}`,
      book_code: addPBook,
      chapter: ch,
      verse_start: vs,
      verse_end: ve,
      translation: currentTranslation,
      label: formatRef(addPBook, ch, vs, ve),
    };
    const nextMulti = [...editLinkedPassages, item];
    setEditLinkedPassages(nextMulti);
    // If session was unlinked, promoting first added passage keeps it clearly linked
    if (!editIsLinked) {
      setEditIsLinked(true);
      setEditBookCode(addPBook);
      setEditChapter(ch);
      setEditVerseStart(vs);
      setEditVerseEnd(ve);
      await handleSaveSessionMeta({
        isLinked: true,
        bookCode: addPBook,
        chapter: ch,
        verseStart: vs,
        verseEnd: ve,
        linkedPassages: editLinkedPassages,
      });
    } else {
      await handleSaveSessionMeta({ linkedPassages: nextMulti });
    }
  };

  const handleRemoveLinkedPassage = async (passageId: string) => {
    const nextMulti = editLinkedPassages.filter((p) => p.id !== passageId);
    setEditLinkedPassages(nextMulti);
    await handleSaveSessionMeta({ linkedPassages: nextMulti });
  };

  const handleUnlinkPrimary = async () => {
    setEditIsLinked(false);
    setEditLinkedPassages([]);
    setShowLinkEditor(false);
    await handleSaveSessionMeta({
      isLinked: false,
      bookCode: '',
      chapter: 0,
      verseStart: 0,
      verseEnd: 0,
      linkedPassages: [],
    });
  };

  const handleDeleteSession = async (id: number) => {
    setBusy(true);
    try {
      await studioFetch(`/api/bible/study-sessions/${id}`, { method: 'DELETE' });
      await loadSessions();
      flash(isAr ? 'تم حذف جلسة الدراسة.' : 'Study session deleted.');
    } catch (err) {
      flash((err as Error).message || 'Delete failed.', true);
    } finally {
      setBusy(false);
    }
  };

  const handleAttachPassageNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSession || !newNoteText.trim()) return;
    setBusy(true);
    try {
      const updated = await studioFetch<BibleStudySession>(
        `/api/bible/study-sessions/${activeSession.id}/notes`,
        {
          method: 'POST',
          body: JSON.stringify({
            translation: currentTranslation,
            bookCode: currentBookCode,
            chapter: currentChapter,
            verseStart: currentVerseStart,
            verseEnd: currentVerseEnd,
            noteText: newNoteText.trim(),
          }),
        }
      );
      setSessions((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
      setNewNoteText('');
      flash(
        isAr
          ? `تم ربط الملاحظة بالشاهد ${currentPassageRangeLabel}.`
          : `Attached note to ${currentPassageRangeLabel}.`
      );
    } catch (err) {
      flash((err as Error).message || 'Failed to attach note.', true);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveEditedNote = async (noteId: number) => {
    if (!editingNoteText.trim()) return;
    setBusy(true);
    try {
      const updated = await studioFetch<BibleStudySession>(`/api/bible/study-notes/${noteId}`, {
        method: 'PUT',
        body: JSON.stringify({ noteText: editingNoteText.trim() }),
      });
      setSessions((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
      setEditingNoteId(null);
      flash(isAr ? 'تم تحديث الملاحظة.' : 'Note updated.');
    } catch (err) {
      flash((err as Error).message || 'Failed to update note.', true);
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteNote = async (noteId: number) => {
    setBusy(true);
    try {
      const res = await studioFetch<{ deleted: boolean; session: BibleStudySession | null }>(
        `/api/bible/study-notes/${noteId}`,
        { method: 'DELETE' }
      );
      if (res.session) {
        setSessions((prev) => prev.map((s) => (s.id === res.session!.id ? res.session! : s)));
      }
    } finally {
      setBusy(false);
    }
  };

  const handleAddOutlineBlock = async () => {
    if (!activeSession || (!newBlockTitle.trim() && !newBlockBody.trim())) return;
    const block: BibleStudyOutlineBlock = {
      id: `blk-${Date.now()}`,
      kind: newBlockKind,
      title:
        newBlockTitle.trim() ||
        (newBlockKind === 'application'
          ? isAr ? 'تطبيق عملي' : 'Application Point'
          : isAr ? 'نقطة تعليمية' : 'Teaching Point'),
      body: newBlockBody.trim(),
    };
    const next = [...outlineBlocks, block];
    setOutlineBlocks(next);
    setNewBlockTitle('');
    setNewBlockBody('');
    await handleSaveSessionMeta({ outlineBlocks: next });
  };

  const handleSendSession = async (target: 'preview' | 'queue' | 'live') => {
    if (!activeSession) return;
    setBusy(true);
    try {
      const res = await studioFetch<{ ok: boolean; target: string; slideCount: number }>(
        `/api/bible/study-sessions/${activeSession.id}/send`,
        {
          method: 'POST',
          body: JSON.stringify({ target, lang, includeNotes: true, includeOutline: true }),
        }
      );
      onRefreshState?.();
      flash(
        target === 'preview'
          ? isAr
            ? `تم إرسال ${res.slideCount} شرائح دراسة إلى شاشة المعاينة (البث المباشر لم يتغير).`
            : `Sent ${res.slideCount} study slides to Preview (Live PGM preserved).`
          : target === 'queue'
          ? isAr
            ? `تمت إضافة "${activeSession.title}" إلى قائمة الخدمة.`
            : `Added "${activeSession.title}" to Service Queue.`
          : isAr
          ? `تم بث "${activeSession.title}" على الشاشة المباشرة.`
          : `Presented "${activeSession.title}" Live.`
      );
    } catch (err) {
      flash((err as Error).message || 'Send failed.', true);
    } finally {
      setBusy(false);
    }
  };

  const handleCopyGuide = async () => {
    if (!activeSession) return;
    const activeIsLinked =
      activeSession.is_linked !== false && Boolean(activeSession.book_code && activeSession.chapter > 0);
    const lines: string[] = [
      `${activeSession.title}${activeSession.topic ? ` — ${activeSession.topic}` : ''}`,
      activeIsLinked
        ? `${formatRef(
            activeSession.book_code,
            activeSession.chapter,
            activeSession.verse_start,
            activeSession.verse_end
          )} (${activeSession.translation})`
        : isAr ? 'جلسة عامة بدون نص كتابي مرتبط' : 'General unlinked study session',
    ];
    if (Array.isArray(activeSession.linked_passages) && activeSession.linked_passages.length > 0) {
      lines.push(
        (isAr ? 'شواهد إضافية: ' : 'Additional passages: ') +
          activeSession.linked_passages
            .map((p) => formatRef(p.book_code, p.chapter, p.verse_start, p.verse_end))
            .join(', ')
      );
    }
    lines.push('');
    if (editGeneralNotes.trim()) lines.push(editGeneralNotes.trim(), '');
    for (const n of activeSession.notes) {
      lines.push(`[${n.reference_label}] ${n.verse_text}`);
      lines.push(`Note: ${n.note_text}`, '');
    }
    for (const b of outlineBlocks) {
      lines.push(`## ${b.title} (${b.kind})`);
      if (b.body) lines.push(b.body, '');
    }
    await navigator.clipboard.writeText(lines.join('\n')).catch(() => {});
    setCopiedGuide(true);
    window.setTimeout(() => setCopiedGuide(false), 1800);
  };

  const activeIsLinked =
    Boolean(activeSession) &&
    activeSession!.is_linked !== false &&
    Boolean(activeSession!.book_code && activeSession!.chapter > 0);

  return (
    <div data-testid="bible-study-sessions-panel" className="space-y-4">
      {notice && (
        <div
          data-testid="study-session-notice"
          className={`px-4 py-2.5 rounded-xl text-xs font-medium border ${
            notice.isError
              ? 'bg-[var(--semantic-danger)]/12 border-[var(--semantic-danger)]/35 text-[var(--semantic-danger)]'
              : 'bg-[var(--accent-tint)] border-[var(--accent-primary)]/40 text-[var(--accent-ink)]'
          }`}
        >
          {notice.text}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Sessions List & Flexible Create */}
        <aside className="lg:col-span-4 studio-surface rounded-2xl p-4 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-[var(--text-primary)] flex items-center gap-2">
              <NotebookPen className="w-4 h-4 text-[var(--accent-ink)]" />
              <span>{isAr ? 'جلسات الدراسة الكتابية' : 'Bible Study Sessions'}</span>
            </h3>
            <span className="text-xs font-mono-tabular text-[var(--text-muted)]">{sessions.length}</span>
          </div>

          <form onSubmit={handleCreateSession} className="space-y-2.5 studio-well rounded-xl p-3 text-xs">
            <input
              type="text"
              required
              data-testid="study-session-new-title"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder={isAr ? 'عنوان الدراسة / العظة...' : 'Study or sermon title...'}
              className="w-full studio-input rounded-lg px-2.5 py-1.5"
            />
            <input
              type="text"
              value={newTopic}
              onChange={(e) => setNewTopic(e.target.value)}
              placeholder={isAr ? 'الموضوع أو السلسلة (اختياري)' : 'Topic / series (optional)'}
              className="w-full studio-input rounded-lg px-2.5 py-1.5"
            />

            {/* Optional Bible Link Toggle */}
            <label className="flex items-center justify-between gap-2 pt-1 cursor-pointer select-none">
              <span className="inline-flex items-center gap-1.5 font-medium text-[var(--text-secondary)]">
                <Link2 className="w-3.5 h-3.5 text-[var(--accent-ink)]" />
                <span>{isAr ? 'ربط بنص من الكتاب المقدس' : 'Link to Bible'}</span>
              </span>
              <input
                type="checkbox"
                data-testid="study-session-create-link-toggle"
                checked={newIsLinked}
                onChange={(e) => setNewIsLinked(e.target.checked)}
                className="accent-[var(--accent-primary)] w-4 h-4 cursor-pointer"
              />
            </label>

            {newIsLinked ? (
              <div className="grid grid-cols-4 gap-1.5 pt-0.5">
                <select
                  data-testid="study-session-create-book"
                  value={newBookCode}
                  onChange={(e) => {
                    setNewBookCode(e.target.value);
                    setNewChapter(1);
                    setNewVerseStart(1);
                    setNewVerseEnd(1);
                  }}
                  aria-label={isAr ? 'السفر' : 'Book'}
                  className="col-span-2 studio-input rounded-lg px-2 py-1 text-[11px]"
                >
                  {books.length > 0 ? (
                    books.map((b) => (
                      <option key={b.code} value={b.code}>
                        {isAr ? b.name_ar : b.name_en}
                      </option>
                    ))
                  ) : (
                    <option value={newBookCode}>{newBookCode}</option>
                  )}
                </select>
                <input
                  type="number"
                  min={1}
                  max={getMaxChapter(newBookCode)}
                  value={newChapter}
                  onChange={(e) => setNewChapter(Math.max(1, Number(e.target.value) || 1))}
                  aria-label={isAr ? 'الإصحاح' : 'Chapter'}
                  title={isAr ? 'الإصحاح' : 'Chapter'}
                  className="studio-input rounded-lg px-1.5 py-1 text-[11px] font-mono-tabular"
                />
                <input
                  type="number"
                  min={1}
                  value={newVerseStart}
                  onChange={(e) => {
                    const v = Math.max(1, Number(e.target.value) || 1);
                    setNewVerseStart(v);
                    if (newVerseEnd < v) setNewVerseEnd(v);
                  }}
                  aria-label={isAr ? 'من آية' : 'Verse start'}
                  title={isAr ? 'من آية' : 'Verse start'}
                  className="studio-input rounded-lg px-1.5 py-1 text-[11px] font-mono-tabular"
                />
              </div>
            ) : (
              <div className="text-[11px] text-[var(--text-muted)]">
                {isAr
                  ? 'جلسة موضوعية عامة — يمكنك ربط آيات لاحقاً في أي وقت.'
                  : 'General topical session — you can link Scripture anytime later.'}
              </div>
            )}

            <button
              type="submit"
              data-testid="study-session-create-btn"
              disabled={busy || !newTitle.trim()}
              className="w-full studio-btn-primary inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg font-semibold cursor-pointer disabled:opacity-50"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{isAr ? 'إنشاء جلسة' : 'Create Session'}</span>
            </button>
          </form>

          {loading ? (
            <div className="text-xs text-[var(--text-muted)] py-6 text-center">
              {isAr ? 'جاري التحميل...' : 'Loading sessions...'}
            </div>
          ) : sessions.length === 0 ? (
            <div className="text-xs text-[var(--text-secondary)] py-6 text-center">
              {isAr
                ? 'أنشئ أول جلسة دراسة لحفظ الملاحظات وتجهيز شرائح الخدمة — مع ربط اختياري بالكتاب المقدس.'
                : 'Create your first study session for notes and slides — optionally linked to Scripture.'}
            </div>
          ) : (
            <div className="space-y-1.5 max-h-[420px] overflow-y-auto">
              {sessions.map((s) => {
                const sLinked = s.is_linked !== false && Boolean(s.book_code && s.chapter > 0);
                const extraCount = Array.isArray(s.linked_passages) ? s.linked_passages.length : 0;
                return (
                  <div
                    key={s.id}
                    onClick={() => setSelectedId(s.id)}
                    data-testid={`study-session-item-${s.id}`}
                    className={`p-3 rounded-xl border transition-colors cursor-pointer flex items-start justify-between gap-2 ${
                      s.id === selectedId
                        ? 'bg-[var(--accent-tint)] border-[var(--accent-primary)]'
                        : 'bg-[var(--bg-surface-subtle)] border-[var(--border-hairline)] hover:border-[var(--border-strong)]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-[var(--text-primary)] truncate">{s.title}</div>
                      <div className="text-[11px] text-[var(--text-secondary)] truncate">
                        {sLinked
                          ? `${formatRef(s.book_code, s.chapter, s.verse_start, s.verse_end)}${
                              extraCount > 0 ? ` +${extraCount}` : ''
                            }`
                          : isAr
                          ? 'جلسة عامة'
                          : 'Unlinked'}
                        {' · '}
                        {s.notes.length} {isAr ? 'ملاحظات' : 'notes'}
                      </div>
                    </div>
                    <button
                      type="button"
                      aria-label={`Delete study session ${s.title}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleDeleteSession(s.id);
                      }}
                      className="p-1 text-[var(--text-muted)] hover:text-[var(--semantic-danger)] cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </aside>

        {/* Right: Active Session Details, Flexible Bible Links, Notes, Outline & Presentation Sync */}
        <section className="lg:col-span-8 studio-surface rounded-2xl p-5 space-y-5">
          {!activeSession ? (
            <div className="py-12 text-center text-sm text-[var(--text-secondary)]">
              {isAr ? 'اختر جلسة دراسة أو أنشئ جلسة جديدة للبدء.' : 'Select or create a study session to begin.'}
            </div>
          ) : (
            <>
              {/* Header & Presentation Integration Bar */}
              <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-[var(--border-hairline)]">
                <div className="space-y-1.5 min-w-0">
                  <h3 className="text-base font-bold text-[var(--text-primary)]">{activeSession.title}</h3>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-secondary)]">
                    {activeSession.topic && <span>{activeSession.topic}</span>}
                    {activeIsLinked ? (
                      <button
                        type="button"
                        data-testid="study-session-primary-link"
                        onClick={() =>
                          onNavigatePassage(
                            activeSession.book_code,
                            activeSession.chapter,
                            Math.max(1, activeSession.verse_start || 1),
                            false
                          )
                        }
                        className="inline-flex items-center gap-1 text-[var(--accent-ink)] font-semibold hover:underline cursor-pointer"
                      >
                        <BookOpen className="w-3.5 h-3.5" />
                        <span>
                          {formatRef(
                            activeSession.book_code,
                            activeSession.chapter,
                            activeSession.verse_start,
                            activeSession.verse_end
                          )}{' '}
                          ({activeSession.translation})
                        </span>
                      </button>
                    ) : (
                      <span
                        data-testid="study-session-unlinked-label"
                        className="text-[var(--text-muted)] italic"
                      >
                        {isAr ? 'غير مرتبط بنص كتابي بعد' : 'Not linked to a Bible passage'}
                      </span>
                    )}

                    <button
                      type="button"
                      data-testid="study-session-toggle-link-editor"
                      onClick={() => setShowLinkEditor((v) => !v)}
                      className="text-[11px] font-semibold text-[var(--accent-ink)] hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Link2 className="w-3 h-3" />
                      <span>
                        {activeIsLinked
                          ? isAr ? 'إدارة الشواهد' : 'Manage Links'
                          : isAr ? 'ربط بنص كتابي' : 'Link to Bible'}
                      </span>
                    </button>
                  </div>

                  {/* Additional linked passages list */}
                  {editLinkedPassages.length > 0 && (
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] pt-0.5">
                      <span className="text-[var(--text-muted)]">
                        {isAr ? 'شواهد مرتبطة:' : 'More passages:'}
                      </span>
                      {editLinkedPassages.map((lp) => (
                        <span key={lp.id} className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onNavigatePassage(lp.book_code, lp.chapter, lp.verse_start, false)}
                            className="text-[var(--accent-ink)] font-medium hover:underline cursor-pointer"
                          >
                            {lp.label || formatRef(lp.book_code, lp.chapter, lp.verse_start, lp.verse_end)}
                          </button>
                          <button
                            type="button"
                            aria-label="Remove linked passage"
                            onClick={() => void handleRemoveLinkedPassage(lp.id)}
                            className="text-[var(--text-muted)] hover:text-[var(--semantic-danger)] cursor-pointer"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    data-testid="study-session-preview-btn"
                    disabled={busy}
                    onClick={() => handleSendSession('preview')}
                    className="studio-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-[var(--accent-secondary)] cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>{isAr ? 'إرسال للمعاينة (PVW)' : 'Send to Preview'}</span>
                  </button>
                  <button
                    type="button"
                    data-testid="study-session-queue-btn"
                    disabled={busy}
                    onClick={() => handleSendSession('queue')}
                    className="studio-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-[var(--accent-ink)] cursor-pointer"
                  >
                    <ListPlus className="w-3.5 h-3.5" />
                    <span>{isAr ? 'إضافة للقائمة' : 'Add to Queue'}</span>
                  </button>
                  <button
                    type="button"
                    data-testid="study-session-live-btn"
                    disabled={busy}
                    onClick={() => handleSendSession('live')}
                    className="studio-btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
                  >
                    <MonitorPlay className="w-3.5 h-3.5" />
                    <span>{isAr ? 'عرض مباشر' : 'Present Live'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleCopyGuide}
                    className="studio-btn-secondary inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs cursor-pointer"
                  >
                    {copiedGuide ? (
                      <Check className="w-3.5 h-3.5 text-[var(--semantic-success)]" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>{isAr ? 'نسخ' : 'Copy'}</span>
                  </button>
                </div>
              </div>

              {/* Flexible Bible Link Manager Drawer */}
              {showLinkEditor && (
                <div
                  data-testid="study-session-link-editor"
                  className="p-3.5 rounded-xl studio-well space-y-3 text-xs border border-[var(--border-hairline)]"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-[var(--text-primary)]">
                      {isAr ? 'ربط وتعديل الشواهد الكتابية' : 'Manage Bible Passage Links'}
                    </span>
                    {activeIsLinked && (
                      <button
                        type="button"
                        data-testid="study-session-unlink-btn"
                        onClick={() => void handleUnlinkPrimary()}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--semantic-danger)] hover:underline cursor-pointer"
                      >
                        <Unlink className="w-3 h-3" />
                        <span>{isAr ? 'فك الارتباط بالكتاب' : 'Unlink All Passages'}</span>
                      </button>
                    )}
                  </div>

                  {/* Primary link */}
                  <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 items-end">
                    <label className="col-span-2 space-y-1">
                      <span className="text-[11px] text-[var(--text-secondary)]">
                        {isAr ? 'الشاهد الرئيسي' : 'Primary Book'}
                      </span>
                      <select
                        value={editBookCode}
                        onChange={(e) => {
                          setEditBookCode(e.target.value);
                          setEditChapter(1);
                          setEditVerseStart(1);
                          setEditVerseEnd(1);
                        }}
                        className="w-full studio-input rounded-lg px-2 py-1.5"
                      >
                        {books.map((b) => (
                          <option key={b.code} value={b.code}>
                            {isAr ? b.name_ar : b.name_en}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="space-y-1">
                      <span className="text-[11px] text-[var(--text-secondary)]">{isAr ? 'إصحاح' : 'Ch'}</span>
                      <input
                        type="number"
                        min={1}
                        max={getMaxChapter(editBookCode)}
                        value={editChapter}
                        onChange={(e) => setEditChapter(Math.max(1, Number(e.target.value) || 1))}
                        className="w-full studio-input rounded-lg px-2 py-1.5 font-mono-tabular"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-[11px] text-[var(--text-secondary)]">{isAr ? 'من' : 'From'}</span>
                      <input
                        type="number"
                        min={1}
                        value={editVerseStart}
                        onChange={(e) => setEditVerseStart(Math.max(1, Number(e.target.value) || 1))}
                        className="w-full studio-input rounded-lg px-2 py-1.5 font-mono-tabular"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-[11px] text-[var(--text-secondary)]">{isAr ? 'إلى' : 'To'}</span>
                      <input
                        type="number"
                        min={editVerseStart}
                        value={editVerseEnd}
                        onChange={(e) => setEditVerseEnd(Math.max(editVerseStart, Number(e.target.value) || editVerseStart))}
                        className="w-full studio-input rounded-lg px-2 py-1.5 font-mono-tabular"
                      />
                    </label>
                    <button
                      type="button"
                      data-testid="study-session-save-primary-link-btn"
                      onClick={() => {
                        setEditIsLinked(true);
                        void handleSaveSessionMeta({
                          isLinked: true,
                          bookCode: editBookCode,
                          chapter: editChapter,
                          verseStart: editVerseStart,
                          verseEnd: editVerseEnd,
                        });
                      }}
                      className="studio-btn-primary px-3 py-1.5 rounded-lg font-semibold cursor-pointer"
                    >
                      {isAr ? 'حفظ الرابط' : 'Set Primary'}
                    </button>
                  </div>

                  {/* Add extra passage */}
                  <div className="pt-2 border-t border-[var(--border-hairline)] grid grid-cols-2 sm:grid-cols-6 gap-2 items-end">
                    <label className="col-span-2 space-y-1">
                      <span className="text-[11px] text-[var(--text-secondary)]">
                        {isAr ? 'إضافة شاهد إضافي' : 'Add Another Passage'}
                      </span>
                      <select
                        data-testid="study-session-extra-book"
                        value={addPBook}
                        onChange={(e) => {
                          setAddPBook(e.target.value);
                          setAddPChapter(1);
                          setAddPVStart(1);
                          setAddPVEnd(1);
                        }}
                        className="w-full studio-input rounded-lg px-2 py-1.5"
                      >
                        {books.map((b) => (
                          <option key={b.code} value={b.code}>
                            {isAr ? b.name_ar : b.name_en}
                          </option>
                        ))}
                      </select>
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={getMaxChapter(addPBook)}
                      value={addPChapter}
                      onChange={(e) => setAddPChapter(Math.max(1, Number(e.target.value) || 1))}
                      aria-label="Extra passage chapter"
                      className="studio-input rounded-lg px-2 py-1.5 font-mono-tabular"
                    />
                    <input
                      type="number"
                      min={1}
                      value={addPVStart}
                      onChange={(e) => setAddPVStart(Math.max(1, Number(e.target.value) || 1))}
                      aria-label="Extra passage verse start"
                      className="studio-input rounded-lg px-2 py-1.5 font-mono-tabular"
                    />
                    <input
                      type="number"
                      min={addPVStart}
                      value={addPVEnd}
                      onChange={(e) => setAddPVEnd(Math.max(addPVStart, Number(e.target.value) || addPVStart))}
                      aria-label="Extra passage verse end"
                      className="studio-input rounded-lg px-2 py-1.5 font-mono-tabular"
                    />
                    <button
                      type="button"
                      data-testid="study-session-add-extra-link-btn"
                      onClick={() => void handleAddLinkedPassage()}
                      className="studio-btn-secondary px-3 py-1.5 rounded-lg font-semibold cursor-pointer"
                    >
                      + {isAr ? 'إضافة' : 'Add'}
                    </button>
                  </div>
                </div>
              )}

              {/* Session Title / Topic / General Summary */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                <label className="space-y-1">
                  <span className="font-semibold text-[var(--text-secondary)]">
                    {isAr ? 'عنوان الجلسة' : 'Session Title'}
                  </span>
                  <input
                    type="text"
                    value={editTitle}
                    onChange={(e) => setEditTitle(e.target.value)}
                    className="w-full studio-input rounded-lg px-2.5 py-1.5"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-semibold text-[var(--text-secondary)]">
                    {isAr ? 'الموضوع' : 'Topic / Series'}
                  </span>
                  <input
                    type="text"
                    value={editTopic}
                    onChange={(e) => setEditTopic(e.target.value)}
                    className="w-full studio-input rounded-lg px-2.5 py-1.5"
                  />
                </label>
                <label className="md:col-span-2 space-y-1">
                  <span className="font-semibold text-[var(--text-secondary)]">
                    {isAr ? 'ملخص ومقدمة الدراسة (تُعرض كشريحة تعليمية)' : 'General Study Notes & Introduction'}
                  </span>
                  <textarea
                    rows={2}
                    dir="auto"
                    value={editGeneralNotes}
                    onChange={(e) => setEditGeneralNotes(e.target.value)}
                    className="w-full studio-input rounded-lg px-2.5 py-1.5"
                  />
                </label>
                <div className="md:col-span-2 flex justify-end">
                  <button
                    type="button"
                    data-testid="study-session-save-btn"
                    disabled={busy}
                    onClick={() => void handleSaveSessionMeta()}
                    className="studio-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{isAr ? 'حفظ تعديلات الجلسة' : 'Save Session Changes'}</span>
                  </button>
                </div>
              </div>

              {/* Passage-Linked Notes Section */}
              <div className="pt-3 border-t border-[var(--border-hairline)] space-y-3">
                <div className="text-xs font-bold text-[var(--text-primary)] flex items-center gap-2">
                  <BookOpen className="w-4 h-4 text-[var(--accent-ink)]" />
                  <span>
                    {isAr ? 'ملاحظات مرتبطة بالآيات (النص الكتابي منفصل عن الملاحظة)' : 'Passage-Linked Notes (Scripture Separated from Notes)'}
                  </span>
                </div>

                <form onSubmit={handleAttachPassageNote} className="studio-well rounded-xl p-3 space-y-2 text-xs">
                  <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
                    <span>
                      {isAr ? 'ربط ملاحظة بالشاهد المحدد حالياً: ' : 'Attach note to current reader selection: '}
                      <strong className="text-[var(--accent-ink)]">
                        {currentPassageRangeLabel} ({currentTranslation})
                      </strong>
                    </span>
                  </div>
                  <div className="flex gap-2">
                    <textarea
                      rows={2}
                      dir="auto"
                      data-testid="study-note-input"
                      value={newNoteText}
                      onChange={(e) => setNewNoteText(e.target.value)}
                      placeholder={
                        isAr
                          ? 'اكتب تعليقك التفسيري أو ملاحظة الوعظ لهذه الآيات...'
                          : 'Write your study note or sermon point for these verses...'
                      }
                      className="flex-1 studio-input rounded-lg px-2.5 py-1.5"
                    />
                    <button
                      type="submit"
                      data-testid="study-note-attach-btn"
                      disabled={busy || !newNoteText.trim()}
                      className="studio-btn-primary px-3.5 py-2 rounded-lg font-semibold self-end cursor-pointer disabled:opacity-50"
                    >
                      {isAr ? 'ربط بالشاهد' : 'Attach Note'}
                    </button>
                  </div>
                </form>

                {activeSession.notes.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)]">
                    {isAr
                      ? 'لا توجد ملاحظات مرتبطة بعد. حدد آية من القارئ ثم أضف ملاحظة هنا.'
                      : 'No linked passage notes yet. Select verse(s) in the Bible Reader and attach a note above.'}
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {activeSession.notes.map((n) => (
                      <div
                        key={n.id}
                        data-testid={`study-note-card-${n.id}`}
                        className="rounded-xl border border-[var(--border-hairline)] overflow-hidden"
                      >
                        <div className="p-3 bg-[var(--accent-tint)] border-b border-[var(--border-hairline)] space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => onNavigatePassage(n.book_code, n.chapter, n.verse_start, true)}
                              className="text-xs font-bold text-[var(--accent-ink)] hover:underline cursor-pointer"
                            >
                              {n.reference_label} ({n.translation})
                            </button>
                            <span className="text-[10px] font-bold uppercase text-[var(--semantic-success)]">
                              {isAr ? 'نص كتابي' : 'SCRIPTURE'}
                            </span>
                          </div>
                          <p
                            dir={n.translation === 'SVD' ? 'rtl' : 'ltr'}
                            className="text-xs text-[var(--text-primary)] leading-relaxed"
                          >
                            {n.verse_text}
                          </p>
                        </div>

                        <div className="p-3 bg-[var(--bg-surface-subtle)] flex items-start justify-between gap-2">
                          {editingNoteId === n.id ? (
                            <div className="flex-1 flex gap-2 text-xs">
                              <input
                                type="text"
                                dir="auto"
                                value={editingNoteText}
                                onChange={(e) => setEditingNoteText(e.target.value)}
                                className="flex-1 studio-input rounded-lg px-2 py-1"
                              />
                              <button
                                type="button"
                                onClick={() => void handleSaveEditedNote(n.id)}
                                className="studio-btn-primary px-2.5 py-1 rounded-lg font-semibold cursor-pointer"
                              >
                                {isAr ? 'حفظ' : 'Save'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingNoteId(null)}
                                className="studio-btn-secondary px-2 py-1 rounded-lg cursor-pointer"
                              >
                                ✕
                              </button>
                            </div>
                          ) : (
                            <>
                              <div className="space-y-0.5 flex-1">
                                <div className="text-[10px] font-bold uppercase text-[var(--accent-secondary)]">
                                  {isAr ? 'ملاحظة الدراسة' : 'STUDY NOTE'}
                                </div>
                                <p dir="auto" className="text-xs text-[var(--text-primary)] whitespace-pre-line">
                                  {n.note_text}
                                </p>
                              </div>
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingNoteId(n.id);
                                    setEditingNoteText(n.note_text);
                                  }}
                                  className="text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] px-1.5 py-0.5 rounded cursor-pointer"
                                >
                                  {isAr ? 'تعديل' : 'Edit'}
                                </button>
                                <button
                                  type="button"
                                  aria-label="Delete study note"
                                  onClick={() => void handleDeleteNote(n.id)}
                                  className="text-[var(--text-muted)] hover:text-[var(--semantic-danger)] p-1 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Structured Slide Outline Blocks */}
              <div className="pt-3 border-t border-[var(--border-hairline)] space-y-3 text-xs">
                <div className="font-bold text-[var(--text-primary)] flex items-center gap-2">
                  <FilePlus2 className="w-4 h-4 text-[var(--accent-ink)]" />
                  <span>{isAr ? 'شرائح هيكل الدراسة / العظة' : 'Structured Teaching & Application Slides'}</span>
                </div>

                <div className="studio-well rounded-xl p-3 space-y-2">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <select
                      value={newBlockKind}
                      onChange={(e) =>
                        setNewBlockKind(e.target.value === 'application' ? 'application' : 'teaching')
                      }
                      className="studio-input rounded-lg px-2 py-1.5"
                    >
                      <option value="teaching">{isAr ? 'نقطة تعليمية' : 'Teaching Point'}</option>
                      <option value="application">{isAr ? 'تطبيق عملي' : 'Life Application'}</option>
                    </select>
                    <input
                      type="text"
                      value={newBlockTitle}
                      onChange={(e) => setNewBlockTitle(e.target.value)}
                      placeholder={isAr ? 'عنوان الشريحة...' : 'Slide heading...'}
                      className="sm:col-span-2 studio-input rounded-lg px-2.5 py-1.5"
                    />
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      dir="auto"
                      data-testid="study-outline-body-input"
                      value={newBlockBody}
                      onChange={(e) => setNewBlockBody(e.target.value)}
                      placeholder={isAr ? 'محتوى الشريحة التعليمية...' : 'Teaching or application text...'}
                      className="flex-1 studio-input rounded-lg px-2.5 py-1.5"
                    />
                    <button
                      type="button"
                      data-testid="study-outline-add-btn"
                      onClick={() => void handleAddOutlineBlock()}
                      className="studio-btn-secondary px-3 py-1.5 rounded-lg font-semibold cursor-pointer"
                    >
                      + {isAr ? 'إضافة شريحة' : 'Add Slide'}
                    </button>
                  </div>
                </div>

                {outlineBlocks.length > 0 && (
                  <div className="space-y-1.5">
                    {outlineBlocks.map((b, idx) => (
                      <div
                        key={b.id}
                        className="p-2.5 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] flex items-start justify-between gap-2"
                      >
                        <div className="space-y-0.5">
                          <div className="font-bold text-[var(--text-primary)]">
                            {idx + 1}. {b.title}{' '}
                            <span className="text-[10px] font-normal uppercase text-[var(--accent-ink)]">
                              ({b.kind})
                            </span>
                          </div>
                          {b.body && <div className="text-[var(--text-secondary)]">{b.body}</div>}
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            const next = outlineBlocks.filter((x) => x.id !== b.id);
                            setOutlineBlocks(next);
                            void handleSaveSessionMeta({ outlineBlocks: next });
                          }}
                          className="text-[var(--text-muted)] hover:text-[var(--semantic-danger)] p-1 cursor-pointer"
                          aria-label="Remove outline slide"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
};
