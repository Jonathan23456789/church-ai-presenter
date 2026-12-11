// © 2026 Jonathan. All Rights Reserved.
import { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  FolderOpen,
  Globe,
  LayoutDashboard,
  Menu,
  Monitor,
  Music,
  Pause,
  Play,
  Presentation,
  Search,
  Settings,
  SkipBack,
  SkipForward,
  X,
  Zap,
} from 'lucide-react';
import {
  closeProjectorWindow,
  openProjectorWindow,
  requestProjectorFullscreen,
  usePresentationSync,
  type DetectedDisplayInfo,
} from './hooks/usePresentationSync';
import { useT } from './i18n';
import { GlobalSearchModal } from './components/GlobalSearchModal';
import {
  LiveControlSection,
  type LiveSubTab,
} from './components/sections/LiveControlSection';
import {
  BibleHymnsSection,
  type BibleHymnsSubTab,
} from './components/sections/BibleHymnsSection';
import {
  PresentationsSection,
  type PresentationsSubTab,
} from './components/sections/PresentationsSection';
import { MediaLibrarySection } from './components/sections/MediaLibrarySection';
import { SettingsManagementSection } from './components/sections/SettingsManagementSection';
import type { ActiveAudioTrack } from './components/media/AudioPlayerView';
import { ProjectorPage } from './pages/ProjectorPage';
import { MobileRemotePage } from './pages/MobileRemotePage';
import { StageDisplayPage } from './pages/StageDisplayPage';
import { formatDurationClock } from './shared/mediaUtils';
import type {
  AIMode,
  BibleTranslationCode,
  BibleVerse,
  DisplayConfig,
  Hymn,
  MediaItem,
  ServicePlaylistItem,
  SlideTransitionOverride,
  UILanguage,
} from './shared/types';

type MainSectionKey = 'live' | 'bibleHymns' | 'presentations' | 'mediaLibrary' | 'settings';

export default function App() {
  const pathname = window.location.pathname;
  if (pathname === '/present') {
    return <ProjectorPage />;
  }
  if (pathname === '/remote') {
    return <MobileRemotePage />;
  }
  if (pathname === '/stage') {
    return <StageDisplayPage />;
  }

  return <OperatorConsole />;
}

function OperatorConsole() {
  const {
    state,
    connected,
    sendWs,
    sendProjectorCommand,
    refresh,
    providerStatuses,
    liveUniversalSearch,
    aiStatus,
  } = usePresentationSync('operator');

  const [activeSection, setActiveSection] = useState<MainSectionKey>('live');
  const [liveSubTab, setLiveSubTab] = useState<LiveSubTab>('console');
  const [bibleHymnsSubTab, setBibleHymnsSubTab] = useState<BibleHymnsSubTab>('bible');
  const [presentationsSubTab, setPresentationsSubTab] = useState<PresentationsSubTab>('stage');
  const [globalSearchOpen, setGlobalSearchOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [lang, setLang] = useState<UILanguage>('ar');
  const [defaultTranslation, setDefaultTranslation] = useState<BibleTranslationCode>('SVD');
  const [aiMode, setAiMode] = useState<AIMode>('hybrid');
  const [storeTranscripts, setStoreTranscripts] = useState(false);

  // Persistent background audio playback state across sections
  const bgAudioRef = useRef<HTMLAudioElement | null>(null);
  const [activeAudioTrack, setActiveAudioTrack] = useState<ActiveAudioTrack | null>(null);
  const [audioQueue, setAudioQueue] = useState<ActiveAudioTrack[]>([]);
  const [audioPlaying, setAudioPlaying] = useState(false);
  const [audioTime, setAudioTime] = useState(0);
  const [audioDuration, setAudioDuration] = useState(0);
  const [audioVolume, setAudioVolume] = useState(1);
  const [audioMuted, setAudioMuted] = useState(false);
  const [audioRate, setAudioRate] = useState(1);
  const [audioRepeat, setAudioRepeat] = useState<'off' | 'all' | 'one'>('off');
  const [audioShuffle, setAudioShuffle] = useState(false);
  const [recentlyPlayedAudioKeys, setRecentlyPlayedAudioKeys] = useState<string[]>([]);

  const t = useT(lang);

  // Ctrl+K / Cmd+K shortcut for Global Search
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setGlobalSearchOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const playAudioTrack = (track: ActiveAudioTrack, queue: ActiveAudioTrack[]) => {
    setActiveAudioTrack(track);
    setAudioQueue(queue.length > 0 ? queue : [track]);
    setRecentlyPlayedAudioKeys((prev) => [track.key, ...prev.filter((k) => k !== track.key)].slice(0, 12));
    window.setTimeout(() => {
      if (bgAudioRef.current) {
        bgAudioRef.current.volume = audioVolume;
        bgAudioRef.current.muted = audioMuted;
        bgAudioRef.current.playbackRate = audioRate;
        bgAudioRef.current.play().catch(() => {});
      }
    }, 50);
  };

  const toggleAudioPlay = () => {
    const a = bgAudioRef.current;
    if (!a || !activeAudioTrack) return;
    if (a.paused) a.play().catch(() => {});
    else a.pause();
  };

  const stepAudioQueue = (delta: 1 | -1) => {
    if (!activeAudioTrack || audioQueue.length === 0) return;
    if (audioShuffle && audioQueue.length > 1) {
      const candidates = audioQueue.filter((q) => q.key !== activeAudioTrack.key);
      const next = candidates[Math.floor(Math.random() * candidates.length)] || audioQueue[0];
      playAudioTrack(next, audioQueue);
      return;
    }
    const idx = audioQueue.findIndex((q) => q.key === activeAudioTrack.key);
    const nextIdx = (idx + delta + audioQueue.length) % audioQueue.length;
    playAudioTrack(audioQueue[nextIdx], audioQueue);
  };

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  }, [lang]);

  useEffect(() => {
    fetch('/api/settings')
      .then((r) => r.json())
      .then((s: Record<string, string>) => {
        if (s.ui_language === 'en' || s.ui_language === 'ar') setLang(s.ui_language);
        if (s.default_translation === 'WEB' || s.default_translation === 'SVD') {
          setDefaultTranslation(s.default_translation);
        }
        if (s.ai_mode === 'hybrid' || s.ai_mode === 'gemini' || s.ai_mode === 'offline') {
          setAiMode(s.ai_mode);
        }
        setStoreTranscripts(s.privacy_store_transcripts === 'true');
      })
      .catch(() => {});
  }, []);

  const persistSetting = async (updates: Record<string, string | boolean>) => {
    await fetch('/api/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updates),
    });
  };

  const handleOpenProjector = (
    channel: 'primary' | 'secondary' = 'primary',
    display?: DetectedDisplayInfo | null
  ) => {
    openProjectorWindow({
      channel,
      display: display || undefined,
    });
  };

  const handleCloseProjector = (channel: 'primary' | 'secondary' | 'all' = 'all') => {
    closeProjectorWindow(
      (cmd) => {
        sendProjectorCommand(cmd);
      },
      channel
    );
  };

  const handleFullscreenProjector = (channel: 'primary' | 'secondary' = 'primary') => {
    requestProjectorFullscreen(
      (cmd) => {
        sendProjectorCommand(cmd);
      },
      channel
    );
  };

  const handleControlVideo = async (cmd: {
    playing?: boolean;
    seekToSec?: number;
    volume?: number;
    muted?: boolean;
    loop?: boolean;
  }) => {
    sendWs('video:control', cmd);
    await fetch('/api/presentation/video/control', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cmd),
    });
    refresh();
  };

  const handlePresentVerses = async (
    verses: BibleVerse[],
    translation: BibleTranslationCode,
    groupSize = 1
  ) => {
    if (verses.length === 0) return;
    await fetch('/api/presentation/bible', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        translation,
        bookCode: verses[0].book_code,
        chapter: verses[0].chapter,
        verseStart: verses[0].verse,
        verseEnd: verses[verses.length - 1].verse,
        groupSize,
      }),
    });
    refresh();
  };

  const handlePreviewVerses = async (
    verses: BibleVerse[],
    translation: BibleTranslationCode,
    groupSize = 1
  ) => {
    if (verses.length === 0) return;
    await fetch('/api/presentation/preview/bible', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        translation,
        bookCode: verses[0].book_code,
        chapter: verses[0].chapter,
        verseStart: verses[0].verse,
        verseEnd: verses[verses.length - 1].verse,
        groupSize,
      }),
    });
    refresh();
  };

  const handlePresentHymn = async (hymn: Hymn, slideIndex = 0) => {
    await fetch('/api/presentation/hymn', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ hymnId: hymn.id, slideIndex }),
    });
    refresh();
  };

  const handlePreviewHymn = async (hymn: Hymn, slideIndex = 0) => {
    await fetch('/api/presentation/preview/hymn', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ hymnId: hymn.id, slideIndex }),
    });
    refresh();
  };

  const handlePresentMedia = async (item: MediaItem, slideIndex = 0) => {
    await fetch(`/api/media/${item.id}/present`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ slideIndex }),
    });
    refresh();
  };

  const handlePreviewMedia = async (item: MediaItem, slideIndex = 0) => {
    await fetch('/api/presentation/preview/media', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mediaId: item.id, slideIndex }),
    });
    refresh();
  };

  const handleUpdateControls = async (updates: Record<string, unknown>) => {
    await fetch('/api/presentation/controls', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updates),
    });
    refresh();
  };

  const handleSetSlideTransition = async (
    scope: 'live' | 'preview',
    slideIndex: number,
    override: SlideTransitionOverride | null
  ) => {
    await fetch('/api/presentation/slide-transition', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scope, slideIndex, override }),
    });
    refresh();
  };

  const handleClearAllSlideTransitions = async (scope: 'live' | 'preview' | 'all' = 'all') => {
    await fetch('/api/presentation/slide-transition', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clearAll: true, scope }),
    });
    refresh();
  };

  const handleConfirmSuggestion = async (id: string) => {
    await fetch(`/api/ai/suggestions/${id}/confirm`, { method: 'POST' });
    refresh();
  };

  const handleDismissSuggestion = async (id: string) => {
    await fetch(`/api/ai/suggestions/${id}/dismiss`, { method: 'POST' });
    refresh();
  };

  const handlePresentCustom = async (slide: {
    title: string;
    subtitle?: string;
    body: string;
    secondaryBody?: string;
  }) => {
    await fetch('/api/presentation/custom', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(slide),
    });
    refresh();
  };

  const handlePreviewCustom = async (slide: {
    title: string;
    subtitle?: string;
    body: string;
    secondaryBody?: string;
  }) => {
    await fetch('/api/presentation/preview/custom', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(slide),
    });
    refresh();
  };

  const handleGotoPreview = async (index: number) => {
    await fetch('/api/presentation/preview/goto', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ index }),
    });
    refresh();
  };

  const handleSendPreviewLive = async () => {
    await fetch('/api/presentation/preview/go-live', { method: 'POST' });
    refresh();
  };

  const handleClearPreview = async () => {
    await fetch('/api/presentation/preview/clear', { method: 'POST' });
    refresh();
  };

  const handleEditLiveSlide = async (
    slideIndex: number,
    patch: { title?: string; subtitle?: string; body?: string; secondaryBody?: string }
  ) => {
    await fetch('/api/presentation/live/edit-slide', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ slideIndex, ...patch }),
    });
    refresh();
  };

  const handleEditPreviewSlide = async (
    slideIndex: number,
    patch: { title?: string; subtitle?: string; body?: string; secondaryBody?: string }
  ) => {
    await fetch('/api/presentation/preview/edit-slide', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ slideIndex, ...patch }),
    });
    refresh();
  };

  const handleUpdateDisplayConfig = async (patch: Partial<DisplayConfig>) => {
    await fetch('/api/presentation/display-config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    refresh();
  };

  const handleSendPreviewToSecondary = async () => {
    await fetch('/api/presentation/secondary/from-preview', { method: 'POST' });
    refresh();
  };

  const handleControlSecondary = async (updates: {
    isPresenting?: boolean;
    isBlackScreen?: boolean;
    delta?: number;
  }) => {
    await fetch('/api/presentation/secondary/controls', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updates),
    });
    refresh();
  };

  const handleClearSecondary = async () => {
    await fetch('/api/presentation/secondary/clear', { method: 'POST' });
    refresh();
  };

  const handleAddPlaylistCue = async (cue: Omit<ServicePlaylistItem, 'id' | 'addedAt'>) => {
    await fetch('/api/presentation/playlist/add', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cue),
    });
    refresh();
  };

  const handleActivatePlaylistCue = async (cueId: string, target: 'live' | 'preview') => {
    await fetch(`/api/presentation/playlist/${cueId}/activate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ target }),
    });
    refresh();
  };

  const handleMovePlaylistCue = async (cueId: string, direction: 'up' | 'down') => {
    await fetch(`/api/presentation/playlist/${cueId}/move`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ direction }),
    });
    refresh();
  };

  const handleRemovePlaylistCue = async (cueId: string) => {
    await fetch(`/api/presentation/playlist/${cueId}`, { method: 'DELETE' });
    refresh();
  };

  const handleClearPlaylist = async () => {
    await fetch('/api/presentation/playlist/clear', { method: 'POST' });
    refresh();
  };

  const handleReplayHistory = async (item: { item_type: string; payload_json: string }) => {
    const payload = JSON.parse(item.payload_json);
    if (item.item_type === 'bible') {
      await fetch('/api/presentation/bible', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          translation: payload.translation,
          bookCode: payload.bookCode,
          chapter: payload.chapter,
          verseStart: payload.verses?.[0] || 1,
          verseEnd: payload.verses?.[payload.verses.length - 1] || 1,
        }),
      });
    } else if (item.item_type === 'hymn') {
      await fetch('/api/presentation/hymn', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ hymnId: payload.hymnId, slideIndex: payload.slideIndex || 0 }),
      });
    } else if (item.item_type === 'media' && payload.mediaId) {
      await fetch(`/api/media/${payload.mediaId}/present`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slideIndex: payload.slideIndex || 0 }),
      });
    } else if (item.item_type === 'custom') {
      await handlePresentCustom(payload);
    }
    refresh();
  };

  // Clean 5-section navigation
  const navItems: Array<{ id: MainSectionKey; label: string; icon: typeof LayoutDashboard }> = [
    { id: 'live', label: t.nav5.liveControl, icon: LayoutDashboard },
    { id: 'bibleHymns', label: t.nav5.bibleHymns, icon: BookOpen },
    { id: 'presentations', label: t.nav5.presentations, icon: Presentation },
    { id: 'mediaLibrary', label: t.nav5.mediaLibrary, icon: FolderOpen },
    { id: 'settings', label: t.nav5.settingsManagement, icon: Settings },
  ];

  const isQuickServiceActive = activeSection === 'live' && liveSubTab === 'quickService';

  return (
    <div className="min-h-screen bg-[#101A38] text-slate-100 flex">
      {/* Sidebar Navigation (5 Clean Sections) */}
      <aside className="hidden lg:flex w-64 shrink-0 flex-col border-e border-[rgba(214,181,109,0.18)] bg-[#141F3D] p-4">
        <div className="px-2 pb-5 mb-4 border-b border-[rgba(214,181,109,0.18)]">
          <div className="text-base font-bold text-slate-100 whitespace-nowrap">{t.appName}</div>
          <div className="text-xs text-slate-400 mt-0.5">{t.appSubtitle}</div>
        </div>

        <nav className="flex-1 space-y-1.5" aria-label="Primary Navigation">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={`nav-section-${item.id}`}
                onClick={() => setActiveSection(item.id)}
                className={`w-full flex items-center gap-3 px-3.5 py-3 rounded-xl text-xs font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#D6B56D] text-slate-950 font-semibold'
                    : 'text-slate-300 hover:bg-[#1C2B50] hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="pt-4 mt-4 border-t border-[rgba(214,181,109,0.18)] space-y-2 text-xs text-slate-400">
          <div className="flex items-center justify-between px-2 tabular-nums">
            <span>{connected ? t.status.connected : t.status.reconnecting}</span>
            <span>
              {t.status.remotes}: {state?.connectedRemotes.length || 0}
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              const nextLang: UILanguage = lang === 'ar' ? 'en' : 'ar';
              setLang(nextLang);
              persistSetting({ ui_language: nextLang });
            }}
            className="w-full flex items-center justify-center gap-2 py-2 bg-[#1C2B50] hover:bg-slate-700 border border-[rgba(214,181,109,0.18)] rounded-lg text-slate-200 transition-colors"
          >
            <Globe className="w-3.5 h-3.5" />
            <span>{lang === 'ar' ? 'English Interface' : 'الواجهة العربية'}</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Clean 3-Zone Top Bar */}
        <header className="flex items-center justify-between gap-2 sm:gap-4 px-3 sm:px-5 py-3 sm:py-3.5 border-b border-[rgba(214,181,109,0.18)] bg-[#141F3D]/90 backdrop-blur sticky top-0 z-30">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Toggle Menu"
              className="lg:hidden p-2 rounded-lg bg-[#1C2B50] text-slate-200 shrink-0"
            >
              {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
            <span className="text-xs sm:text-sm font-bold text-slate-100 truncate">
              {navItems.find((n) => n.id === activeSection)?.label}
            </span>
          </div>

          {/* Center Utility Strip: Global Search + Quick Service Mode */}
          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            <button
              type="button"
              data-testid="open-global-search"
              onClick={() => setGlobalSearchOpen(true)}
              className="inline-flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-3.5 py-2 text-xs font-medium bg-[#141F3D] hover:bg-[#1C2B50] border border-[rgba(214,181,109,0.18)] text-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Search className="w-3.5 h-3.5 text-[#D6B56D]" />
              <span className="hidden sm:inline">{t.globalSearchLabel}</span>
              <span className="sm:hidden">{lang === 'ar' ? 'بحث' : 'Search'}</span>
            </button>

            <button
              type="button"
              data-testid="toggle-quick-service"
              aria-label={t.quickServiceModeLabel}
              onClick={() => {
                if (isQuickServiceActive) {
                  setLiveSubTab('console');
                } else {
                  setActiveSection('live');
                  setLiveSubTab('quickService');
                }
              }}
              className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                isQuickServiceActive
                  ? 'bg-[#D6B56D]/15 border-[#D6B56D] text-[#D6B56D]'
                  : 'bg-[#141F3D] border-[rgba(214,181,109,0.18)] text-slate-200 hover:border-[#D6B56D]/60'
              }`}
            >
              <Zap className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{t.quickServiceModeLabel}</span>
            </button>
          </div>

          {/* Right CTA: Launch Audience Show Screen */}
          <div className="shrink-0">
            <button
              type="button"
              data-testid="topbar-open-projector"
              onClick={() => handleOpenProjector('primary')}
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3.5 py-2 text-xs font-semibold bg-[#D6B56D] text-slate-950 rounded-lg hover:bg-amber-400 transition-colors whitespace-nowrap shrink-0"
            >
              <Monitor className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{t.actions.openProjector}</span>
              <span className="sm:hidden">{lang === 'ar' ? 'العرض' : 'Show'}</span>
            </button>
          </div>
        </header>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="lg:hidden bg-[#141F3D] border-b border-[rgba(214,181,109,0.18)] p-3 grid grid-cols-2 gap-2">
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveSection(item.id);
                    setMobileMenuOpen(false);
                  }}
                  className={`flex items-center gap-2 px-3 py-2.5 rounded-lg text-xs font-medium ${
                    activeSection === item.id ? 'bg-[#D6B56D] text-slate-950 font-semibold' : 'bg-[#141F3D] text-slate-300'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </div>
        )}

        <main className="flex-1 p-5 md:p-6 max-w-[1440px] w-full mx-auto">
          {!state ? (
            <div className="py-20 text-center text-sm text-slate-400">
              {lang === 'ar' ? 'جاري تحميل تشيرشلي...' : 'Loading Churchly...'}
            </div>
          ) : activeSection === 'live' ? (
            <LiveControlSection
              lang={lang}
              state={state}
              subTab={liveSubTab}
              onChangeSubTab={setLiveSubTab}
              defaultTranslation={defaultTranslation}
              aiMode={aiMode}
              aiStatus={aiStatus}
              onChangeAIMode={(mode) => {
                setAiMode(mode);
                persistSetting({ ai_mode: mode });
              }}
              onNext={() => sendWs('slide:next')}
              onPrev={() => sendWs('slide:prev')}
              onGoto={(idx) => sendWs('slide:goto', idx)}
              onUpdateControls={handleUpdateControls}
              onConfirmSuggestion={handleConfirmSuggestion}
              onDismissSuggestion={handleDismissSuggestion}
              onPresentBibleVerse={(v) => handlePresentVerses([v], v.translation_code as BibleTranslationCode, 1)}
              onPreviewBibleVerse={(v) => handlePreviewVerses([v], v.translation_code as BibleTranslationCode, 1)}
              onPresentHymn={(h) => handlePresentHymn(h, 0)}
              onPreviewHymn={(h) => handlePreviewHymn(h, 0)}
              onPresentMedia={(m) => handlePresentMedia(m, 0)}
              onPreviewMedia={(m) => handlePreviewMedia(m, 0)}
              onPresentCustom={handlePresentCustom}
              onOpenProjector={handleOpenProjector}
              onCloseProjector={handleCloseProjector}
              onFullscreenProjector={handleFullscreenProjector}
              onControlVideo={handleControlVideo}
              onGotoPreview={handleGotoPreview}
              onSendPreviewLive={handleSendPreviewLive}
              onClearPreview={handleClearPreview}
              onAddPlaylistCue={handleAddPlaylistCue}
              onActivatePlaylistCue={handleActivatePlaylistCue}
              onMovePlaylistCue={handleMovePlaylistCue}
              onRemovePlaylistCue={handleRemovePlaylistCue}
              onClearPlaylist={handleClearPlaylist}
              onEditLiveSlide={handleEditLiveSlide}
              onEditPreviewSlide={handleEditPreviewSlide}
              onUpdateDisplayConfig={handleUpdateDisplayConfig}
              onSendPreviewToSecondary={handleSendPreviewToSecondary}
              onControlSecondary={handleControlSecondary}
              onClearSecondary={handleClearSecondary}
              onJumpToBible={() => {
                setBibleHymnsSubTab('bible');
                setActiveSection('bibleHymns');
              }}
              onJumpToHymns={() => {
                setBibleHymnsSubTab('hymns');
                setActiveSection('bibleHymns');
              }}
              onJumpToThemes={() => {
                setPresentationsSubTab('stage');
                setActiveSection('presentations');
              }}
              onRefreshPresentation={refresh}
            />
          ) : activeSection === 'bibleHymns' ? (
            <BibleHymnsSection
              lang={lang}
              subTab={bibleHymnsSubTab}
              onChangeSubTab={setBibleHymnsSubTab}
              state={state}
              defaultTranslation={defaultTranslation}
              providerStatuses={providerStatuses}
              liveUniversalSearch={liveUniversalSearch}
              onPresentVerses={handlePresentVerses}
              onPreviewVerses={handlePreviewVerses}
              onPresentHymn={handlePresentHymn}
              onPreviewHymn={handlePreviewHymn}
              onAddPlaylistCue={handleAddPlaylistCue}
              onRefreshState={refresh}
            />
          ) : activeSection === 'presentations' ? (
            <PresentationsSection
              lang={lang}
              state={state}
              subTab={presentationsSubTab}
              onChangeSubTab={setPresentationsSubTab}
              onNext={() => sendWs('slide:next')}
              onPrev={() => sendWs('slide:prev')}
              onUpdateControls={handleUpdateControls}
              onSetSlideTransition={handleSetSlideTransition}
              onClearAllSlideTransitions={handleClearAllSlideTransitions}
              onOpenProjector={() => handleOpenProjector('primary')}
              onCloseProjector={() => handleCloseProjector('all')}
              onFullscreenProjector={() => handleFullscreenProjector('primary')}
              onSendPreviewLive={handleSendPreviewLive}
              onControlVideo={handleControlVideo}
              onPresentCustom={handlePresentCustom}
              onPreviewCustom={handlePreviewCustom}
              onAddPlaylistCue={handleAddPlaylistCue}
              onRefreshPresentation={refresh}
              onPreviewMedia={handlePreviewMedia}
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
              onPlayAudioTrack={playAudioTrack}
              onToggleAudioPlay={toggleAudioPlay}
              onSeekAudio={(sec) => {
                if (bgAudioRef.current) bgAudioRef.current.currentTime = sec;
                setAudioTime(sec);
              }}
              onVolumeAudio={(val) => {
                setAudioVolume(val);
                setAudioMuted(val === 0);
                if (bgAudioRef.current) {
                  bgAudioRef.current.volume = val;
                  bgAudioRef.current.muted = val === 0;
                }
              }}
              onToggleAudioMute={() => {
                const next = !audioMuted;
                setAudioMuted(next);
                if (bgAudioRef.current) bgAudioRef.current.muted = next;
              }}
              onRateAudio={(rate) => {
                setAudioRate(rate);
                if (bgAudioRef.current) bgAudioRef.current.playbackRate = rate;
              }}
              onCycleAudioRepeat={() =>
                setAudioRepeat((m) => (m === 'off' ? 'all' : m === 'all' ? 'one' : 'off'))
              }
              onToggleAudioShuffle={() => setAudioShuffle((s) => !s)}
              onNextAudio={() => stepAudioQueue(1)}
              onPrevAudio={() => stepAudioQueue(-1)}
            />
          ) : activeSection === 'mediaLibrary' ? (
            <MediaLibrarySection
              lang={lang}
              onRefreshPresentation={refresh}
              onPreviewMedia={handlePreviewMedia}
              onAddPlaylistCue={handleAddPlaylistCue}
              onReplayHistory={handleReplayHistory}
              onPresentHymn={(h) => handlePresentHymn(h, 0)}
              onPreviewHymn={(h) => handlePreviewHymn(h, 0)}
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
              onPlayAudioTrack={playAudioTrack}
              onToggleAudioPlay={toggleAudioPlay}
              onSeekAudio={(sec) => {
                if (bgAudioRef.current) bgAudioRef.current.currentTime = sec;
                setAudioTime(sec);
              }}
              onVolumeAudio={(val) => {
                setAudioVolume(val);
                setAudioMuted(val === 0);
                if (bgAudioRef.current) {
                  bgAudioRef.current.volume = val;
                  bgAudioRef.current.muted = val === 0;
                }
              }}
              onToggleAudioMute={() => {
                const next = !audioMuted;
                setAudioMuted(next);
                if (bgAudioRef.current) bgAudioRef.current.muted = next;
              }}
              onRateAudio={(rate) => {
                setAudioRate(rate);
                if (bgAudioRef.current) bgAudioRef.current.playbackRate = rate;
              }}
              onCycleAudioRepeat={() =>
                setAudioRepeat((m) => (m === 'off' ? 'all' : m === 'all' ? 'one' : 'off'))
              }
              onToggleAudioShuffle={() => setAudioShuffle((s) => !s)}
              onNextAudio={() => stepAudioQueue(1)}
              onPrevAudio={() => stepAudioQueue(-1)}
            />
          ) : (
            <SettingsManagementSection
              lang={lang}
              state={state}
              defaultTranslation={defaultTranslation}
              aiMode={aiMode}
              storeTranscripts={storeTranscripts}
              onChangeLang={(next) => {
                setLang(next);
                persistSetting({ ui_language: next });
              }}
              onChangeTranslation={(tr) => {
                setDefaultTranslation(tr);
                persistSetting({ default_translation: tr });
              }}
              onChangeAIMode={(mode) => {
                setAiMode(mode);
                persistSetting({ ai_mode: mode });
              }}
              onToggleAutoDisplay={(val) => handleUpdateControls({ autoDisplayAI: val })}
              onToggleStoreTranscripts={(val) => {
                setStoreTranscripts(val);
                persistSetting({ privacy_store_transcripts: val });
              }}
              onOpenProjector={handleOpenProjector}
              onFullscreenProjector={handleFullscreenProjector}
              onCloseProjector={handleCloseProjector}
              onUpdateDisplayConfig={handleUpdateDisplayConfig}
              onSendPreviewToSecondary={handleSendPreviewToSecondary}
              onControlSecondary={handleControlSecondary}
              onClearSecondary={handleClearSecondary}
            />
          )}
        </main>

        {/* Global Search Modal */}
        <GlobalSearchModal
          open={globalSearchOpen}
          lang={lang}
          defaultTranslation={defaultTranslation}
          onClose={() => setGlobalSearchOpen(false)}
          onPresentVerse={(v) => handlePresentVerses([v], v.translation_code as BibleTranslationCode, 1)}
          onPreviewVerse={(v) => handlePreviewVerses([v], v.translation_code as BibleTranslationCode, 1)}
          onPresentHymn={(h) => handlePresentHymn(h, 0)}
          onPreviewHymn={(h) => handlePreviewHymn(h, 0)}
          onPresentMedia={(m) => handlePresentMedia(m, 0)}
          onPreviewMedia={(m) => handlePreviewMedia(m, 0)}
          onAddPlaylistCue={handleAddPlaylistCue}
        />

        {/* Persistent Background Audio Engine & Mini-Player */}
        <audio
          ref={bgAudioRef}
          src={activeAudioTrack?.streamUrl || undefined}
          onLoadedMetadata={(e) => setAudioDuration(e.currentTarget.duration || 0)}
          onTimeUpdate={(e) => setAudioTime(e.currentTarget.currentTime)}
          onPlay={() => setAudioPlaying(true)}
          onPause={() => setAudioPlaying(false)}
          onEnded={() => {
            if (audioRepeat === 'one' && bgAudioRef.current) {
              bgAudioRef.current.currentTime = 0;
              bgAudioRef.current.play().catch(() => {});
              return;
            }
            const idx = audioQueue.findIndex((q) => q.key === activeAudioTrack?.key);
            if (audioShuffle || audioRepeat === 'all' || (idx >= 0 && idx < audioQueue.length - 1)) {
              stepAudioQueue(1);
            } else {
              setAudioPlaying(false);
            }
          }}
        />

        {activeAudioTrack && (
          <div className="sticky bottom-0 z-20 border-t border-[rgba(214,181,109,0.18)] bg-[#141F3D]/95 backdrop-blur px-5 py-2.5 flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setActiveSection('mediaLibrary')}
              className="flex items-center gap-3 min-w-0 text-start hover:opacity-90"
            >
              <Music className="w-4 h-4 text-[#D6B56D] shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-100 truncate max-w-[260px]">
                  {activeAudioTrack.title}
                </div>
                <div className="text-[11px] text-slate-400 truncate max-w-[260px]">
                  {activeAudioTrack.artist}
                </div>
              </div>
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => stepAudioQueue(-1)}
                aria-label="Previous background track"
                className="p-1.5 bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-lg text-slate-200"
              >
                <SkipBack className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={toggleAudioPlay}
                aria-label={audioPlaying ? 'Pause background track' : 'Play background track'}
                className="p-2 bg-[#D6B56D] text-slate-950 rounded-lg"
              >
                {audioPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              </button>
              <button
                type="button"
                onClick={() => stepAudioQueue(1)}
                aria-label="Next background track"
                className="p-1.5 bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-lg text-slate-200"
              >
                <SkipForward className="w-3.5 h-3.5" />
              </button>
              <span className="text-[11px] font-mono-tabular text-slate-400 ms-1">
                {formatDurationClock(audioTime)} / {formatDurationClock(audioDuration)}
              </span>
              <button
                type="button"
                onClick={() => {
                  bgAudioRef.current?.pause();
                  setActiveAudioTrack(null);
                  setAudioPlaying(false);
                }}
                aria-label="Close background audio player"
                className="p-1.5 text-slate-400 hover:text-white ms-1"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
        <footer className="py-4 px-6 border-t border-[rgba(214,181,109,0.18)] bg-[#101A38] text-center text-xs text-slate-500 space-y-0.5 shrink-0">
          <p className="font-semibold text-slate-300">Churchly</p>
          <p>Created and developed by Jonathan.</p>
          <p className="text-[#D6B56D]">© 2026 Jonathan. All Rights Reserved.</p>
        </footer>
      </div>
    </div>
  );
}
