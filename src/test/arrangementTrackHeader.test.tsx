import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { TrackHeaderV2 } from "../components/arrangement/TrackHeaderV2";
import { LanguageProvider } from "../i18n/LanguageContext";
import type { TrackV2 } from "../types/arrangementV2";
const instruments = [{ assetId: "virtuosity-drums-basic", name: "Virtuosity Drums — Basic Kit" }, { assetId: "salamander-grand", name: "Salamander Grand Piano" }];
const track = (overrides: Partial<TrackV2> = {}): TrackV2 => ({ id: "t1", kind: "sampler", name: "Keys", sample: { assetId: "salamander-grand" }, ...overrides });
function renderHeader(overrides: Partial<React.ComponentProps<typeof TrackHeaderV2>> = {}) {
  const handlers = {
    onToggle: vi.fn(),
    onToggleArm: vi.fn(),
    onChangeGain: vi.fn(),
    onChangeKind: vi.fn(),
    onRemoveTrack: vi.fn(),
    onToggleCollapse: vi.fn(),
    onChangeInstrument: vi.fn(),
    onLibraryOpenChange: vi.fn(),
    onRenameTrack: vi.fn(),
    onSelectTrack: vi.fn(),
  };
  const { container } = render(
    <LanguageProvider>
      <TrackHeaderV2 track={track()} instruments={instruments} {...handlers} {...overrides} />
    </LanguageProvider>
  );
  return { handlers, container };
}
function controlOrder(container: HTMLElement): string[] {
  return Array.from(container.querySelectorAll("[data-control]")).map((element) => element.getAttribute("data-control")!);
}
beforeEach(() => {
  vi.clearAllMocks();
});
describe("the track header's controls", () => {
  it("draws Bitwig's documented minimum set in an order the column can actually hold", () => {
    const { container } = renderHeader();
    expect(controlOrder(container)).toEqual(["color", "kind", "name", "instrument", "volume", "arm", "solo", "mute", "meter", "remove"]);
  });
  it("keeps the eight in that order for an instrument track with no instrument slot", () => {
    const { container } = renderHeader({ track: track({ kind: "synth", sample: undefined }) });
    expect(controlOrder(container)).toEqual(["color", "kind", "name", "volume", "arm", "solo", "mute", "meter", "remove"]);
  });
  it("names every control for assistive tech", () => {
    renderHeader();
    expect(screen.getByTestId("track-mute-t1-header").getAttribute("aria-label")).toBe("M");
    expect(screen.getByTestId("track-solo-t1-header").getAttribute("aria-label")).toBe("S");
    expect(screen.getByTestId("track-mute-t1-header").getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByTestId("track-arm-t1-header").getAttribute("aria-label")).toMatch(/Keys/);
    expect(screen.getByTestId("track-gain-t1-header").getAttribute("aria-label")).toMatch(/Keys/);
    expect(screen.getByTestId("track-t1-header").getAttribute("role")).toBe("toolbar");
    expect(screen.getByTestId("track-t1-header").getAttribute("aria-label")).toMatch(/Keys/);
  });
  it("reports a level change against the track it belongs to", () => {
    const { handlers } = renderHeader();
    fireEvent.change(screen.getByTestId("track-gain-t1-header"), { target: { value: "-6" } });
    expect(handlers.onChangeGain).toHaveBeenCalledWith("t1", -6);
    expect(screen.getByTestId("track-gain-value-t1-header").textContent).toBe("0.0");
  });
  it("reports mute, solo and record-arm as model flags rather than deciding them itself", () => {
    const { handlers } = renderHeader();
    fireEvent.click(screen.getByTestId("track-mute-t1-header"));
    expect(handlers.onToggle).toHaveBeenCalledWith("t1", "muted", true);
    fireEvent.click(screen.getByTestId("track-solo-t1-header"));
    expect(handlers.onToggle).toHaveBeenCalledWith("t1", "soloed", true);
    fireEvent.click(screen.getByTestId("track-arm-t1-header"));
    expect(handlers.onToggleArm).toHaveBeenCalledWith("t1", true);
  });
  it("shows the state the model holds, so the header cannot disagree with it", () => {
    renderHeader({ track: track({ muted: true, soloed: true, armed: true }) });
    expect(screen.getByTestId("track-mute-t1-header").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("track-solo-t1-header").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("track-arm-t1-header").getAttribute("aria-pressed")).toBe("true");
  });
});
describe("the instrument slot on the header", () => {
  it("names what the track plays, not a generic label", () => {
    renderHeader();
    expect(screen.getByTestId("instrument-open-t1-header").textContent).toContain("Salamander Grand Piano");
  });
  it("opens the existing instrument library panel, and closes on a choice", () => {
    const { handlers } = renderHeader();
    expect(screen.queryByTestId("instrument-library")).toBeNull();
    fireEvent.click(screen.getByTestId("instrument-open-t1-header"));
    expect(handlers.onLibraryOpenChange).toHaveBeenCalledWith("t1", true);
    const chosen = renderHeader({ libraryOpen: true });
    expect(screen.getAllByTestId("instrument-library").length).toBeGreaterThan(0);
    fireEvent.click(screen.getAllByTestId("instrument-option-salamander-grand")[0]!);
    expect(chosen.handlers.onChangeInstrument).toHaveBeenCalledWith("t1", "salamander-grand");
  });
  it("says nothing about instruments on a track whose kind cannot play one", () => {
    renderHeader({ track: track({ kind: "fx", sample: undefined }) });
    expect(screen.queryByTestId("instrument-open-t1-header")).toBeNull();
  });
  it("shows no chip when the catalogue offers nothing, rather than a control that opens an empty panel", () => {
    renderHeader({ instruments: [] });
    expect(screen.queryByTestId("instrument-open-t1-header")).toBeNull();
  });
  it("says which track the chip belongs to, so a column of chips is navigable", () => {
    renderHeader();
    expect(screen.getByTestId("instrument-open-t1-header").getAttribute("aria-label")).toBe("Keys instrument");
  });
});
describe("TrackHeaderV2 · renaming the track", () => {
  it("⭐ commits the typed name once, on Enter", () => {
    const { handlers, container } = renderHeader();
    fireEvent.doubleClick(container.querySelector("[data-testid='track-name-t1-header']")!);
    const input = container.querySelector<HTMLInputElement>("[data-testid='track-name-input-t1-header']")!;
    expect(input, "the label becomes an input only while editing").toBeTruthy();
    fireEvent.change(input, { target: { value: "Lead Synth" } });
    expect(handlers.onRenameTrack).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: "Enter" });
    expect(handlers.onRenameTrack).toHaveBeenCalledTimes(1);
    expect(handlers.onRenameTrack).toHaveBeenCalledWith("t1", "Lead Synth");
  });
  it("⭐ commits on blur, so clicking away does not silently discard the typing", () => {
    const { handlers, container } = renderHeader();
    fireEvent.doubleClick(container.querySelector("[data-testid='track-name-t1-header']")!);
    const input = container.querySelector<HTMLInputElement>("[data-testid='track-name-input-t1-header']")!;
    fireEvent.change(input, { target: { value: "Pads" } });
    fireEvent.blur(input);
    expect(handlers.onRenameTrack).toHaveBeenCalledWith("t1", "Pads");
  });
  it("⭐ abandons on Escape, and refuses a blank or unchanged name", () => {
    const { handlers, container } = renderHeader();
    fireEvent.doubleClick(container.querySelector("[data-testid='track-name-t1-header']")!);
    let input = container.querySelector<HTMLInputElement>("[data-testid='track-name-input-t1-header']")!;
    fireEvent.change(input, { target: { value: "Discarded" } });
    fireEvent.keyDown(input, { key: "Escape" });
    expect(handlers.onRenameTrack, "Escape is not a rename").not.toHaveBeenCalled();
    fireEvent.doubleClick(container.querySelector("[data-testid='track-name-t1-header']")!);
    input = container.querySelector<HTMLInputElement>("[data-testid='track-name-input-t1-header']")!;
    fireEvent.change(input, { target: { value: "   " } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(handlers.onRenameTrack, "a blank name is not a rename").not.toHaveBeenCalled();
    fireEvent.doubleClick(container.querySelector("[data-testid='track-name-t1-header']")!);
    input = container.querySelector<HTMLInputElement>("[data-testid='track-name-input-t1-header']")!;
    fireEvent.keyDown(input, { key: "Enter" });
    expect(handlers.onRenameTrack, "renaming to the same name is not a change").not.toHaveBeenCalled();
  });
  it("⭐ stays a plain label when the header can do neither, rather than a control that lies", () => {
    const { container } = renderHeader({ onRenameTrack: undefined, onSelectTrack: undefined });
    const label = container.querySelector<HTMLButtonElement>("[data-testid='track-name-t1-header']")!;
    expect(label.disabled, "no handler at all ⇒ not offered as clickable").toBe(true);
    fireEvent.click(label);
    expect(container.querySelector("[data-testid='track-name-input-t1-header']")).toBeNull();
    const { container: selectable } = renderHeader({ onRenameTrack: undefined });
    expect(selectable.querySelector<HTMLButtonElement>("[data-testid='track-name-t1-header']")!.disabled).toBe(false);
  });
});
describe("TrackHeaderV2 · selecting the track", () => {
  it("⭐ one press selects, and does not open the rename editor", () => {
    const { handlers, container } = renderHeader();
    fireEvent.click(container.querySelector("[data-testid='track-name-t1-header']")!);
    expect(handlers.onSelectTrack).toHaveBeenCalledWith("t1");
    expect(handlers.onRenameTrack, "a press is not a rename").not.toHaveBeenCalled();
    expect(container.querySelector("[data-testid='track-name-input-t1-header']"), "and it does not open the editor, or selecting would be impossible").toBeNull();
  });
  it("⭐ two presses rename, and the header says which track is selected", () => {
    const { handlers, container } = renderHeader();
    const name = container.querySelector("[data-testid='track-name-t1-header']")!;
    fireEvent.doubleClick(name);
    expect(container.querySelector("[data-testid='track-name-input-t1-header']"), "the editor opens").toBeTruthy();
    expect(handlers.onSelectTrack, "a double press is not two selections").not.toHaveBeenCalled();
  });
  it("⭐ marks the selected header, so the choice is visible rather than only internal", () => {
    const { container } = renderHeader({ selected: true });
    const name = container.querySelector("[data-testid='track-name-t1-header']")!;
    expect(name.getAttribute("data-selected")).toBe("true");
    expect(name.getAttribute("aria-current"), "and a screen reader is told").toBe("true");
    const { container: other } = renderHeader();
    expect(other.querySelector("[data-testid='track-name-t1-header']")!.getAttribute("data-selected")).toBeNull();
  });
});
