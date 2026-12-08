import { applyDefines } from "./defines";
import { defaultPathFrom } from "./defaultPath";
export interface SfzRegion {
  sample: string;
  lokey: number;
  hikey: number;
  lovel: number;
  hivel: number;
  pitchKeycenter?: number;
  tuneCents: number;
  seqLength: number;
  seqPosition: number;
  opcodes: Record<string, string>;
  unresolved: string[];
  inherited?: Record<string, string>;
  defaultPath?: string;
  defaultPathProblem?: string;
  swLast?: number;
  swDefault?: number;
  swLow?: number;
  swHigh?: number;
  swLoLast?: number;
  swHiLast?: number;
  swDown?: number;
  swUp?: number;
  swPrevious?: number;
  swVelPrevious?: boolean;
  trigger?: "attack" | "release" | "release_key" | "first" | "legato" | "unknown";
  triggerUnknown?: string;
  sourcePath?: string;
}
const DEFAULTS: Omit<SfzRegion, "sample" | "opcodes" | "unresolved"> = { lokey: 0, hikey: 127, lovel: 0, hivel: 127, tuneCents: 0, seqLength: 1, seqPosition: 1 };
const num = (value: string | undefined, fallback: number): number => {
  if (value === undefined || value.trim() === "") return fallback;
  const parsed = Number(value.trim());
  return Number.isFinite(parsed) ? parsed : fallback;
};
const NOTE_SEMITONES: Record<string, number> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };
export function noteNumber(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const text = value.trim().toLowerCase();
  if (text === "") return undefined;
  const asNumber = Number(text);
  if (Number.isFinite(asNumber)) return asNumber;
  const match = /^([a-g])([#b]?)(-?\d+)$/.exec(text);
  if (!match) return undefined;
  const semitone = NOTE_SEMITONES[match[1]!]! + (match[2] === "#" ? 1 : match[2] === "b" ? -1 : 0);
  return (Number(match[3]) + 1) * 12 + semitone;
}
export function triggerOf(value: string | undefined): Pick<SfzRegion, "trigger" | "triggerUnknown"> {
  const text = value?.trim().toLowerCase();
  if (text === undefined || text === "") return { trigger: "attack" };
  const normalised = text === "releasekey" ? "release_key" : text;
  if (normalised === "attack" || normalised === "release" || normalised === "release_key" || normalised === "first" || normalised === "legato") {
    return { trigger: normalised };
  }
  return { trigger: "unknown", triggerUnknown: text };
}
export function noteOnTrigger(region: SfzRegion): boolean {
  return region.trigger === "attack" || region.trigger === "first";
}
export function readControlDefaults(text: string): Map<number, number> {
  const defaults = new Map<number, number>();
  let inControl = false;
  for (const rawLine of text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n")) {
    const line = rawLine.replace(/\/\/.*$/, "").trim();
    if (!line) continue;
    const header = line.match(/^<([a-zA-Z0-9_]+)>\s*(.*)$/);
    if (header) {
      inControl = header[1]!.toLowerCase() === "control";
      if (inControl) applyControlLine(header[2] ?? "", defaults);
      continue;
    }
    if (inControl) applyControlLine(line, defaults);
  }
  return defaults;
}
function applyControlLine(line: string, defaults: Map<number, number>): void {
  for (const match of line.matchAll(/(?:^|\s)set_hdcc(\d+)\s*=\s*(\S+)/g)) {
    const normalised = Number(match[2]);
    if (Number.isFinite(normalised)) {
      defaults.set(Number(match[1]), Math.round(Math.max(0, Math.min(1, normalised)) * 127));
    }
  }
  for (const match of line.matchAll(/(?:^|\s)set_cc(\d+)\s*=\s*(\S+)/g)) {
    const value = Number(match[2]);
    if (Number.isFinite(value)) defaults.set(Number(match[1]), value);
  }
}
export function ccTuneCents(opcodes: Record<string, string>, cc: ReadonlyMap<number, number>): number {
  let cents = 0;
  for (const [opcode, raw] of Object.entries(opcodes)) {
    const match = /^tune_cc(\d+)$/.exec(opcode);
    if (!match) continue;
    const span = Number(raw);
    if (!Number.isFinite(span)) continue;
    const controller = Number(match[1]);
    const value = cc.get(controller) ?? 0;
    const curve = Number(opcodes[`tune_curvecc${controller}`] ?? 0);
    cents += curve === 1 ? span * ((2 * value) / 127 - 1) : (span * value) / 127;
  }
  return cents;
}
export function parseSfz(text: string, options: { sources?: ReadonlyArray<{ from: number; to: number; file: string }> } = {}): SfzRegion[] {
  text = applyDefines(text).text;
  const sourceAt = (line: number): string | undefined => {
    const runs = options.sources;
    if (!runs || runs.length === 0) return undefined;
    let low = 0;
    let high = runs.length - 1;
    while (low <= high) {
      const middle = (low + high) >> 1;
      const run = runs[middle]!;
      if (line < run.from) high = middle - 1;
      else if (line >= run.to) low = middle + 1;
      else return run.file;
    }
    return undefined;
  };
  const cc = readControlDefaults(text);
  const regions: SfzRegion[] = [];
  let global: Record<string, string> = {};
  let master: Record<string, string> = {};
  let group: Record<string, string> = {};
  let current: Record<string, string> | null = null;
  let controlDefaultPath: string | undefined;
  const seenDefaultPath: (string | undefined)[] = [];
  let declaresDefaultPath = false;
  for (const [lineIndex, rawLine] of text.split(/\r?\n/).entries()) {
    const line = rawLine.replace(/\/\/.*$/, "").replace(/\/\/.*$/, "").trim();
    if (!line) continue;
    const header = line.match(/^<([a-zA-Z0-9_]+)>\s*(.*)$/);
    let rest = line;
    if (header) {
      const name = header[1]!.toLowerCase();
      rest = header[2]!;
      if (name === "control") {
        current = null;
      } else if (name === "global") {
        global = {};
        master = {};
        current = global;
      } else if (name === "master") {
        master = {};
        group = {};
        current = master;      } else if (name === "group") {
        group = {};
        current = group;
      } else if (name === "region") {
        current = {};
        const source = sourceAt(lineIndex);
        regions.push({ ...DEFAULTS, sample: "", opcodes: current, unresolved: [], inherited: { ...global, ...master, ...group }, ...(source === undefined ? {} : { sourcePath: source }) } as SfzRegion & { inherited: Record<string, string> });
      } else {
        current = null;
      }
    }
    if (!header || header[1]!.toLowerCase() === "control") {
      const declared = defaultPathValue(rest);
      if (declared !== undefined) {
        controlDefaultPath = declared;
        declaresDefaultPath = true;
      }
    }
    if (!current) continue;
    scanOpcodes(rest, current);
    if (header && header[1]!.toLowerCase() === "region") {
      seenDefaultPath[regions.length - 1] = applicableDefaultPath(current, { ...global, ...master, ...group }, controlDefaultPath);
    }
  }
  const unresolvedIn = (opcodes: Record<string, string>): string[] => [
    ...new Set(Object.values(opcodes).flatMap((value) => value.match(/\$[A-Za-z_][A-Za-z0-9_]*/g) ?? [])),
  ];
  return regions.map((region, index) => {
    const merged = { ...(region.inherited ?? {}), ...region.opcodes };
    const applicable = applicableDefaultPath(region.opcodes, region.inherited ?? {}, seenDefaultPath[index]);
    const problem =
      applicable === undefined && declaresDefaultPath
        ? `region ${index + 1} ("${merged.sample ?? ""}") is written before any <control> block declares default_path, so the directory its sample resolves against is unknowable`
        : undefined;
    return {
      ...DEFAULTS,
      sample: merged.sample ?? "",
      lokey: noteNumber(merged.lokey) ?? noteNumber(merged.key) ?? DEFAULTS.lokey,
      hikey: noteNumber(merged.hikey) ?? noteNumber(merged.key) ?? DEFAULTS.hikey,
      lovel: num(merged.lovel, DEFAULTS.lovel),
      hivel: num(merged.hivel, DEFAULTS.hivel),
      pitchKeycenter: merged.pitch_keycenter === undefined ? undefined : noteNumber(merged.pitch_keycenter) ?? num(merged.pitch_keycenter, 0),
      ...(noteNumber(merged.sw_last) === undefined ? {} : { swLast: noteNumber(merged.sw_last) }),
      ...(noteNumber(merged.sw_default) === undefined ? {} : { swDefault: noteNumber(merged.sw_default) }),
      ...(noteNumber(merged.sw_lokey) === undefined ? {} : { swLow: noteNumber(merged.sw_lokey) }),
      ...(noteNumber(merged.sw_hikey) === undefined ? {} : { swHigh: noteNumber(merged.sw_hikey) }),
      ...(noteNumber(merged.sw_lolast) === undefined ? {} : { swLoLast: noteNumber(merged.sw_lolast) }),
      ...(noteNumber(merged.sw_hilast) === undefined ? {} : { swHiLast: noteNumber(merged.sw_hilast) }),
      ...(noteNumber(merged.sw_down) === undefined ? {} : { swDown: noteNumber(merged.sw_down) }),
      ...(noteNumber(merged.sw_up) === undefined ? {} : { swUp: noteNumber(merged.sw_up) }),
      ...(noteNumber(merged.sw_previous) === undefined ? {} : { swPrevious: noteNumber(merged.sw_previous) }),
      ...(merged.sw_vel?.trim().toLowerCase() === "previous" ? { swVelPrevious: true } : {}),
      ...triggerOf(merged.trigger),
      tuneCents: num(merged.tune, DEFAULTS.tuneCents) + ccTuneCents(merged, cc),
      seqLength: Math.max(1, num(merged.seq_length, DEFAULTS.seqLength)),
      seqPosition: Math.max(1, num(merged.seq_position, DEFAULTS.seqPosition)),
      ...(applicable === undefined ? {} : { defaultPath: applicable }),
      ...(problem === undefined ? {} : { defaultPathProblem: problem }),
      ...(region.sourcePath === undefined ? {} : { sourcePath: region.sourcePath }),
      opcodes: merged,
      unresolved: unresolvedIn(merged),
    };
  });
}
function applicableDefaultPath(
  own: Readonly<Record<string, string | undefined>>,
  inherited: Readonly<Record<string, string | undefined>>,
  fromControl: string | undefined
): string | undefined {
  return defaultPathFrom(own) ?? defaultPathFrom(inherited) ?? fromControl;
}
function defaultPathValue(line: string | undefined): string | undefined {
  if (line === undefined) return undefined;
  const match = line.replace(/\/\/.*$/, "").match(/(?:^|\s)default_path\s*=\s*(.+)$/);
  if (!match) return undefined;
  const value = match[1]!.trim().replace(/^"|"$/g, "");
  return value === "" ? undefined : value;
}
const OPENER_RE = /([a-zA-Z0-9_]+)\s*=\s*/g;
const EMPTY_EQ_RE = /[a-zA-Z0-9_]+\s*=/y;
const FOLLOWING_OP_RE = /\s+[a-zA-Z0-9_]+\s*=/g;
const TOKEN_RE = /\S+/y;
function scanOpcodes(line: string, into: Record<string, string>): void {
  const len = line.length;
  let index = 0;
  while (index < len) {
    OPENER_RE.lastIndex = index;
    const opener = OPENER_RE.exec(line);
    if (!opener) return;
    const name = opener[1]!.toLowerCase();
    const valueStart = OPENER_RE.lastIndex;
    if (valueStart >= len) return;
    const ch = line.charCodeAt(valueStart);
    if (ch !== 34) {
      EMPTY_EQ_RE.lastIndex = valueStart;
      if (EMPTY_EQ_RE.test(line)) {
        index = valueStart;
        continue;
      }
    }
    if (name === "sample" || name === "sw_label") {
      FOLLOWING_OP_RE.lastIndex = valueStart;
      const following = FOLLOWING_OP_RE.exec(line);
      const end = following ? following.index : len;
      let val = line.slice(valueStart, end).trim();
      if (val.length >= 2 && val.charCodeAt(0) === 34 && val.charCodeAt(val.length - 1) === 34) {
        val = val.slice(1, -1);
      } else if (val.charCodeAt(0) === 34) {
        val = val.slice(1);
      } else if (val.charCodeAt(val.length - 1) === 34) {
        val = val.slice(0, -1);
      }
      into[name] = val;
      index = following ? end : len;
      continue;
    }
    if (ch === 34) {
      const close = line.indexOf('"', valueStart + 1);
      into[name] = line.slice(valueStart + 1, close === -1 ? len : close);
      index = close === -1 ? len : close + 1;
      continue;
    }
    TOKEN_RE.lastIndex = valueStart;
    const token = TOKEN_RE.exec(line);
    if (!token) return;
    into[name] = token[0]!;
    index = TOKEN_RE.lastIndex;
  }
}
export function declaredSwitchDefault(regions: readonly SfzRegion[]): number | undefined {
  for (let index = regions.length - 1; index >= 0; index -= 1) {
    const value = regions[index]!.swDefault;
    if (value !== undefined) return value;
  }
  return undefined;
}
export function hasReachableSwitch(regions: readonly SfzRegion[]): boolean {
  return declaredSwitchDefault(regions) !== undefined;
}
export interface SwitchGate {
  switch?: number;
  switchDefault?: number;
  down?: ReadonlySet<number>;
  up?: ReadonlySet<number>;
  previousNote?: number;
  previousVelocity?: number;
}
export function regionsForNote(
  regions: readonly SfzRegion[],
  note: number,
  velocity = 100,
  channel = 1,
  options: SwitchGate = {}
): SfzRegion[] {
  void channel;
  const keyswitch = options.switch ?? options.switchDefault;
  let narrowest = Infinity;
  const out: SfzRegion[] = [];
  for (let i = 0; i < regions.length; i++) {
    const region = regions[i]!;
    if (
      note < region.lokey ||
      note > region.hikey ||
      region.unresolved.length !== 0 ||
      !noteOnTrigger(region)
    ) {
      continue;
    }
    const vel = region.swVelPrevious && options.previousVelocity !== undefined ? options.previousVelocity : velocity;
    if (vel < region.lovel || vel > region.hivel) continue;
    if (!switchAllows(region, keyswitch, options)) continue;
    const span = region.hikey - region.lokey;
    if (span < narrowest) {
      narrowest = span;
      out.length = 0;
      out.push(region);
    } else if (span === narrowest) {
      out.push(region);
    }
  }
  return out;
}
function effectiveVelocity(region: SfzRegion, velocity: number, gate: SwitchGate): number {
  if (region.swVelPrevious && gate.previousVelocity !== undefined) return gate.previousVelocity;
  return velocity;
}
function switchAllows(region: SfzRegion, keyswitch: number | undefined, gate: SwitchGate): boolean {
  const lastLow = region.swLoLast ?? region.swLast;
  const lastHigh = region.swHiLast ?? region.swLast;
  if (lastLow !== undefined || lastHigh !== undefined) {
    if (keyswitch === undefined) return false;
    const low = Math.min(lastLow ?? lastHigh!, lastHigh ?? lastLow!);
    const high = Math.max(lastLow ?? lastHigh!, lastHigh ?? lastLow!);
    if (keyswitch < low || keyswitch > high) return false;
    if (region.swLow !== undefined && keyswitch < region.swLow) return false;
    if (region.swHigh !== undefined && keyswitch > region.swHigh) return false;
  }
  if (region.swDown !== undefined && !(gate.down?.has(region.swDown) ?? false)) return false;
  if (region.swUp !== undefined && (gate.up?.has(region.swUp) ?? false)) return false;
  if (region.swPrevious !== undefined && gate.previousNote !== region.swPrevious) return false;
  return true;
}
export function roundRobinPick(regions: readonly SfzRegion[], nth: number): SfzRegion | null {
  const len = regions.length;
  if (len === 0) return null;
  if (len === 1) return regions[0]!;
  let cycle = 1;
  for (let i = 0; i < len; i++) {
    const sl = regions[i]!.seqLength;
    if (sl > cycle) cycle = sl;
  }
  if (cycle === 1) return regions[0]!;
  const position = (nth % cycle) + 1;
  for (let i = 0; i < len; i++) {
    if (regions[i]!.seqPosition === position) return regions[i]!;
  }
  return regions[0]!;
}
export function unresolvedVariables(regions: readonly SfzRegion[]): { variables: string[]; regions: number } {
  return {
    variables: [...new Set(regions.flatMap((region) => region.unresolved))],
    regions: regions.filter((region) => region.unresolved.length > 0).length,
  };
}
