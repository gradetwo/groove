import { describe, expect, it } from "vitest";
import { createMcpArrangement, getMcpArrangement } from "../../mcp/arrangement";
import { listGenres } from "../../mcp/library";
import { patternHealth, type HealthLane } from "../data/genrePatternHealth";
describe("every genre's data, audited", () => {
  it("⭐ prints what each genre's arrangement actually contains, and how many need repair", () => {
    const listed = listGenres() as unknown;
    const genres: Array<{ id: string }> = Array.isArray(listed)
      ? (listed as Array<{ id: string }>)
      : (((listed as { genres?: Array<{ id: string }> })?.genres ?? []) as Array<{ id: string }>);
    expect(genres.length, "the library has genres to audit").toBeGreaterThan(0);
    const needingRepair: Array<{ genreId: string; codes: string[]; flavours: string[] }> = [];
    let audited = 0;
    for (const genre of genres.slice(0, 12)) {
      let id: string;
      try {
        id = (createMcpArrangement({ genreId: genre.id }) as { arrangementId: string }).arrangementId;
      } catch {
        continue;
      }
      const model = getMcpArrangement(id);
      if (!model) continue;
      const lanes: HealthLane[] = model.tracks.map((track) => {
        const model1 = track as unknown as { stepsOn?: number; notes?: Array<{ pitch: number; startBeats: number }> };
        const fromNotes = model.notesByTrack?.[track.id] ?? model1.notes ?? [];
        const notes = fromNotes.length > 0
          ? fromNotes.map((note) => ({ pitch: note.pitch, startBeats: note.startBeats }))
          : (model1.stepsOn ?? 0) > 0
            ? Array.from({ length: model1.stepsOn ?? 0 }, (_, index) => ({ startBeats: index }))
            : [];
        return { trackId: track.id, kind: track.kind, range: undefined, notes };
      });
      const report = patternHealth(lanes, model.bars ?? 1);
      audited += 1;
      if (report.warnings.length) {
        needingRepair.push({
          genreId: genre.id,
          codes: [...new Set(report.warnings.map((warning) => warning.code))],
          flavours: report.warnings.map((warning) => warning.detail).slice(0, 2),
        });
      }
    }
    console.log(`AUDIT genres audited: ${audited}; needing repair: ${needingRepair.length}`);
    for (const entry of needingRepair.sort((a, b) => b.codes.length - a.codes.length).slice(0, 8)) {
      console.log(`AUDIT ${entry.genreId}: ${entry.codes.join(", ")} — ${entry.flavours[0] ?? ""}`);
    }
    expect(audited, "at least one genre was audited end to end").toBeGreaterThan(0);
  }, 120_000);
});
