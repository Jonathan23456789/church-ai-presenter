import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Download,
  Edit3,
  Plus,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { buildMonthGridDates, buildWeekDates } from '../shared/calendarUtils';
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
  const todayStr = new Date().toISOString().slice(0, 10);

  const [viewMode, setViewMode] = useState<'month' | 'week' | 'day'>('month');
  const [anchorDate, setAnchorDate] = useState<string>(todayStr);
  const [events, setEvents] = useState<CalendarEvent[]>([]);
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
      const [evRes, plRes] = await Promise.all([
        fetch(`/api/calendar/events?${params.toString()}`),
        fetch('/api/service-plans'),
      ]);
      if (evRes.ok) setEvents(await evRes.json());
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
      setStatusMsg({ ok: true, text: isAr ? 'تم حفظ المناسبة في التقويم' : 'Calendar event saved' });
      loadData();
    } else {
      setStatusMsg({ ok: false, text: isAr ? 'تعذر حفظ المناسبة' : 'Failed to save event' });
    }
  };

  const handleDeleteEvent = async (id: number) => {
    await fetch(`/api/calendar/events/${id}`, { method: 'DELETE' });
    setStatusMsg({ ok: true, text: isAr ? 'تم حذف المناسبة' : 'Event removed' });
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
      setStatusMsg({
        ok: true,
        text: isAr
          ? `تم استيراد ${data.importedCount || 0} مناسبة بنجاح`
          : `Imported ${data.importedCount || 0} calendar events`,
      });
      loadData();
    } else {
      setStatusMsg({ ok: false, text: data.error || 'Import failed' });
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
      <div className="bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-bold text-[#F8F7F2] flex items-center gap-2">
            <CalendarIcon className="w-5 h-5 text-[#D6B56D]" />
            <span>{isAr ? 'التقويم الكنسي والمناسبات' : 'Church Calendar & Events'}</span>
          </h2>
          <p className="text-xs text-[#AAB4C9] mt-0.5">
            {isAr
              ? 'جدولة الاجتماعات والمناسبات وربطها بخطط الخدمة مع تصدير واستيراد ICS و JSON'
              : 'Schedule worship services & special events, link Service Plans, and export/import .ics & JSON.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href="/api/calendar/export/ics"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#101A38] border border-[rgba(214,181,109,0.18)] text-xs text-[#AAB4C9] hover:text-[#F8F7F2]"
          >
            <Download className="w-3.5 h-3.5" />
            <span>ICS</span>
          </a>
          <a
            href="/api/calendar/export/json"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#101A38] border border-[rgba(214,181,109,0.18)] text-xs text-[#AAB4C9] hover:text-[#F8F7F2]"
          >
            <Download className="w-3.5 h-3.5" />
            <span>JSON</span>
          </a>
          <label className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#1C2B50] border border-[rgba(214,181,109,0.18)] text-xs text-[#F8F7F2] hover:border-[#D6B56D]">
            <Upload className="w-3.5 h-3.5 text-[#D6B56D]" />
            <span>{isAr ? 'استيراد' : 'Import'}</span>
            <input type="file" accept=".ics,.json" onChange={handleImportFile} className="hidden" />
          </label>
          <button
            type="button"
            data-testid="calendar-new-event-btn"
            onClick={() => openNewModal()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#D6B56D] text-slate-950 font-semibold text-xs hover:bg-[#B8954E]"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{isAr ? 'إضافة مناسبة' : 'New Event'}</span>
          </button>
        </div>
      </div>

      {statusMsg && (
        <div
          className={`px-4 py-2.5 rounded-xl border text-xs ${
            statusMsg.ok
              ? 'bg-[#38B982]/15 border-[#38B982]/40 text-[#38B982]'
              : 'bg-[#E36B70]/15 border-[#E36B70]/40 text-[#E36B70]'
          }`}
        >
          {statusMsg.text}
        </div>
      )}

      {/* Filter & View Toolbar */}
      <div className="bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#8994AA] absolute top-2.5 start-3" />
            <input
              type="text"
              value={searchQ}
              onChange={(e) => setSearchQ(e.target.value)}
              placeholder={isAr ? 'بحث في المناسبات...' : 'Search events...'}
              className="ps-9 pe-3 py-1.5 rounded-lg bg-[#101A38] border border-[rgba(214,181,109,0.18)] text-xs text-[#F8F7F2]"
            />
          </div>
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="px-3 py-1.5 rounded-lg bg-[#101A38] border border-[rgba(214,181,109,0.18)] text-xs text-[#F8F7F2]"
          >
            <option value="all">{isAr ? 'كل التصنيفات' : 'All Categories'}</option>
            {CATEGORIES.map((c) => (
              <option key={c.id} value={c.id}>
                {isAr ? c.labelAr : c.labelEn}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => stepAnchor(-1)}
            aria-label="Previous period"
            className="p-1.5 rounded-lg bg-[#101A38] border border-[rgba(214,181,109,0.18)] text-[#F8F7F2]"
          >
            {isAr ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
          </button>
          <span className="text-xs font-bold text-[#F8F7F2] min-w-[140px] text-center">
            {viewMode === 'day' ? anchorDate : currentMonthStr}
          </span>
          <button
            type="button"
            onClick={() => stepAnchor(1)}
            aria-label="Next period"
            className="p-1.5 rounded-lg bg-[#101A38] border border-[rgba(214,181,109,0.18)] text-[#F8F7F2]"
          >
            {isAr ? <ChevronLeft className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={() => setAnchorDate(todayStr)}
            className="px-2.5 py-1 rounded-lg bg-[#1C2B50] text-[11px] text-[#D6B56D]"
          >
            {isAr ? 'اليوم' : 'Today'}
          </button>

          <div className="flex items-center gap-1 p-1 rounded-lg bg-[#101A38] border border-[rgba(214,181,109,0.18)] ms-2">
            {(['month', 'week', 'day'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setViewMode(m)}
                className={`px-2.5 py-1 rounded text-[11px] font-medium ${
                  viewMode === m ? 'bg-[#D6B56D] text-slate-950 font-semibold' : 'text-[#AAB4C9]'
                }`}
              >
                {m === 'month' ? (isAr ? 'شهري' : 'Month') : m === 'week' ? (isAr ? 'أسبوعي' : 'Week') : isAr ? 'يومي' : 'Day'}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Calendar Views */}
      {viewMode === 'month' ? (
        <div className="bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-2xl p-4">
          <div className="grid grid-cols-7 gap-2 mb-2 text-center text-[11px] font-bold text-[#D6B56D]">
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
                      ? 'bg-[#D6B56D]/10 border-[#D6B56D]'
                      : inMonth
                      ? 'bg-[#101A38] border-[rgba(214,181,109,0.18)] hover:border-[#D6B56D]/50'
                      : 'bg-[#101A38]/40 border-white/5 opacity-60'
                  }`}
                >
                  <div className="flex items-center justify-between text-[11px] font-mono-tabular">
                    <span className={isToday ? 'text-[#D6B56D] font-bold' : 'text-[#AAB4C9]'}>
                      {Number(dateStr.slice(8, 10))}
                    </span>
                    {dayEvents.length > 0 && (
                      <span className="text-[10px] px-1.5 rounded bg-[#D6B56D]/20 text-[#D6B56D]">
                        {dayEvents.length}
                      </span>
                    )}
                  </div>
                  <div className="space-y-1 overflow-hidden">
                    {dayEvents.slice(0, 2).map((ev) => (
                      <div
                        key={ev.id}
                        onClick={(e) => {
                          e.stopPropagation();
                          setEditing(ev);
                        }}
                        className="px-1.5 py-0.5 rounded bg-[#1C2B50] text-[10px] text-[#F8F7F2] truncate hover:bg-[#D6B56D] hover:text-slate-950"
                      >
                        {ev.start_time} {ev.title}
                      </div>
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
                className={`p-3 rounded-xl border bg-[#141F3D] space-y-2 ${
                  dateStr === todayStr ? 'border-[#D6B56D]' : 'border-[rgba(214,181,109,0.18)]'
                }`}
              >
                <div className="flex items-center justify-between pb-2 border-b border-[rgba(214,181,109,0.18)]">
                  <span className="text-xs font-mono-tabular font-bold text-[#D6B56D]">{dateStr}</span>
                  <button
                    type="button"
                    onClick={() => openNewModal(dateStr)}
                    className="p-1 rounded bg-[#1C2B50] text-[#D6B56D]"
                  >
                    <Plus className="w-3 h-3" />
                  </button>
                </div>
                {dayEvents.length === 0 ? (
                  <p className="text-[11px] text-[#8994AA]">{isAr ? 'لا مناسبات' : 'No events'}</p>
                ) : (
                  dayEvents.map((ev) => (
                    <div key={ev.id} className="p-2 rounded-lg bg-[#101A38] border border-[rgba(214,181,109,0.18)] space-y-1">
                      <div className="text-xs font-semibold text-[#F8F7F2]">{ev.title}</div>
                      <div className="text-[11px] font-mono-tabular text-[#D6B56D]">
                        {ev.start_time} - {ev.end_time}
                      </div>
                      <div className="flex gap-1 pt-1">
                        <button type="button" onClick={() => setEditing(ev)} className="text-[10px] text-[#AAB4C9] hover:text-white">
                          {isAr ? 'تعديل' : 'Edit'}
                        </button>
                        <button type="button" onClick={() => handleDeleteEvent(ev.id)} className="text-[10px] text-[#E36B70]">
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
        <div className="bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-[#F8F7F2] font-mono-tabular">{anchorDate}</h3>
            <button
              type="button"
              onClick={() => openNewModal(anchorDate)}
              className="px-3 py-1.5 rounded-lg bg-[#D6B56D] text-slate-950 font-semibold text-xs"
            >
              {isAr ? '+ إضافة لهذا اليوم' : '+ Add for Day'}
            </button>
          </div>
          {(eventsByDate.get(anchorDate) || []).length === 0 ? (
            <p className="text-xs text-[#8994AA] py-6 text-center">
              {isAr ? 'لا توجد مناسبات مجدولة في هذا اليوم' : 'No events scheduled for this day'}
            </p>
          ) : (
            (eventsByDate.get(anchorDate) || []).map((ev) => (
              <div
                key={ev.id}
                className="p-4 rounded-xl bg-[#101A38] border border-[rgba(214,181,109,0.18)] flex flex-wrap items-center justify-between gap-3"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded bg-[#D6B56D]/20 text-[#D6B56D] text-[11px]">
                      {getCategoryLabel(ev.category)}
                    </span>
                    <span className="text-xs font-mono-tabular text-[#AAB4C9]">
                      {ev.start_time} - {ev.end_time}
                    </span>
                  </div>
                  <div className="text-sm font-bold text-[#F8F7F2] mt-1">{ev.title}</div>
                  <div className="text-xs text-[#8994AA] mt-0.5">
                    {ev.location} {ev.service_plan_name ? `· 📋 ${ev.service_plan_name}` : ''}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setEditing(ev)}
                    className="p-2 rounded-lg bg-[#1C2B50] text-[#F8F7F2]"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteEvent(ev.id)}
                    className="p-2 rounded-lg bg-[#1C2B50] text-[#E36B70]"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* Create / Edit Event Modal */}
      {editing && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveEvent}
            className="w-full max-w-lg bg-[#141F3D] border border-[#D6B56D]/40 rounded-2xl p-5 space-y-4"
          >
            <h3 className="text-sm font-bold text-[#F8F7F2]">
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
                <label className="block text-[11px] text-[#AAB4C9] mb-1">
                  {isAr ? 'العنوان' : 'Event Title'}
                </label>
                <input
                  required
                  data-testid="calendar-event-title"
                  type="text"
                  value={editing.title || ''}
                  onChange={(e) => setEditing((p) => ({ ...p, title: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg bg-[#101A38] border border-[rgba(214,181,109,0.18)] text-xs text-[#F8F7F2]"
                />
              </div>

              <div>
                <label className="block text-[11px] text-[#AAB4C9] mb-1">
                  {isAr ? 'التاريخ' : 'Date'}
                </label>
                <input
                  required
                  type="date"
                  value={editing.event_date || todayStr}
                  onChange={(e) => setEditing((p) => ({ ...p, event_date: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg bg-[#101A38] border border-[rgba(214,181,109,0.18)] text-xs text-[#F8F7F2] font-mono-tabular"
                />
              </div>

              <div>
                <label className="block text-[11px] text-[#AAB4C9] mb-1">
                  {isAr ? 'التصنيف' : 'Category'}
                </label>
                <select
                  value={editing.category || 'service'}
                  onChange={(e) =>
                    setEditing((p) => ({ ...p, category: e.target.value as CalendarEventCategory }))
                  }
                  className="w-full px-3 py-2 rounded-lg bg-[#101A38] border border-[rgba(214,181,109,0.18)] text-xs text-[#F8F7F2]"
                >
                  {CATEGORIES.map((c) => (
                    <option key={c.id} value={c.id}>
                      {isAr ? c.labelAr : c.labelEn}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] text-[#AAB4C9] mb-1">
                  {isAr ? 'يبدأ الساعة' : 'Start Time'}
                </label>
                <input
                  type="time"
                  value={editing.start_time || '18:00'}
                  onChange={(e) => setEditing((p) => ({ ...p, start_time: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg bg-[#101A38] border border-[rgba(214,181,109,0.18)] text-xs text-[#F8F7F2] font-mono-tabular"
                />
              </div>

              <div>
                <label className="block text-[11px] text-[#AAB4C9] mb-1">
                  {isAr ? 'ينتهي الساعة' : 'End Time'}
                </label>
                <input
                  type="time"
                  value={editing.end_time || '20:00'}
                  onChange={(e) => setEditing((p) => ({ ...p, end_time: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg bg-[#101A38] border border-[rgba(214,181,109,0.18)] text-xs text-[#F8F7F2] font-mono-tabular"
                />
              </div>

              <div>
                <label className="block text-[11px] text-[#AAB4C9] mb-1">
                  {isAr ? 'المكان' : 'Location'}
                </label>
                <input
                  type="text"
                  value={editing.location || ''}
                  onChange={(e) => setEditing((p) => ({ ...p, location: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg bg-[#101A38] border border-[rgba(214,181,109,0.18)] text-xs text-[#F8F7F2]"
                />
              </div>

              <div>
                <label className="block text-[11px] text-[#AAB4C9] mb-1">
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
                  className="w-full px-3 py-2 rounded-lg bg-[#101A38] border border-[rgba(214,181,109,0.18)] text-xs text-[#F8F7F2]"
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
                <label className="block text-[11px] text-[#AAB4C9] mb-1">
                  {isAr ? 'الوصف / التفاصيل' : 'Description'}
                </label>
                <textarea
                  rows={2}
                  value={editing.description || ''}
                  onChange={(e) => setEditing((p) => ({ ...p, description: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg bg-[#101A38] border border-[rgba(214,181,109,0.18)] text-xs text-[#F8F7F2]"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[rgba(214,181,109,0.18)]">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="px-3 py-2 rounded-lg bg-[#101A38] border border-[rgba(214,181,109,0.18)] text-xs text-[#AAB4C9]"
              >
                {isAr ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="submit"
                data-testid="calendar-save-event"
                className="px-4 py-2 rounded-lg bg-[#D6B56D] text-slate-950 font-semibold text-xs"
              >
                {isAr ? 'حفظ' : 'Save'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
