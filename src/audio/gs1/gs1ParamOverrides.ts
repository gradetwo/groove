import { DEFAULT_PARAMS, MAX_ROUTES, MOD_DESTS, PARAM_NAMES, PARAM_SPECS, Param, type ParamId } from "../../../vendor/gs1/src/audio/params";
export interface Gs1ParameterOverride { id: number; value: number; key: string; }
export interface Gs1RouteOverride { index: number; src: number; dst: number; amount: number; enabled: boolean; }
export interface ResolvedGs1Overrides { parameters: Gs1ParameterOverride[]; routes: Gs1RouteOverride[]; }
export type Gs1OverridesResult = | { ok: true; overrides: ResolvedGs1Overrides } | { ok: false; problem: string };
export const NO_GS1_OVERRIDES: ResolvedGs1Overrides = { parameters: [], routes: [] };
const NAME_BY_ID = new Map<number, string>();
const ID_BY_NAME = new Map<string, number>();
const SPEC_BY_ID = new Map<number, (typeof PARAM_SPECS)[number]>();
for (const [name, id] of Object.entries(Param)) {
  NAME_BY_ID.set(id, name);
  ID_BY_NAME.set(name.toUpperCase(), id);
}
for (const [id, audioParamName] of Object.entries(PARAM_NAMES)) {
  const key = audioParamName.toUpperCase();
  if (!ID_BY_NAME.has(key)) ID_BY_NAME.set(key, Number(id));
}
for (const spec of PARAM_SPECS) SPEC_BY_ID.set(spec.id, spec);
export const WIRE_MOD_SOURCES: readonly string[] = ["lfo", "env", "modwheel", "velocity", "lfo2", "aftertouch", "random", "keytrack"];
const SRC_INDEX = new Map<string, number>(WIRE_MOD_SOURCES.map((name, index) => [name.toUpperCase(), index]));
const DST_INDEX = new Map<string, number>(MOD_DESTS.map((name, index) => [name.toUpperCase(), index]));
function gs1ParameterName(id: number): string | undefined {
  return NAME_BY_ID.get(id);
}
export function gs1ParameterId(key: string): number | undefined {
  const trimmed = key.trim();
  if (/^\d+$/.test(trimmed)) {
    const id = Number(trimmed);
    return NAME_BY_ID.has(id) ? id : undefined;
  }
  return ID_BY_NAME.get(trimmed.toUpperCase());
}
function nearestParameterNames(key: string): string[] {
  const upper = key.trim().toUpperCase();
  const matches = [...ID_BY_NAME.keys()]
    .filter((name) => name.includes(upper) || upper.includes(name))
    .slice(0, 3);
  return matches;
}
export interface Gs1ParameterReading {
  id: number;
  name: string;
  label?: string;
  value: number;
  display: string;
  default: number;
  from: "share code" | "table patch" | "override";
  key?: string;
}
export function gs1ParameterReadings(
  base: Record<number, number>,
  overrides: ResolvedGs1Overrides | undefined,
  baseKind: "share code" | "table patch",
  includeUnchanged = false
): Gs1ParameterReading[] {
  const overridden = new Map<number, Gs1ParameterOverride>();
  for (const parameter of overrides?.parameters ?? []) overridden.set(parameter.id, parameter);
  const ids = new Set<number>([...Object.keys(base).map(Number), ...overridden.keys()]);
  const readings: Gs1ParameterReading[] = [];
  for (const id of [...ids].sort((a, b) => a - b)) {
    const override = overridden.get(id);
    const value = override ? override.value : base[id];
    if (value === undefined) continue;
    const isOverridden = override !== undefined;
    const spec = SPEC_BY_ID.get(id);
    if (!isOverridden && !includeUnchanged && value === DEFAULT_PARAMS[id]) continue;
    readings.push({
      id,
      name: NAME_BY_ID.get(id) ?? String(id),
      ...(spec ? { label: spec.label } : {}),
      value,
      display: spec ? spec.format(value) : String(value),
      default: DEFAULT_PARAMS[id] ?? 0,
      from: isOverridden ? "override" : baseKind,
      ...(override ? { key: override.key } : {}),
    });
  }
  return readings;
}
export interface Gs1RouteReading {
  index: number;
  source: string;
  sourceIndex: number;
  destination: string;
  destinationIndex: number;
  amount: number;
  enabled: boolean;
}
export function gs1RouteReadings(
  routes: readonly ({ src: number; dst: number; amount: number; enabled: boolean } | undefined)[] | undefined
): Gs1RouteReading[] {
  const out: Gs1RouteReading[] = [];
  for (let index = 0; index < (routes?.length ?? 0); index += 1) {
    const route = routes?.[index];
    if (!route) continue;
    out.push({
      index,
      source: WIRE_MOD_SOURCES[route.src] ?? String(route.src),
      sourceIndex: route.src,
      destination: MOD_DESTS[route.dst] ?? String(route.dst),
      destinationIndex: route.dst,
      amount: route.amount,
      enabled: route.enabled,
    });
  }
  return out;
}
export function gs1RouteOverrideReadings(routes: readonly Gs1RouteOverride[] | undefined): Gs1RouteReading[] {
  return (routes ?? []).map((route) => ({
    index: route.index,
    source: WIRE_MOD_SOURCES[route.src] ?? String(route.src),
    sourceIndex: route.src,
    destination: MOD_DESTS[route.dst] ?? String(route.dst),
    destinationIndex: route.dst,
    amount: route.amount,
    enabled: route.enabled,
  }));
}
function gs1AudioParamName(id: number): string | undefined {
  return PARAM_NAMES[id as ParamId];
}
function resolveParameter(value: unknown, key: string): Gs1ParameterOverride | string {
  const id = gs1ParameterId(key);
  if (id === undefined) {
    const near = nearestParameterNames(key);
    return (
      `"${key}" is not a GS-1 parameter — use a Param name such as "FILTER_CUTOFF", the AudioParam name "filterCutoff", or a numeric id 0..223` +
      (near.length ? `; nearest: ${near.join(", ")}` : "")
    );
  }
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return `the override for "${key}" (${NAME_BY_ID.get(id)}) must be a finite number, got ${JSON.stringify(value)}`;
  }
  return { id, value, key };
}
function resolveModIndex(value: unknown, table: Map<string, number>, what: string): number | string {
  if (typeof value === "number" && Number.isFinite(value)) {
    const index = Math.round(value);
    if (index < 0 || index >= table.size) return `${what} ${index} is outside 0..${table.size - 1}`;
    return index;
  }
  if (typeof value === "string") {
    const index = table.get(value.trim().toUpperCase());
    if (index !== undefined) return index;
    return `${what} "${value}" is not one of: ${[...table.keys()].map((name) => name.toLowerCase()).join(", ")}`;
  }
  return `${what} must be a name or an index 0..${table.size - 1}, got ${JSON.stringify(value)}`;
}
export function resolveGs1PatchOverrides(setting: unknown): Gs1OverridesResult {
  if (setting === undefined || setting === null) return { ok: true, overrides: NO_GS1_OVERRIDES };
  if (typeof setting !== "object" || Array.isArray(setting)) {
    return { ok: false, problem: "the GS-1 overrides must be an object with `parameters` and/or `routes`" };
  }
  const source = setting as { parameters?: unknown; routes?: unknown };
  const parameters: Gs1ParameterOverride[] = [];
  const routes: Gs1RouteOverride[] = [];
  if (source.parameters !== undefined) {
    if (typeof source.parameters !== "object" || source.parameters === null || Array.isArray(source.parameters)) {
      return { ok: false, problem: "`parameters` must be an object of parameter name/id → value" };
    }
    const seen = new Map<number, string>();
    for (const [key, value] of Object.entries(source.parameters)) {
      const resolved = resolveParameter(value, key);
      if (typeof resolved === "string") return { ok: false, problem: resolved };
      const previous = seen.get(resolved.id);
      if (previous !== undefined) {
        return {
          ok: false,
          problem: `"${key}" and "${previous}" both name parameter ${resolved.id} (${NAME_BY_ID.get(resolved.id)}); send one of them`,
        };
      }
      seen.set(resolved.id, key);
      parameters.push(resolved);
    }
    parameters.sort((a, b) => a.id - b.id);
  }
  if (source.routes !== undefined) {
    if (!Array.isArray(source.routes)) return { ok: false, problem: "`routes` must be an array of modulation rows" };
    const taken = new Set<number>();
    for (let position = 0; position < source.routes.length; position += 1) {
      const raw = source.routes[position];
      if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
        return { ok: false, problem: `route ${position} must be an object like { src, dst, amount, enabled }` };
      }
      const row = raw as { index?: unknown; src?: unknown; dst?: unknown; amount?: unknown; enabled?: unknown };
      const index =
        row.index === undefined
          ? position
          : typeof row.index === "number" && Number.isInteger(row.index)
            ? row.index
            : NaN;
      if (!Number.isInteger(index) || index < 0 || index >= MAX_ROUTES) {
        return {
          ok: false,
          problem: `route ${position} asks for slot ${JSON.stringify(row.index)}; the engine has slots 0..${MAX_ROUTES - 1}`,
        };
      }
      if (taken.has(index)) return { ok: false, problem: `two routes both ask for slot ${index}; send one of them` };
      taken.add(index);
      const src = resolveModIndex(row.src, SRC_INDEX, "modulation source");
      if (typeof src === "string") return { ok: false, problem: `route ${position}: ${src}` };
      const dst = resolveModIndex(row.dst, DST_INDEX, "modulation destination");
      if (typeof dst === "string") return { ok: false, problem: `route ${position}: ${dst}` };
      if (typeof row.amount !== "number" || !Number.isFinite(row.amount)) {
        return { ok: false, problem: `route ${position}: amount must be a finite number` };
      }
      routes.push({ index, src, dst, amount: row.amount, enabled: row.enabled === undefined ? true : Boolean(row.enabled) });
    }
    routes.sort((a, b) => a.index - b.index);
  }
  return { ok: true, overrides: { parameters, routes } };
}
export function hasGs1Overrides(overrides: ResolvedGs1Overrides | undefined): boolean {
  return Boolean(overrides && (overrides.parameters.length > 0 || overrides.routes.length > 0));
}
export function applyGs1ParamOverrides(
  host: Pick<import("./Gs1Host").Gs1Host, "setParam" | "setModRoute">,
  overrides: ResolvedGs1Overrides | undefined
): void {
  if (!overrides) return;
  for (const parameter of overrides.parameters) host.setParam(parameter.id, parameter.value);
  for (const route of overrides.routes) {
    host.setModRoute(route.index, route.src, route.dst, route.amount, route.enabled);
  }
}
export function gs1OverridesKey(overrides: ResolvedGs1Overrides | undefined): string {
  if (!hasGs1Overrides(overrides)) return "";
  return JSON.stringify({
    p: overrides!.parameters.map((parameter) => [parameter.id, parameter.value]),
    r: overrides!.routes.map((route) => [route.index, route.src, route.dst, route.amount, route.enabled ? 1 : 0]),
  });
}
export function mergeGs1Overrides(
  base: Record<number, number>,
  overrides: ResolvedGs1Overrides | undefined
): Record<number, number> {
  if (!hasGs1Overrides(overrides)) return { ...base };
  const merged: Record<number, number> = { ...base };
  for (const parameter of overrides!.parameters) merged[parameter.id] = parameter.value;
  return merged;
}
