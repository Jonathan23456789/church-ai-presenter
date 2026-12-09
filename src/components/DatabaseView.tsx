import React, { useEffect, useState } from 'react';
import { CheckCircle2, Download, Upload, ShieldCheck, Package } from 'lucide-react';
import { useT } from '../i18n';
import type { BibleTranslation, UILanguage } from '../shared/types';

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
  const [stats, setStats] = useState<DatabaseStats | null>(null);
  const [verifyOutput, setVerifyOutput] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [restoreMsg, setRestoreMsg] = useState<string | null>(null);
  const [restoreIsError, setRestoreIsError] = useState(false);

  const loadStats = async () => {
    try {
      const res = await fetch('/api/database/stats');
      if (res.ok) setStats(await res.json());
    } catch {
      // Keep prior stats if transient error occurs
    }
  };

  useEffect(() => {
    loadStats();
  }, []);

  const handleVerify = async () => {
    setVerifying(true);
    setVerifyOutput(null);
    try {
      const res = await fetch('/api/database/verify', { method: 'POST' });
      const data = await res.json();
      setVerifyOutput(JSON.stringify(data, null, 2));
      loadStats();
    } catch {
      setVerifyOutput('Verification request failed.');
    } finally {
      setVerifying(false);
    }
  };

  const handleRestoreUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setRestoreMsg(null);
    setRestoreIsError(false);
    const form = new FormData();
    form.append('database', file);
    try {
      const res = await fetch('/api/database/restore', { method: 'POST', body: form });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setRestoreIsError(false);
        setRestoreMsg(lang === 'ar' ? 'تمت استعادة قاعدة البيانات بنجاح.' : 'Database restored successfully.');
        loadStats();
      } else {
        setRestoreIsError(true);
        setRestoreMsg(data.error || (lang === 'ar' ? 'فشلت استعادة قاعدة البيانات.' : 'Restore failed'));
      }
    } catch {
      setRestoreIsError(true);
      setRestoreMsg(lang === 'ar' ? 'تعذر الاتصال بالخادم لاستعادة قاعدة البيانات.' : 'Network error restoring database.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Integrity Summary */}
      <div className="bg-[#131A26] border border-white/10 rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-100">{t.nav.database}</h2>
            <p className="text-xs text-slate-400 mt-1">
              {stats?.verified
                ? lang === 'ar'
                  ? 'تم التحقق من اكتمال جميع الأسفار الـ ٦٦ في الترجمتين العربية والإنجليزية.'
                  : 'Verified complete 66-book Protestant canon across SVD & WEB translations.'
                : lang === 'ar'
                ? 'جاري فحص قاعدة البيانات...'
                : 'Inspecting database...'}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleVerify}
              disabled={verifying}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#1A2232] border border-white/10 text-slate-100 rounded-lg hover:bg-slate-700 whitespace-nowrap shrink-0"
            >
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              <span>{verifying ? '...' : t.actions.verifyDb}</span>
            </button>
            <a
              href="/api/database/backup"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#1A2232] border border-white/10 text-slate-100 rounded-lg hover:bg-slate-700 whitespace-nowrap shrink-0"
            >
              <Download className="w-4 h-4" />
              <span>{t.actions.downloadBackup}</span>
            </a>
            <a
              href="/api/database/export-zip"
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#D4A853] text-slate-950 rounded-lg hover:bg-amber-400 whitespace-nowrap shrink-0"
            >
              <Package className="w-4 h-4" />
              <span>{t.actions.downloadZip}</span>
            </a>
          </div>
        </div>

        {stats && (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 pt-2">
            <div className="p-4 bg-[#0B0F17] border border-white/10 rounded-lg">
              <div className="text-xs text-slate-400">{lang === 'ar' ? 'الأسفار الكاملة' : 'Canonical Books'}</div>
              <div className="text-2xl font-bold text-slate-100 font-mono-tabular mt-1">{stats.booksTotal}</div>
              <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                {stats.otBooks} OT · {stats.ntBooks} NT
              </div>
            </div>
            <div className="p-4 bg-[#0B0F17] border border-white/10 rounded-lg">
              <div className="text-xs text-slate-400">{lang === 'ar' ? 'الترانيم' : 'Hymns'}</div>
              <div className="text-2xl font-bold text-slate-100 font-mono-tabular mt-1">{stats.hymnsCount}</div>
              <div className="text-[11px] text-slate-500 mt-0.5">Arabic · Coptic · English</div>
            </div>
            <div className="p-4 bg-[#0B0F17] border border-white/10 rounded-lg">
              <div className="text-xs text-slate-400">{lang === 'ar' ? 'المفضلة' : 'Favorites'}</div>
              <div className="text-2xl font-bold text-slate-100 font-mono-tabular mt-1">{stats.favoritesCount}</div>
              <div className="text-[11px] text-slate-500 mt-0.5">{lang === 'ar' ? 'آيات محفوظة' : 'Saved verses'}</div>
            </div>
            <div className="p-4 bg-[#0B0F17] border border-white/10 rounded-lg">
              <div className="text-xs text-slate-400">{lang === 'ar' ? 'سجل العرض' : 'Presentations'}</div>
              <div className="text-2xl font-bold text-slate-100 font-mono-tabular mt-1">{stats.historyCount}</div>
              <div className="text-[11px] text-slate-500 mt-0.5">{lang === 'ar' ? 'شرائح معروضة' : 'Logged events'}</div>
            </div>
          </div>
        )}

        {stats && (
          <div className="space-y-2 pt-2">
            {stats.translations.map((tr) => (
              <div
                key={tr.code}
                className="p-4 bg-[#0B0F17] border border-white/10 rounded-lg flex flex-wrap items-center justify-between gap-3"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                    <span className="text-sm font-semibold text-slate-100">
                      {tr.code} — {lang === 'ar' ? tr.name_ar : tr.name_en}
                    </span>
                  </div>
                  <div className="text-xs text-slate-400 mt-1">
                    {tr.source_name} · {tr.license} · {tr.attribution}
                  </div>
                </div>
                <div className="font-mono-tabular text-xs text-[#D4A853]">
                  {tr.book_count} books · {tr.chapter_count} chapters · {tr.verse_count.toLocaleString()} verses
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Restore Backup */}
      <div className="bg-[#131A26] border border-white/10 rounded-xl p-6 space-y-3">
        <h3 className="text-sm font-semibold text-slate-100">{t.actions.restoreDb}</h3>
        <p className="text-xs text-slate-400">
          {lang === 'ar'
            ? 'اختر ملف قاعدة بيانات SQLite (.db) لاستعادة الآيات والترانيم والمفضلة والإعدادات.'
            : 'Upload a SQLite (.db) backup file to restore Bibles, hymns, favorites, and settings.'}
        </p>
        <label className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-[#1A2232] border border-white/10 text-slate-200 rounded-lg cursor-pointer hover:bg-slate-700">
          <Upload className="w-4 h-4" />
          <span>{t.actions.restoreDb}</span>
          <input type="file" accept=".db,.sqlite" onChange={handleRestoreUpload} className="hidden" />
        </label>
        {restoreMsg && (
          <p className={`text-xs ${restoreIsError ? 'text-red-400' : 'text-emerald-400'}`}>{restoreMsg}</p>
        )}
      </div>

      {verifyOutput && (
        <pre className="bg-[#0B0F17] border border-white/10 rounded-xl p-4 text-xs font-mono-tabular text-emerald-300 overflow-x-auto">
          {verifyOutput}
        </pre>
      )}
    </div>
  );
};
