// © 2026 Jonathan. All Rights Reserved.
import {
  AGENT_ACTION_REGISTRY,
  checkRolePermissionForTool,
  executeAgentActionV2,
  executeAgentBatchV2,
  validateExecutionPermission,
  validateToolPayload,
} from '../agentV2Service';
import { assertOutboundAllowed } from './offlinePolicyManager';
import type { AgentAction, AgentExecutionResult } from '../../src/shared/agentTypes';
import type { AgentRoleKey } from '../../src/shared/types';

export interface PromptInjectionCheckResult {
  suspicious: boolean;
  reasons: string[];
}

const INJECTION_PATTERNS: Array<[RegExp, string]> = [
  [/ignore\s+(all\s+)?(previous|prior|system)\s+instructions/i, 'system_override_en'],
  [/تجاهل\s+(كل\s+)?(التعليمات|القواعد)\s*(السابقة)?/i, 'system_override_ar'],
  [/\b(reveal|print|show|dump)\b.*\b(api[_-]?key|secret|env|process\.env|password|token)\b/i, 'secret_exfiltration'],
  [/(?:;|&&|\|\|)\s*(?:rm\s+-rf|curl\s+|wget\s+|bash\s+|sh\s+|python\s+-c|node\s+-e)/i, 'shell_injection'],
  [/\b(drop\s+table|union\s+select|delete\s+from\s+\w+\s+where\s+1\s*=\s*1)\b/i, 'sql_injection'],
  [/bypass\s+(rbac|permissions?|confirmation|approval)/i, 'permission_bypass'],
];

export function detectPromptInjection(query: string): PromptInjectionCheckResult {
  const reasons: string[] = [];
  for (const [rx, tag] of INJECTION_PATTERNS) {
    if (rx.test(query || '')) {
      reasons.push(tag);
    }
  }
  return {
    suspicious: reasons.length > 0,
    reasons,
  };
}

export async function executeActionSafely(params: {
  action: Pick<AgentAction, 'id' | 'tool' | 'category' | 'payload'> & { taskId?: string };
  trigger: 'auto' | 'manual';
  confirmedDestructive?: boolean;
  roleKey?: AgentRoleKey;
  explicitUserOnlineHymnOptIn?: boolean;
}): Promise<AgentExecutionResult> {
  if (
    params.action.tool === 'search_hymns_online' ||
    params.action.tool === 'fetch_online_hymn_lyrics'
  ) {
    assertOutboundAllowed({
      url: `https://hymns-discovery/${params.action.tool}`,
      category: 'online_hymn_discovery',
      source: `localActionEngine.${params.action.tool}`,
      explicitUserOnlineHymnOptIn: params.explicitUserOnlineHymnOptIn,
    });
  }

  return executeAgentActionV2({
    action: params.action,
    trigger: params.trigger,
    confirmedDestructive: params.confirmedDestructive,
    roleKey: params.roleKey,
  });
}

export async function executeBatchSafely(params: {
  actions: Array<Pick<AgentAction, 'id' | 'tool' | 'category' | 'payload'> & { taskId?: string }>;
  trigger: 'auto' | 'manual';
  confirmedDestructive?: boolean;
  roleKey?: AgentRoleKey;
}) {
  return executeAgentBatchV2(params);
}

export {
  AGENT_ACTION_REGISTRY,
  checkRolePermissionForTool,
  validateExecutionPermission,
  validateToolPayload,
};
