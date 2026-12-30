// © 2026 Jonathan. All Rights Reserved.
// Studio Publishing Controls for Churchly Connect (/connect).
// Strictly separates private Studio data from explicitly published congregation items.
import React, { useCallback, useEffect, useState } from 'react';
import { Bell, ExternalLink, Eye, EyeOff, Globe, Plus, Send, Trash2 } from 'lucide-react';
import { studioFetch } from '../utils/studioApi';
import type { UILanguage } from '../shared/types';

interface PubItem {
  id: number;
  entity_type: string;
  entity_id: number;
  title: string;
  summary: string;
  event_date: string;
  is_published: number;
}

interface OverviewResponse {
  publications: PubItem[];
  notifications: Array<{ id: number; title: string; body: string; channel: string; created_at: string }>;
  shareCalendar: boolean;
  candidates: {
    announcements: Array<{ id: number; title: string; eventDate?: string }>;
    services: Array<{ id: number; name: string; scheduledDate?: string }>;
    media: Array<{ id: number; title: string; mediaType: string }>;
  };
}

export const ConnectPublishPanel: React.FC<{ lang: UILanguage }> = ({ lang }) => {
  const isAr = lang === 'ar';
  const [data, setData] = useState<OverviewResponse | null>(null);
  const [status, setStatus] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [newBody, setNewBody] = useState('');
  const [newType, setNewType] = useState<'announcement' | 'scripture' | 'event' | 'resource'>('announcement');
  const [notifTitle, setNotifTitle] = useState('');
  const [notifBody, setNotifBody] = useState('');

  const load = useCallback(async () => {
    try {
      const json = await studioFetch<OverviewResponse>('/api/studio/connect/overview');
      setData(json);
    } catch {
      // ignore transient error
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const publishExisting = async (entityType: string, entityId: number) => {
    try {
      await studioFetch('/api/studio/connect/publications', {
        method: 'POST',
        body: JSON.stringify({ entityType, entityId, isPublished: true }),
      });
      setStatus(isAr ? 'تم النشر إلى Churchly Connect بنجاح.' : 'Published to Churchly Connect.');
      load();
    } catch (err) {
      setStatus((err as Error).message);
    }
  };

  const publishCustom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    try {
      await studioFetch('/api/studio/connect/publications', {
        method: 'POST',
        body: JSON.stringify({ entityType: newType, title: newTitle.trim(), body: newBody.trim(), isPublished: true }),
      });
      setNewTitle('');
      setNewBody('');
      setStatus(isAr ? 'تم إضافة المحتوى المنشور.' : 'Published item created.');
      load();
    } catch (err) {
      setStatus((err as Error).message);
    }
  };

  const toggleVisibility = async (pub: PubItem) => {
    try {
      await studioFetch(`/api/studio/connect/publications/${pub.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isPublished: pub.is_published === 0 }),
      });
      load();
    } catch (err) {
      setStatus((err as Error).message);
    }
  };

  const deletePub = async (id: number) => {
    try {
      await studioFetch(`/api/studio/connect/publications/${id}`, { method: 'DELETE' });
      load();
    } catch (err) {
      setStatus((err as Error).message);
    }
  };

  const toggleCalendarShare = async () => {
    if (!data) return;
    try {
      await studioFetch('/api/studio/connect/settings', {
        method: 'PUT',
        body: JSON.stringify({ shareCalendar: !data.shareCalendar }),
      });
      load();
    } catch (err) {
      setStatus((err as Error).message);
    }
  };

  const sendNotification = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!notifTitle.trim() || !notifBody.trim()) return;
    try {
      await studioFetch('/api/studio/connect/notifications', {
        method: 'POST',
        body: JSON.stringify({ title: notifTitle.trim(), body: notifBody.trim(), channel: 'general' }),
      });
      setNotifTitle('');
      setNotifBody('');
      setStatus(isAr ? 'تم إرسال الإشعار لمستخدمي Connect.' : 'Notification posted to Connect.');
      load();
    } catch (err) {
      setStatus((err as Error).message);
    }
  };

  return (
    <div className="space-y-5" data-testid="connect-publish-panel">
      <div className="studio-surface rounded-2xl p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold flex items-center gap-2">
            <Globe className="w-4 h-4 text-[var(--accent-ink)]" />
            {isAr ? 'التحكم في نشر Churchly Connect' : 'Churchly Connect Publishing Controls'}
          </h2>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            {isAr
              ? 'اختر المحتوى المعتمد فقط للظهور لأفراد الكنيسة — لا تُعرض أي ملاحظات أو بيانات خاصة بالاستوديو.'
              : 'Choose only approved items to appear on /connect — private Studio notes and files are never exposed.'}
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={toggleCalendarShare}
            className="rounded-xl border border-[var(--border-subtle)] px-3 py-1.5 text-xs font-medium"
          >
            {data?.shareCalendar
              ? isAr ? 'التقويم: ظاهر' : 'Calendar: Shared'
              : isAr ? 'التقويم: مخفي' : 'Calendar: Hidden'}
          </button>
          <a
            href="/connect"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 studio-btn-primary rounded-xl px-3 py-1.5 text-xs font-semibold"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            {isAr ? 'فتح /connect' : 'Open /connect'}
          </a>
        </div>
      </div>

      {status && (
        <div className="rounded-xl border border-[var(--accent-ink)]/30 bg-[var(--accent-ink)]/10 px-3.5 py-2 text-xs text-[var(--accent-ink)]">
          {status}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <form onSubmit={publishCustom} className="studio-surface rounded-2xl p-5 space-y-3">
          <h3 className="text-sm font-bold flex items-center gap-2">
            <Plus className="w-4 h-4 text-[var(--accent-ink)]" />
            {isAr ? 'نشر إعلان أو آية أو مورد جديد' : 'Publish New Item to Connect'}
          </h3>
          <select
            aria-label={isAr ? 'نوع العنصر المنشور' : 'Publish item type'}
            value={newType}
            onChange={(e) => setNewType(e.target.value as typeof newType)}
            className="w-full studio-input rounded-xl px-3 py-2 text-xs"
            data-testid="connect-pub-type-select"
          >
            <option value="announcement">{isAr ? 'إعلان كنسي' : 'Announcement'}</option>
            <option value="scripture">{isAr ? 'آية / تأمل' : 'Scripture Highlight'}</option>
            <option value="event">{isAr ? 'فعالية' : 'Event'}</option>
            <option value="resource">{isAr ? 'مورد / رابط' : 'Resource'}</option>
          </select>
          <input
            type="text"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder={isAr ? 'العنوان' : 'Title'}
            className="w-full studio-input rounded-xl px-3 py-2 text-xs"
            data-testid="connect-pub-title-input"
          />
          <textarea
            rows={3}
            value={newBody}
            onChange={(e) => setNewBody(e.target.value)}
            placeholder={isAr ? 'المحتوى المعتمد للنشر العام...' : 'Approved public content...'}
            className="w-full studio-input rounded-xl px-3 py-2 text-xs"
            data-testid="connect-pub-body-input"
          />
          <button type="submit" className="studio-btn-primary rounded-xl px-4 py-2 text-xs font-semibold" data-testid="connect-pub-submit-btn">
            {isAr ? 'نشر الآن' : 'Publish Now'}
          </button>
        </form>

        <form onSubmit={sendNotification} className="studio-surface rounded-2xl p-5 space-y-3">
          <h3 className="text-sm font-bold flex items-center gap-2">
            <Bell className="w-4 h-4 text-[var(--accent-ink)]" />
            {isAr ? 'إرسال تنبيه عام لمشتركي Connect' : 'Post Opt-In Notification'}
          </h3>
          <input
            type="text"
            value={notifTitle}
            onChange={(e) => setNotifTitle(e.target.value)}
            placeholder={isAr ? 'عنوان التنبيه' : 'Notification title'}
            className="w-full studio-input rounded-xl px-3 py-2 text-xs"
          />
          <textarea
            rows={3}
            value={notifBody}
            onChange={(e) => setNotifBody(e.target.value)}
            placeholder={isAr ? 'نص التنبيه المختصر...' : 'Short update message...'}
            className="w-full studio-input rounded-xl px-3 py-2 text-xs"
          />
          <button type="submit" className="studio-btn-primary rounded-xl px-4 py-2 text-xs font-semibold inline-flex items-center gap-1.5">
            <Send className="w-3.5 h-3.5" />
            {isAr ? 'إرسال التنبيه' : 'Post Notification'}
          </button>
        </form>
      </div>

      {data && (data.candidates.announcements.length > 0 || data.candidates.services.length > 0 || data.candidates.media.length > 0) && (
        <div className="studio-surface rounded-2xl p-5 space-y-3">
          <h3 className="text-sm font-bold">{isAr ? 'نشر سريع من الاستوديو' : 'Quick Publish Existing Studio Records'}</h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <div className="space-y-2">
              <div className="font-semibold text-[var(--text-secondary)]">{isAr ? 'الإعلانات' : 'Announcements'}</div>
              {data.candidates.announcements.slice(0, 5).map((a) => (
                <div key={a.id} className="studio-well rounded-xl p-2.5 flex items-center justify-between gap-2">
                  <span className="truncate">{a.title}</span>
                  <button type="button" onClick={() => publishExisting('announcement', a.id)} className="text-[var(--accent-ink)] font-semibold shrink-0">
                    {isAr ? 'نشر' : 'Publish'}
                  </button>
                </div>
              ))}
            </div>
            <div className="space-y-2">
              <div className="font-semibold text-[var(--text-secondary)]">{isAr ? 'خطط الخدمة (دون ملاحظات خاصة)' : 'Services (Public Schedule Only)'}</div>
              {data.candidates.services.slice(0, 5).map((s) => (
                <div key={s.id} className="studio-well rounded-xl p-2.5 flex items-center justify-between gap-2">
                  <span className="truncate">{s.name}</span>
                  <button type="button" onClick={() => publishExisting('service', s.id)} className="text-[var(--accent-ink)] font-semibold shrink-0">
                    {isAr ? 'نشر' : 'Publish'}
                  </button>
                </div>
              ))}
            </div>
            <div className="space-y-2">
              <div className="font-semibold text-[var(--text-secondary)]">{isAr ? 'العظات والوسائط' : 'Sermon Media'}</div>
              {data.candidates.media.slice(0, 5).map((m) => (
                <div key={m.id} className="studio-well rounded-xl p-2.5 flex items-center justify-between gap-2">
                  <span className="truncate">{m.title}</span>
                  <button type="button" onClick={() => publishExisting('media', m.id)} className="text-[var(--accent-ink)] font-semibold shrink-0">
                    {isAr ? 'نشر' : 'Publish'}
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      <div className="studio-surface rounded-2xl p-5 space-y-3">
        <h3 className="text-sm font-bold">{isAr ? 'المحتوى المنشور حالياً' : 'Published Items'} ({data?.publications.length || 0})</h3>
        {!data || data.publications.length === 0 ? (
          <div className="text-xs text-[var(--text-secondary)]">{isAr ? 'لم يتم نشر أي عنصر بعد.' : 'Nothing published to /connect yet.'}</div>
        ) : (
          <div className="space-y-2">
            {data.publications.map((p) => (
              <div key={p.id} className="studio-well rounded-xl p-3 flex items-center justify-between gap-3" data-testid={`connect-pub-row-${p.id}`}>
                <div className="min-w-0">
                  <div className="text-xs font-bold truncate">{p.title}</div>
                  <div className="text-[11px] text-[var(--text-secondary)]">
                    {p.entity_type} · {p.is_published ? (isAr ? 'منشور' : 'Published') : (isAr ? 'مخفي' : 'Hidden')}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => toggleVisibility(p)}
                    className="p-1.5 rounded-lg border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    aria-label="Toggle visibility"
                  >
                    {p.is_published ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => deletePub(p.id)}
                    className="p-1.5 rounded-lg border border-[color-mix(in_srgb,var(--semantic-danger)_35%,transparent)] text-[var(--semantic-danger)] hover:bg-[color-mix(in_srgb,var(--semantic-danger)_12%,transparent)]"
                    aria-label="Delete publication"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
