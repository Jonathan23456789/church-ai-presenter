// © 2026 Jonathan. All Rights Reserved.
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef } from 'react';
import { StudioAudioMixer } from '../utils/studioAudioMixer';

export type MixerMediaChannelId = 'media' | 'presentation';

interface AudioMixerContextValue {
  mixer: StudioAudioMixer | null;
  channelStreamsRef: React.MutableRefObject<Record<string, MediaStream | null>>;
  attachMediaElement: (channelId: MixerMediaChannelId | string, element: HTMLMediaElement | null) => boolean;
  detachMediaElement: (element: HTMLMediaElement | null) => boolean;
}

const AudioMixerContext = createContext<AudioMixerContextValue | null>(null);

export const AudioMixerProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const mixerRef = useRef<StudioAudioMixer | null>(null);
  if (!mixerRef.current) {
    mixerRef.current = new StudioAudioMixer();
  }
  const channelStreamsRef = useRef<Record<string, MediaStream | null>>({});

  useEffect(() => {
    const mixer = mixerRef.current;
    return () => {
      Object.values(channelStreamsRef.current).forEach((s) => s?.getTracks().forEach((t) => t.stop()));
      channelStreamsRef.current = {};
      mixer?.dispose();
    };
  }, []);

  const attachMediaElement = useCallback(
    (channelId: MixerMediaChannelId | string, element: HTMLMediaElement | null): boolean => {
      if (!mixerRef.current || !element) return false;
      return mixerRef.current.attachMediaElement(channelId, element);
    },
    []
  );

  const detachMediaElement = useCallback((element: HTMLMediaElement | null): boolean => {
    if (!mixerRef.current || !element) return false;
    return mixerRef.current.detachMediaElement(element);
  }, []);

  const value = useMemo<AudioMixerContextValue>(
    () => ({
      mixer: mixerRef.current,
      channelStreamsRef,
      attachMediaElement,
      detachMediaElement,
    }),
    [attachMediaElement, detachMediaElement]
  );

  return <AudioMixerContext.Provider value={value}>{children}</AudioMixerContext.Provider>;
};

export function useOptionalAudioMixer(): AudioMixerContextValue | null {
  return useContext(AudioMixerContext);
}

/**
 * Attaches an HTMLMediaElement safely to the shared StudioAudioMixer on playback
 * and detaches it on unmount. No-ops gracefully when rendered outside AudioMixerProvider.
 */
export function useMixerMediaElement(
  channelId: MixerMediaChannelId | string,
  ref: React.RefObject<HTMLMediaElement | null>,
  key?: string | number | null
): { attachNow: () => void } {
  const ctx = useOptionalAudioMixer();

  useEffect(() => {
    const el = ref.current;
    return () => {
      if (ctx && el) {
        ctx.detachMediaElement(el);
      }
    };
  }, [ctx, ref, key]);

  const attachNow = useCallback(() => {
    if (!ctx || !ref.current) return;
    ctx.attachMediaElement(channelId, ref.current);
  }, [ctx, channelId, ref]);

  return { attachNow };
}
