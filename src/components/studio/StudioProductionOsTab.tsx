// © 2026 Jonathan. All Rights Reserved.
// Unified Production OS Control Center inside Live Studio (Stages 2, 3, 4, 5, 7, 9).
import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Camera,
  CheckCircle2,
  FlaskConical,
  Layers,
  LayoutGrid,
  Play,
  RefreshCw,
  ShieldCheck,
  Sliders,
  Sparkles,
  Tv2,
  Wand2,
} from 'lucide-react';
import type {
  CameraAngleSuggestion,
  CameraProfileConfig,
  DirectingMode,
  DisplayEndpointHealth,
  DisplayZoneLayoutPreset,
  GraphicsCompositionPreset,
  LedWallPreset,
  ProductionScenario,
  ServiceSegmentKind,
  SimulationSandboxState,
  SmartAudioDspSettings,
  SmartDirectingState,
} from '../../shared/productionOsTypes';
import type { UILanguage } from '../../shared/types';
import { studioFetch } from '../../utils/studioApi';

interface StudioProductionOsTabProps {
  lang: UILanguage;
  onTakeSceneLiveDirect?: (sceneId: number) => void;
}

type OsSubView = 'directing' | 'graphics' | 'displays' | 'cameras' | 'audio_dsp' | 'simulation';

export const StudioProductionOsTab: React.FC<StudioProductionOsTabProps> = ({
  lang,
  onTakeSceneLiveDirect,
}) => {
  const isAr = lang === 'ar';
  const [subView, setSubView] = useState<OsSubView>('directing');
  const [loading, setLoading] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');

  // Stage 2
  const [directing, setDirecting] = useState<SmartDirectingState | null>(null);
  const [scenarios, setScenarios] = useState<ProductionScenario[]>([]);
  const [segmentHint, setSegmentHint] = useState<ServiceSegmentKind>('worship');

  // Stage 3
  const [ledPresets, setLedPresets] = useState<LedWallPreset[]>([]);
  const [compositions, setCompositions] = useState<GraphicsCompositionPreset[]>([]);

  // Stage 4
  const [zoneLayouts, setZoneLayouts] = useState<DisplayZoneLayoutPreset[]>([]);
  const [displayEndpoints, setDisplayEndpoints] = useState<DisplayEndpointHealth[]>([]);

  // Stage 5
  const [cameras, setCameras] = useState<Array<CameraProfileConfig & { cssFilter?: string }>>([]);
  const [angleSuggestions, setAngleSuggestions] = useState<CameraAngleSuggestion[]>([]);

  // Stage 7
  const [smartDsp, setSmartDsp] = useState<SmartAudioDspSettings | null>(null);

  // Stage 9
  const [simState, setSimState] = useState<SimulationSandboxState | null>(null);

  const flash = (msg: string) => {
    setStatusMsg(msg);
    setTimeout(() => setStatusMsg(''), 3500);
  };

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [dirRes, ledRes, gfxRes, layRes, camRes, dspRes, simRes] = await Promise.all([
        studioFetch<{ state: SmartDirectingState; scenarios: ProductionScenario[] }>('/api/production/directing'),
        studioFetch<LedWallPreset[]>('/api/production/graphics/led-presets'),
        studioFetch<GraphicsCompositionPreset[]>('/api/production/graphics/compositions'),
        studioFetch<{ layouts: DisplayZoneLayoutPreset[]; endpoints: DisplayEndpointHealth[] }>('/api/production/displays/layouts'),
        studioFetch<Array<CameraProfileConfig & { cssFilter?: string }>>('/api/production/cameras'),
        studioFetch<SmartAudioDspSettings>('/api/production/audio/smart-dsp'),
        studioFetch<SimulationSandboxState>('/api/simulation/state'),
      ]);
      setDirecting(dirRes.state);
      setScenarios(dirRes.scenarios || []);
      setLedPresets(ledRes || []);
      setCompositions(gfxRes || []);
      setZoneLayouts(layRes.layouts || []);
      setDisplayEndpoints(layRes.endpoints || []);
      setCameras(camRes || []);
      setSmartDsp(dspRes);
      setSimState(simRes);
    } catch {
      // keep existing UI state gracefully
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleUpdateDirecting = async (patch: Partial<SmartDirectingState>) => {
    const updated = await studioFetch<SmartDirectingState>('/api/production/directing', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    setDirecting(updated);
    flash(isAr ? 'تم تحديث وضع الإخراج الذكي.' : 'Smart Directing updated.');
  };

  const handleRequestSuggestion = async () => {
    const sug = await studioFetch<SmartDirectingState['lastSuggestion']>('/api/production/directing/suggest', {
      method: 'POST',
      body: JSON.stringify({ segmentHint }),
    });
    if (sug) {
      setDirecting((prev) =>
        prev ? { ...prev, lastSuggestion: sug, suggestionsHistory: [sug, ...prev.suggestionsHistory].slice(0, 20) } : prev
      );
      flash(isAr ? 'تم توليد اقتراح إخراجي جديد.' : 'Smart directing suggestion generated.');
    }
  };

  const handleUpdateCamera = async (
    camId: string,
    patch: Partial<{ videoDelayMs: number; color: Partial<CameraProfileConfig['color']>; signalLostAlert: boolean }>
  ) => {
    const updated = await studioFetch<CameraProfileConfig & { cssFilter?: string }>(`/api/production/cameras/${encodeURIComponent(camId)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    setCameras((prev) => prev.map((c) => (c.id === camId ? updated : c)));
  };

  const handleRecallPtz = async (camId: string, presetId: string) => {
    const res = await studioFetch<{ noteAr: string; noteEn: string }>(`/api/production/cameras/${encodeURIComponent(camId)}/ptz/recall`, {
      method: 'POST',
      body: JSON.stringify({ presetId }),
    });
    flash(isAr ? res.noteAr : res.noteEn);
  };

  const handleLoadAngleSuggestions = async (seg: ServiceSegmentKind) => {
    const list = await studioFetch<CameraAngleSuggestion[]>(`/api/production/cameras/suggestions?segment=${encodeURIComponent(seg)}`);
    setAngleSuggestions(list || []);
  };

  const handleUpdateDsp = async (patch: Partial<SmartAudioDspSettings>) => {
    if (!smartDsp) return;
    const updated = await studioFetch<SmartAudioDspSettings>('/api/production/audio/smart-dsp', {
      method: 'PUT',
      body: JSON.stringify({ ...smartDsp, ...patch }),
    });
    setSmartDsp(updated);
    flash(isAr ? 'تم حفظ إعدادات الصوت الذكي.' : 'Smart Audio DSP saved.');
  };

  const handleToggleSim = async (active: boolean) => {
    const next = await studioFetch<SimulationSandboxState>('/api/simulation/toggle', {
      method: 'POST',
      body: JSON.stringify({ active }),
    });
    setSimState(next);
  };

  const handleRunDrill = async (action: string) => {
    const next = await studioFetch<SimulationSandboxState>('/api/simulation/drill', {
      method: 'POST',
      body: JSON.stringify({ action }),
    });
    setSimState(next);
  };

  const handleRunReadiness = async () => {
    const report = await studioFetch<SimulationSandboxState['lastReadinessReport']>('/api/simulation/readiness', {
      method: 'POST',
    });
    setSimState((prev) => (prev ? { ...prev, lastReadinessReport: report } : prev));
    flash(isAr ? 'اكتمل تقرير الجاهزية المعزول.' : 'Readiness report generated.');
  };

  const navItems: Array<{ id: OsSubView; labelAr: string; labelEn: string; icon: typeof Sparkles }> = [
    { id: 'directing', labelAr: 'الإخراج الذكي', labelEn: 'Smart Directing', icon: Wand2 },
    { id: 'graphics', labelAr: 'طبقات الجرافيك وLED', labelEn: 'Graphics & LED Wall', icon: Layers },
    { id: 'displays', labelAr: 'مناطق الشاشات', labelEn: 'Display Zones', icon: Tv2 },
    { id: 'cameras', labelAr: 'الكاميرات وPTZ', labelEn: 'Cameras & PTZ', icon: Camera },
    { id: 'audio_dsp', labelAr: 'الصوت الذكي DSP', labelEn: 'Smart Audio DSP', icon: Sliders },
    { id: 'simulation', labelAr: 'وضع المحاكاة', labelEn: 'Simulation Mode', icon: FlaskConical },
  ];

  return (
    <div data-testid="studio-production-os-tab" className="space-y-4">
      <div className="studio-surface rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-[var(--text-primary)] flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[var(--accent-ink)]" />
              <span>{isAr ? 'مركز الإنتاج الذكي والتحكم المتقدم' : 'Production OS Control Center'}</span>
            </h3>
            <p className="text-xs text-[var(--text-secondary)]">
              {isAr
                ? 'إخراج ذكي · طبقات جرافيك · مناطق عرض · كاميرات PTZ · معالج صوت · محاكاة معزولة.'
                : 'Smart Directing · Graphics Layers · Multi-Display Zones · PTZ & Color · Smart Audio DSP · Isolated Simulation.'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {statusMsg && (
              <span className="text-[11px] font-medium text-[var(--accent-ink)] bg-[var(--accent-tint)] px-2.5 py-1 rounded-lg">
                {statusMsg}
              </span>
            )}
            <button
              type="button"
              onClick={loadAll}
              disabled={loading}
              className="studio-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>{isAr ? 'تحديث' : 'Refresh'}</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5 border-t border-[var(--border-hairline)] pt-3">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = subView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={`pos-subtab-${item.id}`}
                onClick={() => setSubView(item.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                  active
                    ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-fg)] border-[var(--accent-primary)]'
                    : 'bg-[var(--bg-surface-subtle)] text-[var(--text-secondary)] border-[var(--border-hairline)] hover:border-[var(--border-strong)]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{isAr ? item.labelAr : item.labelEn}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Stage 2: Smart Directing */}
      {subView === 'directing' && directing && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <section className="studio-surface rounded-2xl p-4 space-y-4">
            <h4 className="text-xs font-bold text-[var(--text-primary)]">
              {isAr ? 'وضع الإخراج وضوابط الأمان' : 'Directing Mode & Safety Guardrails'}
            </h4>
            <div className="grid grid-cols-3 gap-2">
              {(['manual', 'semi_auto', 'auto'] as DirectingMode[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => handleUpdateDirecting({ mode: m })}
                  className={`py-2 px-2 rounded-lg text-xs font-semibold border cursor-pointer ${
                    directing.mode === m
                      ? 'bg-[var(--accent-tint)] border-[var(--accent-primary)] text-[var(--accent-ink)]'
                      : 'bg-[var(--bg-surface-subtle)] border-[var(--border-hairline)] text-[var(--text-secondary)]'
                  }`}
                >
                  {m === 'manual' ? (isAr ? 'يدوي' : 'Manual') : m === 'semi_auto' ? (isAr ? 'شبه آلي' : 'Semi-Auto') : isAr ? 'آلي بحذر' : 'Guarded Auto'}
                </button>
              ))}
            </div>
            <label className="flex items-center justify-between text-xs text-[var(--text-secondary)] cursor-pointer">
              <span>{isAr ? 'طلب تأكيد المشغل قبل القطع الحرج (صلاة/فيديو)' : 'Require approval before critical cuts (prayer/media)'}</span>
              <input
                type="checkbox"
                checked={directing.guardrailConfirmCriticalCut}
                onChange={(e) => handleUpdateDirecting({ guardrailConfirmCriticalCut: e.target.checked })}
                className="accent-[var(--accent-primary)]"
              />
            </label>
            <label className="flex items-center justify-between text-xs text-[var(--text-secondary)] cursor-pointer">
              <span>{isAr ? 'تفعيل تجاوز المشغل الفوري (Operator Override)' : 'Operator Override Active (locks AI auto-switching)'}</span>
              <input
                type="checkbox"
                checked={directing.operatorOverrideActive}
                onChange={(e) => handleUpdateDirecting({ operatorOverrideActive: e.target.checked })}
                className="accent-[var(--accent-primary)]"
              />
            </label>

            <div className="flex flex-wrap gap-2 pt-2 border-t border-[var(--border-hairline)]">
              <select
                value={segmentHint}
                onChange={(e) => setSegmentHint(e.target.value as ServiceSegmentKind)}
                className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
              >
                <option value="opening">{isAr ? 'افتتاح' : 'Opening'}</option>
                <option value="worship">{isAr ? 'تسبيح وترانيم' : 'Worship'}</option>
                <option value="scripture">{isAr ? 'قراءة كتابية' : 'Scripture'}</option>
                <option value="sermon">{isAr ? 'العظة' : 'Sermon'}</option>
                <option value="prayer">{isAr ? 'صلاة' : 'Prayer'}</option>
                <option value="media">{isAr ? 'فيديو/وسائط' : 'Media'}</option>
                <option value="announcement">{isAr ? 'إعلانات' : 'Announcements'}</option>
              </select>
              <button
                type="button"
                onClick={handleRequestSuggestion}
                className="studio-btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg cursor-pointer"
              >
                <Wand2 className="w-3.5 h-3.5" />
                <span>{isAr ? 'اقترح المشهد الأنسب' : 'Suggest Scene'}</span>
              </button>
            </div>

            {directing.lastSuggestion && (
              <div className="studio-well rounded-xl p-3 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-[var(--text-primary)]">{directing.lastSuggestion.recommendedSceneName}</span>
                  <span className="text-[11px] font-mono text-[var(--accent-ink)]">
                    {directing.lastSuggestion.recommendedTransition} · {Math.round(directing.lastSuggestion.confidence * 100)}%
                  </span>
                </div>
                <p className="text-[var(--text-secondary)]">
                  {isAr ? directing.lastSuggestion.reasonAr : directing.lastSuggestion.reasonEn}
                </p>
                {directing.lastSuggestion.recommendedSceneId && onTakeSceneLiveDirect && (
                  <button
                    type="button"
                    onClick={() => onTakeSceneLiveDirect(directing.lastSuggestion!.recommendedSceneId!)}
                    className="studio-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-md cursor-pointer"
                  >
                    <Play className="w-3 h-3" />
                    <span>{isAr ? 'اعتماد وتنفيذ المشهد' : 'Approve & Apply Scene'}</span>
                  </button>
                )}
              </div>
            )}
          </section>

          <section className="studio-surface rounded-2xl p-4 space-y-3">
            <h4 className="text-xs font-bold text-[var(--text-primary)]">
              {isAr ? 'سيناريوهات الإنتاج الجاهزة' : 'Pre-built Production Scenarios'}
            </h4>
            <div className="space-y-2">
              {scenarios.map((sc) => (
                <div
                  key={sc.id}
                  className={`rounded-xl border p-3 ${
                    directing.activeScenarioId === sc.id
                      ? 'border-[var(--accent-primary)] bg-[var(--accent-tint)]/50'
                      : 'border-[var(--border-hairline)] bg-[var(--bg-surface-subtle)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-bold text-[var(--text-primary)]">{isAr ? sc.nameAr : sc.nameEn}</div>
                    <button
                      type="button"
                      onClick={() => handleUpdateDirecting({ activeScenarioId: sc.id, activeStepIndex: 0 })}
                      className="text-[11px] font-semibold text-[var(--accent-ink)] cursor-pointer"
                    >
                      {directing.activeScenarioId === sc.id ? (isAr ? 'نشط' : 'Active') : isAr ? 'تفعيل' : 'Activate'}
                    </button>
                  </div>
                  <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">{isAr ? sc.descriptionAr : sc.descriptionEn}</p>
                  <div className="flex flex-wrap gap-1 mt-2">
                    {sc.steps.map((st) => (
                      <span
                        key={st.id}
                        className="text-[10px] px-2 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[var(--text-secondary)]"
                      >
                        {st.order}. {isAr ? st.labelAr : st.labelEn}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* Stage 3: Graphics Layers & LED Wall */}
      {subView === 'graphics' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <section className="studio-surface rounded-2xl p-4 space-y-3">
            <h4 className="text-xs font-bold text-[var(--text-primary)]">
              {isAr ? 'تركيبات الجرافيك والطبقات (معاينة قبل البث)' : 'Layered Graphics Compositions (Preview-First)'}
            </h4>
            <div className="space-y-2.5">
              {compositions.map((comp) => (
                <div key={comp.id} className="studio-well rounded-xl p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-[var(--text-primary)]">{isAr ? comp.nameAr : comp.nameEn}</span>
                    <span className="text-[10px] px-2 py-0.5 rounded bg-[var(--accent-tint)] text-[var(--accent-ink)]">
                      {comp.previewOnly ? (isAr ? 'معاينة آمنة' : 'Preview Safe') : isAr ? 'حي' : 'Live'}
                    </span>
                  </div>
                  <div className="space-y-1">
                    {comp.layers.map((layer) => (
                      <div key={layer.id} className="flex items-center justify-between text-[11px] text-[var(--text-secondary)] bg-[var(--bg-surface)] px-2.5 py-1.5 rounded-lg border border-[var(--border-hairline)]">
                        <span>{layer.name} ({layer.kind})</span>
                        <span className="font-mono">{layer.animationIn} · {Math.round(layer.opacity * 100)}%</span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="studio-surface rounded-2xl p-4 space-y-3">
            <h4 className="text-xs font-bold text-[var(--text-primary)]">
              {isAr ? 'قوالب شاشات LED وأبعاد العرض' : 'LED Wall Aspect Ratio Presets'}
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {ledPresets.map((p) => (
                <div key={p.id} className="studio-well rounded-xl p-3 space-y-1">
                  <div className="text-xs font-bold text-[var(--text-primary)]">{isAr ? p.nameAr : p.nameEn}</div>
                  <div className="text-[11px] font-mono text-[var(--accent-ink)]">
                    {p.widthPx}×{p.heightPx} ({p.aspectRatio})
                  </div>
                  <div className="text-[10px] text-[var(--text-muted)]">
                    {isAr
                      ? `لوحات: ${p.panelsHorizontal}×${p.panelsVertical} · هامش أمان ${p.safeMarginPct}%`
                      : `Panels: ${p.panelsHorizontal}×${p.panelsVertical} · Safe Margin ${p.safeMarginPct}%`}
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* Stage 4: Display Zones & Heartbeat Recovery */}
      {subView === 'displays' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <section className="studio-surface rounded-2xl p-4 space-y-3">
            <h4 className="text-xs font-bold text-[var(--text-primary)] flex items-center gap-1.5">
              <LayoutGrid className="w-3.5 h-3.5 text-[var(--accent-ink)]" />
              <span>{isAr ? 'تخطيطات مناطق الشاشات المحفوظة' : 'Saved Multi-Zone Display Layouts'}</span>
            </h4>
            {zoneLayouts.map((lay) => (
              <div key={lay.id} className="studio-well rounded-xl p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[var(--text-primary)]">{isAr ? lay.nameAr : lay.nameEn}</span>
                  <span className="text-[10px] font-mono text-[var(--text-muted)]">{lay.resolution} · {lay.aspectRatio}</span>
                </div>
                <div className="relative h-20 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] overflow-hidden">
                  {lay.zones.map((z) => (
                    <div
                      key={z.id}
                      style={{
                        left: `${z.xPct}%`,
                        top: `${z.yPct}%`,
                        width: `${z.widthPct}%`,
                        height: `${z.heightPct}%`,
                      }}
                      className="absolute border border-[var(--accent-primary)]/70 bg-[var(--accent-tint)]/55 flex items-center justify-center text-[9px] font-semibold text-[var(--text-primary)] px-1 text-center overflow-hidden"
                    >
                      {isAr ? z.nameAr : z.nameEn}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </section>

          <section className="studio-surface rounded-2xl p-4 space-y-3">
            <h4 className="text-xs font-bold text-[var(--text-primary)]">
              {isAr ? 'حالة اتصال ومزامنة الشاشات' : 'Display Endpoint Health & Reconnect Monitor'}
            </h4>
            {displayEndpoints.length === 0 ? (
              <div className="studio-well rounded-xl p-4 text-xs text-[var(--text-secondary)]">
                {isAr
                  ? 'لا توجد نبضات اتصال مسجلة حالياً — افتح شاشة البروجكتور (/present) أو المنصة (/stage) لمتابعة حالة المزامنة وإعادة الاتصال.'
                  : 'No active heartbeats yet. Open /present or /stage to monitor live sync health and reconnect counters.'}
              </div>
            ) : (
              <div className="space-y-2">
                {displayEndpoints.map((ep) => (
                  <div key={ep.clientId} className="studio-well rounded-xl p-3 flex items-center justify-between text-xs">
                    <div>
                      <div className="font-bold text-[var(--text-primary)]">{ep.channel.toUpperCase()} ({ep.resolution})</div>
                      <div className="text-[10px] text-[var(--text-muted)]">Reconnects: {ep.reconnectCount}</div>
                    </div>
                    <span className={`font-semibold ${ep.status === 'healthy' ? 'text-[var(--semantic-success)]' : 'text-[var(--semantic-warning)]'}`}>
                      {ep.status}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Stage 5: Cameras, PTZ, Color Correction & Delay */}
      {subView === 'cameras' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 studio-surface rounded-2xl p-3">
            <span className="text-xs text-[var(--text-secondary)]">
              {isAr ? 'اقتراح زوايا الكاميرا حسب الفقرة:' : 'Suggest camera angles for segment:'}
            </span>
            <div className="flex flex-wrap gap-1.5">
              {(['worship', 'scripture', 'sermon', 'prayer'] as ServiceSegmentKind[]).map((seg) => (
                <button
                  key={seg}
                  type="button"
                  onClick={() => handleLoadAngleSuggestions(seg)}
                  className="studio-btn-secondary px-2.5 py-1 text-[11px] rounded-md cursor-pointer"
                >
                  {seg}
                </button>
              ))}
            </div>
          </div>

          {angleSuggestions.length > 0 && (
            <div className="studio-well rounded-xl p-3 flex flex-wrap gap-3 text-xs">
              {angleSuggestions.map((s) => (
                <div key={s.cameraId} className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg px-3 py-2">
                  <span className="font-bold text-[var(--text-primary)]">{isAr ? s.cameraLabelAr : s.cameraLabelEn}</span>
                  <span className="mx-1.5 text-[var(--accent-ink)]">({Math.round(s.confidence * 100)}%)</span>
                  <span className="text-[var(--text-secondary)]">— {isAr ? s.reasonAr : s.reasonEn}</span>
                </div>
              ))}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {cameras.map((cam) => (
              <section key={cam.id} className="studio-surface rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold text-[var(--text-primary)]">{isAr ? cam.labelAr : cam.labelEn}</h4>
                  <span className={`text-[10px] px-2 py-0.5 rounded font-semibold ${cam.ptzSupported ? 'bg-[var(--semantic-success)]/15 text-[var(--semantic-success)]' : 'bg-[var(--bg-surface-subtle)] text-[var(--text-muted)]'}`}>
                    {cam.ptzSupported ? 'PTZ Ready' : isAr ? 'PTZ غير مربوط' : 'No PTZ HW'}
                  </span>
                </div>

                {/* Color Preview Swatch */}
                <div
                  className="h-10 rounded-lg border border-[var(--border-hairline)] bg-gradient-to-r from-[#2c1522] via-[#831843] to-[#f472b6]"
                  style={{ filter: cam.cssFilter || 'none' }}
                />

                <div className="space-y-2 text-[11px]">
                  <label className="block text-[var(--text-secondary)]">
                    {isAr ? `السطوع: ${cam.color.brightness}%` : `Brightness: ${cam.color.brightness}%`}
                    <input
                      type="range"
                      min={60}
                      max={140}
                      value={cam.color.brightness}
                      onChange={(e) => handleUpdateCamera(cam.id, { color: { brightness: Number(e.target.value) } })}
                      className="w-full accent-[var(--accent-primary)]"
                    />
                  </label>
                  <label className="block text-[var(--text-secondary)]">
                    {isAr ? `التباين: ${cam.color.contrast}%` : `Contrast: ${cam.color.contrast}%`}
                    <input
                      type="range"
                      min={60}
                      max={140}
                      value={cam.color.contrast}
                      onChange={(e) => handleUpdateCamera(cam.id, { color: { contrast: Number(e.target.value) } })}
                      className="w-full accent-[var(--accent-primary)]"
                    />
                  </label>
                  <label className="block text-[var(--text-secondary)]">
                    {isAr ? `تأخير الفيديو (مزامنة A/V): ${cam.videoDelayMs} ms` : `Video Delay (A/V Sync): ${cam.videoDelayMs} ms`}
                    <input
                      type="range"
                      min={0}
                      max={1500}
                      step={25}
                      value={cam.videoDelayMs}
                      onChange={(e) => handleUpdateCamera(cam.id, { videoDelayMs: Number(e.target.value) })}
                      className="w-full accent-[var(--accent-primary)]"
                    />
                  </label>
                </div>

                <div className="pt-2 border-t border-[var(--border-hairline)] flex flex-wrap gap-1.5">
                  {cam.presets.map((pr) => (
                    <button
                      key={pr.id}
                      type="button"
                      onClick={() => handleRecallPtz(cam.id, pr.id)}
                      className="studio-btn-secondary px-2 py-1 text-[10px] rounded cursor-pointer"
                    >
                      P{pr.slot}: {isAr ? pr.labelAr : pr.labelEn}
                    </button>
                  ))}
                </div>
              </section>
            ))}
          </div>
        </div>
      )}

      {/* Stage 7: Smart Audio DSP */}
      {subView === 'audio_dsp' && smartDsp && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <section className="studio-surface rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold text-[var(--text-primary)]">
                {isAr ? 'معالجة الصوت الذكية (مع تجاوز يدوي)' : 'Smart Audio DSP Chain (Manual Bypass)'}
              </h4>
              <button
                type="button"
                onClick={() => handleUpdateDsp({ globalBypass: !smartDsp.globalBypass })}
                className={`px-2.5 py-1 text-[11px] font-bold rounded-lg border cursor-pointer ${
                  smartDsp.globalBypass
                    ? 'bg-[var(--semantic-warning)]/20 border-[var(--semantic-warning)] text-[var(--semantic-warning)]'
                    : 'bg-[var(--bg-surface-subtle)] border-[var(--border-hairline)] text-[var(--text-secondary)]'
                }`}
              >
                {smartDsp.globalBypass ? (isAr ? 'تجاوز نشط (BYPASS)' : 'BYPASS ACTIVE') : isAr ? 'المعالجة مفعلة' : 'DSP Active'}
              </button>
            </div>

            {(
              [
                ['noiseReductionEnabled', isAr ? 'تقليل الضوضاء الذكي' : 'Noise Reduction'],
                ['voiceIsolationEnabled', isAr ? 'عزل صوت المتكلم' : 'Voice Isolation'],
                ['autoGainEnabled', isAr ? 'موازنة الكسب التلقائي (AGC)' : 'Auto Gain Control'],
                ['autoDuckingEnabled', isAr ? 'خفض الموسيقى عند الكلام (Auto Ducking)' : 'Auto Ducking (Sidechain)'],
                ['feedbackDetectionEnabled', isAr ? 'كشف الصفير (Feedback Alert)' : 'Feedback Detection'],
                ['virtualSoundcheckEnabled', isAr ? 'فحص الصوت الافتراضي (Virtual Soundcheck)' : 'Virtual Soundcheck Mode'],
              ] as Array<[keyof SmartAudioDspSettings, string]>
            ).map(([key, label]) => (
              <label key={String(key)} className="flex items-center justify-between text-xs text-[var(--text-secondary)] cursor-pointer">
                <span>{label}</span>
                <input
                  type="checkbox"
                  checked={Boolean(smartDsp[key])}
                  disabled={smartDsp.globalBypass}
                  onChange={(e) => handleUpdateDsp({ [key]: e.target.checked })}
                  className="accent-[var(--accent-primary)]"
                />
              </label>
            ))}
          </section>

          <section className="studio-surface rounded-2xl p-4 space-y-3">
            <h4 className="text-xs font-bold text-[var(--text-primary)]">
              {isAr ? 'توجيه نواقل الصوت (Audio Buses)' : 'Audio Bus Routing Matrix'}
            </h4>
            <div className="space-y-2">
              {smartDsp.buses.map((bus) => (
                <div key={bus.id} className="studio-well rounded-xl p-3 flex items-center justify-between text-xs">
                  <div>
                    <div className="font-bold text-[var(--text-primary)]">{isAr ? bus.labelAr : bus.labelEn}</div>
                    <div className="text-[10px] text-[var(--text-muted)]">
                      Channels: {bus.assignedChannelIds.join(', ')} · Limiter: {bus.limiterEnabled ? 'ON' : 'OFF'} · Delay: {bus.delayMs}ms
                    </div>
                  </div>
                  <span className="font-mono text-[var(--accent-ink)]">{Math.round(bus.gain * 100)}%</span>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* Stage 9: Isolated Simulation & Testing Mode */}
      {subView === 'simulation' && simState && (
        <div className="space-y-4">
          <section className="studio-surface rounded-2xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[var(--semantic-success)]" />
                <div>
                  <h4 className="text-xs font-bold text-[var(--text-primary)]">
                    {isAr ? 'وضع المحاكاة والاختبار المعزول تماماً' : 'Strictly Isolated Simulation & Testing Mode'}
                  </h4>
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    {isAr
                      ? 'صفر تأثير على البروجكتور الحقيقي أو البث المباشر (RTMP).'
                      : 'Guaranteed zero impact on real audience Projector or live RTMP streams.'}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => handleToggleSim(!simState.active)}
                  className={simState.active ? 'studio-btn-primary px-3 py-1.5 text-xs font-bold rounded-lg cursor-pointer' : 'studio-btn-secondary px-3 py-1.5 text-xs font-semibold rounded-lg cursor-pointer'}
                >
                  {simState.active ? (isAr ? 'إيقاف المحاكاة' : 'Disable Simulation') : isAr ? 'تفعيل المحاكاة' : 'Enable Simulation'}
                </button>
                <button
                  type="button"
                  data-testid="run-readiness-btn"
                  onClick={handleRunReadiness}
                  className="studio-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg cursor-pointer"
                >
                  <Activity className="w-3.5 h-3.5" />
                  <span>{isAr ? 'تقرير الجاهزية' : 'Run Readiness Report'}</span>
                </button>
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5 pt-2 border-t border-[var(--border-hairline)]">
              {[
                ['switch_scene', isAr ? 'اختبار مشهد' : 'Test Scene'],
                ['transition', isAr ? 'اختبار انتقال' : 'Test Transition'],
                ['audio_clip_test', isAr ? 'اختبار تنبيه الصوت' : 'Test Audio Clip'],
                ['display_disconnect', isAr ? 'محاكاة انقطاع شاشة' : 'Drop Display'],
                ['display_recover', isAr ? 'استعادة الشاشة' : 'Recover Display'],
                ['stream_disconnect', isAr ? 'محاكاة انقطاع البث' : 'Drop Stream'],
                ['stream_recover', isAr ? 'استعادة البث' : 'Recover Stream'],
              ].map(([act, label]) => (
                <button
                  key={act}
                  type="button"
                  onClick={() => handleRunDrill(act)}
                  className="studio-btn-secondary px-2.5 py-1 text-[11px] rounded-md cursor-pointer"
                >
                  {label}
                </button>
              ))}
            </div>
          </section>

          {simState.lastReadinessReport && (
            <section className="studio-surface rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold text-[var(--text-primary)]">
                  {isAr ? 'تقرير جاهزية الخدمة قبل البث' : 'Pre-Service Readiness Report'}
                </h4>
                <span className="text-sm font-extrabold text-[var(--accent-ink)]">
                  {simState.lastReadinessReport.overallScorePct}%
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {simState.lastReadinessReport.checks.map((c) => (
                  <div key={c.id} className="studio-well rounded-xl p-2.5 flex items-start gap-2 text-xs">
                    {c.status === 'pass' ? (
                      <CheckCircle2 className="w-4 h-4 text-[var(--semantic-success)] shrink-0 mt-0.5" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-[var(--semantic-warning)] shrink-0 mt-0.5" />
                    )}
                    <div>
                      <div className="font-bold text-[var(--text-primary)]">{isAr ? c.titleAr : c.titleEn}</div>
                      <div className="text-[11px] text-[var(--text-secondary)]">{isAr ? c.detailAr : c.detailEn}</div>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
};
