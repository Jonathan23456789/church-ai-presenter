// © 2026 Jonathan. All Rights Reserved.
// Group 8 (#46-#49, #52): Multi-Display Calibration, Display Profiles (CRUD), Hardware Device Profiles (CRUD),
// Offline Sync Manifest, and Live Performance Monitoring card.
import React, { useEffect, useState } from 'react';
import { Activity, Cpu, HardDrive, Pencil, RefreshCw, RotateCcw, Save, Sliders, Star, Trash2, X } from 'lucide-react';
import { studioFetch } from '../utils/studioApi';
import type { UILanguage } from '../shared/types';

interface Calibration {
  marginPct: number;
  scalePct: number;
  offsetX: number;
  offsetY: number;
  brightness: number;
  contrast: number;
  showTestPattern: boolean;
}

const DEFAULT_CAL: Calibration = {
  marginPct: 4,
  scalePct: 100,
  offsetX: 0,
  offsetY: 0,
  brightness: 100,
  contrast: 100,
  showTestPattern: false,
};

interface DisplayProfile {
  id: number;
  name: string;
  mode: 'mirror' | 'independent';
  calibration: Calibration;
}

interface DeviceProfile {
  id: number;
  name: string;
  device_kind: 'audio_input' | 'audio_output' | 'camera' | 'display';
  device_label: string;
  settings_json: string;
  is_default: number;
}

interface OfflineManifest {
  offlineReady: boolean;
  manifestChecksum: string;
  databaseIntegrity: string;
  databaseSizeBytes: number;
  queryLatencyMs: number;
  localBackupsCount: number;
  inventory: { books: number; verses: number; hymns: number; mediaItems: number; servicePlans: number };
}

interface PerfSnapshot {
  uptimeSec: number;
  rssMb: number;
  heapUsedMb: number;
  heapTotalMb?: number;
  freeMemMb?: number;
  totalMemMb?: number;
  cpuPercent?: number | null;
  eventLoopLagMs?: number;
  dbPingMs: number;
  loadAvg1m: number;
  apiStats?: {
    sampleCount: number;
    avgLatencyMs: number | null;
    p95LatencyMs: number | null;
    errorRatePct: number;
  };
  history?: Array<{
    timestamp: string;
    rssMb: number;
    heapUsedMb: number;
    cpuPercent: number | null;
    eventLoopLagMs: number;
    dbPingMs: number;
  }>;
}

export const DisplayCalibrationAndProfiles: React.FC<{ lang: UILanguage }> = ({ lang }) => {
  const isAr = lang === 'ar';
  const [cal, setCal] = useState<Calibration>({ ...DEFAULT_CAL });
  const [calNotice, setCalNotice] = useState<{ text: string; isError?: boolean } | null>(null);

  const [profiles, setProfiles] = useState<DisplayProfile[]>([]);
  const [profileName, setProfileName] = useState('');
  const [editingProfileId, setEditingProfileId] = useState<number | null>(null);

  const [devices, setDevices] = useState<DeviceProfile[]>([]);
  const [devName, setDevName] = useState('');
  const [devKind, setDevKind] = useState<'audio_input' | 'audio_output' | 'camera' | 'display'>('audio_output');
  const [devLabel, setDevLabel] = useState('');
  const [devSettingNote, setDevSettingNote] = useState('48kHz / Stereo');
  const [editingDevId, setEditingDevId] = useState<number | null>(null);
  const [hwNotice, setHwNotice] = useState<{ text: string; isError?: boolean } | null>(null);
  const [detectedHostLabels, setDetectedHostLabels] = useState<string[] | null>(null);

  const [manifest, setManifest] = useState<OfflineManifest | null>(null);
  const [perf, setPerf] = useState<PerfSnapshot | null>(null);
  const [perfError, setPerfError] = useState<string | null>(null);
  const [autoRefreshPerf, setAutoRefreshPerf] = useState(false);

  const load = async () => {
    try {
      const [cRes, pRes, dRes, mRes, pfRes] = await Promise.all([
        fetch('/api/displays/calibration', { credentials: 'same-origin' }),
        fetch('/api/displays/profiles', { credentials: 'same-origin' }),
        fetch('/api/devices/profiles', { credentials: 'same-origin' }),
        fetch('/api/offline/manifest', { credentials: 'same-origin' }),
        fetch('/api/system/performance', { credentials: 'same-origin' }),
      ]);
      if (cRes.ok) setCal(await cRes.json());
      if (pRes.ok) setProfiles(await pRes.json());
      if (dRes.ok) setDevices(await dRes.json());
      if (mRes.ok) setManifest(await mRes.json());
      if (pfRes.ok) {
        setPerf(await pfRes.json());
        setPerfError(null);
      } else {
        setPerfError(isAr ? 'تعذر تحميل مقاييس الأداء.' : 'Failed to load performance telemetry.');
      }
    } catch {
      setPerfError(isAr ? 'تعذر الاتصال بالخادم.' : 'Performance telemetry unavailable.');
    }
  };

  const refreshPerfOnly = async () => {
    try {
      const res = await fetch('/api/system/performance', { credentials: 'same-origin' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setPerf(await res.json());
      setPerfError(null);
    } catch (err) {
      setPerfError((err as Error).message || 'Telemetry unavailable');
    }
  };

  const probeHostDevices = async () => {
    try {
      if (!navigator.mediaDevices?.enumerateDevices) {
        setDetectedHostLabels([]);
        return;
      }
      const list = await navigator.mediaDevices.enumerateDevices();
      setDetectedHostLabels(
        list.map((d) => (d.label || d.kind).trim()).filter(Boolean)
      );
    } catch {
      setDetectedHostLabels([]);
    }
  };

  useEffect(() => {
    load();
    probeHostDevices();
  }, []);

  useEffect(() => {
    if (!autoRefreshPerf) return;
    const t = window.setInterval(refreshPerfOnly, 3000);
    return () => window.clearInterval(t);
  }, [autoRefreshPerf]);

  const saveCal = async (override?: Calibration) => {
    try {
      const payload = override || cal;
      const updated = await studioFetch<Calibration>('/api/displays/calibration', {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      setCal(updated);
      setCalNotice({ text: isAr ? 'تم حفظ ومزامنة المعايرة.' : 'Calibration saved & synced.' });
      window.setTimeout(() => setCalNotice(null), 3000);
    } catch (err) {
      setCalNotice({ text: (err as Error).message || 'Save failed', isError: true });
    }
  };

  const handleSaveProfile = async () => {
    if (!profileName.trim()) {
      setCalNotice({ text: isAr ? 'أدخل اسم ملف الشاشة أولاً.' : 'Profile name is required.', isError: true });
      return;
    }
    try {
      if (editingProfileId !== null) {
        await studioFetch(`/api/displays/profiles/${editingProfileId}`, {
          method: 'PUT',
          body: JSON.stringify({ name: profileName, calibration: cal }),
        });
        setEditingProfileId(null);
      } else {
        await studioFetch('/api/displays/profiles', {
          method: 'POST',
          body: JSON.stringify({ name: profileName, calibration: cal }),
        });
      }
      setProfileName('');
      load();
    } catch (err) {
      setCalNotice({ text: (err as Error).message || 'Failed to save display profile.', isError: true });
    }
  };

  const handleSaveDevice = async () => {
    if (!devName.trim()) {
      setHwNotice({ text: isAr ? 'اسم الجهاز مطلوب.' : 'Device profile name is required.', isError: true });
      return;
    }
    try {
      const payload = {
        name: devName.trim(),
        deviceKind: devKind,
        deviceLabel: devLabel.trim(),
        settings: { preset: devSettingNote.trim() },
      };
      if (editingDevId !== null) {
        await studioFetch(`/api/devices/profiles/${editingDevId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        setEditingDevId(null);
      } else {
        await studioFetch('/api/devices/profiles', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      setDevName('');
      setDevLabel('');
      setHwNotice({ text: isAr ? 'تم حفظ ملف الجهاز.' : 'Hardware profile saved.' });
      window.setTimeout(() => setHwNotice(null), 3000);
      load();
    } catch (err) {
      setHwNotice({ text: (err as Error).message || 'Failed to save device profile.', isError: true });
    }
  };

  return (
    <div data-testid="display-calibration-panel" className="space-y-4">
      {/* Calibration (#46) */}
      <div className="studio-surface rounded-2xl p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold flex items-center gap-2">
            <Sliders className="w-4 h-4 text-[var(--accent-ink)]" />
            <span>{isAr ? 'معايرة شاشة البروجكتور' : 'Multi-Display Calibration'}</span>
          </h3>
          <div className="flex items-center gap-2">
            <button
              data-testid="reset-calibration-btn"
              type="button"
              onClick={() => {
                setCal({ ...DEFAULT_CAL });
                saveCal({ ...DEFAULT_CAL });
              }}
              className="studio-btn-secondary px-2.5 py-1.5 rounded-lg text-xs inline-flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" /> {isAr ? 'افتراضي' : 'Reset'}
            </button>
            <button
              data-testid="save-calibration-btn"
              type="button"
              onClick={() => saveCal()}
              className="studio-btn-primary px-3 py-1.5 rounded-lg text-xs inline-flex items-center gap-1 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" /> {isAr ? 'حفظ' : 'Save'}
            </button>
          </div>
        </div>

        {calNotice && (
          <div
            data-testid="calibration-status-notice"
            className={`px-3 py-1.5 rounded-lg text-xs font-medium ${
              calNotice.isError
                ? 'bg-[var(--semantic-danger)]/15 text-[var(--semantic-danger)]'
                : 'bg-[var(--accent-tint)] text-[var(--accent-ink)]'
            }`}
          >
            {calNotice.text}
          </div>
        )}

        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
          {(
            [
              ['marginPct', isAr ? 'الهامش الآمن %' : 'Safe Margin %', 0, 15],
              ['scalePct', isAr ? 'التكبير %' : 'Scale %', 75, 125],
              ['offsetX', isAr ? 'إزاحة X (px)' : 'Offset X (px)', -100, 100],
              ['offsetY', isAr ? 'إزاحة Y (px)' : 'Offset Y (px)', -100, 100],
              ['brightness', isAr ? 'السطوع %' : 'Brightness %', 70, 130],
              ['contrast', isAr ? 'التباين %' : 'Contrast %', 70, 130],
            ] as Array<[keyof Calibration, string, number, number]>
          ).map(([key, label, min, max]) => (
            <label key={key} className="space-y-1 block">
              <span className="text-[var(--text-secondary)]">
                {label}: <strong data-testid={`cal-value-${key}`}>{String(cal[key])}</strong>
              </span>
              <input
                data-testid={`cal-slider-${key}`}
                type="range"
                min={min}
                max={max}
                value={Number(cal[key])}
                onChange={(e) => setCal((prev) => ({ ...prev, [key]: Number(e.target.value) }))}
                className="w-full accent-[var(--accent-primary)]"
              />
            </label>
          ))}
        </div>
        <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
          <input
            data-testid="cal-test-pattern-checkbox"
            type="checkbox"
            checked={cal.showTestPattern}
            onChange={(e) => setCal((prev) => ({ ...prev, showTestPattern: e.target.checked }))}
          />
          <span>{isAr ? 'إظهار شبكة اختبار المحاذاة على /present' : 'Show alignment test pattern on /present'}</span>
        </label>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Display Profiles (#47) */}
        <div className="studio-surface rounded-2xl p-5 space-y-3">
          <h3 className="text-sm font-semibold">{isAr ? 'ملفات تعريف الشاشات' : 'Display Profiles'}</h3>
          <div className="flex gap-2">
            <input
              data-testid="display-profile-name-input"
              value={profileName}
              onChange={(e) => setProfileName(e.target.value)}
              placeholder={isAr ? 'اسم الملف (مثلاً: القاعة الرئيسية)' : 'Profile name...'}
              className="flex-1 bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-lg px-3 py-1.5 text-xs"
            />
            {editingProfileId !== null && (
              <button
                type="button"
                onClick={() => {
                  setEditingProfileId(null);
                  setProfileName('');
                }}
                className="studio-btn-secondary px-2 py-1.5 rounded-lg text-xs cursor-pointer"
                aria-label={isAr ? 'إلغاء التعديل' : 'Cancel edit'}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              data-testid="display-profile-save-btn"
              type="button"
              onClick={handleSaveProfile}
              className="studio-btn-secondary px-3 py-1.5 rounded-lg text-xs cursor-pointer"
            >
              {editingProfileId !== null ? (isAr ? 'تحديث' : 'Update') : isAr ? 'حفظ الحالي' : 'Save Current'}
            </button>
          </div>
          <div className="space-y-1.5">
            {profiles.map((p) => (
              <div key={p.id} data-testid={`display-profile-row-${p.id}`} className="studio-well rounded-lg px-3 py-2 flex items-center justify-between text-xs">
                <span>{p.name}</span>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={async () => {
                      setCal(p.calibration);
                      saveCal(p.calibration);
                    }}
                    className="studio-btn-secondary px-2 py-0.5 rounded cursor-pointer"
                  >
                    {isAr ? 'تطبيق' : 'Apply'}
                  </button>
                  <button
                    type="button"
                    aria-label={isAr ? 'تعديل ملف الشاشة' : 'Edit display profile'}
                    onClick={() => {
                      setEditingProfileId(p.id);
                      setProfileName(p.name);
                      setCal(p.calibration);
                    }}
                    className="text-[var(--text-secondary)] hover:text-[var(--accent-ink)] cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label={isAr ? 'حذف ملف الشاشة' : 'Delete display profile'}
                    onClick={async () => {
                      await studioFetch(`/api/displays/profiles/${p.id}`, { method: 'DELETE' });
                      load();
                    }}
                    className="text-[var(--text-secondary)] hover:text-[var(--semantic-danger)] cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Hardware Device Profiles (#48) */}
        <div className="studio-surface rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold flex items-center gap-2">
              <Cpu className="w-4 h-4 text-[var(--accent-ink)]" />
              <span>{isAr ? 'ملفات الأجهزة الصوتية والمرئية' : 'Hardware Device Profiles'}</span>
            </h3>
            <button
              type="button"
              onClick={probeHostDevices}
              className="studio-btn-secondary px-2 py-1 rounded-lg text-[11px] inline-flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" /> {isAr ? 'فحص الأجهزة' : 'Probe Host'}
            </button>
          </div>
          {hwNotice && (
            <div
              data-testid="device-profile-notice"
              className={`px-3 py-1.5 rounded-lg text-xs font-medium ${
                hwNotice.isError
                  ? 'bg-[var(--semantic-danger)]/15 text-[var(--semantic-danger)]'
                  : 'bg-[var(--accent-tint)] text-[var(--accent-ink)]'
              }`}
            >
              {hwNotice.text}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input
              data-testid="device-profile-name-input"
              value={devName}
              onChange={(e) => setDevName(e.target.value)}
              placeholder={isAr ? 'اسم الجهاز...' : 'Device profile name...'}
              className="bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-lg px-3 py-1.5 text-xs"
            />
            <select
              data-testid="device-profile-kind-select"
              value={devKind}
              onChange={(e) => setDevKind(e.target.value as typeof devKind)}
              className="bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-lg px-2 py-1.5 text-xs"
            >
              <option value="audio_input">{isAr ? 'دخل صوت' : 'Audio In'}</option>
              <option value="audio_output">{isAr ? 'خرج صوت' : 'Audio Out'}</option>
              <option value="camera">{isAr ? 'كاميرا' : 'Camera'}</option>
              <option value="display">{isAr ? 'شاشة' : 'Display'}</option>
            </select>
            <input
              data-testid="device-profile-label-input"
              value={devLabel}
              onChange={(e) => setDevLabel(e.target.value)}
              placeholder={isAr ? 'معرّف/اسم العتاد...' : 'Hardware label (e.g. USB Audio CODEC)'}
              className="bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-lg px-3 py-1.5 text-xs"
            />
            <div className="flex gap-1.5">
              <input
                data-testid="device-profile-setting-input"
                value={devSettingNote}
                onChange={(e) => setDevSettingNote(e.target.value)}
                placeholder={isAr ? 'الإعداد (48kHz...)' : 'Preset (48kHz / 1080p)'}
                className="flex-1 bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-lg px-2.5 py-1.5 text-xs"
              />
              {editingDevId !== null && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingDevId(null);
                    setDevName('');
                    setDevLabel('');
                  }}
                  className="studio-btn-secondary px-2 py-1.5 rounded-lg text-xs cursor-pointer"
                  aria-label={isAr ? 'إلغاء التعديل' : 'Cancel edit'}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                data-testid="device-profile-save-btn"
                type="button"
                onClick={handleSaveDevice}
                className="studio-btn-secondary px-3 py-1.5 rounded-lg text-xs cursor-pointer"
              >
                {editingDevId !== null ? (isAr ? 'تحديث' : 'Update') : isAr ? 'إضافة' : 'Add'}
              </button>
            </div>
          </div>
          <div className="space-y-1.5">
            {devices.map((d) => {
              let preset = '';
              try {
                preset = String(JSON.parse(d.settings_json || '{}')?.preset || '');
              } catch {
                preset = '';
              }
              const hostMatched =
                d.device_label &&
                detectedHostLabels?.some((lbl) => lbl.toLowerCase().includes(d.device_label.toLowerCase()));
              return (
                <div key={d.id} data-testid={`device-profile-row-${d.id}`} className="studio-well rounded-lg px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold">{d.name}</span>
                      <span className="text-[10px] text-[var(--accent-ink)]">({d.device_kind})</span>
                      {d.is_default === 1 && (
                        <span className="px-1.5 py-0.5 rounded bg-[var(--accent-primary-solid)] text-white text-[10px] font-semibold">
                          {isAr ? 'الافتراضي' : 'Default'}
                        </span>
                      )}
                      {d.device_label && (
                        <span className="text-[10px] text-[var(--text-secondary)]">
                          · {d.device_label} ({hostMatched ? (isAr ? 'متصل' : 'Connected') : isAr ? 'غير مكتشف على هذا الجهاز' : 'Not detected on host'})
                        </span>
                      )}
                    </div>
                    {preset && <div className="text-[10px] text-[var(--text-secondary)]">{preset}</div>}
                  </div>
                  <div className="flex items-center gap-1.5">
                    {d.is_default !== 1 && (
                      <button
                        type="button"
                        data-testid={`device-set-default-btn-${d.id}`}
                        aria-label={isAr ? 'تعيين كافتراضي' : 'Set as default device'}
                        onClick={async () => {
                          await studioFetch(`/api/devices/profiles/${d.id}`, {
                            method: 'PUT',
                            body: JSON.stringify({ isDefault: true }),
                          });
                          load();
                        }}
                        className="studio-btn-secondary px-2 py-0.5 rounded inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Star className="w-3 h-3" /> {isAr ? 'افتراضي' : 'Default'}
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label={isAr ? 'تعديل ملف الجهاز' : 'Edit device profile'}
                      onClick={() => {
                        setEditingDevId(d.id);
                        setDevName(d.name);
                        setDevKind(d.device_kind);
                        setDevLabel(d.device_label || '');
                        setDevSettingNote(preset || '48kHz / Stereo');
                      }}
                      className="text-[var(--text-secondary)] hover:text-[var(--accent-ink)] cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label={isAr ? 'حذف ملف الجهاز' : 'Delete device profile'}
                      onClick={async () => {
                        await studioFetch(`/api/devices/profiles/${d.id}`, { method: 'DELETE' });
                        load();
                      }}
                      className="text-[var(--text-secondary)] hover:text-[var(--semantic-danger)] cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Offline Manifest (#49) & Performance Monitoring (#52) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="studio-surface rounded-2xl p-5 space-y-2 text-xs">
          <h3 className="text-sm font-semibold flex items-center gap-2">
            <HardDrive className="w-4 h-4 text-[var(--accent-ink)]" />
            <span>{isAr ? 'حالة التزامن والمحتوى دون إنترنت' : 'Offline Content Sync Manifest'}</span>
          </h3>
          {manifest && (
            <div className="grid grid-cols-2 gap-2 pt-1 font-mono-tabular">
              <div className="studio-well p-2.5 rounded-lg">Books: {manifest.inventory.books}</div>
              <div className="studio-well p-2.5 rounded-lg">Verses: {manifest.inventory.verses}</div>
              <div className="studio-well p-2.5 rounded-lg">Hymns: {manifest.inventory.hymns}</div>
              <div className="studio-well p-2.5 rounded-lg">Backups: {manifest.localBackupsCount}</div>
              <div className="studio-well p-2.5 rounded-lg col-span-2">
                Integrity: {manifest.databaseIntegrity} · Checksum: {manifest.manifestChecksum}
              </div>
            </div>
          )}
        </div>

        <div data-testid="performance-monitoring-card" className="studio-surface rounded-2xl p-5 space-y-2.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold flex items-center gap-2">
              <Activity className="w-4 h-4 text-[var(--accent-ink)]" />
              <span>{isAr ? 'مراقبة الأداء المباشرة' : 'Performance Monitoring'}</span>
            </h3>
            <div className="flex items-center gap-2">
              <label className="inline-flex items-center gap-1 cursor-pointer">
                <input
                  data-testid="perf-auto-refresh-checkbox"
                  type="checkbox"
                  checked={autoRefreshPerf}
                  onChange={(e) => setAutoRefreshPerf(e.target.checked)}
                />
                <span>{isAr ? 'تحديث تلقائي' : 'Auto 3s'}</span>
              </label>
              <button
                type="button"
                data-testid="perf-refresh-btn"
                onClick={refreshPerfOnly}
                className="studio-btn-secondary px-2 py-1 rounded-lg inline-flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" /> {isAr ? 'تحديث' : 'Refresh'}
              </button>
            </div>
          </div>

          {perfError && (
            <div className="px-3 py-2 rounded-lg bg-[var(--semantic-danger)]/15 text-[var(--semantic-danger)]">
              {perfError}
            </div>
          )}

          {perf && (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-1 font-mono-tabular">
                <div className="studio-well p-2 rounded-lg">CPU: {perf.cpuPercent !== null && perf.cpuPercent !== undefined ? `${perf.cpuPercent}%` : 'Sampling...'}</div>
                <div className="studio-well p-2 rounded-lg">Loop Lag: {perf.eventLoopLagMs ?? 0} ms</div>
                <div className="studio-well p-2 rounded-lg">DB Ping: {perf.dbPingMs} ms</div>
                <div className="studio-well p-2 rounded-lg">RSS / Heap: {perf.rssMb} / {perf.heapUsedMb} MB</div>
                <div className="studio-well p-2 rounded-lg">Free Mem: {perf.freeMemMb ?? '-'} / {perf.totalMemMb ?? '-'} MB</div>
                <div className="studio-well p-2 rounded-lg">
                  API Avg/P95: {perf.apiStats?.avgLatencyMs ?? '-'} / {perf.apiStats?.p95LatencyMs ?? '-'} ms
                </div>
              </div>
              {perf.history && perf.history.length > 0 && (
                <div data-testid="perf-history-list" className="studio-well p-2.5 rounded-lg space-y-1">
                  <div className="text-[11px] font-semibold text-[var(--text-secondary)]">
                    {isAr ? `آخر ${perf.history.length} قراءة:` : `Recent Samples (${perf.history.length})`} · Uptime {perf.uptimeSec}s
                  </div>
                  <div className="flex items-end gap-1 h-8">
                    {perf.history.slice(-12).map((pt, i) => (
                      <div
                        key={i}
                        title={`${pt.timestamp}: RSS ${pt.rssMb}MB, DB ${pt.dbPingMs}ms, Lag ${pt.eventLoopLagMs}ms`}
                        className="flex-1 rounded-t bg-[var(--accent-primary)]/70"
                        style={{
                          height: `${Math.min(100, Math.max(18, Math.round(pt.dbPingMs * 15 + pt.eventLoopLagMs * 4)))}%`,
                        }}
                      />
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
