import React, { useState } from 'react';
import { Film, Globe, LayoutTemplate, Megaphone, Palette, Presentation, Users } from 'lucide-react';
import { PresentationControlView } from '../PresentationControlView';
import { TransitionSettingsPanel } from '../TransitionSettingsPanel';
import { MediaCenterView } from '../MediaCenterView';
import { AnnouncementsView } from '../AnnouncementsView';
import { TemplatesStudioView } from '../TemplatesStudioView';
import { CongregationPanel } from '../CongregationPanel';
import { ConnectPublishPanel } from '../ConnectPublishPanel';
import { AnimatedTabBar, SectionTransition } from '../ui/MotionPrimitives';
import type { ActiveAudioTrack } from '../media/AudioPlayerView';
import type {
  MediaItem,
  PresentationState,
  ServicePlaylistItem,
  SlideTransitionOverride,
  UILanguage,
} from '../../shared/types';

export type PresentationsSubTab = 'stage' | 'announcements' | 'interaction' | 'connect' | 'templatesStudio' | 'transitions' | 'decksMedia';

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
      <AnimatedTabBar
        layoutId="churchly-presentations-tabs"
        activeId={activeSubTab}
        onChange={setSubTab}
        tabs={[
          {
            id: 'stage',
            testId: 'presentations-subtab-stage',
            icon: Palette,
            label: lang === 'ar' ? 'القوالب والخلفيات والشرائح المخصصة' : 'Themes, Backgrounds & Custom Slides',
          },
          {
            id: 'announcements',
            testId: 'presentations-subtab-announcements',
            icon: Megaphone,
            label: lang === 'ar' ? 'الإعلانات الكنسية' : 'Announcements',
          },
          {
            id: 'interaction',
            testId: 'presentations-subtab-interaction',
            icon: Users,
            label: lang === 'ar' ? 'تفاعل الجماعة والمنصة' : 'Audience & Stage',
          },
          {
            id: 'connect',
            testId: 'presentations-subtab-connect',
            icon: Globe,
            label: lang === 'ar' ? 'نشر Churchly Connect' : 'Churchly Connect',
          },
          {
            id: 'templatesStudio',
            testId: 'presentations-subtab-templatesStudio',
            icon: LayoutTemplate,
            label: lang === 'ar' ? 'استوديو القوالب' : 'Templates Studio',
          },
          {
            id: 'transitions',
            testId: 'presentations-subtab-transitions',
            icon: Film,
            label: lang === 'ar' ? 'الانتقالات السينمائية (20)' : 'Slide Transitions (20)',
          },
          {
            id: 'decksMedia',
            testId: 'presentations-subtab-decksMedia',
            icon: Presentation,
            label: lang === 'ar' ? 'عروض PPTX و PDF والوسائط' : 'PowerPoint, PDF & Media',
          },
        ]}
      />

      <SectionTransition transitionKey={activeSubTab}>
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
        ) : activeSubTab === 'interaction' ? (
          <CongregationPanel lang={lang} />
        ) : activeSubTab === 'connect' ? (
          <ConnectPublishPanel lang={lang} />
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
      </SectionTransition>
    </div>
  );
};

