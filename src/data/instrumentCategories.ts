import { INSTRUMENT_PRESET_ALIASES } from "../audio/instrumentPresets";
import { gs1PatchFor } from "../audio/gs1/gs1Tracks";
export const INSTRUMENT_CATEGORY_IDS = ["keys", "synthLead", "bass", "guitarPluck", "brassWinds", "malletPerc", "padTexture", "drums", "fx"] as const;
export type InstrumentCategoryId = (typeof INSTRUMENT_CATEGORY_IDS)[number];
const CATEGORY_OVERRIDES: Record<string, InstrumentCategoryId> = {
  piano_lead: "keys",
  piano: "keys",
  acoustic_piano: "keys",
  grand_piano: "keys",
  rhodes: "keys",
  rhodes_ep: "keys",
  electric_piano: "keys",
  organ: "keys",
  organ_lead: "keys",
  m1_organ: "keys",
  hammond: "keys",
  hammond_organ: "keys",
  vibraphone: "malletPerc",
  vibes: "malletPerc",
  marimba: "malletPerc",
  marimba_lead: "malletPerc",
  bell_lead: "malletPerc",
  bells: "malletPerc",
  music_box: "malletPerc",
  cowbell: "malletPerc",
  cowbell_lead: "malletPerc",
  distorted_kick: "drums",
  noise_sweep: "fx",
  noise_rise: "fx",
  sweep: "fx",
  sweep_down: "fx",
  down_sweep: "fx",
  reverse_sweep: "fx",
  fx_riser: "fx",
  riser: "fx",
  sub_drop: "fx",
  drop: "fx",
  tape_stop: "fx",
  tape: "fx",
  laser_zap: "fx",
  laser: "fx",
  zap: "fx",
  reverse_cymbal: "fx",
  vinyl_crackle: "fx",
  vinyl: "fx",
  crackle: "fx",
  horn_stab: "brassWinds",
  stab: "brassWinds",
  growl: "synthLead",
  growl_lead: "synthLead",
  strings: "padTexture",
  string_section: "padTexture",
  strings_lead: "padTexture",
  warm_pad: "padTexture",
  pad: "padTexture",
  synth_pad: "padTexture",
  sitar_lead: "guitarPluck",
  nylon_guitar: "guitarPluck",
};
const PAD_EXACT = new Set(["pad", "synth_pad", "warm_pad", "strings", "string_section", "strings_lead"]);
function categorizeByRule(name: string): InstrumentCategoryId | null {
  if (PAD_EXACT.has(name) || name.endsWith("_pad")) return "padTexture";
  if (name.includes("bass") || name === "sub" || name === "808" || name === "808_sub" || name === "upright") return "bass";
  if (name.includes("guitar") || name.includes("pluck") || name.includes("sitar") || name.includes("banjo")) {
    return "guitarPluck";
  }
  if (name.includes("sax") || name.includes("trumpet") || name.includes("horn") || name.includes("brass") || name.includes("cornet")) {
    return "brassWinds";
  }
  if (name.includes("flute") || name.includes("harmonica") || name.includes("accordion") || name.includes("melodica")) {
    return "brassWinds";
  }
  if (name.includes("drum") || name.includes("kick") || name.includes("snare") || name.includes("hat") || name.includes("clap")) {
    return "drums";
  }
  if (name.includes("fx") || name.includes("sweep") || name.includes("riser") || name.includes("drop")) return "fx";
  if (
    name.includes("lead") ||
    name.includes("saw") ||
    name.includes("square") ||
    name.includes("pulse") ||
    name.includes("acid") ||
    name.includes("fm") ||
    name.includes("sine") ||
    name === "super_saw" ||
    name === "growl"
  ) {
    return "synthLead";
  }
  return null;
}
export function categoryForInstrument(name: string): InstrumentCategoryId {
  const override = CATEGORY_OVERRIDES[name];
  if (override) return override;
  return categorizeByRule(name) ?? "synthLead";
}
export interface CategorizedInstruments { id: InstrumentCategoryId; instruments: string[]; }
export function groupInstrumentsByCategory(
  names: readonly string[] = Object.keys(INSTRUMENT_PRESET_ALIASES)
): CategorizedInstruments[] {
  const buckets = new Map<InstrumentCategoryId, string[]>();
  for (const name of names) {
    const id = categoryForInstrument(name);
    const bucket = buckets.get(id);
    if (bucket) bucket.push(name);
    else buckets.set(id, [name]);
  }
  return INSTRUMENT_CATEGORY_IDS.filter((id) => buckets.has(id)).map((id) => ({
    id,
    instruments: (buckets.get(id) as string[]).sort((a, b) => a.localeCompare(b)),
  }));
}
export function isGs1Instrument(role: "chords" | "lead", name: string): boolean {
  return gs1PatchFor(role, name) !== null;
}
export function findCategorizationProblems(
  names: readonly string[] = Object.keys(INSTRUMENT_PRESET_ALIASES)
): string[] {
  const problems: string[] = [];
  const seen = new Map<string, InstrumentCategoryId>();
  for (const name of names) {
    const id = categoryForInstrument(name);
    if (!INSTRUMENT_CATEGORY_IDS.includes(id)) problems.push(`${name}: unknown category ${id}`);
    seen.set(name, id);
  }
  const grouped = groupInstrumentsByCategory(names).flatMap((g) => g.instruments);
  if (grouped.length !== names.length) {
    problems.push(`grouping lost instruments: ${names.length} in, ${grouped.length} out`);
  }
  const dupes = grouped.filter((name, i) => grouped.indexOf(name) !== i);
  if (dupes.length) problems.push(`duplicated across categories: ${[...new Set(dupes)].join(", ")}`);
  return problems;
}
