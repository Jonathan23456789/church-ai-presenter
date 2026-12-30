import crypto from 'node:crypto';
import fs from 'node:fs';
import type { WebSocket } from 'ws';
import { getDb } from './db';
import {
  getBilingualChapterComparison,
  getChapterVerses,
  getVersesRange,
  resolveBibleReference,
  searchBible,
} from './bibleService';
import { getHymnById, listHymns, recordHymnUse } from './hymnService';
import { getMediaById, getMediaFilePaths } from './mediaService';
import {
  buildAnnouncementSlide,
  getAnnouncementById,
  getPresentationTemplateById,
  getServicePlanV2,
  recordBibleUsage,
  recordServiceHistoryEntry,
} from './expansionService';
import { extractHymnFromPageUrl, importUniversalResultToLibrary } from './universalHymnFinder';
import { DEFAULT_PRESENTATION_THEME, applyThemePreset } from '../src/shared/presentationThemes';
import {
  buildBilingualBibleSlides,
  convertSectionsToPlaylistCues,
} from '../src/shared/servicePlannerUtils';
import {
  applyTransitionPreset,
  clampTransitionDurationMs,
  normalizeTransitionType,
} from '../src/shared/slideTransitions';
import type { IntentClassificationOutput } from './intentService';
import {
  getPendingRecoverySession,
  markRecoverySessionStatus,
  safeParseJson,
  upsertRecoveryCheckpoint,
} from './serviceFlowService';
import { getHymnChordSheet, getWorshipSetById } from './worshipService';
import { extractNextWordsPreview, stripChordProTags } from '../src/shared/chordProUtils';
import type {
  AiRequestStatus,
  BibleTranslationCode,
  BibleVerse,
  DisplayConfig,
  Hymn,
  MediaItem,
  MusicianStageState,
  PendingSuggestion,
  PresentationSlide,
  PresentationState,
  PresentationTheme,
  PreviewDeckState,
  ProjectorQrOverlay,
  ProviderStatusInfo,
  SecondaryOutputState,
  ServiceCueItem,
  ServiceCueKind,
  ServicePlaylistItem,
  ServiceTimelineState,
  SlideTransitionOverride,
  SpeakerHandoffState,
  StageDisplayState,
  ThemePresetId,
  TransitionPresetId,
  UILanguage,
  UniversalHymnResult,
  UniversalSearchResponse,
} from '../src/shared/types';

function generatePairingCode(): string {
  return String(crypto.randomInt(100000, 999999));
}

const DEFAULT_THEME: PresentationTheme = {
  ...DEFAULT_PRESENTATION_THEME,
};

const DEFAULT_DISPLAY_CONFIG: DisplayConfig = {
  multiDisplayMode: 'mirror',
  primaryDisplayLabel: '',
  secondaryDisplayLabel: '',
  rememberDisplays: true,
};

const state: PresentationState = {
  syncVersion: 1,
  updatedAt: new Date().toISOString(),
  isPresenting: true,
  isBlackScreen: false,
  isBlankScreen: false,
  isFrozen: false,
  isMicListening: false,
  autoDisplayAI: false, // NEVER unexpectedly interrupt a sermon unless explicitly enabled!
  currentSlideIndex: 0,
  slides: [
    {
      id: 'welcome-slide',
      itemType: 'custom',
      title: 'Church AI Presenter',
      subtitle: 'ترنيمة وآية — عرض ذكي للكنيسة',
      body: '«كَلِمَتُكَ سِرَاجٌ لِرِجْلِي وَنُورٌ لِسَبِيلِي»\nمزمور ١١٩ : ١٠٥',
      secondaryBody: 'Your word is a lamp to my feet, and a light for my path. — Psalm 119:105',
      direction: 'rtl',
      reference: 'مزمور ١١٩:١٠٥ · SVD / WEB',
    },
  ],
  activeTitle: 'Church AI Presenter',
  activeItemType: 'custom',
  videoControl: {
    playing: false,
    currentTimeSec: 0,
    durationSec: 0,
    volume: 1,
    muted: false,
    loop: false,
    commandSeq: 0,
  },
  preview: null,
  secondaryOutput: null,
  displayConfig: { ...DEFAULT_DISPLAY_CONFIG },
  servicePlaylist: [],
  activeCueId: null,
  serviceCues: [],
  speakerHandoff: {
    currentSpeaker: '',
    nextSpeaker: '',
    nextSegmentTitle: '',
    activeHandoff: null,
  },
  serviceTimeline: {
    serviceStartedAtMs: null,
    activeSegmentStartedAtMs: null,
    totalPlannedSec: 0,
    activeSegmentPlannedSec: 0,
    currentSegmentIndex: 0,
    previousSegmentTitle: '',
    currentSegmentTitle: '',
    nextSegmentTitle: '',
    completedPlannedSec: 0,
  },
  emergencyInterruptedCount: 0,
  stageDisplay: {
    timer: {
      running: false,
      mode: 'countup',
      durationSec: 2700,
      elapsedSec: 0,
      startedAtMs: null,
      updatedAt: new Date().toISOString(),
    },
    operatorNotes: '',
    activeServicePlanId: null,
    activeServiceTitle: '',
    currentSectionIndex: 0,
    sectionsSummary: [],
    speakerHandoff: {
      currentSpeaker: '',
      nextSpeaker: '',
      nextSegmentTitle: '',
      activeHandoff: null,
    },
  },
  musicianStage: {
    activeWorshipSetId: null,
    activeWorshipSetTitle: '',
    items: [],
    currentItemIndex: 0,
    currentHymnId: null,
    currentHymnTitle: '',
    nextHymnTitle: '',
    bpm: 0,
    timeSignature: '4/4',
    chordSheet: null,
    cuePreviewMode: 'next3words',
    nextWordsPreview: '',
    nextSectionLabel: '',
    nextSectionPreview: '',
  },
  theme: { ...DEFAULT_THEME },
  pairingCode: generatePairingCode(),
  connectedProjectors: 0,
  connectedRemotes: [],
  pendingSuggestions: [],
  lastTranscript: '',
};

interface EmergencyInterruptedSnapshot {
  id: string;
  reason: string;
  interruptedAt: string;
  activeCueId: string | null;
  currentSlideIndex: number;
  activeTitle: string;
  activeItemType: PresentationState['activeItemType'];
  slides: PresentationSlide[];
  activeHymnId?: number;
  activeMediaId?: number;
  activeBibleContext?: PresentationState['activeBibleContext'];
  isPresenting: boolean;
  isBlackScreen: boolean;
  isBlankScreen: boolean;
}

const interruptionStack: EmergencyInterruptedSnapshot[] = [];
let suppressRecoveryCheckpoint = false;

const recentTranscripts: string[] = [];
let lastUniversalSearch: UniversalSearchResponse | null = null;
let activeUniversalResult: UniversalHymnResult | null = null;

export interface SocketMeta {
  ws: WebSocket;
  role: 'operator' | 'projector' | 'remote' | 'stage' | 'audience';
  subRole?: 'operator' | 'worship_leader' | 'speaker' | 'audience';
  roomSlug: string;
  roomSyncMode: 'mirror_primary' | 'independent';
  qrTokenId?: string;
  studioSessionToken?: string;
  remoteId?: string;
  deviceName?: string;
}

const MAIN_SANCTUARY_ROOM_SLUG = 'main-sanctuary';

function isPrimaryBroadcastRecipient(client: SocketMeta, targetRoomSlug?: string): boolean {
  if (targetRoomSlug) {
    return client.roomSlug === targetRoomSlug;
  }
  return client.roomSlug === MAIN_SANCTUARY_ROOM_SLUG || client.roomSyncMode === 'mirror_primary';
}

const sockets = new Set<SocketMeta>();

export function getSetting(key: string, fallback = ''): string {
  const db = getDb();
  const row = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(key) as
    | { value: string }
    | undefined;
  return row ? row.value : fallback;
}

export function getAllSettings(): Record<string, string> {
  const db = getDb();
  const rows = db.prepare('SELECT key, value FROM app_settings').all() as Array<{
    key: string;
    value: string;
  }>;
  const out: Record<string, string> = {};
  for (const r of rows) out[r.key] = r.value;
  return out;
}

function persistTheme(theme: PresentationTheme) {
  try {
    const db = getDb();
    db.prepare('INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)').run(
      'projector_theme_json',
      JSON.stringify(theme)
    );
  } catch {
    // ignore if db unavailable during unit tests without db init
  }
}

function persistPlaylistCues(cues: ServicePlaylistItem[]) {
  try {
    const db = getDb();
    db.exec('DELETE FROM service_playlist_cues;');
    const stmt = db.prepare(
      'INSERT INTO service_playlist_cues (id, sort_order, cue_json) VALUES (?, ?, ?)'
    );
    cues.forEach((cue, idx) => {
      stmt.run(cue.id, idx, JSON.stringify(cue));
    });
  } catch {
    // ignore
  }
}

function loadPlaylistCues(): ServicePlaylistItem[] {
  try {
    const db = getDb();
    const rows = db
      .prepare('SELECT cue_json FROM service_playlist_cues ORDER BY sort_order ASC')
      .all() as Array<{ cue_json: string }>;
    return rows
      .map((r) => {
        try {
          return JSON.parse(r.cue_json) as ServicePlaylistItem;
        } catch {
          return null;
        }
      })
      .filter((x): x is ServicePlaylistItem => x !== null);
  } catch {
    return [];
  }
}

export function updateSettings(updates: Record<string, string | boolean | number>) {
  const db = getDb();
  const stmt = db.prepare('INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)');
  for (const [k, v] of Object.entries(updates)) {
    stmt.run(k, String(v));
  }
  if (typeof updates.auto_display !== 'undefined') {
    state.autoDisplayAI = String(updates.auto_display) === 'true';
  }
  if (typeof updates.projector_bg === 'string') {
    state.theme.backgroundImage = updates.projector_bg;
  }
  if (typeof updates.projector_font_size !== 'undefined') {
    state.theme.fontSize = Number(updates.projector_font_size) || 48;
  }
  if (typeof updates.projector_text_color === 'string') {
    state.theme.textColor = updates.projector_text_color;
  }
  if (typeof updates.projector_fade_ms !== 'undefined') {
    state.theme.fadeDurationMs = Number(updates.projector_fade_ms) || 350;
  }
  persistTheme(state.theme);
  broadcastState();
  return getAllSettings();
}

export function loadPersistedThemeOnBoot() {
  state.autoDisplayAI = getSetting('auto_display', 'false') === 'true';
  const themeJsonRaw = getSetting('projector_theme_json', '');
  if (themeJsonRaw) {
    try {
      const parsed = JSON.parse(themeJsonRaw) as Partial<PresentationTheme>;
      state.theme = { ...DEFAULT_THEME, ...parsed };
    } catch {
      state.theme = { ...DEFAULT_THEME };
    }
  } else {
    state.theme = {
      ...DEFAULT_THEME,
      backgroundImage: getSetting('projector_bg', DEFAULT_THEME.backgroundImage),
      fontSize: Number(getSetting('projector_font_size', String(DEFAULT_THEME.fontSize))) || DEFAULT_THEME.fontSize,
      textColor: getSetting('projector_text_color', DEFAULT_THEME.textColor),
      fadeDurationMs: Number(getSetting('projector_fade_ms', String(DEFAULT_THEME.fadeDurationMs))) || DEFAULT_THEME.fadeDurationMs,
    };
  }
  state.servicePlaylist = loadPlaylistCues();
  const displayRaw = getSetting('display_config_json', '');
  if (displayRaw) {
    try {
      const parsed = JSON.parse(displayRaw) as Partial<DisplayConfig>;
      state.displayConfig = { ...DEFAULT_DISPLAY_CONFIG, ...parsed };
    } catch {
      state.displayConfig = { ...DEFAULT_DISPLAY_CONFIG };
    }
  }
}

export function getState(): PresentationState {
  return {
    ...state,
    connectedProjectors: Array.from(sockets).filter((s) => s.role === 'projector').length,
    connectedRemotes: Array.from(sockets)
      .filter((s) => s.role === 'remote')
      .map((s) => ({
        id: s.remoteId || 'remote',
        deviceName: s.deviceName || 'Mobile Remote',
        connectedAt: new Date().toISOString(),
      })),
  };
}

export function getProjectorSafeState(): PresentationState {
  const full = getState();
  return {
    ...full,
    pairingCode: '',
    connectedRemotes: [],
    stageDisplay: undefined,
    musicianStage: undefined,
    activeCueId: undefined,
    serviceCues: [],
    speakerHandoff: undefined,
    serviceTimeline: undefined,
    emergencyInterruptedCount: undefined,
    pendingSuggestions: [],
    lastTranscript: '',
  };
}

function maybePersistRecoveryCheckpoint() {
  if (suppressRecoveryCheckpoint) return;
  const hasMeaningful =
    Boolean(state.stageDisplay?.activeServicePlanId) ||
    state.servicePlaylist.length > 0 ||
    Boolean(state.activeHymnId) ||
    Boolean(state.activeMediaId) ||
    Boolean(state.activeBibleContext) ||
    (state.slides.length > 0 && state.slides[0]?.id !== 'welcome-slide');
  if (!hasMeaningful) return;

  upsertRecoveryCheckpoint({
    servicePlanId: state.stageDisplay?.activeServicePlanId ?? null,
    serviceTitle: state.stageDisplay?.activeServiceTitle || state.activeTitle || '',
    activeCueId: state.activeCueId ?? null,
    activeSectionIndex: state.stageDisplay?.currentSectionIndex ?? 0,
    activeItemType: state.activeItemType,
    activeTitle: state.activeTitle,
    activeBibleContext: state.activeBibleContext,
    activeHymnId: state.activeHymnId,
    activeMediaId: state.activeMediaId,
    slideIndex: state.currentSlideIndex,
    playbackSec: state.videoControl?.currentTimeSec || 0,
    slides: state.slides,
    playlist: state.servicePlaylist,
    stageDisplay: state.stageDisplay,
  });
}

export function broadcastState() {
  state.syncVersion += 1;
  state.updatedAt = new Date().toISOString();
  state.emergencyInterruptedCount = interruptionStack.length;
  if (state.stageDisplay) {
    state.stageDisplay = {
      ...state.stageDisplay,
      speakerHandoff: state.speakerHandoff,
    };
  }
  maybePersistRecoveryCheckpoint();
  const snapshot = getState();
  const fullPayload = JSON.stringify({ type: 'state:sync', state: snapshot });
  const stagePayload = JSON.stringify({
    type: 'state:sync',
    state: {
      ...snapshot,
      pairingCode: '',
      connectedRemotes: [],
    },
  });
  const projectorPayload = JSON.stringify({
    type: 'state:sync',
    state: {
      ...snapshot,
      pairingCode: '',
      connectedRemotes: [],
      stageDisplay: undefined,
      musicianStage: undefined,
      activeCueId: undefined,
      serviceCues: [],
      speakerHandoff: undefined,
      serviceTimeline: undefined,
      emergencyInterruptedCount: undefined,
      pendingSuggestions: [],
      lastTranscript: '',
    },
  });
  for (const client of sockets) {
    if (client.ws.readyState === 1 && isPrimaryBroadcastRecipient(client)) {
      if (client.role === 'projector' || client.role === 'audience') {
        client.ws.send(projectorPayload);
      } else if (client.role === 'stage' && (client.subRole !== 'operator' || client.roomSlug !== MAIN_SANCTUARY_ROOM_SLUG)) {
        client.ws.send(stagePayload);
      } else {
        client.ws.send(fullPayload);
      }
    }
  }
}

export function broadcastProjectorCommand(
  command: 'fullscreen' | 'exit_fullscreen' | 'close',
  payload?: unknown,
  options?: { roomSlug?: string }
) {
  const msg = JSON.stringify({ type: 'projector:command', command, payload });
  for (const client of sockets) {
    if (client.ws.readyState === 1 && client.role === 'projector' && isPrimaryBroadcastRecipient(client, options?.roomSlug)) {
      client.ws.send(msg);
    }
  }
}

export function setProjectorQrOverlay(overlay: ProjectorQrOverlay): PresentationState {
  // Strictly isolated overlay field: NEVER mutates slides, currentSlideIndex, preview, or live flags.
  state.projectorQrOverlay = overlay;
  broadcastState();
  return getState();
}

export function clearProjectorQrOverlay(): PresentationState {
  if (state.projectorQrOverlay) {
    state.projectorQrOverlay = null;
    broadcastState();
  }
  return getState();
}

export function broadcastScopedEvent(
  eventType: string,
  payload: unknown,
  allowedRoles: Array<'operator' | 'projector' | 'remote' | 'stage' | 'audience'>,
  options?: { roomSlug?: string }
) {
  const msg = JSON.stringify({ type: eventType, payload, timestamp: new Date().toISOString() });
  const roleSet = new Set(allowedRoles);
  for (const client of sockets) {
    if (
      client.ws.readyState === 1 &&
      roleSet.has(client.role as 'operator' | 'projector' | 'remote' | 'stage' | 'audience') &&
      isPrimaryBroadcastRecipient(client, options?.roomSlug)
    ) {
      try {
        client.ws.send(msg);
      } catch {
        // ignore transient closed socket
      }
    }
  }
}

export function broadcastSearchProviderStatus(provider: ProviderStatusInfo) {
  const payload = JSON.stringify({ type: 'search:status', provider });
  for (const client of sockets) {
    if (client.ws.readyState === 1 && client.role === 'operator' && isPrimaryBroadcastRecipient(client)) {
      client.ws.send(payload);
    }
  }
}

export function broadcastSearchComplete(response: UniversalSearchResponse) {
  const payload = JSON.stringify({ type: 'search:complete', response });
  for (const client of sockets) {
    if (client.ws.readyState === 1 && client.role === 'operator' && isPrimaryBroadcastRecipient(client)) {
      client.ws.send(payload);
    }
  }
}

export function broadcastAiStatus(aiStatus: AiRequestStatus) {
  const payload = JSON.stringify({ type: 'ai:status', aiStatus });
  for (const client of sockets) {
    if (client.ws.readyState === 1 && client.role === 'operator' && isPrimaryBroadcastRecipient(client)) {
      client.ws.send(payload);
    }
  }
}

export function broadcastVisualSync(
  data: { ambientBackground?: unknown; calibration?: unknown; subtitleSettings?: unknown },
  options?: { roomSlug?: string }
) {
  const payload = JSON.stringify({ type: 'visual:sync', ...data });
  for (const client of sockets) {
    if (client.ws.readyState === 1 && isPrimaryBroadcastRecipient(client, options?.roomSlug)) {
      client.ws.send(payload);
    }
  }
}

export function broadcastRoomIsolatedEvent(roomSlug: string, eventType: string, payload: unknown): number {
  const msg = JSON.stringify({ type: eventType, room: roomSlug, state: payload });
  let sent = 0;
  for (const client of sockets) {
    if (client.ws.readyState === 1 && client.roomSlug === roomSlug) {
      try {
        client.ws.send(msg);
        sent += 1;
      } catch {
        // ignore transient closed socket
      }
    }
  }
  return sent;
}

export function getConnectedSocketsSummary(): {
  total: number;
  byRole: Record<string, number>;
  byRoom: Record<string, number>;
} {
  const byRole: Record<string, number> = {};
  const byRoom: Record<string, number> = {};
  for (const client of sockets) {
    byRole[client.role] = (byRole[client.role] || 0) + 1;
    byRoom[client.roomSlug] = (byRoom[client.roomSlug] || 0) + 1;
  }
  return { total: sockets.size, byRole, byRoom };
}

export function updateSocketRoomSyncMode(
  roomSlug: string,
  syncMode: 'mirror_primary' | 'independent',
  independentRoomState?: unknown
): number {
  let updated = 0;
  for (const client of sockets) {
    if (client.roomSlug === roomSlug && client.roomSlug !== MAIN_SANCTUARY_ROOM_SLUG) {
      const prevMode = client.roomSyncMode;
      client.roomSyncMode = syncMode;
      updated += 1;
      if (client.ws.readyState === 1) {
        try {
          const modePayload: Record<string, unknown> = {
            type: 'room:sync_mode',
            room: roomSlug,
            syncMode,
          };
          if (syncMode === 'independent' && independentRoomState !== undefined) {
            modePayload.state = independentRoomState;
          }
          client.ws.send(JSON.stringify(modePayload));
          if (prevMode !== 'mirror_primary' && syncMode === 'mirror_primary') {
            const syncPayload =
              client.role === 'projector' || client.role === 'audience'
                ? getProjectorSafeState()
                : client.role === 'stage'
                ? { ...getState(), pairingCode: '', connectedRemotes: [] }
                : getState();
            client.ws.send(JSON.stringify({ type: 'state:sync', state: syncPayload }));
          }
        } catch {
          // ignore transient closed socket
        }
      }
    }
  }
  return updated;
}

export function evictSocketsByRoomSlug(roomSlug: string, reason = 'Room deleted'): number {
  if (!roomSlug || roomSlug === MAIN_SANCTUARY_ROOM_SLUG) return 0;
  let closed = 0;
  for (const client of sockets) {
    if (client.roomSlug === roomSlug) {
      closed += 1;
      try {
        if (client.ws.readyState === 1) {
          client.ws.send(JSON.stringify({ type: 'error', code: 'ROOM_NOT_FOUND', message: reason }));
        }
        client.ws.close(4004, reason);
      } catch {
        // ignore closed socket error
      }
    }
  }
  return closed;
}

export function setLastUniversalSearch(response: UniversalSearchResponse) {
  lastUniversalSearch = response;
  broadcastSearchComplete(response);
}

export function getLastUniversalSearch(): UniversalSearchResponse | null {
  return lastUniversalSearch;
}

export function setActiveUniversalResult(item: UniversalHymnResult | null) {
  activeUniversalResult = item;
}

export function getActiveUniversalResult(): UniversalHymnResult | null {
  return activeUniversalResult;
}

export function registerSocket(
  ws: WebSocket,
  role: 'operator' | 'projector' | 'remote' | 'stage' | 'audience',
  deviceName?: string,
  authMeta?: {
    subRole?: 'operator' | 'worship_leader' | 'speaker' | 'audience';
    roomSlug?: string;
    roomSyncMode?: 'mirror_primary' | 'independent';
    qrTokenId?: string;
    studioSessionToken?: string;
  }
): SocketMeta {
  const roomSlug = authMeta?.roomSlug || MAIN_SANCTUARY_ROOM_SLUG;
  const roomSyncMode =
    roomSlug === MAIN_SANCTUARY_ROOM_SLUG
      ? 'mirror_primary'
      : authMeta?.roomSyncMode === 'mirror_primary'
      ? 'mirror_primary'
      : 'independent';
  const meta: SocketMeta = {
    ws,
    role,
    subRole: authMeta?.subRole,
    roomSlug,
    roomSyncMode,
    qrTokenId: authMeta?.qrTokenId,
    studioSessionToken: authMeta?.studioSessionToken,
    remoteId: role === 'remote' ? crypto.randomUUID().slice(0, 8) : undefined,
    deviceName:
      deviceName ||
      (role === 'stage' ? 'Stage Display' : role === 'audience' ? 'Connect Audience' : 'Mobile Remote'),
  };
  sockets.add(meta);
  if (isPrimaryBroadcastRecipient(meta)) {
    const initialState =
      role === 'projector' || role === 'audience'
        ? getProjectorSafeState()
        : role === 'stage' && (authMeta?.subRole !== 'operator' || roomSlug !== MAIN_SANCTUARY_ROOM_SLUG)
        ? { ...getState(), pairingCode: '', connectedRemotes: [] }
        : getState();
    ws.send(JSON.stringify({ type: 'state:sync', state: initialState }));
    broadcastState();
  }
  return meta;
}

export function unregisterSocket(meta: SocketMeta) {
  sockets.delete(meta);
  if (isPrimaryBroadcastRecipient(meta)) {
    broadcastState();
  }
}

export function evictSocketsByQrTokenId(tokenId: string, reason = 'QR token revoked or rotated'): number {
  if (!tokenId) return 0;
  let closed = 0;
  for (const client of sockets) {
    if (client.qrTokenId === tokenId) {
      closed += 1;
      try {
        if (client.ws.readyState === 1) {
          client.ws.send(JSON.stringify({ type: 'error', code: 'QR_REVOKED', message: reason }));
        }
        client.ws.close(4003, reason);
      } catch {
        // ignore closed socket error
      }
    }
  }
  return closed;
}

export function evictSocketsByStudioSessionToken(rawToken: string, reason = 'Studio session revoked or rotated'): number {
  if (!rawToken) return 0;
  let closed = 0;
  for (const client of sockets) {
    if (client.studioSessionToken === rawToken) {
      closed += 1;
      try {
        if (client.ws.readyState === 1) {
          client.ws.send(JSON.stringify({ type: 'error', code: 'SESSION_REVOKED', message: reason }));
        }
        client.ws.close(4003, reason);
      } catch {
        // ignore closed socket error
      }
    }
  }
  return closed;
}

export function verifyPairingCode(code: string): boolean {
  return String(code || '').trim() === state.pairingCode;
}

export function regeneratePairingCode(): string {
  state.pairingCode = generatePairingCode();
  broadcastState();
  return state.pairingCode;
}

export function buildBibleSlides(
  verses: BibleVerse[],
  translation: BibleTranslationCode,
  groupSize = 1
): PresentationSlide[] {
  if (verses.length === 0) return [];
  const slides: PresentationSlide[] = [];
  const dir = translation === 'SVD' ? 'rtl' : 'ltr';

  for (let i = 0; i < verses.length; i += groupSize) {
    const chunk = verses.slice(i, i + groupSize);
    const first = chunk[0];
    const last = chunk[chunk.length - 1];
    const bookLabel = translation === 'SVD' ? first.book_name_ar || first.book_code : first.book_name_en || first.book_code;
    const verseRange = first.verse === last.verse ? `${first.verse}` : `${first.verse}-${last.verse}`;
    const ref = `${bookLabel} ${first.chapter}:${verseRange}`;

    slides.push({
      id: `bible-${translation}-${first.book_code}-${first.chapter}-${first.verse}-${last.verse}`,
      itemType: 'bible',
      title: ref,
      subtitle: translation === 'SVD' ? 'الكتاب المقدس — فانديك (SVD)' : 'World English Bible (WEB)',
      body: chunk.map((v) => (chunk.length > 1 ? `(${v.verse}) ${v.text}` : v.text)).join('\n'),
      direction: dir,
      reference: `${ref} · ${translation}`,
    });
  }
  return slides;
}

export function buildHymnSlides(hymn: Hymn): PresentationSlide[] {
  const dir = hymn.language === 'en' ? 'ltr' : 'rtl';
  return (hymn.slides || []).map((s, idx) => ({
    id: `hymn-${hymn.id}-${s.id || idx}-${Date.now().toString(36)}`,
    itemType: 'hymn',
    hymnId: hymn.id,
    title: hymn.title,
    subtitle: s.label,
    body: stripChordProTags(s.text_primary),
    secondaryBody: s.text_secondary ? stripChordProTags(s.text_secondary) : undefined,
    direction: dir,
    reference: `${hymn.title} · ${s.label}`,
    label: s.label,
  }));
}

export function buildMediaSlides(item: MediaItem): {
  slides: PresentationSlide[];
  activeItemType: PresentationState['activeItemType'];
} {
  if (item.media_type === 'presentation' && item.pptx_deck && item.pptx_deck.slides.length > 0) {
    return {
      activeItemType: 'pptx',
      slides: item.pptx_deck.slides.map((s) => ({
        id: `media-${item.id}-s${s.slideNumber}`,
        itemType: 'pptx_slide' as const,
        mediaId: item.id,
        title: item.title,
        subtitle: `${item.title} · ${s.slideNumber}/${item.pptx_deck!.slideCount}`,
        body: s.plainText || s.title,
        direction: /[\u0600-\u06FF]/.test(s.plainText) ? ('rtl' as const) : ('ltr' as const),
        reference: `${item.title} · Slide ${s.slideNumber}/${item.pptx_deck!.slideCount}`,
        label: s.title,
        pptxSlide: s,
        pptxWidthPt: item.pptx_deck!.widthPt,
        pptxHeightPt: item.pptx_deck!.heightPt,
      })),
    };
  }
  if (item.media_type === 'pdf') {
    const totalPages = Math.max(1, Number(item.slide_count || 1));
    const slides: PresentationSlide[] = [];
    for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
      slides.push({
        id: `media-pdf-${item.id}-p${pageNum}`,
        itemType: 'pdf_page',
        mediaId: item.id,
        title: item.title,
        subtitle: `${item.title} · ${pageNum}/${totalPages}`,
        body: `${item.title} — Page ${pageNum} / ${totalPages}`,
        direction: /[\u0600-\u06FF]/.test(item.title) ? 'rtl' : 'ltr',
        reference: `${item.title} · Page ${pageNum}/${totalPages}`,
        label: `Page ${pageNum}`,
        pdfUrl: item.stream_url,
        pdfPageNumber: pageNum,
        pdfTotalPages: totalPages,
      });
    }
    return {
      activeItemType: 'pdf',
      slides,
    };
  }
  if (item.media_type === 'image') {
    return {
      activeItemType: 'image',
      slides: [
        {
          id: `media-img-${item.id}`,
          itemType: 'image',
          mediaId: item.id,
          title: item.title,
          subtitle: item.category || undefined,
          body: item.description || item.title,
          direction: /[\u0600-\u06FF]/.test(item.title) ? 'rtl' : 'ltr',
          reference: item.title,
          imageUrl: item.stream_url,
          imageFit: state.theme.imageFit,
        },
      ],
    };
  }
  if (item.storage_status === 'external_embed' && item.embed_url) {
    return {
      activeItemType: item.media_type === 'presentation' ? 'pptx' : 'video',
      slides: [
        {
          id: `media-embed-${item.id}`,
          itemType: item.media_type === 'presentation' ? 'custom' : 'video',
          mediaId: item.id,
          title: item.title,
          subtitle: item.creator || item.provider || 'External Media',
          body: item.description || item.title,
          direction: /[\u0600-\u06FF]/.test(item.title) ? 'rtl' : 'ltr',
          reference: `${item.title} · ${item.provider || 'external'}`,
          imageUrl: item.thumbnail_url || undefined,
          embedUrl: item.embed_url,
          sourceUrl: item.original_url || item.source_url,
          provider: item.provider,
          providerContentId: item.provider_content_id || item.source_metadata?.providerVideoId || undefined,
          storageStatus: 'external_embed',
          playbackStrategy:
            item.playback_strategy ||
            (item.provider === 'google_slides' || item.provider === 'google_drive'
              ? 'AUTHORIZED_CLOUD_PREVIEW'
              : 'OFFICIAL_EMBED'),
          compatibilityStatus: item.compatibility_status || 'READY_TO_EMBED',
        },
      ],
    };
  }
  if (item.media_type === 'document') {
    const preview = item.source_metadata?.docxPreviewText || item.description || item.original_filename;
    return {
      activeItemType: 'custom',
      slides: [
        {
          id: `media-doc-${item.id}`,
          itemType: 'custom',
          mediaId: item.id,
          title: item.title,
          subtitle: item.category || 'Document',
          body: preview.slice(0, 1200),
          direction: /[\u0600-\u06FF]/.test(preview) ? 'rtl' : 'ltr',
          reference: item.original_filename,
        },
      ],
    };
  }
  if (item.media_type === 'video') {
    return {
      activeItemType: 'video',
      slides: [
        {
          id: `media-vid-${item.id}`,
          itemType: 'video',
          mediaId: item.id,
          title: item.title,
          subtitle: item.category || undefined,
          body: item.description || item.title,
          direction: /[\u0600-\u06FF]/.test(item.title) ? 'rtl' : 'ltr',
          reference: item.title,
          imageUrl: item.thumbnail_url || undefined,
          videoUrl: item.playable_url || item.stream_url,
          subtitleUrl: item.subtitle_url || undefined,
          provider: item.provider,
          storageStatus: item.storage_status || 'local',
          sourceUrl: item.source_url,
        },
      ],
    };
  }
  if (item.media_type === 'audio') {
    return {
      activeItemType: 'audio',
      slides: [
        {
          id: `media-aud-${item.id}`,
          itemType: 'audio',
          mediaId: item.id,
          title: item.title,
          subtitle: item.artist || item.category || 'Worship Audio',
          body: item.description || item.title,
          secondaryBody: item.artist || undefined,
          direction: /[\u0600-\u06FF]/.test(item.title) ? 'rtl' : 'ltr',
          reference: item.title,
          imageUrl: item.cover_url || undefined,
          audioUrl: item.playable_url || item.stream_url,
          artist: item.artist || undefined,
        },
      ],
    };
  }
  return {
    activeItemType: 'custom',
    slides: [
      {
        id: `media-item-${item.id}`,
        itemType: 'custom',
        mediaId: item.id,
        title: item.title,
        subtitle: item.category,
        body: item.title,
        secondaryBody: item.description || undefined,
        direction: /[\u0600-\u06FF]/.test(item.title) ? 'rtl' : 'ltr',
        reference: item.original_filename,
      },
    ],
  };
}

function recordPresentationHistory(
  itemType: string,
  title: string,
  reference: string,
  contentPreview: string,
  payload: unknown,
  sourceTrigger: string
) {
  const db = getDb();
  db.prepare(
    `INSERT INTO presentation_history (item_type, title, reference, content_preview, payload_json, source_trigger)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(itemType, title, reference, contentPreview.slice(0, 180), JSON.stringify(payload), sourceTrigger);
}

export function presentBibleVerses(
  verses: BibleVerse[],
  translation: BibleTranslationCode,
  options?: { groupSize?: number; startIndex?: number; sourceTrigger?: string }
) {
  if (verses.length === 0) throw new Error('No verses provided to present');
  const slides = buildBibleSlides(verses, translation, options?.groupSize || 1);
  const first = verses[0];
  const last = verses[verses.length - 1];
  state.slides = slides;
  state.currentSlideIndex = Math.max(0, Math.min(slides.length - 1, options?.startIndex || 0));
  state.isPresenting = true;
  state.isBlackScreen = false;
  state.isBlankScreen = false;
  state.activeItemType = 'bible';
  state.activeHymnId = undefined;
  state.activeMediaId = undefined;
  state.activeTitle = slides[state.currentSlideIndex].title;
  state.activeBibleContext = {
    translation,
    bookCode: first.book_code,
    chapter: first.chapter,
    verseStart: first.verse,
    verseEnd: last.verse,
  };
  state.videoControl = { ...state.videoControl, playing: false, mediaId: undefined };

  recordBibleUsage({
    translation,
    bookCode: first.book_code,
    chapter: first.chapter,
    verseStart: first.verse,
    verseEnd: last.verse,
    refLabel: state.activeTitle,
    sourceTrigger: options?.sourceTrigger || 'manual',
  });
  recordPresentationHistory(
    'bible',
    state.activeTitle,
    slides[0].reference || state.activeTitle,
    slides[0].body,
    { translation, bookCode: first.book_code, chapter: first.chapter, verses: verses.map((v) => v.verse) },
    options?.sourceTrigger || 'manual'
  );
  broadcastState();
  return getState();
}

export function presentHymn(
  hymn: Hymn,
  slideIndex = 0,
  sourceTrigger = 'manual'
) {
  const slides = buildHymnSlides(hymn);
  if (slides.length === 0) throw new Error('Hymn has no slides');
  state.slides = slides;
  state.currentSlideIndex = Math.max(0, Math.min(slides.length - 1, slideIndex));
  state.isPresenting = true;
  state.isBlackScreen = false;
  state.isBlankScreen = false;
  state.activeItemType = 'hymn';
  state.activeHymnId = hymn.id;
  state.activeMediaId = undefined;
  state.activeTitle = hymn.title;
  state.activeBibleContext = undefined;
  state.videoControl = { ...state.videoControl, playing: false, mediaId: undefined };

  recordHymnUse(hymn.id, state.currentSlideIndex, sourceTrigger);
  recordPresentationHistory(
    'hymn',
    hymn.title,
    `${hymn.language.toUpperCase()} · ${slides.length} slides`,
    slides[state.currentSlideIndex].body,
    { hymnId: hymn.id, slideIndex: state.currentSlideIndex },
    sourceTrigger
  );
  syncMusicianStageState();
  broadcastState();
  return getState();
}

/**
 * Propagate live lyric/slide edits immediately to the projector if the edited hymn is currently active on LIVE or PREVIEW.
 */
export function refreshLiveHymnIfActive(updatedHymn: Hymn): boolean {
  let changed = false;
  const freshSlides = buildHymnSlides(updatedHymn);
  if (freshSlides.length === 0) return false;

  if (state.activeItemType === 'hymn' && state.activeHymnId === updatedHymn.id) {
    state.slides = freshSlides;
    state.currentSlideIndex = Math.max(0, Math.min(freshSlides.length - 1, state.currentSlideIndex));
    state.activeTitle = updatedHymn.title;
    changed = true;
  }

  if (state.preview && state.preview.activeItemType === 'hymn' && state.preview.hymnId === updatedHymn.id) {
    state.preview = {
      ...state.preview,
      activeTitle: updatedHymn.title,
      slides: freshSlides,
      currentSlideIndex: Math.max(0, Math.min(freshSlides.length - 1, state.preview.currentSlideIndex)),
      updatedAt: new Date().toISOString(),
    };
    changed = true;
  }

  if (changed) {
    syncMusicianStageState();
    broadcastState();
  }
  return changed;
}

export function splitUniversalSlidesBalanced(
  item: UniversalHymnResult,
  maxLinesPerSlide = 4
): PresentationSlide[] {
  const dir = item.language === 'en' ? 'ltr' : 'rtl';
  const out: PresentationSlide[] = [];
  const srcSlides = item.slides || [];
  let outIdx = 0;

  for (const s of srcSlides) {
    const rawLines = (s.text_primary || '')
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    if (rawLines.length <= maxLinesPerSlide) {
      out.push({
        id: `univ-${item.id}-${outIdx}`,
        itemType: 'hymn',
        title: item.title,
        subtitle: `${s.label || `Slide ${outIdx + 1}`} · ${item.providerName}`,
        body: rawLines.join('\n') || s.text_primary,
        secondaryBody: s.text_secondary || undefined,
        direction: dir,
        reference: `${item.title} · ${item.providerName}`,
        label: s.label || `Slide ${outIdx + 1}`,
      });
      outIdx += 1;
      continue;
    }

    const totalParts = Math.ceil(rawLines.length / maxLinesPerSlide);
    for (let p = 0; p < totalParts; p++) {
      const slice = rawLines.slice(p * maxLinesPerSlide, (p + 1) * maxLinesPerSlide);
      const partLabel = totalParts > 1 ? `${s.label || 'المقطع'} (${p + 1}/${totalParts})` : s.label;
      out.push({
        id: `univ-${item.id}-${outIdx}`,
        itemType: 'hymn',
        title: item.title,
        subtitle: `${partLabel} · ${item.providerName}`,
        body: slice.join('\n'),
        secondaryBody: p === 0 ? s.text_secondary || undefined : undefined,
        direction: dir,
        reference: `${item.title} · ${item.providerName}`,
        label: partLabel,
      });
      outIdx += 1;
    }
  }

  return out;
}

export function previewUniversalResult(
  item: UniversalHymnResult,
  maxLinesPerSlide = 4
) {
  if (item.localHymnId) {
    const localHymn = getHymnById(item.localHymnId);
    if (localHymn) {
      activeUniversalResult = item;
      return previewHymn(localHymn, 0);
    }
  }
  const slides = splitUniversalSlidesBalanced(item, maxLinesPerSlide);
  if (slides.length === 0) {
    throw new Error('Selected online result has no retrieved lyrics slides yet');
  }
  activeUniversalResult = item;
  state.preview = {
    activeTitle: item.title,
    activeItemType: 'hymn',
    slides,
    currentSlideIndex: 0,
    updatedAt: new Date().toISOString(),
  };
  broadcastState();
  return getState();
}

export function presentUniversalResult(
  item: UniversalHymnResult,
  sourceTrigger = 'universal-search',
  maxLinesPerSlide = 4
) {
  if (item.localHymnId) {
    const localHymn = getHymnById(item.localHymnId);
    if (localHymn) {
      activeUniversalResult = item;
      return presentHymn(localHymn, 0, sourceTrigger);
    }
  }
  const slides = splitUniversalSlidesBalanced(item, maxLinesPerSlide);
  if (slides.length === 0) {
    throw new Error('Selected online result has no retrieved lyrics slides yet');
  }

  state.slides = slides;
  state.currentSlideIndex = 0;
  state.isPresenting = true;
  state.isBlackScreen = false;
  state.isBlankScreen = false;
  state.activeItemType = 'hymn';
  state.activeHymnId = undefined;
  state.activeMediaId = undefined;
  state.activeTitle = item.title;
  state.activeBibleContext = undefined;
  state.videoControl = { ...state.videoControl, playing: false, mediaId: undefined };
  activeUniversalResult = item;

  recordPresentationHistory(
    'hymn',
    item.title,
    `${item.providerName} · ${slides.length} slides`,
    slides[0].body,
    { providerId: item.providerId, sourceUrl: item.sourceUrl },
    sourceTrigger
  );
  broadcastState();
  return getState();
}

export function queueUniversalSuggestions(
  transcript: string,
  searchRes: UniversalSearchResponse,
  reason: string
): PendingSuggestion | undefined {
  const candidates = searchRes.results.slice(0, 3);
  let firstSug: PendingSuggestion | undefined;
  candidates.reverse().forEach((item, idx) => {
    const dir = item.language === 'en' ? 'ltr' : 'rtl';
    const previewSlides: PresentationSlide[] =
      item.slides && item.slides.length > 0
        ? item.slides.map((s, sIdx) => ({
            id: `univ-sug-${item.id}-${sIdx}`,
            itemType: 'hymn',
            title: item.title,
            subtitle: `${s.label} · ${item.providerName}`,
            body: s.text_primary,
            secondaryBody: s.text_secondary || undefined,
            direction: dir,
            reference: `${item.title} · ${item.providerName}`,
            label: s.label,
          }))
        : [
            {
              id: `univ-preview-${item.id}`,
              itemType: 'hymn',
              title: item.title,
              subtitle: item.providerName,
              body: item.snippet || item.title,
              direction: dir,
              reference: `${item.title} · ${item.providerName}`,
            },
          ];

    const sug: PendingSuggestion = {
      id: `sug-${Date.now()}-u-${idx}`,
      transcript,
      intent: 'HYMN_REQUEST',
      command: 'UNIVERSAL_SEARCH',
      confidence: item.matchScore || 0.85,
      reason: `${reason} (${item.providerName})`,
      referenceLabel: `${item.title} · ${item.providerName}`,
      slides: previewSlides,
      hymnId: item.localHymnId,
      universalResult: item,
      createdAt: new Date().toISOString(),
    };
    firstSug = sug;
    state.pendingSuggestions = [sug, ...state.pendingSuggestions].slice(0, 6);
  });
  broadcastState();
  return firstSug;
}

export function presentCustomSlide(input: {
  title: string;
  subtitle?: string;
  body: string;
  secondaryBody?: string;
  direction?: 'rtl' | 'ltr' | 'auto';
  sourceTrigger?: string;
}) {
  const dir = input.direction && input.direction !== 'auto'
    ? input.direction
    : /[\u0600-\u06FF]/.test(input.body)
    ? 'rtl'
    : 'ltr';

  const slide: PresentationSlide = {
    id: `custom-${Date.now()}`,
    itemType: 'custom',
    title: input.title.trim() || 'Custom Slide',
    subtitle: input.subtitle?.trim(),
    body: input.body.trim(),
    secondaryBody: input.secondaryBody?.trim(),
    direction: dir,
    reference: input.title.trim(),
  };

  state.slides = [slide];
  state.currentSlideIndex = 0;
  state.isPresenting = true;
  state.isBlackScreen = false;
  state.isBlankScreen = false;
  state.activeItemType = 'custom';
  state.activeHymnId = undefined;
  state.activeMediaId = undefined;
  state.activeTitle = slide.title;
  state.activeBibleContext = undefined;
  state.videoControl = { ...state.videoControl, playing: false, mediaId: undefined };

  recordPresentationHistory(
    'custom',
    slide.title,
    slide.subtitle || 'Custom Slide',
    slide.body,
    slide,
    input.sourceTrigger || 'manual'
  );
  broadcastState();
  return getState();
}

export function presentCustomDeck(input: {
  title: string;
  subtitle?: string;
  slides: Array<{
    title: string;
    subtitle?: string;
    body: string;
    secondaryBody?: string;
    direction?: 'rtl' | 'ltr' | 'auto';
  }>;
  sourceTrigger?: string;
}) {
  const deckTitle = input.title.trim() || 'Presentation Deck';
  const builtSlides: PresentationSlide[] = (input.slides || []).map((s, idx) => {
    const dir =
      s.direction && s.direction !== 'auto'
        ? s.direction
        : /[\u0600-\u06FF]/.test(`${s.title} ${s.body}`)
        ? 'rtl'
        : 'ltr';
    return {
      id: `custom-deck-${Date.now()}-${idx}`,
      itemType: 'custom',
      title: (s.title || deckTitle).trim(),
      subtitle: (s.subtitle || input.subtitle)?.trim(),
      body: (s.body || s.title || deckTitle).trim(),
      secondaryBody: s.secondaryBody?.trim(),
      direction: dir,
      reference: `${deckTitle} · ${idx + 1}/${Math.max(1, input.slides.length)}`,
      label: `${idx + 1}/${Math.max(1, input.slides.length)}`,
    };
  });
  if (builtSlides.length === 0) {
    throw new Error('Presentation deck requires at least one slide');
  }

  state.slides = builtSlides;
  state.currentSlideIndex = 0;
  state.isPresenting = true;
  state.isBlackScreen = false;
  state.isBlankScreen = false;
  state.activeItemType = 'custom';
  state.activeHymnId = undefined;
  state.activeMediaId = undefined;
  state.activeTitle = deckTitle;
  state.activeBibleContext = undefined;
  state.videoControl = { ...state.videoControl, playing: false, mediaId: undefined };

  recordPresentationHistory(
    'custom',
    deckTitle,
    `${builtSlides.length} slides`,
    builtSlides[0].body,
    builtSlides[0],
    input.sourceTrigger || 'manual'
  );
  broadcastState();
  return getState();
}

export function presentMediaItem(
  item: MediaItem,
  slideIndex = 0,
  sourceTrigger = 'media-center'
) {
  const built = buildMediaSlides(item);

  state.slides = built.slides;
  state.currentSlideIndex = Math.max(0, Math.min(built.slides.length - 1, slideIndex));
  state.isPresenting = true;
  state.isBlackScreen = false;
  state.isBlankScreen = false;
  state.activeItemType = built.activeItemType;
  state.activeHymnId = undefined;
  state.activeMediaId = item.id;
  state.activeTitle = item.title;
  state.activeBibleContext = undefined;

  if (built.activeItemType === 'video' || built.activeItemType === 'audio') {
    state.videoControl = {
      mediaId: item.id,
      playing: true,
      currentTimeSec: 0,
      durationSec: item.duration_ms ? item.duration_ms / 1000 : 0,
      volume: state.videoControl.volume ?? 1,
      muted: false,
      loop: false,
      seekTargetSec: 0,
      commandSeq: state.videoControl.commandSeq + 1,
    };
  } else {
    state.videoControl = { ...state.videoControl, playing: false, mediaId: undefined };
  }

  recordPresentationHistory(
    'media',
    item.title,
    `${item.media_type.toUpperCase()} · ${built.slides.length} slides`,
    built.slides[state.currentSlideIndex]?.body || item.title,
    { mediaId: item.id, slideIndex: state.currentSlideIndex },
    sourceTrigger
  );
  broadcastState();
  return getState();
}

// --- Preview / Stage Deck Independence ---

export function previewBibleVerses(
  verses: BibleVerse[],
  translation: BibleTranslationCode,
  groupSize = 1
) {
  if (verses.length === 0) throw new Error('No verses provided to preview');
  const slides = buildBibleSlides(verses, translation, groupSize);
  const first = verses[0];
  const last = verses[verses.length - 1];
  state.preview = {
    activeTitle: slides[0].title,
    activeItemType: 'bible',
    slides,
    currentSlideIndex: 0,
    bibleContext: {
      translation,
      bookCode: first.book_code,
      chapter: first.chapter,
      verseStart: first.verse,
      verseEnd: last.verse,
    },
    updatedAt: new Date().toISOString(),
  };
  broadcastState();
  return getState();
}

export function previewHymn(hymn: Hymn, slideIndex = 0) {
  const slides = buildHymnSlides(hymn);
  if (slides.length === 0) throw new Error('Hymn has no slides');
  state.preview = {
    activeTitle: hymn.title,
    activeItemType: 'hymn',
    slides,
    currentSlideIndex: Math.max(0, Math.min(slides.length - 1, slideIndex)),
    hymnId: hymn.id,
    updatedAt: new Date().toISOString(),
  };
  broadcastState();
  return getState();
}

export function previewMediaItem(item: MediaItem, slideIndex = 0, options?: { pageStart?: number; pageEnd?: number }) {
  const built = buildMediaSlides(item);
  let slides = built.slides;
  let nextIdx = slideIndex;
  if (
    item.media_type === 'pdf' &&
    typeof options?.pageStart === 'number' &&
    options.pageStart >= 1
  ) {
    const startIdx = Math.max(0, Math.min(built.slides.length - 1, Math.floor(options.pageStart) - 1));
    const endIdx =
      typeof options.pageEnd === 'number' && options.pageEnd >= options.pageStart
        ? Math.max(startIdx, Math.min(built.slides.length - 1, Math.floor(options.pageEnd) - 1))
        : startIdx;
    slides = built.slides.slice(startIdx, endIdx + 1);
    nextIdx = 0;
  }
  state.preview = {
    activeTitle: item.title,
    activeItemType: built.activeItemType,
    slides,
    currentSlideIndex: Math.max(0, Math.min(slides.length - 1, nextIdx)),
    mediaId: item.id,
    updatedAt: new Date().toISOString(),
  };
  broadcastState();
  return getState();
}

export function previewPresentationDeck(input: {
  activeTitle: string;
  activeItemType: PreviewDeckState['activeItemType'];
  slides: PresentationSlide[];
  startIndex?: number;
  mediaId?: number;
  hymnId?: number;
  bibleContext?: PreviewDeckState['bibleContext'];
}) {
  if (!input.slides || input.slides.length === 0) {
    throw new Error('Preview deck requires at least one slide');
  }
  const idx = Math.max(0, Math.min(input.slides.length - 1, Number(input.startIndex || 0)));
  state.preview = {
    activeTitle: (input.activeTitle || input.slides[idx]?.title || 'Preview Deck').trim(),
    activeItemType: input.activeItemType,
    slides: input.slides,
    currentSlideIndex: idx,
    mediaId: input.mediaId,
    hymnId: input.hymnId,
    bibleContext: input.bibleContext,
    updatedAt: new Date().toISOString(),
  };
  broadcastState();
  return getState();
}

export function presentPresentationDeck(input: {
  activeTitle: string;
  activeItemType: PresentationState['activeItemType'];
  slides: PresentationSlide[];
  startIndex?: number;
  mediaId?: number;
  hymnId?: number;
  bibleContext?: PresentationState['activeBibleContext'];
  sourceTrigger?: string;
}) {
  if (!input.slides || input.slides.length === 0) {
    throw new Error('Presentation deck requires at least one slide');
  }
  const idx = Math.max(0, Math.min(input.slides.length - 1, Number(input.startIndex || 0)));
  state.slides = input.slides;
  state.currentSlideIndex = idx;
  state.isPresenting = true;
  state.isBlackScreen = false;
  state.isBlankScreen = false;
  state.activeItemType = input.activeItemType;
  state.activeTitle = (input.activeTitle || input.slides[idx]?.title || 'Presentation').trim();
  state.activeMediaId = input.mediaId;
  state.activeHymnId = input.hymnId;
  state.activeBibleContext = input.bibleContext;
  state.videoControl = { ...state.videoControl, playing: false, mediaId: undefined };

  recordPresentationHistory(
    input.activeItemType === 'bible' || input.activeItemType === 'hymn' ? input.activeItemType : 'custom',
    state.activeTitle,
    `${input.activeItemType.toUpperCase()} · ${input.slides.length} slides`,
    input.slides[idx]?.body || state.activeTitle,
    { deckTitle: state.activeTitle, slideCount: input.slides.length, bibleContext: input.bibleContext },
    input.sourceTrigger || 'deck-present'
  );
  broadcastState();
  return getState();
}

export function previewCustomSlide(input: {
  title: string;
  subtitle?: string;
  body: string;
  secondaryBody?: string;
  direction?: 'rtl' | 'ltr' | 'auto';
}) {
  const dir = input.direction && input.direction !== 'auto'
    ? input.direction
    : /[\u0600-\u06FF]/.test(input.body)
    ? 'rtl'
    : 'ltr';

  const slide: PresentationSlide = {
    id: `custom-prev-${Date.now()}`,
    itemType: 'custom',
    title: input.title.trim() || 'Custom Slide',
    subtitle: input.subtitle?.trim(),
    body: input.body.trim(),
    secondaryBody: input.secondaryBody?.trim(),
    direction: dir,
    reference: input.title.trim(),
  };
  state.preview = {
    activeTitle: slide.title,
    activeItemType: 'custom',
    slides: [slide],
    currentSlideIndex: 0,
    updatedAt: new Date().toISOString(),
  };
  broadcastState();
  return getState();
}

export function previewCustomDeck(input: {
  title: string;
  subtitle?: string;
  slides: Array<{
    title: string;
    subtitle?: string;
    body: string;
    secondaryBody?: string;
    direction?: 'rtl' | 'ltr' | 'auto';
  }>;
}) {
  const deckTitle = input.title.trim() || 'Presentation Deck';
  const builtSlides: PresentationSlide[] = (input.slides || []).map((s, idx) => {
    const dir =
      s.direction && s.direction !== 'auto'
        ? s.direction
        : /[\u0600-\u06FF]/.test(`${s.title} ${s.body}`)
        ? 'rtl'
        : 'ltr';
    return {
      id: `custom-prev-deck-${Date.now()}-${idx}`,
      itemType: 'custom',
      title: (s.title || deckTitle).trim(),
      subtitle: (s.subtitle || input.subtitle)?.trim(),
      body: (s.body || s.title || deckTitle).trim(),
      secondaryBody: s.secondaryBody?.trim(),
      direction: dir,
      reference: `${deckTitle} · ${idx + 1}/${Math.max(1, input.slides.length)}`,
      label: `${idx + 1}/${Math.max(1, input.slides.length)}`,
    };
  });
  if (builtSlides.length === 0) {
    throw new Error('Preview deck requires at least one slide');
  }

  state.preview = {
    activeTitle: deckTitle,
    activeItemType: 'custom',
    slides: builtSlides,
    currentSlideIndex: 0,
    updatedAt: new Date().toISOString(),
  };
  broadcastState();
  return getState();
}

export function goToPreviewSlideIndex(index: number) {
  if (!state.preview || state.preview.slides.length === 0) return getState();
  const clamped = Math.max(0, Math.min(state.preview.slides.length - 1, index));
  state.preview = {
    ...state.preview,
    currentSlideIndex: clamped,
    activeTitle: state.preview.slides[clamped]?.title || state.preview.activeTitle,
    updatedAt: new Date().toISOString(),
  };
  broadcastState();
  return getState();
}

export function sendPreviewLive() {
  if (!state.preview || state.preview.slides.length === 0) {
    return getState();
  }
  const prev = state.preview;
  state.slides = prev.slides;
  state.currentSlideIndex = Math.max(0, Math.min(prev.slides.length - 1, prev.currentSlideIndex));
  state.activeItemType = prev.activeItemType;
  state.activeTitle = prev.slides[state.currentSlideIndex]?.title || prev.activeTitle;
  state.activeHymnId = prev.hymnId;
  state.activeMediaId = prev.mediaId;
  state.activeBibleContext = prev.bibleContext;
  state.isPresenting = true;
  state.isBlackScreen = false;
  state.isBlankScreen = false;

  if ((prev.activeItemType === 'video' || prev.activeItemType === 'audio') && prev.mediaId) {
    const media = getMediaById(prev.mediaId);
    state.videoControl = {
      mediaId: prev.mediaId,
      playing: true,
      currentTimeSec: 0,
      durationSec: media?.duration_ms ? media.duration_ms / 1000 : 0,
      volume: state.videoControl.volume ?? 1,
      muted: false,
      loop: false,
      seekTargetSec: 0,
      commandSeq: state.videoControl.commandSeq + 1,
    };
  } else {
    state.videoControl = { ...state.videoControl, playing: false, mediaId: undefined };
  }

  if (prev.hymnId) {
    recordHymnUse(prev.hymnId, state.currentSlideIndex, 'preview-go-live');
  }
  recordPresentationHistory(
    prev.activeItemType === 'hymn' || prev.activeItemType === 'bible' || prev.activeItemType === 'custom'
      ? prev.activeItemType
      : 'media',
    state.activeTitle,
    `${prev.activeItemType.toUpperCase()} · ${prev.slides.length} slides`,
    prev.slides[state.currentSlideIndex]?.body || state.activeTitle,
    { fromPreview: true, hymnId: prev.hymnId, mediaId: prev.mediaId },
    'preview-go-live'
  );
  syncMusicianStageState();
  broadcastState();
  return getState();
}

export function clearPreview() {
  state.preview = null;
  broadcastState();
  return getState();
}

// --- Live & Preview Slide Text Editing ---

export function editLiveSlideText(
  index: number,
  patch: { title?: string; subtitle?: string; body?: string; secondaryBody?: string; reference?: string }
) {
  if (!state.slides[index]) return getState();
  const current = state.slides[index];
  const updated: PresentationSlide = {
    ...current,
    ...(typeof patch.title === 'string' ? { title: patch.title } : {}),
    ...(typeof patch.subtitle === 'string' ? { subtitle: patch.subtitle } : {}),
    ...(typeof patch.body === 'string' ? { body: patch.body } : {}),
    ...(typeof patch.secondaryBody === 'string' ? { secondaryBody: patch.secondaryBody } : {}),
    ...(typeof patch.reference === 'string' ? { reference: patch.reference } : {}),
  };
  const nextSlides = [...state.slides];
  nextSlides[index] = updated;
  state.slides = nextSlides;
  if (index === state.currentSlideIndex) {
    state.activeTitle = updated.title;
  }
  broadcastState();
  return getState();
}

export function editPreviewSlideText(
  index: number,
  patch: { title?: string; subtitle?: string; body?: string; secondaryBody?: string; reference?: string }
) {
  if (!state.preview || !state.preview.slides[index]) return getState();
  const current = state.preview.slides[index];
  const updated: PresentationSlide = {
    ...current,
    ...(typeof patch.title === 'string' ? { title: patch.title } : {}),
    ...(typeof patch.subtitle === 'string' ? { subtitle: patch.subtitle } : {}),
    ...(typeof patch.body === 'string' ? { body: patch.body } : {}),
    ...(typeof patch.secondaryBody === 'string' ? { secondaryBody: patch.secondaryBody } : {}),
    ...(typeof patch.reference === 'string' ? { reference: patch.reference } : {}),
  };
  const nextSlides = [...state.preview.slides];
  nextSlides[index] = updated;
  state.preview = {
    ...state.preview,
    slides: nextSlides,
    activeTitle: index === state.preview.currentSlideIndex ? updated.title : state.preview.activeTitle,
    updatedAt: new Date().toISOString(),
  };
  broadcastState();
  return getState();
}

export function insertSlideAfterCurrent(input: {
  title: string;
  subtitle?: string;
  body: string;
  secondaryBody?: string;
  scope?: 'live' | 'preview';
}) {
  const title = (input.title || 'شريحة جديدة').trim();
  const body = (input.body || title).trim();
  const dir: 'rtl' | 'ltr' = /[\u0600-\u06FF]/.test(`${title} ${body}`) ? 'rtl' : 'ltr';
  const newSlide: PresentationSlide = {
    id: `custom-ins-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    itemType: 'custom',
    title,
    subtitle: input.subtitle?.trim(),
    body,
    secondaryBody: input.secondaryBody?.trim(),
    direction: dir,
    reference: title,
  };

  if (input.scope === 'preview') {
    if (!state.preview || state.preview.slides.length === 0) {
      return previewCustomSlide({ title, subtitle: input.subtitle, body, secondaryBody: input.secondaryBody, direction: dir });
    }
    const insertAt = Math.min(state.preview.slides.length, Math.max(0, state.preview.currentSlideIndex + 1));
    const nextSlides = [...state.preview.slides];
    nextSlides.splice(insertAt, 0, newSlide);
    state.preview = {
      ...state.preview,
      slides: nextSlides,
      currentSlideIndex: insertAt,
      activeTitle: newSlide.title,
      updatedAt: new Date().toISOString(),
    };
    broadcastState();
    return getState();
  }

  if (state.slides.length === 0) {
    return presentCustomSlide({ title, subtitle: input.subtitle, body, secondaryBody: input.secondaryBody, direction: dir, sourceTrigger: 'agent-v2-insert' });
  }
  const insertAt = Math.min(state.slides.length, Math.max(0, state.currentSlideIndex + 1));
  const nextSlides = [...state.slides];
  nextSlides.splice(insertAt, 0, newSlide);
  state.slides = nextSlides;
  state.currentSlideIndex = insertAt;
  state.activeTitle = newSlide.title;
  broadcastState();
  return getState();
}

export function deleteSlideAtIndex(index: number, scope: 'live' | 'preview' = 'live') {
  if (scope === 'preview') {
    if (!state.preview || state.preview.slides.length <= 1) {
      throw new Error('Cannot delete the only remaining slide in preview');
    }
    if (index < 0 || index >= state.preview.slides.length) {
      throw new Error(`Slide index ${index} is out of bounds`);
    }
    const nextSlides = state.preview.slides.filter((_, idx) => idx !== index);
    const nextIdx = Math.max(0, Math.min(nextSlides.length - 1, state.preview.currentSlideIndex >= index ? state.preview.currentSlideIndex - 1 : state.preview.currentSlideIndex));
    state.preview = {
      ...state.preview,
      slides: nextSlides,
      currentSlideIndex: nextIdx,
      activeTitle: nextSlides[nextIdx]?.title || state.preview.activeTitle,
      updatedAt: new Date().toISOString(),
    };
    broadcastState();
    return getState();
  }

  if (state.slides.length <= 1) {
    throw new Error('Cannot delete the only remaining active slide');
  }
  if (index < 0 || index >= state.slides.length) {
    throw new Error(`Slide index ${index} is out of bounds`);
  }
  const nextSlides = state.slides.filter((_, idx) => idx !== index);
  const nextIdx = Math.max(0, Math.min(nextSlides.length - 1, state.currentSlideIndex >= index ? state.currentSlideIndex - 1 : state.currentSlideIndex));
  state.slides = nextSlides;
  state.currentSlideIndex = nextIdx;
  state.activeTitle = nextSlides[nextIdx]?.title || state.activeTitle;
  broadcastState();
  return getState();
}

export function reorderSlideIndex(fromIndex: number, toIndex: number, scope: 'live' | 'preview' = 'live') {
  if (scope === 'preview') {
    if (!state.preview || state.preview.slides.length < 2) return getState();
    const len = state.preview.slides.length;
    const from = Math.max(0, Math.min(len - 1, fromIndex));
    const to = Math.max(0, Math.min(len - 1, toIndex));
    if (from === to) return getState();
    const nextSlides = [...state.preview.slides];
    const [moved] = nextSlides.splice(from, 1);
    nextSlides.splice(to, 0, moved);
    state.preview = {
      ...state.preview,
      slides: nextSlides,
      currentSlideIndex: to,
      activeTitle: moved.title,
      updatedAt: new Date().toISOString(),
    };
    broadcastState();
    return getState();
  }

  if (state.slides.length < 2) return getState();
  const len = state.slides.length;
  const from = Math.max(0, Math.min(len - 1, fromIndex));
  const to = Math.max(0, Math.min(len - 1, toIndex));
  if (from === to) return getState();
  const nextSlides = [...state.slides];
  const [moved] = nextSlides.splice(from, 1);
  nextSlides.splice(to, 0, moved);
  state.slides = nextSlides;
  state.currentSlideIndex = to;
  state.activeTitle = moved.title;
  broadcastState();
  return getState();
}

// --- Multi-Display & Independent Secondary Channel ---

export function updateDisplayConfig(patch: Partial<DisplayConfig>) {
  state.displayConfig = {
    ...state.displayConfig,
    ...patch,
  };
  try {
    getDb()
      .prepare('INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)')
      .run('display_config_json', JSON.stringify(state.displayConfig));
  } catch {
    // ignore if db unavailable
  }
  broadcastState();
  return getState();
}

export function sendPreviewToSecondary() {
  if (!state.preview || state.preview.slides.length === 0) {
    return getState();
  }
  const prev = state.preview;
  state.secondaryOutput = {
    activeTitle: prev.slides[prev.currentSlideIndex]?.title || prev.activeTitle,
    activeItemType: prev.activeItemType,
    slides: prev.slides,
    currentSlideIndex: Math.max(0, Math.min(prev.slides.length - 1, prev.currentSlideIndex)),
    isPresenting: true,
    isBlackScreen: false,
    isBlankScreen: false,
    updatedAt: new Date().toISOString(),
  };
  broadcastState();
  return getState();
}

export function updateSecondaryControls(updates: {
  isPresenting?: boolean;
  isBlackScreen?: boolean;
  isBlankScreen?: boolean;
  slideIndex?: number;
  delta?: number;
}) {
  if (!state.secondaryOutput) return getState();
  const next: SecondaryOutputState = { ...state.secondaryOutput };
  if (typeof updates.isPresenting === 'boolean') next.isPresenting = updates.isPresenting;
  if (typeof updates.isBlackScreen === 'boolean') {
    next.isBlackScreen = updates.isBlackScreen;
    if (updates.isBlackScreen) next.isBlankScreen = false;
  }
  if (typeof updates.isBlankScreen === 'boolean') {
    next.isBlankScreen = updates.isBlankScreen;
    if (updates.isBlankScreen) next.isBlackScreen = false;
  }
  if (typeof updates.slideIndex === 'number' && next.slides.length > 0) {
    next.currentSlideIndex = Math.max(0, Math.min(next.slides.length - 1, updates.slideIndex));
  }
  if (typeof updates.delta === 'number' && next.slides.length > 0) {
    next.currentSlideIndex = Math.max(0, Math.min(next.slides.length - 1, next.currentSlideIndex + updates.delta));
  }
  next.activeTitle = next.slides[next.currentSlideIndex]?.title || next.activeTitle;
  next.updatedAt = new Date().toISOString();
  state.secondaryOutput = next;
  broadcastState();
  return getState();
}

export function clearSecondaryOutput() {
  state.secondaryOutput = null;
  broadcastState();
  return getState();
}

// --- Video Remote Control & Telemetry ---

export function controlLiveVideo(cmd: {
  action?: string;
  playing?: boolean;
  stop?: boolean;
  replay?: boolean;
  seekToSec?: number;
  seekDeltaSec?: number;
  seekPercent?: number;
  volume?: number;
  volumeDelta?: number;
  muted?: boolean;
  loop?: boolean;
  playbackRate?: number;
}) {
  const next = { ...state.videoControl };
  const act = typeof cmd.action === 'string' ? cmd.action.toLowerCase() : undefined;

  if (cmd.stop || act === 'stop') {
    next.playing = false;
    next.stopRequested = true;
    next.seekTargetSec = 0;
    next.currentTimeSec = 0;
  } else if (cmd.replay || act === 'replay') {
    next.playing = true;
    next.stopRequested = false;
    next.seekTargetSec = 0;
    next.currentTimeSec = 0;
  } else {
    next.stopRequested = false;
    if (act === 'play' || act === 'resume') next.playing = true;
    else if (act === 'pause') next.playing = false;
    else if (typeof cmd.playing === 'boolean') next.playing = cmd.playing;

    if (typeof cmd.seekToSec === 'number' && Number.isFinite(cmd.seekToSec)) {
      const dur = next.durationSec > 0 ? next.durationSec : Infinity;
      next.seekTargetSec = Math.max(0, Math.min(dur, cmd.seekToSec));
      next.currentTimeSec = next.seekTargetSec;
    } else if (typeof cmd.seekDeltaSec === 'number' && Number.isFinite(cmd.seekDeltaSec)) {
      const dur = next.durationSec > 0 ? next.durationSec : Infinity;
      next.seekTargetSec = Math.max(0, Math.min(dur, (next.currentTimeSec || 0) + cmd.seekDeltaSec));
      next.currentTimeSec = next.seekTargetSec;
    } else if (
      typeof cmd.seekPercent === 'number' &&
      Number.isFinite(cmd.seekPercent) &&
      next.durationSec > 0
    ) {
      const pct = Math.max(0, Math.min(100, cmd.seekPercent)) / 100;
      next.seekTargetSec = Math.max(0, next.durationSec * pct);
      next.currentTimeSec = next.seekTargetSec;
    } else {
      delete next.seekTargetSec;
    }
  }

  if (act === 'mute') next.muted = true;
  else if (act === 'unmute') next.muted = false;
  else if (typeof cmd.muted === 'boolean') next.muted = cmd.muted;

  if (typeof cmd.volume === 'number' && Number.isFinite(cmd.volume)) {
    next.volume = Math.max(0, Math.min(1, cmd.volume));
    if (next.volume > 0 && cmd.muted === undefined && act !== 'mute') {
      next.muted = false;
    }
  } else if (typeof cmd.volumeDelta === 'number' && Number.isFinite(cmd.volumeDelta)) {
    next.volume = Math.max(0, Math.min(1, Number(((next.volume ?? 1) + cmd.volumeDelta).toFixed(2))));
    if (next.volume > 0 && act !== 'mute') next.muted = false;
    if (next.volume === 0) next.muted = true;
  }

  if (typeof cmd.playbackRate === 'number' && Number.isFinite(cmd.playbackRate)) {
    next.playbackRate = Math.max(0.25, Math.min(2, Number(cmd.playbackRate.toFixed(2))));
  }

  if (typeof cmd.loop === 'boolean') next.loop = cmd.loop;
  next.commandSeq += 1;
  state.videoControl = next;
  broadcastState();
  return getState();
}

export function getVideoPlaybackStateSummary() {
  const slide = state.slides[state.currentSlideIndex];
  const isMedia =
    state.activeItemType === 'video' ||
    state.activeItemType === 'audio' ||
    slide?.itemType === 'video' ||
    slide?.itemType === 'audio' ||
    slide?.storageStatus === 'external_embed';
  return {
    hasActiveMedia: Boolean(isMedia && (state.activeMediaId || slide?.embedUrl || slide?.videoUrl || slide?.audioUrl)),
    activeItemType: state.activeItemType,
    activeTitle: state.activeTitle,
    mediaId: state.activeMediaId ?? slide?.mediaId ?? null,
    provider: slide?.provider ?? (slide?.storageStatus === 'external_embed' ? 'direct' : 'local'),
    playbackStrategy: slide?.playbackStrategy ?? (slide?.storageStatus === 'external_embed' ? 'OFFICIAL_EMBED' : 'NATIVE_VIDEO'),
    playing: Boolean(state.videoControl.playing),
    currentTimeSec: Number((state.videoControl.currentTimeSec || 0).toFixed(1)),
    durationSec: Number((state.videoControl.durationSec || 0).toFixed(1)),
    volume: Number((state.videoControl.volume ?? 1).toFixed(2)),
    volumePct: Math.round((state.videoControl.volume ?? 1) * 100),
    muted: Boolean(state.videoControl.muted),
    loop: Boolean(state.videoControl.loop),
    playbackRate: state.videoControl.playbackRate ?? 1,
    commandSeq: state.videoControl.commandSeq,
  };
}

export function updateVideoTelemetry(telemetry: {
  currentTimeSec?: number;
  durationSec?: number;
  playing?: boolean;
  playbackRate?: number;
}) {
  let changed = false;
  const next = { ...state.videoControl };
  delete next.seekTargetSec;
  if (typeof telemetry.currentTimeSec === 'number' && Number.isFinite(telemetry.currentTimeSec)) {
    if (Math.abs(next.currentTimeSec - telemetry.currentTimeSec) >= 0.2) {
      next.currentTimeSec = telemetry.currentTimeSec;
      changed = true;
    }
  }
  if (typeof telemetry.durationSec === 'number' && Number.isFinite(telemetry.durationSec) && telemetry.durationSec > 0) {
    if (Math.abs(next.durationSec - telemetry.durationSec) >= 0.2) {
      next.durationSec = telemetry.durationSec;
      changed = true;
    }
  }
  if (typeof telemetry.playing === 'boolean' && next.playing !== telemetry.playing) {
    next.playing = telemetry.playing;
    changed = true;
  }
  if (typeof telemetry.playbackRate === 'number' && Number.isFinite(telemetry.playbackRate)) {
    const clamped = Math.max(0.25, Math.min(2, Number(telemetry.playbackRate.toFixed(2))));
    if (next.playbackRate !== clamped) {
      next.playbackRate = clamped;
      changed = true;
    }
  }
  if (changed) {
    state.videoControl = next;
    broadcastState();
  }
  return getState();
}

// --- Service Playlist / Cue List & Service Flow ---

function findNextActiveCueIndex(cues: ServicePlaylistItem[], afterIndex: number): number {
  for (let i = afterIndex + 1; i < cues.length; i++) {
    if (!cues[i].skipped) return i;
  }
  return -1;
}

function findPrevActiveCueIndex(cues: ServicePlaylistItem[], beforeIndex: number): number {
  for (let i = beforeIndex - 1; i >= 0; i--) {
    if (!cues[i].skipped) return i;
  }
  return -1;
}

function syncServiceFlowState(
  activeCueId: string | null,
  options?: { startServiceIfUnstarted?: boolean; preserveSegmentStart?: boolean }
) {
  const cues = state.servicePlaylist || [];
  const totalPlannedSec = cues.reduce((sum, c) => sum + (c.skipped ? 0 : Math.max(0, Number(c.durationSec) || 0)), 0);
  const idx = activeCueId ? cues.findIndex((c) => c.id === activeCueId) : -1;
  const effectiveIdx = idx >= 0 ? idx : 0;
  const currentCue = cues[effectiveIdx];
  const prevIdx = idx >= 0 ? findPrevActiveCueIndex(cues, idx) : -1;
  const nextIdx = idx >= 0 ? findNextActiveCueIndex(cues, idx) : cues.findIndex((c) => !c.skipped && c.id !== currentCue?.id);
  const prevCue = prevIdx >= 0 ? cues[prevIdx] : undefined;
  const nextCue = nextIdx >= 0 ? cues[nextIdx] : undefined;

  let completedPlannedSec = 0;
  if (idx > 0) {
    for (let i = 0; i < idx; i++) {
      if (!cues[i].skipped) completedPlannedSec += Math.max(0, Number(cues[i].durationSec) || 0);
    }
  }

  const nowMs = Date.now();
  const prevTimeline: ServiceTimelineState = state.serviceTimeline || {
    serviceStartedAtMs: null,
    activeSegmentStartedAtMs: null,
    totalPlannedSec: 0,
    activeSegmentPlannedSec: 0,
    currentSegmentIndex: 0,
    previousSegmentTitle: '',
    currentSegmentTitle: '',
    nextSegmentTitle: '',
    completedPlannedSec: 0,
  };

  const serviceStartedAtMs =
    prevTimeline.serviceStartedAtMs ??
    (options?.startServiceIfUnstarted ? nowMs : null);
  const activeSegmentStartedAtMs =
    options?.preserveSegmentStart && prevTimeline.activeSegmentStartedAtMs
      ? prevTimeline.activeSegmentStartedAtMs
      : activeCueId
      ? nowMs
      : prevTimeline.activeSegmentStartedAtMs;

  state.activeCueId = activeCueId;
  state.serviceTimeline = {
    serviceStartedAtMs,
    activeSegmentStartedAtMs,
    totalPlannedSec,
    activeSegmentPlannedSec: currentCue && !currentCue.skipped ? Math.max(0, Number(currentCue.durationSec) || 0) : 0,
    currentSegmentIndex: Math.max(0, effectiveIdx),
    previousSegmentTitle: prevCue?.title || '',
    currentSegmentTitle: currentCue?.title || '',
    nextSegmentTitle: nextCue?.title || '',
    completedPlannedSec,
  };

  const prevHandoff = state.speakerHandoff || {
    currentSpeaker: '',
    nextSpeaker: '',
    nextSegmentTitle: '',
    activeHandoff: null,
  };

  state.speakerHandoff = {
    ...prevHandoff,
    currentSpeaker: currentCue?.speakerName || '',
    nextSpeaker: nextCue?.speakerName || '',
    nextSegmentTitle: nextCue?.title || '',
  };

  if (state.stageDisplay) {
    state.stageDisplay = {
      ...state.stageDisplay,
      currentSectionIndex:
        state.stageDisplay.sectionsSummary.length > 0
          ? Math.max(0, Math.min(state.stageDisplay.sectionsSummary.length - 1, effectiveIdx))
          : 0,
      speakerHandoff: state.speakerHandoff,
    };
  }

  // Generate discreet operator cues for active & next cue if they carry a cueNote (never auto-executes)
  const existingCues = [...(state.serviceCues || [])];
  const maybeQueueCueReminder = (cueItem: ServicePlaylistItem | undefined, prefix: string) => {
    if (!cueItem?.cueNote || !cueItem.cueNote.trim()) return;
    const dup = existingCues.some((c) => c.segmentId === cueItem.id && c.note === cueItem.cueNote && !c.dismissed);
    if (!dup) {
      existingCues.unshift({
        id: `scue-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        segmentId: cueItem.id,
        title: `${prefix}${cueItem.title}`,
        note: cueItem.cueNote.trim(),
        cueKind: cueItem.cueKind || 'general',
        triggeredAt: new Date().toISOString(),
        dismissed: false,
      });
    }
  };
  if (idx >= 0) {
    maybeQueueCueReminder(currentCue, '');
    if (nextCue?.cueNote) {
      maybeQueueCueReminder(nextCue, 'Up Next · ');
    }
  }
  state.serviceCues = existingCues.slice(0, 12);
}

function cuesMatchTarget(a: ServicePlaylistItem, b: Omit<ServicePlaylistItem, 'id' | 'addedAt'>): boolean {
  if (a.itemType !== b.itemType) return false;
  if (a.itemType === 'hymn' && a.hymnId && b.hymnId) return a.hymnId === b.hymnId;
  if ((a.itemType === 'image' || a.itemType === 'video' || a.itemType === 'audio' || a.itemType === 'pptx' || a.itemType === 'pdf') && a.mediaId && b.mediaId) {
    return a.mediaId === b.mediaId && (a.pdfPageStart || 0) === (b.pdfPageStart || 0);
  }
  if (a.itemType === 'announcement' && a.announcementId && b.announcementId) {
    return a.announcementId === b.announcementId;
  }
  if (a.itemType === 'bible' && a.bibleRef && b.bibleRef) {
    return (
      a.bibleRef.translation === b.bibleRef.translation &&
      a.bibleRef.bookCode === b.bibleRef.bookCode &&
      a.bibleRef.chapter === b.bibleRef.chapter &&
      a.bibleRef.verseStart === b.bibleRef.verseStart &&
      a.bibleRef.verseEnd === b.bibleRef.verseEnd
    );
  }
  return a.title.trim() === b.title.trim() && (a.customSlide?.body || '') === (b.customSlide?.body || '');
}

export function addPlaylistCue(
  input: Omit<ServicePlaylistItem, 'id' | 'addedAt'>,
  options?: { preventDuplicate?: boolean }
) {
  if (options?.preventDuplicate && state.servicePlaylist.some((existing) => cuesMatchTarget(existing, input))) {
    return getState();
  }
  const cue: ServicePlaylistItem = {
    ...input,
    id: `cue-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    addedAt: new Date().toISOString(),
  };
  state.servicePlaylist = [...state.servicePlaylist, cue];
  persistPlaylistCues(state.servicePlaylist);
  syncServiceFlowState(state.activeCueId ?? null, { preserveSegmentStart: true });
  broadcastState();
  return getState();
}

export interface PlaylistCueValidationResult {
  cueId: string;
  title: string;
  itemType: ServicePlaylistItem['itemType'];
  available: boolean;
  reason?: string;
  actionAr?: string;
  actionEn?: string;
}

export interface PlaylistReadinessSummary {
  totalCues: number;
  activeCues: number;
  readyCount: number;
  unavailableCount: number;
  ready: boolean;
  items: PlaylistCueValidationResult[];
  summaryAr: string;
  summaryEn: string;
}

export function validateServicePlaylistReadiness(): PlaylistReadinessSummary {
  const results: PlaylistCueValidationResult[] = [];
  let activeCues = 0;
  let readyCount = 0;
  let unavailableCount = 0;

  for (const cue of state.servicePlaylist) {
    if (cue.skipped) continue;
    activeCues += 1;
    let available = true;
    let reason: string | undefined;
    let actionAr: string | undefined;
    let actionEn: string | undefined;

    if (cue.itemType === 'hymn') {
      const hymn = cue.hymnId ? getHymnById(cue.hymnId) : null;
      if (!hymn) {
        available = false;
        reason = 'HYMN_NOT_FOUND';
        actionAr = 'هذه الترنيمة محذوفة أو غير متوفرة في المكتبة.';
        actionEn = 'This hymn was deleted or is missing from the library.';
      } else if (!Array.isArray(hymn.slides) || hymn.slides.length === 0) {
        available = false;
        reason = 'HYMN_EMPTY_SLIDES';
        actionAr = 'لا تحتوي هذه الترنيمة على شرائح كلمات.';
        actionEn = 'This hymn has no lyric slides.';
      }
    } else if (
      cue.itemType === 'image' ||
      cue.itemType === 'video' ||
      cue.itemType === 'audio' ||
      cue.itemType === 'pptx' ||
      cue.itemType === 'pdf'
    ) {
      const media = cue.mediaId ? getMediaById(cue.mediaId) : null;
      if (!media) {
        if (!cue.customSlide?.body && !cue.customDeck?.slides?.length) {
          available = false;
          reason = 'MEDIA_NOT_FOUND';
          actionAr = 'ملف الوسائط المرتبط غير موجود في المكتبة.';
          actionEn = 'Linked media item no longer exists in Media Center.';
        }
      } else if (media.storage_status === 'local') {
        const paths = getMediaFilePaths(media.id);
        const abs = paths?.absPlayablePath || paths?.absOriginalPath || '';
        if (!abs || !fs.existsSync(abs)) {
          available = false;
          reason = 'LOCAL_FILE_MISSING';
          actionAr = 'ملف الوسائط المحلي غير موجود على القرص.';
          actionEn = 'Local media file is missing on disk.';
        }
      }
    } else if (cue.itemType === 'bible' && cue.bibleRef) {
      const verses = getVersesRange(
        cue.bibleRef.translation,
        cue.bibleRef.bookCode,
        cue.bibleRef.chapter,
        cue.bibleRef.verseStart,
        cue.bibleRef.verseEnd
      );
      if (verses.length === 0) {
        available = false;
        reason = 'BIBLE_VERSES_NOT_FOUND';
        actionAr = 'الآيات المرتبطة غير موجودة في الترجمة المحددة.';
        actionEn = 'Linked Bible verses were not found.';
      }
    } else if (cue.itemType === 'announcement' && cue.announcementId) {
      const ann = getAnnouncementById(cue.announcementId);
      if (!ann && !cue.customSlide?.body) {
        available = false;
        reason = 'ANNOUNCEMENT_NOT_FOUND';
        actionAr = 'الإعلان المرتبط لم يعد متوفراً.';
        actionEn = 'Linked announcement was deleted.';
      }
    }

    if (available) readyCount += 1;
    else unavailableCount += 1;

    results.push({
      cueId: cue.id,
      title: cue.title,
      itemType: cue.itemType,
      available,
      reason,
      actionAr,
      actionEn,
    });
  }

  const ready = activeCues > 0 && unavailableCount === 0;
  const summaryAr =
    activeCues === 0
      ? 'قائمة الخدمة فارغة حالياً.'
      : unavailableCount > 0
      ? `تم العثور على ${unavailableCount} عنصر غير متاح في قائمة الخدمة (${readyCount}/${activeCues} جاهز).`
      : `جميع العناصر النشطة جاهزة للعرض (${readyCount}/${activeCues}).`;
  const summaryEn =
    activeCues === 0
      ? 'Service queue is currently empty.'
      : unavailableCount > 0
      ? `${unavailableCount} unavailable item(s) detected in playlist (${readyCount}/${activeCues} ready).`
      : `All active cues verified and ready (${readyCount}/${activeCues}).`;

  return {
    totalCues: state.servicePlaylist.length,
    activeCues,
    readyCount,
    unavailableCount,
    ready,
    items: results,
    summaryAr,
    summaryEn,
  };
}

export function duplicatePlaylistCue(cueId: string) {
  const idx = state.servicePlaylist.findIndex((c) => c.id === cueId);
  if (idx === -1) throw new Error('Playlist cue not found');
  const orig = state.servicePlaylist[idx];
  const copy: ServicePlaylistItem = {
    ...JSON.parse(JSON.stringify(orig)),
    id: `cue-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title: `${orig.title} (Copy)`,
    addedAt: new Date().toISOString(),
  };
  const next = [...state.servicePlaylist];
  next.splice(idx + 1, 0, copy);
  state.servicePlaylist = next;
  persistPlaylistCues(state.servicePlaylist);
  syncServiceFlowState(state.activeCueId ?? null, { preserveSegmentStart: true });
  broadcastState();
  return getState();
}

export function togglePlaylistCueSkipped(cueId: string, skipped?: boolean) {
  const idx = state.servicePlaylist.findIndex((c) => c.id === cueId);
  if (idx === -1) throw new Error('Playlist cue not found');
  const next = [...state.servicePlaylist];
  const current = next[idx];
  next[idx] = {
    ...current,
    skipped: typeof skipped === 'boolean' ? skipped : !current.skipped,
  };
  state.servicePlaylist = next;
  persistPlaylistCues(state.servicePlaylist);
  syncServiceFlowState(state.activeCueId ?? null, { preserveSegmentStart: true });
  broadcastState();
  return getState();
}

export function removePlaylistCue(cueId: string) {
  state.servicePlaylist = state.servicePlaylist.filter((c) => c.id !== cueId);
  if (state.activeCueId === cueId) {
    state.activeCueId = null;
  }
  persistPlaylistCues(state.servicePlaylist);
  syncServiceFlowState(state.activeCueId ?? null, { preserveSegmentStart: true });
  broadcastState();
  return getState();
}

export function movePlaylistCue(cueId: string, direction: 'up' | 'down') {
  const idx = state.servicePlaylist.findIndex((c) => c.id === cueId);
  if (idx === -1) return getState();
  const target = direction === 'up' ? idx - 1 : idx + 1;
  if (target < 0 || target >= state.servicePlaylist.length) return getState();
  const arr = [...state.servicePlaylist];
  const [item] = arr.splice(idx, 1);
  arr.splice(target, 0, item);
  state.servicePlaylist = arr;
  persistPlaylistCues(state.servicePlaylist);
  syncServiceFlowState(state.activeCueId ?? null, { preserveSegmentStart: true });
  broadcastState();
  return getState();
}

export function clearServicePlaylist() {
  state.servicePlaylist = [];
  state.activeCueId = null;
  persistPlaylistCues([]);
  syncServiceFlowState(null);
  broadcastState();
  return getState();
}

export function activatePlaylistCue(cueId: string, target: 'live' | 'preview' = 'live') {
  const cue = state.servicePlaylist.find((c) => c.id === cueId);
  if (!cue) throw new Error('Playlist cue not found');

  if (target === 'live') {
    syncServiceFlowState(cue.id, { startServiceIfUnstarted: true });
  }

  if (cue.itemType === 'hymn' && cue.hymnId) {
    const hymn = getHymnById(cue.hymnId);
    if (!hymn) throw new Error('Hymn in playlist not found');
    return target === 'preview' ? previewHymn(hymn, 0) : presentHymn(hymn, 0, 'service-playlist');
  }
  if (cue.itemType === 'bible' && cue.bibleRef) {
    const verses = getVersesRange(
      cue.bibleRef.translation,
      cue.bibleRef.bookCode,
      cue.bibleRef.chapter,
      cue.bibleRef.verseStart,
      cue.bibleRef.verseEnd
    );
    if (verses.length === 0) throw new Error('Bible verses in playlist not found');
    return target === 'preview'
      ? previewBibleVerses(verses, cue.bibleRef.translation, cue.bibleRef.groupSize || 1)
      : presentBibleVerses(verses, cue.bibleRef.translation, {
          groupSize: cue.bibleRef.groupSize || 1,
          sourceTrigger: 'service-playlist',
        });
  }
  if (
    (cue.itemType === 'image' ||
      cue.itemType === 'video' ||
      cue.itemType === 'audio' ||
      cue.itemType === 'pptx' ||
      cue.itemType === 'pdf') &&
    cue.mediaId
  ) {
    const media = getMediaById(cue.mediaId);
    if (!media) throw new Error('Media item in playlist not found');
    const startSlideIdx =
      cue.itemType === 'pdf' && typeof cue.pdfPageStart === 'number' && cue.pdfPageStart >= 1
        ? Math.max(0, Math.floor(cue.pdfPageStart) - 1)
        : 0;
    if (target === 'preview') {
      return previewMediaItem(
        media,
        startSlideIdx,
        cue.itemType === 'pdf' && cue.pdfPageStart
          ? { pageStart: cue.pdfPageStart, pageEnd: cue.pdfPageEnd }
          : undefined
      );
    }
    return presentMediaItem(media, startSlideIdx, 'service-playlist');
  }
  if (cue.itemType === 'announcement' && cue.announcementId) {
    return presentAnnouncementById(cue.announcementId, target, 'service-playlist');
  }
  if (cue.customDeck && cue.customDeck.slides.length > 0) {
    const deckSlides: PresentationSlide[] = cue.customDeck.slides.map((s, idx) => ({
      id: `cue-deck-${cue.id}-${idx}`,
      itemType: s.itemType === 'bible' ? 'bible' : 'custom',
      title: s.title || cue.customDeck!.title,
      subtitle: s.subtitle,
      body: s.body,
      secondaryBody: s.secondaryBody,
      reference: s.reference || s.title,
      label: s.label || `${idx + 1}/${cue.customDeck!.slides.length}`,
      direction:
        s.direction && s.direction !== 'auto'
          ? s.direction
          : /[\u0600-\u06FF]/.test(`${s.title} ${s.body}`)
          ? 'rtl'
          : 'ltr',
    }));
    const deckType = deckSlides.some((s) => s.itemType === 'bible') ? 'bible' : 'custom';
    return target === 'preview'
      ? previewPresentationDeck({
          activeTitle: cue.customDeck.title,
          activeItemType: deckType,
          slides: deckSlides,
          bibleContext: cue.customDeck.bibleContext,
        })
      : presentPresentationDeck({
          activeTitle: cue.customDeck.title,
          activeItemType: deckType,
          slides: deckSlides,
          bibleContext: cue.customDeck.bibleContext,
          sourceTrigger: 'service-playlist',
        });
  }
  if (cue.customSlide) {
    return target === 'preview'
      ? previewCustomSlide(cue.customSlide)
      : presentCustomSlide({ ...cue.customSlide, sourceTrigger: 'service-playlist' });
  }
  throw new Error('Unable to activate playlist cue');
}

export function navigateSlide(delta: number) {
  if (state.slides.length === 0) return getState();
  const nextIndex = state.currentSlideIndex + delta;

  // If currently showing a single Bible verse and user goes Next/Prev, smartly fetch adjacent verse in chapter!
  if (
    state.activeItemType === 'bible' &&
    state.activeBibleContext &&
    (nextIndex < 0 || nextIndex >= state.slides.length)
  ) {
    const ctx = state.activeBibleContext;
    const chapterVerses = getChapterVerses(ctx.translation, ctx.bookCode, ctx.chapter);
    const currentLastVerse = ctx.verseEnd;
    const currentFirstVerse = ctx.verseStart;

    if (delta > 0) {
      const nextVerse = chapterVerses.find((v) => v.verse === currentLastVerse + 1);
      if (nextVerse) {
        return presentBibleVerses([nextVerse], ctx.translation, { sourceTrigger: 'navigation' });
      }
    } else if (delta < 0 && currentFirstVerse > 1) {
      const prevVerse = chapterVerses.find((v) => v.verse === currentFirstVerse - 1);
      if (prevVerse) {
        return presentBibleVerses([prevVerse], ctx.translation, { sourceTrigger: 'navigation' });
      }
    }
  }

  state.currentSlideIndex = Math.max(0, Math.min(state.slides.length - 1, nextIndex));
  if (state.slides[state.currentSlideIndex]) {
    state.activeTitle = state.slides[state.currentSlideIndex].title;
  }
  syncMusicianStageState();
  broadcastState();
  return getState();
}

export function goToSlideIndex(index: number) {
  if (state.slides.length === 0) return getState();
  state.currentSlideIndex = Math.max(0, Math.min(state.slides.length - 1, index));
  if (state.slides[state.currentSlideIndex]) {
    state.activeTitle = state.slides[state.currentSlideIndex].title;
  }
  syncMusicianStageState();
  broadcastState();
  return getState();
}

export function updatePresentationControls(updates: {
  isPresenting?: boolean;
  isBlackScreen?: boolean;
  isBlankScreen?: boolean;
  isFrozen?: boolean;
  isMicListening?: boolean;
  autoDisplayAI?: boolean;
  emergencyStop?: boolean;
  themePreset?: ThemePresetId;
  transitionPreset?: TransitionPresetId;
  theme?: Partial<PresentationTheme>;
}) {
  if (updates.emergencyStop) {
    state.isBlackScreen = true;
    state.isPresenting = false;
    state.isFrozen = false;
    state.isMicListening = false;
    state.autoDisplayAI = false;
    state.videoControl = { ...state.videoControl, playing: false };
    broadcastState();
    return getState();
  }
  if (typeof updates.isPresenting === 'boolean') state.isPresenting = updates.isPresenting;
  if (typeof updates.isBlackScreen === 'boolean') {
    state.isBlackScreen = updates.isBlackScreen;
    if (updates.isBlackScreen) state.isBlankScreen = false;
  }
  if (typeof updates.isBlankScreen === 'boolean') {
    state.isBlankScreen = updates.isBlankScreen;
    if (updates.isBlankScreen) state.isBlackScreen = false;
  }
  if (typeof updates.isFrozen === 'boolean') {
    state.isFrozen = updates.isFrozen;
  }
  if (typeof updates.isMicListening === 'boolean') state.isMicListening = updates.isMicListening;
  if (typeof updates.autoDisplayAI === 'boolean') {
    state.autoDisplayAI = updates.autoDisplayAI;
    getDb().prepare('INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)').run('auto_display', String(updates.autoDisplayAI));
  }
  if (updates.themePreset) {
    state.theme = applyThemePreset(state.theme, updates.themePreset);
    persistTheme(state.theme);
  }
  if (updates.transitionPreset) {
    state.theme = applyTransitionPreset(state.theme, updates.transitionPreset);
    persistTheme(state.theme);
  }
  if (updates.theme) {
    const merged: PresentationTheme = {
      ...state.theme,
      ...updates.theme,
    };
    if (updates.theme.transitionType) {
      merged.transitionType = normalizeTransitionType(updates.theme.transitionType);
      if (!updates.theme.transitionPreset) {
        merged.transitionPreset = 'custom';
      }
    }
    if (typeof updates.theme.fadeDurationMs === 'number' || updates.theme.transitionType) {
      merged.fadeDurationMs = clampTransitionDurationMs(
        typeof updates.theme.fadeDurationMs === 'number'
          ? updates.theme.fadeDurationMs
          : merged.fadeDurationMs,
        merged.transitionType
      );
    }
    state.theme = merged;
    persistTheme(state.theme);
  }
  broadcastState();
  return getState();
}

export function setSlideTransitionOverride(
  scope: 'live' | 'preview',
  slideIndex: number,
  override: SlideTransitionOverride | null
) {
  const normalizedOverride: SlideTransitionOverride | undefined = override
    ? {
        type: normalizeTransitionType(override.type),
        ...(typeof override.durationMs === 'number'
          ? { durationMs: clampTransitionDurationMs(override.durationMs, override.type) }
          : {}),
        ...(override.direction ? { direction: override.direction } : {}),
      }
    : undefined;

  if (scope === 'preview') {
    if (!state.preview || !state.preview.slides[slideIndex]) return getState();
    const nextSlides = [...state.preview.slides];
    const target = { ...nextSlides[slideIndex] };
    if (normalizedOverride) target.transitionOverride = normalizedOverride;
    else delete target.transitionOverride;
    nextSlides[slideIndex] = target;
    state.preview = {
      ...state.preview,
      slides: nextSlides,
      updatedAt: new Date().toISOString(),
    };
    broadcastState();
    return getState();
  }

  if (!state.slides[slideIndex]) return getState();
  const nextSlides = [...state.slides];
  const target = { ...nextSlides[slideIndex] };
  if (normalizedOverride) target.transitionOverride = normalizedOverride;
  else delete target.transitionOverride;
  nextSlides[slideIndex] = target;
  state.slides = nextSlides;
  broadcastState();
  return getState();
}

export function clearAllSlideTransitionOverrides(scope: 'live' | 'preview' | 'all' = 'all') {
  let changed = false;
  if (scope === 'live' || scope === 'all') {
    state.slides = state.slides.map((s) => {
      if (!s.transitionOverride) return s;
      const copy = { ...s };
      delete copy.transitionOverride;
      changed = true;
      return copy;
    });
  }
  if ((scope === 'preview' || scope === 'all') && state.preview) {
    state.preview = {
      ...state.preview,
      slides: state.preview.slides.map((s) => {
        if (!s.transitionOverride) return s;
        const copy = { ...s };
        delete copy.transitionOverride;
        changed = true;
        return copy;
      }),
      updatedAt: new Date().toISOString(),
    };
  }
  if (changed) broadcastState();
  return getState();
}

function resolveStanzaSlideIndex(
  slides: PresentationSlide[],
  target?: 'chorus' | number
): number {
  if (!target || slides.length === 0) return 0;
  if (target === 'chorus') {
    const idx = slides.findIndex((s) => /chorus|قرار|refrain/i.test(`${s.label || ''} ${s.subtitle || ''}`));
    return idx >= 0 ? idx : 0;
  }
  const verseSlides = slides
    .map((s, idx) => ({ s, idx }))
    .filter((x) => !/chorus|قرار|refrain/i.test(`${x.s.label || ''} ${x.s.subtitle || ''}`));
  if (verseSlides[target - 1]) {
    return verseSlides[target - 1].idx;
  }
  return Math.max(0, Math.min(slides.length - 1, target - 1));
}

export function applyVoiceIntentResult(
  transcript: string,
  result: IntentClassificationOutput,
  translation: BibleTranslationCode
): { autoExecuted: boolean; suggestion?: PendingSuggestion } {
  const db = getDb();
  const storeTranscripts = getSetting('privacy_store_transcripts', 'false') === 'true';

  state.lastTranscript = transcript;
  recentTranscripts.push(transcript);
  if (recentTranscripts.length > 8) recentTranscripts.shift();

  state.lastIntent = {
    intent: result.intent,
    confidence: result.confidence,
    reason: result.reason,
    command: result.command,
    timestamp: new Date().toISOString(),
  };

  let suggestion: PendingSuggestion | undefined;
  let autoExecuted = false;
  let refLabel = '';

  // Execute unambiguous direct slide control commands immediately
  if (result.intent === 'DIRECT_COMMAND') {
    if (result.command === 'NEXT_SLIDE') {
      navigateSlide(1);
      autoExecuted = true;
    } else if (result.command === 'PREV_SLIDE') {
      navigateSlide(-1);
      autoExecuted = true;
    } else if (result.command === 'GOTO_STANZA' && state.slides.length > 0) {
      const targetIdx = resolveStanzaSlideIndex(state.slides, result.stanzaTarget);
      goToSlideIndex(targetIdx);
      refLabel = state.slides[targetIdx]?.label || state.activeTitle;
      autoExecuted = true;
    } else if (result.command === 'START_PRESENTATION' || result.command === 'SHOW_SCREEN') {
      updatePresentationControls({ isPresenting: true, isBlackScreen: false, isBlankScreen: false });
      autoExecuted = true;
    } else if (result.command === 'STOP_PRESENTATION' || result.command === 'HIDE_SCREEN') {
      updatePresentationControls({ isPresenting: false });
      autoExecuted = true;
    } else if (result.command === 'BLACK_SCREEN') {
      updatePresentationControls({ isBlackScreen: !state.isBlackScreen });
      autoExecuted = true;
    }
  }

  // Build Bible or Hymn suggestion / presentation
  if (!autoExecuted && (result.intent === 'BIBLE_REFERENCE' || (result.intent === 'DIRECT_COMMAND' && ['SHOW_VERSE', 'OPEN_BOOK', 'OPEN_CHAPTER'].includes(result.command)))) {
    const parsed =
      resolveBibleReference(result.bibleQuery || transcript) ||
      (result.command === 'OPEN_CHAPTER' && state.activeBibleContext
        ? resolveBibleReference(`${state.activeBibleContext.bookCode} ${transcript}`)
        : null);

    let verses: BibleVerse[] = [];
    if (parsed) {
      if (result.command === 'OPEN_BOOK' || result.command === 'OPEN_CHAPTER') {
        verses = getChapterVerses(translation, parsed.book.code, parsed.chapter);
      } else {
        verses = getVersesRange(
          translation,
          parsed.book.code,
          parsed.chapter,
          parsed.verseStart,
          parsed.verseEnd
        );
      }
      refLabel = `${translation === 'SVD' ? parsed.book.name_ar : parsed.book.name_en} ${parsed.chapter}:${parsed.verseStart}${parsed.verseEnd > parsed.verseStart ? `-${parsed.verseEnd}` : ''}`;
    } else if (result.bibleQuery) {
      const searchRes = searchBible(result.bibleQuery, translation, 3);
      verses = searchRes.verses.slice(0, 1);
      if (verses[0]) {
        refLabel = `${translation === 'SVD' ? verses[0].book_name_ar : verses[0].book_name_en} ${verses[0].chapter}:${verses[0].verse}`;
      }
    }

    if (verses.length > 0) {
      const slides = buildBibleSlides(verses, translation, 1);
      const shouldAuto =
        (result.intent === 'DIRECT_COMMAND' && result.confidence >= 0.85) ||
        (state.autoDisplayAI && result.intent === 'BIBLE_REFERENCE' && result.confidence >= 0.85);

      if (shouldAuto) {
        presentBibleVerses(verses, translation, { sourceTrigger: 'voice-ai' });
        autoExecuted = true;
      } else {
        suggestion = {
          id: `sug-${Date.now()}`,
          transcript,
          intent: result.intent,
          command: result.command,
          confidence: result.confidence,
          reason: result.reason,
          referenceLabel: refLabel,
          slides,
          bibleRef: {
            translation,
            bookCode: verses[0].book_code,
            chapter: verses[0].chapter,
            verseStart: verses[0].verse,
            verseEnd: verses[verses.length - 1].verse,
          },
          createdAt: new Date().toISOString(),
        };
      }
    }
  } else if (!autoExecuted && (result.intent === 'HYMN_REQUEST' || (result.intent === 'DIRECT_COMMAND' && result.command === 'OPEN_HYMN'))) {
    const candidates =
      result.matchedHymns && result.matchedHymns.length > 0
        ? result.matchedHymns
        : result.matchedHymn
        ? [result.matchedHymn]
        : listHymns({ q: result.hymnQuery || transcript, limit: 3 });

    const primary = candidates[0];
    if (primary) {
      const slides = buildHymnSlides(primary);
      const targetIndex = resolveStanzaSlideIndex(slides, result.stanzaTarget);
      refLabel = primary.title;
      const shouldAuto =
        !result.isAmbiguous &&
        candidates.length === 1 &&
        ((result.intent === 'DIRECT_COMMAND' && result.command === 'OPEN_HYMN' && result.confidence >= 0.9) ||
          (state.autoDisplayAI && result.confidence >= 0.9));

      if (shouldAuto) {
        presentHymn(primary, targetIndex, 'voice-ai');
        autoExecuted = true;
      } else {
        const toQueue = candidates.slice(0, 3);
        toQueue.reverse().forEach((cand, idx) => {
          const candSlides = buildHymnSlides(cand);
          const sItem: PendingSuggestion = {
            id: `sug-${Date.now()}-${cand.id}-${idx}`,
            transcript,
            intent: result.intent,
            command: result.command,
            confidence: result.confidence,
            reason: result.reason,
            referenceLabel: cand.title,
            slides: candSlides,
            hymnId: cand.id,
            createdAt: new Date().toISOString(),
          };
          suggestion = sItem;
          state.pendingSuggestions = [sItem, ...state.pendingSuggestions].slice(0, 6);
        });
      }
    }
  } else if (!autoExecuted && result.intent === 'PREACHING' && result.bibleQuery) {
    const parsed = resolveBibleReference(result.bibleQuery);
    if (parsed) {
      const verses = getVersesRange(translation, parsed.book.code, parsed.chapter, parsed.verseStart, parsed.verseEnd);
      if (verses.length > 0) {
        refLabel = `${translation === 'SVD' ? parsed.book.name_ar : parsed.book.name_en} ${parsed.chapter}:${parsed.verseStart}`;
        suggestion = {
          id: `sug-${Date.now()}`,
          transcript,
          intent: 'PREACHING',
          command: 'NONE',
          confidence: result.confidence,
          reason: result.reason,
          referenceLabel: refLabel,
          slides: buildBibleSlides(verses, translation, 1),
          bibleRef: {
            translation,
            bookCode: verses[0].book_code,
            chapter: verses[0].chapter,
            verseStart: verses[0].verse,
            verseEnd: verses[verses.length - 1].verse,
          },
          createdAt: new Date().toISOString(),
        };
      }
    }
  }

  if (suggestion && !state.pendingSuggestions.some((s) => s.id === suggestion!.id)) {
    state.pendingSuggestions = [suggestion, ...state.pendingSuggestions].slice(0, 6);
  }

  const storedTranscript = storeTranscripts ? transcript : `[Privacy Redacted · ${result.intent}]`;
  db.prepare(
    `INSERT INTO ai_action_history (transcript, intent, confidence, action_taken, reference, status)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(
    storedTranscript,
    result.intent,
    result.confidence,
    autoExecuted ? result.command || 'AUTO_PRESENTED' : suggestion ? 'SUGGESTED' : 'IGNORED',
    refLabel,
    autoExecuted ? 'executed' : suggestion ? 'pending' : 'ignored'
  );

  broadcastState();
  return { autoExecuted, suggestion };
}

export async function confirmSuggestion(suggestionId: string) {
  const idx = state.pendingSuggestions.findIndex((s) => s.id === suggestionId);
  if (idx === -1) throw new Error('Suggestion not found');
  const sug = state.pendingSuggestions[idx];
  state.pendingSuggestions.splice(idx, 1);

  if (sug.hymnId) {
    const hymn = getHymnById(sug.hymnId);
    if (hymn) {
      getDb().prepare("UPDATE ai_action_history SET status = 'executed' WHERE reference = ?").run(sug.referenceLabel || '');
      return presentHymn(hymn, 0, 'voice-confirmed');
    }
  }
  if (sug.universalResult) {
    let item = sug.universalResult;
    if ((!item.slides || item.slides.length === 0) && item.sourceUrl && item.canImportLyrics) {
      item = await extractHymnFromPageUrl(item.sourceUrl, item.providerId);
    }
    if (item.slides && item.slides.length > 0) {
      getDb().prepare("UPDATE ai_action_history SET status = 'executed' WHERE reference = ?").run(sug.referenceLabel || '');
      return presentUniversalResult(item, 'voice-confirmed');
    }
  }
  if (sug.bibleRef) {
    const verses = getVersesRange(
      sug.bibleRef.translation,
      sug.bibleRef.bookCode,
      sug.bibleRef.chapter,
      sug.bibleRef.verseStart,
      sug.bibleRef.verseEnd
    );
    if (verses.length > 0) {
      getDb().prepare("UPDATE ai_action_history SET status = 'executed' WHERE reference = ?").run(sug.referenceLabel || '');
      return presentBibleVerses(verses, sug.bibleRef.translation, { sourceTrigger: 'voice-confirmed' });
    }
  }
  if (sug.slides.length > 0) {
    state.slides = sug.slides;
    state.currentSlideIndex = 0;
    state.isPresenting = true;
    state.isBlackScreen = false;
    state.isBlankScreen = false;
    state.activeTitle = sug.slides[0].title;
    broadcastState();
  }
  return getState();
}

export function saveActiveUniversalHymnToLibrary() {
  if (!activeUniversalResult) {
    throw new Error('No retrieved Universal Search hymn is currently active to save');
  }
  return importUniversalResultToLibrary(activeUniversalResult);
}

export function dismissSuggestion(suggestionId: string) {
  state.pendingSuggestions = state.pendingSuggestions.filter((s) => s.id !== suggestionId);
  broadcastState();
  return getState();
}

export function getRecentTranscripts(): string[] {
  return [...recentTranscripts];
}

export function getPresentationHistory(limit = 50) {
  return getDb()
    .prepare('SELECT * FROM presentation_history ORDER BY id DESC LIMIT ?')
    .all(limit);
}

export function getAIActionHistory(limit = 50) {
  return getDb()
    .prepare('SELECT * FROM ai_action_history ORDER BY id DESC LIMIT ?')
    .all(limit);
}

export function getLocalUILang(): UILanguage {
  return getSetting('ui_language', 'ar') === 'en' ? 'en' : 'ar';
}

export interface PresentationSnapshotFields {
  slides: PresentationState['slides'];
  currentSlideIndex: number;
  activeTitle: string;
  activeItemType: PresentationState['activeItemType'];
  activeHymnId?: number;
  activeMediaId?: number;
  activeBibleContext?: PresentationState['activeBibleContext'];
  isPresenting: boolean;
  isBlackScreen: boolean;
  isBlankScreen: boolean;
  isFrozen: boolean;
  preview: PresentationState['preview'];
  servicePlaylist: PresentationState['servicePlaylist'];
  theme: PresentationState['theme'];
  videoControl: PresentationState['videoControl'];
  stageDisplay?: PresentationState['stageDisplay'];
}

export type PresentationSnapshotKey = keyof PresentationSnapshotFields;

function canonicalizeSnapshotValue(value: unknown): string {
  if (value === undefined) return 'undefined';
  if (value === null) return 'null';
  if (typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalizeSnapshotValue(item)).join(',')}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => a.localeCompare(b));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalizeSnapshotValue(v)}`).join(',')}}`;
}

function cloneSnapshotField<K extends PresentationSnapshotKey>(
  key: K,
  source: PresentationState | PresentationSnapshotFields
): PresentationSnapshotFields[K] {
  const raw = source[key];
  if (raw === undefined) return undefined as PresentationSnapshotFields[K];
  if (raw === null) return null as PresentationSnapshotFields[K];
  if (typeof raw === 'object') {
    return JSON.parse(JSON.stringify(raw)) as PresentationSnapshotFields[K];
  }
  return raw as PresentationSnapshotFields[K];
}

export function capturePresentationSnapshot(
  keys?: PresentationSnapshotKey[]
): Partial<PresentationSnapshotFields> {
  const targetKeys: PresentationSnapshotKey[] =
    keys && keys.length > 0
      ? keys
      : [
          'slides',
          'currentSlideIndex',
          'activeTitle',
          'activeItemType',
          'activeHymnId',
          'activeMediaId',
          'activeBibleContext',
          'isPresenting',
          'isBlackScreen',
          'isBlankScreen',
          'isFrozen',
          'preview',
          'servicePlaylist',
          'theme',
          'videoControl',
          'stageDisplay',
        ];
  const out: Partial<PresentationSnapshotFields> = {};
  for (const key of targetKeys) {
    (out as Record<string, unknown>)[key] = cloneSnapshotField(key, state);
  }
  return out;
}

export function findPresentationSnapshotConflicts(
  keys: PresentationSnapshotKey[],
  expectedAfter: Partial<PresentationSnapshotFields>
): PresentationSnapshotKey[] {
  const conflicts: PresentationSnapshotKey[] = [];
  for (const key of keys) {
    if (!(key in expectedAfter)) continue;
    const expectedFp = canonicalizeSnapshotValue(expectedAfter[key]);
    const currentFp = canonicalizeSnapshotValue(state[key]);
    if (expectedFp !== currentFp) {
      conflicts.push(key);
    }
  }
  return conflicts;
}

function applyPresentationSnapshotField<K extends PresentationSnapshotKey>(
  key: K,
  value: PresentationSnapshotFields[K]
): void {
  switch (key) {
    case 'slides':
      state.slides = Array.isArray(value) ? JSON.parse(JSON.stringify(value)) : [];
      break;
    case 'currentSlideIndex': {
      const idx = typeof value === 'number' && Number.isFinite(value) ? value : 0;
      state.currentSlideIndex = Math.max(0, Math.min(Math.max(0, state.slides.length - 1), idx));
      break;
    }
    case 'activeTitle':
      state.activeTitle = typeof value === 'string' && value ? value : 'Churchly';
      break;
    case 'activeItemType':
      state.activeItemType = (value as PresentationState['activeItemType']) || 'custom';
      break;
    case 'activeHymnId':
      state.activeHymnId = typeof value === 'number' ? value : undefined;
      break;
    case 'activeMediaId':
      state.activeMediaId = typeof value === 'number' ? value : undefined;
      break;
    case 'activeBibleContext':
      state.activeBibleContext = value ? JSON.parse(JSON.stringify(value)) : undefined;
      break;
    case 'isPresenting':
      state.isPresenting = Boolean(value);
      break;
    case 'isBlackScreen':
      state.isBlackScreen = Boolean(value);
      break;
    case 'isBlankScreen':
      state.isBlankScreen = Boolean(value);
      break;
    case 'isFrozen':
      state.isFrozen = Boolean(value);
      break;
    case 'preview':
      state.preview = value ? JSON.parse(JSON.stringify(value)) : null;
      break;
    case 'servicePlaylist':
      state.servicePlaylist = Array.isArray(value) ? JSON.parse(JSON.stringify(value)) : [];
      persistPlaylistCues(state.servicePlaylist);
      break;
    case 'theme':
      if (value && typeof value === 'object') {
        state.theme = { ...state.theme, ...(value as PresentationState['theme']) };
        persistTheme(state.theme);
      }
      break;
    case 'videoControl':
      if (value && typeof value === 'object') {
        state.videoControl = { ...(value as PresentationState['videoControl']) };
      }
      break;
    case 'stageDisplay':
      state.stageDisplay = value ? JSON.parse(JSON.stringify(value)) : undefined;
      break;
  }
}

export function restoreScopedPresentationSnapshot(params: {
  keys: PresentationSnapshotKey[];
  before: Partial<PresentationSnapshotFields>;
  expectedAfter?: Partial<PresentationSnapshotFields>;
}):
  | { ok: true; state: PresentationState; restoredKeys: PresentationSnapshotKey[] }
  | { ok: false; conflictFields: PresentationSnapshotKey[]; verificationFailed?: boolean } {
  const keys = Array.from(new Set(params.keys));
  if (params.expectedAfter) {
    const conflictFields = findPresentationSnapshotConflicts(keys, params.expectedAfter);
    if (conflictFields.length > 0) {
      return { ok: false, conflictFields };
    }
  }

  for (const key of keys) {
    if (key in params.before) {
      applyPresentationSnapshotField(
        key,
        params.before[key] as PresentationSnapshotFields[typeof key]
      );
    }
  }

  // Clamp index after both slides and currentSlideIndex are applied
  if (keys.includes('slides') && !keys.includes('currentSlideIndex')) {
    state.currentSlideIndex = Math.max(
      0,
      Math.min(Math.max(0, state.slides.length - 1), state.currentSlideIndex)
    );
  }

  const mismatchFields = findPresentationSnapshotConflicts(keys, params.before);
  broadcastState();
  if (mismatchFields.length > 0) {
    return { ok: false, conflictFields: mismatchFields, verificationFailed: true };
  }
  return { ok: true, state: getState(), restoredKeys: keys };
}

export function restoreFullSnapshot(snapshot: {
  slides: PresentationState['slides'];
  currentSlideIndex: number;
  activeTitle: string;
  activeItemType: PresentationState['activeItemType'];
  activeHymnId?: number;
  activeMediaId?: number;
  activeBibleContext?: PresentationState['activeBibleContext'];
  isPresenting: boolean;
  isBlackScreen: boolean;
  isBlankScreen: boolean;
  isFrozen: boolean;
  preview: PresentationState['preview'];
  servicePlaylist: PresentationState['servicePlaylist'];
  theme: PresentationState['theme'];
  videoControl: PresentationState['videoControl'];
  stageDisplay?: PresentationState['stageDisplay'];
}): PresentationState {
  state.slides = [...(snapshot.slides || [])];
  state.currentSlideIndex = Math.max(0, Math.min(Math.max(0, state.slides.length - 1), snapshot.currentSlideIndex || 0));
  state.activeTitle = snapshot.activeTitle || 'Churchly';
  state.activeItemType = snapshot.activeItemType || 'custom';
  state.activeHymnId = snapshot.activeHymnId;
  state.activeMediaId = snapshot.activeMediaId;
  state.activeBibleContext = snapshot.activeBibleContext ? { ...snapshot.activeBibleContext } : undefined;
  state.isPresenting = Boolean(snapshot.isPresenting);
  state.isBlackScreen = Boolean(snapshot.isBlackScreen);
  state.isBlankScreen = Boolean(snapshot.isBlankScreen);
  state.isFrozen = Boolean(snapshot.isFrozen);
  state.preview = snapshot.preview ? JSON.parse(JSON.stringify(snapshot.preview)) : null;
  state.servicePlaylist = Array.isArray(snapshot.servicePlaylist)
    ? JSON.parse(JSON.stringify(snapshot.servicePlaylist))
    : [];
  if (snapshot.theme) {
    state.theme = { ...state.theme, ...snapshot.theme };
    persistTheme(state.theme);
  }
  if (snapshot.videoControl) {
    state.videoControl = { ...snapshot.videoControl };
  }
  if ('stageDisplay' in snapshot) {
    state.stageDisplay = snapshot.stageDisplay
      ? JSON.parse(JSON.stringify(snapshot.stageDisplay))
      : undefined;
  }
  persistPlaylistCues(state.servicePlaylist);
  broadcastState();
  return getState();
}

// --- Stage Display, Announcements, Bilingual Bible, Templates & Service Launch ---

export function presentAnnouncementById(
  announcementId: number,
  target: 'live' | 'preview' = 'live',
  sourceTrigger = 'announcement'
): PresentationState {
  const ann = getAnnouncementById(announcementId);
  if (!ann) throw new Error('Announcement not found');
  const slide = buildAnnouncementSlide(ann);

  if (target === 'preview') {
    state.preview = {
      activeTitle: ann.title,
      activeItemType: 'announcement',
      slides: [slide],
      currentSlideIndex: 0,
      updatedAt: new Date().toISOString(),
    };
    broadcastState();
    return getState();
  }

  state.slides = [slide];
  state.currentSlideIndex = 0;
  state.isPresenting = true;
  state.isBlackScreen = false;
  state.isBlankScreen = false;
  state.activeItemType = 'announcement';
  state.activeHymnId = undefined;
  state.activeMediaId = ann.media_id ?? undefined;
  state.activeTitle = ann.title;
  state.activeBibleContext = undefined;
  state.videoControl = { ...state.videoControl, playing: false, mediaId: undefined };

  recordPresentationHistory(
    'announcement',
    ann.title,
    ann.event_date || 'Announcement',
    ann.body || ann.title,
    { announcementId: ann.id },
    sourceTrigger
  );
  broadcastState();
  return getState();
}

export function presentBilingualBiblePassage(params: {
  bookCode: string;
  chapter: number;
  verseStart: number;
  verseEnd: number;
  groupSize?: number;
  target?: 'live' | 'preview';
  sourceTrigger?: string;
}): PresentationState {
  const rows = getBilingualChapterComparison(params.bookCode.toUpperCase(), params.chapter).filter(
    (r) => r.verse >= params.verseStart && r.verse <= params.verseEnd
  );
  if (rows.length === 0) {
    throw new Error('No verses found for bilingual presentation');
  }
  const slides = buildBilingualBibleSlides(
    rows,
    params.bookCode.toUpperCase(),
    params.chapter,
    params.groupSize || 1
  );

  if (params.target === 'preview') {
    state.preview = {
      activeTitle: slides[0].title,
      activeItemType: 'bible',
      slides,
      currentSlideIndex: 0,
      bibleContext: {
        translation: 'SVD',
        bookCode: params.bookCode.toUpperCase(),
        chapter: params.chapter,
        verseStart: params.verseStart,
        verseEnd: params.verseEnd,
      },
      updatedAt: new Date().toISOString(),
    };
    broadcastState();
    return getState();
  }

  state.slides = slides;
  state.currentSlideIndex = 0;
  state.isPresenting = true;
  state.isBlackScreen = false;
  state.isBlankScreen = false;
  state.activeItemType = 'bible';
  state.activeHymnId = undefined;
  state.activeMediaId = undefined;
  state.activeTitle = slides[0].title;
  state.activeBibleContext = {
    translation: 'SVD',
    bookCode: params.bookCode.toUpperCase(),
    chapter: params.chapter,
    verseStart: params.verseStart,
    verseEnd: params.verseEnd,
  };
  state.videoControl = { ...state.videoControl, playing: false, mediaId: undefined };

  recordBibleUsage({
    translation: 'SVD+WEB',
    bookCode: params.bookCode.toUpperCase(),
    chapter: params.chapter,
    verseStart: params.verseStart,
    verseEnd: params.verseEnd,
    refLabel: slides[0].title,
    sourceTrigger: params.sourceTrigger || 'bible-compare',
  });
  recordPresentationHistory(
    'bible',
    slides[0].title,
    slides[0].reference || slides[0].title,
    slides[0].body,
    {
      translation: 'SVD+WEB',
      bookCode: params.bookCode.toUpperCase(),
      chapter: params.chapter,
      verses: rows.map((r) => r.verse),
    },
    params.sourceTrigger || 'bible-compare'
  );
  broadcastState();
  return getState();
}

export function updateStageDisplayState(patch: {
  operatorNotes?: string;
  stageNote?: string;
  currentSectionIndex?: number;
  activeServiceTitle?: string;
}): PresentationState {
  const current: StageDisplayState = state.stageDisplay || {
    timer: {
      running: false,
      mode: 'countup',
      durationSec: 2700,
      elapsedSec: 0,
      startedAtMs: null,
      updatedAt: new Date().toISOString(),
    },
    operatorNotes: '',
    activeServicePlanId: null,
    activeServiceTitle: '',
    currentSectionIndex: 0,
    sectionsSummary: [],
  };

  const next: StageDisplayState = { ...current };
  if (typeof patch.operatorNotes === 'string') {
    next.operatorNotes = patch.operatorNotes;
  } else if (typeof patch.stageNote === 'string') {
    next.operatorNotes = patch.stageNote;
  }
  if (typeof patch.activeServiceTitle === 'string') next.activeServiceTitle = patch.activeServiceTitle;
  if (typeof patch.currentSectionIndex === 'number') {
    const maxIdx = Math.max(0, next.sectionsSummary.length - 1);
    next.currentSectionIndex = Math.max(0, Math.min(maxIdx, patch.currentSectionIndex));
  }
  state.stageDisplay = next;
  broadcastState();
  return getState();
}

export function controlStageTimer(cmd: {
  action: 'start' | 'pause' | 'reset' | 'set_duration' | 'set_mode';
  durationSec?: number;
  mode?: 'countdown' | 'countup';
}): PresentationState {
  const current: StageDisplayState = state.stageDisplay!;
  const timer = { ...current.timer };
  const now = Date.now();

  if (cmd.action === 'start') {
    if (!timer.running) {
      timer.running = true;
      timer.startedAtMs = now;
    }
  } else if (cmd.action === 'pause') {
    if (timer.running && timer.startedAtMs) {
      timer.elapsedSec += Math.max(0, (now - timer.startedAtMs) / 1000);
    }
    timer.running = false;
    timer.startedAtMs = null;
  } else if (cmd.action === 'reset') {
    timer.elapsedSec = 0;
    timer.startedAtMs = timer.running ? now : null;
  } else if (cmd.action === 'set_duration' && typeof cmd.durationSec === 'number') {
    timer.durationSec = Math.max(60, Math.min(14400, Math.round(cmd.durationSec)));
  } else if (cmd.action === 'set_mode' && (cmd.mode === 'countdown' || cmd.mode === 'countup')) {
    timer.mode = cmd.mode;
  }
  timer.updatedAt = new Date().toISOString();

  state.stageDisplay = {
    ...current,
    timer,
  };
  broadcastState();
  return getState();
}

export function launchPreparedServicePlan(
  planId: number,
  options?: { presentFirst?: boolean }
): PresentationState {
  const plan = getServicePlanV2(planId);
  if (!plan) throw new Error('Service plan not found');

  const cues =
    plan.sections.length > 0 ? convertSectionsToPlaylistCues(plan.sections) : plan.items;
  state.servicePlaylist = cues;
  persistPlaylistCues(cues);

  const currentStage = state.stageDisplay!;
  state.stageDisplay = {
    ...currentStage,
    activeServicePlanId: plan.id,
    activeServiceTitle: plan.name,
    currentSectionIndex: 0,
    sectionsSummary: plan.sections.map((s) => ({
      id: s.id,
      sectionType: s.sectionType,
      title: s.title,
      durationSec: s.durationSec,
      speakerName: s.speakerName,
      skipped: s.skipped,
    })),
    operatorNotes: plan.notes || currentStage.operatorNotes,
    timer: {
      ...currentStage.timer,
      durationSec: plan.total_duration_sec > 0 ? plan.total_duration_sec : currentStage.timer.durationSec,
      elapsedSec: 0,
      running: false,
      startedAtMs: null,
      updatedAt: new Date().toISOString(),
    },
  };

  state.serviceCues = [];
  state.speakerHandoff = {
    currentSpeaker: cues.find((c) => !c.skipped)?.speakerName || '',
    nextSpeaker: cues.filter((c) => !c.skipped)[1]?.speakerName || '',
    nextSegmentTitle: cues.filter((c) => !c.skipped)[1]?.title || '',
    activeHandoff: null,
  };
  state.serviceTimeline = {
    serviceStartedAtMs: Date.now(),
    activeSegmentStartedAtMs: null,
    totalPlannedSec: cues.reduce((sum, c) => sum + (c.skipped ? 0 : Math.max(0, Number(c.durationSec) || 0)), 0),
    activeSegmentPlannedSec: 0,
    currentSegmentIndex: 0,
    previousSegmentTitle: '',
    currentSegmentTitle: cues[0]?.title || '',
    nextSegmentTitle: cues[1]?.title || '',
    completedPlannedSec: 0,
  };

  recordServiceHistoryEntry({
    service_plan_id: plan.id,
    title: plan.name,
    scheduled_date: plan.scheduled_date,
    total_duration_sec: plan.total_duration_sec,
    sections: plan.sections,
    status: 'launched',
    notes: plan.notes,
  });

  const firstActiveCue = cues.find((c) => !c.skipped) || cues[0];
  if (options?.presentFirst && firstActiveCue) {
    try {
      activatePlaylistCue(firstActiveCue.id, 'live');
    } catch {
      syncServiceFlowState(firstActiveCue.id, { startServiceIfUnstarted: true });
      broadcastState();
    }
  } else {
    syncServiceFlowState(firstActiveCue?.id ?? null, { startServiceIfUnstarted: true });
    broadcastState();
  }
  return getState();
}

export function applyPresentationTemplateToLive(templateId: number): PresentationState {
  const tpl = getPresentationTemplateById(templateId);
  if (!tpl) throw new Error('Presentation template not found');
  return updatePresentationControls({ theme: tpl.config });
}

// --- Service Cue System (#3), Speaker Handoff (#4), Emergency Control (#5), Crash Recovery (#7) ---

export function triggerServiceCue(input: {
  segmentId?: string;
  title: string;
  note?: string;
  cueKind?: ServiceCueKind;
  targetTimeOffsetSec?: number;
}): PresentationState {
  const item: ServiceCueItem = {
    id: `scue-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    segmentId: input.segmentId,
    title: String(input.title || 'Service Cue').trim(),
    note: String(input.note || '').trim(),
    cueKind: input.cueKind || 'general',
    targetTimeOffsetSec:
      typeof input.targetTimeOffsetSec === 'number' ? Math.max(0, Math.round(input.targetTimeOffsetSec)) : undefined,
    triggeredAt: new Date().toISOString(),
    dismissed: false,
    dismissedAt: null,
  };
  state.serviceCues = [item, ...(state.serviceCues || [])].slice(0, 16);
  broadcastState();
  return getState();
}

export function dismissServiceCue(cueId: string): PresentationState {
  const nowIso = new Date().toISOString();
  state.serviceCues = (state.serviceCues || []).map((c) =>
    c.id === cueId ? { ...c, dismissed: true, dismissedAt: nowIso } : c
  );
  broadcastState();
  return getState();
}

export function triggerSpeakerHandoff(input: {
  toSpeaker?: string;
  fromSpeaker?: string;
  segmentTitle?: string;
  message?: string;
}): PresentationState {
  const prev = state.speakerHandoff || {
    currentSpeaker: '',
    nextSpeaker: '',
    nextSegmentTitle: '',
    activeHandoff: null,
  };
  const toSpeaker = (input.toSpeaker || prev.nextSpeaker || '').trim() || 'Next Speaker';
  const fromSpeaker = (input.fromSpeaker || prev.currentSpeaker || '').trim();
  const segmentTitle = (input.segmentTitle || prev.nextSegmentTitle || state.activeTitle || '').trim();
  state.speakerHandoff = {
    ...prev,
    currentSpeaker: prev.currentSpeaker || fromSpeaker,
    nextSpeaker: toSpeaker,
    nextSegmentTitle: segmentTitle,
    activeHandoff: {
      id: `hoff-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      fromSpeaker,
      toSpeaker,
      segmentTitle,
      message: (input.message || '').trim(),
      triggeredAt: new Date().toISOString(),
      acknowledged: false,
      acknowledgedAt: null,
    },
  };
  broadcastState();
  return getState();
}

export function acknowledgeSpeakerHandoff(): PresentationState {
  const prev = state.speakerHandoff;
  if (!prev || !prev.activeHandoff) {
    return getState();
  }
  const ackedSpeaker = prev.activeHandoff.toSpeaker || prev.currentSpeaker;
  state.speakerHandoff = {
    ...prev,
    currentSpeaker: ackedSpeaker,
    activeHandoff: {
      ...prev.activeHandoff,
      acknowledged: true,
      acknowledgedAt: new Date().toISOString(),
    },
  };
  broadcastState();
  return getState();
}

function captureInterruptionSnapshot(reason: string) {
  interruptionStack.push({
    id: `int-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    reason,
    interruptedAt: new Date().toISOString(),
    activeCueId: state.activeCueId ?? null,
    currentSlideIndex: state.currentSlideIndex,
    activeTitle: state.activeTitle,
    activeItemType: state.activeItemType,
    slides: JSON.parse(JSON.stringify(state.slides || [])),
    activeHymnId: state.activeHymnId,
    activeMediaId: state.activeMediaId,
    activeBibleContext: state.activeBibleContext ? { ...state.activeBibleContext } : undefined,
    isPresenting: state.isPresenting,
    isBlackScreen: state.isBlackScreen,
    isBlankScreen: state.isBlankScreen,
  });
}

export function emergencySkipCurrent(): PresentationState {
  const cues = state.servicePlaylist || [];
  if (cues.length === 0) throw new Error('No program items in service flow');
  const currentIdx = state.activeCueId ? cues.findIndex((c) => c.id === state.activeCueId) : 0;
  const nextIdx = findNextActiveCueIndex(cues, Math.max(-1, currentIdx));
  if (nextIdx === -1) throw new Error('No remaining unskipped segment to skip to');
  return activatePlaylistCue(cues[nextIdx].id, 'live');
}

export function emergencyJumpToCue(cueId: string): PresentationState {
  return activatePlaylistCue(cueId, 'live');
}

export function emergencyInsertUnscheduled(input: {
  title: string;
  body?: string;
  subtitle?: string;
  speakerName?: string;
}): PresentationState {
  const title = String(input.title || '').trim();
  if (!title) throw new Error('Emergency slide title is required');
  captureInterruptionSnapshot(title);
  const body = String(input.body || title).trim();
  const dir: 'rtl' | 'ltr' = /[\u0600-\u06FF]/.test(`${title} ${body}`) ? 'rtl' : 'ltr';
  const slide: PresentationSlide = {
    id: `emg-${Date.now()}`,
    itemType: 'custom',
    title,
    subtitle: input.subtitle?.trim() || undefined,
    body,
    direction: dir,
    reference: title,
  };
  state.slides = [slide];
  state.currentSlideIndex = 0;
  state.isPresenting = true;
  state.isBlackScreen = false;
  state.isBlankScreen = false;
  state.activeItemType = 'custom';
  state.activeHymnId = undefined;
  state.activeMediaId = undefined;
  state.activeTitle = title;
  state.activeBibleContext = undefined;
  state.videoControl = { ...state.videoControl, playing: false, mediaId: undefined };

  if (input.speakerName && state.speakerHandoff) {
    state.speakerHandoff = {
      ...state.speakerHandoff,
      currentSpeaker: input.speakerName.trim(),
    };
  }
  broadcastState();
  return getState();
}

export function emergencyReturnToInterrupted(): PresentationState {
  const prev = interruptionStack.pop();
  if (!prev) {
    throw new Error('No interrupted live item to return to');
  }
  state.slides = prev.slides;
  state.currentSlideIndex = Math.max(0, Math.min(Math.max(0, prev.slides.length - 1), prev.currentSlideIndex));
  state.activeTitle = prev.activeTitle;
  state.activeItemType = prev.activeItemType;
  state.activeHymnId = prev.activeHymnId;
  state.activeMediaId = prev.activeMediaId;
  state.activeBibleContext = prev.activeBibleContext;
  state.isPresenting = prev.isPresenting;
  state.isBlackScreen = prev.isBlackScreen;
  state.isBlankScreen = prev.isBlankScreen;
  syncServiceFlowState(prev.activeCueId, { preserveSegmentStart: true });
  broadcastState();
  return getState();
}

export function emergencyBlackoutStop(input: { confirm?: boolean }): PresentationState {
  if (!input?.confirm) {
    throw new Error('Explicit confirmation is required for Emergency Blackout & Stop');
  }
  return updatePresentationControls({ emergencyStop: true });
}

export function getRecoverySessionInfo() {
  return getPendingRecoverySession();
}

export function resolvePendingRecoverySession(input: {
  sessionId?: number;
  action: 'resume' | 'return_to_prep' | 'start_new';
  confirm?: boolean;
}): {
  action: 'resume' | 'return_to_prep' | 'start_new';
  servicePlanId: number | null;
  state: PresentationState;
} {
  if (!input?.confirm) {
    throw new Error('Explicit confirmation is required to resolve a recovery session');
  }
  const session = getPendingRecoverySession();
  const action = input.action;

  if (action === 'resume' && session) {
    const recoveredSlides = safeParseJson<PresentationSlide[]>(session.slides_json, []);
    const recoveredPlaylist = safeParseJson<ServicePlaylistItem[]>(session.playlist_json, []);
    const recoveredBibleRef = safeParseJson<PresentationState['activeBibleContext'] | undefined>(
      session.bible_ref_json,
      undefined
    );
    const recoveredStage = safeParseJson<StageDisplayState | null>(session.stage_snapshot_json, null);

    suppressRecoveryCheckpoint = true;
    try {
      if (recoveredSlides.length > 0) {
        state.slides = recoveredSlides;
        state.currentSlideIndex = Math.max(0, Math.min(recoveredSlides.length - 1, session.slide_index || 0));
      }
      state.activeTitle = session.active_title || state.slides[state.currentSlideIndex]?.title || state.activeTitle;
      state.activeItemType = (session.active_item_type as PresentationState['activeItemType']) || state.activeItemType;
      state.activeHymnId = session.hymn_id ?? undefined;
      state.activeMediaId = session.media_id ?? undefined;
      state.activeBibleContext = recoveredBibleRef;
      state.servicePlaylist = recoveredPlaylist;
      persistPlaylistCues(recoveredPlaylist);

      // Hardware safety: NEVER auto-restart mic/camera/broadcast/recording/playback
      state.isMicListening = false;
      state.isPresenting = true;
      state.isBlackScreen = false;
      state.isBlankScreen = false;
      state.videoControl = {
        ...state.videoControl,
        playing: false,
        currentTimeSec: session.playback_sec || 0,
      };
      if (recoveredStage) {
        state.stageDisplay = {
          ...recoveredStage,
          timer: {
            ...recoveredStage.timer,
            running: false,
            startedAtMs: null,
          },
        };
      }
      syncServiceFlowState(session.active_cue_id || null, { startServiceIfUnstarted: true });
      markRecoverySessionStatus('resolved', input.sessionId ?? session.id);
      broadcastState();
    } finally {
      suppressRecoveryCheckpoint = false;
    }
    return {
      action,
      servicePlanId: session.service_plan_id ?? null,
      state: getState(),
    };
  }

  if (action === 'return_to_prep' && session) {
    const recoveredPlaylist = safeParseJson<ServicePlaylistItem[]>(session.playlist_json, []);
    suppressRecoveryCheckpoint = true;
    try {
      state.servicePlaylist = recoveredPlaylist;
      persistPlaylistCues(recoveredPlaylist);
      state.isMicListening = false;
      state.isPresenting = false;
      state.videoControl = { ...state.videoControl, playing: false };
      if (state.stageDisplay) {
        state.stageDisplay = {
          ...state.stageDisplay,
          activeServicePlanId: session.service_plan_id ?? state.stageDisplay.activeServicePlanId,
          activeServiceTitle: session.service_title || state.stageDisplay.activeServiceTitle,
          timer: {
            ...state.stageDisplay.timer,
            running: false,
            startedAtMs: null,
          },
        };
      }
      syncServiceFlowState(null);
      markRecoverySessionStatus('resolved', input.sessionId ?? session.id);
      broadcastState();
    } finally {
      suppressRecoveryCheckpoint = false;
    }
    return {
      action,
      servicePlanId: session.service_plan_id ?? null,
      state: getState(),
    };
  }

  // 'start_new'
  suppressRecoveryCheckpoint = true;
  try {
    interruptionStack.length = 0;
    state.servicePlaylist = [];
    persistPlaylistCues([]);
    state.activeCueId = null;
    state.serviceCues = [];
    state.activeHymnId = undefined;
    state.activeMediaId = undefined;
    state.activeBibleContext = undefined;
    state.isMicListening = false;
    state.isBlackScreen = false;
    state.isBlankScreen = false;
    state.isFrozen = false;
    state.isPresenting = true;
    state.activeItemType = 'custom';
    state.activeTitle = 'Church AI Presenter';
    state.currentSlideIndex = 0;
    state.slides = [
      {
        id: 'welcome-slide',
        itemType: 'custom',
        title: 'Church AI Presenter',
        subtitle: 'ترنيمة وآية — عرض ذكي للكنيسة',
        body: '«كَلِمَتُكَ سِرَاجٌ لِرِجْلِي وَنُورٌ لِسَبِيلِي»\nمزمور ١١٩ : ١٠٥',
        secondaryBody: 'Your word is a lamp to my feet, and a light for my path. — Psalm 119:105',
        direction: 'rtl',
        reference: 'مزمور ١١٩:١٠٥ · SVD / WEB',
      },
    ];
    state.videoControl = { ...state.videoControl, playing: false, currentTimeSec: 0, mediaId: undefined };
    state.speakerHandoff = {
      currentSpeaker: '',
      nextSpeaker: '',
      nextSegmentTitle: '',
      activeHandoff: null,
    };
    state.serviceTimeline = {
      serviceStartedAtMs: null,
      activeSegmentStartedAtMs: null,
      totalPlannedSec: 0,
      activeSegmentPlannedSec: 0,
      currentSegmentIndex: 0,
      previousSegmentTitle: '',
      currentSegmentTitle: '',
      nextSegmentTitle: '',
      completedPlannedSec: 0,
    };
    if (state.stageDisplay) {
      state.stageDisplay = {
        ...state.stageDisplay,
        activeServicePlanId: null,
        activeServiceTitle: '',
        currentSectionIndex: 0,
        sectionsSummary: [],
        timer: {
          ...state.stageDisplay.timer,
          running: false,
          elapsedSec: 0,
          startedAtMs: null,
          updatedAt: new Date().toISOString(),
        },
      };
    }
    markRecoverySessionStatus('clean_exit', input.sessionId ?? session?.id);
    broadcastState();
  } finally {
    suppressRecoveryCheckpoint = false;
  }
  return {
    action: 'start_new',
    servicePlanId: null,
    state: getState(),
  };
}

// --- Musician Stage & Worship Sets (#18, #19, #20) ---

function syncMusicianStageState(): void {
  const prev: MusicianStageState = state.musicianStage || {
    activeWorshipSetId: null,
    activeWorshipSetTitle: '',
    items: [],
    currentItemIndex: 0,
    currentHymnId: null,
    currentHymnTitle: '',
    nextHymnTitle: '',
    bpm: 0,
    timeSignature: '4/4',
    chordSheet: null,
    cuePreviewMode: 'next3words',
    nextWordsPreview: '',
    nextSectionLabel: '',
    nextSectionPreview: '',
  };

  let setId = prev.activeWorshipSetId;
  let setTitle = prev.activeWorshipSetTitle;
  let items = prev.items;
  let currentItemIndex = prev.currentItemIndex;

  if (setId) {
    const freshSet = getWorshipSetById(setId);
    if (freshSet) {
      setTitle = freshSet.name;
      items = freshSet.items.map((it) => ({
        id: it.id,
        hymnId: it.hymn_id,
        title: it.hymn_title,
        targetBpm: it.target_bpm,
        hasChordSheet: it.has_chord_sheet,
        sortOrder: it.sort_order,
        notes: it.notes,
      }));
      currentItemIndex = Math.max(0, Math.min(Math.max(0, items.length - 1), currentItemIndex));
    } else {
      setId = null;
      setTitle = '';
      items = [];
      currentItemIndex = 0;
    }
  }

  let effectiveHymnId: number | null =
    state.activeItemType === 'hymn' && state.activeHymnId ? state.activeHymnId : null;

  if (effectiveHymnId && items.length > 0) {
    const matchedIdx = items.findIndex((it) => it.hymnId === effectiveHymnId);
    if (matchedIdx >= 0) {
      currentItemIndex = matchedIdx;
    }
  } else if (!effectiveHymnId && items[currentItemIndex]) {
    effectiveHymnId = items[currentItemIndex].hymnId;
  }

  const activeSetItem = items[currentItemIndex];
  const nextSetItem = items[currentItemIndex + 1];

  let chordSheet = null;
  let resolvedHymnTitle = activeSetItem?.title || (state.activeItemType === 'hymn' ? state.activeTitle : '');
  if (effectiveHymnId) {
    try {
      chordSheet = getHymnChordSheet(effectiveHymnId);
      if (!resolvedHymnTitle) {
        resolvedHymnTitle = getHymnById(effectiveHymnId)?.title || '';
      }
    } catch {
      chordSheet = null;
    }
  }

  const effectiveBpm =
    (activeSetItem?.targetBpm && activeSetItem.targetBpm > 0
      ? activeSetItem.targetBpm
      : chordSheet?.bpm || 0);
  const timeSignature = chordSheet?.time_signature || '4/4';

  const nextSlide = state.slides[state.currentSlideIndex + 1];
  const nextWordsPreview = nextSlide ? extractNextWordsPreview(nextSlide.body || nextSlide.title, 3) : '';
  const nextSectionLabel = nextSlide ? (nextSlide.label || nextSlide.subtitle || nextSlide.title) : '';
  const nextSectionPreview = nextSlide ? stripChordProTags(nextSlide.body || nextSlide.title) : '';

  state.musicianStage = {
    activeWorshipSetId: setId,
    activeWorshipSetTitle: setTitle,
    items,
    currentItemIndex,
    currentHymnId: effectiveHymnId,
    currentHymnTitle: resolvedHymnTitle,
    nextHymnTitle: nextSetItem?.title || '',
    bpm: effectiveBpm,
    timeSignature,
    chordSheet,
    cuePreviewMode: prev.cuePreviewMode || 'next3words',
    nextWordsPreview,
    nextSectionLabel,
    nextSectionPreview,
  };
}

export function refreshMusicianChordSheetIfActive(): PresentationState {
  syncMusicianStageState();
  broadcastState();
  return getState();
}

export function setMusicianStageCueMode(mode: 'next3words' | 'nextSection'): PresentationState {
  syncMusicianStageState();
  if (state.musicianStage) {
    state.musicianStage = {
      ...state.musicianStage,
      cuePreviewMode: mode === 'nextSection' ? 'nextSection' : 'next3words',
    };
  }
  broadcastState();
  return getState();
}

export function activateWorshipSet(
  setId: number,
  options?: { startIndex?: number; presentHymnLive?: boolean }
): PresentationState {
  const worshipSet = getWorshipSetById(setId);
  if (!worshipSet) {
    throw new Error('Worship set not found');
  }
  const items = worshipSet.items.map((it) => ({
    id: it.id,
    hymnId: it.hymn_id,
    title: it.hymn_title,
    targetBpm: it.target_bpm,
    hasChordSheet: it.has_chord_sheet,
    sortOrder: it.sort_order,
    notes: it.notes,
  }));
  const startIdx = Math.max(0, Math.min(Math.max(0, items.length - 1), options?.startIndex ?? 0));
  const currentItem = items[startIdx];

  state.musicianStage = {
    ...(state.musicianStage || {
      cuePreviewMode: 'next3words',
    }),
    activeWorshipSetId: worshipSet.id,
    activeWorshipSetTitle: worshipSet.name,
    items,
    currentItemIndex: startIdx,
    currentHymnId: currentItem?.hymnId ?? null,
    currentHymnTitle: currentItem?.title ?? '',
    nextHymnTitle: items[startIdx + 1]?.title ?? '',
    bpm: currentItem?.targetBpm || 0,
    timeSignature: '4/4',
    chordSheet: null,
    cuePreviewMode: state.musicianStage?.cuePreviewMode || 'next3words',
    nextWordsPreview: '',
    nextSectionLabel: '',
    nextSectionPreview: '',
  };

  if (options?.presentHymnLive && currentItem) {
    const hymn = getHymnById(currentItem.hymnId);
    if (hymn) {
      return presentHymn(hymn, 0, 'worship-set');
    }
  }

  syncMusicianStageState();
  broadcastState();
  return getState();
}

export function stepWorshipSet(options: {
  delta?: number;
  index?: number;
  present?: boolean;
}): PresentationState {
  syncMusicianStageState();
  const ms = state.musicianStage;
  if (!ms || !ms.activeWorshipSetId || ms.items.length === 0) {
    throw new Error('No active worship set loaded for musician stage');
  }
  const targetIdx =
    typeof options.index === 'number'
      ? Math.max(0, Math.min(ms.items.length - 1, options.index))
      : Math.max(0, Math.min(ms.items.length - 1, ms.currentItemIndex + (options.delta ?? 1)));

  const targetItem = ms.items[targetIdx];
  state.musicianStage = {
    ...ms,
    currentItemIndex: targetIdx,
    currentHymnId: targetItem.hymnId,
    currentHymnTitle: targetItem.title,
    nextHymnTitle: ms.items[targetIdx + 1]?.title || '',
  };

  if (options.present !== false) {
    const hymn = getHymnById(targetItem.hymnId);
    if (hymn) {
      return presentHymn(hymn, 0, 'worship-set');
    }
  }

  syncMusicianStageState();
  broadcastState();
  return getState();
}

export function queueWorshipSetToService(
  setId: number,
  options: { confirm?: boolean; replaceIfQueued?: boolean; allowDuplicates?: boolean }
): {
  addedCount: number;
  skippedMissingCount: number;
  duplicatePrevented: boolean;
  state: PresentationState;
} {
  if (!options?.confirm) {
    throw new Error('Explicit operator confirmation is required to queue a worship set to the service playlist');
  }
  const worshipSet = getWorshipSetById(setId);
  if (!worshipSet) {
    throw new Error('Worship set not found');
  }
  const availableItems = worshipSet.items.filter((item) => item.is_available !== false && Boolean(getHymnById(item.hymn_id)));
  const skippedMissingCount = worshipSet.items.length - availableItems.length;
  if (availableItems.length === 0) {
    throw new Error('Worship set has no available hymns to queue');
  }

  const matchesSetCue = (cue: ServicePlaylistItem) =>
    cue.worshipSetId === worshipSet.id || cue.id.startsWith(`cue-ws-${worshipSet.id}-`);

  const existingSetCues = state.servicePlaylist.filter(matchesSetCue);
  const incomingIds = availableItems.map((i) => i.hymn_id);
  const existingIds = existingSetCues.map((c) => c.hymnId);
  const exactSameOrderAlreadyQueued =
    existingSetCues.length === incomingIds.length &&
    incomingIds.every((id, idx) => existingIds[idx] === id);

  if (exactSameOrderAlreadyQueued && !options.allowDuplicates && !options.replaceIfQueued) {
    return {
      addedCount: 0,
      skippedMissingCount,
      duplicatePrevented: true,
      state: getState(),
    };
  }

  const nowIso = new Date().toISOString();
  const baseTs = Date.now();
  const additions: ServicePlaylistItem[] = availableItems.map((item, idx) => ({
    id: `cue-ws-${worshipSet.id}-${baseTs}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
    itemType: 'hymn',
    title: item.hymn_title,
    subtitle: `${worshipSet.name} · #${idx + 1}${item.target_bpm > 0 ? ` · ${item.target_bpm} BPM` : ''}`,
    hymnId: item.hymn_id,
    worshipSetId: worshipSet.id,
    worshipSetName: worshipSet.name,
    sectionType: 'hymns',
    cueKind: 'stage',
    cueNote: item.notes || undefined,
    addedAt: nowIso,
  }));

  if (options.replaceIfQueued && existingSetCues.length > 0) {
    const firstIdx = state.servicePlaylist.findIndex(matchesSetCue);
    const cleaned = state.servicePlaylist.filter((c) => !matchesSetCue(c));
    const insertAt = firstIdx >= 0 ? Math.min(firstIdx, cleaned.length) : cleaned.length;
    state.servicePlaylist = [
      ...cleaned.slice(0, insertAt),
      ...additions,
      ...cleaned.slice(insertAt),
    ];
  } else {
    state.servicePlaylist = [...state.servicePlaylist, ...additions];
  }

  persistPlaylistCues(state.servicePlaylist);
  syncServiceFlowState(state.activeCueId ?? null, { preserveSegmentStart: true });
  broadcastState();
  return {
    addedCount: additions.length,
    skippedMissingCount,
    duplicatePrevented: false,
    state: getState(),
  };
}
