// © 2026 Jonathan. All Rights Reserved.
// Multi-Room & Campus Control + Ecosystem Sync Health Monitor.
import React, { useCallback, useEffect, useState } from 'react';
import { Activity, Building2, ExternalLink, Plus, RefreshCw, Send, Trash2 } from 'lucide-react';
import { studioFetch } from '../utils/studioApi';
import type { PresentationState, UILanguage } from '../shared/types';

interface RoomRow {
  id: number;
  slug: string;
  name: string;
  location: string;
  output_profile: string;
  sync_mode: 'independent' | 'mirror_primary';
  is_primary: number;
  last_seen_at: string | null;
  state: { activeTitle: string; isPresenting: boolean; slides: unknown[] };
}

interface SyncStatus {
  healthy: boolean;
  uptimeSec: number;
  syncVersion: number;
  roomsCount: number;
  connectedClients: { total: number; byRole: Record<string, number>; byRoom: Record<string, number> };
}

export const MultiRoomPanel: React.FC<{ lang: UILanguage; state: PresentationState }> = ({ lang, state }) => {
  const isAr = lang === 'ar';
  const [rooms, setRooms] = useState<RoomRow[]>([]);
  const [syncStatus, setSyncStatus] = useState<SyncStatus | null>(null);
  const [name, setName] = useState('');
  const [location, setLocation] = useState('');
  const [syncMode, setSyncMode] = useState<'independent' | 'mirror_primary'>('independent');
  const [outputProfile, setOutputProfile] = useState('projector_16_9');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    const [rRes, sRes] = await Promise.all([fetch('/api/rooms'), fetch('/api/ecosystem/sync/status')]);
    if (rRes.ok) setRooms(await rRes.json());
    if (sRes.ok) setSyncStatus(await sRes.json());
  }, []);

  useEffect(() => {
    load();
    const timer = setInterval(load, 8000);
    return () => clearInterval(timer);
  }, [load]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    try {
      await studioFetch('/api/rooms', {
        method: 'POST',
        body: JSON.stringify({ name: name.trim(), location: location.trim(), outputProfile, syncMode }),
      });
      setName('');
      setLocation('');
      setNotice(isAr ? 'تمت إضافة القاعة بنجاح.' : 'Room created successfully.');
      load();
    } catch (err) {
      setNotice((err as Error).message);
    }
  };

  const handlePushCurrent = async (slug: string) => {
    try {
      await studioFetch(`/api/rooms/${encodeURIComponent(slug)}/push`, {
        method: 'POST',
        body: JSON.stringify({
          slides: state.slides,
          activeTitle: state.activeTitle,
          isPresenting: true,
          isBlackScreen: false,
        }),
      });
      setNotice(isAr ? `تم إرسال العرض الحالي إلى ${slug}.` : `Pushed live slide to ${slug}.`);
      load();
    } catch (err) {
      setNotice((err as Error).message);
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await studioFetch(`/api/rooms/${id}`, { method: 'DELETE' });
      load();
    } catch (err) {
      setNotice((err as Error).message);
    }
  };

  return (
    <div className="space-y-4" data-testid="multi-room-panel">
      <div className="studio-surface rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Activity className="w-5 h-5 text-[var(--accent-ink)]" />
          <div>
            <div className="text-sm font-bold">{isAr ? 'حالة مزامنة المنظومة' : 'Ecosystem Sync Health'}</div>
            <div className="text-xs text-[var(--text-secondary)] tabular-nums mt-0.5">
              {syncStatus
                ? `${isAr ? 'الأجهزة المتصلة' : 'Connected WS'}: ${syncStatus.connectedClients.total} · Sync v${syncStatus.syncVersion} · ${isAr ? 'القاعات' : 'Rooms'}: ${syncStatus.roomsCount}`
                : isAr ? 'جاري التحقق...' : 'Checking...'}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={load}
          className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] px-3 py-1.5 text-xs"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          {isAr ? 'تحديث' : 'Refresh'}
        </button>
      </div>

      <form onSubmit={handleCreate} className="studio-surface rounded-2xl p-5 space-y-3">
        <h3 className="text-sm font-bold flex items-center gap-2">
          <Building2 className="w-4 h-4 text-[var(--accent-ink)]" />
          {isAr ? 'التحكم في القاعات والفروع المتعددة' : 'Multi-Room & Campus Control'}
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={isAr ? 'اسم القاعة (مثال: قاعة الأطفال)' : 'Room Name (e.g. Kids Hall)'}
            className="studio-input rounded-xl px-3 py-2 text-xs"
            data-testid="room-name-input"
          />
          <input
            type="text"
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            placeholder={isAr ? 'الموقع / الدور' : 'Location / Floor'}
            className="studio-input rounded-xl px-3 py-2 text-xs"
          />
          <select
            value={outputProfile}
            onChange={(e) => setOutputProfile(e.target.value)}
            className="studio-input rounded-xl px-3 py-2 text-xs"
          >
            <option value="projector_16_9">Projector 16:9</option>
            <option value="ultrawide">Ultrawide LED</option>
            <option value="stage_monitor">Stage Monitor</option>
            <option value="lobby_tv">Lobby TV</option>
          </select>
          <select
            value={syncMode}
            onChange={(e) => setSyncMode(e.target.value as typeof syncMode)}
            className="studio-input rounded-xl px-3 py-2 text-xs"
          >
            <option value="independent">{isAr ? 'محتوى مستقل' : 'Independent'}</option>
            <option value="mirror_primary">{isAr ? 'مزامنة الرئيسية' : 'Mirror Primary'}</option>
          </select>
        </div>
        <button type="submit" className="studio-btn-primary rounded-xl px-4 py-2 text-xs font-semibold inline-flex items-center gap-1.5" data-testid="room-create-btn">
          <Plus className="w-3.5 h-3.5" />
          {isAr ? 'إضافة قاعة' : 'Add Room'}
        </button>
        {notice && <p className="text-xs text-[var(--accent-ink)]">{notice}</p>}
      </form>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {rooms.map((r) => (
          <div key={r.id} className="studio-surface rounded-2xl p-4 space-y-2.5" data-testid={`room-card-${r.slug}`}>
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-sm font-bold flex items-center gap-2">
                  <span>{r.name}</span>
                  {r.is_primary === 1 && <span className="text-[10px] text-[var(--accent-ink)] font-semibold">{isAr ? 'الرئيسية' : 'Primary'}</span>}
                </div>
                <div className="text-[11px] text-[var(--text-secondary)]">
                  {r.slug} · {r.output_profile} · {r.sync_mode === 'mirror_primary' ? (isAr ? 'مرآة الرئيسية' : 'Mirrors Primary') : (isAr ? 'مستقلة' : 'Independent')}
                </div>
              </div>
              {r.is_primary !== 1 && (
                <button
                  type="button"
                  onClick={() => handleDelete(r.id)}
                  className="p-1.5 rounded-lg border border-[color-mix(in_srgb,var(--semantic-danger)_35%,transparent)] text-[var(--semantic-danger)] hover:bg-[color-mix(in_srgb,var(--semantic-danger)_12%,transparent)]"
                  aria-label="Delete room"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {r.sync_mode === 'independent' && (
                <button
                  type="button"
                  onClick={() => handlePushCurrent(r.slug)}
                  className="studio-btn-primary rounded-lg px-2.5 py-1.5 text-[11px] font-semibold inline-flex items-center gap-1"
                  data-testid={`room-push-btn-${r.slug}`}
                >
                  <Send className="w-3 h-3" />
                  {isAr ? 'إرسال العرض الحالي' : 'Push Live Slide'}
                </button>
              )}
              <a
                href={`/present?room=${encodeURIComponent(r.slug)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] px-2.5 py-1.5 text-[11px]"
              >
                <ExternalLink className="w-3 h-3" />
                {isAr ? 'شاشة العرض' : 'Projector'}
              </a>
              <a
                href={`/stage?room=${encodeURIComponent(r.slug)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] px-2.5 py-1.5 text-[11px]"
              >
                <ExternalLink className="w-3 h-3" />
                {isAr ? 'شاشة المنصة' : 'Stage'}
              </a>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
