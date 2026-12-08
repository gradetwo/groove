import { DEFAULT_PARAMS } from "../../../vendor/gs1/src/audio/params";
export const GS1_PATCH_PREFIX = "gs1.1.";
export const GS1_PATCH_PREFIX_DEFLATE = "gs1.2.";
export const GS1_PATCH_SCHEMA = 4;
export interface Gs1PatchRoute { src: number; dst: number; amount: number; enabled: boolean; }
export interface DecodedGs1Patch { params: Record<number, number>; routes: Gs1PatchRoute[]; }
export type Gs1PatchCodeResult = | { ok: true; patch: DecodedGs1Patch } | { ok: false; problem: string };
const PARAM_IDS: number[] = Object.keys(DEFAULT_PARAMS) .map(Number)
  .sort((a, b) => a - b);
function base64UrlDecode(code: string): string | null {
  try {
    const padded = code.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(code.length / 4) * 4, "=");
    return decodeURIComponent(escape(atob(padded)));
  } catch {
    return null;
  }
}
export function decodeGs1PatchCode(code: unknown): Gs1PatchCodeResult {
  if (typeof code !== "string" || code.trim() === "") {
    return { ok: false, problem: "a GS-1 patch must be a non-empty share-code string" };
  }
  if (code.startsWith(GS1_PATCH_PREFIX_DEFLATE)) {
    return { ok: false, problem: 'this is a compressed "gs1.2." arrangement code, not a patch — a patch code is "gs1.1." (gs1.patch.get prints one)' };
  }
  if (!code.startsWith(GS1_PATCH_PREFIX)) {
    return {
      ok: false,
      problem: `not a GS-1 share code: it must start with "${GS1_PATCH_PREFIX}" (got "${code.slice(0, 12)}…")`,
    };
  }
  const json = base64UrlDecode(code.slice(GS1_PATCH_PREFIX.length));
  if (json === null) return { ok: false, problem: "the code's payload is not valid base64url" };
  let parsed: { s?: unknown; v?: unknown; r?: unknown; p2?: unknown };
  try {
    parsed = JSON.parse(json) as typeof parsed;
  } catch {
    return { ok: false, problem: "the code's payload is not JSON" };
  }
  if (!Array.isArray(parsed.v)) return { ok: false, problem: "the code carries no parameter vector (`v`)" };
  const schema = typeof parsed.s === "number" ? parsed.s : 1;
  if (!Number.isFinite(schema) || schema > GS1_PATCH_SCHEMA) {
    return {
      ok: false,
      problem: `the code declares schema ${String(parsed.s)}, newer than the ${GS1_PATCH_SCHEMA} this build understands`,
    };
  }
  if (parsed.p2 !== undefined) {
    return {
      ok: false,
      problem: "the code carries a second layer/split (`p2`), and this renderer plays one GS-1 instance",
    };
  }
  const params: Record<number, number> = { ...DEFAULT_PARAMS };
  for (let index = 0; index < parsed.v.length; index += 1) {
    const value = parsed.v[index];
    if (typeof value !== "number" || !Number.isFinite(value)) {
      return { ok: false, problem: `value ${index} in the code's parameter vector is not a finite number` };
    }
    const id = PARAM_IDS[index];
    if (id === undefined) continue;
    params[id] = value;
  }
  const routes: Gs1PatchRoute[] = [];
  if (parsed.r !== undefined && !Array.isArray(parsed.r)) {
    return { ok: false, problem: "the code's routing (`r`) is not an array" };
  }
  for (const entry of (parsed.r ?? []) as unknown[]) {
    if (!Array.isArray(entry) || entry.length < 3) {
      return { ok: false, problem: "the code carries a malformed modulation route" };
    }
    const src = Number(entry[0]);
    const dst = Number(entry[1]);
    const amount = Number(entry[2]);
    if (!Number.isFinite(src) || !Number.isFinite(dst) || !Number.isFinite(amount)) {
      return { ok: false, problem: "the code carries a modulation route with a non-finite value" };
    }
    routes.push({ src, dst, amount, enabled: Boolean(entry[3]) });
  }
  return { ok: true, patch: { params, routes } };
}
