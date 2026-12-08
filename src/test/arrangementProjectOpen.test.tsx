import { describe, it, expect, beforeEach } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import "fake-indexeddb/auto";
import { IDBFactory as FakeIDBFactory } from "fake-indexeddb";
import { getAllArrangementProjects, getArrangementProject, getSavedArrangementProject, saveArrangementProject } from "../features/sequencer/projectDb";
import { listArrangementProjects, openArrangementProject, removeArrangementProject, renameArrangementProject, useArrangementV2Project } from "../features/arrangement/arrangementStore";
import { createArrangementFromTemplate } from "../data/arrangementEdits";
import type { ArrangementV2 } from "../types/arrangementV2";
import { parseUrlToRoute, formatRouteToUrl } from "../app/router";
function arrangementWith(bpm: number): ArrangementV2 {
  return { ...createArrangementFromTemplate("new", "drums-bass"), bpm, bars: 8 };
}
describe("arrangement projects as listable, openable, renamable projects (G1)", () => {
  beforeEach(() => {
    localStorage.clear();
    globalThis.indexedDB = new FakeIDBFactory() as unknown as IDBFactory;
  });
  it("lists the stored arrangements — the call that had no production caller at all", async () => {
    expect(await listArrangementProjects()).toEqual([]);
    await saveArrangementProject({ name: "Gap Probe One", arrangement: arrangementWith(128) });
    await saveArrangementProject({ name: "Gap Probe Two", arrangement: arrangementWith(140), fresh: true });
    const listed = await listArrangementProjects();
    expect(listed.map((r) => r.name).sort()).toEqual(["Gap Probe One", "Gap Probe Two"]);
  });
  it("reads back the project the caller named, not the most recent one", async () => {
    const first = await saveArrangementProject({ name: "First", arrangement: arrangementWith(120) });
    await saveArrangementProject({ name: "Second", arrangement: arrangementWith(145), fresh: true });
    const read = await openArrangementProject(first.id);
    expect(read?.id).toBe(first.id);
    expect(read?.name).toBe("First");
    expect(read?.arrangement.bpm).toBe(120);
  });
  it("⭐⭐ the hook loads the arrangement the route named, not the last one opened", async () => {
    const first = await saveArrangementProject({ name: "Named Project", arrangement: arrangementWith(96) });
    await saveArrangementProject({ name: "Most Recent", arrangement: arrangementWith(160), fresh: true });
    const { result } = renderHook(() => useArrangementV2Project({ projectId: first.id }));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.project?.id).toBe(first.id);
    expect(result.current.project?.name).toBe("Named Project");
    expect(result.current.project?.arrangement.bpm).toBe(96);
    expect(getSavedArrangementProject()?.id).toBe(first.id);
  });
  it("opens nothing when the id names no stored project", async () => {
    const { result } = renderHook(() => useArrangementV2Project({ projectId: "proj_does_not_exist" }));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.project).toBeNull();
  });
  it("renames a project without moving the app's pointer to it", async () => {
    const named = await saveArrangementProject({ name: "Before", arrangement: arrangementWith(110) });
    const other = await saveArrangementProject({ name: "Other", arrangement: arrangementWith(110), fresh: true });
    expect(getSavedArrangementProject()?.id).toBe(other.id);
    await renameArrangementProject(named.id, "After");
    const stored = await getArrangementProject(named.id);
    expect(stored?.name).toBe("After");
    expect(stored?.id).toBe(named.id);
    expect(stored?.createdAt).toBe(named.createdAt);
    expect(getSavedArrangementProject()?.id).toBe(other.id);
  });
  it("removes one project and leaves the other, pointer included", async () => {
    const doomed = await saveArrangementProject({ name: "Doomed", arrangement: arrangementWith(100) });
    const keeper = await saveArrangementProject({ name: "Keeper", arrangement: arrangementWith(100), fresh: true });
    expect(getSavedArrangementProject()?.id).toBe(keeper.id);
    await removeArrangementProject(doomed.id);
    expect((await getAllArrangementProjects()).map((r) => r.id)).toEqual([keeper.id]);
    expect(getSavedArrangementProject()?.id).toBe(keeper.id);
    await removeArrangementProject(keeper.id);
    expect(await getAllArrangementProjects()).toEqual([]);
    expect(getSavedArrangementProject()).toBeNull();
  });
  it("still keeps the two stores apart, so the studio's list is unchanged", async () => {
    await saveArrangementProject({ name: "An Arrangement", arrangement: arrangementWith(128) });
    expect(await listArrangementProjects()).toHaveLength(1);
  });
});
describe("the arrangement project id is sayable in a URL (G1)", () => {
  it("parses /new?project=<id> back to the project route plus the id", () => {
    const route = parseUrlToRoute("/new", "?project=proj_abc_123", "");
    expect(route.newProject).toBe(true);
    expect(route.arrangementId).toBe("proj_abc_123");
    expect(route.genreId).toBeUndefined();
  });
  it("leaves /new without a project exactly as it was", () => {
    const route = parseUrlToRoute("/new", "", "");
    expect(route.newProject).toBe(true);
    expect(route.arrangementId).toBeUndefined();
  });
  it("serialises the id back into the URL", () => {
    expect(formatRouteToUrl({ tab: "studio", newProject: true, arrangementId: "proj_abc_123" })).toBe("/new?project=proj_abc_123");
  });
});
