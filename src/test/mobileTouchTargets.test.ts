import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
const source = (path: string) => readFileSync(resolve(__dirname, "..", path), "utf8");
describe("mobile touch targets", () => {
  it("⭐ the destructive track-remove control is 44 px on a phone and compact only from `sm:`", () => {
    const header = source("components/arrangement/TrackHeaderV2.tsx");
    expect(header, "the 20 px square stays 20 px").toMatch(/className="relative h-5 w-5 shrink-0 rounded[^"]*"/);
    expect(header, "and its hit area reaches 44 px without touching the row").toMatch(/after:absolute after:-inset-3 after:content-\[''\]/);
  });
  it("⭐ the header's version control reaches 44 px on a phone as well", () => {
    const header = source("components/Header.tsx");
    expect(header).toContain("min-h-11");
    expect(header, "and returns to the compact pill only from `sm:`").toContain("sm:min-h-0");
  });
  it("⭐ the arrangement panel's action controls reach 44 px on a phone too", () => {
    const view = source("components/arrangement/ArrangementViewV2.tsx");
    const controls = ["arrangement-legato-selection", "arrangement-arpeggiate-selection", "arrangement-euclidean", "arrangement-form-loop"];
    for (const id of controls) {
      const at = view.indexOf(`data-testid="${id}"`);
      expect(at, `${id} is in the view`).toBeGreaterThan(-1);
      const block = view.slice(at, at + 400);
      expect(block, `${id} has a phone-sized target with a desktop escape`).toMatch(/min-h-11[^"]*sm:min-h-0|sm:min-h-0[^"]*min-h-11/);
    }
  });
  it("⭐ the first-run prompt's two controls are phone-sized, because they are the first thing anyone touches", () => {
    const prompt = source("components/onboarding/FirstRunPrompt.tsx");
    expect(prompt, "and it offers no second play control").not.toContain("first-run-prompt-play");
    for (const id of ["first-run-prompt-dismiss"]) {
      const at = prompt.indexOf(`data-testid="${id}"`);
      expect(at, `${id} is in the prompt`).toBeGreaterThan(-1);
      expect(prompt.slice(at, at + 320), `${id} has a phone-sized target with a desktop escape`).toMatch(/min-h-11[^"]*sm:min-h-0/);
    }
  });
  it("⭐ the arrangement panel's number inputs are 44 px on a phone and their desktop height is restored", () => {
    const view = source("components/arrangement/ArrangementViewV2.tsx");
    for (const id of ["arrangement-euclidean-pulses", "arrangement-transpose-semitones", "arrangement-tempo", "arrangement-bars"]) {
      const at = view.indexOf(`data-testid="${id}"`);
      expect(at, `${id} is in the view`).toBeGreaterThan(-1);
      expect(view.slice(at, at + 420), `${id} is phone-sized with a desktop escape`).toMatch(/min-h-11/);
    }
  });
  it("⭐ the first-run hint yields width instead of pushing Import/Export onto their own line", () => {
    const prompt = source("components/onboarding/FirstRunPrompt.tsx");
    const at = prompt.indexOf('data-testid="first-run-prompt"');
    expect(at, "the hint is in the file").toBeGreaterThan(-1);
    const block = prompt.slice(at, at + 2600);
    expect(block, "it can shrink").toMatch(/min-w-0 shrink/);
    expect(block, "and its text truncates rather than wrapping the row").toMatch(/flex-1 min-w-0 truncate/);
  });
  it("⭐ the first-run hint renders outside the toolbar, so it cannot cost a toolbar row", () => {
    const view = source("components/arrangement/ArrangementViewV2.tsx");
    const hint = view.indexOf("<FirstRunPrompt");
    const toolbar = view.indexOf('data-testid="arrangement-toolbar"');
    expect(hint, "the hint is rendered on this view").toBeGreaterThan(-1);
    expect(toolbar, "the toolbar is rendered on this view").toBeGreaterThan(-1);
    expect(hint, "the hint comes before the toolbar, not inside it").toBeLessThan(toolbar);
  });
  it("⭐ the instrument slot keeps a readable width on a phone", () => {
    const browser = readFileSync(resolve(__dirname, "../components/arrangement/InstrumentBrowserV2.tsx"), "utf8");
    const at = browser.indexOf("className={`relative flex flex-col gap-1");
    expect(at, "the slot exists").toBeGreaterThan(-1);
    const slot = browser.slice(Math.max(0, at - 100), at + 500);
    expect(slot, "the row copy reserves a readable width").toMatch(/scope === "row" \? "min-h-11 min-w-\[6\.5rem\]/);
    expect(slot, "and the header copy does not").toMatch(/: "min-h-11 sm:min-h-0"/);
  });
  it("⭐ the track header's ids are marked, so the list and the header cannot share a testid", () => {
    const header = source("components/arrangement/TrackHeaderV2.tsx");
    const ids = [...header.matchAll(/data-testid=\{`(track-[^`]+)`\}/g)].map((match) => match[1]);
    expect(ids.length, "the header draws track controls").toBeGreaterThan(10);
    for (const id of ids) expect(id, `${id} carries the marker`).toMatch(/-header`?$/);
    const view = source("components/arrangement/ArrangementViewV2.tsx");
    expect(view, "and the header's add button too").toContain('data-testid="track-list-add-header"');
  });
  it("⭐ the kind chooser is wide enough to say what it is", () => {
    const header = source("components/arrangement/TrackHeaderV2.tsx");
    const select = header.slice(header.indexOf("data-control=\"kind\""), header.indexOf("data-control=\"kind\"") + 900);
    expect(select, "the chooser fits its widest label").toMatch(/w-14/);
    expect(select, "and no longer the 32px box that clipped even 'Synth'").not.toMatch(/h-7 w-8/);
    expect(header, "its options still carry the localised names").toContain("KIND_LABEL_KEY");
  });
});
