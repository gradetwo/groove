import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
const registry = readFileSync("mcp/registryArrangementNotes.ts", "utf8");
describe("add_arrangement_notes", () => {
  it("⭐ names the tool that resolves one pitch before an expensive render", () => {
    const start = registry.indexOf('name: "add_arrangement_notes"');
    expect(start, "add_arrangement_notes is gone").toBeGreaterThan(-1);
    const end = registry.indexOf("handler:", start);
    const block = registry.slice(start, end);
    expect({ namesTheProbe: block.includes("get_pitch_report") }).toEqual({ namesTheProbe: true });
  });
});
