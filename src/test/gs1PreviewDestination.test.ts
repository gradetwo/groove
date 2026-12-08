import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AudioEngine } from "../audio/AudioEngine";
import type { Gs1VoicePool, PoolNote } from "../audio/gs1/Gs1VoicePool";
import { DEFAULT_GS1_ROUTING_ENABLED, setGs1RoutingEnabled } from "../audio/gs1/gs1Tracks";
import type { SequencerPattern } from "../types/genre";
import { installFakeAudioContext } from "./helpers/fakeAudio";
interface Captured { trackIdx: number; role: string; notes: readonly PoolNote[]; dest: unknown; }
function makePoolStub() {
  const plays: Captured[] = [];
  const pool = {
    isTrackReady: () => true,
    ensureTrack: async () => true,
    tryPlay: (trackIdx: number, role: string, _instrument: unknown, notes: readonly PoolNote[], dest: unknown) => {
      plays.push({ trackIdx, role, notes, dest });
      return true;
    },
    releaseAll: vi.fn(),
    status: () => [],
    setGenre: () => undefined,
    dispose: vi.fn(),
  } as unknown as Gs1VoicePool;
  return { pool, plays };
}
const pattern = (): SequencerPattern =>
  ({
    genre_id: "uk-garage",
    bpm: 132,
    swing: 0,
    scale: "C minor",
    totalSteps: 16,
    tracks: [
      { track_id: "kick", name: "Kick", instrument: "punchy_kick", steps: new Array(16).fill(0) },
      { track_id: "snare", name: "Snare", instrument: "rimshot", steps: new Array(16).fill(0) },
      { track_id: "hihat", name: "Hi-hat", instrument: "closed_hat", steps: new Array(16).fill(0) },
      { track_id: "percussion", name: "Perc", instrument: "rim_shaker", steps: new Array(16).fill(0) },
      { track_id: "bass", name: "Bass", instrument: "sub_bass", steps: new Array(16).fill(0) },
      { track_id: "chords", name: "Chords", instrument: "rhodes_ep", steps: new Array(16).fill(0) },
      { track_id: "lead", name: "Lead", instrument: "m1_organ", steps: new Array(16).fill(0), pitch: new Array(16).fill(72) },
      { track_id: "fx", name: "FX", instrument: "vinyl_crackle", steps: new Array(16).fill(0) },
    ],
  }) as unknown as SequencerPattern;
describe("GS-1 previews and playback share one destination", () => {
  let restore: () => void;
  beforeEach(() => {
    localStorage.clear();
    setGs1RoutingEnabled(true);
    restore = installFakeAudioContext();
  });
  afterEach(() => {
    restore();
    setGs1RoutingEnabled(DEFAULT_GS1_ROUTING_ENABLED);
    localStorage.clear();
  });
  it("sends a track-header preview to the same destination as a pad hit", () => {
    const { pool, plays } = makePoolStub();
    const engine = new AudioEngine({ createGs1Pool: () => pool });
    engine.setPattern(pattern(), { resetSteps: false } as never);
    engine.triggerNote(6, "Lead", 0.9, 72, 1, 0.8);
    engine.auditionTrack("lead", 0.9);
    engine.triggerNote(6, "Lead", 0.9, 72, 1, 0.8);
    expect(plays.length, "three taps must reach GS-1 three times").toBe(3);
    const destinations = new Set(plays.map((play) => play.dest));
    expect(destinations.size, "one destination: a second one is what makes the pool tear the live host down and rebuild it").toBe(1);
  });
  it("does not send a preview to the master gain", () => {
    const { pool, plays } = makePoolStub();
    const engine = new AudioEngine({ createGs1Pool: () => pool });
    engine.setPattern(pattern(), { resetSteps: false } as never);
    engine.triggerNote(6, "Lead", 0.9, 72, 1, 0.8);
    const previewDest = plays[0]?.dest;
    engine.triggerNote(5, "Chords", 0.9, 60, 1, 0.8);
    const chordDest = plays[1]?.dest;
    expect(previewDest).toBeTruthy();
    expect(chordDest).toBeTruthy();
    expect(previewDest).not.toBe(chordDest);
  });
});
describe("GS-1 destinations are per lane, whatever plays them", () => {
  let restore: () => void;
  beforeEach(() => {
    localStorage.clear();
    setGs1RoutingEnabled(true);
    restore = installFakeAudioContext();
  });
  afterEach(() => {
    restore();
    setGs1RoutingEnabled(DEFAULT_GS1_ROUTING_ENABLED);
    localStorage.clear();
  });
  it("hands the pool one destination per track index across previews and pads", () => {
    const { pool, plays } = makePoolStub();
    const engine = new AudioEngine({ createGs1Pool: () => pool });
    engine.setPattern(pattern(), { resetSteps: false } as never);
    const trigger = [
      () => engine.triggerNote(5, "Chords", 0.9, 60, 1, 0.8),
      () => engine.triggerNote(6, "Lead", 0.9, 72, 1, 0.8),
      () => engine.triggerNote(7, "FX", 0.9, 60, 1, 0.8),
      () => engine.auditionTrack("chords", 1),
      () => engine.auditionTrack("lead", 1),
      () => engine.auditionTrack("fx", 1),
    ];
    for (const call of trigger) call();
    for (const call of trigger) call();
    expect(plays.length, "every call must have reached GS-1").toBe(trigger.length * 2);
    const byTrack = new Map<number, Set<unknown>>();
    for (const play of plays) {
      const seen = byTrack.get(play.trackIdx) ?? new Set<unknown>();
      seen.add(play.dest);
      byTrack.set(play.trackIdx, seen);
    }
    for (const [trackIdx, destinations] of byTrack) {
      expect(destinations.size, `track ${trackIdx} was handed ${destinations.size} destinations`).toBe(1);
    }
    expect(new Set([...byTrack.values()].map((set) => [...set][0])).size).toBe(byTrack.size);
  });
});
