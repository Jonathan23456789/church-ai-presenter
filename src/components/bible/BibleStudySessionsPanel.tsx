// © 2026 Jonathan. All Rights Reserved.
// Phase 3 Bible Study Sessions & Passage-Linked Notes Workspace:
// - Persistent study sessions & verse-linked notes in SQLite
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
  ListPlus,
  MonitorPlay,
  NotebookPen,
  Plus,
  Save,
  Trash2,
} from 'lucide-react';
import { studioFetch } from '../../utils/studioApi';
import type {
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
}) => {
  const isAr = lang === 'ar';
  const [sessions, setSessions] = useState<BibleStudySession[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ text: string; isError?: boolean } | null>(null);
  const [copiedGuide, setCopiedGuide] = useState(false);

  // Create session form
  const [newTitle, setNewTitle] = useState('');
  const [newTopic, setNewTopic] = useState('');

  // Active session draft edits
  const [editTitle, setEditTitle] = useState('');
  const [editTopic, setEditTopic] = useState('');
  const [editGeneralNotes, setEditGeneralNotes] = useState('');
  const [outlineBlocks, setOutlineBlocks] = useState<BibleStudyOutlineBlock[]>([]);

  // Quick note attached to current selected verses
  const [newNoteText, setNewNoteText] = useState('');
  const [editingNoteId, setEditingNoteId] = useState<number | null>(null);
  const [editingNoteText, setEditingNoteText] = useState('');

  // New outline block quick input
  const [newBlockKind, setNewBlockKind] = useState<'teaching' | 'application'>('teaching');
  const [newBlockTitle, setNewBlockTitle] = useState('');
  const [newBlockBody, setNewBlockBody] = useState('');

  const flash = (text: string, isError = false) => {
    setNotice({ text, isError });
    window.setTimeout(() => setNotice(null), 5000);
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
      return;
    }
    setEditTitle(activeSession.title);
    setEditTopic(activeSession.topic);
    setEditGeneralNotes(activeSession.general_notes);
    setOutlineBlocks(Array.isArray(activeSession.outline_blocks) ? activeSession.outline_blocks : []);
  }, [activeSession]);

  const currentPassageRangeLabel =
    currentVerseEnd > currentVerseStart
      ? `${currentBookLabel} ${currentChapter}:${currentVerseStart}-${currentVerseEnd}`
      : `${currentBookLabel} ${currentChapter}:${currentVerseStart}`;

  const handleCreateSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    setBusy(true);
    try {
      const created = await studioFetch<BibleStudySession>('/api/bible/study-sessions', {
        method: 'POST',
        body: JSON.stringify({
          title: newTitle.trim(),
          topic: newTopic.trim(),
          bookCode: currentBookCode,
          chapter: currentChapter,
          verseStart: currentVerseStart,
          verseEnd: currentVerseEnd,
          translation: currentTranslation,
        }),
      });
      setNewTitle('');
      setNewTopic('');
      await loadSessions(created.id);
      flash(isAr ? 'تم إنشاء جلسة الدراسة وحفظها.' : 'Bible study session created.');
    } catch (err) {
      flash((err as Error).message || 'Failed to create study session.', true);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveSessionMeta = async (nextOutline?: BibleStudyOutlineBlock[]) => {
    if (!activeSession) return;
    setBusy(true);
    try {
      const updated = await studioFetch<BibleStudySession>(
        `/api/bible/study-sessions/${activeSession.id}`,
        {
          method: 'PUT',
          body: JSON.stringify({
            title: editTitle.trim() || activeSession.title,
            topic: editTopic.trim(),
            generalNotes: editGeneralNotes,
            outlineBlocks: nextOutline ?? outlineBlocks,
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
    await handleSaveSessionMeta(next);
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
    const lines: string[] = [
      `${activeSession.title}${activeSession.topic ? ` — ${activeSession.topic}` : ''}`,
      `${activeSession.book_code} ${activeSession.chapter}:${activeSession.verse_start}-${activeSession.verse_end} (${activeSession.translation})`,
      '',
    ];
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
        {/* Left: Sessions List & Create */}
        <aside className="lg:col-span-4 studio-surface rounded-2xl p-4 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-[var(--text-primary)] flex items-center gap-2">
              <NotebookPen className="w-4 h-4 text-[var(--accent-ink)]" />
              <span>{isAr ? 'جلسات الدراسة الكتابية' : 'Bible Study Sessions'}</span>
            </h3>
            <span className="text-xs font-mono-tabular text-[var(--text-muted)]">{sessions.length}</span>
          </div>

          <form onSubmit={handleCreateSession} className="space-y-2 studio-well rounded-xl p-3 text-xs">
            <input
              type="text"
              required
              data-testid="study-session-new-title"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder={isAr ? 'عنوان الدراسة / العظة...' : 'Study or sermon title...'}
              className="w-full studio-input rounded-lg px-2.5 py-1.5"
            />
            <div className="flex gap-1.5">
              <input
                type="text"
                value={newTopic}
                onChange={(e) => setNewTopic(e.target.value)}
                placeholder={isAr ? 'الموضوع (اختياري)' : 'Topic (optional)'}
                className="flex-1 studio-input rounded-lg px-2.5 py-1.5"
              />
              <button
                type="submit"
                data-testid="study-session-create-btn"
                disabled={busy || !newTitle.trim()}
                className="studio-btn-primary inline-flex items-center gap-1 px-3 py-1.5 rounded-lg font-semibold cursor-pointer disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{isAr ? 'إنشاء' : 'New'}</span>
              </button>
            </div>
            <div className="text-[11px] text-[var(--text-muted)]">
              {isAr ? 'يرتبط تلقائياً بـ: ' : 'Linked passage: '}
              <strong className="text-[var(--accent-ink)]">{currentPassageRangeLabel}</strong>
            </div>
          </form>

          {loading ? (
            <div className="text-xs text-[var(--text-muted)] py-6 text-center">
              {isAr ? 'جاري التحميل...' : 'Loading sessions...'}
            </div>
          ) : sessions.length === 0 ? (
            <div className="text-xs text-[var(--text-secondary)] py-6 text-center">
              {isAr
                ? 'أنشئ أول جلسة دراسة لحفظ الملاحظات المرتبطة بالآيات وتجهيز شرائح الخدمة.'
                : 'Create your first Bible study session to link notes to verses and stage teaching slides.'}
            </div>
          ) : (
            <div className="space-y-1.5 max-h-[420px] overflow-y-auto">
              {sessions.map((s) => (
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
                      {s.book_code} {s.chapter}:{s.verse_start}
                      {s.verse_end > s.verse_start ? `-${s.verse_end}` : ''} · {s.notes.length}{' '}
                      {isAr ? 'ملاحظات' : 'notes'}
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label={`Delete study session ${s.title}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleDeleteSession(s.id);
                    }}
                    className="p-1 text-[var(--text-muted)] hover:text-[var(--semantic-danger)]"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </aside>

        {/* Right: Active Session Details, Passage Notes, Outline & Presentation Sync */}
        <section className="lg:col-span-8 studio-surface rounded-2xl p-5 space-y-5">
          {!activeSession ? (
            <div className="py-12 text-center text-sm text-[var(--text-secondary)]">
              {isAr ? 'اختر جلسة دراسة أو أنشئ جلسة جديدة للبدء.' : 'Select or create a study session to begin.'}
            </div>
          ) : (
            <>
              {/* Header & Presentation Integration Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[var(--border-hairline)]">
                <div>
                  <h3 className="text-base font-bold text-[var(--text-primary)]">{activeSession.title}</h3>
                  <p className="text-xs text-[var(--text-secondary)]">
                    {activeSession.topic ? `${activeSession.topic} · ` : ''}
                    <button
                      type="button"
                      onClick={() =>
                        onNavigatePassage(
                          activeSession.book_code,
                          activeSession.chapter,
                          activeSession.verse_start,
                          false
                        )
                      }
                      className="text-[var(--accent-ink)] font-semibold hover:underline cursor-pointer"
                    >
                      {activeSession.book_code} {activeSession.chapter}:{activeSession.verse_start}
                      {activeSession.verse_end > activeSession.verse_start
                        ? `-${activeSession.verse_end}`
                        : ''}{' '}
                      ({activeSession.translation})
                    </button>
                  </p>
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
                    {copiedGuide ? <Check className="w-3.5 h-3.5 text-[var(--semantic-success)]" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{isAr ? 'نسخ' : 'Copy'}</span>
                  </button>
                </div>
              </div>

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
                    onClick={() => handleSaveSessionMeta()}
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
                        {/* Verbatim Scripture Header */}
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

                        {/* Separated Note Body */}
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
                            void handleSaveSessionMeta(next);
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
