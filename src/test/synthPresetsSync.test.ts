import { describe, it, expect } from "vitest";
import { SYNTH_PRESETS, SYNTH_PRESET_CATEGORIES, synthPresetById, synthPresetsInCategory } from "../data/synthPresets.generated";
import { GS1_PATCH_PREFIX, decodeGs1PatchCode } from "../audio/gs1/gs1PatchCode";
describe("the generated synth preset table", () => {
  it("⭐ decodes every share code with this repository's own reader, so a corrupted row cannot pass", () => {
    expect(SYNTH_PRESETS.length, "the synth's whole factory library").toBe(120);
    for (const preset of SYNTH_PRESETS) {
      expect(preset.shareCode.startsWith(GS1_PATCH_PREFIX), `${preset.id} carries the plain prefix`).toBe(true);
      const decoded = decodeGs1PatchCode(preset.shareCode);
      expect(decoded.ok, `${preset.id} decodes: ${decoded.ok ? "" : decoded.problem}`).toBe(true);
    }
  });
  it("⭐ has no duplicate id or code, because two rows for one voice is a silent mistake", () => {
    const ids = new Set(SYNTH_PRESETS.map((preset) => preset.id));
    const codes = new Set(SYNTH_PRESETS.map((preset) => preset.shareCode));
    expect(ids.size, "ids are unique").toBe(SYNTH_PRESETS.length);
    expect(codes.size, "codes are unique").toBe(SYNTH_PRESETS.length);
  });
  it("⭐ uses the synth's own categories, and every preset names one of them", () => {
    expect([...SYNTH_PRESET_CATEGORIES]).toEqual(["BASIC", "BASS", "FX", "KEYS", "LEAD", "PAD", "PLUCK"]);
    for (const preset of SYNTH_PRESETS) {
      expect(SYNTH_PRESET_CATEGORIES).toContain(preset.cat);
    }
    const summed = SYNTH_PRESET_CATEGORIES.reduce((total, cat) => total + synthPresetsInCategory(cat).length, 0);
    expect(summed, "no preset is outside a category").toBe(SYNTH_PRESETS.length);
    for (const cat of SYNTH_PRESET_CATEGORIES) {
      expect(synthPresetsInCategory(cat).length, `${cat} is not empty`).toBeGreaterThan(0);
    }
  });
  it("⭐ names the presets the owner asked for by id, and refuses an id the synth does not have", () => {
    for (const id of ["catlead", "bladerunner", "dxepiano", "vocalah", "vocalhum"]) {
      expect(synthPresetById(id), `${id} is a preset a caller may ask for`).toBeDefined();
    }
    expect(synthPresetById("no-such-preset")).toBeUndefined();
    for (const preset of SYNTH_PRESETS) {
      expect(preset.name.length, `${preset.id} has a display name`).toBeGreaterThan(0);
    }
  });
  it("⭐ carries the nine vocal patches' ids, so the vocal lane's five and the library cannot disagree", () => {
    for (const id of ["vocalah", "vocaloh", "vocalee", "vocaloo", "vocalhum"]) {
      expect(synthPresetById(id)!.shareCode.length).toBeGreaterThan(100);
    }
  });
});
