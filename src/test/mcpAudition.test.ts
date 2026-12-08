import { registrySource } from "./helpers/registrySource";
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { auditionFilename } from "../../mcp/render/worker";
const root = join(__dirname, "..", "..");
const registry = registrySource();
const gate = readFileSync(join(root, "scripts", "check_mcp.mjs"), "utf8");
describe("the audition's filename", () => {
  it("names the note so two auditions cannot overwrite each other", () => {
    expect(auditionFilename("virtuosity-drums-basic", 38)).toBe("virtuosity-drums-basic_note38.wav");
    expect(auditionFilename("virtuosity-drums-basic", 40)).not.toBe(auditionFilename("virtuosity-drums-basic", 38));
  });
  it("survives an asset id with a colon in it, because multi-instrument libraries use one", () => {
    const name = auditionFilename("vcsl:Idiophones/Struck Idiophone", 60);
    expect(name).not.toMatch(/[:/\\]/);
    expect(name.endsWith("_note60.wav")).toBe(true);
  });
});
describe("the audition is declared where the surface is checked", () => {
  it("is in the registry with the two arguments that define it", () => {
    expect(registry).toContain('"render_instrument_note"');
    expect(registry).toContain("assetId: z.string()");
    expect(registry).toContain("midi: z.number().int().min(0).max(127)");
  });
  it("is asserted by the MCP gate, because a tool nothing calls is a tool nobody has", () => {
    expect(gate).toContain("render_instrument_note");
  });
});
