import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
const registry = readFileSync("mcp/registryArrangement.ts", "utf8");
describe("create_arrangement", () => {
  it("⭐ never names an input it does not accept", () => {
    const start = registry.indexOf('name: "create_arrangement"');
    expect(start, "create_arrangement is gone").toBeGreaterThan(-1);
    const end = registry.indexOf('name: "get_arrangement"', start);
    const block = registry.slice(start, end);
    const namesAssetId = /assetId/.test(block);
    const takesAssetId = /^\s*assetId:/m.test(block);
    const namesTheSetter = /set_arrangement_track_asset/.test(block);
    expect({ namesAssetId, explains: takesAssetId || namesTheSetter }).toEqual({ namesAssetId, explains: true });
  });
});
