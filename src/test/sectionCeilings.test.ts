import { registrySource } from "./helpers/registrySource";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { MAX_SECTION_BARS, MAX_SONG_BARS } from "../types/song";
describe("the relaxed ceilings", () => {
  it("are the values the owner asked for", () => {
    expect(MAX_SECTION_BARS).toBe(256);
    expect(MAX_SONG_BARS).toBe(2048);
    expect(MAX_SECTION_BARS).toBeLessThanOrEqual(MAX_SONG_BARS);
  });
  it("are what the tools actually accept, bound for bound", () => {
    const registry = registrySource();
    expect(registry).not.toMatch(/at most 64 per section/);
    expect(registry).not.toMatch(/at most \d+ per section/);
  });
  it("are enforced by the model, not only documented", () => {
    const song = readFileSync("src/types/song.ts", "utf8");
    expect(song).toMatch(/bars\.length > MAX_SONG_BARS/);
    expect(song).toMatch(new RegExp(`above the \\$\\{MAX_SONG_BARS\\}-bar limit`));
  });
});
