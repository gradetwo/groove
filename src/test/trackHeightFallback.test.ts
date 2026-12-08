import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
const read = (path: string) => readFileSync(resolve(__dirname, "..", path), "utf8");
describe("the arrangement's track height", () => {
  it("⭐ every use of the height variable carries the design value as a fallback", () => {
    for (const path of ["components/arrangement/ArrangementViewV2.tsx", "components/arrangement/ArrangementLaneV2.tsx"]) {
      const source = read(path);
      const uses = source.match(/var\(--arr-track-h[^)]*\)/g) ?? [];
      expect(uses.length, `${path} uses the variable`).toBeGreaterThan(0);
      for (const use of uses) {
        expect(use, `${path}: ${use} must survive a missing variable`).toContain("96px");
      }
    }
  });
});
