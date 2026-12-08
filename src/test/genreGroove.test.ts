import { describe, it, expect } from "vitest";
import { TEXTURE_BY_CATEGORY, TEXTURE_EXCEPTIONS, applyGrooveTexture, getGrooveTexture, stepsPerBarFor } from "../data/genreGroove";
import { GENRE_MIX, patternFromGenre } from "../data/genreMix";
import { ALL_GENRES } from "../data/genres/index";
import type { GenreCategory, SequencerPattern, SequencerTrack } from "../types/genre";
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
const onsetsOf = (track: SequencerTrack | undefined): Array<{ step: number; velocity: number }> =>
  (track?.steps ?? [])
    .map((value, index) => ({ on: value, index, velocity: track?.velocity?.[index] ?? 100 }))
    .filter((entry) => entry.on > 0)
    .map((entry) => ({ step: entry.index, velocity: entry.velocity }));
const spreadOf = (track: SequencerTrack | undefined): number => {
  const values = onsetsOf(track).map((onset) => onset.velocity);
  return values.length ? Math.max(...values) - Math.min(...values) : 0;
};
describe("P1.1 · the plan's own bar, on the twelve-genre sample", () => {
  it("gives every snare lane that sounds a spread of at least 15", () => {
    const measured: string[] = [];
    for (const id of SAMPLE) {
      const genre = ALL_GENRES.find((g) => g.id === id);
      if (!genre) continue;
      const snare = lane(patternFromGenre(genre), "snare");
      if (!onsetsOf(snare).length) continue;
      measured.push(`${id} ${spreadOf(snare)}`);
      expect(spreadOf(snare), `${id} snare`).toBeGreaterThanOrEqual(15);
    }
    expect(measured.length, "snare lanes that sound").toBeGreaterThanOrEqual(10);
  });
  it("gives every hat lane that sounds a spread of at least 15", () => {
    const measured: string[] = [];
    for (const id of SAMPLE) {
      const genre = ALL_GENRES.find((g) => g.id === id);
      if (!genre) continue;
      const hat = lane(patternFromGenre(genre), "hihat");
      if (!onsetsOf(hat).length) continue;
      measured.push(`${id} ${spreadOf(hat)}`);
      expect(spreadOf(hat), `${id} hihat`).toBeGreaterThanOrEqual(15);
    }
    expect(measured.length, "hat lanes that sound").toBeGreaterThanOrEqual(10);
  });
  it("leaves the percussion claim alone, because it already holds", () => {
    for (const id of SAMPLE) {
      const genre = ALL_GENRES.find((g) => g.id === id);
      if (!genre) continue;
      const percussion = lane(patternFromGenre(genre), "percussion");
      const onsets = onsetsOf(percussion);
      if (!onsets.length) continue;
      expect(onsets.length, `${id} percussion onsets`).toBeGreaterThanOrEqual(4);
      expect(new Set(onsets.map((onset) => onset.velocity)).size, `${id} percussion velocities`).toBeGreaterThan(1);
    }
  });
});
describe("P1.1 · the rhythm is unchanged", () => {
  const pattern = (): SequencerPattern =>
    ({
      genre_id: "test",
      bpm: 120,
      resolution: "1/16",
      totalSteps: 32,
      tracks: [
        {
          track_id: "snare",
          name: "Snare",
          instrument: "drum",
          steps: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0],
          velocity: new Array(32).fill(110),
          volume: 0.8,
          pan: 0,
          sendA: 0,
          sendB: 0,
        },
        {
          track_id: "hihat",
          name: "Hats",
          instrument: "drum",
          steps: new Array(32).fill(0).map((_, index) => (index % 2 === 0 ? 1 : 0)),
          velocity: new Array(32).fill(100),
          volume: 0.7,
          pan: 0,
          sendA: 0,
          sendB: 0,
        },
      ],
    }) as unknown as SequencerPattern;
  it("keeps every original onset where it was, and never removes one", () => {
    const before = pattern();
    const after = applyGrooveTexture(before, "chicago-house", "Electronic");
    for (const id of ["snare", "hihat"]) {
      const original = onsetsOf(lane(before, id)).map((onset) => onset.step);
      for (const step of original) {
        expect(lane(after, id)!.steps[step], `${id} step ${step}`).toBe(1);
      }
    }
  });
  it("adds nothing at all to the hat lane — accents are velocities, not hits", () => {
    const after = applyGrooveTexture(pattern(), "chicago-house", "Electronic");
    expect(onsetsOf(lane(after, "hihat")).length).toBe(onsetsOf(lane(pattern(), "hihat")).length);
    expect(spreadOf(lane(after, "hihat"))).toBeGreaterThanOrEqual(15);
  });
  it("makes the ghost quieter than the onset it leads into", () => {
    const after = applyGrooveTexture(pattern(), "chicago-house", "Electronic");
    const snare = lane(after, "snare")!;
    const added = onsetsOf(snare).filter((onset) => !onsetsOf(lane(pattern(), "snare")).some((o) => o.step === onset.step));
    expect(added.length, "ghosts added").toBeGreaterThan(0);
    for (const ghost of added) {
      expect(snare.steps[ghost.step + 1], `step ${ghost.step} leads into a hit`).toBe(1);
      expect(ghost.velocity).toBeLessThan(snare.velocity![ghost.step + 1]);
    }
  });
  it("caps the ghosts per bar at the table's number", () => {
    const density = { ...pattern() } as unknown as SequencerPattern;
    density.tracks[0] = { ...density.tracks[0], steps: new Array(32).fill(0).map((_, i) => (i % 4 === 1 ? 1 : 0)) };
    const after = applyGrooveTexture(density, "chicago-house", "Electronic");
    const before = onsetsOf(lane(density, "snare")).length;
    expect(onsetsOf(lane(after, "snare")).length - before).toBeLessThanOrEqual(TEXTURE_BY_CATEGORY.Electronic.maxSnareGhostsPerBar * 2);
  });
  it("never invents content for a lane that is silent", () => {
    const silent = pattern();
    silent.tracks[0] = { ...silent.tracks[0], steps: new Array(32).fill(0) };
    const after = applyGrooveTexture(silent, "chicago-house", "Electronic");
    expect(onsetsOf(lane(after, "snare"))).toEqual([]);
    const ambient = patternFromGenre(ALL_GENRES.find((g) => g.id === "ambient")!);
    for (const id of ["kick", "snare", "hihat", "percussion"]) {
      expect(onsetsOf(lane(ambient, id)).length, `ambient ${id}`).toBe(0);
    }
  });
  it("is deterministic: the same input gives the same pattern, every time", () => {
    const genre = ALL_GENRES.find((g) => g.id === "boom-bap")!;
    expect(patternFromGenre(genre)).toEqual(patternFromGenre(genre));
  });
});
describe("P1.1 · the table", () => {
  it("carries every category, and every exception names a real genre", () => {
    const categories = new Set(Object.values(GENRE_MIX).map((entry) => entry.category));
    for (const category of categories) {
      expect(TEXTURE_BY_CATEGORY[category as GenreCategory], `category ${category}`).toBeDefined();
    }
    const known = new Set(Object.keys(GENRE_MIX));
    for (const id of Object.keys(TEXTURE_EXCEPTIONS)) {
      expect(known.has(id), `exception for unknown genre "${id}"`).toBe(true);
    }
  });
  it("keeps every multiplier a value that can only lower a velocity", () => {
    for (const [category, setting] of Object.entries(TEXTURE_BY_CATEGORY)) {
      expect(setting.hatOffbeat, category).toBeGreaterThan(0);
      expect(setting.hatOffbeat, category).toBeLessThanOrEqual(1);
      expect(setting.snareGhostRatio, category).toBeGreaterThanOrEqual(0);
      expect(setting.snareGhostRatio, category).toBeLessThan(1);
      expect(Number.isInteger(setting.maxSnareGhostsPerBar), category).toBe(true);
    }
  });
  it("turns the machine-locked genres off, and only those", () => {
    for (const id of ["chiptune", "hardcore-gabber", "footwork", "brooklyn-drill", "uk-drill", "drift-phonk"]) {
      const category = GENRE_MIX[id]?.category as GenreCategory | undefined;
      expect(getGrooveTexture(category, id).maxSnareGhostsPerBar, id).toBe(0);
    }
    expect(getGrooveTexture("Electronic", "chicago-house").maxSnareGhostsPerBar).toBeGreaterThan(0);
  });
  it("reads steps-per-bar from the resolution the same way the rest of the app does", () => {
    expect(stepsPerBarFor("1/8")).toBe(8);
    expect(stepsPerBarFor("1/16")).toBe(16);
    expect(stepsPerBarFor("1/32")).toBe(32);
  });
  it("does nothing at all without a genre id", () => {
    const value = { genre_id: "custom", bpm: 120, totalSteps: 0, tracks: [] } as unknown as SequencerPattern;
    expect(applyGrooveTexture(value, undefined, undefined)).toBe(value);
  });
});
