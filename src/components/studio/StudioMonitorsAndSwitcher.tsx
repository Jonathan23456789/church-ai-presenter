// © 2026 Jonathan. All Rights Reserved.
import React, { useState } from 'react';
import {
  ArrowLeftRight,
  ChevronLeft,
  ChevronRight,
  CircleDot,
  Columns2,
  Edit3,
  Eye,
  Grid,
  Image as ImageIcon,
  Layers,
  Lock,
  Monitor,
  MonitorPlay,
  Pause,
  PictureInPicture2,
  Play,
  Plus,
  Radio,
  Scissors,
  ShieldAlert,
  Sliders,
  Sparkles,
  Square,
  Trash2,
  Video,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  AudioChannelState,
  BroadcastScene,
  PreviewProgramSettings,
  SceneConfig,
  SceneLayoutType,
  StreamHealthTelemetry,
  StudioTransitionType,
  TransitionEasing,
} from '../../shared/studioTypes';
import { formatStudioClock } from '../../shared/studioUtils';
import type { PresentationState, UILanguage } from '../../shared/types';
import { AnimatedModal, CollapsiblePanel, LiveBeacon } from '../ui/MotionPrimitives';

interface StudioMonitorsAndSwitcherProps {
  lang: UILanguage;
  previewCanvasRef: React.RefObject<HTMLCanvasElement | null>;
  programCanvasRef: React.RefObject<HTMLCanvasElement | null>;
  scenes: BroadcastScene[];
  previewSceneId: number;
  programSceneId: number;
  previewSceneOverride?: SceneConfig | null;
  programSceneOverride?: SceneConfig | null;
  previewProgramSettings: PreviewProgramSettings;
  safeAreaOverlay: boolean;
  fadeToBlackActive: boolean;
  transitionInProgress: boolean;
  encoderResolution: string;
  encoderFps: number;
  health: StreamHealthTelemetry;
  masterAudio?: AudioChannelState;
  isLiveStreaming: boolean;
  recordingState: 'idle' | 'recording' | 'paused';
  localRecordingSec: number;
  state: PresentationState;
  canSwitchScenes: boolean;
  canManageRecordings: boolean;
  canManageInputs: boolean;
  onSelectPreviewScene: (sceneId: number) => void;
  onSelectPreviewSource: (sourceId: string) => void;
  onTakeSceneLiveDirect: (sceneId: number) => void;
  onCut: () => void;
  onAutoTransition: () => void;
  onFadeTransition: () => void;
  onTakeTransition: () => void;
  onEmergencyBlack: () => void;
  onToggleFadeToBlack: () => void;
  onUpdatePreviewProgramSettings: (patch: Partial<PreviewProgramSettings>) => void;
  onToggleSafeArea: () => void;
  onToggleMasterMute: () => void;
  onStartRecording: () => void;
  onPauseRecording: () => void;
  onResumeRecording: () => void;
  onStopRecording: () => void;
  onCreateScene: (payload: {
    name: string;
    name_ar: string;
    layout_type: SceneLayoutType;
    config: SceneConfig;
  }) => Promise<void>;
  onUpdateScene: (
    id: number,
    payload: { name: string; name_ar: string; layout_type: SceneLayoutType; config: SceneConfig }
  ) => Promise<void>;
  onDeleteScene: (id: number) => Promise<void>;
  onNextSlide: () => void;
  onPrevSlide: () => void;
  onToggleSlideBlack: () => void;
  onOpenProjector: () => void;
}

const SOURCE_OPTIONS = [
  { id: 'camera-1', en: 'Camera 1 (Main)', ar: 'كاميرا ١ (الرئيسية)' },
  { id: 'camera-2', en: 'Camera 2 (Pulpit)', ar: 'كاميرا ٢ (المنبر)' },
  { id: 'camera-3', en: 'Camera 3 (Choir)', ar: 'كاميرا ٣ (التسبيح)' },
  { id: 'screen-1', en: 'Screen Share', ar: 'مشاركة الشاشة' },
  { id: 'presentation-live', en: 'Live Slides', ar: 'شرائح Churchly' },
  { id: 'poster-1', en: 'Standby Poster', ar: 'بوستر الانتظار' },
  { id: 'video-1', en: 'Video Clip', ar: 'مشغل الفيديو' },
  { id: 'black', en: 'Black Screen', ar: 'شاشة سوداء' },
];

export const StudioMonitorsAndSwitcher: React.FC<StudioMonitorsAndSwitcherProps> = ({
  lang,
  previewCanvasRef,
  programCanvasRef,
  scenes,
  previewSceneId,
  programSceneId,
  previewSceneOverride,
  programSceneOverride,
  previewProgramSettings,
  safeAreaOverlay,
  fadeToBlackActive,
  transitionInProgress,
  encoderResolution,
  encoderFps,
  health,
  masterAudio,
  isLiveStreaming,
  recordingState,
  localRecordingSec,
  state,
  canSwitchScenes,
  canManageRecordings,
  canManageInputs,
  onSelectPreviewScene,
  onSelectPreviewSource,
  onTakeSceneLiveDirect,
  onCut,
  onAutoTransition,
  onFadeTransition,
  onTakeTransition,
  onEmergencyBlack,
  onToggleFadeToBlack,
  onUpdatePreviewProgramSettings,
  onToggleSafeArea,
  onToggleMasterMute,
  onStartRecording,
  onPauseRecording,
  onResumeRecording,
  onStopRecording,
  onCreateScene,
  onUpdateScene,
  onDeleteScene,
  onNextSlide,
  onPrevSlide,
  onToggleSlideBlack,
  onOpenProjector,
}) => {
  const isAr = lang === 'ar';
  // Single primary workspace switcher: 'program' (default clean monitor), 'preview', or desktop 'dual'
  const [monitorMode, setMonitorMode] = useState<'program' | 'preview' | 'dual'>('program');
  const [sceneModalOpen, setSceneModalOpen] = useState(false);
  const [editingScene, setEditingScene] = useState<BroadcastScene | null>(null);
  const [sceneNameEn, setSceneNameEn] = useState('');
  const [sceneNameAr, setSceneNameAr] = useState('');
  const [sceneLayout, setSceneLayout] = useState<SceneLayoutType>('camera_pip_presentation');
  const [primarySrc, setPrimarySrc] = useState('camera-1');
  const [secondarySrc, setSecondarySrc] = useState('presentation-live');
  const [pipCorner, setPipCorner] = useState<SceneConfig['pipCorner']>('bottom-right');
  const [pipWidthPct, setPipWidthPct] = useState(28);
  const [standbyTitle, setStandbyTitle] = useState('Welcome to Church Service');
  const [standbySubtitle, setStandbySubtitle] = useState('Live broadcast starts shortly');
  const [savingScene, setSavingScene] = useState(false);

  const previewScene = scenes.find((s) => s.id === previewSceneId) || scenes[0];
  const programScene = scenes.find((s) => s.id === programSceneId) || scenes[0];

  const previewLabel = previewSceneOverride
    ? SOURCE_OPTIONS.find((o) => o.id === previewSceneOverride.primarySourceId)?.[isAr ? 'ar' : 'en'] ||
      previewSceneOverride.primarySourceId
    : previewScene
    ? isAr
      ? previewScene.name_ar || previewScene.name
      : previewScene.name
    : '-';

  const programLabel = programSceneOverride
    ? SOURCE_OPTIONS.find((o) => o.id === programSceneOverride.primarySourceId)?.[isAr ? 'ar' : 'en'] ||
      programSceneOverride.primarySourceId
    : programScene
    ? isAr
      ? programScene.name_ar || programScene.name
      : programScene.name
    : '-';

  const openCreateModal = () => {
    setEditingScene(null);
    setSceneNameEn('');
    setSceneNameAr('');
    setSceneLayout('camera_pip_presentation');
    setPrimarySrc('camera-1');
    setSecondarySrc('presentation-live');
    setPipCorner('bottom-right');
    setPipWidthPct(28);
    setStandbyTitle(isAr ? 'أهلاً بكم في اجتماع الكنيسة' : 'Welcome to Our Service');
    setStandbySubtitle(isAr ? 'سيبدأ البث المباشر بعد قليل' : 'Live broadcast starts shortly');
    setSceneModalOpen(true);
  };

  const openEditModal = (scene: BroadcastScene) => {
    setEditingScene(scene);
    setSceneNameEn(scene.name);
    setSceneNameAr(scene.name_ar);
    setSceneLayout(scene.layout_type);
    setPrimarySrc(scene.config.primarySourceId || 'camera-1');
    setSecondarySrc(scene.config.secondarySourceId || 'presentation-live');
    setPipCorner(scene.config.pipCorner || 'bottom-right');
    setPipWidthPct(scene.config.pipWidthPct || 28);
    setStandbyTitle(scene.config.standbyTitle || '');
    setStandbySubtitle(scene.config.standbySubtitle || '');
    setSceneModalOpen(true);
  };

  const handleSaveScene = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sceneNameEn.trim()) return;
    setSavingScene(true);
    try {
      const payload = {
        name: sceneNameEn.trim(),
        name_ar: sceneNameAr.trim() || sceneNameEn.trim(),
        layout_type: sceneLayout,
        config: {
          layout: sceneLayout,
          primarySourceId: primarySrc,
          secondarySourceId:
            sceneLayout === 'camera_pip_presentation' ||
            sceneLayout === 'presentation_pip_camera' ||
            sceneLayout === 'split_side_by_side'
              ? secondarySrc
              : undefined,
          pipCorner,
          pipWidthPct,
          splitRatio: 0.5,
          showFrameBorder: true,
          standbyTitle: standbyTitle.trim() || undefined,
          standbySubtitle: standbySubtitle.trim() || undefined,
        } satisfies SceneConfig,
      };
      if (editingScene) {
        await onUpdateScene(editingScene.id, payload);
      } else {
        await onCreateScene(payload);
      }
      setSceneModalOpen(false);
    } finally {
      setSavingScene(false);
    }
  };

  const getLayoutIcon = (layout: SceneLayoutType) => {
    switch (layout) {
      case 'full_camera':
        return Video;
      case 'full_presentation':
        return MonitorPlay;
      case 'camera_pip_presentation':
      case 'presentation_pip_camera':
        return PictureInPicture2;
      case 'split_side_by_side':
        return Columns2;
      case 'poster_standby':
        return ImageIcon;
      default:
        return Monitor;
    }
  };

  const masterVuPct =
    masterAudio && !masterAudio.muted
      ? Math.max(0, Math.min(100, ((masterAudio.levelDb + 60) / 60) * 100))
      : 0;

  return (
    <div className="space-y-4">
      {/* Compact Broadcast Telemetry & Workspace Mode Switcher */}
      <div
        data-testid="studio-program-status-bar"
        className="studio-surface rounded-2xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5 text-xs"
      >
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          {/* [Preview | Program | Dual] Switcher */}
          <div className="inline-flex items-center p-1 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)]">
            <button
              type="button"
              data-testid="studio-monitor-view-preview"
              onClick={() => setMonitorMode('preview')}
              className={`px-3 py-1.5 min-h-[36px] rounded-lg text-xs font-bold transition-all cursor-pointer ${
                monitorMode === 'preview'
                  ? 'studio-btn-turquoise shadow-[var(--shadow-sm)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {isAr ? 'المعاينة PVW' : 'Preview'}
            </button>
            <button
              type="button"
              data-testid="studio-monitor-view-program"
              onClick={() => setMonitorMode('program')}
              className={`px-3 py-1.5 min-h-[36px] rounded-lg text-xs font-bold transition-all cursor-pointer ${
                monitorMode === 'program'
                  ? 'bg-[var(--semantic-live-solid)] text-white shadow-[var(--shadow-sm)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {isAr ? 'البث PGM' : 'Program'}
            </button>
            <button
              type="button"
              data-testid="studio-monitor-view-dual"
              onClick={() => setMonitorMode('dual')}
              className={`hidden lg:inline-flex items-center gap-1 px-3 py-1.5 min-h-[36px] rounded-lg text-xs font-bold transition-all cursor-pointer ${
                monitorMode === 'dual'
                  ? 'studio-btn-primary shadow-[var(--shadow-sm)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Columns2 className="w-3.5 h-3.5" />
              <span>{isAr ? 'معاً' : 'Dual'}</span>
            </button>
          </div>

          <div className="inline-flex items-center gap-1.5">
            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-[var(--semantic-live-solid)] text-white">
              PGM
            </span>
            <span className="font-bold text-[var(--text-primary)] truncate max-w-[140px]" data-testid="status-pgm-scene-name">
              {programLabel}
            </span>
          </div>

          <span className="text-[var(--border-strong)] hidden sm:inline">|</span>

          <div className="inline-flex items-center gap-1.5">
            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-[var(--accent-turquoise)] text-[#0E202B]">
              PVW
            </span>
            <span className="font-semibold text-[var(--text-secondary)] truncate max-w-[140px]" data-testid="status-pvw-scene-name">
              {previewLabel}
            </span>
          </div>

          {transitionInProgress && (
            <span className="px-2 py-0.5 rounded bg-[var(--accent-orange)] text-[#122330] text-[10px] font-bold">
              {isAr ? 'جاري الانتقال' : 'TRANSITIONING'}
            </span>
          )}
          {fadeToBlackActive && (
            <span className="px-1.5 py-0.5 rounded bg-[var(--bg-monitor)] text-[var(--semantic-danger)] border border-[var(--semantic-danger)] text-[10px] font-bold">
              FTB
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 font-mono-tabular text-[11px] text-[var(--text-secondary)]">
          <div className="flex items-center gap-1.5 px-2 py-1 rounded-lg studio-well">
            <Volume2 className="w-3.5 h-3.5 text-[var(--accent-ink)]" />
            <div className="w-14 h-1.5 rounded-full bg-[var(--bg-monitor)] overflow-hidden">
              <div
                className="h-full transition-[width] duration-75"
                style={{
                  width: `${masterVuPct}%`,
                  background:
                    masterVuPct > 85
                      ? 'var(--semantic-danger)'
                      : masterVuPct > 65
                      ? 'var(--accent-orange)'
                      : 'var(--accent-turquoise)',
                }}
              />
            </div>
            <button
              type="button"
              disabled={!canManageInputs}
              onClick={onToggleMasterMute}
              className={`p-1 rounded cursor-pointer ${
                masterAudio?.muted ? 'text-[var(--semantic-danger)]' : 'text-[var(--text-secondary)]'
              }`}
              aria-label={isAr ? 'كتم المخرج الرئيسي' : 'Mute Master'}
            >
              {masterAudio?.muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
            </button>
          </div>
          <span className="hidden sm:inline">
            {encoderResolution} · {encoderFps}fps · {health.bitrateKbps}kbps
          </span>
        </div>
      </div>

      {/* Main Video Monitor Workspace (both canvases stay DOM-mounted for zero frame loss!) */}
      <section className="studio-surface rounded-2xl p-3.5 space-y-3">
        <div className={`grid gap-4 ${monitorMode === 'dual' ? 'grid-cols-1 xl:grid-cols-2' : 'grid-cols-1'}`}>
          {/* PREVIEW (NEXT) MONITOR */}
          <div className={monitorMode === 'program' ? 'hidden' : 'space-y-2.5'}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-2.5 h-2.5 rounded-full bg-[var(--accent-turquoise)] shrink-0" />
                <h3 className="text-xs font-bold tracking-wide uppercase text-[var(--text-primary)] whitespace-nowrap">
                  {isAr ? 'المعاينة (PVW)' : 'Preview (PVW)'}
                </h3>
                <span className="text-xs text-[var(--text-secondary)] truncate">{previewLabel}</span>
              </div>
              <button
                type="button"
                onClick={onToggleSafeArea}
                data-testid="studio-toggle-safe-area"
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 min-h-[36px] rounded-lg text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                  safeAreaOverlay
                    ? 'bg-[var(--accent-secondary-tint)] text-[var(--accent-ink)] border border-[var(--accent-turquoise)]'
                    : 'studio-btn-secondary'
                }`}
              >
                <Grid className="w-3.5 h-3.5" />
                <span>{isAr ? 'شبكة الأمان' : 'Safe Area'}</span>
              </button>
            </div>
            <div className="relative aspect-video w-full rounded-xl overflow-hidden bg-[var(--bg-monitor)] border-2 border-[var(--accent-turquoise)]/85 shadow-[var(--glow-turquoise)]">
              <canvas
                ref={previewCanvasRef}
                width={960}
                height={540}
                data-testid="studio-preview-canvas"
                className="w-full h-full object-contain block"
              />
            </div>
          </div>

          {/* PROGRAM (LIVE OUTPUT) MONITOR */}
          <div className={monitorMode === 'preview' ? 'hidden' : 'space-y-2.5'}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <LiveBeacon active={isLiveStreaming || recordingState === 'recording'} />
                <h3 className="text-xs font-bold tracking-wide uppercase text-[var(--semantic-live)] whitespace-nowrap">
                  {isAr ? 'البث المباشر (PGM)' : 'Program (Live PGM)'}
                </h3>
                <span className="text-xs text-[var(--text-secondary)] truncate">{programLabel}</span>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    onUpdatePreviewProgramSettings({
                      confirmProgramSwitch: !previewProgramSettings.confirmProgramSwitch,
                    })
                  }
                  data-testid="studio-program-protect-toggle"
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[36px] rounded-lg text-[11px] font-semibold cursor-pointer ${
                    previewProgramSettings.confirmProgramSwitch
                      ? 'studio-btn-orange'
                      : 'studio-btn-secondary'
                  }`}
                >
                  <Lock className="w-3 h-3" />
                  <span>{isAr ? 'حماية البث' : 'PGM Guard'}</span>
                </button>

                <button
                  type="button"
                  onClick={onEmergencyBlack}
                  disabled={!canSwitchScenes}
                  data-testid="studio-emergency-black"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[36px] rounded-lg text-[11px] font-bold bg-[var(--semantic-danger)]/12 text-[var(--semantic-danger)] border border-[var(--semantic-danger)]/35 hover:bg-[var(--semantic-danger-solid)] hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                >
                  <ShieldAlert className="w-3.5 h-3.5" />
                  <span>BLACK</span>
                </button>
              </div>
            </div>

            <div
              className={`relative aspect-video w-full rounded-xl overflow-hidden bg-[var(--bg-monitor)] border-2 shadow-[var(--shadow-panel)] ${
                isLiveStreaming ? 'border-[var(--semantic-live)]' : 'border-[var(--border-strong)]'
              }`}
            >
              <canvas
                ref={programCanvasRef}
                width={1280}
                height={720}
                data-testid="studio-program-canvas"
                className="w-full h-full object-contain block"
              />
            </div>
          </div>
        </div>

        {/* Always-accessible Quick Preview Source Cue Strip */}
        <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[var(--border-hairline)]">
          <span className="text-[11px] font-bold text-[var(--text-muted)] px-1">
            {isAr ? 'تجهيز المعاينة (PVW):' : 'Cue to Preview:'}
          </span>
          {SOURCE_OPTIONS.map((opt) => {
            const activePvwSrc = previewSceneOverride?.primarySourceId || previewScene?.config.primarySourceId;
            const isActive = activePvwSrc === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                data-testid={`pvw-source-${opt.id}`}
                onClick={() => onSelectPreviewSource(opt.id)}
                className={`px-2.5 py-1.5 min-h-[36px] rounded-lg text-[11px] font-semibold cursor-pointer ${
                  isActive
                    ? 'studio-btn-turquoise'
                    : 'studio-btn-secondary'
                }`}
              >
                {isAr ? opt.ar : opt.en}
              </button>
            );
          })}
        </div>
      </section>

      {/* Central Touch-Friendly Transition & Slide Desk */}
      <div className="studio-surface rounded-2xl p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onCut}
              disabled={!canSwitchScenes}
              data-testid="studio-cut-btn"
              className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[44px] rounded-xl studio-btn-secondary font-extrabold text-xs whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              <Scissors className="w-3.5 h-3.5" />
              <span>CUT</span>
            </button>

            <button
              type="button"
              onClick={onAutoTransition}
              disabled={!canSwitchScenes}
              data-testid="studio-auto-transition-btn"
              className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[44px] rounded-xl studio-btn-primary font-extrabold text-xs whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              <ArrowLeftRight className="w-3.5 h-3.5" />
              <span>AUTO</span>
            </button>

            <button
              type="button"
              onClick={onFadeTransition}
              disabled={!canSwitchScenes}
              data-testid="studio-fade-btn"
              className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[44px] rounded-xl studio-btn-secondary font-bold text-xs whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              <span>FADE</span>
            </button>

            <button
              type="button"
              onClick={onTakeTransition}
              disabled={!canSwitchScenes}
              data-testid="studio-take-btn"
              className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[44px] rounded-xl bg-[var(--semantic-live-solid)] text-white font-extrabold text-xs whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>TAKE</span>
            </button>

            <button
              type="button"
              onClick={onToggleFadeToBlack}
              disabled={!canSwitchScenes}
              data-testid="studio-ftb-btn"
              className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 min-h-[44px] rounded-xl font-extrabold text-xs whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 ${
                fadeToBlackActive
                  ? 'bg-[var(--bg-monitor)] text-[var(--semantic-danger)] border-2 border-[var(--semantic-danger)]'
                  : 'bg-[var(--semantic-danger)]/12 text-[var(--semantic-danger)] border border-[var(--semantic-danger)]/40 hover:bg-[var(--semantic-danger)]/20'
              }`}
            >
              <span>{fadeToBlackActive ? (isAr ? 'إلغاء FTB' : 'RESTORE FTB') : 'FTB'}</span>
            </button>
          </div>

          {/* Live Slide Deck Stepping & Quick Local Rec */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5 px-2.5 py-1.5 min-h-[44px] rounded-xl studio-well text-xs">
              <Radio className="w-3.5 h-3.5 text-[var(--accent-ink)] shrink-0" />
              <span className="font-medium text-[var(--text-secondary)] truncate max-w-[130px]">
                {state.activeTitle || (isAr ? 'شرائح Churchly' : 'Slides')}
              </span>
              <span className="font-mono-tabular text-[11px] text-[var(--text-muted)] whitespace-nowrap">
                {state.slides.length > 0 ? `${state.currentSlideIndex + 1}/${state.slides.length}` : '0/0'}
              </span>
            </div>

            <button
              type="button"
              onClick={onPrevSlide}
              aria-label={isAr ? 'الشريحة السابقة' : 'Previous Slide'}
              className="p-2.5 min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl studio-btn-secondary cursor-pointer"
            >
              <ChevronRight className="w-4 h-4 ltr:rotate-180" />
            </button>
            <button
              type="button"
              onClick={onNextSlide}
              aria-label={isAr ? 'الشريحة التالية' : 'Next Slide'}
              className="p-2.5 min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl studio-btn-secondary cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4 ltr:rotate-180" />
            </button>
            <button
              type="button"
              onClick={onToggleSlideBlack}
              className={`px-3 py-2 min-h-[44px] rounded-xl text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                state.isBlackScreen ? 'bg-[var(--semantic-danger-solid)] text-white' : 'studio-btn-secondary'
              }`}
            >
              {state.isBlackScreen
                ? isAr
                  ? 'استعادة الشريحة'
                  : 'Restore Slides'
                : isAr
                ? 'تعتيم الشريحة'
                : 'Black Slides'}
            </button>
            <button
              type="button"
              onClick={onOpenProjector}
              className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[44px] rounded-xl studio-btn-secondary text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Monitor className="w-3.5 h-3.5" />
              <span>{isAr ? 'البروجكتور' : 'Projector'}</span>
            </button>
          </div>
        </div>

        {/* Collapsible Transition Timing, Overlay Scope & Quick Rec Controls */}
        <CollapsiblePanel
          title={isAr ? 'إعدادات الانتقال والطبقات والتسجيل السريع' : 'Transition Settings, Overlay Scopes & Quick Rec'}
          subtitle={`${previewProgramSettings.transitionType.toUpperCase()} · ${previewProgramSettings.transitionDurationMs}ms · ${previewProgramSettings.transitionEasing}`}
          icon={Sliders}
          testId="studio-transition-settings-panel"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 px-3 py-2 rounded-xl studio-well">
              <select
                id="studio-transition-select"
                data-testid="studio-transition-select"
                value={previewProgramSettings.transitionType}
                onChange={(e) =>
                  onUpdatePreviewProgramSettings({ transitionType: e.target.value as StudioTransitionType })
                }
                className="bg-transparent text-xs font-semibold text-[var(--text-primary)] focus:outline-none cursor-pointer"
              >
                <option value="crossfade">{isAr ? 'تلاشي متداخل (Crossfade)' : 'Crossfade'}</option>
                <option value="fade">{isAr ? 'تلاشي عبر الأسود (Fade)' : 'Fade via Black'}</option>
                <option value="dissolve">{isAr ? 'ذوبان ناعم (Dissolve)' : 'Dissolve'}</option>
                <option value="slide-left">{isAr ? 'انزلاق لليسار (Slide Left)' : 'Slide Left'}</option>
                <option value="slide-right">{isAr ? 'انزلاق لليمين (Slide Right)' : 'Slide Right'}</option>
                <option value="wipe-left">{isAr ? 'مسح لليسار (Wipe Left)' : 'Wipe Left'}</option>
                <option value="wipe-right">{isAr ? 'مسح لليمين (Wipe Right)' : 'Wipe Right'}</option>
                <option value="wipe-up">{isAr ? 'مسح للأعلى (Wipe Up)' : 'Wipe Up'}</option>
                <option value="wipe-down">{isAr ? 'مسح للأسفل (Wipe Down)' : 'Wipe Down'}</option>
                <option value="cut">{isAr ? 'قطع فوري (Cut)' : 'Cut'}</option>
              </select>

              <span className="text-[11px] font-mono-tabular text-[var(--text-muted)]">
                {previewProgramSettings.transitionDurationMs}ms
              </span>
              <input
                type="range"
                aria-label={isAr ? 'مدة الانتقال بالمللي ثانية' : 'Transition duration ms'}
                min={100}
                max={2000}
                step={50}
                value={previewProgramSettings.transitionDurationMs}
                onChange={(e) =>
                  onUpdatePreviewProgramSettings({ transitionDurationMs: Number(e.target.value) })
                }
                className="w-24 accent-[var(--accent-primary)] cursor-pointer"
              />

              <select
                aria-label={isAr ? 'منحنى السرعة' : 'Transition Easing'}
                data-testid="studio-transition-easing-select"
                value={previewProgramSettings.transitionEasing}
                onChange={(e) =>
                  onUpdatePreviewProgramSettings({ transitionEasing: e.target.value as TransitionEasing })
                }
                className="bg-transparent text-xs font-medium text-[var(--text-secondary)] focus:outline-none cursor-pointer"
              >
                <option value="ease-in-out">Ease In-Out</option>
                <option value="ease-out">Ease Out</option>
                <option value="cubic">Cubic</option>
                <option value="linear">Linear</option>
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <label className="inline-flex items-center gap-1.5 text-[var(--text-muted)]">
                <span>{isAr ? 'الشعار:' : 'Logo:'}</span>
                <select
                  value={previewProgramSettings.logoScope}
                  onChange={(e) =>
                    onUpdatePreviewProgramSettings({ logoScope: e.target.value as 'global' | 'scene' })
                  }
                  className="px-2 py-1.5 rounded-lg studio-well text-xs text-[var(--text-primary)]"
                >
                  <option value="global">{isAr ? 'عام لكل المشاهد' : 'Global'}</option>
                  <option value="scene">{isAr ? 'حسب المشهد' : 'Per-Scene'}</option>
                </select>
              </label>
              <label className="inline-flex items-center gap-1.5 text-[var(--text-muted)]">
                <span>{isAr ? 'الشريط السفلي:' : 'Lower 3rd:'}</span>
                <select
                  value={previewProgramSettings.lowerThirdScope}
                  onChange={(e) =>
                    onUpdatePreviewProgramSettings({ lowerThirdScope: e.target.value as 'global' | 'scene' })
                  }
                  className="px-2 py-1.5 rounded-lg studio-well text-xs text-[var(--text-primary)]"
                >
                  <option value="global">{isAr ? 'عام لكل المشاهد' : 'Global'}</option>
                  <option value="scene">{isAr ? 'حسب المشهد' : 'Per-Scene'}</option>
                </select>
              </label>

              {/* Quick Local Recording Strip */}
              <div className="flex items-center gap-1.5">
                {recordingState === 'idle' ? (
                  <button
                    type="button"
                    disabled={!canManageRecordings}
                    data-testid="switcher-rec-start-btn"
                    onClick={onStartRecording}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[38px] rounded-xl studio-btn-secondary text-xs font-bold cursor-pointer disabled:opacity-50"
                  >
                    <CircleDot className="w-3.5 h-3.5 text-[var(--semantic-live)]" />
                    <span>{isAr ? 'بدء التسجيل' : 'Start Rec'}</span>
                  </button>
                ) : (
                  <>
                    <span className="font-mono-tabular text-xs font-bold px-2 py-1 rounded-lg bg-[var(--semantic-live)]/12 text-[var(--semantic-live)]">
                      {recordingState === 'paused' ? 'PAUSED ' : 'REC '}
                      {formatStudioClock(localRecordingSec)}
                    </span>
                    {recordingState === 'recording' ? (
                      <button
                        type="button"
                        disabled={!canManageRecordings}
                        data-testid="switcher-rec-pause-btn"
                        onClick={onPauseRecording}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[38px] rounded-xl studio-btn-secondary text-xs font-bold cursor-pointer"
                      >
                        <Pause className="w-3.5 h-3.5" />
                        <span>{isAr ? 'إيقاف مؤقت' : 'Pause'}</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={!canManageRecordings}
                        data-testid="switcher-rec-resume-btn"
                        onClick={onResumeRecording}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[38px] rounded-xl studio-btn-primary text-xs font-bold cursor-pointer"
                      >
                        <Play className="w-3.5 h-3.5" />
                        <span>{isAr ? 'استئناف' : 'Resume'}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={!canManageRecordings}
                      data-testid="switcher-rec-stop-btn"
                      onClick={onStopRecording}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[38px] rounded-xl bg-[var(--semantic-danger-solid)] text-white text-xs font-bold cursor-pointer"
                    >
                      <Square className="w-3.5 h-3.5" />
                      <span>{isAr ? 'إنهاء' : 'Stop'}</span>
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        </CollapsiblePanel>
      </div>

      {/* Scene Switcher Grid */}
      <section className="studio-surface rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-[var(--accent-ink)]" />
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              {isAr ? 'مشاهد البث المباشر' : 'Broadcast Scenes'}
            </h3>
          </div>
          <button
            type="button"
            onClick={openCreateModal}
            disabled={!canSwitchScenes}
            data-testid="studio-add-scene-btn"
            className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-xl studio-btn-primary text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{isAr ? 'مشهد جديد' : 'New Scene'}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {scenes.map((scene, sceneIdx) => {
            const Icon = getLayoutIcon(scene.layout_type);
            const isPreview = scene.id === previewSceneId;
            const isProgram = scene.id === programSceneId;
            const sceneHasLogo =
              previewProgramSettings.logoScope === 'global' ||
              previewProgramSettings.logoSceneIds.includes(scene.id);
            const sceneHasLt =
              previewProgramSettings.lowerThirdScope === 'global' ||
              previewProgramSettings.lowerThirdSceneIds.includes(scene.id);
            return (
              <div
                key={scene.id}
                data-testid={`studio-scene-card-${scene.id}`}
                className={`rounded-xl p-3 border transition-all flex flex-col justify-between gap-2.5 ${
                  isProgram
                    ? 'bg-[var(--semantic-live)]/8 border-[var(--semantic-live)] shadow-[var(--shadow-sm)]'
                    : isPreview
                    ? 'bg-[var(--accent-turquoise)]/10 border-[var(--accent-turquoise)] shadow-[var(--glow-turquoise)]'
                    : 'bg-[var(--bg-surface-subtle)] border-[var(--border-hairline)] studio-card-hover'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="w-8 h-8 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] flex items-center justify-center shrink-0">
                      <Icon className="w-4 h-4 text-[var(--accent-ink)]" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-[var(--text-primary)] truncate">
                        {sceneIdx < 9 ? `[${sceneIdx + 1}] ` : ''}
                        {isAr ? scene.name_ar || scene.name : scene.name}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)] truncate">
                        {scene.layout_type.replace(/_/g, ' ')}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {isProgram && (
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-[var(--semantic-live-solid)] text-white">
                        PGM
                      </span>
                    )}
                    {isPreview && (
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-[var(--accent-turquoise)] text-[#0E202B]">
                        PVW
                      </span>
                    )}
                  </div>
                </div>

                {(previewProgramSettings.logoScope === 'scene' ||
                  previewProgramSettings.lowerThirdScope === 'scene') && (
                  <div className="flex flex-wrap items-center gap-2 text-[10px] text-[var(--text-muted)]">
                    {previewProgramSettings.logoScope === 'scene' && (
                      <label className="inline-flex items-center gap-1 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={sceneHasLogo}
                          onChange={(e) => {
                            const nextIds = e.target.checked
                              ? [...new Set([...previewProgramSettings.logoSceneIds, scene.id])]
                              : previewProgramSettings.logoSceneIds.filter((id) => id !== scene.id);
                            onUpdatePreviewProgramSettings({ logoSceneIds: nextIds });
                          }}
                        />
                        <span>{isAr ? 'الشعار' : 'Logo'}</span>
                      </label>
                    )}
                    {previewProgramSettings.lowerThirdScope === 'scene' && (
                      <label className="inline-flex items-center gap-1 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={sceneHasLt}
                          onChange={(e) => {
                            const nextIds = e.target.checked
                              ? [...new Set([...previewProgramSettings.lowerThirdSceneIds, scene.id])]
                              : previewProgramSettings.lowerThirdSceneIds.filter((id) => id !== scene.id);
                            onUpdatePreviewProgramSettings({ lowerThirdSceneIds: nextIds });
                          }}
                        />
                        <span>{isAr ? 'شريط سفلي' : 'Lower 3rd'}</span>
                      </label>
                    )}
                  </div>
                )}

                <div className="flex items-center justify-between gap-1.5 pt-1 border-t border-[var(--border-hairline)]">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      data-testid={`studio-scene-pvw-${scene.id}`}
                      onClick={() => onSelectPreviewScene(scene.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[38px] rounded-lg studio-btn-secondary text-[11px] font-semibold whitespace-nowrap cursor-pointer"
                    >
                      <Eye className="w-3 h-3" />
                      <span>{isAr ? 'معاينة' : 'Preview'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={!canSwitchScenes}
                      data-testid={`studio-scene-live-${scene.id}`}
                      onClick={() => onTakeSceneLiveDirect(scene.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[38px] rounded-lg studio-btn-primary text-[11px] font-semibold whitespace-nowrap cursor-pointer disabled:opacity-50"
                    >
                      <Sparkles className="w-3 h-3" />
                      <span>{isAr ? 'للبث' : 'Take Live'}</span>
                    </button>
                  </div>
                  {!scene.is_builtin && canSwitchScenes && (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openEditModal(scene)}
                        aria-label={`Edit scene ${scene.name}`}
                        className="p-2 rounded-lg studio-btn-secondary cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteScene(scene.id)}
                        aria-label={`Delete scene ${scene.name}`}
                        className="p-2 rounded-lg text-[var(--semantic-danger)] hover:bg-[var(--semantic-danger)]/10 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Custom Scene Create / Edit Modal */}
      <AnimatedModal
        open={sceneModalOpen}
        onClose={() => setSceneModalOpen(false)}
        ariaLabel={editingScene ? 'Edit Broadcast Scene' : 'Create Broadcast Scene'}
      >
        <form onSubmit={handleSaveScene} className="p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-[var(--border-hairline)] pb-3">
            <h4 className="text-sm font-bold text-[var(--text-primary)]">
              {editingScene
                ? isAr
                  ? 'تعديل مشهد البث'
                  : 'Edit Broadcast Scene'
                : isAr
                ? 'إنشاء مشهد بث مخصص'
                : 'Create Custom Broadcast Scene'}
            </h4>
            <button
              type="button"
              onClick={() => setSceneModalOpen(false)}
              aria-label="Close modal"
              className="p-1.5 rounded-lg studio-btn-secondary cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                {isAr ? 'الاسم بالإنجليزية' : 'Scene Name (English)'}
              </label>
              <input
                type="text"
                required
                value={sceneNameEn}
                onChange={(e) => setSceneNameEn(e.target.value)}
                placeholder="Youth Worship Split"
                className="w-full px-3 py-2 rounded-xl studio-well text-xs text-[var(--text-primary)]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                {isAr ? 'الاسم بالعربية' : 'Scene Name (Arabic)'}
              </label>
              <input
                type="text"
                value={sceneNameAr}
                onChange={(e) => setSceneNameAr(e.target.value)}
                placeholder="تسبيح الشباب"
                className="w-full px-3 py-2 rounded-xl studio-well text-xs text-[var(--text-primary)]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              {isAr ? 'تخطيط المشهد' : 'Scene Layout'}
            </label>
            <select
              value={sceneLayout}
              onChange={(e) => setSceneLayout(e.target.value as SceneLayoutType)}
              className="w-full px-3 py-2 rounded-xl studio-well text-xs text-[var(--text-primary)]"
            >
              <option value="full_camera">{isAr ? 'كاميرا كاملة' : 'Full Camera'}</option>
              <option value="full_presentation">{isAr ? 'شرائح Churchly كاملة' : 'Full Presentation Slides'}</option>
              <option value="camera_pip_presentation">{isAr ? 'كاميرا + شرائح مصغرة (PiP)' : 'Camera + Slides PiP'}</option>
              <option value="presentation_pip_camera">{isAr ? 'شرائح + كاميرا مصغرة (PiP)' : 'Slides + Camera PiP'}</option>
              <option value="split_side_by_side">{isAr ? 'تقسيم جانبي (Split Screen)' : 'Side-by-Side Split'}</option>
              <option value="poster_standby">{isAr ? 'بوستر انتظار' : 'Standby Poster'}</option>
              <option value="black_standby">{isAr ? 'شاشة سوداء' : 'Black Screen'}</option>
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                {isAr ? 'المصدر الأساسي' : 'Primary Source'}
              </label>
              <select
                value={primarySrc}
                onChange={(e) => setPrimarySrc(e.target.value)}
                className="w-full px-3 py-2 rounded-xl studio-well text-xs text-[var(--text-primary)]"
              >
                {SOURCE_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {isAr ? opt.ar : opt.en}
                  </option>
                ))}
              </select>
            </div>

            {(sceneLayout === 'camera_pip_presentation' ||
              sceneLayout === 'presentation_pip_camera' ||
              sceneLayout === 'split_side_by_side') && (
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  {isAr ? 'المصدر الثانوي' : 'Secondary Source'}
                </label>
                <select
                  value={secondarySrc}
                  onChange={(e) => setSecondarySrc(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl studio-well text-xs text-[var(--text-primary)]"
                >
                  {SOURCE_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {isAr ? opt.ar : opt.en}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {(sceneLayout === 'camera_pip_presentation' || sceneLayout === 'presentation_pip_camera') && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  {isAr ? 'موقع الإطار المصغر (PiP)' : 'PiP Corner'}
                </label>
                <select
                  value={pipCorner}
                  onChange={(e) => setPipCorner(e.target.value as SceneConfig['pipCorner'])}
                  className="w-full px-3 py-2 rounded-xl studio-well text-xs text-[var(--text-primary)]"
                >
                  <option value="bottom-right">{isAr ? 'أسفل اليمين' : 'Bottom Right'}</option>
                  <option value="bottom-left">{isAr ? 'أسفل اليسار' : 'Bottom Left'}</option>
                  <option value="top-right">{isAr ? 'أعلى اليمين' : 'Top Right'}</option>
                  <option value="top-left">{isAr ? 'أعلى اليسار' : 'Top Left'}</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  {isAr ? `حجم الإطار (${pipWidthPct}%)` : `PiP Width (${pipWidthPct}%)`}
                </label>
                <input
                  type="range"
                  min={18}
                  max={45}
                  value={pipWidthPct}
                  onChange={(e) => setPipWidthPct(Number(e.target.value))}
                  className="w-full accent-[var(--accent-primary)] mt-2"
                />
              </div>
            </div>
          )}

          {sceneLayout === 'poster_standby' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  {isAr ? 'عنوان شاشة الانتظار' : 'Standby Title'}
                </label>
                <input
                  type="text"
                  value={standbyTitle}
                  onChange={(e) => setStandbyTitle(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl studio-well text-xs text-[var(--text-primary)]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  {isAr ? 'النص الفرعي' : 'Standby Subtitle'}
                </label>
                <input
                  type="text"
                  value={standbySubtitle}
                  onChange={(e) => setStandbySubtitle(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl studio-well text-xs text-[var(--text-primary)]"
                />
              </div>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border-hairline)]">
            <button
              type="button"
              onClick={() => setSceneModalOpen(false)}
              className="px-4 py-2 rounded-xl studio-btn-secondary text-xs font-medium cursor-pointer"
            >
              {isAr ? 'إلغاء' : 'Cancel'}
            </button>
            <button
              type="submit"
              disabled={savingScene}
              className="px-4 py-2 rounded-xl studio-btn-primary text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              {savingScene ? (isAr ? 'جاري الحفظ...' : 'Saving...') : isAr ? 'حفظ المشهد' : 'Save Scene'}
            </button>
          </div>
        </form>
      </AnimatedModal>
    </div>
  );
};
