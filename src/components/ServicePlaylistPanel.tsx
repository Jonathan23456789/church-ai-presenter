import React from 'react';
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  Eye,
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
  onActivateCue: (cueId: string, target: 'live' | 'preview') => void;
  onMoveCue: (cueId: string, direction: 'up' | 'down') => void;
  onRemoveCue: (cueId: string) => void;
  onClearAll: () => void;
}

export const ServicePlaylistPanel: React.FC<ServicePlaylistPanelProps> = ({
  lang,
  items,
  onActivateCue,
  onMoveCue,
  onRemoveCue,
  onClearAll,
}) => {
  const iconFor = (type: ServicePlaylistItem['itemType']) => {
    if (type === 'bible') return <BookOpen className="w-3.5 h-3.5 text-[var(--accent-primary)] shrink-0" />;
    if (type === 'hymn') return <Music className="w-3.5 h-3.5 text-[var(--semantic-success)] shrink-0" />;
    if (type === 'image') return <ImageIcon className="w-3.5 h-3.5 text-[var(--accent-secondary)] shrink-0" />;
    if (type === 'video') return <Film className="w-3.5 h-3.5 text-[var(--semantic-warning)] shrink-0" />;
    if (type === 'audio') return <Music className="w-3.5 h-3.5 text-[var(--semantic-danger)] shrink-0" />;
    if (type === 'pptx') return <Presentation className="w-3.5 h-3.5 text-[var(--accent-primary)] shrink-0" />;
    return <FileText className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />;
  };

  return (
    <section
      data-testid="service-playlist-panel"
      className="studio-surface rounded-2xl p-5 flex flex-col h-full"
    >
      <div className="flex items-center justify-between gap-3 mb-3.5">
        <div className="flex items-center gap-2">
          <ListOrdered className="w-4 h-4 text-[var(--accent-primary)]" />
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">
            {lang === 'ar' ? 'قائمة برنامج الاجتماع' : 'Service Order Playlist'}
          </h3>
          <span className="text-xs font-mono-tabular text-[var(--text-muted)]">({items.length})</span>
        </div>

        {items.length > 0 && (
          <button
            type="button"
            onClick={onClearAll}
            className="text-xs font-medium text-[var(--text-muted)] hover:text-[var(--semantic-danger)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {lang === 'ar' ? 'مسح الكل' : 'Clear All'}
          </button>
        )}
      </div>

      {items.length === 0 ? (
        <div className="flex-1 flex items-center justify-center py-8 text-center text-xs text-[var(--text-secondary)] bg-[var(--bg-surface-subtle)] border border-dashed border-[var(--border-strong)] rounded-xl px-4">
          {lang === 'ar'
            ? 'أضف ترانيم أو آيات كتابية أو صوراً أو فيديوهات أو عروض باوربوينت هنا لتجهيز ترتيب الاجتماع.'
            : 'Queue hymns, Bible passages, images, videos, or PowerPoint decks here to run your service seamlessly.'}
        </div>
      ) : (
        <div className="space-y-2 max-h-[320px] overflow-y-auto pe-1">
          {items.map((cue, idx) => (
            <div
              key={cue.id}
              className="p-2.5 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] hover:border-[var(--border-strong)] transition-colors flex items-center justify-between gap-2"
            >
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <span className="text-[11px] font-mono-tabular text-[var(--text-muted)] w-5 shrink-0">
                  {idx + 1}.
                </span>
                {iconFor(cue.itemType)}
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-medium text-[var(--text-primary)] truncate">{cue.title}</div>
                  {cue.subtitle && (
                    <div className="text-[11px] text-[var(--text-secondary)] truncate">{cue.subtitle}</div>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => onActivateCue(cue.id, 'preview')}
                  title={lang === 'ar' ? 'معاينة' : 'Load to Preview'}
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-hairline)] text-[var(--text-primary)] rounded-md transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Eye className="w-3 h-3" />
                  <span>{lang === 'ar' ? 'معاينة' : 'Preview'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onActivateCue(cue.id, 'live')}
                  title={lang === 'ar' ? 'عرض مباشر' : 'Send Live'}
                  className="studio-btn-primary inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold rounded-md whitespace-nowrap cursor-pointer"
                >
                  <MonitorPlay className="w-3 h-3" />
                  <span>{lang === 'ar' ? 'مباشر' : 'Live'}</span>
                </button>
                <button
                  type="button"
                  disabled={idx === 0}
                  onClick={() => onMoveCue(cue.id, 'up')}
                  aria-label="Move cue up"
                  className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] disabled:opacity-30 cursor-pointer"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={idx === items.length - 1}
                  onClick={() => onMoveCue(cue.id, 'down')}
                  aria-label="Move cue down"
                  className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] disabled:opacity-30 cursor-pointer"
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onRemoveCue(cue.id)}
                  aria-label="Remove cue"
                  className="p-1 text-[var(--text-muted)] hover:text-[var(--semantic-danger)] transition-colors cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
};
