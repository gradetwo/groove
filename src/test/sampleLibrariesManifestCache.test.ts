import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { UserSoundLibrary } from "../../src/data/userLibraries";
vi.mock("../../src/data/sampleManifest", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/data/sampleManifest")>();
  return { ...actual, parseManifest: vi.fn(actual.parseManifest) };
});
import { listSampleLibraries } from "../../mcp/instruments";
import { writeUserLibraries } from "../../mcp/sampleLibraries";
import * as manifest from "../../src/data/sampleManifest";
const library = (over: Partial<UserSoundLibrary> = {}): UserSoundLibrary => ({
  id: "my-strings",
  name: "My Strings",
  licence: "unknown",
  sfz: "Strings/My.sfz",
  repo: "someone/better-strings",
  pin: "0123456789abcdef0123456789abcdef01234567",
  durationSeconds: 12,
  ...over,
});
beforeEach(() => {
  process.env.GROOVE_MCP_LIBRARIES = path.join(mkdtempSync(path.join(tmpdir(), "groove-parse-")), "libs.json");
});
describe("list_sample_libraries parses the manifest once", () => {
  it("parses once for the process, not once per call, across every registry shape", () => {
    const parses = () => vi.mocked(manifest.parseManifest).mock.calls.length;
    const first = listSampleLibraries();
    expect(first.libraries.length).toBeGreaterThan(0);
    expect(first.libraries.every((row) => row.source === "built-in")).toBe(true);
    expect(parses()).toBe(1);
    listSampleLibraries();
    expect(parses()).toBe(1);
    writeUserLibraries([library()]);
    const withOne = listSampleLibraries();
    const mine = withOne.libraries.find((row) => row.id === "my-strings");
    expect(mine?.source).toBe("user");
    expect(mine?.instruments).toBeGreaterThan(0);
    expect(parses()).toBe(1);
    writeUserLibraries([
      library(),
      library({ id: "my-brass", name: "My Brass", durationSeconds: undefined, sourceUrl: "https://example.test/brass" }),
    ]);
    const withBrass = listSampleLibraries();
    const brass = withBrass.libraries.find((row) => row.id === "my-brass");
    expect(brass?.source).toBe("user");
    expect(brass?.instruments).toBe(0);
    expect(brass?.problems.join(" ")).toContain("no measured duration");
    expect(withBrass.libraries.some((row) => row.source === "built-in")).toBe(true);
    expect(parses()).toBe(1);
  });
});
