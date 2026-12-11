// © 2026 Jonathan. All Rights Reserved.

export const WHISPER_TARGET_SAMPLE_RATE = 16000;

export interface AudioPcmStats {
  rms: number;
  peak: number;
  durationSec: number;
}

export interface DecodedAudioResult {
  pcm16k: Float32Array;
  sampleRate: 16000;
  durationSec: number;
  rms: number;
  peak: number;
  warnings: string[];
}

/**
 * Mixes multi-channel PCM buffers down to a single mono Float32Array.
 */
export function mixChannelsToMono(channels: Float32Array[]): Float32Array {
  if (!channels || channels.length === 0) return new Float32Array(0);
  if (channels.length === 1) return new Float32Array(channels[0]);

  const len = channels[0].length;
  const mono = new Float32Array(len);
  const count = channels.length;
  for (let i = 0; i < len; i++) {
    let sum = 0;
    for (let c = 0; c < count; c++) {
      sum += channels[c]?.[i] ?? 0;
    }
    mono[i] = sum / count;
  }
  return mono;
}

/**
 * Deterministic linear resampler for mono PCM when OfflineAudioContext is unavailable or in unit tests.
 */
export function resampleLinear16k(
  mono: Float32Array,
  sourceRate: number,
  targetRate: number = WHISPER_TARGET_SAMPLE_RATE
): Float32Array {
  if (!mono || mono.length === 0 || sourceRate <= 0 || targetRate <= 0) {
    return new Float32Array(0);
  }
  if (sourceRate === targetRate) {
    return new Float32Array(mono);
  }

  const ratio = sourceRate / targetRate;
  const targetLen = Math.max(1, Math.round(mono.length / ratio));
  const out = new Float32Array(targetLen);

  for (let i = 0; i < targetLen; i++) {
    const srcPos = i * ratio;
    const idx = Math.floor(srcPos);
    const frac = srcPos - idx;
    const s0 = mono[idx] ?? 0;
    const s1 = mono[Math.min(idx + 1, mono.length - 1)] ?? s0;
    out[i] = s0 + (s1 - s0) * frac;
  }
  return out;
}

/**
 * Computes RMS energy, peak amplitude, and duration in seconds.
 */
export function computeRmsAndPeak(
  pcm: Float32Array,
  sampleRate: number = WHISPER_TARGET_SAMPLE_RATE
): AudioPcmStats {
  if (!pcm || pcm.length === 0 || sampleRate <= 0) {
    return { rms: 0, peak: 0, durationSec: 0 };
  }
  let sumSq = 0;
  let peak = 0;
  for (let i = 0; i < pcm.length; i++) {
    const abs = Math.abs(pcm[i]);
    if (abs > peak) peak = abs;
    sumSq += pcm[i] * pcm[i];
  }
  const rms = Math.sqrt(sumSq / pcm.length);
  const durationSec = Math.round((pcm.length / sampleRate) * 100) / 100;
  return { rms, peak, durationSec };
}

/**
 * Gently normalizes quiet speech signals while avoiding amplifying pure background hiss into clipping.
 */
export function normalizePcm16k(pcm: Float32Array, targetPeak = 0.85): Float32Array {
  if (!pcm || pcm.length === 0) return new Float32Array(0);
  const { peak } = computeRmsAndPeak(pcm, WHISPER_TARGET_SAMPLE_RATE);
  const out = new Float32Array(pcm.length);

  if (peak < 0.002) {
    // Near-silence: preserve original values without blowing up noise floor
    out.set(pcm);
    return out;
  }

  const gain = peak > targetPeak || peak < 0.35 ? Math.min(8, targetPeak / peak) : 1;
  for (let i = 0; i < pcm.length; i++) {
    const v = pcm[i] * gain;
    out[i] = v > 1 ? 1 : v < -1 ? -1 : v;
  }
  return out;
}

export function validateDecodedAudio(
  pcm: Float32Array,
  sampleRate: number = WHISPER_TARGET_SAMPLE_RATE
): { valid: boolean; reason?: 'empty' | 'too_short' | 'silent'; durationSec: number; rms: number; peak: number } {
  const stats = computeRmsAndPeak(pcm, sampleRate);
  if (!pcm || pcm.length === 0) {
    return { valid: false, reason: 'empty', ...stats };
  }
  if (stats.durationSec < 0.15) {
    return { valid: false, reason: 'too_short', ...stats };
  }
  if (stats.peak < 0.0005 && stats.rms < 0.0001) {
    return { valid: false, reason: 'silent', ...stats };
  }
  return { valid: true, ...stats };
}

/**
 * Encodes mono Float32 PCM into a standard 16-bit PCM RIFF/WAV ArrayBuffer (useful for playback/test fixtures).
 */
export function encodeWavFromFloat32(
  pcm: Float32Array,
  sampleRate: number = WHISPER_TARGET_SAMPLE_RATE
): ArrayBuffer {
  const numSamples = pcm.length;
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM fmt chunk size
  view.setUint16(20, 1, true); // PCM format = 1
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true); // 16-bit
  writeStr(36, 'data');
  view.setUint32(40, numSamples * 2, true);

  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    const clamped = Math.max(-1, Math.min(1, pcm[i]));
    view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
    offset += 2;
  }

  return buffer;
}

/**
 * Decodes a browser audio Blob (webm/ogg/wav/mp4) into mono 16kHz Float32Array PCM completely offline.
 */
export async function decodeAudioBlobTo16kMono(blob: Blob): Promise<DecodedAudioResult> {
  if (!blob || blob.size === 0) {
    throw new Error('EMPTY_AUDIO: Audio recording is empty (0 bytes).');
  }

  const AudioCtx =
    typeof window !== 'undefined'
      ? window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      : undefined;

  if (!AudioCtx) {
    throw new Error('AUDIO_CONTEXT_UNSUPPORTED: Web Audio API AudioContext is unavailable in this browser.');
  }

  const arrayBuffer = await blob.arrayBuffer();
  if (arrayBuffer.byteLength === 0) {
    throw new Error('EMPTY_AUDIO: Decoded buffer is empty.');
  }

  const ctx = new AudioCtx();
  let decoded: AudioBuffer;
  try {
    decoded = await ctx.decodeAudioData(arrayBuffer.slice(0));
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`CORRUPT_AUDIO: Unable to decode recorded audio (${msg}).`);
  } finally {
    await ctx.close().catch(() => {});
  }

  const channelArrays: Float32Array[] = [];
  for (let c = 0; c < decoded.numberOfChannels; c++) {
    channelArrays.push(decoded.getChannelData(c));
  }
  const monoOriginal = mixChannelsToMono(channelArrays);

  let pcm16k: Float32Array;
  const OfflineCtx =
    typeof window !== 'undefined'
      ? window.OfflineAudioContext ||
        (window as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext }).webkitOfflineAudioContext
      : undefined;

  if (decoded.sampleRate === WHISPER_TARGET_SAMPLE_RATE) {
    pcm16k = monoOriginal;
  } else if (OfflineCtx) {
    try {
      const targetFrames = Math.max(1, Math.ceil((monoOriginal.length * WHISPER_TARGET_SAMPLE_RATE) / decoded.sampleRate));
      const offline = new OfflineCtx(1, targetFrames, WHISPER_TARGET_SAMPLE_RATE);
      const srcBuf = offline.createBuffer(1, monoOriginal.length, decoded.sampleRate);
      srcBuf.copyToChannel(new Float32Array(monoOriginal), 0);
      const source = offline.createBufferSource();
      source.buffer = srcBuf;
      source.connect(offline.destination);
      source.start(0);
      const rendered = await offline.startRendering();
      pcm16k = new Float32Array(rendered.getChannelData(0));
    } catch {
      pcm16k = resampleLinear16k(monoOriginal, decoded.sampleRate, WHISPER_TARGET_SAMPLE_RATE);
    }
  } else {
    pcm16k = resampleLinear16k(monoOriginal, decoded.sampleRate, WHISPER_TARGET_SAMPLE_RATE);
  }

  const preCheck = validateDecodedAudio(pcm16k, WHISPER_TARGET_SAMPLE_RATE);
  if (!preCheck.valid && preCheck.reason === 'empty') {
    throw new Error('EMPTY_AUDIO: Audio contains zero samples.');
  }
  if (!preCheck.valid && preCheck.reason === 'too_short') {
    throw new Error(`TOO_SHORT_AUDIO: Audio clip is too short (${preCheck.durationSec}s).`);
  }

  const normalized = normalizePcm16k(pcm16k);
  const stats = computeRmsAndPeak(normalized, WHISPER_TARGET_SAMPLE_RATE);
  const warnings: string[] = [];
  if (stats.rms < 0.008) {
    warnings.push('Audio level is very quiet; recognition accuracy may be reduced.');
  }
  if (stats.durationSec > 180) {
    warnings.push('Long recording (>3 min); local transcription runs in 30s chunks.');
  }

  return {
    pcm16k: normalized,
    sampleRate: WHISPER_TARGET_SAMPLE_RATE,
    durationSec: stats.durationSec,
    rms: stats.rms,
    peak: stats.peak,
    warnings,
  };
}
