import "fake-indexeddb/auto";
import { IDBFactory as FakeIDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it } from "vitest";
import { loadUserPresets, updateUserPresets, writeUserPresets } from "../features/arrangement/userPresetStore";
import { saveUserPreset, renameUserPreset, type UserPreset } from "../data/userPresets";
import { synthPresetById } from "../data/synthPresets.generated";
const CODE = synthPresetById("supersaw")!.shareCode;
const row = (over: Partial<UserPreset> = {}): UserPreset => ({ id: "user-a-1", name: "A", cat: "LEAD", shareCode: CODE, savedAt: "2026-10-15T10:00:00.000Z", ...over });
beforeEach(() => {
  (globalThis as { indexedDB: IDBFactory }).indexedDB = new FakeIDBFactory() as unknown as IDBFactory;
});
describe("the device preset store", () => {
  it("⭐ creates its store through the app's own open path, so a device at version 2 upgrades rather than silently lacking it", async () => {
    expect(await loadUserPresets()).toEqual([]);
  });
  it("⭐ round-trips a list, newest last", async () => {
    await writeUserPresets([row({ savedAt: "2026-10-15T12:00:00.000Z" }), row({ id: "user-a-2", savedAt: "2026-10-15T10:00:00.000Z" })]);
    expect((await loadUserPresets()).map((preset) => preset.id)).toEqual(["user-a-2", "user-a-1"]);
  });
  it("⭐ holds exactly the list it was given, so a delete cannot leave a row behind", async () => {
    await writeUserPresets([row(), row({ id: "user-b-2" })]);
    await writeUserPresets([row({ id: "user-b-2" })]);
    expect((await loadUserPresets()).map((preset) => preset.id), "removed from storage, not just from a screen").toEqual(["user-b-2"]);
  });
  it("⭐ applies an edit against the live list, not a snapshot taken when a screen rendered", async () => {
    await writeUserPresets([row()]);
    const saved = await updateUserPresets((current) => saveUserPreset(current, { name: "Second", shareCode: CODE, savedAt: "2026-10-15T11:00:00.000Z" }));
    expect(saved.presets).toHaveLength(2);
    const renamed = await updateUserPresets((current) => ({ presets: renameUserPreset(current, "user-a-1", "Renamed") }));
    expect(renamed.presets).toHaveLength(2);
    expect((await loadUserPresets()).map((preset) => preset.name).sort()).toEqual(["Renamed", "Second"]);
  });
  it("⭐ reports a refusal without writing, so a blank name cannot empty the library", async () => {
    await writeUserPresets([row()]);
    const refused = await updateUserPresets((current) => saveUserPreset(current, { name: "  ", shareCode: CODE }));
    expect(refused.problem).toMatch(/name/);
    expect(refused.presets, "the refusal hands back what is stored").toHaveLength(1);
    expect(await loadUserPresets(), "and writes nothing").toHaveLength(1);
  });
});
