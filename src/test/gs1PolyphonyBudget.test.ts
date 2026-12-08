import { describe, expect, it } from "vitest";
import { ALL_GENRES } from "../data/genres";
import { patternFromGenre } from "../data/genreMix";
import { capPlanPolyphony, GS1_POLYPHONY_CEILING } from "../audio/gs1/gs1Tracks";
import { chordNotesForStep } from "../audio/chordVoicing";
import { resolveChordTreatment } from "../data/genreVoicing";
describe("GS-1 polyphony budget", () => {
  const stacks: Array<{ genre: string; lane: string; size: number }> = [];
  for (const genre of ALL_GENRES) {
    const pattern = patternFromGenre(genre);
    const chords = pattern.tracks.find((track) => track.track_id === "chords");
    const lead = pattern.tracks.find((track) => track.track_id === "lead");
    const steps = Math.max(chords?.steps?.length ?? 0, lead?.steps?.length ?? 0);
    const treatment = resolveChordTreatment(genre.id, chords?.instrument ?? null);
    for (let stepIdx = 0; stepIdx < steps; stepIdx += 1) {
      const chordSteps = chords?.steps?.[stepIdx];
      const chordOn = chordSteps ? (Array.isArray(chordSteps) ? chordSteps.some((v) => v > 0) : chordSteps > 0) : false;
      if (chordOn) {
        const midi = chords?.pitch?.[stepIdx] ?? 60;
        const notes = chordNotesForStep(chords, stepIdx, midi ?? 60, pattern.scale, { style: treatment.style });
        if (notes.length > 0) stacks.push({ genre: genre.id, lane: "chords", size: notes.length });
      }
      const leadSteps = lead?.steps?.[stepIdx];
      const leadOn = leadSteps ? (Array.isArray(leadSteps) ? leadSteps.some((v) => v > 0) : leadSteps > 0) : false;
      if (leadOn) {
        const midi = lead?.pitch?.[stepIdx] ?? 60;
        const leadTreatment = resolveChordTreatment(genre.id, lead?.instrument ?? null);
        const notes = chordNotesForStep(lead, stepIdx, midi ?? 60, pattern.scale, { style: leadTreatment.style });
        if (notes.length > 0) stacks.push({ genre: genre.id, lane: "lead", size: notes.length });
      }
    }
  }
  it("reports the per-step stack sizes against the ceiling", () => {
    const over = stacks.filter((row) => row.size > GS1_POLYPHONY_CEILING);
    const biggest = stacks.reduce((max, row) => Math.max(max, row.size), 0);
    const histogram = new Map<number, number>();
    for (const row of stacks) histogram.set(row.size, (histogram.get(row.size) ?? 0) + 1);
    const shape = [...histogram.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([size, count]) => `${size}:${count}`)
      .join(" ");
    console.log(
      `GS-1 steps measured: ${stacks.length} across ${ALL_GENRES.length} genre(s)\n` +
        `stack sizes (notes:steps) — ${shape}\n` +
        `biggest stack: ${biggest} · steps over the ${GS1_POLYPHONY_CEILING}-voice ceiling: ${over.length}` +
        (over.length ? ` (${over.slice(0, 6).map((r) => `${r.genre}/${r.lane}:${r.size}`).join(" · ")})` : "")
    );
    expect(stacks.length).toBeGreaterThan(0);
    expect(biggest).toBeLessThanOrEqual(GS1_POLYPHONY_CEILING + 2);
  });
  it("keeps the newest notes, not the oldest, when it does drop", () => {
    const plan = {
      patch: "squareLead",
      notes: Array.from({ length: 12 }, (_, index) => ({ note: 60 + index, atFrame: index * 100, durationFrames: 50, velocity: 0.8 })),
    } as unknown as Parameters<typeof capPlanPolyphony>[0];
    const capped = capPlanPolyphony(plan, 8);
    const notes = capped.notes.map((note) => note.note);
    expect(notes).toHaveLength(8);
    expect(notes).toEqual([64, 65, 66, 67, 68, 69, 70, 71]);
  });
});
