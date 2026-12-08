import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
const library = readFileSync(resolve(__dirname, "../components/arrangement/InstrumentLibraryV2.tsx"), "utf8");
describe("the instrument chooser's surface", () => {
  it("⭐ declares an opaque background, so its labels cannot overlap the canvas behind it", () => {
    const at = library.indexOf('data-testid="instrument-library"');
    expect(at, "the chooser is in the file").toBeGreaterThan(-1);
    const block = library.slice(at, at + 320);
    expect(block, "the root carries a surface token").toMatch(/className="[^"]*\bbg-panel\b/);
    expect(block, "and it is not transparent").not.toMatch(/bg-transparent/);
  });
  it("⭐ and its search box is a phone-sized target", () => {
    const at = library.indexOf('placeholder={t("instrument_search")}');
    expect(at, "the search input is in the file").toBeGreaterThan(-1);
    expect(library.slice(at, at + 400), "the input is 44px on a phone").toMatch(/min-h-11/);
  });
describe("the instrument chooser's layer", () => {
  const browser = readFileSync(resolve(__dirname, "../components/arrangement/InstrumentBrowserV2.tsx"), "utf8");
  it("⭐ renders the panel into the body, measured from the chip — the stacking context that hid it is escaped", () => {
    expect(browser, "it escapes every ancestor's stacking context").toMatch(/createPortal\(/);
    expect(browser, "into the body").toMatch(/document\.body/);
    expect(browser, "positioned by measurement, not by ancestors").toMatch(/getBoundingClientRect\(\)/);
    expect(browser, "the slot is the measuring anchor").toMatch(/ref=\{slotRef\}/);
    expect(browser, "above everything the surface draws").toMatch(/z-\[6\d\]/);
    expect(browser, "on its own surface").toMatch(/bg-panel/);
    expect(browser, "with a height bounded by what is left").toMatch(/maxHeight/);
    expect(browser, "and a way to close it that does not depend on the chip").toMatch(/instrument-panel-close-/);
    const panelClass = browser.slice(browser.indexOf("instrument-panel-"), browser.indexOf("instrument-panel-") + 900);
    expect(panelClass, "the panel is fixed, not absolute inside the column").not.toMatch(/className="[^"]*absolute/);
  });
  it("⭐ makes every row of the library a thumb target on a phone", () => {
    const library = readFileSync(resolve(__dirname, "../components/arrangement/InstrumentLibraryV2.tsx"), "utf8");
    const at = library.indexOf("function rowClass");
    expect(at, "rows come from one place, so one rule covers them").toBeGreaterThan(-1);
    expect(library.slice(at, at + 600), "44px on a phone, dense from `sm:`").toMatch(/min-h-11 sm:min-h-0/);
  });
});
  it("⭐ clamps the panel into the viewport and derives its height from where it landed", () => {
    const source = readFileSync(resolve(__dirname, "../components/arrangement/InstrumentBrowserV2.tsx"), "utf8");
    expect(source, "a minimum usable height exists").toMatch(/minimumPanel/);
    expect(source, "top is clamped against it").toMatch(/Math\.min\(wanted, Math\.max\(8, window\.innerHeight - minimumPanel - 8\)\)/);
    expect(source, "and the height follows from the clamped top").toMatch(/maxHeight = Math\.max\(minimumPanel, Math\.min\(560, window\.innerHeight - top - 8\)\)/);
    expect(source, "no height is derived from the wanted position").not.toMatch(/innerHeight - wanted/);
  });
});
