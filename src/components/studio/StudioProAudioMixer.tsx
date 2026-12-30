// © 2026 Jonathan. All Rights Reserved.
import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Headphones,
  Mic,
  MicOff,
  Plus,
  Power,
  RotateCcw,
  Save,
  Sliders,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  AudioChannelKind,
  AudioChannelPresetType,
  AudioChannelState,
  BroadcastAudioPreset,
} from '../../shared/studioTypes';
import { applyAudioChannelPreset, clampPan } from '../../shared/studioUtils';
import type { UILanguage } from '../../shared/types';

interface StudioProAudioMixerProps {
  lang: UILanguage;
  channels: AudioChannelState[];
  presets: BroadcastAudioPreset[];
  audioDevices: MediaDeviceInfo[];
  canManageInputs: boolean;
  onUpdateChannel: (id: string, patch: Partial<AudioChannelState>) => void;
  onConnectChannelStream: (id: string, deviceId?: string) => void;
  onDisconnectChannelStream: (id: string) => void;
  onAddChannel: (input: { labelEn: string; labelAr: string; kind: AudioChannelKind; deviceId?: string }) => void;
  onRemoveChannel: (id: string) => void;
  onApplyChannelPreset: (id: string, preset: AudioChannelPresetType) => void;
  onLoadMixerPreset: (preset: BroadcastAudioPreset) => void;
  onSaveMixerPreset: (name: string) => Promise<void>;
  onDeleteMixerPreset: (id: number) => Promise<void>;
  onMuteAllInputs: () => void;
  onResetMixer: () => void;
  onResetClipIndicators: () => void;
  onPlayTestTone: (id: string) => void;
}

export const StudioProAudioMixer: React.FC<StudioProAudioMixerProps> = ({
  lang,
  channels,
  presets,
  audioDevices,
  canManageInputs,
  onUpdateChannel,
  onConnectChannelStream,
  onDisconnectChannelStream,
  onAddChannel,
  onRemoveChannel,
  onApplyChannelPreset,
  onLoadMixerPreset,
  onSaveMixerPreset,
  onDeleteMixerPreset,
  onMuteAllInputs,
  onResetMixer,
  onResetClipIndicators,
  onPlayTestTone,
}) => {
  const isAr = lang === 'ar';
  const [showAdvancedMixer, setShowAdvancedMixer] = useState(false);
  const [expandedChannelId, setExpandedChannelId] = useState<string | null>(null);
  const [presetNameInput, setPresetNameInput] = useState('');
  const [showPresetForm, setShowPresetForm] = useState(false);
  const [showAddChannel, setShowAddChannel] = useState(false);
  const [newChannelLabel, setNewChannelLabel] = useState('');
  const [newChannelKind, setNewChannelKind] = useState<AudioChannelKind>('mic');
  const [newChannelDeviceId, setNewChannelDeviceId] = useState('');
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);

  const clippingChannels = useMemo(
    () => channels.filter((c) => c.clipping && c.enabled && !c.muted),
    [channels]
  );

  const masterChannel = channels.find((c) => c.kind === 'master' || c.id === 'master');
  const inputChannels = channels.filter((c) => c.kind !== 'master' && c.id !== 'master');

  const dbToPct = (db: number) => Math.max(0, Math.min(100, ((db + 60) / 60) * 100));

  const formatGainDb = (gain: number) => {
    if (gain <= 0.005) return '-∞ dB';
    const db = 20 * Math.log10(gain);
    return `${db >= 0 ? '+' : ''}${db.toFixed(1)} dB`;
  };

  const renderChannelStrip = (ch: AudioChannelState) => {
    const isMaster = ch.kind === 'master' || ch.id === 'master';
    const pct = ch.muted || !ch.enabled ? 0 : dbToPct(ch.levelDb);
    const peakPct = ch.muted || !ch.enabled ? 0 : dbToPct(ch.peakDb);
    const isExpanded = expandedChannelId === ch.id;
    const isStreamBindable = ch.kind === 'mic' || ch.kind === 'external' || ch.kind === 'aux';

    return (
      <div
        key={ch.id}
        data-testid={`pro-audio-channel-${ch.id}`}
        className={`flex flex-col justify-between rounded-xl border p-2.5 min-w-[152px] w-[160px] shrink-0 transition-colors ${
          isMaster
            ? 'bg-[var(--accent-tint)]/55 border-[var(--accent-primary)]/60 shadow-[var(--shadow-sm)]'
            : !ch.enabled
            ? 'bg-[var(--bg-surface-subtle)]/50 border-[var(--border-hairline)] opacity-65'
            : ch.clipping
            ? 'bg-[var(--semantic-danger)]/8 border-[var(--semantic-danger)]/70'
            : 'bg-[var(--bg-surface-subtle)] border-[var(--border-hairline)]'
        }`}
      >
        {/* Top Channel Header */}
        <div className="space-y-1.5 border-b border-[var(--border-hairline)] pb-2">
          <div className="flex items-center justify-between gap-1">
            <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-[var(--bg-surface)] text-[var(--text-muted)]">
              {ch.kind === 'external'
                ? 'EXT'
                : ch.kind === 'presentation'
                ? 'SLIDE'
                : ch.kind.toUpperCase()}
            </span>
            <div className="flex items-center gap-1">
              {ch.clipping && (
                <span
                  data-testid={`audio-clip-badge-${ch.id}`}
                  className="text-[9px] font-extrabold px-1.5 py-0.5 rounded bg-[var(--semantic-danger)] text-white"
                >
                  CLIP
                </span>
              )}
              <button
                type="button"
                disabled={!canManageInputs || isMaster}
                onClick={() => onUpdateChannel(ch.id, { enabled: !ch.enabled })}
                title={ch.enabled ? (isAr ? 'تعطيل القناة' : 'Disable Channel') : isAr ? 'تفعيل القناة' : 'Enable Channel'}
                className={`p-1 rounded cursor-pointer disabled:opacity-40 ${
                  ch.enabled ? 'text-[var(--semantic-success)]' : 'text-[var(--text-muted)]'
                }`}
              >
                <Power className="w-3 h-3" />
              </button>
            </div>
          </div>

          <div className="text-xs font-bold text-[var(--text-primary)] truncate" title={isAr ? ch.labelAr : ch.labelEn}>
            {isAr ? ch.labelAr : ch.labelEn}
          </div>

          <div className="flex items-center justify-between gap-1 text-[10px]">
            <span className="inline-flex items-center gap-1 text-[var(--text-muted)]">
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  ch.connected
                    ? 'bg-[var(--semantic-success)]'
                    : isStreamBindable
                    ? 'bg-[var(--semantic-warning)]'
                    : 'bg-[var(--text-muted)]'
                }`}
              />
              {ch.connected ? (isAr ? 'متصل' : 'Connected') : isStreamBindable ? (isAr ? 'جاهز' : 'Standby') : isAr ? 'داخلي' : 'Internal'}
            </span>
            <span className="font-mono-tabular text-[var(--text-secondary)]">
              {ch.levelDb <= -59 ? '-∞' : `${ch.levelDb.toFixed(0)}dB`}
            </span>
          </div>
        </div>

        {/* Vertical Fader + VU Meter Core */}
        <div className="flex items-center justify-center gap-3 py-3">
          <div className="flex flex-col items-center gap-1.5">
            <div className="h-32 w-9 flex items-center justify-center bg-[var(--bg-surface)] rounded-lg border border-[var(--border-hairline)]">
              <input
                type="range"
                aria-label={`${ch.labelEn} fader`}
                data-testid={`audio-fader-${ch.id}`}
                min={0}
                max={2}
                step={0.02}
                disabled={!canManageInputs}
                value={ch.gain}
                onChange={(e) => onUpdateChannel(ch.id, { gain: Number(e.target.value) })}
                style={{ writingMode: 'vertical-lr', direction: 'rtl' }}
                className="h-28 w-4 accent-[var(--accent-primary)] cursor-pointer"
              />
            </div>
            <span className="text-[10px] font-mono-tabular font-semibold text-[var(--text-secondary)]">
              {Math.round(ch.gain * 100)}%
            </span>
            {showAdvancedMixer && (
              <span className="text-[9px] font-mono-tabular text-[var(--text-muted)]">
                {formatGainDb(ch.gain)}
              </span>
            )}
          </div>

          <div className="flex flex-col items-center gap-1.5">
            <div className="relative h-32 w-3.5 rounded-md bg-[var(--bg-monitor)] border border-[var(--border-hairline)] overflow-hidden flex flex-col justify-end">
              <div
                className="w-full transition-[height] duration-75"
                style={{
                  height: `${pct}%`,
                  background:
                    pct > 86
                      ? 'var(--semantic-danger)'
                      : pct > 66
                      ? 'var(--accent-orange)'
                      : 'var(--accent-turquoise)',
                }}
              />
              {!ch.muted && peakPct > 3 && (
                <div
                  className="absolute left-0 right-0 h-0.5 bg-[#F2F7FB]"
                  style={{ bottom: `${Math.min(98, peakPct)}%` }}
                />
              )}
            </div>
            <span className="text-[9px] font-mono-tabular text-[var(--text-muted)]">VU</span>
          </div>
        </div>

        {/* Pan Slider (Advanced Mode only, non-master) */}
        {showAdvancedMixer && !isMaster && (
          <div className="space-y-1 pb-2 border-b border-[var(--border-hairline)]">
            <div className="flex items-center justify-between text-[9px] font-mono-tabular text-[var(--text-muted)]">
              <span>L</span>
              <span>
                {Math.abs(ch.pan) < 0.05
                  ? 'C'
                  : ch.pan < 0
                  ? `L${Math.round(Math.abs(ch.pan) * 100)}`
                  : `R${Math.round(ch.pan * 100)}`}
              </span>
              <span>R</span>
            </div>
            <input
              type="range"
              aria-label={`${ch.labelEn} pan`}
              data-testid={`audio-pan-${ch.id}`}
              min={-1}
              max={1}
              step={0.05}
              disabled={!canManageInputs}
              value={ch.pan}
              onChange={(e) => onUpdateChannel(ch.id, { pan: clampPan(Number(e.target.value)) })}
              className="w-full accent-[var(--accent-secondary)] cursor-pointer"
            />
          </div>
        )}

        {/* Essential Controls + Expandable DSP Row */}
        <div className="pt-2 space-y-1.5">
          {showAdvancedMixer ? (
            <div className="grid grid-cols-4 gap-1">
              <button
                type="button"
                disabled={!canManageInputs}
                data-testid={`audio-mute-${ch.id}`}
                aria-pressed={ch.muted}
                aria-label={
                  ch.muted
                    ? isAr
                      ? `إلغاء كتم ${ch.labelAr}`
                      : `Unmute ${ch.labelEn}`
                    : isAr
                    ? `كتم ${ch.labelAr}`
                    : `Mute ${ch.labelEn}`
                }
                onClick={() => onUpdateChannel(ch.id, { muted: !ch.muted })}
                title={isAr ? 'كتم' : 'Mute'}
                className={`min-h-[34px] rounded-md text-[11px] font-bold flex items-center justify-center cursor-pointer disabled:opacity-50 ${
                  ch.muted ? 'bg-[var(--semantic-danger-solid)] text-white' : 'studio-btn-secondary'
                }`}
              >
                {ch.muted ? <VolumeX className="w-3 h-3" /> : 'M'}
              </button>

              {!isMaster ? (
                <button
                  type="button"
                  disabled={!canManageInputs}
                  data-testid={`audio-solo-${ch.id}`}
                  aria-pressed={ch.solo}
                  aria-label={
                    isAr
                      ? `استماع منفرد ${ch.labelAr}`
                      : `Solo ${ch.labelEn}`
                  }
                  onClick={() => onUpdateChannel(ch.id, { solo: !ch.solo })}
                  title={isAr ? 'استماع منفرد' : 'Solo'}
                  className={`min-h-[34px] rounded-md text-[11px] font-bold cursor-pointer disabled:opacity-50 ${
                    ch.solo ? 'bg-[var(--accent-sanctuary)] text-white' : 'studio-btn-secondary'
                  }`}
                >
                  S
                </button>
              ) : (
                <span className="min-h-[34px] flex items-center justify-center rounded-md text-[10px] font-bold text-[var(--accent-ink)] bg-[var(--bg-surface)]">
                  OUT
                </span>
              )}

              <button
                type="button"
                disabled={!canManageInputs}
                data-testid={`audio-monitor-${ch.id}`}
                aria-pressed={ch.monitorEnabled}
                aria-label={
                  isAr
                    ? `سماعة المراقبة ${ch.labelAr}`
                    : `Headphone Monitor ${ch.labelEn}`
                }
                onClick={() => onUpdateChannel(ch.id, { monitorEnabled: !ch.monitorEnabled })}
                title={isAr ? 'سماعة المراقبة' : 'Headphone Monitor'}
                className={`min-h-[34px] rounded-md flex items-center justify-center cursor-pointer disabled:opacity-50 ${
                  ch.monitorEnabled ? 'bg-[var(--accent-primary)] text-white' : 'studio-btn-secondary'
                }`}
              >
                <Headphones className="w-3 h-3" />
              </button>

              <button
                type="button"
                data-testid={`audio-dsp-toggle-${ch.id}`}
                aria-expanded={isExpanded}
                aria-label={
                  isAr
                    ? `إعدادات المعالجة DSP ${ch.labelAr}`
                    : `Channel DSP & Input ${ch.labelEn}`
                }
                onClick={() => setExpandedChannelId(isExpanded ? null : ch.id)}
                title={isAr ? 'إعدادات المعالجة DSP' : 'Channel DSP & Input'}
                className={`min-h-[34px] rounded-md flex items-center justify-center cursor-pointer ${
                  isExpanded ? 'bg-[var(--accent-secondary-solid)] text-white' : 'studio-btn-secondary'
                }`}
              >
                <Sliders className="w-3 h-3" />
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={!canManageInputs}
                data-testid={`audio-mute-${ch.id}`}
                aria-pressed={ch.muted}
                onClick={() => onUpdateChannel(ch.id, { muted: !ch.muted })}
                className={`flex-1 min-h-[38px] rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50 ${
                  ch.muted ? 'bg-[var(--semantic-danger-solid)] text-white' : 'studio-btn-secondary'
                }`}
              >
                <VolumeX className="w-3.5 h-3.5" />
                <span>{ch.muted ? (isAr ? 'مكتوم' : 'Muted') : isAr ? 'كتم' : 'Mute'}</span>
              </button>
              <button
                type="button"
                data-testid={`audio-dsp-toggle-${ch.id}`}
                aria-expanded={isExpanded}
                aria-label={
                  isAr
                    ? `معالجة DSP ${ch.labelAr}`
                    : `DSP settings for ${ch.labelEn}`
                }
                onClick={() => {
                  setShowAdvancedMixer(true);
                  setExpandedChannelId(ch.id);
                }}
                title={isAr ? 'معالجة DSP' : 'DSP'}
                className="min-h-[38px] px-2.5 rounded-lg studio-btn-secondary inline-flex items-center justify-center cursor-pointer"
              >
                <Sliders className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <div className="flex items-center gap-1">
            {isStreamBindable && (
              <button
                type="button"
                disabled={!canManageInputs}
                data-testid={`audio-connect-${ch.id}`}
                aria-pressed={ch.connected}
                onClick={() =>
                  ch.connected
                    ? onDisconnectChannelStream(ch.id)
                    : onConnectChannelStream(ch.id, ch.deviceId)
                }
                className={`flex-1 inline-flex items-center justify-center gap-1 min-h-[36px] px-2 rounded-lg text-[11px] font-semibold cursor-pointer disabled:opacity-50 ${
                  ch.connected ? 'bg-[#0B6E6A] hover:bg-[#095A57] text-white' : 'studio-btn-secondary'
                }`}
              >
                {ch.connected ? <Mic className="w-3 h-3" /> : <MicOff className="w-3 h-3" />}
                <span>{ch.connected ? (isAr ? 'متصل' : 'Live') : isAr ? 'توصيل' : 'Connect'}</span>
              </button>
            )}
            {showAdvancedMixer && (
              <button
                type="button"
                data-testid={`audio-tone-${ch.id}`}
                onClick={() => onPlayTestTone(ch.id)}
                className="px-2 min-h-[36px] rounded-lg studio-btn-secondary text-[10px] font-medium cursor-pointer"
                title={isAr ? 'نبضة اختبار' : 'Send Test Tone'}
              >
                {isAr ? 'نبضة' : 'Tone'}
              </button>
            )}
            {ch.isCustom && canManageInputs && showAdvancedMixer && (
              <button
                type="button"
                onClick={() => onRemoveChannel(ch.id)}
                aria-label={`Remove ${ch.labelEn}`}
                className="p-1.5 rounded-md text-[var(--semantic-danger)] hover:bg-[var(--semantic-danger)]/10 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>
    );
  };

  const expandedChannel = channels.find((c) => c.id === expandedChannelId);

  return (
    <section className="studio-surface rounded-2xl p-4 space-y-4">
      {/* Mixer Top Console Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] pb-3">
        <div className="flex items-center gap-2">
          <Volume2 className="w-4 h-4 text-[var(--accent-ink)]" />
          <h3 className="text-sm font-bold text-[var(--text-primary)]">
            {isAr ? 'مكسر الصوت المباشر' : 'Broadcast Audio Mixer'}
          </h3>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-testid="studio-mixer-advanced-toggle"
            aria-expanded={showAdvancedMixer}
            onClick={() => setShowAdvancedMixer((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[38px] rounded-lg text-xs font-semibold cursor-pointer ${
              showAdvancedMixer ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-fg)]' : 'studio-btn-secondary'
            }`}
          >
            <Sliders className="w-3.5 h-3.5" />
            <span>{showAdvancedMixer ? (isAr ? 'إخفاء DSP المتقدم' : 'Hide Advanced DSP') : isAr ? 'الصوت المتقدم والـ DSP' : 'Advanced Audio & DSP'}</span>
          </button>

          {showAdvancedMixer && (
            <button
              type="button"
              disabled={!canManageInputs}
              data-testid="mixer-add-channel-btn"
              aria-expanded={showAddChannel}
              onClick={() => setShowAddChannel((v) => !v)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[38px] rounded-lg studio-btn-secondary text-[11px] font-semibold cursor-pointer disabled:opacity-50"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{isAr ? 'إضافة قناة' : 'Add Channel'}</span>
            </button>
          )}

          <button
            type="button"
            disabled={!canManageInputs}
            data-testid="mixer-mute-all-btn"
            onClick={onMuteAllInputs}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[38px] rounded-lg bg-[var(--semantic-warning)]/15 text-[var(--semantic-warning)] border border-[var(--semantic-warning)]/35 text-[11px] font-bold cursor-pointer disabled:opacity-50"
          >
            <VolumeX className="w-3.5 h-3.5" />
            <span>{isAr ? 'كتم كل المايكات' : 'Mute All'}</span>
          </button>

          {masterChannel && (
            <button
              type="button"
              disabled={!canManageInputs}
              data-testid="mixer-master-mute-btn"
              aria-pressed={masterChannel.muted}
              onClick={() => onUpdateChannel(masterChannel.id, { muted: !masterChannel.muted })}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[38px] rounded-lg text-[11px] font-bold cursor-pointer disabled:opacity-50 ${
                masterChannel.muted
                  ? 'bg-[var(--semantic-danger-solid)] text-white'
                  : 'studio-btn-secondary'
              }`}
            >
              <VolumeX className="w-3.5 h-3.5" />
              <span>{masterChannel.muted ? (isAr ? 'إلغاء كتم المخرج' : 'Unmute Master') : isAr ? 'كتم المخرج' : 'Master Mute'}</span>
            </button>
          )}

          {showAdvancedMixer && (
            <button
              type="button"
              disabled={!canManageInputs}
              data-testid="mixer-reset-btn"
              onClick={() => setConfirmResetOpen(true)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[38px] rounded-lg studio-btn-secondary text-[11px] font-semibold cursor-pointer disabled:opacity-50"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{isAr ? 'إعادة ضبط' : 'Reset'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Confirmation Banner for Reset Mixer */}
      {confirmResetOpen && (
        <div
          data-testid="mixer-reset-confirm"
          className="rounded-xl bg-[var(--semantic-warning)]/12 border border-[var(--semantic-warning)]/40 p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
        >
          <span className="font-semibold text-[var(--text-primary)]">
            {isAr
              ? 'هل أنت متأكد من إعادة ضبط جميع قنوات الصوت ومعادل الترددات إلى الافتراضي؟'
              : 'Reset all faders, pan, EQ, and DSP settings back to studio defaults?'}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setConfirmResetOpen(false)}
              className="px-3 py-1.5 rounded-lg studio-btn-secondary font-medium cursor-pointer"
            >
              {isAr ? 'إلغاء' : 'Cancel'}
            </button>
            <button
              type="button"
              data-testid="mixer-reset-confirm-btn"
              onClick={() => {
                onResetMixer();
                setConfirmResetOpen(false);
              }}
              className="px-3 py-1.5 rounded-lg bg-[var(--semantic-danger)] text-white font-bold cursor-pointer"
            >
              {isAr ? 'تأكيد إعادة الضبط' : 'Confirm Reset'}
            </button>
          </div>
        </div>
      )}

      {/* Clipping Alert Banner */}
      {clippingChannels.length > 0 && (
        <div
          data-testid="mixer-clip-warning"
          className="rounded-xl bg-[var(--semantic-danger)]/12 border border-[var(--semantic-danger)]/45 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
        >
          <div className="flex items-center gap-2 text-[var(--semantic-danger)] font-bold">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>
              {isAr
                ? `تنبيه تشبع صوتي (Clipping) في: ${clippingChannels.map((c) => c.labelAr).join('، ')}`
                : `Audio Clipping detected on: ${clippingChannels.map((c) => c.labelEn).join(', ')}`}
            </span>
          </div>
          <button
            type="button"
            onClick={onResetClipIndicators}
            className="px-2.5 py-1 rounded-md studio-btn-secondary text-[11px] font-semibold cursor-pointer"
          >
            {isAr ? 'مسح مؤشر Clip' : 'Clear Clip LED'}
          </button>
        </div>
      )}

      {/* Mixer Scene Presets Strip (Advanced Mode) */}
      {showAdvancedMixer && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl studio-well p-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-bold text-[var(--text-muted)] px-1">
              {isAr ? 'قوالب الخدمة:' : 'Service Presets:'}
            </span>
            {presets.map((p) => (
              <div key={p.id} className="inline-flex items-center rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] overflow-hidden">
                <button
                  type="button"
                  disabled={!canManageInputs}
                  data-testid={`audio-preset-${p.category}-${p.id}`}
                  onClick={() => onLoadMixerPreset(p)}
                  className="px-2.5 py-1 text-[11px] font-semibold text-[var(--text-primary)] hover:bg-[var(--accent-tint)] cursor-pointer disabled:opacity-50"
                >
                  {isAr ? p.name_ar || p.name : p.name}
                </button>
                {!p.is_builtin && canManageInputs && (
                  <button
                    type="button"
                    onClick={() => onDeleteMixerPreset(p.id)}
                    aria-label={`Delete preset ${p.name}`}
                    className="px-1.5 py-1 text-[var(--semantic-danger)] hover:bg-[var(--semantic-danger)]/10 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                )}
              </div>
            ))}
          </div>

          <div className="flex items-center gap-1.5">
            {showPresetForm ? (
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={presetNameInput}
                  onChange={(e) => setPresetNameInput(e.target.value)}
                  placeholder={isAr ? 'اسم القالب...' : 'Preset name...'}
                  className="px-2.5 py-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-xs w-36"
                />
                <button
                  type="button"
                  onClick={async () => {
                    if (!presetNameInput.trim()) return;
                    await onSaveMixerPreset(presetNameInput.trim());
                    setPresetNameInput('');
                    setShowPresetForm(false);
                  }}
                  className="px-2.5 py-1 rounded-lg studio-btn-primary text-[11px] font-semibold cursor-pointer"
                >
                  {isAr ? 'حفظ' : 'Save'}
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={!canManageInputs}
                onClick={() => setShowPresetForm(true)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg studio-btn-secondary text-[11px] font-semibold cursor-pointer disabled:opacity-50"
              >
                <Save className="w-3 h-3" />
                <span>{isAr ? 'حفظ قالب جديد' : 'Save Preset'}</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Add Custom Channel Drawer (Advanced Mode) */}
      {showAdvancedMixer && showAddChannel && (
        <div className="rounded-xl studio-well p-3 flex flex-wrap items-end gap-2">
          <div>
            <label className="block text-[11px] text-[var(--text-muted)] mb-1">
              {isAr ? 'اسم القناة' : 'Channel Name'}
            </label>
            <input
              type="text"
              value={newChannelLabel}
              onChange={(e) => setNewChannelLabel(e.target.value)}
              placeholder={isAr ? 'ميكروفون احتياطي' : 'Wireless Handheld 2'}
              className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-xs w-44"
            />
          </div>
          <div>
            <label className="block text-[11px] text-[var(--text-muted)] mb-1">
              {isAr ? 'النوع' : 'Channel Type'}
            </label>
            <select
              value={newChannelKind}
              onChange={(e) => setNewChannelKind(e.target.value as AudioChannelKind)}
              className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-xs"
            >
              <option value="mic">{isAr ? 'ميكروفون' : 'Microphone'}</option>
              <option value="external">{isAr ? 'واجهة صوت / مكسر خارجي' : 'External Audio Interface'}</option>
              <option value="aux">{isAr ? 'مدخل Aux / موسيقى' : 'Aux Input'}</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] text-[var(--text-muted)] mb-1">
              {isAr ? 'جهاز الصوت' : 'Audio Device'}
            </label>
            <select
              value={newChannelDeviceId}
              onChange={(e) => setNewChannelDeviceId(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-xs w-48"
            >
              <option value="">{isAr ? 'الافتراضي' : 'Default Device'}</option>
              {audioDevices.map((d, i) => (
                <option key={d.deviceId || i} value={d.deviceId}>
                  {d.label || `Audio Input ${i + 1}`}
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            onClick={() => {
              if (!newChannelLabel.trim()) return;
              onAddChannel({
                labelEn: newChannelLabel.trim(),
                labelAr: newChannelLabel.trim(),
                kind: newChannelKind,
                deviceId: newChannelDeviceId || undefined,
              });
              setNewChannelLabel('');
              setShowAddChannel(false);
            }}
            className="px-3 py-1.5 rounded-lg studio-btn-primary text-xs font-bold cursor-pointer"
          >
            {isAr ? 'إضافة للمكسر' : 'Add to Console'}
          </button>
        </div>
      )}

      {/* Horizontal Console Fader Strips + Pinned Master Strip */}
      <div className="flex items-stretch gap-2.5 overflow-x-auto pb-2">
        {inputChannels.map((ch) => renderChannelStrip(ch))}
        {masterChannel && renderChannelStrip(masterChannel)}
      </div>

      {/* Expanded Channel Processing (DSP / EQ / Gate / Compressor / Hardware Device) */}
      {showAdvancedMixer && expandedChannel && (
        <div
          data-testid={`audio-dsp-panel-${expandedChannel.id}`}
          className="rounded-xl studio-well p-4 space-y-3 border border-[var(--accent-primary)]/35"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] pb-2">
            <div>
              <h4 className="text-xs font-bold text-[var(--text-primary)]">
                {isAr
                  ? `معالجة الصوت للقناة: ${expandedChannel.labelAr}`
                  : `Channel Processing & Routing — ${expandedChannel.labelEn}`}
              </h4>
            </div>
            <div className="flex items-center gap-2">
              <label className="text-[11px] text-[var(--text-muted)]">{isAr ? 'نمط المعالجة:' : 'DSP Preset:'}</label>
              <select
                value={expandedChannel.preset}
                disabled={!canManageInputs}
                onChange={(e) =>
                  onApplyChannelPreset(expandedChannel.id, e.target.value as AudioChannelPresetType)
                }
                className="px-2.5 py-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-xs"
              >
                <option value="preacher">{isAr ? 'ميكروفون الواعظ (Preacher)' : 'Preacher Mic'}</option>
                <option value="speech">{isAr ? 'حديث ووضوح (Speech)' : 'Speech Clarity'}</option>
                <option value="worship">{isAr ? 'تسبيح وموسيقى (Worship)' : 'Worship Vocal'}</option>
                <option value="general">{isAr ? 'ميكروفون عام (General)' : 'General Mic'}</option>
                <option value="external_mixer">{isAr ? 'مكسر خارجي (بدون تدخل)' : 'External Mixer (Flat/Raw)'}</option>
                <option value="media">{isAr ? 'ميديا / شرائح' : 'Media / Deck'}</option>
                <option value="master">{isAr ? 'المخرج الرئيسي' : 'Master Limiter'}</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {/* Hardware Device & Browser Constraints */}
            <div className="space-y-2 rounded-lg bg-[var(--bg-surface)] p-3 border border-[var(--border-hairline)]">
              <div className="text-[11px] font-bold text-[var(--text-primary)]">
                {isAr ? 'المدخل الفيزيائي والحماية' : 'Hardware Input & Constraints'}
              </div>
              {(expandedChannel.kind === 'mic' ||
                expandedChannel.kind === 'external' ||
                expandedChannel.kind === 'aux') && (
                <select
                  value={expandedChannel.deviceId || ''}
                  disabled={!canManageInputs}
                  onChange={(e) => onUpdateChannel(expandedChannel.id, { deviceId: e.target.value || undefined })}
                  className="w-full px-2.5 py-1.5 rounded-lg studio-well text-xs"
                >
                  <option value="">{isAr ? 'الجهاز الافتراضي للنظام' : 'Default System Input'}</option>
                  {audioDevices.map((d, i) => (
                    <option key={d.deviceId || i} value={d.deviceId}>
                      {d.label || `Audio Input ${i + 1}`}
                    </option>
                  ))}
                </select>
              )}
              <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={expandedChannel.noiseSuppression}
                  onChange={(e) => onUpdateChannel(expandedChannel.id, { noiseSuppression: e.target.checked })}
                  className="accent-[var(--accent-primary)]"
                />
                <span>{isAr ? 'تقليل الضوضاء (Noise Suppression)' : 'Noise Suppression'}</span>
              </label>
              <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={expandedChannel.echoCancellation}
                  onChange={(e) => onUpdateChannel(expandedChannel.id, { echoCancellation: e.target.checked })}
                  className="accent-[var(--accent-primary)]"
                />
                <span>{isAr ? 'إلغاء الصدى (Echo Cancellation)' : 'Echo Cancellation'}</span>
              </label>
              <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={expandedChannel.autoGainControl}
                  onChange={(e) => onUpdateChannel(expandedChannel.id, { autoGainControl: e.target.checked })}
                  className="accent-[var(--accent-primary)]"
                />
                <span>{isAr ? 'موازنة تلقائية (Auto Gain)' : 'Auto Gain Control'}</span>
              </label>
            </div>

            {/* High-Pass + 3-Band EQ */}
            <div className="space-y-2 rounded-lg bg-[var(--bg-surface)] p-3 border border-[var(--border-hairline)]">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-[var(--text-primary)]">
                  {isAr ? 'مرشح الترددات والمعادل (HPF & 3-Band EQ)' : 'High-Pass & 3-Band EQ'}
                </span>
                <label className="inline-flex items-center gap-1 text-[11px] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={expandedChannel.dsp.highPassEnabled}
                    onChange={(e) =>
                      onUpdateChannel(expandedChannel.id, {
                        dsp: { ...expandedChannel.dsp, highPassEnabled: e.target.checked },
                      })
                    }
                    className="accent-[var(--accent-primary)]"
                  />
                  <span>HPF {expandedChannel.dsp.highPassHz}Hz</span>
                </label>
              </div>
              {expandedChannel.dsp.highPassEnabled && (
                <input
                  type="range"
                  min={60}
                  max={200}
                  step={5}
                  value={expandedChannel.dsp.highPassHz}
                  onChange={(e) =>
                    onUpdateChannel(expandedChannel.id, {
                      dsp: { ...expandedChannel.dsp, highPassHz: Number(e.target.value) },
                    })
                  }
                  className="w-full accent-[var(--accent-primary)]"
                />
              )}
              {(
                [
                  ['eqLowDb', isAr ? 'منخفض (Low)' : 'Low (110Hz)'],
                  ['eqMidDb', isAr ? 'متوسط (Mid)' : 'Mid (1.2kHz)'],
                  ['eqHighDb', isAr ? 'مرتفع (High)' : 'High (6.5kHz)'],
                ] as const
              ).map(([key, label]) => (
                <div key={key} className="flex items-center gap-2 text-[11px]">
                  <span className="w-24 text-[var(--text-muted)] shrink-0">{label}</span>
                  <input
                    type="range"
                    min={-12}
                    max={12}
                    step={0.5}
                    value={expandedChannel.dsp[key]}
                    onChange={(e) =>
                      onUpdateChannel(expandedChannel.id, {
                        dsp: { ...expandedChannel.dsp, [key]: Number(e.target.value) },
                      })
                    }
                    className="flex-1 accent-[var(--accent-primary)]"
                  />
                  <span className="w-11 text-end font-mono-tabular">
                    {expandedChannel.dsp[key] > 0 ? `+${expandedChannel.dsp[key]}` : expandedChannel.dsp[key]}dB
                  </span>
                </div>
              ))}
            </div>

            {/* Compressor & Noise Gate */}
            <div className="space-y-2 rounded-lg bg-[var(--bg-surface)] p-3 border border-[var(--border-hairline)]">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-[var(--text-primary)]">
                  {isAr ? 'الضاغط وبوابة الضجيج (Comp & Gate)' : 'Compressor & Noise Gate'}
                </span>
                <label className="inline-flex items-center gap-1 text-[11px] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={expandedChannel.dsp.compressorEnabled}
                    onChange={(e) =>
                      onUpdateChannel(expandedChannel.id, {
                        dsp: { ...expandedChannel.dsp, compressorEnabled: e.target.checked },
                      })
                    }
                    className="accent-[var(--accent-primary)]"
                  />
                  <span>{isAr ? 'ضاغط' : 'Comp'}</span>
                </label>
              </div>
              <div className="flex items-center gap-2 text-[11px]">
                <span className="w-24 text-[var(--text-muted)] shrink-0">{isAr ? 'عتبة الضغط' : 'Threshold'}</span>
                <input
                  type="range"
                  min={-42}
                  max={-4}
                  step={1}
                  value={expandedChannel.dsp.compressorThresholdDb}
                  onChange={(e) =>
                    onUpdateChannel(expandedChannel.id, {
                      dsp: { ...expandedChannel.dsp, compressorThresholdDb: Number(e.target.value) },
                    })
                  }
                  className="flex-1 accent-[var(--accent-primary)]"
                />
                <span className="w-11 text-end font-mono-tabular">{expandedChannel.dsp.compressorThresholdDb}dB</span>
              </div>
              <div className="flex items-center justify-between pt-1 border-t border-[var(--border-hairline)]">
                <label className="inline-flex items-center gap-1.5 text-[11px] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={expandedChannel.dsp.noiseGateEnabled}
                    onChange={(e) =>
                      onUpdateChannel(expandedChannel.id, {
                        dsp: { ...expandedChannel.dsp, noiseGateEnabled: e.target.checked },
                      })
                    }
                    className="accent-[var(--accent-primary)]"
                  />
                  <span>{isAr ? 'بوابة عزل الضوضاء (Noise Gate)' : 'Noise Gate'}</span>
                </label>
                <span className="text-[11px] font-mono-tabular text-[var(--text-muted)]">
                  {expandedChannel.dsp.noiseGateThresholdDb}dB
                </span>
              </div>
              <input
                type="range"
                min={-65}
                max={-25}
                step={1}
                value={expandedChannel.dsp.noiseGateThresholdDb}
                onChange={(e) =>
                  onUpdateChannel(expandedChannel.id, {
                    dsp: { ...expandedChannel.dsp, noiseGateThresholdDb: Number(e.target.value) },
                  })
                }
                className="w-full accent-[var(--accent-primary)]"
              />
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
