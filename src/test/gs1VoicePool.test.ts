import { afterEach, describe, expect, it, vi } from "vitest";
import { Gs1VoicePool, type PoolNote } from "../audio/gs1/Gs1VoicePool";
import { GS1_EXPECTED_ABI } from "../audio/gs1/Gs1Host";
import { DEFAULT_GS1_ROUTING_ENABLED, setGs1RoutingEnabled } from "../audio/gs1/gs1Tracks";
import type { Gs1Host } from "../audio/gs1/Gs1Host";
const SR = 48000;
function makeHost(options: { latency?: number; readyDelayMs?: number; fail?: boolean } = {}) {
  const calls: { noteOnAt: number[][]; noteOffAt: number[][]; patches: number } = { noteOnAt: [], noteOffAt: [], patches: 0 };
  const host = {
    scheduledNoteLatencyFrames: options.latency ?? 128,
    ready: options.fail
      ? Promise.reject(new Error("load failed"))
      : new Promise<{ abi: number; variant: "simd" }>((resolve) =>
          setTimeout(() => resolve({ abi: GS1_EXPECTED_ABI, variant: "simd" }), options.readyDelayMs ?? 0)
        ),
    output: { connect: vi.fn() },
    noteOnAt: (note: number, velocity: number, atFrame: number, pan?: number) =>
      calls.noteOnAt.push([note, velocity, atFrame, pan ?? 0]),
    noteOffAt: (note: number, atFrame: number) => calls.noteOffAt.push([note, atFrame]),
    onAnalysis: () => () => undefined,
    setPatch: () => {
      calls.patches += 1;
    },
    setModRoute: () => undefined,
    allNotesOff: vi.fn(),
    dispose: vi.fn(),
  } as unknown as Gs1Host;
  return { host, calls };
}
const ctx = { sampleRate: SR } as BaseAudioContext;
const dest = {} as AudioNode;
const note = (over: Partial<PoolNote> = {}): PoolNote => ({ note: 60, time: 0.5, duration: 0.25, velocity: 0.8, ...over });
afterEach(() => setGs1RoutingEnabled(DEFAULT_GS1_ROUTING_ENABLED));
describe("the pool refuses until it can actually play", () => {
  it("returns false while routing is disabled", () => {
    setGs1RoutingEnabled(false);
    const pool = new Gs1VoicePool(ctx, { createHost: (async () => makeHost().host) as never });
    expect(pool.tryPlay(0, "chords", "warm_pad", [note()], dest)).toBe(false);
  });
  it("returns false for the first note and loads in the background", async () => {
    setGs1RoutingEnabled(true);
    const { host, calls } = makeHost({ readyDelayMs: 5 });
    const createHost = vi.fn(async () => host);
    const pool = new Gs1VoicePool(ctx, { createHost: createHost as never });
    expect(pool.tryPlay(0, "chords", "warm_pad", [note()], dest)).toBe(false);
    await vi.waitFor(() => expect(pool.isTrackReady(0)).toBe(true));
    expect(createHost).toHaveBeenCalledTimes(1);
    expect(calls.noteOnAt).toHaveLength(0);
    expect(pool.tryPlay(0, "chords", "warm_pad", [note()], dest)).toBe(true);
    expect(calls.noteOnAt).toHaveLength(1);
  });
  it("returns false for an instrument with no GS-1 patch, even when ready", async () => {
    setGs1RoutingEnabled(true);
    const { host } = makeHost();
    const pool = new Gs1VoicePool(ctx, { createHost: (async () => host) as never });
    await pool.ensureTrack(0, "chords", "warm_pad", dest);
    expect(pool.isTrackReady(0)).toBe(true);
    expect(pool.tryPlay(0, "chords", "piano_lead", [note()], dest)).toBe(false);
  });
  it("survives a failed load and stays on the native engine", async () => {
    setGs1RoutingEnabled(true);
    const pool = new Gs1VoicePool(ctx, { createHost: (async () => makeHost({ fail: true }).host) as never });
    await pool.ensureTrack(0, "chords", "warm_pad", dest);
    expect(pool.isTrackReady(0)).toBe(false);
    expect(pool.tryPlay(0, "chords", "warm_pad", [note()], dest)).toBe(false);
  });
});
describe("what the pool sends", () => {
  it("posts frame-addressed note-on and note-off, compensated for the reported latency", async () => {
    setGs1RoutingEnabled(true);
    const { host, calls } = makeHost({ latency: 128 });
    const pool = new Gs1VoicePool(ctx, { createHost: (async () => host) as never });
    await pool.ensureTrack(0, "chords", "warm_pad", dest);
    expect(pool.tryPlay(0, "chords", "warm_pad", [note({ note: 64, time: 1, duration: 0.5 })], dest)).toBe(true);
    expect(calls.noteOnAt).toEqual([[64, 0.8, SR - 128, 0]]);
    expect(calls.noteOffAt).toEqual([[64, 1.5 * SR - 128]]);
  });
  it("pushes the patch once and only when it changes", async () => {
    setGs1RoutingEnabled(true);
    const { host, calls } = makeHost();
    const pool = new Gs1VoicePool(ctx, { createHost: (async () => host) as never });
    await pool.ensureTrack(0, "chords", "warm_pad", dest);
    pool.tryPlay(0, "chords", "warm_pad", [note()], dest);
    pool.tryPlay(0, "chords", "warm_pad", [note()], dest);
    expect(calls.patches).toBe(1);
    await pool.ensureTrack(0, "chords", "supersaw", dest);
    pool.tryPlay(0, "chords", "supersaw", [note()], dest);
    expect(calls.patches).toBe(2);
  });
  it("caps polyphony before sending, keeping the newest notes", async () => {
    setGs1RoutingEnabled(true);
    const { host, calls } = makeHost();
    const pool = new Gs1VoicePool(ctx, { createHost: (async () => host) as never, maxVoices: 3 });
    await pool.ensureTrack(0, "chords", "warm_pad", dest);
    const many = Array.from({ length: 6 }, (_, i) => note({ note: 48 + i, time: i * 0.05 }));
    expect(pool.tryPlay(0, "chords", "warm_pad", many, dest)).toBe(true);
    expect(calls.noteOnAt).toHaveLength(3);
    expect(calls.noteOnAt.map((c) => c[0])).toEqual([51, 52, 53]);
    expect(calls.noteOffAt).toHaveLength(3);
  });
  it("keeps one host per track, and releases or drops them on demand", async () => {
    setGs1RoutingEnabled(true);
    const first = makeHost();
    const second = makeHost();
    const hosts = [first.host, second.host];
    const createHost = vi.fn(async () => hosts[createHost.mock.calls.length - 1]);
    const pool = new Gs1VoicePool(ctx, { createHost: createHost as never });
    await pool.ensureTrack(0, "chords", "warm_pad", dest);
    await pool.ensureTrack(1, "lead", "saw_lead", dest);
    expect(createHost).toHaveBeenCalledTimes(2);
    expect(pool.isTrackReady(0)).toBe(true);
    expect(pool.isTrackReady(1)).toBe(true);
    pool.releaseAll();
    expect(first.host.allNotesOff).toHaveBeenCalled();
    expect(second.host.allNotesOff).toHaveBeenCalled();
    pool.dispose();
    expect(first.host.dispose).toHaveBeenCalled();
    expect(second.host.dispose).toHaveBeenCalled();
    expect(pool.tryPlay(0, "chords", "warm_pad", [note()], dest)).toBe(false);
  });
  it("keeps the live host when a caller asks for a different destination", async () => {
    setGs1RoutingEnabled(true);
    const { host, calls } = makeHost();
    const createHost = vi.fn(async () => host);
    const pool = new Gs1VoicePool(ctx, { createHost: createHost as never });
    const masterDest = {} as AudioNode;
    await pool.ensureTrack(0, "chords", "warm_pad", dest);
    expect(pool.tryPlay(0, "chords", "warm_pad", [note()], masterDest)).toBe(true);
    expect(createHost).toHaveBeenCalledTimes(1);
    expect(host.dispose).not.toHaveBeenCalled();
    expect(calls.noteOnAt.length).toBe(1);
    expect(await pool.ensureTrack(0, "chords", "rhodes_ep", dest)).toBe(true);
    expect(createHost).toHaveBeenCalledTimes(1);
    expect(host.dispose).not.toHaveBeenCalled();
    expect(pool.tryPlay(0, "chords", "rhodes_ep", [note()], dest)).toBe(true);
    expect(calls.noteOnAt.length).toBe(2);
  });
});
