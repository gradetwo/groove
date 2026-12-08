import path from "node:path";
import { ToolDefinition, failure } from "./toolKit";
import { setVocalMelody } from "./vocal";
import { flattenMcpArrangement, getMcpArrangement, getMcpTrack, setMcpTrackGs1, setMcpTrackNotes } from "./arrangement";
import { FACTORY_VOCAL_PATCHES, vocalPatchById } from "../src/data/vocalPatches";
import { STEPS_PER_BAR } from "../src/data/noteEvents";
import { z } from "zod";
export const VOCAL_TOOLS: ToolDefinition[] = [
  {
    name: "set_arrangement_vocal_melody",
    title: "Bind a lyric to a melody and check its tones (倒字)",
    description:
      "Put syllables on a song's vocal lane, one per note and at the same index as its pitch, and return the prosody check on the result. Give `pitches` to set the melody yourself, or give only the lyric and a melody is written for it. Tones are input (1 阴平, 2 阳平, 3 上声, 4 去声, 0/5 neutral) and never guessed. A rising tone sung on a falling interval is reported as a warning, because that is what makes a listener hear the wrong word.",
    readOnly: false,
    inputSchema: {
      arrangementId: z.string().describe("the arrangement whose track sings these syllables"),
      trackId: z.string().describe("the track the syllables are written to; **its notes are replaced**"),
      syllables: z.array(z.string().max(8)).min(1).max(64).describe("one syllable per note, in order"),
      tones: z.array(z.number().int().min(0).max(5)).min(1).max(64).describe("one tone per syllable"),
      pitches: z.array(z.number().int().min(0).max(127)).optional().describe("the notes to sing them on; omitted, a melody is written"),
      seed: z.number().int().min(0).max(1_000_000).optional(),
      tonic: z.number().int().min(0).max(108).optional().describe("key for a written melody; default 60"),
      mode: z.enum(["major", "minor"]).optional(),
    },
    handler: (args) => {
      try {
        const arrangementId = String(args.arrangementId);
        const trackId = String(args.trackId);
        const { flattened } = flattenMcpArrangement(arrangementId);
        const result = setVocalMelody({
          pattern: flattened.pattern,
          syllables: args.syllables as string[],
          tones: args.tones as number[],
          pitches: args.pitches as number[] | undefined,
          seed: args.seed as number | undefined,
          tonic: args.tonic as number | undefined,
          mode: args.mode as "major" | "minor" | undefined,
        });
        const notes = result.notes.map((sung) => ({ pitch: sung.pitch, startBeats: (sung.step / STEPS_PER_BAR) * 4, lengthBeats: 4 / STEPS_PER_BAR, velocity: 0.8 }));
        return {
          arrangementId,
          trackId,
          notes,
          syllables: result.notes,
          prosody: result.prosody,
          edit: setMcpTrackNotes(arrangementId, trackId, notes),
          ...(result.warnings.length ? { warnings: result.warnings } : {}),
        };
      } catch (error) {
        return failure((error as Error).message);
      }
    },
  },
  {
    name: "synthesize_vocal",
    title: "Give a vocal lane one of the factory vowel voices",
    description:
      "Voice a lane with one of the synth's five factory vocal-choir patches: vocalah, vocaloh, vocalee, vocaloo, vocalhum. Writes the lane's own GS-1 sound (`gs1Patch`) to that patch's share code, so the notes already on the lane sound through it. Pick by `patch` id or by `vowel` (a/o/e/oo/hum). This does not synthesise singing: a share code carries a voice, not words, so bind the lyric to the notes with set_arrangement_vocal_melody instead.",
    readOnly: false,
    inputSchema: {
      arrangementId: z.string(),
      track: z.string().max(40).describe("the lane to voice, by track id or name"),
      patch: z.string().max(24).optional().describe("a factory vocal patch id; omit to use the one named by `vowel`"),
      vowel: z.string().max(8).optional().describe("ah, oh, ee, oo or hum — picks the patch by the vowel it is shaped for"),
    },
    handler: (args) => {
      const arrangementId = String(args.arrangementId);
      const arrangement = getMcpArrangement(arrangementId);
      if (!arrangement) return failure(`no arrangement "${arrangementId}" — create one first`);
      const wanted = args.patch === undefined ? undefined : String(args.patch);
      const vowel = args.vowel === undefined ? undefined : String(args.vowel).toLowerCase();
      const patch = wanted !== undefined ? vocalPatchById(wanted) : undefined;
      if (wanted !== undefined && patch === undefined) {
        return failure(
          `no factory vocal patch "${wanted}" — the five are ${FACTORY_VOCAL_PATCHES.map((row) => row.id).join(", ")}`
        );
      }
      const byVowel = vowel === undefined ? undefined : FACTORY_VOCAL_PATCHES.find((row) => row.vowel === vowel || row.id.endsWith(vowel));
      if (patch === undefined && vowel !== undefined && byVowel === undefined) {
        return failure(
          `no factory vocal patch for vowel "${vowel}" — the five are ${FACTORY_VOCAL_PATCHES.map((row) => `${row.id} (${row.vowel})`).join(", ")}`
        );
      }
      const chosen = patch ?? byVowel ?? vocalPatchById("vocalah")!;
      const key = String(args.track);
      const target = arrangement.tracks.find((row) => row.id === key) ?? arrangement.tracks.find((row) => row.name === key);
      if (!target) {
        return failure(
          `no track "${key}" in "${arrangementId}" — the tracks are ${arrangement.tracks.map((row) => `${row.id} (${row.name})`).join(", ")}`
        );
      }
      if (getMcpTrack(arrangementId, target.id) === undefined) return failure(`track "${key}" disappeared before it could be voiced`);
      const result = setMcpTrackGs1(arrangementId, target.id, chosen.shareCode, null);
      return {
        arrangementId,
        trackId: target.id,
        track: target.name,
        voice: { patch: chosen.id, label: chosen.label, vowel: chosen.vowel, shareCode: chosen.shareCode },
        bound: "the lane's own sound, so its notes sound through this voice",
        notDone: "singing synthesis — a share code carries a voice, not words; bind the lyric with set_arrangement_vocal_melody",
        summary: result.summary,
      };
    },
  },
];
