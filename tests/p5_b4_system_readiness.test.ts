// © 2026 Jonathan. All Rights Reserved.
import './helpers/isolatedDbSetup';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import {
  getSystemHealthDiagnostics,
  getSystemPreflightReport,
  inspectBackupsReadOnly,
  type PreflightDependencyOverrides,
} from '../server/reliabilityService';
import { getDb } from '../server/db';
import crypto from 'node:crypto';
import type { SystemHealthDiagnostics } from '../src/shared/productionOsTypes';

const ALL_STATUSES = ['READY', 'READY_WITH_LIMITATIONS', 'NOT_AVAILABLE', 'NOT_VERIFIED', 'DEGRADED', 'ERROR'];

function makeHealth(overrides?: Partial<SystemHealthDiagnostics>): SystemHealthDiagnostics {
  return {
    status: 'healthy',
    timestamp: new Date().toISOString(),
    uptimeSec: 120,
    nodeVersion: process.version,
    platform: 'linux-x64',
    cpuCount: 4,
    loadAvg1m: 0.2,
    memory: { rssMb: 120, heapUsedMb: 60, heapTotalMb: 90, systemTotalMb: 8192, systemFreeMb: 4096, usedPct: 50 },
    eventLoopLagMs: 1.2,
    database: { integrity: 'ok', tableCount: 117, sizeBytes: 1024000, journalMode: 'wal' },
    disk: { freeMb: 4096, totalMb: 20480 },
    ffmpeg: { available: true, version: '6.1' },
    wsClients: { broadcastClients: 0 },
    gpuTelemetry: { available: false, note: 'unavailable' },
    backupCount: 1,
    recentErrorCount: 0,
    ...overrides,
  };
}

function makeReadyDeps(overrides?: Partial<PreflightDependencyOverrides>): PreflightDependencyOverrides {
  return {
    health: makeHealth(),
    referenceDb: { ok: true, enabled: true, mode: 'reference_db', checksumVerified: true },
    localAi: { deterministicNluReady: true, localLlmReady: true, models: [{ status: 'ready' }] },
    audioMixer: { engineInstalled: true, deviceVerified: true, deviceReachable: true },
    mediaHealth: { missingFilesCount: 0 },
    backups: {
      totalFiles: 1,
      verifiedCount: 1,
      unverifiedCount: 0,
      corruptCount: 0,
      verifiedReferenceBackupPresent: true,
      noteAr: 'نسخة محققة بالبصمة.',
      noteEn: 'Verified backup present.',
    },
    streaming: { ffmpegAvailable: true, enabledDestinations: 1, hasConfigErrors: false, networkVerified: true },
    cloudSql: { active: true, healthy: true, configured: true },
    objectStorage: { configured: true, reachable: true },
    connect: { available: true, publicationsCount: 2, publicReachable: true },
    multiRoom: { available: true, roomsCount: 2, verifiedHeartbeat: true },
    asr: {
      available: true,
      configured: true,
      serverEngine: 'gemini_transcribe',
      offlineReady: true,
      honestStatusAr: 'جاهز محلياً.',
      honestStatusEn: 'Ready locally.',
    },
    ...overrides,
  };
}

test('P5-B4: Live preflight returns valid 6-status evidence-based report without leaking secrets or paths', async () => {
  const report = await getSystemPreflightReport();
  assert.ok(ALL_STATUSES.includes(report.overallStatus));
  assert.ok(report.subsystems.length >= 10);
  assert.ok(report.diagnostics);

  const ids = new Set(report.subsystems.map((s) => s.id));
  for (const requiredId of [
    'sqlite_db',
    'reference_bible_db',
    'local_ai',
    'audio_mixer',
    'media_storage',
    'backups_snapshots',
    'streaming_engine',
    'cloud_sql',
    'object_storage',
    'churchly_connect',
    'multi_room_sync',
    'asr_transcription',
  ]) {
    assert.ok(ids.has(requiredId), `Missing subsystem "${requiredId}"`);
  }

  for (const sub of report.subsystems) {
    assert.ok(ALL_STATUSES.includes(sub.status));
    assert.ok(['direct', 'inferred', 'unavailable'].includes(sub.evidenceSource));
    assert.equal(/C:\\|\/var\/|\/home\/|api_key|secret|token/i.test(sub.guidanceEn), false);
    assert.ok(sub.guidanceAr.length > 5 && sub.guidanceEn.length > 5);
  }

  // Audio device path must never be falsely reported as verified READY without hardware evidence.
  const audio = report.subsystems.find((s) => s.id === 'audio_mixer')!;
  assert.equal(audio.status, 'NOT_VERIFIED');
  assert.equal(audio.tested, false);
});

test('P5-B4: Covers all 6 readiness states and honest AR/EN summaries', async () => {
  // 1. READY
  const ready = await getSystemPreflightReport({ deps: makeReadyDeps() });
  assert.equal(ready.overallStatus, 'READY');
  assert.match(ready.summaryEn, /passed verification|ready/i);

  // 2. READY_WITH_LIMITATIONS (local model missing generative LLM; optional cloud unavailable)
  const limited = await getSystemPreflightReport({
    deps: makeReadyDeps({
      localAi: { deterministicNluReady: true, localLlmReady: false, models: [] },
      objectStorage: { configured: false, reachable: false },
      cloudSql: { active: false, configured: false },
    }),
  });
  assert.equal(limited.overallStatus, 'READY_WITH_LIMITATIONS');
  assert.equal(limited.subsystems.find((s) => s.id === 'local_ai')?.status, 'READY_WITH_LIMITATIONS');
  assert.equal(limited.subsystems.find((s) => s.id === 'object_storage')?.status, 'NOT_AVAILABLE');

  // 3. NOT_VERIFIED (unverified audio device & multi-room)
  const unverified = await getSystemPreflightReport({
    deps: makeReadyDeps({
      audioMixer: { engineInstalled: true, deviceVerified: false, deviceReachable: false },
      multiRoom: { available: true, roomsCount: 1, verifiedHeartbeat: false },
    }),
  });
  assert.equal(unverified.overallStatus, 'NOT_VERIFIED');
  assert.equal(unverified.subsystems.find((s) => s.id === 'audio_mixer')?.status, 'NOT_VERIFIED');
  assert.equal(unverified.subsystems.find((s) => s.id === 'multi_room_sync')?.status, 'NOT_VERIFIED');

  // 4. NOT_AVAILABLE (Connect unavailable)
  const notAvail = await getSystemPreflightReport({
    deps: makeReadyDeps({
      connect: { available: false },
    }),
  });
  assert.equal(notAvail.overallStatus, 'NOT_AVAILABLE');
  assert.equal(notAvail.subsystems.find((s) => s.id === 'churchly_connect')?.status, 'NOT_AVAILABLE');

  // 5. DEGRADED (local model load failure + streaming config error)
  const degraded = await getSystemPreflightReport({
    deps: makeReadyDeps({
      localAi: { deterministicNluReady: true, localLlmReady: false, models: [{ status: 'load_failed' }] },
      streaming: { ffmpegAvailable: true, enabledDestinations: 1, hasConfigErrors: true },
    }),
  });
  assert.equal(degraded.overallStatus, 'DEGRADED');
  assert.equal(degraded.subsystems.find((s) => s.id === 'local_ai')?.status, 'DEGRADED');
  assert.equal(degraded.subsystems.find((s) => s.id === 'streaming_engine')?.status, 'DEGRADED');

  // 6. ERROR (missing reference DB + corrupt backup checksum) — summary MUST communicate actual error in AR & EN!
  const errored = await getSystemPreflightReport({
    deps: makeReadyDeps({
      referenceDb: { ok: false, enabled: true, mode: 'error', checksumVerified: false, error: 'missing' },
      backups: {
        totalFiles: 1,
        verifiedCount: 0,
        unverifiedCount: 0,
        corruptCount: 1,
        verifiedReferenceBackupPresent: false,
        noteAr: 'فشل التحقق من بصمة النسخة الاحتياطية.',
        noteEn: 'Backup checksum validation failed.',
      },
    }),
  });
  assert.equal(errored.overallStatus, 'ERROR');
  assert.equal(errored.subsystems.find((s) => s.id === 'reference_bible_db')?.status, 'ERROR');
  assert.equal(errored.subsystems.find((s) => s.id === 'backups_snapshots')?.status, 'ERROR');
  assert.match(errored.summaryEn, /critical errors|not ready/i);
  assert.equal(/minor limitations/i.test(errored.summaryEn), false);
  assert.match(errored.summaryAr, /أخطاء حرجة|لا يُعد النظام جاهزاً/);
  assert.equal(/المحددات الاختيارية/.test(errored.summaryAr), false);
});

test('P5-B4: Missing backup, missing FFmpeg, and existingHealth reuse behave honestly', async () => {
  const health = makeHealth({ ffmpeg: { available: false, version: '' }, backupCount: 0 });
  const report = await getSystemPreflightReport({
    existingHealth: health,
    deps: makeReadyDeps({
      health,
      backups: {
        totalFiles: 0,
        verifiedCount: 0,
        unverifiedCount: 0,
        corruptCount: 0,
        verifiedReferenceBackupPresent: false,
        noteAr: 'لا توجد نسخ احتياطية.',
        noteEn: 'No backups found.',
      },
      streaming: { ffmpegAvailable: false, enabledDestinations: 0, hasConfigErrors: false },
    }),
  });
  assert.equal(report.subsystems.find((s) => s.id === 'backups_snapshots')?.status, 'NOT_AVAILABLE');
  assert.equal(report.subsystems.find((s) => s.id === 'backups_snapshots')?.operational, false);
  assert.equal(report.subsystems.find((s) => s.id === 'streaming_engine')?.status, 'NOT_AVAILABLE');
  assert.equal(report.subsystems.find((s) => s.id === 'streaming_engine')?.installed, false);
  assert.equal(report.diagnostics, health);
});

test('P5-B4: StudioSystemReliabilityPanel surfaces errors, avoids duplicate /api/system/health fetch, and removes hardcoded success color', () => {
  const src = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/studio/StudioSystemReliabilityPanel.tsx'),
    'utf8'
  );
  assert.equal(src.includes("fetch('/api/system/health'"), false);
  assert.ok(src.includes('preflight-error-banner'));
  assert.ok(src.includes('AbortController'));
  assert.ok(src.includes('integrityColor'));
  assert.ok(src.includes('Failed to load transcription capabilities.'));
  assert.ok(src.includes('Failed to check offline translation readiness.'));
  assert.equal(src.includes('text-[var(--semantic-success)]">{diag.database.integrity.toUpperCase()}'), false);
});

test('P5-B4 Remediation: cloud_sql incomplete schema, missing ASR, truncated media scan, and undefined quick_check', async () => {
  // 1. Connected Cloud SQL with canonicalComplete === false MUST report DEGRADED (never READY).
  const incompleteCloud = await getSystemPreflightReport({
    deps: makeReadyDeps({
      cloudSql: { active: true, configured: true, healthy: true, canonicalComplete: false },
    }),
  });
  const cloudSub = incompleteCloud.subsystems.find((s) => s.id === 'cloud_sql')!;
  assert.equal(cloudSub.status, 'DEGRADED');
  assert.equal(cloudSub.operational, false);
  assert.match(cloudSub.guidanceEn, /incomplete/i);

  // 2. Missing ASR server config MUST report NOT_AVAILABLE with configured: false.
  const noAsr = await getSystemPreflightReport({
    deps: makeReadyDeps({
      asr: {
        available: false,
        configured: false,
        serverEngine: 'none',
        offlineReady: false,
        honestStatusAr: 'لا يوجد محرك تفريغ صوتي سحابي نشط.',
        honestStatusEn: 'No server-side ASR credential is active.',
      },
    }),
  });
  const asrSub = noAsr.subsystems.find((s) => s.id === 'asr_transcription')!;
  assert.equal(asrSub.status, 'NOT_AVAILABLE');
  assert.equal(asrSub.configured, false);
  assert.equal(asrSub.operational, false);

  // 3. Truncated media scan MUST report partial scan explicitly (never claim all files were scanned).
  const truncMedia = await getSystemPreflightReport({
    deps: makeReadyDeps({
      mediaHealth: { missingFilesCount: 0, truncated: true, scannedCount: 500 },
    }),
  });
  const mediaSub = truncMedia.subsystems.find((s) => s.id === 'media_storage')!;
  assert.equal(mediaSub.status, 'READY_WITH_LIMITATIONS');
  assert.equal(mediaSub.tested, false);
  assert.match(mediaSub.guidanceEn, /partial truncated scan/i);
  assert.match(mediaSub.guidanceAr, /فحص جزئي مقتطع/);

  // 4. Undefined PRAGMA quick_check result MUST become 'unknown', never 'ok'.
  const db = getDb();
  const origPrepare = db.prepare.bind(db);
  (db as unknown as { prepare: typeof db.prepare }).prepare = ((sql: string) => {
    if (/PRAGMA\s+quick_check/i.test(sql)) {
      return { get: () => undefined } as ReturnType<typeof db.prepare>;
    }
    return origPrepare(sql);
  }) as typeof db.prepare;
  try {
    const diag = await getSystemHealthDiagnostics(0);
    assert.equal(diag.database.integrity, 'unknown');
    assert.equal(diag.status, 'error');
  } finally {
    (db as unknown as { prepare: typeof db.prepare }).prepare = origPrepare;
  }
});

test('P5-B4 Remediation: inspectBackupsReadOnly distinguishes empty, structurally valid JSON, corrupt, and checksum-verified backups', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'churchly-preflight-bak-'));
  try {
    const manifestPath = path.join(tmpDir, 'manifest.json');
    const verifiedBytes = Buffer.from('VERIFIED_SQLITE_BYTES_SAMPLE', 'utf8');
    const expectedSha = crypto.createHash('sha256').update(verifiedBytes).digest('hex');
    fs.writeFileSync(manifestPath, JSON.stringify({ source_db_sha256: expectedSha }), 'utf8');

    // Empty dir
    const emptyDir = path.join(tmpDir, 'empty');
    fs.mkdirSync(emptyDir);
    assert.equal(inspectBackupsReadOnly({ backupDir: emptyDir, manifestPath }).totalFiles, 0);

    // Structurally valid JSON snapshot only (NOT checksum-verified!)
    const jsonOnlyDir = path.join(tmpDir, 'json_only');
    fs.mkdirSync(jsonOnlyDir);
    fs.writeFileSync(path.join(jsonOnlyDir, 'snap.churchly.json'), JSON.stringify({ format: 'churchly-backup-v1', data: {} }));
    const jsonRes = inspectBackupsReadOnly({ backupDir: jsonOnlyDir, manifestPath });
    assert.equal(jsonRes.structurallyValidCount, 1);
    assert.equal(jsonRes.verifiedCount, 0);
    assert.equal(jsonRes.unverifiedCount, 1);
    assert.equal(jsonRes.corruptCount, 0);
    assert.match(jsonRes.noteEn, /structurally valid only/i);

    // Corrupt JSON
    const corruptDir = path.join(tmpDir, 'corrupt');
    fs.mkdirSync(corruptDir);
    fs.writeFileSync(path.join(corruptDir, 'bad.churchly.json'), '{not-valid-json');
    const corruptRes = inspectBackupsReadOnly({ backupDir: corruptDir, manifestPath });
    assert.equal(corruptRes.corruptCount, 1);

    // Wrong checksum on canonical sqlite backup
    const badShaDir = path.join(tmpDir, 'bad_sha');
    fs.mkdirSync(badShaDir);
    fs.writeFileSync(path.join(badShaDir, 'churchly_full_verified_2026-12-28.sqlite'), Buffer.from('TAMPERED', 'utf8'));
    const badShaRes = inspectBackupsReadOnly({ backupDir: badShaDir, manifestPath });
    assert.equal(badShaRes.corruptCount, 1);
    assert.equal(badShaRes.verifiedReferenceBackupPresent, false);

    // Matching checksum on canonical sqlite backup
    const goodDir = path.join(tmpDir, 'good');
    fs.mkdirSync(goodDir);
    fs.writeFileSync(path.join(goodDir, 'churchly_full_verified_2026-12-28.sqlite'), verifiedBytes);
    const goodRes = inspectBackupsReadOnly({ backupDir: goodDir, manifestPath });
    assert.equal(goodRes.verifiedCount, 1);
    assert.equal(goodRes.verifiedReferenceBackupPresent, true);
    assert.equal(goodRes.corruptCount, 0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
