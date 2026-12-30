// © 2026 Jonathan. All Rights Reserved.
import type { AudioChannelState } from '../shared/studioTypes';
import { buildDefaultAudioChannels, clampPan, isChannelClipping } from '../shared/studioUtils';

interface InternalAudioChannelNodes {
  inputNode: GainNode;
  gateGain: GainNode;
  highPass: BiquadFilterNode;
  eqLow: BiquadFilterNode;
  eqMid: BiquadFilterNode;
  eqHigh: BiquadFilterNode;
  compressor: DynamicsCompressorNode;
  faderGain: GainNode;
  panner: StereoPannerNode;
  analyser: AnalyserNode;
  monitorTapGain: GainNode;
  connectedToPlaybackBus: boolean;
  dataArray: Uint8Array<ArrayBuffer>;
  peakDb: number;
  peakHoldAt: number;
  clipHoldUntil: number;
}

export interface ChannelMeterReading {
  levelDb: number;
  peakDb: number;
  clipping: boolean;
}

/**
 * Checks whether an HTMLMediaElement's current source can safely pass through
 * Web Audio createMediaElementSource() without being silenced by CORS rules.
 * Same-origin paths, blob:, data:, and explicitly CORS-enabled URLs are safe.
 */
export function isMediaElementCorsSafeForWebAudio(element: HTMLMediaElement): boolean {
  const rawSrc = element.currentSrc || element.getAttribute('src') || element.src || '';
  if (!rawSrc) return false;
  if (rawSrc.startsWith('blob:') || rawSrc.startsWith('data:')) return true;
  if (rawSrc.startsWith('/') && !rawSrc.startsWith('//')) return true;
  if (typeof window === 'undefined' || !window.location?.origin) return false;
  try {
    const parsed = new URL(rawSrc, window.location.origin);
    if (parsed.origin === window.location.origin) return true;
    return element.crossOrigin === 'anonymous' || element.crossOrigin === 'use-credentials';
  } catch {
    return false;
  }
}

export class StudioAudioMixer {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private monitorBusGain: GainNode | null = null;
  private monitorGain: GainNode | null = null;
  private playbackBusGain: GainNode | null = null;
  private playbackMasterGain: GainNode | null = null;
  private playbackLimiter: DynamicsCompressorNode | null = null;
  private limiter: DynamicsCompressorNode | null = null;
  private destination: MediaStreamAudioDestinationNode | null = null;
  private channels = new Map<string, InternalAudioChannelNodes>();
  private streamSources = new Map<string, MediaStreamAudioSourceNode>();
  private mediaElementSources = new WeakMap<HTMLMediaElement, MediaElementAudioSourceNode>();
  private mediaElementChannels = new Map<HTMLMediaElement, string>();
  private masterAnalyser: AnalyserNode | null = null;
  private masterData: Uint8Array<ArrayBuffer> = new Uint8Array(new ArrayBuffer(256));
  private masterPeakDb = -60;
  private masterPeakHoldAt = 0;
  private masterClipHoldUntil = 0;
  private disposed = false;

  private channelConfigs: AudioChannelState[] = buildDefaultAudioChannels();

  private isPlaybackChannel(id: string): boolean {
    const cfg = this.channelConfigs.find((c) => c.id === id);
    if (cfg) {
      return cfg.kind === 'media' || cfg.kind === 'presentation';
    }
    return id === 'media' || id === 'presentation';
  }

  private createChannelNodes(id: string): InternalAudioChannelNodes | null {
    if (!this.ctx || !this.masterGain) return null;
    const existing = this.channels.get(id);
    if (existing) return existing;

    const inputNode = this.ctx.createGain();
    const gateGain = this.ctx.createGain();

    const highPass = this.ctx.createBiquadFilter();
    highPass.type = 'highpass';
    highPass.frequency.value = 20;
    highPass.Q.value = 0.707;

    const eqLow = this.ctx.createBiquadFilter();
    eqLow.type = 'lowshelf';
    eqLow.frequency.value = 110;

    const eqMid = this.ctx.createBiquadFilter();
    eqMid.type = 'peaking';
    eqMid.frequency.value = 1200;
    eqMid.Q.value = 1.0;

    const eqHigh = this.ctx.createBiquadFilter();
    eqHigh.type = 'highshelf';
    eqHigh.frequency.value = 6500;

    const compressor = this.ctx.createDynamicsCompressor();
    compressor.threshold.value = -20;
    compressor.knee.value = 12;
    compressor.ratio.value = 1;
    compressor.attack.value = 0.005;
    compressor.release.value = 0.18;

    const faderGain = this.ctx.createGain();
    const panner = this.ctx.createStereoPanner();
    const analyser = this.ctx.createAnalyser();
    analyser.fftSize = 256;
    const dataArray = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));

    const monitorTapGain = this.ctx.createGain();
    monitorTapGain.gain.value = 0;

    inputNode.connect(gateGain);
    gateGain.connect(highPass);
    highPass.connect(eqLow);
    eqLow.connect(eqMid);
    eqMid.connect(eqHigh);
    eqHigh.connect(compressor);
    compressor.connect(faderGain);
    faderGain.connect(panner);
    panner.connect(analyser);
    analyser.connect(this.masterGain);

    // Live inputs (mic/external/aux) route through monitorTapGain -> monitorBusGain (default 0, zero feedback).
    // Internal playback channels (media/presentation) route through playbackBusGain -> ctx.destination.
    let connectedToPlaybackBus = false;
    if (this.isPlaybackChannel(id) && this.playbackBusGain) {
      analyser.connect(this.playbackBusGain);
      connectedToPlaybackBus = true;
    } else if (this.monitorBusGain) {
      analyser.connect(monitorTapGain);
      monitorTapGain.connect(this.monitorBusGain);
    }

    const nodes: InternalAudioChannelNodes = {
      inputNode,
      gateGain,
      highPass,
      eqLow,
      eqMid,
      eqHigh,
      compressor,
      faderGain,
      panner,
      analyser,
      monitorTapGain,
      connectedToPlaybackBus,
      dataArray,
      peakDb: -60,
      peakHoldAt: 0,
      clipHoldUntil: 0,
    };
    this.channels.set(id, nodes);
    return nodes;
  }

  public ensureInitialized(): MediaStream | null {
    if (this.disposed || typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.monitorBusGain = this.ctx.createGain();
      this.monitorGain = this.ctx.createGain();
      this.monitorGain.gain.value = 0;

      // Dedicated feedback-free speaker output for internal media & presentation channels only.
      this.playbackBusGain = this.ctx.createGain();
      this.playbackMasterGain = this.ctx.createGain();
      this.playbackLimiter = this.ctx.createDynamicsCompressor();
      this.playbackLimiter.threshold.value = -3;
      this.playbackLimiter.knee.value = 6;
      this.playbackLimiter.ratio.value = 12;
      this.playbackLimiter.attack.value = 0.003;
      this.playbackLimiter.release.value = 0.15;

      this.limiter = this.ctx.createDynamicsCompressor();
      this.limiter.threshold.value = -3;
      this.limiter.knee.value = 6;
      this.limiter.ratio.value = 12;
      this.limiter.attack.value = 0.003;
      this.limiter.release.value = 0.15;

      this.masterAnalyser = this.ctx.createAnalyser();
      this.masterAnalyser.fftSize = 256;
      this.masterData = new Uint8Array(new ArrayBuffer(this.masterAnalyser.frequencyBinCount));

      this.destination = this.ctx.createMediaStreamDestination();

      this.masterGain.connect(this.limiter);
      this.limiter.connect(this.masterAnalyser);
      this.masterAnalyser.connect(this.destination);

      this.playbackBusGain.connect(this.playbackMasterGain);
      this.playbackMasterGain.connect(this.playbackLimiter);
      this.playbackLimiter.connect(this.ctx.destination);

      this.monitorBusGain.connect(this.monitorGain);
      this.monitorGain.connect(this.ctx.destination);

      for (const ch of this.channelConfigs) {
        if (ch.kind !== 'master') {
          this.createChannelNodes(ch.id);
        }
      }
      this.applyAllRouting();
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }

    return this.destination?.stream || null;
  }

  public getAudioContextState(): AudioContextState | 'uninitialized' {
    return this.ctx ? this.ctx.state : 'uninitialized';
  }

  public resumeContext(): void {
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  public getChannelConfigs(): AudioChannelState[] {
    return this.channelConfigs;
  }

  public getMixedStream(): MediaStream | null {
    return this.ensureInitialized();
  }

  public syncChannelConfigs(channels: AudioChannelState[]): void {
    this.channelConfigs = channels;
    if (this.ctx) {
      for (const ch of channels) {
        if (ch.kind !== 'master' && !this.channels.has(ch.id)) {
          this.createChannelNodes(ch.id);
        }
      }
      this.applyAllRouting();
    }
  }

  public updateChannel(id: string, patch: Partial<AudioChannelState>): void {
    this.channelConfigs = this.channelConfigs.map((c) => (c.id === id ? { ...c, ...patch } : c));
    if (this.ctx) {
      this.applyAllRouting();
    }
  }

  public attachStreamSource(channelId: string, stream: MediaStream | null): void {
    this.ensureInitialized();
    if (!this.ctx) return;

    const prevSource = this.streamSources.get(channelId);
    if (prevSource) {
      try {
        prevSource.disconnect();
      } catch {
        // ignore disconnect error
      }
      this.streamSources.delete(channelId);
    }

    if (!stream || stream.getAudioTracks().length === 0) return;
    const nodes = this.createChannelNodes(channelId);
    if (!nodes) return;
    const src = this.ctx.createMediaStreamSource(stream);
    src.connect(nodes.inputNode);
    this.streamSources.set(channelId, src);
  }

  // Legacy alias kept for compatibility
  public attachMicStream(stream: MediaStream | null, channelId = 'mic-main'): void {
    this.attachStreamSource(channelId, stream);
  }

  /**
   * Attaches a same-origin (or CORS-enabled) HTMLMediaElement to the specified mixer channel.
   * Returns true if attached (or already attached to the same channel), false if safely skipped.
   * Never throws and never breaks native playback.
   */
  public attachMediaElement(channelId: string, element: HTMLMediaElement | null): boolean {
    if (!element || this.disposed) return false;
    const currentChannel = this.mediaElementChannels.get(element);
    if (currentChannel === channelId) {
      this.resumeContext();
      return true;
    }

    const existingNode = this.mediaElementSources.get(element);
    if (!existingNode && !isMediaElementCorsSafeForWebAudio(element)) {
      return false;
    }

    try {
      this.ensureInitialized();
      if (!this.ctx) return false;
      const nodes = this.createChannelNodes(channelId);
      if (!nodes) return false;

      let node = existingNode;
      if (!node) {
        node = this.ctx.createMediaElementSource(element);
        this.mediaElementSources.set(element, node);
      }
      try {
        node.disconnect();
      } catch {
        // ignore if not currently connected
      }
      node.connect(nodes.inputNode);
      this.mediaElementChannels.set(element, channelId);
      this.applyAllRouting();
      return true;
    } catch {
      // Never break native playback if Web Audio is unavailable or element is bound elsewhere
      return false;
    }
  }

  /**
   * Detaches an HTMLMediaElement from its current mixer channel input.
   * Keeps the MediaElementAudioSourceNode cached in the WeakMap so re-attaching
   * the same element never triggers InvalidStateError.
   */
  public detachMediaElement(element: HTMLMediaElement | null): boolean {
    if (!element) return false;
    const wasTracked = this.mediaElementChannels.has(element);
    if (!wasTracked) return false;
    this.mediaElementChannels.delete(element);
    const node = this.mediaElementSources.get(element);
    if (node) {
      try {
        node.disconnect();
      } catch {
        // ignore disconnect errors
      }
    }
    return true;
  }

  public isMediaElementAttached(element: HTMLMediaElement | null): boolean {
    if (!element) return false;
    return this.mediaElementChannels.has(element);
  }

  public getMediaElementChannel(element: HTMLMediaElement | null): string | null {
    if (!element) return null;
    return this.mediaElementChannels.get(element) ?? null;
  }

  public getAttachedMediaCount(channelId?: string): number {
    if (!channelId) return this.mediaElementChannels.size;
    let count = 0;
    for (const ch of this.mediaElementChannels.values()) {
      if (ch === channelId) count++;
    }
    return count;
  }

  public playTestTone(channelId = 'media', durationSec = 0.7): void {
    this.ensureInitialized();
    if (!this.ctx) return;
    const nodes = this.createChannelNodes(channelId);
    if (!nodes) return;
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    osc.type = 'sine';
    const freqMap: Record<string, number> = {
      'mic-main': 523.25,
      'mic-preacher': 587.33,
      'mic-worship': 659.25,
      'ext-interface': 493.88,
      media: 440,
    };
    osc.frequency.value = freqMap[channelId] || 440;
    const now = this.ctx.currentTime;
    env.gain.setValueAtTime(0.0001, now);
    env.gain.exponentialRampToValueAtTime(0.22, now + 0.04);
    env.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
    osc.connect(env);
    env.connect(nodes.inputNode);
    osc.start(now);
    osc.stop(now + durationSec + 0.03);
  }

  public resetClipIndicators(): void {
    this.masterClipHoldUntil = 0;
    for (const ch of this.channels.values()) {
      ch.clipHoldUntil = 0;
    }
  }

  private applyAllRouting(): void {
    if (!this.ctx || !this.masterGain || !this.monitorGain) return;
    const now = this.ctx.currentTime;
    const inputChannels = this.channelConfigs.filter((c) => c.kind !== 'master');
    const anySolo = inputChannels.some((c) => c.enabled && c.solo);

    for (const cfg of inputChannels) {
      const nodes = this.channels.get(cfg.id);
      if (!nodes) continue;

      const effectiveMuted = !cfg.enabled || cfg.muted || (anySolo && !cfg.solo);
      const targetGain = effectiveMuted ? 0 : Math.max(0, Math.min(2, cfg.gain));
      nodes.faderGain.gain.setTargetAtTime(targetGain, now, 0.015);
      nodes.panner.pan.setTargetAtTime(clampPan(cfg.pan), now, 0.015);

      const dsp = cfg.dsp;
      if (dsp) {
        nodes.highPass.frequency.setTargetAtTime(
          dsp.highPassEnabled ? Math.max(40, Math.min(240, dsp.highPassHz)) : 18,
          now,
          0.02
        );
        nodes.eqLow.gain.setTargetAtTime(Math.max(-12, Math.min(12, dsp.eqLowDb)), now, 0.02);
        nodes.eqMid.gain.setTargetAtTime(Math.max(-12, Math.min(12, dsp.eqMidDb)), now, 0.02);
        nodes.eqHigh.gain.setTargetAtTime(Math.max(-12, Math.min(12, dsp.eqHighDb)), now, 0.02);

        if (dsp.compressorEnabled) {
          nodes.compressor.threshold.setTargetAtTime(
            Math.max(-50, Math.min(-2, dsp.compressorThresholdDb)),
            now,
            0.02
          );
          nodes.compressor.ratio.setTargetAtTime(Math.max(1, Math.min(18, dsp.compressorRatio)), now, 0.02);
        } else {
          nodes.compressor.ratio.setTargetAtTime(1, now, 0.02);
        }
      }
      const isPlayback = this.isPlaybackChannel(cfg.id);
      if (isPlayback) {
        if (!nodes.connectedToPlaybackBus && this.playbackBusGain) {
          try {
            nodes.analyser.connect(this.playbackBusGain);
            nodes.connectedToPlaybackBus = true;
          } catch {
            // ignore
          }
        }
        nodes.monitorTapGain.gain.setTargetAtTime(0, now, 0.02);
      } else {
        if (nodes.connectedToPlaybackBus && this.playbackBusGain) {
          try {
            nodes.analyser.disconnect(this.playbackBusGain);
          } catch {
            // ignore
          }
          nodes.connectedToPlaybackBus = false;
        }
        nodes.monitorTapGain.gain.setTargetAtTime(
          cfg.enabled && cfg.monitorEnabled ? 0.75 : 0,
          now,
          0.02
        );
      }
    }

    const masterCfg = this.channelConfigs.find((c) => c.kind === 'master' || c.id === 'master');
    if (masterCfg) {
      const masterTarget = masterCfg.muted || !masterCfg.enabled ? 0 : Math.max(0, Math.min(2, masterCfg.gain));
      this.masterGain.gain.setTargetAtTime(masterTarget, now, 0.015);
      if (this.playbackMasterGain) {
        this.playbackMasterGain.gain.setTargetAtTime(masterTarget, now, 0.015);
      }

      const limiterThreshold = masterCfg.dsp?.compressorEnabled
        ? Math.max(-24, Math.min(-1, masterCfg.dsp.compressorThresholdDb))
        : -1;
      const limiterRatio = masterCfg.dsp?.compressorEnabled
        ? Math.max(2, Math.min(20, masterCfg.dsp.compressorRatio))
        : 1;

      if (this.limiter && masterCfg.dsp) {
        this.limiter.threshold.setTargetAtTime(limiterThreshold, now, 0.02);
        this.limiter.ratio.setTargetAtTime(limiterRatio, now, 0.02);
      }
      if (this.playbackLimiter && masterCfg.dsp) {
        this.playbackLimiter.threshold.setTargetAtTime(limiterThreshold, now, 0.02);
        this.playbackLimiter.ratio.setTargetAtTime(limiterRatio, now, 0.02);
      }

      const anyLiveMonitor = this.channelConfigs.some(
        (c) => c.kind !== 'master' && !this.isPlaybackChannel(c.id) && c.monitorEnabled && c.enabled
      );
      this.monitorGain.gain.setTargetAtTime(
        anyLiveMonitor && !masterCfg.muted && masterCfg.enabled ? 1 : 0,
        now,
        0.02
      );
    }
  }

  public sampleMeters(): Record<string, ChannelMeterReading> {
    const now = performance.now();
    const audioNow = this.ctx?.currentTime ?? 0;

    const readAnalyserDb = (analyser: AnalyserNode | null, data: Uint8Array<ArrayBuffer>): number => {
      if (!analyser) return -60;
      analyser.getByteTimeDomainData(data);
      let sumSq = 0;
      let maxAbs = 0;
      for (let i = 0; i < data.length; i++) {
        const norm = (data[i] - 128) / 128;
        sumSq += norm * norm;
        const abs = Math.abs(norm);
        if (abs > maxAbs) maxAbs = abs;
      }
      const rms = Math.sqrt(sumSq / data.length);
      const effective = Math.max(rms, maxAbs * 0.75);
      if (effective < 0.001) return -60;
      const db = 20 * Math.log10(effective);
      return Math.max(-60, Math.min(0, Math.round(db * 10) / 10));
    };

    const result: Record<string, ChannelMeterReading> = {};

    for (const cfg of this.channelConfigs) {
      if (cfg.kind === 'master' || cfg.id === 'master') continue;
      const nodes = this.channels.get(cfg.id);
      if (!nodes) {
        result[cfg.id] = { levelDb: -60, peakDb: -60, clipping: false };
        continue;
      }
      const levelDb = readAnalyserDb(nodes.analyser, nodes.dataArray);
      if (levelDb >= nodes.peakDb || now - nodes.peakHoldAt > 1400) {
        nodes.peakDb = levelDb;
        nodes.peakHoldAt = now;
      }
      if (isChannelClipping(levelDb)) {
        nodes.clipHoldUntil = now + 2000;
      }

      // Noise gate smooth ducking when enabled
      if (this.ctx && cfg.dsp?.noiseGateEnabled && cfg.enabled && !cfg.muted) {
        const gated = levelDb > -59.5 && levelDb < cfg.dsp.noiseGateThresholdDb;
        nodes.gateGain.gain.setTargetAtTime(gated ? 0.08 : 1, audioNow, 0.03);
      } else if (this.ctx) {
        nodes.gateGain.gain.setTargetAtTime(1, audioNow, 0.03);
      }

      result[cfg.id] = {
        levelDb,
        peakDb: nodes.peakDb,
        clipping: now < nodes.clipHoldUntil,
      };
    }

    const masterLevel = readAnalyserDb(this.masterAnalyser, this.masterData);
    if (masterLevel >= this.masterPeakDb || now - this.masterPeakHoldAt > 1400) {
      this.masterPeakDb = masterLevel;
      this.masterPeakHoldAt = now;
    }
    if (isChannelClipping(masterLevel)) {
      this.masterClipHoldUntil = now + 2000;
    }
    result.master = {
      levelDb: masterLevel,
      peakDb: this.masterPeakDb,
      clipping: now < this.masterClipHoldUntil,
    };

    return result;
  }

  public dispose(): void {
    this.disposed = true;
    for (const src of this.streamSources.values()) {
      try {
        src.disconnect();
      } catch {
        // ignore
      }
    }
    this.streamSources.clear();
    for (const el of this.mediaElementChannels.keys()) {
      const node = this.mediaElementSources.get(el);
      if (node) {
        try {
          node.disconnect();
        } catch {
          // ignore
        }
      }
    }
    this.mediaElementChannels.clear();
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.masterGain = null;
    this.monitorBusGain = null;
    this.monitorGain = null;
    this.playbackBusGain = null;
    this.playbackMasterGain = null;
    this.playbackLimiter = null;
    this.limiter = null;
    this.destination = null;
    this.masterAnalyser = null;
    this.channels.clear();
  }
}
