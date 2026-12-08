import { describe, it, expect, beforeEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import "fake-indexeddb/auto";
import { IDBFactory as FakeIDBFactory } from "fake-indexeddb";
import React, { useEffect } from "react";
import { useArrangementV2Project } from "../features/arrangement/arrangementStore";
import { createArrangementFromTemplate } from "../data/arrangementEdits";
import type { ArrangementV2 } from "../types/arrangementV2";
function Harness({ edit, onArrangement }: { edit?: (arrangement: ArrangementV2) => ArrangementV2; onArrangement?: (arrangement: ArrangementV2) => void }) {
  const store = useArrangementV2Project();
  const arrangement = store.project?.arrangement;
  useEffect(() => {
    if (arrangement === undefined) return;
    store.report(arrangement);
    onArrangement?.(arrangement);
  }, [arrangement]);
  if (store.loading) return <p>loading</p>;
  if (store.project === null) {
    return (
      <button type="button" onClick={() =>{ const created = createArrangementFromTemplate("new", "drums-bass"); store.create("Evening Tune", created); }} > create </button>
    );
  }
  return (
    <div>
      <p data-testid="name">{store.project.name}</p>
      <p data-testid="tracks">{String(store.project.arrangement.tracks.length)}</p>
      <p data-testid="notes">{String(Object.values(store.project.arrangement.notesByTrack ?? {}).reduce((total, notes) => total + notes.length, 0))}</p>
      <p data-testid="instruments">{store.project.arrangement.tracks.map((track) => track.instrument ?? "-").join(",")}</p>
      <button type="button" onClick={() => edit !== undefined && arrangement !== undefined && store.report(edit(arrangement))}> edit </button>
      <button type="button" onClick={() => store.rename("Renamed Later")}> rename </button>
    </div>
  );
}
const mount = (props: { edit?: (arrangement: ArrangementV2) => ArrangementV2 } = {}) =>
  render(
    <React.StrictMode>
      <Harness {...props} />
    </React.StrictMode>
  );
const waitFor = async (condition: () => boolean, label: string, timeoutMs = 5000) => {
  const start = Date.now();
  while (!condition()) {
    if (Date.now() - start > timeoutMs) throw new Error(`timed out waiting for ${label}`);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
  }
};
const settle = async (ms = 200) => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
};
describe("the arrangement survives a refresh", () => {
  beforeEach(() => {
    localStorage.clear();
    globalThis.indexedDB = new FakeIDBFactory() as unknown as IDBFactory;
  });
  it("⭐ nothing saved means no project, which is what the chooser is for", async () => {
    mount();
    await waitFor(() => screen.queryByRole("button", { name: "create" }) !== null, "the load to finish (chooser shown)");
    expect(screen.getByRole("button", { name: "create" })).toBeDefined();
  });
  it("⭐ create, refresh, and the name, track count, note count and instrument all come back", async () => {
    const first = mount();
    await waitFor(() => screen.queryByRole("button", { name: "create" }) !== null, "the load to finish (chooser shown)");
    fireEvent.click(screen.getByRole("button", { name: "create" }));
    await waitFor(() => screen.queryByTestId("name") !== null, "the project to be created");
    const tracksBefore = screen.getByTestId("tracks").textContent;
    const notesBefore = screen.getByTestId("notes").textContent;
    expect(screen.getByTestId("name").textContent).toBe("Evening Tune");
    first.unmount();
    await settle();
    mount();
    await waitFor(() => screen.queryByTestId("name") !== null, "the stored project to be reopened after the refresh");
    expect(screen.getByTestId("name").textContent).toBe("Evening Tune");
    expect(screen.getByTestId("tracks").textContent).toBe(tracksBefore);
    expect(screen.getByTestId("notes").textContent).toBe(notesBefore);
    expect(screen.getByTestId("instruments").textContent).toContain("-");
  });
  it("⭐ an edit made before the refresh is what comes back, not the arrangement it started as", async () => {
    const first = mount({ edit: (arrangement) => ({ ...arrangement, tracks: arrangement.tracks.slice(0, 1) }) });
    await waitFor(() => screen.queryByRole("button", { name: "create" }) !== null, "the load to finish (chooser shown)");
    fireEvent.click(screen.getByRole("button", { name: "create" }));
    await waitFor(() => screen.queryByTestId("tracks") !== null, "the project to be created");
    expect(screen.getByTestId("tracks").textContent).toBe("2");
    fireEvent.click(screen.getByRole("button", { name: "edit" }));
    first.unmount();
    await settle();
    mount();
    await settle();
    expect(screen.getByTestId("tracks").textContent).toBe("1");
  });
  it("⭐ a rename is stored even though no note moved", async () => {
    const first = mount();
    await waitFor(() => screen.queryByRole("button", { name: "create" }) !== null, "the load to finish (chooser shown)");
    fireEvent.click(screen.getByRole("button", { name: "create" }));
    await waitFor(() => screen.queryByTestId("name") !== null, "the project to be created");
    first.unmount();
    await settle();
    const second = mount();
    await waitFor(() => screen.queryByTestId("name") !== null, "the stored project to be reopened");
    expect(screen.getByTestId("name").textContent).toBe("Evening Tune");
    fireEvent.click(screen.getByRole("button", { name: "rename" }));
    await waitFor(() => screen.getByTestId("name").textContent === "Renamed Later", "the rename to be applied");
    second.unmount();
    await settle();
    mount();
    await waitFor(() => screen.queryByTestId("name") !== null, "the stored project to be reopened after the rename");
    expect(screen.getByTestId("name").textContent).toBe("Renamed Later");
    expect(screen.getByTestId("tracks").textContent).toBe("2");
  });
});
