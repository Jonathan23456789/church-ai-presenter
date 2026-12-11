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

function defaultMemoryState(storageBackend: 'indexeddb' | 'localstorage'): AgentLocalMemoryState {
  let enabled = true;
  try {
    const raw = localStorage.getItem(ENABLED_KEY);
    if (raw === 'false') enabled = false;
  } catch {
    enabled = true;
  }
  return {
    enabled,
    messages: [],
    recentCommands: [],
    auditLogs: [],
    storageBackend,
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
        return {
          ...defaultMemoryState('indexeddb'),
          ...val,
          storageBackend: 'indexeddb',
        };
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
      return {
        ...defaultMemoryState('localstorage'),
        ...parsed,
        storageBackend: 'localstorage',
      };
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

  const bounded: AgentLocalMemoryState = {
    enabled: state.enabled,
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
  const next: AgentLocalMemoryState = {
    enabled: preserveEnabled ? current.enabled : true,
    messages: [],
    recentCommands: [],
    auditLogs: [],
    storageBackend: current.storageBackend,
  };
  await saveAgentMemory(next);
  return next;
}
