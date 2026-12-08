import { parseSfz, readControlDefaults, declaredSwitchDefault, noteOnTrigger } from "./parse";
import { regionsAtCc } from "./ccGate";
import { playbackForNote, playbackGap } from "./regionPlayback";
import { techniqueSwitchFor, type KeyswitchState } from "./keyswitch";
import { isAbsolutePath, samplePathRelativeToProgram } from "./defaultPath";
import type { SfzRegion, SwitchGate } from "./parse";
import type { SampleAsset } from "../../data/sampleCatalogue";

export interface ResolvedInstrumentNote {
  samplePath: string;
  rootKey: number;
  ratio: number;
  seqPosition: number;
  group?: number;
  offBy?: number;
  loopMode?: "loop_continuous" | "loop_sustain";
  loopStartFrames?: number;
  loopEndFrames?: number;
  oneShot?: boolean;
  notePolyphony?: number;
  gainScale?: number;
  defaultPath?: string;
  defaultPathProblem?: string;
  switchState?: number;
  switchLabel?: string;
  sourcePath?: string;
}

export interface InstrumentResolution {
  ok: boolean;
  note?: ResolvedInstrumentNote;
  reason?: string;
  regions: SfzRegion[];
}

export function loopModeOf(value: string | undefined): "loop_continuous" | "loop_sustain" | "one_shot" | "no_loop" | undefined {
  if (value === undefined) return undefined;
  switch (value.trim().toLowerCase()) {
    case "loop_continuous":
      return "loop_continuous";
    case "loop_sustain":
      return "loop_sustain";
    case "one_shot":
      return "one_shot";
    case "no_loop":
      return "no_loop";
    default:
      return undefined;
  }
}

function loopFrameOf(value: string | undefined): number | undefined {
  const trimmed = value?.trim();
  if (trimmed === undefined || !/^\d+$/.test(trimmed)) return undefined;
  const parsed = Number.parseInt(trimmed, 10);
  return Number.isSafeInteger(parsed) ? parsed : undefined;
}

function asInt(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : undefined;
}

interface ProgramFacts {
  text: string;
  regions: SfzRegion[];
  audible: SfzRegion[];
  playable: SfzRegion[];
  playableByKey: (SfzRegion[] | undefined)[];
  regionBySample: Map<string, SfzRegion>;
  switchDefault: number | undefined;
  controlValues: ReadonlyMap<number, number>;
  hasRoundRobin: boolean;
  flatNoteCache: (InstrumentResolution | undefined)[];
  noteCache: Map<number, InstrumentResolution>;
  techniqueCache: Map<string, Map<number, InstrumentResolution>>;
}

const programFactsByAsset = new WeakMap<object, ProgramFacts>();
let lastAssetRef: object | undefined;
let lastFactsRef: ProgramFacts | undefined;

function getCachedProgram(asset: object): ProgramFacts | undefined {
  if (asset === lastAssetRef) return lastFactsRef;
  const f = programFactsByAsset.get(asset);
  if (f !== undefined) {
    lastAssetRef = asset;
    lastFactsRef = f;
  }
  return f;
}

function buildPlayableIndex(playable: SfzRegion[]): (SfzRegion[] | undefined)[] {
  const byKey: (SfzRegion[] | undefined)[] = new Array(128);
  for (let i = 0; i < playable.length; i++) {
    const r = playable[i]!;
    const lo = Math.max(0, r.lokey);
    const hi = Math.min(127, r.hikey);
    for (let k = lo; k <= hi; k++) {
      let bucket = byKey[k];
      if (!bucket) {
        bucket = [];
        byKey[k] = bucket;
      }
      bucket.push(r);
    }
  }
  return byKey;
}

function programFactsFor(
  asset: object,
  sfzText: string,
  sources: ReadonlyArray<{ from: number; to: number; file: string }> | undefined
): ProgramFacts {
  if (sources === undefined) {
    const cached = getCachedProgram(asset);
    if (cached !== undefined && cached.text === sfzText) return cached;
  }
  const regions = parseSfz(sfzText, sources === undefined ? {} : { sources });
  const controlValues = readControlDefaults(sfzText);
  const audible = regionsAtCc(regions, controlValues);
  const playable = audible.filter(noteOnTrigger);
  const playableByKey = buildPlayableIndex(playable);
  const regionBySample = new Map<string, SfzRegion>();
  let hasRoundRobin = false;
  for (let i = 0; i < audible.length; i++) {
    const r = audible[i]!;
    if (!regionBySample.has(r.sample)) regionBySample.set(r.sample, r);
    if (r.seqLength > 1) hasRoundRobin = true;
  }
  const facts: ProgramFacts = {
    text: sfzText,
    regions,
    audible,
    playable,
    playableByKey,
    regionBySample,
    switchDefault: declaredSwitchDefault(audible),
    controlValues,
    hasRoundRobin,
    flatNoteCache: hasRoundRobin ? [] : new Array<InstrumentResolution | undefined>(16384),
    noteCache: new Map(),
    techniqueCache: new Map(),
  };
  if (sources === undefined) { programFactsByAsset.set(asset, facts); lastAssetRef = asset; lastFactsRef = facts; }
  return facts;
}

export function resolveInstrumentNote(
  asset: Pick<SampleAsset, "assetId" | "sfz">,
  sfzText: string,
  note: number,
  options?: {
    velocity?: number;
    nth?: number;
    sources?: ReadonlyArray<{ from: number; to: number; file: string }>;
    technique?: string;
    keyswitch?: KeyswitchState;
  }
): InstrumentResolution {
  // Ultra-fast O(1) monomorphic hot path: MRU program + flat 128x128 note/velocity LUT
  if (
    asset === lastAssetRef &&
    lastFactsRef !== undefined &&
    lastFactsRef.text === sfzText &&
    !lastFactsRef.hasRoundRobin &&
    asset.sfz &&
    (options === undefined || (options.sources === undefined && options.keyswitch === undefined && options.technique === undefined))
  ) {
    const vel = options?.velocity ?? 100;
    if ((note & ~127) === 0 && (vel & ~127) === 0 && (note | 0) === note && (vel | 0) === vel) {
      const hit = lastFactsRef.flatNoteCache[(note << 7) | vel];
      if (hit !== undefined) return hit;
    }
  }
  const opts = options ?? {};
  if (!asset.sfz) {
    return { ok: false, regions: [], reason: `sample "${asset.assetId}" is not an instrument (it has no sfz)` };
  }
  if (!sfzText) {
    return { ok: false, regions: [], reason: `instrument "${asset.assetId}" has empty SFZ text` };
  }

  const cachedProgram = opts.sources === undefined ? getCachedProgram(asset) : undefined;
  const canCache = opts.sources === undefined && opts.keyswitch === undefined;
  const vel = opts.velocity ?? 100;
  const nth = opts.nth ?? 0;
  const validRange = (note | 0) === note && note >= 0 && note <= 127 && (vel | 0) === vel && vel >= 0 && vel <= 127;
  if (cachedProgram !== undefined && cachedProgram.text === sfzText && canCache && validRange) {
    if (opts.technique === undefined && !cachedProgram.hasRoundRobin) {
      const hit = cachedProgram.flatNoteCache[(note << 7) | vel];
      if (hit !== undefined) return hit;
    } else if (opts.technique === undefined && nth >= 0 && nth < 65536) {
      const hit = cachedProgram.noteCache.get((note & 0x7f) | ((vel & 0x7f) << 7) | (nth << 14));
      if (hit !== undefined) return hit;
    }
  } else if (cachedProgram === undefined || cachedProgram.text !== sfzText) {
    if (sfzText.trim() === "") {
      return { ok: false, regions: [], reason: `instrument "${asset.assetId}" has empty SFZ text` };
    }
  }

  const facts = cachedProgram !== undefined && cachedProgram.text === sfzText ? cachedProgram : programFactsFor(asset, sfzText, opts.sources);
  const { regions, audible, playable, playableByKey, regionBySample, switchDefault, controlValues } = facts;

  const useFlat = canCache && validRange && opts.technique === undefined && !facts.hasRoundRobin;
  const flatIdx = (note << 7) | vel;
  let cacheBucket: Map<number, InstrumentResolution> | undefined;
  let cacheKey = 0;
  if (canCache && validRange && !useFlat && nth >= 0 && nth < 65536) {
    if (opts.technique === undefined) {
      cacheBucket = facts.noteCache;
    } else {
      cacheBucket = facts.techniqueCache.get(opts.technique);
      if (!cacheBucket) {
        cacheBucket = new Map();
        facts.techniqueCache.set(opts.technique, cacheBucket);
      }
    }
    cacheKey = (note & 0x7f) | ((vel & 0x7f) << 7) | (nth << 14);
    const hit = cacheBucket.get(cacheKey);
    if (hit !== undefined) return hit;
  }

  if (regions.length === 0) {
    return { ok: false, regions, reason: `instrument "${asset.assetId}" defines no regions` };
  }
  if (audible.length === 0) {
    return { ok: false, regions, reason: `instrument "${asset.assetId}" has ${regions.length} region(s) and none of them sound at the controller values the file declares` };
  }

  const chosen = opts.technique === undefined ? undefined : techniqueSwitchFor(audible, opts.technique);
  if (chosen !== undefined && !chosen.ok) {
    const fail: InstrumentResolution = { ok: false, regions, reason: `instrument "${asset.assetId}": ${chosen.reason}` };
    if (useFlat) facts.flatNoteCache[flatIdx] = fail; else if (cacheBucket) cacheBucket.set(cacheKey, fail);
    return fail;
  }

  let gate: SwitchGate | undefined;
  if (opts.keyswitch) {
    const learned = opts.keyswitch.observe(audible, opts.technique);
    if (!learned.ok) return { ok: false, regions, reason: `instrument "${asset.assetId}": ${learned.reason}` };
    gate = opts.keyswitch.gate();
  }

  if (playable.length === 0) {
    return {
      ok: false,
      regions,
      reason: `instrument "${asset.assetId}": every region is gated or triggered away from note-on, so no note can sound; ${audible.length} region(s) read, ${audible.filter((region) => region.trigger === "unknown").length} with a \`trigger\` this project does not know`,
    };
  }

  const candidates = note >= 0 && note <= 127 && (note | 0) === note ? (playableByKey[note] ?? []) : playable;
  const playback = playbackForNote(candidates, note, {
    ...opts,
    ...(gate ?? {}),
    ...(chosen === undefined ? {} : { switch: chosen.switch }),
    ...(gate === undefined ? { switchDefault } : {}),
  });
  if (!playback) {
    const fail: InstrumentResolution = { ok: false, regions, reason: playbackGap(playable, note) };
    if (useFlat) facts.flatNoteCache[flatIdx] = fail; else if (cacheBucket) cacheBucket.set(cacheKey, fail);
    return fail;
  }

  const answered = regionBySample.get(playback.sample);
  if (answered?.defaultPathProblem) {
    const fail: InstrumentResolution = { ok: false, regions, reason: `instrument "${asset.assetId}": ${answered.defaultPathProblem}` };
    if (useFlat) facts.flatNoteCache[flatIdx] = fail; else if (cacheBucket) cacheBucket.set(cacheKey, fail);
    return fail;
  }

  const group = asInt(answered?.opcodes.group);
  const offBy = asInt(answered?.opcodes.off_by);
  const loopMode = loopModeOf(answered?.opcodes.loop_mode);
  const oneShot = loopMode === "one_shot";
  const loopStartFrames = loopFrameOf(answered?.opcodes.loop_start);
  const loopEndFrames = loopFrameOf(answered?.opcodes.loop_end);
  const notePolyphony = asInt(answered?.opcodes.note_polyphony);
  const polyphonyCap = notePolyphony !== undefined && notePolyphony > 0 ? notePolyphony : undefined;

  let gainScale = 1;
  if (answered) {
    for (const [opcode, value] of Object.entries(answered.opcodes)) {
      if (!opcode.startsWith("amplitude_oncc")) continue;
      const suffix = opcode.slice(14);
      if (!/^\d+$/.test(suffix)) continue;
      const controller = Number.parseInt(suffix, 10);
      const percent = Number.parseFloat(String(value));
      if (!Number.isFinite(percent)) continue;
      const cc = controlValues.get(controller) ?? 0;
      gainScale *= (Math.max(0, Math.min(127, cc)) / 127) * (percent / 100);
    }
  }

  const result: InstrumentResolution = {
    ok: true,
    regions,
    note: {
      samplePath: playback.sample,
      rootKey: playback.rootKey,
      ratio: playback.ratio,
      seqPosition: playback.seqPosition,
      ...(group === undefined ? {} : { group }),
      ...(offBy === undefined ? {} : { offBy }),
      ...(oneShot ? { oneShot: true } : {}),
      ...(loopMode === "loop_continuous" || loopMode === "loop_sustain" ? { loopMode } : {}),
      ...(loopStartFrames === undefined ? {} : { loopStartFrames }),
      ...(loopEndFrames === undefined ? {} : { loopEndFrames }),
      ...(polyphonyCap === undefined ? {} : { notePolyphony: polyphonyCap }),
      ...(gainScale === 1 ? {} : { gainScale }),
      ...(answered?.defaultPath === undefined ? {} : { defaultPath: answered.defaultPath }),
      ...(answered?.defaultPathProblem === undefined ? {} : { defaultPathProblem: answered.defaultPathProblem }),
      ...(playback.switchState === undefined ? {} : { switchState: playback.switchState }),
      ...(playback.switchLabel === undefined ? {} : { switchLabel: playback.switchLabel }),
      ...(answered?.sourcePath === undefined ? {} : { sourcePath: answered.sourcePath }),
    },
  };
  if (useFlat) facts.flatNoteCache[flatIdx] = result; else if (cacheBucket) cacheBucket.set(cacheKey, result);
  return result;
}

export interface InstrumentAddresses {
  programUrl: string;
  programFallbackUrl?: string;
  declaredIn?: string;
  libraryPath?: string;
}

function encodeSamplePath(samplePath: string): string {
  return samplePath.replace(/#/g, "%23").replace(/\?/g, "%3F");
}

export function sampleAssetForPath(samplePath: string, addresses: InstrumentAddresses): SampleAsset {
  const adjusted =
    addresses.declaredIn === undefined || addresses.libraryPath === undefined || isAbsolutePath(samplePath)
      ? samplePath
      : samplePathRelativeToProgram(samplePath, addresses.declaredIn, addresses.libraryPath);
  const escaped = encodeSamplePath(adjusted);
  const primary = new URL(escaped, addresses.programUrl).toString();
  const mirror = addresses.programFallbackUrl ? new URL(escaped, addresses.programFallbackUrl).toString() : undefined;
  return {
    assetId: samplePath,
    name: samplePath,
    kind: "one-shot",
    seconds: 0,
    url: primary,
    ...(mirror && mirror !== primary ? { fallbackUrl: mirror } : {}),
  };
}
