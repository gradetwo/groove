import type { NoteEvent } from "../types/arrangementV2";
export type StringTechnique = | "sustain" | "non-vibrato" | "quiet" | "pizzicato" | "spiccato" | "tremolo" | "col-legno" | "harmonics";
export type StringInstrument = "violin" | "viola" | "cello" | "contrabass" | "solo-violin";
export interface StringTechniqueProgram {
  instrument: StringInstrument;
  technique: StringTechnique;
  assetId: string;
  program: string;
  name: string;
  mirrored: boolean;
  lowestNote: number;
  highestNote: number;
  velocityLayers: ReadonlyArray<readonly [number, number]>;
  maxSampleSeconds: number;
  safeSeconds: number;
  roundRobin: number;
  note: string;
}
export const STRING_TECHNIQUES: readonly StringTechniqueProgram[] = [
  { instrument: "violin", technique: "sustain", assetId: "vsco2ce:ViolinEnsSusVib", program: "ViolinEnsSusVib.sfz", name: "Violin Section, sustained", mirrored: true, lowestNote: 55, highestNote: 86, velocityLayers: [[0, 62], [63, 127]], maxSampleSeconds: 15.2, safeSeconds: 8.988, roundRobin: 1, note: "The section bed. Vibrato is recorded in, so it is the warm default for held harmony; 22 samples, two dynamic layers, no round robin." },
  {
    instrument: "violin",
    technique: "quiet",
    assetId: "vsco2ce:ViolinEnsSusVib-Quiet",
    program: "ViolinEnsSusVib-Quiet.sfz",
    name: "Violin Section, sustained (quiet)",
    mirrored: true,
    lowestNote: 55,
    highestNote: 86,
    velocityLayers: [[0, 127]],
    maxSampleSeconds: 13.275,
    safeSeconds: 8.988,
    roundRobin: 1,
    note: "The soft take of the violin section's sustained program, and **not a separate recording**: all 11 of its regions name the `_v1` samples the main program already uses for its 0–62 layer, remapped across 0–127. So the 2026-10-02 round cost no new bytes for it — the samples were uploaded with the main program — and it is one single layer, for a whole part that must sit soft rather than for shaping one note.",
  },
  { instrument: "violin", technique: "pizzicato", assetId: "vsco2ce:ViolinEnsPizz", program: "ViolinEnsPizz.sfz", name: "Violin Section, pizzicato", mirrored: true, lowestNote: 55, highestNote: 86, velocityLayers: [[0, 62], [63, 127]], maxSampleSeconds: 3.016, safeSeconds: 0.44, roundRobin: 1, note: "Plucked: a short attack and a natural decay of 0.44–3.02 s, so the note's own length past ~3 s buys nothing but the tail. Two layers." },
  {
    instrument: "violin",
    technique: "spiccato",
    assetId: "vsco2ce:ViolinEnsSpic",
    program: "ViolinEnsSpic.sfz",
    name: "Violin Section, spiccato",
    mirrored: true,
    lowestNote: 55,
    highestNote: 86,
    velocityLayers: [[0, 62], [63, 127]],
    maxSampleSeconds: 3.208,
    safeSeconds: 0.497,
    roundRobin: 2,
    note: "The bouncing short bow, 44 samples with a round robin of 2 so a repeated note alternates takes. Longest 3.208 s and shortest 0.497 s — a spiccato is for short notes, which is why `short-repeating` preferred pizzicato until these bytes were mirrored and now reaches its first choice.",
  },
  {
    instrument: "violin",
    technique: "tremolo",
    assetId: "vsco2ce:ViolinEnsTrem",
    program: "ViolinEnsTrem.sfz",
    name: "Violin Section, tremolo",
    mirrored: true,
    lowestNote: 55,
    highestNote: 86,
    velocityLayers: [[0, 62], [0, 127], [63, 127]],
    maxSampleSeconds: 13.13,
    safeSeconds: 7.565,
    roundRobin: 1,
    note: "Rapid repeated bowing, recorded as a continuous texture — the one gesture that says tension rather than warmth. Mirrored in the 2026-10-02 round: 21 samples, three velocity ranges (soft 0–62, loud 63–127, and one top-of-range F#3 region written 0–127 because upstream has no take pair for it), longest sample 13.130 s and shortest 7.565 s. `tension-tremolo` therefore now reaches its first choice.",
  },
  { instrument: "viola", technique: "sustain", assetId: "vsco2ce:ViolaEnsSusVib", program: "ViolaEnsSusVib.sfz", name: "Viola Section, sustained", mirrored: true, lowestNote: 48, highestNote: 86, velocityLayers: [[0, 62], [63, 127]], maxSampleSeconds: 13.746, safeSeconds: 7.565, roundRobin: 1, note: "The viola's held tone, 26 samples across two layers." },
  {
    instrument: "viola",
    technique: "quiet",
    assetId: "vsco2ce:ViolaEnsSusVib-Quiet",
    program: "ViolaEnsSusVib-Quiet.sfz",
    name: "Viola Section, sustained (quiet)",
    mirrored: true,
    lowestNote: 48,
    highestNote: 86,
    velocityLayers: [[0, 127]],
    maxSampleSeconds: 10.814,
    safeSeconds: 7.565,
    roundRobin: 1,
    note: "The soft take of the viola section's sustained program: the same 13 `_v1` samples as the main program's soft layer, remapped across 0–127, so no new bytes and one layer. Longest sample 10.814 s.",
  },
  { instrument: "viola", technique: "pizzicato", assetId: "vsco2ce:ViolaEnsPizz", program: "ViolaEnsPizz.sfz", name: "Viola Section, pizzicato", mirrored: true, lowestNote: 48, highestNote: 86, velocityLayers: [[0, 62], [0, 127], [63, 127]], maxSampleSeconds: 3.366, safeSeconds: 0.282, roundRobin: 1, note: "The shortest of the pizzicati: 0.282 s at the top, so a viola pizz line is for short notes only." },
  { instrument: "viola", technique: "spiccato", assetId: "vsco2ce:ViolaEnsSpic", program: "ViolaEnsSpic.sfz", name: "Viola Section, spiccato", mirrored: true, lowestNote: 48, highestNote: 86, velocityLayers: [[0, 62], [63, 127]], maxSampleSeconds: 3.102, safeSeconds: 0.56, roundRobin: 2, note: "Viola section spiccato, 48 samples, round robin of 2. Longest sample 3.102 s. Mirrored in the 2026-10-02 round." },
  { instrument: "viola", technique: "tremolo", assetId: "vsco2ce:ViolaEnsTrem", program: "ViolaEnsTrem.sfz", name: "Viola Section, tremolo", mirrored: true, lowestNote: 48, highestNote: 86, velocityLayers: [[0, 62], [63, 127]], maxSampleSeconds: 15.572, safeSeconds: 7.371, roundRobin: 1, note: "The viola section's rapid repeated bow, 24 samples in two layers. Longest sample 15.572 s — the longest tremolo in the library — and shortest 7.371 s. Mirrored in the 2026-10-02 round." },
  { instrument: "cello", technique: "sustain", assetId: "vsco2ce:CelloEnsSusVib", program: "CelloEnsSusVib.sfz", name: "Cello Section, sustained", mirrored: true, lowestNote: 36, highestNote: 77, velocityLayers: [[0, 41], [0, 62], [42, 62], [63, 127]], maxSampleSeconds: 12.747, safeSeconds: 6.387, roundRobin: 1, note: "Four layer ranges here, the only string program in the mirror with a split inside its soft half (0–41 and 42–62 both resolve)." },
  {
    instrument: "cello",
    technique: "quiet",
    assetId: "vsco2ce:CelloEnsSusVib-Quiet",
    program: "CelloEnsSusVib-Quiet.sfz",
    name: "Cello Section, sustained (quiet)",
    mirrored: true,
    lowestNote: 36,
    highestNote: 77,
    velocityLayers: [[0, 41], [0, 127], [42, 127]],
    maxSampleSeconds: 9.641,
    safeSeconds: 6.387,
    roundRobin: 1,
    note: "The soft take of the cello section's sustained program: 14 of the main program's `_v1` samples across 0–127, no new bytes, one layer plus the file's own 0–41 / 42–127 split. Longest 9.641 s.",
  },
  { instrument: "cello", technique: "pizzicato", assetId: "vsco2ce:CelloEnsPizz", program: "CelloEnsPizz.sfz", name: "Cello Section, pizzicato", mirrored: true, lowestNote: 36, highestNote: 77, velocityLayers: [[0, 62], [63, 127]], maxSampleSeconds: 3.999, safeSeconds: 0.873, roundRobin: 2, note: "The one pizzicato with a round robin of 2, and the longest samples of the four (up to 3.999 s) — a plucked cello rings longer than a plucked violin." },
  { instrument: "cello", technique: "spiccato", assetId: "vsco2ce:CelloEnsSpic", program: "CelloEnsSpic.sfz", name: "Cello Section, spiccato", mirrored: true, lowestNote: 36, highestNote: 77, velocityLayers: [[0, 62], [63, 127]], maxSampleSeconds: 3.502, safeSeconds: 0.773, roundRobin: 2, note: "Cello section spiccato, 52 samples, round robin of 2. Its 3.502 s longest sample is the longest of the five spiccati, which is what a low short bow needs." },
  { instrument: "cello", technique: "tremolo", assetId: "vsco2ce:CelloEnsTrem", program: "CelloEnsTrem.sfz", name: "Cello Section, tremolo", mirrored: true, lowestNote: 36, highestNote: 77, velocityLayers: [[0, 62], [0, 127], [63, 127]], maxSampleSeconds: 11.183, safeSeconds: 6.605, roundRobin: 1, note: "The cello section's rapid repeated bow, 25 samples. Its longest sample, 11.183 s, is shorter than the same section's sustained 12.747 s, so a tremolo note runs out sooner than a bowed one of the same length." },
  { instrument: "contrabass", technique: "sustain", assetId: "vsco2ce:ContrabassSusVB", program: "ContrabassSusVB.sfz", name: "Solo Contrabass, sustained", mirrored: true, lowestNote: 24, highestNote: 60, velocityLayers: [[0, 62], [63, 127]], maxSampleSeconds: 17.332, safeSeconds: 6.539, roundRobin: 1, note: "Solo, not a section — upstream has no contrabass section. Its longest sample, 17.332 s, is the longest sustained string sample in the mirror." },
  {
    instrument: "contrabass",
    technique: "quiet",
    assetId: "vsco2ce:ContrabassSusVB-Quiet",
    program: "ContrabassSusVB-Quiet.sfz",
    name: "Solo Contrabass, sustained (quiet)",
    mirrored: true,
    lowestNote: 24,
    highestNote: 60,
    velocityLayers: [[0, 127]],
    maxSampleSeconds: 17.332,
    safeSeconds: 6.539,
    roundRobin: 1,
    note: "The soft take of the solo contrabass's sustained program: the same 13 `_v1` samples remapped across 0–127, so no new bytes and one layer. Its longest sample, 17.332 s, is the same recording that makes the main program the longest sustained string in the mirror.",
  },
  {
    instrument: "contrabass",
    technique: "non-vibrato",
    assetId: "vsco2ce:ContrabassSusNV",
    program: "ContrabassSusNV.sfz",
    name: "Solo Contrabass, sustained (non-vibrato)",
    mirrored: true,
    lowestNote: 24,
    highestNote: 60,
    velocityLayers: [[0, 62], [63, 127]],
    maxSampleSeconds: 18.195,
    safeSeconds: 6.591,
    roundRobin: 1,
    note: "The library's **only** `non-vibrato` program, and its longest sample, 18.195 s, is the longest sustained string sample in the whole mirror — half a second longer than the vibrato contrabass's 17.332 s. Two layers over the same 24–60 compass; 28 samples. Mirrored in the 2026-10-02 Part 2 round. ⚠️ No other instrument upstream has a `SusNV`: the violin, viola and cello sections have none, so `non-vibrato` is a **contrabass-only** row, and even here the `sustained-bed` rule reaches `sustain` and `quiet` first over the same compass — this row is reachable by name (and by {@link programForIdentity}) rather than by falling through to it.",
  },
  { instrument: "contrabass", technique: "pizzicato", assetId: "vsco2ce:ContrabassPizz", program: "ContrabassPizz.sfz", name: "Solo Contrabass, pizzicato", mirrored: true, lowestNote: 24, highestNote: 60, velocityLayers: [[0, 62], [0, 127], [63, 127]], maxSampleSeconds: 6.024, safeSeconds: 0.961, roundRobin: 1, note: "The walking-bass pizzicato, and the pizzicato that rings longest (6.024 s), which is what makes a low pizz line read as a bass line rather than a series of clicks." },
  {
    instrument: "contrabass",
    technique: "spiccato",
    assetId: "vsco2ce:ContrabassSpic",
    program: "ContrabassSpic.sfz",
    name: "Solo Contrabass, spiccato",
    mirrored: true,
    lowestNote: 24,
    highestNote: 60,
    velocityLayers: [[0, 62], [0, 127], [63, 127]],
    maxSampleSeconds: 3.283,
    safeSeconds: 1.103,
    roundRobin: 1,
    note: "Solo contrabass spiccato, 42 samples. ⚠️ The two takes are named `_rr1`/`_rr2` in the file names but the program declares **no** `seq_length`/`seq_position`, so `roundRobin` is 1 and the loader always answers with the first take: the round robin is in the file names rather than in the opcodes, and only one of the two is reachable. Shortest sample 1.103 s, the most material under a short note of the five.",
  },
  { instrument: "contrabass", technique: "tremolo", assetId: "vsco2ce:ContrabassTrem", program: "ContrabassTrem.sfz", name: "Solo Contrabass, tremolo", mirrored: true, lowestNote: 24, highestNote: 60, velocityLayers: [[0, 62], [63, 127]], maxSampleSeconds: 10.639, safeSeconds: 6.11, roundRobin: 1, note: "Solo contrabass tremolo — upstream has no contrabass section, so this is one player, like the pizzicato and sustained programs beside it. 16 samples in two layers; longest 10.639 s." },
  { instrument: "solo-violin", technique: "sustain", assetId: "vsco2ce:SViolinVib", program: "SViolinVib.sfz", name: "Solo Violin, sustained", mirrored: true, lowestNote: 55, highestNote: 96, velocityLayers: [[0, 62], [63, 127]], maxSampleSeconds: 17.554, safeSeconds: 11.263, roundRobin: 1, note: "A **solo violin**, a different instrument from the section: its own 55–96 compass, 30 samples in two layers, and the longest sustained string sample in the mirror at 17.554 s (the shortest is 11.263 s). Before this row nothing in the shipped catalogue played a solo violin." },
  {
    instrument: "solo-violin",
    technique: "quiet",
    assetId: "vsco2ce:SViolinVib-Quiet",
    program: "SViolinVib-Quiet.sfz",
    name: "Solo Violin, sustained (quiet)",
    mirrored: true,
    lowestNote: 55,
    highestNote: 96,
    velocityLayers: [[0, 127]],
    maxSampleSeconds: 17.554,
    safeSeconds: 12.895,
    roundRobin: 1,
    note: "The soft take of the solo violin's sustained program: 15 of the same 30 samples — the `_p` (piano) half — remapped across 0–127, so it shares the 17.554 s longest sample but its shortest is 12.895 s rather than 11.263 s. One layer.",
  },
  {
    instrument: "solo-violin",
    technique: "pizzicato",
    assetId: "vsco2ce:SViolinPizz",
    program: "SViolinPizz.sfz",
    name: "Solo Violin, pizzicato",
    mirrored: true,
    lowestNote: 55,
    highestNote: 96,
    velocityLayers: [[0, 62], [0, 127], [63, 127]],
    maxSampleSeconds: 4.839,
    safeSeconds: 0.751,
    roundRobin: 1,
    note: "Solo violin pizzicato, 44 samples. ⚠️ Like the contrabass spiccato, its two takes are named `_RR1`/`_RR2` while the program declares no `seq_length`, so `roundRobin` is 1 and only the first take is reachable. Longest 4.839 s — a plucked solo violin rings longer than the section's 3.016 s.",
  },
  { instrument: "solo-violin", technique: "spiccato", assetId: "vsco2ce:SViolinSpic", program: "SViolinSpic.sfz", name: "Solo Violin, spiccato", mirrored: true, lowestNote: 55, highestNote: 96, velocityLayers: [[0, 62], [63, 127]], maxSampleSeconds: 2.221, safeSeconds: 0.81, roundRobin: 2, note: "Solo violin spiccato, 60 samples with a round robin of 2. Longest 2.221 s and shortest 0.810 s — the shortest-bowed of the spiccati, so it is the one to reach for on the fastest figures." },
  { instrument: "solo-violin", technique: "tremolo", assetId: "vsco2ce:SViolinTrem", program: "SViolinTrem.sfz", name: "Solo Violin, tremolo", mirrored: true, lowestNote: 55, highestNote: 96, velocityLayers: [[0, 62], [0, 127], [63, 127]], maxSampleSeconds: 9.447, safeSeconds: 5.606, roundRobin: 1, note: "The solo violin's rapid repeated bow, 27 samples over the same 55–96 compass as its sustained program. Longest sample 9.447 s, shortest 5.606 s." },
];
export function techniquesFor(instrument: StringInstrument): StringTechniqueProgram[] {
  return STRING_TECHNIQUES.filter((program) => program.instrument === instrument);
}
export function programFor(instrument: StringInstrument, technique: StringTechnique): StringTechniqueProgram | undefined {
  return STRING_TECHNIQUES.find((program) => program.instrument === instrument && program.technique === technique);
}
export function playableTechniques(): StringTechniqueProgram[] {
  return STRING_TECHNIQUES.filter((program) => program.mirrored);
}
const IDENTITY_PREFIX: Record<StringInstrument, string> = { violin: "violin_section", viola: "viola_section", cello: "cello_section", contrabass: "contrabass_solo", "solo-violin": "solo_violin" };
export function instrumentIdentityFor(program: Pick<StringTechniqueProgram, "instrument" | "technique">): string {
  return `${IDENTITY_PREFIX[program.instrument]}_${program.technique.replace(/-/g, "_")}`;
}
export function programForIdentity(identity: string): StringTechniqueProgram | undefined {
  const wanted = identity.trim();
  return STRING_TECHNIQUES.find((program) => instrumentIdentityFor(program) === wanted);
}
export function unmirroredTechniques(): StringTechniqueProgram[] {
  return STRING_TECHNIQUES.filter((program) => !program.mirrored);
}
export interface VelocityLayerChoice { layer: readonly [number, number]; index: number; atEdge: boolean; }
export function velocityLayerFor(
  program: Pick<StringTechniqueProgram, "velocityLayers">,
  velocity: number
): VelocityLayerChoice | undefined {
  const index = program.velocityLayers.findIndex(([low, high]) => velocity >= low && velocity <= high);
  if (index === -1) return undefined;
  const layer = program.velocityLayers[index]!;
  return { layer, index, atEdge: velocity === layer[0] || velocity === layer[1] };
}
export function dynamicSteps(program: Pick<StringTechniqueProgram, "velocityLayers">): number {
  return program.velocityLayers.length;
}
export interface LengthRemedy { remedy: "truncate" | "switch-technique" | "retrigger"; cost: string; }
export type LengthVerdict =
  | { kind: "fits"; headroomSeconds: number; }
  | { kind: "risky"; safeSeconds: number; maxSampleSeconds: number; }
  | { kind: "exceeds"; maxSampleSeconds: number; remedies: readonly LengthRemedy[]; };
export const LENGTH_REMEDIES: readonly LengthRemedy[] = [
  { remedy: "truncate", cost: "The note stops where the sample stops. Audible as an unnatural end if the note was written to ring on, because the recording's own decay — not the composer's note-off — is what ends it. Nothing to arrange, so this is the cheap one." },
  { remedy: "switch-technique", cost: "A different program holds longer, so the note keeps sounding — but the articulation changes with it, and a sostenuto line played by a pizzicato program is a different gesture rather than the same one held longer." },
  { remedy: "retrigger", cost: "Two or more overlapping notes of the same pitch, each within the sample's length, staggered so the second attack lands under the first one's tail. Keeps the technique and the length; costs a re-attack the recording did not have, which reads as a bow change and is wrong for a single sustained tone but right for repeated strokes." },
];
export function resolveLengthConstraint(
  program: Pick<StringTechniqueProgram, "maxSampleSeconds" | "safeSeconds">,
  lengthBeats: number,
  bpm: number
): LengthVerdict {
  const seconds = (lengthBeats * 60) / bpm;
  if (seconds <= program.safeSeconds) {
    return { kind: "fits", headroomSeconds: round3(program.safeSeconds - seconds) };
  }
  if (seconds <= program.maxSampleSeconds) {
    return { kind: "risky", safeSeconds: program.safeSeconds, maxSampleSeconds: program.maxSampleSeconds };
  }
  return { kind: "exceeds", maxSampleSeconds: program.maxSampleSeconds, remedies: LENGTH_REMEDIES };
}
function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}
export interface ChordChangeReattack {
  trackId: string;
  trackName: string;
  changes: Array<{ atBeats: number; atSeconds: number; overlapSeconds: number; attacks: number; }>;
  changesTotal: number;
  notes: number;
}
const MAX_REPORTED_CHANGES = 8;
const REATTACK_EPSILON = 1e-6;
export function chordChangeReattacks(
  arrangement: { tracks: readonly { id: string; name: string }[]; notesByTrack?: Record<string, readonly NoteEvent[] | undefined> },
  bpm = 120
): ChordChangeReattack[] {
  const reports: ChordChangeReattack[] = [];
  for (const track of arrangement.tracks) {
    const notes = [...(arrangement.notesByTrack?.[track.id] ?? [])];
    if (notes.length < 2) continue;
    const chords = new Map<number, NoteEvent[]>();
    for (const note of notes) {
      const key = Math.round(note.startBeats * 1e6) / 1e6;
      chords.set(key, [...(chords.get(key) ?? []), note]);
    }
    const onsets = [...chords.keys()].sort((a, b) => a - b);
    if (onsets.length < 2) continue;
    const chordal = [...chords.values()].some((chord) => chord.length >= 2);
    const meanLength = notes.reduce((sum, note) => sum + note.lengthBeats, 0) / notes.length;
    if (!chordal && meanLength < 1) continue;
    const changes: ChordChangeReattack["changes"] = [];
    let total = 0;
    for (let index = 0; index + 1 < onsets.length; index += 1) {
      const current = chords.get(onsets[index]!)!;
      const next = chords.get(onsets[index + 1]!)!;
      const currentEnd = Math.max(...current.map((note) => note.startBeats + note.lengthBeats));
      const nextStart = onsets[index + 1]!;
      const overlapBeats = currentEnd - nextStart;
      if (overlapBeats <= REATTACK_EPSILON) continue;
      total += 1;
      if (changes.length < MAX_REPORTED_CHANGES) {
        changes.push({ atBeats: round3(nextStart), atSeconds: round3((nextStart * 60) / bpm), overlapSeconds: round3((overlapBeats * 60) / bpm), attacks: next.length });
      }
    }
    if (total > 0) reports.push({ trackId: track.id, trackName: track.name, changes, changesTotal: total, notes: notes.length });
  }
  return reports;
}
export function chordChangeReattackNote(reports: readonly ChordChangeReattack[]): string | null {
  if (reports.length === 0) return null;
  const parts = reports.map((report) => {
    const first = report.changes[0];
    const where = first
      ? `; first at beat ${first.atBeats} = ${first.atSeconds} s, where ${first.attacks} note(s) attack over the previous chord's ${first.overlapSeconds} s of remaining sound`
      : "";
    return `${report.trackName} (${report.trackId}): ${report.changesTotal} chord change(s) across ${report.notes} note(s)${where}`;
  });
  return (
    `chordChangeReattacks: ${parts.join(" | ")}. ` +
    "The notes overlap, so the part is not detached — but overlap is not legato: each new note starts its own attack, " +
    "so at these instants a fresh onset lands on top of a sounding one. A sustained bed usually wants the join to be " +
    "continuous rather than re-struck; a rhythmic figure wants the re-strike. This is reported rather than changed."
  );
}
export type StringSituation = | "sustained-bed" | "legato-line" | "short-repeating" | "plucked-walking" | "tension-tremolo" | "accent-attack";
export interface StringSituationRule {
  situation: StringSituation;
  preferred: readonly StringTechnique[];
  range?: readonly [number, number];
  why: string;
  recognisedBy: string;
}
export const STRING_SITUATION_RULES: readonly StringSituationRule[] = [
  {
    situation: "sustained-bed",
    preferred: ["sustain", "quiet", "non-vibrato"],
    why: "长和弦铺底: the section's recorded vibrato is the warm default, and the quiet take is the answer when the bed has to sit under everything — one recorded layer at the file's own `volume=20`, for a whole part that must sit soft rather than for shaping one note. Non-vibrato is the third preference and has exactly one program upstream, the contrabass's `ContrabassSusNV` (mirrored in the 2026-10-02 Part 2 round; 18.195 s longest sample, the longest sustained string in the mirror), so on every other instrument that preference has no row and the choice falls through to sustain.",
    recognisedBy: "several notes starting together, each with lengthBeats reaching the next chord's start (what `legatoGapsFor` reads), or a part whose mean length is a beat or more",
  },
  {
    situation: "legato-line",
    preferred: ["sustain", "quiet"],
    why: "连奏: a line that must sound connected is one sustained note per pitch group whose releases overlap the next attack. The technique is the same as a bed; what differs is that the notes must be written overlapping, which is `legatoGaps`'s report and not this table's choice. **Overlap is the writing half only** — a note that starts its own gain envelope from silence re-attacks however much it overlaps, so this rule is a statement about the notes and not yet a guarantee about the sound.",
    recognisedBy: "a single-voice part whose consecutive notes are joined (`legatoGapsFor` reports none) and whose mean length is under a bar",
  },
  { situation: "short-repeating", preferred: ["spiccato", "pizzicato"], why: "短促/重复(跳音、节奏型): spiccato is the bouncing short bow and is what a repeated staccato figure is, with a round robin of 2 so the repeats do not machine-gun one sample. ⭐ Its bytes are mirrored since 2026-10-02, so this resolves to the bow (measured: the violin's longest spiccato sample is 3.208 s, the cello's 3.502 s, the contrabass's 3.283 s), and pizzicato is the fallback for an instrument whose spiccato is out of range rather than the everyday answer it used to be.", recognisedBy: "many notes of the same pitch in a run, or notes whose lengthBeats is a fraction of the gap to the next onset" },
  { situation: "plucked-walking", preferred: ["pizzicato"], range: [24, 60], why: "拨弦/低音走动: pizzicato on the contrabass is the walking bass, and its 6.024 s longest sample is why a low plucked line reads as a line rather than as clicks. The register is part of the situation — a viola pizzicato is a plucked string and is not a walking bass — so this rule carries a range and the others do not.", recognisedBy: "a low part (MIDI 24–60, the contrabass's own compass) whose notes are short and separated, or a part explicitly marked plucked" },
  {
    situation: "tension-tremolo",
    preferred: ["tremolo", "sustain"],
    why: "震音/紧张: tremolo is the rapid repeated bow, and it is the one texture that says tension rather than warmth. ⭐ Its bytes are mirrored since 2026-10-02 (four section programs plus the solo violin's), so this now reaches the tremolo itself — measured longest samples 13.130 s violin, 15.572 s viola, 11.183 s cello, 10.639 s contrabass, 9.447 s solo violin — and `sustain` is the fallback for a note outside the five programs' 24–96 compass rather than the everyday answer it used to be.",
    recognisedBy: "a note written much longer than its neighbours with no change of pitch, or an explicit tremolo marking",
  },
  { situation: "accent-attack", preferred: ["pizzicato", "spiccato"], why: "重音/突强: a sforzando needs an attack, and a bowed sustain recorded with a soft onset does not have one — no velocity will add it, because velocity selects a take rather than shaping a note. A pluck supplies the attack; where the note must then be held, the honest answer is that this library cannot do both at once.", recognisedBy: "one note much louder than its neighbours in the same part (a velocity far above the part's own median)" },
];
export const STRING_SITUATION_IDS: readonly StringSituation[] = STRING_SITUATION_RULES.map((rule) => rule.situation);
export function ruleFor(situation: StringSituation): StringSituationRule | undefined {
  return STRING_SITUATION_RULES.find((rule) => rule.situation === situation);
}
export const STRING_INSTRUMENT_IDS: readonly StringInstrument[] = [...new Set(STRING_TECHNIQUES.map((program) => program.instrument))];
export interface TechniqueRejection { technique: StringTechnique; reason: "not-mirrored" | "out-of-range" | "no-program" | "length-exceeds"; }
export interface TechniqueChoice {
  instrument: StringInstrument;
  situation: StringSituation;
  program?: StringTechniqueProgram;
  assetId?: string;
  rejected: TechniqueRejection[];
  firstChoice: boolean;
  length?: LengthVerdict;
}
export function chooseTechnique(input: { instrument: StringInstrument; situation: StringSituation; note?: number; lengthBeats?: number; bpm?: number; }): TechniqueChoice {
  const rule = ruleFor(input.situation);
  const rejected: TechniqueRejection[] = [];
  if (!rule) {
    return { instrument: input.instrument, situation: input.situation, rejected, firstChoice: false };
  }
  if (rule.range && input.note !== undefined && (input.note < rule.range[0] || input.note > rule.range[1])) {
    return { instrument: input.instrument, situation: input.situation, rejected, firstChoice: false };
  }
  for (let index = 0; index < rule.preferred.length; index += 1) {
    const technique = rule.preferred[index]!;
    const program = programFor(input.instrument, technique);
    if (!program) {
      rejected.push({ technique, reason: "no-program" });
      continue;
    }
    if (!program.mirrored) {
      rejected.push({ technique, reason: "not-mirrored" });
      continue;
    }
    if (input.note !== undefined && (input.note < program.lowestNote || input.note > program.highestNote)) {
      rejected.push({ technique, reason: "out-of-range" });
      continue;
    }
    const verdict =
      input.lengthBeats !== undefined && input.bpm !== undefined
        ? resolveLengthConstraint(program, input.lengthBeats, input.bpm)
        : undefined;
    return { instrument: input.instrument, situation: input.situation, program, assetId: program.assetId, rejected, firstChoice: index === 0, ...(verdict ? { length: verdict } : {}) };
  }
  return { instrument: input.instrument, situation: input.situation, rejected, firstChoice: false };
}
export function secondsForNote(note: Pick<NoteEvent, "lengthBeats">, bpm: number): number {
  return round3((note.lengthBeats * 60) / bpm);
}
