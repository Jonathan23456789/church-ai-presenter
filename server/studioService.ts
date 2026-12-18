// © 2026 Jonathan. All Rights Reserved.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getDb } from './db';
import {
  buildDefaultAudioChannels,
  buildDefaultMultiviewConfig,
  DEFAULT_ENCODER_SETTINGS,
  DEFAULT_LOGO_CONFIG,
  DEFAULT_LOWER_THIRD,
  DEFAULT_PREVIEW_PROGRAM_SETTINGS,
  DEFAULT_RECORDING_SETTINGS,
  DEFAULT_ROLE_PERMISSIONS,
  maskStreamKey,
  sanitizeRecordingFilenamePrefix,
  validateRtmpUrl,
} from '../src/shared/studioUtils';
import { sanitizeSvgContent } from '../src/shared/mediaUtils';
import type {
  AudioChannelState,
  BroadcastAudioPreset,
  BroadcastAuditLog,
  BroadcastDestination,
  BroadcastGraphicsPreset,
  BroadcastLogoConfig,
  BroadcastLogoPreset,
  BroadcastPermissionAction,
  BroadcastRecording,
  BroadcastRoleConfig,
  BroadcastRoleKey,
  BroadcastScene,
  BroadcastSessionRecord,
  LowerThirdGraphic,
  MultiviewConfig,
  PreviewProgramSettings,
  SceneConfig,
  StreamPlatform,
  StudioEncoderSettings,
  StudioFps,
  StudioRecordingSettings,
  StudioResolution,
  StudioStorageStats,
} from '../src/shared/studioTypes';

const STUDIO_DIR = path.resolve(process.cwd(), 'data', 'studio');
const LOGOS_DIR = path.join(STUDIO_DIR, 'logos');
const RECORDINGS_DIR = path.join(STUDIO_DIR, 'recordings');
const RECORDING_CHUNKS_DIR = path.join(STUDIO_DIR, 'recording_chunks');
const KEY_FILE_PATH = path.join(STUDIO_DIR, '.studio_key');

let cachedSecretKey: Buffer | null = null;

export function ensureStudioDirs(): void {
  fs.mkdirSync(STUDIO_DIR, { recursive: true });
  fs.mkdirSync(LOGOS_DIR, { recursive: true });
  fs.mkdirSync(RECORDINGS_DIR, { recursive: true });
  fs.mkdirSync(RECORDING_CHUNKS_DIR, { recursive: true });
}

function getEncryptionKey(): Buffer {
  if (cachedSecretKey) return cachedSecretKey;
  const envKey = process.env.STUDIO_SECRET_KEY;
  if (envKey && envKey.trim().length >= 16) {
    cachedSecretKey = crypto.createHash('sha256').update(envKey.trim()).digest();
    return cachedSecretKey;
  }
  ensureStudioDirs();
  if (fs.existsSync(KEY_FILE_PATH)) {
    const raw = fs.readFileSync(KEY_FILE_PATH);
    if (raw.length === 32) {
      cachedSecretKey = raw;
      return cachedSecretKey;
    }
  }
  const generated = crypto.randomBytes(32);
  fs.writeFileSync(KEY_FILE_PATH, generated, { mode: 0o600 });
  cachedSecretKey = generated;
  return cachedSecretKey;
}

export function encryptStreamKey(plainKey: string): string {
  const clean = (plainKey || '').trim();
  if (!clean) return '';
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(clean, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptStreamKey(encPayload: string): string {
  const raw = (encPayload || '').trim();
  if (!raw) return '';
  const parts = raw.split(':');
  if (parts.length !== 3) return '';
  try {
    const iv = Buffer.from(parts[0], 'hex');
    const tag = Buffer.from(parts[1], 'hex');
    const encrypted = Buffer.from(parts[2], 'hex');
    const decipher = crypto.createDecipheriv('aes-256-gcm', getEncryptionKey(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
  } catch {
    return '';
  }
}

export function getStudioLogosDir(): string {
  ensureStudioDirs();
  return LOGOS_DIR;
}

export function getStudioRecordingsDir(): string {
  ensureStudioDirs();
  return RECORDINGS_DIR;
}

export function getStudioRecordingChunksDir(): string {
  ensureStudioDirs();
  return RECORDING_CHUNKS_DIR;
}

export function resolveSafeStudioPath(baseDir: string, filename: string): string | null {
  const clean = path.basename(filename || '');
  if (!clean || clean === '.' || clean === '..') return null;
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, clean);
  if (!resolvedTarget.startsWith(resolvedBase + path.sep)) return null;
  return resolvedTarget;
}

export function getStudioSettingJson<T>(key: string, fallback: T): T {
  const db = getDb();
  const row = db.prepare('SELECT value FROM broadcast_settings WHERE key = ?').get(key) as
    | { value: string }
    | undefined;
  if (!row || !row.value) return fallback;
  try {
    return { ...fallback, ...(JSON.parse(row.value) as T) };
  } catch {
    return fallback;
  }
}

export function setStudioSettingJson(key: string, value: unknown): void {
  const db = getDb();
  db.prepare(
    "INSERT OR REPLACE INTO broadcast_settings (key, value, updated_at) VALUES (?, ?, datetime('now'))"
  ).run(key, JSON.stringify(value));
}

export function getEncoderSettings(): StudioEncoderSettings {
  return getStudioSettingJson<StudioEncoderSettings>('encoder_settings', DEFAULT_ENCODER_SETTINGS);
}

export function updateEncoderSettings(patch: Partial<StudioEncoderSettings>): StudioEncoderSettings {
  const current = getEncoderSettings();
  const next: StudioEncoderSettings = {
    ...current,
    ...patch,
    videoBitrateKbps: Math.max(800, Math.min(12000, Number(patch.videoBitrateKbps ?? current.videoBitrateKbps) || 3000)),
    keyframeIntervalSec: Math.max(1, Math.min(4, Number(patch.keyframeIntervalSec ?? current.keyframeIntervalSec) || 2)),
    transitionDurationMs: Math.max(0, Math.min(2500, Number(patch.transitionDurationMs ?? current.transitionDurationMs) || 500)),
    fps: ([24, 30, 60].includes(Number(patch.fps)) ? Number(patch.fps) : current.fps) as StudioFps,
    resolution: (patch.resolution === '1920x1080' ? '1920x1080' : patch.resolution === '1280x720' ? '1280x720' : current.resolution) as StudioResolution,
  };
  setStudioSettingJson('encoder_settings', next);
  return next;
}

export function getPreviewProgramSettings(): PreviewProgramSettings {
  return getStudioSettingJson<PreviewProgramSettings>('preview_program_settings', DEFAULT_PREVIEW_PROGRAM_SETTINGS);
}

export function updatePreviewProgramSettings(patch: Partial<PreviewProgramSettings>): PreviewProgramSettings {
  const current = getPreviewProgramSettings();
  const next: PreviewProgramSettings = {
    ...current,
    ...patch,
    transitionDurationMs: Math.max(0, Math.min(2500, Number(patch.transitionDurationMs ?? current.transitionDurationMs) || 500)),
    fadeToBlackDurationMs: Math.max(150, Math.min(3000, Number(patch.fadeToBlackDurationMs ?? current.fadeToBlackDurationMs) || 650)),
    logoSceneIds: Array.isArray(patch.logoSceneIds) ? patch.logoSceneIds.map(Number).filter(Number.isFinite) : current.logoSceneIds,
    lowerThirdSceneIds: Array.isArray(patch.lowerThirdSceneIds)
      ? patch.lowerThirdSceneIds.map(Number).filter(Number.isFinite)
      : current.lowerThirdSceneIds,
  };
  setStudioSettingJson('preview_program_settings', next);
  return next;
}

export function getMultiviewConfig(): MultiviewConfig {
  const saved = getStudioSettingJson<MultiviewConfig>('multiview_config', buildDefaultMultiviewConfig());
  if (!Array.isArray(saved.tiles) || saved.tiles.length === 0) {
    return buildDefaultMultiviewConfig();
  }
  return saved;
}

export function updateMultiviewConfig(patch: Partial<MultiviewConfig>): MultiviewConfig {
  const current = getMultiviewConfig();
  const next: MultiviewConfig = {
    ...current,
    ...patch,
    tiles: Array.isArray(patch.tiles) && patch.tiles.length > 0 ? patch.tiles.slice(0, 16) : current.tiles,
  };
  setStudioSettingJson('multiview_config', next);
  return next;
}

export function getRecordingSettings(): StudioRecordingSettings {
  return getStudioSettingJson<StudioRecordingSettings>('recording_settings', DEFAULT_RECORDING_SETTINGS);
}

export function updateRecordingSettings(patch: Partial<StudioRecordingSettings>): StudioRecordingSettings {
  const current = getRecordingSettings();
  const next: StudioRecordingSettings = {
    ...current,
    ...patch,
    format: patch.format === 'mp4_server' ? 'mp4_server' : patch.format === 'webm' ? 'webm' : current.format,
    resolution: (patch.resolution === '1920x1080' ? '1920x1080' : patch.resolution === '1280x720' ? '1280x720' : current.resolution) as StudioResolution,
    fps: ([24, 30, 60].includes(Number(patch.fps)) ? Number(patch.fps) : current.fps) as StudioFps,
    videoBitrateKbps: Math.max(800, Math.min(14000, Number(patch.videoBitrateKbps ?? current.videoBitrateKbps) || 3500)),
    audioBitrateKbps: ([96, 128, 192, 256].includes(Number(patch.audioBitrateKbps))
      ? Number(patch.audioBitrateKbps)
      : current.audioBitrateKbps) as StudioRecordingSettings['audioBitrateKbps'],
    filenamePrefix: sanitizeRecordingFilenamePrefix(patch.filenamePrefix ?? current.filenamePrefix),
    autoChunkIntervalSec: Math.max(5, Math.min(60, Number(patch.autoChunkIntervalSec ?? current.autoChunkIntervalSec) || 15)),
  };
  setStudioSettingJson('recording_settings', next);
  return next;
}

export function getAudioMixerState(): AudioChannelState[] {
  const db = getDb();
  const row = db.prepare("SELECT value FROM broadcast_settings WHERE key = 'audio_mixer_state'").get() as
    | { value: string }
    | undefined;
  if (!row?.value) return buildDefaultAudioChannels();
  try {
    const parsed = JSON.parse(row.value);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed.map((ch) => ({ ...ch, levelDb: -60, peakDb: -60, clipping: false }));
    }
  } catch {
    // fallback
  }
  return buildDefaultAudioChannels();
}

export function saveAudioMixerState(channels: AudioChannelState[]): AudioChannelState[] {
  const sanitized = (Array.isArray(channels) && channels.length > 0 ? channels : buildDefaultAudioChannels())
    .slice(0, 24)
    .map((ch) => ({
      ...ch,
      levelDb: -60,
      peakDb: -60,
      clipping: false,
      gain: Math.max(0, Math.min(2, Number(ch.gain ?? 1))),
      pan: Math.max(-1, Math.min(1, Number(ch.pan ?? 0))),
    }));
  setStudioSettingJson('audio_mixer_state', sanitized);
  return sanitized;
}

export function listAudioPresets(): BroadcastAudioPreset[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM broadcast_audio_presets ORDER BY is_builtin DESC, id ASC')
    .all() as Array<{
    id: number;
    name: string;
    name_ar: string;
    category: string;
    channels_json: string;
    is_builtin: number;
    created_at: string;
    updated_at: string;
  }>;
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    name_ar: r.name_ar || r.name,
    category: r.category || 'custom',
    channels: JSON.parse(r.channels_json || '[]') as AudioChannelState[],
    is_builtin: Boolean(r.is_builtin),
    created_at: r.created_at,
    updated_at: r.updated_at,
  }));
}

export function createAudioPreset(input: {
  name: string;
  name_ar?: string;
  category?: string;
  channels: AudioChannelState[];
}): BroadcastAudioPreset {
  const db = getDb();
  const cleanChannels = (input.channels || []).map((c) => ({ ...c, levelDb: -60, peakDb: -60, clipping: false }));
  const info = db
    .prepare(
      'INSERT INTO broadcast_audio_presets (name, name_ar, category, channels_json, is_builtin) VALUES (?, ?, ?, ?, 0)'
    )
    .run(
      input.name.trim() || 'Custom Audio Preset',
      (input.name_ar || input.name).trim() || 'إعداد صوتي مخصص',
      input.category || 'custom',
      JSON.stringify(cleanChannels)
    );
  return listAudioPresets().find((p) => p.id === Number(info.lastInsertRowid))!;
}

export function deleteAudioPreset(id: number): void {
  const db = getDb();
  const row = db.prepare('SELECT is_builtin FROM broadcast_audio_presets WHERE id = ?').get(id) as
    | { is_builtin: number }
    | undefined;
  if (!row) throw new Error('Audio preset not found');
  if (row.is_builtin) throw new Error('Built-in audio presets cannot be deleted');
  db.prepare('DELETE FROM broadcast_audio_presets WHERE id = ?').run(id);
}

export function getLogoConfig(): BroadcastLogoConfig {
  return getStudioSettingJson<BroadcastLogoConfig>('logo_config', DEFAULT_LOGO_CONFIG);
}

export function updateLogoConfig(patch: Partial<BroadcastLogoConfig>): BroadcastLogoConfig {
  const current = getLogoConfig();
  const next: BroadcastLogoConfig = {
    ...current,
    ...patch,
    offsetXPct: Math.max(0, Math.min(30, Number(patch.offsetXPct ?? current.offsetXPct) || 4)),
    offsetYPct: Math.max(0, Math.min(30, Number(patch.offsetYPct ?? current.offsetYPct) || 4)),
    widthPct: Math.max(3, Math.min(35, Number(patch.widthPct ?? current.widthPct) || 9)),
    opacity: Math.max(0.05, Math.min(1, Number(patch.opacity ?? current.opacity) || 0.88)),
  };
  setStudioSettingJson('logo_config', next);
  return next;
}

export function getActiveLowerThird(): LowerThirdGraphic {
  return getStudioSettingJson<LowerThirdGraphic>('active_lower_third', DEFAULT_LOWER_THIRD);
}

export function updateActiveLowerThird(patch: Partial<LowerThirdGraphic>): LowerThirdGraphic {
  const current = getActiveLowerThird();
  const next: LowerThirdGraphic = {
    ...current,
    ...patch,
  };
  setStudioSettingJson('active_lower_third', next);
  return next;
}

export function getLowerThirdQueue(): LowerThirdGraphic[] {
  const db = getDb();
  const row = db.prepare("SELECT value FROM broadcast_settings WHERE key = 'lower_third_queue'").get() as
    | { value: string }
    | undefined;
  if (!row?.value) return [];
  try {
    const parsed = JSON.parse(row.value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveLowerThirdQueue(queue: LowerThirdGraphic[]): LowerThirdGraphic[] {
  setStudioSettingJson('lower_third_queue', queue.slice(0, 30));
  return queue.slice(0, 30);
}

// --- Scenes ---
export function listScenes(): BroadcastScene[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM broadcast_scenes ORDER BY sort_order ASC, id ASC')
    .all() as Array<{
    id: number;
    name: string;
    name_ar: string;
    layout_type: string;
    config_json: string;
    sort_order: number;
    is_builtin: number;
    created_at: string;
    updated_at: string;
  }>;
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    name_ar: r.name_ar || r.name,
    layout_type: r.layout_type as BroadcastScene['layout_type'],
    config: JSON.parse(r.config_json || '{}') as SceneConfig,
    sort_order: r.sort_order,
    is_builtin: Boolean(r.is_builtin),
    created_at: r.created_at,
    updated_at: r.updated_at,
  }));
}

export function createScene(input: {
  name: string;
  name_ar?: string;
  layout_type: BroadcastScene['layout_type'];
  config: SceneConfig;
}): BroadcastScene {
  const db = getDb();
  const maxOrder = (
    db.prepare('SELECT COALESCE(MAX(sort_order), 0) AS m FROM broadcast_scenes').get() as { m: number }
  ).m;
  const info = db
    .prepare(
      'INSERT INTO broadcast_scenes (name, name_ar, layout_type, config_json, sort_order, is_builtin) VALUES (?, ?, ?, ?, ?, 0)'
    )
    .run(
      input.name.trim() || 'Custom Scene',
      (input.name_ar || input.name).trim() || 'مشهد مخصص',
      input.layout_type,
      JSON.stringify(input.config),
      maxOrder + 1
    );
  return listScenes().find((s) => s.id === Number(info.lastInsertRowid))!;
}

export function updateScene(
  id: number,
  patch: Partial<{ name: string; name_ar: string; layout_type: BroadcastScene['layout_type']; config: SceneConfig; sort_order: number }>
): BroadcastScene {
  const db = getDb();
  const existing = listScenes().find((s) => s.id === id);
  if (!existing) throw new Error('Scene not found');
  const nextName = patch.name !== undefined ? patch.name.trim() : existing.name;
  const nextNameAr = patch.name_ar !== undefined ? patch.name_ar.trim() : existing.name_ar;
  const nextLayout = patch.layout_type ?? existing.layout_type;
  const nextCfg = patch.config ? { ...existing.config, ...patch.config } : existing.config;
  const nextOrder = patch.sort_order ?? existing.sort_order;
  db.prepare(
    "UPDATE broadcast_scenes SET name = ?, name_ar = ?, layout_type = ?, config_json = ?, sort_order = ?, updated_at = datetime('now') WHERE id = ?"
  ).run(nextName, nextNameAr, nextLayout, JSON.stringify(nextCfg), nextOrder, id);
  return listScenes().find((s) => s.id === id)!;
}

export function deleteScene(id: number): void {
  const db = getDb();
  const existing = listScenes().find((s) => s.id === id);
  if (!existing) throw new Error('Scene not found');
  if (existing.is_builtin) throw new Error('Built-in church scenes cannot be deleted');
  db.prepare('DELETE FROM broadcast_scenes WHERE id = ?').run(id);
}

// --- Logo Presets & Upload ---
export function listLogoPresets(): BroadcastLogoPreset[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM broadcast_logo_presets ORDER BY is_default DESC, id DESC')
    .all() as Array<{
    id: number;
    name: string;
    image_url: string;
    config_json: string;
    is_default: number;
    created_at: string;
    updated_at: string;
  }>;
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    image_url: r.image_url,
    config: { ...DEFAULT_LOGO_CONFIG, ...(JSON.parse(r.config_json || '{}') as Partial<BroadcastLogoConfig>) },
    is_default: Boolean(r.is_default),
    created_at: r.created_at,
    updated_at: r.updated_at,
  }));
}

export function saveLogoPreset(input: {
  name: string;
  image_url: string;
  config: BroadcastLogoConfig;
  is_default?: boolean;
}): BroadcastLogoPreset {
  const db = getDb();
  if (input.is_default) {
    db.prepare('UPDATE broadcast_logo_presets SET is_default = 0').run();
  }
  const info = db
    .prepare(
      'INSERT INTO broadcast_logo_presets (name, image_url, config_json, is_default) VALUES (?, ?, ?, ?)'
    )
    .run(input.name.trim() || 'Church Logo', input.image_url, JSON.stringify(input.config), input.is_default ? 1 : 0);
  return listLogoPresets().find((p) => p.id === Number(info.lastInsertRowid))!;
}

export function deleteLogoPreset(id: number): void {
  getDb().prepare('DELETE FROM broadcast_logo_presets WHERE id = ?').run(id);
}

export function saveUploadedLogoFile(buffer: Buffer, originalName: string): { imageUrl: string; filename: string } {
  ensureStudioDirs();
  const ext = path.extname(originalName).toLowerCase();
  const allowed = new Set(['.png', '.jpg', '.jpeg', '.webp', '.svg']);
  if (!allowed.has(ext)) {
    throw new Error('Logo must be PNG, JPG, WEBP, or SVG');
  }
  if (!buffer || buffer.length === 0) {
    throw new Error('Uploaded logo file is empty');
  }

  let payload: Buffer = buffer;
  if (ext === '.svg') {
    const cleanSvg = sanitizeSvgContent(buffer.toString('utf8'));
    payload = Buffer.from(cleanSvg, 'utf8');
  } else if (ext === '.png') {
    if (buffer.length < 8 || buffer.subarray(1, 4).toString('ascii') !== 'PNG') {
      throw new Error('Invalid PNG logo header');
    }
  } else if (ext === '.jpg' || ext === '.jpeg') {
    if (buffer.length < 4 || buffer[0] !== 0xff || buffer[1] !== 0xd8) {
      throw new Error('Invalid JPEG logo header');
    }
  } else if (ext === '.webp') {
    if (
      buffer.length < 12 ||
      buffer.subarray(0, 4).toString('ascii') !== 'RIFF' ||
      buffer.subarray(8, 12).toString('ascii') !== 'WEBP'
    ) {
      throw new Error('Invalid WEBP logo header');
    }
  }

  const filename = `logo_${Date.now()}_${crypto.randomBytes(4).toString('hex')}${ext}`;
  const target = resolveSafeStudioPath(LOGOS_DIR, filename);
  if (!target) throw new Error('Invalid logo filename');
  fs.writeFileSync(target, payload);
  return {
    filename,
    imageUrl: `/api/studio/logos/file/${encodeURIComponent(filename)}`,
  };
}

// --- Graphics Presets ---
export function listGraphicsPresets(): BroadcastGraphicsPreset[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM broadcast_graphics_presets ORDER BY sort_order ASC, id DESC')
    .all() as Array<{
    id: number;
    name: string;
    category: string;
    graphic_json: string;
    sort_order: number;
    is_builtin: number;
    created_at: string;
    updated_at: string;
  }>;
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    category: (r.category || 'custom') as LowerThirdGraphic['category'],
    graphic: { ...DEFAULT_LOWER_THIRD, ...(JSON.parse(r.graphic_json || '{}') as Partial<LowerThirdGraphic>) },
    sort_order: r.sort_order,
    is_builtin: Boolean(r.is_builtin),
    created_at: r.created_at,
    updated_at: r.updated_at,
  }));
}

export function createGraphicsPreset(input: {
  name: string;
  category: LowerThirdGraphic['category'];
  graphic: LowerThirdGraphic;
}): BroadcastGraphicsPreset {
  const db = getDb();
  const info = db
    .prepare(
      'INSERT INTO broadcast_graphics_presets (name, category, graphic_json, sort_order, is_builtin) VALUES (?, ?, ?, 50, 0)'
    )
    .run(input.name.trim() || 'Custom Lower Third', input.category || 'custom', JSON.stringify(input.graphic));
  return listGraphicsPresets().find((p) => p.id === Number(info.lastInsertRowid))!;
}

export function deleteGraphicsPreset(id: number): void {
  const db = getDb();
  const row = db.prepare('SELECT is_builtin FROM broadcast_graphics_presets WHERE id = ?').get(id) as
    | { is_builtin: number }
    | undefined;
  if (!row) throw new Error('Graphics preset not found');
  if (row.is_builtin) throw new Error('Built-in presets cannot be deleted');
  db.prepare('DELETE FROM broadcast_graphics_presets WHERE id = ?').run(id);
}

// --- Destinations (Secret-Safe) ---
export function listDestinations(): BroadcastDestination[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM broadcast_destinations ORDER BY id ASC')
    .all() as Array<{
    id: number;
    name: string;
    platform: string;
    rtmp_url: string;
    stream_key_enc: string;
    stream_key_last4: string;
    enabled: number;
    bitrate_kbps: number;
    resolution: string;
    fps: number;
    status: string;
    last_error: string;
    last_connected_at: string | null;
    created_at: string;
    updated_at: string;
  }>;
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    platform: (r.platform || 'custom') as StreamPlatform,
    rtmp_url: r.rtmp_url,
    has_stream_key: Boolean(r.stream_key_enc),
    stream_key_masked: r.stream_key_last4 ? `••••••••${r.stream_key_last4}` : r.stream_key_enc ? '••••' : '',
    enabled: Boolean(r.enabled),
    bitrate_kbps: r.bitrate_kbps,
    resolution: (r.resolution === '1920x1080' ? '1920x1080' : '1280x720') as StudioResolution,
    fps: ([24, 30, 60].includes(r.fps) ? r.fps : 30) as StudioFps,
    status: (r.status || 'idle') as BroadcastDestination['status'],
    last_error: r.last_error || '',
    last_connected_at: r.last_connected_at,
    created_at: r.created_at,
    updated_at: r.updated_at,
  }));
}

export function createDestination(input: {
  name: string;
  platform: StreamPlatform;
  rtmp_url: string;
  stream_key: string;
  enabled?: boolean;
  bitrate_kbps?: number;
  resolution?: StudioResolution;
  fps?: StudioFps;
}): BroadcastDestination {
  const urlCheck = validateRtmpUrl(input.rtmp_url);
  if (!urlCheck.valid) throw new Error(urlCheck.error || 'Invalid RTMP URL');
  const cleanKey = (input.stream_key || '').trim();
  const encrypted = encryptStreamKey(cleanKey);
  const last4 = cleanKey ? cleanKey.slice(-4) : '';
  const db = getDb();
  const info = db
    .prepare(
      `INSERT INTO broadcast_destinations
      (name, platform, rtmp_url, stream_key_enc, stream_key_last4, enabled, bitrate_kbps, resolution, fps)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      input.name.trim() || 'Stream Destination',
      input.platform || 'custom',
      urlCheck.normalized,
      encrypted,
      last4,
      input.enabled !== false ? 1 : 0,
      Math.max(800, Math.min(12000, Number(input.bitrate_kbps || 3000))),
      input.resolution === '1920x1080' ? '1920x1080' : '1280x720',
      [24, 30, 60].includes(Number(input.fps)) ? Number(input.fps) : 30
    );
  return listDestinations().find((d) => d.id === Number(info.lastInsertRowid))!;
}

export function updateDestination(
  id: number,
  patch: Partial<{
    name: string;
    platform: StreamPlatform;
    rtmp_url: string;
    stream_key: string;
    enabled: boolean;
    bitrate_kbps: number;
    resolution: StudioResolution;
    fps: StudioFps;
  }>
): BroadcastDestination {
  const db = getDb();
  const existing = db
    .prepare('SELECT * FROM broadcast_destinations WHERE id = ?')
    .get(id) as
    | {
        id: number;
        name: string;
        platform: string;
        rtmp_url: string;
        stream_key_enc: string;
        stream_key_last4: string;
        enabled: number;
        bitrate_kbps: number;
        resolution: string;
        fps: number;
      }
    | undefined;
  if (!existing) throw new Error('Destination not found');

  let rtmpUrl = existing.rtmp_url;
  if (patch.rtmp_url !== undefined) {
    const check = validateRtmpUrl(patch.rtmp_url);
    if (!check.valid) throw new Error(check.error || 'Invalid RTMP URL');
    rtmpUrl = check.normalized;
  }

  let enc = existing.stream_key_enc;
  let last4 = existing.stream_key_last4;
  if (patch.stream_key !== undefined && patch.stream_key.trim().length > 0) {
    const cleanKey = patch.stream_key.trim();
    enc = encryptStreamKey(cleanKey);
    last4 = cleanKey.slice(-4);
  }

  db.prepare(
    `UPDATE broadcast_destinations
     SET name = ?, platform = ?, rtmp_url = ?, stream_key_enc = ?, stream_key_last4 = ?,
         enabled = ?, bitrate_kbps = ?, resolution = ?, fps = ?, updated_at = datetime('now')
     WHERE id = ?`
  ).run(
    patch.name !== undefined ? patch.name.trim() : existing.name,
    patch.platform ?? existing.platform,
    rtmpUrl,
    enc,
    last4,
    patch.enabled !== undefined ? (patch.enabled ? 1 : 0) : existing.enabled,
    patch.bitrate_kbps !== undefined ? Math.max(800, Math.min(12000, Number(patch.bitrate_kbps))) : existing.bitrate_kbps,
    patch.resolution ?? existing.resolution,
    patch.fps !== undefined && [24, 30, 60].includes(Number(patch.fps)) ? Number(patch.fps) : existing.fps,
    id
  );
  return listDestinations().find((d) => d.id === id)!;
}

export function deleteDestination(id: number): void {
  getDb().prepare('DELETE FROM broadcast_destinations WHERE id = ?').run(id);
}

export function updateDestinationRuntimeStatus(
  id: number,
  status: BroadcastDestination['status'],
  lastError = ''
): void {
  const db = getDb();
  if (status === 'live') {
    db.prepare(
      "UPDATE broadcast_destinations SET status = ?, last_error = ?, last_connected_at = datetime('now'), updated_at = datetime('now') WHERE id = ?"
    ).run(status, lastError, id);
  } else {
    db.prepare(
      "UPDATE broadcast_destinations SET status = ?, last_error = ?, updated_at = datetime('now') WHERE id = ?"
    ).run(status, lastError, id);
  }
}

export function getDecryptedEnabledDestinations(): Array<{
  id: number;
  name: string;
  platform: StreamPlatform;
  rtmp_url: string;
  stream_key: string;
  bitrate_kbps: number;
  resolution: StudioResolution;
  fps: StudioFps;
}> {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM broadcast_destinations WHERE enabled = 1 ORDER BY id ASC')
    .all() as Array<{
    id: number;
    name: string;
    platform: string;
    rtmp_url: string;
    stream_key_enc: string;
    bitrate_kbps: number;
    resolution: string;
    fps: number;
  }>;
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    platform: (r.platform || 'custom') as StreamPlatform,
    rtmp_url: r.rtmp_url,
    stream_key: decryptStreamKey(r.stream_key_enc),
    bitrate_kbps: r.bitrate_kbps,
    resolution: (r.resolution === '1920x1080' ? '1920x1080' : '1280x720') as StudioResolution,
    fps: ([24, 30, 60].includes(r.fps) ? r.fps : 30) as StudioFps,
  }));
}

// --- Recordings & Sessions ---
export function listRecordings(): BroadcastRecording[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM broadcast_recordings ORDER BY id DESC LIMIT 100')
    .all() as Array<{
    id: number;
    title: string;
    filename: string;
    format: string;
    file_path: string;
    file_size: number;
    duration_sec: number;
    resolution: string;
    fps: number;
    source_mode: string;
    status?: string;
    session_id: number | null;
    created_at: string;
  }>;
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    filename: r.filename,
    format: r.format === 'mp4' ? 'mp4' : 'webm',
    file_size: r.file_size,
    duration_sec: r.duration_sec,
    resolution: (r.resolution === '1920x1080' ? '1920x1080' : '1280x720') as StudioResolution,
    fps: ([24, 30, 60].includes(r.fps) ? r.fps : 30) as StudioFps,
    source_mode: r.source_mode === 'stream_archive' ? 'stream_archive' : 'local_capture',
    status: (r.status === 'recovered' ? 'recovered' : r.status === 'recording' ? 'recording' : 'completed') as BroadcastRecording['status'],
    session_id: r.session_id,
    download_url: `/api/studio/recordings/${r.id}/download`,
    created_at: r.created_at,
  }));
}

export function createRecordingRecord(input: {
  title: string;
  filename: string;
  format: 'webm' | 'mp4';
  file_path: string;
  file_size: number;
  duration_sec: number;
  resolution: StudioResolution;
  fps: StudioFps;
  source_mode?: 'local_capture' | 'stream_archive';
  status?: BroadcastRecording['status'];
  session_id?: number | null;
}): BroadcastRecording {
  const db = getDb();
  const info = db
    .prepare(
      `INSERT INTO broadcast_recordings
      (title, filename, format, file_path, file_size, duration_sec, resolution, fps, source_mode, status, session_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      input.title,
      input.filename,
      input.format,
      input.file_path,
      input.file_size,
      input.duration_sec,
      input.resolution,
      input.fps,
      input.source_mode || 'local_capture',
      input.status || 'completed',
      input.session_id ?? null
    );
  return listRecordings().find((r) => r.id === Number(info.lastInsertRowid))!;
}

export function renameRecording(id: number, title: string): BroadcastRecording {
  const cleanTitle = (title || '').trim().slice(0, 140);
  if (!cleanTitle) throw new Error('Recording title cannot be empty');
  const db = getDb();
  const existing = db.prepare('SELECT id FROM broadcast_recordings WHERE id = ?').get(id) as { id: number } | undefined;
  if (!existing) throw new Error('Recording not found');
  db.prepare('UPDATE broadcast_recordings SET title = ? WHERE id = ?').run(cleanTitle, id);
  return listRecordings().find((r) => r.id === id)!;
}

export function getStudioStorageStats(): StudioStorageStats {
  const dir = getStudioRecordingsDir();
  let totalFiles = 0;
  let recordingsBytes = 0;
  try {
    const entries = fs.readdirSync(dir);
    for (const entry of entries) {
      const full = path.join(dir, entry);
      const st = fs.statSync(full);
      if (st.isFile()) {
        totalFiles += 1;
        recordingsBytes += st.size;
      }
    }
  } catch {
    // ignore fs read errors
  }

  let diskFreeBytes = 0;
  let diskTotalBytes = 0;
  try {
    const statfs = fs.statfsSync(dir);
    diskFreeBytes = Number(statfs.bavail) * Number(statfs.bsize);
    diskTotalBytes = Number(statfs.blocks) * Number(statfs.bsize);
  } catch {
    // fallback if platform lacks statfsSync
  }

  return {
    recordingsDir: dir,
    totalFiles,
    recordingsBytes,
    diskFreeBytes,
    diskTotalBytes,
  };
}

export function resolveSafeUploadId(rawUploadId: string): string | null {
  const clean = (rawUploadId || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
  if (!clean || clean.length < 4 || clean.length > 64) return null;
  return clean;
}

export function saveRecordingChunk(uploadId: string, chunkIndex: number, buffer: Buffer): { bytesWritten: number } {
  const safeId = resolveSafeUploadId(uploadId);
  if (!safeId) throw new Error('Invalid recording uploadId');
  const idx = Math.max(0, Math.floor(Number(chunkIndex) || 0));
  const folder = path.join(getStudioRecordingChunksDir(), safeId);
  fs.mkdirSync(folder, { recursive: true });
  const chunkPath = path.join(folder, `${String(idx).padStart(6, '0')}.part`);
  fs.writeFileSync(chunkPath, buffer);
  return { bytesWritten: buffer.length };
}

export function getRecordingFileInfo(id: number): { absPath: string; recording: BroadcastRecording } | null {
  const db = getDb();
  const row = db.prepare('SELECT * FROM broadcast_recordings WHERE id = ?').get(id) as
    | { id: number; file_path: string; filename: string }
    | undefined;
  if (!row) return null;
  const safePath = resolveSafeStudioPath(RECORDINGS_DIR, path.basename(row.file_path));
  if (!safePath || !fs.existsSync(safePath)) return null;
  const rec = listRecordings().find((r) => r.id === id);
  if (!rec) return null;
  return { absPath: safePath, recording: rec };
}

export function deleteRecording(id: number): void {
  const db = getDb();
  const row = db.prepare('SELECT file_path FROM broadcast_recordings WHERE id = ?').get(id) as
    | { file_path: string }
    | undefined;
  if (row) {
    const safePath = resolveSafeStudioPath(RECORDINGS_DIR, path.basename(row.file_path));
    if (safePath && fs.existsSync(safePath)) {
      try {
        fs.unlinkSync(safePath);
      } catch {
        // ignore fs unlink failure
      }
    }
  }
  db.prepare('DELETE FROM broadcast_recordings WHERE id = ?').run(id);
}

export function listBroadcastSessions(limit = 50): BroadcastSessionRecord[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM broadcast_sessions ORDER BY id DESC LIMIT ?')
    .all(limit) as Array<{
    id: number;
    title: string;
    started_at: string;
    ended_at: string | null;
    duration_sec: number;
    destinations_json: string;
    peak_bitrate_kbps: number;
    avg_bitrate_kbps: number;
    dropped_frames: number;
    status: string;
    recording_id: number | null;
    notes: string;
  }>;
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    started_at: r.started_at,
    ended_at: r.ended_at,
    duration_sec: r.duration_sec,
    destinations: JSON.parse(r.destinations_json || '[]'),
    peak_bitrate_kbps: r.peak_bitrate_kbps,
    avg_bitrate_kbps: r.avg_bitrate_kbps,
    dropped_frames: r.dropped_frames,
    status: (r.status || 'completed') as BroadcastSessionRecord['status'],
    recording_id: r.recording_id,
    notes: r.notes || '',
  }));
}

export function createBroadcastSession(
  title: string,
  destinations: Array<{ id: number; name: string; platform: StreamPlatform }>
): number {
  const db = getDb();
  const info = db
    .prepare(
      "INSERT INTO broadcast_sessions (title, destinations_json, status) VALUES (?, ?, 'live')"
    )
    .run(title || 'Live Church Service', JSON.stringify(destinations));
  return Number(info.lastInsertRowid);
}

export function finalizeBroadcastSession(
  sessionId: number,
  summary: {
    durationSec: number;
    peakBitrateKbps: number;
    avgBitrateKbps: number;
    droppedFrames: number;
    status: 'completed' | 'failed' | 'stopped';
    recordingId?: number | null;
    notes?: string;
  }
): void {
  const db = getDb();
  db.prepare(
    `UPDATE broadcast_sessions
     SET ended_at = datetime('now'), duration_sec = ?, peak_bitrate_kbps = ?, avg_bitrate_kbps = ?,
         dropped_frames = ?, status = ?, recording_id = COALESCE(?, recording_id), notes = ?
     WHERE id = ?`
  ).run(
    Math.max(0, Math.round(summary.durationSec)),
    Math.round(summary.peakBitrateKbps),
    Math.round(summary.avgBitrateKbps),
    Math.round(summary.droppedFrames),
    summary.status,
    summary.recordingId ?? null,
    summary.notes || '',
    sessionId
  );
}

// --- Permissions & Audit Logs ---
function hashPin(pin: string): string {
  const salt = crypto.randomBytes(8).toString('hex');
  const hash = crypto.scryptSync(pin, salt, 32).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPin(pin: string, stored: string): boolean {
  if (!stored) return true;
  const [salt, hash] = stored.split(':');
  if (!salt || !hash) return false;
  const candidate = crypto.scryptSync(pin, salt, 32);
  const target = Buffer.from(hash, 'hex');
  if (candidate.length !== target.length) return false;
  return crypto.timingSafeEqual(candidate, target);
}

export function listBroadcastRoles(): BroadcastRoleConfig[] {
  const db = getDb();
  const rows = db.prepare('SELECT * FROM broadcast_permissions ORDER BY id ASC').all() as Array<{
    id: number;
    role_key: string;
    display_name: string;
    display_name_ar: string;
    permissions_json: string;
    pin_hash: string;
    is_active: number;
    updated_at: string;
  }>;
  return rows.map((r) => {
    const rk = (r.role_key || 'viewer') as BroadcastRoleKey;
    const def = DEFAULT_ROLE_PERMISSIONS[rk] || DEFAULT_ROLE_PERMISSIONS.viewer;
    return {
      id: r.id,
      role_key: rk,
      display_name: r.display_name,
      display_name_ar: r.display_name_ar,
      permissions: {
        ...def.permissions,
        ...(JSON.parse(r.permissions_json || '{}') as Partial<Record<BroadcastPermissionAction, boolean>>),
      },
      has_pin: Boolean(r.pin_hash),
      is_active: Boolean(r.is_active),
      updated_at: r.updated_at,
    };
  });
}

export function updateBroadcastRolePermissions(
  roleKey: BroadcastRoleKey,
  patch: {
    permissions?: Partial<Record<BroadcastPermissionAction, boolean>>;
    pin?: string | null;
    is_active?: boolean;
  }
): BroadcastRoleConfig {
  const db = getDb();
  const existing = listBroadcastRoles().find((r) => r.role_key === roleKey);
  if (!existing) throw new Error(`Unknown role: ${roleKey}`);

  const nextPerms = {
    ...existing.permissions,
    ...(patch.permissions || {}),
  };
  // Protect director self-lockout invariant
  if (roleKey === 'director') {
    nextPerms.manage_permissions = true;
    nextPerms.control_broadcast = true;
  }

  if (patch.pin !== undefined) {
    const nextPinHash = patch.pin && patch.pin.trim() ? hashPin(patch.pin.trim()) : '';
    db.prepare(
      "UPDATE broadcast_permissions SET permissions_json = ?, pin_hash = ?, is_active = ?, updated_at = datetime('now') WHERE role_key = ?"
    ).run(JSON.stringify(nextPerms), nextPinHash, patch.is_active === false ? 0 : 1, roleKey);
  } else {
    db.prepare(
      "UPDATE broadcast_permissions SET permissions_json = ?, is_active = ?, updated_at = datetime('now') WHERE role_key = ?"
    ).run(JSON.stringify(nextPerms), patch.is_active === false ? 0 : 1, roleKey);
  }
  return listBroadcastRoles().find((r) => r.role_key === roleKey)!;
}

export function checkBroadcastPermission(
  roleKey: BroadcastRoleKey,
  action: BroadcastPermissionAction,
  pin?: string
): { allowed: boolean; reason?: string } {
  const db = getDb();
  const row = db.prepare('SELECT * FROM broadcast_permissions WHERE role_key = ?').get(roleKey) as
    | { permissions_json: string; pin_hash: string; is_active: number }
    | undefined;
  if (!row || !row.is_active) {
    return { allowed: false, reason: 'Broadcast role is inactive or not found' };
  }
  if (row.pin_hash && !verifyPin(pin || '', row.pin_hash)) {
    return { allowed: false, reason: 'Valid operator PIN required for this role' };
  }
  const perms = JSON.parse(row.permissions_json || '{}') as Record<string, boolean>;
  if (!perms[action]) {
    return { allowed: false, reason: `Role "${roleKey}" lacks permission "${action}"` };
  }
  return { allowed: true };
}

export function recordStudioAudit(actorRole: BroadcastRoleKey, actorName: string, action: string, details = ''): void {
  try {
    getDb()
      .prepare('INSERT INTO broadcast_audit_logs (actor_role, actor_name, action, details) VALUES (?, ?, ?, ?)')
      .run(actorRole, actorName || actorRole, action, details.slice(0, 300));
  } catch {
    // ignore non-critical audit insert error
  }
}

export function listStudioAuditLogs(limit = 50): BroadcastAuditLog[] {
  const rows = getDb()
    .prepare('SELECT * FROM broadcast_audit_logs ORDER BY id DESC LIMIT ?')
    .all(limit) as unknown as BroadcastAuditLog[];
  return rows;
}
