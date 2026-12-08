import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { AudioEngine } from "../audio/AudioEngine";
import { FakeAudioContext, installFakeAudioContext } from "./helpers/fakeAudio";
import type { SequencerPattern } from "../types/genre";
const ALLOCATIONS_PER_SCHEDULED_STEP = 4;
const SCHEDULED_STEPS = 64;
const ALLOCATION_CAP = ALLOCATIONS_PER_SCHEDULED_STEP * SCHEDULED_STEPS;
interface StepQueueEntry { step: number; time: number; activeTracks: number[] }
interface WindowEntry { step: number; time: number; stepDur: number; silenced: Set<number> }
function makePattern(trackCount: number): SequencerPattern {
  const steps = 16;
  return {
    genre_id: "scheduler-allocation",
    bpm: 120,
    swing: 0,
    scale: "C minor",
    totalSteps: steps,
    tracks: Array.from({ length: trackCount }, (_, t) => ({
      track_id: `lane-${t}`,
      name: `Lane ${t}`,
      instrument: t % 3 === 0 ? "drum" : "synth",
      steps: Array.from({ length: steps }, (_, i) => (i % 4 === 0 ? 1 : 0)),
      velocity: new Array(steps).fill(100),
      pitch: Array.from({ length: steps }, (_, i) => (i % 8 === 2 ? 36 : 0)),
      gate: new Array(steps).fill(0.8),
      volume: 0.8,
      pan: 0,
      mute: false,
      solo: false,
    })),
  } as unknown as SequencerPattern;
}
interface AllocationCounts {
  queued: number;
  windowed: number;
  silencedSets: number;
  scheduleStepCalls: number;
  distinctActiveTrackArrays: number;
  distinctSilencedSets: number;
  total: number;
}
function measureSchedulerAllocations(
  engine: AudioEngine,
  ctx: FakeAudioContext,
  targetSteps: number
): AllocationCounts {
  const internal = engine as unknown as { stepQueue: StepQueueEntry[]; scheduledWindow: WindowEntry[]; scheduleStep: (...args: unknown[]) => number[]; schedulerLoop: () => void; };
  const counts = { queued: 0, windowed: 0, silencedSets: 0, scheduleStepCalls: 0 };
  const activeTrackArrays: number[][] = [];
  const silencedSets: Set<number>[] = [];
  const originalQueuePush = internal.stepQueue.push.bind(internal.stepQueue);
  internal.stepQueue.push = (...items: StepQueueEntry[]) => {
    counts.queued += items.length;
    return originalQueuePush(...items);
  };
  const originalWindowPush = internal.scheduledWindow.push.bind(internal.scheduledWindow);
  internal.scheduledWindow.push = (...items: WindowEntry[]) => {
    counts.windowed += items.length;
    for (const item of items) silencedSets.push(item.silenced);
    return originalWindowPush(...items);
  };
  const originalScheduleStep = internal.scheduleStep;
  internal.scheduleStep = function (this: unknown, ...args: unknown[]): number[] {
    counts.scheduleStepCalls += 1;
    const result = originalScheduleStep.apply(this, args);
    activeTrackArrays.push(result);
    return result;
  };
  const NativeSet = globalThis.Set;
  class CountingSet<T> extends NativeSet<T> {
    constructor(iterable?: Iterable<T> | null) {
      super(iterable ? Array.from(iterable) : undefined);
      counts.silencedSets += 1;
    }
  }
  globalThis.Set = CountingSet as unknown as SetConstructor;
  try {
    let guard = 0;
    while (counts.queued < targetSteps && guard < 100_000) {
      ctx.currentTime += 0.025;
      internal.schedulerLoop();
      guard += 1;
    }
  } finally {
    globalThis.Set = NativeSet;
  }
  const total = counts.queued + counts.windowed + counts.silencedSets + counts.scheduleStepCalls;
  return { ...counts, distinctActiveTrackArrays: new NativeSet(activeTrackArrays).size, distinctSilencedSets: new NativeSet(silencedSets).size, total };
}
describe("scheduler allocation shape (measured on the fake AudioContext)", () => {
  let restore: (() => void) | null = null;
  beforeEach(() => {
    restore = installFakeAudioContext();
  });
  afterEach(() => {
    restore?.();
    restore = null;
  });
  for (const trackCount of [2, 8]) {
    it(`schedules ${SCHEDULED_STEPS} steps at <= ${ALLOCATIONS_PER_SCHEDULED_STEP} objects/step with ${trackCount} tracks`, async () => {
      const engine = new AudioEngine();
      engine.setPattern(makePattern(trackCount));
      await engine.play();
      const ctx = engine.getAudioContext() as unknown as FakeAudioContext;
      const measured = measureSchedulerAllocations(engine, ctx, SCHEDULED_STEPS);
      expect(measured.queued).toBe(SCHEDULED_STEPS);
      expect(measured.windowed).toBe(SCHEDULED_STEPS);
      expect(measured.silencedSets).toBe(SCHEDULED_STEPS);
      expect(measured.scheduleStepCalls).toBe(SCHEDULED_STEPS);
      expect(measured.distinctSilencedSets).toBe(SCHEDULED_STEPS);
      expect(measured.distinctActiveTrackArrays).toBe(SCHEDULED_STEPS);
      expect(measured.total).toBeLessThanOrEqual(ALLOCATION_CAP);
      engine.destroy();
    });
  }
});
