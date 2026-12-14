// © 2026 Jonathan. All Rights Reserved.

export interface AgentChatMessage {
  id: string;
  role: 'user' | 'agent' | 'system';
  text: string;
  taskId?: string;
  intent?: string;
  confidence?: number;
  timestamp: string;
}

export interface AgentConversationThread {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  messages: AgentChatMessage[];
}

export interface AgentAuditLogEntry {
  id: string;
  taskId?: string;
  actionId?: string;
  category?: string;
  tool?: string;
  status: string;
  summary: string;
  trigger?: 'auto' | 'manual';
  timestamp: string;
}

export interface AgentLocalMemoryState {
  enabled: boolean;
  activeThreadId: string;
  threads: AgentConversationThread[];
  messages: AgentChatMessage[];
  recentCommands: string[];
  auditLogs: AgentAuditLogEntry[];
  storageBackend: 'indexeddb' | 'localstorage';
}

const DB_NAME = 'churchly_agent_v2';
const DB_VERSION = 1;
const STORE_NAME = 'kv_memory';
const MEMORY_KEY = 'agent_memory_v2';
const ENABLED_KEY = 'churchly_agent_v2_memory_enabled';

export function makeThreadId(): string {
  return `thr_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

export function deriveThreadTitle(messages: AgentChatMessage[], fallbackTitle = 'محادثة جديدة'): string {
  const firstUser = messages.find((m) => m.role === 'user' && m.text.trim().length > 0);
  if (!firstUser) return fallbackTitle;
  const cleaned = firstUser.text.replace(/\s+/g, ' ').trim();
  return cleaned.length > 42 ? `${cleaned.slice(0, 42)}…` : cleaned;
}

export function createEmptyThread(title = 'محادثة جديدة'): AgentConversationThread {
  const now = new Date().toISOString();
  return {
    id: makeThreadId(),
    title,
    createdAt: now,
    updatedAt: now,
    messages: [],
  };
}

function defaultMemoryState(storageBackend: 'indexeddb' | 'localstorage'): AgentLocalMemoryState {
  let enabled = true;
  try {
    const raw = localStorage.getItem(ENABLED_KEY);
    if (raw === 'false') enabled = false;
  } catch {
    enabled = true;
  }
  const initialThread = createEmptyThread();
  return {
    enabled,
    activeThreadId: initialThread.id,
    threads: [initialThread],
    messages: [],
    recentCommands: [],
    auditLogs: [],
    storageBackend,
  };
}

export function normalizeMemoryState(
  raw: Partial<AgentLocalMemoryState> | null | undefined,
  storageBackend: 'indexeddb' | 'localstorage'
): AgentLocalMemoryState {
  const base = defaultMemoryState(storageBackend);
  if (!raw) return base;

  const enabled = typeof raw.enabled === 'boolean' ? raw.enabled : base.enabled;
  const legacyMessages = Array.isArray(raw.messages) ? raw.messages : [];
  let threads = Array.isArray(raw.threads)
    ? raw.threads.filter((t) => t && typeof t.id === 'string' && Array.isArray(t.messages))
    : [];

  if (threads.length === 0) {
    const migrated: AgentConversationThread = {
      id: raw.activeThreadId || makeThreadId(),
      title: deriveThreadTitle(legacyMessages),
      createdAt: legacyMessages[0]?.timestamp || new Date().toISOString(),
      updatedAt: legacyMessages[legacyMessages.length - 1]?.timestamp || new Date().toISOString(),
      messages: legacyMessages,
    };
    threads = [migrated];
  }

  const activeThreadId =
    raw.activeThreadId && threads.some((t) => t.id === raw.activeThreadId)
      ? raw.activeThreadId
      : threads[0].id;
  const activeThread = threads.find((t) => t.id === activeThreadId) || threads[0];

  return {
    enabled,
    activeThreadId,
    threads,
    messages: activeThread.messages,
    recentCommands: Array.isArray(raw.recentCommands) ? raw.recentCommands : [],
    auditLogs: Array.isArray(raw.auditLogs) ? raw.auditLogs : [],
    storageBackend,
  };
}

export function appendMessagesToActiveThread(
  state: AgentLocalMemoryState,
  newMessages: AgentChatMessage[],
  opts?: { recentCommand?: string; defaultTitle?: string }
): AgentLocalMemoryState {
  const nextRecent =
    opts?.recentCommand && state.enabled
      ? [opts.recentCommand, ...state.recentCommands.filter((c) => c !== opts.recentCommand)].slice(0, 20)
      : state.recentCommands;

  if (!state.enabled) {
    // Keep visible session messages in UI memory without persisting if user toggled saving off
    return {
      ...state,
      messages: [...state.messages, ...newMessages].slice(-80),
      recentCommands: nextRecent,
    };
  }

  let found = false;
  const now = new Date().toISOString();
  const nextThreads = state.threads.map((t) => {
    if (t.id !== state.activeThreadId) return t;
    found = true;
    const merged = [...t.messages, ...newMessages].slice(-80);
    const isDefaultName = !t.title || t.title === 'محادثة جديدة' || t.title === 'New Conversation';
    return {
      ...t,
      title: isDefaultName ? deriveThreadTitle(merged, t.title || opts?.defaultTitle) : t.title,
      updatedAt: now,
      messages: merged,
    };
  });

  if (!found) {
    const created = createEmptyThread(opts?.defaultTitle);
    created.messages = [...newMessages].slice(-80);
    created.title = deriveThreadTitle(created.messages, created.title);
    nextThreads.unshift(created);
    return {
      ...state,
      activeThreadId: created.id,
      threads: nextThreads.slice(0, 40),
      messages: created.messages,
      recentCommands: nextRecent,
    };
  }

  const active = nextThreads.find((t) => t.id === state.activeThreadId)!;
  return {
    ...state,
    threads: nextThreads,
    messages: active.messages,
    recentCommands: nextRecent,
  };
}

export function createThreadInMemory(
  state: AgentLocalMemoryState,
  title = 'محادثة جديدة'
): AgentLocalMemoryState {
  const fresh = createEmptyThread(title);
  const threads = [fresh, ...state.threads].slice(0, 40);
  return {
    ...state,
    activeThreadId: fresh.id,
    threads,
    messages: [],
  };
}

export function selectThreadInMemory(
  state: AgentLocalMemoryState,
  threadId: string
): AgentLocalMemoryState {
  const target = state.threads.find((t) => t.id === threadId);
  if (!target) return state;
  return {
    ...state,
    activeThreadId: target.id,
    messages: target.messages,
  };
}

export function renameThreadInMemory(
  state: AgentLocalMemoryState,
  threadId: string,
  newTitle: string
): AgentLocalMemoryState {
  const cleaned = newTitle.trim();
  if (!cleaned) return state;
  const now = new Date().toISOString();
  return {
    ...state,
    threads: state.threads.map((t) =>
      t.id === threadId ? { ...t, title: cleaned, updatedAt: now } : t
    ),
  };
}

export function deleteThreadInMemory(
  state: AgentLocalMemoryState,
  threadId: string,
  fallbackTitle = 'محادثة جديدة'
): AgentLocalMemoryState {
  const remaining = state.threads.filter((t) => t.id !== threadId);
  if (remaining.length === 0) {
    const fresh = createEmptyThread(fallbackTitle);
    return {
      ...state,
      activeThreadId: fresh.id,
      threads: [fresh],
      messages: [],
    };
  }
  const activeThreadId =
    state.activeThreadId === threadId ? remaining[0].id : state.activeThreadId;
  const active = remaining.find((t) => t.id === activeThreadId) || remaining[0];
  return {
    ...state,
    activeThreadId,
    threads: remaining,
    messages: active.messages,
  };
}

export function filterThreadsInMemory(
  threads: AgentConversationThread[],
  query: string
): AgentConversationThread[] {
  const q = query.trim().toLowerCase();
  if (!q) return threads;
  return threads.filter(
    (t) =>
      t.title.toLowerCase().includes(q) ||
      t.messages.some((m) => m.text.toLowerCase().includes(q))
  );
}

/**
 * Clears ONLY the currently visible chat messages on screen without wiping
 * saved historical threads, recent commands, or audit logs.
 */
export function clearVisibleChatInMemory(
  state: AgentLocalMemoryState,
  newThreadTitle = 'محادثة جديدة'
): AgentLocalMemoryState {
  const active = state.threads.find((t) => t.id === state.activeThreadId);
  if (active && active.messages.length > 0) {
    // Open a clean new conversation while keeping the previous conversation preserved in history
    return createThreadInMemory(state, newThreadTitle);
  }
  return {
    ...state,
    messages: [],
  };
}

function openIdb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function loadAgentMemory(): Promise<AgentLocalMemoryState> {
  const db = await openIdb();
  if (db) {
    try {
      const val = await new Promise<AgentLocalMemoryState | null>((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const getReq = store.get(MEMORY_KEY);
        getReq.onsuccess = () => resolve((getReq.result as AgentLocalMemoryState) || null);
        getReq.onerror = () => resolve(null);
      });
      if (val) {
        return normalizeMemoryState(val, 'indexeddb');
      }
      return defaultMemoryState('indexeddb');
    } catch {
      // fall through to localStorage
    }
  }

  try {
    const raw = localStorage.getItem(MEMORY_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AgentLocalMemoryState>;
      return normalizeMemoryState(parsed, 'localstorage');
    }
  } catch {
    // ignore
  }
  return defaultMemoryState('localstorage');
}

export async function saveAgentMemory(state: AgentLocalMemoryState): Promise<void> {
  try {
    localStorage.setItem(ENABLED_KEY, String(state.enabled));
  } catch {
    // ignore
  }

  const boundedThreads = state.enabled
    ? state.threads.slice(0, 40).map((t) => ({
        ...t,
        messages: t.messages.slice(-80),
      }))
    : state.threads.slice(0, 40).map((t) => ({
        ...t,
        messages: t.id === state.activeThreadId ? [] : t.messages.slice(-80),
      }));

  const bounded: AgentLocalMemoryState = {
    enabled: state.enabled,
    activeThreadId: state.activeThreadId,
    threads: boundedThreads,
    messages: state.enabled ? state.messages.slice(-80) : [],
    recentCommands: state.enabled ? state.recentCommands.slice(0, 20) : [],
    auditLogs: state.auditLogs.slice(0, 120),
    storageBackend: state.storageBackend,
  };

  const db = await openIdb();
  if (db) {
    try {
      await new Promise<void>((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(bounded, MEMORY_KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
      return;
    } catch {
      // fallback
    }
  }

  try {
    localStorage.setItem(MEMORY_KEY, JSON.stringify(bounded));
  } catch {
    // ignore quota error
  }
}

export async function clearAllAgentMemory(preserveEnabled = true): Promise<AgentLocalMemoryState> {
  const current = await loadAgentMemory();
  const fresh = createEmptyThread();
  const next: AgentLocalMemoryState = {
    enabled: preserveEnabled ? current.enabled : true,
    activeThreadId: fresh.id,
    threads: [fresh],
    messages: [],
    recentCommands: [],
    auditLogs: [],
    storageBackend: current.storageBackend,
  };
  await saveAgentMemory(next);
  return next;
}
