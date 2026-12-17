import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Edit3,
  Plus,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { buildMonthGridDates, buildWeekDates } from '../shared/calendarUtils';
import { AnimatedModal, AnimatedTabBar, CollapsiblePanel, SectionTransition } from './ui/MotionPrimitives';
import { useToast } from './ui/ToastProvider';
import type {
  CalendarEvent,
  CalendarEventCategory,
  ServicePlanV2,
  UILanguage,
} from '../shared/types';

interface ChurchCalendarViewProps {
  lang: UILanguage;
}

const CATEGORIES: Array<{ id: CalendarEventCategory; labelAr: string; labelEn: string }> = [
  { id: 'service', labelAr: 'اجتماع رئيسي', labelEn: 'Worship Service' },
  { id: 'prayer', labelAr: 'اجتماع صلاة', labelEn: 'Prayer Meeting' },
  { id: 'youth', labelAr: 'اجتماع الشباب', labelEn: 'Youth Gathering' },
  { id: 'bible_study', labelAr: 'درس كتاب', labelEn: 'Bible Study' },
  { id: 'rehearsal', labelAr: 'بروفة ترنيم', labelEn: 'Choir Rehearsal' },
  { id: 'special', labelAr: 'مناسبة خاصة', labelEn: 'Special Event' },
];

export const ChurchCalendarView: React.FC<ChurchCalendarViewProps> = ({ lang }) => {
  const isAr = lang === 'ar';
  const { pushToast } = useToast();
  const todayStr = new Date().toISOString().slice(0, 10);

  const [viewMode, setViewMode] = useState<'month' | 'week' | 'day'>('month');
  const [anchorDate, setAnchorDate] = useState<string>(todayStr);
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [upcomingEvents, setUpcomingEvents] = useState<CalendarEvent[]>([]);
  const [plans, setPlans] = useState<ServicePlanV2[]>([]);
  const [searchQ, setSearchQ] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [statusMsg, setStatusMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Modal state
  const [editing, setEditing] = useState<Partial<CalendarEvent> | null>(null);

  const loadData = useCallback(async () => {
    const params = new URLSearchParams();
    if (searchQ.trim()) params.set('q', searchQ.trim());
    if (categoryFilter !== 'all') params.set('category', categoryFilter);
    try {
      const [evRes, upRes, plRes] = await Promise.all([
        fetch(`/api/calendar/events?${params.toString()}`),
        fetch('/api/calendar/upcoming?limit=6'),
        fetch('/api/service-plans'),
      ]);
      if (evRes.ok) setEvents(await evRes.json());
      if (upRes.ok) setUpcomingEvents(await upRes.json());
      if (plRes.ok) setPlans(await plRes.json());
    } catch {
      // ignore
    }
  }, [searchQ, categoryFilter]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const anchorObj = useMemo(() => new Date(`${anchorDate}T00:00:00Z`), [anchorDate]);
  const monthGrid = useMemo(
    () => buildMonthGridDates(anchorObj.getUTCFullYear(), anchorObj.getUTCMonth()),
    [anchorObj]
  );
  const weekDates = useMemo(() => buildWeekDates(anchorDate), [anchorDate]);

  const eventsByDate = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    for (const ev of events) {
      const list = map.get(ev.event_date) || [];
      list.push(ev);
      map.set(ev.event_date, list);
    }
    return map;
  }, [events]);

  const stepAnchor = (delta: -1 | 1) => {
    const d = new Date(`${anchorDate}T00:00:00Z`);
    if (viewMode === 'month') {
      d.setUTCMonth(d.getUTCMonth() + delta);
    } else if (viewMode === 'week') {
      d.setUTCDate(d.getUTCDate() + delta * 7);
    } else {
      d.setUTCDate(d.getUTCDate() + delta);
    }
    setAnchorDate(d.toISOString().slice(0, 10));
  };

  const openNewModal = (date = anchorDate) => {
    setEditing({
      title: '',
      event_date: date,
      start_time: '18:00',
      end_time: '20:00',
      location: isAr ? 'القاعة الرئيسية' : 'Main Sanctuary',
      description: '',
      category: 'service',
      service_plan_id: null,
    });
  };

  const handleSaveEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing || !editing.title?.trim() || !editing.event_date) return;

    const payload = {
      title: editing.title.trim(),
      event_date: editing.event_date,
      start_time: editing.start_time || '18:00',
      end_time: editing.end_time || '20:00',
      location: editing.location || '',
      description: editing.description || '',
      category: editing.category || 'service',
      service_plan_id: editing.service_plan_id || null,
    };

    const res = editing.id
      ? await fetch(`/api/calendar/events/${editing.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        })
      : await fetch('/api/calendar/events', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });

    if (res.ok) {
      setEditing(null);
      const msg = isAr ? 'تم حفظ المناسبة في التقويم' : 'Calendar event saved';
      setStatusMsg({ ok: true, text: msg });
      pushToast(msg, 'success');
      loadData();
    } else {
      const msg = isAr ? 'تعذر حفظ المناسبة' : 'Failed to save event';
      setStatusMsg({ ok: false, text: msg });
      pushToast(msg, 'error');
    }
  };

  const handleDeleteEvent = async (id: number) => {
    await fetch(`/api/calendar/events/${id}`, { method: 'DELETE' });
    const msg = isAr ? 'تم حذف المناسبة' : 'Event removed';
    setStatusMsg({ ok: true, text: msg });
    pushToast(msg, 'info');
    loadData();
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const content = await file.text();
    const format = file.name.toLowerCase().endsWith('.json') ? 'json' : 'ics';
    const res = await fetch('/api/calendar/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content, format }),
    });
    const data = await res.json();
    if (res.ok) {
      const msg = isAr
        ? `تم استيراد ${data.importedCount || 0} مناسبة بنجاح`
        : `Imported ${data.importedCount || 0} calendar events`;
      setStatusMsg({ ok: true, text: msg });
      pushToast(msg, 'success');
      loadData();
    } else {
      const msg = data.error || 'Import failed';
      setStatusMsg({ ok: false, text: msg });
      pushToast(msg, 'error');
    }
  };

  const getCategoryLabel = (cat: CalendarEventCategory) => {
    const f = CATEGORIES.find((c) => c.id === cat);
    return f ? (isAr ? f.labelAr : f.labelEn) : cat;
  };

  const currentMonthStr = anchorObj.toLocaleDateString(isAr ? 'ar-EG' : 'en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });

  const dayNames = isAr
    ? ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت']
    : ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  return (
    <div className="space-y-5">
      {/* Header & Controls */}
      <div className="studio-surface rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-bold text-[var(--text-primary)] flex items-center gap-2">
            <CalendarIcon className="w-5 h-5 text-[var(--accent-ink)]" />
            <span>{isAr ? 'التقويم الكنسي والمناسبات' : 'Church Calendar & Events'}</span>
          </h2>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            {isAr
              ? 'جدولة الاجتماعات والمناسبات وربطها بخطط الخدمة مع تصدير واستيراد ICS و JSON'
              : 'Schedule worship services & special events, link Service Plans, and export/import .ics & JSON.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href="/api/calendar/export/ics"
            className="studio-btn-secondary inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>ICS</span>
          </a>
          <a
            href="/api/calendar/export/json"
            className="studio-btn-secondary inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>JSON</span>
          </a>
          <label className="studio-btn-secondary cursor-pointer inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium whitespace-nowrap shrink-0">
            <Upload className="w-3.5 h-3.5 text-[var(--accent-ink)]" />
            <span>{isAr ? 'استيراد' : 'Import'}</span>
            <input type="file" accept=".ics,.json" onChange={handleImportFile} className="hidden" />
          </label>
          <button
            type="button"
            data-testid="calendar-new-event-btn"
            onClick={() => openNewModal()}
            className="studio-btn-primary inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg font-semibold text-xs whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{isAr ? 'إضافة مناسبة' : 'New Event'}</span>
          </button>
        </div>
      </div>

      {statusMsg && (
        <div
          className={`px-4 py-2.5 rounded-xl border text-xs font-medium ${
            statusMsg.ok
              ? 'bg-[var(--semantic-success)]/12 border-[var(--semantic-success)]/35 text-[var(--semantic-success)]'
              : 'bg-[var(--semantic-danger)]/12 border-[var(--semantic-danger)]/35 text-[var(--semantic-danger)]'
          }`}
        >
          {statusMsg.text}
        </div>
      )}

      {/* Upcoming Events Strip (consolidated from Direct Control) */}
      <CollapsiblePanel
        title={isAr ? 'الاجتماعات والمناسبات القادمة' : 'Upcoming Events'}
        subtitle={
          upcomingEvents.length > 0
            ? isAr
              ? `${upcomingEvents.length} مناسبات مجدولة قريباً`
              : `${upcomingEvents.length} upcoming scheduled services`
            : isAr
            ? 'لا توجد مناسبات قادمة بعد'
            : 'No upcoming events scheduled'
        }
        icon={Clock}
        defaultOpen={upcomingEvents.length > 0}
        trailing={
          <span className="font-mono-tabular text-[11px] px-2 py-0.5 rounded bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] text-[var(--text-secondary)]">
            {upcomingEvents.length}
          </span>
        }
        testId="calendar-upcoming-events-panel"
      >
        {upcomingEvents.length === 0 ? (
          <div className="py-3 text-xs text-[var(--text-muted)]">
            {isAr ? 'اضغط "إضافة مناسبة" لجدولة الاجتماع القادم.' : 'Click "New Event" above to schedule your next service.'}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {upcomingEvents.map((ev) => (
              <button
                key={ev.id}
                type="button"
                onClick={() => {
                  setAnchorDate(ev.event_date);
                  setEditing(ev);
                }}
                className="text-start p-3 rounded-xl studio-well border border-[var(--border-hairline)] hover:border-[var(--accent-primary)] transition-colors cursor-pointer space-y-1"
              >
                <div className="flex items-center justify-between gap-2 text-[11px] font-mono-tabular text-[var(--accent-ink)]">
                  <span>{ev.event_date} · {ev.start_time}</span>
                  <span className="text-[var(--text-muted)]">{getCategoryLabel(ev.category)}</span>
                </div>
                <div className="text-xs font-bold text-[var(--text-primary)] truncate">{ev.title}</div>
                {ev.location && (
                  <div className="text-[11px] text-[var(--text-muted)] truncate">{ev.location}</div>
                )}
              </button>
            ))}
          </div>
        )}
      </CollapsiblePanel>

      {/* Filter & View Toolbar */}
      <div className="studio-surface rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
            <input
              type="text"
              value={searchQ}
              onChange={(e) => setSearchQ(e.target.value)}
              placeholder={isAr ? 'بحث في المناسبات...' : 'Search events...'}
              aria-label={isAr ? 'بحث في المناسبات' : 'Search events'}
              className="ps-9 pe-3 py-1.5 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)]"
            />
          </div>
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            aria-label={isAr ? 'تصفية حسب التصنيف' : 'Filter by category'}
            className="px-3 py-1.5 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
          >
            <option value="all">{isAr ? 'كل التصنيفات' : 'All Categories'}</option>
            {CATEGORIES.map((c) => (
              <option key={c.id} value={c.id}>
                {isAr ? c.labelAr : c.labelEn}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => stepAnchor(-1)}
            aria-label="Previous period"
            className="studio-btn-secondary p-1.5 rounded-lg cursor-pointer"
          >
            {isAr ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
          </button>
          <span className="text-xs font-bold text-[var(--text-primary)] min-w-[140px] text-center tabular-nums">
            {viewMode === 'day' ? anchorDate : currentMonthStr}
          </span>
          <button
            type="button"
            onClick={() => stepAnchor(1)}
            aria-label="Next period"
            className="studio-btn-secondary p-1.5 rounded-lg cursor-pointer"
          >
            {isAr ? <ChevronLeft className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={() => setAnchorDate(todayStr)}
            className="studio-btn-secondary px-2.5 py-1.5 rounded-lg text-[11px] font-semibold text-[var(--accent-ink)] whitespace-nowrap cursor-pointer"
          >
            {isAr ? 'اليوم' : 'Today'}
          </button>

          <AnimatedTabBar
            layoutId="churchly-calendar-view-tabs"
            activeId={viewMode}
            onChange={setViewMode}
            className="ms-1"
            tabs={[
              { id: 'month', label: isAr ? 'شهري' : 'Month' },
              { id: 'week', label: isAr ? 'أسبوعي' : 'Week' },
              { id: 'day', label: isAr ? 'يومي' : 'Day' },
            ]}
          />
        </div>
      </div>

      {/* Calendar Views */}
      <SectionTransition transitionKey={viewMode}>
        {viewMode === 'month' ? (
          <div className="studio-surface rounded-2xl p-4">
            <div className="grid grid-cols-7 gap-2 mb-2 text-center text-[11px] font-bold text-[var(--accent-ink)]">
              {dayNames.map((d) => (
                <div key={d} className="py-1">
                  {d}
                </div>
              ))}
            </div>
            <div className="grid grid-cols-7 gap-2">
              {monthGrid.map((dateStr) => {
                const dayEvents = eventsByDate.get(dateStr) || [];
                const inMonth = dateStr.slice(0, 7) === anchorDate.slice(0, 7);
                const isToday = dateStr === todayStr;
                return (
                  <div
                    key={dateStr}
                    onClick={() => {
                      setAnchorDate(dateStr);
                      if (dayEvents.length === 0) openNewModal(dateStr);
                    }}
                    className={`min-h-[96px] p-2 rounded-xl border cursor-pointer transition-colors flex flex-col gap-1 ${
                      isToday
                        ? 'bg-[var(--accent-tint)] border-[var(--accent-primary)]'
                        : inMonth
                        ? 'bg-[var(--bg-surface-subtle)] border-[var(--border-hairline)] hover:border-[var(--border-strong)]'
                        : 'bg-[var(--bg-surface-subtle)]/45 border-[var(--border-hairline)] opacity-55'
                    }`}
                  >
                    <div className="flex items-center justify-between text-[11px] font-mono-tabular">
                      <span
                        className={
                          isToday
                            ? 'text-[var(--accent-ink)] font-bold'
                            : 'text-[var(--text-secondary)] font-medium'
                        }
                      >
                        {Number(dateStr.slice(8, 10))}
                      </span>
                      {dayEvents.length > 0 && (
                        <span className="text-[10px] font-bold text-[var(--accent-ink)] tabular-nums">
                          {dayEvents.length}
                        </span>
                      )}
                    </div>
                    <div className="space-y-1 overflow-hidden">
                      {dayEvents.slice(0, 2).map((ev) => (
                        <button
                          key={ev.id}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setEditing(ev);
                          }}
                          className="w-full text-start px-1.5 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[10px] text-[var(--text-primary)] truncate hover:bg-[var(--accent-primary)] hover:text-[var(--accent-primary-fg)] hover:border-[var(--accent-primary)] transition-colors cursor-pointer"
                        >
                          {ev.start_time} {ev.title}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : viewMode === 'week' ? (
          <div className="grid grid-cols-1 md:grid-cols-7 gap-3">
            {weekDates.map((dateStr) => {
              const dayEvents = eventsByDate.get(dateStr) || [];
              return (
                <div
                  key={dateStr}
                  className={`studio-surface p-3 rounded-xl space-y-2 ${
                    dateStr === todayStr ? '!border-[var(--accent-primary)]' : ''
                  }`}
                >
                  <div className="flex items-center justify-between pb-2 border-b border-[var(--border-hairline)]">
                    <span className="text-xs font-mono-tabular font-bold text-[var(--accent-ink)]">
                      {dateStr}
                    </span>
                    <button
                      type="button"
                      onClick={() => openNewModal(dateStr)}
                      aria-label={isAr ? `إضافة مناسبة في ${dateStr}` : `Add event on ${dateStr}`}
                      className="studio-btn-secondary p-1 rounded text-[var(--accent-ink)] cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                  </div>
                  {dayEvents.length === 0 ? (
                    <p className="text-[11px] text-[var(--text-muted)]">{isAr ? 'لا مناسبات' : 'No events'}</p>
                  ) : (
                    dayEvents.map((ev) => (
                      <div key={ev.id} className="studio-well p-2 rounded-lg space-y-1">
                        <div className="text-xs font-semibold text-[var(--text-primary)]">{ev.title}</div>
                        <div className="text-[11px] font-mono-tabular text-[var(--accent-ink)]">
                          {ev.start_time} - {ev.end_time}
                        </div>
                        <div className="flex gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => setEditing(ev)}
                            className="text-[10px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                          >
                            {isAr ? 'تعديل' : 'Edit'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteEvent(ev.id)}
                            className="text-[10px] font-medium text-[var(--semantic-danger)] hover:opacity-80 cursor-pointer"
                          >
                            {isAr ? 'حذف' : 'Delete'}
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="studio-surface rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[var(--text-primary)] font-mono-tabular">{anchorDate}</h3>
              <button
                type="button"
                onClick={() => openNewModal(anchorDate)}
                className="studio-btn-primary px-3 py-1.5 rounded-lg font-semibold text-xs whitespace-nowrap cursor-pointer"
              >
                {isAr ? '+ إضافة لهذا اليوم' : '+ Add for Day'}
              </button>
            </div>
            {(eventsByDate.get(anchorDate) || []).length === 0 ? (
              <p className="text-xs text-[var(--text-muted)] py-6 text-center">
                {isAr ? 'لا توجد مناسبات مجدولة في هذا اليوم' : 'No events scheduled for this day'}
              </p>
            ) : (
              (eventsByDate.get(anchorDate) || []).map((ev) => (
                <div
                  key={ev.id}
                  className="studio-well p-4 rounded-xl flex flex-wrap items-center justify-between gap-3"
                >
                  <div>
                    <div className="flex items-center gap-2 text-xs">
                      <span className="font-semibold text-[var(--accent-ink)]">
                        {getCategoryLabel(ev.category)}
                      </span>
                      <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
                      <span className="font-mono-tabular text-[var(--text-secondary)]">
                        {ev.start_time} - {ev.end_time}
                      </span>
                    </div>
                    <div className="text-sm font-bold text-[var(--text-primary)] mt-1">{ev.title}</div>
                    <div className="text-xs text-[var(--text-secondary)] mt-0.5">
                      {ev.location}
                      {ev.service_plan_name ? ` · ${ev.service_plan_name}` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setEditing(ev)}
                      aria-label={isAr ? `تعديل ${ev.title}` : `Edit ${ev.title}`}
                      className="studio-btn-secondary p-2 rounded-lg cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteEvent(ev.id)}
                      aria-label={isAr ? `حذف ${ev.title}` : `Delete ${ev.title}`}
                      className="studio-btn-secondary p-2 rounded-lg text-[var(--semantic-danger)] hover:border-[var(--semantic-danger)] cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </SectionTransition>

      {/* Create / Edit Event Modal */}
      <AnimatedModal
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        maxWidthClass="max-w-lg"
        ariaLabel={
          editing?.id
            ? isAr
              ? 'تعديل مناسبة'
              : 'Edit Calendar Event'
            : isAr
            ? 'مناسبة كنسية جديدة'
            : 'New Calendar Event'
        }
      >
        {editing && (
          <form onSubmit={handleSaveEvent} className="p-5 space-y-4">
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              {editing.id
                ? isAr
                  ? 'تعديل مناسبة'
                  : 'Edit Calendar Event'
                : isAr
                ? 'مناسبة كنسية جديدة'
                : 'New Calendar Event'}
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                  {isAr ? 'العنوان' : 'Event Title'}
                </label>
                <input
                  required
                  data-testid="calendar-event-title"
                  type="text"
                  value={editing.title || ''}
                  onChange={(e) => setEditing((p) => ({ ...p, title: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                  {isAr ? 'التاريخ' : 'Date'}
                </label>
                <input
                  required
                  type="date"
                  value={editing.event_date || todayStr}
                  onChange={(e) => setEditing((p) => ({ ...p, event_date: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)] font-mono-tabular focus:outline-none focus:border-[var(--accent-primary)]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                  {isAr ? 'التصنيف' : 'Category'}
                </label>
                <select
                  value={editing.category || 'service'}
                  onChange={(e) =>
                    setEditing((p) => ({ ...p, category: e.target.value as CalendarEventCategory }))
                  }
                  className="w-full px-3 py-2 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
                >
                  {CATEGORIES.map((c) => (
                    <option key={c.id} value={c.id}>
                      {isAr ? c.labelAr : c.labelEn}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                  {isAr ? 'يبدأ الساعة' : 'Start Time'}
                </label>
                <input
                  type="time"
                  value={editing.start_time || '18:00'}
                  onChange={(e) => setEditing((p) => ({ ...p, start_time: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)] font-mono-tabular focus:outline-none focus:border-[var(--accent-primary)]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                  {isAr ? 'ينتهي الساعة' : 'End Time'}
                </label>
                <input
                  type="time"
                  value={editing.end_time || '20:00'}
                  onChange={(e) => setEditing((p) => ({ ...p, end_time: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)] font-mono-tabular focus:outline-none focus:border-[var(--accent-primary)]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                  {isAr ? 'المكان' : 'Location'}
                </label>
                <input
                  type="text"
                  value={editing.location || ''}
                  onChange={(e) => setEditing((p) => ({ ...p, location: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                  {isAr ? 'ربط بخطة خدمة' : 'Link Service Plan'}
                </label>
                <select
                  value={editing.service_plan_id || ''}
                  onChange={(e) =>
                    setEditing((p) => ({
                      ...p,
                      service_plan_id: e.target.value ? Number(e.target.value) : null,
                    }))
                  }
                  className="w-full px-3 py-2 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
                >
                  <option value="">{isAr ? '— بدون ربط —' : '— None —'}</option>
                  {plans.map((pl) => (
                    <option key={pl.id} value={pl.id}>
                      {pl.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-2">
                <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                  {isAr ? 'الوصف / التفاصيل' : 'Description'}
                </label>
                <textarea
                  rows={2}
                  value={editing.description || ''}
                  onChange={(e) => setEditing((p) => ({ ...p, description: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border-hairline)]">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="studio-btn-secondary px-3 py-2 rounded-lg text-xs font-medium cursor-pointer"
              >
                {isAr ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="submit"
                data-testid="calendar-save-event"
                className="studio-btn-primary px-4 py-2 rounded-lg font-semibold text-xs cursor-pointer"
              >
                {isAr ? 'حفظ' : 'Save'}
              </button>
            </div>
          </form>
        )}
      </AnimatedModal>
    </div>
  );
};
