import { describe, it, expect, afterEach } from "vitest";
import { noisePositionFor, noiseOffsetForHit } from "../audio/noise";
import { renderPatternOffline } from "../audio/WavExporter";
import { FakeOfflineAudioContext, installFakeOfflineAudioContext } from "./helpers/fakeAudio";
import type { SequencerPattern } from "../types/genre";
import { setGs1OfflineCapability } from "../audio/gs1/gs1OfflineCapability";
function drumPattern(trackId: string, name: string, steps: number): SequencerPattern {
  return {
    genre_id: "noise-variation",
    bpm: 120,
    swing: 0,
    scale: "C minor",
    totalSteps: steps,
    tracks: [
      {
        track_id: trackId,
        name,
        instrument: "drum",
        steps: new Array(steps).fill(1),
        velocity: new Array(steps).fill(100),
        pitch: new Array(steps).fill(0),
        gate: new Array(steps).fill(0.8),
        volume: 0.8,
        pan: 0,
        mute: false,
        solo: false,
      },
    ],
  } as unknown as SequencerPattern;
}
describe("noisePositionFor", () => {
  it("is stable for the same hit", () => {
    expect(noisePositionFor(2, 7, 1)).toBe(noisePositionFor(2, 7, 1));
  });
  it("distinguishes track, step and ratchet", () => {
    const base = noisePositionFor(0, 0, 0);
    expect(noisePositionFor(1, 0, 0)).not.toBe(base);
    expect(noisePositionFor(0, 1, 0)).not.toBe(base);
    expect(noisePositionFor(0, 0, 1)).not.toBe(base);
  });
  it("never collides across a realistic pattern size", () => {
    const seen = new Set<number>();
    for (let t = 0; t < 8; t++) {
      for (let s = 0; s < 64; s++) {
        for (let r = 0; r < 8; r++) seen.add(noisePositionFor(t, s, r));
      }
    }
    expect(seen.size).toBe(8 * 64 * 8);
  });
  it("produces offsets that vary from hit to hit", () => {
    const offsets = new Set<number>();
    for (let s = 0; s < 32; s++) {
      offsets.add(noiseOffsetForHit(noisePositionFor(2, s), 88200, 22050));
    }
    expect(offsets.size).toBeGreaterThan(28);
  });
});
describe("per-hit noise offsets reach the drum voices", () => {
  let restore: (() => void) | null = null;
  afterEach(() => {
    restore?.();
    restore = null;
  });
  it("gives each hi-hat hit a different noise read offset", async () => {
    restore = installFakeOfflineAudioContext();
    await renderPatternOffline(drumPattern("hihat", "HiHat", 16), { drumKit: "909" });
    const ctx = FakeOfflineAudioContext.lastInstance!;
    const offsets = ctx.createdBufferSources
      .flatMap((source) => source.started.map((s) => s.offset))
      .filter((offset) => offset !== undefined);
    expect(offsets.length).toBeGreaterThan(0);
    const distinct = new Set(offsets);
    expect(distinct.size).toBeGreaterThan(1);
    expect(offsets.some((o) => o > 0)).toBe(true);
  });
  it("keeps every offset inside the buffer so start() is always valid", async () => {
    restore = installFakeOfflineAudioContext();
    await renderPatternOffline(drumPattern("snare", "Snare", 16), { drumKit: "909" });
    const ctx = FakeOfflineAudioContext.lastInstance!;
    const bufferDuration = 2;
    for (const source of ctx.createdBufferSources) {
      for (const { offset } of source.started) {
        expect(offset).toBeGreaterThanOrEqual(0);
        expect(offset).toBeLessThan(bufferDuration);
      }
    }
  });
  it("is reproducible: two renders of the same pattern agree hit for hit", async () => {
    restore = installFakeOfflineAudioContext();
    await renderPatternOffline(drumPattern("percussion", "Perc", 16), { drumKit: "909" });
    const first = FakeOfflineAudioContext.lastInstance!.createdBufferSources.flatMap((s) =>
      s.started.map((x) => x.offset)
    );
    restore();
    restore = installFakeOfflineAudioContext();
    await renderPatternOffline(drumPattern("percussion", "Perc", 16), { drumKit: "909" });
    const second = FakeOfflineAudioContext.lastInstance!.createdBufferSources.flatMap((s) =>
      s.started.map((x) => x.offset)
    );
    expect(first).toEqual(second);
    expect(first.length).toBeGreaterThan(0);
  });
});
setGs1OfflineCapability("usable");
