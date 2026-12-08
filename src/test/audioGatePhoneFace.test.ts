import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
describe("the audio gate on the phone route", () => {
  const gate = readFileSync(resolve(__dirname, "../components/AudioStartGate.tsx"), "utf8");
  const css = readFileSync(resolve(__dirname, "../index.css"), "utf8");
  it("⭐ the overlay marks the phone route, read from the path because the gate is above the router", () => {
    expect(gate).toContain("gate-overlay--phone");
    expect(gate, "the path is the only thing available above RouterProvider").toMatch(/window\.location\.pathname/);
    expect(gate, "and the marker is the phone's own route").toMatch(/\^\\\/m/);
  });
  it("⭐ and the phone's card and its first button are styled at 44 px", () => {
    expect(css).toContain(".gate-overlay--phone");
    expect(css, "the phone's ground").toMatch(/\.gate-overlay--phone \{[\s\S]*?--m-bg/);
    expect(css, "the first tap is thumb-sized").toMatch(/\.gate-overlay--phone \.gate-btn \{[\s\S]*?min-height: 44px/);
  });
});
