import React, { useCallback, useEffect, useState } from 'react';
import { BookOpen, CalendarCheck, Download, FolderPlus, MonitorPlay, Music, Search } from 'lucide-react';
import { useT } from '../i18n';
import { formatMinutesSeconds } from '../shared/servicePlannerUtils';
import type { BibleUsageStat, Hymn, ServiceHistoryEntry, UILanguage } from '../shared/types';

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
  const isAr = lang === 'ar';
  const [tab, setTab] = useState<'slides' | 'services' | 'usage'>('services');
  const [items, setItems] = useState<HistoryItem[]>([]);
  const [services, setServices] = useState<ServiceHistoryEntry[]>([]);
  const [serviceSearch, setServiceSearch] = useState('');
  const [recentHymns, setRecentHymns] = useState<Hymn[]>([]);
  const [recentBible, setRecentBible] = useState<BibleUsageStat[]>([]);
  const [notice, setNotice] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const [slidesRes, srvRes, hymRes, bibRes] = await Promise.all([
        fetch('/api/history/presentations'),
        fetch(`/api/service-history?q=${encodeURIComponent(serviceSearch.trim())}`),
        fetch('/api/hymns/recent?limit=15'),
        fetch('/api/bible/usage?limit=20'),
      ]);
      if (slidesRes.ok) setItems(await slidesRes.json());
      if (srvRes.ok) setServices(await srvRes.json());
      if (hymRes.ok) setRecentHymns(await hymRes.json());
      if (bibRes.ok) setRecentBible(await bibRes.json());
    } catch {
      // ignore
    }
  }, [serviceSearch]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleReopenToPlanner = async (id: number) => {
    const res = await fetch(`/api/service-history/${id}/reopen`, { method: 'POST' });
    if (res.ok) {
      setNotice(
        isAr
          ? 'تم فتح نسخة جديدة من هذه الخدمة في مخطط الخدمة (Service Planner V2)'
          : 'Reopened service into Service Planner V2 as a new editable draft'
      );
    }
  };

  const handleExportServiceTxt = (srv: ServiceHistoryEntry) => {
    const lines = [
      `Churchly Service History: ${srv.title}`,
      `Completed: ${srv.completed_at}`,
      `Duration: ${formatMinutesSeconds(srv.total_duration_sec)}`,
      '----------------------------------------',
      ...srv.sections.map((s, idx) => `${idx + 1}. ${s.title} (${formatMinutesSeconds(s.durationSec)})`),
    ].join('\n');
    const blob = new Blob([lines], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `service_history_${srv.id}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-xl p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold text-[#F8F7F2]">{t.nav.history}</h2>
        <div className="flex items-center gap-1 p-1 rounded-lg bg-[#101A38] border border-[rgba(214,181,109,0.18)]">
          <button
            type="button"
            data-testid="history-tab-services"
            onClick={() => setTab('services')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium ${
              tab === 'services' ? 'bg-[#D6B56D] text-slate-950 font-semibold' : 'text-[#AAB4C9]'
            }`}
          >
            {isAr ? `سجل الخدمات (${services.length})` : `Services (${services.length})`}
          </button>
          <button
            type="button"
            data-testid="history-tab-slides"
            onClick={() => setTab('slides')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium ${
              tab === 'slides' ? 'bg-[#D6B56D] text-slate-950 font-semibold' : 'text-[#AAB4C9]'
            }`}
          >
            {isAr ? `سجل الشرائح (${items.length})` : `Slides (${items.length})`}
          </button>
          <button
            type="button"
            data-testid="history-tab-usage"
            onClick={() => setTab('usage')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium ${
              tab === 'usage' ? 'bg-[#D6B56D] text-slate-950 font-semibold' : 'text-[#AAB4C9]'
            }`}
          >
            {isAr ? 'آخر استخدام للترانيم والكتاب' : 'Hymn & Scripture Usage'}
          </button>
        </div>
      </div>

      {notice && (
        <div className="px-3.5 py-2.5 rounded-lg bg-[#38B982]/15 border border-[#38B982]/40 text-xs text-[#38B982]">
          {notice}
        </div>
      )}

      {tab === 'services' && (
        <div className="space-y-3">
          <div className="relative max-w-md">
            <Search className="w-3.5 h-3.5 text-[#8994AA] absolute top-2.5 start-3" />
            <input
              type="text"
              value={serviceSearch}
              onChange={(e) => setServiceSearch(e.target.value)}
              placeholder={isAr ? 'ابحث في الخدمات السابقة...' : 'Search past services...'}
              className="w-full ps-9 pe-3 py-2 rounded-lg bg-[#101A38] border border-[rgba(214,181,109,0.18)] text-xs text-[#F8F7F2]"
            />
          </div>

          {services.length === 0 ? (
            <p className="text-xs text-[#8994AA] py-8 text-center">
              {isAr ? 'لم يتم تسجيل خدمات مكتملة بعد. أطلق خدمة من مخطط الخدمة لتظهر هنا.' : 'No completed services recorded yet.'}
            </p>
          ) : (
            <div className="space-y-2.5">
              {services.map((srv) => (
                <div
                  key={srv.id}
                  className="p-4 rounded-xl bg-[#101A38] border border-[rgba(214,181,109,0.18)] flex flex-wrap items-center justify-between gap-3"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <CalendarCheck className="w-4 h-4 text-[#D6B56D]" />
                      <span className="text-sm font-bold text-[#F8F7F2]">{srv.title}</span>
                    </div>
                    <div className="text-[11px] text-[#8994AA] mt-1 font-mono-tabular flex flex-wrap gap-3">
                      <span>{srv.completed_at}</span>
                      <span className="text-[#D6B56D]">{formatMinutesSeconds(srv.total_duration_sec)}</span>
                      <span>
                        {srv.sections.length} {isAr ? 'فقرات' : 'sections'}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleReopenToPlanner(srv.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#D6B56D] text-slate-950 font-semibold text-xs"
                    >
                      <FolderPlus className="w-3.5 h-3.5" />
                      <span>{isAr ? 'إعادة فتح وتكرار في المخطط' : 'Reopen & Duplicate'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleExportServiceTxt(srv)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#1C2B50] border border-[rgba(214,181,109,0.18)] text-xs text-[#F8F7F2]"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>TXT</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'slides' && (
        items.length === 0 ? (
          <p className="text-sm text-slate-400 py-8 text-center">
            {isAr ? 'لا يوجد سجل عرض حتى الآن.' : 'No presentation history recorded yet.'}
          </p>
        ) : (
          <div className="space-y-2">
            {items.map((item) => (
              <div
                key={item.id}
                className="p-3.5 bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg flex flex-wrap items-center justify-between gap-3"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 text-xs text-slate-400">
                    <span className="text-[#D6B56D] font-medium uppercase">{item.item_type}</span>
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
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#1C2B50] hover:bg-[#D6B56D] hover:text-slate-950 text-slate-200 rounded-md border border-[rgba(214,181,109,0.18)] transition-colors whitespace-nowrap shrink-0"
                >
                  <MonitorPlay className="w-3.5 h-3.5" />
                  <span>{t.actions.present}</span>
                </button>
              </div>
            ))}
          </div>
        )
      )}

      {tab === 'usage' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="p-4 rounded-xl bg-[#101A38] border border-[rgba(214,181,109,0.18)] space-y-2">
            <h3 className="text-xs font-bold text-[#D6B56D] flex items-center gap-1.5">
              <Music className="w-3.5 h-3.5" />
              <span>{isAr ? 'الترانيم المستخدمة مؤخراً' : 'Last-Used Hymns'}</span>
            </h3>
            {recentHymns.map((h) => (
              <div key={h.id} className="flex items-center justify-between text-xs py-1 border-b border-white/5">
                <span className="text-[#F8F7F2] truncate">{h.title}</span>
                <span className="font-mono-tabular text-[#8994AA] shrink-0">
                  {h.use_count || 0}× · {h.last_used_at ? h.last_used_at.slice(0, 10) : '—'}
                </span>
              </div>
            ))}
          </div>
          <div className="p-4 rounded-xl bg-[#101A38] border border-[rgba(214,181,109,0.18)] space-y-2">
            <h3 className="text-xs font-bold text-[#38B982] flex items-center gap-1.5">
              <BookOpen className="w-3.5 h-3.5" />
              <span>{isAr ? 'آخر القراءات الكتابية' : 'Last-Used Scripture Passages'}</span>
            </h3>
            {recentBible.map((b, i) => (
              <div key={`${b.ref_label}-${i}`} className="flex items-center justify-between text-xs py-1 border-b border-white/5">
                <span className="text-[#F8F7F2] truncate">
                  {b.ref_label} ({b.translation_code})
                </span>
                <span className="font-mono-tabular text-[#8994AA] shrink-0">
                  {b.usage_count}× · {b.last_used_at.slice(0, 10)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
