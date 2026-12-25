// © 2026 Jonathan. All Rights Reserved.
// Behavioral verification for Feature #25: Automatic Subtitle Generator (Arabic + English ASR, Offline Policy Enforcement, VTT Editing & Persistence).
import './helpers/isolatedDbSetup';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { getDb } from '../server/db';
import { getSetting, updateSettings } from '../server/presentationState';
import { OfflinePolicyViolationError } from '../server/localAi/offlinePolicyManager';
import { getServerGeminiAudioClient } from '../server/geminiClient';
import {
  attachAutoSubtitlesToMedia,
  detectSubtitleAsrCapabilities,
  getMediaSubtitles,
  saveMediaSubtitles,
} from '../server/contentToolsService';

function insertDisposableMediaItem(params: {
  title: string;
  mediaType: 'audio' | 'video';
  absPath: string;
}): { mediaId: number; copiedAbsPath: string } {
  const db = getDb();
  const mediaDir = path.resolve(process.cwd(), 'data', 'media');
  fs.mkdirSync(mediaDir, { recursive: true });
  const destName = `qa_sub25_${Date.now()}_${Math.random().toString(36).slice(2, 8)}_${path.basename(params.absPath)}`;
  const destAbs = path.join(mediaDir, destName);
  fs.copyFileSync(params.absPath, destAbs);
  const relDest = path.relative(process.cwd(), destAbs);

  const insertStmt = db.prepare(
    `INSERT INTO media_items (
      title, original_filename, category, media_type, file_path, playable_path, mime_type, file_ext, file_size, storage_status, processing_status
    ) VALUES (?, ?, 'QA Subtitles', ?, ?, ?, ?, ?, ?, 'local', 'ready')`
  );
  const r = insertStmt.run(
    params.title,
    path.basename(params.absPath),
    params.mediaType,
    relDest,
    relDest,
    params.mediaType === 'audio' ? 'audio/wav' : 'video/mp4',
    params.mediaType === 'audio' ? 'wav' : 'mp4',
    fs.statSync(destAbs).size
  );
  return { mediaId: Number(r.lastInsertRowid), copiedAbsPath: destAbs };
}

test('Feature #25: Strict Offline Mode enforces zero cloud calls & honest capability status', async () => {
  const prevMode = getSetting('ai_mode', 'offline');
  updateSettings({ ai_mode: 'offline' });

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'churchly-sub-off-'));
  const wavPath = path.join(tmpDir, 'tone.wav');
  execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', wavPath], { stdio: 'pipe' });

  const { mediaId, copiedAbsPath } = insertDisposableMediaItem({
    title: 'QA Offline Subtitle Tone',
    mediaType: 'audio',
    absPath: wavPath,
  });

  const origFetch = globalThis.fetch;
  let outboundCalls = 0;
  globalThis.fetch = (async () => {
    outboundCalls += 1;
    throw new Error('Network disabled in strict offline test');
  }) as typeof fetch;

  let absVtt = '';
  try {
    const caps = detectSubtitleAsrCapabilities();
    assert.equal(caps.strictOfflineActive, true);
    assert.equal(caps.cloudGeminiAsrAvailable, false);
    assert.ok(caps.limitationNote.length > 10);
    assert.ok(caps.limitationNoteAr.length > 10);

    await assert.rejects(
      () => attachAutoSubtitlesToMedia({ mediaId, text: '', languageHint: 'ar' }),
      (err: unknown) => err instanceof OfflinePolicyViolationError && err.code === 'OFFLINE_POLICY_BLOCKED'
    );
    assert.equal(outboundCalls, 0, 'Must perform zero outbound HTTP calls when Strict Offline Mode blocks ASR');

    // Bilingual script cue editing & persistence still work 100% locally offline
    const saved = saveMediaSubtitles(mediaId, [
      { startSec: 0.2, endSec: 1.1, text: 'أهلاً بك يا رب في وسطنا' },
      { startSec: 1.2, endSec: 1.9, text: 'Grace and peace to the church' },
    ]);
    assert.equal(saved.cueCount, 2);
    assert.ok(saved.vtt.startsWith('WEBVTT'));

    const loaded = getMediaSubtitles(mediaId);
    assert.equal(loaded.cues.length, 2);
    assert.equal(loaded.cues[0].text, 'أهلاً بك يا رب في وسطنا');
    assert.equal(loaded.cues[1].text, 'Grace and peace to the church');

    absVtt = path.resolve(process.cwd(), loaded.subtitlePath || '');
    assert.ok(fs.existsSync(absVtt), 'Generated WebVTT file must exist on disk');
  } finally {
    globalThis.fetch = origFetch;
    getDb().prepare('DELETE FROM media_items WHERE id = ?').run(mediaId);
    updateSettings({ ai_mode: prevMode });
    if (absVtt && fs.existsSync(absVtt)) {
      try { fs.unlinkSync(absVtt); } catch { /* ignore */ }
    }
    if (fs.existsSync(copiedAbsPath)) {
      try { fs.unlinkSync(copiedAbsPath); } catch { /* ignore */ }
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Feature #25: Genuine Gemini 3.5 Transcribe ASR works end-to-end on real bilingual speech audio when online', async (t) => {
  const audioAi = getServerGeminiAudioClient();
  if (!audioAi) {
    t.skip('GEMINI_API_KEY is not configured in this environment — live online Gemini ASR cannot be executed.');
    return;
  }

  const prevMode = getSetting('ai_mode', 'offline');
  updateSettings({ ai_mode: 'gemini' });

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'churchly-sub-live-'));
  const wavPath = path.join(tmpDir, 'bilingual_speech.wav');
  let mediaId = 0;
  let copiedAbsPath = '';
  let generatedVttAbs = '';

  try {
    // Synthesize genuine spoken bilingual audio (English + Arabic) with Gemini TTS for a true end-to-end ASR test
    let wavB64: string | undefined;
    try {
      const ttsInteraction = await audioAi.interactions.create({
        model: 'gemini-3.8-flash-lite-tts',
        input: [
          {
            type: 'text',
            text: 'The Lord is my shepherd. الرب راعي فلا يعوزني شيء.',
          },
        ],
        response_format: { type: 'audio' },
        generation_config: {
          speech_config: [{ language: 'en-US', voice: 'Kore' }],
        },
        store: false,
      });
      wavB64 = ttsInteraction.output_audio?.data;
    } catch (ttsErr: unknown) {
      const msg = ttsErr instanceof Error ? ttsErr.message : String(ttsErr);
      if (msg.includes('429') || /quota|rate.?limit/i.test(msg)) {
        t.skip(`Gemini TTS daily quota/rate limit reached (${msg.slice(0, 120)}) — live online ASR fixture unavailable.`);
        return;
      }
      throw ttsErr;
    }

    if (!wavB64 || wavB64.length <= 500) {
      t.skip('Gemini TTS returned empty audio payload — live online ASR fixture unavailable.');
      return;
    }
    fs.writeFileSync(wavPath, Buffer.from(wavB64, 'base64'));

    const inserted = insertDisposableMediaItem({
      title: 'QA Live Speech Bilingual Clip',
      mediaType: 'audio',
      absPath: wavPath,
    });
    mediaId = inserted.mediaId;
    copiedAbsPath = inserted.copiedAbsPath;

    const caps = detectSubtitleAsrCapabilities();
    assert.equal(caps.strictOfflineActive, false);
    assert.equal(caps.cloudGeminiAsrAvailable, true);
    assert.equal(caps.activeAsrEngine, 'gemini_3_5_transcribe');

    let res;
    try {
      res = await attachAutoSubtitlesToMedia({
        mediaId,
        text: '',
        languageHint: 'auto',
      });
    } catch (asrErr: unknown) {
      const msg = asrErr instanceof Error ? asrErr.message : String(asrErr);
      if (msg.includes('429') || /quota|rate.?limit/i.test(msg)) {
        t.skip(`Gemini Transcribe ASR quota/rate limit reached (${msg.slice(0, 120)}).`);
        return;
      }
      throw asrErr;
    }

    assert.equal(res.mode, 'gemini_transcribe_asr');
    assert.ok(res.cueCount >= 1, `Expected >= 1 transcribed cue, got ${res.cueCount}`);
    assert.ok(res.vtt.startsWith('WEBVTT'));
    const combinedText = res.cues.map((c) => c.text).join(' ');
    assert.ok(
      /shepherd|lord|الرب|راعي/i.test(combinedText),
      `Expected transcribed text to recognize spoken words, got: "${combinedText}"`
    );
    generatedVttAbs = path.resolve(process.cwd(), res.subtitlePath);
    assert.ok(fs.existsSync(generatedVttAbs), 'Generated WebVTT file must exist on disk');
  } finally {
    updateSettings({ ai_mode: prevMode });
    if (mediaId) getDb().prepare('DELETE FROM media_items WHERE id = ?').run(mediaId);
    if (generatedVttAbs && fs.existsSync(generatedVttAbs)) {
      try { fs.unlinkSync(generatedVttAbs); } catch { /* ignore */ }
    }
    if (copiedAbsPath && fs.existsSync(copiedAbsPath)) {
      try { fs.unlinkSync(copiedAbsPath); } catch { /* ignore */ }
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
