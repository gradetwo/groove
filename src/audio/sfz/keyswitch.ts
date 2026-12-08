import type { SfzRegion, SwitchGate } from "./parse";
export interface TechniqueSwitch { switch: number; label: string; }
export interface TechniqueSwitchRefusal { reason: string; }
export type TechniqueSwitchResult = ({ ok: true } & TechniqueSwitch) | ({ ok: false } & TechniqueSwitchRefusal);
export function techniqueSwitchFor(regions: readonly SfzRegion[], technique: string): TechniqueSwitchResult | undefined {
  const wanted = words(technique);
  if (wanted.length === 0) return undefined;
  const gated = regions.filter((region) => region.swLast !== undefined);
  if (gated.length === 0) return undefined;
  const matched = new Map<number, string>();
  const declared = new Set<string>();
  for (const region of gated) {
    const label = region.opcodes.sw_label;
    if (label === undefined || label.trim() === "") continue;
    declared.add(label);
    if (!containsWords(words(label), wanted)) continue;
    const value = region.swLast!;
    if (!matched.has(value)) matched.set(value, label);
  }
  if (matched.size === 0) {
    const labels = [...declared].sort();
    return {
      ok: false,
      reason:
        `no articulation called "${technique}" in this file: its sw_label values are ` +
        `${labels.length === 0 ? "absent (no region declares sw_label)" : labels.map((label) => `"${label}"`).join(", ")}`,
    };
  }
  if (matched.size === 1) {
    const [value, label] = [...matched.entries()][0]!;
    return { ok: true, switch: value, label };
  }
  const preferred = matched.get(defaultOf(regions) ?? -1);
  if (preferred !== undefined) {
    const value = [...matched.entries()].find(([, label]) => label === preferred)![0];
    return { ok: true, switch: value, label: preferred };
  }
  return {
    ok: false,
    reason:
      `"${technique}" names ${matched.size} articulations in this file (` +
      `${[...matched.entries()].map(([value, label]) => `sw_last=${value} "${label}"`).join(", ")}) ` +
      `and the file's sw_default does not choose between them`,
  };
}
function defaultOf(regions: readonly SfzRegion[]): number | undefined {
  for (let index = regions.length - 1; index >= 0; index -= 1) {
    const value = regions[index]!.swDefault;
    if (value !== undefined) return value;
  }
  return undefined;
}
function words(text: string): string[] {
  return text .toLowerCase() .replace(/[-_/\\]+/g, " ") .split(/\s+/)
    .filter((word) => word !== "");
}
function containsWords(haystack: readonly string[], needle: readonly string[]): boolean {
  if (needle.length === 0 || needle.length > haystack.length) return false;
  for (let start = 0; start + needle.length <= haystack.length; start += 1) {
    if (needle.every((word, offset) => haystack[start + offset] === word)) return true;
  }
  return false;
}
interface SwitchTargets { last: Set<number>; down: Set<number>; up: Set<number>; defaultSwitch?: number; key: string; }
interface SwitchEvent { on: boolean; note: number; velocity: number; }
const MAX_LOGGED_EVENTS = 512;
export type KeyswitchLearnResult = { ok: true } | { ok: false; reason: string };
export interface KeyswitchGate extends SwitchGate { down: ReadonlySet<number>; up: ReadonlySet<number>; }
export class KeyswitchState {
  private targets?: SwitchTargets;
  private techniqueRefusal?: string;
  private sticky?: number;
  private lastNote?: number;
  private previousNote?: number;
  private lastVelocity?: number;
  private previousVelocity?: number;
  private log: SwitchEvent[] = [];
  constructor(private readonly initialSwitch?: number) {}
  observe(regions: readonly SfzRegion[], technique?: string): KeyswitchLearnResult {
    const targets = targetsOf(regions);
    if (this.targets?.key !== targets.key) {
      this.targets = targets;
      this.techniqueRefusal = undefined;
      let seed = this.initialSwitch;
      if (technique !== undefined) {
        const chosen = techniqueSwitchFor(regions, technique);
        if (chosen !== undefined) {
          if (chosen.ok) seed = chosen.switch;
          else {
            seed = undefined;
            this.techniqueRefusal = chosen.reason;
          }
        }
        // `undefined` means the file is not a keyswitch program at all, so the name is not a keyswitch question and the default stands.
      }
      this.sticky = seed ?? targets.defaultSwitch;
      this.lastNote = undefined;
      this.previousNote = undefined;
      this.lastVelocity = undefined;
      this.previousVelocity = undefined;
      for (const event of this.log) this.apply(event);
    }
    if (this.techniqueRefusal !== undefined) return { ok: false, reason: this.techniqueRefusal };
    return { ok: true };
  }
  noteOn(note: number, velocity: number): KeyswitchGate {
    this.record({ on: true, note, velocity });
    return this.gate();
  }
  noteOff(note: number): void {
    this.record({ on: false, note, velocity: 0 });
  }
  gate(): KeyswitchGate {
    return {
      ...(this.sticky === undefined ? {} : { switch: this.sticky }),
      down: this.heldDown(),
      up: this.heldUp(),
      ...(this.previousNote === undefined ? {} : { previousNote: this.previousNote }),
      ...(this.previousVelocity === undefined ? {} : { previousVelocity: this.previousVelocity }),
    };
  }
  reset(): void {
    this.log = [];
    this.targets = undefined;
    this.techniqueRefusal = undefined;
    this.sticky = undefined;
    this.lastNote = undefined;
    this.previousNote = undefined;
    this.lastVelocity = undefined;
    this.previousVelocity = undefined;
  }
  describe(): { switch?: number; down: number[]; up: number[]; previousNote?: number } {
    return {
      ...(this.sticky === undefined ? {} : { switch: this.sticky }),
      down: [...this.heldDown()].sort((a, b) => a - b),
      up: [...this.heldUp()].sort((a, b) => a - b),
      ...(this.previousNote === undefined ? {} : { previousNote: this.previousNote }),
    };
  }
  private heldDown(): Set<number> {
    const targets = this.targets;
    if (!targets) return new Set();
    const held = new Set<number>();
    for (const event of this.log) if (event.on && targets.down.has(event.note)) held.add(event.note);
    for (const event of this.log) if (!event.on) held.delete(event.note);
    return held;
  }
  private heldUp(): Set<number> {
    const targets = this.targets;
    if (!targets) return new Set();
    const held = new Set<number>();
    for (const event of this.log) if (event.on && targets.up.has(event.note)) held.add(event.note);
    for (const event of this.log) if (!event.on) held.delete(event.note);
    return held;
  }
  private record(event: SwitchEvent): void {
    this.apply(event);
    this.log.push(event);
    if (this.log.length > MAX_LOGGED_EVENTS) this.log.splice(0, this.log.length - MAX_LOGGED_EVENTS);
  }
  private apply(event: SwitchEvent): void {
    if (!event.on) return;
    if (this.targets?.last.has(event.note)) this.sticky = event.note;
    this.previousNote = this.lastNote;
    this.previousVelocity = this.lastVelocity;
    this.lastNote = event.note;
    this.lastVelocity = event.velocity;
  }
}
function targetsOf(regions: readonly SfzRegion[]): SwitchTargets {
  const last = new Set<number>();
  const down = new Set<number>();
  const up = new Set<number>();
  let defaultSwitch: number | undefined;
  const inRange = (region: SfzRegion, note: number): boolean =>
    (region.swLow === undefined || note >= region.swLow) && (region.swHigh === undefined || note <= region.swHigh);
  for (const region of regions) {
    if (region.swLast !== undefined && region.swLoLast === undefined && region.swHiLast === undefined && inRange(region, region.swLast)) last.add(region.swLast);
    const low = region.swLoLast ?? region.swHiLast;
    const high = region.swHiLast ?? region.swLoLast;
    if (low !== undefined && high !== undefined) {
      for (let note = Math.min(low, high); note <= Math.max(low, high); note += 1) if (inRange(region, note)) last.add(note);
    }
    if (region.swDown !== undefined) down.add(region.swDown);
    if (region.swUp !== undefined) up.add(region.swUp);
    if (region.swDefault !== undefined) defaultSwitch = region.swDefault;
  }
  const sorted = (set: Set<number>) => [...set].sort((a, b) => a - b).join(",");
  return {
    last,
    down,
    up,
    ...(defaultSwitch === undefined ? {} : { defaultSwitch }),
    key: `last:${sorted(last)}|down:${sorted(down)}|up:${sorted(up)}|default:${defaultSwitch ?? "-"}`,
  };
}
