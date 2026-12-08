import { describe, it, expect } from "vitest";
import { usesClipAudition } from "../utils/clipAudition";
describe("which audition mode can play a pre-cut clip", () => {
  it("⭐ plays the clip for the full mix", () => {
    expect(usesClipAudition("full")).toBe(true);
  });
  it("⭐ and keeps the live engine for drums", () => {
    expect(usesClipAudition("drums")).toBe(false);
  });
});
