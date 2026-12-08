import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
const headless = readFileSync(resolve(__dirname, "../../mcp/render/headless.ts"), "utf8");
describe("the preflight and the render agree about what is playable", () => {
  it("⭐ the preflight hands the catalogue to the lane preparation, as the render does", () => {
    const preflight = [...headless.matchAll(/preparePatternAudioLanes\(pattern, \{/g)].length;
    const renderBuild = [...headless.matchAll(/audioLaneCatalogue: audioCatalogue/g)].length;
    expect(preflight, "the preflight makes its own preparation call").toBeGreaterThanOrEqual(1);
    expect(renderBuild, `the catalogue is passed wherever lanes are prepared (found ${renderBuild})`).toBeGreaterThanOrEqual(preflight + 1);
  });
});
