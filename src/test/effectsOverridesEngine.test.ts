import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { installFakeAudioContext } from "./helpers/fakeAudio";
import { EFFECTS_LIMITS, isEmptyEffectsOverrides, mergeEffectsOverrides, normaliseEffectsOverrides } from "../data/effectsOverrides";
import type { SequencerPattern } from "../types/genre";
const { AudioEngine } = await import("../audio/AudioEngine");
function pattern(genreId: string): SequencerPattern {
  return {
    genre_id: genreId,
    bpm: 120,
    swing: 0,
    scale: "C minor",
    totalSteps: 16,
    tracks: [{ track_id: "kick", name: "Kick", instrument: "drum", steps: new Array(16).fill(1), velocity: new Array(16).fill(100), pitch: new Array(16).fill(0) }],
  } as unknown as SequencerPattern;
}
let restore: (() => void) | null = null;
beforeEach(() => {
  restore = installFakeAudioContext();
});
afterEach(() => {
  restore?.();
  restore = null;
});
const graphOf = (engine: unknown) =>
  (engine as { masterGraph: { reverb: { params?: unknown }; delay: { params?: unknown }; fxRack: unknown } }).masterGraph;
describe("a project's reverb and delay patch", () => {
  it("⭐ reaches both buses, so the value is audible rather than merely stored", () => {
    const engine = new AudioEngine({ masterSettings: {} });
    engine.setPattern(pattern("house"));
    engine.setEffectsOverrides({ reverb: { decaySec: 4.5, damping: 0.3, preDelayMs: 40, width: 0.8 }, delay: { timeSeconds: 0.5, feedback: 0.4, dampHz: 3000 } });
    const graph = graphOf(engine);
    const reverb = graph.reverb as unknown as { getParams?: () => Record<string, number>; params?: Record<string, number> };
    const delay = graph.delay as unknown as { getParams?: () => Record<string, number>; params?: Record<string, number> };
    const reverbParams = (typeof reverb.getParams === "function" ? reverb.getParams() : reverb.params) as Record<string, number>;
    const delayParams = (typeof delay.getParams === "function" ? delay.getParams() : delay.params) as Record<string, number>;
    expect(reverbParams.decaySec, "the reverb's own reading").toBeCloseTo(4.5, 5);
    expect(reverbParams.preDelayMs).toBeCloseTo(40, 5);
    expect(delayParams.timeSeconds, "the delay's own reading").toBeCloseTo(0.5, 5);
    expect(delayParams.feedback).toBeCloseTo(0.4, 5);
  });
  it("⭐ is applied even when the genre has no FX profile at all", () => {
    const engine = new AudioEngine({ masterSettings: {} });
    engine.setPattern(pattern("no-such-genre"));
    engine.setEffectsOverrides({ reverb: { decaySec: 3 } });
    const reverb = graphOf(engine).reverb as unknown as { getParams?: () => Record<string, number>; params?: Record<string, number> };
    const params = (typeof reverb.getParams === "function" ? reverb.getParams() : reverb.params) as Record<string, number>;
    expect(params.decaySec).toBeCloseTo(3, 5);
  });
  it("⭐ clamps what arrives over the wire, and refuses a feedback that would never decay", () => {
    const wild = normaliseEffectsOverrides({ delay: { feedback: 5, dampHz: 10 }, reverb: { decaySec: -3, damping: 9 } });
    expect(wild.delay!.feedback).toBe(EFFECTS_LIMITS.feedback.max);
    expect(wild.delay!.dampHz).toBe(EFFECTS_LIMITS.dampHz.min);
    expect(wild.reverb!.decaySec).toBe(EFFECTS_LIMITS.decaySec.min);
    expect(wild.reverb!.damping).toBe(EFFECTS_LIMITS.damping.max);
    expect(normaliseEffectsOverrides({ reverb: { nonsense: 1 } })).toEqual({});
    expect(isEmptyEffectsOverrides({})).toBe(true);
    expect(isEmptyEffectsOverrides({ reverb: { decaySec: 2 } })).toBe(false);
  });
});
describe("a project's effect-rack patch", () => {
  it("⭐ applies only the stages it names, leaving the rest as the genre left them", () => {
    const engine = new AudioEngine({ masterSettings: {} });
    engine.setPattern(pattern("house"));
    const rack = graphOf(engine).fxRack as unknown as { getState: () => Record<string, unknown> };
    const before = rack.getState();
    engine.setEffectsOverrides({ rack: { saturationEnabled: true, saturationDrive: 4 } });
    const after = rack.getState();
    expect(after.saturationEnabled, "what was asked for").toBe(true);
    expect(after.saturationDrive).toBeCloseTo(4, 5);
    expect(after.filterEnabled, "the filter is untouched").toBe(before.filterEnabled);
    expect(after.filterCutoff).toBe(before.filterCutoff);
    expect(after.chorusEnabled).toBe(before.chorusEnabled);
    expect(after.bitDepth).toBe(before.bitDepth);
  });
  it("⭐ clamps each rack field to the range its own stage documents", () => {
    const engine = new AudioEngine({ masterSettings: {} });
    engine.setPattern(pattern("house"));
    engine.setEffectsOverrides({ rack: { saturationDrive: 99, filterCutoff: 5, bitDepth: 999, filterQ: 0.1 } });
    const rack = graphOf(engine).fxRack as unknown as { getState: () => Record<string, number> };
    const state = rack.getState();
    expect(state.saturationDrive).toBe(EFFECTS_LIMITS.saturationDrive.max);
    expect(state.filterCutoff).toBe(EFFECTS_LIMITS.filterCutoff.min);
    expect(state.bitDepth).toBe(EFFECTS_LIMITS.bitDepth.max);
    expect(state.filterQ).toBe(EFFECTS_LIMITS.filterQ.min);
  });
});
describe("merging a patch over what is stored", () => {
  it("⭐ keeps the reverb when a later patch only mentions the rack", () => {
    const engine = new AudioEngine({ masterSettings: {} });
    engine.setPattern(pattern("house"));
    engine.setEffectsOverrides({ reverb: { decaySec: 6 } });
    engine.setEffectsOverrides(mergeEffectsOverrides(engine.getEffectsOverrides(), { rack: { bitcrusherEnabled: true } }));
    const carried = engine.getEffectsOverrides();
    expect(carried.reverb!.decaySec, "the earlier reverb survives the later rack patch").toBe(6);
    expect(carried.rack!.bitcrusherEnabled).toBe(true);
    const rack = graphOf(engine).fxRack as unknown as { getState: () => Record<string, unknown> };
    expect(rack.getState().bitcrusherEnabled).toBe(true);
  });
  it("⭐ does not resurrect a field the patch cleared, so absent still means 'the genre decides'", () => {
    const merged = mergeEffectsOverrides({ reverb: { decaySec: 3 } }, {});
    expect(merged.reverb!.decaySec).toBe(3);
    expect(merged.delay, "nothing invented for a block nobody named").toBeUndefined();
  });
});
