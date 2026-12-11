// © 2026 Jonathan. All Rights Reserved.
import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  CalendarPlus,
  CheckCircle2,
  FolderOpen,
  ListMusic,
  Play,
  Plus,
  Save,
  Search,
  Trash2,
} from 'lucide-react';
import type {
  AgentAction,
  ServicePlanRecord,
  UnifiedSearchHit,
  UnifiedSearchResponse,
} from '../../shared/agentTypes';
import type { BibleTranslationCode, PresentationState, UILanguage } from '../../shared/types';

interface SmartSearchPlansPanelProps {
  lang: UILanguage;
  translation: BibleTranslationCode;
  presentationState: PresentationState | null;
  onExecuteQuickAction: (action: Pick<AgentAction, 'id' | 'tool' | 'category' | 'payload'>) => Promise<void>;
  onRefreshState: () => void;
}

export const SmartSearchPlansPanel: React.FC<SmartSearchPlansPanelProps> = ({
  lang,
  translation,
  presentationState,
  onExecuteQuickAction,
  onRefreshState,
}) => {
  const isAr = lang === 'ar';
  const [searchQuery, setSearchQuery] = useState('');
  const [searchRes, setSearchRes] = useState<UnifiedSearchResponse | null>(null);
  const [searching, setSearching] = useState(false);

  const [plans, setPlans] = useState<ServicePlanRecord[]>([]);
  const [planName, setPlanName] = useState('');
  const [planTopic, setPlanTopic] = useState('');
  const [statusNotice, setStatusNotice] = useState('');

  const loadPlans = async () => {
    try {
      const r = await fetch('/api/service-plans');
      if (r.ok) {
        const data = await r.json();
        setPlans(Array.isArray(data) ? data : []);
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadPlans();
  }, []);

  const handleUnifiedSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) return;
    setSearching(true);
    try {
      const res = await fetch(
        `/api/agent/v2/search?q=${encodeURIComponent(searchQuery.trim())}&translation=${translation}`
      );
      if (res.ok) {
        setSearchRes(await res.json());
      }
    } catch {
      // ignore
    } finally {
      setSearching(false);
    }
  };

  const handleSaveCurrentPlaylist = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await fetch('/api/service-plans', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: planName.trim() || (isAr ? 'خطة خدمة جديدة' : 'New Service Plan'),
          themeTopic: planTopic.trim(),
          items: presentationState?.servicePlaylist || [],
        }),
      });
      if (res.ok) {
        setPlanName('');
        setPlanTopic('');
        setStatusNotice(isAr ? 'تم حفظ خطة الخدمة محلياً.' : 'Service plan saved locally.');
        await loadPlans();
      }
    } catch {
      // ignore
    }
  };

  const handleLoadPlan = async (planId: number) => {
    try {
      const res = await fetch(`/api/service-plans/${planId}/load`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ replaceExisting: true }),
      });
      if (res.ok) {
        setStatusNotice(isAr ? 'تم تحميل الخطة إلى قائمة الاجتماع النشطة.' : 'Service plan loaded to active playlist.');
        onRefreshState();
      }
    } catch {
      // ignore
    }
  };

  const handleDeletePlan = async (planId: number) => {
    try {
      await fetch(`/api/service-plans/${planId}`, { method: 'DELETE' });
      await loadPlans();
    } catch {
      // ignore
    }
  };

  const handleHitAction = async (hit: UnifiedSearchHit, mode: 'preview' | 'live' | 'playlist') => {
    const id = `quick_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
    if (hit.sourceType === 'bible' && hit.data.verse) {
      const v = hit.data.verse;
      if (mode === 'playlist') {
        await onExecuteQuickAction({
          id,
          tool: 'add_to_service_playlist',
          category: 'add_service_playlist',
          payload: {
            itemType: 'bible',
            title: hit.title,
            subtitle: translation,
            bibleRef: {
              translation,
              bookCode: v.book_code,
              chapter: v.chapter,
              verseStart: v.verse,
              verseEnd: v.verse,
              groupSize: 1,
            },
          },
        });
      } else if (mode === 'preview') {
        await onExecuteQuickAction({
          id,
          tool: 'open_bible_chapter',
          category: 'open_files',
          payload: {
            translation,
            bookCode: v.book_code,
            chapter: v.chapter,
            verseStart: v.verse,
            verseEnd: v.verse,
          },
        });
      } else {
        await onExecuteQuickAction({
          id,
          tool: 'display_bible',
          category: 'display_bible',
          payload: {
            translation,
            bookCode: v.book_code,
            chapter: v.chapter,
            verseStart: v.verse,
            verseEnd: v.verse,
          },
        });
      }
    } else if (hit.sourceType === 'hymn' && hit.data.hymn) {
      const h = hit.data.hymn;
      if (mode === 'playlist') {
        await onExecuteQuickAction({
          id,
          tool: 'add_to_service_playlist',
          category: 'add_service_playlist',
          payload: { itemType: 'hymn', title: hit.title, hymnId: h.id },
        });
      } else if (mode === 'preview') {
        await onExecuteQuickAction({
          id,
          tool: 'open_hymn',
          category: 'open_files',
          payload: { hymnId: h.id },
        });
      } else {
        await onExecuteQuickAction({
          id,
          tool: 'display_hymn',
          category: 'display_hymns',
          payload: { hymnId: h.id },
        });
      }
    } else if ((hit.sourceType === 'media' || hit.sourceType === 'pptx_slide') && hit.data.media) {
      const m = hit.data.media;
      const slideIdx = hit.data.slideNumber ? Number(hit.data.slideNumber) - 1 : 0;
      if (mode === 'playlist') {
        await onExecuteQuickAction({
          id,
          tool: 'add_to_service_playlist',
          category: 'add_service_playlist',
          payload: { itemType: m.media_type === 'presentation' ? 'pptx' : m.media_type, title: hit.title, mediaId: m.id },
        });
      } else if (mode === 'preview') {
        await onExecuteQuickAction({
          id,
          tool: 'open_media_item',
          category: 'open_files',
          payload: { mediaId: m.id, slideIndex: slideIdx },
        });
      } else {
        await onExecuteQuickAction({
          id,
          tool: 'display_media',
          category: 'change_presentation',
          payload: { mediaId: m.id, slideIndex: slideIdx },
        });
      }
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5" data-testid="agent-v2-search-plans-panel">
      {/* Left: Unified Local Smart Search */}
      <div className="lg:col-span-7 bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-xl p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Search className="w-4 h-4 text-[#D6B56D]" />
            <h3 className="text-sm font-bold text-[#F8F7F2]">
              {isAr ? 'البحث الذكي الموحد (أوفلاين)' : 'Unified Local Smart Search'}
            </h3>
          </div>
          {searchRes && (
            <span className="text-[11px] font-mono-tabular text-[#AAB4C9]">
              {searchRes.totalHits} {isAr ? 'نتيجة' : 'hits'}
            </span>
          )}
        </div>

        <form onSubmit={handleUnifiedSearch} className="flex gap-2">
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={
              isAr
                ? 'ابحث في الكتاب المقدس، الترانيم، الوسائط، وشرائح الباوربوينت...'
                : 'Search Bible, hymns, media, PPTX slides, and history...'
            }
            className="flex-1 bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg px-3.5 py-2 text-xs text-[#F8F7F2] placeholder:text-[#8994AA] focus:outline-none focus:border-[#D6B56D]"
          />
          <button
            type="submit"
            disabled={searching || !searchQuery.trim()}
            className="px-4 py-2 bg-[#D6B56D] hover:bg-[#B8954E] text-slate-950 font-semibold rounded-lg text-xs disabled:opacity-40"
          >
            {searching ? (isAr ? 'بحث...' : 'Searching...') : isAr ? 'بحث' : 'Search'}
          </button>
        </form>

        {searchRes && (
          <div className="space-y-2 max-h-[420px] overflow-y-auto pe-1">
            {searchRes.hits.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#8994AA] bg-[#101A38] rounded-lg border border-[rgba(214,181,109,0.14)]">
                {isAr ? 'لم يتم العثور على نتائج مطابقة محلياً.' : 'No matching local records found.'}
              </div>
            ) : (
              searchRes.hits.map((hit) => (
                <div
                  key={hit.id}
                  className="bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg p-3 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center gap-2 text-xs font-semibold text-[#F8F7F2]">
                      <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-[#1C2B50] text-[#D6B56D]">
                        {hit.sourceType}
                      </span>
                      <span className="truncate">{hit.title}</span>
                      <span className="text-[10px] font-mono-tabular text-[#38B982]">
                        {Math.round(hit.confidence * 100)}%
                      </span>
                    </div>
                    <div className="text-[11px] text-[#AAB4C9] line-clamp-2">{hit.snippet}</div>
                  </div>

                  {hit.sourceType !== 'history' && hit.sourceType !== 'service_plan' && (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleHitAction(hit, 'preview')}
                        className="px-2.5 py-1.5 rounded bg-[#1C2B50] hover:bg-[#253866] text-[#F8F7F2] text-[11px] font-medium"
                      >
                        {isAr ? 'معاينة' : 'Preview'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleHitAction(hit, 'live')}
                        className="px-2.5 py-1.5 rounded bg-[#D6B56D] hover:bg-[#B8954E] text-slate-950 text-[11px] font-semibold inline-flex items-center gap-1"
                      >
                        <Play className="w-3 h-3" />
                        <span>{isAr ? 'عرض' : 'Live'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleHitAction(hit, 'playlist')}
                        title={isAr ? 'إضافة لقائمة الخدمة' : 'Add to playlist'}
                        className="p-1.5 rounded bg-[#1C2B50] hover:bg-[#253866] text-[#D6B56D]"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        )}
      </div>

      {/* Right: Saved Service Plans (SQLite) */}
      <div className="lg:col-span-5 bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-xl p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CalendarPlus className="w-4 h-4 text-[#D6B56D]" />
            <h3 className="text-sm font-bold text-[#F8F7F2]">
              {isAr ? 'خطط الخدمات المحفوظة' : 'Saved Service Plans'}
            </h3>
          </div>
          <span className="text-xs font-mono-tabular text-[#AAB4C9]">{plans.length}</span>
        </div>

        <form onSubmit={handleSaveCurrentPlaylist} className="space-y-2 bg-[#101A38] border border-[rgba(214,181,109,0.16)] rounded-lg p-3">
          <div className="text-[11px] text-[#AAB4C9]">
            {isAr
              ? `حفظ قائمة الخدمة الحالية (${presentationState?.servicePlaylist.length || 0} عناصر) كخطة:`
              : `Save current active playlist (${presentationState?.servicePlaylist.length || 0} items) as plan:`}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input
              type="text"
              value={planName}
              onChange={(e) => setPlanName(e.target.value)}
              placeholder={isAr ? 'اسم الخطة (مثال: اجتماع الأحد)' : 'Plan name'}
              className="bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded px-2.5 py-1.5 text-xs text-[#F8F7F2]"
            />
            <input
              type="text"
              value={planTopic}
              onChange={(e) => setPlanTopic(e.target.value)}
              placeholder={isAr ? 'موضوع الخدمة (اختياري)' : 'Topic (optional)'}
              className="bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded px-2.5 py-1.5 text-xs text-[#F8F7F2]"
            />
          </div>
          <button
            type="submit"
            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded bg-[#D6B56D] hover:bg-[#B8954E] text-slate-950 font-semibold text-xs"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{isAr ? 'حفظ خطة الاجتماع الحالية' : 'Save Current Playlist as Plan'}</span>
          </button>
        </form>

        {statusNotice && (
          <div className="flex items-center gap-2 text-xs text-[#38B982] bg-[#38B982]/10 border border-[#38B982]/30 rounded-lg px-3 py-2">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            <span>{statusNotice}</span>
          </div>
        )}

        <div className="space-y-2 max-h-[300px] overflow-y-auto pe-1">
          {plans.length === 0 ? (
            <div className="p-6 text-center text-xs text-[#8994AA] bg-[#101A38] rounded-lg">
              {isAr
                ? 'لا توجد خطط محفوظة بعد. جرب كتابة: "جهز اجتماع عن الرجاء".'
                : 'No saved plans yet. Try asking: "Prepare service on hope".'}
            </div>
          ) : (
            plans.map((p) => (
              <div
                key={p.id}
                className="bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg p-3 flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-[#F8F7F2] truncate">{p.name}</div>
                  <div className="text-[11px] text-[#8994AA] font-mono-tabular">
                    {p.items.length} {isAr ? 'عنصر' : 'cues'}
                    {p.theme_topic ? ` · ${p.theme_topic}` : ''}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleLoadPlan(p.id)}
                    className="px-2.5 py-1 rounded bg-[#1C2B50] hover:bg-[#253866] text-[#D6B56D] text-[11px] font-semibold inline-flex items-center gap-1"
                  >
                    <FolderOpen className="w-3 h-3" />
                    <span>{isAr ? 'تحميل' : 'Load'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeletePlan(p.id)}
                    className="p-1.5 rounded bg-[#1C2B50] hover:bg-[#E36B70]/20 text-[#E36B70]"
                    title={isAr ? 'حذف الخطة' : 'Delete plan'}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
