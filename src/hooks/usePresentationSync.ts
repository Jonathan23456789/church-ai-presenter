import { useCallback, useEffect, useRef, useState } from 'react';
import { ensureStudioServerSession } from '../utils/studioApi';
import type {
  AiRequestStatus,
  PresentationSlide,
  PresentationState,
  ProviderStatusInfo,
  UniversalSearchResponse,
} from '../shared/types';

export const MAIN_SANCTUARY_SLUG = 'main-sanctuary';
export const ROOM_SLUG_REGEX =
  /^[a-z0-9\u0600-\u06ff](?:[a-z0-9\u0600-\u06ff-]{0,46}[a-z0-9\u0600-\u06ff])?$/;

export interface IsolatedRoomInfo {
  slug: string;
  name: string;
  syncMode: 'independent' | 'mirror_primary';
  outputProfile: string;
}

export interface IsolatedRoomState {
  slides: PresentationSlide[];
  activeTitle: string;
  isPresenting: boolean;
  isBlackScreen?: boolean;
  updatedAt?: string;
}

export type RoomConnectionStatus =
  | 'idle'
  | 'loading'
  | 'ready'
  | 'not_found'
  | 'invalid'
  | 'offline';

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
  roomSlug?: string;
}): Window | null {
  const qs = new URLSearchParams();
  if (options?.mode === 'musician') qs.set('mode', 'musician');
  if (options?.roomSlug && options.roomSlug !== MAIN_SANCTUARY_SLUG) {
    qs.set('room', options.roomSlug);
  }
  const targetPath = qs.toString() ? `/stage?${qs.toString()}` : '/stage';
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
  qrToken?: string,
  roomSlug?: string,
  onRoomSyncMode?: (syncMode: 'independent' | 'mirror_primary') => void
) {
  const hasExplicitRoom = roomSlug !== undefined;
  const isPrimaryRoom = !hasExplicitRoom || roomSlug === MAIN_SANCTUARY_SLUG;
  const isMalformedRoom =
    hasExplicitRoom &&
    !isPrimaryRoom &&
    (roomSlug.length === 0 ||
      roomSlug.length > 48 ||
      roomSlug !== roomSlug.trim() ||
      roomSlug !== roomSlug.toLowerCase() ||
      !ROOM_SLUG_REGEX.test(roomSlug));
  const isSecondaryRoom = hasExplicitRoom && !isPrimaryRoom && !isMalformedRoom;

  const [state, setState] = useState<PresentationState | null>(null);
  const [roomState, setRoomState] = useState<IsolatedRoomState | null>(null);
  const [roomInfo, setRoomInfo] = useState<IsolatedRoomInfo | null>(null);
  const [roomStatus, setRoomStatus] = useState<RoomConnectionStatus>(() =>
    isMalformedRoom ? 'invalid' : isSecondaryRoom ? 'loading' : 'idle'
  );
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
  const reconnectAttemptRef = useRef<number>(0);
  const generationRef = useRef<number>(0);
  const roomSyncModeRef = useRef<'independent' | 'mirror_primary' | null>(null);
  const roomRejectedRef = useRef<boolean>(false);
  const lastVersionRef = useRef<number>(0);
  const commandHandlerRef = useRef(onProjectorCommand);
  commandHandlerRef.current = onProjectorCommand;
  const syncModeHandlerRef = useRef(onRoomSyncMode);
  syncModeHandlerRef.current = onRoomSyncMode;

  const applyIncomingState = useCallback(
    (incoming: PresentationState, source: 'ws' | 'http' | 'bc', expectedGen?: number) => {
      if (!incoming) return;
      if (expectedGen !== undefined && expectedGen !== generationRef.current) return;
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

      if (source !== 'bc' && role === 'operator' && isPrimaryRoom && bcRef.current) {
        try {
          bcRef.current.postMessage({ type: 'state:sync', state: incoming });
        } catch {
          // ignore closed channel
        }
      }
    },
    [role, isPrimaryRoom]
  );

  const fetchSnapshot = useCallback(
    async (expectedGen?: number) => {
      const gen = expectedGen ?? generationRef.current;
      if (isMalformedRoom) {
        setRoomStatus('invalid');
        setRoomInfo(null);
        setRoomState(null);
        setState(null);
        setAuthError('Invalid room parameter');
        return null;
      }

      if (isSecondaryRoom && roomSlug) {
        try {
          const res = await fetch(`/api/rooms/${encodeURIComponent(roomSlug)}/state`, {
            credentials: 'same-origin',
          });
          if (gen !== generationRef.current) return null;
          if (res.status === 404) {
            roomRejectedRef.current = true;
            setRoomStatus('not_found');
            setRoomInfo(null);
            setRoomState(null);
            setState(null);
            lastVersionRef.current = 0;
            setAuthError('Room not found');
            return null;
          }
          if (res.status === 400) {
            roomRejectedRef.current = true;
            setRoomStatus('invalid');
            setRoomInfo(null);
            setRoomState(null);
            setState(null);
            lastVersionRef.current = 0;
            setAuthError('Invalid room parameter');
            return null;
          }
          if (!res.ok) {
            setRoomStatus('offline');
            return null;
          }
          const payload = (await res.json()) as {
            mirroredFromPrimary?: boolean;
            room?: IsolatedRoomInfo;
            state?: IsolatedRoomState | PresentationState;
          };
          if (gen !== generationRef.current) return null;
          if (payload.room) {
            setRoomInfo(payload.room);
            roomSyncModeRef.current = payload.room.syncMode;
          }
          if (payload.mirroredFromPrimary) {
            setRoomState(null);
            if (payload.state) {
              applyIncomingState(payload.state as PresentationState, 'http', gen);
            }
          } else {
            // Strictly clear any Main Sanctuary state when room is in independent mode.
            setState(null);
            lastVersionRef.current = 0;
            setRoomState((payload.state as IsolatedRoomState) || null);
          }
          setRoomStatus((prev) => (prev === 'offline' && !wsRef.current ? 'offline' : 'ready'));
          setAuthError(null);
          return payload.state || null;
        } catch {
          if (gen === generationRef.current) setRoomStatus('offline');
          return null;
        }
      }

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
          if (gen !== generationRef.current) return null;
        }
        const res = await fetch(url, { credentials: 'same-origin', headers });
        if (gen !== generationRef.current) return null;
        if (res.status === 401 && !qrToken && (role === 'operator' || role === 'stage')) {
          await ensureStudioServerSession(true);
          if (gen !== generationRef.current) return null;
          const retry = await fetch(url, { credentials: 'same-origin', headers });
          if (gen !== generationRef.current) return null;
          if (retry.ok) {
            const data = (await retry.json()) as PresentationState;
            applyIncomingState(data, 'http', gen);
            return data;
          }
          return null;
        }
        if (res.ok) {
          const data = (await res.json()) as PresentationState;
          applyIncomingState(data, 'http', gen);
          return data;
        }
      } catch {
        // ignore transient network errors
      }
      return null;
    },
    [applyIncomingState, role, pairingCode, qrToken, roomSlug, isSecondaryRoom, isMalformedRoom]
  );

  useEffect(() => {
    const gen = generationRef.current + 1;
    generationRef.current = gen;
    let active = true;
    let stopped = false;
    reconnectAttemptRef.current = 0;
    roomSyncModeRef.current = null;
    roomRejectedRef.current = false;
    lastVersionRef.current = 0;

    setState(null);
    setRoomState(null);
    setRoomInfo(null);
    setConnected(false);
    setAuthError(isMalformedRoom ? 'Invalid room parameter' : null);
    setRoomStatus(isMalformedRoom ? 'invalid' : isSecondaryRoom ? 'loading' : 'idle');

    if (isMalformedRoom) {
      return () => {
        active = false;
        stopped = true;
      };
    }

    // Secondary rooms must NEVER subscribe to Main Sanctuary BroadcastChannel updates.
    if (typeof BroadcastChannel !== 'undefined' && role !== 'remote' && isPrimaryRoom) {
      try {
        const bc = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
        bcRef.current = bc;
        bc.onmessage = (ev) => {
          if (!active || gen !== generationRef.current || !ev.data) return;
          if (ev.data.type === 'state:sync' && ev.data.state) {
            applyIncomingState(ev.data.state as PresentationState, 'bc', gen);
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
      if (!active || stopped || gen !== generationRef.current) return;
      if (role === 'remote' && !pairingCode) return;
      if (role === 'operator' || (role === 'stage' && !qrToken)) {
        await ensureStudioServerSession();
        if (!active || stopped || gen !== generationRef.current) return;
      }

      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const params = new URLSearchParams({ role });
      if (pairingCode) params.set('code', pairingCode);
      if (deviceName) params.set('device', deviceName);
      if (qrToken) params.set('qr', qrToken);
      if (isSecondaryRoom && roomSlug) params.set('room', roomSlug);

      const ws = new WebSocket(`${proto}//${window.location.host}/ws?${params.toString()}`);
      wsRef.current = ws;

      ws.onopen = () => {
        if (!active || gen !== generationRef.current) {
          ws.close();
          return;
        }
        reconnectAttemptRef.current = 0;
        setConnected(true);
        setAuthError(null);
        if (isSecondaryRoom) {
          setRoomStatus('ready');
        }
      };

      ws.onmessage = (event) => {
        if (!active || gen !== generationRef.current) return;
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === 'room:state' && isSecondaryRoom && msg.room === roomSlug && msg.state) {
            setRoomState(msg.state as IsolatedRoomState);
            setRoomStatus('ready');
            setAuthError(null);
          } else if (
            msg.type === 'room:sync_mode' &&
            (msg.syncMode === 'independent' || msg.syncMode === 'mirror_primary')
          ) {
            if (!isSecondaryRoom || msg.room === roomSlug) {
              const nextMode: 'independent' | 'mirror_primary' = msg.syncMode;
              roomSyncModeRef.current = nextMode;
              setRoomInfo((prev) => (prev ? { ...prev, syncMode: nextMode } : prev));
              if (isSecondaryRoom) {
                if (nextMode === 'independent') {
                  // Immediately drop any Main Sanctuary mirrored state on switch to independent.
                  setState(null);
                  lastVersionRef.current = 0;
                  if (msg.state) {
                    setRoomState(msg.state as IsolatedRoomState);
                  } else {
                    fetchSnapshot(gen);
                  }
                } else {
                  setRoomState(null);
                  fetchSnapshot(gen);
                }
              }
              syncModeHandlerRef.current?.(nextMode);
            }
          } else if (msg.type === 'state:sync' && msg.state) {
            if (isSecondaryRoom && roomSyncModeRef.current === 'independent') {
              return;
            }
            applyIncomingState(msg.state as PresentationState, 'ws', gen);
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
        if (!active || gen !== generationRef.current) return;
        if (wsRef.current === ws) wsRef.current = null;
        setConnected(false);
        if (ev.code === 4000) {
          stopped = true;
          setRoomStatus('invalid');
          setRoomInfo(null);
          setRoomState(null);
          setState(null);
          lastVersionRef.current = 0;
          setAuthError('Invalid room parameter');
          return;
        }
        if (ev.code === 4004) {
          stopped = true;
          setRoomStatus('not_found');
          setRoomInfo(null);
          setRoomState(null);
          setState(null);
          lastVersionRef.current = 0;
          setAuthError('Room not found');
          return;
        }
        if (ev.code === 4001) {
          stopped = true;
          setAuthError(
            role === 'stage'
              ? 'Stage authorization required or QR token invalid'
              : 'Invalid pairing code or session'
          );
          return;
        }
        if (ev.code === 4003) {
          stopped = true;
          setAuthError('Access revoked or forbidden for this role');
          return;
        }
        if (isSecondaryRoom) {
          setRoomStatus('offline');
        }
        const attempt = reconnectAttemptRef.current;
        reconnectAttemptRef.current = attempt + 1;
        const delayMs = Math.min(10000, Math.round(1800 * Math.pow(1.5, attempt)));
        reconnectTimer.current = window.setTimeout(connect, delayMs);
      };
    };

    const handleVisibilityOrOnline = () => {
      if (document.visibilityState === 'visible' && active && gen === generationRef.current) {
        fetchSnapshot(gen);
      }
    };

    const init = async () => {
      if (isSecondaryRoom) {
        await fetchSnapshot(gen);
        if (!active || stopped || gen !== generationRef.current) return;
        // Do not open a WS socket if authoritative HTTP lookup already rejected the room.
        if (roomRejectedRef.current) {
          stopped = true;
          return;
        }
        connect();
      } else {
        fetchSnapshot(gen);
        connect();
      }
    };

    init();
    window.addEventListener('online', handleVisibilityOrOnline);
    document.addEventListener('visibilitychange', handleVisibilityOrOnline);

    return () => {
      active = false;
      stopped = true;
      window.removeEventListener('online', handleVisibilityOrOnline);
      document.removeEventListener('visibilitychange', handleVisibilityOrOnline);
      if (reconnectTimer.current) {
        clearTimeout(reconnectTimer.current);
        reconnectTimer.current = null;
      }
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
      if (bcRef.current) {
        bcRef.current.close();
        bcRef.current = null;
      }
    };
  }, [
    role,
    pairingCode,
    deviceName,
    qrToken,
    roomSlug,
    isPrimaryRoom,
    isSecondaryRoom,
    isMalformedRoom,
    fetchSnapshot,
    applyIncomingState,
  ]);

  const sendWs = useCallback(
    (type: string, payload?: unknown) => {
      // Secondary room sockets are strictly isolated from Main Sanctuary mutations.
      if (isSecondaryRoom || isMalformedRoom) {
        return;
      }
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type, payload }));
      }
      if (type === 'projector:command' && isPrimaryRoom && bcRef.current) {
        try {
          bcRef.current.postMessage({ type: 'projector:command', ...(payload as Record<string, unknown>) });
        } catch {
          // ignore
        }
      }
    },
    [isPrimaryRoom, isSecondaryRoom, isMalformedRoom]
  );

  const sendProjectorCommand = useCallback(
    async (command: 'fullscreen' | 'exit_fullscreen' | 'close') => {
      if (isSecondaryRoom || isMalformedRoom) return;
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
    [sendWs, isSecondaryRoom, isMalformedRoom]
  );

  return {
    state,
    setState,
    roomState,
    roomInfo,
    roomStatus,
    connected,
    authError,
    sendWs,
    sendProjectorCommand,
    refresh: () => fetchSnapshot(generationRef.current),
    providerStatuses,
    liveUniversalSearch,
    aiStatus,
    visualSync,
  };
}
