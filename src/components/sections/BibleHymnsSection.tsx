import React from 'react';
import { BookOpen, Compass, Music } from 'lucide-react';
import { BibleLibraryView } from '../BibleLibraryView';
import { HymnLibraryView } from '../HymnLibraryView';
import { UniversalHymnFinderView } from '../UniversalHymnFinderView';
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

export type BibleHymnsSubTab = 'bible' | 'hymns' | 'smartSearch';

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
  const tabs: Array<{ id: BibleHymnsSubTab; label: string; icon: typeof BookOpen }> = [
    {
      id: 'bible',
      label: lang === 'ar' ? 'الكتاب المقدس (٦٦ سفراً)' : 'Holy Bible (66 Books)',
      icon: BookOpen,
    },
    {
      id: 'hymns',
      label: lang === 'ar' ? 'مكتبة الترانيم والتعديل' : 'Hymn Library & Editor',
      icon: Music,
    },
    {
      id: 'smartSearch',
      label: lang === 'ar' ? 'البحث الذكي والأونلاين والصوتي' : 'Smart, Online & Audio Search',
      icon: Compass,
    },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-1.5 bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-xl p-1 w-fit">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              data-testid={`bible-hymns-subtab-${tab.id}`}
              onClick={() => onChangeSubTab(tab.id)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-[#D6B56D] text-slate-950 font-semibold'
                  : 'text-slate-300 hover:text-white hover:bg-[#1C2B50]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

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
    </div>
  );
};
