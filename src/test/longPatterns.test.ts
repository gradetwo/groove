import { describe, expect, it } from "vitest";
import { flattenSong } from "../data/songFlatten";
import { validatePattern } from "../../mcp/pattern";
import { MAX_SECTION_BARS, MAX_SONG_BARS } from "../types/song";
import type { Song } from "../types/song";
const lane = () => ({
  track_id: "lead",
  name: "Lead",
  instrument: "synth",
  steps: Array.from({ length: 128 }, (_, index) => (index % 16 === 0 ? 1 : 0)),
  velocity: new Array(128).fill(100),
});
const clip = (steps: number, laneCount = 1) => ({
  genre_id: "custom",
  bpm: 120,
  totalSteps: steps,
  tracks: Array.from({ length: laneCount }, () => ({ ...lane(), steps: lane().steps.slice(0, steps) })),
});
const song = (clipSteps: number, passes: number): Song =>
  ({ id: "s", genreId: "custom", bpm: 120, clips: { A: clip(clipSteps) }, sections: [{ id: "s1", slot: "A", bars: passes }] }) as unknown as Song;
describe("long patterns", () => {
  it("accepts a 128-step clip, which is eight bars rather than one", () => {
    const pattern = { genre_id: "custom", bpm: 120, scale: "C major", totalSteps: 128, tracks: [lane()] } as never;
    expect(validatePattern(pattern).problems).toEqual([]);
  });
  it("counts a section's `bars` in bars, not in passes of its clip", () => {
    expect(flattenSong(song(128, 1)).totalBars).toBe(1);
    expect(flattenSong(song(128, 8)).totalBars).toBe(8);
    expect(flattenSong(song(16, 8)).totalBars).toBe(8);
  });
  it("reports a step count that follows the clip, which does not agree with those bars", () => {
    expect(flattenSong(song(128, 1)).totalSteps).toBe(128);
    expect(flattenSong(song(128, 2)).totalSteps).toBe(256);
  });
  it("honours a song's own length up to MAX_SONG_BARS, now that the per-section cap was relaxed", () => {
    expect(flattenSong(song(16, 8)).totalBars).toBe(8);
    expect(flattenSong(song(16, 64)).totalBars).toBe(64);
    expect(flattenSong(song(16, MAX_SECTION_BARS)).totalBars).toBe(MAX_SECTION_BARS);
    expect(flattenSong(song(16, MAX_SECTION_BARS + 1)).totalBars).toBe(MAX_SECTION_BARS);
    const sections = Math.ceil(MAX_SONG_BARS / MAX_SECTION_BARS);
    const long: Song = {
      ...song(16, MAX_SECTION_BARS),
      sections: Array.from({ length: sections }, (_, index) => ({ id: `s${index + 1}`, slot: "A", bars: MAX_SECTION_BARS })),
    } as unknown as Song;
    expect(flattenSong(long).totalBars).toBe(sections * MAX_SECTION_BARS);
    expect(flattenSong(long).totalBars).toBeGreaterThanOrEqual(MAX_SONG_BARS);
  });
});
