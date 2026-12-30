// © 2026 Jonathan. All Rights Reserved.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildSrtFromCues,
  buildSubtitleFilename,
  buildVttFromCues,
  formatSubtitleTimestamp,
  parseSubtitleCues,
  parseSubtitleTimestamp,
  sanitizeSubtitleText,
  validateAndNormalizeVtt,
} from '../src/shared/mediaUtils';
import { convertVttToSrt } from '../server/ecosystemService';
import {
  BUILTIN_LOCAL_MODELS,
  evaluateOfflineTranslationReadiness,
  listLocalModels,
  verifyMarianModelAssets,
} from '../src/agent/offlineModelManager';
import {
  OfflineTranslationUnavailableError,
  resetTranslationReadinessCache,
} from '../src/agent/offlineTranslationEngine';

test('P5-B1 Feature A: timestamp formatting carries fractional milliseconds cleanly without wrapping', () => {
  assert.equal(formatSubtitleTimestamp(0, ','), '00:00:00,000');
  assert.equal(formatSubtitleTimestamp(1.9999, ','), '00:00:02,000');
  assert.equal(formatSubtitleTimestamp(59.9999, '.'), '00:01:00.000');
  assert.equal(formatSubtitleTimestamp(3599.9999, ','), '01:00:00,000');
  assert.equal(formatSubtitleTimestamp(-5, ','), '00:00:00,000');
  assert.equal(formatSubtitleTimestamp(Number.NaN, '.'), '00:00:00.000');

  assert.equal(parseSubtitleTimestamp('00:01:02,345'), 62.345);
  assert.equal(parseSubtitleTimestamp('01:02.500'), 62.5);
  assert.equal(parseSubtitleTimestamp('00:65:00,000'), null);
  assert.equal(parseSubtitleTimestamp('00:01:60.000'), null);
  assert.equal(parseSubtitleTimestamp('invalid'), null);
});

test('P5-B1 Feature A: SRT/VTT parsing, Arabic UTF-8, multiline, invalid/empty cues, and XSS sanitization', () => {
  const sampleVtt = [
    '\uFEFFWEBVTT',
    '',
    'NOTE ignored comment block',
    '',
    '1',
    '00:00:01.000 --> 00:00:04.250 align:center',
    'الرب راعي فلا يعوزني شيء',
    'The Lord is my shepherd',
    '',
    '2',
    '00:00:05.000 --> 00:00:05.000',
    'Invalid zero-length cue must be dropped',
    '',
    '3',
    '00:00:06.000 --> 00:00:09.000',
    '   ',
    '',
    '4',
    '00:00:10.000 --> 00:00:13.500',
    'أهلاً بكم <script>alert(1)</script><img src=x onerror="evil()">في الكنيسة',
    '',
  ].join('\n');

  const cues = parseSubtitleCues(sampleVtt);
  assert.equal(cues.length, 2, 'Only valid non-empty positive-duration cues must remain');
  assert.equal(cues[0].text, 'الرب راعي فلا يعوزني شيء\nThe Lord is my shepherd');
  assert.equal(cues[1].text.includes('<script>'), false);
  assert.equal(cues[1].text.includes('onerror='), false);
  assert.ok(cues[1].text.includes('أهلاً بكم'));
  assert.ok(cues[1].text.includes('في الكنيسة'));

  const srt = buildSrtFromCues(cues);
  assert.ok(srt.startsWith('1\n00:00:01,000 --> 00:00:04,250\nالرب راعي فلا يعوزني شيء\nThe Lord is my shepherd\n'));
  assert.ok(srt.includes('\n2\n00:00:10,000 --> 00:00:13,500\n'));

  const validated = validateAndNormalizeVtt(srt);
  assert.equal(validated.valid, true);
  assert.equal(validated.cues.length, 2);
  assert.ok(validated.vtt.startsWith('WEBVTT\n\n'));
  assert.ok(validated.vtt.includes('00:00:01.000 --> 00:00:04.250'));

  const vttRoundTrip = buildVttFromCues(validated.cues);
  assert.equal(vttRoundTrip, validated.vtt);

  // Empty & invalid input handling
  assert.equal(validateAndNormalizeVtt('').valid, false);
  assert.equal(validateAndNormalizeVtt('WEBVTT\n\n').valid, false);
  assert.equal(buildSrtFromCues([]), '');
  assert.equal(sanitizeSubtitleText('javascript:alert(1) مرحباً <iframe src="x"></iframe>'), 'alert(1) مرحباً');

  // Server convertVttToSrt also handles rounding carry cleanly
  const serverSrt = convertVttToSrt('WEBVTT\n\n1\n00:00:01.9999 --> 00:00:03.500\nسلام لكم\n');
  assert.ok(serverSrt.includes('00:00:02,000 --> 00:00:03,500'));
  assert.ok(serverSrt.includes('سلام لكم'));
});

test('P5-B1 Feature A: safe subtitle filename generation supports Arabic & rejects traversal chars', () => {
  assert.equal(
    buildSubtitleFilename('عظة الأحد: المحبة/السلام.mp4', 42, 'srt'),
    'عظة-الأحد-المحبة-السلام-42.srt'
  );
  assert.equal(buildSubtitleFilename('<>:"/\\|?*', 7, 'vtt'), 'churchly-media-7.vtt');
  assert.equal(buildSubtitleFilename('', 12, 'srt'), 'churchly-media-12.srt');
  assert.equal(buildSubtitleFilename('Sermon Title', -1, 'vtt'), 'Sermon-Title-0.vtt');
});

test('P5-B1 Feature B: honest offline translation readiness detects real missing ONNX weights on disk', async () => {
  // Default catalog must NOT falsely claim MarianMT weights are pre-installed
  const marianEntry = BUILTIN_LOCAL_MODELS.find((m) => m.id === 'marian-mt-ar-en-pack');
  assert.ok(marianEntry);
  assert.notEqual(marianEntry.status, 'installed');
  assert.equal(marianEntry.descriptionEn.includes('Pre-bundled offline neural translation'), false);

  // Build a fetch mock backed by real files under public/models/
  const realFsFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const relPath = urlStr.replace(/^\/+/, '');
    const absPath = path.resolve(process.cwd(), 'public', relPath);
    if (!fs.existsSync(absPath)) {
      return new Response('<!doctype html><html></html>', {
        status: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' },
      });
    }
    const stat = fs.statSync(absPath);
    const headers = new Headers({
      'content-type': relPath.endsWith('.json') ? 'application/json' : 'application/octet-stream',
      'content-length': String(stat.size),
    });
    if (init?.method === 'HEAD') {
      return new Response(null, { status: 200, headers });
    }
    const buf = fs.readFileSync(absPath);
    return new Response(buf, { status: 200, headers });
  }) as unknown as typeof fetch;

  const snap = await evaluateOfflineTranslationReadiness({
    fetchImpl: realFsFetch,
    groundedAvailable: true,
  });

  assert.equal(snap.state, 'NEURAL_ASSETS_MISSING');
  assert.equal(snap.groundedAvailable, true);
  assert.equal(snap.cloudOptInRequired, true);
  assert.ok(snap.missingSummaryFiles.some((f) => f.includes('onnx/encoder_model_quantized.onnx')));
  assert.ok(snap.missingSummaryFiles.some((f) => f.includes('onnx/decoder_model_merged_quantized.onnx')));
  assert.ok(snap.messageAr.includes('ONNX'));
  assert.ok(snap.messageEn.includes('ONNX'));

  const models = listLocalModels(null, snap);
  const listedMarian = models.find((m) => m.id === 'marian-mt-ar-en-pack');
  assert.equal(listedMarian?.status, 'available');
});

test('P5-B1 Feature B: distinguishes all 5 states (GROUNDED_READY, NEURAL_READY, NEURAL_ASSETS_MISSING, MODEL_LOAD_FAILED, NOT_VERIFIED)', async () => {
  // 1. Complete manifest + all files present -> NEURAL_READY
  const completeFetch = (async (url: string, init?: RequestInit) => {
    if (String(url).endsWith('manifest.json')) {
      return new Response(
        JSON.stringify({
          model: 'Xenova/opus-mt-ar-en',
          files: [
            { file: 'config.json', size: 100 },
            { file: 'onnx/encoder_model_quantized.onnx', size: 2000 },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }
    if (init?.method === 'HEAD') {
      return new Response(null, {
        status: 200,
        headers: { 'content-type': 'application/octet-stream', 'content-length': '2000' },
      });
    }
    return new Response('ok', { status: 200 });
  }) as unknown as typeof fetch;

  const readySnap = await evaluateOfflineTranslationReadiness({
    fetchImpl: completeFetch,
    groundedAvailable: true,
  });
  assert.equal(readySnap.state, 'NEURAL_READY');

  // 2. Files present, worker load failure -> MODEL_LOAD_FAILED
  const failedSnap = await evaluateOfflineTranslationReadiness({
    fetchImpl: completeFetch,
    groundedAvailable: true,
    loadFailures: { 'Xenova/opus-mt-ar-en': true },
  });
  assert.equal(failedSnap.state, 'MODEL_LOAD_FAILED');

  // 3. Network error checking manifest + grounded ready -> GROUNDED_READY
  const failingFetch = (async () => {
    throw new Error('offline');
  }) as unknown as typeof fetch;

  const groundedSnap = await evaluateOfflineTranslationReadiness({
    fetchImpl: failingFetch,
    groundedAvailable: true,
  });
  assert.equal(groundedSnap.state, 'GROUNDED_READY');

  // 4. Network error checking manifest + no grounding -> NOT_VERIFIED
  const unverifiedSnap = await evaluateOfflineTranslationReadiness({
    fetchImpl: failingFetch,
    groundedAvailable: false,
  });
  assert.equal(unverifiedSnap.state, 'NOT_VERIFIED');

  // 5. SPA fallback text/html 200 on .onnx MUST be treated as missing, never ready
  const spaFallbackFetch = (async (url: string, init?: RequestInit) => {
    if (String(url).endsWith('manifest.json')) {
      return new Response(
        JSON.stringify({
          model: 'Xenova/opus-mt-ar-en',
          files: [{ file: 'onnx/encoder_model_quantized.onnx', size: 1234 }],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }
    return new Response(init?.method === 'HEAD' ? null : '<html>SPA</html>', {
      status: 200,
      headers: { 'content-type': 'text/html' },
    });
  }) as unknown as typeof fetch;

  const spaRes = await verifyMarianModelAssets('Xenova/opus-mt-ar-en', { fetchImpl: spaFallbackFetch });
  assert.equal(spaRes.state, 'NEURAL_ASSETS_MISSING');
  assert.deepEqual(spaRes.missingWeightFiles, ['onnx/encoder_model_quantized.onnx']);

  // Typed error preserves metadata cleanly
  resetTranslationReadinessCache();
  const err = new OfflineTranslationUnavailableError({
    code: 'NEURAL_ASSETS_MISSING',
    modelId: 'Xenova/opus-mt-ar-en',
    missingFiles: ['onnx/encoder_model_quantized.onnx'],
    messageAr: 'مفقود',
    messageEn: 'missing',
  });
  assert.equal(err.code, 'NEURAL_ASSETS_MISSING');
  assert.deepEqual(err.missingFiles, ['onnx/encoder_model_quantized.onnx']);
});
