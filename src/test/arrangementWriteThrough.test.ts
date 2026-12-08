import { describe, it, expect, beforeEach } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import "fake-indexeddb/auto";
import { IDBFactory as FakeIDBFactory } from "fake-indexeddb";
import { getArrangementProject, openProjectsDb, saveArrangementProject } from "../features/sequencer/projectDb";
import { useArrangementV2Project } from "../features/arrangement/arrangementStore";
import { createArrangementFromTemplate } from "../data/arrangementEdits";
import type { ArrangementV2 } from "../types/arrangementV2";
function arrangementWith(bpm: number): ArrangementV2 {
  return { ...createArrangementFromTemplate("new", "drums-bass"), bpm, bars: 8 };
}
function spyOnPuts() {
  const original = IDBObjectStore.prototype.put;
  const issued: Array<{ store: string; id: string | null }> = [];
  IDBObjectStore.prototype.put = function patched(this: IDBObjectStore, ...args: unknown[]) {
    const value = args[0] as { id?: string } | undefined;
    issued.push({ store: this.name, id: value?.id ?? null });
    return original.apply(this, args as [unknown]);
  };
  return {
    issued,
    restore: () => {
      IDBObjectStore.prototype.put = original;
    },
  };
}
describe("R2 · the arrangement write is issued in the caller's task", () => {
  beforeEach(() => {
    localStorage.clear();
    globalThis.indexedDB = new FakeIDBFactory() as unknown as IDBFactory;
  });
  it("⭐ the save requests the store.put before its promise settles — no timer, no async open in between", async () => {
    await openProjectsDb();
    const spy = spyOnPuts();
    try {
      const pending = saveArrangementProject({ name: "Write Through", arrangement: arrangementWith(131) });
      expect(spy.issued.map((entry) => entry.store)).toEqual(["arrangements_v2"]);
      const saved = await pending;
      expect(spy.issued).toHaveLength(1);
      expect((await getArrangementProject(saved.id))?.arrangement.bpm).toBe(131);
    } finally {
      spy.restore();
    }
  });
  it("⭐ a reported edit reaches the store in the report's own task, not after the delay the old hook scheduled", async () => {
    const { result } = renderHook(() => useArrangementV2Project());
    await waitFor(() => expect(result.current.loading).toBe(false), { timeout: 5000 });
    act(() => {
      result.current.create("Reported Project", arrangementWith(120));
    });
    await waitFor(() => expect(result.current.project?.id ?? "").not.toBe(""), { timeout: 5000 });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    const spy = spyOnPuts();
    try {
      act(() => {
        result.current.report(arrangementWith(137));
      });
      expect(spy.issued.map((entry) => entry.store)).toEqual(["arrangements_v2"]);
      const projectId = result.current.project?.id ?? "";
      await waitFor(async () => expect((await getArrangementProject(projectId))?.arrangement.bpm).toBe(137), { timeout: 5000 });
    } finally {
      spy.restore();
    }
  });
});
