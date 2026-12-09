import React, { useEffect, useState } from 'react';
import { MonitorPlay } from 'lucide-react';
import { useT } from '../i18n';
import type { UILanguage } from '../shared/types';

interface HistoryItem {
  id: number;
  item_type: string;
  title: string;
  reference: string;
  content_preview: string;
  payload_json: string;
  source_trigger: string;
  presented_at: string;
}

interface HistoryViewProps {
  lang: UILanguage;
  onReplay: (item: HistoryItem) => void;
}

export const HistoryView: React.FC<HistoryViewProps> = ({ lang, onReplay }) => {
  const t = useT(lang);
  const [items, setItems] = useState<HistoryItem[]>([]);

  useEffect(() => {
    fetch('/api/history/presentations')
      .then((r) => (r.ok ? r.json() : []))
      .then((data) => setItems(Array.isArray(data) ? data : []))
      .catch(() => setItems([]));
  }, []);

  return (
    <div className="bg-[#131A26] border border-white/10 rounded-xl p-5 space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold text-slate-100">{t.nav.history}</h2>
        <span className="font-mono-tabular text-xs text-slate-400">{items.length}</span>
      </div>

      {items.length === 0 ? (
        <p className="text-sm text-slate-400 py-8 text-center">
          {lang === 'ar' ? 'لا يوجد سجل عرض حتى الآن.' : 'No presentation history recorded yet.'}
        </p>
      ) : (
        <div className="space-y-2">
          {items.map((item) => (
            <div
              key={item.id}
              className="p-3.5 bg-[#0B0F17] border border-white/10 rounded-lg flex flex-wrap items-center justify-between gap-3"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 text-xs text-slate-400">
                  <span className="text-[#D4A853] font-medium uppercase">{item.item_type}</span>
                  <span>·</span>
                  <span className="font-mono-tabular">{item.presented_at}</span>
                  <span>·</span>
                  <span>{item.source_trigger}</span>
                </div>
                <div className="text-sm font-medium text-slate-100 mt-0.5 truncate">{item.title}</div>
                <p className="text-xs text-slate-400 line-clamp-1 mt-0.5">{item.content_preview}</p>
              </div>
              <button
                type="button"
                onClick={() => onReplay(item)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#1A2232] hover:bg-[#D4A853] hover:text-slate-950 text-slate-200 rounded-md border border-white/10 transition-colors whitespace-nowrap shrink-0"
              >
                <MonitorPlay className="w-3.5 h-3.5" />
                <span>{t.actions.present}</span>
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
