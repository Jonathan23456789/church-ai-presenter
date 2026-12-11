import React, { useCallback, useEffect, useState } from 'react';
import { BookOpen, CalendarCheck, Download, FolderPlus, MonitorPlay, Music, Search } from 'lucide-react';
import { useT } from '../i18n';
import { formatMinutesSeconds } from '../shared/servicePlannerUtils';
import { AnimatedTabBar, SectionTransition } from './ui/MotionPrimitives';
import { useToast } from './ui/ToastProvider';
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
  const { pushToast } = useToast();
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
      const msg = isAr
        ? 'تم فتح نسخة جديدة من هذه الخدمة في مخطط الخدمة (Service Planner V2)'
        : 'Reopened service into Service Planner V2 as a new editable draft';
      setNotice(msg);
      pushToast(msg, 'success');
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
    <div className="studio-surface rounded-2xl p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold text-[var(--text-primary)]">{t.nav.history}</h2>
        <AnimatedTabBar
          layoutId="churchly-history-tabs"
          activeId={tab}
          onChange={setTab}
          tabs={[
            {
              id: 'services',
              label: isAr ? `سجل الخدمات (${services.length})` : `Services (${services.length})`,
              testId: 'history-tab-services',
            },
            {
              id: 'slides',
              label: isAr ? `سجل الشرائح (${items.length})` : `Slides (${items.length})`,
              testId: 'history-tab-slides',
            },
            {
              id: 'usage',
              label: isAr ? 'آخر استخدام للترانيم والكتاب' : 'Hymn & Scripture Usage',
              testId: 'history-tab-usage',
            },
          ]}
        />
      </div>

      {notice && (
        <div className="px-3.5 py-2.5 rounded-xl bg-[var(--semantic-success)]/12 border border-[var(--semantic-success)]/35 text-xs font-medium text-[var(--semantic-success)]">
          {notice}
        </div>
      )}

      <SectionTransition transitionKey={tab}>
        {tab === 'services' && (
          <div className="space-y-3">
            <div className="relative max-w-md">
              <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
              <input
                type="text"
                value={serviceSearch}
                onChange={(e) => setServiceSearch(e.target.value)}
                placeholder={isAr ? 'ابحث في الخدمات السابقة...' : 'Search past services...'}
                aria-label={isAr ? 'ابحث في الخدمات السابقة' : 'Search past services'}
                className="w-full ps-9 pe-3 py-2 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)]"
              />
            </div>

            {services.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)] py-8 text-center">
                {isAr
                  ? 'لم يتم تسجيل خدمات مكتملة بعد. أطلق خدمة من مخطط الخدمة لتظهر هنا.'
                  : 'No completed services recorded yet.'}
              </p>
            ) : (
              <div className="space-y-2.5">
                {services.map((srv) => (
                  <div
                    key={srv.id}
                    className="studio-well p-4 rounded-xl flex flex-wrap items-center justify-between gap-3"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <CalendarCheck className="w-4 h-4 text-[var(--accent-primary)]" />
                        <span className="text-sm font-bold text-[var(--text-primary)]">{srv.title}</span>
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)] mt-1 font-mono-tabular flex flex-wrap items-center gap-2">
                        <span>{srv.completed_at}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-semibold text-[var(--accent-primary)]">
                          {formatMinutesSeconds(srv.total_duration_sec)}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {srv.sections.length} {isAr ? 'فقرات' : 'sections'}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleReopenToPlanner(srv.id)}
                        className="studio-btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-semibold text-xs whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <FolderPlus className="w-3.5 h-3.5" />
                        <span>{isAr ? 'إعادة فتح وتكرار في المخطط' : 'Reopen & Duplicate'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleExportServiceTxt(srv)}
                        className="studio-btn-secondary inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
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

        {tab === 'slides' &&
          (items.length === 0 ? (
            <p className="text-sm text-[var(--text-muted)] py-8 text-center">
              {isAr ? 'لا يوجد سجل عرض حتى الآن.' : 'No presentation history recorded yet.'}
            </p>
          ) : (
            <div className="space-y-2">
              {items.map((item) => (
                <div
                  key={item.id}
                  className="studio-well p-3.5 rounded-xl flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
                      <span className="text-[var(--accent-primary)] font-semibold uppercase">{item.item_type}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-tabular">{item.presented_at}</span>
                      <span aria-hidden="true">·</span>
                      <span>{item.source_trigger}</span>
                    </div>
                    <div className="text-sm font-semibold text-[var(--text-primary)] mt-0.5 truncate">
                      {item.title}
                    </div>
                    <p className="text-xs text-[var(--text-secondary)] line-clamp-1 mt-0.5">{item.content_preview}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onReplay(item)}
                    className="studio-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg hover:text-[var(--accent-primary)] hover:border-[var(--accent-primary)] whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <MonitorPlay className="w-3.5 h-3.5" />
                    <span>{t.actions.present}</span>
                  </button>
                </div>
              ))}
            </div>
          ))}

        {tab === 'usage' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="studio-well p-4 rounded-xl space-y-2">
              <h3 className="text-xs font-bold text-[var(--accent-primary)] flex items-center gap-1.5">
                <Music className="w-3.5 h-3.5" />
                <span>{isAr ? 'الترانيم المستخدمة مؤخراً' : 'Last-Used Hymns'}</span>
              </h3>
              {recentHymns.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)] py-3">
                  {isAr ? 'لا يوجد استخدام مسجل بعد.' : 'No hymn usage logged yet.'}
                </p>
              ) : (
                recentHymns.map((h) => (
                  <div
                    key={h.id}
                    className="flex items-center justify-between gap-2 text-xs py-1.5 border-b border-[var(--border-hairline)] last:border-b-0"
                  >
                    <span className="text-[var(--text-primary)] truncate">{h.title}</span>
                    <span className="font-mono-tabular text-[var(--text-secondary)] shrink-0">
                      {h.use_count || 0}× · {h.last_used_at ? h.last_used_at.slice(0, 10) : '—'}
                    </span>
                  </div>
                ))
              )}
            </div>
            <div className="studio-well p-4 rounded-xl space-y-2">
              <h3 className="text-xs font-bold text-[var(--semantic-success)] flex items-center gap-1.5">
                <BookOpen className="w-3.5 h-3.5" />
                <span>{isAr ? 'آخر القراءات الكتابية' : 'Last-Used Scripture Passages'}</span>
              </h3>
              {recentBible.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)] py-3">
                  {isAr ? 'لا توجد قراءات مسجلة بعد.' : 'No scripture usage logged yet.'}
                </p>
              ) : (
                recentBible.map((b, i) => (
                  <div
                    key={`${b.ref_label}-${i}`}
                    className="flex items-center justify-between gap-2 text-xs py-1.5 border-b border-[var(--border-hairline)] last:border-b-0"
                  >
                    <span className="text-[var(--text-primary)] truncate">
                      {b.ref_label} ({b.translation_code})
                    </span>
                    <span className="font-mono-tabular text-[var(--text-secondary)] shrink-0">
                      {b.usage_count}× · {b.last_used_at.slice(0, 10)}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </SectionTransition>
    </div>
  );
};
