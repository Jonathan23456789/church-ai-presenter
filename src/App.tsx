// © 2026 Jonathan. All Rights Reserved.
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  FolderOpen,
  Globe,
  LayoutDashboard,
  Menu,
  Monitor,
  Moon,
  Music,
  Pause,
  Play,
  Presentation,
  Radio,
  Search,
  Settings,
  SkipBack,
  SkipForward,
  Sun,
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
import { ThemeProvider, useUITheme } from './context/ThemeContext';
import { ToastProvider } from './components/ui/ToastProvider';
import {
  EDITORIAL_EASE,
  INDICATOR_SPRING,
  LiveBeacon,
  SectionTransition,
} from './components/ui/MotionPrimitives';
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
  AgentRoleKey,
  BibleTranslationCode,
  BibleVerse,
  DisplayConfig,
  Hymn,
  MediaItem,
  ServicePlaylistItem,
  SlideTransitionOverride,
  UILanguage,
} from './shared/types';

const LiveStudioSection = lazy(() =>
  import('./components/sections/LiveStudioSection').then((m) => ({ default: m.LiveStudioSection }))
);

type MainSectionKey = 'live' | 'liveStudio' | 'bibleHymns' | 'presentations' | 'mediaLibrary' | 'settings';

export default function App() {
  const pathname = window.location.pathname;
  if (pathname === '/present') {
    return <ProjectorPage />;
  }
  if (pathname === '/remote') {
    return (
      <ThemeProvider>
        <ToastProvider>
          <MotionConfig reducedMotion="user">
            <MobileRemotePage />
          </MotionConfig>
        </ToastProvider>
      </ThemeProvider>
    );
  }
  if (pathname === '/stage') {
    return (
      <ThemeProvider>
        <ToastProvider>
          <MotionConfig reducedMotion="user">
            <StageDisplayPage />
          </MotionConfig>
        </ToastProvider>
      </ThemeProvider>
    );
  }

  return (
    <ThemeProvider>
      <ToastProvider>
        <MotionConfig reducedMotion="user">
          <OperatorConsole />
        </MotionConfig>
      </ToastProvider>
    </ThemeProvider>
  );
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
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  const { theme: uiTheme, toggleTheme } = useUITheme();
  const [lang, setLang] = useState<UILanguage>('ar');
  const [defaultTranslation, setDefaultTranslation] = useState<BibleTranslationCode>('SVD');
  const [aiMode, setAiMode] = useState<AIMode>('offline');
  const [aiModel, setAiModel] = useState<string>('');
  const [userRole, setUserRole] = useState<AgentRoleKey>('director');
  const [allowOnlineHymnDiscovery, setAllowOnlineHymnDiscovery] = useState(false);
  const [autoOnlineHymnFallback, setAutoOnlineHymnFallback] = useState(false);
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
        if (
          s.ai_mode === 'offline' ||
          s.ai_mode === 'gemini' ||
          s.ai_mode === 'openai' ||
          s.ai_mode === 'anthropic' ||
          s.ai_mode === 'copilot'
        ) {
          setAiMode(s.ai_mode);
        } else {
          setAiMode('offline');
        }
        if (typeof s.ai_model === 'string') setAiModel(s.ai_model);
        if (
          s.user_role === 'director' ||
          s.user_role === 'operator' ||
          s.user_role === 'graphics' ||
          s.user_role === 'viewer'
        ) {
          setUserRole(s.user_role);
        }
        setAllowOnlineHymnDiscovery(s.allow_online_hymn_discovery === 'true');
        setAutoOnlineHymnFallback(s.auto_online_hymn_fallback === 'true');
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

  // Clean 6-section navigation
  const navItems: Array<{ id: MainSectionKey; label: string; icon: typeof LayoutDashboard }> = [
    { id: 'live', label: t.nav5.liveControl, icon: LayoutDashboard },
    { id: 'liveStudio', label: t.nav5.liveStudio, icon: Radio },
    { id: 'bibleHymns', label: t.nav5.bibleHymns, icon: BookOpen },
    { id: 'presentations', label: t.nav5.presentations, icon: Presentation },
    { id: 'mediaLibrary', label: t.nav5.mediaLibrary, icon: FolderOpen },
    { id: 'settings', label: t.nav5.settingsManagement, icon: Settings },
  ];

  const isQuickServiceActive = activeSection === 'live' && liveSubTab === 'quickService';
  const isLiveActive = Boolean(state?.isPresenting && !state?.isBlackScreen);

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] flex transition-colors duration-200">
      {/* Sidebar Navigation (5 Clean Sections) */}
      <aside
        className={`hidden lg:flex shrink-0 flex-col border-e border-[var(--border-hairline)] bg-[var(--bg-surface)] transition-[width] duration-200 ease-[var(--ease-editorial)] sticky top-0 h-screen ${
          sidebarCollapsed ? 'w-[76px] px-2.5 py-4' : 'w-[260px] p-4'
        }`}
      >
        {/* Brand Header */}
        <div
          className={`pb-4 mb-4 border-b border-[var(--border-hairline)] flex items-center ${
            sidebarCollapsed ? 'justify-center' : 'justify-between px-1.5'
          }`}
        >
          <div className={`flex items-center gap-2.5 min-w-0 ${sidebarCollapsed ? 'justify-center' : ''}`}>
            <div className="w-8 h-8 rounded-lg bg-[var(--accent-primary)] text-[var(--accent-primary-fg)] border border-white/15 flex items-center justify-center font-bold text-sm tracking-tight shrink-0 shadow-[var(--shadow-sm)]">
              C
            </div>
            {!sidebarCollapsed && (
              <div className="min-w-0">
                <div className="text-sm font-bold tracking-tight text-[var(--text-primary)] whitespace-nowrap">
                  {t.appName}
                </div>
                <div className="text-[10.5px] leading-tight text-[var(--text-muted)] truncate">{t.appSubtitle}</div>
              </div>
            )}
          </div>
          {!sidebarCollapsed && (
            <button
              type="button"
              onClick={() => setSidebarCollapsed(true)}
              aria-label={lang === 'ar' ? 'طي القائمة الجانبية' : 'Collapse sidebar'}
              title={lang === 'ar' ? 'طي القائمة' : 'Collapse sidebar'}
              className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-subtle)] transition-colors shrink-0"
            >
              <ChevronRight className="w-4 h-4 ltr:rotate-180" />
            </button>
          )}
        </div>

        <nav className="flex-1 space-y-1" aria-label="Primary Navigation">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={`nav-section-${item.id}`}
                title={sidebarCollapsed ? item.label : undefined}
                onClick={() => setActiveSection(item.id)}
                className={`relative w-full flex items-center ${
                  sidebarCollapsed ? 'justify-center px-2' : 'gap-3 px-3.5'
                } py-2.5 rounded-xl text-xs transition-colors duration-150 whitespace-nowrap cursor-pointer ${
                  active
                    ? 'text-[var(--accent-primary-fg)] font-semibold'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-subtle)] hover:text-[var(--text-primary)] font-medium'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="churchly-sidebar-indicator"
                    transition={INDICATOR_SPRING}
                    aria-hidden="true"
                    className="absolute inset-0 rounded-xl bg-[var(--accent-primary)] shadow-[var(--shadow-sm)]"
                  />
                )}
                <Icon className="relative z-10 w-4 h-4 shrink-0" />
                {!sidebarCollapsed && <span className="relative z-10 truncate">{item.label}</span>}
              </button>
            );
          })}

          {sidebarCollapsed && (
            <button
              type="button"
              onClick={() => setSidebarCollapsed(false)}
              aria-label={lang === 'ar' ? 'توسيع القائمة الجانبية' : 'Expand sidebar'}
              title={lang === 'ar' ? 'توسيع القائمة' : 'Expand sidebar'}
              className="w-full flex items-center justify-center py-2.5 rounded-xl text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-subtle)] transition-colors mt-2"
            >
              <ChevronLeft className="w-4 h-4 ltr:rotate-180" />
            </button>
          )}
        </nav>

        {/* Footer Controls: Sync Status + Theme + Language */}
        <div className="pt-4 mt-4 border-t border-[var(--border-hairline)] space-y-2.5 text-xs text-[var(--text-secondary)]">
          {!sidebarCollapsed && (
            <div className="flex items-center justify-between px-2 tabular-nums text-[11px]">
              <span className="inline-flex items-center gap-1.5 text-[var(--text-secondary)]">
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    connected ? 'bg-[var(--semantic-success)]' : 'bg-[var(--semantic-warning)]'
                  }`}
                />
                <span>{connected ? t.status.connected : t.status.reconnecting}</span>
              </span>
              <span className="text-[var(--text-muted)]">
                {t.status.remotes}: {state?.connectedRemotes.length || 0}
              </span>
            </div>
          )}

          <button
            type="button"
            data-testid="sidebar-toggle-theme"
            onClick={(e) => toggleTheme(e)}
            title={
              uiTheme === 'dark'
                ? lang === 'ar'
                  ? 'التبديل للوضع النهاري'
                  : 'Switch to Light Mode'
                : lang === 'ar'
                ? 'التبديل للوضع الليلي'
                : 'Switch to Dark Mode'
            }
            className={`w-full flex items-center justify-center gap-2 py-2 rounded-lg studio-btn-secondary text-xs font-medium cursor-pointer ${
              sidebarCollapsed ? 'px-2' : 'px-3'
            }`}
          >
            {uiTheme === 'dark' ? <Sun className="w-3.5 h-3.5 shrink-0" /> : <Moon className="w-3.5 h-3.5 shrink-0" />}
            {!sidebarCollapsed && (
              <span className="truncate">
                {uiTheme === 'dark'
                  ? lang === 'ar'
                    ? 'الوضع الفاتح'
                    : 'Light Theme'
                  : lang === 'ar'
                  ? 'الوضع الداكن'
                  : 'Dark Theme'}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              const nextLang: UILanguage = lang === 'ar' ? 'en' : 'ar';
              setLang(nextLang);
              persistSetting({ ui_language: nextLang });
            }}
            title={lang === 'ar' ? 'English Interface' : 'الواجهة العربية'}
            className={`w-full flex items-center justify-center gap-2 py-2 rounded-lg studio-btn-secondary text-xs font-medium cursor-pointer ${
              sidebarCollapsed ? 'px-2' : 'px-3'
            }`}
          >
            <Globe className="w-3.5 h-3.5 shrink-0" />
            {!sidebarCollapsed && (
              <span className="truncate">{lang === 'ar' ? 'English Interface' : 'الواجهة العربية'}</span>
            )}
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Clean 3-Zone Top Bar */}
        <header className="flex items-center justify-between gap-2 sm:gap-6 px-3.5 sm:px-6 h-14 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)]/95 backdrop-blur-md sticky top-0 z-30">
          {/* Zone 1: Menu (mobile) + Active Section Title */}
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Toggle Menu"
              className="lg:hidden p-2 rounded-lg studio-btn-secondary shrink-0 min-h-[40px] min-w-[40px] flex items-center justify-center"
            >
              {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-sm font-bold tracking-tight text-[var(--text-primary)] truncate">
                {navItems.find((n) => n.id === activeSection)?.label}
              </span>
              {state && (
                <span className="hidden md:inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-muted)] whitespace-nowrap shrink-0">
                  <span aria-hidden="true">·</span>
                  <LiveBeacon active={isLiveActive} />
                  <span className={isLiveActive ? 'text-[var(--semantic-live)] font-semibold' : ''}>
                    {isLiveActive ? t.status.live : t.status.paused}
                  </span>
                </span>
              )}
            </div>
          </div>

          {/* Zone 2: Utility Strip (Global Search + Quick Service + Theme Switch) */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              data-testid="open-global-search"
              aria-label={t.globalSearchLabel}
              title={t.globalSearchLabel}
              onClick={() => setGlobalSearchOpen(true)}
              className="inline-flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-3.5 py-2 text-xs font-medium studio-btn-secondary rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Search className="w-3.5 h-3.5 text-[var(--accent-ink)]" />
              <span className="hidden sm:inline">{t.globalSearchLabel}</span>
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
              className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-2 text-xs font-medium rounded-lg border transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer ${
                isQuickServiceActive
                  ? 'bg-[var(--accent-tint)] border-[var(--accent-primary)] text-[var(--accent-ink)] font-semibold'
                  : 'studio-btn-secondary'
              }`}
            >
              <Zap className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{t.quickServiceModeLabel}</span>
            </button>

            <button
              type="button"
              data-testid="topbar-toggle-theme"
              onClick={(e) => toggleTheme(e)}
              aria-label={uiTheme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              title={uiTheme === 'dark' ? (lang === 'ar' ? 'الوضع الفاتح' : 'Light Theme') : (lang === 'ar' ? 'الوضع الداكن' : 'Dark Theme')}
              className="p-2 rounded-lg studio-btn-secondary shrink-0 cursor-pointer"
            >
              {uiTheme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            </button>
          </div>

          {/* Zone 3: Primary CTA */}
          <div className="shrink-0">
            <button
              type="button"
              data-testid="topbar-open-projector"
              onClick={() => handleOpenProjector('primary')}
              className="inline-flex items-center gap-1.5 px-3 sm:px-4 py-2 text-xs font-semibold studio-btn-primary rounded-lg whitespace-nowrap shrink-0 cursor-pointer shadow-[var(--shadow-sm)]"
            >
              <Monitor className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{t.actions.openProjector}</span>
              <span className="sm:hidden">{lang === 'ar' ? 'العرض' : 'Show'}</span>
            </button>
          </div>
        </header>

        {/* Mobile Drawer */}
        <AnimatePresence>
          {mobileMenuOpen && (
            <motion.div
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.18, ease: EDITORIAL_EASE }}
              className="lg:hidden bg-[var(--bg-surface)] border-b border-[var(--border-hairline)] p-3 space-y-2 shadow-[var(--shadow-sm)]"
            >
              <div className="grid grid-cols-2 gap-2">
                {navItems.map((item) => {
                  const Icon = item.icon;
                  const active = activeSection === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setActiveSection(item.id);
                        setMobileMenuOpen(false);
                      }}
                      className={`flex items-center gap-2 px-3 min-h-[44px] rounded-xl text-xs font-medium transition-colors ${
                        active
                          ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-fg)] font-semibold'
                          : 'bg-[var(--bg-surface-subtle)] text-[var(--text-secondary)]'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
              <div className="flex items-center gap-2 pt-2 border-t border-[var(--border-hairline)]">
                <button
                  type="button"
                  onClick={(e) => toggleTheme(e)}
                  className="flex-1 min-h-[40px] flex items-center justify-center gap-1.5 rounded-lg studio-btn-secondary text-xs font-medium"
                >
                  {uiTheme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
                  <span>{uiTheme === 'dark' ? (lang === 'ar' ? 'فاتح' : 'Light') : lang === 'ar' ? 'داكن' : 'Dark'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const nextLang: UILanguage = lang === 'ar' ? 'en' : 'ar';
                    setLang(nextLang);
                    persistSetting({ ui_language: nextLang });
                  }}
                  className="flex-1 min-h-[40px] flex items-center justify-center gap-1.5 rounded-lg studio-btn-secondary text-xs font-medium"
                >
                  <Globe className="w-3.5 h-3.5" />
                  <span>{lang === 'ar' ? 'English' : 'العربية'}</span>
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <main className="flex-1 p-4 sm:p-5 md:p-6 max-w-[1440px] w-full mx-auto">
          {!state ? (
            <div className="py-20 flex flex-col items-center justify-center gap-3 text-sm text-[var(--text-secondary)]">
              <div className="w-8 h-8 rounded-full border-2 border-[var(--accent-primary)] border-t-transparent animate-spin" />
              <span>{lang === 'ar' ? 'جاري تحميل تشيرشلي...' : 'Loading Churchly...'}</span>
            </div>
          ) : (
            <SectionTransition transitionKey={activeSection}>
              {activeSection === 'live' ? (
            <LiveControlSection
              lang={lang}
              state={state}
              subTab={liveSubTab}
              onChangeSubTab={setLiveSubTab}
              defaultTranslation={defaultTranslation}
              aiMode={aiMode}
              aiModel={aiModel}
              userRole={userRole}
              allowOnlineHymnDiscovery={allowOnlineHymnDiscovery}
              autoOnlineHymnFallback={autoOnlineHymnFallback}
              aiStatus={aiStatus}
              onChangeAIMode={(mode) => {
                setAiMode(mode);
                persistSetting({ ai_mode: mode });
              }}
              onChangeAIModel={(model) => {
                setAiModel(model);
                persistSetting({ ai_model: model });
              }}
              onChangeUserRole={(role) => {
                setUserRole(role);
                persistSetting({ user_role: role });
              }}
              onToggleOnlineHymnDiscovery={(val) => {
                setAllowOnlineHymnDiscovery(val);
                persistSetting({ allow_online_hymn_discovery: val });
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
              onNavigateAppView={(section, subTab) => {
                setActiveSection(section);
                if (section === 'live' && subTab) {
                  setLiveSubTab(subTab as LiveSubTab);
                } else if (section === 'bibleHymns' && (subTab === 'bible' || subTab === 'hymns')) {
                  setBibleHymnsSubTab(subTab);
                } else if (
                  section === 'presentations' &&
                  (subTab === 'stage' ||
                    subTab === 'announcements' ||
                    subTab === 'templatesStudio' ||
                    subTab === 'transitions' ||
                    subTab === 'decksMedia')
                ) {
                  setPresentationsSubTab(subTab);
                }
              }}
              onRefreshPresentation={refresh}
            />
          ) : activeSection === 'liveStudio' ? (
            <Suspense
              fallback={
                <div className="py-16 flex flex-col items-center justify-center gap-3 text-xs text-[var(--text-secondary)]">
                  <div className="w-7 h-7 rounded-full border-2 border-[var(--accent-primary)] border-t-transparent animate-spin" />
                  <span>{lang === 'ar' ? 'جاري تحميل استوديو البث...' : 'Loading Live Studio...'}</span>
                </div>
              }
            >
              <LiveStudioSection
                lang={lang}
                state={state}
                onNext={() => sendWs('slide:next')}
                onPrev={() => sendWs('slide:prev')}
                onUpdateControls={handleUpdateControls}
                onOpenProjector={() => handleOpenProjector('primary')}
              />
            </Suspense>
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
              aiModel={aiModel}
              userRole={userRole}
              allowOnlineHymnDiscovery={allowOnlineHymnDiscovery}
              autoOnlineHymnFallback={autoOnlineHymnFallback}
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
              onChangeAIModel={(model) => {
                setAiModel(model);
                persistSetting({ ai_model: model });
              }}
              onChangeUserRole={(role) => {
                setUserRole(role);
                persistSetting({ user_role: role });
              }}
              onToggleOnlineHymnDiscovery={(val) => {
                setAllowOnlineHymnDiscovery(val);
                persistSetting({ allow_online_hymn_discovery: val });
              }}
              onToggleAutoOnlineHymnFallback={(val) => {
                setAutoOnlineHymnFallback(val);
                persistSetting({ auto_online_hymn_fallback: val });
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
            </SectionTransition>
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

        <AnimatePresence>
          {activeAudioTrack && (
            <motion.div
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 16 }}
              transition={{ duration: 0.2, ease: EDITORIAL_EASE }}
              className="sticky bottom-0 z-20 border-t border-[var(--border-hairline)] bg-[var(--bg-surface)]/95 backdrop-blur-md px-5 py-2.5 flex flex-wrap items-center justify-between gap-3 shadow-[var(--shadow-sm)]"
            >
              <button
                type="button"
                onClick={() => setActiveSection('mediaLibrary')}
                className="flex items-center gap-3 min-w-0 text-start hover:opacity-85 transition-opacity"
              >
                <Music className="w-4 h-4 text-[var(--accent-ink)] shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-[var(--text-primary)] truncate max-w-[260px]">
                    {activeAudioTrack.title}
                  </div>
                  <div className="text-[11px] text-[var(--text-secondary)] truncate max-w-[260px]">
                    {activeAudioTrack.artist}
                  </div>
                </div>
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => stepAudioQueue(-1)}
                  aria-label="Previous background track"
                  className="p-1.5 studio-btn-secondary rounded-lg"
                >
                  <SkipBack className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={toggleAudioPlay}
                  aria-label={audioPlaying ? 'Pause background track' : 'Play background track'}
                  className="p-2 studio-btn-primary rounded-lg"
                >
                  {audioPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                </button>
                <button
                  type="button"
                  onClick={() => stepAudioQueue(1)}
                  aria-label="Next background track"
                  className="p-1.5 studio-btn-secondary rounded-lg"
                >
                  <SkipForward className="w-3.5 h-3.5" />
                </button>
                <span className="text-[11px] font-mono-tabular text-[var(--text-secondary)] ms-1">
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
                  className="p-1.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] ms-1 transition-colors"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <footer className="py-4 px-6 border-t border-[var(--border-hairline)] bg-[var(--bg-surface)] text-center text-[11px] text-[var(--text-muted)] space-y-0.5 shrink-0">
          <p className="font-semibold text-[var(--text-secondary)]">Churchly</p>
          <p>Created and developed by Jonathan.</p>
          <p dir="ltr">© 2026 Jonathan. All Rights Reserved.</p>
        </footer>
      </div>
    </div>
  );
}
