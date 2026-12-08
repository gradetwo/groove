import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { AudioEngine } from "../audio/AudioEngine";
import type { SequencerPattern } from "../types/genre";
import { FakeAudioContext, FakeGainNode, FakeNode, installFakeAudioContext } from "./helpers/fakeAudio";
const STEPS = 16;
const STEP_SECONDS = 0.125;
function pattern(options: { everyStep?: boolean } = {}): SequencerPattern {
  const hitEveryStep = options.everyStep ?? false;
  return {
    genre_id: "lookahead-test",
    bpm: 120,
    swing: 0,
    scale: "C minor",
    totalSteps: STEPS,
    tracks: [
      {
        track_id: "bass",
        name: "Bass",
        instrument: "synth",
        steps: Array.from({ length: STEPS }, (_, i) => (hitEveryStep || i % 4 === 0 ? 1 : 0)),
        velocity: new Array(STEPS).fill(100),
        pitch: new Array(STEPS).fill(36),
        gate: new Array(STEPS).fill(0.8),
        volume: 0.8,
        pan: 0,
        mute: false,
        solo: false,
      },
    ],
  } as unknown as SequencerPattern;
}
type ParamEvent = { type: string; value: number; time: number; timeConstant?: number };
function gainAt(events: readonly ParamEvent[], t: number): number {
  let held = 0;
  let approach: { from: number; t0: number; target: number; tc: number } | null = null;
  for (const event of events) {
    if (event.time > t) break;
    if (
      event.type === "setValueAtTime" ||
      event.type === "linearRampToValueAtTime" ||
      event.type === "exponentialRampToValueAtTime"
    ) {
      held = event.value;
      approach = null;
    } else if (event.type === "setTargetAtTime") {
      approach = { from: held, t0: event.time, target: event.value, tc: event.timeConstant ?? 0.005 };
    }
  }
  if (approach && t > approach.t0) {
    return approach.target + (approach.from - approach.target) * Math.exp(-(t - approach.t0) / approach.tc);
  }
  return held;
}
function settleMs(events: readonly ParamEvent[], from: number, target: number, tolerance: number): number {
  for (let step = 1; step <= 4000; step++) {
    const t = from + step / 20000;
    if (Math.abs(gainAt(events, t) - target) <= tolerance) return (t - from) * 1000;
  }
  return Infinity;
}
function reachableFrom(from: FakeNode): Set<FakeNode> {
  const seen = new Set<FakeNode>();
  const queue: FakeNode[] = [from];
  while (queue.length > 0) {
    const node = queue.shift()!;
    if (seen.has(node)) continue;
    seen.add(node);
    for (const edge of node.outgoing) queue.push(edge.node);
  }
  return seen;
}
function advance(engine: AudioEngine, ctx: FakeAudioContext, seconds: number, tickSeconds = 0.025) {
  const ticks = Math.max(1, Math.round(seconds / tickSeconds));
  const scheduler = engine as unknown as { schedulerLoop: () => void };
  for (let i = 0; i < ticks; i++) {
    ctx.currentTime += tickSeconds;
    scheduler.schedulerLoop();
  }
}
interface Internals {
  nextStepTime: number;
  scheduleAheadSec: number;
  scheduledWindow: Array<{ step: number; time: number; stepDur: number; silenced: Set<number> }>;
}
function internals(engine: AudioEngine): Internals {
  return engine as unknown as Internals;
}
function stripGain(engine: AudioEngine, idx: number): FakeGainNode {
  return (engine as unknown as { trackStrips: Array<{ gain: FakeGainNode }> }).trackStrips[idx].gain;
}
function stripGainEvents(engine: AudioEngine, idx: number): ParamEvent[] {
  return stripGain(engine, idx).gain.events as ParamEvent[];
}
function noteOnsets(ctx: FakeAudioContext, engine: AudioEngine, mark: number, trackIdx = 0): number[] {
  const destination = engine.getTrackDestination(trackIdx) as unknown as FakeNode;
  return ctx.createdOscillators .slice(mark)
    .filter((osc) => reachableFrom(osc as unknown as FakeNode).has(destination))
    .map((osc) => osc.startedAt[0])
    .filter((t): t is number => typeof t === "number")
    .sort((a, b) => a - b);
}
async function playing(options: { everyStep?: boolean } = {}) {
  const engine = new AudioEngine();
  engine.setPattern(pattern(options));
  const ctx = engine.getAudioContext() as unknown as FakeAudioContext;
  const mark = ctx.createdOscillators.length;
  await engine.play();
  return { engine, ctx, mark };
}
describe("⭐5 · a live mute on the look-ahead's own notes", () => {
  let restore: (() => void) | null = null;
  beforeEach(() => {
    restore = installFakeAudioContext();
  });
  afterEach(() => {
    restore?.();
    restore = null;
  });
  it("M4 · a note the engine scheduled reaches the lane's own fader gain", async () => {
    const { engine, ctx, mark } = await playing({ everyStep: true });
    advance(engine, ctx, 0.1);
    const destination = engine.getTrackDestination(0) as unknown as FakeNode;
    expect(reachableFrom(destination).has(stripGain(engine, 0) as unknown as FakeNode), "the lane's fader gain must sit downstream of the destination every voice connects to").toBe(true);
    const onsets = noteOnsets(ctx, engine, mark);
    expect(onsets.length, "no scheduled voice was routed through the lane — the readings would be vacuous").toBeGreaterThan(0);
    expect(ctx.createdOscillators.slice(mark).length).toBeGreaterThan(onsets.length);
    engine.destroy();
  });
  it("M1 · a note already placed is silent at its own onset when the lane is muted", async () => {
    const { engine, ctx, mark } = await playing({ everyStep: true });
    advance(engine, ctx, 0.1);
    const scheduledAhead = noteOnsets(ctx, engine, mark)
      .filter((t) => t > ctx.currentTime)
      .pop()!;
    expect(scheduledAhead - ctx.currentTime, "the note under measurement must have been placed strictly ahead of the mute").toBeGreaterThan(0.05);
    engine.setTrackState(0, { mute: true });
    const atOnset = gainAt(stripGainEvents(engine, 0), scheduledAhead);
    // eslint-disable-next-line no-console
    console.log(
      `[⭐5 M1] a note ${((scheduledAhead - ctx.currentTime) * 1000).toFixed(1)} ms ahead, muted now → ` +
        `lane gain at its onset = ${atOnset.toExponential(3)} (below −60 dB is 8e-4)`
    );
    expect(atOnset).toBeLessThan(0.8 * 1e-3);
    engine.destroy();
  });
  it("M1b · a note already sounding goes quiet fast, and the mute is a ramp rather than a step", async () => {
    const { engine, ctx } = await playing({ everyStep: true });
    advance(engine, ctx, 0.1);
    const mutedAt = ctx.currentTime;
    engine.setTrackState(0, { mute: true });
    const events = stripGainEvents(engine, 0);
    const atMuteInstant = gainAt(events, mutedAt);
    const muteEvents = events.filter((e) => e.time >= mutedAt && e.type === "setTargetAtTime");
    expect(muteEvents.length, "the mute must be applied as a ramp, not a step").toBeGreaterThan(0);
    expect(muteEvents[0].timeConstant, "the ramp must state a time constant").toBeGreaterThan(0);
    expect(atMuteInstant, "the gain must not jump at the mute instant — that is a click").toBeGreaterThan(0.5);
    const ms = settleMs(events, mutedAt, 0, 0.8 * 1e-3);
    // eslint-disable-next-line no-console
    console.log(
      `[⭐5 M1b] −60 dB ${ms.toFixed(1)} ms after the mute; value at the mute instant ${atMuteInstant.toFixed(3)}, ` +
        `time constant ${muteEvents[0].timeConstant}s`
    );
    expect(ms).toBeLessThan(60);
    engine.destroy();
  });
  it("M2 · a note already placed plays at the fader's new value", async () => {
    const { engine, ctx, mark } = await playing({ everyStep: true });
    advance(engine, ctx, 0.1);
    const scheduledAhead = noteOnsets(ctx, engine, mark)
      .filter((t) => t > ctx.currentTime)
      .pop()!;
    const movedAt = ctx.currentTime;
    engine.setTrackState(0, { volume: 0.2 });
    const events = stripGainEvents(engine, 0);
    const atOnset = gainAt(events, scheduledAhead);
    const ms = settleMs(events, movedAt, 0.2, 0.002);
    // eslint-disable-next-line no-console
    console.log(
      `[⭐5 M2] fader 0.8 → 0.2: lane gain at the already-placed note's onset = ${atOnset.toFixed(4)} ` +
        `(target 0.2); within 1% after ${ms.toFixed(1)} ms`
    );
    expect(atOnset).toBeCloseTo(0.2, 6);
    engine.destroy();
  });
});
describe("⭐5 · unmuting: the one window the look-ahead really costs", () => {
  let restore: (() => void) | null = null;
  beforeEach(() => {
    restore = installFakeAudioContext();
  });
  afterEach(() => {
    restore?.();
    restore = null;
  });
  it("M3 · unmute is heard inside the look-ahead window, not after it", async () => {
    const { engine, ctx, mark } = await playing({ everyStep: true });
    engine.setTrackState(0, { mute: true });
    advance(engine, ctx, 1.0);
    const placedWhileMuted = ctx.createdOscillators.length;
    const windowBeforeUnmute = internals(engine)
      .scheduledWindow.map((entry) => entry.time)
      .filter((t) => t > ctx.currentTime);
    engine.setTrackState(0, { mute: false });
    const unmuteAt = ctx.currentTime;
    advance(engine, ctx, 0.5);
    const heard = noteOnsets(ctx, engine, mark).filter((t) => t > unmuteAt);
    const firstOnset = heard[0];
    const gap = firstOnset - unmuteAt;
    // eslint-disable-next-line no-console
    console.log(
      `[⭐5 M3] muted for 1 s, unmuted at t=${unmuteAt.toFixed(3)}: onsets the pass had consumed and still had in ` +
        `the future = [${windowBeforeUnmute.map((t) => t.toFixed(3)).join(", ")}]; first sound ${(gap * 1000).toFixed(0)} ms ` +
        `later (at t=${firstOnset.toFixed(3)}); window = ${internals(engine).scheduleAheadSec}s`
    );
    expect(windowBeforeUnmute.length, "the measurement needs an onset inside the window to give back").toBeGreaterThan(0);
    expect(
      windowBeforeUnmute.every((t) => heard.includes(t)),
      "every onset the pass consumed inside the window must be voiced when the lane becomes audible"
    ).toBe(true);
    expect(gap, "the first sound after an unmute must land inside the window the unmute happened in").toBeLessThan(internals(engine).scheduleAheadSec);
    expect(gainAt(stripGainEvents(engine, 0), firstOnset)).toBeCloseTo(0.8, 3);
    const reported = (
      engine as unknown as { stepQueue: Array<{ step: number; time: number; activeTracks: number[] }> }
    ).stepQueue.find((item) => Math.abs(item.time - firstOnset) < 1e-9);
    expect(reported?.activeTracks, "the step that was given its onset back must report the lane").toContain(0);
    expect(ctx.createdOscillators.length).toBeGreaterThan(placedWhileMuted);
    engine.destroy();
  });
  it("M3b · a lane muted for the whole pass still places no voices (being muted stays free)", async () => {
    const { engine, ctx } = await playing({ everyStep: true });
    engine.setTrackState(0, { mute: true });
    const before = ctx.createdOscillators.length;
    advance(engine, ctx, 1.0);
    // eslint-disable-next-line no-console
    console.log(`[⭐5 M3b] voices placed by a lane muted for 1 s: ${ctx.createdOscillators.length - before}`);
    expect(ctx.createdOscillators.length).toBe(before);
    engine.destroy();
  });
  it("M3c · the re-voice is in the future, never a late blip from the muted past", async () => {
    const { engine, ctx, mark } = await playing({ everyStep: true });
    engine.setTrackState(0, { mute: true });
    advance(engine, ctx, 0.4);
    const unmuteAt = ctx.currentTime;
    engine.setTrackState(0, { mute: false });
    const onsets = noteOnsets(ctx, engine, mark).filter((t) => t > unmuteAt - 1e-9);
    expect(onsets.length).toBeGreaterThan(0);
    expect(onsets[0] - unmuteAt).toBeLessThanOrEqual(STEP_SECONDS + 0.05);
    engine.destroy();
  });
});
describe("⭐5 · the recorded-lane path (excluded, and said so)", () => {
  let restore: (() => void) | null = null;
  beforeEach(() => {
    restore = installFakeAudioContext();
  });
  afterEach(() => {
    restore?.();
    restore = null;
  });
  it("M5 · a recorded lane's destination is the bus *after* the strips, so the strip gain cannot reach it", async () => {
    const { engine } = await playing({ everyStep: true });
    const laneDestination = engine.getTrackDestination(0) as unknown as FakeNode;
    const samplerDestination = engine.musicDestination as unknown as FakeNode;
    expect(samplerDestination).not.toBe(laneDestination);
    expect(reachableFrom(laneDestination).has(samplerDestination)).toBe(true);
    expect(reachableFrom(samplerDestination).has(stripGain(engine, 0) as unknown as FakeNode)).toBe(false);
    engine.destroy();
  });
  it.skip("M6 · mute/fader on a recorded lane take effect on already-placed voices (sampler workstream)", () => {
    // Deliberately not implemented in this workstream: see the note above and the report for ⭐5.
  });
});
