import { describe, expect, it } from "vitest";
import { noteNumber, parseSfz, regionsForNote, roundRobinPick, unresolvedVariables } from "../audio/sfz/parse";
import { playbackForNote } from "../audio/sfz/regionPlayback";
describe("parseSfz", () => {
  it("reads a minimal region and applies SFZ's own defaults", () => {
    const [region] = parseSfz("<region> sample=tone.wav");
    expect(region).toBeDefined();
    expect(region!.sample).toBe("tone.wav");
    expect(region!.lokey).toBe(0);
    expect(region!.hikey).toBe(127);
    expect(region!.lovel).toBe(0);
    expect(region!.hivel).toBe(127);
    expect(region!.pitchKeycenter).toBeUndefined();
    expect(region!.tuneCents).toBe(0);
    expect(region!.seqLength).toBe(1);
  });
  it("inherits global, then group, then region — each level overriding the one before", () => {
    const text = `
      // a comment, which must not swallow the file
      <global> tune=10 lokey=24
      <group> lokey=36 hivel=100
      <region> sample=a.wav hikey=48
      <region> sample=b.wav
    `;
    const [a, b] = parseSfz(text);
    expect(a).toMatchObject({ sample: "a.wav", tuneCents: 10, lokey: 36, hikey: 48, hivel: 100 });
    expect(b).toMatchObject({ sample: "b.wav", tuneCents: 10, lokey: 36, hikey: 127, hivel: 100 });
  });
  it("ignores an unknown header and unknown opcodes rather than failing on them", () => {
    const regions = parseSfz(`
      <control> default_path=samples
      <region> sample=c.wav made_up_opcode=7 lovel=20
    `);
    expect(regions).toHaveLength(1);
    expect(regions[0]!.sample).toBe("c.wav");
    expect(regions[0]!.lovel).toBe(20);
    expect(regions[0]!.opcodes.made_up_opcode).toBe("7");
  });
  it("reads round-robin and tuning opcodes with SFZ's spelling", () => {
    const regions = parseSfz(`
      <region> sample=rr1.wav seq_length=2 seq_position=1
      <region> sample=rr2.wav seq_length=2 seq_position=2
    `);
    expect(regions.map((region) => [region.sample, region.seqLength, region.seqPosition])).toEqual([["rr1.wav", 2, 1], ["rr2.wav", 2, 2]]);
  });
});
describe("reading a sample path that contains spaces", () => {
  it("reads the unquoted path to the end of the line instead of cutting it at the first space", () => {
    const [region] = parseSfz("<region> sample=Tubular Bells 1/chimes.wav");
    expect(region!.sample).toBe("Tubular Bells 1/chimes.wav");
    expect(region!.sample).not.toBe("Tubular");
  });
  it("stops the unquoted path at the next `name=` pair and still reads the opcodes that follow", () => {
    const [region] = parseSfz("<region> sample=space dir/tone.wav pitch_keycenter=60 lokey=1 hikey=2");
    expect(region!.sample).toBe("space dir/tone.wav");
    expect(region).toMatchObject({ pitchKeycenter: 60, lokey: 1, hikey: 2 });
  });
  it("reads a quoted path whole too, recording that the quoted spelling is the one sfizz renders silent", () => {
    const [region] = parseSfz('<region> sample="Tubular Bells 1/chimes.wav" pitch_keycenter=60');
    expect(region!.sample).toBe("Tubular Bells 1/chimes.wav");
    expect(region!.pitchKeycenter).toBe(60);
  });
});
describe("region selection", () => {
  const regions = parseSfz(`
    <region> sample=low.wav lokey=0 hikey=59
    <region> sample=high.wav lokey=60 hikey=127
  `);
  it("picks the region that covers the note and the velocity", () => {
    expect(regionsForNote(regions, 40).map((region) => region.sample)).toEqual(["low.wav"]);
    expect(regionsForNote(regions, 72).map((region) => region.sample)).toEqual(["high.wav"]);
    expect(regionsForNote(parseSfz("<region> sample=only.wav lokey=60 hikey=60"), 61)).toEqual([]);
  });
  it("prefers the narrowest key range when two regions cover the same note", () => {
    const layered = parseSfz(`
      <region> sample=wide.wav lokey=0 hikey=127
      <region> sample=layer.wav lokey=60 hikey=64
    `);
    expect(regionsForNote(layered, 62).map((region) => region.sample)).toEqual(["layer.wav"]);
    expect(regionsForNote(layered, 40).map((region) => region.sample)).toEqual(["wide.wav"]);
  });
  it("cycles round robins in order, and returns one region when there is no round robin", () => {
    const rr = parseSfz(`
      <region> sample=rr1.wav seq_length=2 seq_position=1
      <region> sample=rr2.wav seq_length=2 seq_position=2
    `);
    expect([0, 1, 2, 3].map((nth) => roundRobinPick(rr, nth)!.sample)).toEqual(["rr1.wav", "rr2.wav", "rr1.wav", "rr2.wav"]);
    const plain = parseSfz("<region> sample=only.wav");
    expect(roundRobinPick(plain, 7)!.sample).toBe("only.wav");
    expect(roundRobinPick([], 0)).toBeNull();
  });
});
describe("unresolved variables", () => {
  const withVariable = `
<region> sample=fixed.wav lokey=36 hikey=36 pitch_keycenter=36
<region> sample=var.wav key=$KICK_SNRIGHT_KEY
`;
  it("marks a region that still holds a variable, naming it", () => {
    const regions = parseSfz(withVariable);
    expect(regions[0]!.unresolved).toEqual([]);
    expect(regions[1]!.unresolved).toEqual(["$KICK_SNRIGHT_KEY"]);
  });
  it("never lets a marked region answer a note — the failure was a plausible wrong sample, not an error", () => {
    const regions = parseSfz(withVariable);
    for (const note of [0, 36, 38, 64, 127]) {
      const matched = regionsForNote(regions, note).map((region) => region.sample);
      expect(matched, `note ${note} must not reach the variable region`).not.toContain("var.wav");
    }
    expect(regionsForNote(regions, 36).map((region) => region.sample)).toEqual(["fixed.wav"]);
  });
  it("reports the variables and how many regions hold them, so the gap is visible rather than silent", () => {
    const report = unresolvedVariables(parseSfz(withVariable));
    expect(report).toEqual({ variables: ["$KICK_SNRIGHT_KEY"], regions: 1 });
    expect(unresolvedVariables(parseSfz("<region> sample=plain.wav"))).toEqual({ variables: [], regions: 0 });
  });
  it("produces no playback at all when every region is unresolved, rather than a default answer", () => {
    const onlyVariables = parseSfz("<region> sample=v.wav key=$A key2=$B");
    const playback = playbackForNote(onlyVariables, 38);
    expect(playback).toBeNull();
    expect(unresolvedVariables(onlyVariables).variables.sort()).toEqual(["$A", "$B"]);
  });
});
describe("the key shorthand", () => {
  it("sets the whole range from one opcode", () => {
    const [region] = parseSfz("<region> sample=kick.wav key=36");
    expect(region!.lokey).toBe(36);
    expect(region!.hikey).toBe(36);
    expect(regionsForNote(parseSfz("<region> sample=kick.wav key=36"), 38)).toEqual([]);
    expect(regionsForNote(parseSfz("<region> sample=kick.wav key=36"), 36).map((r) => r.sample)).toEqual(["kick.wav"]);
  });
  it("lets the explicit opcodes override the shorthand, whichever order they appear in", () => {
    const [a] = parseSfz("<region> sample=a.wav key=36 lokey=40");
    expect(a!.lokey).toBe(40);
    expect(a!.hikey).toBe(36);
    const [b] = parseSfz("<region> sample=b.wav lokey=40 key=36");
    expect(b!.lokey).toBe(40);
    expect(b!.hikey).toBe(36);
  });
});
describe("group inheritance is per region", () => {
  it("gives each region the group it is inside, not the one that came last", () => {
    const regions = parseSfz(`
<group> key=35
<region> sample=kick.wav
<group> key=38
<region> sample=snare.wav
`);
    expect(regions[0]).toMatchObject({ sample: "kick.wav", lokey: 35, hikey: 35 });
    expect(regions[1]).toMatchObject({ sample: "snare.wav", lokey: 38, hikey: 38 });
    expect(regionsForNote(regions, 35).map((r) => r.sample)).toEqual(["kick.wav"]);
    expect(regionsForNote(regions, 38).map((r) => r.sample)).toEqual(["snare.wav"]);
  });
  it("still lets a region override its group, and a global apply throughout", () => {
    const regions = parseSfz(`
<global> tune=10
<group> key=35 lokey=30
<region> sample=a.wav hikey=40
<group> key=50
<region> sample=b.wav
`);
    expect(regions[0]).toMatchObject({ sample: "a.wav", tuneCents: 10, lokey: 30, hikey: 40 });
    expect(regions[1]).toMatchObject({ sample: "b.wav", tuneCents: 10, lokey: 50, hikey: 50 });
  });
});
describe("the master header", () => {
  it("applies to the regions that follow, like a global", () => {
    const regions = parseSfz("<master> key=36 tune=10\n<region> sample=kick.wav");
    expect(regions).toHaveLength(1);
    expect(regions[0]).toMatchObject({ sample: "kick.wav", lokey: 36, hikey: 36, tuneCents: 10 });
    expect(regions[0]!.opcodes.tune).toBe("10");
  });
  it("does not disturb a file that never uses it", () => {
    const plain = parseSfz("<region> sample=a.wav key=40");
    expect(plain[0]).toMatchObject({ lokey: 40, hikey: 40 });
    expect(plain[0]!.opcodes.master).toBeUndefined();
  });
  it("inherits from the global scope, so a bare master keeps the file's own settings", () => {
    const regions = parseSfz("<global> key=36 tune_cc90=1200\n<master> ampeg_release=0.5\n<region> sample=tom.wav");
    expect(regions[0]).toMatchObject({ sample: "tom.wav", lokey: 36, hikey: 36 });
  });
  it("starts a new layer rather than extending the previous one", () => {
    const regions = parseSfz("<master> key=36\n<region> sample=kick.wav\n<master> key=40\n<region> sample=snare.wav");
    expect(regions).toHaveLength(2);
    expect(regions[0]).toMatchObject({ sample: "kick.wav", lokey: 36, hikey: 36 });
    expect(regions[1]).toMatchObject({ sample: "snare.wav", lokey: 40, hikey: 40 });
  });
  it("clears the previous master's key, so a bare master binds no note of its own", () => {
    const regions = parseSfz("<master> key=36\n<master> key=40\n<master>\n<region> sample=x.wav");
    expect(regions[0]).toMatchObject({ sample: "x.wav", lokey: 0, hikey: 127 });
  });
  it("ends a group that was open before it, so the master's key is the one that applies", () => {
    const regions = parseSfz("<group> key=50\n<master> key=54\n<region> sample=tamb.wav");
    expect(regions[0]).toMatchObject({ sample: "tamb.wav", lokey: 54, hikey: 54 });
  });
  it("still lets a group inside it override the master", () => {
    const regions = parseSfz("<master> key=54\n<group> key=50\n<region> sample=x.wav");
    expect(regions[0]).toMatchObject({ sample: "x.wav", lokey: 50, hikey: 50 });
  });
  it("keeps a second percussion piece on its own pad when a group was left open before it", () => {
    const regions = parseSfz(
      [
        "<global>",
        "key=50",
        "<group>",
        "key=50",
        "<region> sample=htom_offcenter.wav",
        "<master>",
        "key=54",
        "ampeg_release=0.8",
        "<region> sample=tambourine.wav",
        "<master>",
        "key=56",
        "ampeg_release=0.6",
        "<region> sample=cowbell.wav",
      ].join("\n")
    );
    const keysOf = (sample: string) => regions.filter((r) => r.sample === sample).map((r) => `${r.lokey}-${r.hikey}`);
    expect(keysOf("tambourine.wav")).toEqual(["54-54"]);
    expect(keysOf("cowbell.wav")).toEqual(["56-56"]);
    expect(keysOf("htom_offcenter.wav")).toEqual(["50-50"]);  });
});
describe("a sample path containing spaces", () => {
  it("reads the whole path when it is alone on the line, as VCSL writes it", () => {
    const regions = parseSfz("<region> sample=Timpani 1/Hit/Timpani1_Hit_v2_rr1_Sum.wav\npitch_keycenter=42\nlokey=41\nhikey=44");
    expect(regions[0]!.sample).toBe("Timpani 1/Hit/Timpani1_Hit_v2_rr1_Sum.wav");
    expect(regions[0]!.sample).not.toBe("Timpani");
    expect(regions[0]).toMatchObject({ pitchKeycenter: 42, lokey: 41, hikey: 44 });
  });
  it("reads the whole path and still finds the opcodes written after it on the same line", () => {
    const regions = parseSfz("<region> sample=space dir/tone.wav pitch_keycenter=60 lokey=1 hikey=2");
    expect(regions[0]).toMatchObject({ sample: "space dir/tone.wav", pitchKeycenter: 60, lokey: 1, hikey: 2 });
  });
  it("resolves the note to the whole path rather than to a directory name", () => {
    const regions = parseSfz(`<group> ampeg_release=30
<region> seq_length=2
seq_position=1
lovel=0
hivel=65
sample=Timpani 1/Hit/Timpani1_Hit_v2_rr1_Sum.wav
pitch_keycenter=42
lokey=41
hikey=44
`);
    const playback = playbackForNote(regions, 42, { velocity: 40 });
    expect(playback?.sample).toBe("Timpani 1/Hit/Timpani1_Hit_v2_rr1_Sum.wav");
    expect(playback?.rootKey).toBe(42);
  });
  it("still accepts the quoted form, which is more forgiving than the engine it is compared against", () => {
    const regions = parseSfz('<region> sample="space dir/tone.wav" pitch_keycenter=60');
    expect(regions[0]!.sample).toBe("space dir/tone.wav");
  });
  it("does not read an empty value as the next opcode's text", () => {
    const regions = parseSfz("<region> sample=tone.wav lovel= hivel=63");
    expect(regions[0]!.opcodes.hivel).toBe("63");
    expect(regions[0]!.sample).toBe("tone.wav");
  });
  it("reads SFZ note names as MIDI notes, with c4 = 60 as the octave convention", () => {
    expect(noteNumber("60")).toBe(60);
    expect(noteNumber("c4")).toBe(60);
    expect(noteNumber("e2")).toBe(40);
    expect(noteNumber("e1")).toBe(28);
    expect(noteNumber("c0")).toBe(12);
    expect(noteNumber("c7")).toBe(96);
    expect(noteNumber("c#4")).toBe(61);
    expect(noteNumber("db4")).toBe(61);
    expect(noteNumber("C4")).toBe(60);
    expect(noteNumber("c-1")).toBe(0);
    expect(noteNumber("not-a-note")).toBeUndefined();
    expect(noteNumber(undefined)).toBeUndefined();
  });
  it("places a named key range and key centre as numbers, so a named library answers with the right region", () => {
    const regions = parseSfz(`
<region> pitch_keycenter=c2 lokey=c0 hikey=c#2 sample=Str01.flac
<region> pitch_keycenter=d2 lokey=d2 hikey=d#2 sample=Str02.flac
<region> pitch_keycenter=g5 lokey=g5 hikey=c7 sample=Str26.flac
`);
    expect(regions.map((region) => [region.lokey, region.hikey, region.pitchKeycenter])).toEqual([[12, 37, 36], [38, 39, 38], [79, 96, 79]]);
    const playback = playbackForNote(regions, 38, { velocity: 100 });
    expect(playback?.sample).toBe("Str02.flac");
    expect(playback?.rootKey).toBe(38);
    expect(playbackForNote(regions, 80, { velocity: 100 })?.sample).toBe("Str26.flac");
  });
  it("keeps the loudest layer of a four-master program reachable at the default velocity", () => {
    const regions = parseSfz(
      [
        "<global> tune=7",
        "<master> hivel=31",
        "<region> sample=p.wav key=40",
        "<master> lovel=32 hivel=63",
        "<region> sample=mp.wav key=40",
        "<master> lovel=64 hivel=95",
        "<region> sample=mf.wav key=40",
        "<master> lovel=96",
        "<region> sample=f.wav key=40",
      ].join("\n")
    );
    expect(regions.map((region) => [region.lovel, region.hivel])).toEqual([[0, 31], [32, 63], [64, 95], [96, 127]]);
    expect(regionsForNote(regions, 40, 100).map((region) => region.sample)).toEqual(["f.wav"]);
    for (const region of regions) expect(region.tuneCents).toBe(7);
  });
});
