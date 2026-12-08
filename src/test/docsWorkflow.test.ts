import { registrySource } from "./helpers/registrySource";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
const registry = registrySource();
const docs = readFileSync("docs/MCP.md", "utf8");
const STEPS = ["create_arrangement", "set_arrangement_track_steps", "add_arrangement_notes", "add_arrangement_track", "render_arrangement"];
describe("the documented workflow", () => {
  it("names six steps that the registry actually registers", () => {
    for (const step of STEPS) {
      expect(new RegExp(`name: "${step}"`).test(registry), `${step} is documented but not registered`).toBe(true);
      expect(docs).toContain(`\`${step}\``);
    }
  });
  it("does not document the name the report's composer tried first, because it does not exist", () => {
    expect(registry).not.toContain('name: "set_song_structure"');
    expect(docs).not.toContain("set_song_structure");
  });
});
