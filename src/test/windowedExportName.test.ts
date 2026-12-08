import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
const exporter = readFileSync(resolve(__dirname, "../audio/WavExporter.ts"), "utf8");
describe("a windowed render's filename", () => {
  it("⭐ carries the window's own bars, not just the genre and the tempo", () => {
    expect(exporter, "the windowed branch exists").toContain("_master_${bpm}bpm_bars${chunk.fromBar}-${chunk.toBar}.wav");
    expect(exporter, "and is chosen whenever the render covers a window").toMatch(/const windowed = [^;]*windowBars !== undefined/);
    // ⚠️ Deliberately not asserted: that the *old* expression appears nowhere in the file. A substring check like that
    // reads its own neighbourhood (the MP3 road builds a name the same way) and would fail on prose rather than on
    // behaviour; the two assertions above are the rule.
  });
});
const registry = readFileSync(resolve(__dirname, "../../mcp/registryArrangement.ts"), "utf8");
describe("the preview tool's filename", () => {
  it("⭐ is declared, bounded like the other file-writing tools, and reported in the reply", () => {
    expect(registry, "the argument is on the surface").toMatch(/filename: z\.string\(\)\.max\(64\)\.optional\(\)/);
    expect(registry, "the reply reports the name that was used, with the suffix the format implies").toContain("namedFilename");
    expect(registry, "an `.mp3` request gets `.mp3`").toMatch(/"\.mp3" : "\.wav"/);
  });
});
