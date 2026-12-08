import { STRING_INSTRUMENT_IDS, STRING_SITUATION_IDS, type StringInstrument, type StringSituation } from "../src/data/stringTechniques";
import { z } from "zod";
import { clonePattern, findGenre, listGenres } from "./library";
function unknownGenre(wanted: string): string {
  const ids = listGenres({ limit: 500 }).genres.map((genre) => genre.id);
  const tokens = wanted.trim().toLowerCase().split(/[^a-z0-9]+/).filter((token) => token.length >= 3);
  const near = ids.filter((id) => tokens.some((token) => id.includes(token))).slice(0, 3);
  return (
    `no genre "${wanted}" — list_genres returns all ${ids.length} of them with names and categories` +
    (near.length ? `; closest: ${near.map((id) => `"${id}"`).join(", ")}` : "")
  );
}
import { type Gs1PatchRoute } from "../src/audio/gs1/gs1PatchCode";
import { gs1ParameterReadings, gs1RouteOverrideReadings, gs1RouteReadings, mergeGs1Overrides, type ResolvedGs1Overrides } from "../src/audio/gs1/gs1ParamOverrides";
import { DEFAULT_PARAMS, MAX_ROUTES } from "../vendor/gs1/src/audio/params";
import { readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { ProgressReporter } from "./render/progress";
import type { SequencerPattern } from "../src/types/genre";
export function json(value: unknown): { content: Array<{ type: "text"; text: string }> } {
  return { content: [{ type: "text", text: JSON.stringify(value, null, 2) }] };
}
export function failure(message: string): { content: Array<{ type: "text"; text: string }>; isError: true } {
  return { content: [{ type: "text", text: message }], isError: true };
}
export function describeGs1Sound(input: {
  source: "code" | "lane" | "table";
  shareCode: string | null;
  tablePatch: string | null;
  params: Record<number, number>;
  routes: Gs1PatchRoute[];
  overrides: ResolvedGs1Overrides | undefined;
  includeUnchanged: boolean;
  instrument: string | null;
  track: string | null;
}): Record<string, unknown> {
  const baseKind = input.source === "table" ? "table patch" : "share code";
  const parameters = gs1ParameterReadings(input.params, input.overrides, baseKind, input.includeUnchanged);
  const routes = gs1RouteReadings(input.routes);
  const overrideCount = (input.overrides?.parameters.length ?? 0) + (input.overrides?.routes.length ?? 0);
  const effective = mergeGs1Overrides(input.params, input.overrides);
  const total = Object.keys(DEFAULT_PARAMS).length;
  const changed = Object.entries(effective).filter(([id, value]) => value !== DEFAULT_PARAMS[Number(id)]).length;
  const base =
    input.source === "table"
      ? `the instrument table's "${String(input.tablePatch)}"`
      : input.source === "lane"
        ? "its own share code"
        : "this share code";
  return {
    ...(input.track ? { track: input.track } : {}),
    instrument: input.instrument,
    voiced: true,
    patch: { kind: base, shareCode: input.shareCode, tablePatch: input.tablePatch, parametersChanged: changed, parametersAtDefault: total - changed },
    overrides:
      overrideCount > 0
        ? { parameters: gs1ParameterReadings({}, input.overrides, baseKind, true), routes: gs1RouteOverrideReadings(input.overrides?.routes) }
        : null,
    parameters,
    routes,
    detail:
      `${input.track ? `lane "${input.track}"` : "this code"} plays ${base}: ` +
      `${changed} of ${total} parameters away from the synth's default patch` +
      (overrideCount > 0 ? `, ${overrideCount} of them written as overrides` : "") +
      (routes.length > 0 ? `, and ${routes.length} modulation row${routes.length === 1 ? "" : "s"}` : ""),
  };
}
const patternSchema = z
  .object({
    genre_id: z.string().describe("which genre this pattern came from (used for naming and the mix)"),
    bpm: z.number().min(20).max(300),
    scale: z.string().default("C minor"),
    swing: z.number().min(0).max(100).optional(),
    timeSignature: z.string().optional(),
    resolution: z.enum(["1/8", "1/16", "1/32"]).optional(),
    totalSteps: z.number().int().positive().optional(),
    tracks: z
      .array(
        z
          .object({
            track_id: z.string(),
            name: z.string().default(""),
            instrument: z.string().default(""),
            gs1Patch: z .string() .optional() .describe('a GS-1 patch share code ("gs1.1.…", from the synth\'s gs1.patch.get) for this lane — overrides the instrument table'),
            gs1PatchOverrides: z
              .object({
                parameters: z .record(z.string(), z.number()) .optional() .describe('Param name ("FILTER_CUTOFF") or numeric id ("14") → the engine\'s own value; ranges are the engine\'s, not PARAM_SPECS\'s'),
                routes: z
                  .array(
                    z.object({
                      index: z.number().int().min(0).max(MAX_ROUTES - 1).optional(),
                      src: z.union([z.number().int(), z.string()]),
                      dst: z.union([z.number().int(), z.string()]),
                      amount: z.number(),
                      enabled: z.boolean().optional(),
                    })
                  )
                  .optional()
                  .describe("modulation rows written on top of the base patch, by slot"),
              })
              .optional()
              .describe("per-parameter overrides applied at the one GS-1 resolution seam, beside `gs1Patch`"),
            steps: z.array(z.number()),
            velocity: z.array(z.number()).optional(),
            pitch: z .array(z.number().nullable()) .optional()
              .describe(
                "The **root note of each step** — one MIDI number per step, or null where there is none. This is the single line. **A step that also has a `pitches` entry sounds that entry, not this one**; see `pitches` for chords."
              ),
            pitches: z .array(z.array(z.number()).nullable()) .optional()
              .describe(
                "A **chord per step**: an array of MIDI numbers, or null. **When a step has one it is what sounds** — the renderers play it verbatim, so a `pitch` at that step is not what you hear. Use `pitches` for chords and `pitch` for a single line; you do not have to set both."
              ),
            gate: z.array(z.number()).optional(),
            ratchet: z.array(z.number()).optional(),
            probability: z.array(z.number()).optional(),
            pan: z.number().min(-1).max(1).optional(),
            swing: z.number().min(-50).max(50).optional(),
            sendA: z.number().min(0).max(1).optional(),
            sendB: z.number().min(0).max(1).optional(),
            volume: z.number().optional(),
          })
          .passthrough()
      )
      .min(1),
  })
  .passthrough();
export const customGenreSchema = z
  .object({
    id: z.string().describe("the id it is saved under — saving the same id again replaces the first"),
    name: z.string(),
    category: z.string().describe("one of the categories list_categories returns"),
    isCustom: z.literal(true).describe("a custom genre rather than a library one"),
    sequencer_pattern: z.object({}).passthrough().describe("the genre's tracks, tempo and scale, kept as given"),
  })
  .passthrough();
export const opSchema = z.discriminatedUnion("op", [
  z.object({ op: z.literal("set_step"), track: z.string(), step: z.number().int(), velocity: z.number().optional(), pitch: z.number().optional(), gate: z.number().optional() }),
  z.object({ op: z.literal("clear_step"), track: z.string(), step: z.number().int() }),
  z.object({ op: z.literal("set_velocity"), track: z.string(), step: z.number().int(), velocity: z.number() }),
  z.object({ op: z.literal("set_pitch"), track: z.string(), step: z.number().int(), pitch: z.number() }),
  z.object({ op: z.literal("set_gate"), track: z.string(), step: z.number().int(), gate: z.number() }),
  z.object({ op: z.literal("transpose"), semitones: z.number().int(), tracks: z.array(z.string()).optional() }),
  z.object({ op: z.literal("humanize"), amount: z.number().min(0).max(1).optional(), velocityAmount: z.number().min(0).max(1).optional(), seed: z.number().int().optional(), tracks: z.array(z.string()).optional() }),
  z.object({ op: z.literal("swing"), amount: z.number().min(0).max(100) }),
  z.object({ op: z.literal("add_lane"), track: z.string().max(40), laneId: z.string().max(60).optional(), from: z.string().max(60).optional(), name: z.string().max(60).optional() }),
  z.object({
    op: z.literal("set_chord_progression"),
    track: z.string().optional(),
    chords: z.array(z.array(z.number().int().min(0).max(127))).min(1),
    velocity: z.number().int().min(1).max(127).optional(),
  }),
  z.object({ op: z.literal("clear_track"), track: z.string() }),
  z.object({ op: z.literal("copy_track"), from: z.string(), to: z.string() }),
  z.object({
    op: z.literal("transform_pattern"),
    variant: z.enum(["arp", "strum"]).describe("arp arpeggiates each held chord from the app's own engine; strum spreads its notes across steps"),
    track: z.string().describe("the lane whose held chords are transformed, by laneId first then by kind"),
    pattern: z.enum(["up", "down", "up_down", "random", "converge"]).optional().describe("arp only; random is refused because the pure engine cannot reproduce its order"),
    rate: z.enum(["1/8", "1/16", "1/8T", "1/16T"]).optional().describe("arp only; how many steps each note takes, 1/8 being two"),
    octaves: z.number().int().min(1).max(3).optional().describe("arp only; the octave spread the panel offers"),
    gate: z.number().min(0.2).max(1).optional().describe("arp only; note length as a fraction of a step"),
    direction: z.enum(["down", "up", "alternate"]).optional().describe("strum only; alternate flips direction per held chord"),
    speedMs: z.number().min(10).max(80).optional().describe("strum only; the delay between notes, quantized to the pattern's own step grid"),
  }),
]);
function patternFromArgs(args: { genreId?: string; pattern?: unknown }): SequencerPattern | null {
  if (args.pattern) return args.pattern as SequencerPattern;
  if (args.genreId) {
    const genre = findGenre(args.genreId);
    if (genre?.sequencer_pattern) return clonePattern(genre.sequencer_pattern);
  }
  return null;
}
export function instrumentsByPart(value: unknown): Record<number, string> | undefined {
  if (!Array.isArray(value) || value.length === 0) return undefined;
  const byPart: Record<number, string> = {};
  for (const entry of value as Array<{ partIndex?: unknown; instrument?: unknown }>) {
    const index = Number(entry?.partIndex);
    const instrument = typeof entry?.instrument === "string" ? entry.instrument : "";
    if (!Number.isInteger(index) || index < 0 || instrument.trim() === "") continue;
    byPart[index] = instrument;
  }
  return Object.keys(byPart).length === 0 ? undefined : byPart;
}
export const situationsArgument = z
  .array(
    z.object({
      partIndex: z.number().int().min(0),
      instrument: z.enum(STRING_INSTRUMENT_IDS).describe("the string instrument this part is"),
      situation: z.enum(STRING_SITUATION_IDS).describe("what the music is doing — a sustained bed, a legato line, short repeating notes, a plucked walking line, tremolo tension, an accent"),
    })
  )
  .optional()
  .describe(
    'the musical situation each part is, by part index: `[{partIndex:2, instrument:"contrabass", situation:"plucked-walking"}]`. The playing technique is then **chosen** by the written rule table and the chosen recording is put on the created track — so a caller does not have to know that a pluck is `Pizz` in one library and `pizz` in another, or that `spiccato` has no mirrored bytes and falls back to `pizzicato`. The reply carries the reading per part under `situations`: the technique, the asset, whether it was the first choice, what a fallback fell from, the register, the note-length verdict and the velocity layers. A part given both this and `instruments` has the situation applied, and the conflict is reported'
  );
export function situationsByPart(
  value: unknown
): Record<number, { instrument: StringInstrument; situation: StringSituation }> | undefined {
  if (!Array.isArray(value) || value.length === 0) return undefined;
  const byPart: Record<number, { instrument: StringInstrument; situation: StringSituation }> = {};
  for (const entry of value as Array<{ partIndex?: unknown; instrument?: unknown; situation?: unknown }>) {
    const index = Number(entry?.partIndex);
    const instrument = entry?.instrument;
    const situation = entry?.situation;
    if (!Number.isInteger(index) || index < 0) continue;
    if (!STRING_INSTRUMENT_IDS.includes(instrument as StringInstrument)) continue;
    if (!STRING_SITUATION_IDS.includes(situation as StringSituation)) continue;
    byPart[index] = { instrument: instrument as StringInstrument, situation: situation as StringSituation };
  }
  return Object.keys(byPart).length === 0 ? undefined : byPart;
}
export function unknownArguments(
  inputSchema: Record<string, unknown>,
  args: Record<string, unknown>
): string[] {
  const declared = new Set(Object.keys(inputSchema));
  return Object.keys(args).filter((key) => !declared.has(key));
}
export interface ToolDefinition {
  name: string;
  title: string;
  description: string;
  readOnly: boolean;
  inputSchema: Record<string, z.ZodTypeAny>;
  handler: (args: Record<string, unknown>, ctx?: ToolContext) => Promise<unknown> | unknown;
}
export interface ToolContext { progress?: ProgressReporter; }
export function estimateKey(pattern: { tracks?: Array<{ pitch?: Array<number | null>; pitches?: Array<number[] | null> }> }): Record<string, unknown> {
  const histogram = new Array(12).fill(0);
  let notes = 0;
  for (const track of pattern.tracks ?? []) {
    for (const value of track.pitch ?? []) {
      if (typeof value === "number" && value > 0) {
        histogram[value % 12] += 1;
        notes += 1;
      }
    }
    for (const stack of track.pitches ?? []) {
      for (const value of stack ?? []) {
        if (typeof value === "number" && value > 0) {
          histogram[value % 12] += 1;
          notes += 1;
        }
      }
    }
  }
  if (!notes) return { error: "this pattern carries no pitches to estimate a key from", notes: 0 };
  const major = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
  const minor = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
  const correlate = (profile: number[], tonic: number) => {
    const rotated = profile.map((_, index) => profile[(index - tonic + 12) % 12]);
    const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
    const hm = mean(histogram);
    const pm = mean(rotated);
    let num = 0;
    let hd = 0;
    let pd = 0;
    for (let i = 0; i < 12; i += 1) {
      num += (histogram[i] - hm) * (rotated[i] - pm);
      hd += (histogram[i] - hm) ** 2;
      pd += (rotated[i] - pm) ** 2;
    }
    return hd && pd ? num / Math.sqrt(hd * pd) : 0;
  };
  const names = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  let best = { tonic: 0, mode: "major", fit: -2 };
  for (let tonic = 0; tonic < 12; tonic += 1) {
    for (const [mode, profile] of [["major", major], ["minor", minor]] as const) {
      const fit = correlate(profile as number[], tonic);
      if (fit > best.fit) best = { tonic, mode, fit };
    }
  }
  return {
    tonic: names[best.tonic],
    mode: best.mode,
    fit: Number(best.fit.toFixed(3)),
    notes,
    histogram: Object.fromEntries(names.map((name, index) => [name, histogram[index]])),
    note: "estimated from the pattern's pitches; `fit` is a correlation, so a sparse pattern reports a low fit rather than certainty",
  };
}
export function changelog(): unknown {
  const file = path.resolve("public/changelog.json");
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    return { error: `could not read ${file}: ${(error as Error).message}` };
  }
}
