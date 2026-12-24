import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  Info,
  Maximize2,
  Monitor,
  RefreshCw,
  Square,
  XCircle,
} from 'lucide-react';
import {
  detectAvailableDisplays,
  openStageWindow,
  type DetectedDisplayInfo,
} from '../hooks/usePresentationSync';
import { DisplayCalibrationAndProfiles } from './DisplayCalibrationAndProfiles';
import { MultiRoomPanel } from './MultiRoomPanel';
import type { DisplayConfig, PresentationState, UILanguage } from '../shared/types';

interface MultiDisplayPanelProps {
  lang: UILanguage;
  state: PresentationState;
  onOpenProjector: (channel?: 'primary' | 'secondary', display?: DetectedDisplayInfo | null) => void;
  onFullscreenProjector: (channel?: 'primary' | 'secondary') => void;
  onCloseProjector: (channel?: 'primary' | 'secondary' | 'all') => void;
  onUpdateDisplayConfig: (patch: Partial<DisplayConfig>) => void;
  onSendPreviewToSecondary: () => void;
  onControlSecondary: (updates: {
    isPresenting?: boolean;
    isBlackScreen?: boolean;
    delta?: number;
  }) => void;
  onClearSecondary: () => void;
}

export const MultiDisplayPanel: React.FC<MultiDisplayPanelProps> = ({
  lang,
  state,
  onOpenProjector,
  onFullscreenProjector,
  onCloseProjector,
  onUpdateDisplayConfig,
  onSendPreviewToSecondary,
  onControlSecondary,
  onClearSecondary,
}) => {
  const [displays, setDisplays] = useState<DetectedDisplayInfo[]>([]);
  const [permState, setPermState] = useState<'granted' | 'prompt' | 'denied' | 'unsupported'>('prompt');
  const [scanning, setScanning] = useState(false);

  const scanDisplays = async () => {
    setScanning(true);
    try {
      const res = await detectAvailableDisplays();
      setDisplays(res.displays);
      setPermState(res.permissionState);

      if (res.displays.length > 1 && !state.displayConfig.primaryDisplayLabel) {
        const external = res.displays.find((d) => !d.isPrimary) || res.displays[0];
        onUpdateDisplayConfig({ primaryDisplayLabel: external.id });
      }
    } finally {
      setScanning(false);
    }
  };

  useEffect(() => {
    scanDisplays();
  }, []);

  const primaryDisplay =
    displays.find((d) => d.id === state.displayConfig.primaryDisplayLabel) ||
    displays.find((d) => !d.isPrimary) ||
    displays[0] ||
    null;

  const secondaryDisplay =
    displays.find((d) => d.id === state.displayConfig.secondaryDisplayLabel) ||
    displays[displays.length - 1] ||
    displays[0] ||
    null;

  const mode = state.displayConfig.multiDisplayMode || 'mirror';

  return (
    <section
      data-testid="multi-display-panel"
      className="studio-surface rounded-2xl p-5 space-y-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-[var(--text-primary)] flex items-center gap-2">
            <Monitor className="w-4 h-4 text-[var(--accent-ink)]" />
            <span>{lang === 'ar' ? 'إدارة الشاشات المتعددة والبروجكتور' : 'Multi-Display & Projector Configuration'}</span>
          </h3>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            {lang === 'ar'
              ? `الشاشات المتصلة حالياً بالعرض: ${state.connectedProjectors} · تم اكتشاف ${displays.length} شاشة`
              : `Connected audience windows: ${state.connectedProjectors} · ${displays.length} display(s) detected`}
          </p>
        </div>

        <button
          type="button"
          onClick={scanDisplays}
          disabled={scanning}
          className="studio-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${scanning ? 'animate-spin' : ''}`} />
          <span>{lang === 'ar' ? 'اكتشاف الشاشات' : 'Detect Displays'}</span>
        </button>
      </div>

      {/* Multi-display Mode Selector */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <button
          type="button"
          onClick={() => onUpdateDisplayConfig({ multiDisplayMode: 'mirror' })}
          className={`p-3.5 rounded-xl border text-start transition-colors cursor-pointer ${
            mode === 'mirror'
              ? 'bg-[var(--accent-tint)] border-[var(--accent-primary)] text-[var(--text-primary)]'
              : 'bg-[var(--bg-surface-subtle)] border-[var(--border-hairline)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
          }`}
        >
          <div className="text-xs font-semibold flex items-center justify-between text-[var(--text-primary)]">
            <span>{lang === 'ar' ? 'شاشات متطابقة (Mirror)' : 'Identical Mirror Output'}</span>
            {mode === 'mirror' && <CheckCircle2 className="w-4 h-4 text-[var(--accent-ink)]" />}
          </div>
          <p className="text-[11px] text-[var(--text-secondary)] mt-1">
            {lang === 'ar'
              ? 'تعرض جميع شاشات البروجكتور نفس المحتوى المباشر بالضبط.'
              : 'All connected audience projectors display the exact same live content.'}
          </p>
        </button>

        <button
          type="button"
          onClick={() => onUpdateDisplayConfig({ multiDisplayMode: 'independent' })}
          className={`p-3.5 rounded-xl border text-start transition-colors cursor-pointer ${
            mode === 'independent'
              ? 'bg-[var(--accent-tint)] border-[var(--accent-primary)] text-[var(--text-primary)]'
              : 'bg-[var(--bg-surface-subtle)] border-[var(--border-hairline)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
          }`}
        >
          <div className="text-xs font-semibold flex items-center justify-between text-[var(--text-primary)]">
            <span>{lang === 'ar' ? 'مخرجان مستقلان (Primary + Stage)' : 'Independent Dual Outputs'}</span>
            {mode === 'independent' && <CheckCircle2 className="w-4 h-4 text-[var(--accent-ink)]" />}
          </div>
          <p className="text-[11px] text-[var(--text-secondary)] mt-1">
            {lang === 'ar'
              ? 'الشاشة الرئيسية للجمهور والشاشة الثانية تعرض محتوى مستقلاً من المعاينة.'
              : 'Primary audience display shows LIVE while the 2nd output can show independent content.'}
          </p>
        </button>
      </div>

      {/* Display Target Assignments & Launch Controls */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="studio-well rounded-xl p-4 space-y-3">
          <div className="text-xs font-semibold text-[var(--accent-ink)]">
            {lang === 'ar' ? 'شاشة الجمهور الرئيسية (Output 1)' : 'Primary Audience Output (/present)'}
          </div>
          <select
            value={state.displayConfig.primaryDisplayLabel || primaryDisplay?.id || ''}
            onChange={(e) => onUpdateDisplayConfig({ primaryDisplayLabel: e.target.value })}
            aria-label="Primary audience display target"
            className="w-full bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg px-3 py-2 text-xs text-[var(--text-primary)]"
          >
            {displays.map((d) => (
              <option key={d.id} value={d.id}>
                {d.label} ({d.width}×{d.height}) {d.isPrimary ? '· Primary' : '· External'}
              </option>
            ))}
          </select>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => onOpenProjector('primary', primaryDisplay)}
              className="studio-btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg whitespace-nowrap cursor-pointer"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>{lang === 'ar' ? 'فتح الشاشة ١' : 'Open Output 1'}</span>
            </button>
            <button
              type="button"
              onClick={() => onFullscreenProjector('primary')}
              className="studio-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap cursor-pointer"
            >
              <Maximize2 className="w-3.5 h-3.5" />
              <span>{lang === 'ar' ? 'ملء الشاشة' : 'Fullscreen'}</span>
            </button>
            <button
              type="button"
              onClick={() => onCloseProjector('primary')}
              className="studio-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg hover:text-[var(--semantic-danger)] hover:border-[var(--semantic-danger)] whitespace-nowrap cursor-pointer"
            >
              <XCircle className="w-3.5 h-3.5" />
              <span>{lang === 'ar' ? 'إغلاق' : 'Close'}</span>
            </button>
          </div>
        </div>

        <div className="studio-well rounded-xl p-4 space-y-3">
          <div className="text-xs font-semibold text-[var(--accent-secondary)]">
            {lang === 'ar'
              ? 'شاشة العرض الثانية (Output 2)'
              : 'Secondary Audience Output (/present?channel=secondary)'}
          </div>
          <select
            value={state.displayConfig.secondaryDisplayLabel || secondaryDisplay?.id || ''}
            onChange={(e) => onUpdateDisplayConfig({ secondaryDisplayLabel: e.target.value })}
            aria-label="Secondary audience display target"
            className="w-full bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg px-3 py-2 text-xs text-[var(--text-primary)]"
          >
            {displays.map((d) => (
              <option key={`sec-${d.id}`} value={d.id}>
                {d.label} ({d.width}×{d.height}) {d.isPrimary ? '· Primary' : '· External'}
              </option>
            ))}
          </select>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => onOpenProjector('secondary', secondaryDisplay)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[color-mix(in_srgb,var(--accent-secondary)_14%,transparent)] border border-[var(--accent-secondary)] text-[var(--accent-secondary)] rounded-lg hover:opacity-90 whitespace-nowrap cursor-pointer"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>{lang === 'ar' ? 'فتح الشاشة ٢' : 'Open Output 2'}</span>
            </button>
            {mode === 'independent' && (
              <>
                <button
                  type="button"
                  disabled={!state.preview}
                  onClick={onSendPreviewToSecondary}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[color-mix(in_srgb,var(--semantic-success)_14%,transparent)] border border-[var(--semantic-success)] text-[var(--semantic-success)] rounded-lg disabled:opacity-40 whitespace-nowrap cursor-pointer"
                >
                  <span>{lang === 'ar' ? 'إرسال المعاينة للشاشة ٢' : 'Send Preview to Output 2'}</span>
                </button>
                {state.secondaryOutput && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        onControlSecondary({ isBlackScreen: !state.secondaryOutput?.isBlackScreen })
                      }
                      className="studio-btn-secondary inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-lg cursor-pointer"
                    >
                      <Square className="w-3 h-3" />
                      <span>{lang === 'ar' ? 'أسود ٢' : 'Black 2'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={onClearSecondary}
                      className="studio-btn-secondary px-2.5 py-1.5 text-xs rounded-lg cursor-pointer"
                    >
                      {lang === 'ar' ? 'تفريغ ٢' : 'Clear 2'}
                    </button>
                  </>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {/* Dedicated Stage Display Output (/stage & /stage?mode=musician) */}
      <div className="studio-well rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-xs font-semibold text-[var(--semantic-success)]">
            {lang === 'ar'
              ? 'شاشة المنصة: المتكلم والموسيقيين (/stage)'
              : 'Stage Display Output: Speaker & Musician (/stage)'}
          </div>
          <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
            {lang === 'ar'
              ? 'تعرض وضع المتكلم (الشريحة الحالية/التالية + المؤقت + الملاحظات) أو وضع الموسيقيين (الكوردات + الإيقاع BPM + قائمة الترانيم)، معزولة تماماً عن الجمهور.'
              : 'Supports Speaker Stage (Current/Next slide, timer, notes) and Musician Stage (ChordPro chords, BPM, worship set), strictly isolated from Audience.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="open-speaker-stage-btn"
            onClick={() => openStageWindow({ display: secondaryDisplay, mode: 'speaker' })}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[var(--semantic-success)] text-white rounded-lg hover:opacity-90 whitespace-nowrap cursor-pointer"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>{lang === 'ar' ? 'فتح شاشة المتكلم' : 'Open Stage Display'}</span>
          </button>
          <button
            type="button"
            data-testid="open-musician-stage-btn"
            onClick={() => openStageWindow({ display: secondaryDisplay, mode: 'musician' })}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[var(--accent-primary)] text-[var(--accent-primary-fg)] rounded-lg hover:opacity-90 whitespace-nowrap cursor-pointer"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>{lang === 'ar' ? 'فتح شاشة الموسيقيين' : 'Open Musician Stage'}</span>
          </button>
        </div>
      </div>

      {/* Remember Displays + Browser Multi-Monitor Limitation Explanation */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--border-hairline)] text-xs">
        <label className="inline-flex items-center gap-2 cursor-pointer text-[var(--text-secondary)]">
          <input
            type="checkbox"
            checked={state.displayConfig.rememberDisplays}
            onChange={(e) => onUpdateDisplayConfig({ rememberDisplays: e.target.checked })}
            className="w-4 h-4 accent-[var(--accent-primary)] rounded cursor-pointer"
          />
          <span>
            {lang === 'ar' ? 'تذكر إعدادات الشاشات تلقائياً' : 'Remember display preferences'}
          </span>
        </label>

        <div className="flex items-start gap-2 text-[11px] text-[var(--text-muted)] max-w-2xl">
          <Info className="w-3.5 h-3.5 text-[var(--accent-ink)] shrink-0 mt-0.5" />
          <span>
            {lang === 'ar'
              ? `ملاحظة المتصفح (حالة الإذن: ${permState}): في ويندوز فعّل وضع التمديد (Win+P ← Extend). إذا لم يسمح المتصفح بنقل النافذة تلقائياً، اسحب نافذة العرض إلى البروجكتور واضغط F أو انقر نقراً مزدوجاً لملء الشاشة.`
              : `Browser note (permission: ${permState}): Enable Windows Extend mode (Win+P). If browser security blocks automatic screen placement or fullscreen, drag the Audience window onto the projector and press F or double-click for fullscreen.`}
          </span>
        </div>
      </div>
      <div className="pt-2 space-y-5">
        <DisplayCalibrationAndProfiles lang={lang} />
        <MultiRoomPanel lang={lang} state={state} />
      </div>
    </section>
  );
};
