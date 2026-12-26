import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, EyeOff, Music2, Save, Trash2, CheckCircle2 } from 'lucide-react';
import {
  parseChordProSheet,
  validateChordPro,
} from '../../shared/chordProUtils';
import type { Hymn, HymnChordSheet, UILanguage } from '../../shared/types';
import { useToast } from '../ui/ToastProvider';

export const ChordProRenderer: React.FC<{
  content: string;
  emptyLabel?: string;
  compact?: boolean;
  darkSurface?: boolean;
}> = ({ content, emptyLabel = 'No chord sheet added yet.', compact = false, darkSurface = false }) => {
  const sections = useMemo(() => parseChordProSheet(content), [content]);

  if (!content.trim() || sections.length === 0) {
    return (
      <div className={`text-xs py-6 text-center ${darkSurface ? 'text-[#8CA4B8]' : 'text-[var(--text-muted)]'}`}>
        {emptyLabel}
      </div>
    );
  }

  return (
    <div className={compact ? 'space-y-3' : 'space-y-5'}>
      {sections.map((section, sIdx) => {
        const isSectionAr = /[\u0600-\u06FF]/.test(
          section.lines.map((l) => l.plainText).join(' ')
        );
        return (
          <div
            key={`${section.label}-${sIdx}`}
            className={`rounded-xl border p-3.5 ${
              darkSurface
                ? 'bg-[#18232E] border-[rgba(101,213,203,0.22)]'
                : 'bg-[var(--bg-surface-subtle)] border-[var(--border-hairline)]'
            }`}
          >
            <div className="flex items-center justify-between gap-2 mb-2.5">
              <span
                className={`text-[11px] font-bold uppercase tracking-wider px-2 py-0.5 rounded ${
                  section.sectionType === 'chorus'
                    ? darkSurface
                      ? 'bg-[#F2A65A]/20 text-[#F2A65A]'
                      : 'bg-[var(--accent-tint)] text-[var(--accent-ink)]'
                    : darkSurface
                    ? 'bg-[#263646] text-[#BDD0DF]'
                    : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border border-[var(--border-hairline)]'
                }`}
              >
                {section.label}
              </span>
            </div>

            <div dir={isSectionAr ? 'rtl' : 'ltr'} className="space-y-2.5">
              {section.lines.map((line, lIdx) => (
                <div key={lIdx} className="flex flex-wrap items-end gap-x-1 gap-y-1.5 leading-snug">
                  {line.segments.map((seg, segIdx) => {
                    const hasChord = Boolean(seg.chord);
                    const lyricDisplay = seg.lyric === '' ? '\u00A0\u00A0' : seg.lyric;
                    return (
                      <span key={segIdx} className="inline-flex flex-col items-start">
                        <span
                          dir="ltr"
                          className={`font-mono font-bold select-none min-h-[1rem] leading-none ${
                            compact ? 'text-[11px]' : 'text-xs'
                          } ${
                            hasChord
                              ? darkSurface
                                ? 'text-[#65D5CB]'
                                : 'text-[var(--accent-ink)]'
                              : 'text-transparent'
                          }`}
                        >
                          {seg.chord || '\u00A0'}
                        </span>
                        <span
                          className={`${compact ? 'text-sm' : 'text-base sm:text-lg'} font-medium whitespace-pre-wrap ${
                            darkSurface ? 'text-[#F2F7FB]' : 'text-[var(--text-primary)]'
                          }`}
                        >
                          {lyricDisplay}
                        </span>
                      </span>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
};

interface ChordSheetPanelProps {
  lang: UILanguage;
  hymn: Hymn;
  onUpdated?: (hasSheet: boolean) => void;
}

const QUICK_CHORDS = ['[C]', '[G]', '[Am]', '[F]', '[Dm]', '[Em]', '[D]', '[E]', '[A]', '[Bb]'];

export const ChordSheetPanel: React.FC<ChordSheetPanelProps> = ({ lang, hymn, onUpdated }) => {
  const { pushToast } = useToast();
  const isAr = lang === 'ar';
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [contentChordpro, setContentChordpro] = useState('');
  const [bpm, setBpm] = useState<string>('');
  const [timeSignature, setTimeSignature] = useState('4/4');
  const [arrangementNotes, setArrangementNotes] = useState('');
  const [existingSheet, setExistingSheet] = useState<HymnChordSheet | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetch(`/api/hymns/${hymn.id}/chords`)
      .then((r) => r.json())
      .then((data: { sheet: HymnChordSheet | null }) => {
        if (!active) return;
        const sheet = data.sheet || null;
        setExistingSheet(sheet);
        if (sheet) {
          setContentChordpro(sheet.content_chordpro || '');
          setBpm(sheet.bpm > 0 ? String(sheet.bpm) : '');
          setTimeSignature(sheet.time_signature || '4/4');
          setArrangementNotes(sheet.arrangement_notes || '');
        } else {
          // Pre-populate cleanly from hymn slides without chords so musician can place [Am] markers directly
          const template = (hymn.slides || [])
            .map((s) => `[${s.label}]\n${s.text_primary}`)
            .join('\n\n');
          setContentChordpro(template);
          setBpm('');
          setTimeSignature('4/4');
          setArrangementNotes('');
        }
      })
      .catch(() => {
        if (!active) return;
        setExistingSheet(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [hymn.id, hymn.slides]);

  const validation = useMemo(() => validateChordPro(contentChordpro), [contentChordpro]);

  const insertChordToken = (token: string) => {
    const el = textareaRef.current;
    if (!el) {
      setContentChordpro((prev) => `${prev}${token}`);
      return;
    }
    const start = el.selectionStart ?? contentChordpro.length;
    const end = el.selectionEnd ?? start;
    const next = contentChordpro.slice(0, start) + token + contentChordpro.slice(end);
    setContentChordpro(next);
    window.requestAnimationFrame(() => {
      el.focus();
      const pos = start + token.length;
      el.setSelectionRange(pos, pos);
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validation.valid) {
      pushToast(validation.errors[0] || 'Invalid ChordPro syntax', 'error');
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(`/api/hymns/${hymn.id}/chords`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contentChordpro,
          bpm: bpm.trim() ? Number(bpm) : 0,
          timeSignature: timeSignature.trim() || '4/4',
          arrangementNotes: arrangementNotes.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        pushToast(data.error || 'Failed to save chord sheet', 'error');
        return;
      }
      setExistingSheet(data.sheet);
      onUpdated?.(true);
      pushToast(
        isAr ? 'تم حفظ نوتة الكوردات لشاشة الموسيقيين فقط.' : 'Chord sheet saved (Musician Stage only).',
        'success'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    setDeleting(true);
    try {
      const res = await fetch(`/api/hymns/${hymn.id}/chords`, { method: 'DELETE' });
      if (res.ok) {
        setExistingSheet(null);
        onUpdated?.(false);
        pushToast(isAr ? 'تم حذف نوتة الكوردات.' : 'Chord sheet removed.', 'info');
      }
    } finally {
      setDeleting(false);
    }
  };

  const inputClass =
    'w-full bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-xl px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)]';

  return (
    <div data-testid="chord-sheet-panel" className="studio-well rounded-2xl p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--border-hairline)]">
        <div className="flex items-center gap-2">
          <Music2 className="w-4 h-4 text-[var(--accent-ink)]" />
          <div>
            <h4 className="text-xs font-bold text-[var(--text-primary)]">
              {isAr ? `نوتة الكوردات (ChordPro): ${hymn.title}` : `Chord Sheet (ChordPro): ${hymn.title}`}
            </h4>
            <p className="text-[11px] text-[var(--text-muted)]">
              {isAr
                ? 'استخدم [Am] أو [G/B] قبل المقطع الصوتي. تظهر فوق الكلمات العربية والإنجليزية.'
                : 'Insert [Am], [G/B], etc. inline before syllables. Positioned above lyrics.'}
            </p>
          </div>
        </div>
        <span
          data-testid="chord-sheet-privacy-badge"
          className="inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-[var(--accent-tint)] text-[var(--accent-ink)] border border-[var(--accent-primary)]/30"
        >
          <EyeOff className="w-3 h-3" />
          <span>{isAr ? 'للموسيقيين فقط — لا تظهر للجمهور' : 'Musician Only — Never on Projector'}</span>
        </span>
      </div>

      {loading ? (
        <div className="text-xs text-[var(--text-muted)] py-6 text-center">
          {isAr ? 'جاري تحميل الكوردات...' : 'Loading chord sheet...'}
        </div>
      ) : (
        <form onSubmit={handleSave} className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-6 space-y-3">
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                  {isAr ? 'السرعة (BPM)' : 'Tempo (BPM)'}
                </label>
                <input
                  type="number"
                  min={0}
                  max={300}
                  value={bpm}
                  onChange={(e) => setBpm(e.target.value)}
                  placeholder="72"
                  data-testid="chord-bpm-input"
                  className={inputClass}
                />
              </div>
              <div>
                <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                  {isAr ? 'الميزان الموسيقي' : 'Time Signature'}
                </label>
                <select
                  value={timeSignature}
                  onChange={(e) => setTimeSignature(e.target.value)}
                  data-testid="chord-time-sig-select"
                  className={inputClass}
                >
                  <option value="4/4">4/4</option>
                  <option value="3/4">3/4</option>
                  <option value="6/8">6/8</option>
                  <option value="2/4">2/4</option>
                  <option value="12/8">12/8</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1">
              <span className="text-[11px] text-[var(--text-muted)] me-1">
                {isAr ? 'إدراج سريع:' : 'Quick Insert:'}
              </span>
              {QUICK_CHORDS.map((ch) => (
                <button
                  key={ch}
                  type="button"
                  onClick={() => insertChordToken(ch)}
                  className="px-2 py-0.5 text-[11px] font-mono font-semibold rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[var(--accent-ink)] hover:border-[var(--accent-primary)] cursor-pointer"
                >
                  {ch}
                </button>
              ))}
            </div>

            <div>
              <textarea
                ref={textareaRef}
                rows={9}
                dir="auto"
                value={contentChordpro}
                onChange={(e) => setContentChordpro(e.target.value)}
                data-testid="chordpro-textarea"
                placeholder={'[Verse 1]\n[C]Blessed be Your [G]name\n\n[القرار]\n[Am]بارك يا [F]نفس الرب'}
                className={`${inputClass} font-mono leading-relaxed`}
              />
            </div>

            <div>
              <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                {isAr ? 'ملاحظات التوزيع للموسيقيين' : 'Musician Arrangement Notes'}
              </label>
              <input
                type="text"
                value={arrangementNotes}
                onChange={(e) => setArrangementNotes(e.target.value)}
                placeholder={isAr ? 'مثال: دخول هادئ بالبيانو ثم الإيقاع في القرار...' : 'e.g. Soft keys intro, build on chorus'}
                data-testid="chord-notes-input"
                className={inputClass}
              />
            </div>

            {validation.errors.length > 0 && (
              <div
                data-testid="chordpro-validation-errors"
                className="p-2.5 rounded-xl bg-[var(--semantic-danger)]/10 border border-[var(--semantic-danger)]/40 text-xs text-[var(--semantic-danger)] space-y-1"
              >
                {validation.errors.map((err, i) => (
                  <div key={i} className="flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>{err}</span>
                  </div>
                ))}
              </div>
            )}

            {validation.valid && validation.warnings.length > 0 && (
              <div className="p-2 rounded-xl bg-[var(--semantic-warning)]/10 border border-[var(--semantic-warning)]/35 text-[11px] text-[var(--semantic-warning)]">
                {validation.warnings[0]}
              </div>
            )}

            {validation.valid && validation.chordCount > 0 && (
              <div className="flex items-center gap-1.5 text-[11px] text-[var(--semantic-success)]">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>
                  {isAr
                    ? `صيغة ChordPro سليمة (${validation.chordCount} كورد)`
                    : `Valid ChordPro (${validation.chordCount} chord markers)`}
                </span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              {existingSheet ? (
                <button
                  type="button"
                  disabled={deleting}
                  onClick={handleDelete}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium studio-btn-secondary hover:text-[var(--semantic-danger)] rounded-xl cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{isAr ? 'حذف الكوردات' : 'Remove Chords'}</span>
                </button>
              ) : (
                <span />
              )}

              <button
                type="submit"
                disabled={saving || !validation.valid}
                data-testid="save-chord-sheet-btn"
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold studio-btn-primary rounded-xl disabled:opacity-50 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{saving ? '...' : isAr ? 'حفظ نوتة الكوردات' : 'Save Chord Sheet'}</span>
              </button>
            </div>
          </div>

          <div className="lg:col-span-6 space-y-2">
            <div className="text-xs font-semibold text-[var(--text-secondary)]">
              {isAr ? 'معاينة الكوردات فوق الكلمات' : 'Live Chords-Above-Lyrics Preview'}
            </div>
            <div
              data-testid="chordpro-live-preview"
              className="max-h-[400px] overflow-y-auto rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3"
            >
              <ChordProRenderer
                content={contentChordpro}
                compact
                emptyLabel={isAr ? 'أضف كوردات لعرض المعاينة.' : 'Add ChordPro content to preview.'}
              />
            </div>
          </div>
        </form>
      )}
    </div>
  );
};
