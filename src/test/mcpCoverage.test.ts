import { registrySource } from "./helpers/registrySource";
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { TOOLS } from "../../mcp/registry";
const OPERATION = /^(add|set|remove|rename|change|toggle|select|assign|create)/;
const EXPOSED: Record<string, string> = {
  createArrangement: "create_arrangement",
  createArrangementFromTemplate: "create_arrangement",
  addTrack: "add_arrangement_track",
  removeTrack: "remove_arrangement_track",
  changeTrackKind: "set_arrangement_track_kind",
  renameTrack: "rename_arrangement_track",
  setTrackFlag: "set_arrangement_track_flag",
  setTrackParent: "set_arrangement_track_parent",
  setCollapsed: "set_arrangement_track_collapsed",
  setTrackSample: "set_arrangement_track_asset",
  setTrackInstrument: "set_arrangement_track_preset",
  setTrackGs1Patch: "apply_gs1_patch",
  setTrackSteps: "set_arrangement_track_steps",
  addTrackNote: "add_arrangement_note",
  addTrackNotes: "add_arrangement_notes",
  removeTrackNote: "remove_arrangement_note",
  moveTrackNote: "move_arrangement_note",
  setTrackNoteLength: "set_arrangement_note_length",
  setTrackGain: "set_arrangement_track_gain",
  setTrackAutomation: "set_arrangement_track_automation",
  setTrackRegion: "set_arrangement_region",
  setArrangementBars: "set_arrangement_bars",
  setArrangementTempo: "set_arrangement_tempo",
  setArrangementTempoMap: "set_arrangement_tempo_map",
  setArrangementTimeSignature: "set_arrangement_time_signature",
  setTrackPan: "set_arrangement_track_pan",
  setTrackSends: "set_arrangement_track_sends",
  setTrackInsert: "set_arrangement_track_insert",
  setTrackNoteSyllable: "set_arrangement_vocal_melody",
  setTrackNoteVelocity: "set_arrangement_note_velocity",
  addTake: "add_arrangement_take",
  selectTrackTake: "select_arrangement_take",
  assignTakeToRange: "assign_arrangement_take_range",
};
const EXCLUDED: Record<string, string> = {
  toggleStep: "`set_arrangement_track_steps` writes a whole pattern in one call; a toggle would be a second way to say the same thing, and the two would drift",
  duplicateNotesByDelta:
    "a region edit driven by a drag, and the protocol reaches the same notes one at a time through add_arrangement_note and move_arrangement_note",
  removeNotesWithinRect:
    "the deletion half of that region edit, and remove_arrangement_note removes one note, which is what a protocol caller asks for",
  legatoNotesInRect:
    "a note-length edit driven by a selection, and the protocol sets one length at a time through set_arrangement_note_length",
  resetTrackIdsForTests: "a test seam rather than an operation — it exists so a criterion can predict an id",
};
function everyExport(): string[] {
  const source = readFileSync("src/data/arrangementEdits.ts", "utf8");
  return [...source.matchAll(/^export function ([A-Za-z0-9_]+)\(/gm)].map((match) => match[1]!).sort();
}
function operationsInSource(): string[] {
  return everyExport().filter((name) => OPERATION.test(name));
}
describe("the arrangement surface covers the arrangement layer", () => {
  it("exposes every operation that changes the model, or says why not", () => {
    const uncovered = operationsInSource().filter((name) => !(name in EXPOSED) && !(name in EXCLUDED));
    expect(
      uncovered,
      `these operations change the arrangement and no MCP tool reaches them — add one, or add them to EXCLUDED with a reason: ${uncovered.join(", ")}`
    ).toEqual([]);
  });
  it("names a tool that exists, so the map cannot rot in the other direction", () => {
    const names = new Set(TOOLS.map((tool) => tool.name));
    const missing = Object.entries(EXPOSED)
      .filter(([, tool]) => !names.has(tool))
      .map(([operation, tool]) => `${operation} → ${tool}`);
    expect(missing, `these mappings name tools that are not registered: ${missing.join(", ")}`).toEqual([]);
  });
  it("does not keep an exclusion for an operation that is gone", () => {
    const operations = new Set(everyExport());
    const stale = [...Object.keys(EXPOSED), ...Object.keys(EXCLUDED)].filter((name) => !operations.has(name));
    expect(stale, `these are no longer exported by the arrangement layer: ${stale.join(", ")}`).toEqual([]);
  });
  it("keeps MCP first for anything added later, which is what the operation verb marks", () => {
    for (const name of operationsInSource()) {
      if (name in EXCLUDED) expect(EXCLUDED[name]!.length, `${name} needs a real reason`).toBeGreaterThan(30);
    }
  });
});
describe("MCP · the operations written for MCP reach a tool", () => {
  it("names every exported operation from a tool handler, or says why not", () => {
    const module = readFileSync("mcp/arrangement.ts", "utf8");
    const registry = registrySource();
    const exported = [...module.matchAll(/^export function (\w+)/gm)].map((match) => match[1]!);
    const NOT_A_TOOL = new Set(["clearMcpArrangements", "edit", "flattenMcpArrangement", "notesInBarRange", "summariseArrangement", "requireArrangement", "arrangementFromArgs"]);
    const unreachable = exported.filter((name) => !NOT_A_TOOL.has(name) && !registry.includes(`${name}(`));
    expect(unreachable, `these operations exist but no tool calls them: ${unreachable.join(", ")}`).toEqual([]);
  });
});
