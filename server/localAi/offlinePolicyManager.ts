// © 2026 Jonathan. All Rights Reserved.
import { getDb } from '../db';
import { getSetting } from '../presentationState';
import type { AiProviderId } from '../../src/shared/types';

function normalizeAiProviderIdLocal(raw?: unknown): AiProviderId {
  const val = String(raw || 'offline').trim().toLowerCase();
  if (val === 'gemini' || val === 'openai' || val === 'anthropic' || val === 'copilot') {
    return val;
  }
  return 'offline';
}

export type OutboundRequestCategory =
  | 'cloud_llm'
  | 'cloud_stt'
  | 'cloud_translation'
  | 'online_hymn_discovery'
  | 'local_loopback_llm'
  | 'external_fetch';

export interface OfflinePolicyLogRecord {
  id: number;
  aiMode: string;
  category: OutboundRequestCategory;
  targetUrl: string;
  source: string;
  allowed: boolean;
  reason: string;
  createdAt: string;
}

export class OfflinePolicyViolationError extends Error {
  public readonly category: OutboundRequestCategory;
  public readonly targetUrl: string;
  public readonly code = 'OFFLINE_POLICY_BLOCKED';
  public readonly messageAr: string;
  public readonly messageEn: string;

  constructor(params: {
    category: OutboundRequestCategory;
    targetUrl: string;
    messageAr: string;
    messageEn: string;
  }) {
    super(params.messageEn);
    this.name = 'OfflinePolicyViolationError';
    this.category = params.category;
    this.targetUrl = params.targetUrl;
    this.messageAr = params.messageAr;
    this.messageEn = params.messageEn;
  }
}

export function sanitizeUrlForLog(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    return `${parsed.protocol}//${parsed.host}${parsed.pathname}`;
  } catch {
    return String(rawUrl || '').replace(/([?&](?:key|token|secret|api_key|apiKey|password)=)[^&]*/gi, '$1[REDACTED]').slice(0, 220);
  }
}

export function isLoopbackUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.toLowerCase();
    return host === '127.0.0.1' || host === 'localhost' || host === '::1' || host === '[::1]';
  } catch {
    return false;
  }
}

export function getActiveAiMode(): AiProviderId {
  return normalizeAiProviderIdLocal(getSetting('ai_mode', 'offline'));
}

export function isStrictOfflinePolicyActive(explicitMode?: AiProviderId | string): boolean {
  const mode = explicitMode ? normalizeAiProviderIdLocal(explicitMode) : getActiveAiMode();
  return mode === 'offline';
}

function recordPolicyEvent(input: {
  aiMode: string;
  category: OutboundRequestCategory;
  targetUrl: string;
  source: string;
  allowed: boolean;
  reason: string;
}): void {
  try {
    const db = getDb();
    db.prepare(
      `INSERT INTO ai_offline_policy_logs (ai_mode, category, target_url, source, allowed, reason)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(
      input.aiMode.slice(0, 32),
      input.category,
      sanitizeUrlForLog(input.targetUrl).slice(0, 300),
      input.source.slice(0, 100),
      input.allowed ? 1 : 0,
      input.reason.slice(0, 400)
    );
  } catch {
    // Non-fatal if DB unavailable during shutdown
  }
}

/**
 * Enforces Offline-First Policy at the backend service boundary.
 * - When ai_mode === 'offline' (the default), NO outbound cloud LLM, STT, translation,
 *   or unapproved internet calls are permitted.
 * - Loopback local runtime calls (127.0.0.1 / localhost) are permitted ONLY for 'local_loopback_llm'.
 * - Online Hymn Discovery calls are permitted ONLY when explicitly permitted by user toggle AND
 *   explicitly requested as an online discovery action (never automatically in offline NLU).
 */
export function assertOutboundAllowed(params: {
  url: string;
  category: OutboundRequestCategory;
  source: string;
  aiModeOverride?: AiProviderId | string;
  explicitUserOnlineHymnOptIn?: boolean;
}): void {
  const aiMode = params.aiModeOverride ? normalizeAiProviderIdLocal(params.aiModeOverride) : getActiveAiMode();
  const cleanUrl = sanitizeUrlForLog(params.url);

  if (params.category === 'local_loopback_llm') {
    if (isLoopbackUrl(params.url)) {
      return;
    }
    const reason = `Rejected non-loopback local runtime URL: ${cleanUrl}`;
    recordPolicyEvent({
      aiMode,
      category: params.category,
      targetUrl: cleanUrl,
      source: params.source,
      allowed: false,
      reason,
    });
    throw new OfflinePolicyViolationError({
      category: params.category,
      targetUrl: cleanUrl,
      messageAr: 'عنوان نموذج الذكاء المحلي يجب أن يكون على الجهاز نفسه (localhost / 127.0.0.1) فقط.',
      messageEn: reason,
    });
  }

  if (aiMode === 'offline') {
    if (params.category === 'online_hymn_discovery') {
      const globalOptIn = getSetting('allow_online_hymn_discovery', 'false') === 'true';
      if (params.explicitUserOnlineHymnOptIn && globalOptIn) {
        recordPolicyEvent({
          aiMode,
          category: params.category,
          targetUrl: cleanUrl,
          source: params.source,
          allowed: true,
          reason: 'Explicitly user-triggered online hymn discovery with global opt-in enabled',
        });
        return;
      }
      const reason = 'Blocked automatic or unauthorized online hymn search while Offline Mode is active';
      recordPolicyEvent({
        aiMode,
        category: params.category,
        targetUrl: cleanUrl,
        source: params.source,
        allowed: false,
        reason,
      });
      throw new OfflinePolicyViolationError({
        category: params.category,
        targetUrl: cleanUrl,
        messageAr: 'البحث عبر الإنترنت معطّل في وضع الأوفلاين. استخدم المكتبة المحلية أو فعّل البحث الخارجي يدوياً.',
        messageEn: reason,
      });
    }

    const reason = `Blocked outbound ${params.category} request (${cleanUrl}) because Offline Mode is active`;
    recordPolicyEvent({
      aiMode,
      category: params.category,
      targetUrl: cleanUrl,
      source: params.source,
      allowed: false,
      reason,
    });
    throw new OfflinePolicyViolationError({
      category: params.category,
      targetUrl: cleanUrl,
      messageAr: 'تم حظر الاتصال الخارجي تلقائياً لأن المساعد يعمل في الوضع المحلي (Offline-First) بدون إنترنت.',
      messageEn: reason,
    });
  }
}

export function listOfflinePolicyLogs(limit = 30): OfflinePolicyLogRecord[] {
  const db = getDb();
  const safeLimit = Math.max(1, Math.min(200, Number(limit) || 30));
  const rows = db
    .prepare('SELECT * FROM ai_offline_policy_logs ORDER BY id DESC LIMIT ?')
    .all(safeLimit) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: Number(r.id),
    aiMode: String(r.ai_mode || 'offline'),
    category: String(r.category || 'external_fetch') as OutboundRequestCategory,
    targetUrl: String(r.target_url || ''),
    source: String(r.source || ''),
    allowed: Boolean(Number(r.allowed || 0)),
    reason: String(r.reason || ''),
    createdAt: String(r.created_at || ''),
  }));
}

export function getOfflinePolicySummary() {
  const db = getDb();
  const counts = db
    .prepare(
      `SELECT
         SUM(CASE WHEN allowed = 0 THEN 1 ELSE 0 END) AS blockedCount,
         SUM(CASE WHEN allowed = 1 THEN 1 ELSE 0 END) AS allowedCount,
         MAX(CASE WHEN allowed = 0 THEN created_at ELSE NULL END) AS lastBlockedAt
       FROM ai_offline_policy_logs`
    )
    .get() as { blockedCount?: number; allowedCount?: number; lastBlockedAt?: string | null } | undefined;

  const aiMode = getActiveAiMode();
  return {
    aiMode,
    strictOfflineActive: aiMode === 'offline',
    allowOnlineHymnDiscovery: getSetting('allow_online_hymn_discovery', 'false') === 'true',
    blockedCount: Number(counts?.blockedCount || 0),
    allowedCount: Number(counts?.allowedCount || 0),
    lastBlockedAt: counts?.lastBlockedAt || null,
    recentLogs: listOfflinePolicyLogs(15),
  };
}
