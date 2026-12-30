// © 2026 Jonathan. All Rights Reserved.
import {
  planAgentTaskV2,
  executeAgentBatchV2,
  getAgentContextSnapshot,
} from './agentV2Service';
import {
  AiProviderError,
  buildCloudPlanShell,
  getCloudProviderAdapter,
  getProviderDescriptor,
  normalizeAiProviderId,
} from './aiProviders';
import {
  recordConversationTurn,
  recordProviderUsage,
  retrieveRelevantMemories,
} from './memoryService';
import { getSetting } from './presentationState';
import type {
  AgentExecutionResult,
  AgentPlan,
  AgentSessionContextPayload,
} from '../src/shared/agentTypes';
import type {
  AgentRoleKey,
  AiProviderId,
  BibleTranslationCode,
} from '../src/shared/types';

export type OrchestratorStreamEvent =
  | { type: 'status'; phase: string; messageAr: string; messageEn: string; providerId: AiProviderId }
  | { type: 'token'; chunk: string }
  | { type: 'plan'; plan: AgentPlan }
  | { type: 'execution'; results: AgentExecutionResult[] }
  | { type: 'error'; error: string; errorAr: string; code: string; providerId: AiProviderId }
  | { type: 'done'; latencyMs: number; providerId: AiProviderId };

export interface OrchestrateAiInput {
  query: string;
  providerId?: AiProviderId | string;
  modelId?: string;
  roleKey?: AgentRoleKey;
  translation?: BibleTranslationCode;
  sessionContext?: AgentSessionContextPayload;
  sessionId?: string;
  allowOnlineHymnSearch?: boolean;
  autoExecuteSafeActions?: boolean;
  signal?: AbortSignal;
  onEvent?: (event: OrchestratorStreamEvent) => void;
}

export interface OrchestrateAiOutput {
  plan: AgentPlan;
  executionResults: AgentExecutionResult[];
  providerId: AiProviderId;
  latencyMs: number;
}

function normalizeRoleKey(raw?: unknown): AgentRoleKey {
  if (raw === 'operator' || raw === 'graphics' || raw === 'viewer') return raw;
  return 'director';
}

function emitTextAsStream(text: string, onEvent?: (ev: OrchestratorStreamEvent) => void) {
  if (!onEvent || !text) return;
  const words = text.split(/(\s+)/);
  let buffer = '';
  for (let i = 0; i < words.length; i++) {
    buffer += words[i];
    if (buffer.length >= 18 || i === words.length - 1) {
      onEvent({ type: 'token', chunk: buffer });
      buffer = '';
    }
  }
}

/**
 * Central AI Orchestrator:
 * - Strictly honors user-selected engine ('offline' by default).
 * - NEVER switches silently between Offline and Cloud providers.
 * - Online hymn search (when explicitly permitted by user) runs ONLY as a discovery tool
 *   and NEVER switches the active AI engine.
 */
export async function orchestrateAiRequest(input: OrchestrateAiInput): Promise<OrchestrateAiOutput> {
  const startedAt = Date.now();
  const query = String(input.query || '').trim();
  if (!query) {
    throw new Error('Query is required');
  }

  const configuredDefaultMode = getSetting('ai_mode', 'offline');
  const providerId: AiProviderId = normalizeAiProviderId(input.providerId ?? configuredDefaultMode);
  const roleKey: AgentRoleKey = normalizeRoleKey(input.roleKey ?? input.sessionContext?.roleKey ?? getSetting('user_role', 'director'));
  const translation: BibleTranslationCode =
    input.translation === 'WEB' || (!input.translation && getSetting('default_translation', 'SVD') === 'WEB')
      ? 'WEB'
      : 'SVD';
  const sessionId = String(input.sessionId || 'default').slice(0, 80);
  const allowOnlineHymnSearch = Boolean(
    input.allowOnlineHymnSearch ?? getSetting('allow_online_hymn_discovery', 'false') === 'true'
  );

  recordConversationTurn({
    sessionId,
    role: 'user',
    providerId,
    modelId: input.modelId || getProviderDescriptor(providerId).defaultModel,
    content: query,
  });

  // =========================================================================
  // STRICT OFFLINE PATH (Default — ZERO outbound LLM API calls)
  // =========================================================================
  if (providerId === 'offline') {
    input.onEvent?.({
      type: 'status',
      phase: 'understanding',
      messageAr: 'جاري التحليل محلياً 100% بدون إنترنت...',
      messageEn: 'Analyzing 100% locally offline...',
      providerId: 'offline',
    });

    const plan = await planAgentTaskV2({
      query,
      translation,
      sessionContext: input.sessionContext,
      sessionId,
      roleKey,
      allowOnlineHymnSearch,
      signal: input.signal,
    });

    let executionResults: AgentExecutionResult[] = [];
    if (!input.signal?.aborted && input.autoExecuteSafeActions !== false) {
      const pending = plan.actions.filter((a) => a.status === 'pending' && a.selected);
      if (pending.length > 0) {
        const batch = await executeAgentBatchV2({
          actions: pending.map((a) => ({
            id: a.id,
            tool: a.tool,
            category: a.category,
            payload: a.payload,
            taskId: plan.taskId,
          })),
          trigger: 'auto',
          roleKey,
        });
        executionResults = batch.results;
        const resultMap = new Map(batch.results.map((r) => [r.actionId, r]));
        plan.actions = plan.actions.map((a) => {
          const hit = resultMap.get(a.id);
          if (!hit) return a;
          return {
            ...a,
            status: hit.status,
            resultSummary: hit.resultSummary,
            error: hit.error,
            undoId: hit.undoId,
            reversible: hit.reversible,
            undoStatus: hit.undoStatus,
            undoReversibility: hit.undoReversibility,
            undoExpiresAt: hit.undoExpiresAt,
            undoScopeLabelAr: hit.undoScopeLabelAr,
            undoScopeLabelEn: hit.undoScopeLabelEn,
            undoUnavailableReasonAr: hit.undoUnavailableReasonAr,
            undoUnavailableReasonEn: hit.undoUnavailableReasonEn,
            executedAt: hit.executedAt,
            durationMs: hit.durationMs,
          };
        });
      }
    }

    const latencyMs = Date.now() - startedAt;
    plan.latencyMs = latencyMs;
    plan.offlineOnly = true;
    plan.providerUsed = 'offline';
    plan.roleUsed = roleKey;

    emitTextAsStream(plan.responseAr, input.onEvent);
    input.onEvent?.({ type: 'plan', plan });
    if (executionResults.length > 0) {
      input.onEvent?.({ type: 'execution', results: executionResults });
    }

    recordConversationTurn({
      sessionId,
      role: 'assistant',
      providerId: 'offline',
      modelId: plan.modelUsed,
      content: plan.responseAr,
      intent: plan.intent,
      metadata: { actionCount: plan.actions.length },
    });
    recordProviderUsage({
      providerId: 'offline',
      modelId: plan.modelUsed,
      latencyMs,
      success: true,
    });

    input.onEvent?.({ type: 'done', latencyMs, providerId: 'offline' });
    return { plan, executionResults, providerId: 'offline', latencyMs };
  }

  // =========================================================================
  // EXPLICIT USER-SELECTED CLOUD PROVIDER PATH (ZERO SILENT FALLBACK)
  // =========================================================================
  const descriptor = getProviderDescriptor(providerId);
  const modelId = input.modelId || getSetting('ai_model', '') || descriptor.defaultModel;

  input.onEvent?.({
    type: 'status',
    phase: 'cloud_calling',
    messageAr: `جاري الاتصال بـ ${descriptor.nameEn} (${modelId})...`,
    messageEn: `Calling ${descriptor.nameEn} (${modelId})...`,
    providerId,
  });

  // Strictly share ONLY memories explicitly flagged shareWithCloud === true
  const sharedMemories = retrieveRelevantMemories(query, {
    limit: 6,
    shareWithCloudOnly: true,
  });

  try {
    const adapter = getCloudProviderAdapter(providerId);
    const cloudOut = await adapter.execute({
      providerId,
      modelId,
      query,
      translation,
      roleKey,
      sharedMemories,
      allowOnlineHymnSearch,
      sessionContext: input.sessionContext,
    });

    const plan = buildCloudPlanShell({
      providerId,
      query,
      roleKey,
      output: cloudOut,
    });
    plan.contextUsed = getAgentContextSnapshot();

    emitTextAsStream(cloudOut.responseText, input.onEvent);
    input.onEvent?.({ type: 'plan', plan });

    recordConversationTurn({
      sessionId,
      role: 'assistant',
      providerId,
      modelId: cloudOut.modelUsed,
      content: cloudOut.responseText,
      intent: plan.intent,
      metadata: { actionCount: plan.actions.length, tokenUsage: cloudOut.tokenUsage },
    });
    recordProviderUsage({
      providerId,
      modelId: cloudOut.modelUsed,
      promptTokens: cloudOut.tokenUsage?.inputTokens,
      completionTokens: cloudOut.tokenUsage?.outputTokens,
      totalTokens: cloudOut.tokenUsage?.totalTokens,
      latencyMs: cloudOut.latencyMs,
      success: true,
    });

    input.onEvent?.({ type: 'done', latencyMs: cloudOut.latencyMs, providerId });
    return {
      plan,
      executionResults: [],
      providerId,
      latencyMs: cloudOut.latencyMs,
    };
  } catch (err) {
    const latencyMs = Date.now() - startedAt;
    const providerErr =
      err instanceof AiProviderError
        ? err
        : new AiProviderError({
            providerId,
            code: 'PROVIDER_ERROR',
            httpStatus: 502,
            messageAr: `تعذر إتمام الطلب عبر ${descriptor.nameEn}: ${(err as Error).message}. لن يتم التحويل التلقائي لمزود آخر.`,
            messageEn: `${descriptor.nameEn} failed: ${(err as Error).message}. No silent fallback was triggered.`,
          });

    recordProviderUsage({
      providerId,
      modelId,
      latencyMs,
      success: false,
      errorMessage: providerErr.messageEn,
    });

    input.onEvent?.({
      type: 'error',
      error: providerErr.messageEn,
      errorAr: providerErr.messageAr,
      code: providerErr.code,
      providerId,
    });
    throw providerErr;
  }
}
