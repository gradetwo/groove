import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { GS1_ROUTED_ROLES } from "../audio/gs1/gs1Tracks";
describe("an audio lane and the GS-1 hosts", () => {
  it("is not among the roles GS-1 voices", () => {
    expect(GS1_ROUTED_ROLES).not.toContain("audio");
    expect([...GS1_ROUTED_ROLES]).toEqual(["chords", "lead"]);
  });
  it("is refused by the planner's own role test, read where that test lives", () => {
    const source = readFileSync("src/audio/gs1/gs1Tracks.ts", "utf8");
    const gate = source.match(/if \(role !== [^)]*\) return null;/);
    expect(gate, "the planner's role gate was not found").not.toBeNull();
    expect(gate![0]).not.toContain('"audio"');
    for (const role of ["chords", "lead"]) expect(gate![0]).toContain(`"${role}"`);
  });
});
