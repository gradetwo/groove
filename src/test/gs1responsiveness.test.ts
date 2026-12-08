import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AudioEngine } from "../audio/AudioEngine";
import { Gs1VoicePool, type PoolNote } from "../audio/gs1/Gs1VoicePool";
import { DEFAULT_GS1_ROUTING_ENABLED, setGs1RoutingEnabled } from "../audio/gs1/gs1Tracks";
import { GS1_EXPECTED_ABI, type Gs1Host } from "../audio/gs1/Gs1Host";
import type { SequencerPattern, SequencerTrack } from "../types/genre";
import { installFakeAudioContext } from "./helpers/fakeAudio";
const SR = 48000;
function makeHost() {
  const calls = { noteOnAt: 0, patches: 0, allNotesOff: 0, dispose: 0 };
  const host = {
    scheduledNoteLatencyFrames: 128,
    ready: Promise.resolve({ abi: GS1_EXPECTED_ABI, variant: "simd" }),
    output: { connect: vi.fn() },
    noteOnAt: () => {
      calls.noteOnAt += 1;
    },
    noteOffAt: () => {},
    onAnalysis: () => () => undefined,
    setPatch: () => {
      calls.patches += 1;
    },
    setModRoute: () => undefined,
    setGenre: () => undefined,
    allNotesOff: () => {
      calls.allNotesOff += 1;
    },
    dispose: () => {
      calls.dispose += 1;
    },
  } as unknown as Gs1Host;
  return { host, calls };
}
const ctx = { sampleRate: SR } as BaseAudioContext;
const dest = {} as AudioNode;
const note = (over: Partial<PoolNote> = {}): PoolNote => ({ note: 60, time: 0.5, duration: 0.25, velocity: 0.8, ...over });
beforeEach(() => {
  setGs1RoutingEnabled(true);
  localStorage.clear();
});
afterEach(() => {
  setGs1RoutingEnabled(DEFAULT_GS1_ROUTING_ENABLED);
  localStorage.clear();
});
describe("GS-1 pool · a timbre change must not rebuild the host", () => {
  it("reuses the loaded host and just pushes the new patch", async () => {
    const first = makeHost();
    const createHost = vi.fn(async () => first.host);
    const pool = new Gs1VoicePool(ctx, { createHost: createHost as never });
    await pool.ensureTrack(4, "chords", "warm_pad", dest);
    expect(pool.tryPlay(4, "chords", "warm_pad", [note()], dest)).toBe(true);
    const patchesAfterFirst = first.calls.patches;
    expect(pool.tryPlay(4, "chords", "rhodes_ep", [note()], dest)).toBe(true);
    expect(createHost).toHaveBeenCalledTimes(1);
    expect(first.calls.dispose).toBe(0);
    expect(first.calls.noteOnAt).toBe(2);
    expect(first.calls.patches).toBeGreaterThan(patchesAfterFirst);
  });
  it("keeps the host alive when the new instrument has no GS-1 patch", async () => {
    const { host, calls } = makeHost();
    const pool = new Gs1VoicePool(ctx, { createHost: (async () => host) as never });
    await pool.ensureTrack(4, "chords", "warm_pad", dest);
    expect(pool.tryPlay(4, "chords", "warm_pad", [note()], dest)).toBe(true);
    const before = calls.noteOnAt;
    expect(pool.tryPlay(4, "chords", "piano", [note()], dest)).toBe(false);
    expect(calls.noteOnAt).toBe(before);
    expect(calls.dispose).toBe(0);
    expect(pool.tryPlay(4, "chords", "warm_pad", [note()], dest)).toBe(true);
    expect(pool.isTrackReady(4)).toBe(true);
  });
});
describe("AudioEngine · switching GS-1 off must not stall the click", () => {
  let restore: () => void;
  beforeEach(() => {
    restore = installFakeAudioContext();
  });
  afterEach(() => {
    restore();
  });
  const makeEngineAndPool = () => {
    const { host, calls } = makeHost();
    const pool = {
      isTrackReady: () => true,
      ensureTrack: async () => true,
      tryPlay: () => true,
      releaseAll: vi.fn(),
      dispose: vi.fn(),
    } as unknown as Gs1VoicePool;
    const engine = new AudioEngine({ createGs1Pool: () => pool });
    void host;
    void calls;
    return { engine, pool };
  };
  it("silences immediately but defers the teardown, and cancels it if switched back on", () => {
    vi.useFakeTimers();
    try {
      const { engine, pool } = makeEngineAndPool();
      engine.setGs1Enabled(false);
      expect(pool.releaseAll).toHaveBeenCalledTimes(1);
      expect(pool.dispose).not.toHaveBeenCalled();
      engine.setGs1Enabled(true);
      vi.advanceTimersByTime(10_000);
      expect(pool.dispose).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
  it("does dispose once the user stays switched off", () => {
    vi.useFakeTimers();
    try {
      const { engine, pool } = makeEngineAndPool();
      engine.setGs1Enabled(false);
      vi.advanceTimersByTime(5_000);
      expect(pool.dispose).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
describe("AudioEngine · a pattern commit only re-applies what changed", () => {
  let restore: () => void;
  beforeEach(() => {
    restore = installFakeAudioContext();
  });
  afterEach(() => {
    restore();
  });
  const track = (over: Partial<SequencerTrack> = {}): SequencerTrack =>
    ({ track_id: "chords", name: "Chords", instrument: "warm_pad", steps: new Array(16).fill(1), velocity: new Array(16).fill(100), volume: 0.8, pan: 0, ...over }) as unknown as SequencerTrack;
  const pattern = (tracks: SequencerTrack[]): SequencerPattern =>
    ({ genre_id: "chicago-house", bpm: 120, scale: "C minor", totalSteps: 16, tracks }) as SequencerPattern;
  it("does not push unchanged chains again, and pushes a changed one exactly once", () => {
    const engine = new AudioEngine();
    const tracks = [track(), track({ track_id: "lead", name: "Lead" })];
    engine.setPattern(pattern(tracks));
    const afterFirst = engine.getPatternInsertApplications();
    expect(afterFirst).toBe(2);
    engine.setPattern(pattern([track(), track({ track_id: "lead", name: "Lead" })]));
    expect(engine.getPatternInsertApplications()).toBe(afterFirst);
    const edited = [track({ insert: { drive: { enabled: true, amount: 0.4, mix: 0.3 } } as never }), track({ track_id: "lead", name: "Lead" })];
    engine.setPattern(pattern(edited));
    expect(engine.getPatternInsertApplications()).toBe(afterFirst + 1);
  });
  it("re-resolves the chains when the genre changes, because the defaults differ", () => {
    const engine = new AudioEngine();
    engine.setPattern(pattern([track()]));
    const afterFirst = engine.getPatternInsertApplications();
    engine.setPattern({ ...pattern([track()]), genre_id: "heavy-metal" });
    expect(engine.getPatternInsertApplications()).toBe(afterFirst + 1);
  });
});
