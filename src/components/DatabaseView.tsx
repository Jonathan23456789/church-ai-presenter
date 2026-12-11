import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Download,
  Package,
  RefreshCw,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { useT } from '../i18n';
import { formatBytes } from '../shared/mediaUtils';
import type {
  BackupSnapshotRecord,
  BackupValidationPreview,
  BibleTranslation,
  UILanguage,
} from '../shared/types';

interface DatabaseStats {
  verified: boolean;
  booksTotal: number;
  otBooks: number;
  ntBooks: number;
  translations: BibleTranslation[];
  missingBooksByTranslation: Record<string, number>;
  hymnsCount: number;
  historyCount: number;
  favoritesCount: number;
}

interface DatabaseViewProps {
  lang: UILanguage;
}

export const DatabaseView: React.FC<DatabaseViewProps> = ({ lang }) => {
  const t = useT(lang);
  const isAr = lang === 'ar';
  const [stats, setStats] = useState<DatabaseStats | null>(null);
  const [snapshots, setSnapshots] = useState<BackupSnapshotRecord[]>([]);
  const [autoBackupEnabled, setAutoBackupEnabled] = useState(false);

  const [verifyOutput, setVerifyOutput] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [creatingSnap, setCreatingSnap] = useState(false);

  const [restoreMsg, setRestoreMsg] = useState<string | null>(null);
  const [restoreIsError, setRestoreIsError] = useState(false);

  // Pre-restore validation & explicit confirmation modal
  const [pendingRestoreFile, setPendingRestoreFile] = useState<File | null>(null);
  const [validationPreview, setValidationPreview] = useState<BackupValidationPreview | null>(null);
  const [confirmOverwrite, setConfirmOverwrite] = useState(false);
  const [restoring, setRestoring] = useState(false);

  const loadAll = async () => {
    try {
      const [stRes, snRes, setRes] = await Promise.all([
        fetch('/api/database/stats'),
        fetch('/api/backup/snapshots'),
        fetch('/api/settings'),
      ]);
      if (stRes.ok) setStats(await stRes.json());
      if (snRes.ok) setSnapshots(await snRes.json());
      if (setRes.ok) {
        const s = await setRes.json();
        setAutoBackupEnabled(s.auto_backup_enabled === 'true');
      }
    } catch {
      // Keep prior state on transient failure
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleToggleAutoBackup = async (enabled: boolean) => {
    setAutoBackupEnabled(enabled);
    await fetch('/api/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ auto_backup_enabled: enabled }),
    });
  };

  const handleVerify = async () => {
    setVerifying(true);
    setVerifyOutput(null);
    try {
      const res = await fetch('/api/database/verify', { method: 'POST' });
      const data = await res.json();
      setVerifyOutput(JSON.stringify(data, null, 2));
      loadAll();
    } catch {
      setVerifyOutput('Verification request failed.');
    } finally {
      setVerifying(false);
    }
  };

  const handleCreateSnapshot = async () => {
    setCreatingSnap(true);
    setRestoreMsg(null);
    try {
      const res = await fetch('/api/backup/snapshot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ backupType: 'manual' }),
      });
      if (res.ok) {
        setRestoreIsError(false);
        setRestoreMsg(isAr ? 'تم إنشاء لقطة احتياطية محلية بنجاح.' : 'Local backup snapshot created.');
        await loadAll();
      }
    } finally {
      setCreatingSnap(false);
    }
  };

  const handleBackupSelectForValidation = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setRestoreMsg(null);
    setRestoreIsError(false);
    setConfirmOverwrite(false);
    setPendingRestoreFile(file);

    const form = new FormData();
    form.append('backup', file);

    try {
      const res = await fetch('/api/backup/validate', { method: 'POST', body: form });
      const data = await res.json();
      if (!res.ok || !data.valid) {
        const errMsg = data.error || (Array.isArray(data.errors) ? data.errors.join(', ') : '') || 'Invalid backup file';
        setPendingRestoreFile(null);
        setValidationPreview(null);
        setRestoreIsError(true);
        setRestoreMsg(errMsg);
        return;
      }
      setValidationPreview(data as BackupValidationPreview);
    } catch {
      setPendingRestoreFile(null);
      setRestoreIsError(true);
      setRestoreMsg(isAr ? 'تعذر فحص ملف النسخة الاحتياطية.' : 'Failed to validate backup file.');
    }
  };

  const handleConfirmValidatedRestore = async () => {
    if (!pendingRestoreFile || !confirmOverwrite) return;
    setRestoring(true);
    try {
      const form = new FormData();
      form.append('backup', pendingRestoreFile);
      form.append('confirmOverwrite', 'true');
      const res = await fetch('/api/backup/restore', { method: 'POST', body: form });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setRestoreIsError(false);
        setRestoreMsg(
          isAr
            ? 'تمت استعادة البيانات بنجاح (تم حفظ نسخة أمان تلقائية قبل الاستعادة).'
            : 'Backup restored successfully (automatic pre-restore safety snapshot saved).'
        );
        setPendingRestoreFile(null);
        setValidationPreview(null);
        loadAll();
      } else {
        setRestoreIsError(true);
        setRestoreMsg(data.error || 'Restore rejected');
      }
    } finally {
      setRestoring(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Integrity Summary */}
      <div className="bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-100">{t.nav.database}</h2>
            <p className="text-xs text-slate-400 mt-1">
              {stats?.verified
                ? isAr
                  ? 'تم التحقق من اكتمال جميع الأسفار الـ ٦٦ في الترجمتين العربية والإنجليزية.'
                  : 'Verified complete 66-book Protestant canon across SVD & WEB translations.'
                : isAr
                ? 'جاري فحص قاعدة البيانات...'
                : 'Inspecting database...'}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleVerify}
              disabled={verifying}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#1C2B50] border border-[rgba(214,181,109,0.18)] text-slate-100 rounded-lg hover:bg-slate-700 whitespace-nowrap shrink-0"
            >
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              <span>{verifying ? '...' : t.actions.verifyDb}</span>
            </button>
            <a
              href="/api/database/backup"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#1C2B50] border border-[rgba(214,181,109,0.18)] text-slate-100 rounded-lg hover:bg-slate-700 whitespace-nowrap shrink-0"
            >
              <Download className="w-4 h-4" />
              <span>{t.actions.downloadBackup} (.db)</span>
            </a>
            <a
              href="/api/backup/export"
              data-testid="backup-export-json-btn"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#38B982] text-slate-950 font-semibold rounded-lg whitespace-nowrap shrink-0"
            >
              <Archive className="w-4 h-4" />
              <span>{isAr ? 'حزمة نسخ احتياطي (.churchly.json)' : 'Export Portable (.churchly.json)'}</span>
            </a>
            <a
              href="/api/database/export-zip"
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#D6B56D] text-slate-950 rounded-lg hover:bg-amber-400 whitespace-nowrap shrink-0"
            >
              <Package className="w-4 h-4" />
              <span>{t.actions.downloadZip}</span>
            </a>
          </div>
        </div>

        {stats && (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 pt-2">
            <div className="p-4 bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg">
              <div className="text-xs text-slate-400">{isAr ? 'الأسفار الكاملة' : 'Canonical Books'}</div>
              <div className="text-2xl font-bold text-slate-100 font-mono-tabular mt-1">{stats.booksTotal}</div>
              <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                {stats.otBooks} OT · {stats.ntBooks} NT
              </div>
            </div>
            <div className="p-4 bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg">
              <div className="text-xs text-slate-400">{isAr ? 'الترانيم' : 'Hymns'}</div>
              <div className="text-2xl font-bold text-slate-100 font-mono-tabular mt-1">{stats.hymnsCount}</div>
              <div className="text-[11px] text-slate-500 mt-0.5">Arabic · Coptic · English</div>
            </div>
            <div className="p-4 bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg">
              <div className="text-xs text-slate-400">{isAr ? 'المفضلة' : 'Favorites'}</div>
              <div className="text-2xl font-bold text-slate-100 font-mono-tabular mt-1">{stats.favoritesCount}</div>
              <div className="text-[11px] text-slate-500 mt-0.5">{isAr ? 'آيات محفوظة' : 'Saved verses'}</div>
            </div>
            <div className="p-4 bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg">
              <div className="text-xs text-slate-400">{isAr ? 'سجل العرض' : 'Presentations'}</div>
              <div className="text-2xl font-bold text-slate-100 font-mono-tabular mt-1">{stats.historyCount}</div>
              <div className="text-[11px] text-slate-500 mt-0.5">{isAr ? 'شرائح معروضة' : 'Logged events'}</div>
            </div>
          </div>
        )}
      </div>

      {/* Snapshots & Validated Restore Studio */}
      <div className="bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-[#F8F7F2]">
              {isAr ? 'النسخ الاحتياطي والتحقق قبل الاستعادة' : 'Backup Snapshots & Validated Restore'}
            </h3>
            <p className="text-xs text-[#AAB4C9] mt-0.5">
              {isAr
                ? 'يتم فحص أي ملف (.churchly.json أو .db) والتحقق من بصمته (SHA-256) قبل الاستعادة مع حفظ لقطة أمان تلقائياً.'
                : 'Every uploaded .churchly.json or .db file is validated & checksum-verified before restore, with an automatic safety snapshot.'}
            </p>
          </div>
          <label className="inline-flex items-center gap-2 text-xs text-[#F8F7F2] cursor-pointer">
            <input
              type="checkbox"
              checked={autoBackupEnabled}
              onChange={(e) => handleToggleAutoBackup(e.target.checked)}
              className="accent-[#D6B56D]"
            />
            <span>{isAr ? 'نسخ احتياطي تلقائي' : 'Auto-backup enabled'}</span>
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            data-testid="backup-create-snapshot-btn"
            disabled={creatingSnap}
            onClick={handleCreateSnapshot}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#D6B56D] text-slate-950 font-semibold text-xs hover:bg-[#B8954E] disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${creatingSnap ? 'animate-spin' : ''}`} />
            <span>{isAr ? 'إنشاء لقطة احتياطية الآن' : 'Create Local Snapshot Now'}</span>
          </button>

          <label className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-[#1C2B50] border border-[rgba(214,181,109,0.18)] text-slate-200 rounded-lg cursor-pointer hover:border-[#D6B56D]">
            <Upload className="w-4 h-4 text-[#D6B56D]" />
            <span>{isAr ? 'فحص واستعادة نسخة (.churchly.json / .db)' : 'Validate & Restore Backup'}</span>
            <input
              type="file"
              data-testid="backup-upload-input"
              accept=".json,.churchly.json,.db,.sqlite"
              onChange={handleBackupSelectForValidation}
              className="hidden"
            />
          </label>
        </div>

        {restoreMsg && (
          <div
            data-testid="backup-restore-status"
            className={`px-3.5 py-2.5 rounded-lg border text-xs ${
              restoreIsError
                ? 'bg-[#E36B70]/15 border-[#E36B70]/40 text-[#E36B70]'
                : 'bg-[#38B982]/15 border-[#38B982]/40 text-[#38B982]'
            }`}
          >
            {restoreMsg}
          </div>
        )}

        {/* Snapshot History List */}
        {snapshots.length > 0 && (
          <div className="space-y-2 pt-2 border-t border-[rgba(214,181,109,0.18)]">
            <div className="text-xs font-semibold text-[#D6B56D]">
              {isAr ? 'سجل اللقطات الاحتياطية المحلية' : 'Local Snapshot History'} ({snapshots.length})
            </div>
            <div className="space-y-1.5 max-h-56 overflow-y-auto">
              {snapshots.map((snap) => (
                <div
                  key={snap.id}
                  className="px-3 py-2 rounded-lg bg-[#101A38] border border-[rgba(214,181,109,0.18)] flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-mono-tabular text-[#F8F7F2] truncate">{snap.filename}</div>
                    <div className="text-[11px] text-[#8994AA] font-mono-tabular">
                      {snap.backup_type} · {formatBytes(snap.size_bytes)} · {snap.created_at}
                    </div>
                  </div>
                  <a
                    href={`/api/backup/snapshot/${encodeURIComponent(snap.filename)}/download`}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#1C2B50] border border-[rgba(214,181,109,0.18)] text-[11px] text-[#D6B56D]"
                  >
                    <Download className="w-3 h-3" />
                    <span>{isAr ? 'تنزيل' : 'Download'}</span>
                  </a>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Pre-Restore Validation Preview Modal */}
      {validationPreview && pendingRestoreFile && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4" role="dialog">
          <div className="w-full max-w-lg bg-[#141F3D] border border-[#D6B56D]/50 rounded-2xl p-5 space-y-4">
            <div className="flex items-center gap-2 text-[#D6B56D]">
              <CheckCircle2 className="w-5 h-5 text-[#38B982]" />
              <h3 className="text-sm font-bold text-[#F8F7F2]">
                {isAr ? 'معاينة فحص النسخة الاحتياطية قبل الاستعادة' : 'Pre-Restore Validation Preview'}
              </h3>
            </div>

            <div className="p-3 rounded-xl bg-[#101A38] border border-[rgba(214,181,109,0.18)] text-xs space-y-1.5">
              <div>
                <span className="text-[#8994AA]">{isAr ? 'الملف:' : 'File:'}</span>{' '}
                <strong className="text-[#F8F7F2]">{pendingRestoreFile.name}</strong> ({validationPreview.kind})
              </div>
              {validationPreview.exportedAt && (
                <div>
                  <span className="text-[#8994AA]">{isAr ? 'تاريخ التصدير:' : 'Exported:'}</span>{' '}
                  <span className="font-mono-tabular text-[#AAB4C9]">{validationPreview.exportedAt}</span>
                </div>
              )}
              {typeof validationPreview.checksumValid === 'boolean' && (
                <div className={validationPreview.checksumValid ? 'text-[#38B982]' : 'text-[#E36B70]'}>
                  SHA-256 Checksum: {validationPreview.checksumValid ? 'Verified ✓' : 'Mismatch'}
                </div>
              )}
              {validationPreview.counts && (
                <div className="grid grid-cols-2 gap-1.5 pt-2 border-t border-white/10 font-mono-tabular text-[11px]">
                  {Object.entries(validationPreview.counts).map(([k, v]) => (
                    <div key={k} className="flex justify-between text-[#AAB4C9]">
                      <span>{k}:</span>
                      <span className="text-[#D6B56D]">{v}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {validationPreview.warnings.length > 0 && (
              <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-400/30 text-xs text-amber-200 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <div>{validationPreview.warnings.join(' · ')}</div>
              </div>
            )}

            <label className="flex items-start gap-2 text-xs text-[#F8F7F2] cursor-pointer">
              <input
                type="checkbox"
                data-testid="backup-confirm-checkbox"
                checked={confirmOverwrite}
                onChange={(e) => setConfirmOverwrite(e.target.checked)}
                className="mt-0.5 accent-[#D6B56D]"
              />
              <span>
                {isAr
                  ? 'أؤكد استبدال البيانات الحالية بهذه النسخة (سيتم حفظ لقطة أمان تلقائياً قبل التنفيذ).'
                  : 'I confirm overwriting current data with this validated backup (an automatic pre-restore snapshot will be saved first).'}
              </span>
            </label>

            <div className="flex justify-end gap-2 pt-2 border-t border-[rgba(214,181,109,0.18)]">
              <button
                type="button"
                onClick={() => {
                  setPendingRestoreFile(null);
                  setValidationPreview(null);
                }}
                className="px-3 py-2 rounded-lg bg-[#101A38] border border-[rgba(214,181,109,0.18)] text-xs text-[#AAB4C9]"
              >
                {isAr ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="button"
                data-testid="backup-confirm-restore-btn"
                disabled={!confirmOverwrite || restoring}
                onClick={handleConfirmValidatedRestore}
                className="px-4 py-2 rounded-lg bg-[#D6B56D] text-slate-950 font-semibold text-xs disabled:opacity-40"
              >
                {restoring ? (isAr ? 'جاري الاستعادة...' : 'Restoring...') : isAr ? 'تأكيد واستعادة' : 'Confirm & Restore'}
              </button>
            </div>
          </div>
        </div>
      )}

      {verifyOutput && (
        <pre className="bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-xl p-4 text-xs font-mono-tabular text-emerald-300 overflow-x-auto">
          {verifyOutput}
        </pre>
      )}
    </div>
  );
};
