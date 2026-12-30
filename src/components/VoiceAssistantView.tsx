import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Database,
  Edit3,
  Eraser,
  ExternalLink,
  Eye,
  Globe,
  History,
  Layers,
  Loader2,
  MessageSquarePlus,
  MonitorPlay,
  OctagonAlert,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Save,
  Search,
  Send,
  Shield,
  Sparkles,
  Square,
  Trash2,
  Undo2,
  WifiOff,
  X,
} from 'lucide-react';
import {
  appendMessagesToActiveThread,
  clearAllAgentMemory,
  clearVisibleChatInMemory,
  createThreadInMemory,
  deleteThreadInMemory,
  filterThreadsInMemory,
  loadAgentMemory,
  renameThreadInMemory,
  saveAgentMemory,
  selectThreadInMemory,
  type AgentChatMessage,
  type AgentLocalMemoryState,
} from '../agent/localMemoryManager';
import { analyzeIntentInWorker } from '../agent/nluWorkerClient';
import { inspectDeviceAiCapabilities } from '../agent/offlineModelManager';
import { OfflineTranslationUnavailableError, translateTextLocally } from '../agent/offlineTranslationEngine';
import type {
  AgentAction,
  AgentContextSnapshot,
  AgentExecutionResult,
  AgentPermissionCategory,
  AgentPermissionConfig,
  AgentPlan,
  AgentSessionContextPayload,
  DeviceAiCapabilities,
  PermissionMode,
  UnifiedSearchResponse,
} from '../shared/agentTypes';
import type {
  AIMode,
  AgentRoleKey,
  AiMemoryRecord,
  AiProviderDescriptor,
  AiRequestStatus,
  BibleTranslationCode,
  PresentationSlide,
  PresentationState,
  UILanguage,
  UniversalHymnResult,
  UniversalSearchResponse,
} from '../shared/types';
import {
  AgentCapabilitiesPanel,
  type CapabilitiesSummary,
} from './agent/AgentCapabilitiesPanel';
import { AgentPermissionsPanel } from './agent/AgentPermissionsPanel';
import { useToast } from './ui/ToastProvider';

interface VoiceAssistantViewProps {
  lang: UILanguage;
  state: PresentationState;
  defaultTranslation: BibleTranslationCode;
  aiMode: AIMode;
  aiModel?: string;
  userRole?: AgentRoleKey;
  allowOnlineHymnDiscovery?: boolean;
  autoOnlineHymnFallback?: boolean;
  aiStatus?: AiRequestStatus | null;
  onUpdateControls: (updates: Record<string, unknown>) => void;
  onConfirmSuggestion: (id: string) => void;
  onDismissSuggestion: (id: string) => void;
  onChangeAIMode: (mode: AIMode) => void;
  onChangeAIModel?: (model: string) => void;
  onChangeUserRole?: (role: AgentRoleKey) => void;
  onToggleOnlineHymnDiscovery?: (val: boolean) => void;
  onNavigateAppView?: (
    section:
      | 'live'
      | 'liveStudio'
      | 'bibleHymns'
      | 'presentations'
      | 'mediaLibrary'
      | 'aiAssistant'
      | 'settings',
    subTab?: string
  ) => void;
}

type CompanionDrawerTab = 'threads' | 'memory' | 'activity' | 'permissions' | 'tools';

const PRIMARY_STARTER_PROMPTS = [
  {
    titleAr: 'افتح مزمور ٢٣',
    titleEn: 'Open Psalm 23',
    hintAr: 'عرض مباشر أو قراءة هادئة',
    hintEn: 'Display or read passage',
    query: 'افتح مزمور ٢٣',
  },
  {
    titleAr: 'دور على ترنيمة عن القيامة',
    titleEn: 'Find a Resurrection hymn',
    hintAr: 'بحث ذكي في مكتبة الترانيم',
    hintEn: 'Search hymn library',
    query: 'دورلي على ترنيمة عن القيامة',
  },
  {
    titleAr: 'جهز عظة عن المحبة',
    titleEn: 'Prepare a sermon on Love',
    hintAr: 'شرائح + نقاط للمتحدث',
    hintEn: 'Slides + speaker notes',
    query: 'جهز عظة عن المحبة',
  },
  {
    titleAr: 'هات آية بتتكلم عن المحبة',
    titleEn: 'Find a verse about Love',
    hintAr: 'اقتراح آيات مناسبة للاجتماع',
    hintEn: 'Match verses by topic',
    query: 'هات الآية اللي بتتكلم عن المحبة',
  },
  {
    titleAr: 'اعمل عرض 4 شرائح عن الصليب',
    titleEn: 'Create a 4-slide deck on the Cross',
    hintAr: 'تجهيز شرائح مرتبة قابلة للتعديل',
    hintEn: 'Editable multi-slide presentation',
    query: 'اعمل عرض تقديمي عن الصليب من 4 شرائح',
  },
  {
    titleAr: 'اعمل خطة اجتماع للشباب عن الرجاء',
    titleEn: 'Youth meeting plan on Hope',
    hintAr: 'ترانيم + آية + فقرات الاجتماع',
    hintEn: 'Hymns + Scripture + service order',
    query: 'اعمل خطة اجتماع للشباب عن الرجاء',
  },
];

const FOLLOWUP_TIPS = [
  { labelAr: 'افتح التاني', labelEn: 'Open #2', query: 'افتح التاني' },
  { labelAr: 'اعرضها بالإنجليزي', labelEn: 'Show in English', query: 'اعرضها بالإنجليزي' },
  { labelAr: 'افحص نواقص خطة الخدمة', labelEn: 'Audit service gaps', query: 'افحص نواقص خطة الخدمة' },
  { labelAr: 'هات الإصحاح اللي بعده', labelEn: 'Next chapter', query: 'هات الإصحاح اللي بعده' },
  { labelAr: 'رجّع الترنيمة اللي قبلها', labelEn: 'Restore previous', query: 'رجّع الترنيمة اللي قبلها' },
  { labelAr: 'ابحث عن ترنيمة بارك يا نفسي الرب أونلاين', labelEn: 'Online Hymn Search', query: 'دور على ترنيمة بارك يا نفسي الرب أونلاين' },
];

function renderFormattedText(text: string): React.ReactNode {
  if (!text) return null;
  const parts = text.split(/\*\*(.+?)\*\*/g);
  return parts.map((part, idx) =>
    idx % 2 === 1 ? (
      <strong key={idx} className="font-semibold text-[var(--accent-ink)]">
        {part}
      </strong>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    )
  );
}

export const VoiceAssistantView: React.FC<VoiceAssistantViewProps> = ({
  lang,
  state,
  defaultTranslation,
  aiMode,
  aiModel = '',
  userRole = 'director',
  allowOnlineHymnDiscovery = false,
  autoOnlineHymnFallback = false,
  onUpdateControls: _onUpdateControls,
  onConfirmSuggestion,
  onDismissSuggestion,
  onChangeAIMode,
  onNavigateAppView,
}) => {
  const isAr = lang === 'ar';
  const { pushToast } = useToast();

  const normalizedMode = aiMode === 'hybrid' ? 'offline' : aiMode;

  // Command input & orchestration state
  const [commandInput, setCommandInput] = useState('');
  const [planning, setPlanning] = useState(false);
  const [executing, setExecuting] = useState(false);
  const [activePlan, setActivePlan] = useState<AgentPlan | null>(null);
  const [editingActionId, setEditingActionId] = useState<string | null>(null);
  const [confirmDestructiveChecked, setConfirmDestructiveChecked] = useState(false);
  const [lastUndoId, setLastUndoId] = useState<string | null>(null);
  const [undoing, setUndoing] = useState(false);
  const inFlightActionIdsRef = useRef<Set<string>>(new Set());
  const [planError, setPlanError] = useState<string | null>(null);
  const [serverOfflineNotice, setServerOfflineNotice] = useState(false);
  const [showMoreStarters, setShowMoreStarters] = useState(false);
  const [streamingTranslation, setStreamingTranslation] = useState<string | null>(null);
  const [streamingAssistantText, setStreamingAssistantText] = useState<string>('');
  const [streamingStatusLabel, setStreamingStatusLabel] = useState<string>('');
  const [providersCatalog, setProvidersCatalog] = useState<AiProviderDescriptor[]>([]);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [localEngineStatus, setLocalEngineStatus] = useState<{
    deterministicNluReady: boolean;
    localLlmReady: boolean;
    localLlmState: 'verified_ready' | 'no_verified_llm';
    activeModel?: { name: string; runtimeType: string; lastLatencyMs: number } | null;
    policy?: { strictOfflineActive: boolean; blockedCount: number };
  } | null>(null);

  // Intelligent Hymn Discovery state
  const [missingHymnOfferQuery, setMissingHymnOfferQuery] = useState<string | null>(null);
  const [onlineDiscoveryResponse, setOnlineDiscoveryResponse] = useState<UniversalSearchResponse | null>(null);
  const [searchingHymnsOnline, setSearchingHymnsOnline] = useState(false);
  const [showAllOnlineResults, setShowAllOnlineResults] = useState(false);
  const [lyricsPreviewItem, setLyricsPreviewItem] = useState<UniversalHymnResult | null>(null);
  const [lyricsPreviewLoading, setLyricsPreviewLoading] = useState(false);
  const [lyricsPreviewTab, setLyricsPreviewTab] = useState<'lyrics' | 'slides'>('lyrics');
  const [lyricsMaxLines, setLyricsMaxLines] = useState<number>(4);
  const [formattedPreviewSlides, setFormattedPreviewSlides] = useState<PresentationSlide[]>([]);
  const [importingHymn, setImportingHymn] = useState(false);

  // Session context for natural Egyptian follow-ups & multi-turn hymns
  const [sessionContext, setSessionContext] = useState<AgentSessionContextPayload>({
    recentQueries: [],
    roleKey: userRole,
  });

  // Persistent local thread memory
  const [memory, setMemory] = useState<AgentLocalMemoryState>({
    enabled: true,
    activeThreadId: 'initial',
    threads: [],
    messages: [],
    recentCommands: [],
    auditLogs: [],
    storageBackend: 'indexeddb',
  });
  const [threadSearch, setThreadSearch] = useState('');
  const [renamingThreadId, setRenamingThreadId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [confirmDeleteThreadId, setConfirmDeleteThreadId] = useState<string | null>(null);
  const [confirmClearAllMemory, setConfirmClearAllMemory] = useState(false);

  // SQLite Long-Term AI Memory Inspector
  const [sqliteMemories, setSqliteMemories] = useState<AiMemoryRecord[]>([]);
  const [sqliteMemorySearch, setSqliteMemorySearch] = useState('');
  const [newMemKey, setNewMemKey] = useState('');
  const [newMemVal, setNewMemVal] = useState('');
  const [providerUsage, setProviderUsage] = useState<Array<{ providerId: string; calls: number; totalTokens: number; avgLatencyMs: number }>>([]);

  // Companion panel / drawer state
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<CompanionDrawerTab>('activity');
  const [permissions, setPermissions] = useState<AgentPermissionConfig | null>(null);
  const [savingPermissions, setSavingPermissions] = useState(false);
  const [capabilities, setCapabilities] = useState<CapabilitiesSummary | null>(null);
  const [contextSnapshot, setContextSnapshot] = useState<AgentContextSnapshot | null>(null);
  const [unifiedSearchQ, setUnifiedSearchQ] = useState('');
  const [unifiedSearchRes, setUnifiedSearchRes] = useState<UnifiedSearchResponse | null>(null);
  const [searchingUnified, setSearchingUnified] = useState(false);
  const [_deviceCaps, setDeviceCaps] = useState<DeviceAiCapabilities | null>(null);

  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const refreshModelsAndCaps = useCallback(async () => {
    try {
      const [caps, localRes] = await Promise.all([
        inspectDeviceAiCapabilities(),
        fetch('/api/ai/local-engine/status?probeOllama=false').catch(() => null),
      ]);
      setDeviceCaps(caps);
      if (localRes && localRes.ok) {
        setLocalEngineStatus(await localRes.json());
      }
    } catch {
      // ignore
    }
  }, []);

  const refreshSqliteMemories = useCallback(async (q?: string) => {
    try {
      const url = q ? `/api/ai/memory?q=${encodeURIComponent(q)}` : '/api/ai/memory';
      const [memRes, useRes] = await Promise.all([fetch(url), fetch('/api/ai/usage')]);
      if (memRes.ok) setSqliteMemories(await memRes.json());
      if (useRes.ok) setProviderUsage(await useRes.json());
    } catch {
      // ignore if offline
    }
  }, []);

  const refreshAgentServerData = useCallback(async () => {
    try {
      const [permRes, ctxRes, capRes, provRes, localRes] = await Promise.all([
        fetch('/api/agent/v2/permissions'),
        fetch('/api/agent/v2/context'),
        fetch('/api/agent/v2/capabilities'),
        fetch('/api/ai/providers/status'),
        fetch('/api/ai/local-engine/status?probeOllama=false'),
      ]);
      if (permRes.ok) setPermissions(await permRes.json());
      if (ctxRes.ok) setContextSnapshot(await ctxRes.json());
      if (capRes.ok) setCapabilities(await capRes.json());
      if (provRes.ok) {
        const pData = await provRes.json();
        if (Array.isArray(pData.providers)) setProvidersCatalog(pData.providers);
      }
      if (localRes.ok) {
        setLocalEngineStatus(await localRes.json());
      }
      setServerOfflineNotice(false);
    } catch {
      setServerOfflineNotice(true);
    }
  }, []);

  useEffect(() => {
    loadAgentMemory().then((loaded) => setMemory(loaded));
    refreshModelsAndCaps();
    refreshAgentServerData();
    refreshSqliteMemories();

    const onOnlineStatus = () => refreshModelsAndCaps();
    window.addEventListener('online', onOnlineStatus);
    window.addEventListener('offline', onOnlineStatus);
    return () => {
      window.removeEventListener('online', onOnlineStatus);
      window.removeEventListener('offline', onOnlineStatus);
    };
  }, [refreshModelsAndCaps, refreshAgentServerData, refreshSqliteMemories]);

  useEffect(() => {
    refreshAgentServerData();
  }, [state.activeTitle, state.currentSlideIndex, state.servicePlaylist.length, refreshAgentServerData]);

  useEffect(() => {
    setSessionContext((prev) => ({ ...prev, roleKey: userRole }));
  }, [userRole]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [memory.messages.length, activePlan?.taskId, streamingAssistantText, onlineDiscoveryResponse?.timestamp]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(160, Math.max(46, el.scrollHeight))}px`;
  }, [commandInput]);

  const appendMemoryUpdate = useCallback(
    async (updater: (prev: AgentLocalMemoryState) => AgentLocalMemoryState) => {
      setMemory((prev) => {
        const next = updater(prev);
        saveAgentMemory(next);
        return next;
      });
    },
    []
  );

  // --- Intelligent Hymn Discovery Handlers (Strict Separation from AI Mode) ---
  const handleDiscoverOnlineHymns = useCallback(
    async (query: string) => {
      const cleanQ = query.trim();
      if (!cleanQ) return;
      setSearchingHymnsOnline(true);
      setShowAllOnlineResults(false);
      try {
        const res = await fetch('/api/hymns/discover', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ query: cleanQ, language: 'all', allowOnline: true }),
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.error || `HTTP ${res.status}`);
        }
        const data = (await res.json()) as UniversalSearchResponse;
        setOnlineDiscoveryResponse(data);
        setMissingHymnOfferQuery(null);
        setSessionContext((prev) => ({
          ...prev,
          onlineSearchResults: data.results,
          activeOnlineHymn: data.results[0] || prev.activeOnlineHymn,
        }));

        const onlineCount = data.results.filter((r) => r.sourceOrigin === 'online').length;
        const localCount = data.results.length - onlineCount;
        const noteText =
          data.results.length > 0
            ? isAr
              ? `تم البحث عن "${cleanQ}" — وُجدت ${onlineCount} نتيجة عبر الإنترنت و ${localCount} محلياً. اختر الترنيمة لمعاينة كلماتها.`
              : `Discovered ${onlineCount} online and ${localCount} local results for "${cleanQ}". Choose a hymn to preview lyrics.`
            : isAr
            ? `لم يتم العثور على "${cleanQ}" في المصادر الموثوقة حالياً${!data.internetAvailable ? ' (تحقق من اتصال الإنترنت)' : ''}.`
            : `No results found for "${cleanQ}"${!data.internetAvailable ? ' (check internet connection)' : ''}.`;

        await appendMemoryUpdate((prev) =>
          appendMessagesToActiveThread(prev, [
            {
              id: `hd_${Date.now()}`,
              role: 'agent',
              text: noteText,
              intent: 'hymn_online_search',
              confidence: 0.9,
              timestamp: new Date().toISOString(),
            },
          ])
        );
      } catch (err) {
        pushToast((err as Error).message || (isAr ? 'تعذر البحث عبر الإنترنت' : 'Online search failed'), 'error');
      } finally {
        setSearchingHymnsOnline(false);
      }
    },
    [appendMemoryUpdate, isAr, pushToast]
  );

  const handleOpenLyricsPreview = useCallback(
    async (item: UniversalHymnResult) => {
      setLyricsPreviewLoading(true);
      setLyricsPreviewTab('lyrics');
      try {
        let hydrated = item;
        if ((!hydrated.slides || hydrated.slides.length === 0) && hydrated.sourceUrl && hydrated.canImportLyrics) {
          const res = await fetch('/api/universal-search/retrieve', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ url: hydrated.sourceUrl, providerId: hydrated.providerId }),
          });
          if (res.ok) {
            hydrated = (await res.json()) as UniversalHymnResult;
          }
        }
        const prevRes = await fetch('/api/hymns/discover/preview', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            item: hydrated,
            maxLinesPerSlide: lyricsMaxLines,
            loadIntoPreview: false,
          }),
        });
        if (prevRes.ok) {
          const prevData = (await prevRes.json()) as { item: UniversalHymnResult; formattedSlides: PresentationSlide[] };
          setLyricsPreviewItem(prevData.item);
          setFormattedPreviewSlides(prevData.formattedSlides || []);
          setSessionContext((prev) => ({ ...prev, activeOnlineHymn: prevData.item }));
        } else {
          setLyricsPreviewItem(hydrated);
          setSessionContext((prev) => ({ ...prev, activeOnlineHymn: hydrated }));
        }
      } catch (err) {
        pushToast((err as Error).message || (isAr ? 'تعذر جلب كلمات الترنيمة' : 'Could not fetch hymn lyrics'), 'error');
      } finally {
        setLyricsPreviewLoading(false);
      }
    },
    [isAr, lyricsMaxLines, pushToast]
  );

  const handleRefreshPreviewSlidesDensity = useCallback(
    async (item: UniversalHymnResult, maxLines: number, sendToOperatorPreview = false) => {
      setLyricsMaxLines(maxLines);
      try {
        const res = await fetch('/api/hymns/discover/preview', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            item,
            maxLinesPerSlide: maxLines,
            loadIntoPreview: sendToOperatorPreview,
          }),
        });
        if (res.ok) {
          const data = (await res.json()) as { formattedSlides: PresentationSlide[] };
          setFormattedPreviewSlides(data.formattedSlides || []);
          if (sendToOperatorPreview) {
            pushToast(
              isAr ? `تم إرسال "${item.title}" إلى شاشة المعاينة` : `Sent "${item.title}" to Preview`,
              'success'
            );
            refreshAgentServerData();
          }
        }
      } catch {
        // ignore
      }
    },
    [isAr, pushToast, refreshAgentServerData]
  );

  const handlePresentDiscoveredHymn = useCallback(
    async (item: UniversalHymnResult) => {
      try {
        const res = await fetch('/api/universal-search/present', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ item }),
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.error || `HTTP ${res.status}`);
        }
        setSessionContext((prev) => ({ ...prev, activeOnlineHymn: item }));
        pushToast(
          isAr ? `تم عرض "${item.title}" على شاشة الجمهور` : `Now presenting "${item.title}"`,
          'success'
        );
        refreshAgentServerData();
      } catch (err) {
        pushToast((err as Error).message || (isAr ? 'تعذر عرض الترنيمة' : 'Present failed'), 'error');
      }
    },
    [isAr, pushToast, refreshAgentServerData]
  );

  const handleImportDiscoveredHymn = useCallback(
    async (item: UniversalHymnResult) => {
      if (item.canImportLyrics === false) {
        pushToast(
          isAr
            ? 'حقوق النشر لهذا المصدر لا تسمح باستيراد الكلمات تلقائياً.'
            : 'Copyright/licensing terms forbid importing full lyrics from this source.',
          'error'
        );
        return;
      }
      setImportingHymn(true);
      try {
        const res = await fetch('/api/universal-search/import', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ item }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
        pushToast(
          data.alreadyExisted
            ? isAr
              ? `الترنيمة "${data.hymn.title}" موجودة بالفعل في المكتبة (تم منع التكرار)`
              : `"${data.hymn.title}" already exists in local library`
            : isAr
            ? `تم حفظ "${data.hymn.title}" في مكتبة الترانيم المحلية`
            : `Saved "${data.hymn.title}" to local hymn library`,
          'success'
        );
        setLyricsPreviewItem((prev) => (prev ? { ...prev, localHymnId: data.hymn.id } : prev));
        refreshAgentServerData();
      } catch (err) {
        pushToast((err as Error).message || (isAr ? 'تعذر حفظ الترنيمة' : 'Import failed'), 'error');
      } finally {
        setImportingHymn(false);
      }
    },
    [isAr, pushToast, refreshAgentServerData]
  );

  const executeSingleAction = useCallback(
    async (
      action: AgentAction,
      trigger: 'auto' | 'manual',
      confirmedDestructive = false
    ): Promise<AgentExecutionResult | null> => {
      // If user approved search_hymns_online on an offer card, trigger Hymn Discovery UI flow cleanly
      if (action.tool === 'search_hymns_online' && trigger === 'manual') {
        const q = String(action.payload?.query || missingHymnOfferQuery || '');
        if (q) {
          await handleDiscoverOnlineHymns(q);
          setActivePlan((prev) =>
            prev
              ? {
                  ...prev,
                  actions: prev.actions.map((a) =>
                    a.id === action.id ? { ...a, status: 'completed', resultSummary: `Searched online for "${q}"` } : a
                  ),
                }
              : null
          );
          return null;
        }
      }

      if (inFlightActionIdsRef.current.has(action.id)) {
        return null;
      }
      inFlightActionIdsRef.current.add(action.id);
      setExecuting(true);
      try {
        const res = await fetch('/api/agent/v2/execute', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action, trigger, confirmedDestructive, roleKey: userRole }),
        });
        const result = (await res.json()) as AgentExecutionResult;
        if (result.permissions) setPermissions(result.permissions);
        if (result.undoId) setLastUndoId(result.undoId);

        // Capture online hymn search or retrieved hymn data returned from backend tool execution
        if (result.data && (result.data as any).universalSearch) {
          const searchResp = (result.data as any).universalSearch as UniversalSearchResponse;
          setOnlineDiscoveryResponse(searchResp);
          setMissingHymnOfferQuery(null);
          setSessionContext((prev) => ({
            ...prev,
            onlineSearchResults: searchResp.results,
            activeOnlineHymn: searchResp.results[0] || prev.activeOnlineHymn,
          }));
        }
        if (result.data && (result.data as any).hymnResult) {
          const item = (result.data as any).hymnResult as UniversalHymnResult;
          setSessionContext((prev) => ({ ...prev, activeOnlineHymn: item }));
          if (action.tool === 'fetch_online_hymn_lyrics') {
            setLyricsPreviewItem(item);
          }
        }

        setActivePlan((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            actions: prev.actions.map((a) =>
              a.id === action.id
                ? {
                    ...a,
                    status: result.status,
                    resultSummary: result.resultSummary,
                    error: result.error,
                    undoId: result.undoId,
                    reversible: result.reversible,
                    undoStatus: result.undoStatus,
                    undoReversibility: result.undoReversibility,
                    undoExpiresAt: result.undoExpiresAt,
                    undoScopeLabelAr: result.undoScopeLabelAr,
                    undoScopeLabelEn: result.undoScopeLabelEn,
                    undoUnavailableReasonAr: result.undoUnavailableReasonAr,
                    undoUnavailableReasonEn: result.undoUnavailableReasonEn,
                    executedAt: result.executedAt,
                    durationMs: result.durationMs,
                    payload:
                      result.data && Array.isArray((result.data as any).slides)
                        ? { ...a.payload, slides: (result.data as any).slides }
                        : a.payload,
                  }
                : a
            ),
          };
        });

        await appendMemoryUpdate((prev) => ({
          ...prev,
          auditLogs: [
            {
              id: `audit_${Date.now()}_${action.id}`,
              actionId: action.id,
              category: action.category,
              tool: action.tool,
              status: result.status,
              summary: result.resultSummary || result.error || action.titleEn,
              trigger,
              timestamp: new Date().toISOString(),
            },
            ...prev.auditLogs,
          ].slice(0, 120),
        }));

        if (result.success) {
          if (action.tool === 'navigate_app_view' && result.data?.navigate && onNavigateAppView) {
            const nav = result.data.navigate as { section: string; subTab?: string };
            onNavigateAppView(
              nav.section as 'live' | 'liveStudio' | 'bibleHymns' | 'presentations' | 'mediaLibrary' | 'settings',
              nav.subTab
            );
          } else if (action.tool === 'translate_text' && !result.data?.grounded && action.payload?.text) {
            const txt = String(action.payload.text || '');
            const tLang: 'ar' | 'en' = action.payload.targetLang === 'ar' ? 'ar' : 'en';
            try {
              const trRes = await translateTextLocally({
                text: txt,
                targetLang: tLang,
                allowGrounding: false,
                onPartialResult: (partial) => setStreamingTranslation(partial),
              });
              setStreamingTranslation(null);
              if (trRes.translatedText) {
                const label = `${tLang === 'en' ? 'الترجمة المحلية' : 'Local Translation'} (${trRes.groundedSource || trRes.modelId}): ${trRes.translatedText}`;
                result.resultSummary = label;
                await appendMemoryUpdate((prev) =>
                  appendMessagesToActiveThread(prev, [
                    {
                      id: `tr_${Date.now()}`,
                      role: 'agent',
                      text: label,
                      intent: 'translation_request',
                      confidence: 0.94,
                      timestamp: new Date().toISOString(),
                    },
                  ])
                );
              }
            } catch (trErr) {
              setStreamingTranslation(null);
              if (trErr instanceof OfflineTranslationUnavailableError) {
                const msg = isAr ? trErr.messageAr : trErr.messageEn;
                result.resultSummary = msg;
                pushToast(msg, 'warning');
                refreshAgentServerData();
                refreshSqliteMemories();
                return result;
              }
            }
          }
          pushToast(result.resultSummary, 'success');
          refreshAgentServerData();
          refreshSqliteMemories();
        } else if (result.error) {
          pushToast(result.error, 'error');
        }
        return result;
      } catch (err: any) {
        pushToast(err?.message || (isAr ? 'تعذر التنفيذ الآن' : 'Execution failed'), 'error');
        return null;
      } finally {
        inFlightActionIdsRef.current.delete(action.id);
        setExecuting(false);
      }
    },
    [
      appendMemoryUpdate,
      handleDiscoverOnlineHymns,
      isAr,
      missingHymnOfferQuery,
      onNavigateAppView,
      pushToast,
      refreshAgentServerData,
      refreshSqliteMemories,
      userRole,
    ]
  );

  const submitCommand = useCallback(
    async (rawQuery: string) => {
      const trimmed = rawQuery.trim();
      if (!trimmed) return;

      setCommandInput('');
      setPlanError(null);
      setEditingActionId(null);
      setConfirmDestructiveChecked(false);
      setStreamingAssistantText('');
      setStreamingStatusLabel('');
      setMissingHymnOfferQuery(null);
      setPlanning(true);

      const userMsg: AgentChatMessage = {
        id: `u_${Date.now()}`,
        role: 'user',
        text: trimmed,
        timestamp: new Date().toISOString(),
      };

      await appendMemoryUpdate((prev) =>
        appendMessagesToActiveThread(prev, [userMsg], {
          recentCommand: trimmed,
          defaultTitle: isAr ? 'محادثة جديدة' : 'New Conversation',
        })
      );

      // Run client Web Worker NLU in parallel (100% offline inside browser worker)
      const workerResult = await analyzeIntentInWorker(trimmed);

      try {
        if (typeof navigator !== 'undefined' && navigator.onLine === false && normalizedMode !== 'offline') {
          throw new Error(
            isAr
              ? `تم تحديد المزود السحابي (${normalizedMode}) ولا يوجد اتصال بالإنترنت. لن يتم التحويل التلقائي.`
              : `Cloud provider (${normalizedMode}) requires internet. No silent fallback.`
          );
        }

        if (abortControllerRef.current) {
          abortControllerRef.current.abort();
        }
        const controller = new AbortController();
        abortControllerRef.current = controller;

        const effectiveOnlineHymns = allowOnlineHymnDiscovery || autoOnlineHymnFallback;
        const res = await fetch('/api/ai/orchestrate/stream', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            query: trimmed,
            providerId: normalizedMode,
            modelId: aiModel || undefined,
            roleKey: userRole,
            translation: defaultTranslation,
            allowOnlineHymnSearch: effectiveOnlineHymns,
            autoExecuteSafeActions: true,
            sessionId: memory.activeThreadId,
            sessionContext: {
              ...sessionContext,
              roleKey: userRole,
              lastUndoId: lastUndoId || undefined,
            },
          }),
        });

        if (!res.ok || !res.body) {
          const errJson = await res.json().catch(() => ({}));
          throw new Error(isAr ? errJson.errorAr || errJson.error || `HTTP ${res.status}` : errJson.error || `HTTP ${res.status}`);
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let resolvedPlan = null as AgentPlan | null;
        let streamErrorMsg: string | null = null;

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split('\n\n');
          buffer = frames.pop() || '';
          for (const frame of frames) {
            const line = frame
              .split('\n')
              .find((l) => l.startsWith('data:'));
            if (!line) continue;
            try {
              const ev = JSON.parse(line.slice(5).trim());
              if (ev.type === 'status') {
                setStreamingStatusLabel(isAr ? ev.messageAr || '' : ev.messageEn || '');
              } else if (ev.type === 'token' && typeof ev.chunk === 'string') {
                setStreamingAssistantText((prev) => prev + ev.chunk);
              } else if (ev.type === 'plan' && ev.plan) {
                resolvedPlan = ev.plan as AgentPlan;
              } else if (ev.type === 'execution' && Array.isArray(ev.results) && resolvedPlan !== null) {
                const rMap = new Map((ev.results as AgentExecutionResult[]).map((r) => [r.actionId, r]));
                const basePlan: AgentPlan = resolvedPlan;
                resolvedPlan = {
                  ...basePlan,
                  actions: basePlan.actions.map((a) => {
                    const hit = rMap.get(a.id);
                    return hit
                      ? {
                          ...a,
                          status: hit.status,
                          resultSummary: hit.resultSummary,
                          error: hit.error,
                          undoId: hit.undoId,
                          executedAt: hit.executedAt,
                          durationMs: hit.durationMs,
                        }
                      : a;
                  }),
                };
              } else if (ev.type === 'error') {
                streamErrorMsg = isAr ? ev.errorAr || ev.error : ev.error;
              }
            } catch {
              // ignore malformed SSE chunk
            }
          }
        }

        setStreamingAssistantText('');
        setStreamingStatusLabel('');

        if (streamErrorMsg) {
          throw new Error(streamErrorMsg);
        }

        if (!resolvedPlan) {
          throw new Error(isAr ? 'لم يتم استلام استجابة صالحة من المحرك' : 'Empty response from AI engine');
        }

        const plan = resolvedPlan;
        setServerOfflineNotice(false);
        setActivePlan(plan);

        // Handle Missing Hymn Discovery Offer or Online Search Results transparently
        if (plan.intent === 'hymn_missing_offer') {
          const searchAct = plan.actions.find((a) => a.tool === 'search_hymns_online');
          const missingQ = String(searchAct?.payload?.query || trimmed);
          if (autoOnlineHymnFallback) {
            await handleDiscoverOnlineHymns(missingQ);
          } else {
            setMissingHymnOfferQuery(missingQ);
          }
        } else if (plan.intent === 'hymn_online_search') {
          const searchAct = plan.actions.find((a) => a.tool === 'search_hymns_online');
          if (searchAct?.status === 'completed') {
            // Re-fetch recent online results if executed automatically server-side
            const q = String(searchAct.payload?.query || trimmed);
            const discRes = await fetch('/api/hymns/discover', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ query: q, language: 'all', allowOnline: true }),
            }).catch(() => null);
            if (discRes && discRes.ok) {
              const discData = (await discRes.json()) as UniversalSearchResponse;
              setOnlineDiscoveryResponse(discData);
              setSessionContext((prev) => ({
                ...prev,
                onlineSearchResults: discData.results,
                activeOnlineHymn: discData.results[0] || prev.activeOnlineHymn,
              }));
            }
          } else {
            setMissingHymnOfferQuery(String(searchAct?.payload?.query || trimmed));
          }
        } else if (plan.intent === 'hymn_preview_lyrics' && sessionContext.activeOnlineHymn) {
          await handleOpenLyricsPreview(sessionContext.activeOnlineHymn);
        } else if (plan.intent === 'hymn_split_slides' && sessionContext.activeOnlineHymn) {
          setLyricsPreviewItem(sessionContext.activeOnlineHymn);
          setLyricsPreviewTab('slides');
          await handleRefreshPreviewSlidesDensity(sessionContext.activeOnlineHymn, lyricsMaxLines, true);
        }

        // Update session context for follow-ups
        setSessionContext((prev) => ({
          ...prev,
          lastQuery: trimmed,
          lastTopic: workerResult.parsed.extractedTopic || prev.lastTopic,
          lastIntent: plan.intent,
          lastTranslation: defaultTranslation,
          lastCandidates: plan.candidates.length > 0 ? plan.candidates : prev.lastCandidates,
          recentQueries: [trimmed, ...(prev.recentQueries || [])].slice(0, 8),
          pendingSuggestions: plan.actions.filter((a) => a.status === 'awaiting_approval' || a.status === 'suggested'),
        }));

        const agentMsg: AgentChatMessage = {
          id: `a_${Date.now()}`,
          role: 'agent',
          text: isAr ? plan.responseAr : plan.responseEn,
          taskId: plan.taskId,
          intent: plan.intent,
          confidence: plan.confidence,
          timestamp: new Date().toISOString(),
        };

        await appendMemoryUpdate((prev) =>
          appendMessagesToActiveThread(prev, [agentMsg], {
            defaultTitle: isAr ? 'محادثة جديدة' : 'New Conversation',
          })
        );

        // Execute any 'executing' actions returned
        const autoActions = plan.actions.filter((a) => a.status === 'executing');
        for (const act of autoActions) {
          await executeSingleAction(act, 'auto', false);
        }

        // Ungrounded free-text local MarianMT fallback
        const translateAct = plan.actions.find((a) => a.tool === 'translate_text');
        if (plan.intent === 'translation_request' && translateAct && !translateAct.payload?.grounded && translateAct.payload?.text) {
          try {
            const tLang: 'ar' | 'en' = translateAct.payload.targetLang === 'ar' ? 'ar' : 'en';
            const trRes = await translateTextLocally({
              text: String(translateAct.payload.text),
              targetLang: tLang,
              allowGrounding: false,
              onPartialResult: (partial) => setStreamingTranslation(partial),
            });
            setStreamingTranslation(null);
            if (trRes.translatedText) {
              const finalLineAr = `الترجمة المحلية (${trRes.modelId}): «${trRes.translatedText}»`;
              const finalLineEn = `Local Translation (${trRes.modelId}): "${trRes.translatedText}"`;
              setActivePlan((prev) =>
                prev
                  ? {
                      ...prev,
                      summaryAr: finalLineAr,
                      summaryEn: finalLineEn,
                      responseAr: finalLineAr,
                      responseEn: finalLineEn,
                      actions: prev.actions.map((a) =>
                        a.id === translateAct.id
                          ? { ...a, status: 'completed', resultSummary: isAr ? finalLineAr : finalLineEn }
                          : a
                      ),
                    }
                  : prev
              );
              await appendMemoryUpdate((prev) =>
                appendMessagesToActiveThread(prev, [
                  {
                    id: `tr_msg_${Date.now()}`,
                    role: 'agent',
                    text: isAr ? finalLineAr : finalLineEn,
                    taskId: plan.taskId,
                    intent: 'translation_request',
                    confidence: 0.95,
                    timestamp: new Date().toISOString(),
                  },
                ])
              );
            }
          } catch (trErr) {
            setStreamingTranslation(null);
            if (trErr instanceof OfflineTranslationUnavailableError) {
              const msg = isAr ? trErr.messageAr : trErr.messageEn;
              setActivePlan((prev) =>
                prev
                  ? {
                      ...prev,
                      summaryAr: trErr.messageAr,
                      summaryEn: trErr.messageEn,
                      responseAr: trErr.messageAr,
                      responseEn: trErr.messageEn,
                      actions: prev.actions.map((a) =>
                        a.id === translateAct.id
                          ? { ...a, status: 'failed', resultSummary: msg }
                          : a
                      ),
                    }
                  : prev
              );
              await appendMemoryUpdate((prev) =>
                appendMessagesToActiveThread(prev, [
                  {
                    id: `tr_err_${Date.now()}`,
                    role: 'agent',
                    text: msg,
                    taskId: plan.taskId,
                    intent: 'translation_request',
                    confidence: 1,
                    timestamp: new Date().toISOString(),
                  },
                ])
              );
              pushToast(msg, 'warning');
            }
          }
        }

        refreshAgentServerData();
        refreshSqliteMemories();
      } catch (err) {
        setStreamingAssistantText('');
        setStreamingStatusLabel('');
        if ((err as Error)?.name === 'AbortError') {
          await appendMemoryUpdate((prev) =>
            appendMessagesToActiveThread(prev, [
              {
                id: `sys_stop_${Date.now()}`,
                role: 'system',
                text: isAr ? 'تم إيقاف التوليد بناءً على طلبك.' : 'Generation stopped by operator.',
                timestamp: new Date().toISOString(),
              },
            ])
          );
          return;
        }
        const msg = (err as Error)?.message || '';
        const isReachabilityError = /Failed to fetch|NetworkError|ECONNREFUSED/i.test(msg);
        if (isReachabilityError) setServerOfflineNotice(true);
        const errorText = isReachabilityError
          ? isAr
            ? 'تعذر الوصول إلى خادم تشيرشلي المحلي لتنفيذ الطلب، مع استمرار عمل الفهم والذاكرة محلياً.'
            : 'Local Churchly server is currently unreachable while local browser understanding remains active.'
          : msg;
        setPlanError(errorText);
        await appendMemoryUpdate((prev) =>
          appendMessagesToActiveThread(prev, [
            {
              id: `sys_${Date.now()}`,
              role: 'system',
              text: errorText,
              intent: workerResult.parsed.kind,
              confidence: workerResult.parsed.confidence,
              timestamp: new Date().toISOString(),
            },
          ])
        );
      } finally {
        abortControllerRef.current = null;
        setPlanning(false);
      }
    },
    [
      aiModel,
      allowOnlineHymnDiscovery,
      appendMemoryUpdate,
      autoOnlineHymnFallback,
      defaultTranslation,
      executeSingleAction,
      handleDiscoverOnlineHymns,
      handleOpenLyricsPreview,
      handleRefreshPreviewSlidesDensity,
      isAr,
      lastUndoId,
      lyricsMaxLines,
      memory.activeThreadId,
      normalizedMode,
      refreshAgentServerData,
      refreshSqliteMemories,
      sessionContext,
      userRole,
    ]
  );

  const handleExecuteSelected = async () => {
    if (!activePlan) return;
    const selected = activePlan.actions.filter(
      (a) => a.selected && a.status !== 'completed' && a.status !== 'cancelled'
    );
    if (selected.length === 0) return;

    const needsDestructiveConfirm = selected.some(
      (a) =>
        a.category === 'delete_files' ||
        (a.tool === 'edit_service_plan' &&
          (a.payload?.operation === 'clear' || a.payload?.operation === 'load'))
    );
    if (needsDestructiveConfirm && !confirmDestructiveChecked) {
      pushToast(
        isAr ? 'يرجى تأكيد الموافقة على هذا الإجراء الحساس أو الحذف أولاً' : 'Please confirm the sensitive/destructive action first',
        'error'
      );
      return;
    }

    setExecuting(true);
    try {
      const res = await fetch('/api/agent/v2/execute-batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          actions: selected,
          trigger: 'manual',
          confirmedDestructive: confirmDestructiveChecked,
          roleKey: userRole,
        }),
      });
      const data = (await res.json()) as { results: AgentExecutionResult[] };
      const results = data.results || [];
      const resMap = new Map(results.map((r) => [r.actionId, r]));

      const lastSuccess = [...results].reverse().find((r) => r.success && r.undoId);
      if (lastSuccess?.undoId) setLastUndoId(lastSuccess.undoId);
      const lastPerm = [...results].reverse().find((r) => r.permissions)?.permissions;
      if (lastPerm) setPermissions(lastPerm);

      setActivePlan((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          actions: prev.actions.map((a) => {
            const r = resMap.get(a.id);
            return r
              ? {
                  ...a,
                  status: r.status,
                  resultSummary: r.resultSummary,
                  error: r.error,
                  undoId: r.undoId,
                  reversible: r.reversible,
                  undoStatus: r.undoStatus,
                  undoReversibility: r.undoReversibility,
                  undoExpiresAt: r.undoExpiresAt,
                  undoScopeLabelAr: r.undoScopeLabelAr,
                  undoScopeLabelEn: r.undoScopeLabelEn,
                  undoUnavailableReasonAr: r.undoUnavailableReasonAr,
                  undoUnavailableReasonEn: r.undoUnavailableReasonEn,
                  executedAt: r.executedAt,
                  durationMs: r.durationMs,
                  payload:
                    r.data && Array.isArray(resultPayloadSlides(r.data))
                      ? { ...a.payload, slides: resultPayloadSlides(r.data) }
                      : a.payload,
                }
              : a;
          }),
        };
      });

      const okCount = results.filter((r) => r.success).length;
      if (okCount > 0) {
        pushToast(
          isAr ? `تم تنفيذ ${okCount} من ${results.length} خطوات بنجاح` : `Completed ${okCount}/${results.length} steps`,
          'success'
        );
        refreshAgentServerData();
        refreshSqliteMemories();
      }
    } finally {
      setExecuting(false);
    }
  };

  const syncUndoStackTip = async () => {
    try {
      const hRes = await fetch('/api/agent/v2/undo-history');
      if (hRes.ok) {
        const hData = (await hRes.json()) as { latestUndoId?: string | null };
        setLastUndoId(hData.latestUndoId || null);
      }
    } catch {
      // keep existing UI state if offline
    }
  };

  const handleUndo = async () => {
    if (!lastUndoId || undoing) return;
    const requestedUndoId = lastUndoId;
    setUndoing(true);
    try {
      const res = await fetch('/api/agent/v2/undo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ undoId: requestedUndoId }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        const msg = isAr
          ? data.summaryAr || 'تم التراجع عن العملية بنجاح واستعادة الحالة السابقة.'
          : data.summaryEn || 'Undo completed successfully.';
        pushToast(msg, data.partialReversal ? 'info' : 'success');
        setActivePlan((prev) =>
          prev
            ? {
                ...prev,
                actions: prev.actions.map((a) =>
                  a.undoId === requestedUndoId ? { ...a, undoStatus: 'undone' } : a
                ),
              }
            : prev
        );
        setLastUndoId(data.nextUndoId ?? null);
        refreshAgentServerData();
      } else {
        const errStatus = data.status as
          | 'expired'
          | 'conflict'
          | 'forbidden'
          | 'not_found'
          | 'failed'
          | undefined;
        const msg = isAr
          ? data.summaryAr || data.error || 'تعذر تنفيذ التراجع أو انتهت صلاحيته.'
          : data.summaryEn || data.error || 'Undo failed or is no longer available.';
        pushToast(msg, 'error');
        if (errStatus === 'expired' || errStatus === 'not_found' || res.status === 410 || res.status === 404) {
          setActivePlan((prev) =>
            prev
              ? {
                  ...prev,
                  actions: prev.actions.map((a) =>
                    a.undoId === requestedUndoId ? { ...a, undoStatus: 'expired' } : a
                  ),
                }
              : prev
          );
          await syncUndoStackTip();
        } else if (errStatus === 'conflict' || res.status === 409) {
          setActivePlan((prev) =>
            prev
              ? {
                  ...prev,
                  actions: prev.actions.map((a) =>
                    a.undoId === requestedUndoId ? { ...a, undoStatus: 'conflict' } : a
                  ),
                }
              : prev
          );
        }
      }
    } catch {
      pushToast(isAr ? 'تعذر الاتصال بالخادم لتنفيذ التراجع.' : 'Could not reach server to perform undo.', 'error');
    } finally {
      setUndoing(false);
    }
  };

  const handleEmergencyStop = async () => {
    try {
      await fetch('/api/agent/v2/emergency-stop', { method: 'POST' });
    } catch {
      // ignore if offline
    }
    setActivePlan((prev) =>
      prev
        ? {
            ...prev,
            actions: prev.actions.map((a) =>
              a.status === 'completed' ? a : { ...a, status: 'cancelled' }
            ),
          }
        : null
    );
    pushToast(isAr ? 'تم إيقاف المساعد فوراً وحفظ الأمان' : 'Assistant stopped immediately', 'info');
  };

  const handleUpdatePermissions = async (patch: {
    directExecution?: boolean;
    modes?: Partial<Record<AgentPermissionCategory, PermissionMode>>;
    preset?: 'safe_readonly' | 'assistive' | 'live_assisted';
  }) => {
    setSavingPermissions(true);
    try {
      const res = await fetch('/api/agent/v2/permissions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      if (res.ok) {
        setPermissions(await res.json());
        pushToast(isAr ? 'تم حفظ إعدادات الأمان' : 'Safety settings saved', 'success');
      }
    } finally {
      setSavingPermissions(false);
    }
  };

  const handleUnifiedSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!unifiedSearchQ.trim()) return;
    setSearchingUnified(true);
    try {
      const res = await fetch(
        `/api/agent/v2/search?q=${encodeURIComponent(unifiedSearchQ.trim())}&translation=${defaultTranslation}`
      );
      if (res.ok) setUnifiedSearchRes(await res.json());
    } finally {
      setSearchingUnified(false);
    }
  };

  const handleSaveManualMemory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMemKey.trim() || !newMemVal.trim()) return;
    const res = await fetch('/api/ai/memory', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        category: 'fact',
        memoryKey: newMemKey.trim(),
        memoryValue: newMemVal.trim(),
        shareWithCloud: false,
      }),
    });
    if (res.ok) {
      setNewMemKey('');
      setNewMemVal('');
      refreshSqliteMemories(sqliteMemorySearch);
      pushToast(isAr ? 'تم حفظ المعلومة في الذاكرة المحلية' : 'Saved memory locally', 'success');
    }
  };

  const handleStopGenerating = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setPlanning(false);
    setStreamingStatusLabel('');
    setStreamingAssistantText('');
  };

  const handleCopyMessage = async (msgId: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMsgId(msgId);
      window.setTimeout(() => setCopiedMsgId((cur) => (cur === msgId ? null : cur)), 1600);
    } catch {
      pushToast(isAr ? 'تعذر النسخ إلى الحافظة' : 'Copy to clipboard unavailable', 'error');
    }
  };

  const handleNewConversation = async () => {
    if (abortControllerRef.current) abortControllerRef.current.abort();
    setActivePlan(null);
    setPlanError(null);
    setMissingHymnOfferQuery(null);
    setOnlineDiscoveryResponse(null);
    setSessionContext({ recentQueries: [], roleKey: userRole });
    fetch('/api/ai/local-engine/conversations/clear', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId: memory.activeThreadId }),
    }).catch(() => {});
    await appendMemoryUpdate((prev) =>
      createThreadInMemory(prev, isAr ? 'محادثة جديدة' : 'New Conversation')
    );
  };

  const handleClearVisibleOnly = async () => {
    if (abortControllerRef.current) abortControllerRef.current.abort();
    setActivePlan(null);
    setPlanError(null);
    setMissingHymnOfferQuery(null);
    setOnlineDiscoveryResponse(null);
    setSessionContext({ recentQueries: [], roleKey: userRole });
    fetch('/api/ai/local-engine/conversations/clear', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId: memory.activeThreadId }),
    }).catch(() => {});
    await appendMemoryUpdate((prev) =>
      clearVisibleChatInMemory(prev, isAr ? 'محادثة جديدة' : 'New Conversation')
    );
    pushToast(
      isAr
        ? 'تم فتح شاشة محادثة نظيفة مع الاحتفاظ بالمحادثات السابقة في السجل'
        : 'Cleared view into a fresh chat while keeping saved history',
      'info'
    );
  };

  const updateActionPayloadField = (actionId: string, key: string, value: unknown) => {
    setActivePlan((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        actions: prev.actions.map((act) =>
          act.id === actionId ? { ...act, payload: { ...act.payload, [key]: value } } : act
        ),
      };
    });
  };

  const filteredThreads = useMemo(
    () => filterThreadsInMemory(memory.threads, threadSearch),
    [memory.threads, threadSearch]
  );

  const openTab = (tab: CompanionDrawerTab) => {
    if (drawerOpen && drawerTab === tab) {
      setDrawerOpen(false);
    } else {
      setDrawerTab(tab);
      setDrawerOpen(true);
      if (tab === 'memory') refreshSqliteMemories(sqliteMemorySearch);
    }
  };

  const activeThreadTitle =
    memory.threads.find((t) => t.id === memory.activeThreadId)?.title ||
    (isAr ? 'محادثة جديدة' : 'New Conversation');

  const activeProviderDesc = providersCatalog.find((p) => p.id === normalizedMode);
  const activeEngineLabel =
    normalizedMode === 'offline'
      ? isAr
        ? 'محرك تشيرشلي المحلي · 100% أوفلاين'
        : 'Churchly Offline AI · 100% Local'
      : `${activeProviderDesc?.nameEn.split('(')[0].trim() || normalizedMode} · ${aiModel || activeProviderDesc?.defaultModel || ''}`;

  const starterCardsToDisplay = showMoreStarters
    ? PRIMARY_STARTER_PROMPTS
    : PRIMARY_STARTER_PROMPTS.slice(0, 3);

  const onlineResultsList = onlineDiscoveryResponse?.results || [];
  const visibleOnlineResults = showAllOnlineResults
    ? onlineResultsList
    : onlineResultsList.slice(0, 3);

  return (
    <div dir={isAr ? 'rtl' : 'ltr'} className="space-y-4">
      {/* Top Companion Header: Calm, Human, Action-Ready */}
      <header className="studio-surface rounded-2xl p-3.5 sm:px-5 sm:py-4">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="space-y-0.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Sparkles className="w-4 h-4 text-[var(--accent-ink)] shrink-0" />
              <h2 className="text-sm sm:text-lg font-bold text-[var(--text-primary)]">
                {isAr ? 'مساعد تشيرشلي — رفيقك في الخدمة' : 'Churchly Service Companion'}
              </h2>
            </div>
            <p className="text-xs text-[var(--text-secondary)] truncate">
              {activeEngineLabel} · {isAr ? `الدور: ${userRole}` : `Role: ${userRole}`} ·{' '}
              {isAr ? 'الشاشة' : 'Screen'}: {contextSnapshot?.activeTitle || state.activeTitle || (isAr ? 'جاهزة' : 'Standby')} (
              {(contextSnapshot?.currentSlideIndex ?? state.currentSlideIndex) + 1}/
              {Math.max(1, contextSnapshot?.totalSlides ?? state.slides.length)})
            </p>
            {normalizedMode === 'offline' && (
              <div
                data-testid="offline-local-engine-status"
                className="text-[11px] text-[var(--text-muted)] flex flex-wrap items-center gap-1.5"
              >
                <span className="inline-flex items-center gap-1 font-medium text-[var(--semantic-success)]">
                  <WifiOff className="w-3 h-3" />
                  <span>{isAr ? 'محرك أوفلاين نشط' : 'Offline Local Engine Active'}</span>
                </span>
                <span>·</span>
                <span>
                  {localEngineStatus?.localLlmReady && localEngineStatus.activeModel
                    ? isAr
                      ? `نموذج محلي مُتحقق: ${localEngineStatus.activeModel.name}`
                      : `Verified Local LLM: ${localEngineStatus.activeModel.name}`
                    : isAr
                    ? 'فهم عربي/إنجليزي مدمج + SQLite جاهز · لا يوجد نموذج GGUF محلي مُثبت'
                    : 'Built-in Arabic/English NLU + SQLite Ready · No Local GGUF LLM Installed'}
                </span>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={handleNewConversation}
              data-testid="agent-new-chat-btn"
              className="studio-btn-secondary inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 sm:py-2 text-xs font-medium rounded-xl cursor-pointer min-h-[38px]"
            >
              <MessageSquarePlus className="w-4 h-4 text-[var(--accent-ink)]" />
              <span>{isAr ? 'محادثة جديدة' : 'New Chat'}</span>
            </button>

            {lastUndoId && (
              <button
                type="button"
                data-testid="agent-undo-btn"
                onClick={handleUndo}
                disabled={undoing}
                className="studio-btn-secondary inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 sm:py-2 text-xs font-semibold rounded-xl cursor-pointer min-h-[38px] disabled:opacity-60 disabled:cursor-not-allowed"
              >
                <Undo2 className="w-4 h-4 text-[var(--accent-ink)]" />
                <span>{undoing ? (isAr ? 'جارٍ التراجع...' : 'Undoing...') : (isAr ? 'تراجع' : 'Undo')}</span>
              </button>
            )}

            <button
              type="button"
              data-testid="agent-emergency-stop-btn"
              onClick={handleEmergencyStop}
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 sm:py-2 text-xs font-semibold rounded-xl border border-[var(--semantic-danger)] text-[var(--semantic-danger)] hover:bg-[color-mix(in_srgb,var(--semantic-danger)_12%,transparent)] transition-colors cursor-pointer min-h-[38px]"
            >
              <OctagonAlert className="w-4 h-4" />
              <span>{isAr ? 'إيقاف فوري' : 'Stop All'}</span>
            </button>
          </div>
        </div>

        {/* Clean Companion Tools Strip & Explicit Isolated Engine Picker */}
        <div className="mt-2.5 pt-2.5 border-t border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar flex-1 min-w-0">
            {[
              { id: 'threads' as const, icon: History, labelAr: 'المحادثات', labelEn: 'Chats' },
              { id: 'memory' as const, icon: Database, labelAr: 'الذاكرة', labelEn: 'Memory' },
              { id: 'activity' as const, icon: Search, labelAr: 'المكتبة', labelEn: 'Library' },
              { id: 'permissions' as const, icon: Shield, labelAr: 'الأمان', labelEn: 'Safety' },
              { id: 'tools' as const, icon: Layers, labelAr: 'القدرات', labelEn: 'Skills' },
            ].map((item) => {
              const Icon = item.icon;
              const isActive = drawerOpen && drawerTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  data-testid={`agent-tab-${item.id}`}
                  onClick={() => openTab(item.id)}
                  className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl text-xs font-medium transition-colors cursor-pointer shrink-0 min-h-[36px] ${
                    isActive
                      ? 'studio-btn-primary'
                      : 'bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{isAr ? item.labelAr : item.labelEn}</span>
                </button>
              );
            })}
          </div>

          <div className="shrink-0">
            <select
              data-testid="assistant-ai-mode-select"
              value={normalizedMode}
              onChange={(e) => onChangeAIMode(e.target.value as AIMode)}
              aria-label={isAr ? 'محرك الذكاء الاصطناعي' : 'AI Provider Engine'}
              className="bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-xl px-2 sm:px-2.5 py-1.5 text-xs text-[var(--text-primary)] cursor-pointer min-h-[36px] max-w-[210px]"
            >
              <option value="offline">{isAr ? 'تشيرشلي المحلي (100% أوفلاين)' : 'Churchly Offline AI (Default)'}</option>
              <option value="gemini">Google Gemini</option>
              <option value="openai">OpenAI GPT</option>
              <option value="anthropic">Anthropic Claude</option>
              <option value="copilot">Microsoft Copilot (Azure)</option>
            </select>
          </div>
        </div>
      </header>

      {/* Main Layout: Centered Airy Conversation Canvas + Optional Companion Drawer */}
      <div className={`grid grid-cols-1 gap-4 items-start ${drawerOpen ? 'lg:grid-cols-12' : ''}`}>
        <div className={drawerOpen ? 'lg:col-span-7 space-y-4' : 'max-w-4xl mx-auto w-full space-y-4'}>
          {serverOfflineNotice && (
            <div
              role="status"
              className="p-3.5 rounded-2xl bg-[color-mix(in_srgb,var(--semantic-warning)_10%,transparent)] border border-[color-mix(in_srgb,var(--semantic-warning)_35%,transparent)] flex items-center gap-2.5 text-xs text-[var(--text-primary)]"
            >
              <WifiOff className="w-4 h-4 text-[var(--semantic-warning)] shrink-0" />
              <span>
                {isAr
                  ? 'وضع عدم الاتصال نشط: المحادثة، الفهم العربي، والاسترجاع مستمرون محلياً على جهازك.'
                  : 'Offline mode active: chat memory, understanding, and retrieval continue working on your device.'}
              </span>
            </div>
          )}

          {planError && (
            <div
              role="alert"
              className="p-3.5 rounded-2xl bg-[color-mix(in_srgb,var(--semantic-danger)_10%,transparent)] border border-[color-mix(in_srgb,var(--semantic-danger)_35%,transparent)] flex items-start justify-between gap-2 text-xs text-[var(--text-primary)]"
            >
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-[var(--semantic-danger)] shrink-0 mt-0.5" />
                <span>{planError}</span>
              </div>
              <button
                type="button"
                onClick={() => setPlanError(null)}
                className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                aria-label="Dismiss notice"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Primary Conversation Surface */}
          <section className="studio-surface rounded-2xl flex flex-col min-h-[420px]">
            {/* Sub-bar for Active Thread Name & Clear Visible Chat */}
            <div className="px-4 sm:px-5 py-3 border-b border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-xs font-semibold text-[var(--text-primary)] truncate">
                  {activeThreadTitle}
                </span>
                <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
                  ({memory.messages.length})
                </span>
              </div>
              <div className="flex items-center gap-3 text-xs">
                <label className="inline-flex items-center gap-1.5 cursor-pointer text-[var(--text-secondary)]">
                  <input
                    type="checkbox"
                    checked={memory.enabled}
                    onChange={(e) =>
                      appendMemoryUpdate((prev) => ({ ...prev, enabled: e.target.checked }))
                    }
                    className="w-4 h-4 accent-[var(--accent-primary)] rounded"
                  />
                  <span>{isAr ? 'حفظ المحادثات' : 'Save history'}</span>
                </label>
                {memory.messages.length > 0 && (
                  <button
                    type="button"
                    data-testid="agent-clear-visible-btn"
                    onClick={handleClearVisibleOnly}
                    className="inline-flex items-center gap-1 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer py-1 px-2 rounded-lg hover:bg-[var(--bg-surface-subtle)]"
                  >
                    <Eraser className="w-3.5 h-3.5" />
                    <span>{isAr ? 'مسح الشاشة' : 'Clear View'}</span>
                  </button>
                )}
              </div>
            </div>

            {/* Conversation Messages OR Warm Empty Welcome */}
            <div className="p-4 sm:p-5 flex-1 space-y-4 overflow-y-auto max-h-[540px]">
              {memory.messages.length === 0 && !activePlan && !streamingAssistantText ? (
                <div className="py-4 space-y-5">
                  <div className="text-center max-w-xl mx-auto space-y-2">
                    <h3 className="text-lg font-bold text-[var(--text-primary)]">
                      {isAr
                        ? 'أهلاً بيك! تحب نجهز إيه للخدمة النهاردة؟'
                        : 'Welcome! How can I help with today’s service?'}
                    </h3>
                    <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
                      {isAr
                        ? 'اكتب طلبك بالعامية المصرية أو العربية — هبحث في الكتاب المقدس والترانيم، أجهز عظات وعروض، ومش هغيّر أي حاجة على الشاشة إلا بموافقتك.'
                        : 'Type your request naturally — I’ll search Bible passages and hymns, draft sermons and slides, and always ask before changing the live screen.'}
                    </p>
                  </div>

                  {/* Max 3 Primary Starter Cards Initially + Expandable Toggle */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    {starterCardsToDisplay.map((item) => (
                      <button
                        key={item.query}
                        type="button"
                        onClick={() => submitCommand(item.query)}
                        className="p-3.5 rounded-2xl bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] hover:border-[var(--accent-primary)] text-start transition-colors cursor-pointer space-y-1 min-h-[64px]"
                      >
                        <div className="text-sm font-semibold text-[var(--text-primary)]">
                          {isAr ? item.titleAr : item.titleEn}
                        </div>
                        <div className="text-xs text-[var(--text-muted)]">
                          {isAr ? item.hintAr : item.hintEn}
                        </div>
                      </button>
                    ))}
                  </div>

                  <div className="text-center">
                    <button
                      type="button"
                      onClick={() => setShowMoreStarters((v) => !v)}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--accent-ink)] hover:underline cursor-pointer py-1.5 px-3"
                    >
                      <span>
                        {showMoreStarters
                          ? isAr
                            ? 'إخفاء الأمثلة الإضافية'
                            : 'Show fewer suggestions'
                          : isAr
                          ? 'عرض المزيد من الأمثلة والأوامر الذكية'
                          : 'Show more examples & follow-ups'}
                      </span>
                      {showMoreStarters ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                    </button>

                    {showMoreStarters && (
                      <div className="mt-2 flex flex-wrap justify-center gap-2">
                        {FOLLOWUP_TIPS.map((tip) => (
                          <button
                            key={tip.query}
                            type="button"
                            onClick={() => submitCommand(tip.query)}
                            className="px-3 py-1.5 text-xs bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] hover:border-[var(--accent-primary)] rounded-xl text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer min-h-[36px]"
                          >
                            {isAr ? tip.labelAr : tip.labelEn}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  {memory.messages.map((msg, msgIdx) => {
                    const isUser = msg.role === 'user';
                    const isSystem = msg.role === 'system';
                    let precedingUserQuery: string | null = null;
                    if (!isUser && !isSystem) {
                      for (let i = msgIdx - 1; i >= 0; i--) {
                        if (memory.messages[i].role === 'user') {
                          precedingUserQuery = memory.messages[i].text;
                          break;
                        }
                      }
                    }
                    return (
                      <div
                        key={msg.id}
                        className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
                      >
                        <div
                          className={`max-w-[90%] sm:max-w-[82%] rounded-2xl px-4 py-3 text-sm space-y-1.5 ${
                            isUser
                              ? 'bg-[color-mix(in_srgb,var(--accent-primary)_14%,var(--bg-surface-subtle))] border border-[color-mix(in_srgb,var(--accent-primary)_30%,transparent)] text-[var(--text-primary)]'
                              : isSystem
                              ? 'bg-[color-mix(in_srgb,var(--semantic-warning)_10%,var(--bg-surface-subtle))] border border-[color-mix(in_srgb,var(--semantic-warning)_30%,transparent)] text-[var(--text-primary)]'
                              : 'studio-well text-[var(--text-primary)]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-4 text-[11px] text-[var(--text-muted)]">
                            <span className="font-medium">
                              {isUser
                                ? isAr
                                  ? 'أنت'
                                  : 'You'
                                : isSystem
                                ? isAr
                                  ? 'تنبيه'
                                  : 'Notice'
                                : isAr
                                ? 'مساعد تشيرشلي'
                                : 'Churchly'}
                            </span>
                            <span className="tabular-nums">
                              {new Date(msg.timestamp).toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                          </div>
                          <p className="leading-relaxed whitespace-pre-wrap">
                            {renderFormattedText(msg.text)}
                          </p>
                          {!isUser && !isSystem && (
                            <div className="flex items-center justify-end gap-1 pt-1">
                              <button
                                type="button"
                                data-testid={`msg-copy-btn-${msgIdx}`}
                                onClick={() => handleCopyMessage(msg.id, msg.text)}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)] cursor-pointer"
                                title={isAr ? 'نسخ الرد' : 'Copy response'}
                              >
                                {copiedMsgId === msg.id ? (
                                  <Check className="w-3 h-3 text-[var(--semantic-success)]" />
                                ) : (
                                  <Copy className="w-3 h-3" />
                                )}
                                <span>{copiedMsgId === msg.id ? (isAr ? 'تم النسخ' : 'Copied') : isAr ? 'نسخ' : 'Copy'}</span>
                              </button>
                              {precedingUserQuery && (
                                <button
                                  type="button"
                                  data-testid={`msg-retry-btn-${msgIdx}`}
                                  disabled={planning}
                                  onClick={() => submitCommand(precedingUserQuery!)}
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)] cursor-pointer disabled:opacity-50"
                                  title={isAr ? 'إعادة المحاولة' : 'Retry'}
                                >
                                  <RotateCcw className="w-3 h-3" />
                                  <span>{isAr ? 'إعادة' : 'Retry'}</span>
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}

                  {/* Live SSE Streaming Bubble */}
                  {(streamingAssistantText || streamingStatusLabel) && (
                    <div className="flex justify-start" data-testid="agent-sse-stream-bubble">
                      <div className="max-w-[86%] rounded-2xl px-4 py-3 text-sm studio-well space-y-1.5 border border-[var(--accent-primary)]/35">
                        <div className="text-[11px] text-[var(--accent-ink)] flex items-center gap-1.5">
                          <Loader2 className="w-3 h-3 animate-spin" />
                          <span>{streamingStatusLabel || (isAr ? 'جاري الكتابة...' : 'Responding...')}</span>
                        </div>
                        {streamingAssistantText && (
                          <p className="leading-relaxed whitespace-pre-wrap text-[var(--text-primary)]">
                            {renderFormattedText(streamingAssistantText)}
                          </p>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Live Local Neural Translation Stream Banner */}
                  {streamingTranslation && (
                    <div
                      data-testid="agent-streaming-translation"
                      className="p-3.5 rounded-2xl bg-[color-mix(in_srgb,var(--accent-primary)_10%,var(--bg-surface-subtle))] border border-[var(--accent-primary)]/40 text-xs space-y-1"
                    >
                      <div className="font-semibold text-[var(--accent-ink)] flex items-center gap-1.5">
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>{isAr ? 'جاري الترجمة محلياً...' : 'Translating locally...'}</span>
                      </div>
                      <p dir="auto" className="text-sm text-[var(--text-primary)] leading-relaxed">
                        {streamingTranslation}
                      </p>
                    </div>
                  )}

                  {/* Missing Hymn Interactive Discovery Offer Card */}
                  {missingHymnOfferQuery && (
                    <section
                      data-testid="hymn-missing-offer-card"
                      className="p-4 rounded-2xl bg-[var(--bg-surface)] border border-[var(--accent-primary)]/45 space-y-3"
                    >
                      <div className="flex items-start gap-2.5">
                        <Globe className="w-4 h-4 text-[var(--accent-ink)] shrink-0 mt-0.5" />
                        <div className="space-y-1 text-xs">
                          <div className="font-semibold text-sm text-[var(--text-primary)]">
                            {isAr
                              ? `لم أجد ترنيمة «${missingHymnOfferQuery}» في المكتبة المحلية. هل تريد البحث عنها عبر الإنترنت؟`
                              : `Could not find "${missingHymnOfferQuery}" in local hymns. Search Christian sources online?`}
                          </div>
                          <p className="text-[var(--text-secondary)]">
                            {isAr
                              ? 'يبحث في المصادر الموثوقة فقط دون تغيير محرك الذكاء الاصطناعي المحلي.'
                              : 'Searches trusted sources only without changing your active AI mode.'}
                          </p>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          data-testid="hymn-discover-online-btn"
                          disabled={searchingHymnsOnline}
                          onClick={() => handleDiscoverOnlineHymns(missingHymnOfferQuery)}
                          className="studio-btn-primary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl cursor-pointer min-h-[38px]"
                        >
                          {searchingHymnsOnline ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Globe className="w-3.5 h-3.5" />
                          )}
                          <span>{isAr ? 'البحث عبر الإنترنت' : 'Search Online'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const q = missingHymnOfferQuery;
                            setMissingHymnOfferQuery(null);
                            submitCommand(isAr ? `ابحث في الترانيم المحلية عن ${q}` : `Search local hymns for ${q}`);
                          }}
                          className="studio-btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-xl cursor-pointer min-h-[38px]"
                        >
                          <Search className="w-3.5 h-3.5" />
                          <span>{isAr ? 'إعادة البحث محلياً' : 'Search Local Again'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setMissingHymnOfferQuery(null)}
                          className="studio-btn-secondary px-3 py-2 text-xs font-medium rounded-xl cursor-pointer min-h-[38px]"
                        >
                          {isAr ? 'إلغاء' : 'Cancel'}
                        </button>
                      </div>
                    </section>
                  )}

                  {/* Discovered Online Hymns Results (Top 3 + Expandable) */}
                  {onlineResultsList.length > 0 && (
                    <section
                      data-testid="hymn-online-results-section"
                      className="p-4 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--border-hairline)]">
                        <div className="space-y-0.5">
                          <h4 className="text-xs font-bold text-[var(--text-primary)] flex items-center gap-1.5">
                            <BookOpen className="w-3.5 h-3.5 text-[var(--accent-ink)]" />
                            <span>
                              {isAr
                                ? `نتائج اكتشاف الترنيمة «${onlineDiscoveryResponse?.query}»`
                                : `Discovered Results for "${onlineDiscoveryResponse?.query}"`}
                            </span>
                          </h4>
                          <p className="text-[11px] text-[var(--text-muted)]">
                            {onlineDiscoveryResponse?.internetAvailable
                              ? isAr
                                ? `${onlineResultsList.length} نتيجة من مصادر الكنيسة الموثوقة والمحلية`
                                : `${onlineResultsList.length} results from verified church sources & local library`
                              : isAr
                              ? 'غير متصل بالإنترنت حالياً — تم عرض أقرب النتائج المحلية المتاحة'
                              : 'Internet unavailable — showing closest local matches'}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setOnlineDiscoveryResponse(null)}
                          className="p-1.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] rounded-lg cursor-pointer"
                          aria-label="Close discovered hymns"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="space-y-2">
                        {visibleOnlineResults.map((resItem, rIdx) => (
                          <div
                            key={`${resItem.id}_${rIdx}`}
                            data-testid={`discovered-hymn-card-${rIdx}`}
                            className="p-3 rounded-xl studio-well border border-[var(--border-hairline)] space-y-2"
                          >
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div className="min-w-0 space-y-0.5">
                                <div className="text-sm font-semibold text-[var(--text-primary)] truncate">
                                  {resItem.title}
                                </div>
                                <div className="text-[11px] text-[var(--text-muted)] flex flex-wrap items-center gap-1.5">
                                  <span>{resItem.providerName}</span>
                                  <span>·</span>
                                  <span>{resItem.sourceOrigin === 'local' ? (isAr ? 'محلي' : 'Local') : (isAr ? 'أونلاين' : 'Online')}</span>
                                  <span>·</span>
                                  <span>{resItem.license || resItem.copyrightStatus}</span>
                                </div>
                              </div>
                              {resItem.sourceUrl && (
                                <a
                                  href={resItem.sourceUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 text-[11px] text-[var(--accent-ink)] hover:underline shrink-0"
                                >
                                  <span>{isAr ? 'المصدر' : 'Source'}</span>
                                  <ExternalLink className="w-3 h-3" />
                                </a>
                              )}
                            </div>

                            {resItem.snippet && (
                              <p dir="auto" className="text-xs text-[var(--text-secondary)] line-clamp-2 leading-relaxed">
                                {resItem.snippet}
                              </p>
                            )}

                            <div className="flex flex-wrap items-center gap-1.5 pt-1">
                              <button
                                type="button"
                                data-testid={`preview-hymn-lyrics-btn-${rIdx}`}
                                disabled={lyricsPreviewLoading}
                                onClick={() => handleOpenLyricsPreview(resItem)}
                                className="studio-btn-primary inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-xl cursor-pointer min-h-[34px]"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>{isAr ? 'معاينة الكلمات' : 'Preview Lyrics'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handlePresentDiscoveredHymn(resItem)}
                                className="studio-btn-secondary inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-xl cursor-pointer min-h-[34px]"
                              >
                                <MonitorPlay className="w-3.5 h-3.5" />
                                <span>{isAr ? 'عرض على الشاشة' : 'Present'}</span>
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>

                      {onlineResultsList.length > 3 && (
                        <button
                          type="button"
                          onClick={() => setShowAllOnlineResults((v) => !v)}
                          className="text-xs font-medium text-[var(--accent-ink)] hover:underline cursor-pointer"
                        >
                          {showAllOnlineResults
                            ? isAr
                              ? 'عرض أول ٣ نتائج فقط'
                              : 'Show top 3 only'
                            : isAr
                            ? `عرض المزيد (${onlineResultsList.length - 3} إضافية)`
                            : `Show ${onlineResultsList.length - 3} more results`}
                        </button>
                      )}
                    </section>
                  )}

                  {/* Active Plan & Approval Card Inline inside Conversation */}
                  {activePlan && (
                    <section
                      data-testid="agent-plan-card"
                      className="p-4 sm:p-5 rounded-2xl bg-[var(--bg-surface)] border border-[var(--accent-primary)]/40 space-y-3.5"
                    >
                      <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-[var(--border-hairline)]">
                        <div className="space-y-1">
                          <div className="text-sm font-bold text-[var(--accent-ink)]">
                            {renderFormattedText(isAr ? activePlan.summaryAr : activePlan.summaryEn)}
                          </div>
                          {(isAr
                            ? activePlan.responseAr !== activePlan.summaryAr
                            : activePlan.responseEn !== activePlan.summaryEn) && (
                            <p className="text-sm text-[var(--text-primary)] leading-relaxed">
                              {renderFormattedText(isAr ? activePlan.responseAr : activePlan.responseEn)}
                            </p>
                          )}
                          <div className="text-[11px] text-[var(--text-muted)] font-mono-tabular">
                            {activePlan.providerUsed || 'offline'} · {activePlan.modelUsed}
                            {activePlan.latencyMs ? ` · ${activePlan.latencyMs}ms` : ''}
                            {activePlan.tokenUsage?.totalTokens
                              ? ` · ${activePlan.tokenUsage.totalTokens} tokens`
                              : ''}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setActivePlan(null)}
                          className="p-2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer rounded-xl min-h-[36px] min-w-[36px] flex items-center justify-center"
                          aria-label="Close plan"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>

                      {/* Matched Candidates */}
                      {activePlan.candidates.length > 0 && (
                        <div className="space-y-2">
                          <div className="text-xs font-medium text-[var(--text-secondary)]">
                            {isAr ? 'اختر النتيجة المناسبة من المكتبة:' : 'Pick a match from your library:'}
                          </div>
                          <div className="flex flex-wrap gap-2">
                            {activePlan.candidates.slice(0, 6).map((c, idx) => (
                              <button
                                key={c.id}
                                type="button"
                                onClick={() =>
                                  submitCommand(isAr ? `افتح رقم ${idx + 1}` : `Open #${idx + 1}`)
                                }
                                className="px-3 py-2 text-xs bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] hover:border-[var(--accent-primary)] rounded-xl text-start cursor-pointer min-h-[38px]"
                              >
                                <span className="font-mono-tabular font-semibold text-[var(--accent-ink)] me-1.5">
                                  #{idx + 1}
                                </span>
                                <span className="font-medium text-[var(--text-primary)]">{c.title}</span>
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Proposed Actions with Distinct Statuses & Approval */}
                      {activePlan.actions.length > 0 && (
                        <div className="space-y-2.5">
                          {activePlan.actions.map((act) => {
                            const slidesPreview = Array.isArray(act.payload?.slides)
                              ? (act.payload.slides as Array<{
                                  title?: string;
                                  subtitle?: string;
                                  body?: string;
                                }>)
                              : null;
                            const done = act.status === 'completed';
                            const cancelled = act.status === 'cancelled';
                            const failed = act.status === 'failed';
                            const isEditing = editingActionId === act.id;

                            return (
                              <div
                                key={act.id}
                                className="p-3.5 studio-well rounded-2xl space-y-2.5 border border-[var(--border-hairline)]"
                              >
                                <div className="flex flex-wrap items-start justify-between gap-2.5">
                                  <label className="flex items-start gap-2.5 flex-1 min-w-[200px] cursor-pointer">
                                    <input
                                      type="checkbox"
                                      checked={act.selected}
                                      disabled={done || cancelled}
                                      onChange={(e) => {
                                        const checked = e.target.checked;
                                        setActivePlan((prev) =>
                                          prev
                                            ? {
                                                ...prev,
                                                actions: prev.actions.map((x) =>
                                                  x.id === act.id ? { ...x, selected: checked } : x
                                                ),
                                              }
                                            : null
                                        );
                                      }}
                                      className="w-4 h-4 mt-1 accent-[var(--accent-primary)] rounded"
                                    />
                                    <div className="min-w-0 space-y-0.5">
                                      <div className="text-sm font-semibold text-[var(--text-primary)]">
                                        {isAr ? act.titleAr : act.titleEn}
                                      </div>
                                      <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                                        {isAr ? act.descriptionAr : act.descriptionEn}
                                      </p>
                                      <div className="text-[11px] text-[var(--text-muted)]">
                                        {act.status === 'completed'
                                          ? isAr
                                            ? 'الحالة: مكتمل'
                                            : 'Status: Completed'
                                          : act.status === 'awaiting_approval'
                                          ? isAr
                                            ? 'الحالة: بانتظار موافقتك'
                                            : 'Status: Awaiting approval'
                                          : act.status === 'suggested'
                                          ? isAr
                                            ? 'الحالة: اقتراح مقترح'
                                            : 'Status: Suggested'
                                          : failed
                                          ? isAr
                                            ? 'الحالة: تعذر التنفيذ'
                                            : 'Status: Failed'
                                          : cancelled
                                          ? isAr
                                            ? 'الحالة: ملغي'
                                            : 'Status: Cancelled'
                                          : isAr
                                          ? 'الحالة: جاهز للتنفيذ'
                                          : 'Status: Ready'}
                                      </div>
                                      {act.resultSummary && (
                                        <p className="text-xs font-medium text-[var(--semantic-success)] flex items-center gap-1.5 pt-1">
                                          <CheckCircle2 className="w-4 h-4 shrink-0" />
                                          <span>{act.resultSummary}</span>
                                        </p>
                                      )}
                                      {act.undoStatus === 'available' && act.reversible && (
                                        <p className="text-[11px] text-[var(--accent-ink)] pt-0.5">
                                          {isAr
                                            ? act.undoReversibility === 'conditional'
                                              ? `تراجع جزئي متاح (${act.undoScopeLabelAr || 'حالة العرض'}).`
                                              : `التراجع متاح (${act.undoScopeLabelAr || 'الحالة السابقة'}).`
                                            : act.undoReversibility === 'conditional'
                                            ? `Partial undo available (${act.undoScopeLabelEn || 'display state'}).`
                                            : `Undo available (${act.undoScopeLabelEn || 'previous state'}).`}
                                        </p>
                                      )}
                                      {act.undoStatus === 'undone' && (
                                        <p className="text-[11px] text-[var(--semantic-success)] pt-0.5">
                                          {isAr ? 'تم التراجع عن هذه العملية بنجاح.' : 'Operation undone successfully.'}
                                        </p>
                                      )}
                                      {act.undoStatus === 'conflict' && (
                                        <p className="text-[11px] text-[var(--semantic-warning)] pt-0.5">
                                          {isAr
                                            ? 'تعذر التراجع لأن تغييرات أحدث طرأت على نفس البيانات.'
                                            : 'Undo blocked because newer changes modified the same data.'}
                                        </p>
                                      )}
                                      {act.undoStatus === 'expired' && (
                                        <p className="text-[11px] text-[var(--text-muted)] pt-0.5">
                                          {isAr ? 'انتهت صلاحية سجل التراجع أو تم استخدامه.' : 'Undo record expired or already used.'}
                                        </p>
                                      )}
                                      {act.reversible === false && (act.undoUnavailableReasonAr || act.undoUnavailableReasonEn) && (
                                        <p className="text-[11px] text-[var(--text-muted)] pt-0.5">
                                          {isAr ? act.undoUnavailableReasonAr : act.undoUnavailableReasonEn}
                                        </p>
                                      )}
                                      {act.error && (
                                        <p className="text-xs text-[var(--semantic-danger)] pt-1">
                                          {act.error}
                                        </p>
                                      )}
                                    </div>
                                  </label>

                                  {!done && !cancelled && (
                                    <div className="flex items-center gap-1.5 shrink-0">
                                      <button
                                        type="button"
                                        data-testid={`edit-action-${act.id}`}
                                        onClick={() =>
                                          setEditingActionId(isEditing ? null : act.id)
                                        }
                                        className="studio-btn-secondary inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium rounded-xl cursor-pointer min-h-[38px]"
                                      >
                                        <Edit3 className="w-3.5 h-3.5" />
                                        <span>{isEditing ? (isAr ? 'تم التعديل' : 'Done') : isAr ? 'تعديل' : 'Edit'}</span>
                                      </button>
                                      <button
                                        type="button"
                                        disabled={executing}
                                        data-testid={`exec-action-${act.tool}`}
                                        onClick={() =>
                                          executeSingleAction(
                                            act,
                                            'manual',
                                            confirmDestructiveChecked
                                          )
                                        }
                                        className="studio-btn-primary inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl cursor-pointer min-h-[38px]"
                                      >
                                        <Play className="w-3.5 h-3.5" />
                                        <span>{isAr ? 'موافقة وتنفيذ' : 'Approve & Run'}</span>
                                      </button>
                                    </div>
                                  )}
                                </div>

                                {/* Inline Plan Parameter Editor */}
                                {isEditing && !done && !cancelled && (
                                  <div className="p-3 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                                    {'title' in act.payload && (
                                      <label className="space-y-1">
                                        <span className="text-[11px] text-[var(--text-muted)]">
                                          {isAr ? 'العنوان' : 'Title'}
                                        </span>
                                        <input
                                          type="text"
                                          value={String(act.payload.title || '')}
                                          onChange={(e) =>
                                            updateActionPayloadField(act.id, 'title', e.target.value)
                                          }
                                          className="w-full bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
                                        />
                                      </label>
                                    )}
                                    {'topic' in act.payload && (
                                      <label className="space-y-1">
                                        <span className="text-[11px] text-[var(--text-muted)]">
                                          {isAr ? 'الموضوع' : 'Topic'}
                                        </span>
                                        <input
                                          type="text"
                                          value={String(act.payload.topic || '')}
                                          onChange={(e) =>
                                            updateActionPayloadField(act.id, 'topic', e.target.value)
                                          }
                                          className="w-full bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
                                        />
                                      </label>
                                    )}
                                    {'query' in act.payload && (
                                      <label className="space-y-1">
                                        <span className="text-[11px] text-[var(--text-muted)]">
                                          {isAr ? 'نص البحث' : 'Search Query'}
                                        </span>
                                        <input
                                          type="text"
                                          value={String(act.payload.query || '')}
                                          onChange={(e) =>
                                            updateActionPayloadField(act.id, 'query', e.target.value)
                                          }
                                          className="w-full bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
                                        />
                                      </label>
                                    )}
                                    {'verseStart' in act.payload && (
                                      <label className="space-y-1">
                                        <span className="text-[11px] text-[var(--text-muted)]">
                                          {isAr ? 'من آية' : 'From Verse'}
                                        </span>
                                        <input
                                          type="number"
                                          min={1}
                                          value={Number(act.payload.verseStart || 1)}
                                          onChange={(e) =>
                                            updateActionPayloadField(
                                              act.id,
                                              'verseStart',
                                              Math.max(1, Number(e.target.value) || 1)
                                            )
                                          }
                                          className="w-full bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
                                        />
                                      </label>
                                    )}
                                    {'verseEnd' in act.payload && (
                                      <label className="space-y-1">
                                        <span className="text-[11px] text-[var(--text-muted)]">
                                          {isAr ? 'إلى آية' : 'To Verse'}
                                        </span>
                                        <input
                                          type="number"
                                          min={1}
                                          value={Number(act.payload.verseEnd || act.payload.verseStart || 1)}
                                          onChange={(e) =>
                                            updateActionPayloadField(
                                              act.id,
                                              'verseEnd',
                                              Math.max(1, Number(e.target.value) || 1)
                                            )
                                          }
                                          className="w-full bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
                                        />
                                      </label>
                                    )}
                                    {'body' in act.payload && (
                                      <label className="space-y-1 sm:col-span-2">
                                        <span className="text-[11px] text-[var(--text-muted)]">
                                          {isAr ? 'النص' : 'Text'}
                                        </span>
                                        <textarea
                                          rows={2}
                                          value={String(act.payload.body || '')}
                                          onChange={(e) =>
                                            updateActionPayloadField(act.id, 'body', e.target.value)
                                          }
                                          className="w-full bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
                                        />
                                      </label>
                                    )}
                                  </div>
                                )}

                                {slidesPreview && slidesPreview.length > 0 && (
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                                    {slidesPreview.slice(0, 6).map((sl, sIdx) => (
                                      <div
                                        key={sIdx}
                                        className="p-2.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-xs space-y-1"
                                      >
                                        <div className="font-semibold text-[var(--accent-ink)] truncate">
                                          {sIdx + 1}. {sl.title}
                                        </div>
                                        {sl.body && (
                                          <div className="text-[var(--text-secondary)] line-clamp-2 text-[11px]">
                                            {sl.body}
                                          </div>
                                        )}
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            );
                          })}

                          {activePlan.actions.some(
                            (a) =>
                              (a.category === 'delete_files' ||
                                (a.tool === 'edit_service_plan' &&
                                  (a.payload?.operation === 'clear' || a.payload?.operation === 'load'))) &&
                              a.selected
                          ) && (
                            <label className="flex items-center gap-2.5 text-xs text-[var(--semantic-danger)] pt-1 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={confirmDestructiveChecked}
                                onChange={(e) => setConfirmDestructiveChecked(e.target.checked)}
                                className="w-4 h-4 accent-[var(--semantic-danger)]"
                              />
                              <span>
                                {isAr
                                  ? 'أؤكد رغبتي في تنفيذ هذا الإجراء الحساس / الحذف أو الاستبدال'
                                  : 'I confirm permanent deletion or bulk list replacement for the selected action'}
                              </span>
                            </label>
                          )}

                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            <button
                              type="button"
                              disabled={executing}
                              data-testid="agent-execute-selected-btn"
                              onClick={handleExecuteSelected}
                              className="studio-btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-xl cursor-pointer min-h-[40px]"
                            >
                              <Check className="w-4 h-4" />
                              <span>{isAr ? 'موافقة وتنفيذ المحدد' : 'Approve & Execute Selected'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setActivePlan(null)}
                              className="studio-btn-secondary px-3.5 py-2 text-xs font-medium rounded-xl cursor-pointer min-h-[40px]"
                            >
                              {isAr ? 'إلغاء' : 'Cancel'}
                            </button>
                          </div>
                        </div>
                      )}
                    </section>
                  )}

                  {/* Pending Live Suggestions */}
                  {state.pendingSuggestions.length > 0 && (
                    <section className="p-4 studio-well rounded-2xl space-y-2.5">
                      <h4 className="text-xs font-bold text-[var(--text-primary)]">
                        {isAr ? 'اقتراحات البث المباشر بانتظار موافقتك' : 'Live Suggestions Awaiting Approval'}
                      </h4>
                      <div className="space-y-2">
                        {state.pendingSuggestions.map((sug) => (
                          <div
                            key={sug.id}
                            className="p-3 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-2 text-xs"
                          >
                            <div className="min-w-0">
                              <div className="font-semibold text-[var(--accent-ink)] truncate">
                                {sug.referenceLabel}
                              </div>
                              <div className="text-[var(--text-secondary)] truncate">{sug.reason}</div>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => onConfirmSuggestion(sug.id)}
                                className="studio-btn-primary px-3 py-1.5 rounded-xl cursor-pointer min-h-[36px]"
                              >
                                {isAr ? 'تأكيد' : 'Confirm'}
                              </button>
                              <button
                                type="button"
                                onClick={() => onDismissSuggestion(sug.id)}
                                className="studio-btn-secondary px-3 py-1.5 rounded-xl cursor-pointer min-h-[36px]"
                              >
                                {isAr ? 'تجاهل' : 'Dismiss'}
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </section>
                  )}
                </div>
              )}
              <div ref={chatEndRef} />
            </div>

            {/* Bottom Multiline Composer Dock */}
            <div className="p-3.5 sm:p-4 border-t border-[var(--border-hairline)] bg-[var(--bg-surface)] rounded-b-2xl">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  submitCommand(commandInput);
                }}
                className="flex items-end gap-2"
              >
                <textarea
                  ref={textareaRef}
                  rows={1}
                  dir="auto"
                  data-testid="agent-command-input"
                  value={commandInput}
                  onChange={(e) => setCommandInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      if (commandInput.trim() && !planning) {
                        submitCommand(commandInput);
                      }
                    }
                  }}
                  placeholder={
                    isAr
                      ? 'اكتب طلبك للخدمة... مثلاً "افتح مزمور ٢٣" أو "دور على ترنيمة ..."'
                      : 'Type a service request... e.g. "Open Psalm 23" or "Find a hymn..."'
                  }
                  className="flex-1 min-w-0 resize-none bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] focus:border-[var(--accent-primary)] focus:outline-none rounded-2xl px-4 py-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] leading-relaxed"
                />

                {planning && (
                  <button
                    type="button"
                    data-testid="agent-stop-generating-btn"
                    onClick={handleStopGenerating}
                    className="inline-flex items-center justify-center gap-1.5 px-3.5 rounded-2xl text-xs font-semibold border border-[var(--semantic-danger)] text-[var(--semantic-danger)] hover:bg-[color-mix(in_srgb,var(--semantic-danger)_12%,transparent)] shrink-0 cursor-pointer min-h-[48px]"
                  >
                    <Square className="w-3.5 h-3.5 fill-current" />
                    <span className="hidden sm:inline">{isAr ? 'إيقاف التوليد' : 'Stop'}</span>
                  </button>
                )}

                <button
                  type="submit"
                  data-testid="agent-send-btn"
                  disabled={!commandInput.trim() || planning}
                  className="studio-btn-primary inline-flex items-center justify-center gap-1.5 px-4 rounded-2xl text-xs font-semibold disabled:opacity-50 shrink-0 cursor-pointer min-h-[48px] min-w-[48px]"
                >
                  {planning ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                  <span className="hidden sm:inline">
                    {planning ? (isAr ? 'ثواني...' : 'Thinking...') : isAr ? 'إرسال' : 'Send'}
                  </span>
                </button>
              </form>
            </div>
          </section>
        </div>

        {/* Progressive Companion Side Panel */}
        {drawerOpen && (
          <aside className="lg:col-span-5 studio-surface rounded-2xl p-4 space-y-4">
            <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[var(--border-hairline)]">
              <h3 className="text-sm font-bold text-[var(--text-primary)]">
                {drawerTab === 'threads'
                  ? isAr
                    ? 'المحادثات المحفوظة'
                    : 'Saved Conversations'
                  : drawerTab === 'memory'
                  ? isAr
                    ? 'الذاكرة الذكية المحلية (SQLite)'
                    : 'Persistent SQLite AI Memory'
                  : drawerTab === 'activity'
                  ? isAr
                    ? 'البحث في المكتبة والخطوات'
                    : 'Library Search & Activity'
                  : drawerTab === 'permissions'
                  ? isAr
                    ? 'الأمان والتحكم بالموافقة'
                    : 'Safety & Approvals'
                  : isAr
                  ? 'الحاجات اللي أقدر أساعدك فيها'
                  : 'Things I Can Help With'}
              </h3>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="p-2 text-[var(--text-muted)] hover:text-[var(--text-primary)] rounded-xl cursor-pointer min-h-[36px] min-w-[36px] flex items-center justify-center"
                aria-label="Close panel"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Tab 1: Conversations */}
            {drawerTab === 'threads' && (
              <div className="space-y-3.5">
                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 text-[var(--text-muted)] absolute top-3 start-3" />
                    <input
                      type="text"
                      value={threadSearch}
                      onChange={(e) => setThreadSearch(e.target.value)}
                      placeholder={isAr ? 'ابحث في المحادثات...' : 'Search conversations...'}
                      className="w-full min-h-[40px] bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-xl ps-9 pe-3 py-2 text-xs text-[var(--text-primary)]"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleNewConversation}
                    className="studio-btn-primary px-3 py-2 text-xs font-medium rounded-xl cursor-pointer min-h-[40px] shrink-0"
                  >
                    + {isAr ? 'جديدة' : 'New'}
                  </button>
                </div>

                <div className="space-y-2 max-h-[380px] overflow-y-auto pe-1">
                  {filteredThreads.length === 0 ? (
                    <p className="text-xs text-[var(--text-muted)] text-center py-6">
                      {isAr ? 'لا توجد محادثات مطابقة للبحث.' : 'No matching conversations found.'}
                    </p>
                  ) : (
                    filteredThreads.map((thr) => {
                      const isActive = thr.id === memory.activeThreadId;
                      const isRenaming = renamingThreadId === thr.id;
                      const isConfirmDelete = confirmDeleteThreadId === thr.id;
                      return (
                        <div
                          key={thr.id}
                          className={`p-3 rounded-2xl border space-y-2 ${
                            isActive
                              ? 'border-[var(--accent-primary)] bg-[var(--bg-surface-subtle)]'
                              : 'border-[var(--border-hairline)] bg-[var(--bg-surface)]'
                          }`}
                        >
                          {isRenaming ? (
                            <form
                              onSubmit={async (e) => {
                                e.preventDefault();
                                await appendMemoryUpdate((prev) =>
                                  renameThreadInMemory(prev, thr.id, renameDraft)
                                );
                                setRenamingThreadId(null);
                              }}
                              className="flex items-center gap-1.5"
                            >
                              <input
                                type="text"
                                value={renameDraft}
                                onChange={(e) => setRenameDraft(e.target.value)}
                                className="flex-1 bg-[var(--bg-surface)] border border-[var(--accent-primary)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
                                autoFocus
                              />
                              <button type="submit" className="studio-btn-primary px-2.5 py-1.5 text-xs rounded-lg cursor-pointer">
                                {isAr ? 'حفظ' : 'Save'}
                              </button>
                              <button type="button" onClick={() => setRenamingThreadId(null)} className="studio-btn-secondary px-2.5 py-1.5 text-xs rounded-lg cursor-pointer">
                                {isAr ? 'إلغاء' : 'Cancel'}
                              </button>
                            </form>
                          ) : (
                            <div className="flex items-start justify-between gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  appendMemoryUpdate((prev) => selectThreadInMemory(prev, thr.id));
                                  setActivePlan(null);
                                }}
                                className="text-start flex-1 min-w-0 cursor-pointer space-y-0.5"
                              >
                                <div className="text-xs font-semibold text-[var(--text-primary)] truncate">
                                  {thr.title}
                                </div>
                                <div className="text-[11px] text-[var(--text-muted)] tabular-nums">
                                  {thr.messages.length} {isAr ? 'رسائل' : 'messages'} · {new Date(thr.updatedAt).toLocaleDateString()}
                                </div>
                              </button>
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setRenamingThreadId(thr.id);
                                    setRenameDraft(thr.title);
                                  }}
                                  className="p-1.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] rounded-lg cursor-pointer"
                                  aria-label="Rename conversation"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteThreadId(isConfirmDelete ? null : thr.id)}
                                  className="p-1.5 text-[var(--semantic-danger)] hover:bg-[var(--bg-surface-hover)] rounded-lg cursor-pointer"
                                  aria-label="Delete conversation"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          )}

                          {isConfirmDelete && (
                            <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--border-hairline)] text-xs">
                              <span className="text-[var(--semantic-danger)]">
                                {isAr ? 'حذف المحادثة نهائياً؟' : 'Delete permanently?'}
                              </span>
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await appendMemoryUpdate((prev) =>
                                      deleteThreadInMemory(prev, thr.id, isAr ? 'محادثة جديدة' : 'New Conversation')
                                    );
                                    setConfirmDeleteThreadId(null);
                                  }}
                                  className="px-2.5 py-1 rounded-lg bg-[var(--semantic-danger)] text-white text-xs font-medium cursor-pointer"
                                >
                                  {isAr ? 'تأكيد الحذف' : 'Delete'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteThreadId(null)}
                                  className="studio-btn-secondary px-2.5 py-1 text-xs rounded-lg cursor-pointer"
                                >
                                  {isAr ? 'تراجع' : 'Keep'}
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>

                <div className="pt-2 border-t border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-2 text-xs">
                  {!confirmClearAllMemory ? (
                    <button
                      type="button"
                      onClick={() => setConfirmClearAllMemory(true)}
                      className="text-[var(--semantic-danger)] hover:underline cursor-pointer py-1"
                    >
                      {isAr ? 'مسح كل سجل المحادثات المحفوظ' : 'Clear all saved history'}
                    </button>
                  ) : (
                    <div className="flex items-center justify-between gap-2 w-full">
                      <span className="text-[var(--semantic-danger)] font-medium">
                        {isAr ? 'متأكد من مسح كل السجل؟' : 'Erase all saved conversations?'}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={async () => {
                            fetch('/api/ai/local-engine/conversations/clear', {
                              method: 'POST',
                              headers: { 'Content-Type': 'application/json' },
                              body: JSON.stringify({ sessionId: memory.activeThreadId }),
                            }).catch(() => {});
                            const next = await clearAllAgentMemory(true);
                            setMemory(next);
                            setSessionContext({ recentQueries: [], roleKey: userRole });
                            setConfirmClearAllMemory(false);
                          }}
                          className="px-2.5 py-1 rounded-lg bg-[var(--semantic-danger)] text-white text-xs cursor-pointer"
                        >
                          {isAr ? 'مسح الكل' : 'Erase All'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmClearAllMemory(false)}
                          className="studio-btn-secondary px-2.5 py-1 text-xs rounded-lg cursor-pointer"
                        >
                          {isAr ? 'إلغاء' : 'Cancel'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Tab 2: Persistent SQLite AI Memory & Usage */}
            {drawerTab === 'memory' && (
              <div className="space-y-3.5" data-testid="ai-memory-inspector">
                <div className="relative">
                  <Search className="w-4 h-4 text-[var(--text-muted)] absolute top-3 start-3" />
                  <input
                    type="text"
                    value={sqliteMemorySearch}
                    onChange={(e) => {
                      setSqliteMemorySearch(e.target.value);
                      refreshSqliteMemories(e.target.value);
                    }}
                    placeholder={isAr ? 'ابحث في ذاكرة تشيرشلي...' : 'Search long-term memory...'}
                    className="w-full min-h-[38px] bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-xl ps-9 pe-3 py-1.5 text-xs text-[var(--text-primary)]"
                  />
                </div>

                <form onSubmit={handleSaveManualMemory} className="p-3 rounded-xl studio-well space-y-2 text-xs">
                  <div className="font-semibold text-[var(--text-primary)]">
                    {isAr ? 'إضافة تفضيل أو معلومة كنسية' : 'Add Church Preference / Fact'}
                  </div>
                  <input
                    type="text"
                    value={newMemKey}
                    onChange={(e) => setNewMemKey(e.target.value)}
                    placeholder={isAr ? 'العنوان (مثلاً: موعد اجتماع الشباب)' : 'Key (e.g. Youth Meeting Time)'}
                    className="w-full bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
                  />
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={newMemVal}
                      onChange={(e) => setNewMemVal(e.target.value)}
                      placeholder={isAr ? 'المحتوى (مثلاً: الجمعة الساعة ٧ مساءً)' : 'Value (e.g. Fridays at 7 PM)'}
                      className="flex-1 bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
                    />
                    <button type="submit" className="studio-btn-primary px-3 py-1.5 rounded-lg text-xs cursor-pointer shrink-0">
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </form>

                <div className="space-y-2 max-h-[300px] overflow-y-auto pe-1">
                  {sqliteMemories.length === 0 ? (
                    <p className="text-xs text-[var(--text-muted)] text-center py-4">
                      {isAr ? 'لا توجد سجلات ذاكرة محفوظة بعد.' : 'No persistent memories saved yet.'}
                    </p>
                  ) : (
                    sqliteMemories.map((mem) => (
                      <div key={mem.id} className="p-2.5 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] text-xs space-y-1.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-semibold text-[var(--text-primary)] truncate">
                              {mem.memoryKey}
                            </div>
                            <div className="text-[var(--text-secondary)]">{mem.memoryValue}</div>
                            <div className="text-[11px] text-[var(--text-muted)]">
                              {mem.category} · {isAr ? `استخدام: ${mem.usageCount}` : `Uses: ${mem.usageCount}`}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={async () => {
                              await fetch(`/api/ai/memory/${mem.id}`, { method: 'DELETE' });
                              refreshSqliteMemories(sqliteMemorySearch);
                            }}
                            className="p-1 text-[var(--semantic-danger)] hover:bg-[var(--bg-surface)] rounded-lg cursor-pointer"
                            aria-label="Delete memory"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <label className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={mem.shareWithCloud}
                            onChange={async (e) => {
                              await fetch(`/api/ai/memory/${mem.id}`, {
                                method: 'PATCH',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({ shareWithCloud: e.target.checked }),
                              });
                              refreshSqliteMemories(sqliteMemorySearch);
                            }}
                            className="w-3.5 h-3.5 accent-[var(--accent-primary)]"
                          />
                          <span>{isAr ? 'مسموح بمشاركتها مع المزود السحابي عند تفعيله' : 'Allow sharing with Cloud AI when selected'}</span>
                        </label>
                      </div>
                    ))
                  )}
                </div>

                {providerUsage.length > 0 && (
                  <div className="pt-2 border-t border-[var(--border-hairline)] space-y-1 text-[11px] text-[var(--text-muted)]">
                    <div className="font-semibold text-[var(--text-secondary)]">
                      {isAr ? 'إحصائيات استخدام المحركات' : 'Engine Usage Metrics'}
                    </div>
                    {providerUsage.map((u) => (
                      <div key={u.providerId} className="font-mono-tabular">
                        {u.providerId}: {u.calls} calls · {u.totalTokens} tokens · {u.avgLatencyMs}ms avg
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Tab 3: Unified Library Search & Activity */}
            {drawerTab === 'activity' && (
              <div className="space-y-4">
                <form onSubmit={handleUnifiedSearch} className="flex gap-2">
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 text-[var(--text-muted)] absolute top-3 start-3" />
                    <input
                      type="text"
                      value={unifiedSearchQ}
                      onChange={(e) => setUnifiedSearchQ(e.target.value)}
                      placeholder={
                        isAr ? 'دور في الآيات، الترانيم، الوسائط، والعروض...' : 'Search Bible, Hymns, Media, Decks...'
                      }
                      className="w-full min-h-[40px] bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-xl ps-9 pe-3 py-2 text-xs text-[var(--text-primary)]"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={searchingUnified || !unifiedSearchQ.trim()}
                    className="studio-btn-primary px-3.5 py-2 text-xs font-medium rounded-xl cursor-pointer min-h-[40px]"
                  >
                    {searchingUnified ? '...' : isAr ? 'بحث' : 'Search'}
                  </button>
                </form>

                {unifiedSearchRes && (
                  <div className="p-3.5 studio-well rounded-2xl space-y-2.5 max-h-64 overflow-y-auto">
                    <div className="text-xs font-mono-tabular text-[var(--text-muted)]">
                      {unifiedSearchRes.totalHits} {isAr ? 'نتيجة' : 'results'} · {isAr ? 'الكتاب' : 'Bible'}:{' '}
                      {unifiedSearchRes.bySource.bible} · {isAr ? 'ترانيم' : 'Hymns'}:{' '}
                      {unifiedSearchRes.bySource.hymns} · {isAr ? 'وسائط' : 'Media'}:{' '}
                      {unifiedSearchRes.bySource.media}
                    </div>
                    {unifiedSearchRes.hits.slice(0, 6).map((h) => (
                      <button
                        key={h.id}
                        type="button"
                        onClick={() => submitCommand(isAr ? `افتح ${h.title}` : `Open ${h.title}`)}
                        className="w-full text-start p-2.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] hover:border-[var(--accent-primary)] text-xs space-y-0.5 cursor-pointer"
                      >
                        <div className="font-semibold text-[var(--accent-ink)]">{h.title}</div>
                        <div className="text-[11px] text-[var(--text-secondary)] line-clamp-2">{h.snippet}</div>
                      </button>
                    ))}
                  </div>
                )}

                <div className="space-y-2">
                  <h4 className="text-xs font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
                    <Activity className="w-3.5 h-3.5 text-[var(--accent-ink)]" />
                    <span>{isAr ? 'خطوات آخر طلب' : 'Latest Request Steps'}</span>
                  </h4>
                  {activePlan?.activityFeed?.length ? (
                    <div className="space-y-1.5">
                      {activePlan.activityFeed.map((step) => (
                        <div
                          key={step.id}
                          className="p-3 studio-well rounded-xl border border-[var(--border-hairline)] text-xs space-y-0.5"
                        >
                          <div className="font-semibold text-[var(--text-primary)]">
                            {isAr ? step.labelAr : step.labelEn}
                          </div>
                          {(step.detailAr || step.detailEn) && (
                            <p className="text-[11px] text-[var(--text-muted)]">
                              {isAr ? step.detailAr : step.detailEn}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-[var(--text-muted)]">
                      {isAr
                        ? 'لما تطلب حاجة من المساعد، هتظهر هنا الخطوات اللي عملها في مكتبتك.'
                        : 'When you ask Churchly for help, the steps it took in your library appear here.'}
                    </p>
                  )}
                </div>
              </div>
            )}

            {/* Tab 4: Safety & Permissions */}
            {drawerTab === 'permissions' && (
              <div className="max-h-[560px] overflow-y-auto pe-1">
                <AgentPermissionsPanel
                  lang={lang}
                  permissions={permissions}
                  saving={savingPermissions}
                  onUpdatePermissions={handleUpdatePermissions}
                />
              </div>
            )}

            {/* Tab 5: Capabilities Directory */}
            {drawerTab === 'tools' && (
              <div className="max-h-[560px] overflow-y-auto pe-1">
                <AgentCapabilitiesPanel
                  lang={lang}
                  capabilities={capabilities}
                  auditLogs={memory.auditLogs}
                  onUndoLast={handleUndo}
                  lastUndoId={lastUndoId}
                  onRunQuickCommand={(cmd) => submitCommand(cmd)}
                />
              </div>
            )}
          </aside>
        )}
      </div>

      {/* Full RTL Lyrics Preview & Slide Splitting Modal */}
      {lyricsPreviewItem && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={lyricsPreviewItem.title}
          data-testid="hymn-lyrics-preview-modal"
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            dir={isAr ? 'rtl' : 'ltr'}
            className="w-full max-w-2xl studio-surface rounded-2xl border border-[var(--border-hairline)] overflow-hidden flex flex-col max-h-[88vh]"
          >
            {/* Modal Header */}
            <div className="p-4 sm:p-5 border-b border-[var(--border-hairline)] flex items-start justify-between gap-3">
              <div className="space-y-1 min-w-0">
                <h3 className="text-base sm:text-lg font-bold text-[var(--text-primary)] truncate">
                  {lyricsPreviewItem.title}
                </h3>
                <div className="text-xs text-[var(--text-secondary)] flex flex-wrap items-center gap-1.5">
                  <span>{lyricsPreviewItem.providerName}</span>
                  <span>·</span>
                  <span>{lyricsPreviewItem.license || lyricsPreviewItem.copyrightStatus}</span>
                  {lyricsPreviewItem.sourceUrl && (
                    <>
                      <span>·</span>
                      <a
                        href={lyricsPreviewItem.sourceUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-[var(--accent-ink)] hover:underline"
                      >
                        <span>{isAr ? 'صفحة المصدر' : 'Source Page'}</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setLyricsPreviewItem(null)}
                className="p-2 text-[var(--text-muted)] hover:text-[var(--text-primary)] rounded-xl cursor-pointer"
                aria-label="Close preview"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Copyright / Excerpt Notice */}
            {lyricsPreviewItem.canImportLyrics === false && (
              <div className="px-5 py-2.5 bg-[color-mix(in_srgb,var(--semantic-warning)_12%,transparent)] border-b border-[var(--border-hairline)] text-xs text-[var(--text-primary)]">
                {isAr
                  ? 'هذا المصدر محمي بحقوق النشر — يتم عرض المقتطف مع رابط المصدر الأصلي فقط دون حفظ الكلمات تلقائياً.'
                  : 'Copyrighted source — showing respectful excerpt with source attribution link only.'}
              </div>
            )}

            {/* View Toggle & Slide Density */}
            <div className="px-5 py-2.5 border-b border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setLyricsPreviewTab('lyrics')}
                  className={`px-3 py-1.5 rounded-xl font-medium cursor-pointer ${
                    lyricsPreviewTab === 'lyrics' ? 'studio-btn-primary' : 'studio-btn-secondary'
                  }`}
                >
                  {isAr ? 'الكلمات الكاملة (RTL)' : 'Full Lyrics'}
                </button>
                <button
                  type="button"
                  onClick={() => setLyricsPreviewTab('slides')}
                  className={`px-3 py-1.5 rounded-xl font-medium cursor-pointer ${
                    lyricsPreviewTab === 'slides' ? 'studio-btn-primary' : 'studio-btn-secondary'
                  }`}
                >
                  {isAr ? `معاينة الشرائح (${formattedPreviewSlides.length})` : `Slide Preview (${formattedPreviewSlides.length})`}
                </button>
              </div>

              <div className="flex items-center gap-1.5 text-[var(--text-secondary)]">
                <span>{isAr ? 'سطور/شريحة:' : 'Lines/slide:'}</span>
                {[2, 4, 6].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => handleRefreshPreviewSlidesDensity(lyricsPreviewItem, n, false)}
                    className={`px-2 py-1 rounded-lg text-xs cursor-pointer ${
                      lyricsMaxLines === n
                        ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-fg)] font-semibold'
                        : 'bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)]'
                    }`}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>

            {/* Lyrics / Formatted Slides Body */}
            <div className="p-5 overflow-y-auto space-y-4 flex-1">
              {lyricsPreviewTab === 'lyrics' ? (
                lyricsPreviewItem.slides && lyricsPreviewItem.slides.length > 0 ? (
                  <div className="space-y-3">
                    {lyricsPreviewItem.slides.map((st, sIdx) => (
                      <div key={sIdx} className="p-3.5 rounded-xl studio-well border border-[var(--border-hairline)] space-y-1.5">
                        <div className="text-[11px] font-semibold text-[var(--accent-ink)]">
                          {st.label || `${isAr ? 'مقطع' : 'Stanza'} ${sIdx + 1}`}
                        </div>
                        <p dir="auto" className="text-base leading-relaxed whitespace-pre-line font-amiri text-[var(--text-primary)]">
                          {st.text_primary}
                        </p>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p dir="auto" className="text-sm leading-relaxed text-[var(--text-secondary)]">
                    {lyricsPreviewItem.snippet}
                  </p>
                )
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {formattedPreviewSlides.map((sl, idx) => (
                    <div key={sl.id || idx} className="p-3.5 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] space-y-1.5">
                      <div className="text-[11px] font-semibold text-[var(--accent-ink)]">
                        {isAr ? `شريحة ${idx + 1}` : `Slide ${idx + 1}`} · {sl.label}
                      </div>
                      <p dir={sl.direction} className="text-sm leading-relaxed whitespace-pre-line font-amiri text-[var(--text-primary)]">
                        {sl.body}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Modal Footer Action Bar */}
            <div className="p-4 border-t border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-2 bg-[var(--bg-surface)]">
              <button
                type="button"
                onClick={() => setLyricsPreviewItem(null)}
                className="studio-btn-secondary px-3.5 py-2 text-xs font-medium rounded-xl cursor-pointer"
              >
                {isAr ? 'العودة للنتائج' : 'Back to Results'}
              </button>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-testid="hymn-modal-preview-slides-btn"
                  onClick={() => handleRefreshPreviewSlidesDensity(lyricsPreviewItem, lyricsMaxLines, true)}
                  className="studio-btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-xl cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>{isAr ? 'تجهيز في المعاينة' : 'Send to Preview'}</span>
                </button>
                <button
                  type="button"
                  data-testid="hymn-modal-import-btn"
                  disabled={importingHymn || lyricsPreviewItem.canImportLyrics === false}
                  onClick={() => handleImportDiscoveredHymn(lyricsPreviewItem)}
                  className="studio-btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-xl cursor-pointer disabled:opacity-50"
                >
                  {importingHymn ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                  <span>
                    {lyricsPreviewItem.localHymnId
                      ? isAr
                        ? 'محفوظة بالمكتبة'
                        : 'Saved in Library'
                      : isAr
                      ? 'استيراد للمكتبة'
                      : 'Save to Library'}
                  </span>
                </button>
                <button
                  type="button"
                  data-testid="hymn-modal-present-btn"
                  onClick={() => handlePresentDiscoveredHymn(lyricsPreviewItem)}
                  className="studio-btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-xl cursor-pointer"
                >
                  <MonitorPlay className="w-3.5 h-3.5" />
                  <span>{isAr ? 'عرض على شاشة الجمهور' : 'Present Live'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

function resultPayloadSlides(data: unknown): Array<{ title?: string; subtitle?: string; body?: string }> | null {
  if (data && typeof data === 'object' && Array.isArray((data as any).slides)) {
    return (data as any).slides;
  }
  return null;
}
