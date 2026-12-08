import { registrySource } from "./helpers/registrySource";
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { stemFilename } from "../data/stemNaming";
const registry = registrySource();
describe("stem filenames", () => {
  it("leads with the track's position, so two tracks of one name stay two files", () => {
    const first = stemFilename("Percussion", 0, 120);
    const second = stemFilename("Percussion", 1, 120);
    expect(first).not.toBe(second);
    expect(first.startsWith("01_")).toBe(true);
    expect(second.startsWith("02_")).toBe(true);
  });
  it("turns a name into something a filesystem will accept", () => {
    const name = stemFilename("Bass / Lead: take 2", 3, 128);
    expect(name).not.toMatch(/[/\\:]/);
    expect(name).not.toContain(" ");
    expect(name.endsWith("_128bpm.wav")).toBe(true);
  });
  it("falls back to the position when a track has no name at all", () => {
    expect(stemFilename("", 4, 120)).toContain("track_5");
  });
  it("leaves the tempo out rather than writing a nonsense one", () => {
    expect(stemFilename("Kick", 0, Number.NaN)).toBe("01_kick.wav");
    expect(stemFilename("Kick", 0, 0)).toBe("01_kick.wav");
  });
});
describe("the tool is declared where the surface is checked", () => {
  it("is in the registry with its arrangement argument", () => {
    expect(registry).toContain('"render_arrangement_stems"');
    expect(registry).toContain("arrangementId: z.string()");
  });
  it("is asserted by the MCP gate, because a tool nothing calls is a tool nobody has", () => {
    const gate = readFileSync(join(__dirname, "..", "..", "scripts", "check_mcp.mjs"), "utf8");
    expect(gate).toContain("render_arrangement_stems");
  });
});
