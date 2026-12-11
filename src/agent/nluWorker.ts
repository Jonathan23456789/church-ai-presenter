// © 2026 Jonathan. All Rights Reserved.
import {
  computeLocalSemanticScore,
  normalizeArabicRich,
  parseNaturalAgentIntent,
} from '../shared/arabicNlu';

export interface WorkerAnalyzeRequest {
  id: string;
  type: 'analyze';
  query: string;
}

export interface WorkerRankRequest {
  id: string;
  type: 'rank';
  query: string;
  items: Array<{ id: string; text: string }>;
}

type WorkerRequest = WorkerAnalyzeRequest | WorkerRankRequest;

self.onmessage = (ev: MessageEvent<WorkerRequest>) => {
  const msg = ev.data;
  try {
    if (msg.type === 'analyze') {
      const parsed = parseNaturalAgentIntent(msg.query);
      self.postMessage({
        id: msg.id,
        ok: true,
        parsed,
        normalized: normalizeArabicRich(msg.query),
      });
    } else if (msg.type === 'rank') {
      const scored = msg.items
        .map((item) => ({
          id: item.id,
          score: computeLocalSemanticScore(msg.query, item.text),
        }))
        .sort((a, b) => b.score - a.score);
      self.postMessage({
        id: msg.id,
        ok: true,
        scored,
      });
    }
  } catch (err: any) {
    self.postMessage({
      id: msg.id,
      ok: false,
      error: err?.message || 'Worker error',
    });
  }
};
