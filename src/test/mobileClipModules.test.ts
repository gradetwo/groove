import { describe, it, expect } from "vitest";
import { usesClipPlayback } from "../mobile/mobileModules";
describe("which phone modules play the clip", () => {
  it("⭐ plays the clip everywhere but jam and explore", () => {
    expect(usesClipPlayback("home")).toBe(true);
    expect(usesClipPlayback("challenge")).toBe(true);
    expect(usesClipPlayback("more")).toBe(true);
  });
  it("⭐ and keeps the live engine for jam and explore", () => {
    expect(usesClipPlayback("jam")).toBe(false);
    expect(usesClipPlayback("explore")).toBe(false);
  });
});
