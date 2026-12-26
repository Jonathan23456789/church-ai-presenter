// © 2026 Jonathan. All Rights Reserved.
import React, { useEffect, useRef, useState } from 'react';
import {
  Eye,
  EyeOff,
  Grid,
  GripVertical,
  Maximize2,
  Minimize2,
  Radio,
  Save,
  Sparkles,
  Volume2,
} from 'lucide-react';
import type {
  AudioChannelState,
  BroadcastScene,
  MultiviewConfig,
  MultiviewGridLayout,
  MultiviewQualityMode,
} from '../../shared/studioTypes';
import { getMultiviewDimensions, reorderMultiviewTiles } from '../../shared/studioUtils';
import type { UILanguage } from '../../shared/types';
import {
  renderMultiviewSourceTile,
  type StudioDrawableSource,
} from '../../utils/studioSlideRenderer';

interface StudioMultiviewTabProps {
  lang: UILanguage;
  config: MultiviewConfig;
  scenes: BroadcastScene[];
  previewSceneId: number;
  programSceneId: number;
  audioChannels: AudioChannelState[];
  encoderResolution: string;
  encoderFps: number;
  getDrawableSourcesSnapshot: () => Map<string, StudioDrawableSource>;
  previewCanvasRef: React.RefObject<HTMLCanvasElement | null>;
  programOutputCanvasRef: React.RefObject<HTMLCanvasElement | null>;
  canSwitchScenes: boolean;
  onUpdateConfig: (next: MultiviewConfig) => void;
  onSaveConfig: (next: MultiviewConfig) => Promise<void>;
  onSendSourceToPreview: (sourceId: string) => void;
  onTakeSourceToProgram: (sourceId: string) => void;
}

const MULTIVIEW_SOURCE_OPTIONS = [
  { id: 'program', en: 'PROGRAM (PGM)', ar: 'البث المباشر (PGM)' },
  { id: 'preview', en: 'PREVIEW (PVW)', ar: 'المعاينة (PVW)' },
  { id: 'camera-1', en: 'Camera 1 (Main)', ar: 'كاميرا ١ (الرئيسية)' },
  { id: 'camera-2', en: 'Camera 2 (Pulpit)', ar: 'كاميرا ٢ (المنبر)' },
  { id: 'camera-3', en: 'Camera 3 (Choir)', ar: 'كاميرا ٣ (التسبيح)' },
  { id: 'presentation-live', en: 'Live Slides (Bible / Hymns)', ar: 'شرائح الكتاب والترانيم' },
  { id: 'screen-1', en: 'Screen Share', ar: 'مشاركة الشاشة' },
  { id: 'poster-1', en: 'Standby Poster', ar: 'بوستر الانتظار' },
  { id: 'video-1', en: 'Video Playback', ar: 'مشغل الفيديو' },
  { id: 'black', en: 'Black Screen', ar: 'شاشة سوداء' },
];

export const StudioMultiviewTab: React.FC<StudioMultiviewTabProps> = ({
  lang,
  config,
  scenes,
  previewSceneId,
  programSceneId,
  audioChannels,
  encoderResolution,
  encoderFps,
  getDrawableSourcesSnapshot,
  previewCanvasRef,
  programOutputCanvasRef,
  canSwitchScenes,
  onUpdateConfig,
  onSaveConfig,
  onSendSourceToPreview,
  onTakeSourceToProgram,
}) => {
  const isAr = lang === 'ar';
  const containerRef = useRef<HTMLDivElement | null>(null);
  const tileCanvasRefs = useRef<Map<string, HTMLCanvasElement>>(new Map());
  const [draggedTileId, setDraggedTileId] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const dims = getMultiviewDimensions(config.layout);
  const visibleTiles = config.tiles.slice(0, dims.maxTiles);

  const previewScene = scenes.find((s) => s.id === previewSceneId);
  const programScene = scenes.find((s) => s.id === programSceneId);

  const isSourceInProgram = (sourceId: string) =>
    sourceId === 'program' ||
    programScene?.config.primarySourceId === sourceId ||
    programScene?.config.secondarySourceId === sourceId;

  const isSourceInPreview = (sourceId: string) =>
    sourceId === 'preview' ||
    previewScene?.config.primarySourceId === sourceId ||
    previewScene?.config.secondarySourceId === sourceId;

  // Throttled shared-source Multiview compositor loop (does NOT duplicate streams or decoders)
  useEffect(() => {
    let rafId = 0;
    let lastDrawMs = 0;
    const intervalMs =
      config.qualityMode === 'high' ? 42 : config.qualityMode === 'low_cpu' ? 160 : 75;

    const tick = (nowMs: number) => {
      rafId = requestAnimationFrame(tick);
      if (nowMs - lastDrawMs < intervalMs) return;
      lastDrawMs = nowMs;

      const sources = getDrawableSourcesSnapshot();
      const timeSec = nowMs / 1000;

      for (const tile of visibleTiles) {
        const canvas = tileCanvasRefs.current.get(tile.id);
        if (!canvas) continue;
        const ctx = canvas.getContext('2d');
        if (!ctx) continue;
        renderMultiviewSourceTile(ctx, canvas.width, canvas.height, tile.sourceId, {
          sources,
          previewCanvas: previewCanvasRef.current,
          programCanvas: programOutputCanvasRef.current,
          timeSec,
          lang,
        });
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [config.qualityMode, getDrawableSourcesSnapshot, lang, previewCanvasRef, programOutputCanvasRef, visibleTiles]);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (containerRef.current?.requestFullscreen) {
        await containerRef.current.requestFullscreen();
      }
    } catch {
      // ignore fullscreen denial in headless context
    }
  };

  const gridClassMap: Record<MultiviewGridLayout, string> = {
    '2x2': 'grid-cols-1 sm:grid-cols-2',
    '3x2': 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3',
    '3x3': 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3',
    '4x2': 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4',
    '4x3': 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4',
  };

  const sourcesSnapshot = getDrawableSourcesSnapshot();

  return (
    <div ref={containerRef} className="space-y-4 bg-[var(--bg-canvas)] rounded-2xl">
      {/* Multiview Control Toolbar */}
      <div className="studio-surface rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-2">
            <Grid className="w-4 h-4 text-[var(--accent-ink)]" />
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              {isAr ? 'شاشة العرض المتعدد (Multiview)' : 'Broadcast Multiview Matrix'}
            </h3>
          </div>

          <div className="flex items-center gap-1 rounded-xl studio-well p-1">
            {(['2x2', '3x2', '3x3', '4x2', '4x3'] as MultiviewGridLayout[]).map((layout) => (
              <button
                key={layout}
                type="button"
                data-testid={`multiview-layout-${layout}`}
                onClick={() => onUpdateConfig({ ...config, layout })}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-mono-tabular font-bold cursor-pointer ${
                  config.layout === layout
                    ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-fg)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface)]'
                }`}
              >
                {layout.replace('x', '×')}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label={isAr ? 'جودة المراقبة' : 'Multiview Monitoring Quality'}
            data-testid="multiview-quality-select"
            value={config.qualityMode}
            onChange={(e) => onUpdateConfig({ ...config, qualityMode: e.target.value as MultiviewQualityMode })}
            className="px-2.5 py-1.5 rounded-xl studio-well text-xs font-medium text-[var(--text-primary)]"
          >
            <option value="high">{isAr ? 'جودة عالية (25fps)' : 'High Quality (25fps)'}</option>
            <option value="balanced">{isAr ? 'متوازن (13fps)' : 'Balanced (13fps)'}</option>
            <option value="low_cpu">{isAr ? 'توفير المعالج (Low CPU)' : 'Low CPU (6fps)'}</option>
          </select>

          <button
            type="button"
            data-testid="multiview-toggle-labels"
            onClick={() => onUpdateConfig({ ...config, showLabels: !config.showLabels })}
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-medium cursor-pointer ${
              config.showLabels ? 'studio-btn-secondary' : 'bg-[var(--bg-surface-subtle)] text-[var(--text-muted)]'
            }`}
          >
            {config.showLabels ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            <span>{isAr ? 'العناوين' : 'Labels'}</span>
          </button>

          <button
            type="button"
            onClick={() => onUpdateConfig({ ...config, showAudioMeters: !config.showAudioMeters })}
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-medium cursor-pointer ${
              config.showAudioMeters ? 'studio-btn-secondary' : 'bg-[var(--bg-surface-subtle)] text-[var(--text-muted)]'
            }`}
          >
            <Volume2 className="w-3.5 h-3.5" />
            <span>{isAr ? 'مؤشر الصوت' : 'Audio'}</span>
          </button>

          <button
            type="button"
            onClick={() =>
              onUpdateConfig({
                ...config,
                tileCompactness: config.tileCompactness === 'compact' ? 'normal' : 'compact',
              })
            }
            className="px-2.5 py-1.5 rounded-xl studio-btn-secondary text-xs font-medium cursor-pointer"
          >
            {config.tileCompactness === 'compact'
              ? isAr
                ? 'حجم قياسي'
                : 'Normal Size'
              : isAr
              ? 'مضغوط'
              : 'Compact'}
          </button>

          <button
            type="button"
            data-testid="multiview-save-layout-btn"
            onClick={() => onSaveConfig(config)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl studio-btn-primary text-xs font-bold cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{isAr ? 'حفظ التخطيط' : 'Save Layout'}</span>
          </button>

          <button
            type="button"
            data-testid="multiview-fullscreen-btn"
            onClick={toggleFullscreen}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl studio-btn-secondary text-xs font-semibold cursor-pointer"
          >
            {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            <span>{isFullscreen ? (isAr ? 'خروج' : 'Exit') : isAr ? 'ملء الشاشة' : 'Fullscreen'}</span>
          </button>
        </div>
      </div>

      {/* Multiview Tile Grid */}
      <div
        data-testid="multiview-grid"
        className={`grid ${gridClassMap[config.layout]} ${config.tileCompactness === 'compact' ? 'gap-2' : 'gap-3.5'}`}
      >
        {visibleTiles.map((tile, idx) => {
          const inProgram = isSourceInProgram(tile.sourceId);
          const inPreview = isSourceInPreview(tile.sourceId);
          const srcInfo = sourcesSnapshot.get(tile.sourceId);
          const isConnected =
            tile.sourceId === 'program' ||
            tile.sourceId === 'preview' ||
            tile.sourceId === 'presentation-live' ||
            tile.sourceId === 'black' ||
            Boolean(srcInfo?.connected);

          const ch = tile.audioChannelId
            ? audioChannels.find((c) => c.id === tile.audioChannelId)
            : audioChannels.find((c) => c.id === 'master');
          const vuPct = ch && !ch.muted && ch.enabled ? Math.max(0, Math.min(100, ((ch.levelDb + 60) / 60) * 100)) : 0;

          return (
            <div
              key={tile.id}
              draggable
              onDragStart={() => setDraggedTileId(tile.id)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => {
                if (!draggedTileId || draggedTileId === tile.id) return;
                const nextTiles = reorderMultiviewTiles(config.tiles, draggedTileId, tile.id);
                onUpdateConfig({ ...config, tiles: nextTiles });
                setDraggedTileId(null);
              }}
              data-testid={`multiview-tile-${tile.sourceId}`}
              className={`rounded-xl overflow-hidden border-2 bg-[var(--bg-monitor)] transition-all flex flex-col ${
                inProgram
                  ? 'border-[var(--semantic-live)] shadow-[0_0_0_1px_var(--semantic-live)]'
                  : inPreview
                  ? 'border-[var(--accent-turquoise)] shadow-[var(--glow-turquoise)]'
                  : 'border-[var(--border-strong)] hover:border-[var(--accent-primary)]'
              }`}
            >
              {/* Video Tile Canvas */}
              <div className="relative aspect-video w-full bg-[var(--bg-monitor)] group">
                <canvas
                  ref={(el) => {
                    if (el) tileCanvasRefs.current.set(tile.id, el);
                    else tileCanvasRefs.current.delete(tile.id);
                  }}
                  width={config.qualityMode === 'high' ? 640 : 480}
                  height={config.qualityMode === 'high' ? 360 : 270}
                  className="w-full h-full object-contain block"
                />

                {/* Top Overlay Tally & Signal Status */}
                {config.showLabels && (
                  <div className="absolute top-2 inset-x-2 flex items-center justify-between gap-1.5 pointer-events-none">
                    <div className="flex items-center gap-1">
                      <span className="text-[10px] font-mono-tabular font-bold px-1.5 py-0.5 rounded bg-[#0F1B26]/80 text-white/90">
                        #{idx + 1}
                      </span>
                      {inProgram ? (
                        <span className="text-[10px] font-extrabold px-2 py-0.5 rounded bg-[var(--semantic-live-solid)] text-white">
                          PROGRAM
                        </span>
                      ) : inPreview ? (
                        <span className="text-[10px] font-extrabold px-2 py-0.5 rounded bg-[var(--accent-turquoise)] text-[#0E202B]">
                          PREVIEW
                        </span>
                      ) : isConnected ? (
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-[var(--accent-primary)] text-white">
                          {isAr ? 'متصل' : 'CONNECTED'}
                        </span>
                      ) : (
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#0F1B26]/80 text-white/70">
                          {isAr ? 'لا توجد إشارة' : 'NO SIGNAL'}
                        </span>
                      )}
                    </div>

                    {config.showResolutionBadges && (
                      <span className="text-[10px] font-mono-tabular px-1.5 py-0.5 rounded bg-[#0F1B26]/80 text-white/85">
                        {encoderResolution} · {encoderFps}fps
                      </span>
                    )}
                  </div>
                )}

                {/* Quick Click Hover Bar */}
                {tile.sourceId !== 'program' && tile.sourceId !== 'preview' && (
                  <div className="absolute bottom-2 inset-x-2 flex items-center justify-end gap-1.5 opacity-95 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                    <button
                      type="button"
                      data-testid={`multiview-send-pvw-${tile.sourceId}`}
                      onClick={() => onSendSourceToPreview(tile.sourceId)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md studio-btn-turquoise text-[10px] font-bold shadow cursor-pointer"
                    >
                      <Radio className="w-3 h-3" />
                      <span>{isAr ? 'للمعاينة PVW' : 'Preview'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={!canSwitchScenes}
                      data-testid={`multiview-take-pgm-${tile.sourceId}`}
                      onClick={() => onTakeSourceToProgram(tile.sourceId)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[var(--semantic-live-solid)] text-white text-[10px] font-bold shadow cursor-pointer disabled:opacity-50"
                    >
                      <Sparkles className="w-3 h-3" />
                      <span>{isAr ? 'للبث PGM' : 'Take Live'}</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Bottom Tile Strip: Drag Handle, Source Selector, Mini VU */}
              {config.showLabels && (
                <div className="px-2.5 py-1.5 bg-[var(--bg-surface)] border-t border-[var(--border-hairline)] flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0 flex-1">
                    <GripVertical className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0 cursor-grab" />
                    <select
                      aria-label={`Multiview slot ${idx + 1} source`}
                      value={tile.sourceId}
                      onChange={(e) => {
                        const chosen = MULTIVIEW_SOURCE_OPTIONS.find((o) => o.id === e.target.value);
                        const nextTiles = config.tiles.map((t) =>
                          t.id === tile.id
                            ? {
                                ...t,
                                sourceId: e.target.value,
                                labelEn: chosen?.en || e.target.value,
                                labelAr: chosen?.ar || e.target.value,
                              }
                            : t
                        );
                        onUpdateConfig({ ...config, tiles: nextTiles });
                      }}
                      className="bg-transparent text-[11px] font-bold text-[var(--text-primary)] truncate focus:outline-none cursor-pointer flex-1 min-w-0"
                    >
                      {MULTIVIEW_SOURCE_OPTIONS.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {isAr ? opt.ar : opt.en}
                        </option>
                      ))}
                    </select>
                  </div>

                  {config.showAudioMeters && (
                    <div className="w-14 h-1.5 rounded-full bg-[var(--bg-monitor)] overflow-hidden shrink-0">
                      <div
                        className="h-full transition-[width] duration-100"
                        style={{
                          width: `${vuPct}%`,
                          background:
                            vuPct > 85
                              ? 'var(--semantic-danger)'
                              : vuPct > 65
                              ? 'var(--accent-orange)'
                              : 'var(--accent-turquoise)',
                        }}
                      />
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
