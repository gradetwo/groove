import { fireEvent, render, screen, within } from "@testing-library/react";
import React from "react";
import { beforeEach, describe, expect, it } from "vitest";
import { SampleLibrariesPanel } from "../components/settings/SampleLibrariesPanel";
import type { LibraryStorage } from "../data/userLibraryStore";
const stub = (): LibraryStorage & { map: Map<string, string> } => {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
  };
};
let storage: ReturnType<typeof stub>;
beforeEach(() => {
  storage = stub();
});
const register = (fields: Record<string, string>) => {
  for (const [testId, value] of Object.entries(fields)) {
    fireEvent.change(screen.getByTestId(`sample-library-${testId}`), { target: { value } });
  }
  fireEvent.click(screen.getByTestId("sample-library-add"));
};
const panel = (reservedIds: string[] = []) =>
  render(<SampleLibrariesPanel reservedIds={reservedIds} storage={storage} />);
describe("the sound-library panel", () => {
  it("starts empty, and says so rather than showing a blank space", () => {
    panel();
    expect(screen.getByTestId("sample-libraries-empty")).toBeDefined();
    expect(screen.queryByTestId("sample-libraries-list")).toBeNull();
  });
  it("⭐ registers one and shows it with the licence that was stated", () => {
    panel();
    register({ id: "my-strings", name: "My Strings", sfz: "Strings/My.sfz", repo: "me/strings", pin: "abc", duration: "12" });
    const row = screen.getByTestId("sample-library-my-strings");
    expect(within(row).getByText(/licence unknown/)).toBeDefined();
    expect(within(row).getByText(/12s/)).toBeDefined();
    expect(storage.map.size).toBe(1);
  });
  it("⭐ refuses an id the project already ships, shows why, and stores nothing", () => {
    panel(["vsco2ce"]);
    register({ id: "vsco2ce", name: "Fake strings", sfz: "x.sfz", duration: "3" });
    const problems = screen.getByTestId("sample-library-problems");
    expect(problems.textContent).toContain("vsco2ce");
    expect(problems.textContent).toContain("existing projects");
    expect(screen.queryByTestId("sample-library-vsco2ce")).toBeNull();
    expect(storage.map.size).toBe(0);
  });
  it("says a library with no measured duration is registered but not yet playable", () => {
    panel();
    register({ id: "no-dur", name: "No Duration", sfz: "a.sfz" });
    const row = screen.getByTestId("sample-library-no-dur");
    expect(within(row).getByText(/not yet in the catalogue/)).toBeDefined();
  });
  it("removes one, so registering is not a one-way door", () => {
    panel();
    register({ id: "my-strings", name: "My Strings", sfz: "Strings/My.sfz", duration: "12" });
    expect(screen.getByTestId("sample-library-my-strings")).toBeDefined();
    fireEvent.click(screen.getByTestId("sample-library-remove-my-strings"));
    expect(screen.queryByTestId("sample-library-my-strings")).toBeNull();
    expect(screen.getByTestId("sample-libraries-empty")).toBeDefined();
  });
  it("shows a problem when the browser cannot store anything, rather than looking like it worked", () => {
    render(<SampleLibrariesPanel storage={null} />);
    expect(screen.getByTestId("sample-library-problems").textContent).toContain("cannot store");
  });
});
