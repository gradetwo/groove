import { describe, expect, it } from "vitest";
import { fromLogicProject, LOGIC_TICKS_PER_QUARTER, parsePlist } from "../data/logicToArrangement";
import { buildLogicProjectData, buildMetaDataPlist } from "./fixtures/logic_project.mjs";
import { buildLogicProjectDataLines, buildNoteEvent, eventSize, NOTE_FORM } from "./fixtures/logic_note_form.mjs";
function buildBinaryPlistReal(key: string, value: number, size = 4): Uint8Array {
  const keyBytes = [...Buffer.from(key, "ascii")];
  const valueBytes =
    size === 8
      ? [...new Uint8Array(new Float64Array([value]).buffer).reverse()]
      : [...new Uint8Array(new Float32Array([value]).buffer).reverse()];
  const objects = [
    [0xd1, 1, 2], // the top dictionary: one entry, key object 1, value object 2
    [0x50 | keyBytes.length, ...keyBytes],
    [(size === 8 ? 0x23 : 0x22), ...valueBytes],
  ];
  const offsets = [];
  let cursor = 8;
  for (const object of objects) {
    offsets.push(cursor);
    cursor += object.length;
  }
  const tableStart = cursor;
  const out = [0x62, 0x70, 0x6c, 0x69, 0x73, 0x74, 0x30, 0x30];
  for (const object of objects) out.push(...object);
  for (const offset of offsets) out.push(offset);
  const uint64 = (value: number) => {
    const bytes = [];
    for (let shift = 56; shift >= 0; shift -= 8) bytes.push(Math.floor(value / 2 ** shift) % 256);
    return bytes;
  };
  out.push(0, 0, 0, 0, 0, 0, 1, 1);
  out.push(...uint64(objects.length), ...uint64(0), ...uint64(tableStart));
  return Uint8Array.from(out);
}
function projectWithEveryLength(bpm = 120) {
  const regions = [];
  for (let n = 0; n <= 5; n += 1) {
    regions.push({
      name: `N${n}`,
      notes: [
        { startTicks: 0, pitch: 60 + n, velocity: 100, lengthTicks: 240 * (n + 1), continuations: n },
        { startTicks: 480, pitch: 72 + n, velocity: 80, lengthTicks: 960, continuations: n },
      ],
    });
  }
  return buildLogicProjectDataLines({ bpm, timeSignature: { numerator: 4, denominator: 4 }, regions });
}
describe("Logic import · the 16-byte line model", () => {
  it("reads a note at every continuation length, N = 0 through 5", () => {
    const imported = fromLogicProject({ projectData: projectWithEveryLength(), metaData: buildMetaDataPlist({}) });
    expect(imported.parts.map((part) => part.name)).toEqual(["N0", "N1", "N2", "N3", "N4", "N5"]);
    for (const [n, part] of imported.parts.entries()) {
      expect(part.notes.length).toBe(2);
      expect(part.notes[0]).toMatchObject({ startBeats: 0, pitch: 60 + n, velocity: 100 });
      expect(part.notes[0]!.lengthBeats).toBe(n === 0 ? 0 : (240 * (n + 1)) / LOGIC_TICKS_PER_QUARTER);
      expect(part.notes[1]).toMatchObject({ startBeats: 0.5, pitch: 72 + n, velocity: 80 });
      expect(part.notes[1]!.lengthBeats).toBe(n === 0 ? 0 : 960 / LOGIC_TICKS_PER_QUARTER);
    }
  });
  it("does not take the bytes beside the status for a size selector", () => {
    const headShapes: [number, number, number][] = [[0x40, 0x00, 0x00], [0x00, 0x51, 0x9d], [0x00, 0x00, 0x00]];
    for (const headFlags of headShapes) {
      const project = buildLogicProjectDataLines({ bpm: 120, regions: [{ name: "Flags", notes: [{ startTicks: 0, pitch: 61, lengthTicks: 720, continuations: 2, headFlags }] }] });
      const imported = fromLogicProject({ projectData: project, metaData: buildMetaDataPlist({}) });
      expect(imported.parts.map((part) => part.name), `head ${headFlags.join(" ")}`).toEqual(["Flags"]);
      expect(imported.parts[0]!.notes).toEqual([{ startBeats: 0, lengthBeats: 720 / LOGIC_TICKS_PER_QUARTER, pitch: 61, velocity: 100 }]);
    }
  });
  it("steps over a controller or pitch-bend line inside a note sequence instead of reading it as a note", () => {
    const project = buildLogicProjectDataLines({
      bpm: 120,
      regions: [
        {
          name: "Mixed",
          notes: [
            { startTicks: 0, pitch: 60, velocity: 100, lengthTicks: 480, continuations: 1 },
            { startTicks: 240, pitch: 64, velocity: 127, status: 0xb0, continuations: 0 },
            { startTicks: 480, pitch: 67, velocity: 90, lengthTicks: 240, continuations: 2 },
            { startTicks: 720, pitch: 0, status: 0xe0, continuations: 0 },
          ],
        },
      ],
    });
    const imported = fromLogicProject({ projectData: project, metaData: buildMetaDataPlist({}) });
    expect(imported.parts.map((part) => part.name)).toEqual(["Mixed"]);
    expect(imported.parts[0]!.notes).toEqual([{ startBeats: 0, lengthBeats: 0.5, pitch: 60, velocity: 100 }, { startBeats: 0.5, lengthBeats: 0.25, pitch: 67, velocity: 90 }]);
  });
  it("does not read the terminator as an event, at any length", () => {
    for (const continuations of [0, 1, 2, 5]) {
      const project = buildLogicProjectDataLines({
        bpm: 120,
        regions: [{ name: `T${continuations}`, notes: [{ startTicks: 0, pitch: 60, lengthTicks: 480, continuations }] }],
      });
      const imported = fromLogicProject({ projectData: project, metaData: buildMetaDataPlist({}) });
      expect(imported.parts[0]!.notes.length, `N=${continuations}`).toBe(1);
    }
  });
  it("names the line model it read, so a criterion can turn red when the writer and the reader drift apart", () => {
    expect(NOTE_FORM.lineSize).toBe(16);
    expect(NOTE_FORM.dataLine).toBe(0x89);
    expect(eventSize(0)).toBe(16);
    expect(eventSize(1)).toBe(32);
    expect(eventSize(2)).toBe(48);
    expect(eventSize(3)).toBe(64);
    expect(eventSize(4)).toBe(80);
    expect(eventSize(5)).toBe(96);
    const bare = buildNoteEvent({ pitch: 60, continuations: 0 });
    expect(bare.length).toBe(16);
    expect(bare[7]! & 0x80).toBe(0);
    const three = buildNoteEvent({ pitch: 60, lengthTicks: 480, continuations: 3 });
    expect(three.length).toBe(64);
    expect(three[7]! & 0x80).toBe(0);
    expect(three[16 + 7]!).toBe(0x89);
    expect(three[32 + 7]! & 0x80).toBe(0x80);
    expect(three[48 + 7]! & 0x80).toBe(0x80);
  });
  it("reports a bare 16-byte note as zero length rather than hiding it", () => {
    const project = buildLogicProjectDataLines({ bpm: 120, regions: [{ name: "Bare", notes: [{ startTicks: 0, pitch: 60, lengthTicks: 960, continuations: 0 }] }] });
    const imported = fromLogicProject({ projectData: project, metaData: buildMetaDataPlist({}) });
    expect(imported.parts[0]!.notes).toEqual([{ startBeats: 0, lengthBeats: 0, pitch: 60, velocity: 100 }]);
    expect(imported.problems.join("\n")).toContain("zero ticks");
  });
  it("keeps reading the tick resolution every length shares", () => {
    const imported = fromLogicProject({ projectData: projectWithEveryLength(), metaData: buildMetaDataPlist({}) });
    expect(LOGIC_TICKS_PER_QUARTER).toBe(960);
    for (const part of imported.parts) expect(part.notes[1]!.startBeats * LOGIC_TICKS_PER_QUARTER).toBe(480);
  });
  it("reports the meter the project states rather than a default, in the line model too", () => {
    const threeFour = buildLogicProjectDataLines({
      bpm: 120,
      timeSignature: { numerator: 3, denominator: 4 },
      regions: [{ name: "Waltz", notes: [{ startTicks: 0, pitch: 60, velocity: 100, lengthTicks: 960, continuations: 2 }] }],
    });
    expect(fromLogicProject({ projectData: threeFour, metaData: buildMetaDataPlist({}) }).timeSignature).toBe("3/4");
    const sevenEight = buildLogicProjectDataLines({
      bpm: 120,
      timeSignature: { numerator: 7, denominator: 8 },
      regions: [{ name: "Seven", notes: [{ startTicks: 0, pitch: 60, velocity: 100, lengthTicks: 480, continuations: 4 }] }],
    });
    expect(fromLogicProject({ projectData: sevenEight, metaData: buildMetaDataPlist({}) }).timeSignature).toBe("7/8");
  });
  it("keeps reading the tempo of a line-model project, which the region reading must not take down with it", () => {
    const imported = fromLogicProject({ projectData: projectWithEveryLength(137.5), metaData: buildMetaDataPlist({}) });
    expect(imported.tempoBpm).toBe(137.5);
  });
  it("leaves the specification's 32-byte reading exactly where it was", () => {
    const project = buildLogicProjectData({
      bpm: 120,
      timeSignature: { numerator: 4, denominator: 4 },
      regions: [
        {
          name: "Piano",
          notes: [
            { startTicks: 0, pitch: 60, velocity: 100, lengthTicks: 480 },
            { startTicks: 480, pitch: 62, velocity: 80, lengthTicks: 240 },
            { startTicks: 960, pitch: 64, velocity: 120, lengthTicks: 960 },
          ],
        },
      ],
    });
    const imported = fromLogicProject({ projectData: project, metaData: buildMetaDataPlist({ bpm: 120 }) });
    expect(imported.parts.map((part) => part.name)).toEqual(["Piano"]);
    expect(imported.parts[0]!.notes).toEqual([
      { startBeats: 0, lengthBeats: 0.5, pitch: 60, velocity: 100 },
      { startBeats: 0.5, lengthBeats: 0.25, pitch: 62, velocity: 80 },
      { startBeats: 1, lengthBeats: 1, pitch: 64, velocity: 120 },
    ]);
  });
});
describe("Logic import · the real numbers in a binary plist", () => {
  it("reads a 4-byte real as the float it is, not as its bit pattern", () => {
    expect(parsePlist(buildBinaryPlistReal("BeatsPerMinute", 120))).toEqual({ BeatsPerMinute: 120 });
    expect(parsePlist(buildBinaryPlistReal("BeatsPerMinute", 137.5))).toEqual({ BeatsPerMinute: 137.5 });
  });
  it("reads an 8-byte real as a double", () => {
    expect(parsePlist(buildBinaryPlistReal("BeatsPerMinute", 92.25, 8))).toEqual({ BeatsPerMinute: 92.25 });
  });
  it("compares the two copies of the tempo it now reads, instead of only ever disagreeing with itself", () => {
    const agreeing = fromLogicProject({ projectData: projectWithEveryLength(120), metaData: buildBinaryPlistReal("BeatsPerMinute", 120) });
    expect(agreeing.tempoBpm).toBe(120);
    expect(agreeing.problems.some((problem) => problem.includes("MetaData.plist says"))).toBe(false);
    const disagreeing = fromLogicProject({ projectData: projectWithEveryLength(120), metaData: buildBinaryPlistReal("BeatsPerMinute", 128) });
    expect(disagreeing.tempoBpm).toBe(120);
    const sentence = disagreeing.problems.find((problem) => problem.includes("MetaData.plist says"));
    expect(sentence).toBeDefined();
    expect(sentence).toContain("128");
    expect(sentence).toContain("120");
  });
});
