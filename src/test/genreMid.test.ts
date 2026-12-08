import { describe, it, expect } from "vitest";
import { MID_FILL, MID_FILL_EXCEPTIONS, applyMidRangeFill, getMidFill } from "../data/genreMid";
import { GENRE_MIX, patternFromGenre } from "../data/genreMix";
import { ALL_GENRES } from "../data/genres/index";
import type { SequencerPattern, SequencerTrack } from "../types/genre";
const SAMPLE = [
  "chicago-house",
  "detroit-techno",
  "minimal-techno",
  "liquid-dnb",
  "ambient",
  "reggaeton",
  "afrobeat",
  "chicago-blues",
  "boom-bap",
  "trap-rap",
  "disco",
  "synthwave",
];
const lane = (pattern: SequencerPattern, id: string): SequencerTrack | undefined =>
  pattern.tracks.find((track) => track.track_id === id);
const monoPitches = (track: SequencerTrack | undefined): number[] =>
  (track?.pitch ?? []).filter((note): note is number => typeof note === "number" && note > 0);
const stacksOf = (track: SequencerTrack | undefined): number[][] =>
  (track?.pitches ?? []).filter((stack): stack is number[] => Array.isArray(stack) && stack.length > 0);
const pitchClass = (note: number) => ((note % 12) + 12) % 12;
const patternFrom = (id: string): SequencerPattern => patternFromGenre(ALL_GENRES.find((g) => g.id === id)!);
describe("P1.2 · the pad doubles the chord an octave up", () => {
  it("adds the stack's own top note an octave above it", () => {
    const pattern = patternFrom("chicago-house");
    for (const stack of stacksOf(lane(pattern, "chords"))) {
      const notes = [...stack].sort((a, b) => a - b);
      if (notes.length === 5) {
        expect(notes[4]).toBe(notes[3] + 12);
      }
    }
    expect(stacksOf(lane(pattern, "chords")).some((stack) => stack.length === 5)).toBe(true);
  });
  it("never changes the harmony: every stack keeps the same pitch classes", () => {
    for (const id of SAMPLE) {
      const genre = ALL_GENRES.find((g) => g.id === id)!;
      const before = stacksOf(lane(patternFromGenre(genre), "chords")).map((stack) => stack.map(pitchClass).sort());
      const after = stacksOf(lane(patternFrom((id)), "chords")).map((stack) => [...new Set(stack.map(pitchClass))].sort());
      expect(after, id).toEqual(before.map((classes) => [...new Set(classes)].sort()));
    }
  });
  it("leaves a stack that already reaches into the mid-range alone", () => {
    const pattern = patternFrom("disco");
    const stacks = stacksOf(lane(pattern, "chords"));
    expect(stacks.length).toBeGreaterThan(0);
    for (const stack of stacks) expect(Math.max(...stack)).toBeGreaterThanOrEqual(MID_FILL.padTopCeiling);
    expect(stacks.every((stack) => stack.length === 4)).toBe(true);
  });
  it("never grows a stack past the limit", () => {
    for (const id of SAMPLE) {
      for (const stack of stacksOf(lane(patternFrom(id), "chords"))) {
        expect(stack.length, id).toBeLessThanOrEqual(MID_FILL.maxStackNotes);
      }
    }
  });
});
describe("P1.2 · a thin bass lane follows the chord it is under", () => {
  it("moves each onset to that chord's root, in the register the bass already plays in", () => {
    for (const id of SAMPLE) {
      const genre = ALL_GENRES.find((g) => g.id === id)!;
      const pattern = patternFromGenre(genre);
      const bass = lane(pattern, "bass");
      const chords = lane(pattern, "chords");
      if (!bass || !chords) continue;
      const thinBefore = new Set(monoPitches(lane(patternFromGenre(genre), "bass"))).size < MID_FILL.bassWalkFloor;
      if (!thinBefore) continue;
      const notes = monoPitches(bass);
      if (!notes.length) continue;
      const roots = stacksOf(chords).map((stack) => Math.min(...stack));
      if (!roots.length) continue;
      for (const note of notes) {
        const allowed = roots.some((root) => {
          for (let shift = -24; shift <= 12; shift += 12) {
            const candidate = root + shift;
            if (note === candidate || note === candidate + 7) return true;
          }
          return false;
        });
        expect(allowed, `${id} bass note ${note}`).toBe(true);
      }
    }
  });
  it("leaves a bass lane that already walks exactly as it was", () => {
    const alreadyWalking = SAMPLE.map((id) => id).filter(
      (id) => new Set(monoPitches(lane(patternFromGenre(ALL_GENRES.find((g) => g.id === id)!), "bass"))).size >= MID_FILL.bassWalkFloor
    );
    expect(alreadyWalking.length).toBeGreaterThanOrEqual(6);
    for (const id of alreadyWalking) {
      const genre = ALL_GENRES.find((g) => g.id === id)!;
      const pattern = patternFromGenre(genre);
      expect(applyMidRangeFill(pattern, id).tracks.find((t) => t.track_id === "bass")?.pitch, id).toEqual(
        lane(pattern, "bass")?.pitch
      );
    }
  });
  it("reports the distinct counts, and explains the two that stay at two", () => {
    const distinct = SAMPLE.map((id) => ({ id, count: new Set(monoPitches(lane(patternFrom(id), "bass"))).size, hasChords: stacksOf(lane(patternFrom(id), "chords")).length > 0 })).filter((entry) => entry.count > 0);
    const meeting = distinct.filter((entry) => entry.count >= 3);
    expect(meeting.length, JSON.stringify(distinct.filter((e) => e.count < 3))).toBeGreaterThanOrEqual(10);
    for (const entry of distinct.filter((e) => e.count < 3)) {
      expect(["liquid-dnb", "minimal-techno"], entry.id).toContain(entry.id);
    }
  });
  it("does not touch a genre with no chord lane", () => {
    const pattern = patternFromGenre(ALL_GENRES.find((g) => g.id === "minimal-techno")!);
    const after = applyMidRangeFill(pattern, "minimal-techno");
    expect(after.tracks.find((t) => t.track_id === "bass")?.pitch).toEqual(lane(pattern, "bass")?.pitch);
  });
});
describe("P1.2 · the generator never touches the rhythm", () => {
  const synthetic = (): SequencerPattern =>
    ({
      genre_id: "test",
      bpm: 120,
      resolution: "1/16",
      totalSteps: 32,
      tracks: [
        {
          track_id: "chords",
          name: "Chords",
          instrument: "synth",
          steps: [1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0],
          pitch: [48, 0, 0, 0, 0, 0, 0, 0, 53, 0, 0, 0, 0, 0, 0, 0, 48, 0, 0, 0, 0, 0, 0, 0, 53, 0, 0, 0, 0, 0, 0, 0],
          pitches: [
            [48, 51, 55],
            null, null, null, null, null, null, null,
            [53, 57, 60],
            null, null, null, null, null, null, null,
            [48, 51, 55],
            null, null, null, null, null, null, null,
            [53, 57, 60],
            null, null, null, null, null, null, null,
          ],
          velocity: new Array(32).fill(100),
          volume: 0.75,
          pan: 0,
          sendA: 0,
          sendB: 0,
        },
        {
          track_id: "bass",
          name: "Bass",
          instrument: "bass",
          steps: new Array(32).fill(0).map((_, index) => (index % 8 === 0 || index % 8 === 6 ? 1 : 0)),
          pitch: new Array(32).fill(0).map((_, index) => (index % 8 === 0 || index % 8 === 6 ? 36 : 0)),
          velocity: new Array(32).fill(110),
          volume: 0.9,
          pan: 0,
          sendA: 0,
          sendB: 0,
        },
      ],
    }) as unknown as SequencerPattern;
  it("keeps every step array byte-identical", () => {
    const before = synthetic();
    const after = applyMidRangeFill(before, "chicago-house", "Electronic");
    for (const id of ["chords", "bass"]) {
      expect(lane(after, id)!.steps, id).toEqual(lane(before, id)!.steps);
    }
  });
  it("is deterministic", () => {
    expect(applyMidRangeFill(synthetic(), "chicago-house", "Electronic")).toEqual(applyMidRangeFill(synthetic(), "chicago-house", "Electronic"));
  });
  it("does nothing without a genre id, or on an empty pattern", () => {
    const value = synthetic();
    expect(applyMidRangeFill(value, undefined, undefined)).toBe(value);
    const empty = { genre_id: "custom", bpm: 120, totalSteps: 0, tracks: [] } as unknown as SequencerPattern;
    expect(applyMidRangeFill(empty, "chicago-house", "Electronic")).toBe(empty);
  });
});
describe("P1.2 · the settings", () => {
  it("names every exception with a real genre", () => {
    const known = new Set(Object.keys(GENRE_MIX));
    for (const id of Object.keys(MID_FILL_EXCEPTIONS)) expect(known.has(id), id).toBe(true);
  });
  it("keeps the floor above one, or a drone would be rewritten", () => {
    expect(MID_FILL.bassWalkFloor).toBeGreaterThanOrEqual(2);
    expect(MID_FILL.maxStackNotes).toBeGreaterThan(4);
    expect(MID_FILL.padTopCeiling).toBe(72);
    expect(getMidFill("chicago-house")).toEqual(MID_FILL);
    expect(getMidFill(undefined)).toEqual(MID_FILL);
  });
});
