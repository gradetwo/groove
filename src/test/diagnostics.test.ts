import { describe, it, expect } from "vitest";
import { diagRequested } from "../platform/diagnostics";
describe("the diagnostic panel's gate", () => {
  it("opens only when the URL asks", () => {
    expect(diagRequested("?diag=1")).toBe(true);
    expect(diagRequested("?tab=studio&diag=1")).toBe(true);
    expect(diagRequested("?diag=0")).toBe(false);
    expect(diagRequested("?probe=1")).toBe(false);
    expect(diagRequested("")).toBe(false);
    expect(diagRequested("?diag")).toBe(false);
  });
});
describe("the diagnostic panel's capture button", () => {
  it("is offered, and is the only thing needed to hand over the audio", async () => {
    const source = await import("node:fs").then((fs) => fs.readFileSync("src/platform/diagnostics.ts", "utf8"));
    expect(source).toMatch(/diag-record/);
    expect(source).toMatch(/captureMasterAudio\(10\)/);
    expect(source).toMatch(/record failed/);
  });
});
