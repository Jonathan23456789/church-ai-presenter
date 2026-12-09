import type { AudioFeaturePayload } from './types';

export const TARGET_SAMPLE_RATE = 16000;
const FRAME_SIZE = 1024;
const HOP_SIZE = 320; // 20ms at 16kHz -> 50 fps

// --- 1. Resampling & WAV PCM Utilities (Zero-dependency, Node + Browser safe) ---

export function resampleLinear(samples: Float32Array, fromRate: number, toRate = TARGET_SAMPLE_RATE): Float32Array {
  if (fromRate === toRate || samples.length === 0) return samples;
  const ratio = fromRate / toRate;
  const outLength = Math.max(1, Math.floor(samples.length / ratio));
  const out = new Float32Array(outLength);
  for (let i = 0; i < outLength; i++) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const s0 = samples[idx] ?? 0;
    const s1 = samples[Math.min(idx + 1, samples.length - 1)] ?? s0;
    out[i] = s0 + (s1 - s0) * frac;
  }
  return out;
}

export function decodeWavBuffer(bytes: Uint8Array): { samples: Float32Array; sampleRate: number } {
  if (bytes.length < 44) {
    throw new Error('Invalid WAV file: header too short');
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const riff = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
  const wave = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
  if (riff !== 'RIFF' || wave !== 'WAVE') {
    throw new Error('Unsupported binary audio format on server; please decode via browser Web Audio or upload PCM WAV');
  }

  let offset = 12;
  let audioFormat = 1;
  let numChannels = 1;
  let sampleRate = 16000;
  let bitsPerSample = 16;
  let dataOffset = -1;
  let dataSize = 0;

  while (offset + 8 <= bytes.length) {
    const chunkId = String.fromCharCode(
      bytes[offset],
      bytes[offset + 1],
      bytes[offset + 2],
      bytes[offset + 3]
    );
    const chunkSize = view.getUint32(offset + 4, true);
    const payloadStart = offset + 8;

    if (chunkId === 'fmt ' && payloadStart + 16 <= bytes.length) {
      audioFormat = view.getUint16(payloadStart, true);
      numChannels = view.getUint16(payloadStart + 2, true);
      sampleRate = view.getUint32(payloadStart + 4, true);
      bitsPerSample = view.getUint16(payloadStart + 14, true);
    } else if (chunkId === 'data') {
      dataOffset = payloadStart;
      dataSize = Math.min(chunkSize, bytes.length - payloadStart);
      break;
    }

    offset = payloadStart + chunkSize + (chunkSize % 2);
  }

  if (dataOffset < 0 || dataSize <= 0) {
    throw new Error('WAV file contains no audio data chunk');
  }
  if (audioFormat !== 1 && audioFormat !== 3) {
    throw new Error(`Unsupported WAV encoding format (${audioFormat}); PCM or IEEE Float WAV expected`);
  }

  const bytesPerSample = Math.max(1, bitsPerSample >> 3);
  const frameCount = Math.floor(dataSize / (bytesPerSample * numChannels));
  const mono = new Float32Array(frameCount);

  for (let i = 0; i < frameCount; i++) {
    let sum = 0;
    for (let ch = 0; ch < numChannels; ch++) {
      const pos = dataOffset + (i * numChannels + ch) * bytesPerSample;
      let val = 0;
      if (audioFormat === 3 && bitsPerSample === 32) {
        val = view.getFloat32(pos, true);
      } else if (bitsPerSample === 16) {
        val = view.getInt16(pos, true) / 32768;
      } else if (bitsPerSample === 24) {
        let b = bytes[pos] | (bytes[pos + 1] << 8) | (bytes[pos + 2] << 16);
        if (b & 0x800000) b |= ~0xffffff;
        val = b / 8388608;
      } else if (bitsPerSample === 8) {
        val = (bytes[pos] - 128) / 128;
      } else if (bitsPerSample === 32) {
        val = view.getInt32(pos, true) / 2147483648;
      }
      sum += val;
    }
    mono[i] = sum / numChannels;
  }

  return { samples: mono, sampleRate };
}

export function encodeMonoWav(samples: Float32Array, sampleRate = TARGET_SAMPLE_RATE): Uint8Array {
  const dataBytes = samples.length * 2;
  const buf = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buf);
  const out = new Uint8Array(buf);

  const writeStr = (off: number, str: string) => {
    for (let i = 0; i < str.length; i++) out[off + i] = str.charCodeAt(i);
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataBytes, true);

  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, s < 0 ? Math.round(s * 32768) : Math.round(s * 32767), true);
  }
  return out;
}

// --- 2. Radix-2 Cooley-Tukey FFT & Hann Window ---

const HANN_1024 = (() => {
  const w = new Float32Array(FRAME_SIZE);
  for (let i = 0; i < FRAME_SIZE; i++) {
    w[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (FRAME_SIZE - 1)));
  }
  return w;
})();

function fftMagnitude1024(frame: Float32Array): Float32Array {
  const N = FRAME_SIZE;
  const re = new Float32Array(N);
  const im = new Float32Array(N);

  for (let i = 0; i < N; i++) {
    re[i] = (frame[i] ?? 0) * HANN_1024[i];
  }

  // Bit-reversal permutation
  let j = 0;
  for (let i = 0; i < N; i++) {
    if (i < j) {
      const tr = re[i];
      re[i] = re[j];
      re[j] = tr;
    }
    let m = N >> 1;
    while (m >= 1 && j >= m) {
      j -= m;
      m >>= 1;
    }
    j += m;
  }

  for (let size = 2; size <= N; size <<= 1) {
    const half = size >> 1;
    const step = (-2 * Math.PI) / size;
    for (let i = 0; i < N; i += size) {
      for (let k = 0; k < half; k++) {
        const angle = k * step;
        const wr = Math.cos(angle);
        const wi = Math.sin(angle);
        const idx1 = i + k;
        const idx2 = idx1 + half;
        const tr = wr * re[idx2] - wi * im[idx2];
        const ti = wr * im[idx2] + wi * re[idx2];
        re[idx2] = re[idx1] - tr;
        im[idx2] = im[idx1] - ti;
        re[idx1] += tr;
        im[idx1] += ti;
      }
    }
  }

  const bins = N >> 1;
  const mag = new Float32Array(bins);
  for (let k = 0; k < bins; k++) {
    mag[k] = Math.hypot(re[k], im[k]);
  }
  return mag;
}

// --- 3. Mel Filterbank (13 MFCCs) ---

function hzToMel(hz: number): number {
  return 2595 * Math.log10(1 + hz / 700);
}
function melToHz(mel: number): number {
  return 700 * (Math.pow(10, mel / 2595) - 1);
}

const MEL_FILTERS_26 = (() => {
  const numFilters = 26;
  const bins = FRAME_SIZE >> 1;
  const lowMel = hzToMel(80);
  const highMel = hzToMel(7600);
  const melPoints: number[] = [];
  for (let i = 0; i < numFilters + 2; i++) {
    melPoints.push(lowMel + ((highMel - lowMel) * i) / (numFilters + 1));
  }
  const binPoints = melPoints.map((m) => Math.floor(((FRAME_SIZE + 1) * melToHz(m)) / TARGET_SAMPLE_RATE));

  const filters: Float32Array[] = [];
  for (let m = 1; m <= numFilters; m++) {
    const f = new Float32Array(bins);
    const start = Math.max(0, binPoints[m - 1]);
    const center = Math.max(start + 1, binPoints[m]);
    const end = Math.min(bins - 1, Math.max(center + 1, binPoints[m + 1]));
    for (let k = start; k < center; k++) {
      f[k] = (k - start) / Math.max(1, center - start);
    }
    for (let k = center; k <= end; k++) {
      f[k] = (end - k) / Math.max(1, end - center);
    }
    filters.push(f);
  }
  return filters;
})();

function computeMfcc13(mag: Float32Array): number[] {
  const logMel = new Float32Array(MEL_FILTERS_26.length);
  for (let m = 0; m < MEL_FILTERS_26.length; m++) {
    const filter = MEL_FILTERS_26[m];
    let energy = 1e-8;
    for (let k = 0; k < mag.length; k++) {
      energy += mag[k] * mag[k] * filter[k];
    }
    logMel[m] = Math.log(energy);
  }

  // DCT-II keeping coefficients 1..13 (skipping C0 overall volume)
  const coeffs: number[] = [];
  const M = logMel.length;
  for (let c = 1; c <= 13; c++) {
    let sum = 0;
    for (let m = 0; m < M; m++) {
      sum += logMel[m] * Math.cos((Math.PI * c * (m + 0.5)) / M);
    }
    coeffs.push(Number((sum * Math.sqrt(2 / M)).toFixed(4)));
  }
  return coeffs;
}

// --- 4. Chromagram (12 Pitch Classes C..B) ---

function computeChroma12(mag: Float32Array, sampleRate = TARGET_SAMPLE_RATE): number[] {
  const chroma = new Float32Array(12);
  const binHz = sampleRate / FRAME_SIZE;
  const minBin = Math.max(1, Math.floor(75 / binHz));
  const maxBin = Math.min(mag.length - 1, Math.ceil(2400 / binHz));

  for (let k = minBin; k <= maxBin; k++) {
    const m = mag[k];
    if (m <= 1e-4) continue;
    const freq = k * binHz;
    const midi = 69 + 12 * Math.log2(freq / 440);
    const nearest = Math.round(midi);
    const pc = ((nearest % 12) + 12) % 12;
    const dist = Math.abs(midi - nearest);
    const weight = Math.max(0, 1 - dist * 1.6);
    chroma[pc] += m * m * weight;
  }

  let norm = 0;
  for (let i = 0; i < 12; i++) norm += chroma[i] * chroma[i];
  norm = Math.sqrt(norm) || 1;
  return Array.from(chroma, (v) => Number((v / norm).toFixed(4)));
}

// --- 5. YIN Pitch Detector (75Hz .. 2200Hz: Singing, Humming & Whistling) ---

export function detectPitchYin(
  frame: Float32Array,
  sampleRate = TARGET_SAMPLE_RATE
): { hz: number | null; harmonicity: number } {
  const halfLen = frame.length >> 1;
  const minLag = Math.max(4, Math.floor(sampleRate / 2200)); // up to 2200Hz (whistle)
  const maxLag = Math.min(halfLen - 2, Math.floor(sampleRate / 75)); // down to 75Hz (bass singing)

  let energy = 0;
  for (let i = 0; i < halfLen; i++) energy += frame[i] * frame[i];
  if (energy < 1e-6) return { hz: null, harmonicity: 0 };

  const diff = new Float32Array(maxLag + 1);
  for (let tau = 1; tau <= maxLag; tau++) {
    let sum = 0;
    for (let i = 0; i < halfLen; i++) {
      const d = frame[i] - frame[i + tau];
      sum += d * d;
    }
    diff[tau] = sum;
  }

  const cmndf = new Float32Array(maxLag + 1);
  cmndf[0] = 1;
  let runningSum = 0;
  for (let tau = 1; tau <= maxLag; tau++) {
    runningSum += diff[tau];
    cmndf[tau] = runningSum > 0 ? (diff[tau] * tau) / runningSum : 1;
  }

  // Absolute threshold YIN search (slightly relaxed 0.24 to tolerate vibrato & humming harmonics)
  const threshold = 0.24;
  let chosenTau = -1;
  let globalMinVal = 1;
  let globalMinTau = minLag;

  for (let tau = minLag; tau <= maxLag; tau++) {
    if (cmndf[tau] < globalMinVal) {
      globalMinVal = cmndf[tau];
      globalMinTau = tau;
    }
    if (cmndf[tau] < threshold) {
      let localTau = tau;
      while (localTau + 1 <= maxLag && cmndf[localTau + 1] < cmndf[localTau]) {
        localTau++;
      }
      chosenTau = localTau;
      break;
    }
  }

  if (chosenTau === -1 && globalMinVal < 0.34) {
    chosenTau = globalMinTau;
  }
  if (chosenTau <= 0) {
    return { hz: null, harmonicity: Math.max(0, 1 - globalMinVal) };
  }

  // Parabolic interpolation for sub-sample frequency precision
  let betterTau = chosenTau;
  if (chosenTau > minLag && chosenTau < maxLag) {
    const s0 = cmndf[chosenTau - 1];
    const s1 = cmndf[chosenTau];
    const s2 = cmndf[chosenTau + 1];
    const denom = 2 * s1 - s2 - s0;
    if (Math.abs(denom) > 1e-8) {
      betterTau += (s2 - s0) / (2 * denom);
    }
  }

  const hz = sampleRate / Math.max(minLag, betterTau);
  const harmonicity = Math.max(0, Math.min(1, 1 - cmndf[chosenTau]));
  return { hz, harmonicity };
}

function medianFilter(values: number[], window = 5): number[] {
  if (values.length < 3) return values;
  const half = Math.floor(window / 2);
  return values.map((_, idx) => {
    const slice = values.slice(Math.max(0, idx - half), Math.min(values.length, idx + half + 1)).sort((a, b) => a - b);
    return slice[Math.floor(slice.length / 2)];
  });
}

function compressPitchContourToNotes(midiContour: number[]): { notes: number[]; intervals: number[] } {
  if (midiContour.length === 0) return { notes: [], intervals: [] };
  const notes: number[] = [];
  let currentCluster: number[] = [midiContour[0]];

  for (let i = 1; i < midiContour.length; i++) {
    const clusterMean = currentCluster.reduce((a, b) => a + b, 0) / currentCluster.length;
    if (Math.abs(midiContour[i] - clusterMean) <= 0.75) {
      currentCluster.push(midiContour[i]);
    } else {
      if (currentCluster.length >= 2) {
        notes.push(Number((clusterMean).toFixed(2)));
      }
      currentCluster = [midiContour[i]];
    }
  }
  if (currentCluster.length >= 2) {
    const mean = currentCluster.reduce((a, b) => a + b, 0) / currentCluster.length;
    notes.push(Number(mean.toFixed(2)));
  }

  if (notes.length === 0 && midiContour.length > 0) {
    notes.push(Number(midiContour[0].toFixed(2)));
  }

  // Filter out micro-glides (< 0.45 semitone) and compute intervals
  const mergedNotes: number[] = [];
  for (const n of notes) {
    if (mergedNotes.length === 0 || Math.abs(n - mergedNotes[mergedNotes.length - 1]) >= 0.45) {
      mergedNotes.push(n);
    }
  }

  const intervals: number[] = [];
  for (let i = 1; i < mergedNotes.length; i++) {
    intervals.push(Number((mergedNotes[i] - mergedNotes[i - 1]).toFixed(2)));
  }

  return { notes: mergedNotes, intervals };
}

// --- 6. Constellation Peak-Pair Fingerprint Hashing ---

const FINGERPRINT_BANDS: Array<[number, number]> = [
  [5, 13],   // ~80-200Hz
  [13, 26],  // ~200-400Hz
  [26, 52],  // ~400-800Hz
  [52, 96],  // ~800-1500Hz
  [96, 180], // ~1500-2800Hz
  [180, 340] // ~2800-5300Hz
];

function extractSpectralPeaksPerFrame(magnitudes: Float32Array[]): number[][] {
  return magnitudes.map((mag) => {
    const peaks: number[] = [];
    for (const [lo, hi] of FINGERPRINT_BANDS) {
      let bestBin = -1;
      let bestVal = 0;
      let bandSum = 0;
      for (let b = lo; b < Math.min(hi, mag.length); b++) {
        bandSum += mag[b];
        if (mag[b] > bestVal) {
          bestVal = mag[b];
          bestBin = b;
        }
      }
      const bandMean = bandSum / Math.max(1, hi - lo);
      if (bestBin > 0 && bestVal > bandMean * 2.1 && bestVal > 0.35) {
        peaks.push(bestBin);
      }
    }
    return peaks;
  });
}

function buildConstellationHashes(framePeaks: number[][]): Array<{ hash: number; timeBin: number }> {
  const hashes: Array<{ hash: number; timeBin: number }> = [];
  for (let t1 = 0; t1 < framePeaks.length; t1++) {
    const p1List = framePeaks[t1];
    for (const f1 of p1List) {
      for (let dt = 2; dt <= 16 && t1 + dt < framePeaks.length; dt += 2) {
        for (const f2 of framePeaks[t1 + dt]) {
          // 30-bit unsigned hash (fits cleanly inside signed 32-bit SQLite INTEGER)
          const hash = ((f1 & 0x1ff) << 20) | ((f2 & 0x1ff) << 11) | (dt & 0x7ff);
          hashes.push({ hash, timeBin: t1 });
        }
      }
    }
  }
  return hashes.slice(0, 1800);
}

// --- 7. Main Feature Extraction Pipeline ---

export function extractAudioFeatures(
  rawSamples: Float32Array,
  inputSampleRate = TARGET_SAMPLE_RATE
): AudioFeaturePayload {
  const samples =
    inputSampleRate === TARGET_SAMPLE_RATE
      ? rawSamples
      : resampleLinear(rawSamples, inputSampleRate, TARGET_SAMPLE_RATE);

  const durationMs = Math.round((samples.length / TARGET_SAMPLE_RATE) * 1000);
  if (samples.length < TARGET_SAMPLE_RATE * 0.7) {
    return {
      sampleRate: TARGET_SAMPLE_RATE,
      durationMs,
      activeDurationMs: 0,
      voicedFrameCount: 0,
      meanHarmonicity: 0,
      snrDb: 0,
      signalQuality: 'too_short',
      contourMidi: [],
      compressedNotes: [],
      intervals: [],
      chromaFrames: [],
      chromaMean: new Array(12).fill(0),
      mfccMean: new Array(13).fill(0),
      fingerprints: [],
    };
  }

  // DC removal + gentle high-pass pre-emphasis to remove 50/60Hz mic rumble
  let dc = 0;
  for (let i = 0; i < samples.length; i++) dc += samples[i];
  dc /= samples.length;

  const clean = new Float32Array(samples.length);
  let prev = 0;
  for (let i = 0; i < samples.length; i++) {
    const x = samples[i] - dc;
    clean[i] = x - 0.92 * prev;
    prev = x;
  }

  // Frame pass 1: RMS energy + FFT spectra
  const frameCount = Math.max(0, Math.floor((clean.length - FRAME_SIZE) / HOP_SIZE) + 1);
  const frameRms = new Float32Array(frameCount);
  const frameMag: Float32Array[] = [];

  for (let f = 0; f < frameCount; f++) {
    const start = f * HOP_SIZE;
    const slice = clean.subarray(start, start + FRAME_SIZE);
    let e = 0;
    for (let i = 0; i < slice.length; i++) e += slice[i] * slice[i];
    frameRms[f] = Math.sqrt(e / slice.length);
    frameMag.push(fftMagnitude1024(slice));
  }

  // Estimate adaptive noise floor (10th percentile RMS) & spectral noise floor.
  // When audio is continuous singing/playing without silent pauses (p90 <= p10 * 2.5),
  // p10 is still active signal energy — do not raise the gate above the melody itself!
  const sortedRms = Array.from(frameRms).sort((a, b) => a - b);
  const p10 = sortedRms[Math.floor(sortedRms.length * 0.1)] || 0.002;
  const p90 = sortedRms[Math.floor(sortedRms.length * 0.9)] || p10;
  const hasSilentGaps = p90 > p10 * 2.4;
  const noiseFloor = hasSilentGaps ? p10 : p10 * 0.35;
  const peakRms = sortedRms[Math.floor(sortedRms.length * 0.95)] || noiseFloor;
  const snrDb = Number((20 * Math.log10((peakRms + 1e-6) / (noiseFloor + 1e-6))).toFixed(2));
  const vadThreshold = Math.max(noiseFloor * 1.45, 0.006);

  const spectralNoise = new Float32Array(FRAME_SIZE >> 1);
  let quietCount = 0;
  if (hasSilentGaps) {
    for (let f = 0; f < frameCount; f++) {
      if (frameRms[f] <= vadThreshold) {
        quietCount++;
        const mag = frameMag[f];
        for (let k = 0; k < spectralNoise.length; k++) spectralNoise[k] += mag[k];
      }
    }
    if (quietCount > 0) {
      for (let k = 0; k < spectralNoise.length; k++) spectralNoise[k] /= quietCount;
    }
  }

  // Frame pass 2: Pitch (YIN), Noise-Subtracted Chroma, MFCC on active frames
  const rawPitchMidi: number[] = [];
  const harmonicities: number[] = [];
  const chromaFrames: number[][] = [];
  const mfccAccum = new Float32Array(13);
  const activeMagnitudes: Float32Array[] = [];

  for (let f = 0; f < frameCount; f++) {
    if (frameRms[f] < vadThreshold) continue;
    const start = f * HOP_SIZE;
    const rawSlice = samples.subarray(start, start + FRAME_SIZE); // raw (non-pre-emphasized) preserves warm humming fundamental!

    // Spectral subtraction on magnitude for cleaner chroma/MFCC
    const denoisedMag = new Float32Array(frameMag[f].length);
    for (let k = 0; k < denoisedMag.length; k++) {
      denoisedMag[k] = Math.max(0, frameMag[f][k] - 0.7 * spectralNoise[k]);
    }

    const { hz, harmonicity } = detectPitchYin(rawSlice, TARGET_SAMPLE_RATE);
    if (hz && harmonicity >= 0.52) {
      const midi = 69 + 12 * Math.log2(hz / 440);
      rawPitchMidi.push(midi);
      harmonicities.push(harmonicity);
      chromaFrames.push(computeChroma12(denoisedMag, TARGET_SAMPLE_RATE));
      const mfcc = computeMfcc13(denoisedMag);
      for (let c = 0; c < 13; c++) mfccAccum[c] += mfcc[c];
      activeMagnitudes.push(denoisedMag);
    }
  }

  const voicedFrameCount = rawPitchMidi.length;
  const activeDurationMs = Math.round(voicedFrameCount * (HOP_SIZE / TARGET_SAMPLE_RATE) * 1000);
  const meanHarmonicity =
    harmonicities.length > 0
      ? Number((harmonicities.reduce((a, b) => a + b, 0) / harmonicities.length).toFixed(3))
      : 0;

  if (activeDurationMs < 550 || voicedFrameCount < 14) {
    return {
      sampleRate: TARGET_SAMPLE_RATE,
      durationMs,
      activeDurationMs,
      voicedFrameCount,
      meanHarmonicity,
      snrDb,
      signalQuality: voicedFrameCount < 6 && durationMs >= 800 ? 'too_noisy' : 'too_short',
      contourMidi: [],
      compressedNotes: [],
      intervals: [],
      chromaFrames: [],
      chromaMean: new Array(12).fill(0),
      mfccMean: new Array(13).fill(0),
      fingerprints: [],
    };
  }

  // Smooth & downsample pitch contour to ~12 Hz (compact, robust to vibrato)
  const smoothedMidi = medianFilter(rawPitchMidi, 5);
  const step = Math.max(1, Math.round(smoothedMidi.length / Math.min(180, Math.max(16, Math.round(activeDurationMs / 80)))));
  const compactContour: number[] = [];
  for (let i = 0; i < smoothedMidi.length; i += step) {
    compactContour.push(Number(smoothedMidi[i].toFixed(2)));
  }

  // Mean-center chroma & MFCC
  const chromaMean = new Array(12).fill(0);
  for (const cf of chromaFrames) {
    for (let i = 0; i < 12; i++) chromaMean[i] += cf[i];
  }
  const cNorm = Math.hypot(...chromaMean) || 1;
  for (let i = 0; i < 12; i++) chromaMean[i] = Number((chromaMean[i] / cNorm).toFixed(4));

  const mfccMean = Array.from(mfccAccum, (v) => v / Math.max(1, voicedFrameCount));
  const mNorm = Math.hypot(...mfccMean) || 1;
  for (let i = 0; i < 13; i++) mfccMean[i] = Number((mfccMean[i] / mNorm).toFixed(4));

  // Downsample chroma frames (~10 fps) so JSON payload stays tiny (<25KB)
  const chromaStep = Math.max(1, Math.floor(chromaFrames.length / 120));
  const compactChromaFrames: number[][] = [];
  for (let i = 0; i < chromaFrames.length; i += chromaStep) {
    compactChromaFrames.push(chromaFrames[i]);
  }

  const { notes: compressedNotes, intervals } = compressPitchContourToNotes(smoothedMidi);
  const framePeaks = extractSpectralPeaksPerFrame(activeMagnitudes);
  const fingerprints = buildConstellationHashes(framePeaks);

  return {
    sampleRate: TARGET_SAMPLE_RATE,
    durationMs,
    activeDurationMs,
    voicedFrameCount,
    meanHarmonicity,
    snrDb,
    signalQuality: 'ok',
    contourMidi: compactContour,
    compressedNotes,
    intervals,
    chromaFrames: compactChromaFrames,
    chromaMean,
    mfccMean,
    fingerprints,
  };
}

// --- 8. Matching & Similarity Algorithms (Subsequence DTW, Chroma Rotation, Interval Edit, Fingerprint Votes) ---

function cosineSim(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb);
  return denom > 1e-8 ? dot / denom : 0;
}

export function bestChromaRotationSimilarity(queryChroma: number[], refChroma: number[]): { score: number; shift: number } {
  let bestScore = -1;
  let bestShift = 0;
  for (let shift = 0; shift < 12; shift++) {
    const rotated = new Array(12);
    for (let i = 0; i < 12; i++) rotated[(i + shift) % 12] = queryChroma[i];
    const sim = cosineSim(rotated, refChroma);
    if (sim > bestScore) {
      bestScore = sim;
      bestShift = shift;
    }
  }
  return { score: Math.max(0, bestScore), shift: bestShift };
}

function meanCenter(seq: number[]): number[] {
  if (seq.length === 0) return [];
  const mean = seq.reduce((a, b) => a + b, 0) / seq.length;
  return seq.map((v) => v - mean);
}

/**
 * Pitch-invariant, tempo-tolerant Subsequence Dynamic Time Warping:
 * Matches query contour Q against ANY contiguous window inside reference contour R,
 * allowing ±50% local tempo stretch/compression and octave/key transposition.
 */
export function subsequenceDtwMelodyScore(queryContour: number[], refContour: number[]): number {
  if (queryContour.length < 4 || refContour.length < 4) return 0;

  // Test query both as full contour and resampled to reference density if query is longer than ref
  const qNorm = meanCenter(queryContour);
  const M = qNorm.length;
  const N = refContour.length;

  // Estimate transposition offset using sliding-window mean alignment (handles partial segments cleanly)
  const stride = Math.max(1, Math.floor(N / 24));
  const candidateStarts: number[] = [];
  for (let s = 0; s < N; s += stride) candidateStarts.push(s);

  // Also test global subsequence DTW using local slope-free normalized cost on first-order delta + local zero-mean
  const qMean = queryContour.reduce((a, b) => a + b, 0) / M;
  const dp = new Float32Array((M + 1) * (N + 1)).fill(Infinity);
  for (let j = 0; j <= N; j++) dp[j] = 0; // open start anywhere in reference

  // Approximate local transposition dynamically via rolling reference mean over M-sized window
  const prefixRef = new Float32Array(N + 1);
  for (let j = 0; j < N; j++) prefixRef[j + 1] = prefixRef[j] + refContour[j];

  const winLen = Math.min(N, M);
  const localMeanAt = (j: number): number => {
    const end = Math.min(N, Math.max(winLen, j + Math.floor(winLen / 2)));
    const start = Math.max(0, end - winLen);
    return (prefixRef[end] - prefixRef[start]) / Math.max(1, end - start);
  };

  for (let i = 1; i <= M; i++) {
    const qVal = queryContour[i - 1] - qMean;
    const qDelta = i > 1 ? queryContour[i - 1] - queryContour[i - 2] : 0;
    const rowOff = i * (N + 1);
    const prevOff = (i - 1) * (N + 1);

    for (let j = 1; j <= N; j++) {
      const rCentered = refContour[j - 1] - localMeanAt(j - 1);
      const rDelta = j > 1 ? refContour[j - 1] - refContour[j - 2] : 0;
      const pitchDiff = Math.abs(qVal - rCentered);
      const deltaDiff = Math.abs(qDelta - rDelta);
      const cost = Math.min(8, pitchDiff * 0.72 + deltaDiff * 0.48);

      const bestPrev = Math.min(dp[prevOff + j - 1], dp[prevOff + j] + 0.15, dp[rowOff + j - 1] + 0.15);
      dp[rowOff + j] = cost + bestPrev;
    }
  }

  let bestEndCost = Infinity;
  const lastRow = M * (N + 1);
  for (let j = Math.min(N, Math.floor(M * 0.45)); j <= N; j++) {
    if (dp[lastRow + j] < bestEndCost) bestEndCost = dp[lastRow + j];
  }

  // Also test windowed mean-centered comparison over candidate windows (boosts exact transposed partial hits!)
  let bestWindowScore = 0;
  for (const s of candidateStarts) {
    const end = Math.min(N, s + Math.round(M * 1.35));
    if (end - s < Math.max(4, Math.floor(M * 0.55))) continue;
    const sub = meanCenter(refContour.slice(s, end));
    // Resample qNorm to sub.length for fast tempo-aligned check & ±20% stretch
    for (const scale of [0.72, 0.85, 1.0, 1.18, 1.32]) {
      const targetLen = Math.max(4, Math.min(sub.length, Math.round(M * scale)));
      let err = 0;
      for (let k = 0; k < targetLen; k++) {
        const qi = Math.min(M - 1, Math.floor((k / targetLen) * M));
        const ri = Math.min(sub.length - 1, k);
        err += Math.abs(qNorm[qi] - sub[ri]);
      }
      const meanErr = err / targetLen;
      const sScore = Math.exp(-meanErr / 2.2);
      if (sScore > bestWindowScore) bestWindowScore = sScore;
    }
  }

  const avgCost = bestEndCost / M;
  const dtwScore = Math.exp(-avgCost / 2.1);
  return Number(Math.max(dtwScore, bestWindowScore).toFixed(4));
}

export function intervalSequenceMatchScore(queryIntervals: number[], refIntervals: number[]): number {
  if (queryIntervals.length < 2 || refIntervals.length < 2) return 0;
  const M = queryIntervals.length;
  const N = refIntervals.length;

  // Subsequence Levenshtein-like tolerance (allows +/- 1.1 semitone & tempo insertions/deletions)
  const dp = new Float32Array((M + 1) * (N + 1)).fill(Infinity);
  for (let j = 0; j <= N; j++) dp[j] = 0;

  for (let i = 1; i <= M; i++) {
    const row = i * (N + 1);
    const prev = (i - 1) * (N + 1);
    for (let j = 1; j <= N; j++) {
      const diff = Math.abs(queryIntervals[i - 1] - refIntervals[j - 1]);
      const subCost = Math.min(1, diff / 2.5);
      dp[row + j] = Math.min(
        dp[prev + j - 1] + subCost,
        dp[prev + j] + 0.65,
        dp[row + j - 1] + 0.45
      );
    }
  }

  let best = Infinity;
  const last = M * (N + 1);
  for (let j = Math.min(N, Math.max(2, Math.floor(M * 0.5))); j <= N; j++) {
    if (dp[last + j] < best) best = dp[last + j];
  }
  const normalizedDist = best / M;
  return Number(Math.max(0, Math.min(1, 1 - normalizedDist)).toFixed(4));
}

export function chromaSequenceMatchScore(queryFrames: number[][], refFrames: number[][]): number {
  if (queryFrames.length < 3 || refFrames.length < 3) return 0;
  const M = queryFrames.length;
  const N = refFrames.length;

  let bestOverall = 0;
  for (let shift = 0; shift < 12; shift++) {
    // Subsequence alignment across reference chroma frames
    const stride = Math.max(1, Math.floor(N / 20));
    for (let start = 0; start < N; start += stride) {
      if (start + Math.floor(M * 0.6) >= N) break;
      let sum = 0;
      const cmpLen = Math.min(M, N - start);
      for (let i = 0; i < cmpLen; i++) {
        const q = queryFrames[i];
        const r = refFrames[start + i];
        let dot = 0;
        for (let b = 0; b < 12; b++) dot += q[b] * r[(b + shift) % 12];
        sum += dot;
      }
      const avg = sum / Math.max(1, cmpLen);
      if (avg > bestOverall) bestOverall = avg;
    }
  }
  return Number(Math.max(0, Math.min(1, bestOverall)).toFixed(4));
}

export interface MelodyCandidateProfile {
  contourMidi: number[];
  intervals: number[];
  chromaMean: number[];
  chromaFrames: number[][];
  mfccMean: number[];
  fingerprintVoteScore: number; // 0..1 precomputed from indexed SQLite hash hits
}

export function scoreAudioQueryAgainstCandidate(
  query: AudioFeaturePayload,
  candidate: MelodyCandidateProfile
): {
  totalScore: number;
  confidencePct: number;
  breakdown: {
    melodyScore: number;
    chromaScore: number;
    intervalScore: number;
    fingerprintScore: number;
    mfccScore: number;
  };
} {
  const melodyScore = subsequenceDtwMelodyScore(query.contourMidi, candidate.contourMidi);
  const intervalScore = intervalSequenceMatchScore(query.intervals, candidate.intervals);

  const chromaMeanRot = bestChromaRotationSimilarity(query.chromaMean, candidate.chromaMean).score;
  const chromaSeq = chromaSequenceMatchScore(query.chromaFrames, candidate.chromaFrames);
  const chromaScore = Number((0.45 * chromaMeanRot + 0.55 * chromaSeq).toFixed(4));

  const mfccScore = Number(Math.max(0, cosineSim(query.mfccMean, candidate.mfccMean)).toFixed(4));
  const fingerprintScore = Number(Math.max(0, Math.min(1, candidate.fingerprintVoteScore)).toFixed(4));

  // Weighted fusion: prioritize pitch-invariant melody + intervals + chroma so singing/humming/whistling works,
  // while fingerprint + MFCC give decisive precision for direct recordings!
  let totalScore: number;
  if (fingerprintScore >= 0.35) {
    totalScore =
      0.34 * melodyScore +
      0.22 * chromaScore +
      0.16 * intervalScore +
      0.20 * fingerprintScore +
      0.08 * mfccScore;
  } else {
    // Humming / singing / whistling mode (different voice timbre from organ/piano seed)
    totalScore =
      0.46 * melodyScore +
      0.26 * chromaScore +
      0.22 * intervalScore +
      0.04 * mfccScore +
      0.02 * fingerprintScore;
  }

  const clamped = Math.max(0, Math.min(1, totalScore));
  const confidencePct = Math.round(clamped * 100);

  return {
    totalScore: Number(clamped.toFixed(4)),
    confidencePct,
    breakdown: {
      melodyScore: Math.round(melodyScore * 100) / 100,
      chromaScore: Math.round(chromaScore * 100) / 100,
      intervalScore: Math.round(intervalScore * 100) / 100,
      fingerprintScore: Math.round(fingerprintScore * 100) / 100,
      mfccScore: Math.round(mfccScore * 100) / 100,
    },
  };
}
