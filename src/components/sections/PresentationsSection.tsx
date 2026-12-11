import React, { useState } from 'react';
import { Film, LayoutTemplate, Megaphone, Palette, Presentation } from 'lucide-react';
import { PresentationControlView } from '../PresentationControlView';
import { TransitionSettingsPanel } from '../TransitionSettingsPanel';
import { MediaCenterView } from '../MediaCenterView';
import { AnnouncementsView } from '../AnnouncementsView';
import { TemplatesStudioView } from '../TemplatesStudioView';
import type { ActiveAudioTrack } from '../media/AudioPlayerView';
import type {
  MediaItem,
  PresentationState,
  ServicePlaylistItem,
  SlideTransitionOverride,
  UILanguage,
} from '../../shared/types';

export type PresentationsSubTab = 'stage' | 'announcements' | 'templatesStudio' | 'transitions' | 'decksMedia';

interface PresentationsSectionProps {
  lang: UILanguage;
  state: PresentationState;
  subTab?: PresentationsSubTab;
  onChangeSubTab?: (tab: PresentationsSubTab) => void;
  onNext: () => void;
  onPrev: () => void;
  onUpdateControls: (updates: Record<string, unknown>) => void;
  onSetSlideTransition: (
    scope: 'live' | 'preview',
    slideIndex: number,
    override: SlideTransitionOverride | null
  ) => void;
  onClearAllSlideTransitions: (scope: 'live' | 'preview' | 'all') => void;
  onOpenProjector: () => void;
  onCloseProjector: () => void;
  onFullscreenProjector: () => void;
  onSendPreviewLive: () => void;
  onControlVideo: (cmd: {
    playing?: boolean;
    seekToSec?: number;
    volume?: number;
    muted?: boolean;
    loop?: boolean;
  }) => void;
  onPresentCustom: (slide: { title: string; subtitle?: string; body: string; secondaryBody?: string }) => void;
  onPreviewCustom: (slide: { title: string; subtitle?: string; body: string; secondaryBody?: string }) => void;
  onAddPlaylistCue: (cue: Omit<ServicePlaylistItem, 'id' | 'addedAt'>) => void;
  onRefreshPresentation: () => void;
  onPreviewMedia: (item: MediaItem, slideIndex?: number) => void;
  // Shared persistent audio state for MediaCenterView audio projection tab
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

export const PresentationsSection: React.FC<PresentationsSectionProps> = ({
  lang,
  state,
  subTab: externalSubTab,
  onChangeSubTab,
  onNext,
  onPrev,
  onUpdateControls,
  onSetSlideTransition,
  onClearAllSlideTransitions,
  onOpenProjector,
  onCloseProjector,
  onFullscreenProjector,
  onSendPreviewLive,
  onControlVideo,
  onPresentCustom,
  onPreviewCustom,
  onAddPlaylistCue,
  onRefreshPresentation,
  onPreviewMedia,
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
  const [internalSubTab, setInternalSubTab] = useState<PresentationsSubTab>('stage');
  const activeSubTab = externalSubTab ?? internalSubTab;
  const setSubTab = (t: PresentationsSubTab) => {
    setInternalSubTab(t);
    onChangeSubTab?.(t);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-1.5 bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-xl p-1 w-fit">
        <button
          type="button"
          data-testid="presentations-subtab-stage"
          onClick={() => setSubTab('stage')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
            activeSubTab === 'stage'
              ? 'bg-[#D6B56D] text-slate-950 font-semibold'
              : 'text-slate-300 hover:text-white hover:bg-[#1C2B50]'
          }`}
        >
          <Palette className="w-3.5 h-3.5" />
          <span>{lang === 'ar' ? 'القوالب والخلفيات والشرائح المخصصة' : 'Themes, Backgrounds & Custom Slides'}</span>
        </button>

        <button
          type="button"
          data-testid="presentations-subtab-announcements"
          onClick={() => setSubTab('announcements')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
            activeSubTab === 'announcements'
              ? 'bg-[#D6B56D] text-slate-950 font-semibold'
              : 'text-slate-300 hover:text-white hover:bg-[#1C2B50]'
          }`}
        >
          <Megaphone className="w-3.5 h-3.5" />
          <span>{lang === 'ar' ? 'الإعلانات الكنسية' : 'Announcements'}</span>
        </button>

        <button
          type="button"
          data-testid="presentations-subtab-templatesStudio"
          onClick={() => setSubTab('templatesStudio')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
            activeSubTab === 'templatesStudio'
              ? 'bg-[#D6B56D] text-slate-950 font-semibold'
              : 'text-slate-300 hover:text-white hover:bg-[#1C2B50]'
          }`}
        >
          <LayoutTemplate className="w-3.5 h-3.5" />
          <span>{lang === 'ar' ? 'استوديو القوالب' : 'Templates Studio'}</span>
        </button>

        <button
          type="button"
          data-testid="presentations-subtab-transitions"
          onClick={() => setSubTab('transitions')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
            activeSubTab === 'transitions'
              ? 'bg-[#D6B56D] text-slate-950 font-semibold'
              : 'text-slate-300 hover:text-white hover:bg-[#1C2B50]'
          }`}
        >
          <Film className="w-3.5 h-3.5" />
          <span>{lang === 'ar' ? 'الانتقالات السينمائية (20)' : 'Slide Transitions (20)'}</span>
        </button>

        <button
          type="button"
          data-testid="presentations-subtab-decksMedia"
          onClick={() => setSubTab('decksMedia')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
            activeSubTab === 'decksMedia'
              ? 'bg-[#D6B56D] text-slate-950 font-semibold'
              : 'text-slate-300 hover:text-white hover:bg-[#1C2B50]'
          }`}
        >
          <Presentation className="w-3.5 h-3.5" />
          <span>{lang === 'ar' ? 'عروض PPTX و PDF والوسائط' : 'PowerPoint, PDF & Media'}</span>
        </button>
      </div>

      {activeSubTab === 'stage' ? (
        <PresentationControlView
          lang={lang}
          state={state}
          onNext={onNext}
          onPrev={onPrev}
          onUpdateControls={onUpdateControls}
          onOpenProjector={onOpenProjector}
          onCloseProjector={onCloseProjector}
          onFullscreenProjector={onFullscreenProjector}
          onSendPreviewLive={onSendPreviewLive}
          onControlVideo={onControlVideo}
          onPresentCustom={onPresentCustom}
          onPreviewCustom={onPreviewCustom}
          onAddPlaylistCue={onAddPlaylistCue}
          onOpenTransitionGallery={() => setSubTab('transitions')}
        />
      ) : activeSubTab === 'announcements' ? (
        <AnnouncementsView
          lang={lang}
          theme={state.theme}
          onRefreshPresentation={onRefreshPresentation}
          onAddPlaylistCue={onAddPlaylistCue}
        />
      ) : activeSubTab === 'templatesStudio' ? (
        <TemplatesStudioView
          lang={lang}
          liveTheme={state.theme}
          onRefreshPresentation={onRefreshPresentation}
        />
      ) : activeSubTab === 'transitions' ? (
        <TransitionSettingsPanel
          lang={lang}
          state={state}
          onUpdateControls={onUpdateControls}
          onSetSlideTransition={onSetSlideTransition}
          onClearAllSlideTransitions={onClearAllSlideTransitions}
        />
      ) : (
        <MediaCenterView
          lang={lang}
          initialTab="presentation"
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
    </div>
  );
};
