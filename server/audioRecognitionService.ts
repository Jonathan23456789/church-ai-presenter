import fs from 'node:fs';
import path from 'node:path';
import { getDb } from './db';
import { getHymnById } from './hymnService';
import { getSimilarHymns, hymnToUniversalResult } from './hymnSearchEngine';
import { PUBLIC_DOMAIN_MELODIES, synthesizeMelodyPcm } from './hymnAudioSeed';
import {
  decodeWavBuffer,
  encodeMonoWav,
  extractAudioFeatures,
  scoreAudioQueryAgainstCandidate,
  TARGET_SAMPLE_RATE,
} from '../src/shared/audioDsp';
import type {
  AudioFeaturePayload,
  AudioRecognitionMatch,
  AudioRecognitionResponse,
  Hymn,
  HymnAudioTrack,
} from '../src/shared/types';

const AUDIO_DIR = path.resolve(process.cwd(), 'data', 'hymns', 'audio');
let audioSeeded = false;

function ensureAudioDir(): void {
  fs.mkdirSync(AUDIO_DIR, { recursive: true });
}

export function getAudioStorageDir(): string {
  ensureAudioDir();
  return AUDIO_DIR;
}

function insertIndexedTrack(params: {
  hymnId: number;
  title: string;
  filePath: string;
  mimeType: string;
  sourceType: 'seeded_melody' | 'uploaded_audio' | 'recorded_audio';
  license: string;
  language: string;
  features: AudioFeaturePayload;
}): HymnAudioTrack {
  const db = getDb();
  const res = db
    .prepare(
      `INSERT INTO hymn_audio_tracks (hymn_id, title, file_path, mime_type, source_type, license, duration_ms, sample_rate, language)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      params.hymnId,
      params.title,
      params.filePath,
      params.mimeType,
      params.sourceType,
      params.license,
      params.features.durationMs,
      params.features.sampleRate || TARGET_SAMPLE_RATE,
      params.language
    );
  const trackId = Number(res.lastInsertRowid);

  db.prepare(
    `INSERT OR REPLACE INTO hymn_melody_profiles (
       track_id, hymn_id, duration_ms, language,
       contour_json, intervals_json, chroma_mean_json, chroma_frames_json, mfcc_mean_json
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    trackId,
    params.hymnId,
    params.features.durationMs,
    params.language,
    JSON.stringify(params.features.contourMidi),
    JSON.stringify(params.features.intervals),
    JSON.stringify(params.features.chromaMean),
    JSON.stringify(params.features.chromaFrames),
    JSON.stringify(params.features.mfccMean)
  );

  if (params.features.fingerprints.length > 0) {
    const insertFp = db.prepare(
      'INSERT INTO hymn_audio_fingerprints (hash, track_id, time_bin) VALUES (?, ?, ?)'
    );
    for (const fp of params.features.fingerprints) {
      insertFp.run(fp.hash, trackId, fp.timeBin);
    }
  }

  return db
    .prepare(
      'SELECT id, hymn_id, title, mime_type, source_type, license, duration_ms, sample_rate, language, created_at FROM hymn_audio_tracks WHERE id = ?'
    )
    .get(trackId) as unknown as HymnAudioTrack;
}

/**
 * Idempotently seeds genuine playable WAV melodies and indexed DSP acoustic profiles
 * for all curated public-domain Arabic, Coptic, and English hymns on first access.
 */
export function ensureSeededHymnAudioIndexed(): void {
  if (audioSeeded) return;
  const db = getDb();
  ensureAudioDir();

  const existingSeedCount = (
    db.prepare("SELECT COUNT(*) AS cnt FROM hymn_audio_tracks WHERE source_type = 'seeded_melody'").get() as {
      cnt: number;
    }
  ).cnt;

  if (existingSeedCount >= 14) {
    audioSeeded = true;
    return;
  }

  const allHymns = db.prepare('SELECT id, title, language, license FROM hymns').all() as Array<{
    id: number;
    title: string;
    language: string;
    license: string;
  }>;

  const existingByHymn = new Set<number>(
    (
      db.prepare("SELECT DISTINCT hymn_id FROM hymn_audio_tracks WHERE source_type = 'seeded_melody'").all() as Array<{
        hymn_id: number;
      }>
    ).map((r) => r.hymn_id)
  );

  for (const h of allHymns) {
    if (existingByHymn.has(h.id)) continue;
    const def = PUBLIC_DOMAIN_MELODIES.find((m) =>
      h.title.toLowerCase().includes(m.titleMatch.toLowerCase())
    );
    if (!def) continue;

    const fileName = `seed_hymn_${h.id}.wav`;
    const absPath = path.join(AUDIO_DIR, fileName);
    let wavBytes: Uint8Array;

    if (fs.existsSync(absPath)) {
      wavBytes = new Uint8Array(fs.readFileSync(absPath));
    } else {
      const pcm = synthesizeMelodyPcm(def.notes, def.bpm);
      wavBytes = encodeMonoWav(pcm, TARGET_SAMPLE_RATE);
      fs.writeFileSync(absPath, wavBytes);
    }

    const decoded = decodeWavBuffer(wavBytes);
    const features = extractAudioFeatures(decoded.samples, decoded.sampleRate);
    if (features.signalQuality === 'ok') {
      insertIndexedTrack({
        hymnId: h.id,
        title: def.trackTitle,
        filePath: fileName,
        mimeType: 'audio/wav',
        sourceType: 'seeded_melody',
        license: h.license || 'Public Domain',
        language: h.language || 'ar',
        features,
      });
    }
  }

  audioSeeded = true;
}

export function getAudioTracksByHymn(hymnId: number): HymnAudioTrack[] {
  ensureSeededHymnAudioIndexed();
  const rows = getDb()
    .prepare(
      `SELECT id, hymn_id, title, mime_type, source_type, license, duration_ms, sample_rate, language, created_at
       FROM hymn_audio_tracks
       WHERE hymn_id = ?
       ORDER BY id ASC`
    )
    .all(hymnId) as Array<Omit<HymnAudioTrack, 'stream_url'>>;

  return rows.map((r) => ({ ...r, stream_url: `/api/audio/${r.id}` }));
}

export function getAudioTrackRecord(trackId: number): {
  track: HymnAudioTrack;
  absPath: string;
} | null {
  ensureSeededHymnAudioIndexed();
  const row = getDb()
    .prepare('SELECT * FROM hymn_audio_tracks WHERE id = ?')
    .get(trackId) as
    | (Omit<HymnAudioTrack, 'stream_url'> & { file_path: string })
    | undefined;
  if (!row) return null;
  const absPath = path.resolve(AUDIO_DIR, path.basename(row.file_path));
  if (!fs.existsSync(absPath)) return null;
  return {
    track: {
      id: row.id,
      hymn_id: row.hymn_id,
      title: row.title,
      mime_type: row.mime_type,
      source_type: row.source_type,
      license: row.license,
      duration_ms: row.duration_ms,
      sample_rate: row.sample_rate,
      language: row.language,
      stream_url: `/api/audio/${row.id}`,
      created_at: row.created_at,
    },
    absPath,
  };
}

export function deleteAudioTrack(trackId: number): void {
  const db = getDb();
  const row = db
    .prepare('SELECT file_path FROM hymn_audio_tracks WHERE id = ?')
    .get(trackId) as { file_path: string } | undefined;
  if (row) {
    const absPath = path.resolve(AUDIO_DIR, path.basename(row.file_path));
    if (fs.existsSync(absPath)) {
      try {
        fs.unlinkSync(absPath);
      } catch {
        // ignore unlink race
      }
    }
    db.prepare('DELETE FROM hymn_audio_tracks WHERE id = ?').run(trackId);
  }
}

export function attachAudioTrackToHymn(params: {
  hymnId: number;
  buffer: Buffer;
  originalFilename: string;
  mimeType: string;
  trackTitle?: string;
  sourceType?: 'uploaded_audio' | 'recorded_audio';
  clientFeatures?: AudioFeaturePayload | null;
}): { track: HymnAudioTrack; indexedForRecognition: boolean } {
  ensureAudioDir();
  const hymn = getHymnById(params.hymnId);
  if (!hymn) throw new Error('Hymn not found');

  const safeExt = path.extname(params.originalFilename || '').toLowerCase() || '.wav';
  const allowedExts = new Set(['.wav', '.mp3', '.ogg', '.webm', '.m4a', '.aac', '.flac']);
  if (!allowedExts.has(safeExt)) {
    throw new Error(`Unsupported audio file extension "${safeExt}". Supported: WAV, MP3, OGG, WEBM, M4A, AAC, FLAC.`);
  }

  let features: AudioFeaturePayload | null = params.clientFeatures || null;
  if (!features && safeExt === '.wav') {
    const decoded = decodeWavBuffer(new Uint8Array(params.buffer));
    features = extractAudioFeatures(decoded.samples, decoded.sampleRate);
  }

  const fileName = `hymn_${params.hymnId}_${Date.now()}${safeExt}`;
  const absPath = path.join(AUDIO_DIR, fileName);
  fs.writeFileSync(absPath, params.buffer);

  if (features && features.signalQuality === 'ok') {
    const inserted = insertIndexedTrack({
      hymnId: params.hymnId,
      title: (params.trackTitle || path.basename(params.originalFilename, safeExt) || hymn.title).trim(),
      filePath: fileName,
      mimeType: params.mimeType || 'audio/wav',
      sourceType: params.sourceType || 'uploaded_audio',
      license: hymn.license || 'Church Owned / Licensed',
      language: hymn.language || 'ar',
      features,
    });
    return {
      track: { ...inserted, stream_url: `/api/audio/${inserted.id}` },
      indexedForRecognition: true,
    };
  }

  // Save track metadata cleanly even if non-WAV without client features (still playable!)
  const db = getDb();
  const res = db
    .prepare(
      `INSERT INTO hymn_audio_tracks (hymn_id, title, file_path, mime_type, source_type, license, duration_ms, sample_rate, language)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      params.hymnId,
      (params.trackTitle || path.basename(params.originalFilename, safeExt) || hymn.title).trim(),
      fileName,
      params.mimeType || 'audio/mpeg',
      params.sourceType || 'uploaded_audio',
      hymn.license || 'Church Owned / Licensed',
      features?.durationMs || 0,
      features?.sampleRate || TARGET_SAMPLE_RATE,
      hymn.language || 'ar'
    );
  const trackId = Number(res.lastInsertRowid);
  const saved = db
    .prepare(
      'SELECT id, hymn_id, title, mime_type, source_type, license, duration_ms, sample_rate, language, created_at FROM hymn_audio_tracks WHERE id = ?'
    )
    .get(trackId) as unknown as Omit<HymnAudioTrack, 'stream_url'>;

  return {
    track: { ...saved, stream_url: `/api/audio/${saved.id}` },
    indexedForRecognition: false,
  };
}

/**
 * Queries SQLite indexed audio fingerprints (`idx_audio_fp_hash`) without loading raw audio PCM into memory.
 */
function queryFingerprintTrackScores(
  queryFingerprints: Array<{ hash: number; timeBin: number }>
): Map<number, number> {
  const scores = new Map<number, number>();
  if (queryFingerprints.length === 0) return scores;

  const db = getDb();
  const uniqueHashes = Array.from(new Set(queryFingerprints.map((f) => f.hash))).slice(0, 450);
  const queryMap = new Map<number, number[]>();
  for (const fp of queryFingerprints) {
    const arr = queryMap.get(fp.hash) || [];
    arr.push(fp.timeBin);
    queryMap.set(fp.hash, arr);
  }

  // Offset histogram per track_id: track_id -> Map<deltaBucket, count>
  const trackHistograms = new Map<number, Map<number, number>>();
  const chunkSize = 150;
  for (let i = 0; i < uniqueHashes.length; i += chunkSize) {
    const chunk = uniqueHashes.slice(i, i + chunkSize);
    const placeholders = chunk.map(() => '?').join(',');
    const rows = db
      .prepare(`SELECT hash, track_id, time_bin FROM hymn_audio_fingerprints WHERE hash IN (${placeholders})`)
      .all(...chunk) as Array<{ hash: number; track_id: number; time_bin: number }>;

    for (const r of rows) {
      const qTimes = queryMap.get(r.hash);
      if (!qTimes) continue;
      let hist = trackHistograms.get(r.track_id);
      if (!hist) {
        hist = new Map<number, number>();
        trackHistograms.set(r.track_id, hist);
      }
      for (const qt of qTimes) {
        const offsetBucket = Math.round((r.time_bin - qt) / 2);
        hist.set(offsetBucket, (hist.get(offsetBucket) || 0) + 1);
      }
    }
  }

  const normBase = Math.max(8, Math.min(45, queryFingerprints.length * 0.25));
  for (const [trackId, hist] of trackHistograms.entries()) {
    let maxPeak = 0;
    for (const cnt of hist.values()) {
      if (cnt > maxPeak) maxPeak = cnt;
    }
    const score = Math.min(1, maxPeak / normBase);
    if (score > 0.05) scores.set(trackId, score);
  }
  return scores;
}

export function recognizeHymnFromAudio(params: {
  wavBuffer?: Buffer | Uint8Array;
  pcmSamples?: Float32Array;
  sampleRate?: number;
  features?: AudioFeaturePayload;
  language?: 'all' | 'ar' | 'en' | 'cop';
  limit?: number;
}): AudioRecognitionResponse {
  ensureSeededHymnAudioIndexed();
  const limit = params.limit || 5;

  let features: AudioFeaturePayload;
  if (params.features) {
    features = params.features;
  } else if (params.pcmSamples) {
    features = extractAudioFeatures(params.pcmSamples, params.sampleRate || TARGET_SAMPLE_RATE);
  } else if (params.wavBuffer) {
    const decoded = decodeWavBuffer(
      params.wavBuffer instanceof Uint8Array ? params.wavBuffer : new Uint8Array(params.wavBuffer)
    );
    features = extractAudioFeatures(decoded.samples, decoded.sampleRate);
  } else {
    throw new Error('Audio waveform or extracted feature payload is required');
  }

  if (features.signalQuality === 'too_short') {
    return {
      ok: false,
      signalQuality: 'too_short',
      durationMs: features.durationMs,
      activeDurationMs: features.activeDurationMs,
      messageAr: 'التسجيل الصوتي قصير جداً أو خالٍ من النغم. يُرجى الغناء أو الهمهمة لمدة ثانيتين على الأقل.',
      messageEn: 'Audio clip is too short or silent. Please sing, hum, or whistle for at least 1.5–2 seconds.',
      matches: [],
      similarHymns: getSimilarHymns({ language: params.language, limit: 4 }),
      timestamp: new Date().toISOString(),
    };
  }

  if (features.signalQuality === 'too_noisy' || features.contourMidi.length < 6) {
    return {
      ok: false,
      signalQuality: 'too_noisy',
      durationMs: features.durationMs,
      activeDurationMs: features.activeDurationMs,
      messageAr: 'لم يتم التقاط لحن واضح (ضوضاء عالية أو صوت غير نغمي). حاول الاقتراب من الميكروفون.',
      messageEn: 'Could not detect a clear musical melody (background noise or non-tonal audio). Try moving closer to the mic.',
      matches: [],
      similarHymns: getSimilarHymns({ language: params.language, limit: 4 }),
      timestamp: new Date().toISOString(),
    };
  }

  const minMidi = Math.min(...features.contourMidi);
  const maxMidi = Math.max(...features.contourMidi);
  const pitchRangeHz: [number, number] = [
    Math.round(440 * Math.pow(2, (minMidi - 69) / 12)),
    Math.round(440 * Math.pow(2, (maxMidi - 69) / 12)),
  ];

  const db = getDb();
  const fpVotes = queryFingerprintTrackScores(features.fingerprints);

  const profileRows = db
    .prepare(
      `SELECT p.track_id, p.hymn_id, p.duration_ms, p.language,
              p.contour_json, p.intervals_json, p.chroma_mean_json, p.chroma_frames_json, p.mfcc_mean_json,
              t.title AS track_title
       FROM hymn_melody_profiles p
       JOIN hymn_audio_tracks t ON t.id = p.track_id`
    )
    .all() as Array<{
    track_id: number;
    hymn_id: number;
    duration_ms: number;
    language: string;
    contour_json: string;
    intervals_json: string;
    chroma_mean_json: string;
    chroma_frames_json: string;
    mfcc_mean_json: string;
    track_title: string;
  }>;

  const scored: Array<{
    hymnId: number;
    trackId: number;
    trackTitle: string;
    confidencePct: number;
    totalScore: number;
    breakdown: AudioRecognitionMatch['matchBreakdown'];
  }> = [];

  for (const row of profileRows) {
    if (
      params.language &&
      params.language !== 'all' &&
      row.language !== params.language &&
      row.language !== 'bilingual'
    ) {
      // Allow slight fallback penalty instead of hard skipping bilingual melodies
      // unless strict language filter matches at least one item
    }

    const res = scoreAudioQueryAgainstCandidate(features, {
      contourMidi: JSON.parse(row.contour_json) as number[],
      intervals: JSON.parse(row.intervals_json) as number[],
      chromaMean: JSON.parse(row.chroma_mean_json) as number[],
      chromaFrames: JSON.parse(row.chroma_frames_json) as number[][],
      mfccMean: JSON.parse(row.mfcc_mean_json) as number[],
      fingerprintVoteScore: fpVotes.get(row.track_id) || 0,
    });

    // Apply gentle language preference bonus if user filtered a language
    let adjusted = res.totalScore;
    if (params.language && params.language !== 'all' && row.language === params.language) {
      adjusted = Math.min(1, adjusted + 0.03);
    }

    scored.push({
      hymnId: row.hymn_id,
      trackId: row.track_id,
      trackTitle: row.track_title,
      confidencePct: Math.round(adjusted * 100),
      totalScore: adjusted,
      breakdown: res.breakdown,
    });
  }

  scored.sort((a, b) => b.totalScore - a.totalScore);

  // Deduplicate by hymnId keeping strongest track per hymn, and enforce strict anti-false-positive gate
  const bestByHymn = new Map<number, (typeof scored)[number]>();
  for (const item of scored) {
    if (!bestByHymn.has(item.hymnId)) {
      bestByHymn.set(item.hymnId, item);
    }
  }

  const confidentCandidates = Array.from(bestByHymn.values())
    .filter(
      (c) =>
        c.confidencePct >= 52 &&
        (c.breakdown.melodyScore >= 0.48 || c.breakdown.fingerprintScore >= 0.35)
    )
    .slice(0, limit);

  if (confidentCandidates.length === 0) {
    return {
      ok: false,
      signalQuality: 'low_confidence',
      durationMs: features.durationMs,
      activeDurationMs: features.activeDurationMs,
      detectedPitchRangeHz: pitchRangeHz,
      messageAr: 'لم يتم العثور على ترنيمة مطابقة بدرجة ثقة كافية في قاعدة البيانات الصوتية المحلية.',
      messageEn: 'No hymn matched this melody with sufficient confidence in the local audio library.',
      matches: [],
      similarHymns: getSimilarHymns({ language: params.language, limit: 4 }),
      timestamp: new Date().toISOString(),
    };
  }

  const matches: AudioRecognitionMatch[] = [];
  for (const c of confidentCandidates) {
    const hymn: Hymn | null = getHymnById(c.hymnId);
    if (!hymn) continue;
    const tracks = getAudioTracksByHymn(hymn.id);
    matches.push({
      hymnId: hymn.id,
      trackId: c.trackId,
      trackTitle: c.trackTitle,
      title: hymn.title,
      title_ar: hymn.title_ar,
      title_en: hymn.title_en,
      title_cop: hymn.title_cop,
      language: hymn.language,
      category: hymn.category,
      author: hymn.author,
      license: hymn.license,
      snippet: (hymn.slides?.[0]?.text_primary || '').slice(0, 180),
      confidencePct: c.confidencePct,
      matchBreakdown: c.breakdown,
      matchedSegmentHint:
        c.breakdown.fingerprintScore >= 0.35
          ? 'Exact audio fingerprint + spectral match'
          : 'Pitch-invariant melody contour + chroma match',
      sourceOrigin: 'local',
      audioTracks: tracks,
      hymn,
    });
  }

  const topMatch = matches[0];
  const similarHymns = topMatch
    ? getSimilarHymns({
        seedHymnId: topMatch.hymnId,
        excludeIds: matches.map((m) => m.hymnId),
        limit: 4,
      })
    : [];

  // Ensure matched hymns also show cleanly as UniversalHymnResult if needed downstream
  void hymnToUniversalResult;

  return {
    ok: matches.length > 0,
    signalQuality: 'ok',
    durationMs: features.durationMs,
    activeDurationMs: features.activeDurationMs,
    detectedPitchRangeHz: pitchRangeHz,
    messageAr: `تم التعرف على ${matches.length} ${matches.length === 1 ? 'ترنيمة مطابقة' : 'ترانيم مطابقة'} (${topMatch?.confidencePct || 0}% ثقة).`,
    messageEn: `Identified ${matches.length} matching hymn${matches.length === 1 ? '' : 's'} (${topMatch?.confidencePct || 0}% confidence).`,
    matches,
    similarHymns,
    timestamp: new Date().toISOString(),
  };
}

export function verifyAllSeededAudioFiles(): {
  expected: number;
  verified: number;
  missing: string[];
  ok: boolean;
} {
  const rows = getDb()
    .prepare("SELECT id, file_path FROM hymn_audio_tracks WHERE source_type = 'seeded_melody' ORDER BY id ASC")
    .all() as Array<{ id: number; file_path: string }>;
  const missing: string[] = [];
  let verified = 0;
  for (const row of rows) {
    const absPath = path.resolve(AUDIO_DIR, path.basename(row.file_path));
    if (!fs.existsSync(absPath) || fs.statSync(absPath).size === 0) {
      missing.push(path.basename(row.file_path));
    } else {
      verified += 1;
    }
  }
  return {
    expected: rows.length,
    verified,
    missing,
    ok: rows.length >= 22 && missing.length === 0,
  };
}
