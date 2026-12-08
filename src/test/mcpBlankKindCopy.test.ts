import { describe, expect, it } from "vitest";
import { TOOLS } from "../../mcp/registry";
describe("the blank-kind description", () => {
  it("⭐ names the piano recipe in its first 120 characters", () => {
    const tool = TOOLS.find((t) => t.name === "create_arrangement");
    expect(tool, "create_arrangement is gone").toBeDefined();
    const described = String((tool!.inputSchema as Record<string, { description?: string }>).blankKind?.description ?? "");
    expect(described.slice(0, 120)).toContain("sampler");
    expect(described).toContain("assetId");
    expect(described).toContain("synth");
    expect(described).toContain("templateId");
    expect(described).toContain("virtuosity-drums-basic");
    expect(described).toContain("salamander-grand");
  });
});
