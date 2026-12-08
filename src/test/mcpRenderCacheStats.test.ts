import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
const headless = readFileSync("mcp/render/headless.ts", "utf8");
describe("the render reply", () => {
  it("⭐ reports the cache's network and decode time beside the duration", () => {
    const start = headless.indexOf("export async function renderPatternHeadless");
    expect(start, "renderPatternHeadless is gone").toBeGreaterThan(-1);
    const body = headless.slice(start, headless.indexOf("\n}", headless.indexOf("return {", start)));
    expect({ reports: /sampleCacheStats/.test(body) }).toEqual({ reports: true });
  });
});
