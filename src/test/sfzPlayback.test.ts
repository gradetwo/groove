import { describe, expect, it } from "vitest";
import { parseSfz } from "../audio/sfz/parse";
import { playbackForNote, playbackGap } from "../audio/sfz/regionPlayback";
describe("playbackForNote", () => {
  const one = parseSfz("<region> sample=piano.wav pitch_keycenter=60 lokey=0 hikey=127");
  it("plays at the recorded pitch when the note is the root, and at the octave when it is not", () => {
    expect(playbackForNote(one, 60)).toMatchObject({ sample: "piano.wav", rootKey: 60, semitones: 0, ratio: 1 });
    expect(playbackForNote(one, 72)!.ratio).toBeCloseTo(2, 10);
    expect(playbackForNote(one, 48)!.ratio).toBeCloseTo(0.5, 10);
    expect(playbackForNote(one, 66)!.ratio).toBeCloseTo(Math.pow(2, 0.5), 10);
    expect(playbackForNote(one, 66)!.semitones).toBe(6);
  });
  it("adds SFZ's tune in cents to the same ratio, not as a second formula", () => {
    const tuned = parseSfz("<region> sample=wobble.wav pitch_keycenter=60 tune=100");
    expect(playbackForNote(tuned, 60)!.ratio).toBeCloseTo(Math.pow(2, 1 / 12), 10);
    expect(playbackForNote(tuned, 60)!.tuneCents).toBe(100);
    const both = parseSfz("<region> sample=wobble.wav pitch_keycenter=60 tune=-50");
    expect(playbackForNote(both, 72)!.ratio).toBeCloseTo(2 * Math.pow(2, -50 / 1200), 10);
  });
  it("returns null when nothing covers the note, and the gap names the range instead of saying nothing", () => {
    const narrow = parseSfz("<region> sample=only.wav pitch_keycenter=60 lokey=60 hikey=64 lovel=1 hivel=127");
    expect(playbackForNote(narrow, 70)).toBeNull();
    expect(playbackGap(narrow, 70)).toBe("note 70 has no playback: the file's regions cover keys 60–64");
    expect(playbackForNote(narrow, 62, { velocity: 0 })).toBeNull();
    expect(playbackGap([], 60)).toMatch(/defines no regions at all/);
  });
  it("cycles round robins through the existing picker rather than choosing again here", () => {
    const rr = parseSfz(`
      <region> sample=rr1.wav pitch_keycenter=60 seq_length=2 seq_position=1
      <region> sample=rr2.wav pitch_keycenter=60 seq_length=2 seq_position=2
    `);
    expect([0, 1, 2, 3].map((nth) => playbackForNote(rr, 60, { nth })!.sample)).toEqual(["rr1.wav", "rr2.wav", "rr1.wav", "rr2.wav"]);
    expect(playbackForNote(rr, 60, { nth: 3 })).toMatchObject({ sample: "rr2.wav", seqPosition: 2 });
  });
  it("uses the narrowest covering region, and inherits the root from the group when the region does not set one", () => {
    const layered = parseSfz(`
      <group> pitch_keycenter=72
      <region> sample=wide.wav lokey=0 hikey=127
      <region> sample=layer.wav lokey=60 hikey=64
    `);
    expect(playbackForNote(layered, 62)!.sample).toBe("layer.wav");
    expect(playbackForNote(layered, 62)!.semitones).toBe(-10);
    expect(playbackForNote(layered, 40)!.sample).toBe("wide.wav");
  });
});
describe("a region with no pitch_keycenter", () => {
  it("plays the sample at its recorded rate, whatever note is asked for", () => {
    const untransposed = parseSfz("<region> sample=drum.wav lokey=0 hikey=127");
    expect(untransposed[0]!.pitchKeycenter).toBeUndefined();
    for (const note of [36, 38, 42, 46, 90]) {
      const playback = playbackForNote(untransposed, note)!;
      expect(playback.ratio, `note ${note} must not be transposed`).toBe(1);
      expect(playback.semitones).toBe(0);
      expect(playback.rootKey).toBe(note);
    }
    const tuned = parseSfz("<region> sample=drum.wav tune=100");
    expect(playbackForNote(tuned, 38)!.ratio).toBeCloseTo(Math.pow(2, 1 / 12), 10);
  });
});
