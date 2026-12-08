import { afterEach, describe, expect, it } from "vitest";
import { exportMasterWav, exportStemsZip, renderPatternOffline, WORKLETS_UNAVAILABLE_PROBLEM } from "../audio/WavExporter";
import type { DrumPattern } from "../types/genre";
import { FakeOfflineAudioContext, installFakeOfflineAudioContext } from "./helpers/fakeAudio";
const PATTERN: DrumPattern = {
  genre_id: "deep-house",
  bpm: 124,
  swing: 0,
  scale: "minorPentatonic",
  tracks: [
    { name: "Kick", track_id: "kick", instrument: "kick", steps: [1, 0, 0, 0], volume: 0.9, pan: 0 },
    { name: "Snare", track_id: "snare", instrument: "snare", steps: [0, 0, 1, 0], volume: 0.8, pan: 0 },
  ],
};
describe("a render without worklets says so", () => {
  let restore: (() => void) | null = null;
  afterEach(() => {
    restore?.();
    restore = null;
  });
  it("reports the origin problem when the context has no audioWorklet", async () => {
    restore = installFakeOfflineAudioContext();
    FakeOfflineAudioContext.workletsAvailable = false;
    const problems: string[] = [];
    let limiterKind = "";
    const buffer = await renderPatternOffline(PATTERN, {
      bpm: 124,
      onProblems: (list) => problems.push(...list),
      onLimiterKind: (kind) => {
        limiterKind = kind;
      },
    });
    expect(buffer.length).toBeGreaterThan(0);
    expect(problems).toContain(WORKLETS_UNAVAILABLE_PROBLEM);
    expect(problems[0]).toMatch(/ran without audio worklets/);
    expect(problems[0]).toMatch(/secure context/);
    expect(limiterKind).toBe("fallback");
  });
  it("says nothing when the context has one — even though the limiter still falls back here", async () => {
    restore = installFakeOfflineAudioContext();
    expect(FakeOfflineAudioContext.workletsAvailable).toBe(true);
    const problems: string[] = [];
    let limiterKind = "";
    await renderPatternOffline(PATTERN, {
      bpm: 124,
      onProblems: (list) => problems.push(...list),
      onLimiterKind: (kind) => {
        limiterKind = kind;
      },
    });
    expect(limiterKind).toBe("fallback");
    expect(problems.some((problem) => /without audio worklets/.test(problem))).toBe(false);
    expect(problems).not.toContain(WORKLETS_UNAVAILABLE_PROBLEM);
  });
});
describe("the app's export carries the origin fact out", () => {
  let restore: (() => void) | null = null;
  afterEach(() => {
    restore?.();
    restore = null;
  });
  it("flags a master export from a context with no worklets", async () => {
    restore = installFakeOfflineAudioContext();
    FakeOfflineAudioContext.workletsAvailable = false;
    const result = await exportMasterWav(PATTERN, "deep-house", { bpm: 124 });
    expect(result.workletsUnavailable).toBe(true);
    FakeOfflineAudioContext.workletsAvailable = true;
    const clean = await exportMasterWav(PATTERN, "deep-house", { bpm: 124 });
    expect(clean.workletsUnavailable).toBe(false);
  });
  it("flags a stem package when any stem rendered without worklets", async () => {
    restore = installFakeOfflineAudioContext();
    FakeOfflineAudioContext.workletsAvailable = false;
    const zipped = await exportStemsZip(PATTERN, "deep-house", { bpm: 124 });
    expect(zipped.workletsUnavailable).toBe(true);
  });
});
