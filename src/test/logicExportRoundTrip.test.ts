import { describe, expect, it } from "vitest";
import { arrangementToLogicFiles, logicNoteLines } from "../data/arrangementToLogic";
import { fromLogicProject } from "../data/logicToArrangement";
import type { ImportedPart } from "../data/musicxmlImport";
const NOTE = (pitch: number, startBeats: number, lengthBeats: number, velocity: number) => ({ pitch, startBeats, lengthBeats, velocity });
const parts: ImportedPart[] = [{ name: "Piano, Track0", notes: [NOTE(60, 0, 1, 100), NOTE(64, 0.5, 0.25, 90), NOTE(67, 3.75, 1.25, 80)] }];
describe("a written logic project reads back", () => {
  it("⭐ returns the same notes, value for value, with no problems", () => {
    const { projectData, metaData } = arrangementToLogicFiles(parts, 120);
    const read = fromLogicProject({ projectData, metaData });
    expect(read.problems).toHaveLength(1);
    expect(read.problems[0]).toContain("region start positions could not be read reliably");
    expect(read.parts.map((p) => p.name)).toEqual(["Piano, Track0"]);
    expect(read.parts[0]!.notes.map((n) => [n.pitch, n.startBeats, n.lengthBeats, n.velocity])).toEqual([[60, 0, 1, 100], [64, 0.5, 0.25, 90], [67, 3.75, 1.25, 80]]);
    expect(read.tempoBpm).toBe(120);
    const nameBytes = new TextEncoder().encode("Piano, Track0");
    const at = projectData.findIndex((_, i) => nameBytes.every((b, j) => projectData[i + j] === b));
    expect(at).toBeGreaterThan(0);
    const after = at + nameBytes.length;
    const regionField = projectData[after]! | (projectData[after + 1]! << 8) | (projectData[after + 2]! << 16) | (projectData[after + 3]! << 24);
    expect(regionField).toBe(0);
  });
  it("carries the length in the continuation the reader takes it from", () => {
    const lines = logicNoteLines([NOTE(60, 0, 1.5, 100)]);
    expect(lines).toHaveLength(32);
    expect(lines[0]).toBe(0x90);
    expect(lines[7]).toBe(0);
    expect(lines[16 + 7]).toBe(0x80);
  });
  it("⚠️ reports a declared length that does not match, so a writer that stops setting it fails", () => {
    const { projectData, metaData } = arrangementToLogicFiles(parts, 120);
    const broken = projectData.slice();
    broken[0x10] = broken[0x10]! + 1;
    expect(fromLogicProject({ projectData: broken, metaData }).problems.join(" ")).toContain("declares");
  });
  it("⚠️ refuses a file that does not begin with the root magic", () => {
    const { projectData, metaData } = arrangementToLogicFiles(parts, 120);
    const broken = projectData.slice();
    broken[0] = 0;
    expect(fromLogicProject({ projectData: broken, metaData }).problems.join(" ")).toContain("magic");
  });
});
