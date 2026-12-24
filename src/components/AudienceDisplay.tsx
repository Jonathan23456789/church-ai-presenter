import React, { useCallback, useEffect, useRef, useState } from 'react';
import { usePresentationSync, type ProjectorRemoteCommand } from '../hooks/usePresentationSync';
import { SlideCanvas } from './SlideCanvas';
import type { PresentationState } from '../shared/types';

interface DisplayCalibration {
  marginPct: number;
  scalePct: number;
  offsetX: number;
  offsetY: number;
  brightness: number;
  contrast: number;
  showTestPattern: boolean;
}

interface ActiveAmbientBg {
  presetId?: string;
  enabled: boolean;
  customImageUrl?: string;
  preset?: {
    id?: string;
    primaryColor: string;
    secondaryColor: string;
    accentColor: string;
    opacity: number;
  };
}

interface AudienceDisplayProps {
  channel?: 'primary' | 'secondary';
}

/**
 * Pure zero-chrome congregation / projector display component.
 * Never renders navigation, toolbars, buttons, mouse hints, notifications, or loading screens.
 */
export const AudienceDisplay: React.FC<AudienceDisplayProps> = ({ channel = 'primary' }) => {
  const frozenStateRef = useRef<PresentationState | null>(null);
  const [calibration, setCalibration] = useState<DisplayCalibration | null>(null);
  const [ambient, setAmbient] = useState<ActiveAmbientBg | null>(null);

  useEffect(() => {
    let active = true;
    const loadVisualConfig = async () => {
      try {
        const [cRes, bRes] = await Promise.all([
          fetch('/api/displays/calibration'),
          fetch('/api/backgrounds/ambient'),
        ]);
        if (cRes.ok && active) setCalibration(await cRes.json());
        if (bRes.ok && active) {
          const bData = await bRes.json();
          if (bData?.active) setAmbient(bData.active);
        }
      } catch {
        // silent on audience screen
      }
    };
    loadVisualConfig();
    const t = window.setInterval(loadVisualConfig, 4000);
    return () => {
      active = false;
      window.clearInterval(t);
    };
  }, []);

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

  const { state, sendWs, visualSync } = usePresentationSync(
    'projector',
    undefined,
    channel === 'secondary' ? 'Secondary Projector' : 'Primary Projector',
    handleProjectorCommand
  );

  useEffect(() => {
    if (!visualSync) return;
    if (visualSync.calibration) {
      setCalibration(visualSync.calibration as DisplayCalibration);
    }
    if (visualSync.ambientBackground) {
      setAmbient(visualSync.ambientBackground as ActiveAmbientBg);
    }
  }, [visualSync]);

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

  const calStyle: React.CSSProperties | undefined = calibration
    ? {
        padding: `${calibration.marginPct}%`,
        transform: `translate(${calibration.offsetX}px, ${calibration.offsetY}px) scale(${calibration.scalePct / 100})`,
        filter: `brightness(${calibration.brightness}%) contrast(${calibration.contrast}%)`,
      }
    : undefined;

  const isAmbientActive = Boolean(ambient?.enabled && ambient.preset && !isBlackScreen);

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
      {isAmbientActive && ambient?.preset && (
        <div
          aria-hidden="true"
          data-testid="projector-ambient-bg"
          data-ambient-preset={ambient.presetId || ambient.preset.id || ''}
          className="pointer-events-none absolute inset-0"
          style={{
            background: `radial-gradient(circle at 20% 20%, ${ambient.preset.accentColor}40, transparent 55%), linear-gradient(135deg, ${ambient.preset.primaryColor}, ${ambient.preset.secondaryColor})`,
            opacity: ambient.preset.opacity ?? 0.9,
          }}
        >
          {ambient.customImageUrl && (
            <img
              src={ambient.customImageUrl}
              alt=""
              referrerPolicy="no-referrer"
              onError={(e) => {
                e.currentTarget.style.display = 'none';
              }}
              className="w-full h-full object-cover opacity-55"
            />
          )}
        </div>
      )}
      <div
        data-testid="projector-calibrated-stage"
        className="relative z-10 w-full h-full box-border transition-transform duration-200"
        style={calStyle}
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
          ambientActive={isAmbientActive}
        />
      </div>
      {calibration?.showTestPattern && (
        <div
          aria-hidden="true"
          data-testid="projector-test-pattern"
          className="pointer-events-none fixed inset-0 z-50 border-4 border-pink-400/80"
          style={{
            backgroundImage:
              'linear-gradient(to right, rgba(244,114,182,0.3) 1px, transparent 1px), linear-gradient(to bottom, rgba(244,114,182,0.3) 1px, transparent 1px)',
            backgroundSize: '10% 10%',
          }}
        >
          <div className="absolute inset-[5%] border-2 border-dashed border-white/70" />
        </div>
      )}
    </main>
  );
};
