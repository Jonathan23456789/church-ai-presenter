import React from 'react';
import { BookOpen, Compass, Music, StickyNote } from 'lucide-react';
import { BibleLibraryView } from '../BibleLibraryView';
import { HymnLibraryView } from '../HymnLibraryView';
import { UniversalHymnFinderView } from '../UniversalHymnFinderView';
import { NotesLibraryCard } from '../bible/NotesLibraryCard';
import { BibleHighlightsAndCollections } from '../bible/BibleHighlightsAndCollections';
import { AnimatedTabBar, SectionTransition, type TabOption } from '../ui/MotionPrimitives';
import type {
  BibleTranslationCode,
  BibleVerse,
  Hymn,
  PresentationState,
  ProviderStatusInfo,
  ServicePlaylistItem,
  UILanguage,
  UniversalSearchResponse,
} from '../../shared/types';

export type BibleHymnsSubTab = 'bible' | 'hymns' | 'smartSearch' | 'notes';

interface BibleHymnsSectionProps {
  lang: UILanguage;
  subTab: BibleHymnsSubTab;
  onChangeSubTab: (tab: BibleHymnsSubTab) => void;
  state: PresentationState;
  defaultTranslation: BibleTranslationCode;
  providerStatuses: Record<string, ProviderStatusInfo>;
  liveUniversalSearch: UniversalSearchResponse | null;
  onPresentVerses: (verses: BibleVerse[], translation: BibleTranslationCode, groupSize: number) => void;
  onPreviewVerses: (verses: BibleVerse[], translation: BibleTranslationCode, groupSize: number) => void;
  onPresentHymn: (hymn: Hymn, slideIndex?: number) => void;
  onPreviewHymn: (hymn: Hymn, slideIndex?: number) => void;
  onAddPlaylistCue: (cue: Omit<ServicePlaylistItem, 'id' | 'addedAt'>) => void;
  onRefreshState: () => void;
}

export const BibleHymnsSection: React.FC<BibleHymnsSectionProps> = ({
  lang,
  subTab,
  onChangeSubTab,
  state,
  defaultTranslation,
  providerStatuses,
  liveUniversalSearch,
  onPresentVerses,
  onPreviewVerses,
  onPresentHymn,
  onPreviewHymn,
  onAddPlaylistCue,
  onRefreshState,
}) => {
  const tabs: Array<TabOption<BibleHymnsSubTab>> = [
    {
      id: 'bible',
      label: lang === 'ar' ? 'الكتاب المقدس (٦٦ سفراً)' : 'Holy Bible (66 Books)',
      icon: BookOpen,
      testId: 'bible-hymns-subtab-bible',
    },
    {
      id: 'hymns',
      label: lang === 'ar' ? 'مكتبة الترانيم والتعديل' : 'Hymn Library & Editor',
      icon: Music,
      testId: 'bible-hymns-subtab-hymns',
    },
    {
      id: 'smartSearch',
      label: lang === 'ar' ? 'البحث الذكي والأونلاين والصوتي' : 'Smart, Online & Audio Search',
      icon: Compass,
      testId: 'bible-hymns-subtab-smartSearch',
    },
    {
      id: 'notes',
      label: lang === 'ar' ? 'الملاحظات والتحقق من الشاهد' : 'Notes & Ref Validator',
      icon: StickyNote,
      testId: 'bible-hymns-subtab-notes',
    },
  ];

  return (
    <div className="space-y-5">
      <AnimatedTabBar
        layoutId="churchly-bible-hymns-tabs"
        tabs={tabs}
        activeId={subTab}
        onChange={onChangeSubTab}
      />

      <SectionTransition transitionKey={subTab}>
        {subTab === 'bible' && (
          <BibleLibraryView
            lang={lang}
            defaultTranslation={defaultTranslation}
            onPresentVerses={onPresentVerses}
            onPreviewVerses={onPreviewVerses}
            onAddPlaylistCue={onAddPlaylistCue}
            onRefreshState={onRefreshState}
          />
        )}

        {subTab === 'hymns' && (
          <HymnLibraryView
            lang={lang}
            state={state}
            onPresentHymn={onPresentHymn}
            onPreviewHymn={onPreviewHymn}
            onAddPlaylistCue={onAddPlaylistCue}
            onRefreshPresentation={onRefreshState}
          />
        )}

        {subTab === 'smartSearch' && (
          <UniversalHymnFinderView
            lang={lang}
            providerStatuses={providerStatuses}
            liveUniversalSearch={liveUniversalSearch}
            onRefreshState={onRefreshState}
            onOpenHymnLibrary={() => onChangeSubTab('hymns')}
          />
        )}

        {subTab === 'notes' && (
          <>
            <NotesLibraryCard lang={lang} />
            <BibleHighlightsAndCollections lang={lang} />
          </>
        )}
      </SectionTransition>
    </div>
  );
};
