import { describe, it, expect } from "vitest";
import { HIT_VARIATION_MAX_CENTS, HIT_VARIATION_MAX_DECAY, HIT_VARIATION_MAX_LEVEL, hitVariation, noisePositionFor } from "../audio/noise";
const centsBetween = (ratio: number) => Math.abs(1200 * Math.log2(ratio));
describe("hitVariation", () => {
  it("is deterministic for the same hit", () => {
    for (const position of [0, 1, 37, 65536, 123456]) {
      expect(hitVariation(position)).toEqual(hitVariation(position));
    }
  });
  it("keeps pitch within the documented cents", () => {
    for (let position = 0; position < 4000; position += 7) {
      const { pitchRatio } = hitVariation(position);
      expect(centsBetween(pitchRatio), `position ${position}`).toBeLessThanOrEqual(
        HIT_VARIATION_MAX_CENTS + 1e-6
      );
    }
  });
  it("keeps level and decay inside their bounds", () => {
    for (let position = 0; position < 4000; position += 11) {
      const { levelScale, decayScale } = hitVariation(position);
      expect(levelScale).toBeGreaterThanOrEqual(HIT_VARIATION_MAX_LEVEL - 1e-9);
      expect(levelScale).toBeLessThanOrEqual(1 / HIT_VARIATION_MAX_LEVEL + 1e-9);
      expect(Math.abs(decayScale - 1)).toBeLessThanOrEqual(HIT_VARIATION_MAX_DECAY + 1e-9);
    }
  });
  it("actually varies from hit to hit, across a bar and across bars", () => {
    const positions = [];
    for (let bar = 0; bar < 4; bar += 1) {
      for (let step = 0; step < 16; step += 1) {
        positions.push(noisePositionFor(0, bar * 16 + step, 0));
      }
    }
    const pitches = positions.map((p) => hitVariation(p).pitchRatio);
    expect(new Set(pitches.map((p) => p.toFixed(6))).size).toBeGreaterThan(50);
  });
  it("gives the same step in different bars a different variation", () => {
    const a = hitVariation(noisePositionFor(0, 4, 0));
    const b = hitVariation(noisePositionFor(0, 4 + 32, 0));
    expect(a).not.toEqual(b);
  });
  it("varies the three parameters independently, not as one gesture", () => {
    const samples = Array.from({ length: 200 }, (_, i) => hitVariation(noisePositionFor(1, i, 0)));
    const pitchUp = samples.filter((s) => s.pitchRatio > 1);
    const alsoLouder = pitchUp.filter((s) => s.levelScale > 1);
    expect(alsoLouder.length).toBeGreaterThan(pitchUp.length * 0.25);
    expect(alsoLouder.length).toBeLessThan(pitchUp.length * 0.75);
  });
  it("never returns a non-finite or non-positive multiplier", () => {
    for (const position of [0, 1, 0xffffffff, 0x7fffffff]) {
      const v = hitVariation(position);
      for (const value of [v.pitchRatio, v.levelScale, v.decayScale]) {
        expect(Number.isFinite(value)).toBe(true);
        expect(value).toBeGreaterThan(0);
      }
    }
  });
});
import { FakeOfflineAudioContext, installFakeOfflineAudioContext } from "./helpers/fakeAudio";
import { synthesizeHiHat, synthesizeKick, synthesizePercussion, synthesizeSnare } from "../audio/DrumKitModels";
describe("the per-hit variation reaches the kick voice", () => {
  const kickAt = (position: number) => {
    const restore = installFakeOfflineAudioContext();
    try {
      const ctx = new FakeOfflineAudioContext(2, 4096, 44100);
      const dest = ctx.createGain() as unknown as AudioNode;
      synthesizeKick(ctx as unknown as BaseAudioContext, dest, 0, 1, 36, "808", null, position);
      const osc = ctx.createdOscillators[0];
      const freqs = osc.frequency.events.map((e) => e.value);
      const gains = ctx.createdGains.flatMap((g) => g.gain.events.map((e) => e.value));
      return { startFreq: freqs[0], peakGain: Math.max(...gains.filter((v) => v > 0.5)) };
    } finally {
      restore();
    }
  };
  it("gives two different hits different starting pitches", () => {
    const a = kickAt(1);
    const b = kickAt(12345);
    expect(a.startFreq).not.toBe(b.startFreq);
  });
  it("keeps the difference within a few cents, so it is a stroke and not a wrong note", () => {
    const a = kickAt(1).startFreq;
    const b = kickAt(999).startFreq;
    const cents = Math.abs(1200 * Math.log2(b / a));
    expect(cents).toBeGreaterThan(0);
    expect(cents).toBeLessThanOrEqual(HIT_VARIATION_MAX_CENTS * 2 + 1e-6);
  });
  it("is reproducible for the same position, which is the export guarantee", () => {
    expect(kickAt(4242)).toEqual(kickAt(4242));
  });
  it("varies the level as well as the pitch", () => {
    const peaks = new Set([1, 2, 3, 4, 5, 6, 7, 8].map((p) => kickAt(p).peakGain.toFixed(6)));
    expect(peaks.size).toBeGreaterThan(1);
  });
  it("leaves a hit with no position alone, so the plain synthesiser is still reachable", () => {
    expect(hitVariation(0)).toEqual({ pitchRatio: 1, levelScale: 1, decayScale: 1 });
    expect(kickAt(0).startFreq).toBeCloseTo(160, 9);
  });
});
describe("the per-hit variation reaches the snare, hat and percussion", () => {
  const renderAt = (
    position: number,
    synth: (ctx: BaseAudioContext, dest: AudioNode) => unknown
  ) => {
    const restore = installFakeOfflineAudioContext();
    try {
      const ctx = new FakeOfflineAudioContext(2, 4096, 44100);
      synth(ctx as unknown as BaseAudioContext, ctx.createGain() as unknown as AudioNode);
      return ctx;
    } finally {
      restore();
    }
  };
  const gainEvents = (ctx: FakeOfflineAudioContext) =>
    ctx.createdGains.flatMap((g) => g.gain.events.map((e) => e.value)).filter((v) => v > 0.02);
  it("detunes a snare from stroke to stroke", () => {
    const freqs = [1, 2, 3].map((position) => {
      const ctx = renderAt(position, (c, d) =>
        synthesizeSnare(c, d, 0, 1, 38, "808", null, position)
      );
      return ctx.createdOscillators[0].frequency.events[0].value;
    });
    expect(new Set(freqs.map((f) => f.toFixed(3))).size).toBeGreaterThan(1);
  });
  it("varies a closed hat's envelope, which is the repetitive voice", () => {
    const envelopes = [1, 2, 3, 4].map((position) => {
      const ctx = renderAt(position, (c, d) => {
        const buffer = (c as unknown as FakeOfflineAudioContext).createBuffer(1, 88200, 44100);
        synthesizeHiHat(c, d, 0, 1, 0, "909", 1, 0.125, 0.8, buffer as unknown as AudioBuffer, position);
      });
      return gainEvents(ctx)
        .map((v) => v.toFixed(6))
        .join(",");
    });
    expect(new Set(envelopes).size).toBeGreaterThan(1);
  });
  it("varies a percussion model, which has no noise layer to fall back on", () => {
    const pitches = [1, 2, 3].map((position) => {
      const ctx = renderAt(position, (c, d) =>
        synthesizePercussion(c, d, 0, 1, 0, "808", null, position, "cowbell")
      );
      return ctx.createdOscillators.map((o) => o.frequency.events[0].value.toFixed(3)).join(",");
    });
    expect(new Set(pitches).size).toBeGreaterThan(1);
  });
  it("still renders an unvaried voice when no position is given", () => {
    const atZero = renderAt(0, (c, d) => synthesizeSnare(c, d, 0, 1, 60, "808", null, 0));
    expect(atZero.createdOscillators[0].frequency.events[0].value).toBeCloseTo(180, 9);
  });
  it("detunes every kick kit, not just the 808", () => {
    const kits = ["808", "909", "acoustic", "cyber", "kick:berlin-orphic"];
    for (const kit of kits) {
      const starts = [1, 2, 3].map((position) => {
        const ctx = renderAt(position, (c, d) =>
          synthesizeKick(c, d, 0, 1, 60, kit, null, position)
        );
        return ctx.createdOscillators[0].frequency.events[0].value;
      });
      expect(new Set(starts.map((f) => f.toFixed(4))).size, kit).toBeGreaterThan(1);
    }
  });
});
