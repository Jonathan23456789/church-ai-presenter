// © 2026 Jonathan. All Rights Reserved.
import {
  computeLocalSemanticScore,
  normalizeArabicRich,
  parseNaturalAgentIntent,
  type ParsedNaturalQuery,
} from '../shared/arabicNlu';

let workerInstance: Worker | null = null;
let workerFailed = false;

interface PendingResolve {
  resolve: (data: any) => void;
  timer: ReturnType<typeof setTimeout>;
}

const pending = new Map<string, PendingResolve>();

function getWorker(): Worker | null {
  if (workerFailed || typeof Worker === 'undefined') return null;
  if (workerInstance) return workerInstance;
  try {
    workerInstance = new Worker(new URL('./nluWorker.ts', import.meta.url), { type: 'module' });
    workerInstance.onmessage = (ev: MessageEvent<any>) => {
      const { id } = ev.data || {};
      const entry = pending.get(id);
      if (!entry) return;
      clearTimeout(entry.timer);
      pending.delete(id);
      entry.resolve(ev.data);
    };
    workerInstance.onerror = () => {
      workerFailed = true;
      workerInstance = null;
    };
    return workerInstance;
  } catch {
    workerFailed = true;
    return null;
  }
}

export async function analyzeIntentInWorker(query: string): Promise<{
  parsed: ParsedNaturalQuery;
  normalized: string;
  usedWorker: boolean;
}> {
  const w = getWorker();
  if (!w) {
    return {
      parsed: parseNaturalAgentIntent(query),
      normalized: normalizeArabicRich(query),
      usedWorker: false,
    };
  }

  const id = `w_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      resolve({
        parsed: parseNaturalAgentIntent(query),
        normalized: normalizeArabicRich(query),
        usedWorker: false,
      });
    }, 1500);

    pending.set(id, {
      timer,
      resolve: (data) => {
        if (data?.ok && data.parsed) {
          resolve({
            parsed: data.parsed,
            normalized: data.normalized || normalizeArabicRich(query),
            usedWorker: true,
          });
        } else {
          resolve({
            parsed: parseNaturalAgentIntent(query),
            normalized: normalizeArabicRich(query),
            usedWorker: false,
          });
        }
      },
    });

    w.postMessage({ id, type: 'analyze', query });
  });
}

export async function rankTextsInWorker(
  query: string,
  items: Array<{ id: string; text: string }>
): Promise<Array<{ id: string; score: number }>> {
  const w = getWorker();
  if (!w) {
    return items
      .map((i) => ({ id: i.id, score: computeLocalSemanticScore(query, i.text) }))
      .sort((a, b) => b.score - a.score);
  }
  const id = `wr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      resolve(
        items
          .map((i) => ({ id: i.id, score: computeLocalSemanticScore(query, i.text) }))
          .sort((a, b) => b.score - a.score)
      );
    }, 1500);

    pending.set(id, {
      timer,
      resolve: (data) => {
        if (data?.ok && Array.isArray(data.scored)) {
          resolve(data.scored);
        } else {
          resolve(
            items
              .map((i) => ({ id: i.id, score: computeLocalSemanticScore(query, i.text) }))
              .sort((a, b) => b.score - a.score)
          );
        }
      },
    });

    w.postMessage({ id, type: 'rank', query, items });
  });
}
