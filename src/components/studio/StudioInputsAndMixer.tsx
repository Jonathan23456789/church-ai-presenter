// © 2026 Jonathan. All Rights Reserved.
import React from 'react';
import {
  Camera,
  Image as ImageIcon,
  Monitor,
  MonitorUp,
  RefreshCw,
  Sliders,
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
import { CollapsiblePanel } from '../ui/MotionPrimitives';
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
      {/* Compact Cameras & Screen Share Matrix */}
      <section className="studio-surface rounded-2xl p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Camera className="w-4 h-4 text-[var(--accent-ink)]" />
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              {isAr ? 'الكاميرات ومصادر الفيديو' : 'Cameras & Video Sources'}
            </h3>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!canManageInputs}
              onClick={onToggleScreenShare}
              className={`inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-xl text-xs font-semibold cursor-pointer disabled:opacity-50 ${
                screenActive ? 'bg-[var(--semantic-danger-solid)] text-white' : 'studio-btn-secondary'
              }`}
            >
              <MonitorUp className="w-3.5 h-3.5" />
              <span>{screenActive ? (isAr ? 'إيقاف مشاركة الشاشة' : 'Stop Screen Share') : isAr ? 'مشاركة الشاشة' : 'Share Screen'}</span>
            </button>
            <button
              type="button"
              onClick={onRefreshDevices}
              className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-xl studio-btn-secondary text-xs font-medium whitespace-nowrap cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>{isAr ? 'تحديث الأجهزة' : 'Refresh Devices'}</span>
            </button>
          </div>
        </div>

        {screenError && <p className="text-xs text-[var(--semantic-warning)]">{screenError}</p>}

        {/* Clean Essential Camera Tiles */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {cameraSlots.map((cam) => (
            <div key={cam.id} className="rounded-xl studio-well p-3.5 space-y-3 border border-[var(--border-hairline)]">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <div
                    className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 border ${
                      cam.active
                        ? 'bg-[var(--semantic-success)]/15 border-[var(--semantic-success)]/40 text-[var(--semantic-success)]'
                        : cam.synthetic
                        ? 'bg-[var(--semantic-warning)]/15 border-[var(--semantic-warning)]/40 text-[var(--semantic-warning)]'
                        : 'bg-[var(--bg-surface)] border-[var(--border-hairline)] text-[var(--accent-ink)]'
                    }`}
                  >
                    <Video className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-[var(--text-primary)] truncate">
                      {isAr ? cam.labelAr : cam.labelEn}
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)]">
                      {cam.active
                        ? isAr
                          ? 'متصل (مباشر)'
                          : 'Connected'
                        : cam.synthetic
                        ? isAr
                          ? 'بث اختباري نشط'
                          : 'Test Feed Active'
                        : isAr
                        ? 'غير متصل'
                        : 'Offline'}
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={!canManageInputs}
                  onClick={() => onToggleCameraSlot(cam.id)}
                  data-testid={`studio-toggle-${cam.id}`}
                  className={`flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-[44px] rounded-xl text-xs font-semibold cursor-pointer disabled:opacity-50 ${
                    cam.active ? 'bg-[var(--semantic-danger-solid)] text-white' : 'studio-btn-primary'
                  }`}
                >
                  {cam.active ? <Square className="w-3.5 h-3.5" /> : <Camera className="w-3.5 h-3.5" />}
                  <span>{cam.active ? (isAr ? 'إيقاف الكاميرا' : 'Disconnect') : isAr ? 'توصيل الكاميرا' : 'Connect'}</span>
                </button>

                <button
                  type="button"
                  disabled={!canManageInputs}
                  onClick={() => onToggleSyntheticCameraSlot(cam.id)}
                  data-testid={`studio-toggle-test-${cam.id}`}
                  className={`inline-flex items-center justify-center gap-1 px-3 py-2 min-h-[44px] rounded-xl text-xs font-medium cursor-pointer disabled:opacity-50 ${
                    cam.synthetic ? 'bg-[var(--accent-secondary-solid)] text-white' : 'studio-btn-secondary'
                  }`}
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{cam.synthetic ? (isAr ? 'إيقاف' : 'Stop Test') : isAr ? 'اختبار' : 'Test'}</span>
                </button>
              </div>
              {cam.error && <p className="text-[11px] text-[var(--semantic-warning)]">{cam.error}</p>}
            </div>
          ))}
        </div>

        {/* Collapsible Hardware Device Routing & Standby Media Sources */}
        <CollapsiblePanel
          title={isAr ? 'اختيار الأجهزة المتقدمة وبوستر/فيديو البث' : 'Hardware Camera Selection & Media Clips'}
          subtitle={isAr ? 'ربط الكاميرات الفيزيائية وبوستر الانتظار ومشغل الفيديو' : 'Assign physical camera devices, standby poster & video playback clip'}
          icon={Sliders}
          testId="studio-advanced-sources-panel"
        >
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {cameraSlots.map((cam) => (
                <div key={`${cam.id}-device`} className="rounded-xl studio-well p-3 space-y-1.5">
                  <label className="block text-[11px] font-semibold text-[var(--text-secondary)]">
                    {isAr ? `جهاز ${cam.labelAr}` : `${cam.labelEn} Device`}
                  </label>
                  <select
                    aria-label={`${cam.labelEn} device`}
                    value={cam.deviceId}
                    onChange={(e) => onSelectCameraDevice(cam.id, e.target.value)}
                    className="w-full px-2.5 py-2 min-h-[40px] rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)]"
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
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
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
                  className="w-full px-2.5 py-2 min-h-[40px] rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)]"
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
                  <Monitor className="w-3.5 h-3.5 text-[var(--accent-ink)]" />
                  <span>{isAr ? 'مشغل فيديو البث' : 'Broadcast Video Input'}</span>
                </div>
                <select
                  aria-label={isAr ? 'اختر فيديو من مكتبة الوسائط' : 'Select Video from Media Library'}
                  value={videoClipUrl}
                  onChange={(e) => onChangeVideoClipUrl(e.target.value)}
                  className="w-full px-2.5 py-2 min-h-[40px] rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)]"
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
          </div>
        </CollapsiblePanel>
      </section>

      {/* Broadcast Audio Mixing Console (Compact Default + Expandable Pro DSP) */}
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
