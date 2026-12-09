import {
  detectPitchYin,
  extractAudioFeatures,
  resampleLinear,
  TARGET_SAMPLE_RATE,
} from '../shared/audioDsp';
import type { AudioFeaturePayload } from '../shared/types';

function downmixToMono(buffer: AudioBuffer): Float32Array {
  const len = buffer.length;
  const numChannels = buffer.numberOfChannels;
  if (numChannels === 1) {
    return new Float32Array(buffer.getChannelData(0));
  }
  const mono = new Float32Array(len);
  for (let ch = 0; ch < numChannels; ch++) {
    const data = buffer.getChannelData(ch);
    for (let i = 0; i < len; i++) {
      mono[i] += data[i] / numChannels;
    }
  }
  return mono;
}

export async function decodeAudioFileToFeatures(file: File): Promise<AudioFeaturePayload> {
  if (!file || file.size === 0) {
    throw new Error('Selected audio file is empty.');
  }
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) {
    throw new Error('Web Audio API is unavailable in this browser.');
  }
  const arrayBuf = await file.arrayBuffer();
  const ctx = new AudioCtx();
  try {
    const audioBuffer = await ctx.decodeAudioData(arrayBuf.slice(0));
    const mono = downmixToMono(audioBuffer);
    // Limit analysis window to first 35 seconds so large songs analyze instantaneously
    const maxInputSamples = Math.min(mono.length, Math.floor(audioBuffer.sampleRate * 35));
    const sliced = mono.subarray(0, maxInputSamples);
    return extractAudioFeatures(sliced, audioBuffer.sampleRate);
  } catch {
    throw new Error(
      `Unsupported or corrupted audio format (${file.name}). Please upload MP3, WAV, OGG, WEBM, or M4A.`
    );
  } finally {
    await ctx.close().catch(() => {});
  }
}

export interface LiveMicTelemetry {
  rms: number;
  pitchHz: number | null;
  elapsedMs: number;
}

export class MicrophoneMelodyCapture {
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private processor: ScriptProcessorNode | null = null;
  private chunks: Float32Array[] = [];
  private sampleRate = TARGET_SAMPLE_RATE;
  private startedAt = 0;
  private onTelemetry?: (t: LiveMicTelemetry) => void;

  async start(onTelemetry?: (t: LiveMicTelemetry) => void): Promise<void> {
    this.onTelemetry = onTelemetry;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('Microphone access is not available in this browser context (HTTPS or localhost required).');
    }

    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    this.ctx = new AudioCtx();
    this.sampleRate = this.ctx.sampleRate;
    this.chunks = [];
    this.startedAt = Date.now();

    this.source = this.ctx.createMediaStreamSource(this.stream);
    // 2048 buffer size gives smooth 42–46ms frames for reliable live pitch tracking
    this.processor = this.ctx.createScriptProcessor(2048, 1, 1);

    this.processor.onaudioprocess = (event) => {
      const input = event.inputBuffer.getChannelData(0);
      const copy = new Float32Array(input.length);
      copy.set(input);
      this.chunks.push(copy);

      let sum = 0;
      for (let i = 0; i < copy.length; i++) sum += copy[i] * copy[i];
      const rms = Math.sqrt(sum / copy.length);

      let pitchHz: number | null = null;
      if (rms > 0.012) {
        const resampled = resampleLinear(copy.subarray(0, Math.min(copy.length, 2048)), this.sampleRate, TARGET_SAMPLE_RATE);
        if (resampled.length >= 512) {
          const detected = detectPitchYin(resampled.subarray(0, Math.min(1024, resampled.length)), TARGET_SAMPLE_RATE);
          if (detected.harmonicity >= 0.55) {
            pitchHz = detected.hz ? Math.round(detected.hz) : null;
          }
        }
      }

      this.onTelemetry?.({
        rms: Math.min(1, rms * 6),
        pitchHz,
        elapsedMs: Date.now() - this.startedAt,
      });
    };

    this.source.connect(this.processor);
    this.processor.connect(this.ctx.destination);
  }

  async stopAndExtract(): Promise<AudioFeaturePayload> {
    const totalLen = this.chunks.reduce((acc, c) => acc + c.length, 0);
    const merged = new Float32Array(totalLen);
    let offset = 0;
    for (const c of this.chunks) {
      merged.set(c, offset);
      offset += c.length;
    }
    const sr = this.sampleRate;
    await this.cleanup();
    return extractAudioFeatures(merged, sr);
  }

  async cancel(): Promise<void> {
    await this.cleanup();
  }

  private async cleanup(): Promise<void> {
    if (this.processor) {
      this.processor.disconnect();
      this.processor.onaudioprocess = null;
      this.processor = null;
    }
    if (this.source) {
      this.source.disconnect();
      this.source = null;
    }
    if (this.stream) {
      this.stream.getTracks().forEach((tr) => tr.stop());
      this.stream = null;
    }
    if (this.ctx) {
      await this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.chunks = [];
  }
}
