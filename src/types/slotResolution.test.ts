import { describe, expect, it } from "vitest";
import { patternForSlot } from "./project";
import type { SequencerPattern } from "./genre";
import type { ClipSlot } from "../types/song";
const pattern = (name: string) => ({ name, tracks: [] }) as unknown as SequencerPattern;
describe("patternForSlot", () => {
  const project = { patterns: { A: pattern("a"), B: pattern("b") }, extraClips: { C: pattern("c") } };
  it("reads the two required slots", () => {
    expect(patternForSlot(project, "A")).toBe(project.patterns.A);
    expect(patternForSlot(project, "B")).toBe(project.patterns.B);
  });
  it("reads a slot beyond them, and answers undefined when there is none", () => {
    expect(patternForSlot(project, "C")).toBe(project.extraClips!.C);
    expect(patternForSlot(project, "D")).toBeUndefined();
    expect(patternForSlot({ patterns: project.patterns }, "C")).toBeUndefined();
  });
});
