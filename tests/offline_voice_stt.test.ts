// © 2026 Jonathan. All Rights Reserved.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  computeRmsAndPeak,
  encodeWavFromFloat32,
  mixChannelsToMono,
  normalizePcm16k,
  resampleLinear16k,
  validateDecodedAudio,
  WHISPER_TARGET_SAMPLE_RATE,
} from '../src/agent/audioDecoder';
import {
  getSttStatusDescriptor,
  getVoicePhaseLabel,
  selectPreferredSttBackend,
  shouldAutoSendTranscript,
  WHISPER_MULTILINGUAL_MODELS,
} from '../src/agent/voiceSttConfig';
import { parseNaturalAgentIntent } from '../src/shared/arabicNlu';
import { planAgentTaskV2 } from '../server/agentV2Service';
import { createHymn, deleteHymn } from '../server/hymnService';

test('AudioDecoder: stereo mixChannelsToMono averages channels cleanly', () => {
  const left = new Float32Array([0.5, -0.5, 0.8, 0.0]);
  const right = new Float32Array([0.1, 0.5, 0.4, -0.2]);
  const mono = mixChannelsToMono([left, right]);
  assert.equal(mono.length, 4);
  assert.ok(Math.abs(mono[0] - 0.3) < 1e-5);
  assert.ok(Math.abs(mono[1] - 0.0) < 1e-5);
  assert.ok(Math.abs(mono[2] - 0.6) < 1e-5);
  assert.ok(Math.abs(mono[3] - -0.1) < 1e-5);
});

test('AudioDecoder: resampleLinear16k converts 48kHz down to 16kHz preserving duration and sine continuity', () => {
  const sr = 48000;
  const sec = 1.5;
  const input = new Float32Array(sr * sec);
  for (let i = 0; i < input.length; i++) {
    input[i] = Math.sin((2 * Math.PI * 440 * i) / sr) * 0.5;
  }
  const resampled = resampleLinear16k(input, sr, WHISPER_TARGET_SAMPLE_RATE);
  assert.equal(resampled.length, 24000);
  const stats = computeRmsAndPeak(resampled, WHISPER_TARGET_SAMPLE_RATE);
  assert.equal(stats.durationSec, 1.5);
  assert.ok(stats.peak > 0.48 && stats.peak <= 0.51);
});

test('AudioDecoder: normalizePcm16k boosts quiet speech without clipping and preserves silence', () => {
  const quiet = new Float32Array(16000).map((_, i) => Math.sin((2 * Math.PI * 300 * i) / 16000) * 0.05);
  const normalized = normalizePcm16k(quiet);
  const stats = computeRmsAndPeak(normalized, 16000);
  assert.ok(stats.peak > 0.35 && stats.peak <= 0.86);

  const silence = new Float32Array(16000).fill(0.0001);
  const preserved = normalizePcm16k(silence);
  assert.ok(Math.abs(preserved[0] - 0.0001) < 1e-6);
});

test('AudioDecoder: validateDecodedAudio rejects empty, too-short, and silent clips while accepting speech-level audio', () => {
  assert.equal(validateDecodedAudio(new Float32Array(0)).reason, 'empty');
  assert.equal(validateDecodedAudio(new Float32Array(800).fill(0.2), 16000).reason, 'too_short');
  assert.equal(validateDecodedAudio(new Float32Array(16000).fill(0), 16000).reason, 'silent');

  const valid = new Float32Array(16000).map((_, i) => Math.sin(i * 0.1) * 0.25);
  const check = validateDecodedAudio(valid, 16000);
  assert.equal(check.valid, true);
  assert.equal(check.durationSec, 1);
});

test('AudioDecoder: encodeWavFromFloat32 generates valid RIFF/WAVE 16kHz mono PCM header', () => {
  const pcm = new Float32Array(1600).map((_, i) => Math.sin((2 * Math.PI * 440 * i) / 16000) * 0.4);
  const wav = encodeWavFromFloat32(pcm, 16000);
  assert.equal(wav.byteLength, 44 + 1600 * 2);
  const view = new DataView(wav);
  const riff = String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3));
  const wave = String.fromCharCode(view.getUint8(8), view.getUint8(9), view.getUint8(10), view.getUint8(11));
  assert.equal(riff, 'RIFF');
  assert.equal(wave, 'WAVE');
  assert.equal(view.getUint16(22, true), 1); // mono
  assert.equal(view.getUint32(24, true), 16000); // sampleRate
  assert.equal(view.getUint16(34, true), 16); // bitsPerSample
});

test('VoiceSttConfig: catalog only lists multilingual Whisper models (no .en-only models)', () => {
  assert.ok(WHISPER_MULTILINGUAL_MODELS.length >= 3);
  for (const m of WHISPER_MULTILINGUAL_MODELS) {
    assert.equal(m.multilingual, true);
    assert.equal(m.id.endsWith('.en'), false, `Model ${m.id} must be multilingual, not English-only`);
  }
});

test('VoiceSttConfig: shouldAutoSendTranscript enforces Auto-Send rules, empty-text guard, cancel guard, and duplicate lock', () => {
  assert.equal(shouldAutoSendTranscript({ enabled: true, autoSend: true }, 'افتح مزمور 23'), true);
  assert.equal(shouldAutoSendTranscript({ enabled: true, autoSend: false }, 'افتح مزمور 23'), false);
  assert.equal(shouldAutoSendTranscript({ enabled: false, autoSend: true }, 'افتح مزمور 23'), false);
  assert.equal(shouldAutoSendTranscript({ enabled: true, autoSend: true }, '   '), false);
  assert.equal(shouldAutoSendTranscript({ enabled: true, autoSend: true }, 'افتح مزمور 23', { cancelled: true }), false);
  assert.equal(
    shouldAutoSendTranscript({ enabled: true, autoSend: true }, 'افتح مزمور 23', { isAlreadySubmitting: true }),
    false
  );
});

test('VoiceSttConfig: backend selection prefers WebGPU then WASM, and status/phase descriptors are complete', () => {
  assert.equal(selectPreferredSttBackend({ webGpuSupported: true, wasmSupported: true }), 'webgpu');
  assert.equal(selectPreferredSttBackend({ webGpuSupported: false, wasmSupported: true }), 'wasm');
  assert.equal(selectPreferredSttBackend({ webGpuSupported: false, wasmSupported: false }), null);

  assert.equal(getSttStatusDescriptor('model_not_installed', false).code, 'A');
  assert.equal(getSttStatusDescriptor('downloading', true).code, 'B');
  assert.equal(getSttStatusDescriptor('ready', true).code, 'C');
  assert.equal(getSttStatusDescriptor('transcribing', false).code, 'D');
  assert.equal(getSttStatusDescriptor('completed', false).code, 'E');
  assert.equal(getSttStatusDescriptor('unsupported', false).code, 'F');
  assert.ok(getVoicePhaseLabel('understanding', true).length > 3);
});

test('Egyptian Arabic spoken STT transcripts resolve through NLU & Agent V2 cleanly', async () => {
  // 1. Misspelled / spoken Lamentations 5
  const plan1 = await planAgentTaskV2({ query: 'مرااث ارميه خمسة', translation: 'SVD' });
  assert.equal(plan1.intent, 'bible_reference');
  assert.equal((plan1.candidates[0]?.refData as { bookCode?: string }).bookCode, 'LAM');
  assert.equal((plan1.candidates[0]?.refData as { chapter?: number }).chapter, 5);

  // 2. Spoken dialect Psalm 23
  const plan2 = await planAgentTaskV2({ query: 'افتح مزمور تلاتة وعشرين', translation: 'SVD' });
  assert.equal(plan2.intent, 'bible_reference');
  assert.equal((plan2.candidates[0]?.refData as { bookCode?: string }).bookCode, 'PSA');
  assert.equal((plan2.candidates[0]?.refData as { chapter?: number }).chapter, 23);

  // 3. Verse fragment lookup
  const plan3 = await planAgentTaskV2({ query: 'هات آية الرب راعي فلا يعوزني شيء', translation: 'SVD' });
  assert.equal(plan3.intent, 'verse_fragment');
  assert.equal((plan3.candidates[0]?.refData as { bookCode?: string }).bookCode, 'PSA');
  assert.equal((plan3.candidates[0]?.refData as { chapter?: number }).chapter, 23);
  assert.equal((plan3.candidates[0]?.refData as { verse?: number }).verse, 1);

  // 4. Spoken hymn search
  const created = createHymn({
    title: 'يا رب أنت تعلم أني أحبك',
    language: 'ar',
    category: 'تسبيح',
    slides: [{ label: 'المقطع 1', text_primary: 'يا رب أنت تعلم كل قلبي' }],
  });
  try {
    const plan4 = await planAgentTaskV2({ query: 'ابحث عن ترنيمة يا رب أنت تعلم', translation: 'SVD' });
    assert.equal(plan4.intent, 'hymn_request');
    assert.ok(plan4.candidates.some((c) => c.kind === 'hymn' && Number((c.refData as { hymnId?: number }).hymnId) === created.id));
  } finally {
    deleteHymn(created.id);
  }

  // 5. Youth meeting preparation ("جهز اجتماع للشباب عن الرجاء")
  const parsed5 = parseNaturalAgentIntent('جهز اجتماع للشباب عن الرجاء');
  assert.equal(parsed5.kind, 'service_preparation');
  assert.equal(parsed5.extractedTopic, 'الرجاء');
  const plan5 = await planAgentTaskV2({ query: 'جهز اجتماع للشباب عن الرجاء', translation: 'SVD' });
  assert.equal(plan5.intent, 'service_preparation');
  assert.ok(plan5.actions.length >= 1);
});

import {
  appendMessagesToActiveThread,
  clearVisibleChatInMemory,
  createThreadInMemory,
  deleteThreadInMemory,
  filterThreadsInMemory,
  normalizeMemoryState,
  renameThreadInMemory,
} from '../src/agent/localMemoryManager';
import {
  getSpeechPlaybackState,
  pauseSpeakingResponse,
  resumeSpeakingResponse,
} from '../src/agent/voiceEngine';

test('Security/Offline Privacy: STT & Voice Engine contain zero cloud speech APIs or server audio uploads', () => {
  const voiceFiles = [
    path.join(process.cwd(), 'src/agent/sttWorker.ts'),
    path.join(process.cwd(), 'src/agent/offlineSttEngine.ts'),
    path.join(process.cwd(), 'src/agent/audioDecoder.ts'),
    path.join(process.cwd(), 'src/agent/voiceEngine.ts'),
    path.join(process.cwd(), 'src/agent/voiceSttConfig.ts'),
  ];

  for (const file of voiceFiles) {
    const content = fs.readFileSync(file, 'utf8');
    assert.doesNotMatch(content, /speech\.googleapis\.com/i);
    assert.doesNotMatch(content, /api\.openai\.com/i);
    assert.doesNotMatch(content, /geminiClient|@google\/genai/i);
    assert.doesNotMatch(content, /new\s+(window\.)?(webkit)?SpeechRecognition/i);
    assert.doesNotMatch(content, /\/api\/.*(stt|transcribe|upload-audio)/i);
  }
});

test('LocalMemoryManager: migrates legacy single-thread state and supports multi-thread create, rename, filter, clear-visible, and delete', () => {
  const legacy = normalizeMemoryState(
    {
      enabled: true,
      messages: [
        { id: 'm1', role: 'user', text: 'افتح مزمور ٢٣', timestamp: '2026-01-01T10:00:00.000Z' },
        { id: 'm2', role: 'agent', text: 'تم تجهيز المزمور', timestamp: '2026-01-01T10:00:05.000Z' },
      ],
      recentCommands: ['افتح مزمور ٢٣'],
      auditLogs: [{ id: 'a1', status: 'completed', summary: 'Displayed Psalm 23', timestamp: '2026-01-01T10:00:06.000Z' }],
    },
    'indexeddb'
  );

  assert.equal(legacy.threads.length, 1);
  assert.equal(legacy.messages.length, 2);
  assert.equal(legacy.threads[0].title, 'افتح مزمور ٢٣');

  // Clear visible only creates a fresh empty thread while preserving history & auditLogs
  const clearedView = clearVisibleChatInMemory(legacy, 'محادثة جديدة');
  assert.equal(clearedView.messages.length, 0);
  assert.equal(clearedView.threads.length, 2);
  assert.equal(clearedView.auditLogs.length, 1);

  // Append message auto-titles the fresh thread
  const withReply = appendMessagesToActiveThread(clearedView, [
    { id: 'm3', role: 'user', text: 'جهز عظة عن المحبة', timestamp: '2026-01-01T10:05:00.000Z' },
  ]);
  assert.equal(withReply.messages.length, 1);
  assert.equal(withReply.threads[0].title, 'جهز عظة عن المحبة');

  // Search filter
  const matched = filterThreadsInMemory(withReply.threads, 'مزمور');
  assert.equal(matched.length, 1);

  // Rename & Delete
  const renamed = renameThreadInMemory(withReply, withReply.activeThreadId, 'تحضير اجتماع الأحد');
  assert.equal(renamed.threads.find((t) => t.id === renamed.activeThreadId)?.title, 'تحضير اجتماع الأحد');

  const created = createThreadInMemory(renamed, 'ثالثة');
  assert.equal(created.threads.length, 3);
  const afterDelete = deleteThreadInMemory(created, created.activeThreadId);
  assert.equal(afterDelete.threads.length, 2);
});

test('VoiceEngine: pause/resume/state guards operate safely without crashing when SpeechSynthesis is absent', () => {
  assert.equal(getSpeechPlaybackState(), 'idle');
  assert.equal(pauseSpeakingResponse(), false);
  assert.equal(resumeSpeakingResponse(), false);
});

