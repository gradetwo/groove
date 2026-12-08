import { describe, it, expect } from "vitest";
import { USER_PRESET_CATEGORY, deleteUserPreset, exportUserPreset, findUserPreset, importUserPreset, renameUserPreset, saveUserPreset, type UserPreset } from "../data/userPresets";
import { synthPresetById } from "../data/synthPresets.generated";
const CODE = synthPresetById("supersaw")!.shareCode;
const ok = (result: ReturnType<typeof saveUserPreset>): { presets: UserPreset[]; saved: UserPreset } => {
  if ("problem" in result) throw new Error(`expected a save, got: ${result.problem}`);
  return result;
};
describe("saveUserPreset", () => {
  it("⭐ keeps the name, the code and the category a person filed it under", () => {
    const { presets, saved } = ok(saveUserPreset([], { name: "我的超级锯齿", cat: "LEAD", shareCode: CODE, savedAt: "2026-10-15T10:00:00.000Z" }));
    expect(presets).toHaveLength(1);
    expect(saved.name).toBe("我的超级锯齿");
    expect(saved.cat).toBe("LEAD");
    expect(saved.shareCode).toBe(CODE);
    expect(saved.savedAt).toBe("2026-10-15T10:00:00.000Z");
    expect(ok(saveUserPreset([], { name: "x", shareCode: CODE })).saved.cat).toBe(USER_PRESET_CATEGORY);
  });
  it("⭐ refuses a code that could never be a share code, naming the format", () => {
    const result = saveUserPreset([], { name: "broken", shareCode: "gs1.2.not-a-patch" });
    expect("problem" in result && result.problem).toMatch(/gs1\.1\./);
    const unnamed = saveUserPreset([], { name: "   ", shareCode: CODE });
    expect("problem" in unnamed && unnamed.problem).toMatch(/name/);
  });
  it("⭐ derives the id from the name and the time, and suffixes rather than overwriting", () => {
    const at = "2026-10-15T10:00:00.000Z";
    const first = ok(saveUserPreset([], { name: "Super Saw", shareCode: CODE, savedAt: at }));
    const second = ok(saveUserPreset(first.presets, { name: "Super Saw", shareCode: CODE, savedAt: at }));
    expect(second.presets).toHaveLength(2);
    expect(second.saved.id).not.toBe(first.saved.id);
    expect(first.saved.id).toMatch(/^user-super-saw-20261015100000$/);
    expect(ok(saveUserPreset([], { name: "Super Saw", shareCode: CODE, savedAt: at })).saved.id).toBe(first.saved.id);
  });
});
describe("rename, delete and find", () => {
  const base = ok(saveUserPreset([], { name: "First", shareCode: CODE, savedAt: "2026-10-15T10:00:00.000Z" }));
  it("⭐ renames by id, so two presets sharing a name are still addressable", () => {
    const twin = ok(saveUserPreset(base.presets, { name: "First", shareCode: CODE, savedAt: "2026-10-15T10:00:01.000Z" }));
    const renamed = renameUserPreset(twin.presets, twin.saved.id, "Second");
    expect(renamed.map((preset) => preset.name)).toEqual(["First", "Second"]);
    expect(renameUserPreset(renamed, twin.saved.id, "  ").map((p) => p.name)).toEqual(["First", "Second"]);
  });
  it("⭐ deletes by id and ignores an unknown one, so a double delete is not an error", () => {
    expect(deleteUserPreset(base.presets, base.saved.id)).toHaveLength(0);
    expect(deleteUserPreset(base.presets, "user-nope-1")).toHaveLength(1);
  });
  it("⭐ finds by id or by the name a person reads off the screen", () => {
    expect(findUserPreset(base.presets, base.saved.id)?.name).toBe("First");
    expect(findUserPreset(base.presets, "First")?.name).toBe("First");
    expect(findUserPreset(base.presets, "Third")).toBeUndefined();
  });
});
describe("export and import", () => {
  it("⭐ exports the base code, and says how much the overrides carried", () => {
    const plain = ok(saveUserPreset([], { name: "Plain", shareCode: CODE })).saved;
    expect(exportUserPreset(plain)).toEqual({ shareCode: CODE, overridesOmitted: 0 });
    const shaped: UserPreset = { ...plain, overrides: { parameters: [{ id: 14, value: 0.5 }], routes: [{ source: 1, target: 2, amount: 0.3 }] } as never };
    const out = exportUserPreset(shaped);
    expect(out.shareCode).toBe(CODE);
    expect(out.overridesOmitted, "the caller can tell the recipient what did not travel").toBe(2);
  });
  it("⭐ imports a share code as a new preset, and refuses a malformed one", () => {
    const imported = importUserPreset([], { shareCode: ` ${CODE} `, name: "From a friend" });
    expect("problem" in imported).toBe(false);
    if ("problem" in imported) return;
    expect(imported.saved.shareCode).toBe(CODE);
    const bad = importUserPreset([], { shareCode: "hello", name: "From nowhere" });
    expect("problem" in bad && bad.problem).toMatch(/gs1\.1\./);
  });
});
