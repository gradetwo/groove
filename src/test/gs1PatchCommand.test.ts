import { describe, it, expect } from "vitest";
import { setTrackGs1Patch } from "../data/arrangementEdits";
import { setTrackGs1PatchCommand } from "../data/arrangementHistory";
import type { ArrangementV2 } from "../types/arrangementV2";
import { SYNTH_PRESETS, synthPresetById } from "../data/synthPresets.generated";
const track = (over: Record<string, unknown> = {}) =>
  ({ id: "t1", kind: "synth", name: "Lead", instrument: "supersawStack", ...over }) as never;
const arrangement = (tracks: unknown[]) => ({ id: "a1", tracks } as unknown as ArrangementV2);
const codeOf = (a: ArrangementV2) => (a.tracks[0] as { gs1Patch?: string }).gs1Patch;
describe("setTrackGs1Patch", () => {
  it("⭐ writes the share code onto a synth lane", () => {
    const code = synthPresetById("catlead")!.shareCode;
    const next = setTrackGs1Patch(arrangement([track()]), "t1", code);
    expect(codeOf(next)).toBe(code);
  });
  it("⭐ leaves a lane that cannot sound through a patch alone", () => {
    for (const kind of ["drumkit", "sampler"]) {
      const next = setTrackGs1Patch(arrangement([track({ kind })]), "t1", synthPresetById("catlead")!.shareCode);
      expect(codeOf(next), `${kind} is not touched`).toBeUndefined();
    }
    const untouched = setTrackGs1Patch(arrangement([track()]), "nope", synthPresetById("catlead")!.shareCode);
    expect(codeOf(untouched)).toBeUndefined();
  });
  it("⭐ clearing removes the field, because absent is what means 'ask the instrument table'", () => {
    const withPatch = setTrackGs1Patch(arrangement([track()]), "t1", synthPresetById("catlead")!.shareCode);
    const cleared = setTrackGs1Patch(withPatch, "t1", "");
    expect(codeOf(cleared), "not stored as an empty string").toBeUndefined();
    expect("gs1Patch" in (cleared.tracks[0] as object), "the key is gone, not blank").toBe(false);
  });
});
describe("setTrackGs1PatchCommand", () => {
  it("⭐ undoes to the code that was actually there, not to a preset id", () => {
    const before = synthPresetById("vocalah")!.shareCode;
    const after = synthPresetById("bladerunner")!.shareCode;
    const start = setTrackGs1Patch(arrangement([track()]), "t1", before);
    const command = setTrackGs1PatchCommand("t1", before, after);
    const redone = command.redo(start);
    expect(codeOf(redone)).toBe(after);
    expect(codeOf(command.undo(redone))).toBe(before);
  });
  it("⭐ undoing a first-ever choice clears the field rather than restoring an empty code", () => {
    const command = setTrackGs1PatchCommand("t1", "", synthPresetById("dxepiano")!.shareCode);
    const chosen = command.redo(arrangement([track()]));
    expect(codeOf(chosen)).toBe(synthPresetById("dxepiano")!.shareCode);
    expect("gs1Patch" in (command.undo(chosen).tracks[0] as object)).toBe(false);
  });
});
describe("the presets a control can offer", () => {
  it("⭐ every offered preset carries an id, a name for the label, and a category to group by", () => {
    expect(SYNTH_PRESETS.length).toBeGreaterThan(0);
    for (const preset of SYNTH_PRESETS) {
      expect(preset.id.length).toBeGreaterThan(0);
      expect(preset.name.length, `${preset.id} has a label`).toBeGreaterThan(0);
      expect(preset.cat.length, `${preset.id} has a category to group under`).toBeGreaterThan(0);
    }
    expect(new Set(SYNTH_PRESETS.map((preset) => preset.cat)).size).toBeLessThanOrEqual(9);
  });
});
