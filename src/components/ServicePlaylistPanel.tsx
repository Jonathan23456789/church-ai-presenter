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
    if (type === 'bible') return <BookOpen className="w-3.5 h-3.5 text-[#D6B56D] shrink-0" />;
    if (type === 'hymn') return <Music className="w-3.5 h-3.5 text-emerald-400 shrink-0" />;
    if (type === 'image') return <ImageIcon className="w-3.5 h-3.5 text-sky-400 shrink-0" />;
    if (type === 'video') return <Film className="w-3.5 h-3.5 text-amber-300 shrink-0" />;
    if (type === 'audio') return <Music className="w-3.5 h-3.5 text-rose-300 shrink-0" />;
    if (type === 'pptx') return <Presentation className="w-3.5 h-3.5 text-purple-300 shrink-0" />;
    return <FileText className="w-3.5 h-3.5 text-slate-400 shrink-0" />;
  };

  return (
    <section
      data-testid="service-playlist-panel"
      className="bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-xl p-5 flex flex-col"
    >
      <div className="flex items-center justify-between gap-3 mb-3">
        <div className="flex items-center gap-2">
          <ListOrdered className="w-4 h-4 text-[#D6B56D]" />
          <h3 className="text-sm font-semibold text-slate-100">
            {lang === 'ar' ? 'قائمة برنامج الاجتماع' : 'Service Order Playlist'}
          </h3>
          <span className="text-xs font-mono-tabular text-slate-400">({items.length})</span>
        </div>

        {items.length > 0 && (
          <button
            type="button"
            onClick={onClearAll}
            className="text-xs text-slate-400 hover:text-red-300 whitespace-nowrap shrink-0"
          >
            {lang === 'ar' ? 'مسح الكل' : 'Clear All'}
          </button>
        )}
      </div>

      {items.length === 0 ? (
        <div className="py-8 text-center text-xs text-slate-400 border border-dashed border-[rgba(214,181,109,0.18)] rounded-lg px-4">
          {lang === 'ar'
            ? 'أضف ترانيم أو آيات كتابية أو صوراً أو فيديوهات أو عروض باوربوينت هنا لتجهيز ترتيب الاجتماع.'
            : 'Queue hymns, Bible passages, images, videos, or PowerPoint decks here to run your service seamlessly.'}
        </div>
      ) : (
        <div className="space-y-2 max-h-[320px] overflow-y-auto pe-1">
          {items.map((cue, idx) => (
            <div
              key={cue.id}
              className="p-2.5 rounded-lg bg-[#101A38] border border-[rgba(214,181,109,0.18)] hover:border-white/20 flex items-center justify-between gap-2"
            >
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <span className="text-[11px] font-mono-tabular text-slate-500 w-5 shrink-0">
                  {idx + 1}.
                </span>
                {iconFor(cue.itemType)}
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-medium text-slate-100 truncate">{cue.title}</div>
                  {cue.subtitle && (
                    <div className="text-[11px] text-slate-400 truncate">{cue.subtitle}</div>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => onActivateCue(cue.id, 'preview')}
                  title={lang === 'ar' ? 'معاينة' : 'Load to Preview'}
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] bg-[#141F3D] hover:bg-[#1C2B50] border border-[rgba(214,181,109,0.18)] text-slate-200 rounded whitespace-nowrap"
                >
                  <Eye className="w-3 h-3" />
                  <span>{lang === 'ar' ? 'معاينة' : 'Preview'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onActivateCue(cue.id, 'live')}
                  title={lang === 'ar' ? 'عرض مباشر' : 'Send Live'}
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold bg-[#D6B56D] hover:bg-amber-400 text-slate-950 rounded whitespace-nowrap"
                >
                  <MonitorPlay className="w-3 h-3" />
                  <span>{lang === 'ar' ? 'مباشر' : 'Live'}</span>
                </button>
                <button
                  type="button"
                  disabled={idx === 0}
                  onClick={() => onMoveCue(cue.id, 'up')}
                  aria-label="Move cue up"
                  className="p-1 text-slate-400 hover:text-white disabled:opacity-30"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={idx === items.length - 1}
                  onClick={() => onMoveCue(cue.id, 'down')}
                  aria-label="Move cue down"
                  className="p-1 text-slate-400 hover:text-white disabled:opacity-30"
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onRemoveCue(cue.id)}
                  aria-label="Remove cue"
                  className="p-1 text-slate-500 hover:text-red-400"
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
