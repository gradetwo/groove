import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
const TEST_FILES = ["mcpTools.test.ts", "mcpArrangement.test.ts", "mcpMxlImportTool.test.ts"];
function registryNames(): string[] {
  const text = readFileSync("mcp/registry.ts", "utf8");
  const names = new Set<string>();
  const modules = [...text.matchAll(/from "\.\/(registry[A-Za-z]*)"/g)].map((match) => `mcp/${match[1]}.ts`);
  for (const file of ["mcp/registry.ts", ...modules]) {
    for (const match of readFileSync(file, "utf8").matchAll(/\n\s*name: "([a-z0-9_]+)",\n\s*(?:title|description):/g)) {
      names.add(match[1]);
    }
  }
  return [...names].sort();
}
function testCorpus(): string {
  return readdirSync("src/test")
    .filter((file) => /\.tsx?$/.test(file))
    .map((file) => readFileSync(`src/test/${file}`, "utf8"))
    .join("\n");
}
describe("MCP tool coverage", () => {
  it("⭐ every registered entry is named in a test", () => {
    const corpus = testCorpus();
    const missing = registryNames().filter((name) => !corpus.includes(name));
    expect(missing, `registered but never named in src/test`).toEqual([]);
  });
  it("⭐ still measures, so an empty registry cannot pass quietly", () => {
    const names = registryNames();
    expect({ many: names.length > 80, corpus: testCorpus().length > 100_000 }) .toEqual({ many: true, corpus: true });
  });
});
