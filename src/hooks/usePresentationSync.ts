import { useCallback, useEffect, useRef, useState } from 'react';
import { ensureStudioServerSession } from '../utils/studioApi';
import type {
  AiRequestStatus,
  PresentationState,
  ProviderStatusInfo,
  UniversalSearchResponse,
} from '../shared/types';

const BROADCAST_CHANNEL_NAME = 'church-presenter-live';

export interface DetectedDisplayInfo {
  id: string;
  label: string;
  width: number;
  height: number;
  availLeft: number;
  availTop: number;
  availWidth: number;
  availHeight: number;
  isPrimary: boolean;
  isExtended?: boolean;
}

const projectorWindows: Record<'primary' | 'secondary' | 'stage', Window | null> = {
  primary: null,
  secondary: null,
  stage: null,
};

export async function detectAvailableDisplays(): Promise<{
  displays: DetectedDisplayInfo[];
  permissionState: 'granted' | 'prompt' | 'denied' | 'unsupported';
}> {
  const fallbackPrimary: DetectedDisplayInfo = {
    id: 'primary-screen',
    label: 'Primary Display',
    width: window.screen.width || 1920,
    height: window.screen.height || 1080,
    availLeft: (window.screen as Screen & { availLeft?: number }).availLeft || 0,
    availTop: (window.screen as Screen & { availTop?: number }).availTop || 0,
    availWidth: window.screen.availWidth || window.screen.width || 1920,
    availHeight: window.screen.availHeight || window.screen.height || 1080,
    isPrimary: true,
    isExtended: (window.screen as Screen & { isExtended?: boolean }).isExtended,
  };

  const navWithPerm = navigator as Navigator & {
    permissions?: { query: (desc: { name: string }) => Promise<{ state: string }> };
  };
  const winWithScreens = window as Window & {
    getScreenDetails?: () => Promise<{
      screens: Array<{
        label?: string;
        width: number;
        height: number;
        availLeft: number;
        availTop: number;
        availWidth: number;
        availHeight: number;
        isPrimary: boolean;
      }>;
    }>;
  };

  if (typeof winWithScreens.getScreenDetails !== 'function') {
    return { displays: [fallbackPrimary], permissionState: 'unsupported' };
  }

  let permState: 'granted' | 'prompt' | 'denied' = 'prompt';
  try {
    if (navWithPerm.permissions?.query) {
      const q = await navWithPerm.permissions.query({ name: 'window-management' });
      if (q.state === 'granted' || q.state === 'denied') {
        permState = q.state;
      }
    }
  } catch {
    // ignore browser-specific permission query failures
  }

  try {
    const details = await winWithScreens.getScreenDetails();
    const mapped: DetectedDisplayInfo[] = (details.screens || []).map((scr, idx) => ({
      id: `display-${idx}-${scr.availLeft}x${scr.availTop}`,
      label: scr.label || (scr.isPrimary ? `Primary Display (${idx + 1})` : `External Display ${idx + 1}`),
      width: scr.width,
      height: scr.height,
      availLeft: scr.availLeft,
      availTop: scr.availTop,
      availWidth: scr.availWidth,
      availHeight: scr.availHeight,
      isPrimary: scr.isPrimary,
    }));
    return {
      displays: mapped.length > 0 ? mapped : [fallbackPrimary],
      permissionState: 'granted',
    };
  } catch {
    return {
      displays: [fallbackPrimary],
      permissionState: permState === 'denied' ? 'denied' : 'prompt',
    };
  }
}

export function openProjectorWindow(options?: {
  channel?: 'primary' | 'secondary';
  display?: DetectedDisplayInfo | null;
}): Window | null {
  const channel = options?.channel || 'primary';
  const existing = projectorWindows[channel];
  if (existing && !existing.closed) {
    existing.focus();
    return existing;
  }

  const targetUrl = channel === 'secondary' ? '/present?channel=secondary' : '/present';
  const windowName = channel === 'secondary' ? 'ChurchProjectorSecondary' : 'ChurchProjector';

  const d = options?.display;
  const width = d ? Math.max(800, d.availWidth || d.width) : 1280;
  const height = d ? Math.max(600, d.availHeight || d.height) : 720;
  const left = d ? d.availLeft : undefined;
  const top = d ? d.availTop : undefined;

  const features = [
    `width=${width}`,
    `height=${height}`,
    ...(typeof left === 'number' ? [`left=${left}`] : []),
    ...(typeof top === 'number' ? [`top=${top}`] : []),
    'menubar=no',
    'toolbar=no',
    'location=no',
    'status=no',
  ].join(',');

  const win = window.open(targetUrl, windowName, features);
  if (win) {
    projectorWindows[channel] = win;
    if (d && typeof win.moveTo === 'function') {
      try {
        win.moveTo(d.availLeft, d.availTop);
        win.resizeTo(width, height);
      } catch {
        // ignore browser move restrictions
      }
    }
  }
  return win;
}

export function isProjectorWindowOpen(channel: 'primary' | 'secondary' = 'primary'): boolean {
  const w = projectorWindows[channel];
  return Boolean(w && !w.closed);
}

export function closeProjectorWindow(
  sendCommand?: (cmd: 'close') => void,
  channel?: 'primary' | 'secondary' | 'all'
): void {
  const targets: Array<'primary' | 'secondary'> =
    channel === 'primary'
      ? ['primary']
      : channel === 'secondary'
      ? ['secondary']
      : ['primary', 'secondary'];

  for (const ch of targets) {
    const win = projectorWindows[ch];
    if (win && !win.closed) {
      try {
        win.close();
      } catch {
        // ignore cross-context errors
      }
    }
    projectorWindows[ch] = null;
  }
  if (!channel || channel === 'all' || channel === 'primary') {
    sendCommand?.('close');
  }
}

export function requestProjectorFullscreen(
  sendCommand?: (cmd: 'fullscreen') => void,
  channel: 'primary' | 'secondary' = 'primary'
): void {
  const win = projectorWindows[channel];
  if (win && !win.closed) {
    try {
      win.focus();
      const docEl = win.document?.documentElement;
      if (docEl?.requestFullscreen) {
        docEl.requestFullscreen().catch(() => {});
      }
    } catch {
      // ignore gesture restrictions and send command fallback
    }
  }
  sendCommand?.('fullscreen');
}

export function openStageWindow(options?: {
  display?: DetectedDisplayInfo | null;
  mode?: 'speaker' | 'musician';
}): Window | null {
  const targetPath = options?.mode === 'musician' ? '/stage?mode=musician' : '/stage';
  const existing = projectorWindows.stage;
  if (existing && !existing.closed) {
    try {
      if (existing.location && !existing.location.href.endsWith(targetPath)) {
        existing.location.href = targetPath;
      }
    } catch {
      // ignore cross-context location read
    }
    existing.focus();
    return existing;
  }
  const d = options?.display;
  const width = d ? Math.max(900, d.availWidth || d.width) : 1280;
  const height = d ? Math.max(640, d.availHeight || d.height) : 760;
  const features = [
    `width=${width}`,
    `height=${height}`,
    ...(d ? [`left=${d.availLeft}`, `top=${d.availTop}`] : []),
    'menubar=no',
    'toolbar=no',
    'location=no',
    'status=no',
  ].join(',');
  const win = window.open(targetPath, 'ChurchStageDisplay', features);
  if (win) {
    projectorWindows.stage = win;
  }
  return win;
}

export type ProjectorRemoteCommand = {
  command: 'fullscreen' | 'exit_fullscreen' | 'close';
  seq?: number;
};

export function usePresentationSync(
  role: 'operator' | 'projector' | 'remote' | 'stage',
  pairingCode?: string,
  deviceName?: string,
  onProjectorCommand?: (cmd: ProjectorRemoteCommand['command']) => void,
  qrToken?: string
) {
  const [state, setState] = useState<PresentationState | null>(null);
  const [connected, setConnected] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [providerStatuses, setProviderStatuses] = useState<Record<string, ProviderStatusInfo>>({});
  const [liveUniversalSearch, setLiveUniversalSearch] = useState<UniversalSearchResponse | null>(null);
  const [aiStatus, setAiStatus] = useState<AiRequestStatus | null>(null);
  const [visualSync, setVisualSync] = useState<{
    ambientBackground?: unknown;
    calibration?: unknown;
  } | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const bcRef = useRef<BroadcastChannel | null>(null);
  const reconnectTimer = useRef<number | null>(null);
  const lastVersionRef = useRef<number>(0);
  const commandHandlerRef = useRef(onProjectorCommand);
  commandHandlerRef.current = onProjectorCommand;

  const applyIncomingState = useCallback(
    (incoming: PresentationState, source: 'ws' | 'http' | 'bc') => {
      if (!incoming) return;
      const incomingVer = Number(incoming.syncVersion || 0);
      setState((prev) => {
        if (!prev) {
          lastVersionRef.current = incomingVer;
          return incoming;
        }
        if (incomingVer > 0 && lastVersionRef.current > 0 && incomingVer < lastVersionRef.current) {
          return prev;
        }
        lastVersionRef.current = Math.max(lastVersionRef.current, incomingVer);
        return incoming;
      });

      if (source !== 'bc' && role === 'operator' && bcRef.current) {
        try {
          bcRef.current.postMessage({ type: 'state:sync', state: incoming });
        } catch {
          // ignore closed channel
        }
      }
    },
    [role]
  );

  const fetchSnapshot = useCallback(async () => {
    try {
      const headers: Record<string, string> = {};
      let url = '/api/presentation/state';
      if (role === 'projector') {
        url = '/api/presentation/state?role=projector';
      } else if (role === 'stage' && qrToken) {
        url = `/api/presentation/state?qr=${encodeURIComponent(qrToken)}`;
        headers['x-stage-qr-token'] = qrToken;
      } else if (role === 'remote' && pairingCode) {
        headers['x-pairing-code'] = pairingCode;
      } else if (role === 'operator' || role === 'stage') {
        await ensureStudioServerSession();
      }
      const res = await fetch(url, { credentials: 'same-origin', headers });
      if (res.status === 401 && !qrToken && (role === 'operator' || role === 'stage')) {
        await ensureStudioServerSession(true);
        const retry = await fetch(url, { credentials: 'same-origin', headers });
        if (retry.ok) {
          const data = (await retry.json()) as PresentationState;
          applyIncomingState(data, 'http');
          return data;
        }
        return null;
      }
      if (res.ok) {
        const data = (await res.json()) as PresentationState;
        applyIncomingState(data, 'http');
        return data;
      }
    } catch {
      // ignore transient network errors
    }
    return null;
  }, [applyIncomingState, role, pairingCode, qrToken]);

  useEffect(() => {
    let active = true;

    if (typeof BroadcastChannel !== 'undefined' && role !== 'remote') {
      try {
        const bc = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
        bcRef.current = bc;
        bc.onmessage = (ev) => {
          if (!active || !ev.data) return;
          if (ev.data.type === 'state:sync' && ev.data.state) {
            applyIncomingState(ev.data.state as PresentationState, 'bc');
          } else if (ev.data.type === 'visual:sync') {
            setVisualSync({
              ambientBackground: ev.data.ambientBackground,
              calibration: ev.data.calibration,
            });
          } else if (ev.data.type === 'projector:command' && role === 'projector') {
            commandHandlerRef.current?.(ev.data.command);
          }
        };
      } catch {
        bcRef.current = null;
      }
    }

    const connect = async () => {
      if (!active) return;
      if (role === 'remote' && !pairingCode) return;
      if (role === 'operator' || (role === 'stage' && !qrToken)) {
        await ensureStudioServerSession();
        if (!active) return;
      }

      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const params = new URLSearchParams({ role });
      if (pairingCode) params.set('code', pairingCode);
      if (deviceName) params.set('device', deviceName);
      if (qrToken) params.set('qr', qrToken);

      const ws = new WebSocket(`${proto}//${window.location.host}/ws?${params.toString()}`);
      wsRef.current = ws;

      ws.onopen = () => {
        if (!active) return;
        setConnected(true);
        setAuthError(null);
      };

      ws.onmessage = (event) => {
        if (!active) return;
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === 'state:sync' && msg.state) {
            applyIncomingState(msg.state as PresentationState, 'ws');
          } else if (msg.type === 'projector:command' && role === 'projector') {
            commandHandlerRef.current?.(msg.command);
          } else if (msg.type === 'search:status' && msg.provider) {
            const p = msg.provider as ProviderStatusInfo;
            setProviderStatuses((prev) => ({ ...prev, [p.providerId]: p }));
          } else if (msg.type === 'search:complete' && msg.response) {
            setLiveUniversalSearch(msg.response as UniversalSearchResponse);
          } else if (msg.type === 'ai:status' && msg.aiStatus) {
            setAiStatus(msg.aiStatus as AiRequestStatus);
          } else if (msg.type === 'visual:sync') {
            setVisualSync({
              ambientBackground: msg.ambientBackground,
              calibration: msg.calibration,
            });
          } else if (msg.type === 'error') {
            setAuthError(msg.message || 'Connection rejected');
          }
        } catch {
          // ignore malformed messages
        }
      };

      ws.onclose = (ev) => {
        if (!active) return;
        setConnected(false);
        if (ev.code === 4001) {
          setAuthError(
            role === 'stage'
              ? 'Stage authorization required or QR token invalid'
              : 'Invalid pairing code or session'
          );
          return;
        }
        if (ev.code === 4003) {
          setAuthError('Access revoked or forbidden for this role');
          return;
        }
        reconnectTimer.current = window.setTimeout(connect, 1800);
      };
    };

    const handleVisibilityOrOnline = () => {
      if (document.visibilityState === 'visible') {
        fetchSnapshot();
      }
    };

    fetchSnapshot();
    connect();
    window.addEventListener('online', handleVisibilityOrOnline);
    document.addEventListener('visibilitychange', handleVisibilityOrOnline);

    return () => {
      active = false;
      window.removeEventListener('online', handleVisibilityOrOnline);
      document.removeEventListener('visibilitychange', handleVisibilityOrOnline);
      if (reconnectTimer.current) clearTimeout(reconnectTimer.current);
      if (wsRef.current) wsRef.current.close();
      if (bcRef.current) bcRef.current.close();
    };
  }, [role, pairingCode, deviceName, qrToken, fetchSnapshot, applyIncomingState]);

  const sendWs = useCallback((type: string, payload?: unknown) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type, payload }));
    }
    if (type === 'projector:command' && bcRef.current) {
      try {
        bcRef.current.postMessage({ type: 'projector:command', ...(payload as Record<string, unknown>) });
      } catch {
        // ignore
      }
    }
  }, []);

  const sendProjectorCommand = useCallback(
    async (command: 'fullscreen' | 'exit_fullscreen' | 'close') => {
      sendWs('projector:command', { command });
      try {
        await fetch('/api/presentation/projector-command', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ command }),
        });
      } catch {
        // ignore
      }
    },
    [sendWs]
  );

  return {
    state,
    setState,
    connected,
    authError,
    sendWs,
    sendProjectorCommand,
    refresh: fetchSnapshot,
    providerStatuses,
    liveUniversalSearch,
    aiStatus,
    visualSync,
  };
}
