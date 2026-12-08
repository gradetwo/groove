import { describe, expect, it } from "vitest";
import { createMcpArrangement, getMcpArrangement } from "../../mcp/arrangement";
const notesIn = (model: ReturnType<typeof getMcpArrangement>): number =>
  Object.values(model?.notesByTrack ?? {}).reduce((total, list) => total + (list?.length ?? 0), 0);
const stepsOn = (model: ReturnType<typeof getMcpArrangement>): number =>
  (model?.tracks ?? []).reduce((total, track) => {
    const extra = track as unknown as { stepsOn?: number; steps?: number[] };
    return total + (extra.stepsOn ?? (Array.isArray(extra.steps) ? extra.steps.filter((step) => Number(step) !== 0).length : 0));
  }, 0);
describe("a genre-seeded arrangement", () => {
  it("⭐ still carries no notes by default — the decision the field reports asked for stands", () => {
    const created = createMcpArrangement({ genreId: "bossa-nova" }) as { arrangementId: string };
    const model = getMcpArrangement(created.arrangementId)!;
    expect(notesIn(model), "default: nothing nobody wrote").toBe(0);
    expect(model.tracks.length, "but its tracks exist").toBeGreaterThan(0);
  });
  it("⭐ and carries the genre's own content when the caller says so", () => {
    const created = createMcpArrangement({ genreId: "bossa-nova", withGenreNotes: true }) as { arrangementId: string };
    const model = getMcpArrangement(created.arrangementId)!;
    const notes = notesIn(model);
    const steps = stepsOn(model);
    console.log(`MEASURE withGenreNotes: notes=${notes} stepsOn=${steps} tracks=${model.tracks.length}`);
    expect(notes + steps, "the opt-in produces playable content, not silence").toBeGreaterThan(0);
  });
  it("ignores the flag without a genre, because there is no seed to keep", () => {
    const created = createMcpArrangement({ blankKind: "synth", withGenreNotes: true }) as { arrangementId: string };
    const model = getMcpArrangement(created.arrangementId)!;
    expect(notesIn(model)).toBe(0);
  });
});
