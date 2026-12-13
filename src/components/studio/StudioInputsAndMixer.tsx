// © 2026 Jonathan. All Rights Reserved.
import React from 'react';
import {
  Camera,
  Image as ImageIcon,
  Monitor,
  MonitorUp,
  RefreshCw,
  Sparkles,
  Square,
  Video,
} from 'lucide-react';
import type {
  AudioChannelKind,
  AudioChannelPresetType,
  AudioChannelState,
  BroadcastAudioPreset,
} from '../../shared/studioTypes';
import type { MediaItem, UILanguage } from '../../shared/types';
import { StudioProAudioMixer } from './StudioProAudioMixer';

export interface CameraSlotState {
  id: 'camera-1' | 'camera-2' | 'camera-3';
  labelEn: string;
  labelAr: string;
  deviceId: string;
  active: boolean;
  synthetic: boolean;
  error: string;
}

interface StudioInputsAndMixerProps {
  lang: UILanguage;
  videoDevices: MediaDeviceInfo[];
  audioDevices: MediaDeviceInfo[];
  cameraSlots: CameraSlotState[];
  screenActive: boolean;
  screenError: string;
  posterUrl: string;
  videoClipUrl: string;
  mediaImages: MediaItem[];
  mediaVideos: MediaItem[];
  audioChannels: AudioChannelState[];
  audioPresets: BroadcastAudioPreset[];
  canManageInputs: boolean;
  onRefreshDevices: () => void;
  onSelectCameraDevice: (camId: CameraSlotState['id'], deviceId: string) => void;
  onToggleCameraSlot: (camId: CameraSlotState['id']) => void;
  onToggleSyntheticCameraSlot: (camId: CameraSlotState['id']) => void;
  onToggleScreenShare: () => void;
  onChangePosterUrl: (url: string) => void;
  onUploadPosterFile: (file: File) => void;
  onChangeVideoClipUrl: (url: string) => void;
  onUpdateAudioChannel: (id: string, patch: Partial<AudioChannelState>) => void;
  onConnectAudioChannelStream: (id: string, deviceId?: string) => void;
  onDisconnectAudioChannelStream: (id: string) => void;
  onAddAudioChannel: (input: { labelEn: string; labelAr: string; kind: AudioChannelKind; deviceId?: string }) => void;
  onRemoveAudioChannel: (id: string) => void;
  onApplyChannelPreset: (id: string, preset: AudioChannelPresetType) => void;
  onLoadMixerPreset: (preset: BroadcastAudioPreset) => void;
  onSaveMixerPreset: (name: string) => Promise<void>;
  onDeleteMixerPreset: (id: number) => Promise<void>;
  onMuteAllInputs: () => void;
  onResetMixer: () => void;
  onResetClipIndicators: () => void;
  onPlayAudioTestTone: (id: string) => void;
}

export const StudioInputsAndMixer: React.FC<StudioInputsAndMixerProps> = ({
  lang,
  videoDevices,
  audioDevices,
  cameraSlots,
  screenActive,
  screenError,
  posterUrl,
  videoClipUrl,
  mediaImages,
  mediaVideos,
  audioChannels,
  audioPresets,
  canManageInputs,
  onRefreshDevices,
  onSelectCameraDevice,
  onToggleCameraSlot,
  onToggleSyntheticCameraSlot,
  onToggleScreenShare,
  onChangePosterUrl,
  onUploadPosterFile,
  onChangeVideoClipUrl,
  onUpdateAudioChannel,
  onConnectAudioChannelStream,
  onDisconnectAudioChannelStream,
  onAddAudioChannel,
  onRemoveAudioChannel,
  onApplyChannelPreset,
  onLoadMixerPreset,
  onSaveMixerPreset,
  onDeleteMixerPreset,
  onMuteAllInputs,
  onResetMixer,
  onResetClipIndicators,
  onPlayAudioTestTone,
}) => {
  const isAr = lang === 'ar';

  return (
    <div className="space-y-4">
      {/* Multi-Camera & Media Video Inputs */}
      <section className="studio-surface rounded-2xl p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Camera className="w-4 h-4 text-[var(--accent-ink)]" />
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              {isAr ? 'مداخل الكاميرات المتعددة ومصادر الفيديو' : 'Multi-Camera & Video Input Matrix'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onRefreshDevices}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg studio-btn-secondary text-xs font-medium whitespace-nowrap cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>{isAr ? 'تحديث الأجهزة' : 'Refresh Devices'}</span>
          </button>
        </div>

        {/* 3 Independent Camera Slots */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
          {cameraSlots.map((cam) => (
            <div key={cam.id} className="rounded-xl studio-well p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Video className="w-4 h-4 text-[var(--accent-ink)]" />
                  <span className="text-xs font-bold text-[var(--text-primary)]">
                    {isAr ? cam.labelAr : cam.labelEn}
                  </span>
                </div>
                <span
                  className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${
                    cam.active
                      ? 'bg-[var(--semantic-success)]/15 text-[var(--semantic-success)]'
                      : cam.synthetic
                      ? 'bg-[var(--semantic-warning)]/15 text-[var(--semantic-warning)]'
                      : 'bg-[var(--bg-surface)] text-[var(--text-muted)]'
                  }`}
                >
                  {cam.active
                    ? isAr
                      ? 'متصل (حقيقي)'
                      : 'Live Hardware'
                    : cam.synthetic
                    ? isAr
                      ? 'بث اختباري'
                      : 'Test Feed'
                    : isAr
                    ? 'متوقف'
                    : 'Offline'}
                </span>
              </div>

              <select
                aria-label={`${cam.labelEn} device`}
                value={cam.deviceId}
                onChange={(e) => onSelectCameraDevice(cam.id, e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)]"
              >
                {videoDevices.length === 0 ? (
                  <option value="">{isAr ? 'الكاميرا الافتراضية' : 'Default System Camera'}</option>
                ) : (
                  videoDevices.map((d, idx) => (
                    <option key={d.deviceId || idx} value={d.deviceId}>
                      {d.label || `${isAr ? 'كاميرا' : 'Camera'} ${idx + 1}`}
                    </option>
                  ))
                )}
              </select>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  disabled={!canManageInputs}
                  onClick={() => onToggleCameraSlot(cam.id)}
                  data-testid={`studio-toggle-${cam.id}`}
                  className={`flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50 ${
                    cam.active ? 'bg-[var(--semantic-danger)] text-white' : 'studio-btn-primary'
                  }`}
                >
                  {cam.active ? <Square className="w-3 h-3" /> : <Camera className="w-3 h-3" />}
                  <span>{cam.active ? (isAr ? 'إيقاف' : 'Stop') : isAr ? 'تشغيل' : 'Start'}</span>
                </button>

                <button
                  type="button"
                  disabled={!canManageInputs}
                  onClick={() => onToggleSyntheticCameraSlot(cam.id)}
                  data-testid={`studio-toggle-test-${cam.id}`}
                  className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg studio-btn-secondary text-xs font-medium cursor-pointer disabled:opacity-50"
                >
                  <Sparkles className="w-3 h-3 text-[var(--accent-sanctuary)]" />
                  <span>{cam.synthetic ? (isAr ? 'إيقاف الاختبار' : 'Stop Test') : isAr ? 'اختبار' : 'Test Feed'}</span>
                </button>
              </div>
              {cam.error && <p className="text-[11px] text-[var(--semantic-warning)]">{cam.error}</p>}
            </div>
          ))}
        </div>

        {/* Screen Capture, Standby Poster & Video Player */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
          <div className="rounded-xl studio-well p-3 flex flex-col justify-between gap-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <MonitorUp className="w-4 h-4 text-[var(--accent-ink)] shrink-0" />
                <span className="text-xs font-bold text-[var(--text-primary)]">
                  {isAr ? 'مشاركة شاشة / نافذة' : 'Screen / Window Capture'}
                </span>
              </div>
              <button
                type="button"
                disabled={!canManageInputs}
                onClick={onToggleScreenShare}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50 ${
                  screenActive ? 'bg-[var(--semantic-danger)] text-white' : 'studio-btn-secondary'
                }`}
              >
                <Monitor className="w-3.5 h-3.5" />
                <span>{screenActive ? (isAr ? 'إيقاف' : 'Stop Share') : isAr ? 'مشاركة' : 'Share Screen'}</span>
              </button>
            </div>
            {screenError && <p className="text-[11px] text-[var(--semantic-warning)]">{screenError}</p>}
          </div>

          <div className="rounded-xl studio-well p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--text-primary)]">
                <ImageIcon className="w-3.5 h-3.5 text-[var(--accent-ink)]" />
                <span>{isAr ? 'بوستر الانتظار / صورة' : 'Standby Poster Image'}</span>
              </span>
              <label className="text-[11px] font-semibold text-[var(--accent-ink)] cursor-pointer hover:underline">
                {isAr ? 'رفع صورة' : 'Upload'}
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  disabled={!canManageInputs}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) onUploadPosterFile(f);
                  }}
                />
              </label>
            </div>
            <select
              aria-label={isAr ? 'اختر صورة من مكتبة الوسائط' : 'Select Poster from Media Library'}
              value={posterUrl}
              onChange={(e) => onChangePosterUrl(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)]"
            >
              <option value="">{isAr ? 'افتراضي (تدرج الكنيسة)' : 'Default Sanctuary Backdrop'}</option>
              {mediaImages.map((img) => (
                <option key={img.id} value={img.playable_url}>
                  {img.title}
                </option>
              ))}
            </select>
          </div>

          <div className="rounded-xl studio-well p-3 space-y-2">
            <div className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--text-primary)]">
              <Video className="w-3.5 h-3.5 text-[var(--accent-ink)]" />
              <span>{isAr ? 'مشغل فيديو البث' : 'Broadcast Video Input'}</span>
            </div>
            <select
              aria-label={isAr ? 'اختر فيديو من مكتبة الوسائط' : 'Select Video from Media Library'}
              value={videoClipUrl}
              onChange={(e) => onChangeVideoClipUrl(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)]"
            >
              <option value="">{isAr ? 'بدون فيديو محدد' : 'No video selected'}</option>
              {mediaVideos.map((vid) => (
                <option key={vid.id} value={vid.playable_url}>
                  {vid.title}
                </option>
              ))}
            </select>
          </div>
        </div>
      </section>

      {/* Pro Broadcast Audio Mixing Console */}
      <StudioProAudioMixer
        lang={lang}
        channels={audioChannels}
        presets={audioPresets}
        audioDevices={audioDevices}
        canManageInputs={canManageInputs}
        onUpdateChannel={onUpdateAudioChannel}
        onConnectChannelStream={onConnectAudioChannelStream}
        onDisconnectChannelStream={onDisconnectAudioChannelStream}
        onAddChannel={onAddAudioChannel}
        onRemoveChannel={onRemoveAudioChannel}
        onApplyChannelPreset={onApplyChannelPreset}
        onLoadMixerPreset={onLoadMixerPreset}
        onSaveMixerPreset={onSaveMixerPreset}
        onDeleteMixerPreset={onDeleteMixerPreset}
        onMuteAllInputs={onMuteAllInputs}
        onResetMixer={onResetMixer}
        onResetClipIndicators={onResetClipIndicators}
        onPlayTestTone={onPlayAudioTestTone}
      />
    </div>
  );
};
