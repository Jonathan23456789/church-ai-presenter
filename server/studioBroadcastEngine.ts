// © 2026 Jonathan. All Rights Reserved.
import { spawn, spawnSync, type ChildProcessWithoutNullStreams } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { WebSocket } from 'ws';
import {
  buildFullRtmpTarget,
  computeBitrateHealth,
  parseResolutionDimensions,
  sanitizeRecordingFilenamePrefix,
} from '../src/shared/studioUtils';
import {
  createBroadcastSession,
  createRecordingRecord,
  finalizeBroadcastSession,
  getDecryptedEnabledDestinations,
  getEncoderSettings,
  getRecordingSettings,
  getStudioRecordingChunksDir,
  getStudioRecordingsDir,
  listBroadcastSessions,
  recordStudioAudit,
  resolveSafeStudioPath,
  resolveSafeUploadId,
  updateDestinationRuntimeStatus,
} from './studioService';
import type {
  BroadcastRecording,
  StreamHealthTelemetry,
  StreamPlatform,
  StudioEncoderSettings,
  StudioPreflightResult,
  StudioRecordingFormat,
} from '../src/shared/studioTypes';
import type { PostStreamReport, StreamHealthSample } from '../src/shared/productionOsTypes';

let ffmpegCached: { checked: boolean; available: boolean; version: string } = {
  checked: false,
  available: false,
  version: '',
};

export function detectFfmpeg(): { available: boolean; version: string } {
  if (ffmpegCached.checked) {
    return { available: ffmpegCached.available, version: ffmpegCached.version };
  }
  try {
    const res = spawnSync('ffmpeg', ['-version'], { encoding: 'utf8', timeout: 3000 });
    if (res.status === 0 && res.stdout) {
      const firstLine = res.stdout.split('\n')[0]?.trim() || 'ffmpeg available';
      ffmpegCached = { checked: true, available: true, version: firstLine };
      return { available: true, version: firstLine };
    }
  } catch {
    // ffmpeg missing
  }
  ffmpegCached = { checked: true, available: false, version: '' };
  return { available: false, version: '' };
}

export function buildFfmpegRtmpArgs(params: {
  settings: StudioEncoderSettings;
  targets: Array<{ id: number; name: string; platform: StreamPlatform; url: string }>;
  archiveMp4Path?: string | null;
  ensureSilentAudioFallback?: boolean;
}): string[] {
  const { width, height } = parseResolutionDimensions(params.settings.resolution);
  const fps = params.settings.fps;
  const gop = Math.max(fps, fps * Math.max(1, params.settings.keyframeIntervalSec || 2));
  const vBitrate = `${params.settings.videoBitrateKbps}k`;
  const maxRate = `${Math.round(params.settings.videoBitrateKbps * 1.15)}k`;
  const bufSize = `${Math.round(params.settings.videoBitrateKbps * 2)}k`;
  const aBitrate = `${params.settings.audioBitrateKbps}k`;
  const useSilentAudio = Boolean(params.ensureSilentAudioFallback);

  const inputArgs = [
    '-hide_banner',
    '-loglevel',
    'warning',
    '-stats',
    '-fflags',
    '+genpts',
    '-thread_queue_size',
    '1024',
    '-analyzeduration',
    '2M',
    '-probesize',
    '2M',
    '-f',
    'webm',
    '-i',
    'pipe:0',
  ];

  if (useSilentAudio) {
    inputArgs.push(
      '-f',
      'lavfi',
      '-thread_queue_size',
      '512',
      '-i',
      'anullsrc=channel_layout=stereo:sample_rate=48000'
    );
  }

  const mapArgs = useSilentAudio
    ? ['-map', '0:v:0', '-map', '1:a:0', '-shortest']
    : ['-map', '0:v:0', '-map', '0:a:0?'];

  const encodeArgs = [
    ...mapArgs,
    '-vf',
    `scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2,format=yuv420p`,
    '-r',
    String(fps),
    '-c:v',
    'libx264',
    '-preset',
    params.settings.lowLatencyMode ? 'ultrafast' : 'veryfast',
    '-tune',
    'zerolatency',
    '-profile:v',
    'main',
    '-b:v',
    vBitrate,
    '-maxrate',
    maxRate,
    '-bufsize',
    bufSize,
    '-g',
    String(gop),
    '-keyint_min',
    String(gop),
    '-sc_threshold',
    '0',
    '-c:a',
    'aac',
    '-b:a',
    aBitrate,
    '-ar',
    '48000',
    '-ac',
    '2',
  ];

  // Single RTMP destination with no local archive: push directly so RTMP errors fail immediately
  if (params.targets.length === 1 && !params.archiveMp4Path) {
    return [...inputArgs, ...encodeArgs, '-f', 'flv', params.targets[0].url];
  }

  // Single RTMP destination + local archive: use onfail=abort on the RTMP slave so a dead RTMP target
  // never masquerades as a successful live broadcast with exit code 0.
  // Multiple RTMP destinations: use onfail=ignore per slave so one flaky platform does not drop the others,
  // while stderr parsing explicitly reports failed destinations.
  const rtmpFailMode = params.targets.length === 1 ? 'abort' : 'ignore';
  const outputs: string[] = [];
  for (const t of params.targets) {
    const safeUrl = t.url.replace(/\|/g, '\\|');
    outputs.push(`[f=flv:onfail=${rtmpFailMode}]${safeUrl}`);
  }
  if (params.archiveMp4Path) {
    const safeArch = params.archiveMp4Path.replace(/\|/g, '\\|');
    outputs.push(`[f=mp4:movflags=+frag_keyframe+empty_moov:onfail=ignore]${safeArch}`);
  }

  return [...inputArgs, ...encodeArgs, '-flags', '+global_header', '-f', 'tee', outputs.join('|')];
}

export function runStudioPreflight(): StudioPreflightResult {
  const ff = detectFfmpeg();
  const destinations = getDecryptedEnabledDestinations();
  const issues: StudioPreflightResult['issues'] = [];

  if (!ff.available) {
    issues.push({
      code: 'FFMPEG_MISSING',
      messageAr: 'أداة FFmpeg غير مثبتة على الخادم — البث عبر RTMP يتطلب FFmpeg، بينما التسجيل المحلي يعمل.',
      messageEn: 'FFmpeg binary not found on server. RTMP streaming requires FFmpeg, though local recording still works.',
      severity: 'error',
    });
  }

  if (destinations.length === 0) {
    issues.push({
      code: 'NO_DESTINATIONS',
      messageAr: 'لم يتم تفعيل أي منصة بث (YouTube / Facebook / Custom RTMP).',
      messageEn: 'No enabled streaming destinations configured (YouTube / Facebook / Custom RTMP).',
      severity: 'error',
    });
  }

  for (const d of destinations) {
    if (!d.stream_key) {
      issues.push({
        code: 'MISSING_STREAM_KEY',
        messageAr: `مفتاح البث مفقود للمنصة: ${d.name}`,
        messageEn: `Stream key is missing for destination: ${d.name}`,
        severity: 'error',
      });
    }
    if (!/^rtmps?:\/\//i.test(d.rtmp_url)) {
      issues.push({
        code: 'INVALID_RTMP_URL',
        messageAr: `رابط الخادم غير صالح للمنصة: ${d.name}`,
        messageEn: `Invalid RTMP URL for destination: ${d.name}`,
        severity: 'error',
      });
    }
  }

  try {
    const recDir = getStudioRecordingsDir();
    const sfs = fs.statfsSync(recDir);
    const freeMb = Math.round((Number(sfs.bavail) * Number(sfs.bsize)) / (1024 * 1024));
    if (freeMb < 500) {
      issues.push({
        code: 'LOW_DISK_SPACE',
        messageAr: `المساحة الحرة على القرص منخفضة (${freeMb} ميجابايت). قد يتوقف الأرشيف المحلي.`,
        messageEn: `Low disk space (${freeMb} MB free). Local stream archiving may stop early.`,
        severity: 'warning',
      });
    }
  } catch {
    // skip if platform lacks statfsSync
  }

  return {
    ready: issues.filter((i) => i.severity === 'error').length === 0,
    ffmpegAvailable: ff.available,
    ffmpegVersion: ff.version,
    enabledDestinations: destinations.length,
    issues,
  };
}

export function buildFfmpegSegmentSplitArgs(inputPath: string, outputPattern: string, segmentSeconds = 1800): string[] {
  const safeSec = Math.max(60, Math.min(7200, Math.round(segmentSeconds)));
  return [
    '-hide_banner',
    '-y',
    '-i',
    inputPath,
    '-c',
    'copy',
    '-map',
    '0',
    '-f',
    'segment',
    '-segment_time',
    String(safeSec),
    '-reset_timestamps',
    '1',
    outputPattern,
  ];
}

export function buildPostStreamReport(sessionId: number): PostStreamReport | null {
  const sessions = listBroadcastSessions(100);
  const s = sessions.find((row) => row.id === sessionId);
  if (!s) return null;

  const avg = Number(s.avg_bitrate_kbps || 0);
  const peak = Number(s.peak_bitrate_kbps || 0);
  const drops = Number(s.dropped_frames || 0);
  const dur = Number(s.duration_sec || 0);

  let stability = 100;
  if (s.status === 'failed') stability -= 40;
  if (drops > 0) stability -= Math.min(35, Math.round(drops / Math.max(1, dur / 60) * 2));
  if (avg > 0 && peak > avg * 1.8) stability -= 10;
  stability = Math.max(10, Math.min(100, stability));

  const recAr: string[] = [];
  const recEn: string[] = [];
  if (drops > 30) {
    recAr.push('تم رصد فقدان إطارات — يُنصح بتقليل معدل البت أو تفعيل وضع الكمون المنخفض.');
    recEn.push('Dropped frames detected — consider lowering bitrate or enabling low-latency encoding.');
  }
  if (s.status === 'failed') {
    recAr.push('توقفت الجلسة بشكل غير متوقع — راجع مفاتيح RTMP واستقرار الشبكة قبل الخدمة القادمة.');
    recEn.push('Session ended abnormally — verify RTMP keys and uplink stability before next service.');
  }
  if (recAr.length === 0) {
    recAr.push('أداء البث مستقر وجيد ضمن الحدود الآمنة.');
    recEn.push('Stream performance remained stable within healthy bounds.');
  }

  return {
    sessionId: s.id,
    title: s.title,
    startedAt: s.started_at,
    endedAt: s.ended_at,
    durationSec: dur,
    status: s.status,
    avgBitrateKbps: avg,
    peakBitrateKbps: peak,
    droppedFrames: drops,
    stabilityScorePct: stability,
    destinations: s.destinations || [],
    recordingId: s.recording_id,
    recommendationsAr: recAr,
    recommendationsEn: recEn,
    failoverNoteAr: 'التحويل التلقائي للخادم الاحتياطي (Failover) يتطلب تكوين خادم RTMP احتياطي ومفتاح منفصل في وجهات البث.',
    failoverNoteEn: 'Automated stream failover requires configuring a secondary RTMP ingest server and backup stream key.',
  };
}

class StudioBroadcastEngine {
  private telemetry: StreamHealthTelemetry = {
    streamStatus: 'idle',
    recordingStatus: 'idle',
    sessionId: null,
    startedAt: null,
    elapsedSec: 0,
    recordingStartedAt: null,
    recordingElapsedSec: 0,
    bitrateKbps: 0,
    targetBitrateKbps: 3000,
    encodedFps: 0,
    targetFps: 30,
    droppedFrames: 0,
    totalFrames: 0,
    bytesSent: 0,
    networkQuality: 'offline',
    ffmpegAvailable: false,
    ffmpegVersion: '',
    activeDestinations: [],
    lastError: '',
    warnings: [],
  };

  private ffmpegProc: ChildProcessWithoutNullStreams | null = null;
  private studioClients = new Set<WebSocket>();
  private tickTimer: NodeJS.Timeout | null = null;
  private bytesWindow = 0;
  private bitrateSamples: number[] = [];
  private peakBitrate = 0;
  private archiveFilename: string | null = null;
  private archiveAbsPath: string | null = null;
  private streamStartMs = 0;
  private healthHistory: StreamHealthSample[] = [];

  // Local chunked recording state (when recording directly via WebSocket or HTTP)
  private activeRecordingStream: fs.WriteStream | null = null;
  private activeRecordingMeta: {
    title: string;
    filename: string;
    absPath: string;
    startedAtMs: number;
    resolution: StudioEncoderSettings['resolution'];
    fps: StudioEncoderSettings['fps'];
  } | null = null;

  constructor() {
    const ff = detectFfmpeg();
    this.telemetry.ffmpegAvailable = ff.available;
    this.telemetry.ffmpegVersion = ff.version;
  }

  registerClient(ws: WebSocket): void {
    this.studioClients.add(ws);
    this.sendHealth(ws);
  }

  unregisterClient(ws: WebSocket): void {
    this.studioClients.delete(ws);
  }

  getClientCount(): number {
    return this.studioClients.size;
  }

  getHealthHistory(): StreamHealthSample[] {
    return [...this.healthHistory];
  }

  getHealth(): StreamHealthTelemetry {
    const ff = detectFfmpeg();
    this.telemetry.ffmpegAvailable = ff.available;
    this.telemetry.ffmpegVersion = ff.version;
    if (this.telemetry.streamStatus === 'live' && this.streamStartMs > 0) {
      this.telemetry.elapsedSec = Math.floor((Date.now() - this.streamStartMs) / 1000);
    }
    if (this.telemetry.recordingStatus === 'recording' && this.activeRecordingMeta) {
      this.telemetry.recordingElapsedSec = Math.floor((Date.now() - this.activeRecordingMeta.startedAtMs) / 1000);
    }
    return { ...this.telemetry };
  }

  private sendHealth(target?: WebSocket): void {
    const payload = JSON.stringify({ type: 'studio:health', health: this.getHealth() });
    if (target) {
      if (target.readyState === 1) target.send(payload);
      return;
    }
    for (const c of this.studioClients) {
      if (c.readyState === 1) {
        c.send(payload);
      }
    }
  }

  private startTelemetryTicker(): void {
    if (this.tickTimer) clearInterval(this.tickTimer);
    this.tickTimer = setInterval(() => {
      if (this.telemetry.streamStatus === 'live') {
        const kbps = Math.round((this.bytesWindow * 8) / 1000);
        this.bytesWindow = 0;
        this.telemetry.bitrateKbps = kbps;
        if (kbps > 0) {
          this.bitrateSamples.push(kbps);
          if (kbps > this.peakBitrate) this.peakBitrate = kbps;
        }
        this.telemetry.networkQuality = computeBitrateHealth(
          kbps,
          this.telemetry.targetBitrateKbps,
          this.telemetry.droppedFrames,
          this.telemetry.totalFrames
        );
        this.healthHistory.push({
          ts: new Date().toISOString(),
          bitrateKbps: kbps,
          targetBitrateKbps: this.telemetry.targetBitrateKbps,
          encodedFps: this.telemetry.encodedFps,
          droppedFrames: this.telemetry.droppedFrames,
          networkQuality: this.telemetry.networkQuality,
        });
        if (this.healthHistory.length > 120) {
          this.healthHistory.shift();
        }
      }
      this.sendHealth();
    }, 1000);
  }

  private stopTelemetryTicker(): void {
    if (this.tickTimer && this.telemetry.streamStatus === 'idle' && this.telemetry.recordingStatus === 'idle') {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
  }

  startBroadcast(
    title = 'Live Church Service',
    actorName = 'Operator',
    opts?: { hasAudio?: boolean }
  ): StreamHealthTelemetry {
    if (this.telemetry.streamStatus === 'live' || this.telemetry.streamStatus === 'starting') {
      return this.getHealth();
    }

    const preflight = runStudioPreflight();
    if (!preflight.ready) {
      const msg = preflight.issues[0]?.messageEn || 'Pre-flight check failed';
      this.telemetry.streamStatus = 'error';
      this.telemetry.lastError = msg;
      this.sendHealth();
      throw new Error(msg);
    }

    const settings = getEncoderSettings();
    const dests = getDecryptedEnabledDestinations();
    const sessionId = createBroadcastSession(
      title,
      dests.map((d) => ({ id: d.id, name: d.name, platform: d.platform }))
    );

    this.telemetry = {
      ...this.telemetry,
      streamStatus: 'starting',
      sessionId,
      startedAt: new Date().toISOString(),
      elapsedSec: 0,
      bitrateKbps: 0,
      targetBitrateKbps: settings.videoBitrateKbps,
      encodedFps: 0,
      targetFps: settings.fps,
      droppedFrames: 0,
      totalFrames: 0,
      bytesSent: 0,
      networkQuality: 'good',
      lastError: '',
      warnings: [],
      activeDestinations: dests.map((d) => ({
        id: d.id,
        name: d.name,
        platform: d.platform,
        status: 'connecting',
      })),
    };
    this.streamStartMs = Date.now();
    this.bytesWindow = 0;
    this.bitrateSamples = [];
    this.peakBitrate = 0;

    for (const d of dests) {
      updateDestinationRuntimeStatus(d.id, 'connecting', '');
    }

    this.archiveFilename = null;
    this.archiveAbsPath = null;
    if (settings.recordWhileStreaming) {
      const fname = `broadcast_archive_${Date.now()}.mp4`;
      const abs = resolveSafeStudioPath(getStudioRecordingsDir(), fname);
      if (abs) {
        this.archiveFilename = fname;
        this.archiveAbsPath = abs;
      }
    }

    const targets = dests.map((d) => ({
      id: d.id,
      name: d.name,
      platform: d.platform,
      url: buildFullRtmpTarget(d.rtmp_url, d.stream_key),
    }));

    const args = buildFfmpegRtmpArgs({
      settings,
      targets,
      archiveMp4Path: this.archiveAbsPath,
      ensureSilentAudioFallback: opts?.hasAudio === false,
    });

    let fatalRtmpError = '';
    const failedDestIds = new Set<number>();
    const proc = spawn('ffmpeg', args);
    this.ffmpegProc = proc;

    proc.stdin.on('error', (err) => {
      const msg = (err as NodeJS.ErrnoException).code === 'EPIPE'
        ? 'FFmpeg input pipe closed unexpectedly (destination may have rejected connection).'
        : `FFmpeg stdin error: ${err.message}`;
      if (!this.telemetry.warnings.includes(msg)) {
        this.telemetry.warnings = [...this.telemetry.warnings.slice(-4), msg];
      }
    });

    proc.on('error', (err) => {
      fatalRtmpError = `Failed to launch FFmpeg process: ${err.message}`;
      this.telemetry.streamStatus = 'error';
      this.telemetry.lastError = fatalRtmpError;
      this.telemetry.networkQuality = 'offline';
      this.telemetry.activeDestinations = [];
      for (const d of dests) {
        updateDestinationRuntimeStatus(d.id, 'error', fatalRtmpError);
      }
      this.sendHealth();
      this.stopTelemetryTicker();
    });

    proc.stderr.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf8');
      const frameMatch = text.match(/frame=\s*(\d+)/);
      const fpsMatch = text.match(/fps=\s*([\d.]+)/);
      const dropMatch = text.match(/drop=\s*(\d+)/);
      if (frameMatch) {
        const frames = Number(frameMatch[1]) || 0;
        this.telemetry.totalFrames = Math.max(this.telemetry.totalFrames, frames);
        if (frames > 0 && this.telemetry.streamStatus === 'starting' && failedDestIds.size < dests.length) {
          this.telemetry.streamStatus = 'live';
          for (const d of dests) {
            if (!failedDestIds.has(d.id)) {
              updateDestinationRuntimeStatus(d.id, 'live', '');
            }
          }
          this.telemetry.activeDestinations = dests.map((d) => ({
            id: d.id,
            name: d.name,
            platform: d.platform,
            status: failedDestIds.has(d.id) ? 'error' : 'live',
          }));
        }
      }
      if (fpsMatch) this.telemetry.encodedFps = Number(fpsMatch[1]) || this.telemetry.encodedFps;
      if (dropMatch) this.telemetry.droppedFrames = Number(dropMatch[1]) || this.telemetry.droppedFrames;

      if (/error|failed|connection refused|timed out|broken pipe|403|404|unauthorized|cannot open connection|slave .* failed/i.test(text)) {
        const sanitized = text.replace(/rtmps?:\/\/[^\s|]+/gi, '[RTMP_TARGET_REDACTED]').trim().slice(0, 220);
        if (sanitized && !this.telemetry.warnings.includes(sanitized)) {
          this.telemetry.warnings = [...this.telemetry.warnings.slice(-4), sanitized];
        }
        if (/connection refused|cannot open connection|failed to connect|unauthorized|403|404|slave .* failed|broken pipe/i.test(text)) {
          for (const t of targets) {
            if (text.includes(t.url) || targets.length === 1) {
              failedDestIds.add(t.id);
              updateDestinationRuntimeStatus(t.id, 'error', sanitized.slice(0, 140));
            }
          }
          if (failedDestIds.size >= dests.length || targets.length === 1) {
            fatalRtmpError = sanitized;
          }
        }
      }
    });

    proc.on('close', (code) => {
      const wasActive = this.telemetry.streamStatus === 'live' || this.telemetry.streamStatus === 'starting';
      this.ffmpegProc = null;
      const dur = this.streamStartMs ? Math.floor((Date.now() - this.streamStartMs) / 1000) : 0;
      const avgBitrate =
        this.bitrateSamples.length > 0
          ? Math.round(this.bitrateSamples.reduce((a, b) => a + b, 0) / this.bitrateSamples.length)
          : 0;

      let recordingId: number | null = null;
      if (this.archiveAbsPath && this.archiveFilename && fs.existsSync(this.archiveAbsPath)) {
        const st = fs.statSync(this.archiveAbsPath);
        if (st.size > 1024) {
          const rec = createRecordingRecord({
            title: `${title} (Stream Archive)`,
            filename: this.archiveFilename,
            format: 'mp4',
            file_path: this.archiveAbsPath,
            file_size: st.size,
            duration_sec: dur,
            resolution: settings.resolution,
            fps: settings.fps,
            source_mode: 'stream_archive',
            session_id: sessionId,
          });
          recordingId = rec.id;
        }
      }

      const rtmpFailed = Boolean(fatalRtmpError) || (code !== 0 && wasActive);
      const finalStatus = rtmpFailed ? 'failed' : 'stopped';
      finalizeBroadcastSession(sessionId, {
        durationSec: dur,
        peakBitrateKbps: this.peakBitrate,
        avgBitrateKbps: avgBitrate,
        droppedFrames: this.telemetry.droppedFrames,
        status: finalStatus,
        recordingId,
        notes: rtmpFailed
          ? (fatalRtmpError || `FFmpeg exited with code ${code}`)
          : '',
      });

      for (const d of dests) {
        updateDestinationRuntimeStatus(
          d.id,
          finalStatus === 'failed' || failedDestIds.has(d.id) ? 'error' : 'idle',
          finalStatus === 'failed' || failedDestIds.has(d.id) ? (fatalRtmpError || 'Stream process ended unexpectedly') : ''
        );
      }

      this.telemetry.streamStatus = finalStatus === 'failed' && wasActive ? 'error' : 'idle';
      this.telemetry.networkQuality = 'offline';
      this.telemetry.activeDestinations = [];
      if (finalStatus === 'failed' && wasActive && !this.telemetry.lastError) {
        this.telemetry.lastError =
          fatalRtmpError ||
          this.telemetry.warnings[this.telemetry.warnings.length - 1] ||
          `Stream terminated (exit code ${code})`;
      }
      this.sendHealth();
      this.stopTelemetryTicker();
    });

    recordStudioAudit('operator', actorName, 'BROADCAST_STARTED', `Session #${sessionId} (${dests.length} targets, audio=${opts?.hasAudio !== false})`);
    this.startTelemetryTicker();
    this.sendHealth();
    return this.getHealth();
  }

  ingestMediaChunk(chunk: Buffer): void {
    this.bytesWindow += chunk.length;
    this.telemetry.bytesSent += chunk.length;
    if (this.ffmpegProc && !this.ffmpegProc.stdin.destroyed && this.ffmpegProc.stdin.writable) {
      try {
        this.ffmpegProc.stdin.write(chunk);
      } catch {
        // ignore write race on shutdown
      }
    }
    if (this.activeRecordingStream && !this.activeRecordingStream.destroyed && this.activeRecordingStream.writable) {
      try {
        this.activeRecordingStream.write(chunk);
      } catch {
        // ignore
      }
    }
  }

  stopBroadcast(actorName = 'Operator'): StreamHealthTelemetry {
    if (this.telemetry.streamStatus === 'idle') {
      return this.getHealth();
    }
    this.telemetry.streamStatus = 'stopping';
    this.sendHealth();

    if (this.ffmpegProc) {
      const proc = this.ffmpegProc;
      try {
        proc.stdin.end();
      } catch {
        // ignore
      }
      setTimeout(() => {
        if (this.ffmpegProc === proc) {
          try {
            proc.kill('SIGTERM');
          } catch {
            // ignore
          }
        }
      }, 1200);
    } else {
      this.telemetry.streamStatus = 'idle';
      this.telemetry.networkQuality = 'offline';
      this.sendHealth();
    }
    recordStudioAudit('operator', actorName, 'BROADCAST_STOPPED', 'Broadcast stopped by operator');
    return this.getHealth();
  }

  // --- Local Recording (Server-Backed File Persistence) ---
  startLocalRecording(title = 'Church Service Recording', actorName = 'Operator'): StreamHealthTelemetry {
    if (this.telemetry.recordingStatus === 'recording') {
      return this.getHealth();
    }
    const settings = getEncoderSettings();
    const fname = `recording_${Date.now()}.webm`;
    const absPath = resolveSafeStudioPath(getStudioRecordingsDir(), fname);
    if (!absPath) throw new Error('Unable to resolve recording storage path');

    this.activeRecordingStream = fs.createWriteStream(absPath);
    this.activeRecordingMeta = {
      title: title.trim() || 'Church Service Recording',
      filename: fname,
      absPath,
      startedAtMs: Date.now(),
      resolution: settings.resolution,
      fps: settings.fps,
    };
    this.telemetry.recordingStatus = 'recording';
    this.telemetry.recordingStartedAt = new Date().toISOString();
    this.telemetry.recordingElapsedSec = 0;
    recordStudioAudit('operator', actorName, 'RECORDING_STARTED', fname);
    this.startTelemetryTicker();
    this.sendHealth();
    return this.getHealth();
  }

  async stopLocalRecording(actorName = 'Operator'): Promise<{
    health: StreamHealthTelemetry;
    recording: ReturnType<typeof createRecordingRecord> | null;
  }> {
    if (this.telemetry.recordingStatus !== 'recording' || !this.activeRecordingMeta) {
      return { health: this.getHealth(), recording: null };
    }
    this.telemetry.recordingStatus = 'stopping';
    const meta = this.activeRecordingMeta;
    const stream = this.activeRecordingStream;
    this.activeRecordingMeta = null;
    this.activeRecordingStream = null;

    if (stream) {
      await new Promise<void>((resolve) => {
        stream.end(() => resolve());
      });
    }

    const durationSec = Math.max(1, Math.round((Date.now() - meta.startedAtMs) / 1000));
    let created: ReturnType<typeof createRecordingRecord> | null = null;
    if (fs.existsSync(meta.absPath)) {
      const size = fs.statSync(meta.absPath).size;
      if (size > 0) {
        created = createRecordingRecord({
          title: meta.title,
          filename: meta.filename,
          format: 'webm',
          file_path: meta.absPath,
          file_size: size,
          duration_sec: durationSec,
          resolution: meta.resolution,
          fps: meta.fps,
          source_mode: 'local_capture',
          session_id: this.telemetry.sessionId,
        });
      } else {
        try {
          fs.unlinkSync(meta.absPath);
        } catch {
          // ignore empty file cleanup
        }
      }
    }

    this.telemetry.recordingStatus = 'idle';
    this.telemetry.recordingElapsedSec = 0;
    this.telemetry.recordingStartedAt = null;
    recordStudioAudit('operator', actorName, 'RECORDING_STOPPED', created ? created.filename : 'empty');
    this.sendHealth();
    this.stopTelemetryTicker();
    return { health: this.getHealth(), recording: created };
  }

  async transcodeWebmToMp4(
    inputWebmPath: string,
    outputMp4Path: string,
    opts?: { videoBitrateKbps?: number; audioBitrateKbps?: number }
  ): Promise<boolean> {
    const ff = detectFfmpeg();
    if (!ff.available) return false;
    const vBitrate = `${Math.max(800, Math.min(14000, opts?.videoBitrateKbps || 3500))}k`;
    const aBitrate = `${Math.max(96, Math.min(256, opts?.audioBitrateKbps || 128))}k`;
    return new Promise<boolean>((resolve) => {
      const proc = spawn('ffmpeg', [
        '-y',
        '-hide_banner',
        '-loglevel',
        'error',
        '-i',
        inputWebmPath,
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-pix_fmt',
        'yuv420p',
        '-b:v',
        vBitrate,
        '-c:a',
        'aac',
        '-b:a',
        aBitrate,
        '-movflags',
        '+faststart',
        outputMp4Path,
      ]);
      proc.on('error', () => resolve(false));
      proc.on('close', (code) => {
        if (code === 0 && fs.existsSync(outputMp4Path) && fs.statSync(outputMp4Path).size > 256) {
          resolve(true);
        } else {
          try {
            if (fs.existsSync(outputMp4Path)) fs.unlinkSync(outputMp4Path);
          } catch {
            // ignore cleanup error
          }
          resolve(false);
        }
      });
    });
  }

  async saveUploadedRecordingFile(params: {
    tempPath: string;
    title: string;
    durationSec: number;
    format?: 'webm' | 'mp4' | StudioRecordingFormat;
    resolution?: StudioEncoderSettings['resolution'];
    fps?: StudioEncoderSettings['fps'];
    filenamePrefix?: string;
  }): Promise<BroadcastRecording> {
    const recSettings = getRecordingSettings();
    const encSettings = getEncoderSettings();
    const prefix = sanitizeRecordingFilenamePrefix(params.filenamePrefix || recSettings.filenamePrefix);
    const stamp = Date.now();
    const wantMp4 = params.format === 'mp4_server' || params.format === 'mp4';

    const webmFilename = `${prefix}_${stamp}.webm`;
    const webmAbs = resolveSafeStudioPath(getStudioRecordingsDir(), webmFilename);
    if (!webmAbs) throw new Error('Invalid recording destination');

    fs.copyFileSync(params.tempPath, webmAbs);
    try {
      fs.unlinkSync(params.tempPath);
    } catch {
      // ignore temp cleanup
    }

    let finalPath = webmAbs;
    let finalFilename = webmFilename;
    let finalFormat: 'webm' | 'mp4' = 'webm';

    if (wantMp4) {
      const mp4Filename = `${prefix}_${stamp}.mp4`;
      const mp4Abs = resolveSafeStudioPath(getStudioRecordingsDir(), mp4Filename);
      if (mp4Abs) {
        const ok = await this.transcodeWebmToMp4(webmAbs, mp4Abs, {
          videoBitrateKbps: recSettings.videoBitrateKbps,
          audioBitrateKbps: recSettings.audioBitrateKbps,
        });
        if (ok) {
          try {
            fs.unlinkSync(webmAbs);
          } catch {
            // ignore
          }
          finalPath = mp4Abs;
          finalFilename = mp4Filename;
          finalFormat = 'mp4';
        }
      }
    }

    const stat = fs.statSync(finalPath);
    return createRecordingRecord({
      title: params.title.trim() || `Church Recording ${new Date().toLocaleDateString()}`,
      filename: finalFilename,
      format: finalFormat,
      file_path: finalPath,
      file_size: stat.size,
      duration_sec: Math.max(1, Math.round(params.durationSec || 1)),
      resolution: params.resolution || recSettings.resolution || encSettings.resolution,
      fps: params.fps || recSettings.fps || encSettings.fps,
      source_mode: 'local_capture',
      status: 'completed',
      session_id: this.telemetry.sessionId,
    });
  }

  async finalizeChunkedRecording(params: {
    uploadId: string;
    title: string;
    durationSec: number;
    format?: StudioRecordingFormat;
    resolution?: StudioEncoderSettings['resolution'];
    fps?: StudioEncoderSettings['fps'];
    filenamePrefix?: string;
    recovered?: boolean;
  }): Promise<BroadcastRecording> {
    const safeId = resolveSafeUploadId(params.uploadId);
    if (!safeId) throw new Error('Invalid uploadId');
    const chunkDir = path.join(getStudioRecordingChunksDir(), safeId);
    if (!fs.existsSync(chunkDir)) throw new Error('No uploaded chunks found for this recording session');

    const partFiles = fs
      .readdirSync(chunkDir)
      .filter((f) => f.endsWith('.part'))
      .sort((a, b) => a.localeCompare(b));
    if (partFiles.length === 0) throw new Error('Recording chunk directory is empty');

    const recSettings = getRecordingSettings();
    const prefix = sanitizeRecordingFilenamePrefix(params.filenamePrefix || recSettings.filenamePrefix);
    const stamp = Date.now();
    const webmName = `${prefix}_${stamp}.webm`;
    const webmAbs = resolveSafeStudioPath(getStudioRecordingsDir(), webmName);
    if (!webmAbs) throw new Error('Unable to resolve recording target path');

    const ws = fs.createWriteStream(webmAbs);
    await new Promise<void>((resolve, reject) => {
      ws.on('error', reject);
      ws.on('finish', resolve);
      for (const file of partFiles) {
        const buf = fs.readFileSync(path.join(chunkDir, file));
        ws.write(buf);
      }
      ws.end();
    });

    try {
      fs.rmSync(chunkDir, { recursive: true, force: true });
    } catch {
      // ignore chunk cleanup
    }

    let finalPath = webmAbs;
    let finalFilename = webmName;
    let finalFormat: 'webm' | 'mp4' = 'webm';

    if (params.format === 'mp4_server') {
      const mp4Name = `${prefix}_${stamp}.mp4`;
      const mp4Abs = resolveSafeStudioPath(getStudioRecordingsDir(), mp4Name);
      if (mp4Abs) {
        const ok = await this.transcodeWebmToMp4(webmAbs, mp4Abs, {
          videoBitrateKbps: recSettings.videoBitrateKbps,
          audioBitrateKbps: recSettings.audioBitrateKbps,
        });
        if (ok) {
          try {
            fs.unlinkSync(webmAbs);
          } catch {
            // ignore
          }
          finalPath = mp4Abs;
          finalFilename = mp4Name;
          finalFormat = 'mp4';
        }
      }
    }

    const stat = fs.statSync(finalPath);
    if (stat.size <= 0) {
      try {
        fs.unlinkSync(finalPath);
      } catch {
        // ignore
      }
      throw new Error('Assembled recording file is empty');
    }

    return createRecordingRecord({
      title: params.title.trim() || `Church Recording ${new Date().toLocaleDateString()}`,
      filename: finalFilename,
      format: finalFormat,
      file_path: finalPath,
      file_size: stat.size,
      duration_sec: Math.max(1, Math.round(params.durationSec || 1)),
      resolution: params.resolution || recSettings.resolution,
      fps: params.fps || recSettings.fps,
      source_mode: 'local_capture',
      status: params.recovered ? 'recovered' : 'completed',
      session_id: this.telemetry.sessionId,
    });
  }
}

export const studioBroadcastEngine = new StudioBroadcastEngine();
