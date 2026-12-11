import React, { useCallback, useEffect, useState } from 'react';
import { BarChart3, BookOpen, Calendar, Download, FolderOpen, Music, RefreshCw } from 'lucide-react';
import { formatMinutesSeconds } from '../shared/servicePlannerUtils';
import type { ChurchlyReportsData, UILanguage } from '../shared/types';

interface ReportsAnalyticsViewProps {
  lang: UILanguage;
}

export const ReportsAnalyticsView: React.FC<ReportsAnalyticsViewProps> = ({ lang }) => {
  const isAr = lang === 'ar';
  const [report, setReport] = useState<ChurchlyReportsData | null>(null);
  const [loading, setLoading] = useState(true);

  const loadReports = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/reports');
      if (res.ok) {
        setReport(await res.json());
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadReports();
  }, [loadReports]);

  const handleExportJson = () => {
    if (!report) return;
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `churchly_reports_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      <div className="studio-surface rounded-2xl p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-[var(--text-primary)] flex items-center gap-2">
            <BarChart3 className="w-5 h-5 text-[var(--accent-primary)]" />
            <span>{isAr ? 'التقارير وإحصائيات الخدمة الفعلية' : 'Service Reports & Analytics'}</span>
          </h2>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            {isAr
              ? 'إحصائيات حقيقية مستخرجة مباشرة من قاعدة بيانات تشيرشلي المحلية بدون أي بيانات افتراضية'
              : 'Live metrics computed directly from your local SQLite database.'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadReports}
            className="studio-btn-secondary inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium whitespace-nowrap cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{isAr ? 'تحديث' : 'Refresh'}</span>
          </button>
          <button
            type="button"
            disabled={!report}
            onClick={handleExportJson}
            className="studio-btn-primary inline-flex items-center gap-1.5 px-3 py-2 rounded-lg font-semibold text-xs disabled:opacity-50 whitespace-nowrap cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{isAr ? 'تصدير JSON' : 'Export JSON'}</span>
          </button>
        </div>
      </div>

      {!report ? (
        <div className="py-12 text-center text-xs text-[var(--text-muted)]">
          {loading
            ? isAr
              ? 'جاري تحميل الإحصائيات...'
              : 'Loading analytics...'
            : isAr
            ? 'تعذر تحميل التقرير'
            : 'Failed to load report'}
        </div>
      ) : (
        <>
          {/* KPI Summary Cards */}
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
            {[
              { label: isAr ? 'خطط الخدمة' : 'Service Plans', val: report.services.totalPlans },
              { label: isAr ? 'خدمات مكتملة' : 'Completed Services', val: report.services.completedHistoryCount },
              { label: isAr ? 'متوسط المدة (د)' : 'Avg Minutes', val: report.services.averageServiceMinutes },
              { label: isAr ? 'الترانيم' : 'Hymns', val: report.counts.hymnsTotal },
              { label: isAr ? 'ملفات الوسائط' : 'Media Items', val: report.counts.mediaTotal },
              { label: isAr ? 'شرائح معروضة' : 'Slides Logged', val: report.counts.presentationsLogged },
            ].map((k) => (
              <div key={k.label} className="studio-surface rounded-xl p-4">
                <div className="text-[11px] font-medium text-[var(--text-secondary)]">{k.label}</div>
                <div className="text-2xl font-bold font-mono-tabular text-[var(--accent-primary)] mt-1">
                  {k.val}
                </div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Top Hymns */}
            <section className="studio-surface rounded-2xl p-5 space-y-3">
              <h3 className="text-xs font-bold text-[var(--text-primary)] flex items-center gap-2">
                <Music className="w-4 h-4 text-[var(--accent-primary)]" />
                <span>{isAr ? 'أكثر الترانيم استخداماً' : 'Most Used Hymns'}</span>
              </h3>
              {report.topHymns.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)]">
                  {isAr ? 'لم تُسجّل استخدامات ترانيم بعد' : 'No hymn usage logged yet'}
                </p>
              ) : (
                <div className="space-y-2">
                  {report.topHymns.map((h) => (
                    <div
                      key={h.id}
                      className="studio-well px-3 py-2 rounded-lg flex items-center justify-between gap-2 text-xs"
                    >
                      <span className="text-[var(--text-primary)] truncate">{h.title}</span>
                      <span className="font-mono-tabular font-semibold text-[var(--accent-primary)] shrink-0">
                        {h.use_count}×
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Top Bible Passages */}
            <section className="studio-surface rounded-2xl p-5 space-y-3">
              <h3 className="text-xs font-bold text-[var(--text-primary)] flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-[var(--accent-primary)]" />
                <span>{isAr ? 'أكثر المقاطع الكتابية عرضاً' : 'Most Presented Scripture Passages'}</span>
              </h3>
              {report.topBiblePassages.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)]">
                  {isAr ? 'لم تُسجّل قراءات كتابية بعد' : 'No scripture usage logged yet'}
                </p>
              ) : (
                <div className="space-y-2">
                  {report.topBiblePassages.map((b, i) => (
                    <div
                      key={`${b.ref_label}-${i}`}
                      className="studio-well px-3 py-2 rounded-lg flex items-center justify-between gap-2 text-xs"
                    >
                      <span className="text-[var(--text-primary)] truncate">
                        {b.ref_label} ({b.translation_code})
                      </span>
                      <span className="font-mono-tabular font-semibold text-[var(--semantic-success)] shrink-0">
                        {b.usage_count}×
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Recent Media Usage */}
            <section className="studio-surface rounded-2xl p-5 space-y-3">
              <h3 className="text-xs font-bold text-[var(--text-primary)] flex items-center gap-2">
                <FolderOpen className="w-4 h-4 text-[var(--accent-primary)]" />
                <span>{isAr ? 'الوسائط المستخدمة مؤخراً' : 'Recently Used Media'}</span>
              </h3>
              {report.recentMedia.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)]">
                  {isAr ? 'لا يوجد سجل وسائط بعد' : 'No media usage recorded yet'}
                </p>
              ) : (
                <div className="space-y-2">
                  {report.recentMedia.map((m) => (
                    <div
                      key={m.id}
                      className="studio-well px-3 py-2 rounded-lg flex items-center justify-between gap-2 text-xs"
                    >
                      <span className="text-[var(--text-primary)] truncate">
                        <span className="text-[var(--text-muted)] font-mono-tabular uppercase me-1.5">
                          {m.media_type}
                        </span>
                        {m.title}
                      </span>
                      <span className="font-mono-tabular text-[var(--text-secondary)] shrink-0">
                        {m.use_count}×
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Recent Services & Upcoming Calendar */}
            <section className="studio-surface rounded-2xl p-5 space-y-3">
              <h3 className="text-xs font-bold text-[var(--text-primary)] flex items-center gap-2">
                <Calendar className="w-4 h-4 text-[var(--accent-primary)]" />
                <span>{isAr ? 'أحدث الخدمات والمناسبات القادمة' : 'Recent Services & Upcoming Events'}</span>
              </h3>
              {report.recentServices.length === 0 && report.upcomingEvents.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)]">
                  {isAr ? 'لا توجد خدمات مكتملة أو مناسبات قادمة بعد' : 'No recent services or upcoming events yet'}
                </p>
              ) : (
                <div className="space-y-2">
                  {report.recentServices.slice(0, 4).map((srv) => (
                    <div
                      key={srv.id}
                      className="studio-well px-3 py-2 rounded-lg flex items-center justify-between gap-2 text-xs"
                    >
                      <span className="text-[var(--text-primary)] truncate">{srv.title}</span>
                      <span className="font-mono-tabular font-semibold text-[var(--accent-primary)] shrink-0">
                        {formatMinutesSeconds(srv.total_duration_sec)}
                      </span>
                    </div>
                  ))}
                  {report.upcomingEvents.slice(0, 4).map((ev) => (
                    <div
                      key={`ev-${ev.id}`}
                      className="studio-well px-3 py-2 rounded-lg !border-[var(--semantic-success)]/35 flex items-center justify-between gap-2 text-xs"
                    >
                      <span className="text-[var(--text-primary)] truncate">{ev.title}</span>
                      <span className="font-mono-tabular font-semibold text-[var(--semantic-success)] shrink-0">
                        {ev.event_date}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
};
