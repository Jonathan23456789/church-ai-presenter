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
import { AnimatedModal } from './ui/MotionPrimitives';
import { QuickBiblePickerPanel } from './bible/QuickBiblePickerPanel';
import { useToast } from './ui/ToastProvider';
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
  const { pushToast } = useToast();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<SearchFilter>('all');
  const [translation, setTranslation] = useState<BibleTranslationCode>(defaultTranslation);
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<GlobalSearchResultPayload>({ query: '', bible: [], hymns: [], media: [] });
  const [browseRef, setBrowseRef] = useState<{ bookCode: string; chapter: number; verse: number } | null>(null);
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
    if (type === 'presentation') return <Presentation className="w-4 h-4 text-[var(--accent-ink)] shrink-0" />;
    if (type === 'image') return <ImageIcon className="w-4 h-4 text-[var(--accent-secondary)] shrink-0" />;
    if (type === 'video') return <Film className="w-4 h-4 text-[var(--semantic-warning)] shrink-0" />;
    return <Volume2 className="w-4 h-4 text-[var(--semantic-danger)] shrink-0" />;
  };

  const totalCount = data.bible.length + data.hymns.length + data.media.length;

  return (
    <AnimatedModal
      open={open}
      onClose={onClose}
      ariaLabel={lang === 'ar' ? 'البحث الشامل' : 'Global Search'}
      maxWidthClass="max-w-4xl"
      alignTop
    >
      <div className="flex flex-col max-h-[85vh]">
        {/* Search Input Header */}
        <div className="p-4 border-b border-[var(--border-hairline)] space-y-3 bg-[var(--bg-surface)]">
          <div className="flex items-center gap-3">
            <Search className="w-5 h-5 text-[var(--accent-ink)] shrink-0" />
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
              className="flex-1 bg-transparent text-sm md:text-base text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setTranslation((tr) => (tr === 'SVD' ? 'WEB' : 'SVD'))}
              className="px-2.5 py-1 text-xs font-mono-tabular font-semibold bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] hover:border-[var(--accent-primary)] rounded-md text-[var(--accent-ink)] transition-colors cursor-pointer"
            >
              {translation}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close global search"
              className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-subtle)] transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {filters.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => {
                  setFilter(f.id);
                  if (f.id !== 'bible') setBrowseRef(null);
                }}
                className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  filter === f.id
                    ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-fg)] font-semibold'
                    : 'bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)]'
                }`}
              >
                {lang === 'ar' ? f.labelAr : f.labelEn}
              </button>
            ))}
            <button
              type="button"
              data-testid="global-search-browse-bible-btn"
              onClick={() =>
                setBrowseRef((cur) => (cur ? null : { bookCode: 'JHN', chapter: 3, verse: 16 }))
              }
              className={`ms-auto inline-flex items-center gap-1 px-3 py-1 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                browseRef
                  ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-fg)]'
                  : 'studio-btn-secondary'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>{lang === 'ar' ? 'تصفح الكتاب المقدس' : 'Browse Bible'}</span>
            </button>
          </div>
        </div>

        {/* Unified Results */}
        <div className="flex-1 overflow-y-auto p-4 space-y-5 bg-[var(--bg-canvas)]">
          {browseRef ? (
            <QuickBiblePickerPanel
              lang={lang}
              defaultTranslation={translation}
              initialBookCode={browseRef.bookCode}
              initialChapter={browseRef.chapter}
              initialVerse={browseRef.verse}
              onPresentVerse={onPresentVerse}
              onPreviewVerse={onPreviewVerse}
              onAddPlaylistCue={onAddPlaylistCue}
              onAfterAction={onClose}
              testIdPrefix="global-bible-nav"
            />
          ) : !query.trim() ? (
            <div className="py-12 text-center space-y-2 text-[var(--text-muted)]">
              <Search className="w-8 h-8 mx-auto opacity-40" />
              <p className="text-sm text-[var(--text-secondary)]">
                {lang === 'ar'
                  ? 'اكتب مرجعاً كتابياً (مثل يوحنا 3:16) أو اسم ترنيمة أو اسم ملف عرض أو وسائط.'
                  : 'Type a Bible reference (e.g. John 3:16), hymn lyric, presentation title, or media name.'}
              </p>
            </div>
          ) : loading ? (
            <div className="py-12 text-center text-sm text-[var(--text-secondary)]">
              {lang === 'ar' ? 'جاري البحث الشامل...' : 'Searching across all libraries...'}
            </div>
          ) : totalCount === 0 ? (
            <div className="py-12 text-center text-sm text-[var(--text-secondary)]">
              {lang === 'ar' ? 'لم يتم العثور على نتائج مطابقة.' : 'No matching items found across libraries.'}
            </div>
          ) : (
            <>
              {data.bible.length > 0 && (
                <section className="space-y-2">
                  <div className="text-xs font-semibold text-[var(--accent-ink)] flex items-center gap-1.5">
                    <BookOpen className="w-3.5 h-3.5" />
                    <span>
                      {lang === 'ar' ? 'الكتاب المقدس' : 'Bible Verses'} ({data.bible.length})
                    </span>
                  </div>
                  <div className="space-y-2">
                    {data.bible.map((v) => {
                      const title = `${v.translation_code === 'SVD' ? v.book_name_ar : v.book_name_en} ${v.chapter}:${v.verse}`;
                      return (
                        <div
                          key={`gs-b-${v.translation_code}-${v.book_code}-${v.chapter}-${v.verse}`}
                          className="p-3 bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-xl flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-semibold text-[var(--accent-ink)]">
                              {title} ({v.translation_code})
                            </div>
                            <p className="text-xs text-[var(--text-secondary)] line-clamp-2 mt-0.5">{v.text}</p>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                setBrowseRef({
                                  bookCode: v.book_code,
                                  chapter: v.chapter,
                                  verse: v.verse,
                                })
                              }
                              title={lang === 'ar' ? 'تصفح الإصحاح والآيات' : 'Browse book/chapter/verses'}
                              className="px-2 py-1.5 bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-lg text-xs font-medium text-[var(--accent-ink)] hover:border-[var(--accent-primary)] transition-colors cursor-pointer"
                            >
                              {lang === 'ar' ? 'تصفح' : 'Browse'}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                onPreviewVerse(v);
                                onClose();
                              }}
                              title={lang === 'ar' ? 'معاينة' : 'Stage Preview'}
                              className="p-2 bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-lg text-[var(--semantic-success)] hover:border-[var(--semantic-success)] transition-colors cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                onAddPlaylistCue({
                                  itemType: 'bible',
                                  title,
                                  subtitle: v.translation_code,
                                  bibleRef: {
                                    translation: v.translation_code as BibleTranslationCode,
                                    bookCode: v.book_code,
                                    chapter: v.chapter,
                                    verseStart: v.verse,
                                    verseEnd: v.verse,
                                    groupSize: 1,
                                  },
                                });
                                pushToast(
                                  lang === 'ar' ? `تمت إضافة "${title}" لقائمة الخدمة` : `Added "${title}" to playlist`,
                                  'success'
                                );
                              }}
                              title={lang === 'ar' ? 'إضافة لبرنامج الاجتماع' : 'Add to Service'}
                              className="p-2 bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-lg text-[var(--accent-ink)] hover:border-[var(--accent-primary)] transition-colors cursor-pointer"
                            >
                              <ListPlus className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                onPresentVerse(v);
                                onClose();
                              }}
                              className="studio-btn-primary inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg whitespace-nowrap cursor-pointer"
                            >
                              <MonitorPlay className="w-3.5 h-3.5" />
                              <span>{lang === 'ar' ? 'عرض' : 'Live'}</span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}

              {data.hymns.length > 0 && (
                <section className="space-y-2">
                  <div className="text-xs font-semibold text-[var(--semantic-success)] flex items-center gap-1.5">
                    <Music className="w-3.5 h-3.5" />
                    <span>
                      {lang === 'ar' ? 'الترانيم' : 'Hymns'} ({data.hymns.length})
                    </span>
                  </div>
                  <div className="space-y-2">
                    {data.hymns.map((h) => (
                      <div
                        key={`gs-h-${h.id}`}
                        className="p-3 bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-xl flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-medium text-[var(--text-primary)] truncate">{h.title}</div>
                          <div className="text-[11px] text-[var(--text-muted)]">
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
                            className="p-2 bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-lg text-[var(--semantic-success)] hover:border-[var(--semantic-success)] transition-colors cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onAddPlaylistCue({
                                itemType: 'hymn',
                                title: h.title,
                                subtitle: h.category,
                                hymnId: h.id,
                              });
                              pushToast(
                                lang === 'ar' ? `تمت إضافة "${h.title}" لقائمة الخدمة` : `Added "${h.title}" to playlist`,
                                'success'
                              );
                            }}
                            title={lang === 'ar' ? 'إضافة لبرنامج الاجتماع' : 'Add to Service'}
                            className="p-2 bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-lg text-[var(--accent-ink)] hover:border-[var(--accent-primary)] transition-colors cursor-pointer"
                          >
                            <ListPlus className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onPresentHymn(h);
                              onClose();
                            }}
                            className="studio-btn-primary inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg whitespace-nowrap cursor-pointer"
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
                  <div className="text-xs font-semibold text-[var(--accent-secondary)] flex items-center gap-1.5">
                    <Presentation className="w-3.5 h-3.5" />
                    <span>
                      {lang === 'ar' ? 'العروض والوسائط' : 'Presentations & Media'} ({data.media.length})
                    </span>
                  </div>
                  <div className="space-y-2">
                    {data.media.map((m) => (
                      <div
                        key={`gs-m-${m.id}`}
                        className="p-3 bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-xl flex items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          {mediaIcon(m.media_type)}
                          <div className="min-w-0">
                            <div className="text-sm font-medium text-[var(--text-primary)] truncate">{m.title}</div>
                            <div className="text-[11px] text-[var(--text-muted)] tabular-nums">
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
                            className="p-2 bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-lg text-[var(--semantic-success)] hover:border-[var(--semantic-success)] transition-colors cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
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
                              });
                              pushToast(
                                lang === 'ar' ? `تمت إضافة "${m.title}" لقائمة الخدمة` : `Added "${m.title}" to playlist`,
                                'success'
                              );
                            }}
                            title={lang === 'ar' ? 'إضافة لبرنامج الاجتماع' : 'Add to Service'}
                            className="p-2 bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-lg text-[var(--accent-ink)] hover:border-[var(--accent-primary)] transition-colors cursor-pointer"
                          >
                            <ListPlus className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onPresentMedia(m);
                              onClose();
                            }}
                            className="studio-btn-primary inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg whitespace-nowrap cursor-pointer"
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
    </AnimatedModal>
  );
};
