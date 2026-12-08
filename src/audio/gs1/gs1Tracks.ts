import type { MixTrackId } from "../../data/genreMix";
import { gs1VelocityRoute, resolveGs1Patch, type Gs1Patch, type Gs1PatchName } from "../../data/gs1Patches";
import { MAX_ROUTES } from "../../../vendor/gs1/src/audio/params";
import { decodeGs1PatchCode, type Gs1PatchRoute } from "./gs1PatchCode";
import { applyGs1ParamOverrides, gs1OverridesKey, hasGs1Overrides, resolveGs1PatchOverrides, type ResolvedGs1Overrides } from "./gs1ParamOverrides";
import type { Gs1Host } from "./Gs1Host";
export const GS1_POLYPHONY_CEILING = 8;
export const GS1_ROUTED_ROLES: readonly MixTrackId[] = ["chords", "lead"];
export const DEFAULT_GS1_ROUTING_ENABLED = true;
let routingEnabled = DEFAULT_GS1_ROUTING_ENABLED;
export function isGs1RoutingEnabled(): boolean {
  return routingEnabled;
}
const routingListeners = new Set<(enabled: boolean) => void>();
export function subscribeGs1Routing(listener: (enabled: boolean) => void): () => void {
  routingListeners.add(listener);
  return () => routingListeners.delete(listener);
}
export function setGs1RoutingEnabled(enabled: boolean): void {
  if (routingEnabled === enabled) return;
  routingEnabled = enabled;
  for (const listener of routingListeners) listener(enabled);
}
export interface Gs1PlannedNote { note: number; atFrame: number; offFrame: number; velocity: number; pan?: number; cents?: number; }
export interface Gs1Voice {
  patch: Gs1PatchName | null;
  params: Gs1Patch;
  velToCutoff?: number;
  code?: string;
  routes?: Gs1PatchRoute[];
  overrides?: ResolvedGs1Overrides;
}
export interface Gs1Plan {
  patch: Gs1PatchName | null;
  params: Gs1Patch;
  velToCutoff?: number;
  routes?: Gs1PatchRoute[];
  overrides?: ResolvedGs1Overrides;
  patchKey: string | null;
  notes: Gs1PlannedNote[];
}
export type LaneGs1Resolution = | { kind: "voice"; voice: Gs1Voice } | { kind: "native" } | { kind: "problem"; code?: string; problem: string; };
export interface Gs1PlanOptions {
  role: MixTrackId | string | null | undefined;
  instrument: string | null | undefined;
  genreId?: string | null;
  notes: readonly { note: number; time: number; duration: number; velocity: number; pan?: number; cents?: number; }[];
  sampleRate: number;
  latencyFrames?: number;
  patchCode?: string;
  overrides?: unknown;
  voice?: Gs1Voice;
}
export function planGs1Notes(options: Gs1PlanOptions): Gs1Plan | null {
  const { role, instrument, notes, sampleRate } = options;
  if (!routingEnabled) return null;
  if (!(sampleRate > 0) || !Number.isFinite(sampleRate)) return null;
  if (!notes || notes.length === 0) return null;
  if (role !== "chords" && role !== "lead" && role !== "texture" && role !== "fx") return null;
  const voice =
    options.voice ?? laneVoice(resolveGs1Lane(role, instrument, options.genreId, options.patchCode, options.overrides));
  if (!voice) return null;
  const latency = Math.max(0, Math.round(options.latencyFrames ?? 0));
  const planned: Gs1PlannedNote[] = [];
  for (const note of notes) {
    if (!Number.isFinite(note.time) || !Number.isFinite(note.duration)) return null;
    if (!Number.isFinite(note.velocity) || note.velocity <= 0) continue;
    const atFrame = Math.max(0, Math.round(note.time * sampleRate) - latency);
    const offFrame = Math.max(atFrame + 1, Math.round((note.time + note.duration) * sampleRate) - latency);
    planned.push({
      note: Math.round(note.note),
      atFrame,
      offFrame,
      velocity: Math.min(1, Math.max(0, note.velocity)),
      ...(note.pan === undefined ? {} : { pan: note.pan }),
      ...(note.cents === undefined ? {} : { cents: note.cents }),
    });
  }
  if (planned.length === 0) return null;
  planned.sort((a, b) => a.atFrame - b.atFrame || a.note - b.note);
  return {
    patch: voice.patch,
    params: voice.params,
    velToCutoff: voice.velToCutoff,
    ...(voice.routes ? { routes: voice.routes } : {}),
    ...(voice.overrides ? { overrides: voice.overrides } : {}),
    patchKey: patchKeyOf(voice),
    notes: planned,
  };
}
function laneVoice(resolution: LaneGs1Resolution): Gs1Voice | null {
  return resolution.kind === "voice" ? resolution.voice : null;
}
export function patchKeyOf(voice: Gs1Voice): string | null {
  const base = voice.code ?? voice.patch;
  const overrides = gs1OverridesKey(voice.overrides);
  return overrides ? `${base ?? ""}#${overrides}` : base;
}
export function capPlanPolyphony(plan: Gs1Plan, ceiling = GS1_POLYPHONY_CEILING): Gs1Plan {
  if (plan.notes.length <= ceiling) return plan;
  const kept = [...plan.notes].sort((a, b) => a.atFrame - b.atFrame || a.note - b.note).slice(-ceiling);
  kept.sort((a, b) => a.atFrame - b.atFrame || a.note - b.note);
  return { ...plan, notes: kept };
}
export function resolveRoutedPatch(
  role: string | null | undefined,
  instrument: string | null | undefined,
  genreId?: string | null
) {
  return resolveGs1Patch(role, instrument, genreId) ?? resolveGs1Patch("texture", instrument, genreId);
}
export function gs1PatchFor(
  role: string | null | undefined,
  instrument: string | null | undefined,
  genreId?: string | null
) {
  if (!routingEnabled) return null;
  return resolveRoutedPatch(role, instrument, genreId);
}
export function resolveGs1Lane(
  role: string | null | undefined,
  instrument: string | null | undefined,
  genreId?: string | null,
  patchCode?: string | null,
  overrideSetting?: unknown
): LaneGs1Resolution {
  const overrides = resolveGs1PatchOverrides(overrideSetting);
  if (!overrides.ok) {
    return {
      kind: "problem",
      ...(typeof patchCode === "string" && patchCode.trim() !== "" ? { code: patchCode } : {}),
      problem: `its per-parameter overrides cannot be read: ${overrides.problem}`,
    };
  }
  const overrideRows = overrides.overrides;
  if (typeof patchCode === "string" && patchCode.trim() !== "") {
    const decoded = decodeGs1PatchCode(patchCode);
    if (!decoded.ok) return { kind: "problem", code: patchCode, problem: decoded.problem };
    if (!GS1_SCHEDULED_ROLES.has(String(role))) {
      return {
        kind: "problem",
        code: patchCode,
        problem: `a "${String(role)}" lane is not voiced by GS-1, so a patch on it would never sound`,
      };
    }
    const routes =
      overrideRows.routes.length > 0
        ? withRouteOverrides(decoded.patch.routes, overrideRows)
        : decoded.patch.routes;
    return {
      kind: "voice",
      voice: {
        patch: null,
        params: decoded.patch.params,
        code: patchCode,
        ...(routes && routes.length ? { routes } : {}),
        ...(hasGs1Overrides(overrideRows) ? { overrides: overrideRows } : {}),
      },
    };
  }
  const resolved = resolveRoutedPatch(role, instrument, genreId);
  if (!resolved) {
    if (hasGs1Overrides(overrideRows)) {
      const count = overrideRows.parameters.length + overrideRows.routes.length;
      return {
        kind: "problem",
        problem: `a "${String(role)}" lane with instrument "${String(instrument)}" is not voiced by GS-1, so its ${count} override${count === 1 ? "" : "s"} would never sound`,
      };
    }
    return { kind: "native" };
  }
  const velocity = gs1VelocityRoute(resolved.velToCutoff);
  const routes = withRouteOverrides([], overrideRows, velocity ? { ...velocity, enabled: true } : null);
  return { kind: "voice", voice: { ...resolved, ...(routes ? { routes } : {}), ...(hasGs1Overrides(overrideRows) ? { overrides: overrideRows } : {}) } };
}
const GS1_SCHEDULED_ROLES = new Set(["chords", "lead", "fx", "texture"]);
function withRouteOverrides(
  base: readonly Gs1PatchRoute[],
  overrides: ResolvedGs1Overrides,
  fallback: Gs1PatchRoute | null = null
): Gs1PatchRoute[] | undefined {
  if (overrides.routes.length === 0) return undefined;
  const merged: Gs1PatchRoute[] = base.length > 0 ? [...base] : fallback ? [fallback] : [];
  for (const route of overrides.routes) {
    merged[route.index] = { src: route.src, dst: route.dst, amount: route.amount, enabled: route.enabled };
  }
  return merged;
}
export function applyGs1VoiceRoutes(host: Pick<Gs1Host, "setModRoute">, voice: Pick<Gs1Voice, "routes" | "velToCutoff">): void {
  if (voice.routes && voice.routes.length > 0) {
    for (let slot = 0; slot < MAX_ROUTES; slot += 1) {
      const route = voice.routes[slot];
      host.setModRoute(slot, route?.src ?? 0, route?.dst ?? 0, route?.amount ?? 0, Boolean(route));
    }
    return;
  }
  const route = gs1VelocityRoute(voice.velToCutoff);
  host.setModRoute(0, route?.src ?? 3, route?.dst ?? 0, route?.amount ?? 0, Boolean(route));
  for (let slot = 1; slot < MAX_ROUTES; slot += 1) host.setModRoute(slot, 0, 0, 0, false);
}
export function applyGs1Voice(
  host: Pick<Gs1Host, "setPatch" | "setParam" | "setModRoute">,
  voice: Pick<Gs1Voice, "params" | "routes" | "velToCutoff" | "overrides">
): void {
  host.setPatch(voice.params);
  applyGs1ParamOverrides(host, voice.overrides);
  applyGs1VoiceRoutes(host, voice);
}
export function patchNeedsSample(patch: Gs1PatchName | null): boolean {
  return patch === "sampleTexture";
}
