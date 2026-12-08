import { GENRE_MIX_RESOLVED } from "../src/data/genreMix";
import { ALL_GENRES } from "../src/data/genres";
const M = GENRE_MIX_RESOLVED as any;
const ROLES = ["kick","snare","hihat","percussion","bass","chords","lead","fx"] as const;
const SAMPLE = [
  "ambient","dub-techno","breakcore","chiptune","synthwave","vaporwave",
  "boom-bap","trap-rap","lofi-hip-hop",
  "bebop","delta-blues","smooth-jazz","free-jazz",
  "salsa","reggae","cumbia","amapiano",
  "motown","funk","k-pop",
  "heavy-metal","punk-rock","shoe-gaze",
];
console.log("genre".padEnd(18) + "cat".padEnd(12) + "kick  snare hat   perc  bass  chords lead  fx    | leadInstr / fxInstr");
for (const id of SAMPLE) {
  const g = ALL_GENRES.find((x) => x.id === id);
  const m = M[id];
  if (!g || !m) { console.log(`${id} MISSING`); continue; }
  const vol = (r: string) => m[r].volume.toFixed(2);
  const pan = (r: string) => (m[r].pan === 0 ? "  · " : (m[r].pan > 0 ? "+" : "") + m[r].pan.toFixed(2));
  const leadInstr = g.sequencer_pattern.tracks.find((t) => t.track_id === "lead")?.instrument;
  const fxInstr = g.sequencer_pattern.tracks.find((t) => t.track_id === "fx")?.instrument;
  console.log(
    id.padEnd(18) + g.category.padEnd(12) +
    [vol("kick"), vol("snare"), vol("hihat"), vol("percussion"), vol("bass"), vol("chords"), vol("lead"), vol("fx")]
      .map((v) => v.padEnd(6)).join("") +
    "| " + leadInstr + " / " + fxInstr
  );
  console.log(
    " ".repeat(30) +
    ROLES.map((r) => pan(r).padEnd(6)).join("") + "| pan"
  );
}
