import React, { useEffect, useState } from 'react';
import { Calendar, Eye, FolderOpen, History, ListPlus, MonitorPlay, Star } from 'lucide-react';
import { MediaCenterView } from '../MediaCenterView';
import { HistoryView } from '../HistoryView';
import { ChurchCalendarView } from '../ChurchCalendarView';
import type { ActiveAudioTrack } from '../media/AudioPlayerView';
import type { Hymn, MediaItem, ServicePlaylistItem, UILanguage } from '../../shared/types';

type MediaLibSubTab = 'files' | 'calendar' | 'savedHymns' | 'history';

interface MediaLibrarySectionProps {
  lang: UILanguage;
  onRefreshPresentation: () => void;
  onPreviewMedia: (item: MediaItem, slideIndex?: number) => void;
  onAddPlaylistCue: (cue: Omit<ServicePlaylistItem, 'id' | 'addedAt'>) => void;
  onReplayHistory: (item: { item_type: string; payload_json: string }) => void;
  onPresentHymn: (hymn: Hymn) => void;
  onPreviewHymn: (hymn: Hymn) => void;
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
  onRefreshPresentation,
  onPreviewMedia,
  onAddPlaylistCue,
  onReplayHistory,
  onPresentHymn,
  onPreviewHymn,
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
  const [subTab, setSubTab] = useState<MediaLibSubTab>('files');
  const [favoriteHymns, setFavoriteHymns] = useState<Hymn[]>([]);
  const [loadingFavHymns, setLoadingFavHymns] = useState(false);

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
      <div className="flex flex-wrap items-center gap-1.5 bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-xl p-1 w-fit">
        <button
          type="button"
          data-testid="media-library-subtab-files"
          onClick={() => setSubTab('files')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
            subTab === 'files'
              ? 'bg-[#D6B56D] text-slate-950 font-semibold'
              : 'text-slate-300 hover:text-white hover:bg-[#1C2B50]'
          }`}
        >
          <FolderOpen className="w-3.5 h-3.5" />
          <span>{lang === 'ar' ? 'الملفات والمجلدات والوسائط' : 'Files, Folders & Media'}</span>
        </button>

        <button
          type="button"
          data-testid="media-library-subtab-calendar"
          onClick={() => setSubTab('calendar')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
            subTab === 'calendar'
              ? 'bg-[#D6B56D] text-slate-950 font-semibold'
              : 'text-slate-300 hover:text-white hover:bg-[#1C2B50]'
          }`}
        >
          <Calendar className="w-3.5 h-3.5" />
          <span>{lang === 'ar' ? 'التقويم الكنسي' : 'Church Calendar'}</span>
        </button>

        <button
          type="button"
          data-testid="media-library-subtab-savedHymns"
          onClick={() => setSubTab('savedHymns')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
            subTab === 'savedHymns'
              ? 'bg-[#D6B56D] text-slate-950 font-semibold'
              : 'text-slate-300 hover:text-white hover:bg-[#1C2B50]'
          }`}
        >
          <Star className="w-3.5 h-3.5" />
          <span>{lang === 'ar' ? 'الترانيم المحفوظة والمفضلة' : 'Saved & Favorite Hymns'}</span>
        </button>

        <button
          type="button"
          data-testid="media-library-subtab-history"
          onClick={() => setSubTab('history')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
            subTab === 'history'
              ? 'bg-[#D6B56D] text-slate-950 font-semibold'
              : 'text-slate-300 hover:text-white hover:bg-[#1C2B50]'
          }`}
        >
          <History className="w-3.5 h-3.5" />
          <span>{lang === 'ar' ? 'سجل العروض والخدمات' : 'Service & Slide History'}</span>
        </button>
      </div>

      {subTab === 'calendar' && <ChurchCalendarView lang={lang} />}

      {subTab === 'files' && (
        <MediaCenterView
          lang={lang}
          initialTab="overview"
          onRefreshPresentation={onRefreshPresentation}
          onPreviewMedia={onPreviewMedia}
          onAddPlaylistCue={onAddPlaylistCue}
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
        <section className="bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-100">
                {lang === 'ar' ? 'الترانيم المفضلة والمحفوظة للوصول السريع' : 'Saved & Favorite Hymns'}
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                {lang === 'ar'
                  ? 'يمكنك إرسال أي ترنيمة محفوظة للمعاينة أو الشاشة المباشرة أو ترتيب الاجتماع.'
                  : 'Launch saved hymns directly to Live output, Preview, or your Service Order.'}
              </p>
            </div>
            <span className="text-xs font-mono-tabular text-slate-400">{favoriteHymns.length}</span>
          </div>

          {loadingFavHymns ? (
            <div className="py-10 text-center text-xs text-slate-400">
              {lang === 'ar' ? 'جاري التحميل...' : 'Loading saved hymns...'}
            </div>
          ) : favoriteHymns.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400">
              {lang === 'ar'
                ? 'لا توجد ترانيم مميزة بنجمة بعد. افتح مكتبة الترانيم واضغط على النجمة لتمييز الترانيم المستخدمة باستمرار.'
                : 'No starred hymns yet. Star any hymn in the Hymn Library for quick access here.'}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {favoriteHymns.map((h) => (
                <div
                  key={h.id}
                  className="p-3.5 bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-xl flex flex-col justify-between gap-3"
                >
                  <div>
                    <div className="text-sm font-semibold text-slate-100 truncate">{h.title}</div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      {h.language.toUpperCase()} · {h.category} · {h.slides?.length || 0}{' '}
                      {lang === 'ar' ? 'شرائح' : 'slides'}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 pt-2 border-t border-[rgba(214,181,109,0.18)]">
                    <button
                      type="button"
                      onClick={() => onPreviewHymn(h)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs bg-[#141F3D] border border-[rgba(214,181,109,0.18)] text-sky-300 rounded-lg"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>{lang === 'ar' ? 'معاينة' : 'Preview'}</span>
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
                      aria-label={`Add ${h.title} to service`}
                      className="p-1.5 bg-[#141F3D] border border-[rgba(214,181,109,0.18)] text-[#D6B56D] rounded-lg"
                    >
                      <ListPlus className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onPresentHymn(h)}
                      className="ms-auto inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold bg-[#D6B56D] text-slate-950 rounded-lg"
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
    </div>
  );
};
