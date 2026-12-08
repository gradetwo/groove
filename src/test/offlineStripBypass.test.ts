import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { renderPatternOffline } from "../audio/WavExporter";
import { FakeAudioGraph, installFakeAudioContext, installFakeOfflineAudioContext } from "./helpers/fakeAudio";
const rep = (pattern: number[]): number[] => {
  const out: number[] = [];
  for (let i = 0; i < 16; i++) out.push(pattern[i % pattern.length] ?? 0);
  return out;
};
const track = (id: string, steps: number[]) => ({ track_id: id, name: id, instrument: id === "kick" ? "kick" : "synth", steps, velocity: rep([100]), pitch: rep([0]), volume: 0.8, pan: 0 });
const patternWith = (extraEmpty: number) =>
  ({
    genre_id: "offline_strip_bypass",
    bpm: 120,
    totalSteps: 16,
    scale: "C major",
    tracks: [track("kick", rep([4, 0, 0, 0])), ...Array.from({ length: extraEmpty }, (_, i) => track(`pad-${i}`, rep([0])))],
  }) as unknown as Parameters<typeof renderPatternOffline>[0];
async function gainsFor(extraEmpty: number): Promise<number> {
  const spy = vi.spyOn(FakeAudioGraph.prototype, "createGain");
  try {
    await renderPatternOffline(patternWith(extraEmpty));
    return spy.mock.calls.length;
  } finally {
    spy.mockRestore();
  }
}
let restoreAudio: (() => void) | null = null;
let restoreOffline: (() => void) | null = null;
beforeEach(() => {
  restoreAudio = installFakeAudioContext();
  restoreOffline = installFakeOfflineAudioContext();
});
afterEach(() => {
  restoreAudio?.();
  restoreOffline?.();
  restoreAudio = null;
  restoreOffline = null;
});
describe("the offline renderer's channel strips", () => {
  it("⭐ empty tracks add no strip: appending them does not move the counter", async () => {
    const four = await gainsFor(4);
    const eight = await gainsFor(8);
    expect(
      eight,
      `eight empty tracks allocated ${eight} gains against ${four} for four — empty tracks are still building strips`
    ).toBe(four);
  });
  it("⭐ a track that can sound still gets its strip, so the saving is not the audible path", async () => {
    const withSounding = await gainsFor(0);
    expect(withSounding, "the track with notes must still build its strip").toBeGreaterThan(0);
    expect(await gainsFor(8), "empty tracks did not reduce a strip that was needed").toBe(withSounding);
  });
});
