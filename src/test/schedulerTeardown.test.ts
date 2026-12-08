import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { AudioEngine } from "../audio/AudioEngine";
import { AudioWorkletClock } from "../audio/AudioWorkletClock";
import { installFakeAudioContext } from "./helpers/fakeAudio";
import type { SequencerPattern } from "../types/genre";
function makePattern(): SequencerPattern {
  const steps = 16;
  return {
    genre_id: "scheduler-teardown",
    bpm: 120,
    swing: 0,
    scale: "C minor",
    totalSteps: steps,
    tracks: [
      {
        track_id: "kick",
        name: "Kick",
        instrument: "drum",
        steps: Array.from({ length: steps }, (_, i) => (i % 4 === 0 ? 1 : 0)),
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
describe("transport teardown · stop() kills the clock and the watchdog", () => {
  let restore: (() => void) | null = null;
  beforeEach(() => {
    restore = installFakeAudioContext();
  });
  afterEach(() => {
    restore?.();
    restore = null;
    vi.restoreAllMocks();
  });
  it("stop() stops the worklet clock and clears the scheduling interval", async () => {
    const clockStop = vi.spyOn(AudioWorkletClock.prototype, "stop");
    const setIntervalSpy = vi.spyOn(globalThis, "setInterval");
    const clearIntervalSpy = vi.spyOn(globalThis, "clearInterval");
    const engine = new AudioEngine();
    try {
      engine.setPattern(makePattern());
      await engine.play();
      const timerId = (engine as unknown as { scheduleTimerId: unknown }).scheduleTimerId;
      expect(timerId).toBeTruthy();
      const startedIds: unknown[] = setIntervalSpy.mock.results.map((r) => r.value as unknown);
      expect(startedIds).toContain(timerId);
      engine.stop();
      expect(clockStop).toHaveBeenCalled();
      expect(clearIntervalSpy).toHaveBeenCalledWith(timerId);
      expect((engine as unknown as { scheduleTimerId: unknown }).scheduleTimerId).toBeNull();
      const clearedIds = clearIntervalSpy.mock.calls.map((c) => c[0] as unknown);
      const liveIds = startedIds.filter((id) => !clearedIds.includes(id));
      expect(liveIds).toEqual([]);
    } finally {
      engine.destroy();
    }
  });
});
