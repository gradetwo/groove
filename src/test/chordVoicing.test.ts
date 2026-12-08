import { describe, it, expect, afterEach } from "vitest";
import { ATTACK_ARRIVAL_MULTIPLE, CHORD_STRUM_SEC, chordNotesForStep, chordVoiceGain, chordVoicingForStep, soundingDuration } from "../audio/chordVoicing";
import { resolveChordTreatment } from "../data/genreVoicing";
import { NOTE_NAMES } from "../utils/scaleTheory";
import { renderPatternOffline } from "../audio/WavExporter";
import { FakeOfflineAudioContext, installFakeOfflineAudioContext } from "./helpers/fakeAudio";
import type { SequencerPattern } from "../types/genre";
import { setGs1OfflineCapability } from "../audio/gs1/gs1OfflineCapability";
const offsets = (notes: number[]) => notes.map((n) => n - notes[0]);
describe("chordVoicingForStep — diatonic triads", () => {
  it("builds a minor triad on the tonic of a minor scale", () => {
    expect(offsets(chordVoicingForStep(60, "C minor"))).toEqual([0, 3, 7]);
  });
  it("builds a major triad on the tonic of a major scale", () => {
    expect(offsets(chordVoicingForStep(60, "C major"))).toEqual([0, 4, 7]);
  });
  it("harmonises a non-tonic root within the scale, not as a fixed shape", () => {
    const notes = chordVoicingForStep(63, "C minor");
    expect(offsets(notes)).toEqual([0, 4, 7]);
    expect(notes.map((n) => NOTE_NAMES[n % 12])).toEqual(["D#", "G", "A#"]);
  });
  it("produces a diminished triad on the raised 7th degree of a harmonic minor", () => {
    const notes = chordVoicingForStep(59, "C harmonic minor");
    expect(offsets(notes)).toEqual([0, 3, 6]);
  });
  it("always keeps the authored root as the lowest note", () => {
    for (const scale of ["C minor", "E minor", "F major", "D Dorian", "A minor"]) {
      for (const root of [48, 55, 60, 64, 67]) {
        const notes = chordVoicingForStep(root, scale);
        expect(notes[0]).toBe(root);
        expect(Math.min(...notes)).toBe(root);
      }
    }
  });
  it("returns notes in ascending order", () => {
    for (const scale of ["C minor", "C major", "A minor", "F# dorian", "E minor"]) {
      const notes = chordVoicingForStep(60, scale);
      expect(notes).toEqual([...notes].sort((a, b) => a - b));
    }
  });
});
describe("chordVoicingForStep — edges", () => {
  it("returns the root untouched for a non-positive pitch", () => {
    expect(chordVoicingForStep(0, "C minor")).toEqual([0]);
    expect(chordVoicingForStep(-1, "C minor")).toEqual([-1]);
    expect(chordVoicingForStep(NaN, "C minor")).toEqual([NaN]);
  });
  it("falls back to a minor scale when the scale string is missing or unknown", () => {
    expect(offsets(chordVoicingForStep(60, undefined))).toEqual([0, 3, 7]);
    expect(offsets(chordVoicingForStep(60, "C nonsense"))).toEqual([0, 3, 7]);
    expect(offsets(chordVoicingForStep(60, ""))).toEqual([0, 3, 7]);
  });
  it("does not build a semitone cluster for chromatic material", () => {
    expect(offsets(chordVoicingForStep(60, "Atonal"))).toEqual([0, 7, 12]);
  });
  it("handles pentatonic scales with an open stack rather than inventing a 3rd", () => {
    const notes = chordVoicingForStep(60, "C minor_pentatonic");
    expect(notes).toHaveLength(3);
    for (const semi of offsets(notes).slice(1)) {
      expect([3, 4]).not.toContain(((semi % 12) + 12) % 12);
    }
  });
  it("honours seventh density by adding a fourth voice", () => {
    const triad = chordVoicingForStep(60, "C minor");
    const seventh = chordVoicingForStep(60, "C minor", { density: "seventh" });
    expect(triad).toHaveLength(3);
    expect(seventh).toHaveLength(4);
    expect(offsets(seventh)).toEqual([0, 3, 7, 10]);
    expect(offsets(chordVoicingForStep(60, "C major", { density: "seventh" }))).toEqual([0, 4, 7, 11]);
  });
  it("keeps the voicing inside the requested span", () => {
    for (const scale of ["C minor", "C major", "C minor_pentatonic", "C blues", "C hirajoshi"]) {
      for (const density of ["triad", "seventh"] as const) {
        const notes = chordVoicingForStep(60, scale, { density, span: 12 });
        for (const n of notes) {
          expect(n - notes[0]).toBeLessThanOrEqual(12);
        }
      }
    }
  });
  it("is deterministic and does not mutate its inputs", () => {
    const a = chordVoicingForStep(60, "C minor");
    const b = chordVoicingForStep(60, "C minor");
    expect(a).toEqual(b);
    expect(a).not.toBe(b);
  });
  it("covers every scale id the genre data actually uses", () => {
    const libraryScales = [
      "C minor", "E minor", "F minor", "D minor", "A minor", "G minor",
      "G major", "F major", "C major", "A major", "E major", "D major",
      "D Dorian", "B minor", "B major", "B-flat major", "Atonal",
    ];
    for (const scale of libraryScales) {
      const notes = chordVoicingForStep(60, scale);
      expect(notes.length).toBeGreaterThanOrEqual(3);
      for (const n of notes) {
        expect(Number.isFinite(n)).toBe(true);
        expect(n).toBeGreaterThan(0);
        expect(n).toBeLessThan(127);
      }
    }
  });
});
describe("chordVoiceGain", () => {
  it("holds the summed power of a voicing near a single note", () => {
    for (const n of [1, 2, 3, 4, 5]) {
      const totalPower = n * Math.pow(chordVoiceGain(n), 2);
      expect(totalPower).toBeCloseTo(1, 6);
    }
  });
  it("is a no-op for a single voice and safe for degenerate input", () => {
    expect(chordVoiceGain(1)).toBe(1);
    expect(chordVoiceGain(0)).toBe(1);
    expect(chordVoiceGain(-1)).toBe(1);
    expect(chordVoiceGain(NaN)).toBe(1);
  });
  it("attenuates each voice of a real triad by about -4.8 dB of power", () => {
    expect(chordVoiceGain(3)).toBeCloseTo(0.5774, 4);
  });
});
describe("CHORD_STRUM_SEC", () => {
  it("is a few milliseconds: enough to decorrelate, too short to hear as an arpeggio", () => {
    expect(CHORD_STRUM_SEC).toBeGreaterThan(0);
    expect(CHORD_STRUM_SEC).toBeLessThanOrEqual(0.01);
  });
  it("spreads a triad over less than a 32nd note at 200 BPM", () => {
    const thirtySecondSec = 60 / 200 / 8;
    expect(2 * CHORD_STRUM_SEC).toBeLessThan(thirtySecondSec);
  });
});
describe("E-01 · chord voices are actually staggered in the render", () => {
  let restore: (() => void) | null = null;
  afterEach(() => {
    restore?.();
    restore = null;
  });
  it("schedules each chord tone at a distinct onset", async () => {
    restore = installFakeOfflineAudioContext();
    const steps = 4;
    const pattern = {
      genre_id: "voicing-integration",
      bpm: 120,
      swing: 0,
      scale: "C minor",
      totalSteps: steps,
      tracks: [
        {
          track_id: "chords",
          name: "Chords",
          instrument: "warm_pad",
          steps: [1, 0, 0, 0],
          velocity: new Array(steps).fill(100),
          pitch: new Array(steps).fill(60),
          gate: new Array(steps).fill(0.8),
          volume: 0.8,
          pan: 0,
          mute: false,
          solo: false,
        },
      ],
    } as unknown as SequencerPattern;
    await renderPatternOffline(pattern);
    const ctx = FakeOfflineAudioContext.lastInstance!;
    const treatment = resolveChordTreatment("voicing-integration", "warm_pad");
    const expectedGap = treatment.strumSeconds;
    const onsets = [...new Set(ctx.createdOscillators.map((o) => o.startedAt[0]))].sort(
      (a, b) => a - b
    );
    expect(onsets).toHaveLength(3);
    expect(onsets[1] - onsets[0]).toBeCloseTo(expectedGap, 6);
    expect(onsets[2] - onsets[1]).toBeCloseTo(expectedGap, 6);
  });
});
describe("chordNotesForStep · a stored chord is played verbatim", () => {
  it("returns the stored stack, sorted low→high, when the step has one", () => {
    const track = { pitch: [60, null], pitches: [[67, 60, 64], null] };
    expect(chordNotesForStep(track, 0, 60, "C minor")).toEqual([60, 64, 67]);
  });
  it("falls back to voicing the root when the step has no stack", () => {
    const track = { pitch: [60, null] };
    const voiced = chordNotesForStep(track, 0, 60, "C minor");
    expect(voiced.length).toBeGreaterThan(1);
    expect(voiced[0]).toBe(60);
  });
  it("falls back for an empty stack, so a half-written pattern cannot go silent", () => {
    const track = { pitch: [60], pitches: [[]] as number[][] };
    expect(chordNotesForStep(track, 0, 60, "C minor").length).toBeGreaterThan(1);
  });
  it("does not hand out the pattern's own array (callers must not mutate the track)", () => {
    const stored = [60, 64, 67];
    const track = { pitch: [60], pitches: [stored] };
    const notes = chordNotesForStep(track, 0, 60, "C minor");
    notes.push(72);
    expect(stored).toEqual([60, 64, 67]);
  });
  it("ignores non-finite entries rather than playing NaN", () => {
    const track = { pitch: [60], pitches: [[60, Number.NaN, 67]] as number[][] };
    expect(chordNotesForStep(track, 0, 60, "C minor")).toEqual([60, 67]);
  });
  it("drops a stack that is entirely invalid, falling back to the root's voicing", () => {
    const track = { pitch: [60], pitches: [[Number.NaN, Number.POSITIVE_INFINITY]] as number[][] };
    expect(chordNotesForStep(track, 0, 60, "C minor").length).toBeGreaterThan(1);
  });
});
setGs1OfflineCapability("usable");
describe("a note lasts long enough for its own attack", () => {
  it("raises a note that would be cut during the attack", () => {
    expect(soundingDuration(0.028, 0.152)).toBeCloseTo(0.152 * ATTACK_ARRIVAL_MULTIPLE, 9);
  });
  it("leaves a note alone when the attack fits inside it", () => {
    expect(soundingDuration(0.3, 0.002)).toBe(0.3);
    expect(soundingDuration(0.3, 0)).toBe(0.3);
  });
  it("never shortens a note", () => {
    for (const [requested, attack] of [[0.5, 0.01], [0.05, 0.02], [1, 0.4]] as const) {
      expect(soundingDuration(requested, attack)).toBeGreaterThanOrEqual(requested);
    }
  });
});
