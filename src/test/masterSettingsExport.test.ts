import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { installFakeOfflineAudioContext } from "./helpers/fakeAudio";
import type { SequencerPattern } from "../types/genre";
const { buildMasterGraphSpy } = vi.hoisted(() => ({ buildMasterGraphSpy: vi.fn() }));
vi.mock("../audio/masterGraph", async () => {
  const actual = await vi.importActual<typeof import("../audio/masterGraph")>("../audio/masterGraph");
  return {
    ...actual,
    buildMasterGraph: (ctx: unknown, options: unknown) => {
      buildMasterGraphSpy(options);
      return (actual.buildMasterGraph as unknown as (c: unknown, o: unknown) => unknown)(ctx, options);
    },
  };
});
const { renderPatternOffline } = await import("../audio/WavExporter");
const { MASTER_DEFAULTS } = await import("../data/masterSettings");
function pattern(): SequencerPattern {
  const steps = new Array(16).fill(1);
  return {
    genre_id: "master-settings-export",
    bpm: 120,
    swing: 0,
    scale: "C minor",
    totalSteps: 16,
    tracks: [{ track_id: "kick", name: "Kick", instrument: "drum", steps, velocity: new Array(16).fill(100), pitch: new Array(16).fill(0) }],
  } as unknown as SequencerPattern;
}
let restore: (() => void) | null = null;
beforeEach(() => {
  buildMasterGraphSpy.mockClear();
  restore = installFakeOfflineAudioContext();
});
afterEach(() => {
  restore?.();
  restore = null;
});
function optionsUsed(): Record<string, unknown> {
  expect(buildMasterGraphSpy, "the offline renderer built a master graph").toHaveBeenCalled();
  return buildMasterGraphSpy.mock.calls.at(-1)![0] as Record<string, unknown>;
}
describe("an export's mastering settings", () => {
  it("⭐ masters the file with the project's values, so the export matches what was heard", async () => {
    await renderPatternOffline(pattern(), {
      masterSettings: { busComp: { enabled: false, thresholdDb: -30, kneeDb: 14, ratio: 6, releaseSec: 0.6, makeupDb: -3 }, limiter: { ceilingDb: -4, releaseFastMs: 90, releaseSlowMs: 700 } },
    });
    const used = optionsUsed();
    expect(used.masterBusCompThresholdDb, "the project's threshold, not MASTER_BUS_COMP_THRESHOLD_DB").toBe(-30);
    expect(used.masterBusCompKneeDb).toBe(14);
    expect(used.masterBusCompRatio).toBe(6);
    expect(used.masterBusCompReleaseSec).toBe(0.6);
    expect(used.masterMakeupDb).toBe(-3);
    expect(used.masterBusCompEnabled).toBe(false);
    expect(used.limiterCeilingDb, "the ceiling the project set, not the limiter's own constant").toBe(-4);
    expect(used.limiterReleaseFastMs).toBe(90);
    expect(used.limiterReleaseSlowMs).toBe(700);
  });
  it("⭐ lets a single-value diagnostic still win, so the settings block stays additive", async () => {
    await renderPatternOffline(pattern(), { limiterCeilingDb: -9, masterSettings: { limiter: { ceilingDb: -4 } } });
    expect(optionsUsed().limiterCeilingDb).toBe(-9);
  });
  it("⭐ states nothing when the project says nothing, so an old export is byte-for-byte what it was", async () => {
    await renderPatternOffline(pattern());
    const used = optionsUsed();
    expect(used.limiterCeilingDb, "absent means the graph decides, not this option").toBeUndefined();
    expect(used.masterBusCompThresholdDb).toBeUndefined();
    expect(MASTER_DEFAULTS.busComp.thresholdDb, "and the graph's constants are still the defaults, pinned elsewhere").toBe(-16);
  });
  it("⭐ clamps a hand-edited project on the way in, so a file cannot ask for more than the DSP honours", async () => {
    await renderPatternOffline(pattern(), { masterSettings: { limiter: { ceilingDb: 12 } } });
    expect(optionsUsed().limiterCeilingDb).toBe(0);
  });
});
