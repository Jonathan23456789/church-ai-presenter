import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Copy,
  Eye,
  ListPlus,
  Megaphone,
  MonitorPlay,
  Plus,
  Save,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import { SlideCanvas } from './SlideCanvas';
import { useToast } from './ui/ToastProvider';
import { CollapsiblePanel } from './ui/MotionPrimitives';
import { DEFAULT_PRESENTATION_THEME } from '../shared/presentationThemes';
import type {
  AnnouncementItem,
  AnnouncementLayoutPreset,
  MediaItem,
  PresentationSlide,
  PresentationTheme,
  ServicePlanV2,
  ServicePlaylistItem,
  UILanguage,
} from '../shared/types';

interface AnnouncementsViewProps {
  lang: UILanguage;
  theme?: PresentationTheme;
  onRefreshPresentation: () => void;
  onAddPlaylistCue?: (cue: Omit<ServicePlaylistItem, 'id' | 'addedAt'>) => void;
}

const PRESETS: Array<{ id: AnnouncementLayoutPreset; labelAr: string; labelEn: string }> = [
  { id: 'classic_card', labelAr: 'بطاقة كلاسيكية', labelEn: 'Classic Card' },
  { id: 'split_image', labelAr: 'صورة ونص مقسم', labelEn: 'Split Image' },
  { id: 'banner_gold', labelAr: 'شريط ذهبي بارز', labelEn: 'Gold Banner' },
  { id: 'minimal_center', labelAr: 'وسطي بسيط', labelEn: 'Minimal Center' },
];

export const AnnouncementsView: React.FC<AnnouncementsViewProps> = ({
  lang,
  theme = DEFAULT_PRESENTATION_THEME,
  onRefreshPresentation,
  onAddPlaylistCue,
}) => {
  const isAr = lang === 'ar';
  const { pushToast } = useToast();
  const [items, setItems] = useState<AnnouncementItem[]>([]);
  const [images, setImages] = useState<MediaItem[]>([]);
  const [plans, setPlans] = useState<ServicePlanV2[]>([]);
  const [selectedId, setSelectedId] = useState<number>(0);

  const [draft, setDraft] = useState<{
    title: string;
    body: string;
    event_date: string;
    media_id: number | null;
    image_url: string;
    display_duration_sec: number;
    layout_preset: AnnouncementLayoutPreset;
    target_service_plan_id: number | null;
  }>({
    title: isAr ? 'إعلان اجتماع الأسبوع' : 'Weekly Church Announcement',
    body: isAr ? 'ندعوكم لحضور الاجتماع الأسبوعي يوم الجمعة الساعة ٦ مساءً في القاعة الرئيسية.' : 'Join us this Friday at 6:00 PM in the Main Sanctuary.',
    event_date: new Date().toISOString().slice(0, 10),
    media_id: null,
    image_url: '',
    display_duration_sec: 15,
    layout_preset: 'classic_card',
    target_service_plan_id: null,
  });

  const [statusText, setStatusText] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const [aRes, mRes, pRes] = await Promise.all([
        fetch('/api/announcements'),
        fetch('/api/media?mediaType=image'),
        fetch('/api/service-plans'),
      ]);
      if (aRes.ok) setItems(await aRes.json());
      if (mRes.ok) setImages(await mRes.json());
      if (pRes.ok) setPlans(await pRes.json());
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const previewSlide: PresentationSlide = useMemo(
    () => ({
      id: `ann-preview-${selectedId}`,
      itemType: 'announcement',
      title: draft.title || (isAr ? 'إعلان' : 'Announcement'),
      body: draft.body || '',
      direction: /[\u0600-\u06FF]/.test(`${draft.title} ${draft.body}`) ? 'rtl' : 'ltr',
      imageUrl: draft.image_url || undefined,
      announcementLayout: draft.layout_preset,
      announcementDate: draft.event_date || undefined,
      label: isAr ? 'إعلان كنسي' : 'Announcement',
    }),
    [draft, selectedId, isAr]
  );

  const handleSelectItem = (item: AnnouncementItem) => {
    setSelectedId(item.id);
    setDraft({
      title: item.title,
      body: item.body,
      event_date: item.event_date,
      media_id: item.media_id,
      image_url: item.image_url,
      display_duration_sec: item.display_duration_sec,
      layout_preset: item.layout_preset,
      target_service_plan_id: item.target_service_plan_id,
    });
    setStatusText(null);
  };

  const handleNew = () => {
    setSelectedId(0);
    setDraft({
      title: '',
      body: '',
      event_date: new Date().toISOString().slice(0, 10),
      media_id: null,
      image_url: '',
      display_duration_sec: 15,
      layout_preset: 'classic_card',
      target_service_plan_id: null,
    });
    setStatusText(null);
  };

  const saveAnnouncement = async (): Promise<AnnouncementItem | null> => {
    if (!draft.title.trim()) return null;
    const res = selectedId
      ? await fetch(`/api/announcements/${selectedId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(draft),
        })
      : await fetch('/api/announcements', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(draft),
        });
    if (res.ok) {
      const saved = (await res.json()) as AnnouncementItem;
      setSelectedId(saved.id);
      const msg = isAr ? 'تم حفظ الإعلان' : 'Announcement saved';
      setStatusText(msg);
      pushToast(msg, 'success');
      await loadAll();
      return saved;
    }
    return null;
  };

  const handleDuplicate = async (id: number) => {
    const res = await fetch(`/api/announcements/${id}/duplicate`, { method: 'POST' });
    if (res.ok) {
      const copy = (await res.json()) as AnnouncementItem;
      handleSelectItem(copy);
      pushToast(isAr ? 'تم نسخ الإعلان' : 'Announcement duplicated', 'info');
      await loadAll();
    }
  };

  const handleDelete = async (id: number) => {
    await fetch(`/api/announcements/${id}`, { method: 'DELETE' });
    if (selectedId === id) handleNew();
    pushToast(isAr ? 'تم حذف الإعلان' : 'Announcement deleted', 'info');
    loadAll();
  };

  const handlePresent = async (target: 'live' | 'preview') => {
    const saved = await saveAnnouncement();
    const id = saved?.id || selectedId;
    if (!id) return;
    await fetch(`/api/announcements/${id}/present`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ target }),
    });
    onRefreshPresentation();
    const msg =
      target === 'live'
        ? isAr
          ? 'تم عرض الإعلان على الشاشة المباشرة'
          : 'Announcement is LIVE on Audience Display'
        : isAr
        ? 'تم إرسال الإعلان لشاشة المعاينة'
        : 'Announcement staged in Preview';
    setStatusText(msg);
    pushToast(msg, target === 'live' ? 'success' : 'info');
  };

  return (
    <div className="space-y-5">
      <div className="studio-surface rounded-2xl p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-[var(--text-primary)] flex items-center gap-2">
            <Megaphone className="w-5 h-5 text-[var(--accent-ink)]" />
            <span>{isAr ? 'نظام الإعلانات الكنسية' : 'Church Announcements Studio'}</span>
          </h2>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            {isAr
              ? 'صمّم شرائح الإعلانات بـ ٤ قوالب عرض احترافية مع صور من المكتبة ومعاينة مباشرة'
              : 'Create visual announcement slides with 4 layout presets, Media Library photos, and live preview.'}
          </p>
        </div>

        <button
          type="button"
          data-testid="announcement-new-btn"
          onClick={handleNew}
          className="studio-btn-primary inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>{isAr ? 'إعلان جديد' : 'New Announcement'}</span>
        </button>
      </div>

      {statusText && (
        <div className="px-4 py-2.5 rounded-xl bg-[var(--semantic-success)]/12 border border-[var(--semantic-success)]/35 text-xs font-medium text-[var(--semantic-success)]">
          {statusText}
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Saved Announcements List */}
        <aside className="xl:col-span-4 studio-surface rounded-2xl p-4 space-y-2 max-h-[600px] overflow-y-auto">
          {items.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)] py-8 text-center">
              {isAr ? 'لا توجد إعلانات محفوظة بعد' : 'No announcements yet'}
            </p>
          ) : (
            items.map((item) => (
              <div
                key={item.id}
                onClick={() => handleSelectItem(item)}
                className={`p-3 rounded-xl border cursor-pointer space-y-1.5 transition-colors ${
                  selectedId === item.id
                    ? 'bg-[var(--accent-tint)] border-[var(--accent-primary)]'
                    : 'bg-[var(--bg-surface-subtle)] border-[var(--border-hairline)] hover:border-[var(--border-strong)]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-[var(--text-primary)] truncate">{item.title}</div>
                    <div className="text-[11px] text-[var(--text-secondary)] line-clamp-1">{item.body}</div>
                  </div>
                  <span className="text-[10px] font-mono-tabular px-1.5 py-0.5 rounded bg-[var(--accent-tint)] text-[var(--accent-ink)] font-semibold shrink-0">
                    {item.display_duration_sec}s
                  </span>
                </div>
                <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)] pt-1">
                  <span className="font-mono-tabular">{item.event_date || item.layout_preset}</span>
                  <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      onClick={() => handleDuplicate(item.id)}
                      title={isAr ? 'نسخ' : 'Duplicate'}
                      className="p-1 rounded hover:bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    >
                      <Copy className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(item.id)}
                      title={isAr ? 'حذف' : 'Delete'}
                      className="p-1 rounded text-[var(--semantic-danger)] hover:bg-[var(--bg-surface)]"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              </div>
            ))
          )}
        </aside>

        {/* Editor & Live Slide Preview */}
        <section className="xl:col-span-8 studio-surface rounded-2xl p-5 space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-6 space-y-3">
              <div>
                <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                  {isAr ? 'عنوان الإعلان' : 'Announcement Title'}
                </label>
                <input
                  data-testid="announcement-title-input"
                  type="text"
                  value={draft.title}
                  onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                  {isAr ? 'نص الإعلان' : 'Message Body'}
                </label>
                <textarea
                  rows={3}
                  value={draft.body}
                  onChange={(e) => setDraft((d) => ({ ...d, body: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
                />
              </div>

              <CollapsiblePanel
                testId="announcement-advanced-panel"
                icon={SlidersHorizontal}
                title={isAr ? 'خيارات التصميم والصورة والجدولة' : 'Layout, Image & Schedule Settings'}
                subtitle={`${draft.layout_preset} · ${draft.display_duration_sec}s`}
              >
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                        {isAr ? 'تاريخ المناسبة' : 'Event Date'}
                      </label>
                      <input
                        type="date"
                        value={draft.event_date}
                        onChange={(e) => setDraft((d) => ({ ...d, event_date: e.target.value }))}
                        className="w-full px-3 py-2 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)] font-mono-tabular focus:outline-none focus:border-[var(--accent-primary)]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                        {isAr ? 'مدة العرض (ثانية)' : 'Duration (sec)'}
                      </label>
                      <input
                        type="number"
                        min={3}
                        max={300}
                        value={draft.display_duration_sec}
                        onChange={(e) =>
                          setDraft((d) => ({ ...d, display_duration_sec: Math.max(3, Number(e.target.value) || 15) }))
                        }
                        className="w-full px-3 py-2 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)] font-mono-tabular focus:outline-none focus:border-[var(--accent-primary)]"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                        {isAr ? 'قالب التصميم' : 'Layout Preset'}
                      </label>
                      <select
                        value={draft.layout_preset}
                        onChange={(e) =>
                          setDraft((d) => ({ ...d, layout_preset: e.target.value as AnnouncementLayoutPreset }))
                        }
                        className="w-full px-3 py-2 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
                      >
                        {PRESETS.map((p) => (
                          <option key={p.id} value={p.id}>
                            {isAr ? p.labelAr : p.labelEn}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                        {isAr ? 'صورة من المكتبة' : 'Library Image'}
                      </label>
                      <select
                        value={draft.media_id || ''}
                        onChange={(e) => {
                          const mid = e.target.value ? Number(e.target.value) : null;
                          const found = images.find((im) => im.id === mid);
                          setDraft((d) => ({
                            ...d,
                            media_id: mid,
                            image_url: found ? found.stream_url : '',
                          }));
                        }}
                        className="w-full px-3 py-2 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
                      >
                        <option value="">{isAr ? '— بدون صورة —' : '— No Image —'}</option>
                        {images.map((im) => (
                          <option key={im.id} value={im.id}>
                            {im.title}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                      {isAr ? 'ربط بخطة خدمة (اختياري)' : 'Target Service Plan (optional)'}
                    </label>
                    <select
                      value={draft.target_service_plan_id || ''}
                      onChange={(e) =>
                        setDraft((d) => ({
                          ...d,
                          target_service_plan_id: e.target.value ? Number(e.target.value) : null,
                        }))
                      }
                      className="w-full px-3 py-2 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
                    >
                      <option value="">{isAr ? '— عام —' : '— General —'}</option>
                      {plans.map((pl) => (
                        <option key={pl.id} value={pl.id}>
                          {pl.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </CollapsiblePanel>
            </div>

            {/* Live Slide Preview */}
            <div className="lg:col-span-6 flex flex-col justify-between gap-3">
              <div className="text-xs font-bold text-[var(--accent-ink)]">
                {isAr ? 'معاينة الشريحة المباشرة' : 'Live Slide Preview'}
              </div>
              <div className="aspect-video w-full rounded-xl overflow-hidden border border-[var(--border-strong)] bg-[#0B0D10]">
                <SlideCanvas
                  slide={previewSlide}
                  theme={theme}
                  isPresenting
                  isBlackScreen={false}
                  isBlankScreen={false}
                  compact
                />
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-2">
                <button
                  type="button"
                  data-testid="announcement-save-btn"
                  onClick={saveAnnouncement}
                  className="studio-btn-secondary inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-lg text-xs cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5 text-[var(--accent-ink)]" />
                  <span>{isAr ? 'حفظ' : 'Save'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handlePresent('preview')}
                  className="studio-btn-secondary inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-lg text-xs text-[var(--semantic-success)] cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>{isAr ? 'معاينة' : 'Stage Preview'}</span>
                </button>
                <button
                  type="button"
                  data-testid="announcement-present-live-btn"
                  onClick={() => handlePresent('live')}
                  className="studio-btn-primary inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-lg text-xs cursor-pointer"
                >
                  <MonitorPlay className="w-3.5 h-3.5" />
                  <span>{isAr ? 'عرض مباشر' : 'Present Live'}</span>
                </button>
                {onAddPlaylistCue && (
                  <button
                    type="button"
                    onClick={() => {
                      const title = draft.title || (isAr ? 'إعلان' : 'Announcement');
                      onAddPlaylistCue({
                        itemType: 'announcement',
                        title,
                        subtitle: draft.event_date,
                        announcementId: selectedId || undefined,
                        customSlide: {
                          title: draft.title,
                          body: draft.body,
                          imageUrl: draft.image_url,
                          announcementLayout: draft.layout_preset,
                          announcementDate: draft.event_date,
                        },
                      });
                      pushToast(isAr ? `تمت إضافة "${title}" إلى قائمة الخدمة` : `Added "${title}" to Service Order`);
                    }}
                    className="studio-btn-secondary inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-lg text-xs cursor-pointer"
                  >
                    <ListPlus className="w-3.5 h-3.5" />
                    <span>{isAr ? 'للقائمة' : 'Playlist'}</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
