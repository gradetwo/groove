export interface DrumVoicing { assetId: string; note: number; why: string; }
export const DRUM_ROLE_NOTES: Readonly<Record<string, { note: number; piece: string; because: string }>> = {
  kick: {
    note: 36,
    piece: "Bass Drum 1",
    because: "GM 36 is Bass Drum 1, the acoustic kick — and the kit's own keymap defines `$KICK_SNRIGHT_KEY 36` for `kickmic_kick_snon`.",
  },
  snare: {
    note: 38,
    piece: "Acoustic Snare",
    because: "GM 38 is Acoustic Snare, the hit at the centre of the head — the kit's `$SNARE_CENTER_KEY 38` names the same thing.",
  },
  hihat: {
    note: 42,
    piece: "Closed Hi-Hat",
    because: "GM 42 is Closed Hi-Hat. It is the default because a lane that carries one hat sound is the closed one in every genre the data writes; GM 44/46 (pedal/open) are the same kit's other hats and are reachable as percussion notes.",
  },
  percussion: {
    note: 82,
    piece: "Shaker",
    because: "GM 82 is Shaker, and the one instrument the data puts on this lane is `rim_shaker`. The kit's `$PERC_SHAKER_KEY 82` and `$PERC_MARACAS_KEY 70` are the two it carries; 82 is the shaker the name asks for.",
  },
};
export const DRUM_ROLE_IDS: readonly string[] = Object.keys(DRUM_ROLE_NOTES);
export const DRUM_KIT_ASSET_ID = "virtuosity-drums-basic";
export const ELECTRONIC_DRUM_INSTRUMENTS: readonly string[] = ["808_kick", "808_snare", "sub_kick", "distorted_kick", "clap", "tight_snare", "reggae_rim", "rimshot", "cowbell_lead", "reverse_cymbal"];
export const ACOUSTIC_DRUM_INSTRUMENTS: readonly string[] = ["acoustic_kick", "punchy_kick", "acoustic_snare", "closed_hat", "rim_shaker"];
export const ROLE_NAMED_DRUM_INSTRUMENTS: readonly string[] = [...DRUM_ROLE_IDS];
export function drumVoicingForLane(
  lane: { track_id?: string; instrument?: string } | null | undefined
): DrumVoicing | undefined {
  if (!lane) return undefined;
  const instrument = (lane.instrument ?? "").trim().toLowerCase();
  if (ELECTRONIC_DRUM_INSTRUMENTS.includes(instrument)) return undefined;
  const namedAsDrum = ACOUSTIC_DRUM_INSTRUMENTS.includes(instrument) || ROLE_NAMED_DRUM_INSTRUMENTS.includes(instrument);
  if (!namedAsDrum) return undefined;
  const row = DRUM_ROLE_NOTES[(lane.track_id ?? "").trim().toLowerCase()];
  if (!row) return undefined;
  return { assetId: DRUM_KIT_ASSET_ID, note: row.note, why: row.because };
}
export function drumSamplingRefusal(
  lane: { track_id?: string; instrument?: string } | null | undefined
): string | undefined {
  if (!lane) return undefined;
  const role = (lane.track_id ?? "").trim().toLowerCase();
  if (!DRUM_ROLE_NOTES[role]) return undefined;
  const instrument = (lane.instrument ?? "").trim();
  if (instrument === "") return undefined;
  const lower = instrument.toLowerCase();
  if (ACOUSTIC_DRUM_INSTRUMENTS.includes(lower) || ROLE_NAMED_DRUM_INSTRUMENTS.includes(lower)) return undefined;
  if (ELECTRONIC_DRUM_INSTRUMENTS.includes(lower)) return undefined;
  return `the instrument "${instrument}" is not classified in src/audio/drumRoles.ts under the drum role "${role}", so this lane keeps the model in src/audio/DrumKitModels.ts — classify it: an entry in ACOUSTIC_DRUM_INSTRUMENTS (or ROLE_NAMED_DRUM_INSTRUMENTS if the word is generic) if a mirrored library carries it, otherwise an entry in ELECTRONIC_DRUM_INSTRUMENTS`;
}
export function drumSamplingDecision(
  lane: { track_id?: string; instrument?: string } | null | undefined
): string | undefined {
  if (!lane) return undefined;
  const role = (lane.track_id ?? "").trim().toLowerCase();
  if (!DRUM_ROLE_NOTES[role]) return undefined;
  const instrument = (lane.instrument ?? "").trim();
  const lower = instrument.toLowerCase();
  if (ACOUSTIC_DRUM_INSTRUMENTS.includes(lower) || ROLE_NAMED_DRUM_INSTRUMENTS.includes(lower)) return undefined;
  if (ELECTRONIC_DRUM_INSTRUMENTS.includes(lower)) {
    return `"${instrument}" is a drum machine or a one-shot effect, not an acoustic kit, so this lane keeps its physical model in src/audio/DrumKitModels.ts — a recording of an acoustic drum would be the wrong instrument, not a better one`;
  }
  return drumSamplingRefusal(lane);
}
export function drumNoteForRole(trackId: string | undefined): number | undefined {
  if (typeof trackId !== "string") return undefined;
  return DRUM_ROLE_NOTES[trackId.trim().toLowerCase()]?.note;
}
