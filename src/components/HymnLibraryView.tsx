import React, { useEffect, useState } from 'react';
import {
  Search,
  Plus,
  Upload,
  Download,
  MonitorPlay,
  Edit3,
  Trash2,
  Star,
  X,
  Scissors,
  ArrowUp,
  ArrowDown,
  Merge,
  Save,
  FileCheck2,
  Clock,
  History,
  CopyCheck,
  Volume2,
  Eye,
  ListPlus,
} from 'lucide-react';
import { useT } from '../i18n';
import { decodeAudioFileToFeatures } from '../utils/webAudioCapture';
import type {
  Hymn,
  HymnAudioTrack,
  HymnHistoryItem,
  HymnImportReport,
  HymnSlide,
  PresentationState,
  ServicePlaylistItem,
  UILanguage,
} from '../shared/types';

interface HymnLibraryViewProps {
  lang: UILanguage;
  state: PresentationState;
  onPresentHymn: (hymn: Hymn, slideIndex?: number) => void;
  onPreviewHymn?: (hymn: Hymn, slideIndex?: number) => void;
  onAddPlaylistCue?: (cue: Omit<ServicePlaylistItem, 'id' | 'addedAt'>) => void;
  onRefreshPresentation?: () => void;
}

type LibrarySubTab = 'all' | 'favorites' | 'recent' | 'history' | 'imports';

export const HymnLibraryView: React.FC<HymnLibraryViewProps> = ({
  lang,
  state,
  onPresentHymn,
  onPreviewHymn,
  onAddPlaylistCue,
  onRefreshPresentation,
}) => {
  const t = useT(lang);
  const [subTab, setSubTab] = useState<LibrarySubTab>('all');
  const [hymns, setHymns] = useState<Hymn[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [historyItems, setHistoryItems] = useState<HymnHistoryItem[]>([]);
  const [importLogs, setImportLogs] = useState<Array<HymnImportReport & { id: number; created_at: string }>>([]);
  const [selectedHymn, setSelectedHymn] = useState<Hymn | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [langFilter, setLangFilter] = useState<string>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [variantsOnly, setVariantsOnly] = useState(false);
  const [loading, setLoading] = useState(true);

  // Audio Tracks for Selected Hymn
  const [audioTracks, setAudioTracks] = useState<HymnAudioTrack[]>([]);
  const [uploadingAudio, setUploadingAudio] = useState(false);
  const [audioNotice, setAudioNotice] = useState<string | null>(null);

  // Manual Slide Division Editor
  const [editingSlides, setEditingSlides] = useState(false);
  const [draftSlides, setDraftSlides] = useState<HymnSlide[]>([]);
  const [savingSlides, setSavingSlides] = useState(false);

  // Add / Edit Full Hymn Modal
  const [showEditor, setShowEditor] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [formTitle, setFormTitle] = useState('');
  const [formTitleEn, setFormTitleEn] = useState('');
  const [formTitleCop, setFormTitleCop] = useState('');
  const [formTranslit, setFormTranslit] = useState('');
  const [formLang, setFormLang] = useState<'ar' | 'cop' | 'en' | 'bilingual'>('ar');
  const [formCategory, setFormCategory] = useState('Worship');
  const [formAuthor, setFormAuthor] = useState('');
  const [formSource, setFormSource] = useState('Church Local Archive');
  const [formLicense, setFormLicense] = useState('Church Owned / Licensed');
  const [formKeywords, setFormKeywords] = useState('');
  const [formLyrics, setFormLyrics] = useState('');

  // Import VerseVIEW / Multi-format Modal
  const [showImport, setShowImport] = useState(false);
  const [importMode, setImportMode] = useState<'file' | 'paste'>('file');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [skipExactDuplicates, setSkipExactDuplicates] = useState(true);
  const [importSourceOverride, setImportSourceOverride] = useState('');
  const [importLicenseOverride, setImportLicenseOverride] = useState('');
  const [importFormat, setImportFormat] = useState<'txt' | 'json' | 'csv'>('txt');
  const [importContent, setImportContent] = useState('');
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [importReport, setImportReport] = useState<HymnImportReport | null>(null);
  const [pendingDeleteHymn, setPendingDeleteHymn] = useState<Hymn | null>(null);
  const [deletingHymn, setDeletingHymn] = useState(false);

  const fetchHymns = async () => {
    setLoading(true);
    try {
      if (subTab === 'history') {
        const res = await fetch('/api/hymns/history');
        if (res.ok) setHistoryItems(await res.json());
        return;
      }
      if (subTab === 'imports') {
        const res = await fetch('/api/hymns/import-logs');
        if (res.ok) setImportLogs(await res.json());
        return;
      }

      const params = new URLSearchParams();
      if (searchQuery.trim()) params.set('q', searchQuery.trim());
      if (langFilter !== 'all') params.set('language', langFilter);
      if (categoryFilter !== 'all') params.set('category', categoryFilter);
      if (subTab === 'favorites') params.set('favoriteOnly', 'true');
      if (subTab === 'recent') params.set('recentOnly', 'true');
      if (variantsOnly) params.set('duplicatesOnly', 'true');

      const [hRes, cRes] = await Promise.all([
        fetch(`/api/hymns?${params.toString()}`),
        fetch('/api/hymns/categories'),
      ]);
      const hRaw = hRes.ok ? await hRes.json() : [];
      const cRaw = cRes.ok ? await cRes.json() : [];
      const hData: Hymn[] = Array.isArray(hRaw) ? hRaw : [];
      const cData: string[] = Array.isArray(cRaw) ? cRaw : [];
      setHymns(hData);
      setCategories(cData);

      if (hData.length > 0 && (!selectedHymn || !hData.some((x) => x.id === selectedHymn.id))) {
        setSelectedHymn(hData[0]);
      } else if (selectedHymn) {
        const refreshed = hData.find((x) => x.id === selectedHymn.id);
        if (refreshed) setSelectedHymn(refreshed);
      }
    } catch {
      setHymns([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchHymns();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subTab, langFilter, categoryFilter, variantsOnly]);

  const fetchHymnAudio = async (hymnId: number) => {
    try {
      const res = await fetch(`/api/hymns/${hymnId}/audio`);
      if (res.ok) setAudioTracks(await res.json());
    } catch {
      setAudioTracks([]);
    }
  };

  useEffect(() => {
    if (selectedHymn?.id) {
      fetchHymnAudio(selectedHymn.id);
    } else {
      setAudioTracks([]);
    }
  }, [selectedHymn?.id]);

  const handleUploadHymnAudio = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !selectedHymn) return;
    setUploadingAudio(true);
    setAudioNotice(null);
    try {
      const fd = new FormData();
      fd.append('audio', file);
      try {
        const features = await decodeAudioFileToFeatures(file);
        fd.append('features', JSON.stringify(features));
      } catch {
        // Server will attempt WAV decode if WAV; otherwise stores playable file cleanly
      }
      const res = await fetch(`/api/hymns/${selectedHymn.id}/audio`, {
        method: 'POST',
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) {
        setAudioNotice(data.errorAr || data.error || 'Upload failed');
      } else {
        await fetchHymnAudio(selectedHymn.id);
        setAudioNotice(
          data.indexedForRecognition
            ? lang === 'ar'
              ? 'تم رفع التسجيل الصوتي وفهرسته للتعرف المحلي على اللحن.'
              : 'Audio recording saved & indexed for local melody recognition.'
            : lang === 'ar'
            ? 'تم حفظ التسجيل الصوتي للتشغيل المباشر.'
            : 'Audio recording saved for playback.'
        );
      }
    } finally {
      setUploadingAudio(false);
    }
  };

  const handleDeleteAudioTrack = async (trackId: number) => {
    if (!selectedHymn) return;
    await fetch(`/api/audio/${trackId}`, { method: 'DELETE' });
    await fetchHymnAudio(selectedHymn.id);
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    fetchHymns();
  };

  const selectHymn = (h: Hymn) => {
    setSelectedHymn(h);
    setEditingSlides(false);
    setAudioNotice(null);
  };

  const openNewHymnModal = () => {
    setEditingId(null);
    setFormTitle('');
    setFormTitleEn('');
    setFormTitleCop('');
    setFormTranslit('');
    setFormLang('ar');
    setFormCategory('Worship');
    setFormAuthor('');
    setFormSource('Church Local Archive');
    setFormLicense('Church Owned / Licensed');
    setFormKeywords('');
    setFormLyrics('[العدد ١]\nاكتب كلمات المقطع الأول هنا\n\n[القرار]\nاكتب كلمات القرار هنا');
    setShowEditor(true);
  };

  const openEditModal = (hymn: Hymn) => {
    setEditingId(hymn.id);
    setFormTitle(hymn.title);
    setFormTitleEn(hymn.title_en || '');
    setFormTitleCop(hymn.title_cop || '');
    setFormTranslit(hymn.transliteration || '');
    setFormLang(hymn.language);
    setFormCategory(hymn.category);
    setFormAuthor(hymn.author);
    setFormSource(hymn.source);
    setFormLicense(hymn.license);
    setFormKeywords(hymn.keywords || '');
    setFormLyrics(
      (hymn.slides || [])
        .map((s) => `[${s.label}]\n${s.text_primary}`)
        .join('\n\n')
    );
    setShowEditor(true);
  };

  const handleSaveHymn = async (e: React.FormEvent) => {
    e.preventDefault();
    const blocks = formLyrics
      .replace(/\r\n/g, '\n')
      .split(/\n\s*\n/)
      .filter((b) => b.trim());
    const slides: HymnSlide[] = blocks.map((raw, idx) => {
      const lines = raw.trim().split('\n');
      let label = lang === 'ar' ? `العدد ${idx + 1}` : `Verse ${idx + 1}`;
      let section_type: 'verse' | 'chorus' = 'verse';
      if (/^\[(.+)\]/.test(lines[0])) {
        label = lines[0].replace(/^\[|\]$/g, '').trim();
        if (/chorus|قرار/i.test(label)) section_type = 'chorus';
        lines.shift();
      }
      return {
        slide_order: idx + 1,
        section_type,
        label,
        text_primary: lines.join('\n').trim(),
      };
    });

    const payload = {
      title: formTitle,
      title_ar: /[\u0600-\u06FF]/.test(formTitle) ? formTitle : '',
      title_en: formTitleEn,
      title_cop: formTitleCop,
      transliteration: formTranslit,
      language: formLang,
      category: formCategory,
      keywords: formKeywords,
      author: formAuthor,
      source: formSource,
      license: formLicense,
      slides,
    };

    const res = await fetch(editingId ? `/api/hymns/${editingId}` : '/api/hymns', {
      method: editingId ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (res.ok) {
      const saved = await res.json();
      setShowEditor(false);
      await fetchHymns();
      setSelectedHymn(saved);
      onRefreshPresentation?.();
    }
  };

  const confirmDeleteHymn = async () => {
    if (!pendingDeleteHymn) return;
    setDeletingHymn(true);
    try {
      const res = await fetch(`/api/hymns/${pendingDeleteHymn.id}`, { method: 'DELETE' });
      if (res.ok) {
        if (selectedHymn?.id === pendingDeleteHymn.id) {
          setSelectedHymn(null);
        }
        setPendingDeleteHymn(null);
        await fetchHymns();
      }
    } finally {
      setDeletingHymn(false);
    }
  };

  const handleToggleFavorite = async (id: number) => {
    const res = await fetch(`/api/hymns/${id}/favorite`, { method: 'POST' });
    if (res.ok) {
      await fetchHymns();
    }
  };

  const startSlideDivisionEditor = () => {
    if (!selectedHymn) return;
    setDraftSlides((selectedHymn.slides || []).map((s, idx) => ({ ...s, slide_order: idx + 1 })));
    setEditingSlides(true);
  };

  const handleSplitDraftSlide = (idx: number) => {
    const target = draftSlides[idx];
    if (!target) return;
    const lines = target.text_primary.split('\n');
    if (lines.length < 2) return;
    const mid = Math.ceil(lines.length / 2);
    const firstPart = lines.slice(0, mid).join('\n').trim();
    const secondPart = lines.slice(mid).join('\n').trim();
    if (!firstPart || !secondPart) return;

    const updated = [...draftSlides];
    updated.splice(
      idx,
      1,
      { ...target, text_primary: firstPart },
      {
        slide_order: idx + 2,
        section_type: target.section_type,
        label: `${target.label} (2)`,
        text_primary: secondPart,
      }
    );
    setDraftSlides(updated);
  };

  const handleMergeDraftSlideWithNext = (idx: number) => {
    if (idx >= draftSlides.length - 1) return;
    const curr = draftSlides[idx];
    const next = draftSlides[idx + 1];
    const updated = [...draftSlides];
    updated.splice(idx, 2, {
      ...curr,
      text_primary: `${curr.text_primary}\n${next.text_primary}`.trim(),
    });
    setDraftSlides(updated);
  };

  const handleMoveDraftSlide = (idx: number, delta: -1 | 1) => {
    const targetIdx = idx + delta;
    if (targetIdx < 0 || targetIdx >= draftSlides.length) return;
    const updated = [...draftSlides];
    const [item] = updated.splice(idx, 1);
    updated.splice(targetIdx, 0, item);
    setDraftSlides(updated);
  };

  const handleSaveSlideDivisions = async () => {
    if (!selectedHymn) return;
    setSavingSlides(true);
    try {
      const res = await fetch(`/api/hymns/${selectedHymn.id}/slides`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slides: draftSlides }),
      });
      if (res.ok) {
        const updatedHymn = (await res.json()) as Hymn;
        setEditingSlides(false);
        setSelectedHymn(updatedHymn);
        await fetchHymns();
        onRefreshPresentation?.();
      }
    } finally {
      setSavingSlides(false);
    }
  };

  const handleImportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setImportError(null);
    setImportReport(null);
    setImporting(true);

    try {
      if (importMode === 'file') {
        if (!selectedFile) {
          setImportError(
            lang === 'ar'
              ? 'يرجى اختيار ملف قاعدة بيانات VerseVIEW أو XML / JSON / CSV / TXT / ZIP.'
              : 'Please choose a VerseVIEW .db / .sqlite / .xml / .json / .csv / .txt / .zip file.'
          );
          return;
        }
        const formData = new FormData();
        formData.append('file', selectedFile);
        formData.append('skipExactDuplicates', String(skipExactDuplicates));
        if (importSourceOverride.trim()) formData.append('source', importSourceOverride.trim());
        if (importLicenseOverride.trim()) formData.append('license', importLicenseOverride.trim());

        const res = await fetch('/api/hymns/import-file', {
          method: 'POST',
          body: formData,
        });
        const data = await res.json();
        if (!res.ok) {
          setImportError(data.error || 'Import failed');
          return;
        }
        setImportReport(data as HymnImportReport);
        await fetchHymns();
      } else {
        const res = await fetch('/api/hymns/import', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            format: importFormat,
            content: importContent,
            source: importSourceOverride || 'Manual Paste Import',
            license: importLicenseOverride || 'Church Imported Archive',
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          setImportError(data.error || 'Import failed');
          return;
        }
        setImportReport({
          filename: `pasted.${importFormat}`,
          format: importFormat,
          totalParsed: data.imported || 0,
          importedCount: data.imported || 0,
          variantsPreservedCount: 0,
          duplicateSkippedCount: 0,
          errorCount: 0,
          duplicates: [],
          variants: [],
          errors: [],
          importedHymnIds: (data.hymns || []).map((h: Hymn) => h.id),
          timestamp: new Date().toISOString(),
        });
        setImportContent('');
        await fetchHymns();
      }
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header & Controls */}
      <div className="bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-100">{t.hymns.title}</h2>
          <p className="text-xs text-slate-400 mt-1 tabular-nums">
            {hymns.length}{' '}
            {lang === 'ar'
              ? 'ترنيمة مخزنة محلياً مع دعم قواعد VerseVIEW واكتشاف النسخ المكررة وتقارير الاستيراد'
              : 'hymns stored locally with VerseVIEW import, duplicate/variant tracking, and offline history'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={openNewHymnModal}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#D6B56D] text-slate-950 rounded-lg hover:bg-amber-400 whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>{t.hymns.addHymn}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setImportReport(null);
              setImportError(null);
              setShowImport(true);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#1C2B50] border border-[rgba(214,181,109,0.18)] text-slate-200 hover:text-white rounded-lg whitespace-nowrap shrink-0"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>{t.hymns.importHymns}</span>
          </button>
          <a
            href="/api/hymns/export?format=json"
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#1C2B50] border border-[rgba(214,181,109,0.18)] text-slate-200 hover:text-white rounded-lg whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>JSON</span>
          </a>
          <a
            href="/api/hymns/export?format=csv"
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#1C2B50] border border-[rgba(214,181,109,0.18)] text-slate-200 hover:text-white rounded-lg whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>CSV</span>
          </a>
          <a
            href="/api/database/backup"
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#1C2B50] border border-[rgba(214,181,109,0.18)] text-slate-200 hover:text-white rounded-lg whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>SQLite</span>
          </a>
        </div>
      </div>

      {/* Library Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-[rgba(214,181,109,0.18)] pb-2">
        {(
          [
            { id: 'all', label: t.hymns.tabAll, icon: Search },
            { id: 'favorites', label: t.hymns.tabFavorites, icon: Star },
            { id: 'recent', label: t.hymns.tabRecent, icon: Clock },
            { id: 'history', label: t.hymns.tabHistory, icon: History },
            { id: 'imports', label: t.hymns.tabImports, icon: FileCheck2 },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = subTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setSubTab(item.id)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                active ? 'bg-[#D6B56D] text-slate-950' : 'text-slate-300 hover:bg-[#141F3D] hover:text-white'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {subTab === 'history' ? (
        <section className="bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-xl p-5">
          <h3 className="text-sm font-semibold text-slate-100 mb-3">{t.hymns.tabHistory}</h3>
          {historyItems.length === 0 ? (
            <p className="text-xs text-slate-400 py-6 text-center">
              {lang === 'ar' ? 'لم يتم عرض ترانيم بعد.' : 'No hymns have been presented yet.'}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-start border-collapse">
                <thead>
                  <tr className="border-b border-[rgba(214,181,109,0.18)] text-slate-400">
                    <th className="py-2 px-3 text-start font-medium">{lang === 'ar' ? 'الترنيمة' : 'Hymn'}</th>
                    <th className="py-2 px-3 text-start font-medium">{lang === 'ar' ? 'الشريحة' : 'Slide'}</th>
                    <th className="py-2 px-3 text-start font-medium">{lang === 'ar' ? 'المصدر' : 'Trigger'}</th>
                    <th className="py-2 px-3 text-start font-medium">{lang === 'ar' ? 'التوقيت' : 'Time'}</th>
                  </tr>
                </thead>
                <tbody>
                  {historyItems.map((item) => (
                    <tr key={item.id} className="border-b border-white/5 text-slate-300">
                      <td className="py-2.5 px-3 font-medium text-slate-100">{item.title}</td>
                      <td className="py-2.5 px-3 font-mono-tabular">#{item.slide_index + 1}</td>
                      <td className="py-2.5 px-3 text-slate-400">{item.source_trigger}</td>
                      <td className="py-2.5 px-3 font-mono-tabular text-slate-400">{item.presented_at}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : subTab === 'imports' ? (
        <section className="bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-sm font-semibold text-slate-100">{t.hymns.tabImports}</h3>
            <button
              type="button"
              onClick={() => setShowImport(true)}
              className="px-3 py-1.5 text-xs font-medium bg-[#D6B56D] text-slate-950 rounded-lg whitespace-nowrap shrink-0"
            >
              {t.hymns.importHymns}
            </button>
          </div>
          {importLogs.length === 0 ? (
            <p className="text-xs text-slate-400 py-6 text-center">
              {lang === 'ar'
                ? 'لا توجد عمليات استيراد مسجلة حتى الآن. استخدم زر الاستيراد لإضافة قاعدة بيانات VerseVIEW أو ملفات الترانيم.'
                : 'No import batches recorded yet. Use Import to upload a VerseVIEW database or hymn file.'}
            </p>
          ) : (
            <div className="space-y-3">
              {importLogs.map((log) => (
                <div key={log.id} className="p-4 rounded-lg bg-[#101A38] border border-[rgba(214,181,109,0.18)] space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-slate-100">
                      {log.filename} · {log.format.toUpperCase()}
                    </span>
                    <span className="font-mono-tabular text-slate-400">{log.created_at}</span>
                  </div>
                  <div className="text-xs text-slate-300 tabular-nums">
                    {lang === 'ar' ? 'الإجمالي المقروء' : 'Parsed'}: {log.totalParsed} ·{' '}
                    {lang === 'ar' ? 'تم الاستيراد' : 'Imported'}: {log.importedCount} ·{' '}
                    {lang === 'ar' ? 'نسخ بديلة محفوظة' : 'Variants Kept'}: {log.variantsPreservedCount} ·{' '}
                    {lang === 'ar' ? 'مكرر متخطى' : 'Duplicates Skipped'}: {log.duplicateSkippedCount} ·{' '}
                    {lang === 'ar' ? 'أخطاء/ناقصة' : 'Errors'}: {log.errorCount}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      ) : (
        <>
          {/* Filters & Search */}
          <div className="flex flex-wrap items-center gap-3">
            <form onSubmit={handleSearchSubmit} className="flex-1 min-w-[240px] flex gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t.hymns.searchPlaceholder}
                  aria-label={t.hymns.searchPlaceholder}
                  className="w-full bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-lg ps-9 pe-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#D6B56D]"
                />
              </div>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-medium bg-[#1C2B50] border border-[rgba(214,181,109,0.18)] text-slate-200 rounded-lg whitespace-nowrap shrink-0"
              >
                {t.actions.search}
              </button>
            </form>

            <div className="flex items-center gap-1 p-1 bg-[#141F3D] rounded-lg border border-[rgba(214,181,109,0.18)]">
              {[
                { id: 'all', label: t.hymns.allLanguages },
                { id: 'ar', label: t.hymns.arabic },
                { id: 'cop', label: t.hymns.coptic },
                { id: 'en', label: t.hymns.english },
              ].map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setLangFilter(item.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    langFilter === item.id ? 'bg-[#D6B56D] text-slate-950' : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              aria-label="Filter by category"
              className="bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-lg px-3 py-2 text-xs text-slate-200"
            >
              <option value="all">{lang === 'ar' ? 'كل التصنيفات' : 'All Categories'}</option>
              {categories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>

            <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer px-2">
              <input
                type="checkbox"
                checked={variantsOnly}
                onChange={(e) => setVariantsOnly(e.target.checked)}
                className="w-3.5 h-3.5 accent-[#D6B56D]"
              />
              <span className="whitespace-nowrap">{lang === 'ar' ? 'النسخ المتعددة فقط' : 'Variants Only'}</span>
            </label>
          </div>

          {/* Main Split: Hymn List | Selected Hymn Stanzas */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            <aside className="lg:col-span-5 bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-xl p-4 space-y-2 max-h-[600px] overflow-y-auto">
              {loading ? (
                <div className="text-sm text-slate-400 py-8 text-center">
                  {lang === 'ar' ? 'جاري تحميل الترانيم...' : 'Loading hymns...'}
                </div>
              ) : hymns.length === 0 ? (
                <div className="text-sm text-slate-400 py-8 text-center">
                  {lang === 'ar' ? 'لا توجد ترانيم مطابقة للبحث.' : 'No matching hymns found.'}
                </div>
              ) : (
                hymns.map((h) => {
                  const isSelected = selectedHymn?.id === h.id;
                  return (
                    <div
                      key={h.id}
                      className={`p-3 rounded-lg border transition-colors flex items-center justify-between gap-2 ${
                        isSelected
                          ? 'bg-[#D6B56D]/12 border-[#D6B56D]/50'
                          : 'bg-[#101A38]/70 border-white/5 hover:border-white/15'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => selectHymn(h)}
                        className="flex-1 text-start min-w-0"
                      >
                        <div className="text-sm font-medium text-slate-100 truncate">
                          {h.title}
                        </div>
                        {h.title_en && h.title_en !== h.title && (
                          <div className="text-xs text-slate-400 truncate">{h.title_en}</div>
                        )}
                        <div className="text-xs text-slate-500 mt-0.5 truncate tabular-nums">
                          {h.language.toUpperCase()} · {h.category} · {h.slides?.length || 0}{' '}
                          {lang === 'ar' ? 'مقاطع' : 'slides'}
                          {h.duplicate_of_id ? ` · ${lang === 'ar' ? 'نسخة مرتبطة' : 'Variant'}` : ''}
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleFavorite(h.id)}
                        aria-label={`Favorite ${h.title}`}
                        className={`p-1.5 rounded ${h.is_favorite ? 'text-[#D6B56D]' : 'text-slate-500 hover:text-slate-300'}`}
                      >
                        <Star className="w-3.5 h-3.5" fill={h.is_favorite ? 'currentColor' : 'none'} />
                      </button>
                      <button
                        type="button"
                        onClick={() => onPresentHymn(h, 0)}
                        className="px-2.5 py-1.5 text-xs font-medium bg-[#1C2B50] hover:bg-[#D6B56D] hover:text-slate-950 text-slate-100 rounded-md transition-colors whitespace-nowrap shrink-0"
                      >
                        {t.actions.present}
                      </button>
                    </div>
                  );
                })
              )}
            </aside>

            <section className="lg:col-span-7 bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-xl p-5 flex flex-col">
              {!selectedHymn ? (
                <div className="flex-1 flex items-center justify-center text-sm text-slate-400">
                  {lang === 'ar' ? 'اختر ترنيمة لعرض كلماتها ومقاطعها.' : 'Select a hymn to view its slides.'}
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap items-start justify-between gap-3 pb-4 mb-4 border-b border-[rgba(214,181,109,0.18)]">
                    <div className="min-w-0">
                      <h3 className="text-lg font-semibold text-slate-100">{selectedHymn.title}</h3>
                      {selectedHymn.title_en && selectedHymn.title_en !== selectedHymn.title && (
                        <div className="text-xs text-slate-300 mt-0.5">{selectedHymn.title_en}</div>
                      )}
                      {selectedHymn.title_cop && selectedHymn.title_cop !== selectedHymn.title && (
                        <div className="text-xs text-slate-300 mt-0.5">{selectedHymn.title_cop}</div>
                      )}
                      <p className="text-xs text-slate-400 mt-1 tabular-nums">
                        {selectedHymn.category} · {selectedHymn.author} · {selectedHymn.license}
                        {typeof selectedHymn.use_count === 'number' && selectedHymn.use_count > 0
                          ? ` · ${lang === 'ar' ? 'عُرضت' : 'Used'} ${selectedHymn.use_count}×`
                          : ''}
                        {selectedHymn.duplicate_of_id
                          ? ` · ${lang === 'ar' ? `نسخة مرتبطة بـ #${selectedHymn.duplicate_of_id}` : `Variant of #${selectedHymn.duplicate_of_id}`}`
                          : ''}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => onPresentHymn(selectedHymn, 0)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#D6B56D] text-slate-950 rounded-lg hover:bg-amber-400 whitespace-nowrap shrink-0"
                      >
                        <MonitorPlay className="w-3.5 h-3.5" />
                        <span>{t.actions.present}</span>
                      </button>
                      {onPreviewHymn && (
                        <button
                          type="button"
                          onClick={() => onPreviewHymn(selectedHymn, 0)}
                          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#1C2B50] border border-[rgba(214,181,109,0.18)] text-slate-200 hover:border-emerald-400 rounded-lg whitespace-nowrap shrink-0"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>{lang === 'ar' ? 'معاينة' : 'Preview'}</span>
                        </button>
                      )}
                      {onAddPlaylistCue && (
                        <button
                          type="button"
                          onClick={() =>
                            onAddPlaylistCue({
                              itemType: 'hymn',
                              title: selectedHymn.title,
                              subtitle: `${selectedHymn.category} · ${selectedHymn.slides?.length || 0} slides`,
                              hymnId: selectedHymn.id,
                            })
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#1C2B50] border border-[rgba(214,181,109,0.18)] text-slate-200 hover:border-[#D6B56D] rounded-lg whitespace-nowrap shrink-0"
                        >
                          <ListPlus className="w-3.5 h-3.5" />
                          <span>{lang === 'ar' ? 'للقائمة' : 'Playlist'}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => (editingSlides ? setEditingSlides(false) : startSlideDivisionEditor())}
                        className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border rounded-lg whitespace-nowrap shrink-0 ${
                          editingSlides
                            ? 'bg-amber-500/15 border-[#D6B56D]/50 text-[#D6B56D]'
                            : 'bg-[#1C2B50] border-[rgba(214,181,109,0.18)] text-slate-300 hover:text-white'
                        }`}
                      >
                        <Scissors className="w-3.5 h-3.5" />
                        <span>{editingSlides ? t.actions.cancel : t.hymns.editSlides}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditModal(selectedHymn)}
                        aria-label={t.actions.edit}
                        className="p-2 bg-[#1C2B50] border border-[rgba(214,181,109,0.18)] text-slate-300 hover:text-white rounded-lg"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setPendingDeleteHymn(selectedHymn)}
                        aria-label={t.actions.delete}
                        className="p-2 bg-[#1C2B50] border border-[rgba(214,181,109,0.18)] text-slate-300 hover:text-red-400 rounded-lg"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Audio Playback & Custom Recording Indexer */}
                  <div className="mb-4 p-3 bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#D6B56D]">
                        <Volume2 className="w-3.5 h-3.5" />
                        <span>
                          {lang === 'ar' ? 'الصوت والبصمة اللحنية' : 'Hymn Audio & Melody Profile'} (
                          {audioTracks.length})
                        </span>
                      </span>
                      <label className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium bg-[#141F3D] hover:bg-[#1C2B50] border border-[rgba(214,181,109,0.18)] text-slate-200 rounded-md cursor-pointer whitespace-nowrap">
                        <Upload className="w-3 h-3" />
                        <span>
                          {uploadingAudio
                            ? '...'
                            : lang === 'ar'
                            ? 'إرفاق تسجيل صوتي'
                            : 'Attach Audio'}
                        </span>
                        <input
                          type="file"
                          accept="audio/*,.wav,.mp3,.ogg,.webm,.m4a"
                          onChange={handleUploadHymnAudio}
                          className="hidden"
                        />
                      </label>
                    </div>
                    {audioNotice && <div className="text-[11px] text-emerald-300">{audioNotice}</div>}
                    {audioTracks.length > 0 && (
                      <div className="space-y-2">
                        {audioTracks.map((tr) => (
                          <div key={tr.id} className="flex items-center gap-2">
                            <audio controls preload="metadata" src={tr.stream_url} className="flex-1 h-8" />
                            <span className="text-[11px] text-slate-400 truncate max-w-[140px]">
                              {tr.title}
                            </span>
                            {tr.source_type !== 'seeded_melody' && (
                              <button
                                type="button"
                                onClick={() => handleDeleteAudioTrack(tr.id)}
                                aria-label="Delete audio track"
                                className="p-1 text-slate-500 hover:text-red-400"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {editingSlides ? (
                    <div className="flex-1 space-y-3 overflow-y-auto max-h-[440px]">
                      <div className="flex items-center justify-between gap-2 pb-2">
                        <span className="text-xs text-slate-400">
                          {lang === 'ar'
                            ? 'قسم أو ادمج أو رتب شرائح العرض يدوياً ثم اضغط حفظ.'
                            : 'Split, merge, reorder, or edit slide breaks manually, then save.'}
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              setDraftSlides([
                                ...draftSlides,
                                {
                                  slide_order: draftSlides.length + 1,
                                  section_type: 'verse',
                                  label: lang === 'ar' ? `العدد ${draftSlides.length + 1}` : `Verse ${draftSlides.length + 1}`,
                                  text_primary: '',
                                },
                              ])
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs bg-[#1C2B50] text-slate-200 rounded-md whitespace-nowrap"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>{lang === 'ar' ? 'إضافة شريحة' : 'Add Slide'}</span>
                          </button>
                          <button
                            type="button"
                            disabled={savingSlides}
                            onClick={handleSaveSlideDivisions}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#D6B56D] text-slate-950 rounded-md whitespace-nowrap"
                          >
                            <Save className="w-3.5 h-3.5" />
                            <span>{savingSlides ? '...' : t.hymns.saveSlides}</span>
                          </button>
                        </div>
                      </div>
                      {draftSlides.map((slide, idx) => (
                        <div key={idx} className="p-3 bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <input
                                type="text"
                                value={slide.label}
                                onChange={(e) => {
                                  const next = [...draftSlides];
                                  next[idx] = { ...slide, label: e.target.value };
                                  setDraftSlides(next);
                                }}
                                className="bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded px-2.5 py-1 text-xs text-slate-100 w-36"
                              />
                              <select
                                value={slide.section_type}
                                onChange={(e) => {
                                  const next = [...draftSlides];
                                  next[idx] = {
                                    ...slide,
                                    section_type: e.target.value as 'verse' | 'chorus' | 'bridge' | 'intro',
                                  };
                                  setDraftSlides(next);
                                }}
                                className="bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded px-2 py-1 text-xs text-slate-200"
                              >
                                <option value="verse">{lang === 'ar' ? 'عدد' : 'Verse'}</option>
                                <option value="chorus">{lang === 'ar' ? 'قرار' : 'Chorus'}</option>
                                <option value="bridge">{lang === 'ar' ? 'جسر' : 'Bridge'}</option>
                                <option value="intro">{lang === 'ar' ? 'مقدمة' : 'Intro'}</option>
                              </select>
                            </div>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                title={lang === 'ar' ? 'تقسيم لنصفين' : 'Split Slide'}
                                onClick={() => handleSplitDraftSlide(idx)}
                                className="inline-flex items-center gap-1 px-2 py-1 text-xs bg-[#141F3D] hover:bg-[#1C2B50] text-slate-300 rounded"
                              >
                                <Scissors className="w-3 h-3" />
                                <span>{lang === 'ar' ? 'قسم' : 'Split'}</span>
                              </button>
                              {idx < draftSlides.length - 1 && (
                                <button
                                  type="button"
                                  title={lang === 'ar' ? 'دمج مع التالية' : 'Merge Next'}
                                  onClick={() => handleMergeDraftSlideWithNext(idx)}
                                  className="inline-flex items-center gap-1 px-2 py-1 text-xs bg-[#141F3D] hover:bg-[#1C2B50] text-slate-300 rounded"
                                >
                                  <Merge className="w-3 h-3" />
                                  <span>{lang === 'ar' ? 'دمج' : 'Merge'}</span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => handleMoveDraftSlide(idx, -1)}
                                className="p-1 bg-[#141F3D] text-slate-400 hover:text-white rounded"
                              >
                                <ArrowUp className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleMoveDraftSlide(idx, 1)}
                                className="p-1 bg-[#141F3D] text-slate-400 hover:text-white rounded"
                              >
                                <ArrowDown className="w-3 h-3" />
                              </button>
                              {draftSlides.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => setDraftSlides(draftSlides.filter((_, i) => i !== idx))}
                                  className="p-1 bg-[#141F3D] text-slate-400 hover:text-red-400 rounded"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                          </div>
                          <textarea
                            rows={3}
                            dir="auto"
                            value={slide.text_primary}
                            onChange={(e) => {
                              const next = [...draftSlides];
                              next[idx] = { ...slide, text_primary: e.target.value };
                              setDraftSlides(next);
                            }}
                            className="w-full bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded px-3 py-2 text-sm text-slate-100"
                          />
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="flex-1 space-y-3 overflow-y-auto max-h-[430px]">
                      {(selectedHymn.slides || []).map((slide, idx) => {
                        const isLiveStanza =
                          state.activeItemType === 'hymn' &&
                          state.activeTitle === selectedHymn.title &&
                          state.currentSlideIndex === idx;
                        const slideIsArabic = /[\u0600-\u06FF]/.test(slide.text_primary);
                        return (
                          <button
                            key={slide.id || idx}
                            type="button"
                            onClick={() => onPresentHymn(selectedHymn, idx)}
                            className={`w-full block text-start p-4 rounded-lg border transition-colors ${
                              isLiveStanza
                                ? 'bg-[#D6B56D]/15 border-[#D6B56D] text-amber-50'
                                : 'bg-[#101A38] border-[rgba(214,181,109,0.18)] hover:border-white/25 text-slate-200'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2 text-xs mb-2">
                              <span className="font-semibold text-[#D6B56D]">
                                {slide.label} ({slide.section_type})
                              </span>
                              <span className="font-mono-tabular text-slate-500">
                                {isLiveStanza ? (lang === 'ar' ? 'معروض الآن' : 'LIVE') : `#${idx + 1}`}
                              </span>
                            </div>
                            <p
                              dir={slideIsArabic ? 'rtl' : 'ltr'}
                              className={`text-start whitespace-pre-line leading-relaxed ${
                                slideIsArabic ? 'font-scripture-ar text-lg' : 'text-sm'
                              }`}
                            >
                              {slide.text_primary}
                            </p>
                            {slide.text_secondary && (
                              <p dir="auto" className="text-start text-xs text-slate-400 mt-2 whitespace-pre-line">
                                {slide.text_secondary}
                              </p>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {selectedHymn.transliteration && (
                    <div className="mt-3 p-3 rounded-lg bg-[#101A38] border border-white/5 text-xs text-slate-400">
                      <span className="text-slate-300 font-medium">
                        {lang === 'ar' ? 'النطق الصوتي (Transliteration): ' : 'Transliteration: '}
                      </span>
                      <span dir="ltr">{selectedHymn.transliteration}</span>
                    </div>
                  )}

                  <div className="mt-4 pt-3 border-t border-[rgba(214,181,109,0.18)] text-xs text-slate-400">
                    {t.hymns.attribution}:{' '}
                    {selectedHymn.copyright_info ||
                      selectedHymn.attribution ||
                      `${selectedHymn.author} — ${selectedHymn.source} (${selectedHymn.license})`}
                  </div>
                </>
              )}
            </section>
          </div>
        </>
      )}

      {/* Add / Edit Hymn Modal */}
      {showEditor && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="bg-[#141F3D] border border-white/15 rounded-xl max-w-2xl w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-100">
                {editingId ? t.actions.edit : t.hymns.addHymn}
              </h3>
              <button type="button" onClick={() => setShowEditor(false)} className="text-slate-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveHymn} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-400 mb-1">
                    {lang === 'ar' ? 'عنوان الترنيمة الأساسي' : 'Primary Title'}
                  </label>
                  <input
                    required
                    value={formTitle}
                    onChange={(e) => setFormTitle(e.target.value)}
                    className="w-full bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg px-3 py-2 text-sm text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">
                    {lang === 'ar' ? 'العنوان الإنجليزي (اختياري)' : 'English Title (Optional)'}
                  </label>
                  <input
                    value={formTitleEn}
                    onChange={(e) => setFormTitleEn(e.target.value)}
                    className="w-full bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg px-3 py-2 text-sm text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">{lang === 'ar' ? 'اللغة' : 'Language'}</label>
                  <select
                    value={formLang}
                    onChange={(e) => setFormLang(e.target.value as 'ar' | 'cop' | 'en' | 'bilingual')}
                    className="w-full bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg px-3 py-2 text-sm text-slate-100"
                  >
                    <option value="ar">Arabic</option>
                    <option value="cop">Coptic</option>
                    <option value="en">English</option>
                    <option value="bilingual">Bilingual</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">{lang === 'ar' ? 'التصنيف' : 'Category'}</label>
                  <input
                    value={formCategory}
                    onChange={(e) => setFormCategory(e.target.value)}
                    className="w-full bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg px-3 py-2 text-sm text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">{lang === 'ar' ? 'المؤلف' : 'Author'}</label>
                  <input
                    value={formAuthor}
                    onChange={(e) => setFormAuthor(e.target.value)}
                    className="w-full bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg px-3 py-2 text-sm text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">{lang === 'ar' ? 'المصدر والترخيص' : 'Source & License'}</label>
                  <input
                    value={formLicense}
                    onChange={(e) => setFormLicense(e.target.value)}
                    className="w-full bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg px-3 py-2 text-sm text-slate-100"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">
                  {lang === 'ar' ? 'كلمات مفتاحية / نطق صوتي (اختياري)' : 'Search Keywords / Transliteration (Optional)'}
                </label>
                <input
                  value={formTranslit || formKeywords}
                  onChange={(e) => {
                    setFormKeywords(e.target.value);
                    setFormTranslit(e.target.value);
                  }}
                  className="w-full bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg px-3 py-2 text-sm text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">
                  {lang === 'ar'
                    ? 'كلمات الترنيمة (افصل بين كل شريحة بسطر فارغ، واستخدم [القرار] للقرار)'
                    : 'Slides (separate slides by blank line; prefix with [Chorus] or [Verse 1])'}
                </label>
                <textarea
                  required
                  rows={8}
                  value={formLyrics}
                  onChange={(e) => setFormLyrics(e.target.value)}
                  className="w-full bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg px-3 py-2 text-sm text-slate-100"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowEditor(false)}
                  className="px-4 py-2 text-xs font-medium bg-[#1C2B50] text-slate-300 rounded-lg"
                >
                  {t.actions.cancel}
                </button>
                <button type="submit" className="px-4 py-2 text-xs font-medium bg-[#D6B56D] text-slate-950 rounded-lg">
                  {t.actions.save}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* VerseVIEW / Multi-Format Import Modal */}
      {showImport && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="bg-[#141F3D] border border-white/15 rounded-xl max-w-2xl w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-100">{t.hymns.importHymns}</h3>
              <button type="button" onClick={() => setShowImport(false)} className="text-slate-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex items-center gap-2 border-b border-[rgba(214,181,109,0.18)] pb-2">
              <button
                type="button"
                onClick={() => setImportMode('file')}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg ${
                  importMode === 'file' ? 'bg-[#D6B56D] text-slate-950' : 'bg-[#101A38] text-slate-300'
                }`}
              >
                {lang === 'ar' ? 'رفع ملف (.db / .sqlite / .xml / .zip / .json / .csv)' : 'Upload Database / File'}
              </button>
              <button
                type="button"
                onClick={() => setImportMode('paste')}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg ${
                  importMode === 'paste' ? 'bg-[#D6B56D] text-slate-950' : 'bg-[#101A38] text-slate-300'
                }`}
              >
                {lang === 'ar' ? 'لصق نص مباشر' : 'Paste Text'}
              </button>
            </div>

            <form onSubmit={handleImportSubmit} className="space-y-3">
              {importMode === 'file' ? (
                <>
                  <div className="p-4 bg-[#101A38] border border-dashed border-white/20 rounded-xl space-y-2">
                    <div className="text-xs text-slate-300">
                      {lang === 'ar'
                        ? 'اختر ملف قاعدة بيانات VerseVIEW أو تسبيحنا الأصلي (.db, .sqlite, .vvsong, .xml, .json, .csv, .txt, .zip)'
                        : 'Select your VerseVIEW / Tasbeehna database or song export (.db, .sqlite, .vvsong, .xml, .json, .csv, .txt, .zip)'}
                    </div>
                    <input
                      type="file"
                      accept=".db,.sqlite,.sqlite3,.vvsong,.xml,.vvxml,.json,.csv,.tsv,.txt,.zip"
                      onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                      className="block w-full text-xs text-slate-300 file:me-3 file:py-1.5 file:px-3 file:rounded-md file:border-0 file:bg-[#1C2B50] file:text-slate-100"
                    />
                    {selectedFile && (
                      <div className="text-xs text-[#D6B56D] font-mono-tabular">
                        {selectedFile.name} ({Math.round(selectedFile.size / 1024)} KB)
                      </div>
                    )}
                  </div>
                  <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={skipExactDuplicates}
                      onChange={(e) => setSkipExactDuplicates(e.target.checked)}
                      className="w-4 h-4 accent-[#D6B56D]"
                    />
                    <span>
                      {lang === 'ar'
                        ? 'تخطي التطابق التام مع الحفاظ على النسخ المختلفة لنفس الترنيمة'
                        : 'Skip exact lyric duplicates while preserving different versions/variants'}
                    </span>
                  </label>
                </>
              ) : (
                <>
                  <div className="flex items-center justify-between gap-3">
                    <select
                      value={importFormat}
                      onChange={(e) => setImportFormat(e.target.value as 'txt' | 'json' | 'csv')}
                      className="bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg px-3 py-2 text-xs text-slate-100"
                    >
                      <option value="txt">TXT</option>
                      <option value="json">JSON</option>
                      <option value="csv">CSV</option>
                    </select>
                  </div>
                  <textarea
                    required
                    rows={7}
                    value={importContent}
                    onChange={(e) => setImportContent(e.target.value)}
                    placeholder={'# اسم الترنيمة\n\n[العدد ١]\nكلمات العدد الأول\n\n[القرار]\nكلمات القرار'}
                    className="w-full bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg px-3 py-2 text-xs text-slate-100 font-mono-tabular"
                  />
                </>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  value={importSourceOverride}
                  onChange={(e) => setImportSourceOverride(e.target.value)}
                  placeholder={lang === 'ar' ? 'المصدر (اختياري، مثل VerseVIEW)' : 'Source attribution (optional)'}
                  className="bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg px-3 py-2 text-xs text-slate-100"
                />
                <input
                  type="text"
                  value={importLicenseOverride}
                  onChange={(e) => setImportLicenseOverride(e.target.value)}
                  placeholder={lang === 'ar' ? 'حقوق النشر / الترخيص (اختياري)' : 'Copyright / License info (optional)'}
                  className="bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg px-3 py-2 text-xs text-slate-100"
                />
              </div>

              {importError && <p className="text-xs text-red-400">{importError}</p>}

              {importReport && (
                <div className="p-4 rounded-xl bg-[#101A38] border border-[#D6B56D]/40 space-y-2 text-xs">
                  <div className="flex items-center justify-between font-semibold text-[#D6B56D]">
                    <span className="inline-flex items-center gap-1.5">
                      <CopyCheck className="w-4 h-4" />
                      {lang === 'ar' ? 'تقرير الاستيراد المفصل' : 'Detailed Import Report'}
                    </span>
                    <span className="font-mono-tabular text-slate-400">{importReport.format.toUpperCase()}</span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 tabular-nums">
                    <div className="p-2 rounded bg-[#141F3D]">
                      <div className="text-slate-400">{lang === 'ar' ? 'تم فحصه' : 'Parsed'}</div>
                      <div className="text-base font-bold text-slate-100">{importReport.totalParsed}</div>
                    </div>
                    <div className="p-2 rounded bg-[#141F3D]">
                      <div className="text-slate-400">{lang === 'ar' ? 'تم استيراده' : 'Imported'}</div>
                      <div className="text-base font-bold text-emerald-400">{importReport.importedCount}</div>
                    </div>
                    <div className="p-2 rounded bg-[#141F3D]">
                      <div className="text-slate-400">{lang === 'ar' ? 'نسخ بديلة' : 'Variants Kept'}</div>
                      <div className="text-base font-bold text-amber-300">{importReport.variantsPreservedCount}</div>
                    </div>
                    <div className="p-2 rounded bg-[#141F3D]">
                      <div className="text-slate-400">{lang === 'ar' ? 'مكرر / أخطاء' : 'Skipped / Err'}</div>
                      <div className="text-base font-bold text-slate-200">
                        {importReport.duplicateSkippedCount} / {importReport.errorCount}
                      </div>
                    </div>
                  </div>
                  {importReport.variants.length > 0 && (
                    <div className="text-amber-200/90 max-h-24 overflow-y-auto pt-1">
                      {lang === 'ar' ? 'النسخ المختلفة المحفوظة:' : 'Preserved Variants:'}{' '}
                      {importReport.variants.map((v) => v.title).join(' · ')}
                    </div>
                  )}
                  {importReport.errors.length > 0 && (
                    <div className="text-red-300 max-h-24 overflow-y-auto pt-1">
                      {importReport.errors.map((err, i) => (
                        <div key={i}>
                          #{err.recordIndex} {err.title}: {err.reason}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowImport(false)}
                  className="px-4 py-2 text-xs font-medium bg-[#1C2B50] text-slate-300 rounded-lg"
                >
                  {importReport ? t.actions.close : t.actions.cancel}
                </button>
                <button
                  type="submit"
                  disabled={importing}
                  className="px-4 py-2 text-xs font-medium bg-[#D6B56D] text-slate-950 rounded-lg"
                >
                  {importing ? '...' : t.actions.import}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal (prevents accidental hymn deletion) */}
      {pendingDeleteHymn && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
        >
          <div className="bg-[#141F3D] border border-white/15 rounded-xl max-w-md w-full p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <h3 className="text-base font-semibold text-slate-100">
                  {lang === 'ar' ? 'تأكيد حذف الترنيمة' : 'Confirm Hymn Deletion'}
                </h3>
                <p className="text-xs text-slate-300 leading-relaxed">
                  {lang === 'ar'
                    ? `هل أنت متأكد من حذف الترنيمة "${pendingDeleteHymn.title}" وجميع شرائحها؟ لا يمكن التراجع عن هذا الإجراء.`
                    : `Are you sure you want to delete "${pendingDeleteHymn.title}" and all its slides? This cannot be undone.`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPendingDeleteHymn(null)}
                className="text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={deletingHymn}
                onClick={() => setPendingDeleteHymn(null)}
                className="px-4 py-2 text-xs font-medium bg-[#1C2B50] text-slate-200 rounded-lg hover:bg-slate-700"
              >
                {t.actions.cancel}
              </button>
              <button
                type="button"
                disabled={deletingHymn}
                onClick={confirmDeleteHymn}
                data-testid="confirm-delete-hymn-btn"
                className="px-4 py-2 text-xs font-semibold bg-red-600 hover:bg-red-500 text-white rounded-lg"
              >
                {deletingHymn ? '...' : t.actions.delete}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
