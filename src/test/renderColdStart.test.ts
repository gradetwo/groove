import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
const renderTools = ["mcp/registryRender.ts", "mcp/registryArrangement.ts"];
describe("every render that can report progress announces the cold start", () => {
  it("⭐ says the engine is starting — and that a first render starts a browser — before any waiting", () => {
    for (const path of renderTools) {
      const source = readFileSync(resolve(__dirname, "../..", path), "utf8");
      expect(source, `${path} hands a reporter to a renderer`).toContain("progress: ctx?.progress");
      expect(source, `${path} announces the start`).toMatch(/ctx\?\.progress\?\.report\(0, "/);
      expect(source, `${path} says why it is slow`).toContain("also starts a browser");
      const announceAt = source.indexOf('ctx?.progress?.report(0, "');
      const callAt = Math.min(
        ...["await renderAudio(", "await renderStems("].map((needle) => {
          const at = source.indexOf(needle);
          return at === -1 ? Number.POSITIVE_INFINITY : at;
        })
      );
      expect(announceAt, `${path}: the message precedes the call`).toBeLessThan(callAt);
    }
  });
});
