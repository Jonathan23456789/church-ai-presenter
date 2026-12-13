// © 2026 Jonathan. All Rights Reserved.
import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Edit3,
  Eye,
  EyeOff,
  KeyRound,
  Plus,
  Radio,
  ShieldCheck,
  Sliders,
  Trash2,
  X,
} from 'lucide-react';
import type {
  BroadcastDestination,
  StreamPlatform,
  StudioEncoderSettings,
  StudioFps,
  StudioPreflightResult,
  StudioResolution,
} from '../../shared/studioTypes';
import { PLATFORM_RTMP_DEFAULTS, QUALITY_PRESETS } from '../../shared/studioUtils';
import type { UILanguage } from '../../shared/types';
import { AnimatedModal } from '../ui/MotionPrimitives';

interface StudioDestinationsAndEncoderTabProps {
  lang: UILanguage;
  destinations: BroadcastDestination[];
  encoderSettings: StudioEncoderSettings;
  preflight: StudioPreflightResult | null;
  canManageDestinations: boolean;
  canControlBroadcast: boolean;
  onRunPreflight: () => Promise<void>;
  onCreateDestination: (payload: {
    name: string;
    platform: StreamPlatform;
    rtmp_url: string;
    stream_key: string;
    enabled: boolean;
    bitrate_kbps: number;
    resolution: StudioResolution;
    fps: StudioFps;
  }) => Promise<void>;
  onUpdateDestination: (
    id: number,
    payload: Partial<{
      name: string;
      platform: StreamPlatform;
      rtmp_url: string;
      stream_key: string;
      enabled: boolean;
      bitrate_kbps: number;
      resolution: StudioResolution;
      fps: StudioFps;
    }>
  ) => Promise<void>;
  onDeleteDestination: (id: number) => Promise<void>;
  onSaveEncoderSettings: (next: StudioEncoderSettings) => Promise<void>;
}

export const StudioDestinationsAndEncoderTab: React.FC<StudioDestinationsAndEncoderTabProps> = ({
  lang,
  destinations,
  encoderSettings,
  preflight,
  canManageDestinations,
  canControlBroadcast,
  onRunPreflight,
  onCreateDestination,
  onUpdateDestination,
  onDeleteDestination,
  onSaveEncoderSettings,
}) => {
  const isAr = lang === 'ar';
  const [modalOpen, setModalOpen] = useState(false);
  const [editingDest, setEditingDest] = useState<BroadcastDestination | null>(null);
  const [platform, setPlatform] = useState<StreamPlatform>('youtube');
  const [name, setName] = useState('');
  const [rtmpUrl, setRtmpUrl] = useState(PLATFORM_RTMP_DEFAULTS.youtube.defaultUrl);
  const [streamKey, setStreamKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [bitrateKbps, setBitrateKbps] = useState(3000);
  const [resolution, setResolution] = useState<StudioResolution>('1280x720');
  const [fps, setFps] = useState<StudioFps>(30);
  const [destError, setDestError] = useState('');
  const [savingDest, setSavingDest] = useState(false);

  const [draftEncoder, setDraftEncoder] = useState<StudioEncoderSettings>(encoderSettings);
  const [savingEnc, setSavingEnc] = useState(false);

  React.useEffect(() => {
    setDraftEncoder(encoderSettings);
  }, [encoderSettings]);

  const openAddModal = () => {
    setEditingDest(null);
    setPlatform('youtube');
    setName('YouTube Church Channel');
    setRtmpUrl(PLATFORM_RTMP_DEFAULTS.youtube.defaultUrl);
    setStreamKey('');
    setShowKey(false);
    setBitrateKbps(encoderSettings.videoBitrateKbps);
    setResolution(encoderSettings.resolution);
    setFps(encoderSettings.fps);
    setDestError('');
    setModalOpen(true);
  };

  const openEditModal = (dest: BroadcastDestination) => {
    setEditingDest(dest);
    setPlatform(dest.platform);
    setName(dest.name);
    setRtmpUrl(dest.rtmp_url);
    setStreamKey('');
    setShowKey(false);
    setBitrateKbps(dest.bitrate_kbps);
    setResolution(dest.resolution);
    setFps(dest.fps);
    setDestError('');
    setModalOpen(true);
  };

  const handlePlatformChange = (nextPlatform: StreamPlatform) => {
    setPlatform(nextPlatform);
    if (!editingDest) {
      setRtmpUrl(PLATFORM_RTMP_DEFAULTS[nextPlatform].defaultUrl);
      setName(PLATFORM_RTMP_DEFAULTS[nextPlatform].name);
    }
  };

  const handleSubmitDest = async (e: React.FormEvent) => {
    e.preventDefault();
    setDestError('');
    setSavingDest(true);
    try {
      if (editingDest) {
        await onUpdateDestination(editingDest.id, {
          name: name.trim(),
          platform,
          rtmp_url: rtmpUrl.trim(),
          ...(streamKey.trim() ? { stream_key: streamKey.trim() } : {}),
          bitrate_kbps: bitrateKbps,
          resolution,
          fps,
        });
      } else {
        await onCreateDestination({
          name: name.trim(),
          platform,
          rtmp_url: rtmpUrl.trim(),
          stream_key: streamKey.trim(),
          enabled: true,
          bitrate_kbps: bitrateKbps,
          resolution,
          fps,
        });
      }
      setModalOpen(false);
    } catch (err) {
      setDestError((err as Error).message);
    } finally {
      setSavingDest(false);
    }
  };

  const handlePresetSelect = (preset: StudioEncoderSettings['qualityPreset']) => {
    if (preset === 'custom') {
      setDraftEncoder((prev) => ({ ...prev, qualityPreset: 'custom' }));
      return;
    }
    const spec = QUALITY_PRESETS[preset];
    setDraftEncoder((prev) => ({
      ...prev,
      qualityPreset: preset,
      resolution: spec.resolution,
      fps: spec.fps,
      videoBitrateKbps: spec.videoBitrateKbps,
      audioBitrateKbps: spec.audioBitrateKbps,
    }));
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
      {/* Left: Streaming Destinations + Pre-Flight Check */}
      <section className="xl:col-span-7 space-y-4">
        <div className="studio-surface rounded-2xl p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] pb-3">
            <div className="flex items-center gap-2">
              <Radio className="w-4 h-4 text-[var(--accent-ink)]" />
              <h3 className="text-sm font-bold text-[var(--text-primary)]">
                {isAr ? 'منصات ووجهات البث المباشر (RTMP / RTMPS)' : 'Live Streaming Destinations (RTMP / RTMPS)'}
              </h3>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onRunPreflight}
                data-testid="studio-preflight-btn"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl studio-btn-secondary text-xs font-semibold whitespace-nowrap cursor-pointer"
              >
                <ShieldCheck className="w-3.5 h-3.5 text-[var(--accent-ink)]" />
                <span>{isAr ? 'فحص الجاهزية' : 'Run Pre-Flight Check'}</span>
              </button>
              <button
                type="button"
                disabled={!canManageDestinations}
                onClick={openAddModal}
                data-testid="studio-add-destination-btn"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl studio-btn-primary text-xs font-semibold whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{isAr ? 'إضافة منصة بث' : 'Add Destination'}</span>
              </button>
            </div>
          </div>

          {/* Destinations List */}
          <div className="space-y-2.5">
            {destinations.length === 0 ? (
              <div className="rounded-xl studio-well p-6 text-center space-y-1.5">
                <p className="text-xs font-semibold text-[var(--text-primary)]">
                  {isAr ? 'لا توجد وجهات بث مضافة بعد.' : 'No streaming destinations configured yet.'}
                </p>
                <p className="text-[11px] text-[var(--text-muted)]">
                  {isAr
                    ? 'أضف YouTube Live أو Facebook Live أو أي رابط RTMP/RTMPS مع تشفير مفتاح البث.'
                    : 'Add YouTube Live, Facebook Live, or custom RTMP/RTMPS with AES-256-GCM encrypted key storage.'}
                </p>
              </div>
            ) : (
              destinations.map((dest) => (
                <div
                  key={dest.id}
                  data-testid={`studio-destination-card-${dest.id}`}
                  className="rounded-xl studio-well p-3.5 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-[var(--text-primary)]">{dest.name}</span>
                      <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[var(--text-secondary)]">
                        {dest.platform}
                      </span>
                      <span
                        className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                          dest.status === 'live'
                            ? 'bg-[var(--semantic-live)] text-white'
                            : dest.status === 'error'
                            ? 'bg-[var(--semantic-danger)]/15 text-[var(--semantic-danger)]'
                            : 'bg-[var(--bg-surface)] text-[var(--text-muted)]'
                        }`}
                      >
                        {dest.status}
                      </span>
                    </div>
                    <div className="text-[11px] font-mono-tabular text-[var(--text-muted)] truncate max-w-md" dir="ltr">
                      {dest.rtmp_url}
                    </div>
                    <div className="flex items-center gap-3 text-[11px] text-[var(--text-secondary)]">
                      <span className="inline-flex items-center gap-1 font-mono-tabular">
                        <KeyRound className="w-3 h-3 text-[var(--accent-sanctuary)]" />
                        {dest.has_stream_key ? dest.stream_key_masked : isAr ? 'بدون مفتاح' : 'No key set'}
                      </span>
                      <span className="font-mono-tabular">
                        {dest.resolution} · {dest.fps}fps · {dest.bitrate_kbps} kbps
                      </span>
                    </div>
                    {dest.last_error && (
                      <p className="text-[11px] text-[var(--semantic-danger)]">{dest.last_error}</p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <label className="inline-flex items-center gap-1.5 text-xs font-medium cursor-pointer">
                      <input
                        type="checkbox"
                        disabled={!canManageDestinations}
                        checked={dest.enabled}
                        onChange={(e) => onUpdateDestination(dest.id, { enabled: e.target.checked })}
                        className="accent-[var(--accent-primary)]"
                      />
                      <span>{dest.enabled ? (isAr ? 'مفعّل' : 'Enabled') : isAr ? 'معطّل' : 'Disabled'}</span>
                    </label>
                    <button
                      type="button"
                      disabled={!canManageDestinations}
                      onClick={() => openEditModal(dest)}
                      aria-label={`Edit ${dest.name}`}
                      className="p-1.5 rounded-lg studio-btn-secondary cursor-pointer disabled:opacity-50"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={!canManageDestinations}
                      onClick={() => onDeleteDestination(dest.id)}
                      aria-label={`Delete ${dest.name}`}
                      className="p-1.5 rounded-lg text-[var(--semantic-danger)] hover:bg-[var(--semantic-danger)]/10 cursor-pointer disabled:opacity-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Pre-Flight Report Box */}
        {preflight && (
          <div
            data-testid="studio-preflight-report"
            className={`rounded-2xl p-4 border space-y-2 ${
              preflight.ready
                ? 'bg-[var(--semantic-success)]/8 border-[var(--semantic-success)]/40'
                : 'bg-[var(--semantic-warning)]/8 border-[var(--semantic-warning)]/40'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {preflight.ready ? (
                  <CheckCircle2 className="w-4 h-4 text-[var(--semantic-success)]" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-[var(--semantic-warning)]" />
                )}
                <span className="text-xs font-bold text-[var(--text-primary)]">
                  {preflight.ready
                    ? isAr
                      ? 'البث جاهز للانطلاق'
                      : 'Broadcast Pre-Flight Ready'
                    : isAr
                    ? 'تنبيهات قبل بدء البث'
                    : 'Pre-Flight Attention Needed'}
                </span>
              </div>
              <span className="text-[11px] font-mono-tabular text-[var(--text-secondary)]">
                FFmpeg: {preflight.ffmpegAvailable ? preflight.ffmpegVersion : 'Unavailable'} · Destinations:{' '}
                {preflight.enabledDestinations}
              </span>
            </div>
            {preflight.issues.length > 0 && (
              <ul className="space-y-1 text-xs">
                {preflight.issues.map((issue, idx) => (
                  <li
                    key={idx}
                    className={
                      issue.severity === 'error'
                        ? 'text-[var(--semantic-danger)] font-medium'
                        : 'text-[var(--semantic-warning)]'
                    }
                  >
                    • {isAr ? issue.messageAr : issue.messageEn}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>

      {/* Right: Quality & Encoder Settings */}
      <section className="xl:col-span-5 studio-surface rounded-2xl p-4 space-y-4">
        <div className="flex items-center gap-2 border-b border-[var(--border-hairline)] pb-3">
          <Sliders className="w-4 h-4 text-[var(--accent-ink)]" />
          <h3 className="text-sm font-bold text-[var(--text-primary)]">
            {isAr ? 'إعدادات الجودة والترميز (Encoder)' : 'Stream Quality & Encoder Settings'}
          </h3>
        </div>

        <div className="space-y-3">
          <div>
            <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
              {isAr ? 'ملف الجودة السريع' : 'Quality Preset'}
            </label>
            <select
              disabled={!canControlBroadcast}
              value={draftEncoder.qualityPreset}
              onChange={(e) => handlePresetSelect(e.target.value as StudioEncoderSettings['qualityPreset'])}
              className="w-full px-3 py-2 rounded-xl studio-well text-xs text-[var(--text-primary)]"
            >
              {(Object.keys(QUALITY_PRESETS) as Array<keyof typeof QUALITY_PRESETS>).map((key) => (
                <option key={key} value={key}>
                  {isAr ? QUALITY_PRESETS[key].labelAr : QUALITY_PRESETS[key].labelEn}
                </option>
              ))}
              <option value="custom">{isAr ? 'مخصص (Custom)' : 'Custom Encoder Settings'}</option>
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                {isAr ? 'الدقة (Resolution)' : 'Resolution'}
              </label>
              <select
                disabled={!canControlBroadcast}
                value={draftEncoder.resolution}
                onChange={(e) =>
                  setDraftEncoder((prev) => ({
                    ...prev,
                    qualityPreset: 'custom',
                    resolution: e.target.value as StudioResolution,
                  }))
                }
                className="w-full px-3 py-2 rounded-xl studio-well text-xs text-[var(--text-primary)]"
              >
                <option value="1280x720">1280×720 (HD 720p)</option>
                <option value="1920x1080">1920×1080 (Full HD 1080p)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                {isAr ? 'معدل الإطارات (FPS)' : 'Frame Rate (FPS)'}
              </label>
              <select
                disabled={!canControlBroadcast}
                value={draftEncoder.fps}
                onChange={(e) =>
                  setDraftEncoder((prev) => ({
                    ...prev,
                    qualityPreset: 'custom',
                    fps: Number(e.target.value) as StudioFps,
                  }))
                }
                className="w-full px-3 py-2 rounded-xl studio-well text-xs text-[var(--text-primary)]"
              >
                <option value={24}>24 fps</option>
                <option value={30}>30 fps</option>
                <option value={60}>60 fps</option>
              </select>
            </div>
          </div>

          <div>
            <div className="flex justify-between text-xs mb-1">
              <span className="font-medium text-[var(--text-secondary)]">
                {isAr ? 'معدل بت الفيديو (Bitrate)' : 'Video Bitrate'}
              </span>
              <span className="font-mono-tabular font-bold text-[var(--text-primary)]">
                {draftEncoder.videoBitrateKbps} kbps
              </span>
            </div>
            <input
              type="range"
              min={800}
              max={8000}
              step={100}
              disabled={!canControlBroadcast}
              value={draftEncoder.videoBitrateKbps}
              onChange={(e) =>
                setDraftEncoder((prev) => ({
                  ...prev,
                  qualityPreset: 'custom',
                  videoBitrateKbps: Number(e.target.value),
                }))
              }
              className="w-full accent-[var(--accent-primary)]"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                {isAr ? 'معدل بت الصوت' : 'Audio Bitrate'}
              </label>
              <select
                disabled={!canControlBroadcast}
                value={draftEncoder.audioBitrateKbps}
                onChange={(e) =>
                  setDraftEncoder((prev) => ({
                    ...prev,
                    audioBitrateKbps: Number(e.target.value) as StudioEncoderSettings['audioBitrateKbps'],
                  }))
                }
                className="w-full px-3 py-2 rounded-xl studio-well text-xs text-[var(--text-primary)]"
              >
                <option value={96}>96 kbps</option>
                <option value={128}>128 kbps</option>
                <option value={192}>192 kbps</option>
                <option value={256}>256 kbps</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                {isAr ? 'فاصل Keyframe' : 'Keyframe Interval'}
              </label>
              <select
                disabled={!canControlBroadcast}
                value={draftEncoder.keyframeIntervalSec}
                onChange={(e) =>
                  setDraftEncoder((prev) => ({
                    ...prev,
                    keyframeIntervalSec: Number(e.target.value),
                  }))
                }
                className="w-full px-3 py-2 rounded-xl studio-well text-xs text-[var(--text-primary)]"
              >
                <option value={1}>1 sec</option>
                <option value={2}>2 sec (Recommended)</option>
                <option value={4}>4 sec</option>
              </select>
            </div>
          </div>

          <div className="space-y-2 pt-1 text-xs text-[var(--text-primary)]">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                disabled={!canControlBroadcast}
                checked={draftEncoder.recordWhileStreaming}
                onChange={(e) =>
                  setDraftEncoder((prev) => ({ ...prev, recordWhileStreaming: e.target.checked }))
                }
                className="accent-[var(--accent-primary)]"
              />
              <span>
                {isAr
                  ? 'حفظ نسخة أرشيف MP4 تلقائياً أثناء البث المباشر'
                  : 'Simultaneously archive MP4 recording while live streaming'}
              </span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                disabled={!canControlBroadcast}
                checked={draftEncoder.lowLatencyMode}
                onChange={(e) =>
                  setDraftEncoder((prev) => ({ ...prev, lowLatencyMode: e.target.checked }))
                }
                className="accent-[var(--accent-primary)]"
              />
              <span>{isAr ? 'وضع التأخير المنخفض (Low Latency)' : 'Low-Latency x264 Tune'}</span>
            </label>
          </div>

          <button
            type="button"
            disabled={!canControlBroadcast || savingEnc}
            onClick={async () => {
              setSavingEnc(true);
              try {
                await onSaveEncoderSettings(draftEncoder);
              } finally {
                setSavingEnc(false);
              }
            }}
            className="w-full py-2.5 rounded-xl studio-btn-primary text-xs font-bold cursor-pointer disabled:opacity-50"
          >
            {savingEnc
              ? isAr
                ? 'جاري الحفظ...'
                : 'Saving...'
              : isAr
              ? 'حفظ إعدادات البث والترميز'
              : 'Save Encoder Settings'}
          </button>
        </div>
      </section>

      {/* Add / Edit Destination Modal */}
      <AnimatedModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        ariaLabel={editingDest ? 'Edit Streaming Destination' : 'Add Streaming Destination'}
      >
        <form onSubmit={handleSubmitDest} className="p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-[var(--border-hairline)] pb-3">
            <h4 className="text-sm font-bold text-[var(--text-primary)]">
              {editingDest
                ? isAr
                  ? 'تعديل منصة البث'
                  : 'Edit Streaming Destination'
                : isAr
                ? 'إضافة منصة بث جديدة'
                : 'Add Streaming Destination'}
            </h4>
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              aria-label="Close modal"
              className="p-1.5 rounded-lg studio-btn-secondary cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                {isAr ? 'المنصة' : 'Platform'}
              </label>
              <select
                value={platform}
                onChange={(e) => handlePlatformChange(e.target.value as StreamPlatform)}
                className="w-full px-3 py-2 rounded-xl studio-well text-xs text-[var(--text-primary)]"
              >
                <option value="youtube">YouTube Live</option>
                <option value="facebook">Facebook Live (RTMPS)</option>
                <option value="custom">{isAr ? 'خادم RTMP / RTMPS مخصص' : 'Custom RTMP / RTMPS'}</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                {isAr ? 'اسم القناة' : 'Destination Label'}
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Church YouTube Channel"
                className="w-full px-3 py-2 rounded-xl studio-well text-xs text-[var(--text-primary)]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              {isAr ? 'رابط خادم البث (RTMP / RTMPS URL)' : 'RTMP / RTMPS Server URL'}
            </label>
            <input
              type="text"
              required
              dir="ltr"
              data-testid="studio-dest-url-input"
              value={rtmpUrl}
              onChange={(e) => setRtmpUrl(e.target.value)}
              placeholder="rtmp://a.rtmp.youtube.com/live2"
              className="w-full px-3 py-2 rounded-xl studio-well text-xs font-mono-tabular text-[var(--text-primary)]"
            />
            <p className="text-[11px] text-[var(--text-muted)] mt-1">
              {isAr ? PLATFORM_RTMP_DEFAULTS[platform].hintAr : PLATFORM_RTMP_DEFAULTS[platform].hintEn}
            </p>
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              {isAr
                ? 'مفتاح البث السري (Stream Key · يُحفظ مشفراً AES-256)'
                : 'Secret Stream Key (Encrypted with AES-256-GCM)'}
            </label>
            <div className="flex items-center gap-2">
              <input
                type={showKey ? 'text' : 'password'}
                dir="ltr"
                required={!editingDest}
                data-testid="studio-dest-key-input"
                value={streamKey}
                onChange={(e) => setStreamKey(e.target.value)}
                placeholder={
                  editingDest
                    ? isAr
                      ? 'اتركه فارغاً للإبقاء على المفتاح الحالي'
                      : 'Leave blank to keep existing encrypted key'
                    : 'xxxx-xxxx-xxxx-xxxx'
                }
                className="flex-1 px-3 py-2 rounded-xl studio-well text-xs font-mono-tabular text-[var(--text-primary)]"
              />
              <button
                type="button"
                onClick={() => setShowKey((v) => !v)}
                aria-label="Toggle stream key visibility"
                className="p-2 rounded-xl studio-btn-secondary cursor-pointer"
              >
                {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {destError && <p className="text-xs text-[var(--semantic-danger)] font-medium">{destError}</p>}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border-hairline)]">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2 rounded-xl studio-btn-secondary text-xs font-medium cursor-pointer"
            >
              {isAr ? 'إلغاء' : 'Cancel'}
            </button>
            <button
              type="submit"
              disabled={savingDest}
              data-testid="studio-dest-save-btn"
              className="px-4 py-2 rounded-xl studio-btn-primary text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              {savingDest ? (isAr ? 'جاري الحفظ...' : 'Saving...') : isAr ? 'حفظ الوجهة' : 'Save Destination'}
            </button>
          </div>
        </form>
      </AnimatedModal>
    </div>
  );
};
