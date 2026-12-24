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
import { studioFetch } from '../utils/studioApi';
import { AnimatedModal } from './ui/MotionPrimitives';
import { useToast } from './ui/ToastProvider';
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
  const { pushToast } = useToast();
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
    try {
      await studioFetch('/api/settings', {
        method: 'POST',
        body: JSON.stringify({ auto_backup_enabled: enabled }),
      });
    } catch (err) {
      pushToast((err as Error).message || 'Failed to update backup preference.', 'error');
    }
  };

  const handleVerify = async () => {
    setVerifying(true);
    setVerifyOutput(null);
    try {
      const data = await studioFetch<Record<string, unknown>>('/api/database/verify', { method: 'POST' });
      setVerifyOutput(JSON.stringify(data, null, 2));
      loadAll();
    } catch (err) {
      setVerifyOutput((err as Error).message || 'Verification request failed.');
    } finally {
      setVerifying(false);
    }
  };

  const handleCreateSnapshot = async () => {
    setCreatingSnap(true);
    setRestoreMsg(null);
    try {
      await studioFetch('/api/backup/snapshot', {
        method: 'POST',
        body: JSON.stringify({ backupType: 'manual' }),
      });
      const msg = isAr ? 'تم إنشاء لقطة احتياطية محلية بنجاح.' : 'Local backup snapshot created.';
      setRestoreIsError(false);
      setRestoreMsg(msg);
      pushToast(msg, 'success');
      await loadAll();
    } catch (err) {
      const errMsg = (err as Error).message || 'Failed to create snapshot.';
      setRestoreIsError(true);
      setRestoreMsg(errMsg);
      pushToast(errMsg, 'error');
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
      const data = await studioFetch<BackupValidationPreview>('/api/backup/validate', {
        method: 'POST',
        body: form,
      });
      if (!data.valid) {
        const errMsg = data.error || 'Invalid backup file';
        setPendingRestoreFile(null);
        setValidationPreview(null);
        setRestoreIsError(true);
        setRestoreMsg(errMsg);
        pushToast(errMsg, 'error');
        return;
      }
      setValidationPreview(data);
    } catch (err) {
      setPendingRestoreFile(null);
      setValidationPreview(null);
      setRestoreIsError(true);
      const errMsg =
        (err as Error).message || (isAr ? 'تعذر فحص ملف النسخة الاحتياطية.' : 'Failed to validate backup file.');
      setRestoreMsg(errMsg);
      pushToast(errMsg, 'error');
    }
  };

  const handleConfirmValidatedRestore = async () => {
    if (!pendingRestoreFile || !confirmOverwrite) return;
    setRestoring(true);
    try {
      const form = new FormData();
      form.append('backup', pendingRestoreFile);
      form.append('confirmOverwrite', 'true');
      await studioFetch('/api/backup/restore', { method: 'POST', body: form });
      const msg = isAr
        ? 'تمت استعادة البيانات بنجاح (تم حفظ نسخة أمان تلقائية قبل الاستعادة).'
        : 'Backup restored successfully (automatic pre-restore safety snapshot saved).';
      setRestoreIsError(false);
      setRestoreMsg(msg);
      pushToast(msg, 'success');
      setPendingRestoreFile(null);
      setValidationPreview(null);
      loadAll();
    } catch (err) {
      const errMsg = (err as Error).message || 'Restore rejected';
      setRestoreIsError(true);
      setRestoreMsg(errMsg);
      pushToast(errMsg, 'error');
    } finally {
      setRestoring(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Integrity Summary */}
      <div className="studio-surface rounded-2xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-[var(--text-primary)]">{t.nav.database}</h2>
            <p className="text-xs text-[var(--text-secondary)] mt-1">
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
              className="studio-btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ShieldCheck className="w-4 h-4 text-[var(--semantic-success)]" />
              <span>{verifying ? '...' : t.actions.verifyDb}</span>
            </button>
            <a
              href="/api/database/backup"
              data-testid="database-download-db-btn"
              className="studio-btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg whitespace-nowrap shrink-0"
            >
              <Download className="w-4 h-4" />
              <span>{t.actions.downloadBackup} (.db)</span>
            </a>
            <a
              href="/api/backup/export"
              data-testid="backup-export-json-btn"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs bg-[var(--semantic-success)] text-white font-semibold rounded-lg hover:opacity-90 whitespace-nowrap shrink-0"
            >
              <Archive className="w-4 h-4" />
              <span>{isAr ? 'حزمة نسخ احتياطي (.churchly.json)' : 'Export Portable (.churchly.json)'}</span>
            </a>
            <a
              href="/api/database/export-zip"
              className="studio-btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg whitespace-nowrap shrink-0"
            >
              <Package className="w-4 h-4" />
              <span>{t.actions.downloadZip}</span>
            </a>
          </div>
        </div>

        {stats && (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 pt-2">
            <div className="studio-well p-4 rounded-xl">
              <div className="text-xs text-[var(--text-secondary)]">{isAr ? 'الأسفار الكاملة' : 'Canonical Books'}</div>
              <div className="text-2xl font-bold text-[var(--text-primary)] font-mono-tabular mt-1">
                {stats.booksTotal}
              </div>
              <div className="text-[11px] text-[var(--text-muted)] mt-0.5 tabular-nums">
                {stats.otBooks} OT · {stats.ntBooks} NT
              </div>
            </div>
            <div className="studio-well p-4 rounded-xl">
              <div className="text-xs text-[var(--text-secondary)]">{isAr ? 'الترانيم' : 'Hymns'}</div>
              <div className="text-2xl font-bold text-[var(--text-primary)] font-mono-tabular mt-1">
                {stats.hymnsCount}
              </div>
              <div className="text-[11px] text-[var(--text-muted)] mt-0.5">Arabic · Coptic · English</div>
            </div>
            <div className="studio-well p-4 rounded-xl">
              <div className="text-xs text-[var(--text-secondary)]">{isAr ? 'المفضلة' : 'Favorites'}</div>
              <div className="text-2xl font-bold text-[var(--text-primary)] font-mono-tabular mt-1">
                {stats.favoritesCount}
              </div>
              <div className="text-[11px] text-[var(--text-muted)] mt-0.5">{isAr ? 'آيات محفوظة' : 'Saved verses'}</div>
            </div>
            <div className="studio-well p-4 rounded-xl">
              <div className="text-xs text-[var(--text-secondary)]">{isAr ? 'سجل العرض' : 'Presentations'}</div>
              <div className="text-2xl font-bold text-[var(--text-primary)] font-mono-tabular mt-1">
                {stats.historyCount}
              </div>
              <div className="text-[11px] text-[var(--text-muted)] mt-0.5">{isAr ? 'شرائح معروضة' : 'Logged events'}</div>
            </div>
          </div>
        )}
      </div>

      {/* Snapshots & Validated Restore Studio */}
      <div className="studio-surface rounded-2xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
              {isAr ? 'النسخ الاحتياطي والتحقق قبل الاستعادة' : 'Backup Snapshots & Validated Restore'}
            </h3>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              {isAr
                ? 'يتم فحص أي ملف (.churchly.json أو .db) والتحقق من بصمته (SHA-256) قبل الاستعادة مع حفظ لقطة أمان تلقائياً.'
                : 'Every uploaded .churchly.json or .db file is validated & checksum-verified before restore, with an automatic safety snapshot.'}
            </p>
          </div>
          <label className="inline-flex items-center gap-2 text-xs text-[var(--text-primary)] cursor-pointer">
            <input
              type="checkbox"
              checked={autoBackupEnabled}
              onChange={(e) => handleToggleAutoBackup(e.target.checked)}
              className="w-4 h-4 accent-[var(--accent-primary)] cursor-pointer"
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
            className="studio-btn-primary inline-flex items-center gap-1.5 px-4 py-2 rounded-lg font-semibold text-xs disabled:opacity-50 whitespace-nowrap cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${creatingSnap ? 'animate-spin' : ''}`} />
            <span>{isAr ? 'إنشاء لقطة احتياطية الآن' : 'Create Local Snapshot Now'}</span>
          </button>

          <label className="studio-btn-secondary inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg cursor-pointer whitespace-nowrap">
            <Upload className="w-4 h-4 text-[var(--accent-ink)]" />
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

        <div
          data-testid="backup-storage-notice"
          className="rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] px-3.5 py-2.5 text-xs text-[var(--text-secondary)]"
        >
          {isAr
            ? 'تنبيه التخزين السحابي: تخزين الحاوية مؤقت؛ للحفظ الدائم خارج الخادم قم بتنزيل ملف (.db) أو (.churchly.json) على جهازك أو قرص خارجي.'
            : 'External Storage Advisory: Container disk storage is ephemeral across resets — download a (.db) or (.churchly.json) backup copy to your local drive or external storage for durable off-sandbox safekeeping.'}
        </div>

        {restoreMsg && (
          <div
            data-testid="backup-restore-status"
            className={`px-3.5 py-2.5 rounded-xl border text-xs font-medium ${
              restoreIsError
                ? 'bg-[var(--semantic-danger)]/12 border-[var(--semantic-danger)]/35 text-[var(--semantic-danger)]'
                : 'bg-[var(--semantic-success)]/12 border-[var(--semantic-success)]/35 text-[var(--semantic-success)]'
            }`}
          >
            {restoreMsg}
          </div>
        )}

        {/* Snapshot History List */}
        {snapshots.length > 0 && (
          <div className="space-y-2 pt-2 border-t border-[var(--border-hairline)]">
            <div className="text-xs font-semibold text-[var(--accent-ink)]">
              {isAr ? 'سجل اللقطات الاحتياطية المحلية' : 'Local Snapshot History'} ({snapshots.length})
            </div>
            <div className="space-y-1.5 max-h-56 overflow-y-auto">
              {snapshots.map((snap) => (
                <div
                  key={snap.id}
                  className="studio-well px-3 py-2 rounded-lg flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-mono-tabular text-[var(--text-primary)] truncate">{snap.filename}</div>
                    <div className="text-[11px] text-[var(--text-muted)] font-mono-tabular">
                      {snap.backup_type} · {formatBytes(snap.size_bytes)} · {snap.created_at}
                    </div>
                  </div>
                  <a
                    href={`/api/backup/snapshot/${encodeURIComponent(snap.filename)}/download`}
                    className="studio-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-medium text-[var(--accent-ink)] whitespace-nowrap"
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
      <AnimatedModal
        open={Boolean(validationPreview && pendingRestoreFile)}
        onClose={() => {
          setPendingRestoreFile(null);
          setValidationPreview(null);
        }}
        maxWidthClass="max-w-lg"
        ariaLabel={isAr ? 'معاينة فحص النسخة الاحتياطية قبل الاستعادة' : 'Pre-Restore Validation Preview'}
      >
        {validationPreview && pendingRestoreFile && (
          <div className="p-5 space-y-4">
            <div className="flex items-center gap-2 text-[var(--accent-ink)]">
              <CheckCircle2 className="w-5 h-5 text-[var(--semantic-success)]" />
              <h3 className="text-sm font-bold text-[var(--text-primary)]">
                {isAr ? 'معاينة فحص النسخة الاحتياطية قبل الاستعادة' : 'Pre-Restore Validation Preview'}
              </h3>
            </div>

            <div className="studio-well p-3 rounded-xl text-xs space-y-1.5">
              <div>
                <span className="text-[var(--text-muted)]">{isAr ? 'الملف:' : 'File:'}</span>{' '}
                <strong className="text-[var(--text-primary)]">{pendingRestoreFile.name}</strong> ({validationPreview.kind})
              </div>
              {validationPreview.exportedAt && (
                <div>
                  <span className="text-[var(--text-muted)]">{isAr ? 'تاريخ التصدير:' : 'Exported:'}</span>{' '}
                  <span className="font-mono-tabular text-[var(--text-secondary)]">{validationPreview.exportedAt}</span>
                </div>
              )}
              {typeof validationPreview.checksumValid === 'boolean' && (
                <div
                  className={
                    validationPreview.checksumValid
                      ? 'text-[var(--semantic-success)] font-medium'
                      : 'text-[var(--semantic-danger)] font-medium'
                  }
                >
                  SHA-256 Checksum: {validationPreview.checksumValid ? 'Verified ✓' : 'Mismatch'}
                </div>
              )}
              {validationPreview.counts && (
                <div className="grid grid-cols-2 gap-1.5 pt-2 border-t border-[var(--border-hairline)] font-mono-tabular text-[11px]">
                  {Object.entries(validationPreview.counts).map(([k, v]) => (
                    <div key={k} className="flex justify-between text-[var(--text-secondary)]">
                      <span>{k}:</span>
                      <span className="font-semibold text-[var(--accent-ink)]">{v}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {validationPreview.warnings.length > 0 && (
              <div className="p-3 rounded-lg bg-[var(--semantic-warning)]/12 border border-[var(--semantic-warning)]/35 text-xs text-[var(--semantic-warning)] flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <div>{validationPreview.warnings.join(' · ')}</div>
              </div>
            )}

            <label className="flex items-start gap-2 text-xs text-[var(--text-primary)] cursor-pointer">
              <input
                type="checkbox"
                data-testid="backup-confirm-checkbox"
                checked={confirmOverwrite}
                onChange={(e) => setConfirmOverwrite(e.target.checked)}
                className="mt-0.5 w-4 h-4 accent-[var(--accent-primary)] cursor-pointer"
              />
              <span>
                {isAr
                  ? 'أؤكد استبدال البيانات الحالية بهذه النسخة (سيتم حفظ لقطة أمان تلقائياً قبل التنفيذ).'
                  : 'I confirm overwriting current data with this validated backup (an automatic pre-restore snapshot will be saved first).'}
              </span>
            </label>

            <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border-hairline)]">
              <button
                type="button"
                onClick={() => {
                  setPendingRestoreFile(null);
                  setValidationPreview(null);
                }}
                className="studio-btn-secondary px-3 py-2 rounded-lg text-xs font-medium cursor-pointer"
              >
                {isAr ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="button"
                data-testid="backup-confirm-restore-btn"
                disabled={!confirmOverwrite || restoring}
                onClick={handleConfirmValidatedRestore}
                className="studio-btn-primary px-4 py-2 rounded-lg font-semibold text-xs disabled:opacity-40 cursor-pointer"
              >
                {restoring ? (isAr ? 'جاري الاستعادة...' : 'Restoring...') : isAr ? 'تأكيد واستعادة' : 'Confirm & Restore'}
              </button>
            </div>
          </div>
        )}
      </AnimatedModal>

      {verifyOutput && (
        <pre className="studio-well rounded-xl p-4 text-xs font-mono-tabular text-[var(--semantic-success)] overflow-x-auto">
          {verifyOutput}
        </pre>
      )}
    </div>
  );
};
