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

export class StudioAudioMixer {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private monitorGain: GainNode | null = null;
  private limiter: DynamicsCompressorNode | null = null;
  private destination: MediaStreamAudioDestinationNode | null = null;
  private channels = new Map<string, InternalAudioChannelNodes>();
  private streamSources = new Map<string, MediaStreamAudioSourceNode>();
  private mediaElementSources = new WeakMap<HTMLMediaElement, MediaElementAudioSourceNode>();
  private masterAnalyser: AnalyserNode | null = null;
  private masterData: Uint8Array<ArrayBuffer> = new Uint8Array(new ArrayBuffer(256));
  private masterPeakDb = -60;
  private masterPeakHoldAt = 0;
  private masterClipHoldUntil = 0;

  private channelConfigs: AudioChannelState[] = buildDefaultAudioChannels();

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
      dataArray,
      peakDb: -60,
      peakHoldAt: 0,
      clipHoldUntil: 0,
    };
    this.channels.set(id, nodes);
    return nodes;
  }

  public ensureInitialized(): MediaStream | null {
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.monitorGain = this.ctx.createGain();
      this.monitorGain.gain.value = 0;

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
      this.masterAnalyser.connect(this.monitorGain);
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

  public attachMediaElement(channelId: string, element: HTMLMediaElement | null): void {
    if (!element) return;
    this.ensureInitialized();
    if (!this.ctx) return;
    const nodes = this.createChannelNodes(channelId);
    if (!nodes) return;
    try {
      let node = this.mediaElementSources.get(element);
      if (!node) {
        node = this.ctx.createMediaElementSource(element);
        this.mediaElementSources.set(element, node);
      }
      node.disconnect();
      node.connect(nodes.inputNode);
    } catch {
      // ignore if element already bound elsewhere
    }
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
    }

    const masterCfg = this.channelConfigs.find((c) => c.kind === 'master' || c.id === 'master');
    if (masterCfg) {
      const masterTarget = masterCfg.muted || !masterCfg.enabled ? 0 : Math.max(0, Math.min(2, masterCfg.gain));
      this.masterGain.gain.setTargetAtTime(masterTarget, now, 0.015);

      if (this.limiter && masterCfg.dsp) {
        this.limiter.threshold.setTargetAtTime(
          masterCfg.dsp.compressorEnabled ? Math.max(-24, Math.min(-1, masterCfg.dsp.compressorThresholdDb)) : -1,
          now,
          0.02
        );
        this.limiter.ratio.setTargetAtTime(
          masterCfg.dsp.compressorEnabled ? Math.max(2, Math.min(20, masterCfg.dsp.compressorRatio)) : 1,
          now,
          0.02
        );
      }

      const anyMonitor = this.channelConfigs.some((c) => c.monitorEnabled && c.enabled);
      this.monitorGain.gain.setTargetAtTime(anyMonitor && !masterCfg.muted ? 0.75 : 0, now, 0.02);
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
    for (const src of this.streamSources.values()) {
      try {
        src.disconnect();
      } catch {
        // ignore
      }
    }
    this.streamSources.clear();
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.channels.clear();
  }
}
