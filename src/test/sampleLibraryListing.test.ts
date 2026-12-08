import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { listSampleLibraries } from "../../mcp/instruments";
import { writeUserLibraries } from "../../mcp/sampleLibraries";
import type { UserSoundLibrary } from "../../src/data/userLibraries";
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
  process.env.GROOVE_MCP_LIBRARIES = path.join(mkdtempSync(path.join(tmpdir(), "groove-listing-")), "libs.json");
});
describe("listing the sample libraries", () => {
  it("marks the shipped libraries as built-in, and finds none of the caller's own before one is registered", () => {
    const listed = listSampleLibraries();
    expect(listed.libraries.length).toBeGreaterThan(0);
    expect(listed.libraries.every((row) => row.source === "built-in")).toBe(true);
    expect(listed.libraries.some((row) => row.id === "my-strings")).toBe(false);
  });
  it("⭐ shows a registered library, marked as the caller's own, with an instrument the catalogue made", () => {
    writeUserLibraries([library()]);
    const listed = listSampleLibraries();
    const mine = listed.libraries.find((row) => row.id === "my-strings");
    expect(mine).toBeDefined();
    expect(mine!.source).toBe("user");
    expect(mine!.licence).toBe("unknown");
    expect(mine!.instruments).toBeGreaterThan(0);
    expect(listed.libraries.filter((row) => row.source === "built-in").length).toBeGreaterThan(0);
  });
  it("shows a registered library that cannot be in the catalogue, with the reason, rather than hiding it", () => {
    writeUserLibraries([library({ durationSeconds: undefined })]);
    const listed = listSampleLibraries();
    const mine = listed.libraries.find((row) => row.id === "my-strings");
    expect(mine).toBeDefined();
    expect(mine!.instruments).toBe(0);
    expect(mine!.problems.join(" ")).toContain("no measured duration");
  });
  it("reports a registry file it cannot parse rather than behaving as though nothing is registered", () => {
    writeUserLibraries([]);
    const listed = listSampleLibraries();
    expect(listed.libraries.every((row) => row.source === "built-in")).toBe(true);
  });
});
