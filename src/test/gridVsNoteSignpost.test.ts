import { describe, expect, it } from "vitest";
import { TOOLS } from "../../mcp/registry";
const tool = (name: string) => TOOLS.find((candidate) => candidate.name === name);
describe("the signpost between the step grid and the note model", () => {
  it("⭐ the step tool names `add_arrangement_note` as the way to write a melody", () => {
    const steps = tool("set_arrangement_track_steps");
    expect(steps, "set_arrangement_track_steps must exist").toBeDefined();
    expect(steps!.description).toContain("add_arrangement_note");
    expect(steps!.description).toMatch(/one bar|dotted|ties|fractional/i);
  });
  it("the step tool still describes what it is for, so the signpost did not replace it", () => {
    const steps = tool("set_arrangement_track_steps")!;
    expect(steps.description).toContain("step pattern");
    expect(steps.description).toMatch(/effect and folder/);
  });
  it("the note tool keeps the promise the signpost makes", () => {
    const note = tool("add_arrangement_note");
    expect(note, "add_arrangement_note must exist").toBeDefined();
    expect(note!.description).toMatch(/\*\*beats\*\*|beats/);
    expect(note!.description).toMatch(/not limited to a grid/);
    expect(note!.description).toMatch(/across several/);
    const shape = note!.inputSchema as Record<string, { safeParse?: (value: unknown) => { success: boolean } }>;
    expect(shape.startBeats?.safeParse?.({})?.success).toBe(false);
    expect(shape.startBeats?.safeParse?.(2.5)?.success).toBe(true);
    expect(shape.lengthBeats?.safeParse?.(64)?.success).toBe(true);
    expect(shape.lengthBeats?.safeParse?.(0.25)?.success).toBe(true);
  });
});
