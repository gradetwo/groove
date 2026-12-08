import { describe, expect, it } from "vitest";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { activeVariant, fromLogicProject } from "../data/logicToArrangement";
const DIR = process.env.GROOVE_LOGIC_CORPUS ?? "/home/crow/music/midi-corpus/LogicPro";
const present = existsSync(DIR) && readdirSync(DIR).some((name) => name.endsWith(".logicx"));
const HEADER = 0x24;
const LINE = 16;
function u32(bytes: Uint8Array, offset: number): number {
  return (bytes[offset]! | (bytes[offset + 1]! << 8) | (bytes[offset + 2]! << 16) | (bytes[offset + 3]! << 24)) >>> 0;
}
function u16(bytes: Uint8Array, offset: number): number {
  return bytes[offset]! | (bytes[offset + 1]! << 8);
}
interface RawRecord { tag: string; payload: Uint8Array; }
function rawRecords(bytes: Uint8Array): RawRecord[] {
  const out: RawRecord[] = [];
  let off = 0x18;
  while (off + HEADER <= bytes.length) {
    const tag = String.fromCharCode(bytes[off]!, bytes[off + 1]!, bytes[off + 2]!, bytes[off + 3]!);
    const size = u32(bytes, off + 0x1c);
    const end = off + HEADER + size;
    if (end > bytes.length || size > bytes.length) break;
    out.push({ tag, payload: bytes.subarray(off, end) });
    off = end;
  }
  return out;
}
function headLines(body: Uint8Array): { status: number; continuations: number }[] {
  const out: { status: number; continuations: number }[] = [];
  let at = 0;
  while (at + LINE <= body.length) {
    const line = body.subarray(at, at + LINE);
    if (u16(line, 0) === 0xf1) break;
    if ((line[7]! & 0x80) !== 0) break;
    let next = at + LINE;
    while (next + LINE <= body.length && (body[next + 7]! & 0x80) !== 0) next += LINE;
    out.push({ status: line[0]!, continuations: (next - at) / LINE - 1 });
    at = next;
  }
  return out;
}
interface Measurement {
  probeLines: number;
  noteLines: number;
  probeContinuations: Record<number, number>;
  noteContinuations: Record<number, number>;
  probeNonNote: Record<string, number>;
  offChannelSequences: number;
  offChannelNoteLines: number;
}
function measure(bytes: Uint8Array): Measurement {
  const out: Measurement = { probeLines: 0, noteLines: 0, probeContinuations: {}, noteContinuations: {}, probeNonNote: {}, offChannelSequences: 0, offChannelNoteLines: 0 };
  for (const record of rawRecords(bytes)) {
    if (record.tag !== "qSvE" || record.payload.length < HEADER + LINE) continue;
    const body = record.payload.subarray(HEADER);
    const lines = headLines(body);
    if (lines.length === 0) continue;
    const first = lines[0]!.status;
    if ((first & 0xf0) === 0x90) {
      for (const line of lines) {
        if ((line.status & 0xf0) === 0x90) {
          out.noteLines += 1;
          out.noteContinuations[line.continuations] = (out.noteContinuations[line.continuations] ?? 0) + 1;
        }
      }
    }
    if (first === 0x90) {
      out.probeLines += lines.length;
      for (const line of lines) {
        out.probeContinuations[line.continuations] = (out.probeContinuations[line.continuations] ?? 0) + 1;
        if ((line.status & 0xf0) !== 0x90) {
          const key = `0x${line.status.toString(16)}`;
          out.probeNonNote[key] = (out.probeNonNote[key] ?? 0) + 1;
        }
      }
    } else if ((first & 0xf0) === 0x90) {
      out.offChannelSequences += 1;
      out.offChannelNoteLines += lines.filter((line) => (line.status & 0xf0) === 0x90).length;
    }
  }
  return out;
}
function alternativeOf(bundle: string): string {
  const directories = readdirSync(join(DIR, bundle, "Alternatives"));
  const info = join(DIR, bundle, "Resources", "ProjectInformation.plist");
  if (existsSync(info)) {
    const variant = activeVariant(new Uint8Array(readFileSync(info)));
    if (variant !== undefined) {
      const match =
        directories.find((name) => name === variant) ??
        directories.find((name) => Number(name) === Number(variant));
      if (match !== undefined) return match;
    }
  }
  return directories[0] ?? "000";
}
function read(bundle: string): { projectData: Uint8Array; metaData: Uint8Array; alternative: string } {
  const alternative = alternativeOf(bundle);
  return {
    alternative,
    projectData: new Uint8Array(readFileSync(join(DIR, bundle, "Alternatives", alternative, "ProjectData"))),
    metaData: new Uint8Array(readFileSync(join(DIR, bundle, "Alternatives", alternative, "MetaData.plist"))),
  };
}
const CORPUS: Record<string, Partial<Measurement> & { notes: number }> = {
  "Swing!.logicx": { probeLines: 2903, noteLines: 2903, probeContinuations: { 2: 596, 3: 738, 4: 1569 }, noteContinuations: { 2: 596, 3: 738, 4: 1569 }, notes: 2903 },
  "Manzana.logicx": {
    probeLines: 1137,
    noteLines: 1369,
    probeContinuations: { 1: 34, 2: 65, 3: 5, 4: 197, 5: 836 },
    noteContinuations: { 1: 34, 2: 66, 3: 5, 4: 428, 5: 836 },
    offChannelSequences: 29,
    offChannelNoteLines: 232,
    notes: 1369,
  },
  "Manzana - Spatial Audio.logicx": { probeLines: 1137, noteLines: 1369, notes: 1369 },
  "Colors.logicx": { probeLines: 2868, noteLines: 2007, probeContinuations: { 0: 861, 1: 2007 }, noteContinuations: { 1: 2007 }, probeNonNote: { "0xe0": 861 }, notes: 2007 },
  "ocean eyes.logicx": { probeLines: 1729, noteLines: 1415, probeContinuations: { 0: 264, 1: 1465 }, noteContinuations: { 1: 1415 }, probeNonNote: { "0xb0": 314 }, notes: 1415 },
  "MONTERO.logicx": { probeLines: 7, noteLines: 7, probeContinuations: { 2: 7 }, noteContinuations: { 2: 7 }, notes: 7 },
  "MONTERO - Spatial Audio.logicx": { probeLines: 7, noteLines: 7, notes: 7 },
  "Spatial Audio Demo Grid.logicx": { probeLines: 0, noteLines: 0, probeContinuations: {}, noteContinuations: {}, notes: 0 },
};
describe.skipIf(!present)("the owner's official projects, under the 16-byte line model", () => {
  it("reproduces the probe's head-line reading, and names what the note reading leaves out", () => {
    const missing = Object.keys(CORPUS).filter((bundle) => !existsSync(join(DIR, bundle)));
    expect(missing, `the corpus is missing ${missing.join(", ")}`).toEqual([]);
    for (const [bundle, expected] of Object.entries(CORPUS)) {
      const { projectData, metaData, alternative } = read(bundle);
      const measured = measure(projectData);
      const imported = fromLogicProject({ projectData, metaData });
      const notes = imported.parts.reduce((sum, part) => sum + part.notes.length, 0);
      console.log(
        `   ${bundle}/${alternative}: probe head lines ${measured.probeLines}, note head lines ${measured.noteLines}, ` +
          `notes read ${notes}, parts ${imported.parts.length}, probe continuations ${JSON.stringify(measured.probeContinuations)}, ` +
          `note continuations ${JSON.stringify(measured.noteContinuations)}`
      );
      expect(measured.probeLines, `${bundle}: the probe's head-line reading`).toBe(expected.probeLines);
      expect(measured.noteLines, `${bundle}: the note head lines, read independently`).toBe(expected.noteLines);
      expect(notes, `${bundle}: the notes the product reads`).toBe(expected.notes);
      if (expected.probeContinuations !== undefined) {
        expect(measured.probeContinuations, `${bundle}: the research's continuation histogram`).toEqual(
          expected.probeContinuations
        );
      }
      if (expected.noteContinuations !== undefined) {
        expect(measured.noteContinuations, `${bundle}: continuation histogram of the note lines`).toEqual(
          expected.noteContinuations
        );
      }
      if (expected.probeNonNote !== undefined) {
        expect(measured.probeNonNote, `${bundle}: the non-note head lines the probe counted`).toEqual(expected.probeNonNote);
      }
      if (expected.offChannelSequences !== undefined) {
        expect(measured.offChannelSequences, `${bundle}: sequences the 0x90-only filter drops`).toBe(
          expected.offChannelSequences
        );
        expect(measured.offChannelNoteLines, `${bundle}: notes those sequences hold`).toBe(expected.offChannelNoteLines);
      }
    }
  });
  it("reads a real project's own report and meter without moving them", () => {
    const expected: Record<string, { tempo: number; meter: string }> = {
      "Swing!.logicx": { tempo: 115, meter: "4/4" },
      "Colors.logicx": { tempo: 120, meter: "4/4" },
      "ocean eyes.logicx": { tempo: 145, meter: "4/4" },
      "MONTERO.logicx": { tempo: 179, meter: "4/4" },
      "Manzana.logicx": { tempo: 146, meter: "4/4" },
      "Spatial Audio Demo Grid.logicx": { tempo: 120, meter: "4/4" },
    };
    for (const [bundle, want] of Object.entries(expected)) {
      const { projectData, metaData } = read(bundle);
      const imported = fromLogicProject({ projectData, metaData });
      expect(imported.tempoBpm, bundle).toBe(want.tempo);
      expect(imported.timeSignature, bundle).toBe(want.meter);
    }
  });
});
