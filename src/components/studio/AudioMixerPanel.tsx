// © 2026 Jonathan. All Rights Reserved.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AudioChannelKind,
  AudioChannelPresetType,
  AudioChannelState,
  BroadcastAudioPreset,
  StudioOverviewPayload,
} from '../../shared/studioTypes';
import { applyAudioChannelPreset, buildDefaultAudioChannels } from '../../shared/studioUtils';
import type { UILanguage } from '../../shared/types';
import {
  ensureStudioServerSession,
  loadSavedStudioActor,
  studioFetch,
  type StudioActorSession,
} from '../../utils/studioApi';
import { StudioAudioMixer } from '../../utils/studioAudioMixer';
import { useOptionalAudioMixer } from '../../context/AudioMixerContext';
import { useToast } from '../ui/ToastProvider';
import { StudioProAudioMixer } from './StudioProAudioMixer';

interface AudioMixerPanelProps {
  lang: UILanguage;
}

// Tracks the most recent local mixer edit across fast tab unmount/remount cycles
// so an in-flight or stale overview fetch cannot revert a live fader/mute change.
let lastLocalMixerEditAt = 0;

export const AudioMixerPanel: React.FC<AudioMixerPanelProps> = ({ lang }) => {
  const isAr = lang === 'ar';
  const { pushToast } = useToast();
  const sharedMixerCtx = useOptionalAudioMixer();
  const toast = useMemo(
    () => ({
      success: (msg: string) => pushToast(msg, 'success'),
      error: (msg: string) => pushToast(msg, 'error'),
      info: (msg: string) => pushToast(msg, 'info'),
    }),
    [pushToast]
  );

  const [actor] = useState<StudioActorSession>(() => loadSavedStudioActor());
  const [sessionRole, setSessionRole] = useState<StudioActorSession['role']>(actor.role);
  const [overview, setOverview] = useState<StudioOverviewPayload | null>(null);
  const [audioDevices, setAudioDevices] = useState<MediaDeviceInfo[]>([]);
  const [audioChannels, setAudioChannels] = useState<AudioChannelState[]>(
    () => sharedMixerCtx?.mixer?.getChannelConfigs() || buildDefaultAudioChannels()
  );
  const [audioPresets, setAudioPresets] = useState<BroadcastAudioPreset[]>([]);

  const audioMixerRef = useRef<StudioAudioMixer | null>(sharedMixerCtx?.mixer ?? null);
  const localChannelStreamsRef = useRef<Record<string, MediaStream | null>>({});
  const audioChannelStreamsRef = sharedMixerCtx?.channelStreamsRef ?? localChannelStreamsRef;
  const overviewLoadedRef = useRef(false);
  const audioSyncTimerRef = useRef<number | null>(null);
  const pendingSaveChannelsRef = useRef<AudioChannelState[] | null>(null);
  const localEditTimestampRef = useRef<number>(0);

  const loadOverview = useCallback(
    async (forceSync = false) => {
      const requestStartedAt = Date.now();
      try {
        const session = await ensureStudioServerSession();
        if (session?.role) {
          setSessionRole(session.role);
        }
        const data = await studioFetch<StudioOverviewPayload>('/api/studio/overview', {}, actor);
        setOverview(data);
        setAudioPresets(data.audioPresets || []);
        const hasNewerLocalEdit =
          pendingSaveChannelsRef.current !== null ||
          localEditTimestampRef.current >= requestStartedAt ||
          (lastLocalMixerEditAt > 0 && Date.now() - lastLocalMixerEditAt < 2000);
        if ((!overviewLoadedRef.current || forceSync) && !hasNewerLocalEdit) {
          if (Array.isArray(data.audioChannels) && data.audioChannels.length > 0) {
            setAudioChannels(data.audioChannels);
            audioMixerRef.current?.syncChannelConfigs(data.audioChannels);
          }
          overviewLoadedRef.current = true;
        }
      } catch (err) {
        toast.error((err as Error).message);
      }
    },
    [actor, toast]
  );

  const refreshDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      setAudioDevices(list.filter((d) => d.kind === 'audioinput'));
    } catch {
      // ignore restricted enumerateDevices errors
    }
  }, []);

  useEffect(() => {
    if (sharedMixerCtx?.mixer) {
      audioMixerRef.current = sharedMixerCtx.mixer;
      return;
    }
    const standalone = new StudioAudioMixer();
    audioMixerRef.current = standalone;
    return () => {
      Object.values(localChannelStreamsRef.current).forEach((s) => s?.getTracks().forEach((t) => t.stop()));
      localChannelStreamsRef.current = {};
      standalone.dispose();
    };
  }, [sharedMixerCtx?.mixer]);

  useEffect(() => {
    loadOverview(true);
  }, [loadOverview]);

  useEffect(() => {
    refreshDevices();
    navigator.mediaDevices?.addEventListener?.('devicechange', refreshDevices);
    return () => {
      navigator.mediaDevices?.removeEventListener?.('devicechange', refreshDevices);
      if (audioSyncTimerRef.current !== null) {
        window.clearTimeout(audioSyncTimerRef.current);
        audioSyncTimerRef.current = null;
      }
      if (pendingSaveChannelsRef.current) {
        const toFlush = pendingSaveChannelsRef.current;
        pendingSaveChannelsRef.current = null;
        studioFetch(
          '/api/studio/audio/state',
          { method: 'PUT', body: JSON.stringify({ channels: toFlush }) },
          actor
        ).catch(() => {});
      }
    };
  }, [actor, refreshDevices]);

  // Poll Pro Audio Mixer VU meters & clipping latch at 10Hz
  useEffect(() => {
    const id = window.setInterval(() => {
      const mixer = audioMixerRef.current;
      if (!mixer) return;
      const meters = mixer.sampleMeters();
      setAudioChannels((prev) =>
        prev.map((ch) => ({
          ...ch,
          levelDb: meters[ch.id]?.levelDb ?? -60,
          peakDb: meters[ch.id]?.peakDb ?? -60,
          clipping: meters[ch.id]?.clipping ?? false,
        }))
      );
    }, 100);
    return () => window.clearInterval(id);
  }, []);

  const canManageInputs = useMemo(() => {
    const found = overview?.roles.find((r) => r.role_key === sessionRole);
    return found ? Boolean(found.permissions.manage_inputs) : true;
  }, [overview?.roles, sessionRole]);

  const scheduleAudioStateSave = useCallback(
    (channelsToSave: AudioChannelState[]) => {
      const now = Date.now();
      localEditTimestampRef.current = now;
      lastLocalMixerEditAt = now;
      pendingSaveChannelsRef.current = channelsToSave;
      if (audioSyncTimerRef.current !== null) {
        window.clearTimeout(audioSyncTimerRef.current);
      }
      audioSyncTimerRef.current = window.setTimeout(() => {
        audioSyncTimerRef.current = null;
        const payload = pendingSaveChannelsRef.current ?? channelsToSave;
        pendingSaveChannelsRef.current = null;
        studioFetch(
          '/api/studio/audio/state',
          { method: 'PUT', body: JSON.stringify({ channels: payload }) },
          actor
        ).catch(() => {});
      }, 280);
    },
    [actor]
  );

  const handleUpdateAudioChannel = useCallback(
    (id: string, patch: Partial<AudioChannelState>) => {
      setAudioChannels((prev) => {
        const next = prev.map((c) => (c.id === id ? { ...c, ...patch } : c));
        audioMixerRef.current?.syncChannelConfigs(next);
        scheduleAudioStateSave(next);
        return next;
      });
    },
    [scheduleAudioStateSave]
  );

  const handleConnectAudioChannelStream = async (id: string, deviceId?: string) => {
    if (!navigator.mediaDevices?.getUserMedia) {
      toast.error(isAr ? 'واجهة الميكروفون غير متاحة' : 'Audio capture API unavailable');
      return;
    }
    try {
      const cfg = audioChannels.find((c) => c.id === id);
      const chosenDevice = deviceId ?? cfg?.deviceId;
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          deviceId: chosenDevice ? { exact: chosenDevice } : undefined,
          noiseSuppression: cfg?.noiseSuppression ?? false,
          echoCancellation: cfg?.echoCancellation ?? false,
          autoGainControl: cfg?.autoGainControl ?? false,
        },
        video: false,
      });
      audioChannelStreamsRef.current[id]?.getTracks().forEach((t) => t.stop());
      audioChannelStreamsRef.current[id] = stream;
      audioMixerRef.current?.attachStreamSource(id, stream);
      handleUpdateAudioChannel(id, { connected: true, deviceId: chosenDevice });
      refreshDevices();
    } catch (err) {
      toast.error((err as Error).message || (isAr ? 'تعذر توصيل مصدر الصوت' : 'Audio input permission denied'));
    }
  };

  const handleDisconnectAudioChannelStream = (id: string) => {
    audioChannelStreamsRef.current[id]?.getTracks().forEach((t) => t.stop());
    audioChannelStreamsRef.current[id] = null;
    audioMixerRef.current?.attachStreamSource(id, null);
    handleUpdateAudioChannel(id, { connected: false });
  };

  const handleAddAudioChannel = (input: {
    labelEn: string;
    labelAr: string;
    kind: AudioChannelKind;
    deviceId?: string;
  }) => {
    const basePreset: AudioChannelPresetType =
      input.kind === 'external' ? 'external_mixer' : input.kind === 'mic' ? 'speech' : 'media';
    const template = applyAudioChannelPreset(
      {
        ...buildDefaultAudioChannels()[0],
        id: `custom-${Date.now()}`,
        kind: input.kind,
        labelEn: input.labelEn,
        labelAr: input.labelAr,
        deviceId: input.deviceId,
        enabled: true,
        connected: false,
        gain: 1,
        pan: 0,
        muted: false,
        solo: false,
        monitorEnabled: false,
        levelDb: -60,
        peakDb: -60,
        clipping: false,
        isCustom: true,
      },
      basePreset
    );
    setAudioChannels((prev) => {
      const masterIdx = prev.findIndex((c) => c.kind === 'master' || c.id === 'master');
      const next =
        masterIdx === -1
          ? [...prev, template]
          : [...prev.slice(0, masterIdx), template, ...prev.slice(masterIdx)];
      audioMixerRef.current?.syncChannelConfigs(next);
      scheduleAudioStateSave(next);
      return next;
    });
    toast.success(isAr ? 'تمت إضافة القناة الصوتية' : 'Audio channel added');
  };

  const handleRemoveAudioChannel = (id: string) => {
    audioChannelStreamsRef.current[id]?.getTracks().forEach((t) => t.stop());
    delete audioChannelStreamsRef.current[id];
    audioMixerRef.current?.attachStreamSource(id, null);
    setAudioChannels((prev) => {
      const next = prev.filter((c) => c.id !== id);
      audioMixerRef.current?.syncChannelConfigs(next);
      scheduleAudioStateSave(next);
      return next;
    });
  };

  const handleApplyChannelPreset = (id: string, preset: AudioChannelPresetType) => {
    setAudioChannels((prev) => {
      const next = prev.map((c) => (c.id === id ? applyAudioChannelPreset(c, preset) : c));
      audioMixerRef.current?.syncChannelConfigs(next);
      scheduleAudioStateSave(next);
      return next;
    });
  };

  const handleLoadMixerPreset = (preset: BroadcastAudioPreset) => {
    if (!Array.isArray(preset.channels) || preset.channels.length === 0) return;
    setAudioChannels(preset.channels);
    audioMixerRef.current?.syncChannelConfigs(preset.channels);
    scheduleAudioStateSave(preset.channels);
    toast.success(isAr ? `تم تحميل قالب الصوت: ${preset.name_ar || preset.name}` : `Loaded preset: ${preset.name}`);
  };

  const handleSaveMixerPreset = async (name: string) => {
    await studioFetch(
      '/api/studio/audio/presets',
      {
        method: 'POST',
        body: JSON.stringify({ name, name_ar: name, category: 'custom', channels: audioChannels }),
      },
      actor
    );
    await loadOverview();
    toast.success(isAr ? 'تم حفظ قالب الميكسر الصوتي' : 'Mixer preset saved');
  };

  const handleDeleteMixerPreset = async (id: number) => {
    await studioFetch(`/api/studio/audio/presets/${id}`, { method: 'DELETE' }, actor);
    await loadOverview();
  };

  const handleMuteAllInputs = () => {
    setAudioChannels((prev) => {
      const next = prev.map((c) => (c.kind === 'master' || c.id === 'master' ? c : { ...c, muted: true }));
      audioMixerRef.current?.syncChannelConfigs(next);
      scheduleAudioStateSave(next);
      return next;
    });
    toast.info(isAr ? 'تم كتم جميع مداخل الصوت' : 'All input channels muted');
  };

  const handleResetMixer = () => {
    const defaults = buildDefaultAudioChannels();
    setAudioChannels(defaults);
    audioMixerRef.current?.syncChannelConfigs(defaults);
    scheduleAudioStateSave(defaults);
    toast.info(isAr ? 'تمت إعادة ضبط الميكسر للقيم الافتراضية' : 'Audio mixer reset to defaults');
  };

  return (
    <div data-testid="audio-mixer-workspace" className="space-y-4">
      <StudioProAudioMixer
        lang={lang}
        channels={audioChannels}
        presets={audioPresets}
        audioDevices={audioDevices}
        canManageInputs={canManageInputs}
        onUpdateChannel={handleUpdateAudioChannel}
        onConnectChannelStream={handleConnectAudioChannelStream}
        onDisconnectChannelStream={handleDisconnectAudioChannelStream}
        onAddChannel={handleAddAudioChannel}
        onRemoveChannel={handleRemoveAudioChannel}
        onApplyChannelPreset={handleApplyChannelPreset}
        onLoadMixerPreset={handleLoadMixerPreset}
        onSaveMixerPreset={handleSaveMixerPreset}
        onDeleteMixerPreset={handleDeleteMixerPreset}
        onMuteAllInputs={handleMuteAllInputs}
        onResetMixer={handleResetMixer}
        onResetClipIndicators={() => {
          audioMixerRef.current?.resetClipIndicators();
          setAudioChannels((prev) => prev.map((c) => ({ ...c, clipping: false })));
        }}
        onPlayTestTone={(id) => audioMixerRef.current?.playTestTone(id)}
      />
    </div>
  );
};
