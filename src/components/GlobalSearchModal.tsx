import React, { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Eye,
  Film,
  Image as ImageIcon,
  ListPlus,
  MonitorPlay,
  Music,
  Presentation,
  Search,
  Volume2,
  X,
} from 'lucide-react';
import { formatBytes } from '../shared/mediaUtils';
import type {
  BibleTranslationCode,
  BibleVerse,
  Hymn,
  MediaItem,
  ServicePlaylistItem,
  UILanguage,
} from '../shared/types';

type SearchFilter = 'all' | 'bible' | 'hymns' | 'presentation' | 'image' | 'video' | 'audio';

interface GlobalSearchResultPayload {
  query: string;
  bible: BibleVerse[];
  hymns: Hymn[];
  media: MediaItem[];
}

interface GlobalSearchModalProps {
  open: boolean;
  lang: UILanguage;
  defaultTranslation: BibleTranslationCode;
  onClose: () => void;
  onPresentVerse: (verse: BibleVerse) => void;
  onPreviewVerse: (verse: BibleVerse) => void;
  onPresentHymn: (hymn: Hymn) => void;
  onPreviewHymn: (hymn: Hymn) => void;
  onPresentMedia: (item: MediaItem) => void;
  onPreviewMedia: (item: MediaItem) => void;
  onAddPlaylistCue: (cue: Omit<ServicePlaylistItem, 'id' | 'addedAt'>) => void;
}

export const GlobalSearchModal: React.FC<GlobalSearchModalProps> = ({
  open,
  lang,
  defaultTranslation,
  onClose,
  onPresentVerse,
  onPreviewVerse,
  onPresentHymn,
  onPreviewHymn,
  onPresentMedia,
  onPreviewMedia,
  onAddPlaylistCue,
}) => {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<SearchFilter>('all');
  const [translation, setTranslation] = useState<BibleTranslationCode>(defaultTranslation);
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<GlobalSearchResultPayload>({ query: '', bible: [], hymns: [], media: [] });
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setTranslation(defaultTranslation);
  }, [defaultTranslation]);

  useEffect(() => {
    if (open) {
      window.setTimeout(() => inputRef.current?.focus(), 40);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (!trimmed) {
      setData({ query: '', bible: [], hymns: [], media: [] });
      return;
    }

    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const res = await fetch(
          `/api/search/global?q=${encodeURIComponent(trimmed)}&type=${filter}&translation=${translation}`
        );
        if (res.ok) {
          setData(await res.json());
        }
      } finally {
        setLoading(false);
      }
    }, 180);

    return () => clearTimeout(timer);
  }, [open, query, filter, translation]);

  if (!open) return null;

  const filters: Array<{ id: SearchFilter; labelAr: string; labelEn: string }> = [
    { id: 'all', labelAr: 'الكل', labelEn: 'All' },
    { id: 'bible', labelAr: 'الكتاب المقدس', labelEn: 'Bible' },
    { id: 'hymns', labelAr: 'الترانيم', labelEn: 'Hymns' },
    { id: 'presentation', labelAr: 'باوربوينت', labelEn: 'PowerPoint' },
    { id: 'image', labelAr: 'صور', labelEn: 'Images' },
    { id: 'video', labelAr: 'فيديو', labelEn: 'Videos' },
    { id: 'audio', labelAr: 'صوتيات', labelEn: 'Audio' },
  ];

  const mediaIcon = (type: MediaItem['media_type']) => {
    if (type === 'presentation') return <Presentation className="w-4 h-4 text-purple-300 shrink-0" />;
    if (type === 'image') return <ImageIcon className="w-4 h-4 text-sky-400 shrink-0" />;
    if (type === 'video') return <Film className="w-4 h-4 text-amber-300 shrink-0" />;
    return <Volume2 className="w-4 h-4 text-rose-300 shrink-0" />;
  };

  const totalCount = data.bible.length + data.hymns.length + data.media.length;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-start justify-center p-4 md:p-10 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label={lang === 'ar' ? 'البحث الشامل' : 'Global Search'}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-4xl bg-[#141F3D] border border-white/15 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[85vh]"
      >
        {/* Search Input Header */}
        <div className="p-4 border-b border-[rgba(214,181,109,0.18)] space-y-3 bg-[#141F3D]">
          <div className="flex items-center gap-3">
            <Search className="w-5 h-5 text-[#D6B56D] shrink-0" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={
                lang === 'ar'
                  ? 'ابحث في الكتاب المقدس، الترانيم، عروض الباوربوينت، الصور، الفيديو، الصوتيات...'
                  : 'Search Bible verses, hymns, PowerPoint slides, images, videos, or audio...'
              }
              aria-label={lang === 'ar' ? 'حقل البحث الشامل' : 'Global Search Input'}
              className="flex-1 bg-transparent text-sm md:text-base text-slate-100 placeholder:text-slate-500 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setTranslation((tr) => (tr === 'SVD' ? 'WEB' : 'SVD'))}
              className="px-2.5 py-1 text-xs font-mono-tabular bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-md text-[#D6B56D]"
            >
              {translation}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close global search"
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {filters.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilter(f.id)}
                className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  filter === f.id
                    ? 'bg-[#D6B56D] text-slate-950 font-semibold'
                    : 'bg-[#101A38] border border-[rgba(214,181,109,0.18)] text-slate-300 hover:border-white/25'
                }`}
              >
                {lang === 'ar' ? f.labelAr : f.labelEn}
              </button>
            ))}
          </div>
        </div>

        {/* Unified Results */}
        <div className="flex-1 overflow-y-auto p-4 space-y-5">
          {!query.trim() ? (
            <div className="py-12 text-center space-y-2 text-slate-400">
              <Search className="w-8 h-8 mx-auto opacity-40" />
              <p className="text-sm">
                {lang === 'ar'
                  ? 'اكتب مرجعاً كتابياً (مثل يوحنا 3:16) أو اسم ترنيمة أو اسم ملف عرض أو وسائط.'
                  : 'Type a Bible reference (e.g. John 3:16), hymn lyric, presentation title, or media name.'}
              </p>
            </div>
          ) : loading ? (
            <div className="py-12 text-center text-sm text-slate-400">
              {lang === 'ar' ? 'جاري البحث الشامل...' : 'Searching across all libraries...'}
            </div>
          ) : totalCount === 0 ? (
            <div className="py-12 text-center text-sm text-slate-400">
              {lang === 'ar' ? 'لم يتم العثور على نتائج مطابقة.' : 'No matching items found across libraries.'}
            </div>
          ) : (
            <>
              {data.bible.length > 0 && (
                <section className="space-y-2">
                  <div className="text-xs font-semibold text-[#D6B56D] flex items-center gap-1.5">
                    <BookOpen className="w-3.5 h-3.5" />
                    <span>
                      {lang === 'ar' ? 'الكتاب المقدس' : 'Bible Verses'} ({data.bible.length})
                    </span>
                  </div>
                  <div className="space-y-2">
                    {data.bible.map((v) => (
                      <div
                        key={`gs-b-${v.translation_code}-${v.book_code}-${v.chapter}-${v.verse}`}
                        className="p-3 bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-xl flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-semibold text-[#D6B56D]">
                            {v.translation_code === 'SVD' ? v.book_name_ar : v.book_name_en} {v.chapter}:{v.verse} ({v.translation_code})
                          </div>
                          <p className="text-xs text-slate-200 line-clamp-2 mt-0.5">{v.text}</p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              onPreviewVerse(v);
                              onClose();
                            }}
                            title={lang === 'ar' ? 'معاينة' : 'Stage Preview'}
                            className="p-2 bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg text-sky-300 hover:border-sky-400/50"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onAddPlaylistCue({
                                itemType: 'bible',
                                title: `${v.translation_code === 'SVD' ? v.book_name_ar : v.book_name_en} ${v.chapter}:${v.verse}`,
                                subtitle: v.translation_code,
                                bibleRef: {
                                  translation: v.translation_code as BibleTranslationCode,
                                  bookCode: v.book_code,
                                  chapter: v.chapter,
                                  verseStart: v.verse,
                                  verseEnd: v.verse,
                                  groupSize: 1,
                                },
                              })
                            }
                            title={lang === 'ar' ? 'إضافة لبرنامج الاجتماع' : 'Add to Service'}
                            className="p-2 bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg text-[#D6B56D] hover:border-[#D6B56D]/50"
                          >
                            <ListPlus className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onPresentVerse(v);
                              onClose();
                            }}
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold bg-[#D6B56D] text-slate-950 rounded-lg hover:bg-amber-400 whitespace-nowrap"
                          >
                            <MonitorPlay className="w-3.5 h-3.5" />
                            <span>{lang === 'ar' ? 'عرض' : 'Live'}</span>
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {data.hymns.length > 0 && (
                <section className="space-y-2">
                  <div className="text-xs font-semibold text-emerald-400 flex items-center gap-1.5">
                    <Music className="w-3.5 h-3.5" />
                    <span>
                      {lang === 'ar' ? 'الترانيم' : 'Hymns'} ({data.hymns.length})
                    </span>
                  </div>
                  <div className="space-y-2">
                    {data.hymns.map((h) => (
                      <div
                        key={`gs-h-${h.id}`}
                        className="p-3 bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-xl flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-medium text-slate-100 truncate">{h.title}</div>
                          <div className="text-[11px] text-slate-400">
                            {h.language.toUpperCase()} · {h.category} · {h.slides?.length || 0}{' '}
                            {lang === 'ar' ? 'شرائح' : 'slides'}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              onPreviewHymn(h);
                              onClose();
                            }}
                            title={lang === 'ar' ? 'معاينة' : 'Stage Preview'}
                            className="p-2 bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg text-sky-300 hover:border-sky-400/50"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onAddPlaylistCue({
                                itemType: 'hymn',
                                title: h.title,
                                subtitle: h.category,
                                hymnId: h.id,
                              })
                            }
                            title={lang === 'ar' ? 'إضافة لبرنامج الاجتماع' : 'Add to Service'}
                            className="p-2 bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg text-[#D6B56D] hover:border-[#D6B56D]/50"
                          >
                            <ListPlus className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onPresentHymn(h);
                              onClose();
                            }}
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold bg-[#D6B56D] text-slate-950 rounded-lg hover:bg-amber-400 whitespace-nowrap"
                          >
                            <MonitorPlay className="w-3.5 h-3.5" />
                            <span>{lang === 'ar' ? 'عرض' : 'Live'}</span>
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {data.media.length > 0 && (
                <section className="space-y-2">
                  <div className="text-xs font-semibold text-sky-300 flex items-center gap-1.5">
                    <Presentation className="w-3.5 h-3.5" />
                    <span>
                      {lang === 'ar' ? 'العروض والوسائط' : 'Presentations & Media'} ({data.media.length})
                    </span>
                  </div>
                  <div className="space-y-2">
                    {data.media.map((m) => (
                      <div
                        key={`gs-m-${m.id}`}
                        className="p-3 bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-xl flex items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          {mediaIcon(m.media_type)}
                          <div className="min-w-0">
                            <div className="text-sm font-medium text-slate-100 truncate">{m.title}</div>
                            <div className="text-[11px] text-slate-400 tabular-nums">
                              {m.media_type.toUpperCase()} · {formatBytes(m.file_size)}
                              {m.pptx_deck ? ` · ${m.pptx_deck.slideCount} slides` : ''}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              onPreviewMedia(m);
                              onClose();
                            }}
                            title={lang === 'ar' ? 'معاينة' : 'Stage Preview'}
                            className="p-2 bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg text-sky-300 hover:border-sky-400/50"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onAddPlaylistCue({
                                itemType:
                                  m.media_type === 'presentation'
                                    ? 'pptx'
                                    : m.media_type === 'video'
                                    ? 'video'
                                    : m.media_type === 'audio'
                                    ? 'audio'
                                    : 'image',
                                title: m.title,
                                subtitle: m.category,
                                mediaId: m.id,
                              })
                            }
                            title={lang === 'ar' ? 'إضافة لبرنامج الاجتماع' : 'Add to Service'}
                            className="p-2 bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg text-[#D6B56D] hover:border-[#D6B56D]/50"
                          >
                            <ListPlus className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onPresentMedia(m);
                              onClose();
                            }}
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold bg-[#D6B56D] text-slate-950 rounded-lg hover:bg-amber-400 whitespace-nowrap"
                          >
                            <MonitorPlay className="w-3.5 h-3.5" />
                            <span>{lang === 'ar' ? 'عرض' : 'Live'}</span>
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
