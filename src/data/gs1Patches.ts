import { Param, PARAM_SPECS, type ParamId } from "../../vendor/gs1/src/audio/params";
export type Gs1Patch = Record<number, number>;
export interface Gs1PatchVoice { params: Gs1Patch; velToCutoff?: number; }
export function gs1VelocityRoute(velToCutoff: number | undefined): { src: number; dst: number; amount: number } | null {
  if (!velToCutoff || !Number.isFinite(velToCutoff)) return null;
  return { src: 3, dst: 0, amount: Number((velToCutoff / 4).toFixed(4)) };
}
export type Gs1PatchName =
  | "warmPad"
  | "electricPiano"
  | "sustainedStrings"
  | "cleanPluck"
  | "supersawStack"
  | "drivenGuitar"
  | "analogLead"
  | "squareLead"
  | "acidLead"
  | "bellMallet"
  | "organStack"
  /** The organ as a UK-garage lead plays it — see the patch body and `GENRE_GS1_PATCH_OVERRIDES`. */
  | "organStab"
  /** Quieter strings for a genre whose own part sits under the mix (`disco`). */
  | "discoStrings"
  /** A brass lead that carries (`reggaeton`). */
  | "brassLead"
  /** Dub techno's own hollow lead stab. */
  | "dubStab"
  /** Ambient techno's wide strings wash — see the patch body for the trade it records. */
  | "ambientStrings"
  /** A plain sine lead, for the instruments that name one. */
  | "sineLead"
  | "sampleTexture"
  | "sampleSurface";
export const GS1_PATCHES: Record<Gs1PatchName, Gs1Patch> = {
  sampleSurface: {
    [Param.OSC1_ON]: 1,
    [Param.OSC1_WAVE]: 9, // sample
    [Param.OSC1_LEVEL]: 0.85,
    [Param.SMP_ROOT]: 60,
    [Param.SMP_MODE]: 0,
    [Param.FILTER_TYPE]: 1,
    [Param.FILTER_CUTOFF]: 7000,
    [Param.FILTER_RES]: 0.8,
    [Param.FILTER_ENV_AMT]: 0.2,
    [Param.ENV_ATTACK]: 0.004,
    [Param.ENV_DECAY]: 0.12,
    [Param.ENV_SUSTAIN]: 0.05,
    [Param.ENV_RELEASE]: 0.25,
    [Param.PATCH_GAIN]: 2.4,
  },
  sampleTexture: {
    [Param.OSC1_ON]: 1,
    [Param.OSC1_WAVE]: 9, // sample
    [Param.OSC1_LEVEL]: 0.9,
    [Param.SMP_ROOT]: 60,
    [Param.SMP_MODE]: 0,
    [Param.FILTER_TYPE]: 1,
    [Param.FILTER_CUTOFF]: 9000,
    [Param.FILTER_RES]: 0.1,
    [Param.FILTER_ENV_AMT]: 0.15,
    [Param.ENV_ATTACK]: 0.002,
    [Param.ENV_DECAY]: 0.6,
    [Param.ENV_SUSTAIN]: 0.6,
    [Param.ENV_RELEASE]: 0.25,
    [Param.PATCH_GAIN]: 0.6,
  },
  warmPad: {
    [Param.OSC1_ON]: 1,
    [Param.OSC1_WAVE]: 2, // saw
    [Param.OSC1_LEVEL]: 0.6,
    [Param.OSC1_DETUNE]: 7,
    [Param.OSC1_UNISON]: 3,
    [Param.OSC1_SPREAD]: 0.5,
    [Param.OSC2_ON]: 1,
    [Param.OSC2_WAVE]: 2,
    [Param.OSC2_LEVEL]: 0.5,
    [Param.OSC2_DETUNE]: -8,
    [Param.FILTER_TYPE]: 0, // ladder — the round one, not the surgical one
    [Param.FILTER_CUTOFF]: 1500,
    [Param.FILTER_RES]: 0.18,
    [Param.FILTER_ENV_AMT]: 0.3,
    [Param.FILTER_KBD]: 0.25,
    [Param.ENV_ATTACK]: 0.15,
    [Param.ENV_DECAY]: 1.2,
    [Param.ENV_SUSTAIN]: 0.85,
    [Param.ENV_RELEASE]: 1.6,
    [Param.PATCH_GAIN]: 0.5,
  },
  electricPiano: {
    [Param.OSC1_ON]: 1,
    [Param.OSC1_WAVE]: 1, // triangle
    [Param.OSC1_LEVEL]: 0.7,
    [Param.OSC2_ON]: 1,
    [Param.OSC2_WAVE]: 0,
    [Param.OSC2_PITCH]: 12,
    [Param.OSC2_LEVEL]: 0.28,
    [Param.OSC_FM]: 0.18,
    [Param.FILTER_TYPE]: 0,
    [Param.FILTER_CUTOFF]: 3200,
    [Param.FILTER_RES]: 0.1,
    [Param.FILTER_ENV_AMT]: 0.45,
    [Param.FILTER_KBD]: 0.5,
    [Param.ENV_ATTACK]: 0.004,
    [Param.ENV_DECAY]: 1.4,
    [Param.ENV_SUSTAIN]: 0.32,
    [Param.ENV_RELEASE]: 0.5,
    [Param.PATCH_GAIN]: 1.1,
  },
  sustainedStrings: { [Param.OSC1_ON]: 1, [Param.OSC1_WAVE]: 2, [Param.OSC1_LEVEL]: 0.62, [Param.OSC1_UNISON]: 2, [Param.OSC1_SPREAD]: 0.3, [Param.OSC2_ON]: 1, [Param.OSC2_WAVE]: 2, [Param.OSC2_LEVEL]: 0.2, [Param.OSC2_DETUNE]: -11, [Param.FILTER_TYPE]: 0, [Param.FILTER_CUTOFF]: 3400, [Param.FILTER_RES]: 0.12, [Param.FILTER_ENV_AMT]: 0.12, [Param.FILTER_KBD]: 0.35, [Param.ENV_ATTACK]: 0.32, [Param.ENV_DECAY]: 0.9, [Param.ENV_SUSTAIN]: 0.9, [Param.ENV_RELEASE]: 1.1, [Param.LFO_ON]: 1, [Param.LFO_WAVE]: 0, [Param.LFO_RATE]: 5.2, [Param.LFO_DEPTH]: 0.12, [Param.LFO_TARGET]: Param.OSC1_PITCH, [Param.PATCH_GAIN]: 0.45 },
  cleanPluck: { [Param.OSC1_ON]: 1, [Param.OSC1_WAVE]: 1, [Param.OSC1_LEVEL]: 1, [Param.OSC2_ON]: 1, [Param.OSC2_WAVE]: 2, [Param.OSC2_LEVEL]: 0.3, [Param.OSC2_DETUNE]: 4, [Param.FILTER_TYPE]: 0, [Param.FILTER_CUTOFF]: 2700, [Param.FILTER_RES]: 0.22, [Param.FILTER_ENV_AMT]: 0.3, [Param.FILTER_KBD]: 0.45, [Param.ENV_ATTACK]: 0.002, [Param.ENV_DECAY]: 0.35, [Param.ENV_SUSTAIN]: 0.1, [Param.ENV_RELEASE]: 0.28, [Param.PATCH_GAIN]: 0.6 },
  supersawStack: { [Param.OSC1_ON]: 1, [Param.OSC1_WAVE]: 2, [Param.OSC1_LEVEL]: 0.55, [Param.OSC1_UNISON]: 7, [Param.OSC1_SPREAD]: 0.45, [Param.OSC2_ON]: 1, [Param.OSC2_WAVE]: 2, [Param.OSC2_LEVEL]: 0.45, [Param.OSC2_UNISON]: 5, [Param.OSC2_SPREAD]: 0.4, [Param.OSC2_DETUNE]: -14, [Param.FILTER_TYPE]: 0, [Param.FILTER_CUTOFF]: 6500, [Param.FILTER_RES]: 0.1, [Param.FILTER_ENV_AMT]: 0.2, [Param.ENV_ATTACK]: 0.02, [Param.ENV_DECAY]: 0.6, [Param.ENV_SUSTAIN]: 0.9, [Param.ENV_RELEASE]: 0.7, [Param.PATCH_GAIN]: 2.4 },
  drivenGuitar: {
    [Param.OSC1_ON]: 1,
    [Param.OSC1_WAVE]: 2,
    [Param.OSC1_LEVEL]: 0.7,
    [Param.OSC1_UNISON]: 2,
    [Param.OSC1_SPREAD]: 0.3,
    [Param.OSC2_ON]: 1,
    [Param.OSC2_WAVE]: 3, // square
    [Param.OSC2_LEVEL]: 0.3,
    [Param.OSC2_PITCH]: -12,
    [Param.FILTER_TYPE]: 0,
    [Param.FILTER_CUTOFF]: 2100,
    [Param.FILTER_RES]: 0.3,
    [Param.FILTER_DRIVE]: 0.62,
    [Param.FILTER_ENV_AMT]: 0.35,
    [Param.FILTER_KBD]: 0.3,
    [Param.ENV_ATTACK]: 0.003,
    [Param.ENV_DECAY]: 0.5,
    [Param.ENV_SUSTAIN]: 0.7,
    [Param.ENV_RELEASE]: 0.25,
    [Param.PATCH_GAIN]: 0.5,
  },
  analogLead: { [Param.OSC1_ON]: 1, [Param.OSC1_WAVE]: 2, [Param.OSC1_LEVEL]: 0.8, [Param.OSC1_UNISON]: 2, [Param.OSC1_SPREAD]: 0.25, [Param.OSC2_ON]: 1, [Param.OSC2_WAVE]: 2, [Param.OSC2_DETUNE]: 9, [Param.OSC2_LEVEL]: 0.22, [Param.FILTER_TYPE]: 0, [Param.FILTER_CUTOFF]: 1900, [Param.FILTER_RES]: 0.35, [Param.FILTER_ENV_AMT]: 0.25, [Param.FILTER_KBD]: 0.4, [Param.ENV_ATTACK]: 0.006, [Param.ENV_DECAY]: 0.4, [Param.ENV_SUSTAIN]: 0.8, [Param.ENV_RELEASE]: 0.3, [Param.GLIDE]: 0.18, [Param.PATCH_GAIN]: 0.35 },
  squareLead: { [Param.OSC1_ON]: 1, [Param.OSC1_WAVE]: 3, [Param.OSC1_LEVEL]: 0.72, [Param.OSC1_PW]: 0.42, [Param.OSC2_ON]: 1, [Param.OSC2_WAVE]: 3, [Param.OSC2_LEVEL]: 0.4, [Param.OSC2_DETUNE]: -7, [Param.OSC2_PW]: 0.58, [Param.FILTER_TYPE]: 0, [Param.FILTER_CUTOFF]: 3000, [Param.FILTER_RES]: 0.2, [Param.FILTER_ENV_AMT]: 0.4, [Param.ENV_ATTACK]: 0.01, [Param.ENV_DECAY]: 0.5, [Param.ENV_SUSTAIN]: 0.78, [Param.ENV_RELEASE]: 0.35, [Param.PATCH_GAIN]: 0.5 },
  acidLead: { [Param.OSC1_ON]: 1, [Param.OSC1_WAVE]: 2, [Param.OSC1_LEVEL]: 0.85, [Param.OSC2_ON]: 0, [Param.FILTER_TYPE]: 0, [Param.FILTER_CUTOFF]: 900, [Param.FILTER_RES]: 0.82, [Param.FILTER_DRIVE]: 0.35, [Param.FILTER_ENV_AMT]: 0.75, [Param.FILTER_KBD]: 0.55, [Param.ENV_ATTACK]: 0.002, [Param.ENV_DECAY]: 0.28, [Param.ENV_SUSTAIN]: 0.15, [Param.ENV_RELEASE]: 0.15, [Param.GLIDE]: 0.3, [Param.PATCH_GAIN]: 0.5 },
  bellMallet: {
    [Param.OSC1_ON]: 1,
    [Param.OSC1_WAVE]: 0, // sine
    [Param.OSC1_LEVEL]: 0.95,
    [Param.OSC2_ON]: 1,
    [Param.OSC2_WAVE]: 0,
    [Param.OSC2_PITCH]: 12,
    [Param.OSC2_LEVEL]: 0.16,
    [Param.OSC_FM]: 0.12,
    [Param.FILTER_TYPE]: 0,
    [Param.FILTER_CUTOFF]: 6000,
    [Param.FILTER_RES]: 0.05,
    [Param.ENV_ATTACK]: 0.002,
    [Param.ENV_DECAY]: 1.6,
    [Param.ENV_SUSTAIN]: 0.02,
    [Param.ENV_RELEASE]: 1.8,
    [Param.PATCH_GAIN]: 0.6,
  },
  organStab: {
    [Param.OSC1_ON]: 1,
    [Param.OSC1_WAVE]: 1, // triangle — a drawbar registration's steeply falling partials, not a pulse's 1/n series
    [Param.OSC1_LEVEL]: 0.6,
    [Param.OSC1_SUB]: 1,
    [Param.OSC1_SUB_LEVEL]: 0.22,
    [Param.OSC2_ON]: 1,
    [Param.OSC2_WAVE]: 0, // sine — a drawbar partial, not a second voice
    [Param.OSC2_PITCH]: 19,
    [Param.OSC2_LEVEL]: 0.34,
    [Param.FILTER_TYPE]: 0, // ladder
    [Param.FILTER_CUTOFF]: 5200,
    [Param.FILTER_RES]: 0.14,
    [Param.FILTER_ENV_AMT]: 0.12,
    [Param.FILTER_KBD]: 0.3,
    [Param.ENV_ATTACK]: 0.014,
    [Param.ENV_DECAY]: 0.22,
    [Param.ENV_SUSTAIN]: 0.7,
    [Param.ENV_RELEASE]: 1.3,
    [Param.PATCH_GAIN]: 0.46,
  },
  discoStrings: { [Param.OSC1_ON]: 1, [Param.OSC1_WAVE]: 2, [Param.OSC1_LEVEL]: 0.6, [Param.OSC1_UNISON]: 2, [Param.OSC1_SPREAD]: 0.28, [Param.OSC2_ON]: 1, [Param.OSC2_WAVE]: 2, [Param.OSC2_LEVEL]: 0.18, [Param.OSC2_DETUNE]: -9, [Param.FILTER_TYPE]: 0, [Param.FILTER_CUTOFF]: 3400, [Param.FILTER_RES]: 0.12, [Param.FILTER_ENV_AMT]: 0.1, [Param.FILTER_KBD]: 0.3, [Param.ENV_ATTACK]: 0.28, [Param.ENV_DECAY]: 0.9, [Param.ENV_SUSTAIN]: 0.9, [Param.ENV_RELEASE]: 1.1, [Param.LFO_ON]: 1, [Param.LFO_WAVE]: 0, [Param.LFO_RATE]: 5.2, [Param.LFO_DEPTH]: 0.1, [Param.LFO_TARGET]: Param.OSC1_PITCH, [Param.PATCH_GAIN]: 0.06 },
  brassLead: { [Param.OSC1_ON]: 1, [Param.OSC1_WAVE]: 2, [Param.OSC1_LEVEL]: 0.85, [Param.OSC1_UNISON]: 2, [Param.OSC1_SPREAD]: 0.2, [Param.OSC2_ON]: 1, [Param.OSC2_WAVE]: 2, [Param.OSC2_DETUNE]: 7, [Param.OSC2_LEVEL]: 0.24, [Param.FILTER_TYPE]: 0, [Param.FILTER_CUTOFF]: 2000, [Param.FILTER_RES]: 0.28, [Param.FILTER_ENV_AMT]: 0.3, [Param.FILTER_KBD]: 0.4, [Param.ENV_ATTACK]: 0.05, [Param.ENV_DECAY]: 0.3, [Param.ENV_SUSTAIN]: 0.85, [Param.ENV_RELEASE]: 0.35, [Param.PATCH_GAIN]: 0.6 },
  dubStab: {
    [Param.OSC1_ON]: 1,
    [Param.OSC1_WAVE]: 3, // pulse — hollow, and the resonant filter does the rest
    [Param.OSC1_LEVEL]: 0.5,
    [Param.OSC2_ON]: 1,
    [Param.OSC2_WAVE]: 1,
    [Param.OSC2_PITCH]: -12,
    [Param.OSC2_LEVEL]: 0.25,
    [Param.FILTER_TYPE]: 0,
    [Param.FILTER_CUTOFF]: 900,
    [Param.FILTER_RES]: 0.62,
    [Param.FILTER_ENV_AMT]: 0.5,
    [Param.FILTER_KBD]: 0.25,
    [Param.ENV_ATTACK]: 0.004,
    [Param.ENV_DECAY]: 0.16,
    [Param.ENV_SUSTAIN]: 0.25,
    [Param.ENV_RELEASE]: 0.3,
    [Param.PATCH_GAIN]: 0.55,
  },
  ambientStrings: { [Param.OSC1_ON]: 1, [Param.OSC1_WAVE]: 2, [Param.OSC1_LEVEL]: 0.62, [Param.OSC1_UNISON]: 5, [Param.OSC1_SPREAD]: 0.62, [Param.OSC2_ON]: 1, [Param.OSC2_WAVE]: 2, [Param.OSC2_LEVEL]: 0.42, [Param.OSC2_DETUNE]: -11, [Param.FILTER_TYPE]: 0, [Param.FILTER_CUTOFF]: 3400, [Param.FILTER_RES]: 0.12, [Param.FILTER_ENV_AMT]: 0.25, [Param.FILTER_KBD]: 0.35, [Param.ENV_ATTACK]: 0.32, [Param.ENV_DECAY]: 0.9, [Param.ENV_SUSTAIN]: 0.9, [Param.ENV_RELEASE]: 1.1, [Param.LFO_ON]: 1, [Param.LFO_WAVE]: 0, [Param.LFO_RATE]: 5.2, [Param.LFO_DEPTH]: 0.12, [Param.LFO_TARGET]: Param.OSC1_PITCH, [Param.PATCH_GAIN]: 0.5 },
  sineLead: {
    [Param.OSC1_ON]: 1,
    [Param.OSC1_WAVE]: 0, // sine
    [Param.OSC1_LEVEL]: 0.9,
    [Param.OSC2_ON]: 1,
    [Param.OSC2_WAVE]: 0,
    [Param.OSC2_PITCH]: 12,
    [Param.OSC2_LEVEL]: 0.14,
    [Param.FILTER_TYPE]: 0,
    [Param.FILTER_CUTOFF]: 4200,
    [Param.FILTER_RES]: 0.08,
    [Param.FILTER_ENV_AMT]: 0.1,
    [Param.FILTER_KBD]: 0.3,
    [Param.ENV_ATTACK]: 0.01,
    [Param.ENV_DECAY]: 0.4,
    [Param.ENV_SUSTAIN]: 0.85,
    [Param.ENV_RELEASE]: 0.4,
    [Param.PATCH_GAIN]: 0.9,
  },
  organStack: {
    [Param.OSC1_ON]: 1,
    [Param.OSC1_WAVE]: 1,
    [Param.OSC1_LEVEL]: 0.62,
    [Param.OSC1_SUB]: 1,
    [Param.OSC1_SUB_LEVEL]: 0.28,
    [Param.OSC2_ON]: 1,
    [Param.OSC2_WAVE]: 0,
    [Param.OSC2_PITCH]: 12,
    [Param.OSC2_LEVEL]: 0.24,
    [Param.FILTER_TYPE]: 0, // ladder — the round one, like the native preset's gentle Q
    [Param.FILTER_CUTOFF]: 4800,
    [Param.FILTER_RES]: 0.12,
    [Param.FILTER_ENV_AMT]: 0.12,
    [Param.FILTER_KBD]: 0.3,
    [Param.ENV_ATTACK]: 0.006,
    [Param.ENV_DECAY]: 0.06,
    [Param.ENV_SUSTAIN]: 0.95,
    [Param.ENV_RELEASE]: 0.28,
    [Param.PATCH_GAIN]: 0.42,
  },
};
export const GS1_PATCH_VELOCITY_TO_CUTOFF: Partial<Record<Gs1PatchName, number>> = { warmPad: 1, electricPiano: 1.8, cleanPluck: 1.6, supersawStack: 0.9, drivenGuitar: 1.65, organStack: 0.7, analogLead: 1.8, sustainedStrings: 1.2, squareLead: 1, acidLead: 2.2, bellMallet: 1.3, sineLead: 0.8, sampleSurface: 0.65, sampleTexture: 0.5, organStab: 0.7, discoStrings: 1.2, brassLead: 1.8, dubStab: 1.8, ambientStrings: 1.2 };
export const GS1_PATCH_GAIN_MAX = 3;
export type Gs1Routing = | { patch: Gs1PatchName } | { native: true; reason: string };
const native = (reason: string): Gs1Routing => ({ native: true, reason });
export const GS1_CHORDS_ROUTING: Record<string, Gs1Routing> = { warm_pad: { patch: "warmPad" }, rhodes_ep: { patch: "electricPiano" }, guitar_lead: { patch: "cleanPluck" }, supersaw: { patch: "supersawStack" }, distorted_guitar: { patch: "drivenGuitar" }, m1_organ: { patch: "organStack" }, brass_synth: { patch: "analogLead" }, strings_lead: { patch: "sustainedStrings" }, piano_lead: native("an acoustic piano is body + hammer noise; the native preset models that, a subtractive patch cannot"), vibraphone: native("a struck metal bar needs inharmonic partials and a mallet transient; kept on the engine that has them"), marimba_lead: native("a wooden bar's identity is its attack noise and short decay, which the native preset already provides"), accordion_lead: native("reedy acoustic timbre; no subtractive analogue worth the switch") };
export const GS1_LEAD_ROUTING: Record<string, Gs1Routing> = {
  saw_lead: { patch: "analogLead" },
  square_lead: { patch: "squareLead" },
  pluck_synth: { patch: "cleanPluck" },
  pluck_string: { patch: "cleanPluck" },
  guitar_lead: { patch: "cleanPluck" },
  supersaw: { patch: "supersawStack" },
  strings_lead: { patch: "sustainedStrings" },
  acid_303: { patch: "acidLead" },
  growl_lead: { patch: "drivenGuitar" },
  fm_lead: { patch: "bellMallet" },
  bell_lead: { patch: "bellMallet" },
  cowbell_lead: { patch: "bellMallet" },
  sine_lead: { patch: "sineLead" },
  organ_lead: { patch: "organStack" },
  brass_synth: { patch: "analogLead" },
  warm_pad: { patch: "warmPad" },
  piano_lead: native("acoustic piano; the native preset is the closer model"),
  brass_section: native("an ensemble section, not a synth brass patch — the native preset keeps the section character"),
  sax_lead: native("reedy acoustic instrument; subtractive synthesis has no honest analogue"),
  trumpet_lead: native("brass bore and breath noise; kept native"),
  muted_trumpet: native("the mute is the sound; kept native"),
  harmonica_lead: native("reed + hand cupping; kept native"),
  accordion_lead: native("free-reed acoustic instrument; kept native"),
  flute_lead: native("breath noise is the attack; kept native"),
  pan_flute: native("breathy wooden flute; kept native"),
  sitar_lead: native("sympathetic strings and buzzing bridge; kept native"),
  m1_organ: { patch: "organStack" },
};
export const GS1_TEXTURE_ROUTING: Record<string, Gs1Routing> = { vinyl_crackle: { patch: "sampleSurface" }, tape_hiss: { patch: "sampleSurface" }, vinyl_texture: { patch: "sampleTexture" }, vocal_chop: { patch: "sampleTexture" }, found_sound: { patch: "sampleTexture" } };
export function routingForRole(role: string | null | undefined): Record<string, Gs1Routing> | null {
  if (role === "chords") return GS1_CHORDS_ROUTING;
  if (role === "lead") return GS1_LEAD_ROUTING;
  if (role === "texture") return GS1_TEXTURE_ROUTING;
  return null;
}
export interface ResolvedGs1Patch { patch: Gs1PatchName; params: Gs1Patch; velToCutoff?: number; }
export function resolveGs1Patch(
  role: string | null | undefined,
  instrument: string | null | undefined,
  genreId?: string | null
): ResolvedGs1Patch | null {
  const routing = routingForRole(role);
  if (!routing || !instrument) return null;
  const entry = routing[instrument];
  if (!entry || !("patch" in entry)) return null;
  const override = genreId ? GENRE_GS1_PATCH_OVERRIDES[genreId]?.[instrument] : undefined;
  const patch = override ?? entry.patch;
  return { patch, params: GS1_PATCHES[patch], velToCutoff: GS1_PATCH_VELOCITY_TO_CUTOFF[patch] };
}
export const GENRE_GS1_PATCH_OVERRIDES: Record<string, Partial<Record<string, Gs1PatchName>>> = { "uk-garage": { m1_organ: "organStab" }, disco: { strings_lead: "discoStrings" }, reggaeton: { brass_synth: "brassLead" }, "dub-techno": { saw_lead: "dubStab" }, "ambient-techno": { strings_lead: "ambientStrings" } };
export function genreGs1Overrides(genreId: string): Partial<Record<string, Gs1PatchName>> {
  return GENRE_GS1_PATCH_OVERRIDES[genreId] ?? {};
}
export const GS1_ROLES = ["chords", "lead", "texture"] as const;
export function patchParamIds(): number[] {
  const ids = new Set<number>();
  for (const patch of Object.values(GS1_PATCHES)) {
    for (const key of Object.keys(patch)) ids.add(Number(key));
  }
  return [...ids].sort((a, b) => a - b);
}
export function paramSpec(id: number) {
  return PARAM_SPECS.find((s) => s.id === (id as ParamId));
}
