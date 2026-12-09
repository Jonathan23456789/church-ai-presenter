import React, { useCallback, useEffect, useRef } from 'react';
import { usePresentationSync, type ProjectorRemoteCommand } from '../hooks/usePresentationSync';
import { SlideCanvas } from './SlideCanvas';
import type { PresentationState } from '../shared/types';

interface AudienceDisplayProps {
  channel?: 'primary' | 'secondary';
}

/**
 * Pure zero-chrome congregation / projector display component.
 * Never renders navigation, toolbars, buttons, mouse hints, notifications, or loading screens.
 */
export const AudienceDisplay: React.FC<AudienceDisplayProps> = ({ channel = 'primary' }) => {
  const frozenStateRef = useRef<PresentationState | null>(null);

  const handleProjectorCommand = useCallback((cmd: ProjectorRemoteCommand['command']) => {
    if (cmd === 'fullscreen') {
      if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen().catch(() => {});
      }
    } else if (cmd === 'exit_fullscreen') {
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      }
    } else if (cmd === 'close') {
      window.close();
    }
  }, []);

  const { state, sendWs } = usePresentationSync(
    'projector',
    undefined,
    channel === 'secondary' ? 'Secondary Projector' : 'Primary Projector',
    handleProjectorCommand
  );

  // Freeze snapshot locking (preserves exact audience slide while operator edits or cues ahead)
  useEffect(() => {
    if (!state) return;
    if (!state.isFrozen || !frozenStateRef.current) {
      frozenStateRef.current = state;
    }
  }, [state]);

  const effectiveState =
    state?.isFrozen && !state.isBlackScreen && state.isPresenting && frozenStateRef.current
      ? frozenStateRef.current
      : state;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!state) return;
      if (e.key === 'ArrowRight' || e.key === ' ' || e.key === 'PageDown') {
        e.preventDefault();
        sendWs('slide:next');
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault();
        sendWs('slide:prev');
      } else if (e.key.toLowerCase() === 'b') {
        sendWs('controls:update', { isBlackScreen: !state.isBlackScreen });
      } else if (e.key.toLowerCase() === 'w') {
        sendWs('controls:update', { isBlankScreen: !state.isBlankScreen });
      } else if (e.key.toLowerCase() === 'f') {
        if (!document.fullscreenElement) {
          document.documentElement.requestFullscreen().catch(() => {});
        } else {
          document.exitFullscreen().catch(() => {});
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [sendWs, state]);

  const handleVideoTelemetry = useCallback(
    (telemetry: { currentTimeSec?: number; durationSec?: number; playing?: boolean }) => {
      if (channel === 'primary') {
        sendWs('video:telemetry', telemetry);
      }
    },
    [sendWs, channel]
  );

  const useIndependentSecondary =
    Boolean(effectiveState) &&
    channel === 'secondary' &&
    effectiveState?.displayConfig?.multiDisplayMode === 'independent' &&
    Boolean(effectiveState?.secondaryOutput);

  const slides = effectiveState
    ? useIndependentSecondary
      ? effectiveState.secondaryOutput!.slides
      : effectiveState.slides
    : [];
  const slideIndex = effectiveState
    ? useIndependentSecondary
      ? effectiveState.secondaryOutput!.currentSlideIndex
      : effectiveState.currentSlideIndex
    : 0;

  // Preload upcoming and previous slide media assets for zero-stutter transitions
  useEffect(() => {
    if (!slides || slides.length === 0) return;
    const targets = [slides[slideIndex + 1], slides[slideIndex + 2], slides[slideIndex - 1]].filter(
      Boolean
    );
    const urls = new Set<string>();
    for (const t of targets) {
      if (t.imageUrl) urls.add(t.imageUrl);
      if (t.pptxSlide?.backgroundImageUrl) urls.add(t.pptxSlide.backgroundImageUrl);
      if (t.pptxSlide?.elements) {
        for (const el of t.pptxSlide.elements) {
          if (el.kind === 'image' && el.imageUrl) urls.add(el.imageUrl);
        }
      }
    }
    const imgs: HTMLImageElement[] = [];
    urls.forEach((src) => {
      const img = new Image();
      img.referrerPolicy = 'no-referrer';
      img.src = src;
      imgs.push(img);
    });
    return () => {
      imgs.length = 0;
    };
  }, [slides, slideIndex]);

  // Silent black canvas before first state sync — never show a loading screen
  if (!effectiveState) {
    return <main className="w-screen h-screen bg-black overflow-hidden" />;
  }

  const isPresenting = useIndependentSecondary
    ? effectiveState.secondaryOutput!.isPresenting
    : effectiveState.isPresenting;
  const isBlackScreen = useIndependentSecondary
    ? effectiveState.secondaryOutput!.isBlackScreen
    : effectiveState.isBlackScreen;
  const isBlankScreen = useIndependentSecondary
    ? effectiveState.secondaryOutput!.isBlankScreen
    : effectiveState.isBlankScreen;

  const currentSlide = slides[slideIndex];

  return (
    <main
      data-audience-channel={channel}
      onDoubleClick={() => {
        if (!document.fullscreenElement) {
          document.documentElement.requestFullscreen().catch(() => {});
        } else {
          document.exitFullscreen().catch(() => {});
        }
      }}
      className="relative w-screen h-screen bg-black overflow-hidden"
    >
      <SlideCanvas
        slide={currentSlide}
        slideIndex={slideIndex}
        theme={effectiveState.theme}
        isPresenting={isPresenting}
        isBlackScreen={isBlackScreen}
        isBlankScreen={isBlankScreen}
        videoControl={channel === 'primary' ? effectiveState.videoControl : { ...effectiveState.videoControl, muted: true }}
        onVideoTelemetry={handleVideoTelemetry}
        isFrozen={Boolean(state?.isFrozen)}
      />
    </main>
  );
};
