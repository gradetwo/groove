import type { SampleAsset } from "./sampleCatalogue";
import { instrumentIdentityFor, playableTechniques } from "./stringTechniques";
import { DRUM_KIT_ASSET_ID, drumSamplingRefusal, drumVoicingForLane } from "../audio/drumRoles";
export interface SampledInstrumentChoice { instrument: string; assetId: string; because: string; }
export const SAMPLED_INSTRUMENTS: readonly SampledInstrumentChoice[] = [
  {
    instrument: "piano_lead",
    assetId: "salamander-grand",
    because: "`piano_lead` is the genre data's acoustic piano (it resolves to the preset named \"Acoustic Piano\"), and `salamander-grand` is the catalogue's Acoustic Piano — a grand piano recorded note by note.",
  },
  {
    instrument: "walking_upright",
    assetId: "dsmolken-double-bass:d-smolken-rubner-bass-pizz",
    because: "`walking_upright` is a double bass, and a walking line is **plucked**. This is the *same instrument and the same player* as the row it replaces, taken from the pizzicato program instead: the pinned readmes both say so — `dsmolken-double-bass` is \"1958 Otto Rubner double bass played and mapped by D. Smolken … Fifths tuning (CGDA), Thomastik-Infeld Spirocore strings\", and `karoryfer-meatbass` (the previous answer) is \"samples of a 1958 Otto Rubner double bass played and mapped by Drogomir Smolken … Fifths tuning (CGDA), Thomastik-Infeld Spirocore strings\". What changes is the opcode the four round robins are built on: this program takes them from `seq_length`/`seq_position`, which `src/audio/sfz/parse.ts` implements, while Meatbass's `pizz_basic.sfz` takes them from `lorand`/`hirand`, which that parser does not read — so Meatbass answers every repeat with its first take. The printed range is stated rather than assumed: the file's own header says \"Sampled notes range from C1 through A3 for pizz\". CC0, so no attribution. ⚠️ `amp_velcurve_*` and `bend_up`/`bend_down` are not implemented either (they are in the entry's `needs`), so velocity follows the app's own curve.",
  },
  {
    instrument: "strings_lead",
    assetId: "vsco2ce:ViolinEnsSusVib",
    because: "`strings_lead` is the string ensemble (preset \"String Ensemble\"); VSCO 2 CE's `ViolinEnsSusVib` is a **violin section** sustained with vibrato, which is that ensemble's leading voice.",
  },
  {
    instrument: "sax_lead",
    assetId: "mtg-solo-sax:MTG-Tenor-Sax",
    because: "`sax_lead` is the jazz lead saxophone, and the horn that line is normally written for is the **tenor**. This is that horn, named as a program: MTG Solo Saxophones' program table carries \"Tenor saxophone\" (`MTG Solo Saxophones/MTG Tenor Sax.sfz`), inside what its README calls \"A complete set of Soprano, Alto, Tenor and Baritone solo saxophones built from MTG free samples pack\", recorded by the Music Technology Group (Universitat Pompeu Fabra) and mapped by kinwie at \"24 bit, 48 kHz, Mono\" with \"3 round-robins\" and \"2 velocity layers\". It replaces `vcsl:Tenor-Saxophone-Keyswitch` — the same instrument, but behind a **keyswitch wrapper**: its Vibrato, Non-Vibrato and Staccato articulations are selected by `sw_*` opcodes `src/audio/sfz/parse.ts` does not read, so which take answers a key is decided by region geometry rather than by the switch (the Vibrato group's `F#2` region spans keys 54–56 while the Staccato group writes a `G#2` region with `lokey=56 hikey=56`, so note 56 answers with the staccato take). `src/data/stringTechniques.ts` refuses this library's `-KS` programs for the same reason. ⚠️ Two differences are stated rather than hidden: this row is **CC BY 4.0 and requires the attribution the manifest carries**, and MTG's vibrato and legato are MIDI-CC modulations (`pitchlfo_depth_oncc1`, `locc64`, `trigger=legato`) this loader does not implement, so it plays the app's own envelope and the modwheel adds nothing.",
  },
  {
    instrument: "trumpet_lead",
    assetId: "vsco2ce:TrumpetSus",
    because: "`trumpet_lead` is a trumpet, sustained; VSCO 2 CE's `TrumpetSus` is exactly that, and it is the same family as the harmon-muted row below.",
  },
  {
    instrument: "muted_trumpet",
    assetId: "vsco2ce:TrumpetHarmonMuteSus",
    because: "`muted_trumpet` names the mute, and the catalogue's own program name is \"Trumpet, harmon mute\" — a one-to-one match rather than a family resemblance.",
  },
  {
    instrument: "flute_lead",
    assetId: "vsco2ce:FluteSusVib",
    because: "`flute_lead` is a concert flute, sustained; VSCO 2 CE's `FluteSusVib` is that instrument with the vibrato a lead line wants.",
  },
  { instrument: "vibraphone", assetId: "vcsl:Vibraphone-Keyswitch", because: "The name is the instrument. VCSL's Vibraphone is a struck idiophone with motorised-vibrato keyswitch articulations." },
  {
    instrument: "marimba_lead",
    assetId: "vcsl:Marimba",
    because: "The name is the instrument — `marimba_lead` is a marimba, and VCSL's Marimba is that instrument's full range.",
  },
  {
    instrument: "harmonica_lead",
    assetId: "vcsl:Harmonica-Hohner-Special20-C-Keyswitch",
    because: "`harmonica_lead` is a harmonica; VCSL carries three Hohner harmonicas by key, and the C Special 20 is the standard chromatic-friendly diatonic. The key is a real difference and is stated rather than hidden.",
  },
  {
    instrument: "guitar_lead",
    assetId: "karoryfer-emilyguitar:emily-clean",
    because: "`guitar_lead` is a guitar — in `traditional-jazz` it comps, in the rock families it leads — and Emilyguitar's `emily clean` is the clean single-note program. It is an **electric** guitar where `bossa-nova`'s chords mean a nylon-strung one; the name does not say which, and this row is the one that was chosen.",
  },
  {
    instrument: "rhodes_ep",
    assetId: "jlearman-jrhodes3c:jRhodes-both-looped",
    because: "`rhodes_ep` is a Fender Rhodes electric piano, and `jRhodes3c` is a **recorded 1977 Rhodes Mark I Stage 73** — both pickups, five velocity layers, looped. It replaces the synthesiser that used to stand in for this name. The licence is CC BY-NC-SA 4.0, accepted because this project is non-commercial (see `src/data/libraryLicence.ts`).",
  },
  {
    instrument: "m1_organ",
    assetId: "freepats-drawbar-organ",
    because: "⚠️ **A judgement about a neighbour, said out loud.** `m1_organ` is the Korg M1's organ patch — a digital instrument — and no Korg M1 is mirrored. What is mirrored is FreePats' **drawbar/tonewheel organ emulation**, recorded from setBfree: the tonewheel family that patch imitates, and the closest real instrument the catalogue has. It is an **emulation of a Hammond, not a recording of one**, which is a real difference and is why this is the one row here whose instrument is not literally the name.",
  },
  {
    instrument: "organ_lead",
    assetId: "freepats-percussive-organ",
    because: "`organ_lead` is a Hammond-style lead organ; FreePats' percussive registration is the same tonewheel emulation with the percussion stop engaged, which is the colour a jazz lead line is written for. Same caveat as `m1_organ`: a setBfree emulation, not a recorded Hammond.",
  },
  {
    instrument: "pick_bass",
    assetId: "karoryfer-pastabass",
    because: "`pick_bass` is an electric bass played **with a pick**. Karoryfer's Pastabass `linguine` is a picked flatwound bass on its bridge pickup — the readme's own words are \"linguine - flatwound strings, picked, bridge pickup\" — and the engine measures it sounding **keys 33–101 (69 keys, no holes)**, so it answers the D3/F3/G3 that `post-punk`'s bass writes and every note the eight `pick_bass` lanes that were losing their top notes write. It replaces FreePats' `PickedBassYR`, a picked bass too, but one the same measurement puts at **keys 26–46** — which is why those lanes were partial and `post-punk`'s bass was silent. Its licence is CC0 (its `LICENSE` is the CC0 1.0 text), and the readme adds \"royalty-free for all commercial and non-commercial use, including conversion into other sampler formats and redistribution as part of larger sample libraries\". ⚠️ Recorded rather than hidden: the highest **recorded** root is D♭6 (key 85), so keys 84–101 are that one recording transposed up; and `ampeg_release`, `amp_velcurve_*` and `lorand`/`hirand` are outside the implemented subset (they are in the entry's `needs`), so the note ends by the app's own release, velocity follows the app's own curve, and a repeated note takes its first round robin.",
  },
  {
    instrument: "finger_bass",
    assetId: "karoryfer-black-and-blue-basses:05-darkblack-pluck",
    because: "`finger_bass` is a fingerstyle electric bass; Karoryfer's `darkblack` is a fingerstyle bass with **four velocity layers and four round robins** (the plan measured `lovel`/`hivel` 31/63/95/127 and `seq_length=4`), which is the quality-first choice over the 3 MiB FreePats finger variation that is also in the catalogue as `freepats-electric-bass-yr:FingerBassYR-20190930`.",
  },
  {
    instrument: "distorted_guitar",
    assetId: "freepats-fsbs-dist2",
    because: "`distorted_guitar` names an amplified, distorted electric guitar; FreePats' FSBS **Distorted #2** is a Fender sampled through an amplifier and effects rack — distortion is the recording, not a plug-in. The `#1` flavour exists upstream at about twice the size and was not mirrored.",
  },
  {
    instrument: "pluck_string",
    assetId: "freepats-spanish-classical-guitar",
    because: "`pluck_string` is a plucked nylon-strung guitar; this is a **Spanish classical guitar**, one sample per semitone across E1–C6, which is the instrument this name means rather than the electric guitar that used to be the nearest thing.",
  },
  {
    instrument: "brass_section",
    assetId: "sonatina-brass:All-Brass-Sustain",
    because: "`brass_section` is trumpets, horns, trombones and tuba playing together; Sonatina's `All Brass Sustain` is literally that — it includes the trumpet, horn, trombone, bass-trombone and tuba sustain programs in one patch — which is the ensemble the name means. It is a **looped synthetic-hall** recording and the crossfade layers (`xf_*`) and `sw_*` keyswitching are not implemented, so the inner layers and the switch articulations are the file's own; the sustain program itself resolves every note to a mirrored sample.",
  },
  {
    instrument: "accordion_lead",
    assetId: "freepats-button-accordion-hn",
    because: "`accordion_lead` is an accordion; this is a Hohner button accordion recorded by Jeff Stauffer, one velocity layer, looped (`loop_start`/`loop_end`, `loop_continuous` — both implemented). ⚠️ Its `amp_veltrack`, `offset`, `amp_random` and `ampeg_*` are **not implemented**, so it plays with the app's own envelope and a flat velocity response; that is recorded in the entry's `needs`.",
  },
  {
    instrument: "sitar_lead",
    assetId: "discord-gm-sitar:105-Sitar",
    because: "`sitar_lead` is a sitar, and this is a real sitar recording (78 regions, one sample per semitone, C0–C7) contributed to the Discord SFZ GM Bank by Dr. Narayan Bhagawan Raikar under CC0. Its own file says it was \"created for testing purpose only for indian instruments\" — a thin map over real recordings, stated rather than hidden.",
  },
  {
    instrument: "bell_lead",
    assetId: "vcsl:Tubular-Bells-1",
    because: "⚠️ **A judgement about a neighbour, said out loud.** `bell_lead` means a synthesiser bell patch; VCSL's **Tubular Bells 1** is a real orchestral instrument — struck brass tubes — not that patch. It is the row the mirror can afford for free (the bytes were already mirrored), and the two differences are real: a tubular bell is an orchestra's bell rather than a synth bell, and this program's range is **C4–F#5 (MIDI 60–77)** because that is what it was recorded for, so notes outside it are stretched. `ampeg_release=30 s` is also outside the implemented set, so the note ends by the app's own release rather than the file's. An alternative with a wider range was mirrored for comparison — `freepats-tubular-bells1` (A3–C6, two velocity layers, `lorand`/`hirand` round-robin) — and was **removed from the manifest and the mirror on 2026-10-03**, so the catalogue no longer offers it and this row is the only tubular bell the mirror holds.",
  },
];
export const SAMPLED_TECHNIQUE_INSTRUMENTS: readonly SampledInstrumentChoice[] = playableTechniques().map((program) => ({
  instrument: instrumentIdentityFor(program),
  assetId: program.assetId,
  because: `the ${program.technique} row of src/data/stringTechniques.ts — ${program.name} (${program.program}), measured there against the pinned library. ${
    program.note
  }`,
}));
export const ALL_SAMPLED_INSTRUMENTS: readonly SampledInstrumentChoice[] = [...SAMPLED_INSTRUMENTS, ...SAMPLED_TECHNIQUE_INSTRUMENTS];
export const SAMPLED_INSTRUMENT_GAPS: Readonly<Record<string, string>> = {
  slap_bass:
    "the catalogue holds no slap electric bass, and the best one found cannot be mirrored: Project16's Rickenbacker 4001 is CC BY-NC-SA 3.0 **and** its own text says \"You are not allowed to use this product in a sampling library or in a related product\". That is a prohibition of this use rather than a non-commercial restriction, so the project's non-commercial status does not reach it (the same reason `Pianobook` is out). No CC0 or CC-BY slap bass was found",
  pan_flute:
    "no pan flute is mirrored and none could be fetched: the only cleanly-licensed one found (Polyphone's \"Pan Flute\", public domain) sits behind a registration wall and ships as SF2 rather than SFZ, and the Discord GM Bank's `076-Pan Flute` is a `sample=*sine` stub — it declares no samples at all, so there is nothing to download",
};
export const SAMPLED_INSTRUMENT_SYNTHS: readonly string[] = ["sub_bass", "808_bass", "reese_bass", "acid_303", "analog_bass", "growl_lead", "square_lead", "fm_lead", "saw_lead", "distorted_kick", "warm_pad", "supersaw", "brass_synth", "pluck_synth", "sine_lead", "cowbell_lead", "noise_sweep", "noise_rise", "sweep_down", "sub_drop", "laser_zap", "tape_stop", "reverse_cymbal", "vinyl_crackle", "horn_stab", "acoustic_kick", "punchy_kick", "sub_kick", "808_kick", "acoustic_snare", "tight_snare", "808_snare", "clap", "rimshot", "reggae_rim", "closed_hat", "rim_shaker"];
export const SAMPLED_ROLES: readonly string[] = ["bass", "chords", "lead"];
export const SAMPLED_DRUM_ROLES: readonly string[] = ["kick", "snare", "hihat", "percussion"];
export function sampledDrumVoicingForLane(
  lane: { track_id?: string; instrument?: string } | null | undefined
): { assetId: string; note: number } | undefined {
  const voicing = drumVoicingForLane(lane);
  return voicing ? { assetId: voicing.assetId, note: voicing.note } : undefined;
}
export function sampledInstrumentFor(instrument: string | undefined): SampledInstrumentChoice | undefined {
  if (typeof instrument !== "string") return undefined;
  const wanted = instrument.trim();
  if (!wanted) return undefined;
  return ALL_SAMPLED_INSTRUMENTS.find((choice) => choice.instrument === wanted);
}
export function sampledAssetForLane(
  lane:
    | { track_id?: string; instrument?: string; sample?: { assetId?: string } }
    | null
    | undefined
): string | undefined {
  if (!lane) return undefined;
  const role = (lane.track_id ?? "").trim().toLowerCase();
  const own = lane.sample?.assetId;
  if (typeof own === "string" && own.trim() !== "") {
    return role === "audio" || SAMPLED_ROLES.includes(role) ? own : undefined;
  }
  const drum = sampledDrumVoicingForLane(lane);
  if (drum) return drum.assetId;
  if (SAMPLED_DRUM_ROLES.includes(role)) return undefined;
  if (!SAMPLED_ROLES.includes(role)) return undefined;
  return sampledInstrumentFor(lane.instrument)?.assetId;
}
export function isSampledLane(lane: Parameters<typeof sampledAssetForLane>[0]): boolean {
  return sampledAssetForLane(lane) !== undefined;
}
export function sampledInstrumentGapReason(instrument: string | undefined): string | undefined {
  const name = (instrument ?? "").trim();
  if (!name) return undefined;
  return SAMPLED_INSTRUMENT_GAPS[name];
}
export function sampledInstrumentGap(
  lane: { track_id?: string; instrument?: string; sample?: { assetId?: string } } | null | undefined,
  catalogue: readonly SampleAsset[]
): string | undefined {
  if (!lane) return undefined;
  const assetId = sampledAssetForLane(lane);
  if (assetId !== undefined) {
    if (catalogue.some((asset) => asset.assetId === assetId)) return undefined;
    const laneRole = (lane.track_id ?? "").trim().toLowerCase();
    const kept = SAMPLED_DRUM_ROLES.includes(laneRole)
      ? "this lane keeps its physical model in src/audio/DrumKitModels.ts"
      : "this lane keeps its built-in synthesised voice";
    return `this lane is mapped to the catalogue recording "${assetId}", which no configured sample mirror serves — ${kept} until one does: configure VITE_SAMPLE_ROOT (or point the lane at an asset from list_arrangement_instruments)`;
  }
  const role = (lane.track_id ?? "").trim().toLowerCase();
  if (SAMPLED_DRUM_ROLES.includes(role)) {
    const refusal = drumSamplingRefusal(lane);
    if (refusal) return refusal;
    if (sampledAssetForLane(lane) === undefined) return undefined;
    return `this drum lane keeps its physical model (src/audio/DrumKitModels.ts): the role "${role}" is mapped to the catalogue kit "${DRUM_KIT_ASSET_ID}" in src/audio/drumRoles.ts, and the fix is to configure the mirror that serves it (VITE_SAMPLE_ROOT), not to edit the genre`;
  }
  if (!SAMPLED_ROLES.includes(role)) return undefined;
  const instrument = (lane.instrument ?? "").trim();
  if (!instrument) return undefined;
  const gap = SAMPLED_INSTRUMENT_GAPS[instrument];
  if (gap) return `no catalogue recording is mapped for the instrument "${instrument}" (${gap}), so this lane keeps its built-in synthesised voice — mirror a library that carries it and add a row to src/data/sampledInstruments.ts`;
  if (SAMPLED_INSTRUMENT_SYNTHS.includes(instrument)) return undefined;
  if (sampledInstrumentFor(instrument)) return undefined;
  return `the instrument "${instrument}" is neither mapped to a catalogue recording, nor listed as a known gap, nor recorded as a synthesiser in src/data/sampledInstruments.ts, so this lane keeps its built-in synthesised voice — classify it: a reviewed row if a mirrored library carries it, otherwise an entry in SAMPLED_INSTRUMENT_SYNTHS`;
}
