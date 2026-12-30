import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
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
  const [unavailableMap, setUnavailableMap] = useState<
    Record<string, { reason?: string; actionAr?: string; actionEn?: string }>
  >({});

  useEffect(() => {
    if (items.length === 0) {
      setUnavailableMap({});
      return;
    }
    let cancelled = false;
    fetch('/api/presentation/playlist/readiness')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (cancelled || !data || !Array.isArray(data.items)) return;
        const next: Record<string, { reason?: string; actionAr?: string; actionEn?: string }> = {};
        for (const row of data.items) {
          if (row && !row.available && row.cueId) {
            next[row.cueId] = {
              reason: row.reason,
              actionAr: row.actionAr,
              actionEn: row.actionEn,
            };
          }
        }
        setUnavailableMap(next);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [items]);

  const unavailableCount = Object.keys(unavailableMap).length;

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
    if (type === 'bible') return <BookOpen className="w-3.5 h-3.5 text-[var(--accent-ink)] shrink-0" />;
    if (type === 'hymn') return <Music className="w-3.5 h-3.5 text-[var(--semantic-success)] shrink-0" />;
    if (type === 'image') return <ImageIcon className="w-3.5 h-3.5 text-[var(--accent-secondary)] shrink-0" />;
    if (type === 'video') return <Film className="w-3.5 h-3.5 text-[var(--accent-sanctuary)] shrink-0" />;
    if (type === 'audio') return <Music className="w-3.5 h-3.5 text-[var(--semantic-live)] shrink-0" />;
    if (type === 'pptx') return <Presentation className="w-3.5 h-3.5 text-[var(--accent-ink)] shrink-0" />;
    return <FileText className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />;
  };

  return (
    <section
      data-testid="service-playlist-panel"
      className="studio-surface rounded-2xl p-4 flex flex-col h-full gap-3"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[var(--border-hairline)]">
        <div className="flex items-center gap-2 min-w-0">
          <ListOrdered className="w-4 h-4 text-[var(--accent-ink)] shrink-0" />
          <h3 className="text-xs font-bold tracking-tight text-[var(--text-primary)] truncate">
            {isAr ? 'قائمة الخدمة والعرض' : 'Service Queue'}
          </h3>
          <span className="text-[11px] font-mono-tabular text-[var(--text-muted)]">
            {items.length}
          </span>
          {unavailableCount > 0 && (
            <span
              data-testid="playlist-unavailable-count"
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[var(--semantic-danger)]/15 text-[var(--semantic-danger)] text-[10px] font-semibold"
              title={
                isAr
                  ? `${unavailableCount} عنصر غير متاح في قائمة العرض`
                  : `${unavailableCount} unavailable item(s) in queue`
              }
            >
              <AlertTriangle className="w-3 h-3" />
              <span>{unavailableCount}</span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {items.length > 1 && (
            <div className="inline-flex items-center gap-1">
              <button
                type="button"
                data-testid="program-prev-item"
                disabled={safeIndex <= 0}
                onClick={() => stepProgram(-1)}
                title={isAr ? 'الفقرة السابقة' : 'Previous cue'}
                aria-label={isAr ? 'الفقرة السابقة' : 'Previous cue'}
                className="studio-btn-secondary inline-flex items-center justify-center min-w-[34px] min-h-[34px] rounded-lg disabled:opacity-40 cursor-pointer"
              >
                {isAr ? <ChevronRight className="w-3.5 h-3.5" /> : <ChevronLeft className="w-3.5 h-3.5" />}
              </button>
              <button
                type="button"
                data-testid="program-next-item"
                disabled={safeIndex >= items.length - 1}
                onClick={() => stepProgram(1)}
                title={isAr ? 'الفقرة التالية' : 'Next cue'}
                aria-label={isAr ? 'الفقرة التالية' : 'Next cue'}
                className="studio-btn-secondary inline-flex items-center justify-center min-w-[34px] min-h-[34px] rounded-lg disabled:opacity-40 cursor-pointer"
              >
                {isAr ? <ChevronLeft className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
              </button>
            </div>
          )}

          {items.length > 0 && (
            <button
              type="button"
              onClick={onClearAll}
              className="px-2 min-h-[34px] text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--semantic-danger)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isAr ? 'مسح' : 'Clear'}
            </button>
          )}
        </div>
      </div>

      {/* Items */}
      {items.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center py-10 text-center gap-2 bg-[var(--bg-surface-subtle)] border border-dashed border-[var(--border-strong)] rounded-xl px-4">
          <ListOrdered className="w-5 h-5 text-[var(--text-muted)]" />
          <p className="text-xs text-[var(--text-secondary)] leading-relaxed max-w-[240px]">
            {isAr
              ? 'أضف ترانيم أو آيات أو عروض من البحث أو المخطط لتظهر هنا جاهزة للمعاينة والبث.'
              : 'Add hymns, passages, slides, or media from Search or Service Planner to run the service.'}
          </p>
        </div>
      ) : (
        <div className="space-y-1.5 flex-1 max-h-[520px] overflow-y-auto pe-0.5">
          {items.map((cue, idx) => {
            const isLiveCue = Boolean(activeCueId && cue.id === activeCueId);
            const isSelected = idx === safeIndex;
            const isNextCue = idx === nextActiveIndex;
            const issue = unavailableMap[cue.id];
            return (
              <div
                key={cue.id}
                onClick={() => setSelectedIndex(idx)}
                className={`p-2.5 rounded-xl border transition-colors space-y-2 cursor-pointer ${
                  cue.skipped
                    ? 'bg-[var(--bg-surface-subtle)] border-[var(--border-hairline)] opacity-55'
                    : issue
                    ? 'bg-[color-mix(in_srgb,var(--semantic-danger)_7%,var(--bg-surface))] border-[var(--semantic-danger)]/50'
                    : isLiveCue
                    ? 'bg-[color-mix(in_srgb,var(--semantic-live)_9%,var(--bg-surface))] border-[var(--semantic-live)]'
                    : isSelected
                    ? 'bg-[var(--accent-tint)] border-[var(--accent-primary)]'
                    : isNextCue
                    ? 'bg-[var(--accent-secondary-tint)] border-[var(--accent-secondary)]'
                    : 'bg-[var(--bg-surface-subtle)] border-[var(--border-hairline)] hover:border-[var(--border-strong)]'
                }`}
              >
                {/* Row 1: Number, Icon, Title & Status */}
                <div className="flex items-start gap-2 min-w-0">
                  <span className="text-[11px] font-mono-tabular font-semibold text-[var(--text-secondary)] w-5 shrink-0 pt-0.5">
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                  <div className="pt-0.5 shrink-0">{iconFor(cue.itemType)}</div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`text-xs font-semibold text-[var(--text-primary)] truncate ${
                          cue.skipped ? 'line-through' : ''
                        }`}
                      >
                        {cue.title}
                      </span>
                      {issue && (
                        <span
                          title={isAr ? issue.actionAr : issue.actionEn}
                          className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-[var(--semantic-danger)] shrink-0"
                        >
                          <AlertTriangle className="w-3 h-3" />
                          <span>{isAr ? 'غير متاح' : 'Unavailable'}</span>
                        </span>
                      )}
                      {isLiveCue && !issue && (
                        <span className="text-[10px] font-bold tracking-wider uppercase text-[var(--semantic-live)] shrink-0">
                          {isAr ? 'مباشر' : 'PGM'}
                        </span>
                      )}
                      {!isLiveCue && !issue && isNextCue && !cue.skipped && (
                        <span className="text-[10px] font-bold tracking-wider uppercase text-[var(--accent-secondary)] shrink-0">
                          {isAr ? 'التالي' : 'NEXT'}
                        </span>
                      )}
                    </div>
                    {(cue.subtitle || cue.speakerName) && (
                      <div className="text-[11px] text-[var(--text-secondary)] truncate mt-0.5">
                        {[cue.speakerName, cue.subtitle].filter(Boolean).join(' · ')}
                      </div>
                    )}
                    {issue && (
                      <div className="text-[10px] text-[var(--semantic-danger)] mt-0.5">
                        {isAr ? issue.actionAr : issue.actionEn}
                      </div>
                    )}
                  </div>
                </div>

                {/* Row 2: Compact Actions */}
                <div
                  className="flex items-center justify-between gap-1 pt-1.5 border-t border-[var(--border-hairline)]/70"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={cue.skipped}
                      onClick={() => {
                        setSelectedIndex(idx);
                        onActivateCue(cue.id, 'preview');
                      }}
                      title={isAr ? 'تحميل للمعاينة (PVW)' : 'Load to Preview (PVW)'}
                      className="inline-flex items-center gap-1 px-2.5 min-h-[34px] text-[11px] font-medium bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-hairline)] text-[var(--text-primary)] rounded-lg transition-colors whitespace-nowrap cursor-pointer disabled:opacity-40"
                    >
                      <Eye className="w-3 h-3 text-[var(--accent-secondary)]" />
                      <span>{isAr ? 'معاينة' : 'PVW'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={cue.skipped}
                      onClick={() => {
                        setSelectedIndex(idx);
                        onActivateCue(cue.id, 'live');
                      }}
                      title={isAr ? 'بث مباشر فوراً (PGM)' : 'Send Live (PGM)'}
                      className="studio-btn-primary inline-flex items-center gap-1 px-2.5 min-h-[34px] text-[11px] font-semibold rounded-lg whitespace-nowrap cursor-pointer disabled:opacity-40"
                    >
                      <MonitorPlay className="w-3 h-3" />
                      <span>{isAr ? 'بث' : 'Live'}</span>
                    </button>
                  </div>

                  <div className="flex items-center gap-0.5">
                    {onToggleSkipCue && (
                      <button
                        type="button"
                        onClick={() => onToggleSkipCue(cue.id)}
                        title={cue.skipped ? (isAr ? 'إلغاء التخطي' : 'Include in flow') : isAr ? 'تخطي الفقرة' : 'Skip cue'}
                        aria-label={cue.skipped ? 'Unskip cue' : 'Skip cue'}
                        className={`min-h-[32px] min-w-[28px] flex items-center justify-center rounded-md cursor-pointer transition-colors ${
                          cue.skipped
                            ? 'text-[var(--semantic-warning)]'
                            : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        <EyeOff className="w-3 h-3" />
                      </button>
                    )}
                    {onDuplicateCue && (
                      <button
                        type="button"
                        onClick={() => onDuplicateCue(cue.id)}
                        title={isAr ? 'تكرار' : 'Duplicate cue'}
                        aria-label={isAr ? 'تكرار الفقرة' : 'Duplicate cue'}
                        className="min-h-[32px] min-w-[28px] flex items-center justify-center rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer transition-colors"
                      >
                        <Copy className="w-3 h-3" />
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => onMoveCue(cue.id, 'up')}
                      aria-label={isAr ? 'تحريك لأعلى' : 'Move cue up'}
                      className="min-h-[32px] min-w-[26px] flex items-center justify-center rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)] disabled:opacity-30 cursor-pointer transition-colors"
                    >
                      <ArrowUp className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === items.length - 1}
                      onClick={() => onMoveCue(cue.id, 'down')}
                      aria-label={isAr ? 'تحريك لأسفل' : 'Move cue down'}
                      className="min-h-[32px] min-w-[26px] flex items-center justify-center rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)] disabled:opacity-30 cursor-pointer transition-colors"
                    >
                      <ArrowDown className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemoveCue(cue.id)}
                      aria-label={isAr ? 'حذف من البرنامج' : 'Remove cue'}
                      className="min-h-[32px] min-w-[26px] flex items-center justify-center rounded-md text-[var(--text-muted)] hover:text-[var(--semantic-danger)] transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
