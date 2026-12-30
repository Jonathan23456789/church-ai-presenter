// © 2026 Jonathan. All Rights Reserved.
// AUD-01 Regression & Integration Test Suite: StudioAudioMixer <-> Media Playback Lifecycle
import test from 'node:test';
import assert from 'node:assert/strict';
import { StudioAudioMixer, isMediaElementCorsSafeForWebAudio } from '../src/utils/studioAudioMixer';
import { applyAudioChannelPreset, buildDefaultAudioChannels } from '../src/shared/studioUtils';

interface MockAudioParam {
  value: number;
  lastTarget: number | null;
  setTargetAtTime: (target: number, startTime: number, timeConstant: number) => void;
  setValueAtTime: (value: number, startTime: number) => void;
  exponentialRampToValueAtTime: (value: number, endTime: number) => void;
}

function makeParam(initial = 0): MockAudioParam {
  return {
    value: initial,
    lastTarget: null,
    setTargetAtTime(target: number) {
      this.value = target;
      this.lastTarget = target;
    },
    setValueAtTime(value: number) {
      this.value = value;
      this.lastTarget = value;
    },
    exponentialRampToValueAtTime(value: number) {
      this.value = value;
      this.lastTarget = value;
    },
  };
}

class MockAudioNode {
  public kind: string;
  public connectedTo = new Set<MockAudioNode>();
  public disconnectCalls = 0;
  public connectCalls = 0;
  public gain = makeParam(1);
  public pan = makeParam(0);
  public frequency = makeParam(0);
  public Q = makeParam(1);
  public type = 'lowpass';
  public threshold = makeParam(-20);
  public knee = makeParam(12);
  public ratio = makeParam(1);
  public attack = makeParam(0.005);
  public release = makeParam(0.18);
  public fftSize = 256;
  public frequencyBinCount = 128;

  constructor(kind: string) {
    this.kind = kind;
  }

  connect(target: MockAudioNode): MockAudioNode {
    this.connectCalls++;
    this.connectedTo.add(target);
    return target;
  }

  disconnect(target?: MockAudioNode): void {
    this.disconnectCalls++;
    if (target) {
      this.connectedTo.delete(target);
    } else {
      this.connectedTo.clear();
    }
  }

  getByteTimeDomainData(arr: Uint8Array): void {
    arr.fill(128);
  }
}

interface MockEnv {
  instances: MockAudioContext[];
  createdMediaSources: WeakMap<object, MockAudioNode>;
  restore: () => void;
}

class MockAudioContext {
  public state: AudioContextState = 'suspended';
  public currentTime = 0;
  public resumeCalls = 0;
  public closeCalls = 0;
  public createMediaElementSourceCalls = 0;
  public destination = new MockAudioNode('ctx.destination');
  public allNodes: MockAudioNode[] = [];
  public mediaSources = new WeakMap<object, MockAudioNode>();

  constructor() {
    MockAudioContext._latestInstances.push(this);
  }

  static _latestInstances: MockAudioContext[] = [];
  static _throwOnMediaElementSource = false;

  private track(kind: string): MockAudioNode {
    const n = new MockAudioNode(kind);
    this.allNodes.push(n);
    return n;
  }

  createGain() { return this.track('gain'); }
  createBiquadFilter() { return this.track('biquad'); }
  createDynamicsCompressor() { return this.track('compressor'); }
  createStereoPanner() { return this.track('panner'); }
  createAnalyser() { return this.track('analyser'); }
  createMediaStreamDestination() {
    const n = this.track('streamDest') as MockAudioNode & { stream: object };
    n.stream = { getAudioTracks: () => [] };
    return n;
  }
  createMediaStreamSource() { return this.track('streamSource'); }
  createOscillator() {
    const n = this.track('osc') as MockAudioNode & { start: () => void; stop: () => void };
    n.start = () => {};
    n.stop = () => {};
    return n;
  }
  createMediaElementSource(el: object) {
    if (MockAudioContext._throwOnMediaElementSource) {
      throw new Error('InvalidStateError: already connected');
    }
    if (this.mediaSources.has(el)) {
      throw new Error('InvalidStateError: HTMLMediaElement already has a MediaElementAudioSourceNode');
    }
    this.createMediaElementSourceCalls++;
    const src = this.track('mediaElementSource');
    this.mediaSources.set(el, src);
    return src;
  }
  resume() {
    this.resumeCalls++;
    this.state = 'running';
    return Promise.resolve();
  }
  close() {
    this.closeCalls++;
    this.state = 'closed';
    return Promise.resolve();
  }
}

function installMockWebAudio(origin = 'http://127.0.0.1:3000'): MockEnv {
  const prevWindow = (globalThis as Record<string, unknown>).window;
  MockAudioContext._latestInstances = [];
  MockAudioContext._throwOnMediaElementSource = false;

  (globalThis as Record<string, unknown>).window = {
    location: { origin },
    AudioContext: MockAudioContext,
  };

  return {
    instances: MockAudioContext._latestInstances,
    createdMediaSources: new WeakMap(),
    restore() {
      if (prevWindow === undefined) delete (globalThis as Record<string, unknown>).window;
      else (globalThis as Record<string, unknown>).window = prevWindow;
    },
  };
}

function makeMediaEl(src: string, crossOrigin: string | null = null): HTMLMediaElement {
  const el = {
    src,
    currentSrc: src,
    crossOrigin,
    getAttribute(name: string) {
      return name === 'src' ? el.src : null;
    },
  };
  return el as unknown as HTMLMediaElement;
}

function reachable(start: MockAudioNode, target: MockAudioNode): boolean {
  const visited = new Set<MockAudioNode>();
  const stack = [start];
  while (stack.length > 0) {
    const cur = stack.pop()!;
    if (cur === target) return true;
    if (visited.has(cur)) continue;
    visited.add(cur);
    for (const next of cur.connectedTo) {
      if (!visited.has(next)) stack.push(next);
    }
  }
  return false;
}

test('AUD-01: StudioAudioMixer <-> Media Playback Integration', async (t) => {
  await t.test('1. Audio and video elements attach to media/presentation channels and reach ctx.destination without mic feedback', () => {
    const env = installMockWebAudio();
    try {
      const mixer = new StudioAudioMixer();
      const audioEl = makeMediaEl('/api/media/1/stream');
      const videoEl = makeMediaEl('/api/media/2/stream');
      const presEl = makeMediaEl('/api/media/3/stream');

      assert.equal(mixer.getAudioContextState(), 'uninitialized');
      assert.equal(mixer.attachMediaElement('media', audioEl), true);
      assert.equal(mixer.attachMediaElement('media', videoEl), true);
      assert.equal(mixer.attachMediaElement('presentation', presEl), true);

      assert.equal(mixer.getAttachedMediaCount(), 3);
      assert.equal(mixer.getAttachedMediaCount('media'), 2);
      assert.equal(mixer.getAttachedMediaCount('presentation'), 1);
      assert.equal(mixer.getMediaElementChannel(audioEl), 'media');
      assert.equal(mixer.getMediaElementChannel(presEl), 'presentation');

      const ctx = env.instances[0];
      assert.ok(ctx, 'Single AudioContext should be created');
      assert.equal(env.instances.length, 1);
      assert.equal(ctx.state, 'running', 'Suspended AudioContext should be resumed');

      const audioSrc = ctx.mediaSources.get(audioEl)!;
      const presSrc = ctx.mediaSources.get(presEl)!;
      assert.ok(reachable(audioSrc, ctx.destination), 'Attached audio element must route to speaker destination');
      assert.ok(reachable(presSrc, ctx.destination), 'Attached presentation element must route to speaker destination');

      // Verify zero live mic feedback: monitorGain defaults to 0 and mic does NOT route to playbackBus
      const internal = mixer as unknown as {
        monitorGain: MockAudioNode;
        playbackBusGain: MockAudioNode;
        channels: Map<string, { analyser: MockAudioNode; monitorTapGain: MockAudioNode }>;
      };
      assert.equal(internal.monitorGain.gain.value, 0, 'Mic monitorGain must default to 0 to prevent feedback');
      const micNodes = internal.channels.get('mic-main')!;
      assert.equal(micNodes.analyser.connectedTo.has(internal.playbackBusGain), false, 'Mic must NEVER route into playbackBusGain');
      assert.equal(micNodes.monitorTapGain.gain.value, 0, 'Mic monitor tap must default to 0');

      mixer.dispose();
      assert.equal(mixer.getAttachedMediaCount(), 0);
      assert.equal(ctx.closeCalls, 1);
    } finally {
      env.restore();
    }
  });

  await t.test('2. Duplicate attach is a strict no-op; detach + re-attach reuses WeakMap node without InvalidStateError', () => {
    const env = installMockWebAudio();
    try {
      const mixer = new StudioAudioMixer();
      const audioEl = makeMediaEl('/api/media/10/stream');

      assert.equal(mixer.attachMediaElement('media', audioEl), true);
      const ctx = env.instances[0];
      const srcNode = ctx.mediaSources.get(audioEl)!;
      const connectBefore = srcNode.connectCalls;
      const disconnectBefore = srcNode.disconnectCalls;

      // Duplicate attach to same channel
      assert.equal(mixer.attachMediaElement('media', audioEl), true);
      assert.equal(ctx.createMediaElementSourceCalls, 1);
      assert.equal(srcNode.connectCalls, connectBefore, 'Duplicate attach must not reconnect');
      assert.equal(srcNode.disconnectCalls, disconnectBefore, 'Duplicate attach must not disconnect');

      // Repeated detach / re-attach cycles (simulates React StrictMode / mount-unmount)
      for (let i = 0; i < 4; i++) {
        assert.equal(mixer.detachMediaElement(audioEl), true);
        assert.equal(mixer.isMediaElementAttached(audioEl), false);
        assert.equal(mixer.detachMediaElement(audioEl), false); // idempotent second detach
        assert.equal(mixer.attachMediaElement('media', audioEl), true);
        assert.equal(mixer.isMediaElementAttached(audioEl), true);
      }
      assert.equal(ctx.createMediaElementSourceCalls, 1, 'Must never call createMediaElementSource twice on same element');

      // Re-route to presentation channel cleanly
      assert.equal(mixer.attachMediaElement('presentation', audioEl), true);
      assert.equal(mixer.getMediaElementChannel(audioEl), 'presentation');
      assert.equal(mixer.getAttachedMediaCount('media'), 0);
      assert.equal(mixer.getAttachedMediaCount('presentation'), 1);

      mixer.dispose();
    } finally {
      env.restore();
    }
  });

  await t.test('3. Channel mute, gain, solo, master mute, master gain, and DSP presets affect connected playback nodes', () => {
    const env = installMockWebAudio();
    try {
      const mixer = new StudioAudioMixer();
      const audioEl = makeMediaEl('/api/media/20/stream');
      mixer.attachMediaElement('media', audioEl);

      const internal = mixer as unknown as {
        masterGain: MockAudioNode;
        playbackMasterGain: MockAudioNode;
        monitorGain: MockAudioNode;
        channels: Map<string, {
          faderGain: MockAudioNode;
          highPass: MockAudioNode;
          eqLow: MockAudioNode;
          eqMid: MockAudioNode;
          eqHigh: MockAudioNode;
          compressor: MockAudioNode;
          monitorTapGain: MockAudioNode;
        }>;
      };

      const mediaNodes = internal.channels.get('media')!;

      // Initial media gain from defaults is 0.85
      assert.equal(mediaNodes.faderGain.gain.value, 0.85);
      assert.equal(internal.playbackMasterGain.gain.value, 1.0);

      // Update channel gain
      mixer.updateChannel('media', { gain: 0.42 });
      assert.equal(mediaNodes.faderGain.gain.value, 0.42);

      // Mute media channel
      mixer.updateChannel('media', { muted: true });
      assert.equal(mediaNodes.faderGain.gain.value, 0);
      mixer.updateChannel('media', { muted: false });
      assert.equal(mediaNodes.faderGain.gain.value, 0.42);

      // Solo another channel silences media
      mixer.updateChannel('mic-main', { solo: true });
      assert.equal(mediaNodes.faderGain.gain.value, 0);
      mixer.updateChannel('mic-main', { solo: false });
      assert.equal(mediaNodes.faderGain.gain.value, 0.42);

      // Enabling monitor on media does NOT also route through monitorTapGain (no +6dB doubling)
      mixer.updateChannel('media', { monitorEnabled: true });
      assert.equal(mediaNodes.monitorTapGain.gain.value, 0);
      assert.equal(internal.monitorGain.gain.value, 0);

      // Enabling monitor on mic-main DOES enable monitorGain & mic tap
      mixer.updateChannel('mic-main', { monitorEnabled: true });
      const micNodes = internal.channels.get('mic-main')!;
      assert.equal(micNodes.monitorTapGain.gain.value, 0.75);
      assert.equal(internal.monitorGain.gain.value, 1);

      // Master gain & master mute mirror to playbackMasterGain AND monitorGain
      mixer.updateChannel('master', { gain: 0.55 });
      assert.equal(internal.masterGain.gain.value, 0.55);
      assert.equal(internal.playbackMasterGain.gain.value, 0.55);

      mixer.updateChannel('master', { muted: true });
      assert.equal(internal.masterGain.gain.value, 0);
      assert.equal(internal.playbackMasterGain.gain.value, 0);
      assert.equal(internal.monitorGain.gain.value, 0);

      // Preset DSP application preserved
      const channels = buildDefaultAudioChannels().map((ch) =>
        ch.id === 'media' ? applyAudioChannelPreset(ch, 'preacher') : ch
      );
      mixer.syncChannelConfigs(channels);
      assert.equal(mediaNodes.highPass.frequency.value, 110);
      assert.equal(mediaNodes.eqLow.gain.value, -1.5);
      assert.equal(mediaNodes.eqMid.gain.value, 2.5);
      assert.equal(mediaNodes.eqHigh.gain.value, 2);
      assert.equal(mediaNodes.compressor.ratio.value, 4.5);

      mixer.dispose();
    } finally {
      env.restore();
    }
  });

  await t.test('4. Cross-origin media without CORS is safely skipped; same-origin, blob, data, and CORS media attach', () => {
    const env = installMockWebAudio('https://churchly.example');
    try {
      assert.equal(isMediaElementCorsSafeForWebAudio(makeMediaEl('/api/media/1/stream')), true);
      assert.equal(isMediaElementCorsSafeForWebAudio(makeMediaEl('blob:https://churchly.example/abc')), true);
      assert.equal(isMediaElementCorsSafeForWebAudio(makeMediaEl('data:audio/wav;base64,AAAA')), true);
      assert.equal(isMediaElementCorsSafeForWebAudio(makeMediaEl('https://churchly.example/a.mp3')), true);
      assert.equal(isMediaElementCorsSafeForWebAudio(makeMediaEl('https://cdn.other.org/a.mp3')), false);
      assert.equal(isMediaElementCorsSafeForWebAudio(makeMediaEl('https://cdn.other.org/a.mp3', 'anonymous')), true);
      assert.equal(isMediaElementCorsSafeForWebAudio(makeMediaEl('')), false);

      const mixer = new StudioAudioMixer();
      const crossEl = makeMediaEl('https://cdn.other.org/track.mp3');
      assert.equal(mixer.attachMediaElement('media', crossEl), false);
      assert.equal(mixer.isMediaElementAttached(crossEl), false);
      assert.equal(mixer.getAudioContextState(), 'uninitialized', 'Skipped cross-origin element should not allocate AudioContext');

      // Source switch on already-attached same-origin element preserves attachment
      const localEl = makeMediaEl('/api/media/1/stream');
      assert.equal(mixer.attachMediaElement('media', localEl), true);
      (localEl as unknown as { src: string; currentSrc: string }).src = '/api/media/2/stream';
      (localEl as unknown as { src: string; currentSrc: string }).currentSrc = '/api/media/2/stream';
      assert.equal(mixer.attachMediaElement('media', localEl), true);
      assert.equal(env.instances[0].createMediaElementSourceCalls, 1);

      mixer.dispose();
    } finally {
      env.restore();
    }
  });

  await t.test('5. Graceful fallback when Web Audio API is unavailable or throws', () => {
    const prevWindow = (globalThis as Record<string, unknown>).window;
    try {
      (globalThis as Record<string, unknown>).window = { location: { origin: 'http://127.0.0.1:3000' } };
      const mixer = new StudioAudioMixer();
      const audioEl = makeMediaEl('/api/media/99/stream');
      assert.equal(mixer.attachMediaElement('media', audioEl), false);
      assert.equal(mixer.isMediaElementAttached(audioEl), false);
      assert.doesNotThrow(() => mixer.detachMediaElement(audioEl));
      assert.doesNotThrow(() => mixer.dispose());
    } finally {
      if (prevWindow === undefined) delete (globalThis as Record<string, unknown>).window;
      else (globalThis as Record<string, unknown>).window = prevWindow;
    }

    const env = installMockWebAudio();
    try {
      MockAudioContext._throwOnMediaElementSource = true;
      const mixer = new StudioAudioMixer();
      const audioEl = makeMediaEl('/api/media/100/stream');
      assert.equal(mixer.attachMediaElement('media', audioEl), false);
      assert.equal(mixer.isMediaElementAttached(audioEl), false);
      mixer.dispose();

      // Disposed mixer must refuse re-initialization / cross-context node reuse
      MockAudioContext._throwOnMediaElementSource = false;
      const postDisposeEl = makeMediaEl('/api/media/101/stream');
      assert.equal(mixer.attachMediaElement('media', postDisposeEl), false);
      assert.equal(mixer.getAudioContextState(), 'uninitialized');
    } finally {
      env.restore();
    }
  });
});
