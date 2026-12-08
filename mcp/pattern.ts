import type { SequencerPattern, SequencerTrack } from "../src/types/genre";
import { resolveGs1Lane } from "../src/audio/gs1/gs1Tracks";
import type { OfflineAudioLaneReport } from "../src/audio/offlineAudioLanes";
import { clonePattern } from "./library";
import { buildArpeggioPattern, calculateStrumTiming, expandArpeggioVoicing, type ArpPatternType, type ArpRate, type StrumDirection } from "../src/utils/arpeggiatorTheory";
export const TRACK_IDS = ["kick", "snare", "hihat", "percussion", "bass", "chords", "lead", "fx", "audio"] as const;
export type TrackId = (typeof TRACK_IDS)[number];
const TRACK_ALIASES: Record<string, TrackId> = {
  kick: "kick",
  drum: "kick",
  "808": "kick",
  snare: "snare",
  clap: "snare",
  rim: "snare",
  hihat: "hihat",
  hat: "hihat",
  oh: "hihat",
  ch: "hihat",
  perc: "percussion",
  percussion: "percussion",
  shaker: "percussion",
  tom: "percussion",
  bass: "bass",
  "808_bass": "bass",
  chord: "chords",
  chords: "chords",
  harmony: "chords",
  pad: "chords",
  lead: "lead",
  melody: "lead",
  arp: "lead",
  fx: "fx",
  effect: "fx",
  audio: "audio",
  sample: "audio",
  sampler: "audio",
  loop: "audio",
};
export function resolveTrackId(name: string): TrackId | null {
  const normalised = name.trim().toLowerCase().replace(/[^a-z0-9]/g, "");
  return TRACK_ALIASES[normalised] ?? null;
}
export function findTrack(pattern: SequencerPattern, name: string): SequencerTrack | null {
  const wanted = name.trim();
  if (wanted.length > 0) {
    const byLaneId = pattern.tracks.find((track) => track.laneId === wanted);
    if (byLaneId) return byLaneId;
  }
  const id = resolveTrackId(name);
  if (!id) return null;
  return pattern.tracks.find((track) => track.track_id === id) ?? null;
}
export function audioLaneReplyFields(report: OfflineAudioLaneReport | undefined): Record<string, unknown> {
  if (!report) return {};
  const fields: Record<string, unknown> = {};
  if (report.lanes.length) {
    fields.renderedAudioLanes = report.lanes.map((lane) => ({ track_id: lane.track_id, ...(lane.laneId ? { laneId: lane.laneId } : {}), name: lane.name }));
  }
  if (report.problems.length) {
    fields.skippedLanes = report.problems.map((problem) => ({
      track_id: problem.track_id,
      ...(problem.laneId ? { laneId: problem.laneId } : {}),
      name: problem.name,
      ...(problem.assetId ? { assetId: problem.assetId } : {}),
      reason: problem.reason,
    }));
    fields.skippedNote = "these lanes are not in the render; each entry names the lane and why";
  }
  if (report.catalogueProblem) {
    fields.audioLaneCatalogueProblem = report.catalogueProblem;
  }
  if (report.legato) {
    const { planned, voices } = report.legato;
    const refusedReasons: Record<string, number> = {};
    for (const refusal of voices?.refusals ?? []) refusedReasons[refusal.reason] = (refusedReasons[refusal.reason] ?? 0) + 1;
    fields.audioLaneLegato = {
      overlappingChordChanges: planned.overlappingOnsets,
      notesOnThem: planned.notesAtOverlaps,
      handedOverByTheRule: planned.joins,
      refusedByTheRule: planned.reattacks,
      ...(voices ? { carriedByTheVoice: voices.joins, refusedByTheVoice: voices.refusals.length } : {}),
      ...(Object.keys(refusedReasons).length > 0 ? { refusedBecause: refusedReasons } : {}),
      attacksOnSoundingChords: planned.reattacks + (voices ? voices.refusals.length : planned.joins),
      lanes: planned.lanes.map((lane) => ({
        track_index: lane.trackIndex,
        name: lane.name,
        assetId: lane.assetId,
        ...(lane.technique ? { technique: lane.technique } : {}),
        legatoCapable: lane.legatoCapable,
        overlappingChordChanges: lane.overlappingOnsets,
        notesOnThem: lane.notesAtOverlaps,
        handedOver: lane.joins,
        refused: lane.reattacks,
      })),
    };
    fields.audioLaneLegatoNote =
      "an overlap the bow never stopped is a legato: `handedOverByTheRule` notes are carried by the voice already sounding instead of starting their own attack, " +
      "`attacksOnSoundingChords` is how many still do, and no handover is dropped in silence — each refusal is either the rule's (a repeated pitch, a non-sustained " +
      "technique) or the voice layer's, with the reason counted in `refusedBecause`";
  }
  return fields;
}
function seededRandom(seed: number): () => number {
  let state = (seed | 0) || 0x2f6e2b1;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return ((state >>> 0) % 100000) / 100000;
  };
}
export type PatternOp =
  | { op: "set_step"; track: string; step: number; velocity?: number; pitch?: number; gate?: number }
  | { op: "clear_step"; track: string; step: number }
  | { op: "set_velocity"; track: string; step: number; velocity: number }
  | { op: "set_pitch"; track: string; step: number; pitch: number }
  | { op: "set_gate"; track: string; step: number; gate: number }
  | { op: "transpose"; semitones: number; tracks?: string[] }
  | { op: "humanize"; amount?: number; velocityAmount?: number; seed?: number; tracks?: string[] }
  | { op: "swing"; amount: number }
  /**
   * Place a chord progression on a lane, **one chord per bar**.
   *
   * The chords are concrete (`number[][]`, MIDI notes) rather than a progression id, because this module is pure and cannot reach the
   * progression library — the tool layer resolves an id first. That keeps the operation replayable without the library and leaves the
   * library the single source of what a named progression is.
   */
  | { op: "set_chord_progression"; track?: string; chords: number[][]; velocity?: number }
  /**
   * **The performance transforms that used to exist only in the interface**, baked into the steps:
   * `arp` arpeggiates each held chord, `strum` spreads its notes across consecutive steps.
   *
   * The musical decisions are not re-made here — the melodious register and the octave spread come from
   * `expandArpeggioVoicing`, the note order from `buildArpeggioPattern`, and the strum order and its
   * velocity sweep from `calculateStrumTiming`, all from `src/utils/arpeggiatorTheory.ts`, the engine the
   * chord panel and the live player use. This op decides only **where on the grid** those notes land.
   *
   * It rewrites the named lane in place, so the interface's "bake the arpeggio to the lead" flow is
   * `copy_track` (chords → lead) followed by `transform_pattern` on the copy.
   */
  | {
      op: "transform_pattern";
      variant: "arp" | "strum";
      track: string;
      pattern?: ArpPatternType;
      rate?: ArpRate;
      octaves?: number;
      gate?: number;
      direction?: StrumDirection;
      speedMs?: number;
    }
  /**
   * Add a second lane of a kind (owner decision 1A, made usable).
   *
   * `laneId` defaults to `<kind>-<n>`, derived from how many lanes of that kind exist, so two calls never collide by accident. `from` copies an existing lane's
   * arrays — by `laneId` first, then by kind — so a counter-melody can start from the melody it answers. A name is required to be **distinct** inside the
   * pattern, because the exporter names tracks by `name` (`AbletonExporter.ts:128`) and two identical names would produce two identical tracks in a Live set.
   */
  | { op: "add_lane"; track: string; laneId?: string; from?: string; name?: string }
  | { op: "clear_track"; track: string }
  | { op: "copy_track"; from: string; to: string };
export interface OpReport { op: string; ok: boolean; detail: string; }
export interface ApplyResult { pattern: SequencerPattern; applied: OpReport[]; }
export function applyPatternOps(pattern: SequencerPattern, ops: PatternOp[]): ApplyResult {
  const next = clonePattern(pattern);
  const applied: OpReport[] = [];
  const inRange = (track: SequencerTrack, step: number) => step >= 0 && step < track.steps.length;
  for (const op of ops) {
    switch (op.op) {
      case "set_step": {
        const track = findTrack(next, op.track);
        if (!track) {
          applied.push({ op: op.op, ok: false, detail: `unknown track "${op.track}"` });
          break;
        }
        if (!inRange(track, op.step)) {
          applied.push({ op: op.op, ok: false, detail: `step ${op.step} is outside 0..${track.steps.length - 1}` });
          break;
        }
        track.steps[op.step] = 1;
        if (op.velocity !== undefined) {
          track.velocity = track.velocity ?? track.steps.map(() => 100);
          track.velocity[op.step] = clampVelocity(op.velocity);
        }
        if (op.pitch !== undefined) {
          track.pitch = track.pitch ?? track.steps.map(() => null);
          track.pitch[op.step] = op.pitch;
        }
        if (op.gate !== undefined) {
          track.gate = track.gate ?? track.steps.map(() => 1);
          track.gate[op.step] = op.gate;
        }
        applied.push({ op: op.op, ok: true, detail: `${track.track_id}[${op.step}] = 1` });
        break;
      }
      case "clear_step": {
        const track = findTrack(next, op.track);
        if (!track) {
          applied.push({ op: op.op, ok: false, detail: `unknown track "${op.track}"` });
          break;
        }
        if (!inRange(track, op.step)) {
          applied.push({ op: op.op, ok: false, detail: `step ${op.step} is outside the track` });
          break;
        }
        track.steps[op.step] = 0;
        applied.push({ op: op.op, ok: true, detail: `${track.track_id}[${op.step}] = 0` });
        break;
      }
      case "set_velocity": {
        const track = findTrack(next, op.track);
        if (!track) {
          applied.push({ op: op.op, ok: false, detail: `unknown track "${op.track}"` });
          break;
        }
        if (!inRange(track, op.step)) {
          applied.push({ op: op.op, ok: false, detail: `step ${op.step} is outside the track` });
          break;
        }
        track.velocity = track.velocity ?? track.steps.map(() => 100);
        track.velocity[op.step] = clampVelocity(op.velocity);
        applied.push({ op: op.op, ok: true, detail: `${track.track_id}[${op.step}] velocity = ${clampVelocity(op.velocity)}` });
        break;
      }
      case "set_pitch":
      case "set_gate": {
        const track = findTrack(next, op.track);
        if (!track) {
          applied.push({ op: op.op, ok: false, detail: `unknown track "${op.track}"` });
          break;
        }
        if (!inRange(track, op.step)) {
          applied.push({ op: op.op, ok: false, detail: `step ${op.step} is outside the track` });
          break;
        }
        if (op.op === "set_pitch") {
          track.pitch = track.pitch ?? track.steps.map(() => null);
          track.pitch[op.step] = op.pitch;
        } else {
          track.gate = track.gate ?? track.steps.map(() => 1);
          track.gate[op.step] = op.gate;
        }
        applied.push({ op: op.op, ok: true, detail: `${track.track_id}[${op.step}] updated` });
        break;
      }
      case "transpose": {
        const targets = op.tracks?.length
          ? op.tracks.map((name) => findTrack(next, name)).filter((track): track is SequencerTrack => !!track)
          : next.tracks;
        for (const track of targets) {
          if (!track.pitch) continue;
          track.pitch = track.pitch.map((pitch) => (pitch === null ? null : pitch + op.semitones));
          if (track.pitches) {
            track.pitches = track.pitches.map((stack) => stack?.map((pitch) => pitch + op.semitones) ?? null);
          }
        }
        applied.push({
          op: op.op,
          ok: targets.length > 0,
          detail: `${op.semitones >= 0 ? "+" : ""}${op.semitones} semitones on ${targets.length} track(s)`,
        });
        break;
      }
      case "humanize": {
        const random = seededRandom(op.seed ?? 1);
        const velocityAmount = op.velocityAmount ?? op.amount ?? 0.15;
        const targets = op.tracks?.length
          ? op.tracks.map((name) => findTrack(next, name)).filter((track): track is SequencerTrack => !!track)
          : next.tracks.filter((track) => track.track_id !== "kick");
        let touched = 0;
        for (const track of targets) {
          const velocities = track.velocity ?? track.steps.map(() => 100);
          track.velocity = track.steps.map((on, index) => {
            if (!on) return velocities[index] ?? 100;
            const offset = (random() * 2 - 1) * velocityAmount * 40;
            touched += 1;
            return clampVelocity((velocities[index] ?? 100) + offset);
          });
        }
        applied.push({ op: op.op, ok: true, detail: `jittered ${touched} step(s) by ±${Math.round(velocityAmount * 40)}` });
        break;
      }
      case "swing": {
        next.swing = Math.max(0, Math.min(100, op.amount));
        applied.push({ op: op.op, ok: true, detail: `swing = ${next.swing}` });
        break;
      }
      case "clear_track": {
        const track = findTrack(next, op.track);
        if (!track) {
          applied.push({ op: op.op, ok: false, detail: `unknown track "${op.track}"` });
          break;
        }
        track.steps = track.steps.map(() => 0);
        if (track.velocity) track.velocity = track.velocity.map(() => 0);
        applied.push({ op: op.op, ok: true, detail: `${track.track_id} cleared` });
        break;
      }
      case "copy_track": {
        const from = findTrack(next, op.from);
        const to = findTrack(next, op.to);
        if (!from || !to) {
          applied.push({ op: op.op, ok: false, detail: `need both "${op.from}" and "${op.to}" to exist` });
          break;
        }
        to.steps = [...from.steps];
        to.velocity = from.velocity ? [...from.velocity] : from.steps.map((on) => (on ? 100 : 0));
        if (from.pitch) to.pitch = [...from.pitch];
        if (from.gate) to.gate = [...from.gate];
        applied.push({ op: op.op, ok: true, detail: `${from.track_id} → ${to.track_id}` });
        break;
      }
      case "add_lane": {
        const kind = resolveTrackId(op.track);
        if (!kind) {
          const kinds = Object.keys(TRACK_ALIASES).sort().join(", ");
          applied.push({ op: op.op, ok: false, detail: `"${op.track}" is not a lane kind — the kinds are: ${kinds}` });
          break;
        }
        const sameKind = next.tracks.filter((track) => track.track_id === kind).length;
        const laneId = (op.laneId ?? `${kind}-${sameKind + 1}`).trim();
        if (!laneId) {
          applied.push({ op: op.op, ok: false, detail: "a laneId cannot be empty" });
          break;
        }
        if (next.tracks.some((track) => (track.laneId ?? track.track_id) === laneId)) {
          applied.push({ op: op.op, ok: false, detail: `a lane called "${laneId}" already exists` });
          break;
        }
        const source = op.from ? findTrack(next, op.from) : null;
        if (op.from && !source) {
          applied.push({ op: op.op, ok: false, detail: `no lane "${op.from}" to copy from` });
          break;
        }
        const steps = source ? [...source.steps] : next.tracks[0]!.steps.map(() => 0);
        const firstOfKind = next.tracks.find((track) => track.track_id === kind);
        const name = (op.name ?? `${source?.name ?? firstOfKind?.name ?? kind} ${sameKind + 1}`).trim();
        if (next.tracks.some((track) => track.name === name)) {
          applied.push({ op: op.op, ok: false, detail: `a lane named "${name}" already exists — the exporter names tracks by it` });
          break;
        }
        next.tracks.push({
          track_id: kind,
          laneId,
          name,
          instrument: source?.instrument ?? next.tracks[0]!.instrument,
          steps,
          ...(source?.velocity ? { velocity: [...source.velocity] } : {}),
          ...(source?.pitch ? { pitch: [...source.pitch] } : {}),
          ...(source?.gate ? { gate: [...source.gate] } : {}),
          ...(source?.pitches ? { pitches: source.pitches.map((stack) => (stack ? [...stack] : stack)) } : {}),
          ...(source?.syllables ? { syllables: [...source.syllables] } : {}),
        } as (typeof next.tracks)[number]);
        applied.push({ op: op.op, ok: true, detail: `${kind} lane "${laneId}" named "${name}"${source ? ` copied from "${op.from}"` : ""}` });
        break;
      }
      case "set_chord_progression": {
        const lane = findTrack(next, op.track ?? "chords") ?? findTrack(next, "chords");
        if (!lane) {
          applied.push({ op: op.op, ok: false, detail: `no chords lane on this pattern (looked for "${op.track ?? "chords"}")` });
          break;
        }
        const stepsPerBar = 16;
        const bars = Math.max(1, Math.floor((lane.steps?.length ?? stepsPerBar) / stepsPerBar));
        const taken = Math.min(bars, op.chords.length);
        lane.pitches = lane.pitches ?? lane.steps.map(() => null);
        lane.steps = lane.steps.map(() => 0);
        for (let bar = 0; bar < taken; bar += 1) {
          const chord = (op.chords[bar] ?? []).filter((note) => Number.isFinite(note) && note > 0).slice(0, 8);
          if (!chord.length) continue;
          const at = bar * stepsPerBar;
          lane.steps[at] = 1;
          lane.pitches[at] = chord.map((note) => Math.round(note));
          if (lane.velocity) lane.velocity[at] = clampVelocity(op.velocity ?? 100);
        }
        applied.push({
          op: op.op,
          ok: true,
          detail: `${taken} chord(s) on ${lane.track_id}, one per bar${op.chords.length > taken ? ` (${op.chords.length - taken} beyond the pattern were dropped)` : ""}`,
        });
        break;
      }
      case "transform_pattern": {
        const lane = findTrack(next, op.track);
        if (!lane) {
          applied.push({ op: op.op, ok: false, detail: `unknown track "${op.track}"` });
          break;
        }
        applied.push(transformLane(lane, op, next));
        break;
      }
      default: {
        const unknown = op as { op: string };
        applied.push({ op: unknown.op, ok: false, detail: "unknown operation" });
      }
    }
  }
  return { pattern: next, applied };
}
const TRANSFORM_VARIANTS = ["arp", "strum"] as const;
const ARP_PATTERNS: ArpPatternType[] = ["up", "down", "up_down", "random", "converge"];
const ARP_RATES: ArpRate[] = ["1/8", "1/16", "1/8T", "1/16T"];
const STRUM_DIRECTIONS: StrumDirection[] = ["down", "up", "alternate"];
function stepsPerBeat(resolution: string | undefined): number {
  if (resolution === "1/8") return 2;
  if (resolution === "1/32") return 8;
  return 4;
}
function heldChords(track: SequencerTrack): Array<{ at: number; notes: number[]; velocity: number }> {
  const holds: Array<{ at: number; notes: number[]; velocity: number }> = [];
  track.steps.forEach((on, at) => {
    if (!on) return;
    const stack = track.pitches?.[at];
    const root = track.pitch?.[at];
    const notes =
      Array.isArray(stack) && stack.length > 0
        ? stack.filter((note) => Number.isFinite(note))
        : typeof root === "number" && root > 0
          ? [root]
          : [];
    if (notes.length > 0) holds.push({ at, notes, velocity: track.velocity?.[at] ?? 100 });
  });
  return holds;
}
function transformLane(
  lane: SequencerTrack,
  op: Extract<PatternOp, { op: "transform_pattern" }>,
  pattern: SequencerPattern
): OpReport {
  const fail = (detail: string): OpReport => ({ op: "transform_pattern", ok: false, detail });
  if (!TRANSFORM_VARIANTS.includes(op.variant)) {
    return fail(
      `"${op.variant}" is not a transform — the variants are arp (arpeggiate each held chord) and strum (spread each held chord's notes across steps)`
    );
  }
  const holds = heldChords(lane);
  const laneName = lane.laneId ?? lane.track_id;
  if (holds.length === 0) {
    return fail(
      `"${laneName}" holds no chord to transform — a held chord is a sounding step with stacked notes (pitches[i]); write one with set_chord_progression, or copy_track a lane that has one`
    );
  }
  const arpPattern = op.pattern ?? "up";
  const rate = op.rate ?? "1/16";
  const octaves = op.octaves ?? 2;
  const gate = op.gate ?? 0.8;
  const direction = op.direction ?? "down";
  const speedMs = op.speedMs ?? 25;
  if (op.variant === "arp") {
    if (!ARP_PATTERNS.includes(arpPattern)) {
      return fail(`"${op.pattern}" is not an arpeggio pattern — the patterns are ${ARP_PATTERNS.join(", ")}`);
    }
    if (arpPattern === "random") {
      return fail(
        'the engine\'s "random" arpeggio is chosen at playback time (Math.random) and the pure function returns the ascending pool, so MCP cannot reproduce it — use up, down, up_down or converge, and humanize with a seed for bounded variation'
      );
    }
    if (!ARP_RATES.includes(rate)) {
      return fail(`"${op.rate}" is not an arp rate — the rates are ${ARP_RATES.join(", ")}`);
    }
    if (!Number.isInteger(octaves) || octaves < 1 || octaves > 3) {
      return fail(`octaves ${op.octaves} is outside the engine's 1..3`);
    }
    if (!(gate >= 0.2 && gate <= 1)) {
      return fail(`gate ${op.gate} is outside the engine's 0.2..1`);
    }
  } else {
    if (!STRUM_DIRECTIONS.includes(direction)) {
      return fail(`"${op.direction}" is not a strum direction — the directions are ${STRUM_DIRECTIONS.join(", ")}`);
    }
    if (!(speedMs >= 10 && speedMs <= 80)) {
      return fail(`speedMs ${op.speedMs} is outside the engine's 10..80`);
    }
  }
  const length = lane.steps.length;
  const baseVelocity = holds.map((hold) => hold.velocity);
  const cleared = lane.steps.filter(Boolean).length;
  lane.steps = lane.steps.map(() => 0);
  lane.pitch = (lane.pitch && lane.pitch.length === length ? lane.pitch : lane.steps).map(() => null);
  lane.pitches = (lane.pitches && lane.pitches.length === length ? lane.pitches : lane.steps).map(() => null);
  lane.gate = (lane.gate && lane.gate.length === length ? lane.gate : lane.steps).map(() => 1);
  lane.velocity = (lane.velocity && lane.velocity.length === length ? lane.velocity : lane.steps).map((value) => (typeof value === "number" ? value : 100));
  const spanOf = (index: number) => (holds[index + 1]?.at ?? length) - holds[index]!.at;
  if (op.variant === "arp") {
    const stepInterval = rate === "1/8" ? 2 : 1;
    let written = 0;
    holds.forEach((hold, index) => {
      const sequence = buildArpeggioPattern(expandArpeggioVoicing(hold.notes, octaves), arpPattern);
      if (sequence.length === 0) return;
      for (let step = hold.at, i = 0; step < hold.at + spanOf(index); step += stepInterval, i += 1) {
        const midi = sequence[i % sequence.length]!;
        lane.steps[step] = 1;
        lane.pitch![step] = midi;
        lane.pitches![step] = [midi];
        lane.gate![step] = gate;
        lane.velocity![step] = clampVelocity(baseVelocity[index] ?? 100);
        written += 1;
      }
    });
    return {
      op: "transform_pattern",
      ok: true,
      detail: `arpeggiated ${holds.length} held chord(s) on "${laneName}" as ${arpPattern} (${octaves} octave(s), ${rate}): ${written} note(s), ${cleared} step(s) cleared`,
    };
  }
  const stepMs = 60000 / pattern.bpm / stepsPerBeat(pattern.resolution);
  const stride = Math.max(1, Math.round(speedMs / stepMs));
  let written = 0;
  let dropped = 0;
  holds.forEach((hold, index) => {
    const timings = calculateStrumTiming(hold.notes, direction, speedMs, index);
    timings.forEach((timing, i) => {
      const at = hold.at + i * stride;
      if (at >= hold.at + spanOf(index) || at >= length) {
        dropped += 1;
        return;
      }
      lane.steps[at] = 1;
      lane.pitch![at] = timing.midi;
      lane.pitches![at] = [timing.midi];
      lane.gate![at] = 1;
      lane.velocity![at] = clampVelocity((baseVelocity[index] ?? 100) * timing.velocityScale);
      written += 1;
    });
  });
  return {
    op: "transform_pattern",
    ok: true,
    detail: `strummed ${holds.length} held chord(s) on "${laneName}" ${direction} at ${speedMs}ms (${stride} step(s) per note at ${Math.round(stepMs)}ms/step): ${written} onset(s), ${cleared} step(s) cleared${dropped ? `, ${dropped} note(s) did not fit before the next chord` : ""}`,
  };
}
function clampVelocity(value: number): number {
  return Math.max(1, Math.min(127, Math.round(value)));
}
export function validatePattern(pattern: SequencerPattern): { ok: boolean; problems: string[]; warnings: string[]; trackIds: string[]; } {
  const problems: string[] = [];
  const warnings: string[] = [];
  if (!pattern || !Array.isArray(pattern.tracks) || pattern.tracks.length === 0) {
    return { ok: false, problems: ["pattern has no tracks"], warnings, trackIds: [] };
  }
  const steps = pattern.totalSteps ?? pattern.tracks[0].steps.length;
  const seen = new Set<string>();
  for (const track of pattern.tracks) {
    const laneKey = track.laneId ?? track.track_id;
    if (seen.has(laneKey)) problems.push(`duplicate track id "${laneKey}"`);
    seen.add(laneKey);
    if (!TRACK_IDS.includes(track.track_id as TrackId)) {
      warnings.push(`track id "${track.track_id}" is not one of the eight the app mixes (it will still render)`);
    }
    if (track.steps.length !== steps) {
      problems.push(`track "${track.track_id}" has ${track.steps.length} steps, expected ${steps}`);
    }
    if (track.velocity && track.velocity.length !== track.steps.length) {
      problems.push(`track "${track.track_id}" has ${track.velocity.length} velocities for ${track.steps.length} steps`);
    }
    if (track.pitch && track.pitch.length !== track.steps.length) {
      problems.push(`track "${track.track_id}" has ${track.pitch.length} pitches for ${track.steps.length} steps`);
    }
    if (track.gate && track.gate.length !== track.steps.length) {
      problems.push(`track "${track.track_id}" has ${track.gate.length} gates for ${track.steps.length} steps`);
    }
    const highest = track.velocity?.length ? Math.max(...track.velocity) : 0;
    if (highest > 127) problems.push(`track "${track.track_id}" has a velocity above 127 (${highest})`);
    if (track.steps.every((on) => !on)) warnings.push(`track "${track.track_id}" is empty`);
    if (track.gs1Patch !== undefined || track.gs1PatchOverrides !== undefined) {
      const lane = resolveGs1Lane(track.track_id, track.instrument, undefined, track.gs1Patch, track.gs1PatchOverrides);
      if (lane.kind === "problem") {
        problems.push(`track "${laneKey}" carries a GS-1 patch that cannot be played: ${lane.problem}`);
      }
    }
  }
  if (!pattern.bpm || pattern.bpm < 20 || pattern.bpm > 300) {
    problems.push(`bpm ${pattern.bpm} is outside the renderer's 20..300`);
  }
  return { ok: problems.length === 0, problems, warnings, trackIds: [...seen] };
}
export function patternStatistics(pattern: SequencerPattern): Record<string, unknown> {
  const steps = pattern.totalSteps ?? pattern.tracks[0]?.steps.length ?? 0;
  const tracks = pattern.tracks.map((track) => {
    const onsets = track.steps.filter(Boolean).length;
    const velocities = (track.velocity ?? []).filter((_, index) => track.steps[index]);
    const pitches = track.pitch ?? [];
    const sounding = pitches.filter((pitch): pitch is number => typeof pitch === "number" && pitch > 0);
    const offBeat = track.steps.filter((on, index) => on && index % 2 === 1).length;
    return {
      track: track.track_id,
      onsets,
      density: steps ? Math.round((onsets / steps) * 1000) / 1000 : 0,
      offBeatRatio: onsets ? Math.round((offBeat / onsets) * 100) / 100 : 0,
      velocity: velocities.length
        ? { min: Math.min(...velocities), max: Math.max(...velocities), distinct: new Set(velocities).size }
        : null,
      pitchRange: sounding.length ? { min: Math.min(...sounding), max: Math.max(...sounding) } : null,
    };
  });
  return {
    genreId: pattern.genre_id,
    bpm: pattern.bpm,
    scale: pattern.scale,
    timeSignature: pattern.timeSignature ?? "4/4",
    resolution: pattern.resolution ?? "1/16",
    steps,
    bars: Math.ceil(steps / 16),
    swing: pattern.swing ?? 0,
    tracks,
  };
}
export function comparePatterns(a: SequencerPattern, b: SequencerPattern): Record<string, unknown> {
  const differences: Array<{ field: string; a: unknown; b: unknown }> = [];
  const scalar: Array<keyof SequencerPattern> = ["bpm", "scale", "swing", "timeSignature", "resolution", "totalSteps"];
  for (const field of scalar) {
    if ((a[field] ?? null) !== (b[field] ?? null)) differences.push({ field, a: a[field] ?? null, b: b[field] ?? null });
  }
  const tracksA = new Set(a.tracks.map((track) => track.track_id));
  const tracksB = new Set(b.tracks.map((track) => track.track_id));
  const rows = [...new Set([...tracksA, ...tracksB])].map((id) => {
    const left = a.tracks.find((track) => track.track_id === id);
    const right = b.tracks.find((track) => track.track_id === id);
    const onsets = (track?: SequencerTrack) => (track ? track.steps.filter(Boolean).length : null);
    return { track: id, aOnsets: onsets(left), bOnsets: onsets(right), sameSteps: left && right ? left.steps.join("") === right.steps.join("") : false };
  });
  return { differences, tracks: rows };
}
