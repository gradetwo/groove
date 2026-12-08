import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { z } from "zod";
import { unknownArguments } from "../../mcp/toolKit";
import { loudnessReport } from "../../mcp/exporting";
describe("what a tool says about the arguments it never declared", () => {
  it("⭐ names every unknown key, so a typo becomes a sentence instead of a missing field", () => {
    const shape = { arrangementId: z.string(), outputDir: z.string().optional() };
    expect(unknownArguments(shape, { arrangementId: "a1", path: "/tmp/x" })).toEqual(["path"]);
    expect(unknownArguments(shape, { arrangementId: "a1", outputDir: "/tmp", filename: "x.groove" })).toEqual(["filename"]);
  });
  it("says nothing when every argument is declared", () => {
    const shape = { path: z.string() };
    expect(unknownArguments(shape, { path: "/tmp/a.wav" })).toEqual([]);
  });
  it("⭐ and the server's own wrapper asks it, rather than each tool remembering to", () => {
    const server = readFileSync(resolve(__dirname, "../../mcp/server.ts"), "utf8");
    expect(server, "the wrapper computes the unknown keys").toContain("unknownArguments(tool.inputSchema");
    expect(server, "and puts them in the reply").toContain("unknownArgs");
  });
});
describe("what the loudness report says it is", () => {
  it("⭐ names itself a committed baseline, not a measurement of this session", () => {
    const report = loudnessReport();
    expect(report.source).toBe("committed-baseline");
    const note = String(report.note);
    expect(note, "the date is explained").toMatch(/generatedAt/);
    expect(note, "and the reply says where a real measurement comes from").toMatch(/render/);
    expect(typeof report.generatedAt, "the baseline's own date is still reported").toBe("string");
  });
describe("describe_arrangement as data", () => {
  it("⭐ answers the same facts as JSON, and keeps the text as the default", async () => {
    const { createMcpArrangement, describeMcpArrangement } = await import("../../mcp/arrangement");
    const created = createMcpArrangement({ templateId: "drums-bass" }) as { arrangementId: string };
    const text = describeMcpArrangement(created.arrangementId);
    expect(typeof text, "the default is still the readable summary").toBe("string");
    expect(String(text)).toContain(created.arrangementId);
    const data = describeMcpArrangement(created.arrangementId, "json") as Record<string, unknown>;
    expect(typeof data, "and `json` is an object, not a string").toBe("object");
    const tracks = data.tracks as Array<Record<string, unknown>>;
    expect(Array.isArray(tracks), "with tracks").toBe(true);
    expect(tracks.length, "the template's tracks").toBeGreaterThan(1);
    for (const track of tracks) {
      expect(typeof track.id).toBe("string");
      expect(typeof track.name).toBe("string");
      expect(typeof track.kind).toBe("string");
      expect(track.sound, "and what it sounds with").toBeTruthy();
    }
    expect(Array.isArray(data.problems), "problems travel as data too").toBe(true);
  });
});
});
