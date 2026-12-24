import React, { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  FileText,
  Film,
  Image as ImageIcon,
  ListOrdered,
  MonitorPlay,
  Music,
  Presentation,
  Trash2,
} from 'lucide-react';
import type { ServicePlaylistItem, UILanguage } from '../shared/types';

interface ServicePlaylistPanelProps {
  lang: UILanguage;
  items: ServicePlaylistItem[];
  activeCueId?: string | null;
  onActivateCue: (cueId: string, target: 'live' | 'preview') => void;
  onMoveCue: (cueId: string, direction: 'up' | 'down') => void;
  onDuplicateCue?: (cueId: string) => void;
  onToggleSkipCue?: (cueId: string) => void;
  onRemoveCue: (cueId: string) => void;
  onClearAll: () => void;
}

export const ServicePlaylistPanel: React.FC<ServicePlaylistPanelProps> = ({
  lang,
  items,
  activeCueId,
  onActivateCue,
  onMoveCue,
  onDuplicateCue,
  onToggleSkipCue,
  onRemoveCue,
  onClearAll,
}) => {
  const isAr = lang === 'ar';
  const [selectedIndex, setSelectedIndex] = useState<number>(0);

  const safeIndex =
    items.length === 0
      ? 0
      : activeCueId && items.some((i) => i.id === activeCueId)
      ? items.findIndex((i) => i.id === activeCueId)
      : Math.min(selectedIndex, items.length - 1);

  const nextActiveIndex = items.findIndex((c, i) => i > safeIndex && !c.skipped);

  const stepProgram = (delta: -1 | 1) => {
    if (items.length === 0) return;
    let cursor = safeIndex + delta;
    while (cursor >= 0 && cursor < items.length && items[cursor].skipped) {
      cursor += delta;
    }
    if (cursor < 0 || cursor >= items.length) return;
    setSelectedIndex(cursor);
    const cue = items[cursor];
    if (cue) {
      onActivateCue(cue.id, 'preview');
    }
  };

  const iconFor = (type: ServicePlaylistItem['itemType']) => {
    if (type === 'bible') return <BookOpen className="w-4 h-4 text-[var(--accent-ink)] shrink-0" />;
    if (type === 'hymn') return <Music className="w-4 h-4 text-[var(--semantic-success)] shrink-0" />;
    if (type === 'image') return <ImageIcon className="w-4 h-4 text-[var(--accent-secondary)] shrink-0" />;
    if (type === 'video') return <Film className="w-4 h-4 text-[var(--semantic-warning)] shrink-0" />;
    if (type === 'audio') return <Music className="w-4 h-4 text-[var(--semantic-danger)] shrink-0" />;
    if (type === 'pptx') return <Presentation className="w-4 h-4 text-[var(--accent-ink)] shrink-0" />;
    return <FileText className="w-4 h-4 text-[var(--text-muted)] shrink-0" />;
  };

  return (
    <section
      data-testid="service-playlist-panel"
      className="studio-surface rounded-2xl p-4 sm:p-5 flex flex-col h-full gap-3.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <ListOrdered className="w-4 h-4 text-[var(--accent-ink)] shrink-0" />
          <h3 className="text-sm font-semibold text-[var(--text-primary)] truncate">
            {isAr ? 'قائمة برنامج الاجتماع' : 'Meeting Program List'}
          </h3>
          <span className="text-xs font-mono-tabular text-[var(--text-muted)]">({items.length})</span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {items.length > 1 && (
            <div className="inline-flex items-center gap-1">
              <button
                type="button"
                data-testid="program-prev-item"
                disabled={safeIndex <= 0}
                onClick={() => stepProgram(-1)}
                title={isAr ? 'الفقرة السابقة في البرنامج' : 'Previous program item'}
                className="studio-btn-secondary inline-flex items-center gap-1 px-2.5 min-h-[38px] rounded-lg text-xs font-medium disabled:opacity-40 cursor-pointer"
              >
                {isAr ? <ChevronRight className="w-3.5 h-3.5" /> : <ChevronLeft className="w-3.5 h-3.5" />}
                <span className="hidden sm:inline">{isAr ? 'السابق' : 'Prev'}</span>
              </button>
              <button
                type="button"
                data-testid="program-next-item"
                disabled={safeIndex >= items.length - 1}
                onClick={() => stepProgram(1)}
                title={isAr ? 'الفقرة التالية في البرنامج' : 'Next program item'}
                className="studio-btn-secondary inline-flex items-center gap-1 px-2.5 min-h-[38px] rounded-lg text-xs font-medium disabled:opacity-40 cursor-pointer"
              >
                <span className="hidden sm:inline">{isAr ? 'التالي' : 'Next'}</span>
                {isAr ? <ChevronLeft className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
              </button>
            </div>
          )}

          {items.length > 0 && (
            <button
              type="button"
              onClick={onClearAll}
              className="px-2.5 min-h-[38px] text-xs font-medium text-[var(--text-muted)] hover:text-[var(--semantic-danger)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isAr ? 'مسح' : 'Clear'}
            </button>
          )}
        </div>
      </div>

      {items.length === 0 ? (
        <div className="flex-1 flex items-center justify-center py-8 text-center text-xs text-[var(--text-secondary)] bg-[var(--bg-surface-subtle)] border border-dashed border-[var(--border-strong)] rounded-xl px-4">
          {isAr
            ? 'أضف ترانيم أو آيات كتابية أو وسائط من البحث الشامل أو المكتبة لتجهيز برنامج الاجتماع.'
            : 'Queue hymns, Bible verses, or media from Global Search or Library to run your meeting smoothly.'}
        </div>
      ) : (
        <div className="space-y-2 max-h-[420px] overflow-y-auto pe-1">
          {items.map((cue, idx) => {
            const isLiveCue = Boolean(activeCueId && cue.id === activeCueId);
            const isSelected = idx === safeIndex;
            const isNextCue = idx === nextActiveIndex;
            return (
              <div
                key={cue.id}
                onClick={() => setSelectedIndex(idx)}
                className={`p-3 rounded-xl border transition-colors flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5 cursor-pointer ${
                  cue.skipped
                    ? 'bg-[var(--bg-surface-subtle)] border-[var(--border-hairline)] opacity-55'
                    : isLiveCue || isSelected
                    ? 'bg-[var(--accent-tint)] border-[var(--accent-primary)]'
                    : isNextCue
                    ? 'bg-[var(--bg-surface-subtle)] border-[var(--accent-secondary)]'
                    : 'bg-[var(--bg-surface-subtle)] border-[var(--border-hairline)] hover:border-[var(--border-strong)]'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  <span className="text-xs font-mono-tabular font-semibold text-[var(--text-muted)] w-5 shrink-0">
                    {idx + 1}.
                  </span>
                  {iconFor(cue.itemType)}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className={`text-xs font-semibold text-[var(--text-primary)] truncate ${
                          cue.skipped ? 'line-through' : ''
                        }`}
                      >
                        {cue.title}
                      </span>
                      {isLiveCue && (
                        <span className="text-[10px] font-bold uppercase text-[var(--semantic-live)] shrink-0">
                          {isAr ? 'مباشر' : 'LIVE'}
                        </span>
                      )}
                      {!isLiveCue && isNextCue && !cue.skipped && (
                        <span className="text-[10px] font-semibold uppercase text-[var(--accent-ink)] shrink-0">
                          {isAr ? 'التالي' : 'NEXT'}
                        </span>
                      )}
                    </div>
                    {(cue.subtitle || cue.speakerName) && (
                      <div className="text-[11px] text-[var(--text-secondary)] truncate">
                        {[cue.speakerName, cue.subtitle].filter(Boolean).join(' · ')}
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                  <button
                    type="button"
                    disabled={cue.skipped}
                    onClick={() => {
                      setSelectedIndex(idx);
                      onActivateCue(cue.id, 'preview');
                    }}
                    title={isAr ? 'تحميل للمعاينة' : 'Load to Preview'}
                    className="inline-flex items-center gap-1 px-2 min-h-[38px] text-xs font-medium bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-hairline)] text-[var(--text-primary)] rounded-lg transition-colors whitespace-nowrap cursor-pointer disabled:opacity-40"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span className="hidden xl:inline">{isAr ? 'معاينة' : 'Preview'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={cue.skipped}
                    onClick={() => {
                      setSelectedIndex(idx);
                      onActivateCue(cue.id, 'live');
                    }}
                    title={isAr ? 'بث مباشر فوراً' : 'Send Live'}
                    className="studio-btn-primary inline-flex items-center gap-1 px-2.5 min-h-[38px] text-xs font-semibold rounded-lg whitespace-nowrap cursor-pointer disabled:opacity-40"
                  >
                    <MonitorPlay className="w-3.5 h-3.5" />
                    <span>{isAr ? 'بث' : 'Live'}</span>
                  </button>
                  {onToggleSkipCue && (
                    <button
                      type="button"
                      onClick={() => onToggleSkipCue(cue.id)}
                      title={cue.skipped ? (isAr ? 'إلغاء التخطي' : 'Include in flow') : isAr ? 'تخطي الفقرة' : 'Skip cue'}
                      aria-label={cue.skipped ? 'Unskip cue' : 'Skip cue'}
                      className={`min-h-[38px] min-w-[32px] flex items-center justify-center rounded-lg cursor-pointer ${
                        cue.skipped
                          ? 'text-[var(--semantic-warning)]'
                          : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <EyeOff className="w-3.5 h-3.5" />
                    </button>
                  )}
                  {onDuplicateCue && (
                    <button
                      type="button"
                      onClick={() => onDuplicateCue(cue.id)}
                      title={isAr ? 'تكرار الفقرة' : 'Duplicate cue'}
                      aria-label={isAr ? 'تكرار الفقرة' : 'Duplicate cue'}
                      className="min-h-[38px] min-w-[32px] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => onMoveCue(cue.id, 'up')}
                    aria-label={isAr ? 'تحريك لأعلى' : 'Move cue up'}
                    className="min-h-[38px] min-w-[30px] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] disabled:opacity-30 cursor-pointer"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === items.length - 1}
                    onClick={() => onMoveCue(cue.id, 'down')}
                    aria-label={isAr ? 'تحريك لأسفل' : 'Move cue down'}
                    className="min-h-[38px] min-w-[30px] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] disabled:opacity-30 cursor-pointer"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onRemoveCue(cue.id)}
                    aria-label={isAr ? 'حذف من البرنامج' : 'Remove cue'}
                    className="min-h-[38px] min-w-[30px] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--semantic-danger)] transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
