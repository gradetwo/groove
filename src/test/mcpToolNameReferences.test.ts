import { describe, expect, it } from "vitest";
import { TOOLS } from "../../mcp/registry";
const TOOL_NAMES = new Set(TOOLS.map((tool) => tool.name));
const ALLOWED = new Map<string, string>([
  // e.g. ["get_song", "the retired v1 tool, named in a migration note"] — empty until a name earns a reason.
]);
const LOOKS_LIKE_A_TOOL = /\b(get|list|add|set|render|export|analyze|validate|import|create|remove|move|quantize|vary|transpose|collect|search|read|write|delete|update)_[a-z][a-z0-9_]*\b/g;
describe("the MCP descriptions name the tools that exist", () => {
  it("⭐ every tool-looking identifier in a description is on the surface, or allowed with a reason", () => {
    const offenders: Array<{ tool: string; name: string }> = [];
    for (const tool of TOOLS) {
      const text = `${tool.title ?? ""}\n${tool.description ?? ""}`;
      for (const match of text.matchAll(LOOKS_LIKE_A_TOOL)) {
        const name = match[0];
        if (TOOL_NAMES.has(name) || ALLOWED.has(name)) continue;
        offenders.push({ tool: tool.name, name });
      }
    }
    const unique = [...new Map(offenders.map((entry) => [`${entry.tool}→${entry.name}`, entry])).values()];
    expect(
      unique,
      `descriptions name ${unique.length} identifier(s) that are not tools: ${unique.map((entry) => `${entry.name} (in ${entry.tool})`).join(", ")}`
    ).toEqual([]);
  });
});
