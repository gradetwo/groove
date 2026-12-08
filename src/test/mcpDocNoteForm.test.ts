import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fromLogicProject, LOGIC_TICKS_PER_QUARTER } from "../data/logicToArrangement";
import { buildMetaDataPlist } from "./fixtures/logic_project.mjs";
import { buildLogicProjectDataLines, buildNoteEvent, eventSize, NOTE_FORM } from "./fixtures/logic_note_form.mjs";
import type { LogicLineModelNote } from "./fixtures/logic_note_form.mjs";
const DOC = readFileSync("docs/MCP.md", "utf8");
const MARKER = "<!-- logic-note-form -->";
const CONTINUATIONS = [0, 1, 2, 3, 4, 5];
const NON_NOTE_HEAD_LINES = [0xb0, 0xc0, 0xe0];
const MARKED = new RegExp(
  MARKER +
    "\\s*\\n\\s*>?\\s*`line=(\\d+); sizes=([\\d,]+); note-status=0x([0-9a-f]+)\\.\\.0x([0-9a-f]+); head-line-not-note=([0-9a-fx,]+)`"
);
function notesFor(notes: LogicLineModelNote[]) {
  const project = buildLogicProjectDataLines({ bpm: 120, regions: [{ name: "Doc", notes }] });
  return fromLogicProject({ projectData: project, metaData: buildMetaDataPlist({}) }).parts[0]?.notes ?? [];
}
function readsOneNote(status: number): boolean {
  return notesFor([{ startTicks: 0, pitch: 60, velocity: 100, lengthTicks: 480, continuations: 1, status }]).length === 1;
}
const MEASURED_NOTE_STATUSES = Array.from({ length: 256 }, (_, status) => status).filter(readsOneNote);
describe("docs/MCP.md · the Logic note form, against the reader it describes", () => {
  it("reads a note at every length the document states, and the sizes are the bytes rather than a constant", () => {
    for (const n of CONTINUATIONS) {
      const size = eventSize(n);
      expect(size, `N=${n}: the line model's own size`).toBe(NOTE_FORM.lineSize * (n + 1));
      expect(buildNoteEvent({ pitch: 60, continuations: n }).length, `N=${n}: the bytes written`).toBe(size);
      const notes = notesFor([{ startTicks: 0, pitch: 60 + n, velocity: 100, lengthTicks: 240 * (n + 1), continuations: n }]);
      expect(notes.length, `N=${n}: the reader reads the event`).toBe(1);
      expect(notes[0]).toMatchObject({ pitch: 60 + n, velocity: 100 });
      expect(notes[0]!.lengthBeats, `N=${n}: the length`).toBe(n === 0 ? 0 : (240 * (n + 1)) / LOGIC_TICKS_PER_QUARTER);
    }
    expect(NOTE_FORM.lineSize).toBe(16);
  });
  it("derives the note statuses and the non-note head lines from the reader, not from the document", () => {
    expect(MEASURED_NOTE_STATUSES).toHaveLength(16);
    expect(MEASURED_NOTE_STATUSES[0]).toBe(0x90);
    expect(MEASURED_NOTE_STATUSES[MEASURED_NOTE_STATUSES.length - 1]).toBe(0x9f);
    for (const status of NON_NOTE_HEAD_LINES) {
      expect(buildNoteEvent({ pitch: 60, continuations: 1, status })[7]! & 0x80, `0x${status.toString(16)} is a head line`).toBe(0);
      expect(readsOneNote(status), `0x${status.toString(16)} is not a note`).toBe(false);
    }
  });
  it("⭐ pins the sentence docs/MCP.md carries to the form this reader implements", () => {
    const marked = MARKED.exec(DOC);
    expect(marked, `docs/MCP.md no longer carries the \`${MARKER}\` marker`).not.toBeNull();
    const [, line, sizes, low, high, headLines] = marked!;
    expect(Number(line)).toBe(NOTE_FORM.lineSize);
    expect(sizes!.split(",").map(Number)).toEqual(CONTINUATIONS.map((n) => eventSize(n)));
    expect([parseInt(low!, 16), parseInt(high!, 16)]).toEqual([MEASURED_NOTE_STATUSES[0], MEASURED_NOTE_STATUSES[MEASURED_NOTE_STATUSES.length - 1]]);
    expect(headLines!.split(",").map((value) => parseInt(value, 16))).toEqual(NON_NOTE_HEAD_LINES);
    const bullet = /\* \*\*音符\*\*：([\s\S]*?)<!-- logic-note-form -->/.exec(DOC);
    expect(bullet, "docs/MCP.md has no `* **音符**：` bullet above the marker").not.toBeNull();
    const prose = bullet![1]!;
    expect(prose, "docs/MCP.md 又把音符写回定长 32 字节事件").not.toMatch(/每个音符是\s*\*{0,2}32 字节/);
    expect(prose).toContain("16 字节行");
    expect(prose).toMatch(/继续前一个事件/);
    expect(prose).toMatch(/16 × \(N \+ 1\)/);
    expect(prose).toContain("+12");
    expect(prose).toMatch(/只在存在续行时才读/);
    expect(prose).toMatch(/头行\s*≠\s*音符/);
    expect(prose).toMatch(/未核实/);
    expect(prose).toContain("jonkubis/logicproformatwriter");
    expect(prose).toContain("不声称");
  });
});
