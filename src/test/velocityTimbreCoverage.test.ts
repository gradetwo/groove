import { describe, it, expect } from "vitest";
import { DEFAULT_SYNTH_PRESETS, velocityCurve, velocityScaledCutoff, keyTrackedCutoff, playPolySynthNote } from "../audio/PolySynth";
import { FakeOfflineAudioContext, installFakeOfflineAudioContext } from "./helpers/fakeAudio";
const presets = Object.entries(DEFAULT_SYNTH_PRESETS);
const scheduledPeakCutoff = (
  preset: (typeof DEFAULT_SYNTH_PRESETS)[string],
  velocity: number
): number => {
  const restore = installFakeOfflineAudioContext();
  try {
    const ctx = new FakeOfflineAudioContext(1, 4096, 44100);
    playPolySynthNote(ctx as unknown as BaseAudioContext, ctx.createGain() as unknown as AudioNode, 60, 0, 0.5, velocity, preset);
    const events = ctx.createdFilters[0].frequency.events;
    return events.reduce((m, e) => Math.max(m, e.value), 0);
  } finally {
    restore();
  }
};
describe("velocity reaches timbre for every preset", () => {
  it("annotates all 51 presets", () => {
    const missing = presets
      .filter(([, p]) => p.velocityToCutoff === undefined && p.velocityToFilterEnv === undefined)
      .map(([name]) => name);
    expect(missing).toEqual([]);
  });
  it("keeps a documented, non-zero depth on every one of them", () => {
    for (const [name, p] of presets) {
      const depth = (p.velocityToCutoff ?? 0) + (p.velocityToFilterEnv ?? 0);
      expect(depth, `${name} must have a real velocity→timbre depth`).toBeGreaterThan(0);
    }
  });
  it("is a no-op at full velocity, so no preset changes at its loudest", () => {
    expect(velocityCurve(1)).toBe(1);
    for (const [name, p] of presets) {
      expect(velocityScaledCutoff(p, 60, 1), `${name} settled at full velocity`).toBeCloseTo(
        p.filterCutoff,
        3
      );
      const uncapped = keyTrackedCutoff(p, 60) * Math.pow(2, p.filterEnvOctaves ?? Math.log2(2.5));
      expect(scheduledPeakCutoff(p, 1), `${name} peak at full velocity`).toBeCloseTo(
        Math.min(uncapped, 18000),
        2
      );
    }
  });
  it("opens further for harder notes on a dynamic preset", () => {
    const soft = velocityScaledCutoff(DEFAULT_SYNTH_PRESETS.deepPluck, 60, 0.4);
    const hard = velocityScaledCutoff(DEFAULT_SYNTH_PRESETS.deepPluck, 60, 1);
    expect(hard).toBeGreaterThan(soft);
    expect(Math.log2(hard / soft)).toBeGreaterThan(0.33);
    expect(Math.log2(scheduledPeakCutoff(DEFAULT_SYNTH_PRESETS.deepPluck, 1) / scheduledPeakCutoff(DEFAULT_SYNTH_PRESETS.deepPluck, 0.4))) .toBeGreaterThan(0.3);
  });
  it("keeps a pad's response gentler than a struck patch's", () => {
    const padDepth = DEFAULT_SYNTH_PRESETS.warmPad.velocityToCutoff ?? 0;
    const pluckDepth = DEFAULT_SYNTH_PRESETS.deepPluck.velocityToCutoff ?? 0;
    expect(pluckDepth).toBeGreaterThan(padDepth);
  });
});
