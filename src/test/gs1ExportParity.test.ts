import { afterEach, describe, expect, it, vi } from "vitest";
const recorded = vi.hoisted(() => ({ noteOnAt: [] as number[][], noteOffAt: [] as number[][], tuning: [] as number[][], patches: 0, latencyFrames: 128, hosts: 0 }));
vi.mock("../audio/gs1/Gs1Host", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../audio/gs1/Gs1Host")>();
  return {
  ...actual,
  createGs1Host: async () => {
    recorded.hosts += 1;
    return {
      scheduledNoteLatencyFrames: recorded.latencyFrames,
      ready: Promise.resolve({ abi: GS1_EXPECTED_ABI, variant: "simd" }),
      output: { connect: () => undefined },
      noteOnAt: (note: number, velocity: number, atFrame: number, pan?: number) =>
        recorded.noteOnAt.push([note, velocity, atFrame, pan ?? 0]),
      noteOffAt: (note: number, atFrame: number) => recorded.noteOffAt.push([note, atFrame]),
      setTuningNote: (note: number, cents: number) => recorded.tuning.push([note, cents]),
      setPatch: () => {
        recorded.patches += 1;
      },
      setModRoute: () => undefined,
      allNotesOff: () => undefined,
      dispose: () => undefined,
    };
  },
  };
});
import { GS1_EXPECTED_ABI } from "../audio/gs1/Gs1Host";
import { renderPatternOffline } from "../audio/WavExporter";
import { DEFAULT_GS1_ROUTING_ENABLED, planGs1Notes, setGs1RoutingEnabled } from "../audio/gs1/gs1Tracks";
import { setGs1OfflineCapability } from "../audio/gs1/gs1OfflineCapability";
setGs1OfflineCapability("usable");
import { Gs1VoicePool } from "../audio/gs1/Gs1VoicePool";
import { chordVoicingForStep, chordNoteDuration, chordVoiceOnset, chordVoiceGain } from "../audio/chordVoicing";
import { resolveChordTreatment } from "../data/genreVoicing";
import { installFakeOfflineAudioContext, FakeOfflineAudioContext } from "./helpers/fakeAudio";
import type { SequencerPattern } from "../types/genre";
const SR = 48000;
function makePattern(): SequencerPattern {
  const steps = 16;
  const track = (track_id: string, name: string, instrument: string, pitch: number) => ({
    track_id,
    name,
    instrument,
    steps: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    velocity: new Array(steps).fill(100),
    pitch: [pitch, ...new Array(steps - 1).fill(0)],
    gate: new Array(steps).fill(0.8),
    volume: 0.8,
    pan: 0,
    mute: false,
    solo: false,
  });
  return {
    genre_id: "heavy-metal",
    bpm: 120,
    swing: 0,
    scale: "C minor",
    totalSteps: steps,
    tracks: [track("chords", "Chords", "distorted_guitar", 60), track("lead", "Lead", "saw_lead", 72)] as SequencerPattern["tracks"],
  };
}
let restore: (() => void) | null = null;
afterEach(() => {
  restore?.();
  restore = null;
  setGs1RoutingEnabled(DEFAULT_GS1_ROUTING_ENABLED);
  recorded.noteOnAt.length = 0;
  recorded.tuning.length = 0;
  recorded.noteOffAt.length = 0;
  recorded.patches = 0;
  recorded.hosts = 0;
});
describe("GS-1 export parity", () => {
  it("changes nothing at all while routing is off", async () => {
    restore = installFakeOfflineAudioContext();
    setGs1RoutingEnabled(false);
    await renderPatternOffline(makePattern(), { bars: 1, sampleRate: SR });
    expect(recorded.hosts).toBe(0);
    expect(recorded.noteOnAt).toHaveLength(0);
  });
  it("addresses offline GS-1 events at the same frames the live pool would use", async () => {
    restore = installFakeOfflineAudioContext();
    setGs1RoutingEnabled(true);
    const pattern = makePattern();
    await renderPatternOffline(pattern, { bars: 1, sampleRate: SR });
    if (recorded.hosts !== 2) {
      console.log("DIAG hosts", recorded.hosts, "patches", recorded.patches, "noteOn", recorded.noteOnAt.length, "tuning", JSON.stringify(recorded.tuning));
    }
    expect(recorded.hosts).toBe(2);
    expect(recorded.patches).toBe(2);
    expect(recorded.noteOnAt.length).toBeGreaterThan(0);
    const chordTrack = pattern.tracks[0];
    const stepDur = 60 / pattern.bpm / 4;
    const treatment = resolveChordTreatment(pattern.genre_id, chordTrack.instrument);
    const notes = chordVoicingForStep(60, pattern.scale, { style: treatment.style });
    const chordDur = chordNoteDuration(stepDur, 0.8, treatment);
    const expected = planGs1Notes({
      role: "chords",
      instrument: chordTrack.instrument,
      notes: notes.map((note, i) => ({ note, time: chordVoiceOnset(0, i, treatment), duration: chordDur, velocity: (100 / 127) * chordVoiceGain(notes.length) })),
      sampleRate: SR,
      latencyFrames: recorded.latencyFrames,
    })!;
    const expectedFrames = expected.notes.map((note) => note.atFrame);
    const offlineFrames = recorded.noteOnAt.slice(0, notes.length).map((call) => call[2]);
    expect(offlineFrames).toEqual(expectedFrames);
    expect(offlineFrames.length).toBe(notes.length);
    const dest = {} as AudioNode;
    const live = new Gs1VoicePool({ sampleRate: SR } as BaseAudioContext, {
      createHost: (async () => ({
        scheduledNoteLatencyFrames: recorded.latencyFrames,
        ready: Promise.resolve({ abi: GS1_EXPECTED_ABI, variant: "simd" }),
        output: { connect: () => undefined },
        noteOnAt: (note: number, velocity: number, atFrame: number) =>
          recorded.noteOnAt.push([note, velocity, atFrame, 0]),
        noteOffAt: (note: number, atFrame: number) => recorded.noteOffAt.push([note, atFrame]),
        onAnalysis: () => () => undefined,
      setTuningNote: (note: number, cents: number) => recorded.tuning.push([note, cents]),
        setPatch: () => undefined,
        setModRoute: () => undefined,
        allNotesOff: () => undefined,
        dispose: () => undefined,
      })) as never,
    });
    await live.ensureTrack(0, "chords", chordTrack.instrument, dest);
    const before = recorded.noteOnAt.length;
    expect(
      live.tryPlay(
        0,
        "chords",
        chordTrack.instrument,
        notes.map((note, i) => ({ note, time: chordVoiceOnset(0, i, treatment), duration: chordDur, velocity: (100 / 127) * chordVoiceGain(notes.length) })),
        dest
      )
    ).toBe(true);
    const liveFrames = recorded.noteOnAt.slice(before).map((call) => call[2]);
    expect(liveFrames).toEqual(expectedFrames);
    live.dispose();
  });
  it("keeps the native voices out of a GS-1 track, so nothing is doubled", async () => {
    restore = installFakeOfflineAudioContext();
    setGs1RoutingEnabled(true);
    await renderPatternOffline(makePattern(), { bars: 1, sampleRate: SR });
    const ctx = FakeOfflineAudioContext.lastInstance!;
    expect(ctx.createdOscillators.length).toBe(0);
  });
});
