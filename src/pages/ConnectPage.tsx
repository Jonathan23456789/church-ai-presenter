// © 2026 Jonathan. All Rights Reserved.
// Churchly Connect (/connect) — Mobile-first public companion app for the congregation.
// Strictly separated from Studio: exposes ONLY approved/published announcements, events, services,
// sermon media, scripture cards, consent-based notifications, and privacy-conscious optional profile.
import React, { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  BookOpen,
  Calendar,
  ExternalLink,
  Globe,
  Home,
  Megaphone,
  Play,
  Radio,
  ShieldCheck,
  User,
} from 'lucide-react';

type ConnectTab = 'home' | 'events' | 'media' | 'notifications' | 'profile';

interface ConnectPubItem {
  id: number;
  entity_type: string;
  title: string;
  summary: string;
  body: string;
  reference: string;
  media_url: string;
  event_date: string;
  published_at: string;
}

interface ConnectCalendarEvent {
  id: number;
  title: string;
  description: string;
  eventDate: string;
  startTime: string;
  category: string;
}

interface ConnectNotification {
  id: number;
  title: string;
  body: string;
  channel: string;
  created_at: string;
}

interface ConnectFeed {
  churchName: string;
  interactionEnabled: boolean;
  announcements: ConnectPubItem[];
  upcomingServices: ConnectPubItem[];
  events: ConnectPubItem[];
  calendarEvents: ConnectCalendarEvent[];
  sermonMedia: ConnectPubItem[];
  scriptures: ConnectPubItem[];
  resources: ConnectPubItem[];
  notifications: ConnectNotification[];
}

function getConnectDeviceKey(): string {
  const storageKey = 'churchly_connect_device_key';
  let existing = '';
  try {
    existing = localStorage.getItem(storageKey) || '';
    if (!existing) {
      existing = `cn_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
      localStorage.setItem(storageKey, existing);
    }
  } catch {
    existing = `cn_session_${Date.now().toString(36)}`;
  }
  return existing;
}

export const ConnectPage: React.FC = () => {
  const [lang, setLang] = useState<'ar' | 'en'>('ar');
  const isAr = lang === 'ar';
  const [tab, setTab] = useState<ConnectTab>('home');
  const [feed, setFeed] = useState<ConnectFeed | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Optional privacy-conscious member profile
  const deviceKey = useMemo(() => getConnectDeviceKey(), []);
  const [displayName, setDisplayName] = useState(() => {
    try { return localStorage.getItem('churchly_connect_name') || ''; } catch { return ''; }
  });
  const [notifConsent, setNotifConsent] = useState(() => {
    try { return localStorage.getItem('churchly_connect_consent') === '1'; } catch { return false; }
  });
  const [profileMsg, setProfileMsg] = useState('');

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = isAr ? 'rtl' : 'ltr';
  }, [lang, isAr]);

  useEffect(() => {
    let active = true;
    const loadFeed = async () => {
      try {
        const res = await fetch('/api/connect/public/feed');
        if (!res.ok) throw new Error('Unable to load church feed');
        const data = (await res.json()) as ConnectFeed;
        if (active) {
          setFeed(data);
          setError('');
        }
      } catch {
        if (active) setError(isAr ? 'تعذر تحميل التحديثات مؤقتاً.' : 'Temporarily unable to load updates.');
      } finally {
        if (active) setLoading(false);
      }
    };
    loadFeed();
    const timer = setInterval(loadFeed, 15000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [isAr]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileMsg('');
    try {
      const res = await fetch('/api/connect/public/profile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          deviceKey,
          displayName,
          preferredLang: lang,
          notificationsConsent: notifConsent,
        }),
      });
      if (!res.ok) throw new Error('Save failed');
      try {
        localStorage.setItem('churchly_connect_name', displayName);
        localStorage.setItem('churchly_connect_consent', notifConsent ? '1' : '0');
      } catch { /* ignore storage restrictions */ }
      setProfileMsg(isAr ? 'تم حفظ تفضيلاتك بخصوصية تامة.' : 'Preferences saved privately.');
    } catch {
      setProfileMsg(isAr ? 'تعذر حفظ التفضيلات الآن.' : 'Could not save preferences right now.');
    }
  };

  return (
    <div
      className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col"
      dir={isAr ? 'rtl' : 'ltr'}
      data-testid="churchly-connect-page"
    >
      {/* Header */}
      <header className="sticky top-0 z-20 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 backdrop-blur px-4 py-3">
        <div className="max-w-3xl mx-auto flex items-center justify-between gap-3">
          <div>
            <h1 className="text-base sm:text-lg font-bold tracking-tight flex items-center gap-2">
              <span className="inline-block w-2.5 h-2.5 rounded-full bg-[var(--accent-ink)]" />
              {feed?.churchName || 'Churchly Connect'}
            </h1>
            <p className="text-[11px] text-[var(--text-secondary)]">
              {isAr ? 'رفيق الجماعة — أخبار الكنيسة والمواعيد والعظات' : 'Congregation Companion — News, Services & Resources'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {feed?.interactionEnabled && (
              <a
                href="/audience"
                className="inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold studio-btn-primary"
                data-testid="connect-open-live-link"
              >
                <Radio className="w-3.5 h-3.5" />
                {isAr ? 'الخدمة المباشرة' : 'Live Service'}
              </a>
            )}
            <button
              type="button"
              onClick={() => setLang(isAr ? 'en' : 'ar')}
              className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] px-2.5 py-1.5 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              aria-label="Toggle language"
            >
              <Globe className="w-3.5 h-3.5" />
              {isAr ? 'EN' : 'ع'}
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-3xl w-full mx-auto px-4 py-5 pb-24 space-y-5">
        {loading && (
          <div className="studio-surface rounded-2xl p-6 text-center text-sm text-[var(--text-secondary)]">
            {isAr ? 'جاري تحميل المحتوى المنشور...' : 'Loading published church updates...'}
          </div>
        )}
        {error && (
          <div className="rounded-xl border border-[var(--semantic-warning)]/40 bg-[var(--semantic-warning)]/10 px-4 py-3 text-xs text-[var(--semantic-warning)]">
            {error}
          </div>
        )}

        {!loading && feed && tab === 'home' && (
          <div className="space-y-5">
            {/* Announcements */}
            <section className="space-y-2.5">
              <h2 className="text-sm font-semibold flex items-center gap-2 text-[var(--text-primary)]">
                <Megaphone className="w-4 h-4 text-[var(--accent-ink)]" />
                {isAr ? 'إعلانات الكنيسة' : 'Church Announcements'}
              </h2>
              {feed.announcements.length === 0 ? (
                <div className="studio-well rounded-xl p-4 text-xs text-[var(--text-secondary)]">
                  {isAr ? 'لا توجد إعلانات منشورة حالياً.' : 'No announcements published right now.'}
                </div>
              ) : (
                feed.announcements.map((a) => (
                  <article key={a.id} className="studio-surface rounded-2xl p-4 space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-sm font-bold">{a.title}</h3>
                      {a.event_date && <span className="text-[11px] text-[var(--accent-ink)] shrink-0">{a.event_date}</span>}
                    </div>
                    {a.body && <p className="text-xs text-[var(--text-secondary)] whitespace-pre-line leading-relaxed">{a.body}</p>}
                  </article>
                ))
              )}
            </section>

            {/* Scripture & Worship cards */}
            {feed.scriptures.length > 0 && (
              <section className="space-y-2.5">
                <h2 className="text-sm font-semibold flex items-center gap-2">
                  <BookOpen className="w-4 h-4 text-[var(--accent-ink)]" />
                  {isAr ? 'آيات وقراءات مميزة' : 'Featured Scriptures & Worship'}
                </h2>
                {feed.scriptures.map((s) => (
                  <article key={s.id} className="studio-surface rounded-2xl p-4 space-y-1.5">
                    <div className="text-sm font-bold">{s.title}</div>
                    {s.body && <p className="text-sm leading-relaxed whitespace-pre-line">{s.body}</p>}
                    {s.reference && <div className="text-[11px] text-[var(--accent-ink)]">{s.reference}</div>}
                  </article>
                ))}
              </section>
            )}

            {/* Upcoming Services */}
            <section className="space-y-2.5">
              <h2 className="text-sm font-semibold flex items-center gap-2">
                <Calendar className="w-4 h-4 text-[var(--accent-ink)]" />
                {isAr ? 'الخدمات القادمة' : 'Upcoming Services'}
              </h2>
              {feed.upcomingServices.length === 0 ? (
                <div className="studio-well rounded-xl p-4 text-xs text-[var(--text-secondary)]">
                  {isAr ? 'سيتم نشر تفاصيل الاجتماع القادم هنا.' : 'Upcoming service details will appear here when published.'}
                </div>
              ) : (
                feed.upcomingServices.map((s) => (
                  <article key={s.id} className="studio-surface rounded-2xl p-4 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-bold">{s.title}</h3>
                      {s.event_date && <span className="text-[11px] text-[var(--accent-ink)]">{s.event_date}</span>}
                    </div>
                    {s.summary && <p className="text-xs font-medium text-[var(--text-secondary)]">{s.summary}</p>}
                    {s.body && <p className="text-xs text-[var(--text-secondary)] whitespace-pre-line">{s.body}</p>}
                  </article>
                ))
              )}
            </section>
          </div>
        )}

        {!loading && feed && tab === 'events' && (
          <div className="space-y-4">
            <h2 className="text-base font-bold">{isAr ? 'تقويم الكنيسة والفعاليات' : 'Church Calendar & Events'}</h2>
            {feed.events.length === 0 && feed.calendarEvents.length === 0 ? (
              <div className="studio-well rounded-xl p-5 text-xs text-[var(--text-secondary)]">
                {isAr ? 'لا توجد فعاليات قادمة منشورة.' : 'No upcoming events published yet.'}
              </div>
            ) : (
              <>
                {feed.events.map((ev) => (
                  <article key={`pub-${ev.id}`} className="studio-surface rounded-2xl p-4 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-bold">{ev.title}</span>
                      <span className="text-[11px] text-[var(--accent-ink)]">{ev.event_date}</span>
                    </div>
                    {ev.body && <p className="text-xs text-[var(--text-secondary)]">{ev.body}</p>}
                  </article>
                ))}
                {feed.calendarEvents.map((ev) => (
                  <article key={`cal-${ev.id}`} className="studio-surface rounded-2xl p-4 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-bold">{ev.title}</span>
                      <span className="text-[11px] text-[var(--accent-ink)] tabular-nums">
                        {ev.eventDate} {ev.startTime ? `· ${ev.startTime}` : ''}
                      </span>
                    </div>
                    {ev.description && <p className="text-xs text-[var(--text-secondary)]">{ev.description}</p>}
                  </article>
                ))}
              </>
            )}
          </div>
        )}

        {!loading && feed && tab === 'media' && (
          <div className="space-y-4">
            <h2 className="text-base font-bold">{isAr ? 'العظات والمصادر المنشورة' : 'Approved Sermons & Resources'}</h2>
            {feed.sermonMedia.length === 0 && feed.resources.length === 0 ? (
              <div className="studio-well rounded-xl p-5 text-xs text-[var(--text-secondary)]">
                {isAr ? 'لا توجد وسائط أو مصادر منشورة بعد.' : 'No sermon recordings or resources published yet.'}
              </div>
            ) : (
              [...feed.sermonMedia, ...feed.resources].map((m) => (
                <article key={m.id} className="studio-surface rounded-2xl p-4 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold truncate">{m.title}</h3>
                    {m.summary && <p className="text-xs text-[var(--text-secondary)] truncate">{m.summary}</p>}
                  </div>
                  {m.media_url && (
                    <a
                      href={m.media_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold studio-btn-primary shrink-0"
                    >
                      {m.entity_type === 'media' ? <Play className="w-3.5 h-3.5" /> : <ExternalLink className="w-3.5 h-3.5" />}
                      {isAr ? 'فتح' : 'Open'}
                    </a>
                  )}
                </article>
              ))
            )}
          </div>
        )}

        {!loading && feed && tab === 'notifications' && (
          <div className="space-y-4">
            <h2 className="text-base font-bold">{isAr ? 'التنبيهات والإشعارات' : 'Church Notifications'}</h2>
            {!notifConsent && (
              <div className="rounded-xl border border-[var(--border-subtle)] studio-well p-4 text-xs text-[var(--text-secondary)] flex items-start justify-between gap-3">
                <span>
                  {isAr
                    ? 'يمكنك تفعيل موافقتك على استلام إشعارات الكنيسة من تبويب ملفي.'
                    : 'Enable opt-in notification consent in Profile to confirm your preference.'}
                </span>
                <button
                  type="button"
                  onClick={() => setTab('profile')}
                  className="text-[var(--accent-ink)] font-semibold shrink-0"
                >
                  {isAr ? 'الإعدادات' : 'Manage'}
                </button>
              </div>
            )}
            {feed.notifications.length === 0 ? (
              <div className="studio-well rounded-xl p-5 text-xs text-[var(--text-secondary)]">
                {isAr ? 'لا توجد إشعارات جديدة.' : 'No notifications right now.'}
              </div>
            ) : (
              feed.notifications.map((n) => (
                <article key={n.id} className="studio-surface rounded-2xl p-4 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-bold">{n.title}</h3>
                    <span className="text-[11px] text-[var(--text-secondary)]">{n.channel}</span>
                  </div>
                  <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{n.body}</p>
                </article>
              ))
            )}
          </div>
        )}

        {tab === 'profile' && (
          <form onSubmit={handleSaveProfile} className="studio-surface rounded-2xl p-5 space-y-4">
            <div className="flex items-center gap-2 text-sm font-bold">
              <ShieldCheck className="w-4 h-4 text-[var(--accent-ink)]" />
              {isAr ? 'ملف خصوصية اختياري' : 'Optional Privacy-First Preferences'}
            </div>
            <p className="text-xs text-[var(--text-secondary)]">
              {isAr
                ? 'لا يتطلب التطبيق إنشاء حساب أو كلمة مرور. تُحفظ تفضيلاتك فقط لخدمتك في التواصل والتنبيهات.'
                : 'No account or password is required. Preferences stay minimal and private to this device.'}
            </p>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[var(--text-secondary)]" htmlFor="connect-display-name">
                {isAr ? 'الاسم المعروض (اختياري)' : 'Display Name (optional)'}
              </label>
              <input
                id="connect-display-name"
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder={isAr ? 'مثال: يوحنا' : 'e.g. John'}
                className="w-full rounded-xl studio-input px-3 py-2 text-sm"
                maxLength={80}
              />
            </div>
            <label className="flex items-center gap-2.5 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={notifConsent}
                onChange={(e) => setNotifConsent(e.target.checked)}
                data-testid="connect-consent-checkbox"
              />
              {isAr
                ? 'أوافق على استلام إشعارات وتنبيهات الكنيسة الاختيارية'
                : 'I consent to receive optional church updates and notifications'}
            </label>
            <button type="submit" className="studio-btn-primary rounded-xl px-4 py-2 text-xs font-semibold" data-testid="connect-save-profile-btn">
              {isAr ? 'حفظ التفضيلات' : 'Save Preferences'}
            </button>
            {profileMsg && <p className="text-xs text-[var(--accent-ink)]">{profileMsg}</p>}
          </form>
        )}
      </main>

      {/* Bottom Mobile Navigation */}
      <nav className="fixed bottom-0 inset-x-0 z-20 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 backdrop-blur">
        <div className="max-w-3xl mx-auto grid grid-cols-5">
          {[
            { id: 'home' as const, icon: Home, label: isAr ? 'الرئيسية' : 'Home' },
            { id: 'events' as const, icon: Calendar, label: isAr ? 'المواعيد' : 'Events' },
            { id: 'media' as const, icon: Play, label: isAr ? 'العظات' : 'Media' },
            { id: 'notifications' as const, icon: Bell, label: isAr ? 'إشعارات' : 'Alerts' },
            { id: 'profile' as const, icon: User, label: isAr ? 'ملفي' : 'Profile' },
          ].map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                data-testid={`connect-tab-${item.id}`}
                className={`flex flex-col items-center justify-center gap-1 py-2.5 text-[11px] font-medium transition-colors ${
                  active ? 'text-[var(--accent-ink)]' : 'text-[var(--text-secondary)]'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
};
