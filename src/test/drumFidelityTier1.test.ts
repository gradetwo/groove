import { describe, it, expect, vi } from "vitest";
import {
  synthesizeHiHat,
  synthesizeSnare,
  synthesizeKick,
  synthesizePercussion,
  drumEnvelopeLevelAt,
  drumKitForVoice,
  instrumentWantsPercussionVoice,
  OPEN_HAT_MAX_DECAY_SEC,
  KICK_BODY_DRIVE,
  HAT_CLUSTER_BUFFER_SEC,
  METAL_CLUSTER_FREQS,
  inharmonicClusterBuffer,
  type DrumVoiceEnvelope,
} from "../audio/DrumKitModels";
import { FakeOfflineAudioContext } from "./helpers/fakeAudio";
function createMockContext() {
  const createdNodes: any[] = [];
  const track = (node: any, type: string) => {
    node._type = type;
    createdNodes.push(node);
    return node;
  };
  const param = (initial = 0) => {
    const p: any = {
      value: initial,
      calls: [] as Array<{ kind: string; value: number; time: number }>,
      setValueAtTime(v: number, t = 0) {
        this.calls.push({ kind: "set", value: v, time: t });
        this.value = v;
        return this;
      },
      linearRampToValueAtTime(v: number, t = 0) {
        this.calls.push({ kind: "lin", value: v, time: t });
        this.value = v;
        return this;
      },
      exponentialRampToValueAtTime(v: number, t = 0) {
        if (!Number.isFinite(v) || v <= 0) throw new RangeError(`exp target ${v}`);
        this.calls.push({ kind: "exp", value: v, time: t });
        this.value = v;
        return this;
      },
      setTargetAtTime(v: number, t = 0) {
        this.calls.push({ kind: "target", value: v, time: t });
        this.value = v;
        return this;
      },
      cancelScheduledValues() {
        return this;
      },
    };
    return p;
  };
  const ctx: any = {
    currentTime: 0,
    sampleRate: 44100,
    destination: track({ connect: vi.fn(), disconnect: vi.fn() }, "destination"),
    createGain: () => track({ gain: param(1), connect: vi.fn(), disconnect: vi.fn() }, "gain"),
    createOscillator: () =>
      track({ type: "sine", frequency: param(440), detune: param(0), connect: vi.fn(), disconnect: vi.fn(), start: vi.fn(), stop: vi.fn() }, "oscillator"),
    createBiquadFilter: () =>
      track({ type: "lowpass", frequency: param(350), Q: param(1), gain: param(0), connect: vi.fn(), disconnect: vi.fn() }, "biquadFilter"),
    createBufferSource: () =>
      track({ buffer: null, connect: vi.fn(), disconnect: vi.fn(), start: vi.fn(), stop: vi.fn() }, "bufferSource"),
    createBuffer: (channels: number, length: number, sampleRate: number) => ({
      numberOfChannels: channels,
      length,
      sampleRate,
      duration: length / sampleRate,
      getChannelData: () => new Float32Array(length),
    }),
    createWaveShaper: () => track({ curve: null, oversample: "none", connect: vi.fn(), disconnect: vi.fn() }, "waveShaper"),
  };
  const noiseBuffer = ctx.createBuffer(1, 88200, 44100);
  return { ctx, createdNodes, noiseBuffer };
}
describe("Q1 · open-hat choke anchors on the future envelope value", () => {
  it("evaluates an exponential decay segment in closed form", () => {
    const env: DrumVoiceEnvelope = { startTime: 1, peak: 0.8, decayEndTime: 1.5, floor: 0.0001 };
    expect(drumEnvelopeLevelAt(env, 0.5)).toBe(0.8);
    expect(drumEnvelopeLevelAt(env, 1)).toBe(0.8);
    expect(drumEnvelopeLevelAt(env, 1.5)).toBe(0.0001);
    expect(drumEnvelopeLevelAt(env, 9)).toBe(0.0001);
    const mid = drumEnvelopeLevelAt(env, 1.25);
    expect(mid).toBeLessThan(0.8);
    expect(mid).toBeGreaterThan(0.0001);
    expect(mid).toBeCloseTo(0.8 * Math.pow(0.0001 / 0.8, 0.5), 12);
  });
  it("exposes the envelope the choke needs, so the anchor is not a guess", () => {
    const { ctx, noiseBuffer } = createMockContext();
    const dest = ctx.createGain();
    const voice = synthesizeHiHat(ctx, dest, 2, 0.8, 0, "909", 2, 0.125, 1, noiseBuffer);
    expect(voice.envelope).toBeDefined();
    expect(voice.envelope!.startTime).toBe(2);
    expect(voice.envelope!.peak).toBeGreaterThan(0);
    expect(voice.envelope!.decayEndTime).toBeGreaterThan(2);
    expect(voice.envelope!.decayEndTime).toBeCloseTo(voice.stopTime - 0.02, 6);
  });
  it("gives an open hat a cymbal-length decay, not a gate-limited one (Q5)", () => {
    const { ctx, noiseBuffer } = createMockContext();
    const dest = ctx.createGain();
    const short = synthesizeHiHat(ctx, dest, 0, 0.8, 0, "909", 2, 0.125, 0.2, noiseBuffer);
    const long = synthesizeHiHat(ctx, dest, 0, 0.8, 0, "909", 2, 0.125, 1, noiseBuffer);
    expect(short.stopTime).toBeGreaterThan(0.12);
    expect(long.stopTime).toBeLessThanOrEqual(OPEN_HAT_MAX_DECAY_SEC + 0.06);
    expect(long.stopTime).toBeGreaterThan(0.5);
  });
});
describe("Q4 · every kit's hi-hat has inharmonic metal, not just noise", () => {
  it("gives the non-808 kits an inharmonic metal cluster", () => {
    const { ctx, noiseBuffer } = createMockContext();
    for (const kit of ["909", "acoustic", "cyber"] as const) {
      const sources: any[] = [];
      const localCtx = {
        ...ctx,
        createBufferSource: () => {
          const s = ctx.createBufferSource();
          sources.push(s);
          return s;
        },
      };
      synthesizeHiHat(localCtx, ctx.createGain(), 0, 0.8, 0, kit, 1, 0.125, 0.8, noiseBuffer);
      const cluster = sources.find((s) => s.buffer && s.buffer !== noiseBuffer);
      expect(cluster, `kit ${kit} must still have a metal cluster`).toBeDefined();
      expect(cluster.buffer.length).toBe(Math.ceil(44100 * HAT_CLUSTER_BUFFER_SEC));
    }
  });
  it("bakes the requested partials, and only those, into the cluster buffer", () => {
    const ctx = new FakeOfflineAudioContext(1, 44100, 44100);
    const seconds = 0.2;
    const partials = METAL_CLUSTER_FREQS.map((hz) => ({ hz, gain: 1, square: true }));
    const buffer = inharmonicClusterBuffer(ctx as unknown as BaseAudioContext, partials, seconds);
    const data = (buffer as unknown as { getChannelData(i: number): Float32Array }).getChannelData(0);
    const energyAt = (hz: number) => {
      let re = 0;
      let im = 0;
      for (let i = 0; i < data.length; i++) {
        const angle = (2 * Math.PI * hz * i) / 44100;
        re += data[i] * Math.cos(angle);
        im += data[i] * Math.sin(angle);
      }
      return Math.sqrt(re * re + im * im) / data.length;
    };
    for (const { hz } of partials) {
      expect(energyAt(hz), `partial ${hz} Hz`).toBeGreaterThan(0.4);
      expect(energyAt(hz * 3), `third harmonic of ${hz} Hz`).toBeGreaterThan(0.05);
    }
    expect(energyAt(2900)).toBeLessThan(0.01);
    expect(inharmonicClusterBuffer(ctx as unknown as BaseAudioContext, partials, seconds)).toBe(buffer);
  });
});
describe("Q3 · the drum pitch lane transposes the whole voice", () => {
  it("scales the kick's settle frequency, not only its sweep start", () => {
    const { ctx, noiseBuffer } = createMockContext();
    for (const kit of ["808", "909", "acoustic", "cyber"] as const) {
      const oscs: any[] = [];
      const localCtx = { ...ctx, createOscillator: () => { const o = ctx.createOscillator(); oscs.push(o); return o; } };
      const AT = 4242;
      synthesizeKick(localCtx, ctx.createGain(), 0, 0.9, 0, kit, noiseBuffer, AT);
      const freqCalls = oscs[0].frequency.calls;
      const settle = freqCalls[freqCalls.length - 1].value;
      const { ctx: ctx2, noiseBuffer: nb2 } = createMockContext();
      const baseOscs: any[] = [];
      const baseCtx = { ...ctx2, createOscillator: () => { const o = ctx2.createOscillator(); baseOscs.push(o); return o; } };
      synthesizeKick(baseCtx, ctx2.createGain(), 0, 0.9, 0, kit, nb2, AT);
      const baseCalls = baseOscs[0].frequency.calls;
      const baseSettle = baseCalls[baseCalls.length - 1].value;
      expect(settle, `kit ${kit}`).toBeCloseTo(baseSettle, 9);
    }
  });
  it("transposes the settle frequency when a pitch offset is authored", () => {
    const { ctx, noiseBuffer } = createMockContext();
    const oscs: any[] = [];
    const localCtx = { ...ctx, createOscillator: () => { const o = ctx.createOscillator(); oscs.push(o); return o; } };
    const AT = 777;
    const baseOscs: any[] = [];
    const baseLocal = { ...ctx, createOscillator: () => { const o = ctx.createOscillator(); baseOscs.push(o); return o; } };
    synthesizeKick(baseLocal, ctx.createGain(), 0, 0.9, 36, "808", noiseBuffer, AT);
    const baseSettle = baseOscs[0].frequency.calls.slice(-1)[0].value;
    synthesizeKick(localCtx, ctx.createGain(), 0, 0.9, 48, "808", noiseBuffer, AT);
    const calls = oscs[0].frequency.calls;
    const settle = calls[calls.length - 1].value;
    expect(settle / baseSettle).toBeCloseTo(2, 9);
    expect(settle).toBeGreaterThan(83.5);
    expect(settle).toBeLessThan(84.5);
  });
});
describe("D9 · a kick preset does not re-voice the rest of the kit", () => {
  it("resolves non-kick voices to the neutral base kit", () => {
    expect(drumKitForVoice("kick:berlin-orphic")).toBe("909");
    expect(drumKitForVoice("kick:neural-click-clock")).toBe("909");
    expect(drumKitForVoice("kick:acoustic-beater-skin")).toBe("909");
    expect(drumKitForVoice("808")).toBe("808");
    expect(drumKitForVoice("acoustic")).toBe("acoustic");
    expect(drumKitForVoice("neural")).toBe("cyber");
  });
});
describe("D8 · a declared clap/rimshot snare gets the declared voice", () => {
  it("recognises exactly the two percussion-routed names", () => {
    for (const name of ["clap", "Clap", "rimshot", "reggae_rim", "hand_snap"]) {
      expect(instrumentWantsPercussionVoice(name), name).toBe(true);
    }
    for (const name of ["tight_snare", "acoustic_snare", "808_snare", "", null, undefined]) {
      expect(instrumentWantsPercussionVoice(name as string), String(name)).toBe(false);
    }
  });
  it("renders a genuinely different voice for a clap snare than for a plain snare", () => {
    const a = createMockContext();
    const b = createMockContext();
    const plain = synthesizeSnare(a.ctx, a.ctx.createGain(), 0, 0.9, 0, "909", a.noiseBuffer);
    const viaPerc = synthesizePercussion(b.ctx, b.ctx.createGain(), 0, 0.9, 0, "909", b.noiseBuffer, 0, "clap");
    expect(viaPerc.sources.length).toBeGreaterThan(plain.sources.length);
  });
});
describe("Q7 · the kick body has a saturation stage", () => {
  it("routes the base-kit kick through a waveshaper for every shipped kit", () => {
    for (const kit of ["808", "909", "acoustic", "cyber"] as const) {
      expect(KICK_BODY_DRIVE[kit], `kit ${kit}`).toBeGreaterThan(0);
      const shapers: any[] = [];
      const { ctx, noiseBuffer } = createMockContext();
      const localCtx = { ...ctx, createWaveShaper: () => { const s = ctx.createWaveShaper(); shapers.push(s); return s; } };
      synthesizeKick(localCtx, ctx.createGain(), 0, 0.9, 0, kit, noiseBuffer);
      expect(shapers.length, `kit ${kit}`).toBe(1);
      expect(shapers[0].curve).not.toBeNull();
      expect(shapers[0].oversample).toBe("2x");
    }
  });
});
describe("Q6 · clap bursts are decorrelated", () => {
  it("reads a different noise slice per burst", () => {
    const { ctx, noiseBuffer } = createMockContext();
    const starts: number[] = [];
    const localCtx = {
      ...ctx,
      createBufferSource: () => {
        const src = ctx.createBufferSource();
        src.start = vi.fn((_when: number, offset: number) => starts.push(offset));
        return src;
      },
    };
    synthesizePercussion(localCtx, ctx.createGain(), 0, 0.9, 0, "909", noiseBuffer, 0, "clap");
    expect(starts.length).toBeGreaterThanOrEqual(4);
    expect(new Set(starts).size).toBe(starts.length);
  });
});
