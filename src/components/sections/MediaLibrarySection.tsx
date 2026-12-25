import React, { useEffect, useState } from 'react';
import {
  Calendar,
  Eye,
  FolderOpen,
  History,
  LayoutTemplate,
  ListChecks,
  ListPlus,
  Megaphone,
  MonitorPlay,
  Music,
  Sliders,
  Star,
} from 'lucide-react';
import { openStageWindow } from '../../hooks/usePresentationSync';
import { MediaCenterView } from '../MediaCenterView';
import { MediaToolsPanel } from '../media/MediaToolsPanel';
import { ServicePlannerView } from '../ServicePlannerView';
import { HistoryView } from '../HistoryView';
import { ChurchCalendarView } from '../ChurchCalendarView';
import { AnimatedTabBar, SectionTransition } from '../ui/MotionPrimitives';
import { useToast } from '../ui/ToastProvider';
import type { ActiveAudioTrack } from '../media/AudioPlayerView';
import type { Hymn, MediaItem, ServicePlaylistItem, UILanguage } from '../../shared/types';

export type MediaLibSubTab = 'files' | 'tools' | 'planner' | 'calendar' | 'savedHymns' | 'history';

interface MediaLibrarySectionProps {
  lang: UILanguage;
  subTab?: MediaLibSubTab;
  onChangeSubTab?: (tab: MediaLibSubTab) => void;
  onRefreshPresentation: () => void;
  onPreviewMedia: (item: MediaItem, slideIndex?: number) => void;
  onAddPlaylistCue: (cue: Omit<ServicePlaylistItem, 'id' | 'addedAt'>) => void;
  onReplayHistory: (item: { item_type: string; payload_json: string }) => void;
  onPresentHymn: (hymn: Hymn) => void;
  onPreviewHymn: (hymn: Hymn) => void;
  onOpenPresentationsTab?: (tab: 'announcements' | 'templatesStudio') => void;
  onOpenHymnsTab?: () => void;
  // Background audio props
  activeAudioTrack: ActiveAudioTrack | null;
  audioPlaying: boolean;
  audioTime: number;
  audioDuration: number;
  audioVolume: number;
  audioMuted: boolean;
  audioRate: number;
  audioRepeat: 'off' | 'all' | 'one';
  audioShuffle: boolean;
  recentlyPlayedAudioKeys: string[];
  onPlayAudioTrack: (track: ActiveAudioTrack, queue: ActiveAudioTrack[]) => void;
  onToggleAudioPlay: () => void;
  onSeekAudio: (sec: number) => void;
  onVolumeAudio: (val: number) => void;
  onToggleAudioMute: () => void;
  onRateAudio: (rate: number) => void;
  onCycleAudioRepeat: () => void;
  onToggleAudioShuffle: () => void;
  onNextAudio: () => void;
  onPrevAudio: () => void;
}

export const MediaLibrarySection: React.FC<MediaLibrarySectionProps> = ({
  lang,
  subTab: controlledSubTab,
  onChangeSubTab,
  onRefreshPresentation,
  onPreviewMedia,
  onAddPlaylistCue,
  onReplayHistory,
  onPresentHymn,
  onPreviewHymn,
  onOpenPresentationsTab,
  onOpenHymnsTab,
  activeAudioTrack,
  audioPlaying,
  audioTime,
  audioDuration,
  audioVolume,
  audioMuted,
  audioRate,
  audioRepeat,
  audioShuffle,
  recentlyPlayedAudioKeys,
  onPlayAudioTrack,
  onToggleAudioPlay,
  onSeekAudio,
  onVolumeAudio,
  onToggleAudioMute,
  onRateAudio,
  onCycleAudioRepeat,
  onToggleAudioShuffle,
  onNextAudio,
  onPrevAudio,
}) => {
  const { pushToast } = useToast();
  const [internalSubTab, setInternalSubTab] = useState<MediaLibSubTab>('files');
  const subTab = controlledSubTab ?? internalSubTab;
  const setSubTab = onChangeSubTab ?? setInternalSubTab;

  const [favoriteHymns, setFavoriteHymns] = useState<Hymn[]>([]);
  const [loadingFavHymns, setLoadingFavHymns] = useState(false);
  const [selectedToolsMediaId, setSelectedToolsMediaId] = useState<number | undefined>(undefined);

  const loadFavoriteHymns = () => {
    setLoadingFavHymns(true);
    fetch('/api/hymns?favoriteOnly=true')
      .then((r) => (r.ok ? r.json() : []))
      .then((data) => {
        const list = Array.isArray(data) ? data : Array.isArray(data?.hymns) ? data.hymns : [];
        setFavoriteHymns(list);
      })
      .catch(() => setFavoriteHymns([]))
      .finally(() => setLoadingFavHymns(false));
  };

  useEffect(() => {
    if (subTab !== 'savedHymns') return;
    loadFavoriteHymns();
  }, [subTab]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <AnimatedTabBar
          layoutId="churchly-media-library-tabs"
          activeId={subTab}
          onChange={setSubTab}
          tabs={[
            {
              id: 'files',
              testId: 'media-library-subtab-files',
              icon: FolderOpen,
              label: lang === 'ar' ? 'الملفات والوسائط' : 'Media & Files',
            },
            {
              id: 'tools',
              testId: 'media-library-subtab-tools',
              icon: Sliders,
              label: lang === 'ar' ? 'أدوات التحرير والإصدارات' : 'Editor & Tools',
            },
            {
              id: 'planner',
              testId: 'media-library-subtab-planner',
              icon: ListChecks,
              label: lang === 'ar' ? 'مخطط الخدمة' : 'Service Planner',
            },
            {
              id: 'calendar',
              testId: 'media-library-subtab-calendar',
              icon: Calendar,
              label: lang === 'ar' ? 'التقويم والمناسبات' : 'Calendar & Events',
            },
            {
              id: 'savedHymns',
              testId: 'media-library-subtab-savedHymns',
              icon: Star,
              label: lang === 'ar' ? 'الترانيم المحفوظة' : 'Saved Hymns',
            },
            {
              id: 'history',
              testId: 'media-library-subtab-history',
              icon: History,
              label: lang === 'ar' ? 'سجل الخدمات' : 'History',
            },
          ]}
        />

        {(onOpenPresentationsTab || onOpenHymnsTab) && (
          <div className="flex flex-wrap items-center gap-2">
            {onOpenHymnsTab && (
              <button
                type="button"
                data-testid="library-shortcut-hymns"
                onClick={onOpenHymnsTab}
                className="studio-btn-secondary inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium min-h-[40px] cursor-pointer"
              >
                <Music className="w-3.5 h-3.5 text-[var(--accent-ink)]" />
                <span>{lang === 'ar' ? 'الترانيم' : 'Hymns'}</span>
              </button>
            )}
            {onOpenPresentationsTab && (
              <>
                <button
                  type="button"
                  data-testid="library-shortcut-templates"
                  onClick={() => onOpenPresentationsTab('templatesStudio')}
                  className="studio-btn-secondary inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium min-h-[40px] cursor-pointer"
                >
                  <LayoutTemplate className="w-3.5 h-3.5 text-[var(--accent-ink)]" />
                  <span>{lang === 'ar' ? 'القوالب' : 'Templates'}</span>
                </button>
                <button
                  type="button"
                  data-testid="library-shortcut-announcements"
                  onClick={() => onOpenPresentationsTab('announcements')}
                  className="studio-btn-secondary inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium min-h-[40px] cursor-pointer"
                >
                  <Megaphone className="w-3.5 h-3.5 text-[var(--accent-ink)]" />
                  <span>{lang === 'ar' ? 'الإعلانات' : 'Announcements'}</span>
                </button>
              </>
            )}
          </div>
        )}
      </div>

      <SectionTransition transitionKey={subTab}>
        {subTab === 'planner' && (
          <ServicePlannerView
            lang={lang}
            onRefreshPresentation={onRefreshPresentation}
            onOpenStageDisplay={() => openStageWindow()}
          />
        )}

        {subTab === 'calendar' && <ChurchCalendarView lang={lang} />}

        {subTab === 'tools' && (
          <MediaToolsPanel
            lang={lang}
            initialMediaId={selectedToolsMediaId}
            onRefreshPresentation={onRefreshPresentation}
          />
        )}

        {subTab === 'files' && (
          <MediaCenterView
            lang={lang}
            initialTab="overview"
            onRefreshPresentation={onRefreshPresentation}
            onPreviewMedia={onPreviewMedia}
            onAddPlaylistCue={onAddPlaylistCue}
            onOpenMediaTools={(mediaId) => {
              setSelectedToolsMediaId(mediaId);
              setSubTab('tools');
            }}
            activeAudioTrack={activeAudioTrack}
            audioPlaying={audioPlaying}
            audioTime={audioTime}
            audioDuration={audioDuration}
            audioVolume={audioVolume}
            audioMuted={audioMuted}
            audioRate={audioRate}
            audioRepeat={audioRepeat}
            audioShuffle={audioShuffle}
            recentlyPlayedAudioKeys={recentlyPlayedAudioKeys}
            onPlayAudioTrack={onPlayAudioTrack}
            onToggleAudioPlay={onToggleAudioPlay}
            onSeekAudio={onSeekAudio}
            onVolumeAudio={onVolumeAudio}
            onToggleAudioMute={onToggleAudioMute}
            onRateAudio={onRateAudio}
            onCycleAudioRepeat={onCycleAudioRepeat}
            onToggleAudioShuffle={onToggleAudioShuffle}
            onNextAudio={onNextAudio}
            onPrevAudio={onPrevAudio}
          />
        )}

        {subTab === 'savedHymns' && (
          <section className="studio-surface rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-[var(--text-primary)]">
                  {lang === 'ar' ? 'الترانيم المفضلة والمحفوظة للوصول السريع' : 'Saved & Favorite Hymns'}
                </h2>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                  {lang === 'ar'
                    ? 'يمكنك إرسال أي ترنيمة محفوظة للمعاينة أو الشاشة المباشرة أو ترتيب الاجتماع.'
                    : 'Launch saved hymns directly to Live output, Preview, or your Service Order.'}
                </p>
              </div>
              <span className="text-xs font-mono-tabular px-2 py-0.5 rounded-md bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] text-[var(--text-secondary)]">
                {favoriteHymns.length}
              </span>
            </div>

            {loadingFavHymns ? (
              <div className="py-10 text-center text-xs text-[var(--text-muted)]">
                {lang === 'ar' ? 'جاري التحميل...' : 'Loading saved hymns...'}
              </div>
            ) : favoriteHymns.length === 0 ? (
              <div className="py-10 text-center text-xs text-[var(--text-muted)]">
                {lang === 'ar'
                  ? 'لا توجد ترانيم مميزة بنجمة بعد. افتح مكتبة الترانيم واضغط على النجمة لتمييز الترانيم المستخدمة باستمرار.'
                  : 'No starred hymns yet. Star any hymn in the Hymn Library for quick access here.'}
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {favoriteHymns.map((h) => (
                  <div
                    key={h.id}
                    className="p-3.5 bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] hover:border-[var(--border-strong)] transition-colors rounded-xl flex flex-col justify-between gap-3"
                  >
                    <div>
                      <div className="text-sm font-semibold text-[var(--text-primary)] truncate">{h.title}</div>
                      <div className="text-[11px] text-[var(--text-secondary)] mt-0.5 font-mono-tabular">
                        {h.language.toUpperCase()} · {h.category} · {h.slides?.length || 0}{' '}
                        {lang === 'ar' ? 'شرائح' : 'slides'}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 pt-2 border-t border-[var(--border-hairline)]">
                      <button
                        type="button"
                        onClick={() => onPreviewHymn(h)}
                        className="studio-btn-secondary inline-flex items-center gap-1 px-2.5 py-2 min-h-[40px] text-xs text-[var(--accent-secondary)] rounded-lg cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>{lang === 'ar' ? 'معاينة' : 'Preview'}</span>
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
                            lang === 'ar' ? `تمت إضافة "${h.title}" إلى قائمة الخدمة` : `Added "${h.title}" to Service Order`
                          );
                        }}
                        aria-label={`Add ${h.title} to service`}
                        className="studio-btn-secondary p-2 min-h-[40px] text-[var(--accent-ink)] rounded-lg cursor-pointer"
                      >
                        <ListPlus className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onPresentHymn(h)}
                        className="studio-btn-primary ms-auto inline-flex items-center gap-1 px-3 py-2 min-h-[40px] text-xs rounded-lg cursor-pointer"
                      >
                        <MonitorPlay className="w-3.5 h-3.5" />
                        <span>{lang === 'ar' ? 'عرض' : 'Live'}</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {subTab === 'history' && <HistoryView lang={lang} onReplay={onReplayHistory} />}
      </SectionTransition>
    </div>
  );
};
