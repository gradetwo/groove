import { describe, it, expect } from "vitest";
import { DEFAULT_SYNTH_PRESETS, MAX_STEREO_SPREAD, UNISON_OUTER_DETUNE_MULTIPLE, playPolySynthNote, stereoSpreadGains, unisonOuterDetuneCents } from "../audio/PolySynth";
import { FakeOfflineAudioContext, installFakeOfflineAudioContext } from "./helpers/fakeAudio";
function voice(preset: (typeof DEFAULT_SYNTH_PRESETS)[string]) {
  const restore = installFakeOfflineAudioContext();
  try {
    const ctx = new FakeOfflineAudioContext(1, 4096, 44100);
    playPolySynthNote(ctx as unknown as BaseAudioContext, ctx.createGain() as unknown as AudioNode, 60, 1, 0.4, 0.9, preset);
    return ctx;
  } finally {
    restore();
  }
}
const values = (events: { value: number }[]) => events.map((e) => e.value);
describe("stereoSpreadGains", () => {
  it("holds constant power at every width", () => {
    for (const spread of [0, 0.25, 0.5, 0.65, 1]) {
      const { left, right } = stereoSpreadGains(spread);
      expect(left * left + right * right, `spread ${spread}`).toBeCloseTo(1, 6);
    }
  });
  it("is the constant-power centre at 0, not unity on one side", () => {
    const { left, right } = stereoSpreadGains(0);
    expect(left).toBeCloseTo(Math.SQRT1_2, 6);
    expect(right).toBeCloseTo(Math.SQRT1_2, 6);
    expect(Object.is(left, right)).toBe(false);
    expect(Math.abs(left - right)).toBeLessThan(1e-15);
  });
  it("reaches hard left / hard right at 1", () => {
    const { left, right } = stereoSpreadGains(1);
    expect(left).toBeCloseTo(0, 6);
    expect(right).toBeCloseTo(1, 6);
  });
  it("increases separation monotonically", () => {
    let previous = -Infinity;
    for (const spread of [0, 0.2, 0.4, 0.6, 0.8, 1]) {
      const { left, right } = stereoSpreadGains(spread);
      const separation = right - left;
      expect(separation, `separation at ${spread}`).toBeGreaterThan(previous);
      previous = separation;
    }
  });
  it("clamps out-of-range and non-finite widths instead of emitting NaN", () => {
    for (const bad of [-1, -0.5, 1.5, 99, Number.NaN, Number.POSITIVE_INFINITY]) {
      const { left, right } = stereoSpreadGains(bad);
      expect(Number.isFinite(left), `left for ${bad}`).toBe(true);
      expect(Number.isFinite(right), `right for ${bad}`).toBe(true);
      expect(left).toBeGreaterThanOrEqual(0);
      expect(left).toBeLessThanOrEqual(1);
    }
    expect(stereoSpreadGains(99).right).toBeCloseTo(1, 6);
    expect(stereoSpreadGains(-1).left).toBeCloseTo(Math.SQRT1_2, 6);
  });
});
describe("unisonOuterDetuneCents", () => {
  it("places the outer pair wider than the preset's own detune", () => {
    expect(unisonOuterDetuneCents(26)).toBeCloseTo(26 * UNISON_OUTER_DETUNE_MULTIPLE, 6);
    expect(unisonOuterDetuneCents(26)).not.toBe(26);
  });
  it("scales a preset that has no detune to no detune", () => {
    expect(unisonOuterDetuneCents(0)).toBe(0);
  });
  it("is total for a broken value", () => {
    expect(unisonOuterDetuneCents(Number.NaN)).toBe(0);
  });
});
describe("the supersaw is widened and un-opted-in presets are untouched", () => {
  it("declares a spread for supersaw", () => {
    expect(DEFAULT_SYNTH_PRESETS.supersaw.stereoSpread).toBeGreaterThan(0);
    expect(DEFAULT_SYNTH_PRESETS.supersaw.stereoSpread).toBeLessThanOrEqual(MAX_STEREO_SPREAD);
  });
  it("never pairs a spread with no detune, which would spread nothing", () => {
    for (const key of Object.keys(DEFAULT_SYNTH_PRESETS)) {
      const preset = DEFAULT_SYNTH_PRESETS[key];
      if (!preset.stereoSpread) continue;
      expect(preset.osc2DetuneCents, `${key} asks for width with no detune`).not.toBe(0);
      expect(Math.abs(unisonOuterDetuneCents(preset.osc2DetuneCents))).toBeGreaterThan(Math.abs(preset.osc2DetuneCents));
    }
  });
  it("allocates four oscillators for supersaw where a mono preset gets two", () => {
    const widened = voice(DEFAULT_SYNTH_PRESETS.supersaw);
    const mono = voice(DEFAULT_SYNTH_PRESETS.analogLead);
    expect(mono.createdOscillators.length).toBe(2);
    expect(widened.createdOscillators.length).toBe(4);
  });
  it("creates no stereo nodes at all for a preset without stereoSpread", () => {
    const plain = Object.keys(DEFAULT_SYNTH_PRESETS).filter(
      (key) => !DEFAULT_SYNTH_PRESETS[key].stereoSpread
    );
    expect(plain.length).toBe(Object.keys(DEFAULT_SYNTH_PRESETS).length - 1);
    expect(plain.length).toBeGreaterThan(40);
    for (const key of plain) {
      const ctx = voice(DEFAULT_SYNTH_PRESETS[key]);
      expect(ctx.createdChannelSplitters.length, key).toBe(0);
      expect(ctx.createdChannelMergers.length, key).toBe(0);
    }
  });
  it("creates the splitter and merger for the widened preset", () => {
    const ctx = voice(DEFAULT_SYNTH_PRESETS.supersaw);
    expect(ctx.createdChannelSplitters.length).toBe(1);
    expect(ctx.createdChannelMergers.length).toBe(1);
    expect(ctx.createdChannelSplitters[0].numberOfOutputs).toBe(2);
    expect(ctx.createdChannelMergers[0].numberOfInputs).toBe(2);
  });
  it("applies the equal-power pair for the declared width to real gain nodes", () => {
    const ctx = voice(DEFAULT_SYNTH_PRESETS.supersaw);
    const { left, right } = stereoSpreadGains(DEFAULT_SYNTH_PRESETS.supersaw.stereoSpread!);
    const scheduled = ctx.createdGains.flatMap((g) => values(g.gain.events));
    const near = (a: number, b: number) => Math.abs(a - b) < 1e-9;
    expect(scheduled.some((v) => near(v, left))).toBe(true);
    expect(scheduled.some((v) => near(v, right))).toBe(true);
    expect(near(left, right)).toBe(false);
  });
  it("keeps the outer pair's mix at half the preset's, so widening does not raise the level", () => {
    const preset = DEFAULT_SYNTH_PRESETS.supersaw;
    const ctx = voice(preset);
    const scheduled = ctx.createdGains.flatMap((g) => values(g.gain.events));
    expect(scheduled).toContain(preset.osc2Mix * 0.5);
  });
  it("detunes the outer oscillators symmetrically around zero", () => {
    const preset = DEFAULT_SYNTH_PRESETS.supersaw;
    const ctx = voice(preset);
    const detunes = ctx.createdOscillators
      .flatMap((o) => values(o.detune.events))
      .filter((v) => v !== 0);
    const expected = unisonOuterDetuneCents(preset.osc2DetuneCents);
    expect(detunes).toContain(preset.osc2DetuneCents);
    expect(detunes).toContain(expected);
    expect(detunes).toContain(-expected);
  });
  it("starts and stops every one of the four oscillators, so nothing is left running", () => {
    const ctx = voice(DEFAULT_SYNTH_PRESETS.supersaw);
    expect(ctx.createdOscillators.length).toBe(4);
    for (const osc of ctx.createdOscillators) {
      expect(osc.started).toBe(true);
      expect(osc.startedAt.length).toBeGreaterThan(0);
      expect(osc.stoppedAt.length).toBeGreaterThan(0);
      expect(osc.stoppedAt[0]).toBeGreaterThan(osc.startedAt[0]);
    }
  });
});
