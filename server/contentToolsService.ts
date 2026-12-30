// © 2026 Jonathan. All Rights Reserved.
// Group 4 — Advanced Media Editor (#20), Video Trimming (#21), Background Visual Engine (#23),
// Media Conversion Engine (#24), Automatic Subtitle Generator (#25), Content Version History (#27).
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { getDb } from './db';
import {
  executeWithRetryAndFallback,
  FALLBACK_TRANSCRIBE_MODELS,
  getServerGeminiAudioClient,
  PRIMARY_TRANSCRIBE_MODEL,
} from './geminiClient';
import { assertOutboundAllowed, getOfflinePolicySummary } from './localAi/offlinePolicyManager';
import { getMediaById, getMediaFilePaths } from './mediaService';

const execFileAsync = promisify(execFile);
let schemaFor: string | null = null;

export interface MediaEditorAdjustments {
  mediaId: number;
  brightness: number; // 50..150
  contrast: number; // 50..150
  saturation: number; // 0..200
  flipHorizontal: boolean;
  aspectPreset: 'auto' | '16:9' | '4:3' | '1:1';
  playbackRate: number; // 0.5..2
  volumeGain: number; // 0..2
  overlayText: string;
  updatedAt: string;
}

export interface AmbientBackgroundPreset {
  id: string;
  nameAr: string;
  nameEn: string;
  kind: 'static' | 'gradient' | 'drift' | 'shimmer';
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  speedSec: number;
  opacity: number;
}

export const AMBIENT_BACKGROUND_PRESETS: AmbientBackgroundPreset[] = [
  {
    id: 'rose_sanctuary',
    nameAr: 'هالة الورد الكنسي',
    nameEn: 'Sanctuary Rose Halo',
    kind: 'drift',
    primaryColor: '#2A1228',
    secondaryColor: '#561E46',
    accentColor: '#E879A8',
    speedSec: 18,
    opacity: 0.9,
  },
  {
    id: 'midnight_indigo',
    nameAr: 'ليل السماوات الهادئ',
    nameEn: 'Midnight Sanctuary',
    kind: 'gradient',
    primaryColor: '#0F172A',
    secondaryColor: '#1E2A4A',
    accentColor: '#D6B56D',
    speedSec: 22,
    opacity: 0.92,
  },
  {
    id: 'warm_amber_worship',
    nameAr: 'نور التسبيح الدافئ',
    nameEn: 'Warm Worship Glow',
    kind: 'shimmer',
    primaryColor: '#2E1A16',
    secondaryColor: '#5B2E26',
    accentColor: '#F59E0B',
    speedSec: 16,
    opacity: 0.88,
  },
  {
    id: 'still_waters',
    nameAr: 'مياه الراحة الساكنة',
    nameEn: 'Still Waters',
    kind: 'drift',
    primaryColor: '#0D262B',
    secondaryColor: '#134E4A',
    accentColor: '#5EEAD4',
    speedSec: 24,
    opacity: 0.88,
  },
  {
    id: 'classic_velvet',
    nameAr: 'خلفية ثابتة هادئة',
    nameEn: 'Calm Static Velvet',
    kind: 'static',
    primaryColor: '#181022',
    secondaryColor: '#281532',
    accentColor: '#EC4899',
    speedSec: 0,
    opacity: 1,
  },
];

export function ensureContentToolsSchema(): void {
  const db = getDb();
  const key = String((db as unknown as { location?: string }).location || 'default');
  if (schemaFor === key) {
    try {
      db.prepare('SELECT 1 FROM content_versions LIMIT 1').get();
      return;
    } catch {
      // re-ensure
    }
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS media_editor_settings (
      media_id INTEGER PRIMARY KEY,
      brightness REAL NOT NULL DEFAULT 100,
      contrast REAL NOT NULL DEFAULT 100,
      saturation REAL NOT NULL DEFAULT 100,
      flip_horizontal INTEGER NOT NULL DEFAULT 0,
      aspect_preset TEXT NOT NULL DEFAULT 'auto',
      playback_rate REAL NOT NULL DEFAULT 1,
      volume_gain REAL NOT NULL DEFAULT 1,
      overlay_text TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (media_id) REFERENCES media_items(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS content_versions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      entity_type TEXT NOT NULL, -- hymn | announcement | note
      entity_id INTEGER NOT NULL,
      title TEXT NOT NULL,
      snapshot_json TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_content_versions_lookup
      ON content_versions(entity_type, entity_id, id DESC);
  `);

  schemaFor = key;
}

const clamp = (n: number, min: number, max: number, fallback: number) =>
  Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;

export function getMediaEditorAdjustments(mediaId: number): MediaEditorAdjustments {
  ensureContentToolsSchema();
  const row = getDb()
    .prepare('SELECT * FROM media_editor_settings WHERE media_id = ?')
    .get(mediaId) as
    | {
        media_id: number;
        brightness: number;
        contrast: number;
        saturation: number;
        flip_horizontal: number;
        aspect_preset: MediaEditorAdjustments['aspectPreset'];
        playback_rate: number;
        volume_gain: number;
        overlay_text: string;
        updated_at: string;
      }
    | undefined;
  if (!row) {
    return {
      mediaId,
      brightness: 100,
      contrast: 100,
      saturation: 100,
      flipHorizontal: false,
      aspectPreset: 'auto',
      playbackRate: 1,
      volumeGain: 1,
      overlayText: '',
      updatedAt: new Date().toISOString(),
    };
  }
  return {
    mediaId: row.media_id,
    brightness: row.brightness,
    contrast: row.contrast,
    saturation: row.saturation,
    flipHorizontal: Boolean(row.flip_horizontal),
    aspectPreset: row.aspect_preset,
    playbackRate: row.playback_rate,
    volumeGain: row.volume_gain,
    overlayText: row.overlay_text,
    updatedAt: row.updated_at,
  };
}

export function saveMediaEditorAdjustments(
  mediaId: number,
  patch: Partial<Omit<MediaEditorAdjustments, 'mediaId' | 'updatedAt'>>
): MediaEditorAdjustments {
  ensureContentToolsSchema();
  const item = getMediaById(mediaId);
  if (!item) throw new Error('Media item not found');
  const cur = getMediaEditorAdjustments(mediaId);
  const next: MediaEditorAdjustments = {
    mediaId,
    brightness: clamp(Number(patch.brightness ?? cur.brightness), 50, 150, 100),
    contrast: clamp(Number(patch.contrast ?? cur.contrast), 50, 150, 100),
    saturation: clamp(Number(patch.saturation ?? cur.saturation), 0, 200, 100),
    flipHorizontal: patch.flipHorizontal !== undefined ? Boolean(patch.flipHorizontal) : cur.flipHorizontal,
    aspectPreset:
      patch.aspectPreset && ['auto', '16:9', '4:3', '1:1'].includes(patch.aspectPreset)
        ? patch.aspectPreset
        : cur.aspectPreset,
    playbackRate: clamp(Number(patch.playbackRate ?? cur.playbackRate), 0.5, 2, 1),
    volumeGain: clamp(Number(patch.volumeGain ?? cur.volumeGain), 0, 2, 1),
    overlayText: String(patch.overlayText ?? cur.overlayText).slice(0, 180),
    updatedAt: new Date().toISOString(),
  };

  getDb()
    .prepare(
      `INSERT INTO media_editor_settings
       (media_id, brightness, contrast, saturation, flip_horizontal, aspect_preset, playback_rate, volume_gain, overlay_text, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
       ON CONFLICT(media_id) DO UPDATE SET
         brightness = excluded.brightness,
         contrast = excluded.contrast,
         saturation = excluded.saturation,
         flip_horizontal = excluded.flip_horizontal,
         aspect_preset = excluded.aspect_preset,
         playback_rate = excluded.playback_rate,
         volume_gain = excluded.volume_gain,
         overlay_text = excluded.overlay_text,
         updated_at = datetime('now')`
    )
    .run(
      next.mediaId,
      next.brightness,
      next.contrast,
      next.saturation,
      next.flipHorizontal ? 1 : 0,
      next.aspectPreset,
      next.playbackRate,
      next.volumeGain,
      next.overlayText
    );
  return getMediaEditorAdjustments(mediaId);
}

// --- #21 Real FFmpeg Video Trimming (zero shell injection) ---
export async function trimMediaVideo(params: {
  mediaId: number;
  startSec: number;
  endSec: number;
  title?: string;
}): Promise<{ newMediaId: number; title: string; outputPath: string; durationMs: number }> {
  const resolved = getMediaFilePaths(params.mediaId);
  if (!resolved) throw new Error('Media item not found');
  const item = resolved.item;
  if (item.media_type !== 'video' && item.media_type !== 'audio') {
    throw new Error('Only video or audio items can be trimmed');
  }
  const srcPath = fs.existsSync(resolved.absPlayablePath) ? resolved.absPlayablePath : resolved.absOriginalPath;
  if (!srcPath || !fs.existsSync(srcPath)) {
    throw new Error('Source media file not found on disk');
  }
  const start = clamp(Number(params.startSec), 0, 86400, 0);
  const end = clamp(Number(params.endSec), start + 0.5, 86400, start + 10);
  if (end <= start) throw new Error('End time must be greater than start time');

  const outDir = path.resolve(process.cwd(), 'data', 'media', 'files');
  fs.mkdirSync(outDir, { recursive: true });
  const ext = item.media_type === 'audio' ? '.mp3' : '.mp4';
  const outName = `${Date.now()}_trim_${item.id}${ext}`;
  const outAbs = path.join(outDir, outName);

  const args = [
    '-y',
    '-ss',
    start.toFixed(2),
    '-to',
    end.toFixed(2),
    '-i',
    srcPath,
    ...(item.media_type === 'audio'
      ? ['-vn', '-c:a', 'libmp3lame', '-b:a', '192k']
      : ['-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', '-movflags', '+faststart']),
    outAbs,
  ];
  await execFileAsync('ffmpeg', args, { timeout: 120000 });

  const stat = fs.statSync(outAbs);
  const durationMs = Math.round((end - start) * 1000);
  const newTitle = String(params.title || `${item.title} (Trim ${start.toFixed(0)}s-${end.toFixed(0)}s)`).slice(0, 140);
  const relPath = path.relative(process.cwd(), outAbs);
  const res = getDb()
    .prepare(
      `INSERT INTO media_items
       (title, original_filename, media_type, mime_type, file_ext, file_size, file_path, playable_path, folder_id, category, tags_json, description, duration_ms)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      newTitle,
      outName,
      item.media_type,
      item.media_type === 'audio' ? 'audio/mpeg' : 'video/mp4',
      ext,
      stat.size,
      relPath,
      relPath,
      item.folder_id,
      item.category,
      JSON.stringify(item.tags || []),
      `Trimmed from "${item.title}" (${start.toFixed(2)}s - ${end.toFixed(2)}s)`,
      durationMs
    );
  return { newMediaId: Number(res.lastInsertRowid), title: newTitle, outputPath: relPath, durationMs };
}

// --- #24 Real FFmpeg Media Conversion Engine ---
export async function convertMediaFormat(params: {
  mediaId: number;
  targetFormat: 'mp4' | 'webm' | 'mp3' | 'wav';
  title?: string;
}): Promise<{ newMediaId: number; title: string; outputPath: string; format: string }> {
  const fmt = params.targetFormat;
  if (!['mp4', 'webm', 'mp3', 'wav'].includes(fmt)) {
    throw new Error('Unsupported target format');
  }
  const resolved = getMediaFilePaths(params.mediaId);
  if (!resolved) throw new Error('Media item not found');
  const item = resolved.item;
  const srcPath = fs.existsSync(resolved.absPlayablePath) ? resolved.absPlayablePath : resolved.absOriginalPath;
  if (!srcPath || !fs.existsSync(srcPath)) {
    throw new Error('Source media file not found on disk');
  }

  const outDir = path.resolve(process.cwd(), 'data', 'media', 'transcoded');
  fs.mkdirSync(outDir, { recursive: true });
  const outName = `${Date.now()}_conv_${item.id}.${fmt}`;
  const outAbs = path.join(outDir, outName);

  const codecArgs: Record<typeof fmt, string[]> = {
    mp4: ['-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', '-movflags', '+faststart'],
    webm: ['-c:v', 'libvpx', '-b:v', '1M', '-c:a', 'libvorbis'],
    mp3: ['-vn', '-c:a', 'libmp3lame', '-b:a', '192k'],
    wav: ['-vn', '-c:a', 'pcm_s16le', '-ar', '44100'],
  };
  await execFileAsync('ffmpeg', ['-y', '-i', srcPath, ...codecArgs[fmt], outAbs], { timeout: 180000 });

  const stat = fs.statSync(outAbs);
  const mediaType = fmt === 'mp3' || fmt === 'wav' ? 'audio' : 'video';
  const mimeMap = {
    mp4: 'video/mp4',
    webm: 'video/webm',
    mp3: 'audio/mpeg',
    wav: 'audio/wav',
  };
  const relPath = path.relative(process.cwd(), outAbs);
  const newTitle = String(params.title || `${item.title} (${fmt.toUpperCase()})`).slice(0, 140);
  const res = getDb()
    .prepare(
      `INSERT INTO media_items
       (title, original_filename, media_type, mime_type, file_ext, file_size, file_path, playable_path, folder_id, category, tags_json, description, duration_ms)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      newTitle,
      outName,
      mediaType,
      mimeMap[fmt],
      `.${fmt}`,
      stat.size,
      relPath,
      relPath,
      item.folder_id,
      item.category,
      JSON.stringify(item.tags || []),
      `Converted from "${item.title}" to ${fmt.toUpperCase()}`,
      item.duration_ms || 0
    );
  return { newMediaId: Number(res.lastInsertRowid), title: newTitle, outputPath: relPath, format: fmt };
}

// --- #25 Automatic Subtitle (WebVTT) Generator + Real FFmpeg Audio Inspection + Cue Editor ---
export interface SubtitleCue {
  id: number;
  startSec: number;
  endSec: number;
  text: string;
}

export interface SubtitleAsrCapabilities {
  strictOfflineActive: boolean;
  localWhisperAvailable: boolean;
  cloudGeminiAsrAvailable: boolean;
  audioActivityAlignmentAvailable: boolean;
  activeAsrEngine: 'local_whisper' | 'gemini_3_5_transcribe' | 'none';
  limitationNote: string;
  limitationNoteAr: string;
}

function findLocalWhisperResources(): { binaryPath: string | null; modelPath: string | null } {
  const modelDir = path.resolve(process.cwd(), 'data', 'models');
  let modelPath: string | null = null;
  if (fs.existsSync(modelDir)) {
    try {
      const files = fs.readdirSync(modelDir);
      const hit = files.find((f) => /whisper/i.test(f) && /\.(bin|gguf|onnx)$/i.test(f));
      if (hit) modelPath = path.join(modelDir, hit);
    } catch {
      modelPath = null;
    }
  }
  if (!modelPath) return { binaryPath: null, modelPath: null };

  const candidates = ['whisper-cli', 'whisper', 'faster-whisper'];
  for (const bin of candidates) {
    const pathEntries = String(process.env.PATH || '').split(path.delimiter).filter(Boolean);
    for (const dir of pathEntries) {
      const full = path.join(dir, bin);
      if (fs.existsSync(full)) {
        return { binaryPath: full, modelPath };
      }
    }
  }
  return { binaryPath: null, modelPath };
}

export function detectSubtitleAsrCapabilities(): SubtitleAsrCapabilities {
  let strictOfflineActive = true;
  try {
    strictOfflineActive = getOfflinePolicySummary().strictOfflineActive;
  } catch {
    strictOfflineActive = true;
  }
  const whisperRes = findLocalWhisperResources();
  const localWhisperAvailable = Boolean(whisperRes.binaryPath && whisperRes.modelPath);
  const cloudGeminiAsrAvailable = !strictOfflineActive && Boolean(getServerGeminiAudioClient());
  const activeAsrEngine: SubtitleAsrCapabilities['activeAsrEngine'] = localWhisperAvailable
    ? 'local_whisper'
    : cloudGeminiAsrAvailable
    ? 'gemini_3_5_transcribe'
    : 'none';

  const limitationNote =
    activeAsrEngine === 'local_whisper'
      ? 'Local offline Whisper speech-to-text is active (100% offline).'
      : activeAsrEngine === 'gemini_3_5_transcribe'
      ? 'Gemini 3.5 Transcribe speech-to-text is active (Online AI mode).'
      : strictOfflineActive
      ? 'Strict Offline Mode is active and no local Whisper model/binary is installed in data/models. Switch AI Engine to Google Gemini in Settings for automatic Arabic/English transcription, or paste lyrics/transcript lines for offline FFmpeg audio-activity alignment.'
      : 'Speech-to-text requires either a local Whisper binary+model in data/models or GEMINI_API_KEY configured on the server.';

  const limitationNoteAr =
    activeAsrEngine === 'local_whisper'
      ? 'التعرف التلقائي المحلي على الكلام (Whisper) جاهز ويعمل 100% بدون إنترنت.'
      : activeAsrEngine === 'gemini_3_5_transcribe'
      ? 'التفريغ التلقائي للكلام إلى نص عبر Gemini 3.5 Transcribe جاهز ومفعّل (الوضع المتصل).'
      : strictOfflineActive
      ? 'وضع الأوفلاين الصارم نشط ولا يوجد نموذج/محرك Whisper محلي مثبت في data/models. يمكنك التحويل إلى Google Gemini من الإعدادات للتفريغ الصوتي التلقائي (عربي/إنجليزي) أو لصق النص للمحاذاة المحلية مع الصوت عبر FFmpeg.'
      : 'يتطلب التفريغ التلقائي توفر نموذج Whisper محلي أو مفتاح GEMINI_API_KEY على الخادم.';

  return {
    strictOfflineActive,
    localWhisperAvailable,
    cloudGeminiAsrAvailable,
    audioActivityAlignmentAvailable: true,
    activeAsrEngine,
    limitationNote,
    limitationNoteAr,
  };
}

function formatVttTimestamp(sec: number): string {
  const safeSec = Math.max(0, Number.isFinite(sec) ? sec : 0);
  const totalMs = Math.round(safeSec * 1000);
  const hrs = Math.floor(totalMs / 3_600_000);
  const mins = Math.floor((totalMs % 3_600_000) / 60_000);
  const secs = Math.floor((totalMs % 60_000) / 1000);
  const ms = totalMs % 1000;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
}

function parseVttTimestamp(raw: string): number {
  const parts = String(raw || '').trim().replace(',', '.').split(':');
  if (parts.length === 3) {
    const h = Number(parts[0]) || 0;
    const m = Number(parts[1]) || 0;
    const s = Number(parts[2]) || 0;
    return h * 3600 + m * 60 + s;
  }
  if (parts.length === 2) {
    const m = Number(parts[0]) || 0;
    const s = Number(parts[1]) || 0;
    return m * 60 + s;
  }
  return 0;
}

export function parseWebVttCues(vttText: string): SubtitleCue[] {
  const normalized = String(vttText || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const blocks = normalized.split(/\n{2,}/);
  const cues: SubtitleCue[] = [];
  for (const block of blocks) {
    const lines = block
      .split('\n')
      .map((l) => l.trimEnd())
      .filter((l) => l.length > 0);
    if (lines.length === 0 || lines[0].startsWith('WEBVTT') || lines[0].startsWith('NOTE')) continue;
    const tsIdx = lines.findIndex((l) => l.includes('-->'));
    if (tsIdx === -1) continue;
    const [rawStart, rawEnd] = lines[tsIdx].split('-->').map((p) => p.trim().split(/\s+/)[0]);
    const startSec = Number(parseVttTimestamp(rawStart).toFixed(3));
    const endSec = Number(parseVttTimestamp(rawEnd).toFixed(3));
    const text = lines.slice(tsIdx + 1).join('\n').trim();
    if (!text || endSec <= startSec) continue;
    cues.push({ id: cues.length + 1, startSec, endSec, text });
  }
  return cues;
}

export function serializeWebVttCues(cues: Array<{ startSec: number; endSec: number; text: string }>): string {
  const valid = cues
    .map((c, idx) => {
      const start = Math.max(0, Number(c.startSec));
      const end = Math.max(start + 0.1, Number(c.endSec));
      const text = String(c.text || '').trim();
      return { idx: idx + 1, start, end, text };
    })
    .filter((c) => c.text.length > 0);
  if (valid.length === 0) {
    throw new Error('At least one valid subtitle cue with non-empty text is required');
  }
  const lines: string[] = ['WEBVTT', ''];
  valid.forEach((c, idx) => {
    lines.push(`${idx + 1}`);
    lines.push(`${formatVttTimestamp(c.start)} --> ${formatVttTimestamp(c.end)}`);
    lines.push(c.text);
    lines.push('');
  });
  return lines.join('\n');
}

export async function inspectMediaAudioActivity(mediaId: number): Promise<{
  durationSec: number;
  hasAudioStream: boolean;
  segments: Array<{ startSec: number; endSec: number }>;
}> {
  const resolved = getMediaFilePaths(mediaId);
  if (!resolved) throw new Error('Media item not found');
  const item = resolved.item;
  if (item.media_type !== 'video' && item.media_type !== 'audio') {
    throw new Error('Subtitles are only supported on audio or video media items');
  }
  const srcPath =
    resolved.absPlayablePath && fs.existsSync(resolved.absPlayablePath)
      ? resolved.absPlayablePath
      : resolved.absOriginalPath;
  if (!srcPath || !fs.existsSync(srcPath)) {
    throw new Error('Source media file not found on disk');
  }

  let probeJson: { format?: { duration?: string }; streams?: Array<{ codec_type?: string }> };
  try {
    const { stdout } = await execFileAsync(
      'ffprobe',
      ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type,codec_name', '-of', 'json', srcPath],
      { timeout: 15000 }
    );
    probeJson = JSON.parse(stdout);
  } catch {
    throw new Error('Corrupted or unsupported media file — ffprobe could not read streams');
  }

  const hasAudioStream = Boolean(probeJson.streams?.some((s) => s.codec_type === 'audio'));
  if (!hasAudioStream) {
    throw new Error('Selected media has no audio stream for subtitle timing');
  }
  const durationSec = Number(probeJson.format?.duration || 0);
  if (!Number.isFinite(durationSec) || durationSec <= 0.1) {
    throw new Error('Selected media has zero or unreadable audio duration');
  }

  // Real FFmpeg silencedetect to find actual speech/audio activity segments
  let stderr = '';
  try {
    const res = await execFileAsync(
      'ffmpeg',
      ['-hide_banner', '-i', srcPath, '-vn', '-af', 'silencedetect=n=-42dB:d=0.3', '-f', 'null', '-'],
      { timeout: 30000 }
    );
    stderr = res.stderr || '';
  } catch (err: any) {
    stderr = String(err?.stderr || '');
    if (!stderr.includes('Duration:') && !stderr.includes('size=')) {
      throw new Error('FFmpeg audio analysis failed on corrupted audio stream');
    }
  }

  const silentIntervals: Array<{ start: number; end: number }> = [];
  let curSilenceStart: number | null = null;
  for (const line of stderr.split('\n')) {
    const mStart = line.match(/silence_start:\s*([0-9.]+)/);
    if (mStart) {
      curSilenceStart = Number(mStart[1]);
      continue;
    }
    const mEnd = line.match(/silence_end:\s*([0-9.]+)/);
    if (mEnd) {
      const end = Number(mEnd[1]);
      const start = curSilenceStart !== null ? curSilenceStart : 0;
      if (end > start) {
        silentIntervals.push({ start, end });
      }
      curSilenceStart = null;
    }
  }
  if (curSilenceStart !== null && durationSec > curSilenceStart) {
    silentIntervals.push({ start: curSilenceStart, end: durationSec });
  }

  const segments: Array<{ startSec: number; endSec: number }> = [];
  let cursor = 0;
  for (const s of silentIntervals) {
    if (s.start - cursor >= 0.2) {
      segments.push({ startSec: Number(cursor.toFixed(3)), endSec: Number(s.start.toFixed(3)) });
    }
    cursor = Math.max(cursor, s.end);
  }
  if (durationSec - cursor >= 0.2) {
    segments.push({ startSec: Number(cursor.toFixed(3)), endSec: Number(durationSec.toFixed(3)) });
  }

  const totalNonSilent = segments.reduce((acc, seg) => acc + (seg.endSec - seg.startSec), 0);
  if (totalNonSilent < 0.2) {
    throw new Error('Audio track is completely silent — no speech or music activity detected');
  }

  return { durationSec, hasAudioStream, segments };
}

export function generateTimedVttFromText(
  text: string,
  totalDurationSec: number,
  segments?: Array<{ startSec: number; endSec: number }>
): { vtt: string; cueCount: number; cues: SubtitleCue[] } {
  const blocks = String(text || '')
    .split(/\n{2,}|\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 200);
  if (blocks.length === 0) {
    throw new Error('Provide lyrics or transcript lines to align subtitles');
  }

  const activeSegments =
    segments && segments.length > 0
      ? segments
      : [{ startSec: 0, endSec: clamp(Number(totalDurationSec), blocks.length * 1.2, 14400, blocks.length * 4) }];

  const totalActiveSec = activeSegments.reduce((acc, s) => acc + Math.max(0.2, s.endSec - s.startSec), 0);
  const perCueSec = totalActiveSec / blocks.length;

  // Map each block onto continuous active-audio timeline so trailing/leading silence is skipped
  let segIdx = 0;
  let segOffset = activeSegments[0].startSec;
  const advanceActiveClock = (deltaSec: number): number => {
    let rem = deltaSec;
    while (rem > 0 && segIdx < activeSegments.length) {
      const avail = activeSegments[segIdx].endSec - segOffset;
      if (avail > rem + 0.0001) {
        segOffset += rem;
        rem = 0;
      } else {
        rem -= avail;
        segIdx += 1;
        if (segIdx < activeSegments.length) {
          segOffset = activeSegments[segIdx].startSec;
        }
      }
    }
    if (segIdx >= activeSegments.length) {
      return activeSegments[activeSegments.length - 1].endSec;
    }
    return segOffset;
  };

  const cues: SubtitleCue[] = [];
  blocks.forEach((line, idx) => {
    const startSec = Number((segIdx < activeSegments.length ? segOffset : activeSegments[activeSegments.length - 1].endSec).toFixed(3));
    let endSec = Number(advanceActiveClock(perCueSec).toFixed(3));
    if (endSec <= startSec) {
      endSec = Number((startSec + 0.5).toFixed(3));
    }
    cues.push({ id: idx + 1, startSec, endSec, text: line });
  });

  return { vtt: serializeWebVttCues(cues), cueCount: cues.length, cues };
}

function parseStructuredTranscriptCues(
  rawText: string,
  chunkDurationSec: number,
  chunkOffsetSec: number,
  totalMediaDurationSec: number
): SubtitleCue[] {
  const cleaned = String(rawText || '').trim();
  if (!cleaned) return [];

  // 1. Try JSON array extraction (preferred structured response)
  const jsonMatch = cleaned.match(/\[[\s\S]*\]/);
  if (jsonMatch) {
    try {
      const arr = JSON.parse(jsonMatch[0]) as Array<{ startSec?: unknown; endSec?: unknown; text?: unknown }>;
      if (Array.isArray(arr)) {
        const parsed: SubtitleCue[] = [];
        for (const item of arr) {
          const text = String(item?.text || '').trim();
          if (!text) continue;
          const rawStart = Number(item?.startSec ?? 0);
          const rawEnd = Number(item?.endSec ?? rawStart + 2);
          if (!Number.isFinite(rawStart) || !Number.isFinite(rawEnd)) continue;
          const startSec = Number(
            Math.max(0, Math.min(totalMediaDurationSec - 0.1, chunkOffsetSec + Math.max(0, Math.min(chunkDurationSec, rawStart)))).toFixed(3)
          );
          const endSec = Number(
            Math.max(startSec + 0.2, Math.min(totalMediaDurationSec, chunkOffsetSec + Math.max(rawStart + 0.2, Math.min(chunkDurationSec, rawEnd)))).toFixed(3)
          );
          parsed.push({ id: parsed.length + 1, startSec, endSec, text });
        }
        if (parsed.length > 0) return parsed;
      }
    } catch {
      // fall through to VTT/line parser
    }
  }

  // 2. If model returned WebVTT directly
  if (cleaned.includes('-->')) {
    const vttCues = parseWebVttCues(cleaned).map((c, idx) => ({
      id: idx + 1,
      startSec: Number(Math.max(0, Math.min(totalMediaDurationSec - 0.1, chunkOffsetSec + c.startSec)).toFixed(3)),
      endSec: Number(Math.max(0.2, Math.min(totalMediaDurationSec, chunkOffsetSec + c.endSec)).toFixed(3)),
      text: c.text,
    }));
    if (vttCues.length > 0) return vttCues;
  }

  // 3. Fallback: plain transcribed text (reject explicit empty/no-speech markers)
  if (/^(?:\[\s*(?:no speech|silence|none|empty)\s*\]|\{\s*\})$/i.test(cleaned)) {
    return [];
  }
  const lines = cleaned
    .replace(/^```(?:json|vtt)?/i, '')
    .replace(/```$/i, '')
    .split(/\r?\n|(?<=[.!?؟])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && !/^(?:\[?silence\]?|no speech)$/i.test(s));
  if (lines.length === 0) return [];
  const aligned = generateTimedVttFromText(lines.join('\n'), chunkDurationSec, [
    { startSec: chunkOffsetSec, endSec: Math.min(totalMediaDurationSec, chunkOffsetSec + chunkDurationSec) },
  ]);
  return aligned.cues;
}

async function extractMonoMp3ChunksForAsr(
  srcPath: string,
  durationSec: number,
  chunkDurationSec = 240
): Promise<{ tmpDir: string; chunks: Array<{ filePath: string; offsetSec: number; durationSec: number }> }> {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'churchly-asr-'));
  const chunks: Array<{ filePath: string; offsetSec: number; durationSec: number }> = [];
  const safeTotal = Math.max(0.5, durationSec);
  const step = Math.max(30, chunkDurationSec);

  for (let offset = 0; offset < safeTotal; offset += step) {
    const segDur = Math.min(step, safeTotal - offset);
    if (segDur < 0.15) break;
    const outPath = path.join(tmpDir, `chunk_${chunks.length}.mp3`);
    await execFileAsync(
      'ffmpeg',
      [
        '-y',
        '-hide_banner',
        '-ss',
        offset.toFixed(2),
        '-t',
        segDur.toFixed(2),
        '-i',
        srcPath,
        '-vn',
        '-ac',
        '1',
        '-ar',
        '16000',
        '-b:a',
        '48k',
        outPath,
      ],
      { timeout: 60000 }
    );
    if (fs.existsSync(outPath) && fs.statSync(outPath).size > 256) {
      chunks.push({ filePath: outPath, offsetSec: offset, durationSec: segDur });
    }
  }
  return { tmpDir, chunks };
}

async function transcribeAudioWithLocalWhisper(params: {
  srcPath: string;
  durationSec: number;
  languageHint: 'auto' | 'ar' | 'en';
  whisperBinaryPath: string;
  whisperModelPath: string;
}): Promise<{ cues: SubtitleCue[]; modelUsed: string }> {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'churchly-whisper-'));
  try {
    const wavPath = path.join(tmpDir, 'audio_16k.wav');
    await execFileAsync(
      'ffmpeg',
      ['-y', '-hide_banner', '-i', params.srcPath, '-vn', '-ac', '1', '-ar', '16000', '-f', 'wav', wavPath],
      { timeout: 60000 }
    );
    const outPrefix = path.join(tmpDir, 'transcript');
    const args = ['-m', params.whisperModelPath, '-f', wavPath, '-ovtt', '-of', outPrefix];
    if (params.languageHint === 'ar' || params.languageHint === 'en') {
      args.push('-l', params.languageHint);
    }
    await execFileAsync(params.whisperBinaryPath, args, { timeout: 120000 });
    const vttFile = `${outPrefix}.vtt`;
    if (!fs.existsSync(vttFile)) {
      throw new Error('Local Whisper binary did not produce a WebVTT transcript');
    }
    const rawVtt = fs.readFileSync(vttFile, 'utf8');
    const cues = parseWebVttCues(rawVtt);
    if (cues.length === 0) {
      throw new Error('No intelligible speech detected in audio');
    }
    return { cues, modelUsed: path.basename(params.whisperModelPath) };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

async function transcribeAudioWithGemini35(params: {
  srcPath: string;
  durationSec: number;
  languageHint: 'auto' | 'ar' | 'en';
}): Promise<{ cues: SubtitleCue[]; modelUsed: string; attempts: number }> {
  assertOutboundAllowed({
    url: 'https://generativelanguage.googleapis.com/v1beta/interactions',
    category: 'cloud_stt',
    source: 'subtitles.autoGenerate',
  });

  const audioAi = getServerGeminiAudioClient();
  if (!audioAi) {
    throw new Error('GEMINI_API_KEY is not configured on the server for online subtitle transcription.');
  }

  const { tmpDir, chunks } = await extractMonoMp3ChunksForAsr(params.srcPath, params.durationSec);
  if (chunks.length === 0) {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    throw new Error('Could not extract playable audio chunk for transcription');
  }

  const langDirective =
    params.languageHint === 'ar'
      ? 'Primary language is Arabic (preserve exact Arabic script; preserve any English words verbatim).'
      : params.languageHint === 'en'
      ? 'Primary language is English (preserve English text verbatim; preserve any Arabic words in Arabic script).'
      : 'Detect Arabic and/or English automatically and preserve exact Arabic script and/or English words without translating.';

  try {
    const allCues: SubtitleCue[] = [];
    let modelUsed = PRIMARY_TRANSCRIBE_MODEL;
    let totalAttempts = 0;

    for (const chunk of chunks) {
      const b64 = fs.readFileSync(chunk.filePath).toString('base64');
      const prompt = [
        `Transcribe the spoken or sung audio clip (${chunk.durationSec.toFixed(1)}s) accurately for live church subtitles.`,
        langDirective,
        `Return ONLY a valid JSON array of objects with exact timestamps in seconds relative to this clip (0 to ${chunk.durationSec.toFixed(1)}):`,
        `[{"startSec": 0.0, "endSec": 2.4, "text": "transcribed phrase"}]`,
        'If there is no intelligible human speech or singing (only noise, silence, or music without words), return [].',
      ].join('\n');

      const execRes = await executeWithRetryAndFallback({
        operation: 'transcribe',
        primaryModel: PRIMARY_TRANSCRIBE_MODEL,
        fallbackModels: FALLBACK_TRANSCRIBE_MODELS,
        executeForModel: async (model) => {
          const interaction = await audioAi.interactions.create({
            model,
            input: [
              {
                type: 'audio',
                data: b64,
                mime_type: 'audio/mp3',
              },
              {
                type: 'text',
                text: prompt,
              },
            ],
            store: false,
          });
          const outputText = String(interaction?.output_text || '').trim();
          return outputText;
        },
      });

      modelUsed = execRes.modelUsed;
      totalAttempts += execRes.attempts;
      const chunkCues = parseStructuredTranscriptCues(
        execRes.result,
        chunk.durationSec,
        chunk.offsetSec,
        params.durationSec
      );
      for (const cue of chunkCues) {
        allCues.push({
          id: allCues.length + 1,
          startSec: cue.startSec,
          endSec: cue.endSec,
          text: cue.text,
        });
      }
    }

    if (allCues.length === 0) {
      throw new Error('No intelligible speech or lyrics could be transcribed from this audio track.');
    }

    return { cues: allCues, modelUsed, attempts: totalAttempts };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

export async function attachAutoSubtitlesToMedia(params: {
  mediaId: number;
  text?: string;
  languageHint?: 'auto' | 'ar' | 'en';
  totalDurationSec?: number;
}): Promise<{
  subtitlePath: string;
  subtitleUrl: string;
  cueCount: number;
  vtt: string;
  cues: SubtitleCue[];
  mode: 'audio_activity_alignment' | 'gemini_transcribe_asr' | 'local_whisper_asr';
  modelUsed?: string;
  nonSilentSegmentsCount: number;
  durationSec: number;
  capabilities: SubtitleAsrCapabilities;
}> {
  const capabilities = detectSubtitleAsrCapabilities();
  const resolved = getMediaFilePaths(params.mediaId);
  if (!resolved) throw new Error('Media item not found');
  const analysis = await inspectMediaAudioActivity(params.mediaId);
  const srcPath =
    resolved.absPlayablePath && fs.existsSync(resolved.absPlayablePath)
      ? resolved.absPlayablePath
      : resolved.absOriginalPath;
  const text = String(params.text || '').trim();
  const languageHint: 'auto' | 'ar' | 'en' =
    params.languageHint === 'ar' || params.languageHint === 'en' ? params.languageHint : 'auto';

  let vtt = '';
  let cues: SubtitleCue[] = [];
  let mode: 'audio_activity_alignment' | 'gemini_transcribe_asr' | 'local_whisper_asr' = 'audio_activity_alignment';
  let modelUsed: string | undefined;

  if (text) {
    const durationSec =
      params.totalDurationSec && params.totalDurationSec > 0 ? params.totalDurationSec : analysis.durationSec;
    const generated = generateTimedVttFromText(text, durationSec, analysis.segments);
    vtt = generated.vtt;
    cues = generated.cues;
    mode = 'audio_activity_alignment';
  } else {
    const whisperRes = findLocalWhisperResources();
    if (whisperRes.binaryPath && whisperRes.modelPath) {
      const localRes = await transcribeAudioWithLocalWhisper({
        srcPath,
        durationSec: analysis.durationSec,
        languageHint,
        whisperBinaryPath: whisperRes.binaryPath,
        whisperModelPath: whisperRes.modelPath,
      });
      cues = localRes.cues;
      vtt = serializeWebVttCues(cues);
      mode = 'local_whisper_asr';
      modelUsed = localRes.modelUsed;
    } else {
      // Strictly enforces offlinePolicyManager — throws OfflinePolicyViolationError if ai_mode === 'offline'
      const cloudRes = await transcribeAudioWithGemini35({
        srcPath,
        durationSec: analysis.durationSec,
        languageHint,
      });
      cues = cloudRes.cues;
      vtt = serializeWebVttCues(cues);
      mode = 'gemini_transcribe_asr';
      modelUsed = cloudRes.modelUsed;
    }
  }

  const subDir = path.resolve(process.cwd(), 'data', 'media', 'subtitles');
  fs.mkdirSync(subDir, { recursive: true });
  const filename = `auto_${params.mediaId}_${Date.now()}_${crypto.randomBytes(2).toString('hex')}.vtt`;
  const absSub = path.join(subDir, filename);
  fs.writeFileSync(absSub, vtt, 'utf8');
  const relPath = path.relative(process.cwd(), absSub);
  getDb()
    .prepare("UPDATE media_items SET subtitle_path = ?, updated_at = datetime('now') WHERE id = ?")
    .run(relPath, params.mediaId);

  return {
    subtitlePath: relPath,
    subtitleUrl: `/api/media/${params.mediaId}/subtitle`,
    cueCount: cues.length,
    vtt,
    cues,
    mode,
    modelUsed,
    nonSilentSegmentsCount: analysis.segments.length,
    durationSec: analysis.durationSec,
    capabilities: detectSubtitleAsrCapabilities(),
  };
}

export function getMediaSubtitles(mediaId: number): {
  mediaId: number;
  subtitlePath: string | null;
  subtitleUrl: string | null;
  vtt: string;
  cues: SubtitleCue[];
  capabilities: SubtitleAsrCapabilities;
} {
  const paths = getMediaFilePaths(mediaId);
  if (!paths) throw new Error('Media item not found');
  const capabilities = detectSubtitleAsrCapabilities();
  if (!paths.absSubtitlePath || !fs.existsSync(paths.absSubtitlePath)) {
    return {
      mediaId,
      subtitlePath: null,
      subtitleUrl: null,
      vtt: '',
      cues: [],
      capabilities,
    };
  }
  const vtt = fs.readFileSync(paths.absSubtitlePath, 'utf8');
  return {
    mediaId,
    subtitlePath: path.relative(process.cwd(), paths.absSubtitlePath),
    subtitleUrl: paths.item.subtitle_url || `/api/media/${mediaId}/subtitle`,
    vtt,
    cues: parseWebVttCues(vtt),
    capabilities,
  };
}

export function saveMediaSubtitles(
  mediaId: number,
  cues: Array<{ startSec: number; endSec: number; text: string }>
): {
  mediaId: number;
  subtitlePath: string;
  subtitleUrl: string;
  cueCount: number;
  vtt: string;
  cues: SubtitleCue[];
} {
  const item = getMediaById(mediaId);
  if (!item) throw new Error('Media item not found');
  const vtt = serializeWebVttCues(cues);
  const parsed = parseWebVttCues(vtt);
  const subDir = path.resolve(process.cwd(), 'data', 'media', 'subtitles');
  fs.mkdirSync(subDir, { recursive: true });
  const filename = `edited_${mediaId}_${Date.now()}.vtt`;
  const absSub = path.join(subDir, filename);
  fs.writeFileSync(absSub, vtt, 'utf8');
  const relPath = path.relative(process.cwd(), absSub);
  getDb()
    .prepare("UPDATE media_items SET subtitle_path = ?, updated_at = datetime('now') WHERE id = ?")
    .run(relPath, mediaId);
  return {
    mediaId,
    subtitlePath: relPath,
    subtitleUrl: `/api/media/${mediaId}/subtitle`,
    cueCount: parsed.length,
    vtt,
    cues: parsed,
  };
}

// --- #23 Background Visual Engine ---
function sanitizeAmbientCustomUrl(rawUrl?: unknown): string {
  const val = String(rawUrl || '').trim();
  if (!val) return '';
  if (val.startsWith('/uploads/') || val.startsWith('/media/')) {
    return val;
  }
  try {
    const parsed = new URL(val);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    // invalid url
  }
  throw new Error('Invalid custom background URL (must be http(s) or local upload path)');
}

export function getActiveAmbientBackground(): {
  presetId: string;
  enabled: boolean;
  customImageUrl?: string;
  preset: AmbientBackgroundPreset;
} {
  const db = getDb();
  const row = db
    .prepare("SELECT value FROM app_settings WHERE key = 'ambient_background_json'")
    .get() as { value: string } | undefined;
  let presetId = 'rose_sanctuary';
  let enabled = false;
  let customImageUrl = '';
  if (row?.value) {
    try {
      const parsed = JSON.parse(row.value) as { presetId?: string; enabled?: boolean; customImageUrl?: string };
      if (parsed.presetId) presetId = parsed.presetId;
      enabled = Boolean(parsed.enabled);
      if (parsed.customImageUrl) customImageUrl = String(parsed.customImageUrl);
    } catch {
      // default
    }
  }
  const preset = AMBIENT_BACKGROUND_PRESETS.find((p) => p.id === presetId) || AMBIENT_BACKGROUND_PRESETS[0];
  return { presetId: preset.id, enabled, customImageUrl: customImageUrl || undefined, preset };
}

export function setActiveAmbientBackground(input: {
  presetId?: string;
  enabled?: boolean;
  customImageUrl?: string;
}) {
  const cur = getActiveAmbientBackground();
  let nextPreset = cur.preset;
  if (input.presetId !== undefined) {
    const found = AMBIENT_BACKGROUND_PRESETS.find((p) => p.id === input.presetId);
    if (!found) {
      throw new Error(`Unknown ambient background preset: ${String(input.presetId)}`);
    }
    nextPreset = found;
  }
  const customImageUrl =
    input.customImageUrl !== undefined
      ? sanitizeAmbientCustomUrl(input.customImageUrl)
      : cur.customImageUrl || '';
  const next = {
    presetId: nextPreset.id,
    enabled: input.enabled !== undefined ? Boolean(input.enabled) : cur.enabled,
    customImageUrl: customImageUrl || undefined,
  };
  getDb()
    .prepare(
      `INSERT INTO app_settings (key, value)
       VALUES ('ambient_background_json', ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`
    )
    .run(JSON.stringify(next));
  return { ...next, preset: nextPreset };
}

// --- #27 Content Version History ---
export interface ContentVersionRecord {
  id: number;
  entity_type: 'hymn' | 'announcement' | 'note';
  entity_id: number;
  title: string;
  snapshot_json: string;
  note: string;
  created_at: string;
}

export function getLiveEntitySnapshot(
  entityType: 'hymn' | 'announcement' | 'note',
  entityId: number
): { title: string; record: Record<string, unknown> } | null {
  const db = getDb();
  if (entityType === 'announcement') {
    const row = db.prepare('SELECT id, title, body, event_date, updated_at FROM announcements WHERE id = ?').get(entityId) as
      | Record<string, unknown>
      | undefined;
    return row ? { title: String(row.title || `Announcement #${entityId}`), record: row } : null;
  }
  if (entityType === 'note') {
    const row = db
      .prepare('SELECT id, segment_title, note_text, category, tags_json, is_pinned, updated_at FROM live_service_notes WHERE id = ?')
      .get(entityId) as Record<string, unknown> | undefined;
    return row ? { title: String(row.segment_title || `Note #${entityId}`), record: row } : null;
  }
  if (entityType === 'hymn') {
    const row = db.prepare('SELECT id, title, category, keywords, updated_at FROM hymns WHERE id = ?').get(entityId) as
      | Record<string, unknown>
      | undefined;
    return row ? { title: String(row.title || `Hymn #${entityId}`), record: row } : null;
  }
  return null;
}

export function recordContentVersion(input: {
  entityType: 'hymn' | 'announcement' | 'note';
  entityId: number;
  title?: string;
  snapshot?: unknown;
  captureCurrent?: boolean;
  note?: string;
}): ContentVersionRecord {
  ensureContentToolsSchema();
  if (!['hymn', 'announcement', 'note'].includes(input.entityType)) {
    throw new Error('Unsupported entityType for version snapshot');
  }
  let snapshot = input.snapshot;
  let title = String(input.title || '').trim();
  if (input.captureCurrent) {
    const live = getLiveEntitySnapshot(input.entityType, input.entityId);
    if (!live) {
      throw new Error(`Target ${input.entityType} #${input.entityId} not found`);
    }
    snapshot = live.record;
    if (!title) title = live.title;
  }
  if (!title) title = `${input.entityType} #${input.entityId}`;
  const res = getDb()
    .prepare(
      `INSERT INTO content_versions (entity_type, entity_id, title, snapshot_json, note)
       VALUES (?, ?, ?, ?, ?)`
    )
    .run(
      input.entityType,
      input.entityId,
      title.slice(0, 140),
      JSON.stringify(snapshot ?? {}),
      String(input.note || '').slice(0, 200)
    );
  return getDb()
    .prepare('SELECT * FROM content_versions WHERE id = ?')
    .get(Number(res.lastInsertRowid)) as unknown as ContentVersionRecord;
}

export function listContentVersions(entityType?: string, entityId?: number): ContentVersionRecord[] {
  ensureContentToolsSchema();
  const db = getDb();
  if (entityType && entityId) {
    return db
      .prepare('SELECT * FROM content_versions WHERE entity_type = ? AND entity_id = ? ORDER BY id DESC LIMIT 50')
      .all(entityType, entityId) as unknown as ContentVersionRecord[];
  }
  if (entityType) {
    return db
      .prepare('SELECT * FROM content_versions WHERE entity_type = ? ORDER BY id DESC LIMIT 50')
      .all(entityType) as unknown as ContentVersionRecord[];
  }
  return db.prepare('SELECT * FROM content_versions ORDER BY id DESC LIMIT 80').all() as unknown as ContentVersionRecord[];
}

export function getContentVersionDetail(versionId: number): {
  version: ContentVersionRecord;
  snapshot: Record<string, unknown>;
  currentRecord: Record<string, unknown> | null;
} {
  ensureContentToolsSchema();
  const ver = getDb().prepare('SELECT * FROM content_versions WHERE id = ?').get(versionId) as
    | ContentVersionRecord
    | undefined;
  if (!ver) throw new Error('Version snapshot not found');
  let snapshot: Record<string, unknown> = {};
  try {
    snapshot = JSON.parse(ver.snapshot_json) as Record<string, unknown>;
  } catch {
    snapshot = {};
  }
  const live = getLiveEntitySnapshot(ver.entity_type, ver.entity_id);
  return {
    version: ver,
    snapshot,
    currentRecord: live ? live.record : null,
  };
}

export function deleteContentVersion(versionId: number): boolean {
  ensureContentToolsSchema();
  const res = getDb().prepare('DELETE FROM content_versions WHERE id = ?').run(versionId);
  return Number(res.changes || 0) > 0;
}

export function restoreContentVersion(versionId: number): {
  restored: boolean;
  entityType: string;
  entityId: number;
  preRestoreVersionId: number | null;
} {
  ensureContentToolsSchema();
  const db = getDb();
  const ver = db.prepare('SELECT * FROM content_versions WHERE id = ?').get(versionId) as ContentVersionRecord | undefined;
  if (!ver) throw new Error('Version snapshot not found');

  let data: Record<string, unknown>;
  try {
    data = JSON.parse(ver.snapshot_json) as Record<string, unknown>;
  } catch {
    throw new Error('Corrupted version snapshot JSON');
  }

  const live = getLiveEntitySnapshot(ver.entity_type, ver.entity_id);
  if (!live) {
    throw new Error(`Target ${ver.entity_type} #${ver.entity_id} no longer exists`);
  }

  // Always preserve a pre-restore safety snapshot before overwriting live data
  const backup = recordContentVersion({
    entityType: ver.entity_type,
    entityId: ver.entity_id,
    title: `${live.title} (Pre-restore)`,
    snapshot: live.record,
    note: `Auto safety snapshot before restoring v#${ver.id}`,
  });

  if (ver.entity_type === 'announcement') {
    const res = db
      .prepare(`UPDATE announcements SET title = ?, body = ?, event_date = ?, updated_at = datetime('now') WHERE id = ?`)
      .run(String(data.title || ''), String(data.body || ''), String(data.event_date || ''), ver.entity_id);
    if (Number(res.changes || 0) === 0) throw new Error('Announcement update failed');
    return { restored: true, entityType: 'announcement', entityId: ver.entity_id, preRestoreVersionId: backup.id };
  }
  if (ver.entity_type === 'note') {
    const res = db
      .prepare(`UPDATE live_service_notes SET segment_title = ?, note_text = ?, updated_at = datetime('now') WHERE id = ?`)
      .run(String(data.segment_title || ''), String(data.note_text || ''), ver.entity_id);
    if (Number(res.changes || 0) === 0) throw new Error('Note update failed');
    return { restored: true, entityType: 'note', entityId: ver.entity_id, preRestoreVersionId: backup.id };
  }
  if (ver.entity_type === 'hymn') {
    const res = db
      .prepare(`UPDATE hymns SET title = ?, category = ?, keywords = ?, updated_at = datetime('now') WHERE id = ?`)
      .run(String(data.title || ''), String(data.category || 'Worship'), String(data.keywords || ''), ver.entity_id);
    if (Number(res.changes || 0) === 0) throw new Error('Hymn update failed');
    return { restored: true, entityType: 'hymn', entityId: ver.entity_id, preRestoreVersionId: backup.id };
  }
  throw new Error('Unsupported version entity type');
}
