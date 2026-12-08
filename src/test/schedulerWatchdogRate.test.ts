import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { AudioEngine } from "../audio/AudioEngine";
import { installFakeAudioContext } from "./helpers/fakeAudio";
import type { SequencerPattern } from "../types/genre";
function makePattern(): SequencerPattern {
  const steps = 16;
  return {
    genre_id: "scheduler-watchdog-rate",
    bpm: 120,
    swing: 0,
    scale: "C minor",
    totalSteps: steps,
    tracks: [
      {
        track_id: "lane-0",
        name: "Lane 0",
        instrument: "drum",
        steps: Array.from({ length: steps }, (_, i) => (i % 4 === 0 ? 1 : 0)),
      },
    ],
  } as unknown as SequencerPattern;
}
let clockMs = 0;
let restoreAudio: (() => void) | null = null;
beforeEach(() => {
  restoreAudio = installFakeAudioContext();
  vi.useFakeTimers();
  vi.setSystemTime(0);
  clockMs = 0;
  vi.spyOn(performance, "now").mockImplementation(() => clockMs);
});
afterEach(() => {
  vi.useRealTimers();
  restoreAudio?.();
  restoreAudio = null;
  vi.restoreAllMocks();
});
async function advance(ms: number): Promise<void> {
  for (let i = 0; i < ms; i++) {
    clockMs += 1;
    await vi.advanceTimersByTimeAsync(1);
  }
}
async function entriesPerSecond(): Promise<number> {
  const engine = new AudioEngine();
  const internals = engine as unknown as { schedulerLoop: () => void; workletClock: { stop: () => void } };
  const spy = vi.spyOn(internals, "schedulerLoop");
  engine.setPattern(makePattern());
  await engine.play();
  spy.mockClear();
  await advance(1_000);
  const entries = spy.mock.calls.length;
  engine.stop();
  return entries;
}
describe("AudioEngine · the watchdog fires on a stall, not on a healthy clock", () => {
  it("⭐ enters the loop about once per primary tick, not once per tick plus once per watchdog interval", async () => {
    const entries = await entriesPerSecond();
    expect(entries, `healthy second entered schedulerLoop ${entries} times (primary ≈50, plus watchdog ≈25)`).toBeGreaterThanOrEqual(40);
    expect(entries, `healthy second entered schedulerLoop ${entries} times — the watchdog is running as a second clock`).toBeLessThan(60);
  });
  it("⭐ still drives the loop when the primary clock goes silent, which is the safety the unconditional call gave", async () => {
    const engine = new AudioEngine();
    const internals = engine as unknown as { schedulerLoop: () => void; workletClock: { stop: () => void } };
    const spy = vi.spyOn(internals, "schedulerLoop");
    engine.setPattern(makePattern());
    await engine.play();
    internals.workletClock.stop();
    spy.mockClear();
    await advance(1_000);
    const entries = spy.mock.calls.length;
    engine.stop();
    expect(entries, "the primary clock stopped and the watchdog never took over").toBeGreaterThan(4);
  });
});
