import { ShareableCustomGenrePayload } from "../../types/customGenre";
export const MAX_ENCODED_LENGTH = 48_000;
export const MAX_DECOMPRESSED_BYTES = 512 * 1024;
export const MAX_TRACKS = 16;
export const MAX_STEPS = 64;
export const MAX_TEXT_LENGTH = 200;
const ALLOWED_TRACK_IDS = new Set(["audio", "kick", "snare", "hihat", "percussion", "bass", "chords", "lead", "fx"]);
const ALLOWED_CATEGORIES = new Set(["Electronic", "Rock", "HipHop", "Jazz", "Pop", "Latin"]);
export type SharePayloadValidation = | { ok: true; payload: ShareableCustomGenrePayload } | { ok: false; reason: string };
function asText(value: unknown, maxLength = MAX_TEXT_LENGTH): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, maxLength);
}
function asNumber(value: unknown, min: number, max: number): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  if (value < min || value > max) return null;
  return value;
}
function asNumberArray(value: unknown, min: number, max: number, length: number): number[] | null {
  if (!Array.isArray(value)) return null;
  if (value.length > length) return null;
  const out: number[] = [];
  for (const item of value) {
    const num = asNumber(item, min, max);
    if (num === null) return null;
    out.push(num);
  }
  while (out.length < length) out.push(0);
  return out;
}
function asPitchArray(value: unknown, length: number): (number | null)[] | null {
  if (!Array.isArray(value)) return null;
  if (value.length > length) return null;
  const out: (number | null)[] = [];
  for (const item of value) {
    if (item === null || item === undefined) {
      out.push(null);
      continue;
    }
    const num = asNumber(item, 0, 127);
    if (num === null) return null;
    out.push(Math.round(num));
  }
  while (out.length < length) out.push(null);
  return out;
}
function asBilingual(value: unknown): { en: string; zh: string } | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const en = asText(record.en);
  const zh = asText(record.zh);
  if (en === null || zh === null) return null;
  return { en, zh };
}
function asStringArray(value: unknown, maxItems = 24): string[] | null {
  if (!Array.isArray(value) || value.length > maxItems) return null;
  const out: string[] = [];
  for (const item of value) {
    const text = asText(item);
    if (text === null) return null;
    out.push(text);
  }
  return out;
}
export function validateSharePayload(json: string): SharePayloadValidation {
  if (typeof json !== "string" || json.length === 0) {
    return { ok: false, reason: "empty payload" };
  }
  if (json.length > MAX_DECOMPRESSED_BYTES) {
    return { ok: false, reason: "payload too large" };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return { ok: false, reason: "malformed JSON" };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, reason: "payload is not an object" };
  }
  const raw = parsed as Record<string, unknown>;
  if (raw.v !== 1) return { ok: false, reason: "unsupported payload version" };
  const name = asText(raw.n);
  if (!name) return { ok: false, reason: "missing genre name" };
  const category = asText(raw.cat, 32);
  const bpm = raw.bpm === undefined ? 120 : asNumber(raw.bpm, 20, 300);
  if (bpm === null) return { ok: false, reason: "bpm out of range" };
  const radar: [number, number, number, number, number, number] = [5, 5, 5, 5, 5, 5];
  if (raw.r !== undefined) {
    const parsedRadar = asNumberArray(raw.r, 1, 10, 6);
    if (!parsedRadar) return { ok: false, reason: "invalid radar metrics" };
    for (let i = 0; i < 6; i++) radar[i] = Math.round(parsedRadar[i]);
  }
  if (!Array.isArray(raw.tracks)) return { ok: false, reason: "missing tracks" };
  if (raw.tracks.length === 0 || raw.tracks.length > MAX_TRACKS) {
    return { ok: false, reason: "track count out of range" };
  }
  const tracks: ShareableCustomGenrePayload["tracks"] = [];
  for (const entry of raw.tracks) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      return { ok: false, reason: "invalid track entry" };
    }
    const track = entry as Record<string, unknown>;
    const trackId = asText(track.t, 32);
    if (!trackId || !ALLOWED_TRACK_IDS.has(trackId)) {
      return { ok: false, reason: "unknown track id" };
    }
    const stepCount = Array.isArray(track.s) ? track.s.length : 0;
    if (stepCount === 0 || stepCount > MAX_STEPS) {
      return { ok: false, reason: "invalid step count" };
    }
    const steps = asNumberArray(track.s, 0, 3, stepCount);
    if (!steps) return { ok: false, reason: "invalid step values" };
    const gate = track.g === undefined ? undefined : asNumberArray(track.g, 0.05, 4, steps.length);
    if (track.g !== undefined && !gate) return { ok: false, reason: "invalid gate array" };
    const pitch = track.p === undefined ? undefined : asPitchArray(track.p, steps.length);
    if (track.p !== undefined && !pitch) return { ok: false, reason: "invalid pitch array" };
    const volume = track.v === undefined ? undefined : asNumber(track.v, 0, 2);
    if (track.v !== undefined && volume === null) {
      return { ok: false, reason: "invalid track volume" };
    }
    const laneId = track.l === undefined ? undefined : asText(track.l, 60);
    if (track.l !== undefined && !laneId) return { ok: false, reason: "invalid lane id" };
    const sampleId = track.sa === undefined ? undefined : asText(track.sa, 80);
    if (track.sa !== undefined && !sampleId) return { ok: false, reason: "invalid sample id" };
    if (sampleId && trackId !== "audio") {
      return { ok: false, reason: "a sample id is only meaningful on an audio lane" };
    }
    tracks.push({
      t: trackId as ShareableCustomGenrePayload["tracks"][number]["t"],
      s: steps,
      ...(gate ? { g: gate } : {}),
      ...(pitch ? { p: pitch } : {}),
      ...(volume !== undefined && volume !== null ? { v: volume } : {}),
      ...(typeof track.m === "boolean" ? { m: track.m } : {}),
      ...(typeof track.sw === "number" && Number.isFinite(track.sw)
        ? { sw: Math.max(-50, Math.min(50, track.sw)) }
        : {}),
      ...(laneId ? { l: laneId } : {}),
      ...(sampleId ? { sa: sampleId } : {}),
    });
  }
  const context = raw.ctx === undefined ? undefined : asBilingual(raw.ctx);
  if (raw.ctx !== undefined && !context) return { ok: false, reason: "invalid cultural context" };
  const place = raw.plc === undefined ? undefined : asBilingual(raw.plc);
  if (raw.plc !== undefined && !place) return { ok: false, reason: "invalid origin place" };
  const artists = raw.art === undefined ? undefined : asStringArray(raw.art);
  if (raw.art !== undefined && !artists) return { ok: false, reason: "invalid artist list" };
  const id = asText(raw.id, 64) ?? `custom-${Date.now()}`;
  const timeSignature = asText(raw.ts, 16) ?? "4/4";
  const scale = asText(raw.scale, 32) ?? "C minor";
  const originYear = asText(raw.yr, 16);
  const author = asText(raw.author, 64);
  const fork = asText(raw.fork, 64);
  const forkName = asText(raw.forkName, 64);
  const payload: ShareableCustomGenrePayload = {
    v: 1,
    id,
    n: name,
    cat: (category && ALLOWED_CATEGORIES.has(category)
      ? category
      : "Electronic") as ShareableCustomGenrePayload["cat"],
    bpm,
    ts: timeSignature,
    scale,
    r: radar,
    ctx: context ?? {
      en: `Custom music genre variation: ${name}`,
      zh: `自定义音乐流派变奏：${name}`,
    },
    tracks,
    ...(place ? { plc: place } : {}),
    ...(originYear ? { yr: originYear } : {}),
    ...(artists ? { art: artists } : {}),
    ...(author ? { author } : {}),
    ...(fork ? { fork } : {}),
    ...(forkName ? { forkName } : {}),
  };
  return { ok: true, payload };
}
