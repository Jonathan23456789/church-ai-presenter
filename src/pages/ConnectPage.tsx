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
  MessageSquare,
  Play,
  Radio,
  Send,
  ShieldCheck,
  User,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { ChurchlyAppIcon } from '../components/ui/ChurchlyAppIcon';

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
  const [wsConnected, setWsConnected] = useState(false);
  const [qrBanner, setQrBanner] = useState('');
  const [connectSessionToken, setConnectSessionToken] = useState(() => {
    try { return localStorage.getItem('churchly_connect_session_token') || ''; } catch { return ''; }
  });
  const [publicResponses, setPublicResponses] = useState<
    Array<{ id: number; author_label: string; question_text: string; response_text: string; delivery_status: string; responded_at: string | null }>
  >([]);
  const [publicNotes, setPublicNotes] = useState<
    Array<{ id: number; segment_title: string; note_text: string; updated_at: string }>
  >([]);
  const [qaText, setQaText] = useState('');
  const [qaStatus, setQaStatus] = useState<'idle' | 'pending' | 'received' | 'failed'>('idle');
  const [qaMessage, setQaMessage] = useState('');

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = isAr ? 'rtl' : 'ltr';
  }, [lang, isAr]);

  const loadExtras = async () => {
    try {
      const [respRes, notesRes] = await Promise.all([
        fetch('/api/phase2/connect/public/responses'),
        fetch('/api/phase2/connect/public/notes'),
      ]);
      if (respRes.ok) {
        const j = await respRes.json();
        if (Array.isArray(j.responses)) setPublicResponses(j.responses);
      }
      if (notesRes.ok) {
        const j = await notesRes.json();
        if (Array.isArray(j.notes)) setPublicNotes(j.notes);
      }
    } catch {
      // ignore transient network failure
    }
  };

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
        if (active) setError(isAr ? 'تعذر تحميل التحديثات مؤقتاً — يمكنك المحاولة مجدداً.' : 'Temporarily unable to load updates — retrying automatically.');
      } finally {
        if (active) setLoading(false);
      }
    };
    loadFeed();
    loadExtras();
    const timer = setInterval(() => {
      loadFeed();
      loadExtras();
    }, 15000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [isAr]);

  // Handle QR entry (?qr=...) to initialize a scoped audience-only Connect identity session
  useEffect(() => {
    const qrParam = new URLSearchParams(window.location.search).get('qr');
    if (!qrParam) return;
    let active = true;
    fetch(`/api/phase2/qr/validate?token=${encodeURIComponent(qrParam)}&scope=connect`)
      .then(async (r) => {
        if (!r.ok) {
          const j = await r.json().catch(() => ({}));
          if (active) {
            setQrBanner(
              j.reason === 'expired'
                ? isAr
                  ? 'انتهت صلاحية رمز QR. يرجى مسح الرمز المحدّث.'
                  : 'QR link expired. Please scan the latest QR code.'
                : isAr
                ? 'تم إلغاء هذا الرابط أو أنه غير صالح.'
                : 'This QR link was revoked or is invalid.'
            );
          }
          return;
        }
        const sessRes = await fetch('/api/phase2/connect/identity/session', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            deviceKey,
            displayName,
            preferredLang: lang,
            notificationsConsent: notifConsent,
            qrToken: qrParam,
          }),
        });
        if (sessRes.ok && active) {
          const s = await sessRes.json();
          if (s.sessionToken) {
            setConnectSessionToken(s.sessionToken);
            try { localStorage.setItem('churchly_connect_session_token', s.sessionToken); } catch { /* ignore */ }
          }
          setQrBanner('');
        }
      })
      .catch(() => {});
    return () => { active = false; };
  }, [deviceKey]);

  // Read-only audience WebSocket for instant updates (with safe reconnection)
  useEffect(() => {
    let ws: WebSocket | null = null;
    let closedByUser = false;
    let retryTimer: number | null = null;

    const connectWs = () => {
      if (closedByUser) return;
      try {
        const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        ws = new WebSocket(`${proto}//${window.location.host}/ws?role=audience&device=connect-mobile`);
        ws.onopen = () => setWsConnected(true);
        ws.onclose = () => {
          setWsConnected(false);
          if (!closedByUser) retryTimer = window.setTimeout(connectWs, 4000);
        };
        ws.onerror = () => setWsConnected(false);
        ws.onmessage = (ev) => {
          try {
            const msg = JSON.parse(ev.data);
            if (msg.type === 'connect:updated' || msg.type === 'interaction:updated') {
              loadExtras();
              fetch('/api/connect/public/feed')
                .then((r) => (r.ok ? r.json() : null))
                .then((d) => d && setFeed(d))
                .catch(() => {});
            }
          } catch {
            // ignore malformed
          }
        };
      } catch {
        setWsConnected(false);
      }
    };
    connectWs();
    return () => {
      closedByUser = true;
      if (retryTimer) window.clearTimeout(retryTimer);
      try { ws?.close(); } catch { /* ignore */ }
    };
  }, []);

  const handleSubmitQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = qaText.trim();
    if (!text) return;
    setQaStatus('pending');
    setQaMessage('');
    const idemKey = `qa_${deviceKey}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'x-idempotency-key': idemKey,
      };
      if (connectSessionToken) headers['x-connect-session'] = connectSessionToken;
      const res = await fetch('/api/phase2/connect/public/interactions', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          authorLabel: displayName || undefined,
          questionText: text,
          idempotencyKey: idemKey,
        }),
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        setQaStatus('failed');
        setQaMessage(errBody.error || (isAr ? 'تعذر إرسال السؤال. حاول مجدداً.' : 'Could not deliver question. Please retry.'));
        return;
      }
      setQaText('');
      setQaStatus('received');
      setQaMessage(isAr ? 'تم استلام سؤالك بنجاح من الاستوديو.' : 'Your question was received by the church team.');
    } catch {
      setQaStatus('failed');
      setQaMessage(isAr ? 'انقطع الاتصال. لم يتم إرسال السؤال.' : 'Network unavailable. Question could not be sent.');
    }
  };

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
          <div className="flex items-center gap-2.5 min-w-0">
            <ChurchlyAppIcon size={30} />
            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-bold tracking-tight truncate">
                {feed?.churchName || 'Churchly Connect'}
              </h1>
              <p className="text-[11px] text-[var(--text-secondary)] truncate">
                {isAr ? 'رفيق الجماعة — أخبار الكنيسة والمواعيد والعظات' : 'Congregation Companion — News, Services & Resources'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span
              title={wsConnected ? (isAr ? 'متصل مباشر' : 'Live Sync') : (isAr ? 'إعادة اتصال' : 'Reconnecting')}
              className={`inline-flex items-center text-[11px] ${wsConnected ? 'text-[var(--semantic-live)]' : 'text-[var(--text-muted)]'}`}
            >
              {wsConnected ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
            </span>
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
        {qrBanner && (
          <div data-testid="connect-qr-warning" className="rounded-xl border border-[color-mix(in_srgb,var(--semantic-danger)_38%,transparent)] bg-[color-mix(in_srgb,var(--semantic-danger)_10%,transparent)] px-4 py-3 text-xs text-[var(--semantic-danger)]">
            {qrBanner}
          </div>
        )}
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

            {/* Public Approved Notes (ONLY notes explicitly marked public_approved) */}
            {publicNotes.length > 0 && (
              <section className="space-y-2.5" data-testid="connect-public-notes">
                <h2 className="text-sm font-semibold flex items-center gap-2">
                  <BookOpen className="w-4 h-4 text-[var(--accent-ink)]" />
                  {isAr ? 'ملاحظات الخدمة المعتمدة' : 'Approved Service Notes'}
                </h2>
                {publicNotes.map((n) => (
                  <article key={n.id} className="studio-surface rounded-2xl p-4 space-y-1">
                    {n.segment_title && <div className="text-xs font-semibold text-[var(--accent-ink)]">{n.segment_title}</div>}
                    <p className="text-xs text-[var(--text-secondary)] leading-relaxed whitespace-pre-line">{n.note_text}</p>
                  </article>
                ))}
              </section>
            )}

            {/* Audience Questions & Published Operator Responses */}
            <section className="studio-surface rounded-2xl p-4 space-y-3" data-testid="connect-qa-section">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <MessageSquare className="w-4 h-4 text-[var(--accent-ink)]" />
                <span>{isAr ? 'اسأل أو أرسل طلب صلاة' : 'Ask a Question / Share Prayer Request'}</span>
              </div>
              <form onSubmit={handleSubmitQuestion} className="flex gap-2">
                <input
                  type="text"
                  data-testid="connect-qa-input"
                  value={qaText}
                  onChange={(e) => setQaText(e.target.value)}
                  maxLength={400}
                  placeholder={isAr ? 'اكتب سؤالك هنا...' : 'Write your question...'}
                  className="flex-1 min-h-[42px] px-3 rounded-xl studio-input text-xs"
                />
                <button
                  type="submit"
                  disabled={qaStatus === 'pending' || !qaText.trim()}
                  data-testid="connect-qa-submit-btn"
                  className="inline-flex items-center gap-1.5 px-4 min-h-[42px] rounded-xl studio-btn-primary text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{isAr ? 'إرسال' : 'Send'}</span>
                </button>
              </form>
              {qaMessage && (
                <p
                  data-testid="connect-qa-status"
                  className={`text-xs font-medium ${
                    qaStatus === 'failed'
                      ? 'text-[var(--semantic-danger)]'
                      : qaStatus === 'received'
                      ? 'text-[var(--semantic-live)]'
                      : 'text-[var(--text-muted)]'
                  }`}
                >
                  {qaMessage}
                </p>
              )}
              {publicResponses.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-[var(--border-hairline)]">
                  {publicResponses.map((r) => (
                    <div key={r.id} className="p-3 rounded-xl bg-[var(--bg-surface-subtle)] space-y-1 text-xs">
                      <div className="font-semibold text-[var(--text-primary)]">{r.question_text}</div>
                      {r.response_text && (
                        <div className="text-[var(--accent-ink)] leading-relaxed">{r.response_text}</div>
                      )}
                    </div>
                  ))}
                </div>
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
