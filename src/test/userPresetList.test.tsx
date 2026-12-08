import React from "react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { LanguageProvider } from "../i18n/LanguageContext";
import { UserPresetList } from "../components/arrangement/UserPresetList";
import type { UserPreset } from "../data/userPresets";
const renderList = (ui: React.ReactElement) => render(<LanguageProvider>{ui}</LanguageProvider>);
const preset = (over: Partial<UserPreset> = {}): UserPreset => ({ id: "user-mine-1", name: "我的超级锯齿", cat: "LEAD", shareCode: "gs1.1.AAAA", savedAt: "2026-10-15T10:00:00.000Z", ...over });
const props = (over: Record<string, unknown> = {}) => ({
  presets: [] as readonly UserPreset[],
  selectedId: "",
  onSave: vi.fn(),
  onApply: vi.fn(),
  onRename: vi.fn(),
  onDelete: vi.fn(),
  onExport: vi.fn(),
  trackName: "Lead",
  currentCode: "gs1.1.AAAA" as string | undefined,
  ...over,
});
describe("UserPresetList", () => {
  it("⭐ saves under the typed name, and refuses a blank one", () => {
    const onSave = vi.fn();
    renderList(<UserPresetList {...props({ onSave })} />);
    const save = screen.getByTestId("user-presets-save");
    expect(save).toBeDisabled();
    fireEvent.change(screen.getByTestId("user-presets-name"), { target: { value: "Paddy" } });
    expect(save).not.toBeDisabled();
    fireEvent.click(save);
    expect(onSave).toHaveBeenCalledWith("Paddy");
  });
  it("⭐ says it is empty rather than drawing nothing, so 'no presets' is not mistaken for a broken list", () => {
    renderList(<UserPresetList {...props()} />);
    expect(screen.getByTestId("user-presets-empty")).toBeTruthy();
    expect(screen.queryByTestId("user-presets-list")).toBeNull();
  });
  it("⭐ offers apply, rename, export and delete per preset, each asking for its own change", () => {
    const onApply = vi.fn();
    const onRename = vi.fn();
    const onDelete = vi.fn();
    const onExport = vi.fn();
    const mine = preset();
    renderList(<UserPresetList {...props({ presets: [mine], onApply, onRename, onDelete, onExport })} />);
    fireEvent.click(screen.getByTestId(`user-presets-apply-${mine.id}`));
    expect(onApply).toHaveBeenCalledWith(mine);
    fireEvent.click(screen.getByTestId(`user-presets-export-${mine.id}`));
    expect(onExport).toHaveBeenCalledWith(mine);
    fireEvent.click(screen.getByTestId(`user-presets-delete-${mine.id}`));
    expect(onDelete).toHaveBeenCalledWith(mine.id);
    fireEvent.click(screen.getByTestId(`user-presets-rename-${mine.id}`));
    expect(onRename).not.toHaveBeenCalled();
    fireEvent.change(screen.getByTestId(`user-presets-rename-input-${mine.id}`), { target: { value: "Brighter" } });
    fireEvent.click(screen.getByTestId(`user-presets-rename-confirm-${mine.id}`));
    expect(onRename).toHaveBeenCalledWith(mine.id, "Brighter");
  });
  it("⭐ marks the preset the lane is currently using, matched by share code", () => {
    const mine = preset();
    const { container } = renderList(<UserPresetList {...props({ presets: [mine], selectedId: mine.id })} />);
    expect(container.querySelector(`[data-testid="user-presets-item-${mine.id}"]`)!.className).toContain("accent");
  });
});
describe("UserPresetList · audition", () => {
  it("⭐ offers the button only when the host can audition, and asks for that preset", () => {
    const mine = preset();
    renderList(<UserPresetList {...props({ presets: [mine] })} />);
    expect(screen.queryByTestId(`user-presets-audition-${mine.id}`)).toBeNull();
    const onAudition = vi.fn();
    renderList(<UserPresetList {...props({ presets: [mine], onAudition })} />);
    fireEvent.click(screen.getByTestId(`user-presets-audition-${mine.id}`));
    expect(onAudition).toHaveBeenCalledWith(mine);
  });
  it("⚠️ shows why a preview could not sound rather than staying silent", () => {
    const mine = preset();
    renderList(<UserPresetList {...props({ presets: [mine], onAudition: vi.fn(), problem: "not a share code: it must start with \"gs1.1.\"" })} />);
    const shown = screen.getByTestId("user-presets-problem");
    expect(shown.textContent).toMatch(/gs1\.1\./);
  });
});
describe("the arrangement wires the preview yard", () => {
  it("⭐ builds it from the engine's context and master destination, and disposes it", () => {
    const view = readFileSync(resolve(__dirname, "../components/arrangement/ArrangementViewV2.tsx"), "utf8");
    expect(view, "the yard comes from the engine's own context, so the preview is audible").toContain("engineRef?.current?.audioContext");
    expect(view, "and its master destination, not a lane's").toContain("engineRef?.current?.musicDestination");
    expect(view, "a worklet voice left running is a leak the next preview pays for").toMatch(/yard\.dispose\(\)/);
    expect(view, "no genre re-voicing: a factory preset is a sound, and bladerunner should sound like bladerunner").toContain("genreId: null");
    expect(view, "and the callback reaches the list").toContain("onAudition={onAuditionPreset}");
  });
});
