import { registrySource } from "./helpers/registrySource";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
const SOURCE = registrySource();
describe("the pattern schema names the two pitch fields", () => {
  it("⭐ states the precedence from both sides, so a caller reading either field learns it", () => {
    expect(SOURCE).toContain("see `pitches` for chords");
    expect(SOURCE).toMatch(/a `pitch` at that step is not what you hear/);
    expect(SOURCE).toMatch(/sounds that entry, not this one/);
    expect(SOURCE).toMatch(/is what sounds/);
  });
  it("says what each field is for, and that setting both is not required", () => {
    expect(SOURCE).toContain("root note of each step");
    expect(SOURCE).toContain("chord per step");
    expect(SOURCE).toMatch(/do not have to set both/);
  });
  it("still has both fields, so the phrases above cannot be satisfied against nothing", () => {
    expect(SOURCE).toMatch(/pitch: z\s*\n\s*\.array\(z\.number\(\)\.nullable\(\)\)/);
    expect(SOURCE).toMatch(/pitches: z\s*\n\s*\.array\(z\.array\(z\.number\(\)\)\.nullable\(\)\)/);
  });
});
