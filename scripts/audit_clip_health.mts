import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createMcpArrangement, getMcpArrangement } from "../mcp/arrangement";
import { patternHealth, type HealthLane } from "../src/data/genrePatternHealth";
const at = process.argv.indexOf("--parts");
const dir = at >= 0 ? process.argv[at + 1]! : "dist-repair";
let audited = 0;
let withFindings = 0;
const tally: Record<string, number> = {};
for (const name of readdirSync(dir).filter((entry) => /^manifest-.*\.json$/.test(entry))) {
  const path = `${dir}/${name}`;
  const part = JSON.parse(readFileSync(path, "utf8")) as { clips: Array<Record<string, unknown>> };
  for (const clip of part.clips) {
    const genreId = String(clip.genreId);
    let lanes: HealthLane[] = [];
    let bars = 1;
    try {
      const created = createMcpArrangement({ genreId, withGenreNotes: true }) as { arrangementId: string };
      const model = getMcpArrangement(created.arrangementId);
      if (!model) continue;
      bars = model.bars ?? 1;
      lanes = model.tracks.map((track) => {
        const raw = track as unknown as { stepsOn?: number; notes?: Array<{ pitch: number; startBeats: number }> };
        const fromNotes = model.notesByTrack?.[track.id] ?? raw.notes ?? [];
        const notes = fromNotes.length > 0
          ? fromNotes.map((note) => ({ pitch: note.pitch, startBeats: note.startBeats }))
          : (raw.stepsOn ?? 0) > 0
            ? Array.from({ length: raw.stepsOn ?? 0 }, (_, index) => ({ startBeats: index }))
            : [];
        return { trackId: track.id, kind: track.kind, notes };
      });
    } catch (error) {
      clip.warnings = [...((clip.warnings as Array<{ code: string; detail: string }>) ?? []), { code: "health-audit-failed", detail: `the musical audit could not read this genre: ${String(error).slice(0, 120)}` }];
      continue;
    }
    const report = patternHealth(lanes, bars);
    audited += 1;
    if (report.warnings.length > 0) withFindings += 1;
    for (const warning of report.warnings) tally[warning.code] = (tally[warning.code] ?? 0) + 1;
    const kept = ((clip.warnings as Array<{ code: string; detail: string }>) ?? []).filter((existing) => !existing.code.startsWith("health:"));
    clip.warnings = [...kept, ...report.warnings.map((warning) => ({ code: `health:${warning.code}`, detail: warning.detail }))];
  }
  (part as { health?: unknown }).health = { audited, withFindings, tally: { ...tally } };
  writeFileSync(path, JSON.stringify(part, null, 2) + "\n");
}
console.log(JSON.stringify({ dir, audited, withFindings, tally }, null, 1));
