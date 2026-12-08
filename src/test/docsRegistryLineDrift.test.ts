import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
const REGISTRY = "mcp/registry.ts";
const EXEMPT = new Set(["docs/OPEN_WORK.md"]);
function docs(dir = "docs"): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) out.push(...docs(path));
    else if (entry.endsWith(".md")) out.push(path);
  }
  return out;
}
describe("registry line citations in documentation", () => {
  it("never points past the end of the file it names", () => {
    const lines = readFileSync(REGISTRY, "utf8").split("\n").length;
    const bad: string[] = [];
    for (const file of docs()) {
      if (EXEMPT.has(file)) continue;
      for (const m of readFileSync(file, "utf8").matchAll(/mcp\/registry\.ts:(\d+)/g)) {
        if (Number(m[1]) > lines) bad.push(`${file}: ${m[0]} (the file has ${lines} lines)`);
      }
    }
    expect(bad, `stale registry citations:\n  ${bad.join("\n  ")}`).toEqual([]);
  });
  it("keeps the exemption explicit, and the check non-vacuous", () => {
    expect(EXEMPT.has("docs/OPEN_WORK.md")).toBe(true);
    expect(docs().length).toBeGreaterThan(20);
  });
});
