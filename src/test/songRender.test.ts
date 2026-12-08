import { setGs1OfflineCapability } from "../audio/gs1/gs1OfflineCapability";
import { describe, it, expect } from "vitest";
import { editorPositionFor, flattenSong, clipSteps, patternForExport, sessionSong } from "../data/songFlatten";
import { createSong, type ClipSlot, type Song, type SongSection } from "../types/song";
import type { SequencerPattern } from "../types/genre";
import { installFakeOfflineAudioContext } from "./helpers/fakeAudio";
import { renderPatternOffline, renderSongOffline } from "../audio/WavExporter";
import { generateMidiBytes } from "../audio/MidiExporter";
const track = (track_id: string, steps: number, extra: Record<string, unknown> = {}) => ({
  track_id,
  name: track_id,
  instrument: "drum",
  steps: new Array(steps).fill(0).map((_, i) => (i % 4 === 0 ? 1 : 0)),
  velocity: new Array(steps).fill(100),
  volume: 0.8,
  pan: 0,
  sendA: 0,
  sendB: 0,
  ...extra,
});
const clip = (steps: number, totalSteps = steps): SequencerPattern =>
  ({ genre_id: "chicago-house", bpm: 124, swing: 0, scale: "C minor", totalSteps, tracks: [track("kick", steps), track("hihat", steps)] }) as unknown as SequencerPattern;
const song = (sections: SongSection[], clips: Partial<Record<ClipSlot, SequencerPattern>>, extra: Partial<Song> = {}): Song => ({ id: "song-1", name: "Test song", genreId: "chicago-house", bpm: 124, swing: 0, resolution: "1/16", clips, sections, loopRange: null, ...extra });
describe("B2 · the arrangement flattens into one pattern", () => {
  it("plays the sections in order, with their repeats", () => {
    const A = clip(4);
    const B = clip(4);
    (A.tracks[0] as { steps: number[] }).steps = [1, 0, 0, 0];
    (B.tracks[0] as { steps: number[] }).steps = [0, 0, 1, 0];
    const flattened = flattenSong(song([{ id: "s1", slot: "A", bars: 2 }, { id: "s2", slot: "B", bars: 1 }, { id: "s3", slot: "A", bars: 1 }], { A, B }));
    expect(flattened.totalBars).toBe(4);
    expect(flattened.totalSteps).toBe(16);
    expect(flattened.pattern.tracks[0].steps).toEqual([1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0]);
    expect(flattened.problems).toEqual([]);
    expect(flattened.pattern.totalSteps).toBe(16);
    expect(flattened.pattern.tracks.every((laned) => laned.trackLength === undefined)).toBe(true);
  });
  it("sums mixed clip lengths instead of assuming every clip is one bar", () => {
    const short = clip(4);
    const long = clip(8);
    const flattened = flattenSong(song([{ id: "s1", slot: "A", bars: 1 }, { id: "s2", slot: "B", bars: 2 }], { A: short, B: long }));
    expect(flattened.totalBars).toBe(3);
    expect(flattened.totalSteps).toBe(4 + 8 + 8);
    expect(flattened.pattern.tracks[0].steps).toHaveLength(20);
  });
  it("applies a section's mutes to its own bars only", () => {
    const flattened = flattenSong(song([{ id: "s1", slot: "A", bars: 1 }, { id: "s2", slot: "A", bars: 1, mute: ["hihat"] }], { A: clip(4) }));
    expect(flattened.pattern.tracks[0].steps).toEqual([1, 0, 0, 0, 1, 0, 0, 0]);
    expect(flattened.pattern.tracks[1].steps).toEqual([1, 0, 0, 0, 0, 0, 0, 0]);
  });
  it("scales a section's velocities, clamped to the MIDI range", () => {
    const source = clip(4);
    (source.tracks[0] as { velocity: number[] }).velocity = [127, 100, 40, 1];
    const flattened = flattenSong(song([{ id: "s1", slot: "A", bars: 1 }, { id: "s2", slot: "A", bars: 1, velocityScale: 0.5 }, { id: "s3", slot: "A", bars: 1, velocityScale: 4 }], { A: source }));
    expect(flattened.pattern.tracks[0].velocity).toEqual([127, 100, 40, 1, 64, 50, 20, 1, 127, 127, 127, 4]);
  });
  it("⭐ keeps a lane any contributing clip provides, and invents nothing for the bar that wrote none", () => {
    const withRatchet = clip(4, 4);
    (withRatchet.tracks[0] as { ratchet: number[] }).ratchet = [2, 1, 1, 1];
    const withoutRatchet = clip(4, 4);
    const mixed = flattenSong(song([{ id: "s1", slot: "A", bars: 1 }, { id: "s2", slot: "B", bars: 1 }], { A: withRatchet, B: withoutRatchet }));
    expect(mixed.pattern.tracks[0].ratchet, "the lane's written values must survive the other bar").toBeDefined();
    expect(mixed.pattern.tracks[0].ratchet?.slice(0, 4)).toEqual([2, 1, 1, 1]);
    expect(mixed.pattern.tracks[0].ratchet?.slice(4, 8)).toEqual([undefined, undefined, undefined, undefined]);
    const uniform = flattenSong(song([{ id: "s1", slot: "A", bars: 2 }], { A: withRatchet }));
    expect(uniform.pattern.tracks[0].ratchet).toEqual([2, 1, 1, 1, 2, 1, 1, 1]);
  });
  it("reports a section whose clip is missing, and skips only that section", () => {
    const flattened = flattenSong(song([{ id: "s1", slot: "A", bars: 1 }, { id: "s2", slot: "C", bars: 1 }, { id: "s3", slot: "A", bars: 1 }], { A: clip(4) }));
    expect(flattened.problems.join(" ")).toMatch(/clip C/);
    expect(flattened.totalBars).toBe(2);
    expect(flattened.totalSteps).toBe(8);
  });
  it("reports a clip whose track list does not match, instead of mixing lanes", () => {
    const oddClip = clip(4, 4);
    (oddClip as { tracks: unknown[] }).tracks = [track("kick", 4)];
    const flattened = flattenSong(song([{ id: "s1", slot: "A", bars: 1 }, { id: "s2", slot: "B", bars: 1 }], { A: clip(4, 4), B: oddClip }));
    expect(flattened.problems.join(" ")).toMatch(/tracks but the song's first clip has 2/);
    expect(flattened.totalBars).toBe(2);
    expect(flattened.totalSteps).toBe(8);
    expect(Array.from(flattened.pattern.tracks[1].steps)).toEqual([1, 0, 0, 0, 0, 0, 0, 0]);
  });
  it("has nothing to render when the song has no playable bars", () => {
    const flattened = flattenSong(song([], {}));
    expect(flattened.totalBars).toBe(0);
    expect(flattened.totalSteps).toBe(0);
    expect(flattened.problems.join(" ")).toMatch(/no playable sections|no playable bars/);
  });
  it("measures a clip by its declared length, falling back to its longest lane", () => {
    expect(clipSteps(clip(4))).toBe(4);
    expect(clipSteps(clip(4, 64))).toBe(64);
    const noDeclared = clip(4, 4);
    delete (noDeclared as { totalSteps?: number }).totalSteps;
    expect(clipSteps(noDeclared)).toBe(4);
  });
  it("comes from `createSong`, so a fresh song renders as one bar", () => {
    const created = createSong({ id: "x", genreId: "chicago-house", bpm: 124, clip: clip(16) });
    const flattened = flattenSong(created);
    expect(flattened.totalBars).toBe(1);
    expect(flattened.totalSteps).toBe(16);
  });
});
describe("B2 · the render is as long as the song", () => {
  it("renders every bar, through the same offline path a loop uses", async () => {
    const restore = installFakeOfflineAudioContext();
    try {
      const oneBar = clip(16);
      const single = await renderPatternOffline(oneBar, { bpm: 120, bars: 1 });
      const songFourBars = song([{ id: "s1", slot: "A", bars: 4 }], { A: clip(16) });
      const rendered = await renderSongOffline(songFourBars, { bpm: 120 });
      const samplesPerStep = (60 / 120 / 4) * single.sampleRate;
      const clipSamples = samplesPerStep * 16;
      expect(rendered.length).toBeGreaterThan(single.length);
      expect(rendered.length - single.length).toBeCloseTo(clipSamples * 3, -2);
    } finally {
      restore();
    }
  });
  it("is the same decision for every exporter", () => {
    const loopState = {
      songMode: false,
      activeSlot: "A" as const,
      patterns: { A: clip(16), B: clip(16) },
      current: clip(16),
      sections: [{ id: "s1", slot: "A" as const, bars: 4 }],
      genreId: "chicago-house",
      bpm: 124,
      swing: 0,
      resolution: "1/16" as const,
      loopRange: null,
    };
    const loop = patternForExport(loopState);
    expect(loop.isSong).toBe(false);
    expect(loop.pattern.totalSteps).toBe(16);
    const arrangement = patternForExport({ ...loopState, songMode: true });
    expect(arrangement.isSong).toBe(true);
    expect(arrangement.pattern.totalSteps).toBe(64);
    const empty = patternForExport({ ...loopState, songMode: true, sections: [] });
    expect(empty.isSong).toBe(false);
    expect(empty.pattern.totalSteps).toBe(16);
  });
  it("builds the session's song from the pattern being edited, not from the saved slot", () => {
    const saved = clip(16);
    const edited = clip(32);
    const session = {
      songMode: true,
      activeSlot: "A" as const,
      patterns: { A: saved, B: saved },
      current: edited,
      sections: [{ id: "s1", slot: "A" as const, bars: 1 }],
      genreId: "chicago-house",
      bpm: 124,
      swing: 0,
      resolution: "1/16" as const,
      loopRange: null,
    };
    expect(sessionSong(session).clips.A).toBe(edited);
    expect(sessionSong(session).clips.B).toBe(saved);
    expect(sessionSong({ ...session, activeSlot: "B" }).clips.B).toBe(edited);
    expect(sessionSong({ ...session, activeSlot: "B" }).clips.A).toBe(saved);
  });
  it("makes the MIDI as long as the song, not as long as one loop", () => {
    const loop = patternForExport({
      songMode: false,
      activeSlot: "A",
      patterns: { A: clip(16), B: clip(16) },
      current: clip(16),
      sections: [{ id: "s1", slot: "A", bars: 4 }],
      genreId: "chicago-house",
      bpm: 124,
      swing: 0,
      resolution: "1/16",
      loopRange: null,
    });
    const arrangement = patternForExport({
      songMode: true,
      activeSlot: "A",
      patterns: { A: clip(16), B: clip(16) },
      current: clip(16),
      sections: [{ id: "s1", slot: "A", bars: 4 }],
      genreId: "chicago-house",
      bpm: 124,
      swing: 0,
      resolution: "1/16",
      loopRange: null,
    });
    const countNotes = (pattern: (typeof loop)["pattern"]) => {
      const bytes = generateMidiBytes({ bpm: 124, pattern });
      let notes = 0;
      for (let i = 0; i < bytes.length - 2; i += 1) {
        if ((bytes[i] & 0xf0) === 0x90 && bytes[i + 2] > 0) notes += 1;
      }
      return notes;
    };
    expect(countNotes(loop.pattern)).toBe(8);
    expect(countNotes(arrangement.pattern)).toBe(32);
  });
  it("refuses a song with nothing playable, with a reason", async () => {
    const restore = installFakeOfflineAudioContext();
    try {
      await expect(renderSongOffline(song([], {}), { bpm: 120 })).rejects.toThrow(/no playable/);
    } finally {
      restore();
    }
  });
});
describe("B7 · playback plays the arrangement", () => {
  const sectionSong = (songMode: boolean) => ({
    songMode,
    activeSlot: "A" as const,
    patterns: { A: clip(16), B: clip(16) },
    current: clip(16),
    sections: [{ id: "s1", slot: "A" as const, bars: 2 }, { id: "s2", slot: "B" as const, bars: 1 }],
    genreId: "chicago-house",
    bpm: 124,
    swing: 0,
    resolution: "1/16" as const,
    loopRange: null,
  });
  it("hands the engine the flattened song in song mode and the loop otherwise", () => {
    const arrangement = patternForExport(sectionSong(true));
    expect(arrangement.isSong).toBe(true);
    expect(arrangement.pattern.totalSteps).toBe(48);
    expect(arrangement.problems).toEqual([]);
    const loop = patternForExport(sectionSong(false));
    expect(loop.isSong).toBe(false);
    expect(loop.pattern).toEqual(clip(16));
  });
  it("maps the song's step back into the editor's grid, slot and all", () => {
    const third = editorPositionFor(sectionSong(true), 32)!;
    expect(third).toMatchObject({ barIndex: 2, sectionId: "s2", slot: "B", localStep: 0, matchesEditor: false });
    expect(editorPositionFor(sectionSong(true), 4)).toMatchObject({ barIndex: 0, slot: "A", localStep: 4, matchesEditor: true });
    expect(editorPositionFor(sectionSong(true), 48)).toBeNull();
    expect(editorPositionFor(sectionSong(false), 4)).toBeNull();
  });
});
setGs1OfflineCapability("usable");
