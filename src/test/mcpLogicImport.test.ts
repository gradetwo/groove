import { beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { clearMcpArrangements, createMcpArrangement, importMcpLogicProject, importMcpMidi, importMcpMusicXml } from "../../mcp/arrangement";
import { resetTrackIdsForTests } from "../data/arrangementEdits";
import { buildLogicProjectData, buildMetaDataPlist } from "./fixtures/logic_project.mjs";
beforeEach(() => {
  clearMcpArrangements();
  resetTrackIdsForTests();
});
function logicArgs(overrides: { audio?: boolean } = {}) {
  const project = buildLogicProjectData({
    bpm: 120,
    timeSignature: { numerator: 4, denominator: 4 },
    regions: [
      { name: "Piano", notes: [{ startTicks: 0, pitch: 60, velocity: 100, lengthTicks: 480 }, { startTicks: 960, pitch: 64, velocity: 90, lengthTicks: 240 }] },
      { name: "Bass", notes: [{ startTicks: 0, pitch: 36, velocity: 110, lengthTicks: 960 }] },
      ...(overrides.audio === true ? [{ name: "Vocal", notes: [], audioName: "vocal.aif" }] : []),
    ],
  });
  return { projectDataBase64: Buffer.from(project).toString("base64"), metaDataBase64: Buffer.from(buildMetaDataPlist({ bpm: 120, numerator: 4, denominator: 4 })).toString("base64") };
}
describe("MCP · importing a Logic project", () => {
  it("adds a track per region, with the notes attached to the tracks it named", () => {
    const { arrangementId } = createMcpArrangement({ blankKind: "synth" });
    const result = importMcpLogicProject(arrangementId, logicArgs().projectDataBase64, logicArgs().metaDataBase64, { partIndex: "all" });
    expect(result.trackIds).toHaveLength(2);
    expect(result.notes).toBe(3);
    const [piano, bass] = result.trackIds!.map((id) => result.summary.tracks.find((track) => track.id === id)!);
    expect(piano!.name).toBe("Piano");
    expect(piano!.notes.map((note) => note.pitch)).toEqual([60, 64]);
    expect(bass!.notes.map((note) => note.pitch)).toEqual([36]);
    expect(result.tempoBpm).toBe(120);
    expect(result.timeSignature).toBe("4/4");
  });
  it("takes one part by default and refuses a part that is not there, naming how many there are", () => {
    const { arrangementId } = createMcpArrangement({ blankKind: "synth" });
    const args = logicArgs();
    const first = importMcpLogicProject(arrangementId, args.projectDataBase64, args.metaDataBase64);
    expect(first.trackIds).toHaveLength(1);
    expect(first.summary.tracks.find((track) => track.id === first.trackIds![0])!.name).toBe("Piano");
    expect(() => importMcpLogicProject(arrangementId, args.projectDataBase64, args.metaDataBase64, { partIndex: 9 })).toThrow(/2 part\(s\), so there is no part 9/);
  });
  it("carries the problems through to the caller, audio tracks and all", () => {
    const { arrangementId } = createMcpArrangement({ blankKind: "synth" });
    const args = logicArgs({ audio: true });
    const result = importMcpLogicProject(arrangementId, args.projectDataBase64, args.metaDataBase64, { partIndex: "all" });
    const audio = (result.problems ?? []).find((problem) => problem.includes("audio region reference"));
    expect(audio, (result.problems ?? []).join(" | ")).toBeDefined();
    expect(audio).toContain("no audio track kind");
    expect(result.notes).toBe(3);
  });
  it("refuses empty base64 with a sentence rather than importing nothing", () => {
    const { arrangementId } = createMcpArrangement({ blankKind: "synth" });
    expect(() => importMcpLogicProject(arrangementId, "", logicArgs().metaDataBase64)).toThrow(/projectDataBase64/);
  });
  it("⛔ writes notes down **one** road: through `addImportedParts`, like MusicXML and MIDI", () => {
    const source = readFileSync("mcp/arrangement.ts", "utf8");
    const definitions = [...source.matchAll(/^function addImportedParts\s*\(/gm)];
    expect(definitions, "addImportedParts is defined once").toHaveLength(1);
    const calls = [...source.matchAll(/(?<!function )addImportedParts\(/g)];
    expect(calls.length, `addImportedParts is called by exactly the three importers, found ${calls.length - 1}`).toBe(4);
    for (const producer of ["importMcpMusicXml(", "importMcpMidi(", "importMcpLogicProject("]) {
      const body = functionBody(source, `export function ${producer}`);
      expect(body, `${producer} must reach addImportedParts`).toContain("addImportedParts(");
      expect(body, `${producer} must not write notes down its own road`).not.toContain("edit(");
      expect(body, `${producer} must not hand-write notesByTrack`).not.toContain("notesByTrack");
    }
  });
  it("shares the empty-part rule with the other imports rather than inventing one", () => {
    const { arrangementId } = createMcpArrangement({ blankKind: "synth" });
    const args = logicArgs();
    const result = importMcpLogicProject(arrangementId, args.projectDataBase64, args.metaDataBase64, { partIndex: "all" });
    expect(result.trackIds).toHaveLength(2);
    expect(result.summary.tracks).toHaveLength(3);
    expect(result.summary.tracks.map((track) => track.name)).toEqual(["Synth", "Piano", "Bass"]);
  });
  it("takes the same `partIndex` union the MusicXML and MIDI tools take", () => {
    const { arrangementId } = createMcpArrangement({ blankKind: "synth" });
    const args = logicArgs();
    expect(importMcpLogicProject(arrangementId, args.projectDataBase64, args.metaDataBase64, { partIndex: 0 }).trackIds).toHaveLength(1);
    const all = importMcpLogicProject(arrangementId, args.projectDataBase64, args.metaDataBase64, { partIndex: "all" });
    expect(all.trackIds).toHaveLength(2);
  });
  it("sits beside the other two imports without disturbing them", () => {
    const { arrangementId } = createMcpArrangement({ blankKind: "synth" });
    const args = logicArgs();
    importMcpLogicProject(arrangementId, args.projectDataBase64, args.metaDataBase64, { partIndex: "all" });
    const xml = `<?xml version="1.0"?><score-partwise version="4.0">
      <part-list><score-part id="P1"><part-name>Lead</part-name></score-part></part-list>
      <part id="P1"><measure number="1"><attributes><divisions>1</divisions></attributes><note><pitch><step>C</step><octave>5</octave></pitch><duration>1</duration></note></measure></part>
    </score-partwise>`;
    const result = importMcpMusicXml(arrangementId, xml, { partIndex: "all" });
    expect(result.summary.tracks.map((track) => track.name)).toEqual(expect.arrayContaining(["Piano", "Bass", "Lead"]));
    expect(typeof importMcpMidi).toBe("function");
  });
});
function functionBody(source: string, declaration: string): string {
  const start = source.indexOf(declaration);
  if (start < 0) throw new Error(`${declaration} is not in the file`);
  const openParen = source.indexOf("(", start);
  if (openParen < 0) throw new Error(`${declaration} has no parameter list`);
  const afterParams = matchDelimiter(source, openParen, "(", ")");
  const firstStatement = /\b(?:const|let|var|return|if|for|await|try)\b/.exec(source.slice(afterParams));
  if (firstStatement === null) throw new Error(`${declaration} has no statement`);
  const openBrace = source.lastIndexOf("{", afterParams + firstStatement.index);
  if (openBrace < 0) throw new Error(`${declaration} has no body`);
  return source.slice(start, matchDelimiter(source, openBrace, "{", "}") + 1);
}
function matchDelimiter(source: string, from: number, open: string, close: string): number {
  let depth = 0;
  let quote: string | null = null;
  for (let index = from; index < source.length; index += 1) {
    const character = source[index]!;
    if (quote !== null) {
      if (character === "\\") index += 1;
      else if (character === quote) quote = null;
      continue;
    }
    if (character === '"' || character === "'" || character === "`") {
      quote = character;
      continue;
    }
    if (character === "/" && source[index + 1] === "/") {
      const end = source.indexOf("\n", index);
      index = end < 0 ? source.length : end;
      continue;
    }
    if (character === "/" && source[index + 1] === "*") {
      const end = source.indexOf("*/", index);
      index = end < 0 ? source.length : end + 1;
      continue;
    }
    if (character === open) depth += 1;
    else if (character === close) {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  throw new Error(`the ${open} at ${from} never closes`);
}
