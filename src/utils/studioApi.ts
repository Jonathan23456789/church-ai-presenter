// © 2026 Jonathan. All Rights Reserved.
// Automatic server-issued studio session client helper.
// NO login screens, PIN dialogs, or passwords.
// The HttpOnly session cookie is managed automatically by the browser/server;
// the per-session CSRF token is held strictly in JS memory (never localStorage).
import type { BroadcastRoleKey } from '../shared/studioTypes';

export interface StudioActorSession {
  role: BroadcastRoleKey;
  actorName: string;
}

interface ActiveServerSessionMeta {
  role: BroadcastRoleKey;
  actorName: string;
  csrfToken: string;
  expiresAt: number;
}

const DEFAULT_ACTOR_KEY = 'churchly_studio_actor_v1';
let inMemorySession: ActiveServerSessionMeta | null = null;
let sessionBootstrapPromise: Promise<ActiveServerSessionMeta | null> | null = null;

export function loadSavedStudioActor(): StudioActorSession {
  // Display name preference only — NEVER authority for role/permissions.
  try {
    const raw = localStorage.getItem(DEFAULT_ACTOR_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<StudioActorSession>;
      return {
        role: inMemorySession?.role || 'director',
        actorName: String(parsed.actorName || 'Church Studio Operator'),
      };
    }
  } catch {
    // ignore storage read error
  }
  return { role: inMemorySession?.role || 'director', actorName: 'Church Studio Operator' };
}

export function saveStudioActor(actor: StudioActorSession): void {
  try {
    // Persist display name preference only; never store session secrets or role authority
    localStorage.setItem(DEFAULT_ACTOR_KEY, JSON.stringify({ actorName: actor.actorName }));
  } catch {
    // ignore storage write error
  }
}

export async function ensureStudioServerSession(forceRefresh = false): Promise<ActiveServerSessionMeta | null> {
  if (!forceRefresh && inMemorySession && inMemorySession.expiresAt > Date.now() + 60_000) {
    return inMemorySession;
  }
  if (!forceRefresh && sessionBootstrapPromise) {
    return sessionBootstrapPromise;
  }
  sessionBootstrapPromise = (async () => {
    try {
      const res = await fetch('/api/studio/session', {
        method: 'GET',
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) return null;
      const data = (await res.json()) as {
        authenticated?: boolean;
        role?: BroadcastRoleKey;
        actorName?: string;
        csrfToken?: string;
        expiresAt?: number;
      };
      if (data.authenticated && data.csrfToken && data.role) {
        inMemorySession = {
          role: data.role,
          actorName: data.actorName || 'Church Studio Operator',
          csrfToken: data.csrfToken,
          expiresAt: data.expiresAt || Date.now() + 12 * 60 * 60 * 1000,
        };
        return inMemorySession;
      }
      return null;
    } catch {
      return null;
    } finally {
      sessionBootstrapPromise = null;
    }
  })();
  return sessionBootstrapPromise;
}

export async function studioFetch<T = unknown>(
  url: string,
  options: RequestInit = {},
  _actor?: StudioActorSession
): Promise<T> {
  const method = String(options.method || 'GET').toUpperCase();
  const isMutation = method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS';

  const makeRequest = async (session: ActiveServerSessionMeta | null): Promise<Response> => {
    const headers = new Headers(options.headers || {});
    if (isMutation && session?.csrfToken) {
      headers.set('x-studio-csrf', session.csrfToken);
    }
    if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    return fetch(url, {
      ...options,
      credentials: 'same-origin',
      headers,
    });
  };

  let session = inMemorySession;
  if (!session || (isMutation && (!session.csrfToken || session.expiresAt <= Date.now() + 60_000))) {
    session = await ensureStudioServerSession(true);
  }

  let response = await makeRequest(session);
  // If session expired/rotated server-side, transparently refresh once via automatic bootstrap
  if (response.status === 401 && url !== '/api/studio/session') {
    inMemorySession = null;
    session = await ensureStudioServerSession(true);
    if (session) {
      response = await makeRequest(session);
    }
  }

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
