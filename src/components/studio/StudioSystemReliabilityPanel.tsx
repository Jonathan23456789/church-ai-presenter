// © 2026 Jonathan. All Rights Reserved.
// Stage 8 & Stage 10 compact diagnostic & Content Intelligence panel (no API key inputs).
import React, { useEffect, useRef, useState } from 'react';
import { Activity, AlertTriangle, BookOpenCheck, Cpu, Database, FileCode2, Languages, Puzzle, RefreshCw, ShieldCheck } from 'lucide-react';
import { getTranslationModelReadinessSnapshot } from '../../agent/offlineTranslationEngine';
import type { OfflineTranslationReadinessSnapshot } from '../../shared/agentTypes';
import type {
  LiveTranscriptionCapabilities,
  PluginManifestRecord,
  SystemHealthDiagnostics,
} from '../../shared/productionOsTypes';
import type { UILanguage } from '../../shared/types';

type PreflightStatus =
  | 'READY'
  | 'READY_WITH_LIMITATIONS'
  | 'NOT_AVAILABLE'
  | 'NOT_VERIFIED'
  | 'DEGRADED'
  | 'ERROR';

interface PreflightSubsystemDto {
  id: string;
  nameAr: string;
  nameEn: string;
  status: PreflightStatus;
  installed: boolean;
  configured: boolean;
  reachable: boolean;
  operational: boolean;
  tested: boolean;
  evidenceSource?: 'direct' | 'inferred' | 'unavailable';
  guidanceAr: string;
  guidanceEn: string;
}

interface SystemPreflightDto {
  timestamp: string;
  overallStatus: PreflightStatus;
  subsystems: PreflightSubsystemDto[];
  summaryAr: string;
  summaryEn: string;
  diagnostics?: SystemHealthDiagnostics;
}

interface StudioSystemReliabilityPanelProps {
  lang: UILanguage;
}

export const StudioSystemReliabilityPanel: React.FC<StudioSystemReliabilityPanelProps> = ({ lang }) => {
  const isAr = lang === 'ar';
  const [diag, setDiag] = useState<SystemHealthDiagnostics | null>(null);
  const [preflight, setPreflight] = useState<SystemPreflightDto | null>(null);
  const [plugins, setPlugins] = useState<PluginManifestRecord[]>([]);
  const [asrCap, setAsrCap] = useState<LiveTranscriptionCapabilities | null>(null);
  const [trReadiness, setTrReadiness] = useState<OfflineTranslationReadinessSnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const activeControllerRef = useRef<AbortController | null>(null);

  const load = async (forceRefresh = false) => {
    activeControllerRef.current?.abort();
    const controller = new AbortController();
    activeControllerRef.current = controller;
    setLoading(true);
    setErrorMsg(null);
    const errors: string[] = [];

    try {
      const [pfRes, pRes, aRes, tSnap] = await Promise.all([
        fetch('/api/system/preflight', { credentials: 'same-origin', signal: controller.signal }).catch(() => null),
        fetch('/api/plugins', { credentials: 'same-origin', signal: controller.signal }).catch(() => null),
        fetch('/api/content-ai/transcription-capabilities', { credentials: 'same-origin', signal: controller.signal }).catch(() => null),
        getTranslationModelReadinessSnapshot({ forceRefresh }).catch(() => null),
      ]);

      if (controller.signal.aborted) return;

      if (!pfRes) {
        errors.push(isAr ? 'تعذر الاتصال بفحص جاهزية النظام.' : 'Failed to reach system preflight endpoint.');
      } else if (!pfRes.ok) {
        errors.push(
          pfRes.status === 401 || pfRes.status === 403
            ? isAr
              ? 'فحص الجاهزية التفصيلي يتطلب جلسة استوديو مصرحاً بها.'
              : 'Detailed system preflight requires an authorized studio session.'
            : isAr
            ? `تعذر تحميل تقرير الجاهزية (${pfRes.status}).`
            : `Failed to load system preflight report (${pfRes.status}).`
        );
      } else {
        const pfData = (await pfRes.json()) as SystemPreflightDto;
        if (controller.signal.aborted) return;
        setPreflight(pfData);
        if (pfData.diagnostics) {
          setDiag(pfData.diagnostics);
        }
      }

      if (pRes && pRes.ok) {
        const pData = await pRes.json();
        if (!controller.signal.aborted && Array.isArray(pData)) setPlugins(pData);
      } else if (pRes && (pRes.status === 401 || pRes.status === 403)) {
        errors.push(isAr ? 'قائمة الإضافات تتطلب صلاحية مصرحاً بها.' : 'Plugin list requires authorized access.');
      }

      if (aRes && aRes.ok) {
        const aData = await aRes.json();
        if (!controller.signal.aborted && aData) setAsrCap(aData);
      } else if (!controller.signal.aborted) {
        errors.push(
          isAr
            ? 'تعذر تحميل قدرات التفريغ الصوتي.'
            : 'Failed to load transcription capabilities.'
        );
      }

      if (!controller.signal.aborted) {
        if (tSnap) {
          setTrReadiness(tSnap);
        } else {
          errors.push(
            isAr
              ? 'تعذر التحقق من جاهزية الترجمة المحلية.'
              : 'Failed to check offline translation readiness.'
          );
        }
      }

      if (!controller.signal.aborted && errors.length > 0) {
        setErrorMsg(errors.join(' · '));
      }
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    return () => {
      activeControllerRef.current?.abort();
    };
  }, []);

  const getStatusBadge = (status: PreflightStatus) => {
    switch (status) {
      case 'READY':
        return { color: 'text-[var(--semantic-success)] bg-[var(--semantic-success)]/10', label: isAr ? 'جاهز (READY)' : 'READY' };
      case 'READY_WITH_LIMITATIONS':
        return { color: 'text-[var(--accent-ink)] bg-[var(--accent-primary)]/10', label: isAr ? 'جاهز مع محددات' : 'READY WITH LIMITATIONS' };
      case 'NOT_AVAILABLE':
        return { color: 'text-[var(--semantic-warning)] bg-[var(--semantic-warning)]/10', label: isAr ? 'غير متاح' : 'NOT AVAILABLE' };
      case 'NOT_VERIFIED':
        return { color: 'text-[var(--text-muted)] bg-[var(--bg-surface-subtle)]', label: isAr ? 'غير محقق' : 'NOT VERIFIED' };
      case 'DEGRADED':
        return { color: 'text-[var(--semantic-warning)] bg-[var(--semantic-warning)]/15', label: isAr ? 'متراجع (DEGRADED)' : 'DEGRADED' };
      case 'ERROR':
        return { color: 'text-[var(--semantic-danger)] bg-[var(--semantic-danger)]/15', label: isAr ? 'خطأ (ERROR)' : 'ERROR' };
      default:
        return { color: 'text-[var(--text-muted)] bg-[var(--bg-surface-subtle)]', label: status };
    }
  };

  const integrityColor =
    diag?.database.integrity === 'ok'
      ? 'text-[var(--semantic-success)]'
      : diag?.database.integrity === 'unknown'
      ? 'text-[var(--semantic-warning)]'
      : 'text-[var(--semantic-danger)]';

  return (
    <section
      data-testid="system-reliability-panel"
      className="studio-surface rounded-2xl p-4 space-y-4 border border-[var(--border-hairline)]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-[var(--accent-ink)]" />
          <div>
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              {isAr ? 'جاهزية النظام والاعتمادية أوفلاين (Preflight)' : 'Unified Offline Readiness & Technical Preflight'}
            </h3>
            <p className="text-xs text-[var(--text-secondary)]">
              {isAr
                ? 'فحص شامل ومحايد لحالة قاعدة البيانات والمحركات المحلية بدون اتصال خارجي.'
                : 'Evidence-based verification of local database, reference DB, AI runtime, backups, and storage.'}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <a
            href="/api/docs/openapi.json"
            target="_blank"
            rel="noreferrer"
            className="studio-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg"
          >
            <FileCode2 className="w-3.5 h-3.5" />
            <span>OpenAPI JSON</span>
          </a>
          <button
            type="button"
            onClick={() => void load(true)}
            disabled={loading}
            className="studio-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{isAr ? 'فحص' : 'Refresh'}</span>
          </button>
        </div>
      </div>

      {errorMsg && (
        <div
          data-testid="preflight-error-banner"
          role="alert"
          className="rounded-xl p-3 flex items-start gap-2 text-xs text-[var(--semantic-danger)] bg-[var(--semantic-danger)]/10 border border-[var(--semantic-danger)]/30"
        >
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {loading && !preflight && !errorMsg && (
        <div className="studio-well rounded-xl p-3.5 text-xs text-[var(--text-secondary)]">
          {isAr ? 'جاري فحص جاهزية الأنظمة الفرعية...' : 'Inspecting subsystem readiness...'}
        </div>
      )}

      {preflight && (
        <div data-testid="unified-preflight-summary" className="studio-well rounded-xl p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-semibold text-[var(--text-primary)]">
              {isAr ? 'الحالة العامة للبث والخدمة:' : 'Overall System Readiness:'}
            </div>
            <span
              className={`px-2.5 py-0.5 rounded-full text-xs font-mono font-bold ${
                getStatusBadge(preflight.overallStatus).color
              }`}
            >
              {getStatusBadge(preflight.overallStatus).label}
            </span>
          </div>
          <p className="text-xs text-[var(--text-secondary)]">
            {isAr ? preflight.summaryAr : preflight.summaryEn}
          </p>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 pt-2 border-t border-[var(--border-hairline)]">
            {preflight.subsystems.map((sub) => {
              const badge = getStatusBadge(sub.status);
              return (
                <div
                  key={sub.id}
                  data-testid={`preflight-subsystem-${sub.id}`}
                  className="p-2.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] space-y-1.5 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-[var(--text-primary)]">
                      {isAr ? sub.nameAr : sub.nameEn}
                    </span>
                    <span className={`px-2 py-0.5 rounded text-[10px] font-mono font-semibold ${badge.color}`}>
                      {badge.label}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2 text-[10px] font-mono text-[var(--text-muted)]">
                    <span>{isAr ? 'مثبت' : 'inst'}: {sub.installed ? '✓' : '✗'}</span>
                    <span>{isAr ? 'مهيأ' : 'cfg'}: {sub.configured ? '✓' : '✗'}</span>
                    <span>{isAr ? 'متاح' : 'reach'}: {sub.reachable ? '✓' : '✗'}</span>
                    <span>{isAr ? 'تشغيلي' : 'op'}: {sub.operational ? '✓' : '✗'}</span>
                    <span>{isAr ? 'مختبر' : 'test'}: {sub.tested ? '✓' : '✗'}</span>
                  </div>
                  <div className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
                    {isAr ? sub.guidanceAr : sub.guidanceEn}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {diag && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div className="studio-well rounded-xl p-3 space-y-1">
            <div className="flex items-center gap-1.5 text-[var(--text-muted)]">
              <Cpu className="w-3.5 h-3.5" />
              <span>{isAr ? 'الذاكرة والنظام' : 'Memory & CPU'}</span>
            </div>
            <div className="text-sm font-bold text-[var(--text-primary)]">{diag.memory.usedPct}% RAM</div>
            <div className="text-[10px] text-[var(--text-secondary)]">
              {diag.cpuCount} cores · Lag {diag.eventLoopLagMs}ms
            </div>
          </div>

          <div className="studio-well rounded-xl p-3 space-y-1">
            <div className="flex items-center gap-1.5 text-[var(--text-muted)]">
              <Database className="w-3.5 h-3.5" />
              <span>{isAr ? 'قاعدة البيانات' : 'SQLite DB'}</span>
            </div>
            <div className={`text-sm font-bold ${integrityColor}`}>{diag.database.integrity.toUpperCase()}</div>
            <div className="text-[10px] text-[var(--text-secondary)]">
              {diag.database.tableCount} tables · {diag.backupCount} file(s)
            </div>
          </div>

          <div className="studio-well rounded-xl p-3 space-y-1">
            <div className="flex items-center gap-1.5 text-[var(--text-muted)]">
              <Activity className="w-3.5 h-3.5" />
              <span>FFmpeg &amp; Disk</span>
            </div>
            <div className="text-sm font-bold text-[var(--text-primary)]">
              {diag.ffmpeg.available ? 'FFmpeg OK' : 'Missing'}
            </div>
            <div className="text-[10px] text-[var(--text-secondary)]">
              {Math.round(diag.disk.freeMb / 1024)} GB free · Errs: {diag.recentErrorCount}
            </div>
          </div>

          <div className="studio-well rounded-xl p-3 space-y-1">
            <div className="flex items-center gap-1.5 text-[var(--text-muted)]">
              <Puzzle className="w-3.5 h-3.5" />
              <span>{isAr ? 'الإضافات' : 'Plugins'}</span>
            </div>
            <div className="text-sm font-bold text-[var(--text-primary)]">{plugins.length}</div>
            <div className="text-[10px] text-[var(--text-secondary)]">
              {plugins.filter((p) => p.enabled).length} active
            </div>
          </div>
        </div>
      )}

      {asrCap && (
        <div className="studio-well rounded-xl p-3 flex items-start gap-2 text-xs">
          <BookOpenCheck className="w-4 h-4 text-[var(--accent-ink)] shrink-0 mt-0.5" />
          <div className="text-[var(--text-secondary)]">
            <span className="font-bold text-[var(--text-primary)]">
              {isAr ? 'حالة التفريغ الصوتي والترجمة الفورية: ' : 'Live Transcription & Translation Status: '}
            </span>
            {isAr ? asrCap.honestStatusAr : asrCap.honestStatusEn}
          </div>
        </div>
      )}

      {trReadiness && (
        <div
          data-testid="offline-translation-readiness"
          className="studio-well rounded-xl p-3 flex items-start gap-2.5 text-xs border border-[var(--border-hairline)]"
        >
          <Languages className="w-4 h-4 text-[var(--accent-ink)] shrink-0 mt-0.5" />
          <div className="space-y-1.5 min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-bold text-[var(--text-primary)]">
                {isAr ? 'جاهزية الترجمة المحلية أوفلاين:' : 'Offline Translation Readiness:'}
              </span>
              <span
                data-testid="offline-translation-state"
                className={`font-mono text-[11px] font-semibold ${
                  trReadiness.state === 'NEURAL_READY'
                    ? 'text-[var(--semantic-success)]'
                    : trReadiness.state === 'GROUNDED_READY'
                    ? 'text-[var(--accent-ink)]'
                    : trReadiness.state === 'NEURAL_ASSETS_MISSING' || trReadiness.state === 'NOT_VERIFIED'
                    ? 'text-[var(--semantic-warning)]'
                    : 'text-[var(--semantic-danger)]'
                }`}
              >
                {trReadiness.state}
              </span>
            </div>
            <p className="text-[var(--text-secondary)] leading-relaxed">
              {isAr ? trReadiness.messageAr : trReadiness.messageEn}
            </p>
            {trReadiness.missingSummaryFiles.length > 0 && (
              <div className="text-[11px] text-[var(--text-muted)] font-mono break-all">
                {isAr ? 'ملفات مفقودة: ' : 'Missing files: '}
                {trReadiness.missingSummaryFiles.join(' · ')}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
};
