import express from 'express';
import http from 'node:http';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { WebSocketServer, type WebSocket as WsWebSocket } from 'ws';
import QRCode from 'qrcode';
import multer from 'multer';
import { createServer as createViteServer } from 'vite';
import 'dotenv/config';

import {
  checkpointDb,
  closeDb,
  evaluateActiveDbHealth,
  getDatabaseBootProtectionState,
  getDbPath,
  getDb,
  replaceDatabaseFile,
} from './server/db';
import { closeReferenceDb, getReferenceDbPath, getReferenceDbStatus } from './server/referenceDb';
import { closeCloudSqlPool } from './src/db/index.ts';
import {
  evaluateCloudSqlHealth,
  getCloudHymnById,
  getCloudMediaObjectContent,
  getCloudPublicStatusSummary,
  getCloudSettings,
  getCloudSyncStatus,
  getCloudChapterVerses,
  isCloudSqlActive,
  listCloudBooks,
  listCloudHymns,
  listCloudMediaObjects,
  listCloudPresentationHistory,
  searchCloudBible,
  upsertCloudSettings,
} from './src/db/cloudPersistence.ts';
import {
  bootstrapCloudSqlHydration,
  createCloudBackupSnapshot,
  createCloudReadinessMiddleware,
  deleteHymnFromCloudSql,
  getCloudDiagnostics,
  getCloudHydrationState,
  mirrorMediaItemsToCloudSql,
  syncHymnAndSlidesToCloudSql,
  syncTablesToCloudSql,
} from './src/db/cloudBridge.ts';
import {
  addVerseToCollection,
  createVerseCollection,
  getBilingualChapterComparison,
  getBooks,
  getChapterVerses,
  getDatabaseStats,
  getFavorites,
  getTranslations,
  getVerseCollections,
  getVersesRange,
  resolveBibleReference,
  searchBible,
  toggleFavorite,
} from './server/bibleService';
import {
  createCustomReadingPlan,
  deleteReadingPlan,
  updateCustomReadingPlan,
  getBibleReadingPlan,
  getCrossReferencesForPassage,
  getParallelBibleChapter,
  listBibleReadingPlans,
  listCommentaries,
  listDictionaryEntries,
  searchBibleByMeaning,
  toggleReadingPlanEntryComplete,
} from './server/bibleStudyService';
import {
  addHymnToCollection,
  createHymn,
  createHymnCollection,
  deleteHymn,
  deleteHymnCollection,
  exportHymns,
  getHymnById,
  getHymnCategories,
  getHymnHistory,
  getImportLogs,
  getRecentlyUsedHymns,
  importHymnsFromContent,
  listHymnCollections,
  listHymns,
  removeHymnFromCollection,
  reorderHymnCollectionItems,
  toggleHymnFavorite,
  updateHymn,
  updateHymnCollection,
  updateHymnSlides,
} from './server/hymnService';
import {
  createWorshipSet,
  deleteHymnChordSheet,
  deleteWorshipSet,
  getHymnChordSheet,
  getWorshipSetById,
  listHymnIdsWithChordSheets,
  listWorshipSets,
  reorderWorshipSetItems,
  updateWorshipSet,
  upsertHymnChordSheet,
} from './server/worshipService';
import { importHymnsFromUploadedFile } from './server/verseviewImporter';
import {
  extractHymnFromPageUrl,
  importUniversalResultToLibrary,
  listMissingHymnRequests,
  runUniversalHymnSearch,
  submitMissingHymnRequest,
} from './server/universalHymnFinder';
import {
  getRecentSearches,
  getSearchSuggestions,
  recordSearchHistory,
} from './server/hymnSearchEngine';
import { analyzeUtterance } from './server/intentService';
import {
  getAgentPermissions,
  updateAgentPermissions,
  planAgentTask,
  isActionAutoPermitted,
} from './server/agentEngine';
import {
  AgentUndoError,
  cancelAgentTask,
  emergencyStopAgent,
  executeAgentActionV2,
  executeAgentBatchV2,
  getAgentCapabilitiesSummary,
  getAgentContextSnapshot,
  getPermissionsV2,
  listAgentUndoHistory,
  loadServicePlanToPlaylist,
  lookupTranslationGrounding,
  planAgentTaskV2,
  undoAgentAction,
  updatePermissionsV2,
} from './server/agentV2Service';
import {
  clearConversationSession,
  deleteLocalModel,
  getConversationContextSummary,
  getLocalModelStatusSummary,
  getOfflinePolicySummary,
  listOfflinePolicyLogs,
  loadLocalModel,
  queryChurchlyKnowledge,
  registerLocalModel,
  unloadLocalModel,
  verifyAndSmokeTestModel,
} from './server/localAi';

import { runUnifiedSmartSearch } from './server/smartSearchService';
import {
  acknowledgeSpeakerHandoff,
  activatePlaylistCue,
  activateWorshipSet,
  addPlaylistCue,
  applyPresentationTemplateToLive,
  applyVoiceIntentResult,
  broadcastAiStatus,
  broadcastProjectorCommand,
  broadcastRoomIsolatedEvent,
  broadcastSearchProviderStatus,
  clearAllSlideTransitionOverrides,
  clearPreview,
  clearSecondaryOutput,
  clearServicePlaylist,
  confirmSuggestion,
  controlLiveVideo,
  controlStageTimer,
  dismissServiceCue,
  dismissSuggestion,
  duplicatePlaylistCue,
  editLiveSlideText,
  editPreviewSlideText,
  emergencyBlackoutStop,
  emergencyInsertUnscheduled,
  emergencyJumpToCue,
  emergencyReturnToInterrupted,
  emergencySkipCurrent,
  evictSocketsByRoomSlug,
  getAIActionHistory,
  getActiveUniversalResult,
  getAllSettings,
  getConnectedSocketsSummary,
  getLastUniversalSearch,
  getPresentationHistory,
  getProjectorSafeState,
  getRecentTranscripts,
  getRecoverySessionInfo,
  getSetting,
  getState,
  goToPreviewSlideIndex,
  goToSlideIndex,
  launchPreparedServicePlan,
  loadPersistedThemeOnBoot,
  movePlaylistCue,
  navigateSlide,
  presentAnnouncementById,
  presentBibleVerses,
  presentBilingualBiblePassage,
  presentCustomSlide,
  presentHymn,
  presentMediaItem,
  presentUniversalResult,
  previewBibleVerses,
  previewCustomSlide,
  previewHymn,
  previewMediaItem,
  previewPresentationDeck,
  presentPresentationDeck,
  queueUniversalSuggestions,
  queueWorshipSetToService,
  refreshLiveHymnIfActive,
  refreshMusicianChordSheetIfActive,
  regeneratePairingCode,
  registerSocket,
  removePlaylistCue,
  resolvePendingRecoverySession,
  saveActiveUniversalHymnToLibrary,
  sendPreviewLive,
  sendPreviewToSecondary,
  setActiveUniversalResult,
  setLastUniversalSearch,
  setMusicianStageCueMode,
  setSlideTransitionOverride,
  stepWorshipSet,
  togglePlaylistCueSkipped,
  triggerServiceCue,
  triggerSpeakerHandoff,
  unregisterSocket,
  updateDisplayConfig,
  updatePresentationControls,
  updateSecondaryControls,
  updateSettings,
  updateSocketRoomSyncMode,
  updateStageDisplayState,
  updateVideoTelemetry,
  validateServicePlaylistReadiness,
  verifyPairingCode,
} from './server/presentationState';
import {
  deleteLiveServiceNote,
  listLiveServiceNotes,
  upsertLiveServiceNote,
} from './server/serviceFlowService';
import {
  addChurchMember,
  attachWorshipSetToServicePlan,
  buildAnnouncementSlide,
  createAnnouncement,
  createBackupSnapshot,
  createCalendarEvent,
  createPresentationTemplate,
  deleteAnnouncement,
  deleteBackupSnapshot,
  deleteCalendarEvent,
  deletePresentationTemplate,
  deleteServicePlanV2,
  duplicateAnnouncement,
  duplicateServicePlanV2,
  exportCalendarIcs,
  exportFullBackupBundle,
  exportServicePlanAsText,
  getAnnouncementById,
  getBackupSnapshotFilePath,
  getChurchlyReports,
  getPresentationTemplateById,
  getServicePlanV2,
  getUpcomingCalendarEvents,
  importCalendarPayload,
  listAnnouncements,
  listAttendanceRecords,
  listBackupSnapshots,
  listCalendarEvents,
  listChurchMembers,
  listPresentationTemplates,
  listRecentBibleUsage,
  listServiceHistory,
  listServicePlansV2,
  recordServiceAttendance,
  recordServiceHistoryEntry,
  reopenHistoryAsServicePlan,
  restoreValidatedBackupBuffer,
  saveServicePlanV2,
  updateAnnouncement,
  updateCalendarEvent,
  updatePresentationTemplate,
  validateBackupBuffer,
} from './server/expansionService';
import {
  previewUniversalResult,
  splitUniversalSlidesBalanced,
} from './server/presentationState';
import {
  AiProviderError,
  getProvidersCatalogStatus,
  normalizeAiProviderId,
  verifyProviderConnection,
} from './server/aiProviders';
import { orchestrateAiRequest } from './server/aiOrchestrator';
import {
  clearAiMemories,
  deleteAiMemory,
  getProviderUsageStats,
  listAiMemories,
  listConversationHistory,
  saveAiMemory,
  updateAiMemoryShareFlag,
} from './server/memoryService';
import {
  addItemToPlaylist,
  bulkDeleteMediaItems,
  createFolder,
  createPlaylist,
  deleteFolder,
  deleteMediaItem,
  deletePlaylist,
  ensureMediaDirs,
  getMediaById,
  getMediaFilePaths,
  getMediaStorageStats,
  getPptxAssetPath,
  ingestUploadedMediaFile,
  listFolders,
  listMediaItems,
  listPlaylists,
  markMediaOpened,
  moveMediaItemsToFolder,
  removePlaylistItem,
  renameFolder,
  saveMediaCover,
  saveMediaSubtitle,
  saveMediaThumbnail,
  toggleMediaFavorite,
  updateMediaItem,
  updateMediaPlaybackProgress,
  updateMediaPlaybackStatus,
  updateMediaRecheckResult,
} from './server/mediaService';
import {
  analyzeMediaUrl,
  cleanupStaleImportTempFiles,
  deleteImportJob,
  executeMediaUrlImport,
  getImportJobById,
  listImportJobs,
  retryImportJob,
} from './server/mediaImport/importService';
import { listProviderCapabilities } from './server/mediaImport/registry';
import { createSlidingWindowRateLimiter } from './server/mediaImport/safeNetwork';
import { decodeUploadedFilename } from './src/shared/mediaUtils';
import { createBroadcastWebSocketServer, registerStudioRoutes } from './server/studioRoutes';
import { registerProductionOsRoutes } from './server/productionOsRoutes';
import { registerRoadmap52Routes } from './server/roadmap52Routes';
import { registerEcosystemRoutes } from './server/ecosystemRoutes';
import {
  MAIN_SANCTUARY_SLUG,
  getChurchRoomByExactSlug,
  validateRoomSocketParam,
} from './server/ecosystemService';
import { registerPhase2Routes } from './server/phase2Routes';
import { registerPhase3Routes } from './server/phase3Routes';
import { ensurePhase2Schema, isQrTokenIdStillActive, validateQrAccessToken } from './server/phase2Service';
import {
  ensureAutoSessionCookieOnDocument,
  getSafeRequestBaseUrl,
  getStudioSessionFromRequest,
  isHttpsRequest,
  isSameOriginOrTrustedLocal,
  parseCookies,
  SESSION_COOKIE_NAME,
  validateStudioSessionToken,
  verifyCsrfForMutation,
} from './server/studioSessionService';
import { logStructuredError } from './server/reliabilityService';
import { recordApiRequestMetric } from './server/deviceReliabilityService';
import type {
  AIMode,
  BibleTranslationCode,
  MediaSearchFilters,
  MediaType,
  UniversalHymnResult,
} from './src/shared/types';

const execFileAsync = promisify(execFile);
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 50 * 1024 * 1024 } });
const mediaTmpDir = path.join(os.tmpdir(), 'church-ai-presenter-media-uploads');
fs.mkdirSync(mediaTmpDir, { recursive: true });
const mediaUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, mediaTmpDir),
    filename: (_req, file, cb) => cb(null, `${Date.now()}_${Math.random().toString(36).slice(2, 8)}_${file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_')}`),
  }),
  limits: { fileSize: 500 * 1024 * 1024, files: 30 },
});

function getLocalLanIp(): string {
  const ifaces = os.networkInterfaces();
  const candidates: string[] = [];
  for (const name of Object.keys(ifaces)) {
    for (const net of ifaces[name] || []) {
      if (net.family === 'IPv4' && !net.internal && !net.address.startsWith('169.254.')) {
        candidates.push(net.address);
      }
    }
  }
  const preferred = candidates.find(
    (ip) => ip.startsWith('192.168.') || ip.startsWith('10.') || /^172\.(1[6-9]|2\d|3[0-1])\./.test(ip)
  );
  return preferred || candidates[0] || '127.0.0.1';
}

async function startServer() {
  let cloudThemeLoadedOnHydration = false;
  const ensureCloudHydratedWithTheme = async (opts?: { forceRetry?: boolean }) => {
    const hyd = await bootstrapCloudSqlHydration(opts);
    if (hyd.hydrated && hyd.status === 'ready' && !cloudThemeLoadedOnHydration) {
      cloudThemeLoadedOnHydration = true;
      try {
        loadPersistedThemeOnBoot();
      } catch (err) {
        console.warn('[CloudSQL] Theme reload warning after hydration:', (err as Error).message);
      }
    }
    return hyd;
  };
  loadPersistedThemeOnBoot();
  try {
    ensureMediaDirs();
  } catch (err) {
    console.warn('Media initialization warning:', (err as Error).message);
  }

  const app = express();
  app.disable('x-powered-by');
  const frameSrcAllowlist = [
    "'self'",
    'https://www.youtube-nocookie.com',
    'https://www.youtube.com',
    'https://player.vimeo.com',
    'https://www.facebook.com',
    'https://docs.google.com',
    'https://drive.google.com',
    'blob:',
    'data:',
  ].join(' ');
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader(
      'Permissions-Policy',
      'geolocation=(), payment=(), usb=(), camera=(self), microphone=(self), display-capture=(self)'
    );
    if (isHttpsRequest(req)) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    // Do NOT send COEP: credentialless globally — Chromium aborts YouTube/Vimeo/Google embeds with ERR_BLOCKED_BY_RESPONSE.
    // Enforce CSP with frame-src allowlist plus object-src/base-uri/form-action hardening without overriding SVG/download CSP.
    if (!req.path.startsWith('/api/')) {
      res.setHeader(
        'Content-Security-Policy',
        `default-src 'self' 'unsafe-inline' 'unsafe-eval' data: blob: https:; connect-src 'self' ws: wss: https:; frame-src ${frameSrcAllowlist}; object-src 'none'; base-uri 'self'; form-action 'self';`
      );
      // Automatically establish a trusted server-issued HttpOnly studio session on first app load (no login/PIN/password).
      if (
        req.method === 'GET' &&
        !req.path.startsWith('/ws') &&
        !req.path.startsWith('/assets/') &&
        !req.path.startsWith('/@') &&
        !req.path.startsWith('/src/') &&
        !req.path.startsWith('/node_modules/') &&
        String(req.headers.accept || '').includes('text/html')
      ) {
        ensureAutoSessionCookieOnDocument(req, res);
      }
    }
    if (req.path.startsWith('/api/')) {
      const reqStart = performance.now();
      res.on('finish', () => {
        if (req.path !== '/api/system/performance') {
          recordApiRequestMetric(performance.now() - reqStart, res.statusCode);
        }
      });
    }
    next();
  });
  app.use(express.json({ limit: '25mb' }));
  app.use(express.urlencoded({ extended: true, limit: '25mb' }));
  app.use(
    '/api',
    createCloudReadinessMiddleware({
      isCloudActive: isCloudSqlActive,
      ensureHydrated: ensureCloudHydratedWithTheme,
      getState: getCloudHydrationState,
      bypassPaths: ['/health', '/health/details', '/studio/session', '/cloud/diagnostics'],
    })
  );

  // --- Fail-Closed Cloud SQL Commit-Sync Middleware for Legacy Mutable Endpoints ---
  // Intercepts successful mutating /api/* responses (excluding routes that already write directly to Cloud SQL)
  // and commits the affected mutable tables to PostgreSQL inside a transaction BEFORE sending 2xx.
  // If Cloud SQL is unavailable, fails closed with HTTP 503 rather than stranding writes in ephemeral SQLite.
  const ROUTE_CLOUD_SYNC_MAP: Array<[string, string[]]> = [
    ['/api/service-plans', ['service_plans', 'service_history', 'service_playlist_cues']],
    ['/api/service-flow', ['service_plans', 'service_playlist_cues', 'live_service_notes']],
    ['/api/service-history', ['service_history']],
    ['/api/service-notes', ['live_service_notes']],
    ['/api/service-recovery', ['service_recovery_sessions']],
    ['/api/service/', ['service_playlist_cues', 'service_recovery_sessions', 'presentation_history']],
    ['/api/announcements', ['announcements']],
    ['/api/calendar', ['calendar_events']],
    ['/api/members', ['church_members', 'church_attendance']],
    ['/api/attendance', ['church_attendance']],
    ['/api/templates', ['presentation_templates', 'ecosystem_templates']],
    ['/api/rooms', ['church_rooms', 'room_sync_logs']],
    ['/api/ecosystem/', ['church_rooms', 'room_sync_logs', 'connect_publications', 'connect_notifications', 'connect_member_profiles', 'bible_verse_highlights', 'bible_study_collections', 'bible_study_collection_items', 'ecosystem_templates', 'ecosystem_idempotency_keys']],
    ['/api/phase2/', ['qr_access_tokens', 'stage_publications', 'speaker_handoff_messages', 'connect_identity_sessions', 'phase2_audit_logs', 'congregation_questions', 'live_service_notes', 'app_settings']],
    ['/api/congregation/', ['congregation_polls', 'congregation_poll_votes', 'congregation_questions', 'congregation_quizzes', 'congregation_quiz_responses', 'stage_announcements', 'app_settings']],
    ['/api/bible/favorites', ['favorite_verses']],
    ['/api/bible/collections', ['verse_collections', 'verse_collection_items']],
    ['/api/bible/reading-plans', ['bible_reading_plans', 'bible_reading_plan_entries']],
    ['/api/bible/highlights', ['bible_verse_highlights']],
    ['/api/bible/study-', ['bible_study_sessions', 'bible_study_notes', 'bible_study_collections', 'bible_study_collection_items', 'bible_verse_highlights']],
    ['/api/bible-study/', ['bible_study_sessions', 'bible_study_notes', 'bible_study_collections', 'bible_study_collection_items', 'bible_verse_highlights']],
    ['/api/hymns/collections', ['hymn_collections', 'hymn_collection_items']],
    ['/api/hymns/', ['hymn_chord_sheets', 'hymn_history']],
    ['/api/worship-sets', ['worship_sets', 'worship_set_items']],
    ['/api/media/', ['media_folders', 'media_items', 'media_import_jobs', 'media_playlists', 'media_playlist_items', 'media_editor_settings']],
    ['/api/notes', ['live_service_notes', 'content_versions']],
    ['/api/versions', ['content_versions']],
    ['/api/displays/', ['display_profiles', 'app_settings']],
    ['/api/devices/', ['display_profiles', 'hardware_device_profiles']],
    ['/api/stage/announcements', ['stage_announcements']],
    ['/api/backgrounds/ambient', ['app_settings']],
    ['/api/subtitles/settings', ['app_settings']],
    ['/api/connect/public/profile', ['connect_member_profiles']],
    ['/api/ai/', ['ai_conversations', 'ai_memories', 'ai_sessions', 'ai_provider_usage', 'ai_offline_policy_logs', 'ai_action_history', 'local_ai_models', 'app_settings']],
    ['/api/agent/', ['hymns', 'hymn_slides', 'service_plans', 'announcements', 'calendar_events', 'live_service_notes', 'app_settings']],
    ['/api/studio/', ['broadcast_destinations', 'broadcast_scenes', 'broadcast_logo_presets', 'broadcast_graphics_presets', 'broadcast_recordings', 'broadcast_sessions', 'broadcast_permissions', 'broadcast_audit_logs', 'broadcast_settings', 'broadcast_audio_presets']],
    ['/api/broadcast/', ['broadcast_destinations', 'broadcast_scenes', 'broadcast_logo_presets', 'broadcast_graphics_presets', 'broadcast_recordings', 'broadcast_sessions', 'broadcast_permissions', 'broadcast_audit_logs', 'broadcast_settings', 'broadcast_audio_presets']],
    ['/api/production-os/', ['production_os_kv', 'production_scenarios', 'graphics_compositions', 'display_zone_layouts', 'churchly_plugins']],
    ['/api/production/', ['production_os_kv', 'production_scenarios', 'graphics_compositions', 'display_zone_layouts', 'churchly_plugins']],
    ['/api/plugins', ['churchly_plugins', 'production_os_kv']],
    ['/api/present', ['presentation_history', 'bible_usage_history', 'hymn_history']],
    ['/api/universal-search/missing-requests', ['missing_hymn_requests']],
    ['/api/universal-search', ['universal_search_cache', 'hymn_search_history']],
    ['/api/backups', ['backup_snapshots']],
    ['/api/backup/', ['backup_snapshots']],
  ];
  const DIRECT_CLOUD_SKIP_PREFIXES = [
    '/api/settings',
    '/api/cloud/',
    '/api/studio/session',
    '/api/universal-search/import',
    '/api/database/verify',
    '/api/backup/validate',
  ];
  app.use((req, res, next) => {
    if (!isCloudSqlActive()) return next();
    if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return next();
    if (!req.path.startsWith('/api/')) return next();
    if (DIRECT_CLOUD_SKIP_PREFIXES.some((p) => req.path.startsWith(p))) return next();
    if (/^\/api\/hymns(\/\d+(\/(slides|favorite))?|\/import(-file)?)?$/.test(req.path)) return next();

    const matched = ROUTE_CLOUD_SYNC_MAP.find(([prefix]) => req.path.startsWith(prefix));
    if (!matched) return next();

    const originalJson = res.json.bind(res);
    let intercepted = false;
    res.json = ((body: unknown) => {
      if (intercepted || res.statusCode >= 300 || res.headersSent) {
        return originalJson(body);
      }
      intercepted = true;
      void syncTablesToCloudSql(matched[1])
        .then(() => {
          if (!res.headersSent) originalJson(body);
        })
        .catch((err) => {
          console.error(`[CloudBridge] Commit-sync failed for ${req.method} ${req.path}:`, err);
          if (!res.headersSent) {
            res.status(503);
            originalJson({
              error: 'Cloud database temporarily unavailable. Operation was not committed.',
              code: 'CLOUDSQL_SYNC_FAILED',
            });
          }
        });
      return res;
    }) as typeof res.json;
    next();
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true, maxPayload: 2 * 1024 * 1024 });
  const broadcastWss = createBroadcastWebSocketServer();

  server.on('upgrade', (request, socket, head) => {
    const pathname = new URL(request.url || '/', 'http://localhost').pathname;
    if (pathname === '/ws') {
      if (!isSameOriginOrTrustedLocal(request)) {
        socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
        socket.destroy();
        return;
      }
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    } else if (pathname === '/ws/broadcast') {
      if (!isSameOriginOrTrustedLocal(request)) {
        socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
        socket.destroy();
        return;
      }
      const studioSession = getStudioSessionFromRequest(request);
      if (!studioSession) {
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
        socket.destroy();
        return;
      }
      broadcastWss.handleUpgrade(request, socket, head, (ws) => {
        broadcastWss.emit('connection', ws, request);
      });
    } else {
      socket.destroy();
    }
  });

  const requireStudioRead = (req: express.Request, res: express.Response): boolean => {
    const session = getStudioSessionFromRequest(req);
    if (!session) {
      res.status(401).json({ error: 'Studio session required', code: 'STUDIO_AUTH_REQUIRED' });
      return false;
    }
    if (session.role === 'viewer') {
      res.status(403).json({ error: 'Read-only viewer session cannot access private studio data', code: 'STUDIO_FORBIDDEN' });
      return false;
    }
    return true;
  };

  const requireStudioMutation = (req: express.Request, res: express.Response): boolean => {
    const session = getStudioSessionFromRequest(req);
    if (!session) {
      res.status(401).json({ error: 'Studio session required', code: 'STUDIO_AUTH_REQUIRED' });
      return false;
    }
    const csrf = verifyCsrfForMutation(req, session);
    if (!csrf.ok) {
      res.status(403).json({ error: csrf.reason || 'Invalid or missing CSRF token', code: 'CSRF_INVALID' });
      return false;
    }
    if (session.role === 'viewer') {
      res.status(403).json({ error: 'Read-only viewer session cannot perform mutations', code: 'STUDIO_FORBIDDEN' });
      return false;
    }
    return true;
  };

  // Centralized API security boundary: enforces Studio session + CSRF on all non-public mutations
  // and session auth on sensitive read endpoints while preserving public displays, health, and QR workflows.
  app.use('/api', (req, res, next) => {
    const p = req.path;
    const method = req.method.toUpperCase();
    const isRead = method === 'GET' || method === 'HEAD' || method === 'OPTIONS';

    // Always allow health probe and automatic session bootstrap/lifecycle routes (which enforce their own guards)
    if (
      (isRead && p === '/health') ||
      p === '/studio/session' ||
      p === '/studio/session/rotate'
    ) {
      next();
      return;
    }

    // Explicit public / QR-scoped audience, remote, and Stage endpoints (handled by route-level QR/session guards)
    const isPublicOrScoped =
      p.startsWith('/connect/public/') ||
      p.startsWith('/congregation/public/') ||
      p.startsWith('/phase2/connect/public/') ||
      p === '/phase2/connect/identity/session' ||
      p === '/phase2/connect/identity/revoke' ||
      p === '/remote/pair' ||
      p === '/remote/command' ||
      p.startsWith('/stage/');
    if (isPublicOrScoped) {
      next();
      return;
    }

    // Sensitive read endpoints strictly require a valid server-issued Studio session cookie
    if (isRead) {
      const isSensitiveRead =
        p === '/backup/export' ||
        p === '/backup/snapshots' ||
        p.startsWith('/backup/snapshot/') ||
        p === '/database/backup' ||
        p === '/database/export' ||
        p === '/database/export-zip' ||
        p === '/database/stats' ||
        p.startsWith('/database/backups') ||
        p === '/members' ||
        p.startsWith('/members/') ||
        p === '/attendance' ||
        p.startsWith('/attendance/') ||
        p === '/versions' ||
        p.startsWith('/versions/') ||
        p === '/settings' ||
        p.startsWith('/settings/') ||
        p === '/remote/info' ||
        p === '/congregation/qr' ||
        p.startsWith('/studio/');
      if (isSensitiveRead) {
        if (!requireStudioRead(req, res)) return;
      }
      next();
      return;
    }

    // All remaining state-changing API mutations require a valid Studio session + CSRF token
    // (automatically blocks unauthenticated callers, cross-origin Origins, and forged role headers).
    if (!requireStudioMutation(req, res)) return;
    next();
  });

  const authorizeLegacyStageEndpoint = (
    req: express.Request,
    res: express.Response,
    allowedQrTypes: readonly ('stage_worship' | 'stage_speaker')[]
  ): { scope: 'operator' | 'worship_leader' | 'speaker'; roomSlug: string } | null => {
    const isMutation = req.method !== 'GET' && req.method !== 'HEAD';
    const rawRoomHeader = typeof req.headers['x-room-slug'] === 'string' ? req.headers['x-room-slug'] : undefined;
    const rawRoomQuery = req.query.room !== undefined ? String(req.query.room) : undefined;
    const rawRoomBody =
      isMutation && req.body && typeof req.body === 'object' && 'roomSlug' in req.body && req.body.roomSlug !== undefined
        ? String(req.body.roomSlug)
        : undefined;
    const rawRoom = rawRoomQuery !== undefined ? rawRoomQuery : rawRoomHeader !== undefined ? rawRoomHeader : rawRoomBody;
    const requestedRoomCheck = rawRoom !== undefined ? validateRoomSocketParam(rawRoom) : null;
    if (requestedRoomCheck && !requestedRoomCheck.ok) {
      res.status(requestedRoomCheck.code === 'ROOM_NOT_FOUND' ? 404 : 400).json({
        error: requestedRoomCheck.reason,
        code: requestedRoomCheck.code,
      });
      return null;
    }
    const requestedRoomSlug = requestedRoomCheck?.ok ? requestedRoomCheck.slug : MAIN_SANCTUARY_SLUG;

    const studioSession = getStudioSessionFromRequest(req);
    if (studioSession) {
      if (studioSession.role === 'viewer') {
        res.status(403).json({
          error: 'Read-only viewer session cannot access Stage controls.',
          code: 'STAGE_FORBIDDEN',
        });
        return null;
      }
      if (isMutation) {
        const csrf = verifyCsrfForMutation(req, studioSession);
        if (!csrf.ok) {
          res.status(403).json({ error: csrf.reason || 'Invalid or missing CSRF token', code: 'CSRF_INVALID' });
          return null;
        }
        if (requestedRoomSlug !== MAIN_SANCTUARY_SLUG) {
          res.status(403).json({
            error: `Secondary room "${requestedRoomSlug}" cannot mutate Main Sanctuary stage state.`,
            code: 'STAGE_ROOM_ISOLATED',
          });
          return null;
        }
      }
      return { scope: 'operator', roomSlug: requestedRoomSlug };
    }
    const rawQr = String(req.headers['x-stage-qr-token'] || req.query.qr || req.query.token || '').trim();
    if (!rawQr) {
      res.status(401).json({
        error: 'Stage control requires an authorized Studio session or a valid Stage QR link.',
        code: 'STAGE_AUTH_REQUIRED',
      });
      return null;
    }
    const check = validateQrAccessToken(rawQr, allowedQrTypes, { trackUse: false });
    if (!check.valid || !check.token) {
      const status = check.reason === 'scope_mismatch' ? 403 : 401;
      res.status(status).json({
        error:
          check.reason === 'scope_mismatch'
            ? 'QR token scope is not authorized for this Stage endpoint.'
            : check.reason === 'expired'
            ? 'Stage QR link has expired.'
            : check.reason === 'revoked'
            ? 'Stage QR link has been revoked.'
            : 'Invalid Stage QR link.',
        code: `STAGE_QR_${String(check.reason || 'INVALID').toUpperCase()}`,
      });
      return null;
    }
    const tokenRoom = check.token.room_slug || MAIN_SANCTUARY_SLUG;
    if (rawRoom !== undefined && tokenRoom !== requestedRoomSlug) {
      res.status(403).json({
        error: 'Stage QR token is scoped to a different room.',
        code: 'STAGE_QR_ROOM_MISMATCH',
      });
      return null;
    }
    if (isMutation && (tokenRoom !== MAIN_SANCTUARY_SLUG || requestedRoomSlug !== MAIN_SANCTUARY_SLUG)) {
      res.status(403).json({
        error: `Secondary room "${tokenRoom}" cannot mutate Main Sanctuary stage state.`,
        code: 'STAGE_ROOM_ISOLATED',
      });
      return null;
    }
    return { scope: check.token.access_type === 'stage_worship' ? 'worship_leader' : 'speaker', roomSlug: tokenRoom };
  };

  wss.on('connection', (ws, req) => {
    const url = new URL(req.url || '/ws', 'http://localhost');
    const roleParam = url.searchParams.get('role');
    const roomCheck = validateRoomSocketParam(url.searchParams.get('room'));
    if (!roomCheck.ok) {
      ws.send(JSON.stringify({ type: 'error', code: roomCheck.code, message: roomCheck.reason }));
      ws.close(roomCheck.code === 'ROOM_NOT_FOUND' ? 4004 : 4000, roomCheck.reason);
      return;
    }
    const roomParam = roomCheck.slug;
    const rawStudioToken = parseCookies(req.headers.cookie)[SESSION_COOKIE_NAME];
    const studioSession = validateStudioSessionToken(rawStudioToken);

    let role: 'operator' | 'projector' | 'remote' | 'stage' | 'audience';
    let subRole: 'operator' | 'worship_leader' | 'speaker' | 'audience' = 'audience';
    let qrTokenId: string | undefined;
    let boundStudioToken: string | undefined;

    if (roleParam === 'projector') {
      role = 'projector';
      if (studioSession && studioSession.role !== 'viewer') {
        subRole = 'operator';
        boundStudioToken = rawStudioToken;
      } else {
        subRole = 'audience';
      }
    } else if (roleParam === 'audience') {
      const qrToken = url.searchParams.get('qr') || '';
      if (qrToken) {
        const check = validateQrAccessToken(qrToken, ['connect_audience'], { trackUse: false });
        if (!check.valid || !check.token) {
          ws.send(JSON.stringify({ type: 'error', code: 'QR_INVALID', message: 'Invalid, expired, or revoked Connect QR token' }));
          ws.close(check.reason === 'scope_mismatch' ? 4003 : 4001, 'Unauthorized Connect QR');
          return;
        }
        qrTokenId = check.token.id;
      }
      role = 'audience';
      subRole = 'audience';
    } else if (roleParam === 'remote') {
      const code = url.searchParams.get('code') || '';
      if (!verifyPairingCode(code)) {
        ws.send(JSON.stringify({ type: 'error', code: 'INVALID_PAIRING_CODE', message: 'Invalid pairing code' }));
        ws.close(4001, 'Invalid pairing code');
        return;
      }
      role = 'remote';
      subRole = 'operator';
    } else if (roleParam === 'stage') {
      const qrToken = url.searchParams.get('qr') || '';
      if (qrToken) {
        const check = validateQrAccessToken(qrToken, ['stage_worship', 'stage_speaker'], { trackUse: false });
        if (!check.valid || !check.token) {
          ws.send(
            JSON.stringify({
              type: 'error',
              code: `STAGE_QR_${String(check.reason || 'INVALID').toUpperCase()}`,
              message:
                check.reason === 'scope_mismatch'
                  ? 'Audience QR tokens cannot connect to Stage WebSocket'
                  : 'Invalid, expired, or revoked Stage QR token',
            })
          );
          ws.close(check.reason === 'scope_mismatch' ? 4003 : 4001, 'Unauthorized Stage QR');
          return;
        }
        const tokenRoom = check.token.room_slug || MAIN_SANCTUARY_SLUG;
        if (tokenRoom !== roomParam) {
          ws.send(
            JSON.stringify({
              type: 'error',
              code: 'STAGE_QR_ROOM_MISMATCH',
              message: 'Stage QR token is scoped to a different room',
            })
          );
          ws.close(4003, 'Stage QR room mismatch');
          return;
        }
        role = 'stage';
        subRole = check.token.access_type === 'stage_worship' ? 'worship_leader' : 'speaker';
        qrTokenId = check.token.id;
      } else if (studioSession && studioSession.role !== 'viewer') {
        role = 'stage';
        subRole = 'operator';
        boundStudioToken = rawStudioToken;
      } else if (studioSession && studioSession.role === 'viewer') {
        ws.send(
          JSON.stringify({
            type: 'error',
            code: 'STAGE_FORBIDDEN',
            message: 'Read-only viewer session cannot access Stage control WebSocket',
          })
        );
        ws.close(4003, 'Forbidden: read-only session');
        return;
      } else {
        ws.send(
          JSON.stringify({
            type: 'error',
            code: 'STAGE_AUTH_REQUIRED',
            message: 'Stage WebSocket requires Studio session or valid Stage QR token',
          })
        );
        ws.close(4001, 'Stage auth required');
        return;
      }
    } else {
      // Never default unauthenticated or read-only viewer sockets to operator!
      if (!studioSession) {
        ws.send(
          JSON.stringify({
            type: 'error',
            code: 'STUDIO_AUTH_REQUIRED',
            message: 'Valid Studio session required for operator WebSocket access',
          })
        );
        ws.close(4001, 'Studio authentication required');
        return;
      }
      if (studioSession.role === 'viewer') {
        ws.send(
          JSON.stringify({
            type: 'error',
            code: 'STUDIO_FORBIDDEN',
            message: 'Read-only viewer session cannot access operator WebSocket',
          })
        );
        ws.close(4003, 'Forbidden: read-only session');
        return;
      }
      role = 'operator';
      subRole = 'operator';
      boundStudioToken = rawStudioToken;
    }

    const deviceName = url.searchParams.get('device') || (role === 'remote' ? 'Mobile Phone' : role);
    const meta = registerSocket(ws, role, deviceName, {
      subRole,
      roomSlug: roomParam,
      roomSyncMode: roomCheck.syncMode,
      qrTokenId,
      studioSessionToken: boundStudioToken,
    });
    if (roomParam !== MAIN_SANCTUARY_SLUG && roomCheck.syncMode === 'independent' && roomCheck.state) {
      ws.send(JSON.stringify({ type: 'room:state', room: roomParam, state: roomCheck.state }));
    }

    const revalidateSocketAuth = (): boolean => {
      if (meta.qrTokenId) {
        const status = isQrTokenIdStillActive(meta.qrTokenId);
        if (!status.valid) {
          if (ws.readyState === 1) {
            ws.send(
              JSON.stringify({
                type: 'error',
                code: 'QR_REVOKED',
                message: `Forbidden: QR token ${status.reason || 'invalid'}`,
              })
            );
          }
          ws.close(4003, 'QR token expired or revoked');
          return false;
        }
      }
      if (meta.studioSessionToken) {
        const activeSession = validateStudioSessionToken(meta.studioSessionToken, { allowRenew: false });
        if (!activeSession) {
          if (ws.readyState === 1) {
            ws.send(
              JSON.stringify({
                type: 'error',
                code: 'SESSION_REVOKED',
                message: 'Forbidden: Studio session expired or revoked',
              })
            );
          }
          ws.close(4003, 'Studio session invalid');
          return false;
        }
      }
      return true;
    };

    const revalidationInterval =
      meta.qrTokenId || meta.studioSessionToken
        ? setInterval(() => {
            if (ws.readyState === 1) revalidateSocketAuth();
          }, 15_000)
        : null;
    if (revalidationInterval && typeof revalidationInterval.unref === 'function') {
      revalidationInterval.unref();
    }

    ws.on('close', () => {
      if (revalidationInterval) clearInterval(revalidationInterval);
      unregisterSocket(meta);
    });

    ws.on('message', (rawData) => {
      try {
        if (!revalidateSocketAuth()) return;
        const msg = JSON.parse(rawData.toString());
        const msgType = String(msg?.type || '');

        const isFullControl = role === 'operator' || role === 'remote';
        const isAuthedProjectorShortcut =
          role === 'projector' &&
          subRole === 'operator' &&
          (msgType === 'slide:next' ||
            msgType === 'slide:prev' ||
            msgType === 'controls:update' ||
            msgType === 'video:telemetry');

        let isStageAllowed = false;
        if (role === 'stage') {
          if (subRole === 'operator') {
            isStageAllowed =
              msgType === 'slide:next' ||
              msgType === 'slide:prev' ||
              msgType === 'stage:timer' ||
              msgType === 'stage:update' ||
              msgType === 'stage:handoff_ack' ||
              msgType === 'stage:musician_step' ||
              msgType === 'stage:musician_cue_mode';
          } else if (subRole === 'worship_leader') {
            isStageAllowed =
              msgType === 'slide:next' ||
              msgType === 'slide:prev' ||
              msgType === 'stage:timer' ||
              msgType === 'stage:musician_step' ||
              msgType === 'stage:musician_cue_mode';
          } else if (subRole === 'speaker') {
            isStageAllowed =
              msgType === 'slide:next' ||
              msgType === 'slide:prev' ||
              msgType === 'stage:timer' ||
              msgType === 'stage:update' ||
              msgType === 'stage:handoff_ack';
          }
        }

        if (!isFullControl && !isAuthedProjectorShortcut && !isStageAllowed) {
          ws.send(
            JSON.stringify({
              type: 'error',
              code: 'WS_FORBIDDEN',
              message: `Forbidden: "${role}${role === 'stage' ? `/${subRole}` : ''}" socket cannot dispatch "${msgType || 'unknown'}"`,
            })
          );
          return;
        }

        // Room identity is immutable after WS upgrade; secondary room sockets cannot mutate Main Sanctuary state.
        if (meta.roomSlug !== MAIN_SANCTUARY_SLUG) {
          ws.send(
            JSON.stringify({
              type: 'error',
              code: 'WS_ROOM_ISOLATED',
              message: `Forbidden: secondary room socket "${meta.roomSlug}" cannot dispatch Main Sanctuary action "${msgType || 'unknown'}"`,
            })
          );
          return;
        }

        if (msgType === 'slide:next') navigateSlide(1);
        else if (msgType === 'slide:prev') navigateSlide(-1);
        else if (msgType === 'slide:goto') {
          const targetIdx = typeof msg.index === 'number' ? msg.index : typeof msg.payload === 'number' ? msg.payload : NaN;
          if (!Number.isNaN(targetIdx)) goToSlideIndex(targetIdx);
        } else if (msgType === 'controls:update') updatePresentationControls(msg.payload || {});
        else if (msgType === 'video:control') controlLiveVideo(msg.payload || {});
        else if (msgType === 'video:telemetry') updateVideoTelemetry(msg.payload || {});
        else if (msgType === 'preview:goto' && typeof msg.payload === 'number') goToPreviewSlideIndex(msg.payload);
        else if (msgType === 'preview:go_live') sendPreviewLive();
        else if (msgType === 'preview:clear') clearPreview();
        else if (msgType === 'stage:timer' && msg.payload) controlStageTimer(msg.payload);
        else if (msgType === 'stage:update' && msg.payload) updateStageDisplayState(msg.payload);
        else if (msgType === 'stage:handoff_ack') acknowledgeSpeakerHandoff();
        else if (msgType === 'stage:musician_step' && msg.payload) {
          try {
            stepWorshipSet(msg.payload);
          } catch {
            // ignore if no active worship set
          }
        } else if (msgType === 'stage:musician_cue_mode' && msg.payload?.cuePreviewMode) {
          setMusicianStageCueMode(msg.payload.cuePreviewMode);
        } else if (msgType === 'projector:command' && msg.payload?.command) {
          broadcastProjectorCommand(msg.payload.command, msg.payload);
        }
      } catch {
        // ignore malformed client messages
      }
    });
  });

  // --- Health & Stats ---
  // Unauthenticated /api/health reports real operational readiness (no private paths, data, secrets, or pairing codes).
  // Coalesce concurrent Cloud SQL health probes with a 1s TTL to prevent probe bursts from starving the PG pool.
  let cachedCloudHealth: { value: Awaited<ReturnType<typeof evaluateCloudSqlHealth>>; expiresAt: number } | null = null;
  let inFlightCloudHealth: Promise<Awaited<ReturnType<typeof evaluateCloudSqlHealth>>> | null = null;
  const getCoalescedCloudHealth = async () => {
    const now = Date.now();
    if (cachedCloudHealth && now < cachedCloudHealth.expiresAt) return cachedCloudHealth.value;
    if (!inFlightCloudHealth) {
      inFlightCloudHealth = evaluateCloudSqlHealth()
        .then((value) => {
          cachedCloudHealth = { value, expiresAt: Date.now() + 1000 };
          return value;
        })
        .finally(() => {
          inFlightCloudHealth = null;
        });
    }
    return inFlightCloudHealth;
  };

  app.get('/api/health', async (_req, res) => {
    const cloudActive = isCloudSqlActive();
    let refOk = false;
    let manifestVerified = false;
    let refMode: string = 'error';
    try {
      const refStatus = getReferenceDbStatus();
      refOk = refStatus.ok;
      manifestVerified = refStatus.checksumVerified;
      refMode = refStatus.mode;
    } catch {
      refOk = false;
      manifestVerified = false;
      refMode = 'error';
    }
    const manifestRequired =
      process.env.NODE_ENV === 'production' ||
      process.env.CHURCHLY_STRICT_REFERENCE_DB === '1' ||
      refMode === 'read_only_reference';
    const referenceDbOk = refOk && (!manifestRequired || manifestVerified);
    const refRequiredForHealth =
      process.env.CHURCHLY_STRICT_REFERENCE_DB === '1' ||
      Boolean(process.env.CHURCHLY_REFERENCE_DB_PATH) ||
      fs.existsSync(getReferenceDbPath());

    if (cloudActive) {
      let hyd = getCloudHydrationState();
      if (!hyd.hydrated || hyd.status !== 'ready') {
        hyd = await ensureCloudHydratedWithTheme();
      }
      const cloudHealth = await getCoalescedCloudHealth();
      const hydratedReady = hyd.hydrated && hyd.status === 'ready';
      const ok = cloudHealth.connected && cloudHealth.canonicalComplete && hydratedReady && (!refRequiredForHealth || referenceDbOk);
      res.status(ok ? 200 : 503).json({
        ok,
        status: ok ? 'ready' : 'degraded',
        authoritativeStore: 'cloud_sql_postgresql',
        hydrating: hyd.status === 'hydrating',
        hydrated: hydratedReady,
        hydrationStatus: hyd.status,
        hydrationAttemptCount: hyd.attemptCount,
        dbOk: cloudHealth.connected,
        activeDbComplete: cloudHealth.canonicalComplete,
        schemaVersion: cloudHealth.schemaVersion,
        tableCount: cloudHealth.tableCount,
        latencyMs: cloudHealth.latencyMs,
        booksOk: cloudHealth.booksOk,
        versesOk: cloudHealth.versesOk,
        hymnsOk: cloudHealth.hymnsOk,
        hymnSlidesOk: cloudHealth.hymnSlidesOk,
        translations: cloudHealth.translations,
        objectStorageStatus: cloudHealth.objectStorage.status,
        gcsBucketReachable: cloudHealth.objectStorage.gcsBucketReachable,
        syncPendingCount: cloudHealth.sync.pendingCount,
        syncFailedCount: cloudHealth.sync.failedCount,
        referenceDbOk,
        manifestVerified,
        uptimeSec: Math.round(process.uptime()),
        timestamp: new Date().toISOString(),
      });
      return;
    }

    const activeHealth = evaluateActiveDbHealth();
    const ok = activeHealth.dbOk && activeHealth.activeDbComplete && (!refRequiredForHealth || referenceDbOk);
    res.status(ok ? 200 : 503).json({
      ok,
      status: ok ? 'ready' : 'degraded',
      authoritativeStore: 'local_sqlite',
      dbOk: activeHealth.dbOk,
      activeDbComplete: activeHealth.activeDbComplete,
      integrityOk: activeHealth.integrityOk,
      foreignKeysOk: activeHealth.foreignKeysOk,
      requiredTablesOk: activeHealth.requiredTablesOk,
      booksOk: activeHealth.booksOk,
      versesOk: activeHealth.versesOk,
      hymnsOk: activeHealth.hymnsOk,
      hymnSlidesOk: activeHealth.hymnSlidesOk,
      hasUserRecords: activeHealth.hasUserRecords,
      bootStatus: activeHealth.bootStatus,
      referenceDbOk,
      manifestVerified,
      uptimeSec: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/health/details', async (req, res) => {
    if (!requireStudioRead(req, res)) return;
    const cloudActive = isCloudSqlActive();
    const activeHealth = evaluateActiveDbHealth();
    const rawBoot = getDatabaseBootProtectionState();
    const refStatus = getReferenceDbStatus();
    const manifestRequired =
      process.env.NODE_ENV === 'production' ||
      process.env.CHURCHLY_STRICT_REFERENCE_DB === '1' ||
      refStatus.mode === 'read_only_reference';
    const referenceDbOk = refStatus.ok && (!manifestRequired || refStatus.checksumVerified);
    const refRequiredForHealth =
      process.env.CHURCHLY_STRICT_REFERENCE_DB === '1' ||
      Boolean(process.env.CHURCHLY_REFERENCE_DB_PATH) ||
      fs.existsSync(getReferenceDbPath());
    const hyd = cloudActive ? getCloudHydrationState() : null;
    const cloudHealth = cloudActive ? await evaluateCloudSqlHealth() : null;
    const ok = cloudActive
      ? Boolean(cloudHealth?.connected && cloudHealth?.canonicalComplete && hyd?.hydrated && hyd?.status === 'ready' && (!refRequiredForHealth || referenceDbOk))
      : activeHealth.dbOk && activeHealth.activeDbComplete && (!refRequiredForHealth || referenceDbOk);
    const safeBootProtection = rawBoot
      ? {
          status: rawBoot.status,
          isCustomTestPath: rawBoot.isCustomTestPath,
          integrityOk: rawBoot.integrityOk,
          foreignKeysOk: rawBoot.foreignKeysOk,
          requiredTablesOk: rawBoot.requiredTablesOk,
          booksCount: rawBoot.booksCount,
          versesCount: rawBoot.versesCount,
          hymnsCount: rawBoot.hymnsCount,
          hymnSlidesCount: rawBoot.hymnSlidesCount,
          hasUserRecords: rawBoot.hasUserRecords,
          recoveredFrom: rawBoot.recoveredFrom,
          hasPreservedSnapshot: Boolean(rawBoot.preservedBackupPath),
          warning: rawBoot.warning,
          checkedAt: rawBoot.checkedAt,
        }
      : null;
    res.status(ok ? 200 : 503).json({
      ok,
      status: ok ? 'ready' : 'degraded',
      authoritativeStore: cloudActive ? 'cloud_sql_postgresql' : 'local_sqlite',
      cloudSql: cloudHealth,
      cloudHydration: hyd,
      state: getState(),
      activeDb: activeHealth,
      bootProtection: safeBootProtection,
      referenceDb: {
        enabled: refStatus.enabled,
        mode: refStatus.mode,
        ok: refStatus.ok,
        checksumVerified: refStatus.checksumVerified,
        sizeBytes: refStatus.sizeBytes,
        integrityOk: refStatus.integrityOk,
        booksCount: refStatus.booksCount,
        otBooksCount: refStatus.otBooksCount,
        ntBooksCount: refStatus.ntBooksCount,
        versesCount: refStatus.versesCount,
        svdVersesCount: refStatus.svdVersesCount,
        webVersesCount: refStatus.webVersesCount,
        versesFtsCount: refStatus.versesFtsCount,
        hymnsCount: refStatus.hymnsCount,
        hymnSlidesCount: refStatus.hymnSlidesCount,
        hymnsFtsCount: refStatus.hymnsFtsCount,
        error: refStatus.error,
        checkedAt: refStatus.checkedAt,
      },
    });
  });

  // --- Durable Cloud SQL PostgreSQL APIs (zero-manual-login automatic Studio session) ---
  app.get('/api/cloud/status', async (req, res) => {
    if (!requireStudioRead(req, res)) return;
    try {
      res.json(await getCloudPublicStatusSummary());
    } catch (err) {
      res.status(503).json({ error: (err as Error).message });
    }
  });

  app.get('/api/cloud/settings', async (req, res) => {
    if (!requireStudioRead(req, res)) return;
    try {
      res.json(await getCloudSettings());
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.put('/api/cloud/settings', async (req, res) => {
    if (!requireStudioRead(req, res)) return;
    try {
      const payload = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
      if (typeof payload.ai_mode !== 'undefined') {
        payload.ai_mode = normalizeAiProviderId(String(payload.ai_mode));
      }
      const saved = await upsertCloudSettings(payload);
      try {
        updateSettings(payload as Record<string, string>);
      } catch {
        // local cache update is best-effort when Cloud SQL succeeded
      }
      res.json(saved);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.get('/api/cloud/bible/books', async (_req, res) => {
    try {
      res.json(await listCloudBooks());
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.get('/api/cloud/bible/chapter', async (req, res) => {
    try {
      const translation = req.query.translation === 'WEB' ? 'WEB' : 'SVD';
      const bookCode = String(req.query.book || 'GEN').toUpperCase();
      const chapter = Math.max(1, parseInt(String(req.query.chapter || '1'), 10) || 1);
      res.json(await getCloudChapterVerses(translation, bookCode, chapter));
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.get('/api/cloud/bible/search', async (req, res) => {
    try {
      const q = String(req.query.q || '').trim();
      const translation = req.query.translation ? String(req.query.translation).toUpperCase() : '';
      const limit = Math.min(100, Math.max(1, parseInt(String(req.query.limit || '40'), 10) || 40));
      res.json(await searchCloudBible(q, translation, limit));
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.get('/api/cloud/hymns', async (req, res) => {
    try {
      res.json(await listCloudHymns(String(req.query.q || '')));
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.get('/api/cloud/hymns/:id', async (req, res) => {
    try {
      const id = parseInt(req.params.id, 10);
      if (!Number.isFinite(id)) {
        res.status(400).json({ error: 'Invalid hymn id' });
        return;
      }
      const hymn = await getCloudHymnById(id);
      if (!hymn) {
        res.status(404).json({ error: 'Hymn not found' });
        return;
      }
      res.json(hymn);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.get('/api/cloud/history', async (req, res) => {
    if (!requireStudioRead(req, res)) return;
    try {
      const limit = Math.min(200, Math.max(1, parseInt(String(req.query.limit || '50'), 10) || 50));
      res.json(await listCloudPresentationHistory(limit));
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.get('/api/cloud/media/objects', async (req, res) => {
    if (!requireStudioRead(req, res)) return;
    try {
      res.json(await listCloudMediaObjects());
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.get('/api/cloud/media/objects/:id/content', async (req, res) => {
    if (!requireStudioRead(req, res)) return;
    try {
      const id = parseInt(req.params.id, 10);
      if (!Number.isFinite(id)) {
        res.status(400).json({ error: 'Invalid media object id' });
        return;
      }
      const obj = await getCloudMediaObjectContent(id);
      if (!obj || !obj.buffer) {
        res.status(404).json({ error: 'Media object content not available' });
        return;
      }
      res.setHeader('Content-Type', obj.mimeType || 'application/octet-stream');
      res.setHeader('X-Content-SHA256', obj.sha256Hash);
      res.setHeader('X-Storage-Backend', obj.storageBackend);
      res.send(obj.buffer);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.get('/api/cloud/sync/status', async (req, res) => {
    if (!requireStudioRead(req, res)) return;
    try {
      res.json(await getCloudSyncStatus());
    } catch (err) {
      res.status(503).json({ error: (err as Error).message });
    }
  });

  app.get('/api/cloud/diagnostics', async (req, res) => {
    if (!requireStudioRead(req, res)) return;
    try {
      res.json(await getCloudDiagnostics());
    } catch (err) {
      res.status(503).json({ error: (err as Error).message });
    }
  });

  app.post('/api/cloud/backup/export', async (req, res) => {
    if (!requireStudioRead(req, res)) return;
    try {
      res.status(201).json(await createCloudBackupSnapshot());
    } catch (err) {
      res.status(503).json({ error: (err as Error).message });
    }
  });

  app.get('/api/database/stats', (req, res) => {
    if (!requireStudioRead(req, res)) return;
    try {
      res.json(getDatabaseStats());
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/database/verify', async (_req, res) => {
    try {
      const { stdout } = await execFileAsync('python3', ['scripts/verify_bible.py'], {
        cwd: process.cwd(),
      });
      res.json(JSON.parse(stdout));
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.get('/api/database/backup', (req, res) => {
    if (!requireStudioRead(req, res)) return;
    const dbPath = getDbPath();
    if (!fs.existsSync(dbPath)) {
      res.status(404).json({ error: 'Database file not found' });
      return;
    }
    const downloadName = `church_presenter_backup_${new Date().toISOString().slice(0, 10)}.db`;
    const tmpSnapPath = path.join(
      os.tmpdir(),
      `churchly_download_${Date.now()}_${crypto.randomBytes(4).toString('hex')}.db`
    );
    const cleanup = () => {
      try {
        if (fs.existsSync(tmpSnapPath)) fs.unlinkSync(tmpSnapPath);
      } catch {
        // ignore temp file cleanup error
      }
    };
    try {
      // VACUUM INTO creates a standalone, WAL-checkpointed consistent SQLite backup copy
      getDb().exec(`VACUUM INTO '${tmpSnapPath.replace(/'/g, "''")}'`);
      if (!fs.existsSync(tmpSnapPath) || fs.statSync(tmpSnapPath).size === 0) {
        throw new Error('VACUUM INTO produced an empty backup file');
      }
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.on('close', cleanup);
      res.download(tmpSnapPath, downloadName, () => cleanup());
    } catch (err) {
      cleanup();
      res.status(500).json({
        error: `Database backup snapshot failed (${(err as Error).message}). Refusing to export an uncheckpointed database file.`,
      });
    }
  });

  app.post('/api/database/restore', upload.single('database'), (req, res) => {
    const session = getStudioSessionFromRequest(req);
    if (!session) {
      res.status(401).json({ error: 'Valid server-issued studio session required' });
      return;
    }
    const csrf = verifyCsrfForMutation(req, session);
    if (!csrf.ok) {
      res.status(403).json({ error: csrf.reason || 'Invalid or missing CSRF token' });
      return;
    }
    try {
      if (!req.file || !req.file.buffer || req.file.buffer.length < 1024) {
        res.status(400).json({ error: 'Valid SQLite .db file is required' });
        return;
      }
      const header = req.file.buffer.subarray(0, 16).toString('utf8');
      if (!header.startsWith('SQLite format 3')) {
        res.status(400).json({ error: 'Uploaded file is not a valid SQLite 3 database' });
        return;
      }
      // replaceDatabaseFile strictly enforces a verified pre-restore safety snapshot before overwriting the DB.
      replaceDatabaseFile(req.file.buffer);
      res.json({ ok: true, stats: getDatabaseStats() });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.get('/api/database/export-zip', async (req, res) => {
    if (!requireStudioRead(req, res)) return;
    try {
      const zipPath = path.resolve(process.cwd(), 'dist-package', 'church-ai-presenter.zip');
      if (!fs.existsSync(zipPath)) {
        await execFileAsync('python3', ['scripts/package_zip.py'], { cwd: process.cwd() });
      }
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.download(zipPath, 'church-ai-presenter.zip');
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // --- Bible API ---
  app.get('/api/bible/translations', (_req, res) => {
    res.json(getTranslations());
  });

  app.get('/api/bible/books', (_req, res) => {
    res.json(getBooks());
  });

  app.get('/api/bible/chapter', (req, res) => {
    const translation = (req.query.translation === 'WEB' ? 'WEB' : 'SVD') as BibleTranslationCode;
    const bookCode = String(req.query.book || 'GEN').toUpperCase();
    const chapter = Math.max(1, parseInt(String(req.query.chapter || '1'), 10) || 1);
    res.json(getChapterVerses(translation, bookCode, chapter));
  });

  app.get('/api/bible/search', (req, res) => {
    const q = String(req.query.q || '').trim();
    const translation = (req.query.translation === 'WEB' ? 'WEB' : 'SVD') as BibleTranslationCode;
    const limit = Math.min(100, Math.max(1, parseInt(String(req.query.limit || '40'), 10) || 40));
    res.json(searchBible(q, translation, limit));
  });

  app.get('/api/bible/favorites', (req, res) => {
    const translation = req.query.translation ? (req.query.translation === 'WEB' ? 'WEB' : 'SVD') : undefined;
    res.json(getFavorites(translation));
  });

  app.post('/api/bible/favorites/toggle', (req, res) => {
    const { translation = 'SVD', bookCode, chapter, verse, note = '' } = req.body || {};
    if (!bookCode || !chapter || !verse) {
      res.status(400).json({ error: 'bookCode, chapter, and verse are required' });
      return;
    }
    res.json(toggleFavorite(translation, String(bookCode).toUpperCase(), Number(chapter), Number(verse), note));
  });

  app.get('/api/bible/collections', (_req, res) => {
    res.json(getVerseCollections());
  });

  app.post('/api/bible/collections', (req, res) => {
    const { name, description = '' } = req.body || {};
    if (!name || !String(name).trim()) {
      res.status(400).json({ error: 'Collection name is required' });
      return;
    }
    res.json(createVerseCollection(String(name), String(description)));
  });

  app.post('/api/bible/collections/:id/items', (req, res) => {
    const collectionId = Number(req.params.id);
    const { translation = 'SVD', bookCode, chapter, verseStart, verseEnd } = req.body || {};
    if (!bookCode || !chapter || !verseStart) {
      res.status(400).json({ error: 'bookCode, chapter, and verseStart are required' });
      return;
    }
    res.json(
      addVerseToCollection(
        collectionId,
        translation,
        String(bookCode).toUpperCase(),
        Number(chapter),
        Number(verseStart),
        Number(verseEnd || verseStart)
      )
    );
  });

  app.get('/api/bible/compare', (req, res) => {
    const bookCode = String(req.query.book || 'JHN').toUpperCase();
    const chapter = Math.max(1, parseInt(String(req.query.chapter || '1'), 10) || 1);
    res.json(getBilingualChapterComparison(bookCode, chapter));
  });

  app.get('/api/bible/usage', (req, res) => {
    const limit = Math.min(200, Math.max(1, Number(req.query.limit || 40)));
    res.json(listRecentBibleUsage(limit));
  });

  app.get('/api/bible/parallel', (req, res) => {
    const rawTranslations = String(req.query.translations || 'SVD,WEB');
    const translations = rawTranslations
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const bookCode = String(req.query.book || 'JHN').toUpperCase();
    const chapter = Math.max(1, parseInt(String(req.query.chapter || '1'), 10) || 1);
    res.json(getParallelBibleChapter({ translations, bookCode, chapter }));
  });

  app.get('/api/bible/search-meaning', (req, res) => {
    const q = String(req.query.q || '').trim();
    const translation = (req.query.translation === 'WEB' ? 'WEB' : 'SVD') as BibleTranslationCode;
    const limit = Math.min(60, Math.max(1, parseInt(String(req.query.limit || '24'), 10) || 24));
    res.json(searchBibleByMeaning({ query: q, translation, limit }));
  });

  app.get('/api/bible/reading-plans', (_req, res) => {
    res.json(listBibleReadingPlans());
  });

  app.get('/api/bible/reading-plans/:id', (req, res) => {
    const plan = getBibleReadingPlan(Number(req.params.id));
    if (!plan) {
      res.status(404).json({ error: 'Reading plan not found' });
      return;
    }
    res.json(plan);
  });

  app.post('/api/bible/reading-plans', (req, res) => {
    try {
      const plan = createCustomReadingPlan(req.body || {});
      res.status(201).json(plan);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.put('/api/bible/reading-plans/:id', (req, res) => {
    const planId = Number(req.params.id);
    if (!Number.isFinite(planId) || planId <= 0) {
      res.status(400).json({ error: 'Invalid reading plan ID' });
      return;
    }
    try {
      const plan = updateCustomReadingPlan(planId, req.body || {});
      res.json(plan);
    } catch (err) {
      const msg = (err as Error).message || 'Unable to update reading plan';
      res.status(/not found/i.test(msg) ? 404 : 400).json({ error: msg });
    }
  });

  app.delete('/api/bible/reading-plans/:id', (req, res) => {
    const planId = Number(req.params.id);
    if (!Number.isFinite(planId) || planId <= 0) {
      res.status(400).json({ error: 'Invalid reading plan ID' });
      return;
    }
    try {
      const deleted = deleteReadingPlan(planId);
      if (!deleted) {
        res.status(404).json({ error: 'Reading plan not found' });
        return;
      }
      res.json({ deleted: true });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/bible/reading-plans/entries/:entryId/toggle', (req, res) => {
    try {
      const completed =
        typeof req.body?.completed === 'boolean' ? Boolean(req.body.completed) : undefined;
      res.json(toggleReadingPlanEntryComplete(Number(req.params.entryId), completed));
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.get('/api/bible/cross-references', (req, res) => {
    const bookCode = String(req.query.book || 'JHN').toUpperCase();
    const chapter = Math.max(1, parseInt(String(req.query.chapter || '1'), 10) || 1);
    const verse = req.query.verse ? Math.max(1, parseInt(String(req.query.verse), 10) || 1) : undefined;
    const translation = (req.query.translation === 'WEB' ? 'WEB' : 'SVD') as BibleTranslationCode;
    res.json(getCrossReferencesForPassage({ bookCode, chapter, verse, translation }));
  });

  app.get('/api/bible/commentaries', (req, res) => {
    const bookCode = req.query.book ? String(req.query.book).toUpperCase() : undefined;
    const chapter = req.query.chapter ? Math.max(1, parseInt(String(req.query.chapter), 10) || 1) : undefined;
    const verse = req.query.verse ? Math.max(1, parseInt(String(req.query.verse), 10) || 1) : undefined;
    const q = req.query.q ? String(req.query.q) : undefined;
    const language =
      req.query.language === 'ar' || req.query.language === 'en' ? req.query.language : 'all';
    const page = Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1);
    const pageSize = Math.min(50, Math.max(1, parseInt(String(req.query.pageSize || '20'), 10) || 20));
    res.json(listCommentaries({ bookCode, chapter, verse, q, language, page, pageSize }));
  });

  app.get('/api/bible/dictionary', (req, res) => {
    const q = req.query.q ? String(req.query.q) : undefined;
    const category = req.query.category
      ? (String(req.query.category) as 'person' | 'place' | 'term' | 'concept' | 'event' | 'all')
      : 'all';
    const page = Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1);
    const pageSize = Math.min(60, Math.max(1, parseInt(String(req.query.pageSize || '24'), 10) || 24));
    res.json(listDictionaryEntries({ q, category, page, pageSize }));
  });

  // --- Hymns API ---
  app.get('/api/hymns', (req, res) => {
    const favFlag =
      req.query.favoriteOnly === 'true' ||
      req.query.favoriteOnly === '1' ||
      req.query.favoritesOnly === 'true' ||
      req.query.favoritesOnly === '1';
    res.json(
      listHymns({
        q: req.query.q ? String(req.query.q) : undefined,
        language: req.query.language ? String(req.query.language) : undefined,
        category: req.query.category ? String(req.query.category) : undefined,
        favoriteOnly: favFlag,
        recentOnly: req.query.recentOnly === 'true' || req.query.recentOnly === '1',
        duplicatesOnly: req.query.duplicatesOnly === 'true' || req.query.duplicatesOnly === '1',
        limit: req.query.limit ? Number(req.query.limit) : undefined,
      })
    );
  });

  app.get('/api/hymns/categories', (_req, res) => {
    res.json(getHymnCategories());
  });

  app.get('/api/hymns/recent', (req, res) => {
    const limit = Math.min(100, Math.max(1, Number(req.query.limit || 25)));
    res.json(getRecentlyUsedHymns(limit));
  });

  app.get('/api/hymns/history', (req, res) => {
    const limit = Math.min(200, Math.max(1, Number(req.query.limit || 60)));
    res.json(getHymnHistory(limit));
  });

  app.get('/api/hymns/import-logs', (_req, res) => {
    res.json(getImportLogs(25));
  });

  app.get('/api/hymns/collections', (_req, res) => {
    res.json(listHymnCollections());
  });

  app.post('/api/hymns/collections', (req, res) => {
    try {
      const { name, description = '' } = req.body || {};
      if (!name || !String(name).trim()) {
        res.status(400).json({ error: 'Collection name is required' });
        return;
      }
      res.status(201).json(createHymnCollection(String(name), String(description)));
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.patch('/api/hymns/collections/:id', (req, res) => {
    try {
      const { name, description = '' } = req.body || {};
      res.json(updateHymnCollection(Number(req.params.id), String(name || ''), String(description || '')));
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.delete('/api/hymns/collections/:id', (req, res) => {
    deleteHymnCollection(Number(req.params.id));
    res.json({ ok: true });
  });

  app.post('/api/hymns/collections/:id/items', (req, res) => {
    const collectionId = Number(req.params.id);
    const { hymnId } = req.body || {};
    res.json(addHymnToCollection(collectionId, Number(hymnId)));
  });

  app.delete('/api/hymns/collections/:id/items/:hymnId', (req, res) => {
    res.json(removeHymnFromCollection(Number(req.params.id), Number(req.params.hymnId)));
  });

  app.put('/api/hymns/collections/:id/reorder', (req, res) => {
    const orderedHymnIds = Array.isArray(req.body?.orderedHymnIds)
      ? req.body.orderedHymnIds.map(Number).filter(Number.isFinite)
      : [];
    res.json(reorderHymnCollectionItems(Number(req.params.id), orderedHymnIds));
  });

  // --- Chord Sheets API (#18 — Private Musician Data, Never on Audience Projector) ---
  app.get('/api/hymns/chord-sheets/index', (_req, res) => {
    res.json({ hymnIds: listHymnIdsWithChordSheets() });
  });

  app.get('/api/hymns/:id/chords', (req, res) => {
    const hymnId = Number(req.params.id);
    const sheet = getHymnChordSheet(hymnId);
    res.json({ sheet });
  });

  app.put('/api/hymns/:id/chords', (req, res) => {
    try {
      const hymnId = Number(req.params.id);
      const { contentChordpro = '', bpm = 0, timeSignature = '4/4', arrangementNotes = '' } = req.body || {};
      const result = upsertHymnChordSheet({
        hymnId,
        contentChordpro: String(contentChordpro),
        bpm: Number(bpm || 0),
        timeSignature: String(timeSignature || '4/4'),
        arrangementNotes: String(arrangementNotes || ''),
      });
      refreshMusicianChordSheetIfActive();
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.delete('/api/hymns/:id/chords', (req, res) => {
    const hymnId = Number(req.params.id);
    const deleted = deleteHymnChordSheet(hymnId);
    refreshMusicianChordSheetIfActive();
    res.json({ ok: deleted });
  });

  // --- Worship Set Builder API (#20) ---
  app.get('/api/worship-sets', (_req, res) => {
    res.json(listWorshipSets());
  });

  app.get('/api/worship-sets/:id', (req, res) => {
    const item = getWorshipSetById(Number(req.params.id));
    if (!item) {
      res.status(404).json({ error: 'Worship set not found' });
      return;
    }
    res.json(item);
  });

  app.post('/api/worship-sets', (req, res) => {
    try {
      const { name, notes, servicePlanId, items } = req.body || {};
      const created = createWorshipSet({
        name: String(name || ''),
        notes: typeof notes === 'string' ? notes : '',
        servicePlanId: servicePlanId ? Number(servicePlanId) : null,
        items: Array.isArray(items) ? items : [],
      });
      res.status(201).json(created);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.put('/api/worship-sets/:id', (req, res) => {
    try {
      const { name, notes, servicePlanId, items } = req.body || {};
      const updated = updateWorshipSet(Number(req.params.id), {
        name: typeof name === 'string' ? name : undefined,
        notes: typeof notes === 'string' ? notes : undefined,
        servicePlanId: servicePlanId !== undefined ? (servicePlanId ? Number(servicePlanId) : null) : undefined,
        items: Array.isArray(items) ? items : undefined,
      });
      refreshMusicianChordSheetIfActive();
      res.json(updated);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.put('/api/worship-sets/:id/reorder', (req, res) => {
    try {
      const orderedItemIds = Array.isArray(req.body?.orderedItemIds)
        ? req.body.orderedItemIds.map(Number).filter(Number.isFinite)
        : [];
      const updated = reorderWorshipSetItems(Number(req.params.id), orderedItemIds);
      refreshMusicianChordSheetIfActive();
      res.json(updated);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.delete('/api/worship-sets/:id', (req, res) => {
    deleteWorshipSet(Number(req.params.id));
    refreshMusicianChordSheetIfActive();
    res.json({ ok: true });
  });

  app.post('/api/worship-sets/:id/activate', (req, res) => {
    try {
      const setId = Number(req.params.id);
      const startIndex = Number(req.body?.startIndex || 0);
      const presentHymnLive = req.body?.presentHymnLive !== false;
      res.json(activateWorshipSet(setId, { startIndex, presentHymnLive }));
    } catch (err) {
      res.status(404).json({ error: (err as Error).message });
    }
  });

  app.post('/api/worship-sets/:id/queue', (req, res) => {
    try {
      const setId = Number(req.params.id);
      const confirm = req.body?.confirm === true;
      const replaceIfQueued = req.body?.replaceIfQueued === true;
      const allowDuplicates = req.body?.allowDuplicates === true;
      res.json(queueWorshipSetToService(setId, { confirm, replaceIfQueued, allowDuplicates }));
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/worship-sets/:id/attach-to-plan', (req, res) => {
    try {
      const setId = Number(req.params.id);
      const servicePlanId = Number(req.body?.servicePlanId);
      if (!Number.isFinite(servicePlanId) || servicePlanId <= 0) {
        res.status(400).json({ error: 'Valid servicePlanId is required' });
        return;
      }
      const mode = req.body?.mode === 'append' ? 'append' : 'replace_worship';
      res.json(attachWorshipSetToServicePlan(setId, servicePlanId, { mode }));
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.get('/api/hymns/export', (req, res) => {
    const format = req.query.format === 'csv' ? 'csv' : req.query.format === 'txt' ? 'txt' : 'json';
    const out = exportHymns(format);
    res.setHeader('Content-Type', out.mime);
    res.setHeader('Content-Disposition', `attachment; filename="${out.filename}"`);
    res.send(out.content);
  });

  app.post('/api/hymns/import', async (req, res) => {
    try {
      const { format = 'txt', content, language, license, source, author } = req.body || {};
      if (!content || !String(content).trim()) {
        res.status(400).json({ error: 'Import content is required' });
        return;
      }
      const result = importHymnsFromContent(format, String(content), { language, license, source, author });
      if (isCloudSqlActive()) {
        await syncTablesToCloudSql(['hymns', 'hymn_slides', 'hymn_import_logs']);
      }
      res.json(result);
    } catch (err) {
      const status = (err as Error).message.includes('Cloud database') ? 503 : 400;
      res.status(status).json({ error: (err as Error).message });
    }
  });

  app.post('/api/hymns/import-file', upload.single('file'), async (req, res) => {
    try {
      if (!req.file || !req.file.buffer) {
        res.status(400).json({ error: 'Uploaded file is required (.db, .sqlite, .xml, .json, .csv, .txt, .zip)' });
        return;
      }
      const skipExactDuplicates = req.body?.skipExactDuplicates !== 'false';
      const defaultSource = req.body?.source ? String(req.body.source) : undefined;
      const defaultLicense = req.body?.license ? String(req.body.license) : undefined;
      const originalName = decodeUploadedFilename(req.file.originalname);
      const report = importHymnsFromUploadedFile(req.file.buffer, originalName, {
        skipExactDuplicates,
        defaultSource,
        defaultLicense,
      });
      if (isCloudSqlActive()) {
        await syncTablesToCloudSql(['hymns', 'hymn_slides', 'hymn_import_logs']);
      }
      res.json(report);
    } catch (err) {
      const status = (err as Error).message.includes('Cloud database') ? 503 : 400;
      res.status(status).json({ error: (err as Error).message });
    }
  });

  app.get('/api/hymns/:id', (req, res) => {
    const hymn = getHymnById(Number(req.params.id));
    if (!hymn) {
      res.status(404).json({ error: 'Hymn not found' });
      return;
    }
    res.json(hymn);
  });

  app.post('/api/hymns', async (req, res) => {
    try {
      const created = createHymn(req.body);
      if (isCloudSqlActive()) {
        const full = getHymnById(created.id);
        if (full) {
          const { slides, ...hymnRow } = full as unknown as Record<string, unknown> & { slides?: Array<Record<string, unknown>> };
          await syncHymnAndSlidesToCloudSql(hymnRow, Array.isArray(slides) ? slides : []);
        }
      }
      res.status(201).json(created);
    } catch (err) {
      const status = (err as Error).message.includes('Cloud database') ? 503 : 400;
      res.status(status).json({ error: (err as Error).message });
    }
  });

  app.put('/api/hymns/:id', async (req, res) => {
    try {
      const updated = updateHymn(Number(req.params.id), req.body);
      if (isCloudSqlActive()) {
        const { slides, ...hymnRow } = updated as unknown as Record<string, unknown> & { slides?: Array<Record<string, unknown>> };
        await syncHymnAndSlidesToCloudSql(hymnRow, Array.isArray(slides) ? slides : []);
      }
      refreshLiveHymnIfActive(updated);
      res.json(updated);
    } catch (err) {
      const status = (err as Error).message.includes('Cloud database') ? 503 : 400;
      res.status(status).json({ error: (err as Error).message });
    }
  });

  app.put('/api/hymns/:id/slides', async (req, res) => {
    try {
      const slides = Array.isArray(req.body?.slides) ? req.body.slides : [];
      const updated = updateHymnSlides(Number(req.params.id), slides);
      if (isCloudSqlActive()) {
        const { slides: savedSlides, ...hymnRow } = updated as unknown as Record<string, unknown> & { slides?: Array<Record<string, unknown>> };
        await syncHymnAndSlidesToCloudSql(hymnRow, Array.isArray(savedSlides) ? savedSlides : []);
      }
      refreshLiveHymnIfActive(updated);
      res.json(updated);
    } catch (err) {
      const status = (err as Error).message.includes('Cloud database') ? 503 : 400;
      res.status(status).json({ error: (err as Error).message });
    }
  });

  app.delete('/api/hymns/:id', async (req, res) => {
    try {
      const id = Number(req.params.id);
      if (isCloudSqlActive()) {
        await deleteHymnFromCloudSql(id);
      }
      deleteHymn(id);
      res.json({ ok: true });
    } catch (err) {
      res.status(503).json({ error: (err as Error).message });
    }
  });

  app.post('/api/hymns/:id/favorite', async (req, res) => {
    try {
      const updated = toggleHymnFavorite(Number(req.params.id));
      if (isCloudSqlActive()) {
        const { slides, ...hymnRow } = updated as unknown as Record<string, unknown> & { slides?: Array<Record<string, unknown>> };
        await syncHymnAndSlidesToCloudSql(hymnRow, Array.isArray(slides) ? slides : []);
      }
      res.json(updated);
    } catch (err) {
      const status = (err as Error).message.includes('Cloud database') ? 503 : 404;
      res.status(status).json({ error: (err as Error).message });
    }
  });

  // --- Media Center API ---
  const sendFileWithRange = (req: express.Request, res: express.Response, absPath: string, mimeType: string) => {
    if (!fs.existsSync(absPath)) {
      res.status(404).json({ error: 'Media file missing on disk' });
      return;
    }
    const stat = fs.statSync(absPath);
    const fileSize = stat.size;
    const range = req.headers.range;
    res.setHeader('Content-Type', mimeType || 'application/octet-stream');
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (mimeType && mimeType.includes('svg')) {
      res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
      res.setHeader('Content-Disposition', 'inline');
    } else if (mimeType === 'application/pdf') {
      res.setHeader('Content-Disposition', 'inline');
    }

    if (range) {
      const parts = range.replace(/bytes=/, '').split('-');
      const start = parseInt(parts[0], 10);
      const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
      if (isNaN(start) || isNaN(end) || start >= fileSize || end >= fileSize || start > end) {
        res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
        return;
      }
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${fileSize}`);
      res.setHeader('Content-Length', end - start + 1);
      fs.createReadStream(absPath, { start, end }).pipe(res);
    } else {
      res.setHeader('Content-Length', fileSize);
      fs.createReadStream(absPath).pipe(res);
    }
  };

  // --- Universal Media Library & Smart Link Import ---
  cleanupStaleImportTempFiles();
  const analyzeRateLimit = createSlidingWindowRateLimiter({ windowMs: 60_000, maxRequests: 30 });
  const executeRateLimit = createSlidingWindowRateLimiter({ windowMs: 60_000, maxRequests: 15 });

  app.get('/api/media/providers', (_req, res) => {
    try {
      res.json(listProviderCapabilities());
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/media/import/analyze', async (req, res) => {
    const clientKey = req.ip || req.socket.remoteAddress || 'local';
    const rl = analyzeRateLimit(clientKey);
    if (!rl.allowed) {
      res.setHeader('Retry-After', String(rl.retryAfterSec));
      res.status(429).json({
        error: `Too many URL analysis requests. Try again in ${rl.retryAfterSec}s.`,
        errorCode: 'RATE_LIMITED',
      });
      return;
    }

    try {
      const body = req.body || {};
      const urlsInput: string[] = Array.isArray(body.urls)
        ? body.urls.map(String).slice(0, 10)
        : body.url
        ? [String(body.url)]
        : [];
      if (urlsInput.length === 0) {
        res.status(400).json({ error: 'Provide at least one URL to analyze.', errorCode: 'INVALID_URL' });
        return;
      }
      if (urlsInput.length === 1 && !Array.isArray(body.urls)) {
        const result = await analyzeMediaUrl(urlsInput[0]);
        res.status(result.ok ? 200 : 400).json(result);
        return;
      }
      const results = await Promise.all(urlsInput.map((u) => analyzeMediaUrl(u)));
      res.json({ results });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/media/import/execute', async (req, res) => {
    const clientKey = req.ip || req.socket.remoteAddress || 'local';
    const rl = executeRateLimit(clientKey);
    if (!rl.allowed) {
      res.setHeader('Retry-After', String(rl.retryAfterSec));
      res.status(429).json({
        error: `Import rate limit exceeded. Try again in ${rl.retryAfterSec}s.`,
        errorCode: 'RATE_LIMITED',
      });
      return;
    }

    try {
      const body = req.body || {};
      const rawUrl = String(body.url || '').trim();
      if (!rawUrl) {
        res.status(400).json({ error: 'URL is required.', errorCode: 'INVALID_URL' });
        return;
      }
      const folderId =
        body.folderId !== null && body.folderId !== undefined && body.folderId !== ''
          ? Number(body.folderId)
          : null;
      const tags = Array.isArray(body.tags)
        ? body.tags.map(String)
        : typeof body.tags === 'string'
        ? body.tags.split(',').map((s: string) => s.trim()).filter(Boolean)
        : [];

      const outcome = await executeMediaUrlImport({
        url: rawUrl,
        customTitle: body.customTitle ? String(body.customTitle) : undefined,
        description: body.description !== undefined ? String(body.description) : undefined,
        category: body.category ? String(body.category) : undefined,
        tags,
        folderId: Number.isFinite(folderId as number) ? folderId : null,
        preferEmbed: Boolean(body.preferEmbed),
        allowDuplicate: Boolean(body.allowDuplicate),
        requestedBy: getStudioSessionFromRequest(req)?.role || 'operator',
      });

      if (outcome.job.status === 'failed') {
        res.status(400).json(outcome);
        return;
      }
      res.status(outcome.duplicate ? 200 : 201).json(outcome);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.get('/api/media/import/jobs', (req, res) => {
    try {
      const limit = Number(req.query.limit || 30);
      res.json(listImportJobs(Number.isFinite(limit) ? limit : 30));
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.get('/api/media/import/jobs/:id', (req, res) => {
    const job = getImportJobById(String(req.params.id));
    if (!job) {
      res.status(404).json({ error: 'Import job not found' });
      return;
    }
    res.json(job);
  });

  app.post('/api/media/import/jobs/:id/retry', async (req, res) => {
    const clientKey = req.ip || req.socket.remoteAddress || 'local';
    const rl = executeRateLimit(clientKey);
    if (!rl.allowed) {
      res.setHeader('Retry-After', String(rl.retryAfterSec));
      res.status(429).json({
        error: `Import rate limit exceeded. Try again in ${rl.retryAfterSec}s.`,
        errorCode: 'RATE_LIMITED',
      });
      return;
    }
    try {
      const outcome = await retryImportJob(String(req.params.id));
      res.status(outcome.job.status === 'failed' ? 400 : 200).json(outcome);
    } catch (err) {
      res.status(404).json({ error: (err as Error).message });
    }
  });

  app.delete('/api/media/import/jobs/:id', (req, res) => {
    try {
      deleteImportJob(String(req.params.id));
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.get('/api/media/stats', (_req, res) => {
    try {
      res.json(getMediaStorageStats());
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.get('/api/media/folders', (_req, res) => {
    try {
      res.json(listFolders());
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/media/folders', (req, res) => {
    try {
      const { name, parentId = null, color = '#D4A853' } = req.body || {};
      res.status(201).json(createFolder(String(name || ''), parentId ? Number(parentId) : null, String(color)));
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.patch('/api/media/folders/:id', (req, res) => {
    try {
      res.json(renameFolder(Number(req.params.id), String(req.body?.name || '')));
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.delete('/api/media/folders/:id', (req, res) => {
    try {
      deleteFolder(Number(req.params.id));
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.get('/api/media/playlists', (_req, res) => {
    try {
      res.json(listPlaylists());
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/media/playlists', (req, res) => {
    try {
      const { name, mediaType = 'mixed', description = '' } = req.body || {};
      const mType = mediaType === 'video' || mediaType === 'audio' ? mediaType : 'mixed';
      res.status(201).json(createPlaylist(String(name || ''), mType, String(description || '')));
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.delete('/api/media/playlists/:id', (req, res) => {
    try {
      deletePlaylist(Number(req.params.id));
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/media/playlists/:id/items', (req, res) => {
    try {
      const playlistId = Number(req.params.id);
      const { mediaId = null, hymnAudioTrackId = null } = req.body || {};
      res.json(
        addItemToPlaylist(playlistId, {
          mediaId: mediaId ? Number(mediaId) : null,
          hymnAudioTrackId: hymnAudioTrackId ? Number(hymnAudioTrackId) : null,
        })
      );
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.delete('/api/media/playlists/:id/items/:itemId', (req, res) => {
    try {
      res.json(removePlaylistItem(Number(req.params.id), Number(req.params.itemId)));
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.get('/api/media/pptx-asset/:assetKey/:filename', (req, res) => {
    const abs = getPptxAssetPath(req.params.assetKey, req.params.filename);
    if (!abs) {
      res.status(404).json({ error: 'Presentation asset not found' });
      return;
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (path.extname(abs).toLowerCase() === '.svg') {
      res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
      res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
    }
    res.sendFile(abs);
  });

  app.get('/api/media', (req, res) => {
    try {
      const folderParam = req.query.folderId ? String(req.query.folderId) : 'all';
      const folderId =
        folderParam === 'all' || folderParam === 'unfiled'
          ? folderParam
          : Number(folderParam);
      const mediaTypeParam = req.query.mediaType ? String(req.query.mediaType) : 'all';
      const mediaType: MediaType | 'all' =
        mediaTypeParam === 'presentation' ||
        mediaTypeParam === 'image' ||
        mediaTypeParam === 'video' ||
        mediaTypeParam === 'audio' ||
        mediaTypeParam === 'pdf' ||
        mediaTypeParam === 'document'
          ? mediaTypeParam
          : 'all';
      const providerParam = req.query.provider ? String(req.query.provider) : 'all';
      const storageStatusParam = req.query.storageStatus ? String(req.query.storageStatus) : 'all';

      res.json(
        listMediaItems({
          q: req.query.q ? String(req.query.q) : undefined,
          mediaType,
          folderId: Number.isNaN(folderId as number) ? 'all' : (folderId as number | 'all' | 'unfiled'),
          provider: providerParam as MediaSearchFilters['provider'],
          storageStatus: storageStatusParam as MediaSearchFilters['storageStatus'],
          category: req.query.category ? String(req.query.category) : undefined,
          favoriteOnly: req.query.favoriteOnly === 'true',
          recentOnly: req.query.recentOnly === 'true',
          dateRange: (req.query.dateRange as 'all' | 'today' | '7d' | '30d') || 'all',
          sizeRange: (req.query.sizeRange as 'all' | 'small' | 'medium' | 'large') || 'all',
          sort: (req.query.sort as 'newest' | 'oldest' | 'name' | 'size' | 'recent_opened') || 'newest',
        })
      );
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/media/upload', mediaUpload.array('files', 30), async (req, res) => {
    const files = (req.files as Express.Multer.File[]) || [];
    if (files.length === 0) {
      res.status(400).json({
        error: 'Please select at least one file to upload.',
        errorAr: 'يرجى اختيار ملف واحد على الأقل للرفع.',
      });
      return;
    }

    const folderId = req.body?.folderId && req.body.folderId !== 'null' ? Number(req.body.folderId) : null;
    const category = req.body?.category ? String(req.body.category) : undefined;
    const description = req.body?.description ? String(req.body.description) : undefined;
    const tags = req.body?.tags
      ? String(req.body.tags)
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean)
      : [];

    const uploaded = [];
    const errors: Array<{ filename: string; error: string }> = [];

    for (const f of files) {
      const decodedName = decodeUploadedFilename(f.originalname);
      try {
        const item = await ingestUploadedMediaFile({
          tempFilePath: f.path,
          originalFilename: decodedName,
          mimeType: f.mimetype,
          sizeBytes: f.size,
          folderId: Number.isFinite(folderId) ? folderId : null,
          category,
          tags,
          description,
        });
        uploaded.push(item);
      } catch (err) {
        if (f.path && fs.existsSync(f.path)) {
          try { fs.unlinkSync(f.path); } catch { /* ignore */ }
        }
        errors.push({ filename: decodedName, error: (err as Error).message });
      }
    }

    if (uploaded.length === 0 && errors.length > 0) {
      res.status(400).json({
        error: errors.map((e) => `${e.filename}: ${e.error}`).join('; '),
        errorAr: errors.map((e) => `${e.filename}: ${e.error}`).join(' | '),
        uploaded: [],
        errors,
      });
      return;
    }

    if (isCloudSqlActive() && uploaded.length > 0) {
      try {
        await mirrorMediaItemsToCloudSql(uploaded);
      } catch (err) {
        console.warn('[CloudBridge] Small-media mirror skipped:', (err as Error).message);
      }
    }

    res.status(201).json({ uploaded, errors });
  });

  app.post('/api/media/bulk-move', (req, res) => {
    try {
      const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(Number).filter(Number.isFinite) : [];
      const folderId = req.body?.folderId !== null && req.body?.folderId !== undefined ? Number(req.body.folderId) : null;
      moveMediaItemsToFolder(ids, folderId);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/media/bulk-delete', (req, res) => {
    try {
      const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(Number).filter(Number.isFinite) : [];
      bulkDeleteMediaItems(ids);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.get('/api/media/:id', (req, res, next) => {
    if (req.params.id === 'health-scan') {
      next();
      return;
    }
    const item = getMediaById(Number(req.params.id));
    if (!item) {
      res.status(404).json({ error: 'Media item not found' });
      return;
    }
    res.json(item);
  });

  app.patch('/api/media/:id', (req, res) => {
    try {
      const updated = updateMediaItem(Number(req.params.id), req.body || {});
      res.json(updated);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/media/:id/favorite', (req, res) => {
    try {
      res.json(toggleMediaFavorite(Number(req.params.id)));
    } catch (err) {
      res.status(404).json({ error: (err as Error).message });
    }
  });

  app.post('/api/media/:id/opened', (req, res) => {
    const item = markMediaOpened(Number(req.params.id));
    if (!item) {
      res.status(404).json({ error: 'Media item not found' });
      return;
    }
    res.json(item);
  });

  app.patch('/api/media/:id/progress', (req, res) => {
    try {
      const positionSec = Number(req.body?.positionSec || 0);
      const durationMs = req.body?.durationMs ? Number(req.body.durationMs) : undefined;
      updateMediaPlaybackProgress(Number(req.params.id), positionSec, durationMs);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/media/:id/playback-status', (req, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isFinite(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid media ID' });
        return;
      }
      const updated = updateMediaPlaybackStatus(id, {
        compatibilityStatus: typeof req.body?.compatibilityStatus === 'string' ? req.body.compatibilityStatus : undefined,
        error: req.body?.error,
        markPlayed: Boolean(req.body?.markPlayed),
        clearError: Boolean(req.body?.clearError),
      });
      if (!updated) {
        res.status(404).json({ error: 'Media item not found' });
        return;
      }
      res.json({ ok: true, item: updated });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/media/:id/recheck', async (req, res) => {
    const clientKey = req.ip || req.socket.remoteAddress || 'local';
    const rl = analyzeRateLimit(clientKey);
    if (!rl.allowed) {
      res.setHeader('Retry-After', String(rl.retryAfterSec));
      res.status(429).json({
        error: `Too many recheck requests. Try again in ${rl.retryAfterSec}s.`,
        errorCode: 'RATE_LIMITED',
      });
      return;
    }
    try {
      const id = Number(req.params.id);
      const existing = getMediaById(id);
      if (!existing) {
        res.status(404).json({ error: 'Media item not found' });
        return;
      }
      const urlToCheck = existing.original_url || existing.source_url || '';
      if (!urlToCheck || existing.storage_status === 'local') {
        res.json({ ok: true, item: existing, message: 'Local media item is available offline.' });
        return;
      }
      const analysis = await analyzeMediaUrl(urlToCheck);
      const updated = updateMediaRecheckResult(id, {
        compatibilityStatus: analysis.ok ? analysis.compatibilityStatus : 'INVALID_URL',
        embedUrl: analysis.embedConfig?.embedUrl,
        externalThumbnailUrl: analysis.thumbnailUrl,
        providerContentId: analysis.providerContentId,
        playbackStrategy: analysis.playbackStrategy,
        title: analysis.title,
        warnings: analysis.warnings,
      });
      res.json({ ok: true, analysis, item: updated });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/media/:id/thumbnail', (req, res) => {
    try {
      const dataUrl = String(req.body?.dataUrl || '');
      res.json(saveMediaThumbnail(Number(req.params.id), dataUrl));
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.get('/api/media/:id/thumbnail', (req, res) => {
    const paths = getMediaFilePaths(Number(req.params.id));
    if (!paths || !paths.absThumbnailPath || !fs.existsSync(paths.absThumbnailPath)) {
      res.status(404).json({ error: 'Thumbnail not found' });
      return;
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.sendFile(paths.absThumbnailPath);
  });

  app.post('/api/media/:id/cover', upload.single('cover'), (req, res) => {
    try {
      if (!req.file?.buffer) {
        res.status(400).json({ error: 'Cover image file is required' });
        return;
      }
      res.json(saveMediaCover(Number(req.params.id), req.file.buffer, decodeUploadedFilename(req.file.originalname)));
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.get('/api/media/:id/cover', (req, res) => {
    const paths = getMediaFilePaths(Number(req.params.id));
    if (!paths || !paths.absCoverPath || !fs.existsSync(paths.absCoverPath)) {
      res.status(404).json({ error: 'Cover image not found' });
      return;
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.sendFile(paths.absCoverPath);
  });

  app.post('/api/media/:id/subtitle', upload.single('subtitle'), (req, res) => {
    try {
      if (!req.file?.buffer) {
        res.status(400).json({ error: 'Subtitle (.vtt or .srt) file is required' });
        return;
      }
      res.json(saveMediaSubtitle(Number(req.params.id), req.file.buffer, decodeUploadedFilename(req.file.originalname)));
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.get('/api/media/:id/subtitle', (req, res) => {
    const paths = getMediaFilePaths(Number(req.params.id));
    if (!paths || !paths.absSubtitlePath || !fs.existsSync(paths.absSubtitlePath)) {
      res.status(404).json({ error: 'Subtitle file not found' });
      return;
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Type', 'text/vtt; charset=utf-8');
    res.sendFile(paths.absSubtitlePath);
  });

  app.get('/api/media/:id/stream', (req, res) => {
    const paths = getMediaFilePaths(Number(req.params.id));
    if (!paths) {
      const item = getMediaById(Number(req.params.id));
      if (item && item.storage_status !== 'local') {
        res.status(400).json({
          error: 'This media item is externally hosted and does not have a local file stream.',
          storageStatus: item.storage_status,
          embedUrl: item.embed_url,
        });
        return;
      }
      res.status(404).json({ error: 'Media not found' });
      return;
    }
    const usePlayable = req.query.playable === '1' && paths.absPlayablePath !== paths.absOriginalPath;
    const targetPath = usePlayable ? paths.absPlayablePath : paths.absOriginalPath;
    const mime = usePlayable ? 'video/mp4' : paths.item.mime_type;
    sendFileWithRange(req, res, targetPath, mime);
  });

  app.get('/api/media/:id/download', (req, res) => {
    const paths = getMediaFilePaths(Number(req.params.id));
    if (!paths || !fs.existsSync(paths.absOriginalPath)) {
      const item = getMediaById(Number(req.params.id));
      if (item && item.storage_status !== 'local') {
        res.status(400).json({
          error: 'This item is hosted on an external platform and cannot be downloaded from Churchly local storage.',
          sourceUrl: item.source_url,
        });
        return;
      }
      res.status(404).json({ error: 'Original file not found' });
      return;
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.download(paths.absOriginalPath, paths.item.original_filename);
  });

  app.post('/api/media/:id/present', (req, res) => {
    try {
      const item = getMediaById(Number(req.params.id));
      if (!item) {
        res.status(404).json({ error: 'Media item not found' });
        return;
      }
      markMediaOpened(item.id);
      const slideIndex = Number(req.body?.slideIndex || 0);
      res.json(presentMediaItem(item, slideIndex, 'media-center'));
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.delete('/api/media/:id', (req, res) => {
    try {
      deleteMediaItem(Number(req.params.id));
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.get('/api/universal-search/suggestions', (req, res) => {
    const q = String(req.query.q || '');
    res.json(getSearchSuggestions(q, 10));
  });

  app.get('/api/universal-search/recent', (_req, res) => {
    res.json(getRecentSearches(10));
  });

  // --- Universal Hymn Finder API ---
  app.get('/api/universal-search/providers', (_req, res) => {
    res.json([
      {
        providerId: 'local_sqlite',
        providerName: 'Local SQLite & VerseVIEW DB',
        capabilities: 'Offline full-text Arabic, English & Coptic search + imported VerseVIEW databases',
      },
      {
        providerId: 'st_takla',
        providerName: 'St-Takla.org (Taranim Archive)',
        capabilities: 'Live Arabic & Coptic search + full stanza/chorus retrieval',
      },
      {
        providerId: 'hymnal_net',
        providerName: 'Hymnal.net',
        capabilities: 'Live English & multilingual hymn search + structured lyrics retrieval',
      },
      {
        providerId: 'tasbeha_org',
        providerName: 'Tasbeha.org (Coptic Hymn Library)',
        capabilities: 'Live Coptic, Arabic & English liturgical hymn search + parallel stanzas',
      },
      {
        providerId: 'nfgm_tongues',
        providerName: 'NFGM Tongues of Songs',
        capabilities: 'Arabic + phonetic transliteration catalog + official PDF/PPTX download links',
      },
      {
        providerId: 'silk_road',
        providerName: 'Silk Road Hymns',
        capabilities: 'WordPress REST API multilingual hymn search + full page attribution',
      },
      {
        providerId: 'verseview_online',
        providerName: 'VerseVIEW Online Portal',
        capabilities: 'Restricted (no public search API on verseview.com; supported via local DB import)',
      },
    ]);
  });

  app.post('/api/universal-search', async (req, res) => {
    try {
      const { query, language = 'all', allowOnline = true } = req.body || {};
      if (!query || !String(query).trim()) {
        res.status(400).json({ error: 'Search query is required' });
        return;
      }
      const response = await runUniversalHymnSearch({
        query: String(query).trim(),
        language: language === 'ar' || language === 'en' || language === 'cop' ? language : 'all',
        allowOnline: allowOnline !== false,
        onProgress: (provider) => broadcastSearchProviderStatus(provider),
      });
      setLastUniversalSearch(response);
      res.json(response);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/universal-search/retrieve', async (req, res) => {
    try {
      const { url, providerId } = req.body || {};
      if (!url || !String(url).trim()) {
        res.status(400).json({ error: 'Source URL is required' });
        return;
      }
      const item = await extractHymnFromPageUrl(String(url).trim(), providerId ? String(providerId) : undefined);
      setActiveUniversalResult(item);
      res.json(item);
    } catch (err) {
      const msg = (err as Error).message;
      const isValidation = /URL|port|blocked|private|loopback|protocol/i.test(msg);
      res.status(isValidation ? 400 : 502).json({ error: msg });
    }
  });

  app.post('/api/universal-search/extract-url', async (req, res) => {
    try {
      const { url } = req.body || {};
      if (!url || !String(url).trim()) {
        res.status(400).json({ error: 'URL is required' });
        return;
      }
      const item = await extractHymnFromPageUrl(String(url).trim());
      setActiveUniversalResult(item);
      res.json(item);
    } catch (err) {
      const msg = (err as Error).message;
      const isValidation = /URL|port|blocked|private|loopback|protocol/i.test(msg);
      res.status(isValidation ? 400 : 502).json({ error: msg });
    }
  });

  app.post('/api/universal-search/present', async (req, res) => {
    try {
      let item = req.body?.item as UniversalHymnResult | undefined;
      if (!item) {
        res.status(400).json({ error: 'Universal result item is required' });
        return;
      }
      if ((!item.slides || item.slides.length === 0) && item.sourceUrl && item.canImportLyrics) {
        item = await extractHymnFromPageUrl(item.sourceUrl, item.providerId);
      }
      res.json(presentUniversalResult(item, 'universal-search'));
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/universal-search/import', async (req, res) => {
    try {
      let item = req.body?.item as UniversalHymnResult | undefined;
      if (!item) {
        res.status(400).json({ error: 'Universal result item is required' });
        return;
      }
      if ((!item.slides || item.slides.length === 0) && item.sourceUrl && item.canImportLyrics) {
        item = await extractHymnFromPageUrl(item.sourceUrl, item.providerId);
      }
      const imported = importUniversalResultToLibrary(item);
      if (isCloudSqlActive()) {
        const full = getHymnById(imported.hymn.id);
        if (full) {
          const { slides, ...hymnRow } = full as unknown as Record<string, unknown> & { slides?: Array<Record<string, unknown>> };
          await syncHymnAndSlidesToCloudSql(hymnRow, Array.isArray(slides) ? slides : []);
        }
      }
      setActiveUniversalResult({ ...item, localHymnId: imported.hymn.id });
      res.json(imported);
    } catch (err) {
      const status = (err as Error).message.includes('Cloud database') ? 503 : 400;
      res.status(status).json({ error: (err as Error).message });
    }
  });

  app.get('/api/universal-search/missing-requests', (_req, res) => {
    res.json(listMissingHymnRequests(30));
  });

  app.post('/api/universal-search/missing-requests', (req, res) => {
    const { query, language = 'ar', notes = '', requesterUrl = '' } = req.body || {};
    if (!query || !String(query).trim()) {
      res.status(400).json({ error: 'Hymn query or title is required' });
      return;
    }
    res.status(201).json(
      submitMissingHymnRequest({
        query: String(query),
        language: String(language),
        notes: String(notes),
        requesterUrl: String(requesterUrl),
      })
    );
  });

  // --- Intelligent Hymn Discovery API (Strict Local-First + Opt-In Online) ---
  app.post('/api/hymns/discover', async (req, res) => {
    try {
      const { query, language = 'all', allowOnline = false } = req.body || {};
      const cleanQ = String(query || '').trim();
      if (!cleanQ) {
        res.status(400).json({ error: 'Hymn search query is required' });
        return;
      }
      const response = await runUniversalHymnSearch({
        query: cleanQ,
        language: language === 'ar' || language === 'en' || language === 'cop' ? language : 'all',
        allowOnline: Boolean(allowOnline),
        onProgress: (provider) => broadcastSearchProviderStatus(provider),
      });
      setLastUniversalSearch(response);
      const localMatches = response.results.filter((r) => r.sourceOrigin === 'local' || r.providerId === 'local_sqlite');
      const onlineMatches = response.results.filter((r) => r.sourceOrigin === 'online');
      res.json({
        ...response,
        localMatches,
        onlineMatches,
        aiModeUnaffected: true,
      });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/hymns/discover/preview', async (req, res) => {
    try {
      let item = req.body?.item as UniversalHymnResult | undefined;
      const maxLinesPerSlide = Math.max(2, Math.min(8, Number(req.body?.maxLinesPerSlide || 4)));
      const loadIntoPreview = Boolean(req.body?.loadIntoPreview);
      if (!item) {
        res.status(400).json({ error: 'Hymn item is required' });
        return;
      }
      if ((!item.slides || item.slides.length === 0) && item.sourceUrl && item.canImportLyrics) {
        item = await extractHymnFromPageUrl(item.sourceUrl, item.providerId);
      }
      setActiveUniversalResult(item);
      const formattedSlides = splitUniversalSlidesBalanced(item, maxLinesPerSlide);
      const st = loadIntoPreview ? previewUniversalResult(item, maxLinesPerSlide) : getState();
      res.json({ item, formattedSlides, state: st });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // --- Presentation Engine API ---
  app.get('/api/presentation/state', (req, res) => {
    const rawRoom = req.query.room !== undefined ? String(req.query.room) : undefined;
    const requestedRoomCheck = rawRoom !== undefined ? validateRoomSocketParam(rawRoom) : null;
    if (requestedRoomCheck && !requestedRoomCheck.ok) {
      res.status(requestedRoomCheck.code === 'ROOM_NOT_FOUND' ? 404 : 400).json({
        error: requestedRoomCheck.reason,
        code: requestedRoomCheck.code,
      });
      return;
    }
    const requestedRoomSlug = requestedRoomCheck?.ok ? requestedRoomCheck.slug : MAIN_SANCTUARY_SLUG;

    if (req.query.role === 'projector') {
      if (requestedRoomSlug !== MAIN_SANCTUARY_SLUG) {
        const room = getChurchRoomByExactSlug(requestedRoomSlug);
        if (!room) {
          res.status(404).json({ error: 'Room not found', code: 'ROOM_NOT_FOUND' });
          return;
        }
        if (room.sync_mode !== 'mirror_primary') {
          res.status(403).json({
            error: 'Room is in independent mode; query /api/rooms/:slug/state instead.',
            code: 'ROOM_ISOLATED',
          });
          return;
        }
      }
      res.json(getProjectorSafeState());
      return;
    }
    const studioSession = getStudioSessionFromRequest(req);
    const pairingCode = String(req.headers['x-pairing-code'] || req.query.code || '').trim();
    if (requestedRoomSlug !== MAIN_SANCTUARY_SLUG) {
      const room = getChurchRoomByExactSlug(requestedRoomSlug);
      if (!room) {
        res.status(404).json({ error: 'Room not found', code: 'ROOM_NOT_FOUND' });
        return;
      }
      if (room.sync_mode !== 'mirror_primary') {
        res.status(403).json({
          error: 'Room is in independent mode; query /api/rooms/:slug/state instead.',
          code: 'ROOM_ISOLATED',
        });
        return;
      }
    }
    if (studioSession && studioSession.role !== 'viewer') {
      const st = getState();
      res.json(requestedRoomSlug === MAIN_SANCTUARY_SLUG ? st : { ...st, pairingCode: '', connectedRemotes: [] });
      return;
    }
    if (pairingCode && verifyPairingCode(pairingCode)) {
      if (requestedRoomSlug !== MAIN_SANCTUARY_SLUG) {
        res.status(403).json({ error: 'Main Sanctuary pairing code is isolated to Main Sanctuary', code: 'ROOM_ISOLATED' });
        return;
      }
      res.json(getState());
      return;
    }
    const rawQr = String(req.headers['x-stage-qr-token'] || req.query.qr || '').trim();
    if (rawQr) {
      const check = validateQrAccessToken(rawQr, ['stage_worship', 'stage_speaker'], { trackUse: false });
      if (check.valid && check.token) {
        const tokenRoom = check.token.room_slug || MAIN_SANCTUARY_SLUG;
        if (tokenRoom !== requestedRoomSlug) {
          res.status(403).json({
            error: 'Stage QR token is scoped to a different room',
            code: 'STAGE_QR_ROOM_MISMATCH',
          });
          return;
        }
        const st = getState();
        res.json({ ...st, pairingCode: '', connectedRemotes: [] });
        return;
      }
      res.status(check.reason === 'scope_mismatch' ? 403 : 401).json({
        error: 'Unauthorized Stage QR token',
        code: `STAGE_QR_${String(check.reason || 'INVALID').toUpperCase()}`,
      });
      return;
    }
    if (studioSession && studioSession.role === 'viewer') {
      res.status(403).json({ error: 'Read-only viewer session cannot access private presentation state', code: 'STUDIO_FORBIDDEN' });
      return;
    }
    res.status(401).json({ error: 'Studio session required', code: 'STUDIO_AUTH_REQUIRED' });
  });

  app.post('/api/presentation/bible/compare', (req, res) => {
    try {
      const { bookCode, chapter, verseStart = 1, verseEnd, groupSize = 1, sourceTrigger = 'bible-compare' } = req.body || {};
      if (!bookCode || !chapter) {
        res.status(400).json({ error: 'bookCode and chapter are required' });
        return;
      }
      res.json(
        presentBilingualBiblePassage({
          bookCode: String(bookCode).toUpperCase(),
          chapter: Number(chapter),
          verseStart: Number(verseStart),
          verseEnd: Number(verseEnd || verseStart),
          groupSize: Number(groupSize) || 1,
          target: 'live',
          sourceTrigger,
        })
      );
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/presentation/preview/bible/compare', (req, res) => {
    try {
      const { bookCode, chapter, verseStart = 1, verseEnd, groupSize = 1 } = req.body || {};
      if (!bookCode || !chapter) {
        res.status(400).json({ error: 'bookCode and chapter are required' });
        return;
      }
      res.json(
        presentBilingualBiblePassage({
          bookCode: String(bookCode).toUpperCase(),
          chapter: Number(chapter),
          verseStart: Number(verseStart),
          verseEnd: Number(verseEnd || verseStart),
          groupSize: Number(groupSize) || 1,
          target: 'preview',
        })
      );
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/presentation/bible', (req, res) => {
    try {
      const {
        translation = 'SVD',
        bookCode,
        chapter,
        verseStart = 1,
        verseEnd,
        groupSize = 1,
        sourceTrigger = 'manual',
      } = req.body || {};

      const verses = getVersesRange(
        translation,
        String(bookCode).toUpperCase(),
        Number(chapter),
        Number(verseStart),
        Number(verseEnd || verseStart)
      );
      if (verses.length === 0) {
        res.status(404).json({ error: 'Requested verses not found' });
        return;
      }
      res.json(presentBibleVerses(verses, translation, { groupSize: Number(groupSize) || 1, sourceTrigger }));
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/presentation/hymn', (req, res) => {
    try {
      const { hymnId, slideIndex = 0, sourceTrigger = 'manual' } = req.body || {};
      const hymn = getHymnById(Number(hymnId));
      if (!hymn) {
        res.status(404).json({ error: 'Hymn not found' });
        return;
      }
      res.json(presentHymn(hymn, Number(slideIndex) || 0, sourceTrigger));
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/presentation/custom', (req, res) => {
    try {
      const { title, subtitle, body, secondaryBody, direction } = req.body || {};
      if (!body || !String(body).trim()) {
        res.status(400).json({ error: 'Slide text is required' });
        return;
      }
      res.json(presentCustomSlide({ title: title || 'Custom Slide', subtitle, body, secondaryBody, direction }));
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/presentation/next', (_req, res) => {
    res.json(navigateSlide(1));
  });

  app.post('/api/presentation/prev', (_req, res) => {
    res.json(navigateSlide(-1));
  });

  app.post('/api/presentation/goto', (req, res) => {
    res.json(goToSlideIndex(Number(req.body?.index || 0)));
  });

  app.post('/api/presentation/controls', (req, res) => {
    res.json(updatePresentationControls(req.body || {}));
  });

  app.post('/api/presentation/slide-transition', (req, res) => {
    const { scope = 'live', slideIndex = 0, override = null, clearAll = false } = req.body || {};
    if (clearAll) {
      const targetScope = scope === 'live' || scope === 'preview' ? scope : 'all';
      res.json(clearAllSlideTransitionOverrides(targetScope));
      return;
    }
    const targetScope = scope === 'preview' ? 'preview' : 'live';
    res.json(setSlideTransitionOverride(targetScope, Number(slideIndex) || 0, override));
  });

  app.post('/api/presentation/video/control', (req, res) => {
    res.json(controlLiveVideo(req.body || {}));
  });

  app.post('/api/presentation/projector-command', (req, res) => {
    const command = req.body?.command;
    if (command === 'fullscreen' || command === 'exit_fullscreen' || command === 'close') {
      broadcastProjectorCommand(command, req.body);
      res.json({ ok: true });
      return;
    }
    res.status(400).json({ error: 'Unknown projector command' });
  });

  app.post('/api/presentation/preview/bible', (req, res) => {
    try {
      const {
        translation = 'SVD',
        bookCode,
        chapter,
        verseStart = 1,
        verseEnd,
        groupSize = 1,
      } = req.body || {};
      const verses = getVersesRange(
        translation,
        String(bookCode).toUpperCase(),
        Number(chapter),
        Number(verseStart),
        Number(verseEnd || verseStart)
      );
      if (verses.length === 0) {
        res.status(404).json({ error: 'Requested verses not found' });
        return;
      }
      res.json(previewBibleVerses(verses, translation, Number(groupSize) || 1));
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/presentation/preview/hymn', (req, res) => {
    try {
      const { hymnId, slideIndex = 0 } = req.body || {};
      const hymn = getHymnById(Number(hymnId));
      if (!hymn) {
        res.status(404).json({ error: 'Hymn not found' });
        return;
      }
      res.json(previewHymn(hymn, Number(slideIndex) || 0));
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/presentation/preview/media', (req, res) => {
    try {
      const { mediaId, slideIndex = 0, pageStart, pageEnd } = req.body || {};
      const item = getMediaById(Number(mediaId));
      if (!item) {
        res.status(404).json({ error: 'Media item not found' });
        return;
      }
      res.json(
        previewMediaItem(item, Number(slideIndex) || 0, {
          pageStart: pageStart ? Number(pageStart) : undefined,
          pageEnd: pageEnd ? Number(pageEnd) : undefined,
        })
      );
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/presentation/preview/deck', (req, res) => {
    try {
      const { activeTitle, activeItemType = 'custom', slides, startIndex = 0, mediaId, hymnId, bibleContext } =
        req.body || {};
      if (!Array.isArray(slides) || slides.length === 0) {
        res.status(400).json({ error: 'slides array is required' });
        return;
      }
      res.json(
        previewPresentationDeck({
          activeTitle: String(activeTitle || 'Preview Deck'),
          activeItemType,
          slides,
          startIndex: Number(startIndex) || 0,
          mediaId: mediaId ? Number(mediaId) : undefined,
          hymnId: hymnId ? Number(hymnId) : undefined,
          bibleContext,
        })
      );
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/presentation/deck', (req, res) => {
    try {
      const { activeTitle, activeItemType = 'custom', slides, startIndex = 0, mediaId, hymnId, bibleContext, sourceTrigger } =
        req.body || {};
      if (!Array.isArray(slides) || slides.length === 0) {
        res.status(400).json({ error: 'slides array is required' });
        return;
      }
      res.json(
        presentPresentationDeck({
          activeTitle: String(activeTitle || 'Presentation Deck'),
          activeItemType,
          slides,
          startIndex: Number(startIndex) || 0,
          mediaId: mediaId ? Number(mediaId) : undefined,
          hymnId: hymnId ? Number(hymnId) : undefined,
          bibleContext,
          sourceTrigger,
        })
      );
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/presentation/preview/custom', (req, res) => {
    try {
      const { title, subtitle, body, secondaryBody, direction } = req.body || {};
      if (!body || !String(body).trim()) {
        res.status(400).json({ error: 'Slide text is required' });
        return;
      }
      res.json(previewCustomSlide({ title: title || 'Custom Slide', subtitle, body, secondaryBody, direction }));
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/presentation/preview/goto', (req, res) => {
    res.json(goToPreviewSlideIndex(Number(req.body?.index || 0)));
  });

  app.post('/api/presentation/preview/go-live', (_req, res) => {
    res.json(sendPreviewLive());
  });

  app.post('/api/presentation/preview/clear', (_req, res) => {
    res.json(clearPreview());
  });

  app.get('/api/presentation/playlist/readiness', (_req, res) => {
    res.json(validateServicePlaylistReadiness());
  });

  app.post('/api/presentation/playlist/add', (req, res) => {
    try {
      const body = req.body || {};
      if (!body.itemType || !body.title) {
        res.status(400).json({ error: 'itemType and title are required' });
        return;
      }
      res.json(
        addPlaylistCue(
          {
            itemType: body.itemType,
            title: String(body.title),
            subtitle: body.subtitle ? String(body.subtitle) : undefined,
            hymnId: body.hymnId ? Number(body.hymnId) : undefined,
            mediaId: body.mediaId ? Number(body.mediaId) : undefined,
            announcementId: body.announcementId ? Number(body.announcementId) : undefined,
            worshipSetId: body.worshipSetId ? Number(body.worshipSetId) : undefined,
            worshipSetName: body.worshipSetName ? String(body.worshipSetName) : undefined,
            sectionType: body.sectionType,
            durationSec: typeof body.durationSec === 'number' ? body.durationSec : undefined,
            speakerName: body.speakerName ? String(body.speakerName) : undefined,
            cueNote: body.cueNote ? String(body.cueNote) : undefined,
            cueKind: body.cueKind,
            skipped: Boolean(body.skipped),
            bibleRef: body.bibleRef,
            pdfPageStart: body.pdfPageStart ? Number(body.pdfPageStart) : undefined,
            pdfPageEnd: body.pdfPageEnd ? Number(body.pdfPageEnd) : undefined,
            customDeck: body.customDeck,
            customSlide: body.customSlide,
          },
          { preventDuplicate: Boolean(body.preventDuplicate) }
        )
      );
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/presentation/playlist/:id/activate', (req, res) => {
    try {
      const target = req.body?.target === 'preview' ? 'preview' : 'live';
      res.json(activatePlaylistCue(req.params.id, target));
    } catch (err) {
      res.status(404).json({ error: (err as Error).message });
    }
  });

  app.post('/api/presentation/playlist/:id/duplicate', (req, res) => {
    try {
      res.json(duplicatePlaylistCue(req.params.id));
    } catch (err) {
      res.status(404).json({ error: (err as Error).message });
    }
  });

  app.post('/api/presentation/playlist/:id/skip', (req, res) => {
    try {
      const skipped = typeof req.body?.skipped === 'boolean' ? req.body.skipped : undefined;
      res.json(togglePlaylistCueSkipped(req.params.id, skipped));
    } catch (err) {
      res.status(404).json({ error: (err as Error).message });
    }
  });

  app.post('/api/presentation/playlist/:id/move', (req, res) => {
    const dir = req.body?.direction === 'up' ? 'up' : 'down';
    res.json(movePlaylistCue(req.params.id, dir));
  });

  app.delete('/api/presentation/playlist/:id', (req, res) => {
    res.json(removePlaylistCue(req.params.id));
  });

  app.post('/api/presentation/playlist/clear', (_req, res) => {
    res.json(clearServicePlaylist());
  });

  app.post('/api/presentation/live/edit-slide', (req, res) => {
    const { index = 0, title, subtitle, body, secondaryBody, reference } = req.body || {};
    res.json(editLiveSlideText(Number(index) || 0, { title, subtitle, body, secondaryBody, reference }));
  });

  app.post('/api/presentation/preview/edit-slide', (req, res) => {
    const { index = 0, title, subtitle, body, secondaryBody, reference } = req.body || {};
    res.json(editPreviewSlideText(Number(index) || 0, { title, subtitle, body, secondaryBody, reference }));
  });

  app.post('/api/presentation/display-config', (req, res) => {
    res.json(updateDisplayConfig(req.body || {}));
  });

  app.post('/api/presentation/secondary/from-preview', (_req, res) => {
    res.json(sendPreviewToSecondary());
  });

  app.post('/api/presentation/secondary/controls', (req, res) => {
    res.json(updateSecondaryControls(req.body || {}));
  });

  app.post('/api/presentation/secondary/clear', (_req, res) => {
    res.json(clearSecondaryOutput());
  });

  // --- Global Unified Search (Bible + Hymns + Media + PPTX + Images + Videos + Audio) ---
  app.get('/api/search/global', (req, res) => {
    const q = String(req.query.q || '').trim();
    const filter = String(req.query.type || 'all').toLowerCase();
    const translation = (String(req.query.translation || 'SVD').toUpperCase() === 'WEB' ? 'WEB' : 'SVD') as BibleTranslationCode;

    if (!q) {
      res.json({ query: q, bible: [], hymns: [], media: [] });
      return;
    }

    let bibleResults: ReturnType<typeof searchBible>['verses'] = [];
    if (filter === 'all' || filter === 'bible') {
      const ref = resolveBibleReference(q);
      if (ref) {
        bibleResults = getVersesRange(translation, ref.book.code, ref.chapter, ref.verseStart, ref.verseEnd);
      } else {
        bibleResults = searchBible(q, translation, 12).verses;
      }
    }

    const hymnResults =
      filter === 'all' || filter === 'hymns'
        ? listHymns({ q }).slice(0, 15)
        : [];

    const mediaFilterType =
      filter === 'presentation' || filter === 'image' || filter === 'video' || filter === 'audio' || filter === 'pdf'
        ? filter
        : undefined;
    const mediaResults =
      filter === 'all' || mediaFilterType
        ? listMediaItems({ q, ...(mediaFilterType ? { mediaType: mediaFilterType } : {}) }).slice(0, 18)
        : [];

    res.json({
      query: q,
      bible: bibleResults,
      hymns: hymnResults,
      media: mediaResults,
    });
  });

  // --- AI Voice Assistant API ---
  app.post('/api/ai/transcribe', (_req, res) => {
    res.status(410).json({
      error: 'LOCAL_OFFLINE_ONLY: Server-side speech transcription is disabled. Use browser-local Whisper Web Worker.',
      errorAr: 'التحويل السحابي للصوت معطل بالكامل. يعمل التفريغ الصوتي الآن 100% محلياً داخل المتصفح عبر Whisper.',
      errorEn: 'Cloud speech transcription is disabled. Churchly runs 100% local offline Whisper STT in the browser.',
    });
  });

  app.post('/api/ai/analyze', async (req, res) => {
    try {
      const {
        transcript,
        translation,
      }: { transcript?: string; translation?: BibleTranslationCode; aiMode?: AIMode } = req.body || {};

      if (!transcript || !transcript.trim()) {
        res.status(400).json({
          error: 'Transcript text is required',
          errorAr: 'يرجى كتابة أو نطق عبارة لتحليلها.',
          errorEn: 'Transcript text is required.',
        });
        return;
      }

      const activeTranslation = (translation ||
        (getSetting('default_translation', 'SVD') as BibleTranslationCode)) as BibleTranslationCode;
      const currentState = getState();

      const classification = await analyzeUtterance({
        transcript: transcript.trim(),
        aiMode: 'offline',
        translation: activeTranslation,
        recentTranscripts: getRecentTranscripts(),
        currentContextTitle: currentState.activeTitle,
        onStatus: broadcastAiStatus,
      });

      let universalSearchResp = undefined;
      let outcome: { autoExecuted: boolean; suggestion?: ReturnType<typeof applyVoiceIntentResult>['suggestion'] } = {
        autoExecuted: false,
      };

      if (classification.command === 'UNIVERSAL_SEARCH' && classification.intent !== 'PREACHING') {
        universalSearchResp = await runUniversalHymnSearch({
          query: classification.hymnQuery || transcript.trim(),
          allowOnline: false,
          onProgress: (provider) => broadcastSearchProviderStatus(provider),
        });
        setLastUniversalSearch(universalSearchResp);
        const queued = queueUniversalSuggestions(
          transcript.trim(),
          universalSearchResp,
          classification.reason
        );
        outcome = { autoExecuted: false, suggestion: queued };
      } else if (classification.command === 'SHOW_SEARCH_RESULT') {
        const lastSearch = getLastUniversalSearch();
        const targetIdx = Math.max(0, (classification.searchResultIndex || 1) - 1);
        const picked = lastSearch?.results[targetIdx] || getActiveUniversalResult();
        if (picked) {
          let hydrated = picked;
          if ((!hydrated.slides || hydrated.slides.length === 0) && hydrated.sourceUrl && hydrated.canImportLyrics) {
            hydrated = await extractHymnFromPageUrl(hydrated.sourceUrl, hydrated.providerId);
          }
          if (hydrated.slides && hydrated.slides.length > 0) {
            presentUniversalResult(hydrated, 'voice-ai');
            outcome = { autoExecuted: true };
          } else {
            outcome = applyVoiceIntentResult(transcript.trim(), classification, activeTranslation);
          }
        } else {
          outcome = applyVoiceIntentResult(transcript.trim(), classification, activeTranslation);
        }
      } else if (classification.command === 'SAVE_ACTIVE_HYMN') {
        try {
          saveActiveUniversalHymnToLibrary();
          outcome = { autoExecuted: true };
        } catch {
          outcome = { autoExecuted: false };
        }
      } else {
        outcome = applyVoiceIntentResult(transcript.trim(), classification, activeTranslation);
      }

      res.json({
        transcript: transcript.trim(),
        intent: classification.intent,
        command: classification.command,
        confidence: classification.confidence,
        reason: classification.reason,
        engineUsed: classification.engineUsed,
        modelUsed: classification.modelUsed,
        fallbackUsed: classification.fallbackUsed,
        geminiWarning: classification.geminiWarning,
        autoExecuted: outcome.autoExecuted,
        suggestion: outcome.suggestion,
        universalSearch: universalSearchResp,
        state: getState(),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Local voice intent analysis failed';
      res.status(500).json({
        error: msg,
        errorAr: 'تعذر تحليل الأمر الصوتي محلياً',
        errorEn: msg,
      });
    }
  });

  app.post('/api/ai/suggestions/:id/confirm', async (req, res) => {
    try {
      res.json(await confirmSuggestion(req.params.id));
    } catch (err) {
      res.status(404).json({ error: (err as Error).message });
    }
  });

  app.post('/api/ai/suggestions/:id/dismiss', (req, res) => {
    res.json(dismissSuggestion(req.params.id));
  });

  // --- History & Settings ---
  app.get('/api/history/presentations', (_req, res) => {
    res.json(getPresentationHistory(60));
  });

  app.get('/api/history/ai', (_req, res) => {
    res.json(getAIActionHistory(60));
  });

  app.get('/api/settings', async (_req, res) => {
    if (isCloudSqlActive()) {
      try {
        const cloudSettings = await getCloudSettings();
        res.json({
          ...cloudSettings,
          ai_mode: normalizeAiProviderId(cloudSettings.ai_mode || 'offline'),
        });
        return;
      } catch (err) {
        console.error('[CloudSQL] GET /api/settings unavailable (fail-closed, no SQLite fallback):', err);
        res.status(503).json({
          error: 'Cloud database temporarily unavailable',
          code: 'CLOUDSQL_UNAVAILABLE',
        });
        return;
      }
    }
    const settings = getAllSettings();
    res.json({
      ...settings,
      ai_mode: normalizeAiProviderId(settings.ai_mode || 'offline'),
    });
  });

  app.post('/api/settings', async (req, res) => {
    const payload = { ...(req.body || {}) };
    if (typeof payload.ai_mode !== 'undefined') {
      payload.ai_mode = normalizeAiProviderId(payload.ai_mode);
    }
    if (isCloudSqlActive()) {
      try {
        // Authoritative commit to Cloud SQL FIRST — zero silent SQLite fallback!
        const cloudSaved = await upsertCloudSettings(payload);
        try {
          updateSettings(payload);
        } catch {
          // local cache update is best-effort only after Cloud SQL committed
        }
        res.json({
          ...cloudSaved,
          ai_mode: normalizeAiProviderId(cloudSaved.ai_mode || 'offline'),
        });
        return;
      } catch (err) {
        console.error('[CloudSQL] POST /api/settings unavailable (fail-closed, no SQLite write):', err);
        res.status(503).json({
          error: 'Cloud database temporarily unavailable. Settings were not saved.',
          code: 'CLOUDSQL_UNAVAILABLE',
        });
        return;
      }
    }
    res.json(updateSettings(payload));
  });

  // --- Isolated Multi-Provider AI & Persistent Memory APIs ---
  app.get('/api/ai/providers/status', (_req, res) => {
    res.json({
      activeMode: normalizeAiProviderId(getSetting('ai_mode', 'offline')),
      activeModel: getSetting('ai_model', ''),
      activeRole: getSetting('user_role', 'director'),
      allowOnlineHymnDiscovery: getSetting('allow_online_hymn_discovery', 'false') === 'true',
      providers: getProvidersCatalogStatus(),
    });
  });

  app.post('/api/ai/providers/test', async (req, res) => {
    try {
      const { providerId, modelId } = req.body || {};
      const result = await verifyProviderConnection(providerId, modelId ? String(modelId) : undefined);
      res.status(result.ok ? 200 : result.configured ? 502 : 401).json(result);
    } catch (err) {
      res.status(500).json({ ok: false, error: (err as Error).message });
    }
  });

  app.post('/api/ai/orchestrate', async (req, res) => {
    const abortController = new AbortController();
    const onClose = () => {
      if (!res.writableFinished) abortController.abort();
    };
    res.on('close', onClose);
    try {
      const {
        query,
        providerId,
        modelId,
        roleKey,
        translation,
        sessionContext,
        sessionId,
        allowOnlineHymnSearch,
        autoExecuteSafeActions,
      } = req.body || {};
      if (!query || !String(query).trim()) {
        res.status(400).json({ error: 'Query is required' });
        return;
      }
      const output = await orchestrateAiRequest({
        query: String(query),
        providerId,
        modelId,
        roleKey,
        translation,
        sessionContext,
        sessionId,
        allowOnlineHymnSearch,
        autoExecuteSafeActions,
        signal: abortController.signal,
      });
      if (!res.writableEnded && !abortController.signal.aborted) {
        res.json(output);
      }
    } catch (err) {
      if (abortController.signal.aborted || res.writableEnded) return;
      if (err instanceof AiProviderError) {
        res.status(err.httpStatus).json({
          error: err.messageEn,
          errorAr: err.messageAr,
          code: err.code,
          providerId: err.providerId,
        });
        return;
      }
      res.status(500).json({ error: (err as Error).message || 'AI orchestration failed' });
    } finally {
      res.off('close', onClose);
    }
  });

  app.post('/api/ai/orchestrate/stream', async (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const abortController = new AbortController();
    const onClose = () => {
      if (!res.writableFinished) abortController.abort();
    };
    res.on('close', onClose);

    const writeEvent = (ev: unknown) => {
      if (!res.writableEnded && !abortController.signal.aborted) {
        res.write(`data: ${JSON.stringify(ev)}\n\n`);
      }
    };

    try {
      const {
        query,
        providerId,
        modelId,
        roleKey,
        translation,
        sessionContext,
        sessionId,
        allowOnlineHymnSearch,
        autoExecuteSafeActions,
      } = req.body || {};
      if (!query || !String(query).trim()) {
        writeEvent({ type: 'error', error: 'Query is required', errorAr: 'يرجى كتابة أمر أو سؤال.', code: 'BAD_REQUEST', providerId: 'offline' });
        res.end();
        return;
      }

      await orchestrateAiRequest({
        query: String(query),
        providerId,
        modelId,
        roleKey,
        translation,
        sessionContext,
        sessionId,
        allowOnlineHymnSearch,
        autoExecuteSafeActions,
        signal: abortController.signal,
        onEvent: (ev) => writeEvent(ev),
      });
      if (!res.writableEnded) res.end();
    } catch (err) {
      if (!abortController.signal.aborted && !res.writableEnded) {
        if (err instanceof AiProviderError) {
          writeEvent({
            type: 'error',
            error: err.messageEn,
            errorAr: err.messageAr,
            code: err.code,
            providerId: err.providerId,
          });
        } else {
          writeEvent({
            type: 'error',
            error: (err as Error).message || 'Stream orchestration failed',
            errorAr: 'حدث خطأ أثناء المعالجة.',
            code: 'STREAM_ERROR',
            providerId: 'offline',
          });
        }
      }
      if (!res.writableEnded) res.end();
    } finally {
      res.off('close', onClose);
    }
  });

  app.get('/api/ai/memory', (req, res) => {
    const q = req.query.q ? String(req.query.q) : undefined;
    const category = req.query.category ? (String(req.query.category) as any) : undefined;
    const shareWithCloudOnly = req.query.shareWithCloudOnly === 'true';
    res.json(listAiMemories({ query: q, category, shareWithCloudOnly, limit: 80 }));
  });

  app.post('/api/ai/memory', (req, res) => {
    try {
      const { category = 'fact', memoryKey, memoryValue, contextTags, importance, shareWithCloud } = req.body || {};
      res.status(201).json(
        saveAiMemory({
          category,
          memoryKey: String(memoryKey || ''),
          memoryValue: String(memoryValue || ''),
          contextTags: contextTags ? String(contextTags) : undefined,
          importance: importance !== undefined ? Number(importance) : undefined,
          shareWithCloud: Boolean(shareWithCloud),
        })
      );
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.patch('/api/ai/memory/:id', (req, res) => {
    const id = Number(req.params.id);
    const updated = updateAiMemoryShareFlag(id, Boolean(req.body?.shareWithCloud));
    if (!updated) {
      res.status(404).json({ error: 'Memory not found' });
      return;
    }
    res.json(updated);
  });

  app.delete('/api/ai/memory/:id', (req, res) => {
    deleteAiMemory(Number(req.params.id));
    res.json({ ok: true });
  });

  app.delete('/api/ai/memory', (_req, res) => {
    clearAiMemories();
    res.json({ ok: true });
  });

  app.get('/api/ai/conversations', (req, res) => {
    const sessionId = String(req.query.sessionId || 'default');
    const limit = Math.min(100, Math.max(1, Number(req.query.limit || 30)));
    res.json(listConversationHistory(sessionId, limit));
  });

  app.delete('/api/ai/conversations', (req, res) => {
    const sessionId = String(req.query.sessionId || 'default');
    clearConversationSession(sessionId);
    res.json({ ok: true, sessionId });
  });

  app.get('/api/ai/usage', (_req, res) => {
    res.json(getProviderUsageStats());
  });

  // --- Local-First AI Engine, Hardware/Model Manager, Policy Audit & Session APIs ---
  app.get('/api/ai/local-engine/status', async (req, res) => {
    try {
      const probeOllama = req.query.probeOllama !== 'false';
      const [modelsSummary, policySummary] = await Promise.all([
        getLocalModelStatusSummary({ probeOllama }),
        Promise.resolve(getOfflinePolicySummary()),
      ]);
      res.json({
        ...modelsSummary,
        policy: policySummary,
      });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message || 'Failed to inspect local AI engine' });
    }
  });

  app.post('/api/ai/local-engine/models/register', async (req, res) => {
    try {
      const { name, filePath, runtimeType, quantization, contextLength, expectedSha256, ollamaTag } = req.body || {};
      const result = await registerLocalModel({
        name: String(name || ''),
        filePath: filePath ? String(filePath) : undefined,
        runtimeType,
        quantization: quantization ? String(quantization) : undefined,
        contextLength: contextLength ? Number(contextLength) : undefined,
        expectedSha256: expectedSha256 ? String(expectedSha256) : undefined,
        ollamaTag: ollamaTag ? String(ollamaTag) : undefined,
      });
      res.status(result.ok ? 201 : 400).json(result);
    } catch (err) {
      res.status(500).json({ ok: false, errorEn: (err as Error).message, errorAr: 'فشل تسجيل النموذج المحلي.' });
    }
  });

  app.post('/api/ai/local-engine/models/:id/verify', async (req, res) => {
    try {
      const result = await verifyAndSmokeTestModel(req.params.id);
      res.status(result.ok ? 200 : 422).json(result);
    } catch (err) {
      res.status(500).json({ ok: false, errorEn: (err as Error).message, errorAr: 'فشل اختبار النموذج المحلي.' });
    }
  });

  app.post('/api/ai/local-engine/models/:id/load', async (req, res) => {
    try {
      const result = await loadLocalModel(req.params.id);
      res.status(result.ok ? 200 : 422).json(result);
    } catch (err) {
      res.status(500).json({ ok: false, errorEn: (err as Error).message, errorAr: 'فشل تحميل النموذج المحلي.' });
    }
  });

  app.post('/api/ai/local-engine/models/:id/unload', (req, res) => {
    const model = unloadLocalModel(req.params.id);
    if (!model) {
      res.status(404).json({ error: 'Local model not found' });
      return;
    }
    res.json({ ok: true, model });
  });

  app.delete('/api/ai/local-engine/models/:id', (req, res) => {
    deleteLocalModel(req.params.id);
    res.json({ ok: true });
  });

  app.get('/api/ai/local-engine/policy/logs', (req, res) => {
    const limit = Math.min(200, Math.max(1, Number(req.query.limit || 40)));
    res.json({
      summary: getOfflinePolicySummary(),
      logs: listOfflinePolicyLogs(limit),
    });
  });

  app.get('/api/ai/local-engine/knowledge', (req, res) => {
    const q = String(req.query.q || '').trim();
    res.json(queryChurchlyKnowledge(q));
  });

  app.get('/api/ai/local-engine/sessions/:sessionId', (req, res) => {
    res.json(getConversationContextSummary(req.params.sessionId || 'default', 12));
  });

  app.post('/api/ai/local-engine/conversations/clear', (req, res) => {
    const sessionId = String(req.body?.sessionId || 'default');
    clearConversationSession(sessionId);
    res.json({ ok: true, sessionId });
  });

  // --- Church Members & Attendance APIs ---
  app.get('/api/members', (req, res) => {
    res.json(
      listChurchMembers({
        query: req.query.q ? String(req.query.q) : undefined,
        role: req.query.role ? String(req.query.role) : undefined,
        ministry: req.query.ministry ? String(req.query.ministry) : undefined,
      })
    );
  });

  app.post('/api/members', (req, res) => {
    try {
      res.status(201).json(addChurchMember(req.body || {}));
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.get('/api/attendance', (req, res) => {
    const limit = Math.min(100, Math.max(1, Number(req.query.limit || 20)));
    res.json(listAttendanceRecords(limit));
  });

  app.post('/api/attendance', (req, res) => {
    try {
      res.status(201).json(recordServiceAttendance(req.body || {}));
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // --- Churchly Offline AI Agent API ---
  app.get('/api/agent/permissions', (_req, res) => {
    res.json(getAgentPermissions());
  });

  app.post('/api/agent/permissions', (req, res) => {
    const updated = updateAgentPermissions(req.body || {});
    res.json(updated);
  });

  app.post('/api/agent/plan', async (req, res) => {
    try {
      const { query, translationCode = 'SVD' } = req.body || {};
      if (!query) {
        res.status(400).json({ error: 'Query is required' });
        return;
      }
      const plan = await planAgentTask(String(query), translationCode);
      res.json(plan);
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Failed to plan task' });
    }
  });

  app.post('/api/agent/execute', async (req, res) => {
    try {
      const { actionId, category, payload, confirmedDestructive } = req.body || {};
      if (!category) {
        res.status(400).json({ error: 'Category is required' });
        return;
      }
      if (!isActionAutoPermitted(category)) {
        res.status(403).json({ error: 'Action requires manual operator approval in Direct Execution settings.' });
        return;
      }
      if (category === 'delete_files' && confirmedDestructive !== true) {
        res.status(403).json({ error: 'Destructive deletion requires explicit confirmedDestructive=true.' });
        return;
      }
      let resultSummary = 'Action executed successfully.';
      if (category === 'search_hymns') {
        const db = getDb();
        const term = String(payload?.query || '').trim();
        const rows = db
          .prepare('SELECT id, title FROM hymns WHERE title LIKE ? OR lyrics_ar LIKE ? OR lyrics_en LIKE ? LIMIT 5')
          .all(`%${term}%`, `%${term}%`, `%${term}%`);
        resultSummary = `Found ${rows.length} matching hymns locally.`;
      } else if (category === 'search_bible') {
        const db = getDb();
        const term = String(payload?.query || '').trim();
        const rows = db
          .prepare(
            `SELECT v.book_code, b.name_ar, b.name_en, v.chapter, v.verse, v.text
             FROM verses v
             JOIN books b ON b.id = v.book_id
             WHERE v.text LIKE ?
             LIMIT 5`
          )
          .all(`%${term}%`);
        resultSummary = `Found ${rows.length} matching Bible verses locally.`;
      } else if (category === 'add_service_playlist') {
        resultSummary = 'Added item to service playlist successfully.';
      }
      res.json({ success: true, actionId, resultSummary });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || 'Execution failed' });
    }
  });

  // --- Churchly AI Agent V2 (100% Offline, Context-Aware, Autonomous Control) ---
  app.get('/api/agent/v2/permissions', (_req, res) => {
    res.json(getPermissionsV2());
  });

  app.post('/api/agent/v2/permissions', (req, res) => {
    try {
      const { directExecution, modes, preset } = req.body || {};
      const normalizedPreset =
        preset === 'safe' || preset === 'safe_readonly'
          ? 'safe_readonly'
          : preset === 'assistive' || preset === 'live_assisted'
          ? preset
          : undefined;
      const updated = updatePermissionsV2({
        directExecution: typeof directExecution === 'boolean' ? directExecution : undefined,
        modes: modes && typeof modes === 'object' ? modes : undefined,
        preset: normalizedPreset,
      });
      res.json(updated);
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Failed to update permissions' });
    }
  });

  app.get('/api/agent/v2/context', (_req, res) => {
    res.json(getAgentContextSnapshot());
  });

  app.get('/api/agent/v2/capabilities', (_req, res) => {
    try {
      res.json(getAgentCapabilitiesSummary());
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to load agent capabilities' });
    }
  });

  app.get('/api/agent/v2/local-models', (_req, res) => {
    try {
      const root = path.resolve(process.cwd(), 'public', 'models', 'Xenova');
      const candidates = ['opus-mt-ar-en', 'opus-mt-en-ar'];
      const bundled: Record<string, { filesCount: number; approxBytes: number }> = {};
      for (const name of candidates) {
        const modelDir = path.join(root, name);
        const manifestPath = path.join(modelDir, 'manifest.json');
        if (fs.existsSync(manifestPath)) {
          try {
            const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
              files?: Array<{ file: string; size: number }>;
            };
            const files = Array.isArray(manifest.files) ? manifest.files : [];
            const allExist =
              files.length > 0 &&
              files.every((f) => fs.existsSync(path.join(modelDir, f.file)));
            const onnxCount = files.filter((f) => f.file.endsWith('.onnx')).length;
            if (allExist && onnxCount >= 2) {
              const approxBytes = files.reduce((acc, f) => acc + (Number(f.size) || 0), 0);
              bundled[`Xenova/${name}`] = { filesCount: files.length, approxBytes };
            }
          } catch {
            // ignore corrupt manifest
          }
        }
      }
      res.json({ offline: true, bundled });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to inspect bundled models' });
    }
  });



  app.post('/api/agent/v2/translate-grounding', (req, res) => {
    try {
      const text = String(req.body?.text || '').trim();
      const targetLang = req.body?.targetLang === 'ar' ? 'ar' : 'en';
      if (!text) {
        res.json({ grounded: false, source: null, translatedText: null, referenceLabel: null });
        return;
      }
      res.json(lookupTranslationGrounding({ text, targetLang }));
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Local grounding lookup failed' });
    }
  });

  app.get('/api/agent/v2/search', (req, res) => {
    try {
      const q = String(req.query.q || '').trim();
      const translation = req.query.translation === 'WEB' ? 'WEB' : 'SVD';
      if (!q) {
        res.json({ query: '', normalizedQuery: '', totalHits: 0, bySource: { bible: 0, hymns: 0, media: 0, pptxSlides: 0, history: 0 }, hits: [] });
        return;
      }
      res.json(runUnifiedSmartSearch({ query: q, translation, limitPerSource: 8 }));
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Unified search failed' });
    }
  });

  app.post('/api/agent/v2/plan', async (req, res) => {
    try {
      const studioSession = getStudioSessionFromRequest(req);
      const { query, translation, sessionContext, allowOnlineHymnSearch } = req.body || {};
      if (!query || !String(query).trim()) {
        res.status(400).json({ error: 'Query is required' });
        return;
      }
      const tr = translation === 'WEB' ? 'WEB' : 'SVD';
      const plan = await planAgentTaskV2({
        query: String(query),
        translation: tr,
        sessionContext: sessionContext && typeof sessionContext === 'object' ? sessionContext : undefined,
        sessionId: studioSession?.idHash || undefined,
        roleKey: studioSession?.role,
        allowOnlineHymnSearch: Boolean(allowOnlineHymnSearch),
      });
      res.json(plan);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to plan task' });
    }
  });

  app.post('/api/agent/v2/execute', async (req, res) => {
    try {
      const studioSession = getStudioSessionFromRequest(req);
      if (!studioSession) {
        res.status(401).json({ error: 'Studio session required', code: 'STUDIO_AUTH_REQUIRED' });
        return;
      }
      const { action, trigger, confirmedDestructive } = req.body || {};
      if (!action || !action.id || !action.tool || !action.category) {
        res.status(400).json({ error: 'Valid action object (id, tool, category) is required' });
        return;
      }
      const result = await executeAgentActionV2({
        action,
        trigger: trigger === 'auto' ? 'auto' : 'manual',
        confirmedDestructive: Boolean(confirmedDestructive),
        roleKey: studioSession.role,
        sessionId: studioSession.idHash,
      });
      res.status(result.success ? 200 : result.status === 'awaiting_approval' || result.status === 'cancelled' ? 403 : 422).json(result);
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Execution failed' });
    }
  });

  app.post('/api/agent/v2/execute-batch', async (req, res) => {
    try {
      const studioSession = getStudioSessionFromRequest(req);
      if (!studioSession) {
        res.status(401).json({ error: 'Studio session required', code: 'STUDIO_AUTH_REQUIRED' });
        return;
      }
      const { actions, trigger, confirmedDestructive } = req.body || {};
      if (!Array.isArray(actions)) {
        res.status(400).json({ error: 'actions array is required' });
        return;
      }
      const batchRes = await executeAgentBatchV2({
        actions,
        trigger: trigger === 'auto' ? 'auto' : 'manual',
        confirmedDestructive: Boolean(confirmedDestructive),
        roleKey: studioSession.role,
        sessionId: studioSession.idHash,
      });
      res.json(batchRes);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Batch execution failed' });
    }
  });

  app.get('/api/agent/v2/undo-history', (req, res) => {
    const studioSession = getStudioSessionFromRequest(req);
    if (!studioSession) {
      res.status(401).json({ error: 'Studio session required', code: 'STUDIO_AUTH_REQUIRED' });
      return;
    }
    if (studioSession.role === 'viewer') {
      res.status(403).json({ error: 'Read-only viewer role cannot access undo history', code: 'UNDO_FORBIDDEN' });
      return;
    }
    const items = listAgentUndoHistory(studioSession.idHash);
    res.json({
      items,
      latestUndoId: items[0]?.id || null,
    });
  });

  app.post('/api/agent/v2/undo', (req, res) => {
    try {
      const studioSession = getStudioSessionFromRequest(req);
      if (!studioSession) {
        res.status(401).json({ error: 'Studio session required', code: 'STUDIO_AUTH_REQUIRED' });
        return;
      }
      if (studioSession.role === 'viewer') {
        res.status(403).json({
          success: false,
          code: 'UNDO_FORBIDDEN',
          status: 'forbidden',
          error: 'Read-only viewer role cannot undo changes',
        });
        return;
      }
      const undoId = String(req.body?.undoId || '').trim();
      if (!undoId) {
        res.status(400).json({ success: false, code: 'UNDO_ID_REQUIRED', error: 'undoId is required' });
        return;
      }
      res.json(
        undoAgentAction(undoId, {
          sessionId: studioSession.idHash,
          roleKey: studioSession.role,
        })
      );
    } catch (err: any) {
      if (err instanceof AgentUndoError) {
        res.status(err.httpStatus).json({
          success: false,
          code: err.code,
          status: err.status,
          error: err.message,
          summaryAr: err.messageAr,
          summaryEn: err.messageEn,
        });
        return;
      }
      res.status(500).json({ success: false, code: 'UNDO_FAILED', status: 'failed', error: err?.message || 'Undo failed' });
    }
  });

  app.post('/api/agent/v2/cancel', (req, res) => {
    const taskId = String(req.body?.taskId || '').trim();
    if (taskId) cancelAgentTask(taskId);
    res.json({ ok: true, taskId });
  });

  app.post('/api/agent/v2/emergency-stop', (_req, res) => {
    res.json(emergencyStopAgent());
  });

  // --- Service Plans V2 API (Backward-Compatible + Rich Sections) ---
  app.get('/api/service-plans', (req, res) => {
    const q = req.query.q ? String(req.query.q) : undefined;
    const statusParam = req.query.status ? String(req.query.status) : 'all';
    const status =
      statusParam === 'draft' || statusParam === 'prepared' || statusParam === 'completed'
        ? statusParam
        : 'all';
    const templatesOnly = req.query.templatesOnly === 'true' || req.query.templatesOnly === '1';
    res.json(listServicePlansV2({ q, status, templatesOnly }));
  });

  app.get('/api/service-plans/:id', (req, res) => {
    const plan = getServicePlanV2(Number(req.params.id));
    if (!plan) {
      res.status(404).json({ error: 'Service plan not found' });
      return;
    }
    res.json(plan);
  });

  app.post('/api/service-plans', (req, res) => {
    try {
      const body = req.body || {};
      const st = getState();
      const saved = saveServicePlanV2({
        id: body.id ? Number(body.id) : undefined,
        name: String(body.name || 'خطة خدمة الاجتماع'),
        theme_topic: body.theme_topic !== undefined ? String(body.theme_topic) : body.themeTopic ? String(body.themeTopic) : '',
        notes: body.notes ? String(body.notes) : '',
        status: body.status,
        is_template: Boolean(body.is_template),
        scheduled_date: body.scheduled_date ? String(body.scheduled_date) : '',
        sections: Array.isArray(body.sections) ? body.sections : undefined,
        items: Array.isArray(body.items) ? body.items : !Array.isArray(body.sections) ? st.servicePlaylist : undefined,
      });
      res.json(saved);
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Failed to save service plan' });
    }
  });

  app.post('/api/service-plans/:id/duplicate', (req, res) => {
    try {
      const asTemplate = Boolean(req.body?.asTemplate);
      res.status(201).json(duplicateServicePlanV2(Number(req.params.id), asTemplate));
    } catch (err: any) {
      res.status(404).json({ error: err?.message || 'Failed to duplicate plan' });
    }
  });

  app.get('/api/service-plans/:id/export', (req, res) => {
    try {
      const plan = getServicePlanV2(Number(req.params.id));
      if (!plan) {
        res.status(404).json({ error: 'Service plan not found' });
        return;
      }
      const format = req.query.format === 'json' ? 'json' : 'txt';
      if (format === 'json') {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="service_plan_${plan.id}.json"`);
        res.send(JSON.stringify(plan, null, 2));
        return;
      }
      const txt = exportServicePlanAsText(plan.id);
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="service_plan_${plan.id}.txt"`);
      res.send(txt);
    } catch (err: any) {
      res.status(404).json({ error: err?.message || 'Export failed' });
    }
  });

  app.post('/api/service-plans/:id/load', (req, res) => {
    try {
      const planId = Number(req.params.id);
      const replaceExisting = req.body?.replaceExisting !== false;
      const result = loadServicePlanToPlaylist(planId, replaceExisting);
      const playlistReadiness = validateServicePlaylistReadiness();
      res.json({ ...result, playlistReadiness });
    } catch (err: any) {
      res.status(404).json({ error: err?.message || 'Failed to load service plan' });
    }
  });

  app.post('/api/service-plans/:id/launch', (req, res) => {
    try {
      const planId = Number(req.params.id);
      const presentFirst = req.body?.presentFirst !== false;
      const st = launchPreparedServicePlan(planId, { presentFirst });
      const playlistReadiness = validateServicePlaylistReadiness();
      res.json({ ...st, playlistReadiness });
    } catch (err: any) {
      res.status(404).json({ error: err?.message || 'Failed to launch service plan' });
    }
  });

  app.delete('/api/service-plans/:id', (req, res) => {
    deleteServicePlanV2(Number(req.params.id));
    res.json({ ok: true });
  });

  // --- Service History API ---
  app.get('/api/service-history', (req, res) => {
    const q = String(req.query.q || '');
    const limit = Math.min(300, Math.max(1, Number(req.query.limit || 100)));
    res.json(listServiceHistory(q, limit));
  });

  app.post('/api/service-history', (req, res) => {
    try {
      const body = req.body || {};
      res.status(201).json(
        recordServiceHistoryEntry({
          service_plan_id: body.service_plan_id ? Number(body.service_plan_id) : null,
          title: String(body.title || 'Service'),
          scheduled_date: body.scheduled_date ? String(body.scheduled_date) : '',
          total_duration_sec: Number(body.total_duration_sec || 0),
          sections: Array.isArray(body.sections) ? body.sections : [],
          status: String(body.status || 'completed'),
          notes: String(body.notes || ''),
        })
      );
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Failed to record service history' });
    }
  });

  app.post('/api/service-history/:id/reopen', (req, res) => {
    try {
      res.status(201).json(reopenHistoryAsServicePlan(Number(req.params.id)));
    } catch (err: any) {
      res.status(404).json({ error: err?.message || 'History entry not found' });
    }
  });

  // --- Stage Display API (server-side protected: Studio session OR valid Stage QR token) ---
  app.get('/api/stage/state', (req, res) => {
    const auth = authorizeLegacyStageEndpoint(req, res, ['stage_worship', 'stage_speaker']);
    if (!auth) return;
    if (auth.roomSlug !== MAIN_SANCTUARY_SLUG) {
      const room = getChurchRoomByExactSlug(auth.roomSlug);
      if (!room) {
        res.status(404).json({ error: 'Room not found', code: 'ROOM_NOT_FOUND' });
        return;
      }
      if (room.sync_mode === 'independent') {
        res.json({
          room: { slug: room.slug, name: room.name, syncMode: room.sync_mode, outputProfile: room.output_profile },
          mirroredFromPrimary: false,
          stageDisplay: null,
          speakerHandoff: null,
          currentSlide: room.state.slides[0] || null,
          nextSlide: room.state.slides[1] || null,
          currentSlideIndex: 0,
          totalSlides: room.state.slides.length,
          activeTitle: room.state.activeTitle,
          isPresenting: room.state.isPresenting,
          isBlackScreen: Boolean(room.state.isBlackScreen),
          isBlankScreen: false,
        });
        return;
      }
    }
    const st = getState();
    res.json({
      roomSlug: auth.roomSlug,
      mirroredFromPrimary: auth.roomSlug !== MAIN_SANCTUARY_SLUG,
      stageDisplay: st.stageDisplay,
      speakerHandoff: st.speakerHandoff,
      currentSlide: st.slides[st.currentSlideIndex] || null,
      nextSlide: st.slides[st.currentSlideIndex + 1] || null,
      currentSlideIndex: st.currentSlideIndex,
      totalSlides: st.slides.length,
      activeTitle: st.activeTitle,
      isPresenting: st.isPresenting,
      isBlackScreen: st.isBlackScreen,
      isBlankScreen: st.isBlankScreen,
    });
  });

  app.post('/api/stage/update', (req, res) => {
    if (!authorizeLegacyStageEndpoint(req, res, ['stage_worship', 'stage_speaker'])) return;
    res.json(updateStageDisplayState(req.body || {}));
  });

  app.post('/api/stage/timer', (req, res) => {
    if (!authorizeLegacyStageEndpoint(req, res, ['stage_worship', 'stage_speaker'])) return;
    try {
      const { action = 'start', durationSec, mode } = req.body || {};
      res.json(controlStageTimer({ action, durationSec, mode }));
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Invalid stage timer command' });
    }
  });

  app.post('/api/stage/handoff/ack', (req, res) => {
    if (!authorizeLegacyStageEndpoint(req, res, ['stage_speaker'])) return;
    res.json(acknowledgeSpeakerHandoff());
  });

  app.post('/api/stage/musician/mode', (req, res) => {
    if (!authorizeLegacyStageEndpoint(req, res, ['stage_worship'])) return;
    const mode = req.body?.cuePreviewMode === 'nextSection' ? 'nextSection' : 'next3words';
    res.json(setMusicianStageCueMode(mode));
  });

  app.post('/api/stage/musician/step', (req, res) => {
    if (!authorizeLegacyStageEndpoint(req, res, ['stage_worship'])) return;
    try {
      const { delta, index, present } = req.body || {};
      res.json(
        stepWorshipSet({
          delta: typeof delta === 'number' ? delta : undefined,
          index: typeof index === 'number' ? index : undefined,
          present: typeof present === 'boolean' ? present : true,
        })
      );
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Failed to step worship set' });
    }
  });

  // --- Service Flow Cues (#3), Speaker Handoff (#4), Emergency Control (#5), Live Notes (#6), Recovery (#7) ---
  app.get('/api/service-flow/cues', (req, res) => {
    if (!authorizeLegacyStageEndpoint(req, res, ['stage_worship', 'stage_speaker'])) return;
    res.json(getState().serviceCues || []);
  });

  app.post('/api/service-flow/cues', (req, res) => {
    if (!requireStudioMutation(req, res)) return;
    try {
      const { segmentId, title, note, cueKind, targetTimeOffsetSec } = req.body || {};
      if (!title || !String(title).trim()) {
        res.status(400).json({ error: 'Cue title is required' });
        return;
      }
      res.status(201).json(triggerServiceCue({ segmentId, title, note, cueKind, targetTimeOffsetSec }));
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Failed to add service cue' });
    }
  });

  app.post('/api/service-flow/cues/:id/dismiss', (req, res) => {
    if (!requireStudioMutation(req, res)) return;
    res.json(dismissServiceCue(req.params.id));
  });

  app.post('/api/service-flow/handoff/trigger', (req, res) => {
    if (!requireStudioMutation(req, res)) return;
    try {
      res.json(triggerSpeakerHandoff(req.body || {}));
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Failed to trigger handoff' });
    }
  });

  app.post('/api/service-flow/handoff/acknowledge', (req, res) => {
    if (!authorizeLegacyStageEndpoint(req, res, ['stage_speaker'])) return;
    res.json(acknowledgeSpeakerHandoff());
  });

  app.post('/api/service-flow/emergency/skip', (req, res) => {
    if (!requireStudioMutation(req, res)) return;
    try {
      res.json(emergencySkipCurrent());
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Cannot skip current segment' });
    }
  });

  app.post('/api/service-flow/emergency/jump', (req, res) => {
    if (!requireStudioMutation(req, res)) return;
    try {
      const cueId = String(req.body?.cueId || '').trim();
      if (!cueId) {
        res.status(400).json({ error: 'cueId is required' });
        return;
      }
      res.json(emergencyJumpToCue(cueId));
    } catch (err: any) {
      res.status(404).json({ error: err?.message || 'Target cue not found' });
    }
  });

  app.post('/api/service-flow/emergency/insert', (req, res) => {
    if (!requireStudioMutation(req, res)) return;
    try {
      res.json(emergencyInsertUnscheduled(req.body || {}));
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Failed to insert emergency item' });
    }
  });

  app.post('/api/service-flow/emergency/return', (req, res) => {
    if (!requireStudioMutation(req, res)) return;
    try {
      res.json(emergencyReturnToInterrupted());
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'No interrupted item to return to' });
    }
  });

  app.post('/api/service-flow/emergency/blackout-stop', (req, res) => {
    if (!requireStudioMutation(req, res)) return;
    try {
      res.json(emergencyBlackoutStop({ confirm: req.body?.confirm === true }));
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Confirmation required' });
    }
  });

  app.get('/api/service-notes', (req, res) => {
    if (!requireStudioRead(req, res)) return;
    const servicePlanId = req.query.servicePlanId ? Number(req.query.servicePlanId) : undefined;
    const segmentId = req.query.segmentId ? String(req.query.segmentId) : undefined;
    const q = req.query.q ? String(req.query.q) : undefined;
    res.json(listLiveServiceNotes({ servicePlanId, segmentId, q }));
  });

  app.post('/api/service-notes', (req, res) => {
    if (!requireStudioMutation(req, res)) return;
    try {
      const body = req.body || {};
      const saved = upsertLiveServiceNote({
        id: body.id ? Number(body.id) : undefined,
        service_plan_id: body.service_plan_id ? Number(body.service_plan_id) : null,
        segment_id: body.segment_id ? String(body.segment_id) : '',
        segment_title: body.segment_title ? String(body.segment_title) : '',
        note_text: String(body.note_text ?? ''),
        timestamp_sec: typeof body.timestamp_sec === 'number' ? body.timestamp_sec : 0,
      });
      res.json(saved);
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Failed to save service note' });
    }
  });

  app.delete('/api/service-notes/:id', (req, res) => {
    if (!requireStudioMutation(req, res)) return;
    const deleted = deleteLiveServiceNote(Number(req.params.id));
    res.json({ ok: deleted });
  });

  app.get('/api/service-recovery/pending', (_req, res) => {
    const session = getRecoverySessionInfo();
    res.json({ hasPending: Boolean(session), session });
  });

  app.post('/api/service-recovery/resolve', (req, res) => {
    try {
      const action =
        req.body?.action === 'resume'
          ? 'resume'
          : req.body?.action === 'return_to_prep'
          ? 'return_to_prep'
          : 'start_new';
      const confirm = req.body?.confirm === true;
      const sessionId = req.body?.sessionId ? Number(req.body.sessionId) : undefined;
      res.json(resolvePendingRecoverySession({ sessionId, action, confirm }));
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Failed to resolve recovery session' });
    }
  });

  // --- Church Calendar API ---
  app.get('/api/calendar/events', (req, res) => {
    const q = req.query.q ? String(req.query.q) : undefined;
    const category = req.query.category ? (String(req.query.category) as any) : 'all';
    const fromDate = req.query.fromDate ? String(req.query.fromDate) : undefined;
    const toDate = req.query.toDate ? String(req.query.toDate) : undefined;
    res.json(listCalendarEvents({ q, category, fromDate, toDate }));
  });

  app.get('/api/calendar/upcoming', (req, res) => {
    const limit = Math.min(30, Math.max(1, Number(req.query.limit || 6)));
    res.json(getUpcomingCalendarEvents(limit));
  });

  app.post('/api/calendar/events', (req, res) => {
    try {
      res.status(201).json(createCalendarEvent(req.body || {}));
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Failed to create event' });
    }
  });

  app.patch('/api/calendar/events/:id', (req, res) => {
    try {
      res.json(updateCalendarEvent(Number(req.params.id), req.body || {}));
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Failed to update event' });
    }
  });

  app.delete('/api/calendar/events/:id', (req, res) => {
    deleteCalendarEvent(Number(req.params.id));
    res.json({ ok: true });
  });

  app.get('/api/calendar/export/ics', (_req, res) => {
    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="churchly_calendar.ics"');
    res.send(exportCalendarIcs());
  });

  app.get('/api/calendar/export/json', (_req, res) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="churchly_calendar.json"');
    res.send(JSON.stringify({ events: listCalendarEvents() }, null, 2));
  });

  app.post('/api/calendar/import', (req, res) => {
    try {
      const { content, format = 'ics' } = req.body || {};
      if (!content || !String(content).trim()) {
        res.status(400).json({ error: 'Calendar content is required' });
        return;
      }
      res.status(201).json(importCalendarPayload(String(content), format === 'json' ? 'json' : 'ics'));
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Failed to import calendar' });
    }
  });

  // --- Announcements API ---
  app.get('/api/announcements', (_req, res) => {
    res.json(listAnnouncements());
  });

  app.post('/api/announcements', (req, res) => {
    try {
      res.status(201).json(createAnnouncement(req.body || {}));
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Failed to create announcement' });
    }
  });

  app.patch('/api/announcements/:id', (req, res) => {
    try {
      res.json(updateAnnouncement(Number(req.params.id), req.body || {}));
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Failed to update announcement' });
    }
  });

  app.post('/api/announcements/:id/duplicate', (req, res) => {
    try {
      res.status(201).json(duplicateAnnouncement(Number(req.params.id)));
    } catch (err: any) {
      res.status(404).json({ error: err?.message || 'Announcement not found' });
    }
  });

  app.delete('/api/announcements/:id', (req, res) => {
    deleteAnnouncement(Number(req.params.id));
    res.json({ ok: true });
  });

  app.post('/api/announcements/:id/present', (req, res) => {
    try {
      const target = req.body?.target === 'preview' ? 'preview' : 'live';
      res.json(presentAnnouncementById(Number(req.params.id), target));
    } catch (err: any) {
      res.status(404).json({ error: err?.message || 'Announcement not found' });
    }
  });

  app.get('/api/announcements/:id/slide', (req, res) => {
    const ann = getAnnouncementById(Number(req.params.id));
    if (!ann) {
      res.status(404).json({ error: 'Announcement not found' });
      return;
    }
    res.json(buildAnnouncementSlide(ann));
  });

  // --- Presentation Templates API ---
  app.get('/api/templates', (_req, res) => {
    res.json(listPresentationTemplates());
  });

  app.post('/api/templates', (req, res) => {
    try {
      res.status(201).json(createPresentationTemplate(req.body || {}));
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Failed to create template' });
    }
  });

  app.patch('/api/templates/:id', (req, res) => {
    try {
      res.json(updatePresentationTemplate(Number(req.params.id), req.body || {}));
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Failed to update template' });
    }
  });

  app.delete('/api/templates/:id', (req, res) => {
    try {
      deletePresentationTemplate(Number(req.params.id));
      res.json({ ok: true });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Cannot delete template' });
    }
  });

  app.post('/api/templates/:id/apply', (req, res) => {
    try {
      const tpl = getPresentationTemplateById(Number(req.params.id));
      if (!tpl) {
        res.status(404).json({ error: 'Template not found' });
        return;
      }
      res.json(applyPresentationTemplateToLive(tpl.id));
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Failed to apply template' });
    }
  });

  // --- Real SQLite Reports & Analytics API ---
  app.get('/api/reports', (_req, res) => {
    try {
      res.json(getChurchlyReports());
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to load reports' });
    }
  });

  // --- Portable Backup & Validated Restore API ---
  app.get('/api/backup/export', (_req, res) => {
    try {
      const bundle = exportFullBackupBundle();
      const stamp = new Date().toISOString().slice(0, 10);
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="churchly_backup_${stamp}.churchly.json"`);
      res.send(JSON.stringify(bundle, null, 2));
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to export backup' });
    }
  });

  app.get('/api/backup/snapshots', (_req, res) => {
    res.json(listBackupSnapshots());
  });

  app.post('/api/backup/snapshot', (req, res) => {
    const session = getStudioSessionFromRequest(req);
    if (!session) {
      res.status(401).json({ error: 'Valid server-issued studio session required' });
      return;
    }
    const csrf = verifyCsrfForMutation(req, session);
    if (!csrf.ok) {
      res.status(403).json({ error: csrf.reason || 'Invalid or missing CSRF token' });
      return;
    }
    try {
      const type = req.body?.backupType === 'auto' ? 'auto' : 'manual';
      res.status(201).json(createBackupSnapshot(type));
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to create snapshot' });
    }
  });

  app.get('/api/backup/snapshot/:filename/download', (req, res) => {
    const abs = getBackupSnapshotFilePath(req.params.filename);
    if (!abs) {
      res.status(404).json({ error: 'Snapshot not found' });
      return;
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.download(abs, path.basename(abs));
  });

  app.delete('/api/backup/snapshot/:filename', (req, res) => {
    const session = getStudioSessionFromRequest(req);
    if (!session) {
      res.status(401).json({ error: 'Valid server-issued studio session required' });
      return;
    }
    const csrf = verifyCsrfForMutation(req, session);
    if (!csrf.ok) {
      res.status(403).json({ error: csrf.reason || 'Invalid or missing CSRF token' });
      return;
    }
    const deleted = deleteBackupSnapshot(req.params.filename);
    if (!deleted) {
      res.status(404).json({ error: 'Snapshot not found' });
      return;
    }
    res.json({ ok: true });
  });

  app.post('/api/backup/validate', upload.single('backup'), (req, res) => {
    try {
      if (!req.file || !req.file.buffer || req.file.buffer.length === 0) {
        res.status(400).json({ valid: false, error: 'Backup file is required', errors: ['Backup file is required'] });
        return;
      }
      const preview = validateBackupBuffer(req.file.buffer, decodeUploadedFilename(req.file.originalname));
      res.status(preview.valid ? 200 : 400).json(preview);
    } catch (err: any) {
      const msg = err?.message || 'Backup validation failed';
      res.status(400).json({ valid: false, error: msg, errors: [msg] });
    }
  });

  app.post('/api/backup/restore', upload.single('backup'), (req, res) => {
    const session = getStudioSessionFromRequest(req);
    if (!session) {
      res.status(401).json({ error: 'Valid server-issued studio session required' });
      return;
    }
    const csrf = verifyCsrfForMutation(req, session);
    if (!csrf.ok) {
      res.status(403).json({ error: csrf.reason || 'Invalid or missing CSRF token' });
      return;
    }
    try {
      if (!req.file || !req.file.buffer || req.file.buffer.length === 0) {
        res.status(400).json({ error: 'Backup file is required' });
        return;
      }
      const confirmOverwrite = req.body?.confirmOverwrite === 'true' || req.body?.confirmOverwrite === true;
      const result = restoreValidatedBackupBuffer({
        buffer: req.file.buffer,
        filename: decodeUploadedFilename(req.file.originalname),
        confirmOverwrite,
      });
      res.json(result);
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Backup restore rejected' });
    }
  });

  // --- Mobile Remote Pairing ---
  app.get('/api/remote/info', async (req, res) => {
    const st = getState();
    const lanIp = getLocalLanIp();
    const configuredUrl = process.env.APP_URL && process.env.APP_URL !== 'MY_APP_URL' ? process.env.APP_URL : '';
    const baseUrl = configuredUrl || getSafeRequestBaseUrl(req, `${lanIp}:3000`);
    const localWifiUrl = `http://${lanIp}:3000/remote?code=${st.pairingCode}`;
    const activeRemoteUrl = `${baseUrl.replace(/\/$/, '')}/remote?code=${st.pairingCode}`;
    const qrDataUrl = await QRCode.toDataURL(activeRemoteUrl, {
      margin: 1,
      width: 220,
      color: { dark: '#0B0F17', light: '#F8FAFC' },
    });

    res.json({
      pairingCode: st.pairingCode,
      lanIp,
      localWifiUrl,
      activeRemoteUrl,
      qrDataUrl,
      connectedRemotes: st.connectedRemotes,
      connectedProjectors: st.connectedProjectors,
    });
  });

  app.post('/api/remote/regenerate', (req, res) => {
    const session = getStudioSessionFromRequest(req);
    if (!session) {
      res.status(401).json({ error: 'Valid server-issued studio session required' });
      return;
    }
    const csrf = verifyCsrfForMutation(req, session);
    if (!csrf.ok) {
      res.status(403).json({ error: csrf.reason || 'Invalid or missing CSRF token' });
      return;
    }
    res.json({ pairingCode: regeneratePairingCode() });
  });

  app.post('/api/remote/pair', (req, res) => {
    const code = String(req.body?.code || '').trim();
    if (!verifyPairingCode(code)) {
      res.status(401).json({ error: 'Invalid pairing code' });
      return;
    }
    res.json({ ok: true, state: getState() });
  });

  app.post('/api/remote/command', (req, res) => {
    const code = String(req.headers['x-pairing-code'] || req.body?.code || '').trim();
    if (!verifyPairingCode(code)) {
      res.status(401).json({ error: 'Unauthorized: valid pairing code required' });
      return;
    }
    const { action, payload } = req.body || {};
    if (action === 'next') return res.json(navigateSlide(1));
    if (action === 'prev') return res.json(navigateSlide(-1));
    if (action === 'goto') return res.json(goToSlideIndex(Number(payload?.index || 0)));
    if (action === 'controls') return res.json(updatePresentationControls(payload || {}));
    if (action === 'blank') {
      const current = getState();
      return res.json(
        updatePresentationControls({
          isBlankScreen: typeof payload?.enabled === 'boolean' ? payload.enabled : !current.isBlankScreen,
          isBlackScreen: false,
        })
      );
    }
    if (action === 'black') {
      const current = getState();
      return res.json(
        updatePresentationControls({
          isBlackScreen: typeof payload?.enabled === 'boolean' ? payload.enabled : !current.isBlackScreen,
          isBlankScreen: false,
        })
      );
    }
    if (action === 'start') {
      return res.json(updatePresentationControls({ isPresenting: true, isBlackScreen: false, isBlankScreen: false }));
    }
    if (action === 'stop') {
      return res.json(updatePresentationControls({ isPresenting: false }));
    }
    if (action === 'restore') {
      return res.json(
        updatePresentationControls({
          isPresenting: true,
          isBlackScreen: false,
          isBlankScreen: false,
          isFrozen: false,
        })
      );
    }
    if (action === 'video:control' || action === 'media:control') {
      return res.json(controlLiveVideo(payload || {}));
    }
    if (action === 'preview:go-live') {
      return res.json(sendPreviewLive());
    }
    if (action === 'playlist:activate' && payload?.cueId) {
      try {
        return res.json(activatePlaylistCue(String(payload.cueId), 'live'));
      } catch (err) {
        return res.status(404).json({ error: (err as Error).message });
      }
    }
    if (action === 'present-bible') {
      const verses = getVersesRange(
        payload.translation || 'SVD',
        String(payload.bookCode).toUpperCase(),
        Number(payload.chapter),
        Number(payload.verseStart || 1),
        Number(payload.verseEnd || payload.verseStart || 1)
      );
      if (verses.length === 0) return res.status(404).json({ error: 'Verse not found' });
      return res.json(presentBibleVerses(verses, payload.translation || 'SVD', { sourceTrigger: 'mobile-remote' }));
    }
    if (action === 'present-hymn') {
      const hymn = getHymnById(Number(payload.hymnId));
      if (!hymn) return res.status(404).json({ error: 'Hymn not found' });
      return res.json(presentHymn(hymn, Number(payload.slideIndex || 0), 'mobile-remote'));
    }
    if (action === 'present-media') {
      const media = getMediaById(Number(payload.mediaId));
      if (!media) return res.status(404).json({ error: 'Media item not found' });
      return res.json(presentMediaItem(media, Number(payload.slideIndex || 0), 'mobile-remote'));
    }
    res.status(400).json({ error: 'Unknown remote command' });
  });

  registerStudioRoutes(app);
  registerProductionOsRoutes(app);
  registerRoadmap52Routes(app);
  registerEcosystemRoutes(app, {
    getConnectedClientsSummary: () => getConnectedSocketsSummary(),
    broadcastRoomState: (slug, payload) => {
      broadcastRoomIsolatedEvent(slug, 'room:state', payload);
    },
    onRoomSyncModeChanged: (slug, syncMode, roomState) => {
      updateSocketRoomSyncMode(slug, syncMode, roomState);
    },
    onRoomDeleted: (slug) => {
      evictSocketsByRoomSlug(slug, 'Room deleted');
    },
  });

  ensurePhase2Schema();
  registerPhase2Routes(app, {
    getConnectedClientsSummary: () => getConnectedSocketsSummary(),
  });
  registerPhase3Routes(app);
  checkpointDb();
  const refStatus = getReferenceDbStatus();
  const explicitStrictRef =
    process.env.CHURCHLY_STRICT_REFERENCE_DB === '1' ||
    Boolean(process.env.CHURCHLY_REFERENCE_DB_PATH);
  const refFileExists = fs.existsSync(refStatus.path);
  if (!refStatus.ok) {
    console.error(`[REFERENCE DB] Validation failed at startup: ${refStatus.error}`);
    if (
      process.env.NODE_ENV === 'production' &&
      process.env.CHURCHLY_USE_REFERENCE_DB !== '0' &&
      (explicitStrictRef || refFileExists)
    ) {
      throw new Error(`Refusing to start in production without a valid immutable reference database: ${refStatus.error}`);
    }
    console.warn(
      '[REFERENCE DB] Continuing startup without optional read-only reference DB file; active database fallback is enabled.'
    );
  } else if (refStatus.mode === 'read_only_reference' && !refStatus.audioFiles.ok) {
    console.error(
      `[REFERENCE AUDIO] Packaged hymn audio verification issues: missing=${refStatus.audioFiles.missing.join(',') || 'none'}, mismatched=${refStatus.audioFiles.mismatched.join(',') || 'none'}`
    );
  }

  // Structured JSON error handler for Multer/upload & body-parser errors
  app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (!err) {
      next();
      return;
    }
    const status = err.code === 'LIMIT_FILE_SIZE' ? 413 : Number(err.status || 400);
    logStructuredError({
      level: status >= 500 ? 'error' : 'warn',
      module: 'http',
      code: String(err.code || `HTTP_${status}`),
      message: err.message || 'Request processing error',
      meta: { method: req.method, path: req.path },
    });
    res.status(status >= 400 && status < 600 ? status : 400).json({
      error: err.message || 'Request processing error',
    });
  });

  // Unmatched /api/* routes (including path-normalized traversal probes) must return JSON 404, never SPA HTML
  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found' });
  });

  // --- Strict Offline Model & WASM Vendor Static Serving (never fall through to SPA HTML) ---
  const publicModelsDir = path.resolve(process.cwd(), 'public', 'models');
  const publicVendorDir = path.resolve(process.cwd(), 'public', 'vendor');
  app.use('/models', express.static(publicModelsDir, { fallthrough: true }));
  app.use('/models', (_req, res) => {
    res.status(404).type('text/plain').send('Offline model asset not found');
  });
  app.use('/vendor', express.static(publicVendorDir, { fallthrough: true }));
  app.use('/vendor', (_req, res) => {
    res.status(404).type('text/plain').send('Offline vendor asset not found');
  });

  // --- Vite / Static Frontend ---
  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const PORT =
    process.env.NODE_ENV === 'production'
      ? Number(process.env.PORT) || 3000
      : 3000;
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Churchly running on http://0.0.0.0:${PORT}`);
    if (isCloudSqlActive()) {
      void ensureCloudHydratedWithTheme({ forceRetry: true }).then((hyd) => {
        if (hyd.hydrated && hyd.status === 'ready') {
          console.log(`[CloudSQL] Hydrated ${hyd.tablesHydrated} tables (${hyd.rowsHydrated} rows) from PostgreSQL.`);
        } else {
          console.error(
            `[CloudSQL] Startup hydration failed (${hyd.lastSyncError || 'unknown'}); returning 503 fail-closed until Cloud SQL recovers.`
          );
        }
      });
    }
  });

  const gracefulShutdown = () => {
    try {
      closeReferenceDb();
    } catch {
      // ignore close errors on shutdown
    }
    try {
      closeDb();
    } catch {
      // ignore close errors on shutdown
    }
    void closeCloudSqlPool().catch(() => {
      // ignore close errors on shutdown
    });
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 2000).unref();
  };
  process.once('SIGTERM', gracefulShutdown);
  process.once('SIGINT', gracefulShutdown);
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
