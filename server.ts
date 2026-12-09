import express from 'express';
import http from 'node:http';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { WebSocketServer } from 'ws';
import QRCode from 'qrcode';
import multer from 'multer';
import { createServer as createViteServer } from 'vite';
import 'dotenv/config';

import { getDbPath, reopenDb } from './server/db';
import {
  addVerseToCollection,
  createVerseCollection,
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
  addHymnToCollection,
  createHymn,
  createHymnCollection,
  deleteHymn,
  exportHymns,
  getHymnById,
  getHymnCategories,
  getHymnHistory,
  getImportLogs,
  getRecentlyUsedHymns,
  importHymnsFromContent,
  listHymnCollections,
  listHymns,
  toggleHymnFavorite,
  updateHymn,
  updateHymnSlides,
} from './server/hymnService';
import { importHymnsFromUploadedFile } from './server/verseviewImporter';
import {
  extractHymnFromPageUrl,
  importUniversalResultToLibrary,
  listMissingHymnRequests,
  runUniversalHymnSearch,
  submitMissingHymnRequest,
} from './server/universalHymnFinder';
import {
  attachAudioTrackToHymn,
  deleteAudioTrack,
  ensureSeededHymnAudioIndexed,
  getAudioTrackRecord,
  getAudioTracksByHymn,
  recognizeHymnFromAudio,
} from './server/audioRecognitionService';
import {
  getRecentSearches,
  getSearchSuggestions,
  recordSearchHistory,
} from './server/hymnSearchEngine';
import { analyzeUtterance, transcribeAudioBase64 } from './server/intentService';
import { formatFriendlyGeminiError, GeminiApiError } from './server/geminiClient';
import {
  activatePlaylistCue,
  addPlaylistCue,
  applyVoiceIntentResult,
  broadcastAiStatus,
  broadcastProjectorCommand,
  broadcastSearchProviderStatus,
  clearAllSlideTransitionOverrides,
  clearPreview,
  clearSecondaryOutput,
  clearServicePlaylist,
  confirmSuggestion,
  controlLiveVideo,
  dismissSuggestion,
  editLiveSlideText,
  editPreviewSlideText,
  getAIActionHistory,
  getActiveUniversalResult,
  getAllSettings,
  getLastUniversalSearch,
  getPresentationHistory,
  getRecentTranscripts,
  getSetting,
  getState,
  goToPreviewSlideIndex,
  goToSlideIndex,
  loadPersistedThemeOnBoot,
  movePlaylistCue,
  navigateSlide,
  presentBibleVerses,
  presentCustomSlide,
  presentHymn,
  presentMediaItem,
  presentUniversalResult,
  previewBibleVerses,
  previewCustomSlide,
  previewHymn,
  previewMediaItem,
  queueUniversalSuggestions,
  refreshLiveHymnIfActive,
  regeneratePairingCode,
  registerSocket,
  removePlaylistCue,
  saveActiveUniversalHymnToLibrary,
  sendPreviewLive,
  sendPreviewToSecondary,
  setActiveUniversalResult,
  setLastUniversalSearch,
  setSlideTransitionOverride,
  unregisterSocket,
  updateDisplayConfig,
  updatePresentationControls,
  updateSecondaryControls,
  updateSettings,
  updateVideoTelemetry,
  verifyPairingCode,
} from './server/presentationState';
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
  listHymnLibraryAudioForMediaCenter,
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
} from './server/mediaService';
import { decodeUploadedFilename } from './src/shared/mediaUtils';
import type { AIMode, AudioFeaturePayload, BibleTranslationCode, MediaType, UniversalHymnResult } from './src/shared/types';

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
  loadPersistedThemeOnBoot();
  try {
    ensureMediaDirs();
    ensureSeededHymnAudioIndexed();
  } catch (err) {
    console.warn('Audio/Media initialization warning:', (err as Error).message);
  }

  const app = express();
  app.use(express.json({ limit: '25mb' }));
  app.use(express.urlencoded({ extended: true, limit: '25mb' }));

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws, req) => {
    const url = new URL(req.url || '/ws', 'http://localhost');
    const roleParam = url.searchParams.get('role');
    const role: 'operator' | 'projector' | 'remote' =
      roleParam === 'projector' ? 'projector' : roleParam === 'remote' ? 'remote' : 'operator';

    if (role === 'remote') {
      const code = url.searchParams.get('code') || '';
      if (!verifyPairingCode(code)) {
        ws.send(JSON.stringify({ type: 'error', message: 'Invalid pairing code' }));
        ws.close(4001, 'Invalid pairing code');
        return;
      }
    }

    const deviceName = url.searchParams.get('device') || (role === 'remote' ? 'Mobile Phone' : role);
    const meta = registerSocket(ws, role, deviceName);

    ws.on('message', (rawData) => {
      try {
        const msg = JSON.parse(rawData.toString());
        if (msg.type === 'slide:next') navigateSlide(1);
        else if (msg.type === 'slide:prev') navigateSlide(-1);
        else if (msg.type === 'slide:goto') {
          const targetIdx = typeof msg.index === 'number' ? msg.index : typeof msg.payload === 'number' ? msg.payload : NaN;
          if (!Number.isNaN(targetIdx)) goToSlideIndex(targetIdx);
        } else if (msg.type === 'controls:update') updatePresentationControls(msg.payload || {});
        else if (msg.type === 'video:control') controlLiveVideo(msg.payload || {});
        else if (msg.type === 'video:telemetry') updateVideoTelemetry(msg.payload || {});
        else if (msg.type === 'preview:goto' && typeof msg.payload === 'number') goToPreviewSlideIndex(msg.payload);
        else if (msg.type === 'preview:go_live') sendPreviewLive();
        else if (msg.type === 'preview:clear') clearPreview();
        else if (msg.type === 'projector:command' && msg.payload?.command) {
          broadcastProjectorCommand(msg.payload.command, msg.payload);
        }
      } catch {
        // ignore malformed client messages
      }
    });

    ws.on('close', () => {
      unregisterSocket(meta);
    });
  });

  // --- Health & Stats ---
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, state: getState() });
  });

  app.get('/api/database/stats', (_req, res) => {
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

  app.get('/api/database/backup', (_req, res) => {
    const dbPath = getDbPath();
    if (!fs.existsSync(dbPath)) {
      res.status(404).json({ error: 'Database file not found' });
      return;
    }
    res.download(dbPath, `church_presenter_backup_${new Date().toISOString().slice(0, 10)}.db`);
  });

  app.post('/api/database/restore', upload.single('database'), (req, res) => {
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
      const dbPath = getDbPath();
      const backupBefore = `${dbPath}.pre-restore.bak`;
      if (fs.existsSync(dbPath)) fs.copyFileSync(dbPath, backupBefore);
      fs.writeFileSync(dbPath, req.file.buffer);
      reopenDb();
      res.json({ ok: true, stats: getDatabaseStats() });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.get('/api/database/export-zip', async (_req, res) => {
    try {
      const zipPath = path.resolve(process.cwd(), 'dist-package', 'church-ai-presenter.zip');
      if (!fs.existsSync(zipPath)) {
        await execFileAsync('python3', ['scripts/package_zip.py'], { cwd: process.cwd() });
      }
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
    const { name, description = '' } = req.body || {};
    if (!name) {
      res.status(400).json({ error: 'Collection name is required' });
      return;
    }
    res.json(createHymnCollection(String(name), String(description)));
  });

  app.post('/api/hymns/collections/:id/items', (req, res) => {
    const collectionId = Number(req.params.id);
    const { hymnId } = req.body || {};
    res.json(addHymnToCollection(collectionId, Number(hymnId)));
  });

  app.get('/api/hymns/export', (req, res) => {
    const format = req.query.format === 'csv' ? 'csv' : req.query.format === 'txt' ? 'txt' : 'json';
    const out = exportHymns(format);
    res.setHeader('Content-Type', out.mime);
    res.setHeader('Content-Disposition', `attachment; filename="${out.filename}"`);
    res.send(out.content);
  });

  app.post('/api/hymns/import', (req, res) => {
    try {
      const { format = 'txt', content, language, license, source, author } = req.body || {};
      if (!content || !String(content).trim()) {
        res.status(400).json({ error: 'Import content is required' });
        return;
      }
      const result = importHymnsFromContent(format, String(content), { language, license, source, author });
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/hymns/import-file', upload.single('file'), (req, res) => {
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
      res.json(report);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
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

  app.post('/api/hymns', (req, res) => {
    try {
      const created = createHymn(req.body);
      res.status(201).json(created);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.put('/api/hymns/:id', (req, res) => {
    try {
      const updated = updateHymn(Number(req.params.id), req.body);
      refreshLiveHymnIfActive(updated);
      res.json(updated);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.put('/api/hymns/:id/slides', (req, res) => {
    try {
      const slides = Array.isArray(req.body?.slides) ? req.body.slides : [];
      const updated = updateHymnSlides(Number(req.params.id), slides);
      refreshLiveHymnIfActive(updated);
      res.json(updated);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.delete('/api/hymns/:id', (req, res) => {
    deleteHymn(Number(req.params.id));
    res.json({ ok: true });
  });

  app.post('/api/hymns/:id/favorite', (req, res) => {
    try {
      res.json(toggleHymnFavorite(Number(req.params.id)));
    } catch (err) {
      res.status(404).json({ error: (err as Error).message });
    }
  });

  // --- Local Hymn Audio Tracks & Recognition API ---
  app.get('/api/hymns/:id/audio', (req, res) => {
    try {
      const hymnId = Number(req.params.id);
      res.json(getAudioTracksByHymn(hymnId));
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/hymns/:id/audio', upload.single('audio'), (req, res) => {
    try {
      const hymnId = Number(req.params.id);
      if (!req.file || !req.file.buffer || req.file.buffer.length === 0) {
        res.status(400).json({
          error: 'Audio file is required',
          errorAr: 'يرجى اختيار ملف صوتي للترنيمة.',
          errorEn: 'Audio file is required.',
        });
        return;
      }
      let clientFeatures: AudioFeaturePayload | null = null;
      if (req.body?.features) {
        try {
          clientFeatures = JSON.parse(String(req.body.features)) as AudioFeaturePayload;
        } catch {
          clientFeatures = null;
        }
      }
      const originalAudioName = decodeUploadedFilename(req.file.originalname);
      const result = attachAudioTrackToHymn({
        hymnId,
        buffer: req.file.buffer,
        originalFilename: originalAudioName,
        mimeType: req.file.mimetype,
        trackTitle: req.body?.title ? String(req.body.title) : undefined,
        sourceType: req.body?.sourceType === 'recorded_audio' ? 'recorded_audio' : 'uploaded_audio',
        clientFeatures,
      });
      res.status(201).json(result);
    } catch (err) {
      res.status(400).json({
        error: (err as Error).message,
        errorAr: 'تعذر حفظ أو معالجة الملف الصوتي. تأكد من أن الصيغة مدعومة.',
        errorEn: (err as Error).message,
      });
    }
  });

  app.get('/api/audio/:trackId', (req, res) => {
    try {
      const trackId = Number(req.params.trackId);
      const record = getAudioTrackRecord(trackId);
      if (!record) {
        res.status(404).json({ error: 'Audio track not found' });
        return;
      }
      const stat = fs.statSync(record.absPath);
      const fileSize = stat.size;
      const range = req.headers.range;
      res.setHeader('Content-Type', record.track.mime_type || 'audio/wav');
      res.setHeader('Accept-Ranges', 'bytes');

      if (range) {
        const parts = range.replace(/bytes=/, '').split('-');
        const start = parseInt(parts[0], 10);
        const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
        if (isNaN(start) || isNaN(end) || start >= fileSize || end >= fileSize) {
          res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
          return;
        }
        res.status(206);
        res.setHeader('Content-Range', `bytes ${start}-${end}/${fileSize}`);
        res.setHeader('Content-Length', end - start + 1);
        fs.createReadStream(record.absPath, { start, end }).pipe(res);
      } else {
        res.setHeader('Content-Length', fileSize);
        fs.createReadStream(record.absPath).pipe(res);
      }
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.delete('/api/audio/:trackId', (req, res) => {
    try {
      deleteAudioTrack(Number(req.params.trackId));
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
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

  app.get('/api/media/stats', (_req, res) => {
    try {
      res.json(getMediaStorageStats());
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.get('/api/media/hymn-audio', (_req, res) => {
    try {
      res.json(listHymnLibraryAudioForMediaCenter());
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
        mediaTypeParam === 'audio'
          ? mediaTypeParam
          : 'all';

      res.json(
        listMediaItems({
          q: req.query.q ? String(req.query.q) : undefined,
          mediaType,
          folderId: Number.isNaN(folderId as number) ? 'all' : (folderId as number | 'all' | 'unfiled'),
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

  app.get('/api/media/:id', (req, res) => {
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
    res.setHeader('Content-Type', 'text/vtt; charset=utf-8');
    res.sendFile(paths.absSubtitlePath);
  });

  app.get('/api/media/:id/stream', (req, res) => {
    const paths = getMediaFilePaths(Number(req.params.id));
    if (!paths) {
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
      res.status(404).json({ error: 'Original file not found' });
      return;
    }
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

  app.post('/api/hymns/recognize-audio', upload.single('audio'), (req, res) => {
    try {
      const bodyObj = req.body || {};
      const language =
        bodyObj.language === 'ar' || bodyObj.language === 'en' || bodyObj.language === 'cop'
          ? bodyObj.language
          : 'all';
      const limit = Math.min(10, Math.max(1, Number(bodyObj.limit || 5)));

      let features: AudioFeaturePayload | undefined;
      if (bodyObj.features) {
        features =
          typeof bodyObj.features === 'string'
            ? (JSON.parse(bodyObj.features) as AudioFeaturePayload)
            : (bodyObj.features as AudioFeaturePayload);
      }

      if (!features && (!req.file || !req.file.buffer || req.file.buffer.length === 0)) {
        res.status(400).json({
          error: 'Audio recording or extracted audio features are required',
          errorAr: 'لم يتم إرسال مقطع صوتي أو بيانات لحن للبحث.',
          errorEn: 'Please provide an audio recording or microphone capture.',
        });
        return;
      }

      const result = recognizeHymnFromAudio({
        wavBuffer: !features ? req.file?.buffer : undefined,
        features,
        language,
        limit,
      });

      if (result.matches.length > 0) {
        recordSearchHistory({
          query: `🎵 ${result.matches[0].title}`,
          searchType: 'audio',
          language,
          resultCount: result.matches.length,
          topTitle: result.matches[0].title,
        });
      }

      res.json(result);
    } catch (err) {
      const msg = (err as Error).message;
      const isFormatErr = /wav|format|header|encoding|unsupported/i.test(msg);
      res.status(isFormatErr ? 400 : 500).json({
        error: msg,
        errorAr: isFormatErr
          ? 'صيغة الصوت غير مدعومة أو الملف تالف. استخدم WAV أو MP3 أو OGG أو التسجيل المباشر.'
          : 'حدث خطأ أثناء تحليل الصوت محلياً.',
        errorEn: msg,
      });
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
      setActiveUniversalResult({ ...item, localHymnId: imported.hymn.id });
      res.json(imported);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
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

  // --- Presentation Engine API ---
  app.get('/api/presentation/state', (_req, res) => {
    res.json(getState());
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
      const { mediaId, slideIndex = 0 } = req.body || {};
      const item = getMediaById(Number(mediaId));
      if (!item) {
        res.status(404).json({ error: 'Media item not found' });
        return;
      }
      res.json(previewMediaItem(item, Number(slideIndex) || 0));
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

  app.post('/api/presentation/playlist/add', (req, res) => {
    try {
      const body = req.body || {};
      if (!body.itemType || !body.title) {
        res.status(400).json({ error: 'itemType and title are required' });
        return;
      }
      res.json(
        addPlaylistCue({
          itemType: body.itemType,
          title: String(body.title),
          subtitle: body.subtitle ? String(body.subtitle) : undefined,
          hymnId: body.hymnId ? Number(body.hymnId) : undefined,
          mediaId: body.mediaId ? Number(body.mediaId) : undefined,
          bibleRef: body.bibleRef,
          customSlide: body.customSlide,
        })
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
      filter === 'presentation' || filter === 'image' || filter === 'video' || filter === 'audio'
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
  app.post('/api/ai/transcribe', async (req, res) => {
    try {
      const { audioBase64, mimeType = 'audio/webm', languageHint = 'ar-EG' } = req.body || {};
      if (!audioBase64) {
        res.status(400).json({
          error: 'audioBase64 is required',
          errorAr: 'لم يتم إرسال بيانات الصوت للتحويل.',
          errorEn: 'Audio payload is required for transcription.',
        });
        return;
      }
      const out = await transcribeAudioBase64(audioBase64, mimeType, languageHint, broadcastAiStatus);
      res.json(out);
    } catch (err) {
      const payload =
        err instanceof GeminiApiError
          ? err.toPayload()
          : formatFriendlyGeminiError(err);
      res.status(payload.httpStatus || 502).json({
        error: payload.messageEn,
        errorAr: payload.messageAr,
        errorEn: payload.messageEn,
        ...payload,
      });
    }
  });

  app.post('/api/ai/analyze', async (req, res) => {
    try {
      const {
        transcript,
        translation,
        aiMode,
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
      const activeMode = (aiMode || (getSetting('ai_mode', 'hybrid') as AIMode)) as AIMode;
      const currentState = getState();

      const classification = await analyzeUtterance({
        transcript: transcript.trim(),
        aiMode: activeMode,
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
          allowOnline: true,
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
      const payload =
        err instanceof GeminiApiError
          ? err.toPayload()
          : formatFriendlyGeminiError(err);
      res.status(payload.httpStatus || 502).json({
        error: payload.messageEn,
        errorAr: payload.messageAr,
        errorEn: payload.messageEn,
        ...payload,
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

  app.get('/api/settings', (_req, res) => {
    res.json(getAllSettings());
  });

  app.post('/api/settings', (req, res) => {
    res.json(updateSettings(req.body || {}));
  });

  // --- Mobile Remote Pairing ---
  app.get('/api/remote/info', async (req, res) => {
    const st = getState();
    const lanIp = getLocalLanIp();
    const hostHeader = req.headers.host || `${lanIp}:3000`;
    const protocol = req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http';
    const baseUrl = process.env.APP_URL && process.env.APP_URL !== 'MY_APP_URL'
      ? process.env.APP_URL
      : `${protocol}://${hostHeader}`;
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

  app.post('/api/remote/regenerate', (_req, res) => {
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

  const PORT = 3000;
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Church AI Presenter running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
