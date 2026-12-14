import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  AudioLines,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cpu,
  Edit3,
  Eraser,
  History,
  Layers,
  Loader2,
  MessageSquarePlus,
  Mic,
  MicOff,
  OctagonAlert,
  Pause,
  Pencil,
  Play,
  Search,
  Send,
  Shield,
  Sparkles,
  Square,
  Trash2,
  Undo2,
  Volume2,
  VolumeX,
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
import { cancelActiveSttJob, transcribeBlobOffline } from '../agent/offlineSttEngine';
import {
  getSpeechPlaybackState,
  getVoiceCapabilities,
  listAudioInputDevices,
  loadVoiceConfig,
  pauseSpeakingResponse,
  resumeSpeakingResponse,
  saveVoiceConfig,
  speakQueuedResponse,
  startLocalMicCapture,
  stopSpeakingResponse,
  subscribeVoicesChanged,
  type AudioInputDeviceInfo,
  type MicCaptureController,
  type SpeechPlaybackState,
  type VoiceCapabilities,
  type VoiceSynthesisConfig,
} from '../agent/voiceEngine';
import {
  getSttStatusDescriptor,
  inspectWhisperCacheForModel,
  loadVoiceSttSettings,
  shouldAutoSendTranscript,
  WHISPER_MULTILINGUAL_MODELS,
} from '../agent/voiceSttConfig';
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
  SttEngineStatus,
  UnifiedSearchResponse,
  VoicePipelinePhase,
  VoiceSttSettings,
} from '../shared/agentTypes';
import type {
  AIMode,
  AiRequestStatus,
  BibleTranslationCode,
  PresentationState,
  UILanguage,
} from '../shared/types';
import {
  AgentCapabilitiesPanel,
  type CapabilitiesSummary,
} from './agent/AgentCapabilitiesPanel';
import { AgentModelsVoicePanel } from './agent/AgentModelsVoicePanel';
import { AgentPermissionsPanel } from './agent/AgentPermissionsPanel';
import { useToast } from './ui/ToastProvider';

interface VoiceAssistantViewProps {
  lang: UILanguage;
  state: PresentationState;
  defaultTranslation: BibleTranslationCode;
  aiMode: AIMode;
  aiStatus?: AiRequestStatus | null;
  onUpdateControls: (updates: Record<string, unknown>) => void;
  onConfirmSuggestion: (id: string) => void;
  onDismissSuggestion: (id: string) => void;
  onChangeAIMode: (mode: AIMode) => void;
}

type CompanionDrawerTab = 'threads' | 'activity' | 'permissions' | 'models' | 'tools';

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
    hintAr: 'بحث في مكتبة الترانيم المحلية',
    hintEn: 'Search local hymn library',
    query: 'دورلي على ترنيمة عن القيامة',
  },
  {
    titleAr: 'هات آية بتتكلم عن المحبة',
    titleEn: 'Find a verse about Love',
    hintAr: 'اقتراح آيات مناسبة للاجتماع',
    hintEn: 'Match verses by topic',
    query: 'هات الآية اللي بتتكلم عن المحبة',
  },
  {
    titleAr: 'جهز عظة عن المحبة',
    titleEn: 'Prepare a sermon on Love',
    hintAr: 'شرائح + نقاط للمتحدث',
    hintEn: 'Slides + speaker notes',
    query: 'جهز عظة عن المحبة',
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
  { labelAr: 'حطها في خطة الاجتماع', labelEn: 'Add to service plan', query: 'حطها في خطة الاجتماع' },
  { labelAr: 'هات الآية اللي بعدها', labelEn: 'Next verse', query: 'هات الآية اللي بعدها' },
  { labelAr: 'رجّع الترنيمة اللي قبلها', labelEn: 'Restore previous', query: 'رجّع الترنيمة اللي قبلها' },
  { labelAr: 'مرااث ارميه 5', labelEn: 'Fuzzy: Lam 5', query: 'مرااث ارميه 5' },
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

function getFriendlyPhaseCopy(
  phase: VoicePipelinePhase,
  sttStatus: SttEngineStatus,
  speechState: SpeechPlaybackState,
  isAr: boolean
): string {
  if (speechState === 'speaking') return isAr ? 'المساعد بيتكلم دلوقتي...' : 'Speaking reply...';
  if (speechState === 'paused') return isAr ? 'القراءة متوقفة مؤقتاً' : 'Speech paused';

  switch (phase) {
    case 'recording':
      return isAr ? 'أنا سامعك... اتكلم براحتك' : 'Listening... speak naturally';
    case 'recording_completed':
      return isAr ? 'تم استلام صوتك، جاري تجهيزه...' : 'Audio captured, preparing...';
    case 'loading_model':
      return isAr ? 'بنجهز أداة الاستماع على جهازك...' : 'Preparing local speech engine...';
    case 'transcribing':
      return isAr ? 'جاري تحويل كلامك لنص محلياً...' : 'Converting speech to text locally...';
    case 'understanding':
      return isAr ? 'جاري فهم طلبك...' : 'Understanding your request...';
    case 'ai_processing':
      return isAr ? 'بجهزلك الاقتراح المناسب...' : 'Preparing a helpful plan...';
    case 'failed':
      return isAr ? 'ماقدرتش أسمع بوضوح — تقدر تكتب أو تجرب تاني' : 'Could not hear clearly — type or try again';
    default:
      if (sttStatus === 'unsupported') {
        return isAr ? 'الكتابة متاحة بالكامل (الاستماع الصوتي غير مدعوم هنا)' : 'Typing ready (voice capture unsupported here)';
      }
      if (sttStatus === 'ready') {
        return isAr ? 'جاهز للاستماع أو الكتابة بدون إنترنت' : 'Ready to listen or type offline';
      }
      return isAr ? 'جاهز للمساعدة بدون إنترنت' : 'Ready to help offline';
  }
}

export const VoiceAssistantView: React.FC<VoiceAssistantViewProps> = ({
  lang,
  state,
  defaultTranslation,
  aiMode,
  onUpdateControls,
  onConfirmSuggestion,
  onDismissSuggestion,
  onChangeAIMode,
}) => {
  const isAr = lang === 'ar';
  const { pushToast } = useToast();

  // Command input & Agent V2 planning state
  const [commandInput, setCommandInput] = useState('');
  const [planning, setPlanning] = useState(false);
  const [executing, setExecuting] = useState(false);
  const [activePlan, setActivePlan] = useState<AgentPlan | null>(null);
  const [editingActionId, setEditingActionId] = useState<string | null>(null);
  const [confirmDestructiveChecked, setConfirmDestructiveChecked] = useState(false);
  const [lastUndoId, setLastUndoId] = useState<string | null>(null);
  const [planError, setPlanError] = useState<string | null>(null);
  const [serverOfflineNotice, setServerOfflineNotice] = useState(false);
  const [showMoreTips, setShowMoreTips] = useState(false);

  // Session context for natural Egyptian follow-ups
  const [sessionContext, setSessionContext] = useState<AgentSessionContextPayload>({
    recentQueries: [],
  });

  // Persistent local memory + multi-conversation threads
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

  // Offline Whisper STT & OS Voice Synthesis state
  const [sttSettings, setSttSettings] = useState<VoiceSttSettings>(() => loadVoiceSttSettings());
  const [sttStatus, setSttStatus] = useState<SttEngineStatus>('model_not_installed');
  const [voicePhase, setVoicePhase] = useState<VoicePipelinePhase>('idle');
  const [micLevel, setMicLevel] = useState(0);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [deviceCaps, setDeviceCaps] = useState<DeviceAiCapabilities | null>(null);
  const [whisperCacheMap, setWhisperCacheMap] = useState<
    Record<string, { installed: boolean; bundledLocally?: boolean; filesCount: number; approxBytes: number }>
  >({});
  const [voiceCfg, setVoiceCfg] = useState<VoiceSynthesisConfig>(() => loadVoiceConfig());
  const [voiceCaps, setVoiceCaps] = useState<VoiceCapabilities>(() => getVoiceCapabilities());
  const [speechState, setSpeechState] = useState<SpeechPlaybackState>('idle');
  const [audioDevices, setAudioDevices] = useState<AudioInputDeviceInfo[]>([]);
  const [selectedMicId, setSelectedMicId] = useState<string>('');

  const micCtrlRef = useRef<MicCaptureController | null>(null);
  const sttCancelledRef = useRef(false);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const refreshModelsAndCaps = useCallback(async () => {
    const caps = await inspectDeviceAiCapabilities();
    setDeviceCaps(caps);
    setVoiceCaps(getVoiceCapabilities());

    const cacheEntries: Record<
      string,
      { installed: boolean; bundledLocally?: boolean; filesCount: number; approxBytes: number }
    > = {};
    for (const m of WHISPER_MULTILINGUAL_MODELS) {
      cacheEntries[m.id] = await inspectWhisperCacheForModel(m.id);
    }
    setWhisperCacheMap(cacheEntries);

    const activeModelId = loadVoiceSttSettings().modelId;
    const activeCache = cacheEntries[activeModelId];
    if (!caps.wasmSupported || !caps.webWorkerSupported) {
      setSttStatus('unsupported');
    } else if (activeCache?.installed) {
      setSttStatus('ready');
    } else {
      setSttStatus('model_not_installed');
    }
  }, []);

  const refreshAgentServerData = useCallback(async () => {
    try {
      const [permRes, ctxRes, capRes] = await Promise.all([
        fetch('/api/agent/v2/permissions'),
        fetch('/api/agent/v2/context'),
        fetch('/api/agent/v2/capabilities'),
      ]);
      if (permRes.ok) setPermissions(await permRes.json());
      if (ctxRes.ok) setContextSnapshot(await ctxRes.json());
      if (capRes.ok) setCapabilities(await capRes.json());
      setServerOfflineNotice(false);
    } catch {
      setServerOfflineNotice(true);
    }
  }, []);

  useEffect(() => {
    loadAgentMemory().then((loaded) => setMemory(loaded));
    refreshModelsAndCaps();
    refreshAgentServerData();
    listAudioInputDevices().then(setAudioDevices);

    const onDeviceChange = () => {
      listAudioInputDevices().then(setAudioDevices);
    };
    navigator.mediaDevices?.addEventListener?.('devicechange', onDeviceChange);

    const unsubVoices = subscribeVoicesChanged(() => {
      setVoiceCaps(getVoiceCapabilities());
      inspectDeviceAiCapabilities().then(setDeviceCaps);
    });

    const onOnlineStatus = () => refreshModelsAndCaps();
    window.addEventListener('online', onOnlineStatus);
    window.addEventListener('offline', onOnlineStatus);

    return () => {
      unsubVoices();
      navigator.mediaDevices?.removeEventListener?.('devicechange', onDeviceChange);
      window.removeEventListener('online', onOnlineStatus);
      window.removeEventListener('offline', onOnlineStatus);
      micCtrlRef.current?.cancel();
    };
  }, [refreshModelsAndCaps, refreshAgentServerData]);

  useEffect(() => {
    refreshAgentServerData();
  }, [state.activeTitle, state.currentSlideIndex, state.servicePlaylist.length, refreshAgentServerData]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [memory.messages.length, activePlan?.taskId]);

  // Auto-resize composer textarea comfortably
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(160, Math.max(46, el.scrollHeight))}px`;
  }, [commandInput]);

  // Recording elapsed timer
  useEffect(() => {
    if (!isRecording) {
      setRecordingSeconds(0);
      return;
    }
    const timer = setInterval(() => {
      setRecordingSeconds((s) => s + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [isRecording]);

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

  const speakSummary = useCallback(
    (textAr: string, textEn: string) => {
      if (!voiceCfg.enabled || voiceCfg.muted) return;
      const text = isAr ? textAr : textEn;
      speakQueuedResponse(text, lang, voiceCfg, {
        interrupt: true,
        onStart: () => setSpeechState('speaking'),
        onEnd: () => setSpeechState('idle'),
        onError: () => setSpeechState('idle'),
      });
    },
    [isAr, lang, voiceCfg]
  );

  const executeSingleAction = useCallback(
    async (
      action: AgentAction,
      trigger: 'auto' | 'manual',
      confirmedDestructive = false
    ): Promise<AgentExecutionResult | null> => {
      setExecuting(true);
      try {
        const res = await fetch('/api/agent/v2/execute', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action, trigger, confirmedDestructive }),
        });
        const result = (await res.json()) as AgentExecutionResult;
        if (result.permissions) setPermissions(result.permissions);
        if (result.undoId) setLastUndoId(result.undoId);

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
          pushToast(result.resultSummary, 'success');
          refreshAgentServerData();
        } else if (result.error) {
          pushToast(result.error, 'error');
        }
        return result;
      } catch (err: any) {
        pushToast(err?.message || (isAr ? 'تعذر التنفيذ الآن' : 'Execution failed'), 'error');
        return null;
      } finally {
        setExecuting(false);
      }
    },
    [appendMemoryUpdate, isAr, pushToast, refreshAgentServerData]
  );

  const submitCommand = useCallback(
    async (rawQuery: string) => {
      const trimmed = rawQuery.trim();
      if (!trimmed) return;

      setCommandInput('');
      setPlanError(null);
      setEditingActionId(null);
      setConfirmDestructiveChecked(false);
      setPlanning(true);
      setVoicePhase('understanding');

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

      // 1) Run client Web Worker NLU immediately (100% offline inside browser worker)
      const workerResult = await analyzeIntentInWorker(trimmed);

      setVoicePhase('ai_processing');
      try {
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          throw new Error('BROWSER_OFFLINE');
        }
        const res = await fetch('/api/agent/v2/plan', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            query: trimmed,
            translation: defaultTranslation,
            sessionContext: {
              ...sessionContext,
              lastUndoId: lastUndoId || undefined,
            },
          }),
        });
        if (!res.ok) {
          const errJson = await res.json().catch(() => ({}));
          throw new Error(errJson.error || `HTTP ${res.status}`);
        }

        const plan = (await res.json()) as AgentPlan;
        setServerOfflineNotice(false);
        setActivePlan(plan);
        setVoicePhase('completed');

        // Update conversation context for Egyptian Arabic follow-ups
        setSessionContext((prev) => ({
          lastQuery: trimmed,
          lastTopic: workerResult.parsed.extractedTopic || prev.lastTopic,
          lastIntent: plan.intent,
          lastTranslation: defaultTranslation,
          lastCandidates: plan.candidates.length > 0 ? plan.candidates : prev.lastCandidates,
          recentQueries: [trimmed, ...(prev.recentQueries || [])].slice(0, 8),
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

        // Speak response offline when enabled
        speakSummary(plan.responseAr, plan.responseEn);

        // Execute any automatic actions resolved by the permission engine
        const autoActions = plan.actions.filter((a) => a.status === 'executing');
        for (const act of autoActions) {
          await executeSingleAction(act, 'auto', false);
        }
      } catch {
        // Browser is strictly offline or local server stopped -> show honest local fallback
        setServerOfflineNotice(true);
        setVoicePhase('completed');
        const fallbackSummaryAr =
          'تم فهم طلبك محلياً على الجهاز بنجاح، لكن الاتصال بالخادم المحلي غير متاح حالياً لتنفيذ تعديلات المكتبة أو الشاشة.';
        const fallbackSummaryEn =
          'Understood locally on your device, though the local Churchly server is currently unreachable to update the library or screen.';
        setPlanError(isAr ? fallbackSummaryAr : fallbackSummaryEn);
        await appendMemoryUpdate((prev) =>
          appendMessagesToActiveThread(prev, [
            {
              id: `sys_${Date.now()}`,
              role: 'system',
              text: isAr ? fallbackSummaryAr : fallbackSummaryEn,
              intent: workerResult.parsed.kind,
              confidence: workerResult.parsed.confidence,
              timestamp: new Date().toISOString(),
            },
          ])
        );
      } finally {
        setPlanning(false);
      }
    },
    [
      appendMemoryUpdate,
      defaultTranslation,
      executeSingleAction,
      isAr,
      lastUndoId,
      sessionContext,
      speakSummary,
    ]
  );

  const handleToggleMic = async () => {
    if (isRecording) {
      micCtrlRef.current?.stop();
      micCtrlRef.current = null;
      setIsRecording(false);
      onUpdateControls({ isMicListening: false });
      return;
    }

    sttCancelledRef.current = false;
    setPlanError(null);
    setVoicePhase('recording');
    const ctrl = await startLocalMicCapture({
      deviceId: selectedMicId || undefined,
      onLevel: (lvl) => setMicLevel(lvl),
      onCancelled: () => {
        setIsRecording(false);
        setVoicePhase('idle');
        onUpdateControls({ isMicListening: false });
      },
      onError: (msgAr, msgEn) => {
        setIsRecording(false);
        setVoicePhase('failed');
        onUpdateControls({ isMicListening: false });
        setPlanError(isAr ? msgAr : msgEn);
      },
      onRecordedBlob: async (blob) => {
        setIsRecording(false);
        onUpdateControls({ isMicListening: false });
        listAudioInputDevices().then(setAudioDevices);
        if (sttCancelledRef.current) return;

        setVoicePhase('loading_model');
        setSttStatus('transcribing');
        try {
          const sttRes = await transcribeBlobOffline({
            blob,
            modelId: sttSettings.modelId,
            language: sttSettings.language,
            onPhase: (ph) => {
              if (ph === 'decoding') setVoicePhase('recording_completed');
              else if (ph === 'loading_model') setVoicePhase('loading_model');
              else setVoicePhase('transcribing');
            },
          });
          setSttStatus('completed');
          const transcript = sttRes.rawText.trim();
          setCommandInput(transcript);

          if (!transcript) {
            setVoicePhase('preparing');
            setPlanError(
              isAr
                ? 'ماسمعتش كلام واضح في التسجيل — قرّب شوية من الميكروفون أو اكتب طلبك هنا.'
                : 'No clear speech was detected — try speaking closer to the mic or type your request.'
            );
            return;
          }
          if (sttRes.warnings.length > 0) {
            pushToast(sttRes.warnings[0], 'info');
          }

          if (
            shouldAutoSendTranscript(sttSettings, transcript, {
              cancelled: sttCancelledRef.current,
              isAlreadySubmitting: planning,
            })
          ) {
            await submitCommand(transcript);
          } else {
            setVoicePhase('preparing');
            textareaRef.current?.focus();
          }
        } catch (err: any) {
          setSttStatus('failed');
          setVoicePhase('failed');
          setPlanError(err?.message || (isAr ? 'تعذر تحويل الصوت لنص' : 'Could not transcribe audio locally'));
        }
      },
    });

    if (ctrl) {
      micCtrlRef.current = ctrl;
      setIsRecording(true);
      onUpdateControls({ isMicListening: true });
    }
  };

  const handleCancelStt = () => {
    sttCancelledRef.current = true;
    micCtrlRef.current?.cancel();
    micCtrlRef.current = null;
    cancelActiveSttJob();
    setIsRecording(false);
    setVoicePhase('idle');
    onUpdateControls({ isMicListening: false });
  };

  const handleExecuteSelected = async () => {
    if (!activePlan) return;
    const selected = activePlan.actions.filter(
      (a) => a.selected && a.status !== 'completed' && a.status !== 'cancelled'
    );
    if (selected.length === 0) return;

    const needsDestructiveConfirm = selected.some((a) => a.category === 'delete_files');
    if (needsDestructiveConfirm && !confirmDestructiveChecked) {
      pushToast(
        isAr ? 'يرجى تأكيد الموافقة على الحذف الدائم أولاً' : 'Please confirm permanent deletion first',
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
                  executedAt: r.executedAt,
                  durationMs: r.durationMs,
                  payload:
                    r.data && Array.isArray((resultPayloadSlides(r.data)))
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
      }
    } finally {
      setExecuting(false);
    }
  };

  const handleUndo = async () => {
    if (!lastUndoId) return;
    try {
      const res = await fetch('/api/agent/v2/undo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ undoId: lastUndoId }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        pushToast(data.summary || (isAr ? 'تم الرجوع عن آخر خطوة' : 'Undid last action'), 'success');
        setLastUndoId(null);
        refreshAgentServerData();
      } else {
        pushToast(data.error || (isAr ? 'تعذر التراجع' : 'Undo failed'), 'error');
      }
    } catch {
      pushToast(isAr ? 'التراجع غير متاح حالياً' : 'Undo unavailable', 'error');
    }
  };

  const handleEmergencyStop = async () => {
    handleCancelStt();
    stopSpeakingResponse();
    setSpeechState('idle');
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

  const handleNewConversation = async () => {
    setActivePlan(null);
    setPlanError(null);
    setSessionContext({ recentQueries: [] });
    await appendMemoryUpdate((prev) =>
      createThreadInMemory(prev, isAr ? 'محادثة جديدة' : 'New Conversation')
    );
  };

  const handleClearVisibleOnly = async () => {
    setActivePlan(null);
    setPlanError(null);
    setSessionContext({ recentQueries: [] });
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

  const sttDescriptor = getSttStatusDescriptor(sttStatus, isAr);
  const friendlyStatusText = getFriendlyPhaseCopy(voicePhase, sttStatus, speechState, isAr);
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
    }
  };

  const activeThreadTitle =
    memory.threads.find((t) => t.id === memory.activeThreadId)?.title ||
    (isAr ? 'محادثة جديدة' : 'New Conversation');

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
              {isAr
                ? `${friendlyStatusText} · الشاشة: ${
                    contextSnapshot?.activeTitle || state.activeTitle || 'جاهزة'
                  } (${(contextSnapshot?.currentSlideIndex ?? state.currentSlideIndex) + 1}/${Math.max(
                    1,
                    contextSnapshot?.totalSlides ?? state.slides.length
                  )})`
                : `${friendlyStatusText} · Screen: ${
                    contextSnapshot?.activeTitle || state.activeTitle || 'Standby'
                  } (${(contextSnapshot?.currentSlideIndex ?? state.currentSlideIndex) + 1}/${Math.max(
                    1,
                    contextSnapshot?.totalSlides ?? state.slides.length
                  )})`}
            </p>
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

            {/* Speech Output Control (Pause / Resume / Stop / Mute) */}
            {speechState !== 'idle' ? (
              <div className="inline-flex items-center gap-1 bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-xl p-1">
                {speechState === 'speaking' ? (
                  <button
                    type="button"
                    data-testid="agent-tts-pause-btn"
                    onClick={() => {
                      if (pauseSpeakingResponse()) setSpeechState('paused');
                    }}
                    className="px-2.5 py-1 text-xs font-medium rounded-lg hover:bg-[var(--bg-surface-hover)] text-[var(--text-primary)] inline-flex items-center gap-1 cursor-pointer min-h-[32px]"
                  >
                    <Pause className="w-3.5 h-3.5" />
                    <span>{isAr ? 'إيقاف مؤقت' : 'Pause'}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    data-testid="agent-tts-resume-btn"
                    onClick={() => {
                      if (resumeSpeakingResponse()) setSpeechState('speaking');
                    }}
                    className="px-2.5 py-1 text-xs font-medium rounded-lg hover:bg-[var(--bg-surface-hover)] text-[var(--accent-ink)] inline-flex items-center gap-1 cursor-pointer min-h-[32px]"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>{isAr ? 'متابعة' : 'Resume'}</span>
                  </button>
                )}
                <button
                  type="button"
                  data-testid="agent-tts-stop-btn"
                  onClick={() => {
                    stopSpeakingResponse();
                    setSpeechState('idle');
                  }}
                  className="px-2.5 py-1 text-xs font-medium rounded-lg hover:bg-[var(--bg-surface-hover)] text-[var(--semantic-danger)] inline-flex items-center gap-1 cursor-pointer min-h-[32px]"
                >
                  <Square className="w-3.5 h-3.5" />
                  <span>{isAr ? 'إيقاف' : 'Stop'}</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  const next = { ...voiceCfg, muted: !voiceCfg.muted };
                  saveVoiceConfig(next);
                  setVoiceCfg(next);
                }}
                className="studio-btn-secondary inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 sm:py-2 text-xs font-medium rounded-xl cursor-pointer min-h-[38px]"
                title={isAr ? 'تشغيل أو كتم الرد الصوتي' : 'Mute or unmute spoken replies'}
              >
                {voiceCfg.muted ? (
                  <VolumeX className="w-4 h-4 text-[var(--text-muted)]" />
                ) : (
                  <Volume2 className="w-4 h-4 text-[var(--accent-ink)]" />
                )}
                <span className="hidden sm:inline">
                  {voiceCfg.muted ? (isAr ? 'الرد الصوتي مكتوم' : 'Voice Muted') : isAr ? 'يرد بالصوت' : 'Voice On'}
                </span>
              </button>
            )}

            {lastUndoId && (
              <button
                type="button"
                data-testid="agent-undo-btn"
                onClick={handleUndo}
                className="studio-btn-secondary inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 sm:py-2 text-xs font-semibold rounded-xl cursor-pointer min-h-[38px]"
              >
                <Undo2 className="w-4 h-4 text-[var(--accent-ink)]" />
                <span>{isAr ? 'تراجع' : 'Undo'}</span>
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

        {/* Clean Companion Tools Strip (Single-row scroll on mobile; full row on desktop) */}
        <div className="mt-2.5 pt-2.5 border-t border-[var(--border-hairline)] flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar flex-1 min-w-0">
            {[
              { id: 'threads' as const, icon: History, labelAr: 'المحادثات', labelEn: 'Chats' },
              { id: 'activity' as const, icon: Search, labelAr: 'المكتبة', labelEn: 'Library' },
              { id: 'permissions' as const, icon: Shield, labelAr: 'الأمان', labelEn: 'Safety' },
              { id: 'models' as const, icon: Cpu, labelAr: 'الصوت واللغة', labelEn: 'Voice' },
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
              value={aiMode}
              onChange={(e) => onChangeAIMode(e.target.value as AIMode)}
              aria-label={isAr ? 'طريقة عمل الذكاء الاصطناعي' : 'Assistant Mode'}
              className="bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-xl px-2 sm:px-2.5 py-1.5 text-xs text-[var(--text-primary)] cursor-pointer min-h-[36px] max-w-[130px] sm:max-w-none"
            >
              <option value="offline">{isAr ? 'محلي بالكامل' : 'Offline'}</option>
              <option value="hybrid">{isAr ? 'هجين (محلي + احتياطي)' : 'Hybrid'}</option>
              <option value="gemini">{isAr ? 'سحابي عند التوفر' : 'Cloud'}</option>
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
                  ? 'وضع عدم الاتصال نشط: المحادثة، الفهم العربي، والاستماع الصوتي مستمرون محلياً على جهازك.'
                  : 'Offline mode active: chat memory, understanding, and local speech continue working on your device.'}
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
                    title={
                      isAr
                        ? 'تفريغ الشاشة فقط مع الإبقاء على السجل محفوظاً'
                        : 'Clear visible screen without deleting saved history'
                    }
                  >
                    <Eraser className="w-3.5 h-3.5" />
                    <span>{isAr ? 'مسح الشاشة' : 'Clear View'}</span>
                  </button>
                )}
              </div>
            </div>

            {/* Conversation Messages OR Warm Empty Welcome */}
            <div className="p-4 sm:p-5 flex-1 space-y-4 overflow-y-auto max-h-[540px]">
              {memory.messages.length === 0 && !activePlan ? (
                <div className="py-4 space-y-5">
                  <div className="text-center max-w-xl mx-auto space-y-2">
                    <h3 className="text-lg font-bold text-[var(--text-primary)]">
                      {isAr
                        ? 'أهلاً بيك! تحب نجهز إيه للخدمة النهاردة؟'
                        : 'Welcome! How can I help with today’s service?'}
                    </h3>
                    <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
                      {isAr
                        ? 'اتكلم بالعامية المصرية أو اكتب طلبك عادي — هبحث في الكتاب المقدس والترانيم، أجهز عظات وعروض، ومش هغيّر أي حاجة على الشاشة إلا بموافقتك.'
                        : 'Speak or type naturally — I’ll search Bible passages and hymns, draft sermons and slides, and always ask before changing the live screen.'}
                    </p>
                  </div>

                  {/* 6 Curated Approachable Starter Cards */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {PRIMARY_STARTER_PROMPTS.map((item) => (
                      <button
                        key={item.query}
                        type="button"
                        onClick={() => submitCommand(item.query)}
                        className="p-3.5 rounded-2xl bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] hover:border-[var(--accent-primary)] text-start transition-colors cursor-pointer space-y-1 min-h-[60px]"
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

                  {/* Expandable Follow-up Tips */}
                  <div className="text-center">
                    <button
                      type="button"
                      onClick={() => setShowMoreTips((v) => !v)}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--accent-ink)] hover:underline cursor-pointer py-1.5 px-3"
                    >
                      <span>
                        {isAr ? 'جرّب أوامر المتابعة الذكية' : 'See natural follow-up examples'}
                      </span>
                      {showMoreTips ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </button>

                    {showMoreTips && (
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
                  {memory.messages.map((msg) => {
                    const isUser = msg.role === 'user';
                    const isSystem = msg.role === 'system';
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
                                  ? 'تنبيه محلي'
                                  : 'Local Note'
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
                        </div>
                      </div>
                    );
                  })}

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

                      {/* Proposed Actions with Approve, Edit Plan, and Cancel */}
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
                                      {act.resultSummary && (
                                        <p className="text-xs font-medium text-[var(--semantic-success)] flex items-center gap-1.5 pt-1">
                                          <CheckCircle2 className="w-4 h-4 shrink-0" />
                                          <span>{act.resultSummary}</span>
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
                                    {'slideCount' in act.payload && (
                                      <label className="space-y-1">
                                        <span className="text-[11px] text-[var(--text-muted)]">
                                          {isAr ? 'عدد الشرائح' : 'Slide Count'}
                                        </span>
                                        <input
                                          type="number"
                                          min={2}
                                          max={12}
                                          value={Number(act.payload.slideCount || 4)}
                                          onChange={(e) =>
                                            updateActionPayloadField(
                                              act.id,
                                              'slideCount',
                                              Math.max(2, Math.min(12, Number(e.target.value) || 4))
                                            )
                                          }
                                          className="w-full bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
                                        />
                                      </label>
                                    )}
                                    {'translation' in act.payload && (
                                      <label className="space-y-1">
                                        <span className="text-[11px] text-[var(--text-muted)]">
                                          {isAr ? 'الترجمة' : 'Translation'}
                                        </span>
                                        <select
                                          value={String(act.payload.translation || defaultTranslation)}
                                          onChange={(e) =>
                                            updateActionPayloadField(
                                              act.id,
                                              'translation',
                                              e.target.value
                                            )
                                          }
                                          className="w-full bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
                                        >
                                          <option value="SVD">فان دايك (SVD)</option>
                                          <option value="WEB">English (WEB)</option>
                                        </select>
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
                                    {!(
                                      'title' in act.payload ||
                                      'topic' in act.payload ||
                                      'query' in act.payload ||
                                      'verseStart' in act.payload ||
                                      'verseEnd' in act.payload ||
                                      'slideCount' in act.payload ||
                                      'translation' in act.payload ||
                                      'body' in act.payload
                                    ) && (
                                      <p className="sm:col-span-2 text-xs text-[var(--text-muted)]">
                                        {isAr
                                          ? 'هذه الخطوة جاهزة كما هي — يمكنك إلغاء تحديدها إذا لم ترغب في تنفيذها.'
                                          : 'This step is ready as planned — uncheck it if you wish to skip it.'}
                                      </p>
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
                            (a) => a.category === 'delete_files' && a.selected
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
                                  ? 'أؤكد رغبتي في الحذف الدائم لهذا العنصر'
                                  : 'I confirm permanent deletion of the selected item'}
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

                  {/* Legacy Live Mic Suggestions Awaiting Approval */}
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

            {/* Bottom Voice & Multiline Composer Dock */}
            <div className="p-3.5 sm:p-4 border-t border-[var(--border-hairline)] bg-[var(--bg-surface)] rounded-b-2xl space-y-2.5">
              {/* Live Voice Meter / Pipeline Feedback */}
              {(isRecording ||
                voicePhase === 'loading_model' ||
                voicePhase === 'transcribing' ||
                voicePhase === 'recording_completed') && (
                <div className="flex flex-wrap items-center justify-between gap-3 px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] text-xs">
                  <div className="flex items-center gap-2 text-[var(--text-primary)] font-medium">
                    <AudioLines className="w-4 h-4 text-[var(--accent-ink)]" />
                    <span>{friendlyStatusText}</span>
                    {isRecording && (
                      <span className="font-mono-tabular text-[var(--semantic-danger)]">
                        {Math.floor(recordingSeconds / 60)}:
                        {String(recordingSeconds % 60).padStart(2, '0')}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2.5">
                    {isRecording && (
                      <div className="w-32 sm:w-40 h-2 bg-[var(--bg-surface)] rounded-full overflow-hidden border border-[var(--border-hairline)]">
                        <div
                          className="h-full bg-[var(--accent-primary)] transition-all duration-75"
                          style={{ width: `${Math.max(8, Math.round(micLevel * 100))}%` }}
                        />
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={handleCancelStt}
                      className="text-xs font-medium text-[var(--semantic-danger)] hover:underline cursor-pointer px-2 py-1"
                    >
                      {isAr ? 'إلغاء' : 'Cancel'}
                    </button>
                  </div>
                </div>
              )}

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  submitCommand(commandInput);
                }}
                className="flex items-end gap-2"
              >
                <button
                  type="button"
                  data-testid="agent-mic-btn"
                  onClick={handleToggleMic}
                  aria-label={isRecording ? (isAr ? 'إيقاف التسجيل' : 'Stop recording') : isAr ? 'تحدث بالميكروفون' : 'Speak'}
                  className={`inline-flex items-center justify-center gap-2 px-3.5 rounded-2xl text-xs font-semibold transition-colors shrink-0 cursor-pointer min-h-[48px] ${
                    isRecording
                      ? 'bg-[color-mix(in_srgb,var(--semantic-danger)_16%,transparent)] border border-[var(--semantic-danger)] text-[var(--semantic-danger)]'
                      : 'studio-btn-secondary min-w-[48px]'
                  }`}
                >
                  {isRecording ? (
                    <>
                      <MicOff className="w-5 h-5" />
                      <span>{isAr ? 'إيقاف' : 'Stop'}</span>
                    </>
                  ) : (
                    <>
                      <Mic className="w-5 h-5 text-[var(--accent-ink)]" />
                      <span className="hidden sm:inline">{isAr ? 'تحدث' : 'Speak'}</span>
                    </>
                  )}
                </button>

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
                      ? 'اكتب أو اتكلم بطبيعتك... مثلاً "افتح مزمور ٢٣" أو "جهز عظة عن المحبة"'
                      : 'Type or speak naturally... e.g. "Open Psalm 23" or "جهز عظة عن المحبة"'
                  }
                  className="flex-1 min-w-0 resize-none bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] focus:border-[var(--accent-primary)] focus:outline-none rounded-2xl px-4 py-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] leading-relaxed"
                />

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
                  : drawerTab === 'activity'
                  ? isAr
                    ? 'البحث في المكتبة والخطوات'
                    : 'Library Search & Activity'
                  : drawerTab === 'permissions'
                  ? isAr
                    ? 'الأمان والتحكم بالموافقة'
                    : 'Safety & Approvals'
                  : drawerTab === 'models'
                  ? isAr
                    ? 'إعدادات الصوت واللغة'
                    : 'Voice, Language & Offline Setup'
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

            {/* Tab 1: Conversations & Memory */}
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
                              <button
                                type="submit"
                                className="studio-btn-primary px-2.5 py-1.5 text-xs rounded-lg cursor-pointer"
                              >
                                {isAr ? 'حفظ' : 'Save'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setRenamingThreadId(null)}
                                className="studio-btn-secondary px-2.5 py-1.5 text-xs rounded-lg cursor-pointer"
                              >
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
                                  {thr.messages.length} {isAr ? 'رسائل' : 'messages'} ·{' '}
                                  {new Date(thr.updatedAt).toLocaleDateString()}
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
                                  onClick={() =>
                                    setConfirmDeleteThreadId(isConfirmDelete ? null : thr.id)
                                  }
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
                                      deleteThreadInMemory(
                                        prev,
                                        thr.id,
                                        isAr ? 'محادثة جديدة' : 'New Conversation'
                                      )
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

                {/* Clear Entire Memory with Safe Explicit Confirmation */}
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
                            const next = await clearAllAgentMemory(true);
                            setMemory(next);
                            setSessionContext({ recentQueries: [] });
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

            {/* Tab 2: Unified Library Search & Activity */}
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
                        isAr
                          ? 'دور في الآيات، الترانيم، الوسائط، والعروض...'
                          : 'Search Bible, Hymns, Media, Decks...'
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
                      {unifiedSearchRes.totalHits} {isAr ? 'نتيجة' : 'results'} ·{' '}
                      {isAr ? 'الكتاب' : 'Bible'}: {unifiedSearchRes.bySource.bible} ·{' '}
                      {isAr ? 'ترانيم' : 'Hymns'}: {unifiedSearchRes.bySource.hymns} ·{' '}
                      {isAr ? 'وسائط' : 'Media'}: {unifiedSearchRes.bySource.media}
                    </div>
                    {unifiedSearchRes.hits.slice(0, 6).map((h) => (
                      <button
                        key={h.id}
                        type="button"
                        onClick={() => submitCommand(isAr ? `افتح ${h.title}` : `Open ${h.title}`)}
                        className="w-full text-start p-2.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] hover:border-[var(--accent-primary)] text-xs space-y-0.5 cursor-pointer"
                      >
                        <div className="font-semibold text-[var(--accent-ink)]">
                          {h.title}
                        </div>
                        <div className="text-[11px] text-[var(--text-secondary)] line-clamp-2">
                          {h.snippet}
                        </div>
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

            {/* Tab 3: Safety & Permissions */}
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

            {/* Tab 4: Voice, Language & Offline Setup */}
            {drawerTab === 'models' && (
              <div className="space-y-3 max-h-[560px] overflow-y-auto pe-1">
                <div className="p-3 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-hairline)] text-xs text-[var(--text-secondary)]">
                  {isAr ? 'حالة الاستماع:' : 'Voice Engine:'}{' '}
                  <strong className="text-[var(--text-primary)]">{sttDescriptor.label}</strong>
                </div>
                <AgentModelsVoicePanel
                  lang={lang}
                  caps={deviceCaps}
                  sttSettings={sttSettings}
                  whisperCacheMap={whisperCacheMap}
                  voiceCfg={voiceCfg}
                  voiceCaps={voiceCaps}
                  audioDevices={audioDevices}
                  selectedMicId={selectedMicId}
                  onSelectMic={setSelectedMicId}
                  onChangeSttSettings={setSttSettings}
                  onChangeVoiceCfg={setVoiceCfg}
                  onRefreshModels={refreshModelsAndCaps}
                  onNotify={(msg, tone) => pushToast(msg, tone || 'info')}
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
    </div>
  );
};

function resultPayloadSlides(data: unknown): Array<{ title?: string; subtitle?: string; body?: string }> | null {
  if (data && typeof data === 'object' && Array.isArray((data as any).slides)) {
    return (data as any).slides;
  }
  return null;
}
