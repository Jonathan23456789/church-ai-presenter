// © 2026 Jonathan. All Rights Reserved.
// Projector Output Page (/present) with optional Multi-Room (?room=<slug>) real-time WebSocket isolation,
// explicit not-found (404) handling, and offline/reconnecting status feedback.
import React, { useEffect, useState } from 'react';
import { AudienceDisplay } from '../components/AudienceDisplay';
import { SlideCanvas } from '../components/SlideCanvas';
import { DEFAULT_PRESENTATION_THEME } from '../shared/presentationThemes';
import type { PresentationSlide } from '../shared/types';

interface RoomStatePayload {
  mirroredFromPrimary: boolean;
  room: { slug: string; name: string; syncMode: 'independent' | 'mirror_primary'; outputProfile: string };
  state: { slides: PresentationSlide[]; activeTitle: string; isPresenting: boolean; isBlackScreen?: boolean; updatedAt?: string };
}

export const ProjectorPage: React.FC = () => {
  const params = new URLSearchParams(window.location.search);
  const channel = params.get('channel') === 'secondary' ? 'secondary' : 'primary';
  const roomSlug = (params.get('room') || '').trim().toLowerCase();
  const isCustomRoom = Boolean(roomSlug && roomSlug !== 'main-sanctuary');

  const [roomData, setRoomData] = useState<RoomStatePayload | null>(null);
  const [roomStatus, setRoomStatus] = useState<'loading' | 'ready' | 'not_found' | 'offline'>('loading');

  const isMirrored = Boolean(isCustomRoom && roomData?.mirroredFromPrimary);

  useEffect(() => {
    if (!isCustomRoom) return;
    let active = true;
    let ws: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    const poll = async () => {
      try {
        const res = await fetch(`/api/rooms/${encodeURIComponent(roomSlug)}/state`);
        if (!active) return;
        if (res.status === 404) {
          setRoomStatus('not_found');
          setRoomData(null);
          return;
        }
        if (res.ok) {
          setRoomData(await res.json());
          setRoomStatus('ready');
        } else {
          setRoomStatus('offline');
        }
      } catch {
        if (active) setRoomStatus('offline');
      }
    };

    const connectWs = () => {
      if (!active || isMirrored) return;
      try {
        const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        ws = new WebSocket(`${proto}//${window.location.host}/ws?role=projector&room=${encodeURIComponent(roomSlug)}`);
        ws.onmessage = (evt) => {
          try {
            const msg = JSON.parse(String(evt.data || '{}')) as {
              type?: string;
              room?: string;
              syncMode?: 'independent' | 'mirror_primary';
              state?: RoomStatePayload['state'];
            };
            if (msg.type === 'room:state' && msg.room === roomSlug && msg.state && active) {
              setRoomData((prev) => (prev ? { ...prev, mirroredFromPrimary: false, state: msg.state! } : prev));
              setRoomStatus('ready');
            } else if (msg.type === 'room:sync_mode' && msg.room === roomSlug && msg.syncMode && active) {
              setRoomData((prev) =>
                prev ? { ...prev, mirroredFromPrimary: msg.syncMode === 'mirror_primary' } : prev
              );
              poll();
            }
          } catch {
            // ignore non-json frames
          }
        };
        ws.onclose = (evt) => {
          if (!active) return;
          if (evt.code === 4000 || evt.code === 4004) {
            setRoomStatus('not_found');
            setRoomData(null);
            return;
          }
          setRoomStatus('offline');
          reconnectTimer = setTimeout(connectWs, 3000);
        };
        ws.onerror = () => {
          if (active) setRoomStatus('offline');
          ws?.close();
        };
      } catch {
        if (active) {
          setRoomStatus('offline');
          reconnectTimer = setTimeout(connectWs, 4000);
        }
      }
    };

    poll();
    if (!isMirrored) connectWs();
    const timer = setInterval(poll, 5000);
    return () => {
      active = false;
      clearInterval(timer);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      ws?.close();
    };
  }, [isCustomRoom, roomSlug, isMirrored]);

  if (!isCustomRoom) {
    return <AudienceDisplay channel={channel} />;
  }

  if (roomStatus === 'not_found') {
    return (
      <div
        className="w-screen h-screen bg-black text-white/70 flex flex-col items-center justify-center gap-2 text-center px-6"
        data-testid="room-projector-not-found"
      >
        <div className="text-base font-semibold">الغرفة غير موجودة · Room not found</div>
        <div className="text-xs text-white/45 font-mono">{roomSlug}</div>
      </div>
    );
  }

  if (roomData?.mirroredFromPrimary) {
    return (
      <div className="relative w-screen h-screen bg-black overflow-hidden">
        <AudienceDisplay
          channel={channel}
          roomSlug={roomSlug}
          onRoomSyncMode={(nextMode) => {
            setRoomData((prev) => (prev ? { ...prev, mirroredFromPrimary: nextMode === 'mirror_primary' } : prev));
          }}
        />
        {roomStatus === 'offline' && (
          <div
            className="absolute inset-0 bg-black/80 text-white/80 flex flex-col items-center justify-center gap-2 text-center px-6"
            data-testid="room-projector-offline"
          >
            <div className="text-sm font-medium">
              انقطع الاتصال — جاري إعادة الاتصال... · Disconnected — reconnecting to {roomSlug}...
            </div>
          </div>
        )}
      </div>
    );
  }

  const activeSlide = roomData?.state?.slides?.[0];

  if (roomStatus === 'offline') {
    return (
      <div className="relative w-screen h-screen bg-black overflow-hidden" data-testid="room-projector-offline">
        {roomData?.state?.isPresenting && !roomData.state.isBlackScreen && activeSlide && (
          <div className="w-full h-full opacity-25 pointer-events-none">
            <SlideCanvas
              slide={activeSlide}
              theme={DEFAULT_PRESENTATION_THEME}
              isPresenting
              isBlackScreen={false}
              isBlankScreen={false}
            />
          </div>
        )}
        <div className="absolute inset-0 bg-black/65 text-white/80 flex flex-col items-center justify-center gap-2 text-center px-6">
          <div className="text-sm font-medium">
            انقطع الاتصال — جاري إعادة الاتصال... · Disconnected — reconnecting to {roomSlug}...
          </div>
          {activeSlide && (
            <div className="text-xs text-white/45">
              آخر شريحة مستلمة غير متصلة حالياً · Showing dimmed last received slide
            </div>
          )}
        </div>
      </div>
    );
  }

  if (!roomData?.state?.isPresenting || roomData.state.isBlackScreen || !activeSlide) {
    return (
      <div className="w-screen h-screen bg-black text-white/40 flex items-center justify-center text-sm" data-testid="room-projector-idle">
        {roomData?.room?.name || roomSlug}
      </div>
    );
  }

  return (
    <div className="w-screen h-screen bg-black overflow-hidden" data-testid="room-projector-active" data-room={roomSlug}>
      <SlideCanvas
        slide={activeSlide}
        theme={DEFAULT_PRESENTATION_THEME}
        isPresenting
        isBlackScreen={false}
        isBlankScreen={false}
      />
    </div>
  );
};
