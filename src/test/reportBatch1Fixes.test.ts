import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
const source = (path: string) =>
  readFileSync(resolve(__dirname, "..", path), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/[^\n]*/g, "");
describe("the first batch of evaluation findings", () => {
  it("⭐ S1 — the gate button takes its plate and ink from the skin", () => {
    const css = source("index.css");
    const rule = css.slice(css.indexOf(".gate-btn {"), css.indexOf(".gate-btn::after"));
    expect(rule, "the plate is the skin's accent").toContain("var(--d-accent)");
    expect(rule, "the ink is the skin's readable-on-accent").toContain("var(--d-on-accent");
    expect(rule, "the hard-coded ink that measured 1.15:1 is gone").not.toContain("#231703");
    expect(rule, "the hard-coded gold gradient is gone").not.toContain("linear-gradient");
  });
  it("⭐ S2 — a dimmer token, not half-transparent ink, for the roll's quiet pitch labels", () => {
    const roll = source("components/arrangement/PianoRollV2.tsx");
    expect(roll, "half-transparent ink measured 2.35:1 on the paper skins").not.toContain('"text-text opacity-50"');
    expect(roll).toContain('"text-text-sub"');
  });
  it("⭐ S8 — a lit key's label uses the on-accent role", () => {
    const keyboard = source("components/chords/PianoKeyboardVisualizer.tsx");
    expect(keyboard, "the lit plate and its ink are one pair").toContain("var(--d-on-accent)");
    expect(keyboard, "the fixed grey that vanished into the highlight is gone").not.toContain('"bg-[#e2dfd5] text-zinc-600"');
    expect(keyboard, "the fixed teal plate is gone").not.toContain('"bg-[#4ad8c8]');
  });
  it("⭐ S4 — the pixel skin's 2px hairlines spare the grid's own cells", () => {
    const sheet = source("styles/skin-pixel.css");
    expect(sheet, "the bottom hairline spares the grid").toMatch(/\.border-b:not\(\[data-note\]\)/);
    expect(sheet, "and so does the right one").toMatch(/\.border-r:not\(\[data-note\]\)/);
  });
  it("⭐ S7 — the pixel skin never asks a pixel face for a fractional or sub-8px size", () => {
    const sheet = source("styles/skin-pixel.css");
    const sizes = [...sheet.matchAll(/font-size:\s*([0-9.]+)px/g)].map((match) => Number(match[1]));
    expect(sizes.length).toBeGreaterThan(0);
    expect(sizes.filter((size) => !Number.isInteger(size)), "no fractional pixel sizes").toEqual([]);
    expect(sizes.filter((size) => size < 8), "nothing below the face's own 8px").toEqual([]);
  });
});
