// © 2026 Jonathan. All Rights Reserved.
// Stage 8 & Stage 10 compact diagnostic & Content Intelligence panel (no API key inputs).
import React, { useEffect, useState } from 'react';
import { Activity, BookOpenCheck, Cpu, Database, FileCode2, Languages, Puzzle, RefreshCw, ShieldCheck } from 'lucide-react';
import { getTranslationModelReadinessSnapshot } from '../../agent/offlineTranslationEngine';
import type { OfflineTranslationReadinessSnapshot } from '../../shared/agentTypes';
import type {
  LiveTranscriptionCapabilities,
  PluginManifestRecord,
  SystemHealthDiagnostics,
} from '../../shared/productionOsTypes';
import type { UILanguage } from '../../shared/types';

interface StudioSystemReliabilityPanelProps {
  lang: UILanguage;
}

export const StudioSystemReliabilityPanel: React.FC<StudioSystemReliabilityPanelProps> = ({ lang }) => {
  const isAr = lang === 'ar';
  const [diag, setDiag] = useState<SystemHealthDiagnostics | null>(null);
  const [plugins, setPlugins] = useState<PluginManifestRecord[]>([]);
  const [asrCap, setAsrCap] = useState<LiveTranscriptionCapabilities | null>(null);
  const [trReadiness, setTrReadiness] = useState<OfflineTranslationReadinessSnapshot | null>(null);
  const [loading, setLoading] = useState(false);

  const load = async (forceRefresh = false) => {
    setLoading(true);
    try {
      const [h, p, a, t] = await Promise.all([
        fetch('/api/system/health').then((r) => (r.ok ? r.json() : null)),
        fetch('/api/plugins').then((r) => (r.ok ? r.json() : [])),
        fetch('/api/content-ai/transcription-capabilities').then((r) => (r.ok ? r.json() : null)),
        getTranslationModelReadinessSnapshot({ forceRefresh }).catch(() => null),
      ]);
      if (h) setDiag(h);
      if (Array.isArray(p)) setPlugins(p);
      if (a) setAsrCap(a);
      if (t) setTrReadiness(t);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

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
              {isAr ? 'مراقبة الأداء والاعتمادية والإضافات' : 'System Health, Reliability & Extensibility'}
            </h3>
            <p className="text-xs text-[var(--text-secondary)]">
              {isAr
                ? 'فحص حقيقي للمعالج والذاكرة وقاعدة البيانات وFFmpeg وتوثيق OpenAPI.'
                : 'Real CPU, RAM, DB integrity, FFmpeg diagnostics, plugin registry, and OpenAPI docs.'}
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
            <div className="text-sm font-bold text-[var(--semantic-success)]">{diag.database.integrity.toUpperCase()}</div>
            <div className="text-[10px] text-[var(--text-secondary)]">
              {diag.database.tableCount} tables · {diag.backupCount} backup(s)
            </div>
          </div>

          <div className="studio-well rounded-xl p-3 space-y-1">
            <div className="flex items-center gap-1.5 text-[var(--text-muted)]">
              <Activity className="w-3.5 h-3.5" />
              <span>FFmpeg & Disk</span>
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
