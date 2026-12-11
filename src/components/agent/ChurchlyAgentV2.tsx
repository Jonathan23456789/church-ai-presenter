// © 2026 Jonathan. All Rights Reserved.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bot,
  Check,
  CheckSquare,
  Cpu,
  Download,
  Eraser,
  History,
  Layers,
  Loader2,
  Mic,
  MicOff,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Square,
  StopCircle,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  clearAllAgentMemory,
  loadAgentMemory,
  saveAgentMemory,
  type AgentAuditLogEntry,
  type AgentChatMessage,
  type AgentLocalMemoryState,
} from '../../agent/localMemoryManager';
import { analyzeIntentInWorker } from '../../agent/nluWorkerClient';
import { getActiveModelId, inspectDeviceAiCapabilities, listLocalModels } from '../../agent/offlineModelManager';
import {
  cancelActiveSttJob,
  transcribeBlobOffline,
} from '../../agent/offlineSttEngine';
import {
  loadVoiceConfig,
  saveVoiceConfig,
  speakOfflineResponse,
  startLocalMicCapture,
  stopSpeakingResponse,
  type MicCaptureController,
  type VoiceSynthesisConfig,
} from '../../agent/voiceEngine';
import {
  getSttStatusDescriptor,
  getVoicePhaseLabel,
  inspectWhisperCacheForModel,
  loadVoiceSttSettings,
  saveVoiceSttSettings,
  shouldAutoSendTranscript,
} from '../../agent/voiceSttConfig';
import type {
  AgentAction,
  AgentActionStatus,
  AgentActivityStep,
  AgentCandidate,
  AgentContextSnapshot,
  AgentExecutionResult,
  AgentPermissionCategory,
  AgentPermissionConfig,
  AgentPlan,
  PermissionMode,
  SttEngineStatus,
  SttTranscriptionResult,
  VoicePipelinePhase,
  VoiceSttSettings,
} from '../../shared/agentTypes';
import type { BibleTranslationCode, PresentationState, UILanguage } from '../../shared/types';
import { DirectExecutionPanel } from './DirectExecutionPanel';
import { MemoryAuditPanel } from './MemoryAuditPanel';
import { ModelsVoicePanel } from './ModelsVoicePanel';
import { SmartSearchPlansPanel } from './SmartSearchPlansPanel';

interface ChurchlyAgentV2Props {
  lang: UILanguage;
  state?: PresentationState;
  defaultTranslation?: BibleTranslationCode;
}

type AgentTab = 'workspace' | 'permissions' | 'search' | 'models' | 'memory';

interface ActionUiState extends AgentAction {
  undoId?: string;
  lastError?: string;
}

const EGYPTIAN_QUICK_PROMPTS: Array<{ query: string; labelAr: string; labelEn: string }> = [
  { query: 'مرااث ارميه 5', labelAr: 'مرااث ارميه 5 (خطأ إملائي)', labelEn: 'Lam 5 (Typo)' },
  { query: 'افتح المزمور تلاته وعشرين', labelAr: 'المزمور تلاته وعشرين', labelEn: 'Psalm 23 (Dialect)' },
  { query: 'هات الآية اللي بتقول الرب راعي فلا يعوزني شيء', labelAr: 'آية الرب راعي', labelEn: 'Verse Fragment' },
  { query: 'هات الترنيمة اللي بتقول يا رب أنت تعلم', labelAr: 'ترنيمة يا رب أنت تعلم', labelEn: 'Hymn Lyric Lookup' },
  { query: 'جهز اجتماع عن الرجاء', labelAr: 'جهز اجتماع عن الرجاء', labelEn: 'Prepare Service (Hope)' },
  { query: 'اعرض اللي بعده', labelAr: 'اعرض اللي بعده', labelEn: 'Show Next' },
  { query: 'رجع اللي كنت عارضه قبل كده', labelAr: 'رجع العرض السابق', labelEn: 'Restore Previous' },
];

export const ChurchlyAgentV2: React.FC<ChurchlyAgentV2Props> = ({
  lang,
  state,
  defaultTranslation = 'SVD',
}) => {
  const isAr = lang === 'ar';
  const [activeTab, setActiveTab] = useState<AgentTab>('workspace');
  const [query, setQuery] = useState('');
  const [planning, setPlanning] = useState(false);
  const [executingBatch, setExecutingBatch] = useState(false);
  const [permissions, setPermissions] = useState<AgentPermissionConfig | null>(null);
  const [savingPerms, setSavingPerms] = useState(false);
  const [contextSnap, setContextSnap] = useState<AgentContextSnapshot | null>(null);
  const [plan, setPlan] = useState<(Omit<AgentPlan, 'actions'> & { actions: ActionUiState[] }) | null>(null);
  const [activityFeed, setActivityFeed] = useState<AgentActivityStep[]>([]);
  const [bannerError, setBannerError] = useState<string>('');
  const [bannerNotice, setBannerNotice] = useState<string>('');
  const [pendingConfirmAction, setPendingConfirmAction] = useState<ActionUiState | null>(null);
  const [activeModelName, setActiveModelName] = useState<string>('Churchly Local NLU + Semantic SQLite Engine');

  // Memory & Voice states
  const [memory, setMemory] = useState<AgentLocalMemoryState>({
    enabled: true,
    messages: [],
    recentCommands: [],
    auditLogs: [],
    storageBackend: 'indexeddb',
  });
  const [voiceConfig, setVoiceConfig] = useState<VoiceSynthesisConfig>(() => loadVoiceConfig());
  const [sttSettings, setSttSettings] = useState<VoiceSttSettings>(() => loadVoiceSttSettings());
  const [sttStatus, setSttStatus] = useState<SttEngineStatus>('model_not_installed');
  const [voicePhase, setVoicePhase] = useState<VoicePipelinePhase>('idle');
  const [micActive, setMicActive] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [micStatusNote, setMicStatusNote] = useState('');
  const [recordedAudio, setRecordedAudio] = useState<{
    blob: Blob;
    url: string;
    durationSec: number;
  } | null>(null);
  const [transcriptReview, setTranscriptReview] = useState<{
    rawText: string;
    nluKind?: string;
    nluCleanText?: string;
    result: SttTranscriptionResult;
    warnings: string[];
  } | null>(null);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const micRef = useRef<MicCaptureController | null>(null);
  const sttCancelledRef = useRef(false);
  const sttFlightRef = useRef(false);
  const cancelledPlanIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const url = recordedAudio?.url;
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [recordedAudio?.url]);

  const fetchPermissions = useCallback(async () => {
    try {
      const r = await fetch('/api/agent/v2/permissions');
      if (r.ok) setPermissions(await r.json());
    } catch {
      // ignore
    }
  }, []);

  const fetchContext = useCallback(async () => {
    try {
      const r = await fetch('/api/agent/v2/context');
      if (r.ok) setContextSnap(await r.json());
    } catch {
      // ignore
    }
  }, []);

  const refreshSttStatus = useCallback(async (modelIdOverride?: VoiceSttSettings['modelId']) => {
    const caps = await inspectDeviceAiCapabilities();
    if (!caps.wasmSupported || !caps.webWorkerSupported) {
      setSttStatus('unsupported');
      return;
    }
    const targetId = modelIdOverride || sttSettings.modelId;
    const cacheInfo = await inspectWhisperCacheForModel(targetId);
    setSttStatus((prev) => {
      if (prev === 'downloading' || prev === 'loading' || prev === 'transcribing') return prev;
      return cacheInfo.installed ? 'ready' : 'model_not_installed';
    });
  }, [sttSettings.modelId]);

  useEffect(() => {
    fetchPermissions();
    fetchContext();
    loadAgentMemory().then((mem) => setMemory(mem));
    inspectDeviceAiCapabilities().then((caps) => {
      const list = listLocalModels(caps);
      const active = list.find((m) => m.id === getActiveModelId());
      if (active) setActiveModelName(active.name);
    });
    refreshSttStatus();
    return () => {
      micRef.current?.cancel();
      cancelActiveSttJob('COMPONENT_UNMOUNTED');
      stopSpeakingResponse();
    };
  }, [fetchPermissions, fetchContext, refreshSttStatus]);

  // Keep context refreshed whenever live PresentationState syncs over WebSocket
  useEffect(() => {
    if (state) {
      fetchContext();
    }
  }, [state?.syncVersion, fetchContext]);

  const appendMemory = useCallback(
    async (newMessages: AgentChatMessage[], newLogs: AgentAuditLogEntry[], commandStr?: string) => {
      setMemory((prev) => {
        const next: AgentLocalMemoryState = {
          ...prev,
          messages: prev.enabled ? [...prev.messages, ...newMessages].slice(-80) : prev.messages,
          recentCommands:
            prev.enabled && commandStr
              ? [commandStr, ...prev.recentCommands.filter((c) => c !== commandStr)].slice(0, 15)
              : prev.recentCommands,
          auditLogs: [...newLogs, ...prev.auditLogs].slice(0, 120),
        };
        saveAgentMemory(next);
        return next;
      });
    },
    []
  );

  const pushActivity = useCallback((step: AgentActivityStep) => {
    setActivityFeed((prev) => [step, ...prev].slice(0, 30));
  }, []);

  const handleUpdatePermissions = async (patch: {
    directExecution?: boolean;
    modes?: Partial<Record<AgentPermissionCategory, PermissionMode>>;
    preset?: 'safe' | 'assistive' | 'live_assisted';
  }) => {
    setSavingPerms(true);
    setBannerError('');
    try {
      const res = await fetch('/api/agent/v2/permissions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      if (res.ok) {
        const updated = (await res.json()) as AgentPermissionConfig;
        setPermissions(updated);
        setBannerNotice(isAr ? 'تم تحديث سياسة التنفيذ المباشر وحفظها محلياً.' : 'Direct Execution policy saved.');
      }
    } catch {
      setBannerError(isAr ? 'تعذر حفظ الصلاحيات.' : 'Failed to save permissions.');
    } finally {
      setSavingPerms(false);
    }
  };

  const executeSingleAction = useCallback(
    async (
      act: ActionUiState,
      trigger: 'auto' | 'manual',
      confirmedDestructive = false,
      taskIdOverride?: string
    ): Promise<AgentExecutionResult | null> => {
      const taskId = taskIdOverride || plan?.taskId;
      if (taskId && cancelledPlanIdsRef.current.has(taskId)) {
        return null;
      }

      if ((act.category === 'delete_files' || act.requiresConfirmation) && !confirmedDestructive) {
        setPendingConfirmAction(act);
        return null;
      }

      setBannerError('');
      setPlan((prev) =>
        prev
          ? {
              ...prev,
              actions: prev.actions.map((a) => (a.id === act.id ? { ...a, status: 'executing', lastError: undefined } : a)),
            }
          : prev
      );

      pushActivity({
        id: `exec_start_${Date.now()}_${act.id}`,
        phase: 'execute',
        labelAr: `جاري التنفيذ: ${act.titleAr}`,
        labelEn: `Executing: ${act.titleEn}`,
        timestamp: new Date().toISOString(),
        status: 'info',
      });

      try {
        const res = await fetch('/api/agent/v2/execute', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: { id: act.id, tool: act.tool, category: act.category, payload: act.payload, taskId },
            trigger,
            confirmedDestructive,
          }),
        });

        const data = (await res.json()) as AgentExecutionResult;
        if (data.permissions) setPermissions(data.permissions);

        const nextStatus: AgentActionStatus = data.status || (data.success ? 'completed' : 'failed');
        setPlan((prev) =>
          prev
            ? {
                ...prev,
                actions: prev.actions.map((a) =>
                  a.id === act.id
                    ? {
                        ...a,
                        status: nextStatus,
                        resultSummary: data.resultSummary,
                        undoId: data.undoId,
                        lastError: data.error,
                      }
                    : a
                ),
              }
            : prev
        );

        pushActivity({
          id: `exec_done_${Date.now()}_${act.id}`,
          phase: 'execute',
          labelAr: data.resultSummary || act.titleAr,
          labelEn: data.error || data.resultSummary || act.titleEn,
          timestamp: new Date().toISOString(),
          status: data.success ? 'success' : nextStatus === 'awaiting_approval' ? 'warning' : 'error',
        });

        await appendMemory([], [
          {
            id: `log_${Date.now()}_${act.id}`,
            taskId,
            actionId: act.id,
            category: act.category,
            tool: act.tool,
            status: nextStatus,
            summary: data.resultSummary || data.error || act.titleEn,
            trigger,
            timestamp: new Date().toISOString(),
          },
        ]);

        await fetchContext();
        return data;
      } catch (err: any) {
        const msg = err?.message || 'Network/Execution error';
        setPlan((prev) =>
          prev
            ? {
                ...prev,
                actions: prev.actions.map((a) =>
                  a.id === act.id ? { ...a, status: 'failed', lastError: msg } : a
                ),
              }
            : prev
        );
        return null;
      }
    },
    [plan?.taskId, appendMemory, fetchContext, pushActivity]
  );

  const submitQuery = useCallback(
    async (rawText: string) => {
      const q = rawText.trim();
      if (!q || planning) return;

      setPlanning(true);
      setBannerError('');
      setBannerNotice('');
      stopSpeakingResponse();

      const userMsg: AgentChatMessage = {
        id: `msg_u_${Date.now()}`,
        role: 'user',
        text: q,
        timestamp: new Date().toISOString(),
      };

      // Run client Web Worker NLU pre-check (non-blocking)
      const workerAnalysis = await analyzeIntentInWorker(q);
      pushActivity({
        id: `worker_${Date.now()}`,
        phase: 'understand',
        labelAr: `تحليل محلي (${workerAnalysis.usedWorker ? 'Web Worker' : 'Local Thread'}): ${workerAnalysis.parsed.kind}`,
        labelEn: `Local NLU (${workerAnalysis.usedWorker ? 'Web Worker' : 'Main Thread'}): ${workerAnalysis.parsed.kind}`,
        timestamp: new Date().toISOString(),
        status: 'info',
      });

      try {
        const res = await fetch('/api/agent/v2/plan', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ query: q, translation: defaultTranslation }),
        });

        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          setBannerError(errData.error || (isAr ? 'تعذر تحليل الطلب محلياً.' : 'Failed to plan task locally.'));
          setPlanning(false);
          return;
        }

        const planned = (await res.json()) as AgentPlan;
        const uiActions: ActionUiState[] = planned.actions.map((a) => ({ ...a }));
        setPlan({ ...planned, actions: uiActions });
        setActivityFeed((prev) => [...planned.activityFeed.slice().reverse(), ...prev].slice(0, 35));
        if (planned.contextUsed) setContextSnap(planned.contextUsed);

        const replyText = isAr ? planned.responseAr : planned.responseEn;
        const agentMsg: AgentChatMessage = {
          id: `msg_a_${Date.now()}`,
          role: 'agent',
          text: replyText,
          taskId: planned.taskId,
          intent: planned.intent,
          confidence: planned.confidence,
          timestamp: new Date().toISOString(),
        };

        await appendMemory([userMsg, agentMsg], [], q);

        if (voiceConfig.enabled && !voiceConfig.muted) {
          speakOfflineResponse(replyText, lang, voiceConfig, {
            onStart: () => setIsSpeaking(true),
            onEnd: () => setIsSpeaking(false),
            onError: () => setIsSpeaking(false),
          });
        }

        // Autonomous Direct Execution: only runs actions permitted as 'automatic' when master toggle is ON
        const latestPerms = permissions;
        if (latestPerms?.directExecution) {
          for (const act of uiActions) {
            if (cancelledPlanIdsRef.current.has(planned.taskId)) break;
            const mode = latestPerms.modes[act.category];
            if (mode === 'automatic' && !act.requiresConfirmation) {
              await executeSingleAction(act, 'auto', false, planned.taskId);
            }
          }
        }
      } catch (err: any) {
        setBannerError(err?.message || (isAr ? 'حدث خطأ أثناء التنفيذ المحلي.' : 'Local agent error.'));
      } finally {
        setPlanning(false);
      }
    },
    [planning, defaultTranslation, isAr, lang, voiceConfig, permissions, appendMemory, executeSingleAction, pushActivity]
  );

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    const text = query;
    setQuery('');
    await submitQuery(text);
  };

  const handleBatchExecuteSelected = async () => {
    if (!plan || executingBatch) return;
    const selected = plan.actions.filter(
      (a) => a.selected && a.status !== 'completed' && a.permissionModeAtPlan !== 'disabled'
    );
    if (selected.length === 0) return;
    setExecutingBatch(true);
    try {
      for (const act of selected) {
        if (cancelledPlanIdsRef.current.has(plan.taskId)) break;
        if (act.category === 'delete_files' || act.requiresConfirmation) {
          setPendingConfirmAction(act);
          break;
        }
        await executeSingleAction(act, 'manual', false, plan.taskId);
      }
    } finally {
      setExecutingBatch(false);
    }
  };

  const handleUndoAction = async (act: ActionUiState) => {
    if (!act.undoId) return;
    try {
      const res = await fetch('/api/agent/v2/undo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ undoId: act.undoId }),
      });
      if (res.ok) {
        setPlan((prev) =>
          prev
            ? {
                ...prev,
                actions: prev.actions.map((a) =>
                  a.id === act.id
                    ? {
                        ...a,
                        status: 'awaiting_approval',
                        undoId: undefined,
                        resultSummary: isAr ? 'تم التراجع واستعادة الحالة السابقة.' : 'Undone — previous state restored.',
                      }
                    : a
                ),
              }
            : prev
        );
        setBannerNotice(isAr ? `تم التراجع عن: ${act.titleAr}` : `Reverted: ${act.titleEn}`);
        await fetchContext();
      }
    } catch {
      setBannerError(isAr ? 'تعذر التراجع عن هذا الإجراء.' : 'Could not undo action.');
    }
  };

  const handleCancelCurrentTask = async () => {
    if (!plan) return;
    cancelledPlanIdsRef.current.add(plan.taskId);
    await fetch('/api/agent/v2/cancel', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ taskId: plan.taskId }),
    }).catch(() => {});
    setPlan((prev) =>
      prev
        ? {
            ...prev,
            actions: prev.actions.map((a) =>
              a.status === 'completed' ? a : { ...a, status: 'cancelled' }
            ),
          }
        : prev
    );
    setBannerNotice(isAr ? 'تم إلغاء المهمة الحالية.' : 'Current task cancelled.');
  };

  const handleEmergencyStop = async () => {
    if (plan) cancelledPlanIdsRef.current.add(plan.taskId);
    stopSpeakingResponse();
    micRef.current?.cancel();
    cancelActiveSttJob('EMERGENCY_STOP');
    sttCancelledRef.current = true;
    sttFlightRef.current = false;
    setMicActive(false);
    setVoicePhase('idle');
    setExecutingBatch(false);
    setPlanning(false);
    try {
      const res = await fetch('/api/agent/v2/emergency-stop', { method: 'POST' });
      if (res.ok) {
        const d = await res.json();
        if (d.permissions) setPermissions(d.permissions);
      }
    } catch {
      // ignore
    }
    setPlan((prev) =>
      prev
        ? {
            ...prev,
            actions: prev.actions.map((a) => (a.status === 'completed' ? a : { ...a, status: 'cancelled' })),
          }
        : prev
    );
    setBannerNotice(
      isAr
        ? 'تم تفعيل الإيقاف الطارئ: إيقاف التنفيذ المباشر والصوت والفيديو فوراً.'
        : 'Emergency Stop executed: Direct Execution turned OFF, tasks & audio/video stopped.'
    );
    await fetchContext();
  };

  const processRecordedAudioBlob = useCallback(
    async (blob: Blob, durationSec: number, settingsSnapshot?: VoiceSttSettings) => {
      if (sttFlightRef.current) return;
      const cfg = settingsSnapshot || sttSettings;

      setVoicePhase('recording_completed');
      setMicStatusNote('');
      setBannerError('');

      if (!cfg.enabled) {
        setMicStatusNote(
          isAr
            ? `اكتمل التسجيل (${durationSec} ث). التعرف الصوتي الأوفلاين مُعطل حالياً — يمكنك تفعيله من الإعدادات أو الضغط على إعادة التفريغ.`
            : `Recording completed (${durationSec}s). Offline STT is currently OFF — enable it in settings or click Retry Transcription.`
        );
        return;
      }

      const cacheInfo = await inspectWhisperCacheForModel(cfg.modelId);
      if (!cacheInfo.installed) {
        setSttStatus('model_not_installed');
        setVoicePhase('failed');
        setMicStatusNote(
          isAr
            ? `تم حفظ التسجيل محلياً (${durationSec} ث)، لكن نموذج "${cfg.modelId}" غير مثبت بعد. افتح تبويب "النماذج المحلية والصوت" لتحميل النموذج مرة واحدة ثم أعد التفريغ.`
            : `Audio recorded (${durationSec}s), but "${cfg.modelId}" is not installed locally yet. Download it in "Models & Voice" then retry.`
        );
        return;
      }

      sttFlightRef.current = true;
      sttCancelledRef.current = false;
      setSttStatus('loading');
      setVoicePhase('loading_model');

      try {
        const result = await transcribeBlobOffline({
          blob,
          modelId: cfg.modelId,
          language: cfg.language,
          onPhase: (p) => {
            if (sttCancelledRef.current) return;
            if (p === 'decoding' || p === 'loading_model') {
              setSttStatus('loading');
              setVoicePhase('loading_model');
            } else {
              setSttStatus('transcribing');
              setVoicePhase('transcribing');
            }
          },
        });

        if (sttCancelledRef.current) {
          setVoicePhase('idle');
          setSttStatus('ready');
          return;
        }

        const rawText = result.rawText.trim();
        if (!rawText) {
          setSttStatus('completed');
          setVoicePhase('failed');
          setMicStatusNote(
            isAr
              ? 'لم يتم رصد كلام واضح في التسجيل. يمكنك تشغيل الصوت أو إعادة المحاولة أو الكتابة يدوياً.'
              : 'No clear speech detected in the recording. Play back audio, retry, or type manually.'
          );
          return;
        }

        // Preserve raw transcript untouched, run Egyptian Arabic NLU understanding separately
        setVoicePhase('understanding');
        const nluAnalysis = await analyzeIntentInWorker(rawText);
        setTranscriptReview({
          rawText,
          nluKind: nluAnalysis.parsed.kind,
          nluCleanText: nluAnalysis.parsed.cleanSearchText,
          result,
          warnings: result.warnings,
        });
        setQuery(rawText);
        setSttStatus('completed');

        if (shouldAutoSendTranscript(cfg, rawText, { cancelled: sttCancelledRef.current, isAlreadySubmitting: planning })) {
          setVoicePhase('preparing');
          setVoicePhase('sending');
          setVoicePhase('ai_processing');
          setQuery('');
          await submitQuery(rawText);
          setVoicePhase('completed');
          setMicStatusNote(
            isAr
              ? `تم التفريغ أوفلاين (${result.backendUsed.toUpperCase()} · ${result.processingMs}ms) وإرسال الأمر تلقائياً للمساعد.`
              : `Transcribed offline (${result.backendUsed.toUpperCase()} · ${result.processingMs}ms) and auto-sent to AI Agent.`
          );
        } else {
          setVoicePhase('completed');
          setMicStatusNote(
            isAr
              ? `تم تحويل الصوت إلى نص أوفلاين (${result.backendUsed.toUpperCase()} · ${result.processingMs}ms). راجع النص أو عدّله ثم اضغط إرسال.`
              : `Transcribed locally (${result.backendUsed.toUpperCase()} · ${result.processingMs}ms). Review/edit above and press Submit.`
          );
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes('CANCELLED_BY_USER') || msg.includes('EMERGENCY_STOP')) {
          setVoicePhase('idle');
          setSttStatus('ready');
          setMicStatusNote(isAr ? 'تم إلغاء التفريغ الصوتي.' : 'Transcription cancelled.');
        } else if (msg.includes('MODEL_NOT_INSTALLED')) {
          setSttStatus('model_not_installed');
          setVoicePhase('failed');
          setMicStatusNote(
            isAr
              ? 'النموذج غير مثبت محلياً. قم بتحميله من تبويب "النماذج المحلية والصوت".'
              : 'Model not installed locally. Download it from "Models & Voice".'
          );
        } else {
          setSttStatus('failed');
          setVoicePhase('failed');
          setMicStatusNote(
            isAr ? `فشل التعرف الصوتي المحلي: ${msg}` : `Offline transcription failed: ${msg}`
          );
        }
      } finally {
        sttFlightRef.current = false;
      }
    },
    [sttSettings, isAr, planning, submitQuery]
  );

  const handleToggleMic = async () => {
    if (micActive) {
      micRef.current?.stop();
      micRef.current = null;
      setMicActive(false);
      setMicLevel(0);
      return;
    }
    if (sttFlightRef.current) return;

    setMicStatusNote('');
    setBannerError('');
    const ctrl = await startLocalMicCapture({
      onLevel: (lvl) => setMicLevel(lvl),
      onRecordedBlob: (blob, durationSec) => {
        const url = URL.createObjectURL(blob);
        setRecordedAudio({ blob, url, durationSec });
        void processRecordedAudioBlob(blob, durationSec);
      },
      onCancelled: () => {
        setMicActive(false);
        setMicLevel(0);
        setVoicePhase('idle');
        setMicStatusNote(isAr ? 'تم إلغاء التسجيل.' : 'Recording cancelled.');
      },
      onError: (msgAr, msgEn) => {
        setMicActive(false);
        setMicLevel(0);
        setVoicePhase('failed');
        setMicStatusNote(isAr ? msgAr : msgEn);
      },
    });
    if (ctrl) {
      micRef.current = ctrl;
      setMicActive(true);
      setVoicePhase('recording');
    }
  };

  const handleCancelRecording = () => {
    micRef.current?.cancel();
    micRef.current = null;
    setMicActive(false);
    setMicLevel(0);
    setVoicePhase('idle');
  };

  const handleCancelTranscription = () => {
    sttCancelledRef.current = true;
    cancelActiveSttJob('CANCELLED_BY_USER');
    sttFlightRef.current = false;
    setVoicePhase('idle');
    setSttStatus((prev) => (prev === 'transcribing' || prev === 'loading' ? 'ready' : prev));
    setMicStatusNote(isAr ? 'تم إلغاء عملية التفريغ الصوتي.' : 'Offline transcription cancelled.');
  };

  const handleRetryTranscription = () => {
    if (!recordedAudio || sttFlightRef.current) return;
    void processRecordedAudioBlob(recordedAudio.blob, recordedAudio.durationSec);
  };

  const handleClearTranscript = () => {
    setQuery('');
    setTranscriptReview(null);
    setMicStatusNote('');
    if (voicePhase !== 'recording') setVoicePhase('idle');
  };

  const handleCandidateAction = async (cand: AgentCandidate, mode: 'preview' | 'live') => {
    const id = `cand_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
    let tool: AgentAction['tool'] | null = null;
    let category: AgentPermissionCategory = 'open_files';
    let payload: Record<string, any> = {};

    if (cand.kind === 'bible' && cand.refData.bookCode) {
      tool = mode === 'live' ? 'display_bible' : 'open_bible_chapter';
      category = mode === 'live' ? 'display_bible' : 'open_files';
      payload = {
        translation: defaultTranslation,
        bookCode: cand.refData.bookCode,
        chapter: cand.refData.chapter || 1,
        verseStart: cand.refData.verse || cand.refData.verseStart || 1,
        verseEnd: cand.refData.verse || cand.refData.verseEnd || cand.refData.verseStart || 1,
        fullChapter: !cand.refData.verse && !cand.refData.verseStart,
      };
    } else if (cand.kind === 'hymn' && cand.refData.hymnId) {
      tool = mode === 'live' ? 'display_hymn' : 'open_hymn';
      category = mode === 'live' ? 'display_hymns' : 'open_files';
      payload = { hymnId: cand.refData.hymnId };
    } else if (cand.kind === 'media' && cand.refData.mediaId) {
      tool = mode === 'live' ? 'display_media' : 'open_media_item';
      category = mode === 'live' ? 'change_presentation' : 'open_files';
      payload = { mediaId: cand.refData.mediaId, slideIndex: cand.refData.slideIndex || 0 };
    }

    if (!tool) return;
    await executeSingleAction(
      {
        id,
        tool,
        category,
        titleAr: cand.title,
        titleEn: cand.title,
        descriptionAr: cand.title,
        descriptionEn: cand.title,
        payload,
        status: 'pending',
        selected: true,
        permissionModeAtPlan: permissions?.modes[category] || 'approval_required',
      },
      'manual',
      false
    );
  };

  const statusLabel = (s: AgentActionStatus) => {
    const map: Record<AgentActionStatus, { ar: string; en: string; cls: string }> = {
      pending: { ar: 'قيد الانتظار', en: 'Pending', cls: 'bg-[#1C2B50] text-[#AAB4C9]' },
      searching: { ar: 'جاري البحث', en: 'Searching', cls: 'bg-[#1C2B50] text-[#D6B56D]' },
      validating: { ar: 'تحقق الصلاحية', en: 'Validating', cls: 'bg-[#1C2B50] text-[#D6B56D]' },
      awaiting_approval: { ar: 'بانتظار الموافقة', en: 'Awaiting approval', cls: 'bg-[#D6B56D]/20 text-[#D6B56D]' },
      executing: { ar: 'جاري التنفيذ', en: 'Executing', cls: 'bg-[#D6B56D] text-slate-950 font-bold' },
      completed: { ar: 'مكتمل', en: 'Completed', cls: 'bg-[#38B982]/20 text-[#38B982]' },
      failed: { ar: 'فشل', en: 'Failed', cls: 'bg-[#E36B70]/20 text-[#E36B70]' },
      cancelled: { ar: 'ملغي / معطل', en: 'Cancelled', cls: 'bg-[#E36B70]/15 text-[#E36B70]' },
    };
    const item = map[s] || map.pending;
    return { text: isAr ? item.ar : item.en, cls: item.cls };
  };

  return (
    <div className="space-y-5 max-w-6xl mx-auto" data-testid="churchly-assistant-panel">
      {/* Top Command Header */}
      <div className="bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-[#D6B56D]/15 border border-[#D6B56D]/35 flex items-center justify-center text-[#D6B56D] shrink-0">
            <Bot className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-bold text-[#F8F7F2]">
                {isAr ? 'CHURCHLY AI — المساعد المستقل الأوفلاين V2' : 'CHURCHLY AI — Autonomous Offline Agent V2'}
              </h2>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#38B982]/15 border border-[#38B982]/35 text-[11px] font-semibold text-[#38B982]">
                <Cpu className="w-3 h-3" />
                <span>{isAr ? 'محلي 100% · بدون إنترنت' : '100% Offline · Zero Cloud'}</span>
              </span>
            </div>
            <p className="text-xs text-[#AAB4C9] truncate mt-0.5">{activeModelName}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="header-direct-exec-badge"
            onClick={() => handleUpdatePermissions({ directExecution: !permissions?.directExecution })}
            className={`px-3 py-1.5 rounded-lg border text-xs font-bold font-mono-tabular transition-colors ${
              permissions?.directExecution
                ? 'bg-[#38B982]/20 border-[#38B982] text-[#38B982]'
                : 'bg-[#101A38] border-[rgba(214,181,109,0.22)] text-[#AAB4C9] hover:text-[#F8F7F2]'
            }`}
          >
            {isAr
              ? `التنفيذ المباشر: ${permissions?.directExecution ? 'ON' : 'OFF'}`
              : `DIRECT EXECUTION: ${permissions?.directExecution ? 'ON' : 'OFF'}`}
          </button>

          {plan && (
            <button
              type="button"
              data-testid="cancel-task-btn"
              onClick={handleCancelCurrentTask}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1C2B50] hover:bg-[#253866] border border-[rgba(214,181,109,0.2)] text-xs font-medium text-[#F8F7F2]"
            >
              <Square className="w-3 h-3" />
              <span>{isAr ? 'إلغاء المهمة' : 'Cancel Task'}</span>
            </button>
          )}

          <button
            type="button"
            data-testid="emergency-stop-btn"
            onClick={handleEmergencyStop}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#E36B70]/20 hover:bg-[#E36B70]/30 border border-[#E36B70]/50 text-xs font-bold text-[#E36B70]"
          >
            <StopCircle className="w-3.5 h-3.5" />
            <span>{isAr ? 'إيقاف طارئ' : 'Emergency Stop'}</span>
          </button>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-1.5 bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-xl p-1 w-fit">
        {(
          [
            { id: 'workspace', icon: Sparkles, ar: 'مساحة العمل والتنفيذ', en: 'Agent Workspace' },
            { id: 'permissions', icon: ShieldCheck, ar: 'التحكم المباشر (19)', en: 'Direct Execution (19)' },
            { id: 'search', icon: Search, ar: 'البحث الذكي وخطط الخدمة', en: 'Smart Search & Plans' },
            { id: 'models', icon: Cpu, ar: 'النماذج المحلية والصوت', en: 'Models & Voice' },
            { id: 'memory', icon: History, ar: 'الذاكرة وسجل التدقيق', en: 'Memory & Logs' },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              data-testid={`agent-v2-tab-${tab.id}`}
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium transition-colors ${
                active ? 'bg-[#D6B56D] text-slate-950 font-semibold' : 'text-[#AAB4C9] hover:text-[#F8F7F2] hover:bg-[#1C2B50]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{isAr ? tab.ar : tab.en}</span>
            </button>
          );
        })}
      </div>

      {/* Status / Error Feedback */}
      {bannerError && (
        <div
          role="alert"
          className="bg-[#E36B70]/15 border border-[#E36B70]/45 text-[#F8F7F2] rounded-xl px-4 py-3 text-xs flex items-center justify-between gap-2"
        >
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-[#E36B70] shrink-0" />
            <span>{bannerError}</span>
          </div>
          <button type="button" onClick={() => setBannerError('')} className="text-[#AAB4C9] hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {bannerNotice && (
        <div className="bg-[#38B982]/15 border border-[#38B982]/40 text-[#F8F7F2] rounded-xl px-4 py-2.5 text-xs flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Check className="w-4 h-4 text-[#38B982] shrink-0" />
            <span>{bannerNotice}</span>
          </div>
          <button type="button" onClick={() => setBannerNotice('')} className="text-[#AAB4C9] hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* TAB 1: WORKSPACE */}
      {activeTab === 'workspace' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left Column (7/12): Input + Chat + Plan + Candidates */}
          <div className="lg:col-span-7 space-y-4">
            {/* Quick Egyptian Arabic Examples */}
            <div className="bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#D6B56D]">
                  {isAr ? 'أوامر مصرية وعربية سريعة (أوفلاين):' : 'Quick Egyptian Arabic & Bilingual Commands:'}
                </span>
                <span className="text-[11px] text-[#8994AA]">
                  {isAr ? 'ترجمة الكتاب:' : 'Translation:'} {defaultTranslation}
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {EGYPTIAN_QUICK_PROMPTS.map((chip) => (
                  <button
                    key={chip.query}
                    type="button"
                    onClick={() => {
                      setQuery(chip.query);
                      submitQuery(chip.query);
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-[#101A38] hover:bg-[#1C2B50] border border-[rgba(214,181,109,0.18)] text-[11px] text-[#F8F7F2] transition-colors"
                  >
                    {isAr ? chip.labelAr : chip.labelEn}
                  </button>
                ))}
              </div>
            </div>

            {/* Command & Two-Way Voice Input */}
            <form
              onSubmit={handleFormSubmit}
              className="bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-xl p-4 space-y-3"
            >
              <label htmlFor="agent-v2-input" className="sr-only">
                {isAr ? 'اكتب أمرك للمساعد' : 'Enter command for Churchly AI'}
              </label>
              <textarea
                id="agent-v2-input"
                data-testid="agent-v2-query-input"
                dir="auto"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    if (query.trim()) {
                      const text = query;
                      setQuery('');
                      submitQuery(text);
                    }
                  }
                }}
                rows={2}
                placeholder={
                  isAr
                    ? 'اكتب باللهجة المصرية أو الإنجليزية... مثال: "افتح المزمور تلاته وعشرين" أو "جهز اجتماع عن الرجاء"'
                    : 'Type in Egyptian Arabic or English... e.g., "مرااث ارميه 5" or "Prepare service on hope"'
                }
                className="w-full bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg p-3 text-sm text-[#F8F7F2] placeholder:text-[#8994AA] focus:outline-none focus:border-[#D6B56D]"
              />

              {/* Offline STT Quick Status & Auto-Send Bar */}
              {(() => {
                const stDesc = getSttStatusDescriptor(sttStatus, isAr);
                const isBusyStt =
                  voicePhase === 'loading_model' ||
                  voicePhase === 'transcribing' ||
                  voicePhase === 'understanding' ||
                  voicePhase === 'preparing' ||
                  voicePhase === 'sending' ||
                  voicePhase === 'ai_processing';
                return (
                  <div className="flex flex-wrap items-center justify-between gap-2 bg-[#101A38] border border-[rgba(214,181,109,0.16)] rounded-lg px-3 py-2 text-[11px]">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        data-testid="agent-v2-stt-status-badge"
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded font-semibold ${
                          stDesc.tone === 'success'
                            ? 'bg-[#38B982]/15 text-[#38B982]'
                            : stDesc.tone === 'gold'
                            ? 'bg-[#D6B56D]/20 text-[#D6B56D]'
                            : stDesc.tone === 'error'
                            ? 'bg-[#E36B70]/20 text-[#E36B70]'
                            : 'bg-[#1C2B50] text-[#AAB4C9]'
                        }`}
                      >
                        {isBusyStt && <Loader2 className="w-3 h-3 animate-spin" />}
                        <span>{voicePhase !== 'idle' ? getVoicePhaseLabel(voicePhase, isAr) : stDesc.label}</span>
                      </span>
                      <span className="text-[#8994AA] font-mono text-[10px]">
                        {sttSettings.modelId.replace('Xenova/', '')} · {sttSettings.language.toUpperCase()}
                      </span>
                      {sttStatus === 'model_not_installed' && (
                        <button
                          type="button"
                          data-testid="agent-v2-goto-download-stt"
                          onClick={() => setActiveTab('models')}
                          className="inline-flex items-center gap-1 text-[#D6B56D] hover:underline font-semibold"
                        >
                          <Download className="w-3 h-3" />
                          <span>{isAr ? 'تحميل نموذج الصوت' : 'Download STT Model'}</span>
                        </button>
                      )}
                    </div>

                    <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        data-testid="agent-v2-autosend-toggle"
                        checked={sttSettings.autoSend}
                        onChange={(e) => {
                          const next = { ...sttSettings, autoSend: e.target.checked };
                          setSttSettings(next);
                          saveVoiceSttSettings(next);
                        }}
                        className="w-3.5 h-3.5 accent-[#D6B56D]"
                      />
                      <span className="text-[#F8F7F2] font-medium">
                        {isAr ? 'الإرسال التلقائي بعد التعرف على الصوت' : 'Auto Send After Voice Recognition'}
                      </span>
                    </label>
                  </div>
                );
              })()}

              {micActive && (
                <div className="flex items-center gap-3 bg-[#101A38] border border-[#D6B56D]/40 rounded-lg px-3 py-2">
                  <span className="text-[11px] font-semibold text-[#D6B56D]">
                    {isAr ? 'جاري التسجيل محلياً...' : 'Recording locally...'}
                  </span>
                  <div className="flex-1 h-2 bg-[#1C2B50] rounded overflow-hidden">
                    <div
                      className="h-full bg-[#38B982] transition-all duration-75"
                      style={{ width: `${Math.round(micLevel * 100)}%` }}
                    />
                  </div>
                  <button
                    type="button"
                    data-testid="agent-v2-cancel-rec-btn"
                    onClick={handleCancelRecording}
                    className="px-2 py-0.5 rounded bg-[#E36B70]/20 text-[#E36B70] text-[10px] font-semibold"
                  >
                    {isAr ? 'إلغاء التسجيل' : 'Cancel'}
                  </button>
                </div>
              )}

              {(voicePhase === 'loading_model' || voicePhase === 'transcribing') && (
                <div className="flex items-center justify-between gap-3 bg-[#101A38] border border-[#D6B56D]/40 rounded-lg px-3 py-2 text-[11px]">
                  <div className="flex items-center gap-2 text-[#D6B56D] font-semibold">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>{getVoicePhaseLabel(voicePhase, isAr)}</span>
                  </div>
                  <button
                    type="button"
                    data-testid="agent-v2-cancel-stt-btn"
                    onClick={handleCancelTranscription}
                    className="px-2.5 py-1 rounded bg-[#E36B70]/20 text-[#E36B70] text-[10px] font-semibold"
                  >
                    {isAr ? 'إلغاء التفريغ' : 'Cancel Transcription'}
                  </button>
                </div>
              )}

              {micStatusNote && (
                <div
                  data-testid="agent-v2-voice-status-note"
                  className="text-[11px] text-[#AAB4C9] bg-[#101A38] border border-[rgba(214,181,109,0.16)] rounded-lg px-3 py-2"
                >
                  {micStatusNote}
                </div>
              )}

              {/* Recorded Audio Playback + Raw Transcript vs NLU Interpretation Review */}
              {(recordedAudio || transcriptReview) && (
                <div
                  data-testid="agent-v2-transcript-review"
                  className="bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg p-3 space-y-2 text-[11px]"
                >
                  {recordedAudio && (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[#AAB4C9] font-medium">
                        {isAr
                          ? `الصوت المسجل (${recordedAudio.durationSec} ث)`
                          : `Recorded audio (${recordedAudio.durationSec}s)`}
                      </span>
                      <div className="flex flex-wrap items-center gap-2">
                        <audio
                          key={recordedAudio.url}
                          controls
                          src={recordedAudio.url}
                          className="h-7 max-w-xs"
                          data-testid="agent-v2-recorded-audio-player"
                        />
                        {voicePhase !== 'transcribing' && voicePhase !== 'loading_model' && (
                          <button
                            type="button"
                            data-testid="agent-v2-retry-stt-btn"
                            onClick={handleRetryTranscription}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#1C2B50] hover:bg-[#253866] text-[#D6B56D] font-semibold text-[10px]"
                          >
                            <RefreshCw className="w-3 h-3" />
                            <span>{isAr ? 'إعادة التفريغ' : 'Retry Transcription'}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {transcriptReview && (
                    <div className="border-t border-[rgba(214,181,109,0.14)] pt-2 space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[#D6B56D] font-semibold">
                          {isAr ? 'النص المتعرف عليه محلياً (الأصلي):' : 'Raw Offline Transcript:'}
                        </span>
                        <div className="flex items-center gap-2">
                          {typeof transcriptReview.result.confidence === 'number' && (
                            <span className="font-mono-tabular text-[10px] text-[#38B982]">
                              {Math.round(transcriptReview.result.confidence * 100)}%
                            </span>
                          )}
                          <button
                            type="button"
                            data-testid="agent-v2-clear-transcript-btn"
                            onClick={handleClearTranscript}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#1C2B50] hover:bg-[#253866] text-[#AAB4C9] text-[10px]"
                          >
                            <Eraser className="w-3 h-3" />
                            <span>{isAr ? 'مسح' : 'Clear'}</span>
                          </button>
                        </div>
                      </div>
                      <p dir="auto" className="text-xs text-[#F8F7F2] bg-[#141F3D] rounded px-2.5 py-1.5">
                        {transcriptReview.rawText}
                      </p>
                      {transcriptReview.nluKind && (
                        <div className="text-[10px] text-[#8994AA]">
                          {isAr ? 'تفسير الفهم المصري/العربي:' : 'Churchly NLU Interpretation:'}{' '}
                          <span className="font-mono text-[#38B982]">{transcriptReview.nluKind}</span>
                          {transcriptReview.nluCleanText && transcriptReview.nluCleanText !== transcriptReview.rawText
                            ? ` → "${transcriptReview.nluCleanText}"`
                            : ''}
                        </div>
                      )}
                      {transcriptReview.warnings.length > 0 && (
                        <div className="text-[10px] text-[#D6B56D]">
                          {transcriptReview.warnings.join(' · ')}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    data-testid="agent-v2-mic-btn"
                    disabled={voicePhase === 'loading_model' || voicePhase === 'transcribing'}
                    onClick={handleToggleMic}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border disabled:opacity-50 ${
                      micActive
                        ? 'bg-[#E36B70]/20 border-[#E36B70] text-[#E36B70]'
                        : 'bg-[#101A38] border-[rgba(214,181,109,0.18)] text-[#AAB4C9] hover:text-[#F8F7F2]'
                    }`}
                  >
                    {micActive ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5 text-[#D6B56D]" />}
                    <span>
                      {micActive
                        ? isAr
                          ? 'إيقاف وتفريغ'
                          : 'Stop & Transcribe'
                        : isAr
                        ? 'أمر صوتي أوفلاين'
                        : 'Offline Voice'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const next = { ...voiceConfig, muted: !voiceConfig.muted };
                      setVoiceConfig(next);
                      saveVoiceConfig(next);
                      if (next.muted) stopSpeakingResponse();
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#101A38] border border-[rgba(214,181,109,0.18)] text-xs text-[#AAB4C9] hover:text-[#F8F7F2]"
                    title={isAr ? 'تشغيل/كتم النطق الصوتي' : 'Toggle voice output'}
                  >
                    {voiceConfig.muted ? <VolumeX className="w-3.5 h-3.5 text-[#E36B70]" /> : <Volume2 className="w-3.5 h-3.5 text-[#D6B56D]" />}
                    <span>{isSpeaking ? (isAr ? 'يتحدث...' : 'Speaking') : voiceConfig.muted ? (isAr ? 'مكتوم' : 'Muted') : isAr ? 'نطق الرد' : 'Voice Reply'}</span>
                  </button>
                </div>

                <button
                  type="submit"
                  data-testid="agent-v2-submit-btn"
                  disabled={planning || !query.trim()}
                  className="inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-[#D6B56D] hover:bg-[#B8954E] text-slate-950 font-bold text-xs disabled:opacity-40"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{planning ? (isAr ? 'جاري التحليل...' : 'Planning...') : isAr ? 'تحليل وتنفيذ' : 'Analyze & Plan'}</span>
                </button>
              </div>
            </form>

            {/* Recent Conversation Stream (Last 4 messages) */}
            {memory.messages.length > 0 && (
              <div className="bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-xl p-4 space-y-2.5 max-h-56 overflow-y-auto">
                {memory.messages.slice(-4).map((msg) => (
                  <div
                    key={msg.id}
                    className={`rounded-lg px-3.5 py-2.5 text-xs ${
                      msg.role === 'user'
                        ? 'bg-[#1C2B50] text-[#F8F7F2] ms-6'
                        : 'bg-[#101A38] border border-[rgba(214,181,109,0.16)] text-[#F8F7F2] me-6'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[10px] text-[#8994AA] mb-1">
                      <span className="font-semibold text-[#D6B56D]">
                        {msg.role === 'user' ? (isAr ? 'المشغل' : 'Operator') : 'Churchly AI'}
                      </span>
                      {msg.confidence !== undefined && (
                        <span className="font-mono-tabular">
                          {msg.intent} · {Math.round(msg.confidence * 100)}%
                        </span>
                      )}
                    </div>
                    <p dir="auto" className="leading-relaxed whitespace-pre-wrap">{msg.text.replace(/\*\*/g, '')}</p>
                  </div>
                ))}
              </div>
            )}

            {/* Execution Plan & Actions */}
            {plan && (
              <div className="bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-xl p-5 space-y-4" data-testid="agent-v2-plan-card">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-[#D6B56D]">
                      {isAr ? 'خطة التنفيذ المقترحة' : 'Proposed Execution Plan'}
                    </h3>
                    <p className="text-xs text-[#AAB4C9] mt-0.5">
                      {(isAr ? plan.responseAr : plan.responseEn).replace(/\*\*/g, '')}
                    </p>
                  </div>
                  {plan.actions.some((a) => a.selected && a.status !== 'completed' && a.permissionModeAtPlan !== 'disabled') && (
                    <button
                      type="button"
                      data-testid="execute-selected-btn"
                      disabled={executingBatch}
                      onClick={handleBatchExecuteSelected}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#D6B56D] hover:bg-[#B8954E] text-slate-950 font-bold text-xs disabled:opacity-50"
                    >
                      <CheckSquare className="w-3.5 h-3.5" />
                      <span>
                        {executingBatch
                          ? isAr
                            ? 'جاري التنفيذ...'
                            : 'Running...'
                          : isAr
                          ? 'تنفيذ المحدد'
                          : 'Execute Selected'}
                      </span>
                    </button>
                  )}
                </div>

                {plan.warnings.length > 0 && (
                  <div className="bg-[#E36B70]/10 border border-[#E36B70]/35 rounded-lg p-3 text-xs text-[#E36B70] space-y-1">
                    {plan.warnings.map((w, i) => (
                      <div key={i}>{w}</div>
                    ))}
                  </div>
                )}

                {plan.actions.length === 0 ? (
                  <div className="p-4 rounded-lg bg-[#101A38] border border-[rgba(214,181,109,0.14)] text-xs text-[#AAB4C9]">
                    {isAr
                      ? 'لم يتم توليد خطوات تنفيذية تلقائية — راجع النتيجة أعلاه (لم يتم اختلاق أي نصوص غير موجودة).'
                      : 'No executable actions proposed — review the factual response above (no unverified content fabricated).'}
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {plan.actions.map((act) => {
                      const badge = statusLabel(act.status);
                      const isDisabledByPolicy =
                        permissions?.modes[act.category] === 'disabled' || act.permissionModeAtPlan === 'disabled';

                      return (
                        <div
                          key={act.id}
                          data-testid={`agent-action-row-${act.id}`}
                          className="bg-[#101A38] border border-[rgba(214,181,109,0.18)] rounded-lg p-3.5 space-y-2"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="flex items-start gap-2.5 min-w-0 flex-1">
                              <input
                                type="checkbox"
                                checked={act.selected}
                                disabled={isDisabledByPolicy || act.status === 'completed'}
                                onChange={(e) =>
                                  setPlan((prev) =>
                                    prev
                                      ? {
                                          ...prev,
                                          actions: prev.actions.map((x) =>
                                            x.id === act.id ? { ...x, selected: e.target.checked } : x
                                          ),
                                        }
                                      : prev
                                  )
                                }
                                className="mt-1 w-4 h-4 accent-[#D6B56D]"
                              />
                              <div className="min-w-0 space-y-0.5">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="text-xs font-bold text-[#F8F7F2]">
                                    {isAr ? act.titleAr : act.titleEn}
                                  </span>
                                  <span className={`px-2 py-0.5 rounded text-[10px] font-semibold ${badge.cls}`}>
                                    {badge.text}
                                  </span>
                                  <span className="text-[10px] font-mono-tabular text-[#8994AA]">
                                    {Math.round((act.confidence ?? 0) * 100)}%
                                  </span>
                                </div>
                                <div className="text-[11px] text-[#AAB4C9]">
                                  {isAr ? act.descriptionAr : act.descriptionEn} ·{' '}
                                  <span className="font-mono text-[#D6B56D]">{act.category}</span>
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              {act.status === 'completed' && act.undoId && (
                                <button
                                  type="button"
                                  data-testid={`undo-action-${act.id}`}
                                  onClick={() => handleUndoAction(act)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-[#1C2B50] hover:bg-[#253866] text-[#F8F7F2] text-xs font-medium"
                                >
                                  <RotateCcw className="w-3 h-3" />
                                  <span>{isAr ? 'تراجع' : 'Undo'}</span>
                                </button>
                              )}

                              {act.status !== 'completed' && (
                                <button
                                  type="button"
                                  data-testid={`execute-action-${act.id}`}
                                  disabled={isDisabledByPolicy || act.status === 'executing'}
                                  onClick={() => executeSingleAction(act, 'manual', false, plan.taskId)}
                                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-bold transition-colors ${
                                    isDisabledByPolicy
                                      ? 'bg-[#1C2B50] text-[#8994AA] cursor-not-allowed'
                                      : 'bg-[#D6B56D] hover:bg-[#B8954E] text-slate-950'
                                  }`}
                                >
                                  <Play className="w-3 h-3" />
                                  <span>
                                    {isDisabledByPolicy
                                      ? isAr
                                        ? 'معطل'
                                        : 'Disabled'
                                      : act.status === 'failed'
                                      ? isAr
                                        ? 'إعادة المحاولة'
                                        : 'Retry'
                                      : isAr
                                      ? 'تنفيذ'
                                      : 'Execute'}
                                  </span>
                                </button>
                              )}
                            </div>
                          </div>

                          {act.resultSummary && (
                            <div
                              className={`text-[11px] px-2.5 py-1.5 rounded ${
                                act.status === 'completed'
                                  ? 'bg-[#38B982]/10 text-[#38B982]'
                                  : 'bg-[#E36B70]/10 text-[#E36B70]'
                              }`}
                            >
                              {act.resultSummary}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Ranked Candidates Switcher */}
                {plan.candidates.length > 0 && (
                  <div className="pt-3 border-t border-[rgba(214,181,109,0.14)] space-y-2">
                    <div className="text-[11px] font-bold text-[#AAB4C9]">
                      {isAr ? 'المرشحات والنتائج المرتبطة:' : 'Ranked Candidates:'}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {plan.candidates.slice(0, 4).map((cand) => (
                        <div
                          key={cand.id}
                          className="bg-[#101A38] border border-[rgba(214,181,109,0.16)] rounded-lg p-2.5 flex flex-col justify-between gap-2"
                        >
                          <div>
                            <div className="flex items-center justify-between gap-2 text-xs font-semibold text-[#F8F7F2]">
                              <span className="truncate">{cand.title}</span>
                              <span className="font-mono-tabular text-[10px] text-[#38B982]">
                                {Math.round(cand.confidence * 100)}%
                              </span>
                            </div>
                            {cand.subtitle && <div className="text-[10px] text-[#8994AA] truncate">{cand.subtitle}</div>}
                            {cand.snippet && <div className="text-[11px] text-[#AAB4C9] line-clamp-2 mt-1">{cand.snippet}</div>}
                          </div>

                          {(cand.kind === 'bible' || cand.kind === 'hymn' || cand.kind === 'media') && (
                            <div className="flex gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleCandidateAction(cand, 'preview')}
                                className="flex-1 py-1 rounded bg-[#1C2B50] hover:bg-[#253866] text-[#F8F7F2] text-[10px] font-medium"
                              >
                                {isAr ? 'معاينة' : 'Preview'}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleCandidateAction(cand, 'live')}
                                className="flex-1 py-1 rounded bg-[#D6B56D] hover:bg-[#B8954E] text-slate-950 text-[10px] font-bold"
                              >
                                {isAr ? 'عرض مباشر' : 'Go Live'}
                              </button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Right Column (5/12): Live Context Awareness Card + Activity Feed */}
          <div className="lg:col-span-5 space-y-4">
            {/* Context Card */}
            <div className="bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-xl p-5 space-y-3" data-testid="agent-v2-context-card">
              <div className="flex items-center gap-2">
                <Layers className="w-4 h-4 text-[#D6B56D]" />
                <h3 className="text-sm font-bold text-[#F8F7F2]">
                  {isAr ? 'سياق العرض المباشر الحالي' : 'Live Presentation Context'}
                </h3>
              </div>

              <div className="grid grid-cols-1 gap-2.5 text-xs">
                <div className="bg-[#101A38] border border-[rgba(214,181,109,0.16)] rounded-lg p-3 flex items-center justify-between gap-2">
                  <div>
                    <div className="text-[10px] text-[#8994AA] uppercase">{isAr ? 'الشاشة المباشرة LIVE' : 'LIVE SLIDE'}</div>
                    <div className="font-semibold text-[#F8F7F2] mt-0.5">
                      {state?.activeTitle || contextSnap?.activeTitle || 'Churchly'}
                    </div>
                  </div>
                  <span className="font-mono-tabular text-xs font-semibold text-[#D6B56D]">
                    {(state ? state.currentSlideIndex : contextSnap?.currentSlideIndex || 0) + 1}/
                    {state ? state.slides.length : contextSnap?.totalSlides || 1}
                  </span>
                </div>

                <div className="bg-[#101A38] border border-[rgba(214,181,109,0.16)] rounded-lg p-3 flex items-center justify-between gap-2">
                  <div>
                    <div className="text-[10px] text-[#8994AA] uppercase">{isAr ? 'شاشة المعاينة PREVIEW' : 'OPERATOR PREVIEW'}</div>
                    <div className="font-medium text-[#AAB4C9] mt-0.5">
                      {state?.preview?.activeTitle || contextSnap?.previewTitle || (isAr ? 'فارغة' : 'Empty')}
                    </div>
                  </div>
                  <span className="font-mono-tabular text-xs text-[#AAB4C9]">
                    {state?.preview?.slides.length ?? contextSnap?.previewSlideCount ?? 0}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div className="bg-[#101A38] border border-[rgba(214,181,109,0.16)] rounded-lg p-3">
                    <div className="text-[10px] text-[#8994AA]">{isAr ? 'قائمة الاجتماع' : 'Service Playlist'}</div>
                    <div className="font-mono-tabular font-bold text-[#F8F7F2] mt-0.5">
                      {state?.servicePlaylist.length ?? contextSnap?.playlistCount ?? 0} {isAr ? 'عنصر' : 'cues'}
                    </div>
                  </div>
                  <div className="bg-[#101A38] border border-[rgba(214,181,109,0.16)] rounded-lg p-3">
                    <div className="text-[10px] text-[#8994AA]">{isAr ? 'العرض السابق' : 'Previous Item'}</div>
                    <div className="font-medium text-[#AAB4C9] truncate mt-0.5">
                      {contextSnap?.previousPresentationTitle || (isAr ? 'لا يوجد' : 'None yet')}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Live Activity Feed */}
            <div className="bg-[#141F3D] border border-[rgba(214,181,109,0.18)] rounded-xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Activity className="w-4 h-4 text-[#D6B56D]" />
                  <h3 className="text-sm font-bold text-[#F8F7F2]">
                    {isAr ? 'مسار التفكير والتنفيذ المباشر' : 'Live Activity Feed'}
                  </h3>
                </div>
                {activityFeed.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setActivityFeed([])}
                    className="text-[11px] text-[#8994AA] hover:text-[#F8F7F2]"
                  >
                    {isAr ? 'مسح' : 'Clear'}
                  </button>
                )}
              </div>

              {activityFeed.length === 0 ? (
                <div className="p-6 text-center text-xs text-[#8994AA] bg-[#101A38] rounded-lg border border-[rgba(214,181,109,0.14)]">
                  {isAr
                    ? 'ستظهر خطوات الفهم والبحث والتحقق والتنفيذ هنا لحظياً.'
                    : 'Understanding, search, permission validation, and execution steps appear here live.'}
                </div>
              ) : (
                <div className="space-y-2 max-h-72 overflow-y-auto pe-1">
                  {activityFeed.map((step) => (
                    <div
                      key={step.id}
                      className="bg-[#101A38] border border-[rgba(214,181,109,0.14)] rounded-lg px-3 py-2 text-xs flex items-start justify-between gap-2"
                    >
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[10px] font-mono uppercase text-[#D6B56D]">{step.phase}</span>
                          <span
                            className={`font-medium ${
                              step.status === 'success'
                                ? 'text-[#38B982]'
                                : step.status === 'error'
                                ? 'text-[#E36B70]'
                                : step.status === 'warning'
                                ? 'text-[#D6B56D]'
                                : 'text-[#F8F7F2]'
                            }`}
                          >
                            {isAr ? step.labelAr : step.labelEn}
                          </span>
                        </div>
                        {(step.detailAr || step.detailEn) && (
                          <div className="text-[11px] text-[#8994AA]">{isAr ? step.detailAr : step.detailEn}</div>
                        )}
                      </div>
                      <span className="text-[10px] font-mono-tabular text-[#8994AA] shrink-0">
                        {new Date(step.timestamp).toLocaleTimeString()}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: DIRECT EXECUTION (19 CATEGORIES) */}
      {activeTab === 'permissions' && permissions && (
        <DirectExecutionPanel
          lang={lang}
          permissions={permissions}
          saving={savingPerms}
          onUpdate={handleUpdatePermissions}
        />
      )}

      {/* TAB 3: UNIFIED SMART SEARCH & SERVICE PLANS */}
      {activeTab === 'search' && (
        <SmartSearchPlansPanel
          lang={lang}
          translation={defaultTranslation}
          presentationState={state || null}
          onExecuteQuickAction={async (act) => {
            await executeSingleAction(
              {
                ...act,
                titleAr: act.tool,
                titleEn: act.tool,
                descriptionAr: act.tool,
                descriptionEn: act.tool,
                status: 'pending',
                selected: true,
                permissionModeAtPlan: permissions?.modes[act.category] || 'approval_required',
              },
              'manual',
              false
            );
          }}
          onRefreshState={fetchContext}
        />
      )}

      {/* TAB 4: OFFLINE MODELS & TWO-WAY VOICE */}
      {activeTab === 'models' && (
        <ModelsVoicePanel
          lang={lang}
          voiceConfig={voiceConfig}
          onChangeVoiceConfig={(next) => {
            setVoiceConfig(next);
            saveVoiceConfig(next);
          }}
          sttSettings={sttSettings}
          onChangeSttSettings={(next) => {
            setSttSettings(next);
            saveVoiceSttSettings(next);
            refreshSttStatus(next.modelId);
          }}
          onSttStatusChanged={(nextStatus) => setSttStatus(nextStatus)}
          onUseRecognizedText={(text, autoSendNow) => {
            setQuery(text);
            setActiveTab('workspace');
            if (autoSendNow && text.trim()) {
              setQuery('');
              void submitQuery(text);
            }
          }}
          onModelChanged={(name) => setActiveModelName(name)}
        />
      )}

      {/* TAB 5: MEMORY & AUDIT LOGS */}
      {activeTab === 'memory' && (
        <MemoryAuditPanel
          lang={lang}
          memory={memory}
          onToggleMemory={async (enabled) => {
            const next = { ...memory, enabled };
            setMemory(next);
            await saveAgentMemory(next);
          }}
          onClearMemory={async () => {
            const cleared = await clearAllAgentMemory(true);
            setMemory(cleared);
            setBannerNotice(isAr ? 'تم مسح الذاكرة وسجل التدقيق المحلي.' : 'Local memory & audit log cleared.');
          }}
        />
      )}

      {/* Destructive Action Explicit Confirmation Modal */}
      {pendingConfirmAction && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          data-testid="destructive-confirm-modal"
        >
          <div className="w-full max-w-md bg-[#141F3D] border border-[#E36B70]/50 rounded-xl p-5 space-y-4">
            <div className="flex items-center gap-2.5 text-[#E36B70]">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <h3 className="text-sm font-bold">
                {isAr ? 'تأكيد صريح مطلوب لإجراء حذف' : 'Explicit Confirmation Required'}
              </h3>
            </div>
            <p className="text-xs text-[#F8F7F2] leading-relaxed">
              {isAr ? pendingConfirmAction.titleAr : pendingConfirmAction.titleEn}
              <br />
              <span className="text-[#AAB4C9]">
                {isAr
                  ? 'هذا الإجراء يقوم بحذف ملف فعلي ولا يمكن التراجع عنه تلقائياً. هل تريد المتابعة؟'
                  : 'This action permanently deletes a file and cannot be undone. Proceed?'}
              </span>
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingConfirmAction(null)}
                className="px-4 py-2 rounded-lg bg-[#101A38] border border-[rgba(214,181,109,0.2)] text-xs text-[#AAB4C9]"
              >
                {isAr ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="button"
                data-testid="confirm-destructive-btn"
                onClick={async () => {
                  const target = pendingConfirmAction;
                  setPendingConfirmAction(null);
                  await executeSingleAction(target, 'manual', true, plan?.taskId);
                }}
                className="px-4 py-2 rounded-lg bg-[#E36B70] text-slate-950 font-bold text-xs"
              >
                {isAr ? 'تأكيد الحذف نهائياً' : 'Confirm Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
