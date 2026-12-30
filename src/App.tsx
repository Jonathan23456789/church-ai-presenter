// © 2026 Jonathan. All Rights Reserved.
import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion, useReducedMotion } from 'motion/react';
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  FolderOpen,
  Globe,
  LayoutDashboard,
  Maximize2,
  Monitor,
  MonitorOff,
  Moon,
  MoreHorizontal,
  Music,
  Pause,
  Play,
  Presentation,
  Search,
  Settings,
  Share2,
  SkipBack,
  SkipForward,
  Sparkles,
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
import { AudioMixerProvider, useMixerMediaElement } from './context/AudioMixerContext';
import { ToastProvider, useToast } from './components/ui/ToastProvider';
import { AppErrorBoundary } from './components/ui/AppErrorBoundary';
import { ChurchlyAppIcon } from './components/ui/ChurchlyAppIcon';
import {
  AnimatedModal,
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
import {
  MediaLibrarySection,
  type MediaLibSubTab,
} from './components/sections/MediaLibrarySection';
import {
  SettingsManagementSection,
  type SettingsSubTab,
} from './components/sections/SettingsManagementSection';
import {
  ConnectStageSection,
  type ConnectStageSubTab,
} from './components/sections/ConnectStageSection';
import { VoiceAssistantView } from './components/VoiceAssistantView';
import type { ActiveAudioTrack } from './components/media/AudioPlayerView';
import { ProjectorPage } from './pages/ProjectorPage';
import { MobileRemotePage } from './pages/MobileRemotePage';
import { StageDisplayPage } from './pages/StageDisplayPage';
import { AudiencePage } from './pages/AudiencePage';
import { ConnectPage } from './pages/ConnectPage';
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
  ServiceRecoverySession,
  SlideTransitionOverride,
  UILanguage,
} from './shared/types';

type MainSectionKey =
  | 'live'
  | 'bibleHymns'
  | 'presentations'
  | 'connectStage'
  | 'mediaLibrary'
  | 'aiAssistant'
  | 'settings';

export default function App() {
  const pathname = window.location.pathname;
  if (pathname === '/present') {
    return (
      <AppErrorBoundary surfaceName="projector">
        <ProjectorPage />
      </AppErrorBoundary>
    );
  }
  if (pathname === '/remote') {
    return (
      <AppErrorBoundary surfaceName="remote">
        <ThemeProvider>
          <ToastProvider>
            <MotionConfig reducedMotion="user">
              <MobileRemotePage />
            </MotionConfig>
          </ToastProvider>
        </ThemeProvider>
      </AppErrorBoundary>
    );
  }
  if (pathname === '/stage') {
    return (
      <AppErrorBoundary surfaceName="stage">
        <ThemeProvider>
          <ToastProvider>
            <MotionConfig reducedMotion="user">
              <StageDisplayPage />
            </MotionConfig>
          </ToastProvider>
        </ThemeProvider>
      </AppErrorBoundary>
    );
  }
  if (pathname === '/audience') {
    return (
      <AppErrorBoundary surfaceName="audience">
        <ThemeProvider>
          <ToastProvider>
            <MotionConfig reducedMotion="user">
              <AudiencePage />
            </MotionConfig>
          </ToastProvider>
        </ThemeProvider>
      </AppErrorBoundary>
    );
  }
  if (pathname === '/connect') {
    return (
      <AppErrorBoundary surfaceName="connect">
        <ThemeProvider>
          <ToastProvider>
            <MotionConfig reducedMotion="user">
              <ConnectPage />
            </MotionConfig>
          </ToastProvider>
        </ThemeProvider>
      </AppErrorBoundary>
    );
  }

  return (
    <AppErrorBoundary surfaceName="studio">
      <ThemeProvider>
        <ToastProvider>
          <AudioMixerProvider>
            <MotionConfig reducedMotion="user">
              <OperatorConsole />
            </MotionConfig>
          </AudioMixerProvider>
        </ToastProvider>
      </ThemeProvider>
    </AppErrorBoundary>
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
  const [connectStageSubTab, setConnectStageSubTab] = useState<ConnectStageSubTab>('connect');
  const [mediaLibrarySubTab, setMediaLibrarySubTab] = useState<MediaLibSubTab>('files');
  const [settingsSubTab, setSettingsSubTab] = useState<SettingsSubTab>('general');
  const [globalSearchOpen, setGlobalSearchOpen] = useState(false);
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);
  const [projectorMenuOpen, setProjectorMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [pendingRecovery, setPendingRecovery] = useState<ServiceRecoverySession | null>(null);
  const [resolvingRecovery, setResolvingRecovery] = useState(false);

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
  const { attachNow: attachBgAudioToMixer } = useMixerMediaElement('media', bgAudioRef);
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

  const prefersReduced = useReducedMotion();
  const { pushToast } = useToast();
  const playAudioTimerRef = useRef<number | null>(null);
  const t = useT(lang);

  // Ctrl+K / Cmd+K shortcut for Global Search + Escape closes open menus/drawers
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setGlobalSearchOpen((v) => !v);
        return;
      }
      if (e.key === 'Escape') {
        setProjectorMenuOpen((open) => (open ? false : open));
        setMobileMoreOpen((open) => (open ? false : open));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    return () => {
      if (playAudioTimerRef.current !== null) {
        window.clearTimeout(playAudioTimerRef.current);
        playAudioTimerRef.current = null;
      }
    };
  }, []);

  const playAudioTrack = (track: ActiveAudioTrack, queue: ActiveAudioTrack[]) => {
    setActiveAudioTrack(track);
    setAudioQueue(queue.length > 0 ? queue : [track]);
    setRecentlyPlayedAudioKeys((prev) => [track.key, ...prev.filter((k) => k !== track.key)].slice(0, 12));
    if (playAudioTimerRef.current !== null) {
      window.clearTimeout(playAudioTimerRef.current);
    }
    playAudioTimerRef.current = window.setTimeout(() => {
      playAudioTimerRef.current = null;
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

    fetch('/api/service-recovery/pending')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { hasPending?: boolean; session?: ServiceRecoverySession | null } | null) => {
        if (data?.hasPending && data.session) {
          setPendingRecovery(data.session);
        }
      })
      .catch(() => {});
  }, []);

  const handleResolveRecovery = async (action: 'resume' | 'return_to_prep' | 'start_new') => {
    if (!pendingRecovery) return;
    setResolvingRecovery(true);
    try {
      const res = await fetch('/api/service-recovery/resolve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: pendingRecovery.id,
          action,
          confirm: true,
        }),
      });
      if (res.ok) {
        setPendingRecovery(null);
        refresh();
        if (action === 'return_to_prep') {
          setMediaLibrarySubTab('planner');
          setActiveSection('mediaLibrary');
        }
      } else {
        pushToast(
          lang === 'ar'
            ? 'تعذر تنفيذ إجراء استعادة الجلسة. يرجى المحاولة مرة أخرى.'
            : 'Unable to complete session recovery. Please try again.',
          'error'
        );
      }
    } catch {
      pushToast(
        lang === 'ar'
          ? 'تعذر الاتصال بالخادم لاستعادة الجلسة.'
          : 'Could not reach the server to complete session recovery.',
        'error'
      );
    } finally {
      setResolvingRecovery(false);
    }
  };

  const persistSetting = async (updates: Record<string, string | boolean>) => {
    try {
      const res = await fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates),
      });
      if (!res.ok) {
        pushToast(
          lang === 'ar'
            ? 'تعذر حفظ الإعداد على الخادم.'
            : 'Failed to save setting on the server.',
          'error'
        );
      }
    } catch {
      pushToast(
        lang === 'ar'
          ? 'تعذر حفظ الإعداد بسبب مشكلة في الاتصال.'
          : 'Unable to save setting due to a connection issue.',
        'error'
      );
    }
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

  const handleDuplicatePlaylistCue = async (cueId: string) => {
    await fetch(`/api/presentation/playlist/${cueId}/duplicate`, {
      method: 'POST',
    });
    refresh();
  };

  const handleToggleSkipPlaylistCue = async (cueId: string) => {
    await fetch(`/api/presentation/playlist/${cueId}/skip`, {
      method: 'POST',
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

  // Clean 7-section navigation organized into 3 calm studio groups
  const navItems: Array<{ id: MainSectionKey; label: string; shortLabel: string; icon: typeof LayoutDashboard; group: 'production' | 'content' | 'tools' }> = [
    { id: 'live', label: t.nav5.liveControl, shortLabel: lang === 'ar' ? 'التحكم' : 'Control', icon: LayoutDashboard, group: 'production' },
    { id: 'bibleHymns', label: t.nav5.bibleHymns, shortLabel: lang === 'ar' ? 'الكتاب' : 'Bible', icon: BookOpen, group: 'content' },
    { id: 'presentations', label: t.nav5.presentations, shortLabel: lang === 'ar' ? 'العروض' : 'Slides', icon: Presentation, group: 'content' },
    { id: 'mediaLibrary', label: t.nav5.mediaLibrary, shortLabel: lang === 'ar' ? 'المكتبة' : 'Library', icon: FolderOpen, group: 'content' },
    { id: 'connectStage', label: t.nav5.connectStage, shortLabel: lang === 'ar' ? 'المنصة' : 'Connect', icon: Share2, group: 'tools' },
    { id: 'aiAssistant', label: t.nav5.aiAssistant, shortLabel: lang === 'ar' ? 'المساعد' : 'AI', icon: Sparkles, group: 'tools' },
    { id: 'settings', label: t.nav5.settingsManagement, shortLabel: lang === 'ar' ? 'الإعدادات' : 'Settings', icon: Settings, group: 'tools' },
  ];
  const navGroups: Array<{ key: 'production' | 'content' | 'tools'; label: string }> = [
    { key: 'production', label: lang === 'ar' ? 'البث والإنتاج' : 'Production' },
    { key: 'content', label: lang === 'ar' ? 'المحتوى والخدمة' : 'Content' },
    { key: 'tools', label: lang === 'ar' ? 'الجمهور والأدوات' : 'Connect & Tools' },
  ];

  // Primary 4 mobile bottom nav items + More overflow sheet for Presentations, Connect & Settings
  const mobilePrimaryNavIds: MainSectionKey[] = ['live', 'bibleHymns', 'mediaLibrary', 'aiAssistant'];

  const handleNavigateAppView = (
    section: MainSectionKey | string,
    subTab?: string
  ) => {
    setMobileMoreOpen(false);
    // Backwards-compatible mapping for relocated modules
    if (section === 'live' && subTab === 'voice') {
      setActiveSection('aiAssistant');
      return;
    }
    if (section === 'live' && subTab === 'servicePlanner') {
      setMediaLibrarySubTab('planner');
      setActiveSection('mediaLibrary');
      return;
    }
    if (section === 'live' && subTab === 'displays') {
      setSettingsSubTab('displays');
      setActiveSection('settings');
      return;
    }
    if (section === 'aiAssistant') {
      setActiveSection('aiAssistant');
      return;
    }
    if (section === 'live') {
      setActiveSection('live');
      if (subTab === 'quickService' || subTab === 'console') {
        setLiveSubTab(subTab);
      } else {
        setLiveSubTab('console');
      }
      return;
    }
    if (section === 'bibleHymns') {
      setActiveSection('bibleHymns');
      if (subTab === 'bible' || subTab === 'hymns' || subTab === 'smartSearch') {
        setBibleHymnsSubTab(subTab);
      }
      return;
    }
    if (section === 'presentations') {
      setActiveSection('presentations');
      if (
        subTab === 'stage' ||
        subTab === 'announcements' ||
        subTab === 'templatesStudio' ||
        subTab === 'transitions' ||
        subTab === 'decksMedia'
      ) {
        setPresentationsSubTab(subTab);
      }
      return;
    }
    if (section === 'mediaLibrary') {
      setActiveSection('mediaLibrary');
      if (
        subTab === 'files' ||
        subTab === 'planner' ||
        subTab === 'calendar' ||
        subTab === 'savedHymns' ||
        subTab === 'history' ||
        subTab === 'audioMixer'
      ) {
        setMediaLibrarySubTab(subTab);
      }
      return;
    }
    if (section === 'settings') {
      setActiveSection('settings');
      if (
        subTab === 'general' ||
        subTab === 'displays' ||
        subTab === 'remote' ||
        subTab === 'reports' ||
        subTab === 'database' ||
        subTab === 'about'
      ) {
        setSettingsSubTab(subTab);
      }
      return;
    }
    if (section === 'connectStage') {
      setActiveSection('connectStage');
      if (subTab === 'connect' || subTab === 'stage' || subTab === 'qr') {
        setConnectStageSubTab(subTab);
      }
      return;
    }
  };

  const isQuickServiceActive = activeSection === 'live' && liveSubTab === 'quickService';
  const isLiveActive = Boolean(state?.isPresenting && !state?.isBlackScreen);

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] flex transition-colors duration-200 overflow-x-clip">
      {/* Desktop / Tablet Collapsible Compact Studio Sidebar */}
      <aside
        className={`hidden lg:flex shrink-0 flex-col border-e border-[var(--border-hairline)] bg-[var(--bg-surface)] transition-[width] duration-200 ease-[var(--ease-editorial)] sticky top-0 h-screen ${
          sidebarCollapsed ? 'w-[68px] px-2 py-3.5' : 'w-[236px] px-3 py-3.5'
        }`}
      >
        {/* Brand Header */}
        <div
          className={`pb-3 mb-3 border-b border-[var(--border-hairline)] flex items-center ${
            sidebarCollapsed ? 'justify-center' : 'justify-between px-1'
          }`}
        >
          <div className={`flex items-center gap-2.5 min-w-0 ${sidebarCollapsed ? 'justify-center' : ''}`}>
            <ChurchlyAppIcon size={32} />
            {!sidebarCollapsed && (
              <div className="min-w-0">
                <div className="text-sm font-bold tracking-tight text-[var(--text-primary)] whitespace-nowrap leading-tight">
                  {t.appName}
                </div>
                <div className="text-[10.5px] leading-tight text-[var(--text-muted)] truncate mt-0.5">{t.appSubtitle}</div>
              </div>
            )}
          </div>
          {!sidebarCollapsed && (
            <button
              type="button"
              onClick={() => setSidebarCollapsed(true)}
              aria-label={lang === 'ar' ? 'طي القائمة الجانبية' : 'Collapse sidebar'}
              title={lang === 'ar' ? 'طي القائمة' : 'Collapse sidebar'}
              className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-subtle)] transition-colors shrink-0 cursor-pointer"
            >
              <ChevronRight className="w-3.5 h-3.5 ltr:rotate-180" />
            </button>
          )}
        </div>

        <nav
          className="flex-1 space-y-3 overflow-y-auto no-scrollbar"
          aria-label={lang === 'ar' ? 'القائمة الرئيسية' : 'Primary Navigation'}
        >
          {navGroups.map((group, gIdx) => {
            const items = navItems.filter((n) => n.group === group.key);
            return (
              <div key={group.key} className={gIdx > 0 ? 'pt-2 border-t border-[var(--border-hairline)]/70' : ''}>
                {!sidebarCollapsed && (
                  <div className="px-2.5 pb-1 text-[10px] font-semibold tracking-wide text-[var(--text-muted)] select-none">
                    {group.label}
                  </div>
                )}
                <div className="space-y-0.5">
                  {items.map((item) => {
                    const Icon = item.icon;
                    const active = activeSection === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        data-testid={`nav-section-${item.id}`}
                        aria-current={active ? 'page' : undefined}
                        title={sidebarCollapsed ? item.label : undefined}
                        onClick={() => {
                          setActiveSection(item.id);
                          if (item.id === 'live' && liveSubTab !== 'console') {
                            setLiveSubTab('console');
                          }
                        }}
                        className={`relative w-full flex items-center ${
                          sidebarCollapsed ? 'justify-center px-2' : 'gap-2.5 px-2.5'
                        } py-2 min-h-[38px] rounded-lg text-xs transition-colors duration-150 whitespace-nowrap cursor-pointer ${
                          active
                            ? 'text-[var(--accent-primary-fg)] font-semibold'
                            : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-subtle)] hover:text-[var(--text-primary)] font-medium'
                        }`}
                      >
                        {active && (
                          <motion.span
                            layoutId="churchly-sidebar-indicator"
                            transition={prefersReduced ? { duration: 0 } : INDICATOR_SPRING}
                            aria-hidden="true"
                            className="absolute inset-0 rounded-lg bg-gradient-to-r from-[var(--accent-primary)] to-[var(--accent-primary-hover)] border border-[color-mix(in_srgb,var(--accent-aqua)_34%,transparent)] shadow-[var(--shadow-sm)]"
                          >
                            <span
                              aria-hidden="true"
                              className="absolute start-1 top-1.5 bottom-1.5 w-[3px] rounded-full bg-[var(--accent-turquoise)]"
                            />
                          </motion.span>
                        )}
                        <Icon className={`relative z-10 w-4 h-4 shrink-0 ${active ? 'text-[var(--accent-aqua)]' : ''}`} />
                        {!sidebarCollapsed && <span className="relative z-10 truncate">{item.label}</span>}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}

          {sidebarCollapsed && (
            <button
              type="button"
              onClick={() => setSidebarCollapsed(false)}
              aria-label={lang === 'ar' ? 'توسيع القائمة الجانبية' : 'Expand sidebar'}
              title={lang === 'ar' ? 'توسيع القائمة' : 'Expand sidebar'}
              className="w-full flex items-center justify-center py-2 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-subtle)] transition-colors mt-1 cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5 ltr:rotate-180" />
            </button>
          )}
        </nav>

        {/* Footer Controls: Sync Status + Theme + Language */}
        <div className="pt-3 mt-3 border-t border-[var(--border-hairline)] space-y-2 text-xs text-[var(--text-secondary)]">
          {!sidebarCollapsed && (
            <div className="flex items-center justify-between px-1.5 tabular-nums text-[11px]">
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

          <div className={`flex ${sidebarCollapsed ? 'flex-col gap-1.5' : 'gap-1.5'}`}>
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
              className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 min-h-[34px] rounded-lg studio-btn-secondary text-[11px] font-medium cursor-pointer ${
                sidebarCollapsed ? 'px-2' : 'px-2.5'
              }`}
            >
              {uiTheme === 'dark' ? <Sun className="w-3.5 h-3.5 shrink-0 text-[var(--accent-orange)]" /> : <Moon className="w-3.5 h-3.5 shrink-0 text-[var(--accent-ink)]" />}
              {!sidebarCollapsed && (
                <span className="truncate">
                  {uiTheme === 'dark' ? (lang === 'ar' ? 'فاتح' : 'Light') : lang === 'ar' ? 'داكن' : 'Dark'}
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
              className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 min-h-[34px] rounded-lg studio-btn-secondary text-[11px] font-medium cursor-pointer ${
                sidebarCollapsed ? 'px-2' : 'px-2.5'
              }`}
            >
              <Globe className="w-3.5 h-3.5 shrink-0" />
              {!sidebarCollapsed && <span className="truncate">{lang === 'ar' ? 'EN' : 'عربي'}</span>}
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Clean 3-Zone Top Bar */}
        <header className="flex items-center justify-between gap-2 sm:gap-4 px-3 sm:px-5 h-[50px] sm:h-[52px] border-b border-[var(--border-hairline)] bg-[var(--bg-surface)]/95 backdrop-blur-md sticky top-0 z-30">
          {/* Zone 1: Compact Brand (mobile) + Active Section Title + Live Status */}
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="lg:hidden inline-flex">
              <ChurchlyAppIcon size={28} />
            </span>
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
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              data-testid="open-global-search"
              aria-label={t.globalSearchLabel}
              title={t.globalSearchLabel}
              onClick={() => setGlobalSearchOpen(true)}
              className="inline-flex items-center justify-center gap-1.5 sm:gap-2 px-2.5 sm:px-3 min-h-[34px] text-xs font-medium studio-btn-secondary rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Search className="w-3.5 h-3.5 text-[var(--accent-ink)]" />
              <span className="hidden sm:inline">{t.globalSearchLabel}</span>
              <span className="hidden xl:inline-flex studio-kbd ms-1" dir="ltr">Ctrl K</span>
            </button>

            <button
              type="button"
              data-testid="toggle-quick-service"
              aria-label={t.quickServiceModeLabel}
              title={t.quickServiceModeLabel}
              onClick={() => {
                if (isQuickServiceActive) {
                  setLiveSubTab('console');
                } else {
                  setActiveSection('live');
                  setLiveSubTab('quickService');
                }
              }}
              className={`inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 min-h-[34px] text-xs font-medium rounded-lg border transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer ${
                isQuickServiceActive
                  ? 'bg-[var(--accent-secondary-tint)] border-[var(--accent-turquoise)] text-[var(--accent-ink)] font-semibold'
                  : 'studio-btn-secondary'
              }`}
            >
              <Zap className={`w-3.5 h-3.5 ${isQuickServiceActive ? 'text-[var(--accent-secondary)]' : 'text-[var(--accent-orange-ink)]'}`} />
              <span className="hidden sm:inline">{t.quickServiceModeLabel}</span>
            </button>

            <button
              type="button"
              data-testid="topbar-toggle-theme"
              onClick={(e) => toggleTheme(e)}
              aria-label={uiTheme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              title={uiTheme === 'dark' ? (lang === 'ar' ? 'الوضع الفاتح' : 'Light Theme') : (lang === 'ar' ? 'الوضع الداكن' : 'Dark Theme')}
              className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg studio-btn-secondary shrink-0 cursor-pointer"
            >
              {uiTheme === 'dark' ? <Sun className="w-3.5 h-3.5 text-[var(--accent-orange)]" /> : <Moon className="w-3.5 h-3.5 text-[var(--accent-ink)]" />}
            </button>
          </div>

          {/* Zone 3: Primary Projector Action & Quick Window Lifecycle Controls */}
          <div className="relative flex items-center gap-1 shrink-0">
            <button
              type="button"
              data-testid="topbar-open-projector"
              onClick={() => handleOpenProjector('primary')}
              className="inline-flex items-center gap-1.5 px-3 sm:px-3.5 min-h-[34px] text-xs font-semibold studio-btn-primary rounded-lg whitespace-nowrap shrink-0 cursor-pointer shadow-[var(--shadow-sm)]"
            >
              <Monitor className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{t.actions.openProjector}</span>
              <span className="sm:hidden">{lang === 'ar' ? 'العرض' : 'Show'}</span>
              {state && state.connectedProjectors > 0 && (
                <span className="font-mono-tabular text-[10px] opacity-85">({state.connectedProjectors})</span>
              )}
            </button>

            <button
              type="button"
              data-testid="topbar-projector-menu-btn"
              aria-expanded={projectorMenuOpen}
              aria-haspopup="menu"
              onClick={() => setProjectorMenuOpen((v) => !v)}
              aria-label={lang === 'ar' ? 'خيارات نافذة العرض' : 'Projector window controls'}
              title={lang === 'ar' ? 'ملء الشاشة / إغلاق العرض' : 'Fullscreen / Close Projector'}
              className="hidden sm:inline-flex items-center justify-center min-h-[34px] min-w-[32px] px-1.5 rounded-lg studio-btn-secondary cursor-pointer"
            >
              <MoreHorizontal className="w-3.5 h-3.5" />
            </button>

            <AnimatePresence>
              {projectorMenuOpen && (
                <motion.div
                  initial={prefersReduced ? false : { opacity: 0, y: 4, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={prefersReduced ? { opacity: 0 } : { opacity: 0, y: 4, scale: 0.97 }}
                  transition={{ duration: prefersReduced ? 0 : 0.14, ease: EDITORIAL_EASE }}
                  role="menu"
                  className="absolute top-full end-0 mt-1.5 w-56 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-strong)] shadow-[var(--shadow-modal)] p-1.5 z-50 space-y-1"
                >
                  <button
                    type="button"
                    onClick={() => {
                      handleOpenProjector('primary');
                      setProjectorMenuOpen(false);
                    }}
                    className="w-full flex items-center gap-2 px-3 py-2 text-xs rounded-lg hover:bg-[var(--bg-surface-subtle)] text-[var(--text-primary)] cursor-pointer text-start"
                  >
                    <Monitor className="w-3.5 h-3.5 text-[var(--accent-ink)]" />
                    <span>{lang === 'ar' ? 'فتح شاشة البروجكتور' : 'Open Projector'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      handleFullscreenProjector('primary');
                      setProjectorMenuOpen(false);
                    }}
                    className="w-full flex items-center gap-2 px-3 py-2 text-xs rounded-lg hover:bg-[var(--bg-surface-subtle)] text-[var(--text-primary)] cursor-pointer text-start"
                  >
                    <Maximize2 className="w-3.5 h-3.5 text-[var(--accent-ink)]" />
                    <span>{lang === 'ar' ? 'ملء الشاشة' : 'Fullscreen Projector'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      handleCloseProjector('all');
                      setProjectorMenuOpen(false);
                    }}
                    className="w-full flex items-center gap-2 px-3 py-2 text-xs rounded-lg hover:bg-[var(--bg-surface-subtle)] text-[var(--semantic-danger)] cursor-pointer text-start"
                  >
                    <MonitorOff className="w-3.5 h-3.5" />
                    <span>{lang === 'ar' ? 'إغلاق شاشة العرض' : 'Close Projector'}</span>
                  </button>
                  <div className="border-t border-[var(--border-hairline)] my-1" />
                  <button
                    type="button"
                    onClick={() => {
                      handleNavigateAppView('settings', 'displays');
                      setProjectorMenuOpen(false);
                    }}
                    className="w-full flex items-center gap-2 px-3 py-2 text-xs rounded-lg hover:bg-[var(--bg-surface-subtle)] text-[var(--text-secondary)] cursor-pointer text-start"
                  >
                    <Settings className="w-3.5 h-3.5" />
                    <span>{lang === 'ar' ? 'إعدادات الشاشات المتعددة' : 'Multi-Display Settings'}</span>
                  </button>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </header>

        <main className="flex-1 p-3 sm:p-4 lg:p-5 pb-20 lg:pb-5 max-w-[1600px] w-full mx-auto">
          {!state ? (
            <div className="py-20 flex flex-col items-center justify-center gap-3 text-sm text-[var(--text-secondary)]">
              <div className="w-8 h-8 rounded-full border-2 border-[var(--accent-turquoise)] border-t-transparent animate-spin" />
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
              onDuplicatePlaylistCue={handleDuplicatePlaylistCue}
              onToggleSkipPlaylistCue={handleToggleSkipPlaylistCue}
              onRemovePlaylistCue={handleRemovePlaylistCue}
              onClearPlaylist={handleClearPlaylist}
              onEditLiveSlide={handleEditLiveSlide}
              onEditPreviewSlide={handleEditPreviewSlide}
              onRefreshState={refresh}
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
              onOpenAiAssistant={() => setActiveSection('aiAssistant')}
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
          ) : activeSection === 'connectStage' ? (
            <ConnectStageSection
              lang={lang}
              state={state}
              subTab={connectStageSubTab}
              onChangeSubTab={setConnectStageSubTab}
              onRefreshState={refresh}
            />
          ) : activeSection === 'mediaLibrary' ? (
            <MediaLibrarySection
              lang={lang}
              subTab={mediaLibrarySubTab}
              onChangeSubTab={setMediaLibrarySubTab}
              onRefreshPresentation={refresh}
              onPreviewMedia={handlePreviewMedia}
              onAddPlaylistCue={handleAddPlaylistCue}
              onReplayHistory={handleReplayHistory}
              onPresentHymn={(h) => handlePresentHymn(h, 0)}
              onPreviewHymn={(h) => handlePreviewHymn(h, 0)}
              onOpenPresentationsTab={(tab) => {
                setPresentationsSubTab(tab);
                setActiveSection('presentations');
              }}
              onOpenHymnsTab={() => {
                setBibleHymnsSubTab('hymns');
                setActiveSection('bibleHymns');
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
          ) : activeSection === 'aiAssistant' ? (
            <VoiceAssistantView
              lang={lang}
              state={state}
              defaultTranslation={defaultTranslation}
              aiMode={aiMode}
              aiModel={aiModel}
              userRole={userRole}
              allowOnlineHymnDiscovery={allowOnlineHymnDiscovery}
              autoOnlineHymnFallback={autoOnlineHymnFallback}
              aiStatus={aiStatus}
              onUpdateControls={handleUpdateControls}
              onConfirmSuggestion={handleConfirmSuggestion}
              onDismissSuggestion={handleDismissSuggestion}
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
              onNavigateAppView={handleNavigateAppView}
            />
          ) : (
            <SettingsManagementSection
              lang={lang}
              state={state}
              subTab={settingsSubTab}
              onChangeSubTab={setSettingsSubTab}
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

        {/* Crash Recovery / Session Continuation Confirmation Modal (#7) */}
        <AnimatedModal
          open={Boolean(pendingRecovery)}
          onClose={() => {}}
          ariaLabel={lang === 'ar' ? 'استعادة جلسة الخدمة السابقة' : 'Recover Previous Service Session'}
        >
          {pendingRecovery && (
            <div className="p-5 space-y-4" data-testid="crash-recovery-modal">
              <div className="space-y-1.5">
                <h3 className="text-base font-bold text-[var(--text-primary)]">
                  {lang === 'ar'
                    ? 'تم اكتشاف جلسة خدمة سابقة قيد التشغيل'
                    : 'Previous Live Service Session Detected'}
                </h3>
                <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                  {lang === 'ar'
                    ? `آخر حالة محفوظة: "${pendingRecovery.service_title || pendingRecovery.active_title}" (شريحة #${pendingRecovery.slide_index + 1}). تبقى الكاميرات والميكروفونات والبث متوقفة تماماً حتى تبدأها يدوياً.`
                    : `Last checkpoint: "${pendingRecovery.service_title || pendingRecovery.active_title}" (Slide #${pendingRecovery.slide_index + 1}). Cameras, microphones, and broadcasts remain strictly off unless you start them manually.`}
                </p>
              </div>

              <div className="flex flex-col sm:flex-row justify-end gap-2 pt-2 border-t border-[var(--border-hairline)]">
                <button
                  type="button"
                  data-testid="recovery-start-new-btn"
                  disabled={resolvingRecovery}
                  onClick={() => handleResolveRecovery('start_new')}
                  className="studio-btn-secondary px-3.5 min-h-[42px] rounded-xl text-xs font-medium cursor-pointer"
                >
                  {lang === 'ar' ? 'بدء جلسة جديدة' : 'Start New Session'}
                </button>
                <button
                  type="button"
                  data-testid="recovery-return-prep-btn"
                  disabled={resolvingRecovery}
                  onClick={() => handleResolveRecovery('return_to_prep')}
                  className="studio-btn-secondary px-3.5 min-h-[42px] rounded-xl text-xs font-semibold text-[var(--accent-ink)] cursor-pointer"
                >
                  {lang === 'ar' ? 'العودة للتحضير' : 'Return to Prep'}
                </button>
                <button
                  type="button"
                  data-testid="recovery-resume-btn"
                  disabled={resolvingRecovery}
                  onClick={() => handleResolveRecovery('resume')}
                  className="studio-btn-primary px-4 min-h-[42px] rounded-xl text-xs font-semibold cursor-pointer"
                >
                  {lang === 'ar' ? 'استئناف الجلسة الآن' : 'Resume Session'}
                </button>
              </div>
            </div>
          )}
        </AnimatedModal>

        {/* Persistent Background Audio Engine & Mini-Player */}
        <audio
          ref={bgAudioRef}
          src={activeAudioTrack?.streamUrl || undefined}
          onLoadedMetadata={(e) => setAudioDuration(e.currentTarget.duration || 0)}
          onTimeUpdate={(e) => setAudioTime(e.currentTarget.currentTime)}
          onPlay={() => {
            attachBgAudioToMixer();
            setAudioPlaying(true);
          }}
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

        <footer className="hidden lg:flex items-center justify-between px-5 py-2.5 border-t border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[11px] text-[var(--text-muted)] shrink-0">
          <div className="inline-flex items-center gap-2">
            <span className="font-semibold text-[var(--text-secondary)]">Churchly</span>
            <span aria-hidden="true">·</span>
            <span>Created and developed by Jonathan.</span>
          </div>
          <span dir="ltr">© 2026 Jonathan. All Rights Reserved.</span>
        </footer>

        {/* Mobile Bottom More Sheet (Presentations + Settings + Projector Controls + Language) */}
        <AnimatePresence>
          {mobileMoreOpen && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.14 }}
              onClick={() => setMobileMoreOpen(false)}
              className="lg:hidden fixed inset-0 z-40 bg-[#0F1B26]/55 backdrop-blur-xs flex items-end"
            >
              <motion.div
                initial={{ y: 24, opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                exit={{ y: 24, opacity: 0 }}
                transition={{ duration: 0.18, ease: EDITORIAL_EASE }}
                onClick={(e) => e.stopPropagation()}
                className="w-full bg-[var(--bg-surface)] border-t border-[var(--border-strong)] rounded-t-2xl p-4 pb-20 space-y-3 shadow-[var(--shadow-modal)]"
              >
                <div className="flex items-center justify-between pb-2 border-b border-[var(--border-hairline)]">
                  <span className="text-xs font-bold text-[var(--text-primary)]">
                    {lang === 'ar' ? 'المزيد والأدوات' : 'More Modules & Tools'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setMobileMoreOpen(false)}
                    aria-label={lang === 'ar' ? 'إغلاق' : 'Close'}
                    className="p-1.5 rounded-lg studio-btn-secondary cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    data-testid="mobile-nav-presentations"
                    aria-current={activeSection === 'presentations' ? 'page' : undefined}
                    onClick={() => {
                      setActiveSection('presentations');
                      setMobileMoreOpen(false);
                    }}
                    className={`flex items-center gap-1.5 px-2.5 min-h-[46px] rounded-xl text-xs font-semibold cursor-pointer ${
                      activeSection === 'presentations'
                        ? 'studio-btn-primary'
                        : 'studio-well text-[var(--text-primary)]'
                    }`}
                  >
                    <Presentation className="w-4 h-4 shrink-0" />
                    <span className="truncate">{t.nav5.presentations}</span>
                  </button>

                  <button
                    type="button"
                    data-testid="mobile-nav-connectStage"
                    aria-current={activeSection === 'connectStage' ? 'page' : undefined}
                    onClick={() => {
                      setActiveSection('connectStage');
                      setMobileMoreOpen(false);
                    }}
                    className={`flex items-center gap-1.5 px-2.5 min-h-[46px] rounded-xl text-xs font-semibold cursor-pointer ${
                      activeSection === 'connectStage'
                        ? 'studio-btn-primary'
                        : 'studio-well text-[var(--text-primary)]'
                    }`}
                  >
                    <Share2 className="w-4 h-4 shrink-0" />
                    <span className="truncate">{lang === 'ar' ? 'المنصة' : 'Connect'}</span>
                  </button>

                  <button
                    type="button"
                    data-testid="mobile-nav-settings"
                    aria-current={activeSection === 'settings' ? 'page' : undefined}
                    onClick={() => {
                      setActiveSection('settings');
                      setMobileMoreOpen(false);
                    }}
                    className={`flex items-center gap-1.5 px-2.5 min-h-[46px] rounded-xl text-xs font-semibold cursor-pointer ${
                      activeSection === 'settings'
                        ? 'studio-btn-primary'
                        : 'studio-well text-[var(--text-primary)]'
                    }`}
                  >
                    <Settings className="w-4 h-4 shrink-0" />
                    <span className="truncate">{t.nav5.settingsManagement}</span>
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      handleFullscreenProjector('primary');
                      setMobileMoreOpen(false);
                    }}
                    className="flex items-center justify-center gap-1.5 px-2 min-h-[44px] rounded-xl studio-btn-secondary text-[11px] font-medium cursor-pointer"
                  >
                    <Maximize2 className="w-3.5 h-3.5" />
                    <span>{lang === 'ar' ? 'ملء الشاشة' : 'Fullscreen'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      handleCloseProjector('all');
                      setMobileMoreOpen(false);
                    }}
                    className="flex items-center justify-center gap-1.5 px-2 min-h-[44px] rounded-xl studio-btn-secondary text-[11px] font-medium text-[var(--semantic-danger)] cursor-pointer"
                  >
                    <MonitorOff className="w-3.5 h-3.5" />
                    <span>{lang === 'ar' ? 'إغلاق العرض' : 'Close Show'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const nextLang: UILanguage = lang === 'ar' ? 'en' : 'ar';
                      setLang(nextLang);
                      persistSetting({ ui_language: nextLang });
                    }}
                    className="flex items-center justify-center gap-1.5 px-2 min-h-[44px] rounded-xl studio-btn-secondary text-[11px] font-medium cursor-pointer"
                  >
                    <Globe className="w-3.5 h-3.5" />
                    <span>{lang === 'ar' ? 'English' : 'العربية'}</span>
                  </button>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Fixed Mobile Bottom Navigation Bar */}
        <nav
          data-testid="mobile-bottom-nav"
          aria-label={lang === 'ar' ? 'شريط التنقل السفلي' : 'Mobile Bottom Navigation'}
          className="lg:hidden fixed bottom-0 inset-x-0 z-40 border-t border-[var(--border-hairline)] bg-[var(--bg-surface)]/95 backdrop-blur-md pb-safe shadow-[0_-4px_16px_rgba(0,0,0,0.08)]"
        >
          <div className="grid grid-cols-5 items-stretch h-[56px]">
            {mobilePrimaryNavIds.map((id) => {
              const item = navItems.find((n) => n.id === id)!;
              const Icon = item.icon;
              const active = activeSection === id && !mobileMoreOpen;
              return (
                <button
                  key={id}
                  type="button"
                  data-testid={`mobile-nav-${id}`}
                  aria-current={active ? 'page' : undefined}
                  onClick={() => {
                    setActiveSection(id);
                    setMobileMoreOpen(false);
                    if (id === 'live' && liveSubTab !== 'console') {
                      setLiveSubTab('console');
                    }
                  }}
                  className={`relative flex flex-col items-center justify-center gap-0.5 min-h-[48px] px-1 text-[10px] transition-colors cursor-pointer ${
                    active
                      ? 'text-[var(--text-primary)] font-semibold'
                      : 'text-[var(--text-secondary)] font-medium'
                  }`}
                >
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute top-0 inset-x-3 h-[2.5px] rounded-full bg-[var(--accent-turquoise)]"
                    />
                  )}
                  <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[var(--accent-secondary)]' : ''}`} />
                  <span className="truncate max-w-full leading-tight">{item.shortLabel}</span>
                </button>
              );
            })}

            <button
              type="button"
              data-testid="mobile-nav-more"
              aria-expanded={mobileMoreOpen}
              onClick={() => setMobileMoreOpen((v) => !v)}
              className={`relative flex flex-col items-center justify-center gap-0.5 min-h-[48px] px-1 text-[10px] transition-colors cursor-pointer ${
                mobileMoreOpen || activeSection === 'presentations' || activeSection === 'settings' || activeSection === 'connectStage'
                  ? 'text-[var(--text-primary)] font-semibold'
                  : 'text-[var(--text-secondary)] font-medium'
              }`}
            >
              {(mobileMoreOpen || activeSection === 'presentations' || activeSection === 'settings' || activeSection === 'connectStage') && (
                <span
                  aria-hidden="true"
                  className="absolute top-0 inset-x-3 h-[2.5px] rounded-full bg-[var(--accent-turquoise)]"
                />
              )}
              <MoreHorizontal className="w-4 h-4 shrink-0" />
              <span className="truncate max-w-full leading-tight">{t.nav5.more}</span>
            </button>
          </div>
        </nav>
      </div>
    </div>
  );
}
