import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
const PERSISTENCE = ["src/features/sequencer/projectDb.ts", "src/features/sequencer/projectStorage.ts", "src/features/sequencer/useSequencerStore.ts"];
function bareCatches(source: string): number[] {
  const lines: number[] = [];
  for (const match of source.matchAll(/catch\s*(?:\([^)]*\))?\s*\{\s*\}/g)) {
    lines.push(source.slice(0, match.index).split("\n").length);
  }
  return lines;
}
describe("a failed save is never silent", () => {
  it("⭐ the persistence modules have no bare catch", () => {
    const offenders = PERSISTENCE.flatMap((file) =>
      bareCatches(readFileSync(file, "utf8")).map((line) => `${file}:${line}`)
    );
    expect(offenders).toEqual([]);
  });
  it("⭐ the user is told: the persistence path has a reporting outlet", () => {
    const projectDb = readFileSync("src/features/sequencer/projectDb.ts", "utf8");
    expect({ reports: projectDb.includes("storageStatus.lastError"), surfaces: projectDb.includes("lastError") }) .toEqual({ reports: true, surfaces: true });
  });
  it("⭐ still measures, so an empty file cannot pass quietly", () => {
    const sizes = PERSISTENCE.map((file) => readFileSync(file, "utf8").length);
    expect({ three: sizes.length === 3, substantial: sizes.every((size) => size > 2000) })
      .toEqual({ three: true, substantial: true });
  });
});
