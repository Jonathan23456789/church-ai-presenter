import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Search,
  Globe,
  WifiOff,
  ExternalLink,
  Download,
  Play,
  Link2,
  FilePlus2,
  Send,
  FolderOpen,
  CheckCircle2,
  AlertCircle,
  Mic,
  Square,
  Upload,
  Volume2,
  Star,
  Clock,
  Sparkles,
  X,
} from 'lucide-react';
import { useT } from '../i18n';
import { EDITORIAL_EASE, LiveBeacon } from './ui/MotionPrimitives';
import {
  decodeAudioFileToFeatures,
  MicrophoneMelodyCapture,
} from '../utils/webAudioCapture';
import type {
  AudioRecognitionMatch,
  AudioRecognitionResponse,
  HymnAudioTrack,
  MissingHymnRequest,
  ProviderStatusInfo,
  SearchSuggestionItem,
  UILanguage,
  UniversalHymnResult,
  UniversalSearchResponse,
} from '../shared/types';

interface UniversalHymnFinderViewProps {
  lang: UILanguage;
  providerStatuses: Record<string, ProviderStatusInfo>;
  liveUniversalSearch: UniversalSearchResponse | null;
  onRefreshState: () => void;
  onOpenHymnLibrary: () => void;
}

const SAMPLE_QUERIES = [
  { label: 'عجيبة نعمة ربي', query: 'عجيبة نعمة ربي' },
  { label: 'كنت أعمى وأبصرت', query: 'كنت أعمى وأبصرت' },
  { label: 'amzing grce (خطأ إملائي)', query: 'amzing grce' },
  { label: 'eporo / إبؤرو', query: 'eporo' },
  { label: 'forgiveness', query: 'forgiveness' },
];

export const UniversalHymnFinderView: React.FC<UniversalHymnFinderViewProps> = ({
  lang,
  providerStatuses,
  liveUniversalSearch,
  onRefreshState,
  onOpenHymnLibrary,
}) => {
  const t = useT(lang);
  const [query, setQuery] = useState('');
  const [languageFilter, setLanguageFilter] = useState<'all' | 'ar' | 'en' | 'cop'>('all');
  const [browserOnline, setBrowserOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [allowOnline, setAllowOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [searching, setSearching] = useState(false);
  const [searchResp, setSearchResp] = useState<UniversalSearchResponse | null>(null);
  const [selectedItem, setSelectedItem] = useState<UniversalHymnResult | null>(null);
  const [retrievingId, setRetrievingId] = useState<string | null>(null);
  const [extractUrl, setExtractUrl] = useState('');
  const [extracting, setExtracting] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  // Suggestions & Recent Searches
  const [suggestions, setSuggestions] = useState<SearchSuggestionItem[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [recentSearches, setRecentSearches] = useState<
    Array<{ id: number; query: string; search_type: string; top_title: string }>
  >([]);

  // Local Audio Recognition (Mic + Upload)
  const [isRecordingAudio, setIsRecordingAudio] = useState(false);
  const [audioProgress, setAudioProgress] = useState<string | null>(null);
  const [micTelemetry, setMicTelemetry] = useState<{ rms: number; pitchHz: number | null; elapsedMs: number }>({
    rms: 0,
    pitchHz: null,
    elapsedMs: 0,
  });
  const [audioResult, setAudioResult] = useState<AudioRecognitionResponse | null>(null);
  const [activeAudioTrackUrl, setActiveAudioTrackUrl] = useState<string | null>(null);
  const [favoriteIds, setFavoriteIds] = useState<Record<number, boolean>>({});
  const micCaptureRef = useRef<MicrophoneMelodyCapture | null>(null);
  const audioFileInputRef = useRef<HTMLInputElement | null>(null);

  // Manual Paste & Missing Hymn Request
  const [showManualModal, setShowManualModal] = useState(false);
  const [manualTitle, setManualTitle] = useState('');
  const [manualSourceUrl, setManualSourceUrl] = useState('');
  const [manualLyrics, setManualLyrics] = useState('');
  const [missingQuery, setMissingQuery] = useState('');
  const [missingNotes, setMissingNotes] = useState('');
  const [missingList, setMissingList] = useState<MissingHymnRequest[]>([]);

  const loadMissingRequests = async () => {
    try {
      const res = await fetch('/api/universal-search/missing-requests');
      if (res.ok) setMissingList(await res.json());
    } catch {
      // ignore
    }
  };

  const loadRecentSearches = async () => {
    try {
      const res = await fetch('/api/universal-search/recent');
      if (res.ok) setRecentSearches(await res.json());
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadMissingRequests();
    loadRecentSearches();
    const onOnline = () => setBrowserOnline(true);
    const onOffline = () => {
      setBrowserOnline(false);
      setAllowOnline(false);
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      micCaptureRef.current?.cancel().catch(() => {});
    };
  }, []);

  useEffect(() => {
    if (liveUniversalSearch && !searching) {
      setSearchResp(liveUniversalSearch);
      if (liveUniversalSearch.results[0] && !selectedItem) {
        setSelectedItem(liveUniversalSearch.results[0]);
      }
    }
  }, [liveUniversalSearch, searching, selectedItem]);

  useEffect(() => {
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/universal-search/suggestions?q=${encodeURIComponent(query.trim())}`);
        if (res.ok) setSuggestions(await res.json());
      } catch {
        // ignore
      }
    }, 160);
    return () => clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    const tracks = selectedItem?.audioTracks;
    if (tracks && tracks.length > 0) {
      setActiveAudioTrackUrl(tracks[0].stream_url);
    } else {
      setActiveAudioTrackUrl(null);
    }
  }, [selectedItem?.id, selectedItem?.audioTracks]);

  const handleSearch = async (overrideQuery?: string) => {
    const q = (overrideQuery ?? query).trim();
    if (!q) return;
    if (overrideQuery) setQuery(overrideQuery);
    setShowSuggestions(false);
    setSearching(true);
    setNotice(null);
    try {
      const effectiveOnline = allowOnline && browserOnline;
      const res = await fetch('/api/universal-search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: q, language: languageFilter, allowOnline: effectiveOnline }),
      });
      const data = (await res.json()) as UniversalSearchResponse & { error?: string };
      if (!res.ok) {
        setNotice({ ok: false, text: data.error || 'Search failed' });
      } else {
        setSearchResp(data);
        setSelectedItem(data.results?.[0] || null);
        loadRecentSearches();
        if (!data.results || data.results.length === 0) {
          setMissingQuery(q);
        }
      }
    } catch (err) {
      setNotice({
        ok: false,
        text:
          lang === 'ar'
            ? `تعذر إكمال البحث المتصل (${(err as Error).message}). جرب وضع أوفلاين.`
            : (err as Error).message,
      });
    } finally {
      setSearching(false);
    }
  };

  const applyAudioMatchToPreview = (m: AudioRecognitionMatch) => {
    const item: UniversalHymnResult = {
      id: `local-${m.hymnId}`,
      providerId: 'local_sqlite',
      providerName: 'Local SQLite & Audio Recognition',
      sourceOrigin: 'local',
      title: m.title,
      title_ar: m.title_ar,
      title_en: m.title_en,
      title_cop: m.title_cop,
      language: m.language,
      snippet: m.snippet,
      sourceUrl: '',
      translationsAvailable: [
        ...(m.hymn.lyrics_ar ? ['Arabic'] : []),
        ...(m.hymn.lyrics_en ? ['English'] : []),
        ...(m.hymn.lyrics_cop ? ['Coptic'] : []),
      ],
      copyrightStatus: m.hymn.copyright_info || m.license,
      license: m.license,
      canImportLyrics: true,
      author: m.author,
      category: m.category,
      localHymnId: m.hymnId,
      slides: m.hymn.slides,
      audioTracks: m.audioTracks,
      matchScore: m.confidencePct / 100,
      confidencePct: m.confidencePct,
      matchReason: m.matchedSegmentHint,
    };
    setSelectedItem(item);
    setFavoriteIds((prev) => ({ ...prev, [m.hymnId]: Boolean(m.hymn.is_favorite) }));
  };

  const handleToggleMicrophoneRecognition = async () => {
    setNotice(null);
    if (isRecordingAudio) {
      setIsRecordingAudio(false);
      setAudioProgress(
        lang === 'ar' ? 'جاري تحليل البصمة الصوتية واللحن محلياً...' : 'Analyzing pitch contour & audio fingerprints locally...'
      );
      try {
        const features = await micCaptureRef.current?.stopAndExtract();
        micCaptureRef.current = null;
        if (!features) return;

        const res = await fetch('/api/hymns/recognize-audio', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ features, language: languageFilter, limit: 5 }),
        });
        const data = (await res.json()) as AudioRecognitionResponse & { errorAr?: string; errorEn?: string };
        if (!res.ok) {
          setNotice({ ok: false, text: lang === 'ar' ? data.errorAr || 'خطأ في التحليل الصوتي' : data.errorEn || 'Audio recognition error' });
        } else {
          setAudioResult(data);
          loadRecentSearches();
          if (data.matches[0]) {
            applyAudioMatchToPreview(data.matches[0]);
            setNotice({ ok: true, text: lang === 'ar' ? data.messageAr : data.messageEn });
          } else {
            setNotice({ ok: false, text: lang === 'ar' ? data.messageAr : data.messageEn });
          }
        }
      } catch (err) {
        setNotice({ ok: false, text: (err as Error).message });
      } finally {
        setAudioProgress(null);
      }
      return;
    }

    try {
      const cap = new MicrophoneMelodyCapture();
      micCaptureRef.current = cap;
      setMicTelemetry({ rms: 0, pitchHz: null, elapsedMs: 0 });
      await cap.start((tm) => setMicTelemetry(tm));
      setIsRecordingAudio(true);
    } catch (err) {
      micCaptureRef.current = null;
      const msg = (err as Error).message;
      setNotice({
        ok: false,
        text:
          lang === 'ar'
            ? `تعذر فتح الميكروفون: ${msg}. تأكد من منح صلاحية الميكروفون أو ارفع ملفاً صوتياً.`
            : `Microphone unavailable: ${msg}. Grant mic permission or upload an audio file instead.`,
      });
    }
  };

  const handleCancelMicrophone = async () => {
    await micCaptureRef.current?.cancel();
    micCaptureRef.current = null;
    setIsRecordingAudio(false);
    setMicTelemetry({ rms: 0, pitchHz: null, elapsedMs: 0 });
  };

  const handleAudioFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setNotice(null);
    setAudioProgress(
      lang === 'ar'
        ? `جاري فك تشفير وتحليل "${file.name}" محلياً...`
        : `Decoding & extracting melody profile from "${file.name}" locally...`
    );

    try {
      let res: Response;
      try {
        const features = await decodeAudioFileToFeatures(file);
        res = await fetch('/api/hymns/recognize-audio', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ features, language: languageFilter, limit: 5 }),
        });
      } catch (webAudioErr) {
        if (/\.wav$/i.test(file.name)) {
          const fd = new FormData();
          fd.append('audio', file);
          fd.append('language', languageFilter);
          res = await fetch('/api/hymns/recognize-audio', { method: 'POST', body: fd });
        } else {
          throw webAudioErr;
        }
      }

      const data = (await res.json()) as AudioRecognitionResponse & { errorAr?: string; errorEn?: string };
      if (!res.ok) {
        setNotice({
          ok: false,
          text: lang === 'ar' ? data.errorAr || data.errorEn || 'Unsupported audio file' : data.errorEn || 'Unsupported audio file',
        });
      } else {
        setAudioResult(data);
        loadRecentSearches();
        if (data.matches[0]) {
          applyAudioMatchToPreview(data.matches[0]);
          setNotice({ ok: true, text: lang === 'ar' ? data.messageAr : data.messageEn });
        } else {
          setNotice({ ok: false, text: lang === 'ar' ? data.messageAr : data.messageEn });
        }
      }
    } catch (err) {
      setNotice({
        ok: false,
        text:
          lang === 'ar'
            ? `تعذر قراءة الملف الصوتي: ${(err as Error).message}`
            : (err as Error).message,
      });
    } finally {
      setAudioProgress(null);
    }
  };

  const handleToggleFavorite = async (hymnId: number) => {
    try {
      const res = await fetch(`/api/hymns/${hymnId}/favorite`, { method: 'POST' });
      if (res.ok) {
        const data = (await res.json()) as { is_favorite: number };
        setFavoriteIds((prev) => ({ ...prev, [hymnId]: Boolean(data.is_favorite) }));
        setNotice({
          ok: true,
          text: data.is_favorite
            ? lang === 'ar'
              ? 'تمت إضافة الترنيمة إلى المفضلة.'
              : 'Added hymn to Favorites.'
            : lang === 'ar'
            ? 'تمت إزالة الترنيمة من المفضلة.'
            : 'Removed hymn from Favorites.',
        });
      }
    } catch {
      // ignore
    }
  };

  const handleRetrieve = async (item: UniversalHymnResult) => {
    setSelectedItem(item);
    setNotice(null);
    if (item.slides && item.slides.length > 0) return;
    if (!item.sourceUrl || !item.canImportLyrics) return;

    setRetrievingId(item.id);
    try {
      const res = await fetch('/api/universal-search/retrieve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: item.sourceUrl, providerId: item.providerId }),
      });
      const data = await res.json();
      if (!res.ok) {
        setNotice({ ok: false, text: data.error || 'Could not retrieve lyrics' });
      } else {
        const merged = { ...data, sourceOrigin: item.sourceOrigin || 'online' };
        setSelectedItem(merged);
        setSearchResp((prev) =>
          prev
            ? {
                ...prev,
                results: prev.results.map((r) => (r.id === item.id ? { ...merged, id: item.id } : r)),
              }
            : prev
        );
      }
    } catch (err) {
      setNotice({ ok: false, text: (err as Error).message });
    } finally {
      setRetrievingId(null);
    }
  };

  const handleImportSelected = async (item: UniversalHymnResult) => {
    setNotice(null);
    try {
      const res = await fetch('/api/universal-search/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ item }),
      });
      const data = await res.json();
      if (!res.ok) {
        setNotice({ ok: false, text: data.error || 'Import failed' });
      } else {
        setSelectedItem((prev) => (prev ? { ...prev, localHymnId: data.hymn.id } : prev));
        setNotice({
          ok: true,
          text: data.alreadyExisted
            ? lang === 'ar'
              ? `الترنيمة "${data.hymn.title}" موجودة بالفعل في مكتبتك المحلية.`
              : `"${data.hymn.title}" is already in your local SQLite library.`
            : lang === 'ar'
            ? `تم حفظ "${data.hymn.title}" في مكتبة الترانيم المحلية بنجاح.`
            : `Saved "${data.hymn.title}" to your local SQLite library.`,
        });
      }
    } catch (err) {
      setNotice({ ok: false, text: (err as Error).message });
    }
  };

  const handlePresentSelected = async (item: UniversalHymnResult) => {
    setNotice(null);
    try {
      const res = await fetch('/api/universal-search/present', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ item }),
      });
      const data = await res.json();
      if (!res.ok) {
        setNotice({ ok: false, text: data.error || 'Failed to present hymn' });
      } else {
        onRefreshState();
        setNotice({
          ok: true,
          text:
            lang === 'ar'
              ? `تم عرض "${item.title}" على شاشة البروجكتور.`
              : `Now presenting "${item.title}" on projector.`,
        });
      }
    } catch (err) {
      setNotice({ ok: false, text: (err as Error).message });
    }
  };

  const handleExtractUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!extractUrl.trim()) return;
    setExtracting(true);
    setNotice(null);
    try {
      const res = await fetch('/api/universal-search/extract-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: extractUrl.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setNotice({ ok: false, text: data.error || 'URL extraction failed' });
      } else {
        setSelectedItem({ ...data, sourceOrigin: 'online' });
        setNotice({
          ok: true,
          text:
            lang === 'ar'
              ? `تم استخراج كلمات "${data.title}" (${data.slides?.length || 0} شرائح).`
              : `Extracted "${data.title}" (${data.slides?.length || 0} slides).`,
        });
      }
    } catch (err) {
      setNotice({ ok: false, text: (err as Error).message });
    } finally {
      setExtracting(false);
    }
  };

  const handleSaveManualPaste = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualTitle.trim() || !manualLyrics.trim()) return;
    const isAr = /[\u0600-\u06FF]/.test(manualLyrics);
    const slides = manualLyrics
      .split(/\n{2,}/)
      .map((b) => b.trim())
      .filter(Boolean)
      .map((block, idx) => ({
        slide_order: idx + 1,
        section_type: /قرار|chorus/i.test(block.split('\n')[0] || '') ? ('chorus' as const) : ('verse' as const),
        label: isAr ? `المقطع ${idx + 1}` : `Verse ${idx + 1}`,
        text_primary: block,
      }));

    const item: UniversalHymnResult = {
      id: `manual-${Date.now()}`,
      providerId: 'user_paste',
      providerName: 'User Provided Text',
      sourceOrigin: 'local',
      title: manualTitle.trim(),
      title_ar: isAr ? manualTitle.trim() : '',
      title_en: !isAr ? manualTitle.trim() : '',
      language: isAr ? 'ar' : 'en',
      snippet: slides[0]?.text_primary.slice(0, 160) || '',
      sourceUrl: manualSourceUrl.trim(),
      translationsAvailable: [isAr ? 'Arabic' : 'English'],
      copyrightStatus: 'User-provided hymn text',
      license: 'Manual User Import',
      canImportLyrics: true,
      slides,
      matchScore: 1,
      confidencePct: 100,
    };
    await handleImportSelected(item);
    setSelectedItem(item);
    setShowManualModal(false);
    setManualTitle('');
    setManualSourceUrl('');
    setManualLyrics('');
  };

  const handleSubmitMissing = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!missingQuery.trim()) return;
    const res = await fetch('/api/universal-search/missing-requests', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        query: missingQuery.trim(),
        language: languageFilter === 'all' ? 'ar' : languageFilter,
        notes: missingNotes.trim(),
      }),
    });
    if (res.ok) {
      setMissingQuery('');
      setMissingNotes('');
      loadMissingRequests();
      setNotice({
        ok: true,
        text: lang === 'ar' ? 'تم تسجيل طلب الترنيمة المفقودة محلياً.' : 'Missing hymn request saved.',
      });
    }
  };

  const mergedProviders: ProviderStatusInfo[] =
    searchResp?.providers || Object.values(providerStatuses);
  const similarHymns: UniversalHymnResult[] =
    searchResp?.similarHymns || audioResult?.similarHymns || [];

  return (
    <div className="space-y-5">
      {/* Smart Search & Audio Recognition Header Card */}
      <section className="studio-surface rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-lg font-bold tracking-tight text-[var(--text-primary)]">{t.universalSearch.title}</h2>
            <p className="text-xs text-[var(--text-secondary)] mt-1">{t.universalSearch.subtitle}</p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span className="text-xs text-[var(--text-muted)] tabular-nums">
              {browserOnline
                ? lang === 'ar'
                  ? 'الشبكة: متصل'
                  : 'Network: Online'
                : lang === 'ar'
                ? 'الشبكة: غير متصل'
                : 'Network: Offline'}
            </span>
            <button
              type="button"
              onClick={() => setAllowOnline((v) => !v)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-xl border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                allowOnline && browserOnline
                  ? 'bg-[color-mix(in_srgb,var(--semantic-success)_12%,transparent)] border-[var(--semantic-success)]/40 text-[var(--semantic-success)]'
                  : 'studio-btn-secondary'
              }`}
            >
              {allowOnline && browserOnline ? (
                <Globe className="w-3.5 h-3.5" />
              ) : (
                <WifiOff className="w-3.5 h-3.5" />
              )}
              <span>
                {allowOnline && browserOnline
                  ? t.universalSearch.onlineEnabled
                  : t.universalSearch.offlineOnly}
              </span>
            </button>
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSearch();
          }}
          className="flex flex-wrap items-center gap-2"
        >
          <div className="relative flex-1 min-w-[240px]">
            <Search className="w-4 h-4 text-[var(--text-muted)] absolute start-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onFocus={() => setShowSuggestions(true)}
              onBlur={() => setTimeout(() => setShowSuggestions(false), 180)}
              onChange={(e) => {
                setQuery(e.target.value);
                setShowSuggestions(true);
              }}
              placeholder={t.universalSearch.placeholder}
              aria-label={t.universalSearch.title}
              className="w-full bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-xl ps-10 pe-3.5 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)]"
            />

            {/* Live Search Suggestions & Recent Searches Dropdown */}
            <AnimatePresence>
              {showSuggestions && suggestions.length > 0 && (
                <motion.div
                  initial={{ opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.14, ease: EDITORIAL_EASE }}
                  className="absolute z-30 start-0 end-0 top-full mt-1 bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-xl shadow-[var(--shadow-modal)] overflow-hidden"
                >
                  {suggestions.map((sug, i) => (
                    <button
                      key={`${sug.type}-${sug.text}-${i}`}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        handleSearch(sug.text);
                      }}
                      className="w-full flex items-center justify-between gap-2 px-3.5 py-2 text-xs text-start hover:bg-[var(--bg-surface-hover)] text-[var(--text-primary)] border-b border-[var(--border-hairline)] last:border-b-0 cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-2 min-w-0 truncate">
                        {sug.type === 'recent' ? (
                          <Clock className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                        ) : (
                          <Sparkles className="w-3.5 h-3.5 text-[var(--accent-primary)] shrink-0" />
                        )}
                        <span className="truncate">{sug.text}</span>
                      </span>
                      <span className="text-[11px] text-[var(--text-muted)] shrink-0">
                        {sug.type === 'recent'
                          ? lang === 'ar'
                            ? 'بحث سابق'
                            : 'Recent'
                          : sug.language?.toUpperCase() || ''}
                      </span>
                    </button>
                  ))}
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          <select
            value={languageFilter}
            onChange={(e) => setLanguageFilter(e.target.value as 'all' | 'ar' | 'en' | 'cop')}
            aria-label="Language filter"
            className="bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-xl px-3 py-2.5 text-xs text-[var(--text-primary)]"
          >
            <option value="all">{t.hymns.allLanguages}</option>
            <option value="ar">{t.hymns.arabic}</option>
            <option value="en">{t.hymns.english}</option>
            <option value="cop">{t.hymns.coptic}</option>
          </select>

          <button
            type="submit"
            disabled={searching}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold studio-btn-primary rounded-xl whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Search className="w-3.5 h-3.5" />
            <span>{searching ? '...' : t.universalSearch.searchBtn}</span>
          </button>

          {/* Local Melody Recognition (Mic Singing / Humming / Whistling) */}
          <button
            type="button"
            onClick={handleToggleMicrophoneRecognition}
            disabled={Boolean(audioProgress)}
            className={`inline-flex items-center gap-2 px-3.5 py-2.5 text-xs font-semibold rounded-xl border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              isRecordingAudio
                ? 'bg-[var(--semantic-danger)] text-white border-[var(--semantic-danger)] hover:opacity-90'
                : 'bg-[var(--accent-tint)] text-[var(--accent-primary)] border-[var(--accent-primary)]/40 hover:border-[var(--accent-primary)]'
            }`}
          >
            {isRecordingAudio ? <Square className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
            <span>{isRecordingAudio ? t.universalSearch.micStop : t.universalSearch.micStart}</span>
          </button>

          {/* Audio File Upload */}
          <input
            ref={audioFileInputRef}
            type="file"
            accept="audio/*,.wav,.mp3,.ogg,.webm,.m4a,.aac,.flac"
            onChange={handleAudioFileSelected}
            className="hidden"
            aria-label={t.universalSearch.uploadAudio}
          />
          <button
            type="button"
            onClick={() => audioFileInputRef.current?.click()}
            disabled={isRecordingAudio || Boolean(audioProgress)}
            className="inline-flex items-center gap-2 px-3.5 py-2.5 text-xs font-medium studio-btn-secondary rounded-xl whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>{t.universalSearch.uploadAudio}</span>
          </button>
        </form>

        {/* Live Microphone Telemetry Bar */}
        {isRecordingAudio && (
          <div className="p-3.5 studio-well border-[var(--accent-primary)]/40 rounded-xl flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <LiveBeacon active={true} />
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[var(--text-primary)]">
                  {lang === 'ar'
                    ? 'استماع محلي للحن — غنِّ أو همهم أو صفّر الآن (يعمل بدون إنترنت)'
                    : 'Local Melody Capture — Sing, hum, or whistle now (works 100% offline)'}
                </div>
                <div className="text-[11px] text-[var(--text-secondary)] tabular-nums mt-0.5">
                  {(micTelemetry.elapsedMs / 1000).toFixed(1)}s ·{' '}
                  {micTelemetry.pitchHz ? `${micTelemetry.pitchHz} Hz` : lang === 'ar' ? 'بانتظار النغمة...' : 'Listening...'}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <div className="w-28 h-2 bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-full overflow-hidden">
                <div
                  className="h-full bg-[var(--accent-primary)] transition-all duration-75"
                  style={{ width: `${Math.round(micTelemetry.rms * 100)}%` }}
                />
              </div>
              <button
                type="button"
                onClick={handleCancelMicrophone}
                className="p-1.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] rounded-lg hover:bg-[var(--bg-surface-hover)] cursor-pointer"
                aria-label={t.actions.cancel}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* Audio Analysis Progress Indicator */}
        {audioProgress && (
          <div className="p-3.5 bg-[var(--accent-tint)] border border-[var(--accent-primary)]/35 rounded-xl space-y-2">
            <div className="text-xs font-medium text-[var(--accent-primary)]">{audioProgress}</div>
            <div className="w-full h-1.5 bg-[var(--bg-surface)] rounded-full overflow-hidden">
              <div className="h-full w-2/3 bg-[var(--accent-primary)] animate-pulse rounded-full" />
            </div>
          </div>
        )}

        {/* Sample / Recent Quick Queries */}
        <div className="flex flex-wrap items-center gap-2">
          {SAMPLE_QUERIES.map((sq) => (
            <button
              key={sq.label}
              type="button"
              onClick={() => handleSearch(sq.query)}
              className="px-3 py-1.5 text-xs studio-btn-secondary rounded-xl cursor-pointer"
            >
              {sq.label}
            </button>
          ))}
          {recentSearches.slice(0, 3).map((r) => (
            <button
              key={`recent-${r.id}`}
              type="button"
              onClick={() => handleSearch(r.query.replace(/^🎵\s*/, ''))}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] hover:border-[var(--border-strong)] text-[var(--text-secondary)] rounded-xl transition-colors cursor-pointer"
            >
              <Clock className="w-3 h-3 text-[var(--text-muted)]" />
              <span className="truncate max-w-[160px]">{r.query}</span>
            </button>
          ))}
        </div>

        {/* Provider Status Strip (Unboxed inline telemetry) */}
        {mergedProviders.length > 0 && (
          <div className="pt-3 border-t border-[var(--border-hairline)] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-xs">
            {mergedProviders.map((p) => (
              <div
                key={p.providerId}
                className="flex items-center justify-between gap-2 px-3 py-2 studio-well rounded-xl"
              >
                <div dir="ltr" className="min-w-0 text-start">
                  <div className="font-medium text-[var(--text-primary)] truncate">{p.providerName}</div>
                  {p.message && <div className="text-[11px] text-[var(--text-muted)] truncate">{p.message}</div>}
                </div>
                <span
                  className={`font-mono-tabular shrink-0 font-medium ${
                    p.status === 'ok'
                      ? 'text-[var(--semantic-success)]'
                      : p.status === 'restricted'
                      ? 'text-[var(--semantic-warning)]'
                      : 'text-[var(--text-muted)]'
                  }`}
                >
                  {p.status} · {p.resultCount} ({p.latencyMs}ms)
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      <AnimatePresence>
        {notice && (
          <motion.div
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.16, ease: EDITORIAL_EASE }}
            className={`flex items-center gap-2 p-3.5 rounded-xl border text-xs font-medium ${
              notice.ok
                ? 'bg-[color-mix(in_srgb,var(--semantic-success)_10%,var(--bg-surface))] border-[var(--semantic-success)]/35 text-[var(--semantic-success)]'
                : 'bg-[color-mix(in_srgb,var(--semantic-danger)_10%,var(--bg-surface))] border-[var(--semantic-danger)]/35 text-[var(--semantic-danger)]'
            }`}
          >
            {notice.ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
            <span className="text-[var(--text-primary)]">{notice.text}</span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Local Audio Recognition Matches Panel */}
      {audioResult && audioResult.matches.length > 0 && (
        <section className="studio-surface border-[var(--accent-primary)]/40 rounded-2xl p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-[var(--text-primary)]">
                {lang === 'ar' ? 'نتائج التعرف الصوتي المحلي' : 'Local Audio Recognition Matches'}
              </h3>
              <p className="text-[11px] text-[var(--text-secondary)] tabular-nums mt-0.5">
                {lang === 'ar' ? 'المدة الفعالة' : 'Active tone'}: {(audioResult.activeDurationMs / 1000).toFixed(1)}s
                {audioResult.detectedPitchRangeHz
                  ? ` · ${audioResult.detectedPitchRangeHz[0]}–${audioResult.detectedPitchRangeHz[1]} Hz`
                  : ''}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setAudioResult(null)}
              className="text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              {t.actions.close}
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {audioResult.matches.map((m) => (
              <div
                key={`${m.hymnId}-${m.trackId}`}
                className="p-3.5 studio-well rounded-xl space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => applyAudioMatchToPreview(m)}
                    className="text-start min-w-0 flex-1 cursor-pointer"
                  >
                    <div className="text-sm font-semibold text-[var(--text-primary)] truncate">{m.title}</div>
                    <div className="text-[11px] text-[var(--accent-primary)] font-medium tabular-nums mt-0.5">
                      {t.universalSearch.confidenceLabel}: {m.confidencePct}% · {t.universalSearch.localOrigin} ·{' '}
                      {m.language.toUpperCase()}
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)] font-mono-tabular mt-0.5">
                      Mel {Math.round(m.matchBreakdown.melodyScore * 100)}% · Chr{' '}
                      {Math.round(m.matchBreakdown.chromaScore * 100)}% · Int{' '}
                      {Math.round(m.matchBreakdown.intervalScore * 100)}%
                      {m.matchBreakdown.fingerprintScore > 0.05
                        ? ` · FP ${Math.round(m.matchBreakdown.fingerprintScore * 100)}%`
                        : ''}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleFavorite(m.hymnId)}
                    aria-label={`Favorite ${m.title}`}
                    className={`p-1.5 rounded-lg shrink-0 hover:bg-[var(--bg-surface-hover)] cursor-pointer ${
                      favoriteIds[m.hymnId] ?? Boolean(m.hymn.is_favorite)
                        ? 'text-[var(--semantic-warning)]'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <Star
                      className="w-4 h-4"
                      fill={(favoriteIds[m.hymnId] ?? Boolean(m.hymn.is_favorite)) ? 'currentColor' : 'none'}
                    />
                  </button>
                </div>

                {m.audioTracks[0] && (
                  <audio
                    controls
                    preload="none"
                    src={m.audioTracks[0].stream_url}
                    className="w-full h-8"
                  />
                )}

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => applyAudioMatchToPreview(m)}
                    className="px-2.5 py-1 text-xs studio-btn-secondary rounded-lg whitespace-nowrap cursor-pointer"
                  >
                    {lang === 'ar' ? 'عرض الكلمات' : 'View Lyrics'}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handlePresentSelected({
                        id: `local-${m.hymnId}`,
                        providerId: 'local_sqlite',
                        providerName: 'Local Audio Match',
                        sourceOrigin: 'local',
                        title: m.title,
                        language: m.language,
                        snippet: m.snippet,
                        sourceUrl: '',
                        translationsAvailable: [],
                        copyrightStatus: m.license,
                        license: m.license,
                        canImportLyrics: true,
                        localHymnId: m.hymnId,
                        slides: m.hymn.slides,
                        matchScore: m.confidencePct / 100,
                      })
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold studio-btn-primary rounded-lg whitespace-nowrap cursor-pointer"
                  >
                    <Play className="w-3 h-3" />
                    <span>{t.universalSearch.presentBtn}</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Results & Lyric Retrieval + Audio Playback Split View */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Search Results */}
        <section className="lg:col-span-6 studio-surface rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              {lang === 'ar' ? 'نتائج البحث الذكي (محلي + متصل)' : 'Smart Search Results (Local + Online)'}
              {searchResp ? ` (${searchResp.results.length})` : ''}
            </h3>
            {searchResp && (
              <span className="font-mono-tabular text-[var(--text-muted)]">
                {searchResp.fromCache ? 'cache' : 'live'}
                {searchResp.fallbackUsed ? ' · offline-fallback' : ''}
              </span>
            )}
          </div>

          {!searchResp ? (
            <p className="text-xs text-[var(--text-secondary)] py-8 text-center">
              {lang === 'ar'
                ? 'ابدأ البحث النصي أو الصوتي أعلاه للعثور على الترنيمة من قاعدة SQLite المحلية أو المصادر الكنسية المعتمدة.'
                : 'Search by text, humming/singing, or uploaded audio above across your local SQLite library and permitted online archives.'}
            </p>
          ) : searchResp.results.length === 0 ? (
            <div className="py-6 text-center space-y-3">
              <p className="text-xs text-[var(--text-secondary)]">
                {lang === 'ar'
                  ? 'لم يتم العثور على مطابقة تامة. راجع الترانيم المشابهة أدناه أو جرب البحث الصوتي باللحن.'
                  : 'No exact match found. Check similar hymns below or try identifying the melody via microphone.'}
              </p>
            </div>
          ) : (
            <div className="space-y-2.5 max-h-[540px] overflow-y-auto pe-1">
              {searchResp.results.map((item) => {
                const isSelected = selectedItem?.id === item.id;
                const isLocal = item.sourceOrigin !== 'online';
                return (
                  <div
                    key={item.id}
                    className={`p-3.5 rounded-xl border transition-colors space-y-2 ${
                      isSelected
                        ? 'bg-[var(--accent-tint)] border-[var(--accent-primary)]'
                        : 'bg-[var(--bg-surface-subtle)] border-[var(--border-hairline)] hover:border-[var(--border-strong)]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => handleRetrieve(item)}
                        className="text-start flex-1 min-w-0 cursor-pointer"
                      >
                        <div className="text-sm font-semibold text-[var(--text-primary)] truncate">{item.title}</div>
                        <div className="text-[11px] text-[var(--accent-primary)] font-medium tabular-nums mt-0.5">
                          {isLocal ? t.universalSearch.localOrigin : t.universalSearch.onlineOrigin} ·{' '}
                          {item.providerName} · {item.language.toUpperCase()}
                          {typeof item.confidencePct === 'number' ? ` · ${item.confidencePct}%` : ''}
                          {item.audioTracks && item.audioTracks.length > 0
                            ? ` · ♪ ${item.audioTracks.length}`
                            : ''}
                        </div>
                      </button>
                      <div className="flex items-center gap-1 shrink-0">
                        {item.localHymnId && (
                          <button
                            type="button"
                            onClick={() => handleToggleFavorite(item.localHymnId!)}
                            aria-label={`Favorite ${item.title}`}
                            className={`p-1.5 rounded-lg hover:bg-[var(--bg-surface-hover)] cursor-pointer ${
                              favoriteIds[item.localHymnId]
                                ? 'text-[var(--semantic-warning)]'
                                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                            }`}
                          >
                            <Star
                              className="w-3.5 h-3.5"
                              fill={favoriteIds[item.localHymnId] ? 'currentColor' : 'none'}
                            />
                          </button>
                        )}
                        {item.sourceUrl && (
                          <a
                            href={item.sourceUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={t.universalSearch.sourceLink}
                            className="p-1.5 text-[var(--text-muted)] hover:text-[var(--accent-primary)] transition-colors shrink-0"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        )}
                      </div>
                    </div>

                    {item.snippet && (
                      <p className="text-xs text-[var(--text-secondary)] line-clamp-2 leading-relaxed">{item.snippet}</p>
                    )}

                    <div className="text-[11px] text-[var(--text-muted)] truncate">
                      {item.copyrightStatus}
                    </div>

                    {item.attachmentUrls && item.attachmentUrls.length > 0 && (
                      <div className="flex flex-wrap gap-2 pt-1">
                        {item.attachmentUrls.map((att) => (
                          <a
                            key={att.url}
                            href={att.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--accent-primary)] hover:underline"
                          >
                            <Download className="w-3 h-3" />
                            <span>{att.label}</span>
                          </a>
                        ))}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => handleRetrieve(item)}
                        disabled={retrievingId === item.id}
                        className="px-2.5 py-1 text-xs font-medium studio-btn-secondary rounded-lg whitespace-nowrap cursor-pointer"
                      >
                        {retrievingId === item.id
                          ? '...'
                          : item.slides && item.slides.length > 0
                          ? lang === 'ar'
                            ? `معاينة (${item.slides.length})`
                            : `Preview (${item.slides.length})`
                          : item.canImportLyrics
                          ? t.universalSearch.retrieveBtn
                          : t.universalSearch.sourceLink}
                      </button>

                      {item.slides && item.slides.length > 0 && (
                        <>
                          <button
                            type="button"
                            onClick={() => handlePresentSelected(item)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold studio-btn-primary rounded-lg whitespace-nowrap cursor-pointer"
                          >
                            <Play className="w-3 h-3" />
                            <span>{t.universalSearch.presentBtn}</span>
                          </button>
                          {!item.localHymnId && (
                            <button
                              type="button"
                              onClick={() => handleImportSelected(item)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-[color-mix(in_srgb,var(--semantic-success)_12%,transparent)] border border-[var(--semantic-success)]/35 text-[var(--semantic-success)] rounded-lg whitespace-nowrap cursor-pointer"
                            >
                              <Download className="w-3 h-3" />
                              <span>{t.universalSearch.importBtn}</span>
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Similar & Recommended Hymns */}
          {similarHymns.length > 0 && (
            <div className="pt-3 border-t border-[var(--border-hairline)] space-y-2">
              <div className="text-xs font-semibold text-[var(--text-secondary)]">{t.universalSearch.similarTitle}</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {similarHymns.map((sim) => (
                  <button
                    key={`sim-${sim.id}`}
                    type="button"
                    onClick={() => setSelectedItem(sim)}
                    className="p-2.5 text-start studio-well hover:border-[var(--accent-primary)]/50 rounded-xl transition-colors cursor-pointer"
                  >
                    <div className="text-xs font-semibold text-[var(--text-primary)] truncate">{sim.title}</div>
                    <div className="text-[11px] text-[var(--text-muted)] truncate mt-0.5">
                      {sim.category} · {sim.language.toUpperCase()}
                      {sim.audioTracks && sim.audioTracks.length > 0 ? ' · ♪ Audio' : ''}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Right: Retrieved Lyrics Preview, Audio Playback & Actions */}
        <section className="lg:col-span-6 studio-surface rounded-2xl p-5 space-y-4">
          {!selectedItem ? (
            <div className="py-16 text-center text-xs text-[var(--text-secondary)]">
              {lang === 'ar'
                ? 'اختر ترنيمة من النتائج للاستماع إليها ومراجعة كلماتها أو عرضها على الشاشة.'
                : 'Select a result on the left to listen to its audio, inspect verses/choruses, or present.'}
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-[var(--border-hairline)]">
                <div className="min-w-0 flex-1">
                  <h3 className="text-base font-bold text-[var(--text-primary)]">{selectedItem.title}</h3>
                  <div className="text-xs text-[var(--text-secondary)] mt-1 space-y-0.5">
                    <div>
                      {selectedItem.sourceOrigin === 'online'
                        ? t.universalSearch.onlineOrigin
                        : t.universalSearch.localOrigin}{' '}
                      · {selectedItem.providerName}
                      {selectedItem.author ? ` · ${selectedItem.author}` : ''}
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)]">{selectedItem.copyrightStatus}</div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {selectedItem.localHymnId && (
                    <button
                      type="button"
                      onClick={() => handleToggleFavorite(selectedItem.localHymnId!)}
                      aria-label={`Favorite ${selectedItem.title}`}
                      className={`p-2 rounded-xl studio-btn-secondary cursor-pointer ${
                        favoriteIds[selectedItem.localHymnId] ? 'text-[var(--semantic-warning)]' : 'text-[var(--text-muted)]'
                      }`}
                    >
                      <Star
                        className="w-4 h-4"
                        fill={favoriteIds[selectedItem.localHymnId] ? 'currentColor' : 'none'}
                      />
                    </button>
                  )}
                  {selectedItem.canImportLyrics && (!selectedItem.slides || selectedItem.slides.length === 0) && (
                    <button
                      type="button"
                      onClick={() => handleRetrieve(selectedItem)}
                      disabled={retrievingId === selectedItem.id}
                      className="px-3 py-1.5 text-xs font-semibold studio-btn-primary rounded-xl whitespace-nowrap cursor-pointer"
                    >
                      {retrievingId === selectedItem.id ? '...' : t.universalSearch.retrieveBtn}
                    </button>
                  )}
                  {selectedItem.slides && selectedItem.slides.length > 0 && (
                    <>
                      <button
                        type="button"
                        onClick={() => handlePresentSelected(selectedItem)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold studio-btn-primary rounded-xl whitespace-nowrap cursor-pointer"
                      >
                        <Play className="w-3.5 h-3.5" />
                        <span>{t.universalSearch.presentBtn}</span>
                      </button>
                      {!selectedItem.localHymnId && (
                        <button
                          type="button"
                          onClick={() => handleImportSelected(selectedItem)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[color-mix(in_srgb,var(--semantic-success)_12%,transparent)] border border-[var(--semantic-success)]/40 text-[var(--semantic-success)] rounded-xl whitespace-nowrap cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>{t.universalSearch.importBtn}</span>
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>

              {/* Embedded Hymn Audio Player */}
              {selectedItem.audioTracks && selectedItem.audioTracks.length > 0 && (
                <div className="p-3.5 studio-well rounded-xl space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--accent-primary)]">
                      <Volume2 className="w-3.5 h-3.5" />
                      <span>{t.universalSearch.audioPlayerTitle}</span>
                    </span>
                    {selectedItem.audioTracks.length > 1 ? (
                      <select
                        value={activeAudioTrackUrl || ''}
                        onChange={(e) => setActiveAudioTrackUrl(e.target.value)}
                        aria-label={t.universalSearch.audioPlayerTitle}
                        className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg px-2 py-1 text-[11px] text-[var(--text-primary)]"
                      >
                        {selectedItem.audioTracks.map((tr: HymnAudioTrack) => (
                          <option key={tr.id} value={tr.stream_url}>
                            {tr.title} ({Math.round(tr.duration_ms / 1000)}s)
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
                        {selectedItem.audioTracks[0].title} ·{' '}
                        {Math.round(selectedItem.audioTracks[0].duration_ms / 1000)}s
                      </span>
                    )}
                  </div>
                  {activeAudioTrackUrl && (
                    <audio
                      key={activeAudioTrackUrl}
                      controls
                      preload="metadata"
                      src={activeAudioTrackUrl}
                      className="w-full h-9"
                    />
                  )}
                </div>
              )}

              {selectedItem.slides && selectedItem.slides.length > 0 ? (
                <div className="space-y-3 max-h-[400px] overflow-y-auto pe-1">
                  {selectedItem.slides.map((s, idx) => (
                    <div key={idx} className="p-3.5 studio-well rounded-xl space-y-1.5">
                      <div className="text-xs font-semibold text-[var(--accent-primary)]">{s.label}</div>
                      <p
                        dir={/[\u0600-\u06FF]/.test(s.text_primary) ? 'rtl' : 'ltr'}
                        className={`text-[var(--text-primary)] whitespace-pre-line leading-relaxed ${
                          /[\u0600-\u06FF]/.test(s.text_primary) ? 'font-scripture-ar text-base' : 'text-sm'
                        }`}
                      >
                        {s.text_primary}
                      </p>
                      {s.text_secondary && (
                        <p dir="ltr" className="text-xs text-[var(--text-secondary)] whitespace-pre-line pt-1 border-t border-[var(--border-hairline)]">
                          {s.text_secondary}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="p-4 studio-well rounded-xl space-y-3 text-xs text-[var(--text-secondary)]">
                  <p>
                    {selectedItem.canImportLyrics
                      ? lang === 'ar'
                        ? 'اضغط "استرجاع الكلمات" لجلب المقاطع والقرارات من الصفحة المصدرية المصرح بها.'
                        : 'Click "Retrieve Lyrics" to load verses and choruses from the permitted source page.'
                      : lang === 'ar'
                      ? 'هذا المصدر يوفر ملفات PDF/PowerPoint أو فهرسة رسمية فقط بدون نص HTML مباشر. يمكنك فتح الرابط أو تنزيل الملف واستيراده في مكتبة الترانيم.'
                      : 'This catalog source provides official PDF/PPTX downloads rather than inline HTML lyrics. Open the source/download link or paste lyrics manually.'}
                  </p>
                  {selectedItem.sourceUrl && (
                    <a
                      href={selectedItem.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-[var(--accent-primary)] hover:underline font-medium"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>{selectedItem.sourceUrl}</span>
                    </a>
                  )}
                </div>
              )}
            </>
          )}
        </section>
      </div>

      {/* Fallback & User-Provided Imports Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Direct URL Extractor + Manual Paste */}
        <section className="lg:col-span-6 studio-surface rounded-2xl p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-[var(--text-primary)] flex items-center gap-2">
              <Link2 className="w-4 h-4 text-[var(--accent-primary)]" />
              <span>{t.universalSearch.extractUrlTitle}</span>
            </h3>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setShowManualModal((v) => !v)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs studio-btn-secondary rounded-xl whitespace-nowrap cursor-pointer"
              >
                <FilePlus2 className="w-3.5 h-3.5" />
                <span>{lang === 'ar' ? 'لصق يدوي' : 'Manual Paste'}</span>
              </button>
              <button
                type="button"
                onClick={onOpenHymnLibrary}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs studio-btn-secondary rounded-xl whitespace-nowrap cursor-pointer"
              >
                <FolderOpen className="w-3.5 h-3.5" />
                <span>{lang === 'ar' ? 'مكتبة الترانيم' : 'Hymn Library'}</span>
              </button>
            </div>
          </div>

          <form onSubmit={handleExtractUrl} className="flex gap-2">
            <input
              type="url"
              value={extractUrl}
              onChange={(e) => setExtractUrl(e.target.value)}
              placeholder={t.universalSearch.extractUrlPlaceholder}
              aria-label={t.universalSearch.extractUrlTitle}
              className="flex-1 bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-xl px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
            />
            <button
              type="submit"
              disabled={extracting}
              className="px-4 py-2 text-xs font-semibold studio-btn-primary rounded-xl whitespace-nowrap shrink-0 cursor-pointer"
            >
              {extracting ? '...' : t.universalSearch.extractBtn}
            </button>
          </form>

          <AnimatePresence initial={false}>
            {showManualModal && (
              <motion.form
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.2, ease: EDITORIAL_EASE }}
                onSubmit={handleSaveManualPaste}
                className="pt-3 border-t border-[var(--border-hairline)] space-y-2.5 overflow-hidden"
              >
                <input
                  type="text"
                  required
                  value={manualTitle}
                  onChange={(e) => setManualTitle(e.target.value)}
                  placeholder={lang === 'ar' ? 'عنوان الترنيمة' : 'Hymn Title'}
                  className="w-full bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-xl px-3 py-2 text-xs text-[var(--text-primary)]"
                />
                <input
                  type="url"
                  value={manualSourceUrl}
                  onChange={(e) => setManualSourceUrl(e.target.value)}
                  placeholder={lang === 'ar' ? 'رابط المصدر (اختياري)' : 'Source URL (optional)'}
                  className="w-full bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-xl px-3 py-2 text-xs text-[var(--text-primary)]"
                />
                <textarea
                  rows={4}
                  required
                  value={manualLyrics}
                  onChange={(e) => setManualLyrics(e.target.value)}
                  placeholder={
                    lang === 'ar'
                      ? 'الصق الكلمات هنا (اترك سطراً فارغاً بين كل مقطع والآخر)...'
                      : 'Paste hymn lyrics here (separate stanzas with a blank line)...'
                  }
                  className="w-full bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-xl px-3 py-2 text-xs text-[var(--text-primary)]"
                />
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold bg-[var(--semantic-success)] text-white rounded-xl hover:opacity-90 transition-opacity cursor-pointer"
                >
                  {t.actions.save}
                </button>
              </motion.form>
            )}
          </AnimatePresence>
        </section>

        {/* Missing Hymn Request Tracker */}
        <section className="lg:col-span-6 studio-surface rounded-2xl p-5 space-y-3">
          <h3 className="text-sm font-bold text-[var(--text-primary)]">{t.universalSearch.missingTitle}</h3>
          <form onSubmit={handleSubmitMissing} className="flex flex-wrap gap-2">
            <input
              type="text"
              value={missingQuery}
              onChange={(e) => setMissingQuery(e.target.value)}
              placeholder={lang === 'ar' ? 'اسم الترنيمة أو أول سطر...' : 'Missing hymn title or first line...'}
              className="flex-1 min-w-[180px] bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-xl px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
            />
            <input
              type="text"
              value={missingNotes}
              onChange={(e) => setMissingNotes(e.target.value)}
              placeholder={lang === 'ar' ? 'ملاحظات (اختياري)' : 'Notes (optional)'}
              className="flex-1 min-w-[140px] bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-xl px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium studio-btn-secondary rounded-xl whitespace-nowrap cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{t.universalSearch.missingBtn}</span>
            </button>
          </form>

          {missingList.length > 0 && (
            <div className="space-y-1.5 max-h-32 overflow-y-auto pt-1">
              {missingList.slice(0, 6).map((req) => (
                <div
                  key={req.id}
                  className="flex items-center justify-between text-xs px-3 py-1.5 studio-well rounded-lg"
                >
                  <span className="text-[var(--text-primary)] truncate">{req.query}</span>
                  <span className="text-[11px] text-[var(--text-muted)] font-mono-tabular shrink-0">
                    {req.language} · {req.status}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
