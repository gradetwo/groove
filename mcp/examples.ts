import { allGenreIds, findGenre } from "./library";
import { applyPatternOps } from "./pattern";
import { suggestProgression } from "./library";
import { generateMelody } from "./melody";
export interface MCPExample {
  id: string;
  genreId: string;
  title: { en: string; zh: string };
  teaches: string;
  recipe: string[];
  pattern: unknown;
  notes: string[];
}
export const EXAMPLE_GENRES = ["chicago-house", "deep-house", "hard-techno"] as const;
const clean = (value: string): string => value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
export function hasExamples(genreId: string): boolean {
  return (EXAMPLE_GENRES as readonly string[]).includes(clean(genreId));
}
const exampleCache = new Map<string, MCPExample[]>();
export function examplesFor(genreId: string): MCPExample[] {
  const cacheKey = clean(genreId);
  const canonical = genreId === cacheKey;
  const hit = canonical ? exampleCache.get(cacheKey) : undefined;
  if (hit) return hit;
  const genre = findGenre(cacheKey);
  if (!genre) return [];
  const base = applyPatternOps(patternFromGenreSafe(genre), []).pattern;
  const suggested = suggestProgression({ emotion: "nostalgic", key: { tonic: 60, mode: "minor" } });
  const chords = Array.isArray(suggested.chords) ? (suggested.chords as number[][]) : [];
  const withProgression = chords.length
    ? applyPatternOps(base, [{ op: "set_chord_progression", chords }]).pattern
    : base;
  const melody = generateMelody({ tonic: 60, mode: "minor", bars: 4, seed: 3, form: "AABA" });
  const lead = withProgression.tracks.find((track) => track.track_id === "lead");
  const illustrated = lead ? applyPatternOps(withProgression, [
    { op: "clear_track", track: lead.track_id },
    ...melody.steps.map((on, index) =>
      on > 0
        ? [{ op: "set_step" as const, track: lead.track_id, step: index, on: true }]
        : []
    ).flat(),
  ]).pattern : withProgression;
  const built: MCPExample[] = [
    {
      id: `${cacheKey}-as-arranged`,
      genreId: cacheKey,
      title: { en: `${genre.name ?? genreId} — as the app arranges it`, zh: `${genreId} — 应用自身编排的样子` },
      teaches: "the baseline: the material the app itself starts this genre from, with no edits",
      recipe: ["create_arrangement({ genreId })", "get_arrangement({ arrangementId })"],
      pattern: base,
      notes: [
        "This is the material to imitate first; every other example is a change to it.",
        "`create_arrangement` seeds an arrangement from exactly this material; the `pattern` field is the v1 shape the renderer still plays underneath it.",
      ],
    },
    {
      id: `${cacheKey}-with-progression-and-melody`,
      genreId: cacheKey,
      title: { en: `${genre.name ?? genreId} — a chosen progression and a written melody`, zh: `${genreId} — 选定进行 + 生成的旋律` },
      teaches: "composition: choose a progression for a feeling, place it, then write a melody over it",
      recipe: [
        'create_arrangement({ genreId })',
        'suggest_progression({ emotion: "nostalgic", tonic: 60, mode: "minor" })',
        'add_arrangement_notes({ trackId: "chords", notes }) — one note per chord tone, held for the chord',
        'generate_melody({ tonic: 60, mode: "minor", bars: 4, form: "AABA", seed: 3 })',
        'add_arrangement_notes({ trackId: "lead", notes }) — the melody\'s steps, as beats',
      ],
      pattern: illustrated,
      notes: [
        chords.length ? `the progression is ${suggested.roman} → ${JSON.stringify(chords)}` : "no progression was available to place",
        `the melody is ${melody.statistics.notes} notes, ${melody.contour.join("")}, inside ${JSON.stringify(melody.range)}`,
        "the melody is placed on `lead` because that is the lane this genre reserves for a voice; nothing else in the pattern is touched",
        "the `pattern` field is the v1 shape this example was built from; the recipe names the arrangement calls that write the same music today",
      ],
    },
  ];
  if (canonical) exampleCache.set(cacheKey, built);
  return built;
}
function patternFromGenreSafe(genre: unknown): Parameters<typeof applyPatternOps>[0] {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  return patternFromGenre(genre as never);
}
export interface ExampleSummary { id: string; genreId: string; index: number; title: { en: string; zh: string }; teaches: string; recipe: string[]; }
export interface ExampleList { total: number; returned: number; offset: number; genres: string[]; examples: ExampleSummary[]; }
export function listExamples(args: { genreId?: string; limit?: number; offset?: number } = {}): ExampleList {
  const genreIds = args.genreId ? [clean(args.genreId)] : allGenreIds();
  const all: ExampleSummary[] = genreIds.flatMap((genreId) =>
    examplesFor(genreId).map((example, index) => ({ id: example.id, genreId: example.genreId, index, title: example.title, teaches: example.teaches, recipe: example.recipe }))
  );
  const offset = Math.max(0, args.offset ?? 0);
  const limit = Math.min(500, Math.max(1, args.limit ?? 50));
  return {
    total: all.length,
    returned: Math.min(limit, Math.max(0, all.length - offset)),
    offset,
    genres: [...new Set(all.map((example) => example.genreId))],
    examples: all.slice(offset, offset + limit),
  };
}
import { patternFromGenre } from "../src/data/genreMix";
