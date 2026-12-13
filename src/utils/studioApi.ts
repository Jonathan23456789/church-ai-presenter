// © 2026 Jonathan. All Rights Reserved.
import type { BroadcastRoleKey } from '../shared/studioTypes';

export interface StudioActorSession {
  role: BroadcastRoleKey;
  actorName: string;
  pin?: string;
}

const DEFAULT_ACTOR_KEY = 'churchly_studio_actor_v1';

export function loadSavedStudioActor(): StudioActorSession {
  try {
    const raw = localStorage.getItem(DEFAULT_ACTOR_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<StudioActorSession>;
      if (
        parsed.role === 'director' ||
        parsed.role === 'operator' ||
        parsed.role === 'graphics' ||
        parsed.role === 'viewer'
      ) {
        return {
          role: parsed.role,
          actorName: String(parsed.actorName || 'Church Studio Operator'),
          pin: parsed.pin ? String(parsed.pin) : undefined,
        };
      }
    }
  } catch {
    // ignore storage read error
  }
  return { role: 'director', actorName: 'Broadcast Director' };
}

export function saveStudioActor(actor: StudioActorSession): void {
  try {
    localStorage.setItem(DEFAULT_ACTOR_KEY, JSON.stringify(actor));
  } catch {
    // ignore storage write error
  }
}

export async function studioFetch<T = unknown>(
  url: string,
  options: RequestInit = {},
  actor?: StudioActorSession
): Promise<T> {
  const session = actor || loadSavedStudioActor();
  const headers = new Headers(options.headers || {});
  headers.set('x-studio-role', session.role);
  headers.set('x-studio-actor', session.actorName || session.role);
  if (session.pin) {
    headers.set('x-studio-pin', session.pin);
  }
  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const response = await fetch(url, { ...options, headers });
  const text = await response.text();
  let data: unknown = {};
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { error: text };
    }
  }
  if (!response.ok) {
    const errMsg =
      typeof data === 'object' && data && 'error' in data
        ? String((data as { error: unknown }).error)
        : `Request failed (${response.status})`;
    throw new Error(errMsg);
  }
  return data as T;
}
