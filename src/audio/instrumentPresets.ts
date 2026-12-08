import { DEFAULT_SYNTH_PRESETS, SynthPreset } from "./PolySynth";
export const GLOBAL_DEFAULT_PRESET_KEY = "analogLead";
export const INSTRUMENT_PRESET_ALIASES: Record<string, string> = {
  saw_lead: "sawLead",
  square_lead: "squareLead",
  guitar_lead: "guitarLead",
  distorted_guitar: "distortedGuitar",
  flute_lead: "fluteLead",
  pluck_synth: "pluckSynth",
  warm_pad: "warmPad",
  rhodes_ep: "rhodesEp",
  m1_organ: "m1Organ",
  brass_synth: "brassSynth",
  sub_bass: "subBass",
  "808_bass": "bass808",
  acid_303: "acidBass",
  reese_bass: "reeseBass",
  walking_upright: "walkingUpright",
  slap_bass: "slapBass",
  distorted_kick: "distortedKickBass",
  noise_sweep: "noiseSweep",
  finger_bass: "fingerBass",
  pick_bass: "pickBass",
  analog_bass: "analogBass",
  sax_lead: "saxLead",
  trumpet_lead: "trumpetLead",
  muted_trumpet: "mutedTrumpet",
  brass_section: "brassSection",
  piano_lead: "pianoLead",
  organ_lead: "organLead",
  vibraphone: "vibraphone",
  strings_lead: "stringsLead",
  pluck_string: "pluckString",
  pan_flute: "panFlute",
  sitar_lead: "sitarLead",
  accordion_lead: "accordionLead",
  harmonica_lead: "harmonicaLead",
  marimba_lead: "marimbaLead",
  bell_lead: "bellLead",
  sine_lead: "sineLead",
  fm_lead: "fmLead",
  cowbell_lead: "cowbellLead",
  growl_lead: "growlLead",
  horn_stab: "hornStab",
  vinyl_crackle: "vinylCrackle",
  tape_stop: "tapeStop",
  reverse_cymbal: "reverseCymbal",
  noise_rise: "noiseRise",
  sweep_down: "sweepDown",
  sub_drop: "subDrop",
  laser_zap: "laserZap",
  vinyl_texture: "vinylCrackle",
  vocal_chop: "bellMallet",
  found_sound: "vinylCrackle",
  sawtooth_lead: "sawLead",
  saw: "sawLead",
  pulse_lead: "squareLead",
  square: "squareLead",
  electric_guitar: "guitarLead",
  guitar: "guitarLead",
  flute: "fluteLead",
  pluck: "pluckSynth",
  super_saw: "supersaw",
  pad: "warmPad",
  synth_pad: "warmPad",
  rhodes: "rhodesEp",
  electric_piano: "rhodesEp",
  organ: "m1Organ",
  brass: "brassSynth",
  sub: "subBass",
  "808": "bass808",
  "808_sub": "bass808",
  acid: "acidBass",
  tb_303: "acidBass",
  reese: "reeseBass",
  upright: "walkingUpright",
  double_bass: "walkingUpright",
  acoustic_bass: "walkingUpright",
  slap: "slapBass",
  sweep: "noiseSweep",
  fx_riser: "noiseSweep",
  riser: "noiseSweep",
  fingerstyle_bass: "fingerBass",
  electric_bass: "fingerBass",
  picked_bass: "pickBass",
  moog_bass: "analogBass",
  synth_bass: "analogBass",
  sax: "saxLead",
  saxophone: "saxLead",
  trumpet: "trumpetLead",
  cornet: "trumpetLead",
  muted_trumpet_lead: "mutedTrumpet",
  horn_section: "brassSection",
  horn: "brassSection",
  piano: "pianoLead",
  acoustic_piano: "pianoLead",
  grand_piano: "pianoLead",
  hammond: "organLead",
  hammond_organ: "organLead",
  strings: "stringsLead",
  string_section: "stringsLead",
  vibes: "vibraphone",
  nylon_guitar: "pluckString",
  accordion: "accordionLead",
  harmonica: "harmonicaLead",
  melodica: "harmonicaLead",
  marimba: "marimbaLead",
  bells: "bellLead",
  music_box: "bellLead",
  cowbell: "cowbellLead",
  growl: "growlLead",
  fm: "fmLead",
  stab: "hornStab",
  vinyl: "vinylCrackle",
  crackle: "vinylCrackle",
  tape: "tapeStop",
  reverse_sweep: "reverseCymbal",
  down_sweep: "sweepDown",
  drop: "subDrop",
  laser: "laserZap",
  zap: "laserZap",
};
export const TRACK_ROLE_DEFAULT_PRESET_KEYS: Record<string, string> = {
  bass: "acidBass",
  chords: "warmPad",
  chord: "warmPad",
  pad: "warmPad",
  lead: "analogLead",
  fx: "noiseSweep",
  kick: "subBass",
  snare: "pluckSynth",
  hihat: "pluckSynth",
  hat: "pluckSynth",
  percussion: "pluckSynth",
  perc: "pluckSynth",
  clap: "pluckSynth",
};
export function normalizeInstrumentName(instrument: string | undefined): string {
  return (instrument || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
}
function exactPresetKey(instrument: string): string | undefined {
  if (DEFAULT_SYNTH_PRESETS[instrument]) return instrument;
  const lower = instrument.toLowerCase();
  return Object.keys(DEFAULT_SYNTH_PRESETS).find((key) => key.toLowerCase() === lower);
}
function trackRolePresetKey(trackId: string | undefined): string | undefined {
  const id = (trackId || "").trim().toLowerCase();
  if (!id) return undefined;
  if (TRACK_ROLE_DEFAULT_PRESET_KEYS[id]) return TRACK_ROLE_DEFAULT_PRESET_KEYS[id];
  if (id.includes("kick")) return "subBass";
  if (id.includes("snare")) return "pluckSynth";
  if (id.includes("hat")) return "pluckSynth";
  if (id.includes("perc") || id.includes("clap")) return "pluckSynth";
  if (id.includes("bass")) return "acidBass";
  if (id.includes("chord") || id.includes("pad")) return "warmPad";
  if (id.includes("lead")) return "analogLead";
  if (id.includes("fx")) return "noiseSweep";
  return undefined;
}
export function resolveInstrumentPresetKey(
  instrument: string | undefined,
  trackId: string,
  presetKey?: string
): string {
  if (presetKey && DEFAULT_SYNTH_PRESETS[presetKey]) return presetKey;
  const raw = (instrument || "").trim();
  const exact = raw ? exactPresetKey(raw) : undefined;
  if (exact) return exact;
  const aliasKey = INSTRUMENT_PRESET_ALIASES[normalizeInstrumentName(raw)];
  if (aliasKey && DEFAULT_SYNTH_PRESETS[aliasKey]) {
    return aliasKey;
  }
  const roleKey = trackRolePresetKey(trackId);
  if (roleKey && DEFAULT_SYNTH_PRESETS[roleKey]) {
    return roleKey;
  }
  return GLOBAL_DEFAULT_PRESET_KEY;
}
export function resolveInstrumentPreset(
  instrument: string | undefined,
  trackId: string
): SynthPreset {
  return DEFAULT_SYNTH_PRESETS[resolveInstrumentPresetKey(instrument, trackId)];
}
