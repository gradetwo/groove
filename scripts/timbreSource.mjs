import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
export const TIMBRE_THRESHOLDS = Object.freeze({
  distinctFingerprintsMin: 159,
  closestPairFloorDb: 0.12,
  bandDbMinDb: -72,
  bandDbMaxDb: 0,
  bandShapeSpreadMinDb: 1,
  centroidToleranceRatio: 1e-6,
  correlationTolerance: 1e-6,
  rmsDbMax: 0,
  rmsDbFloorDb: -200,
});
export function sha256Hex(text) {
  return createHash("sha256").update(text, "utf8").digest("hex");
}
export function shortDigest(text) {
  return sha256Hex(text).slice(0, 16);
}
export function readSource(root, relPath) {
  return fs.readFileSync(path.join(root, relPath), "utf8");
}
export function genreDataFiles(root) {
  return fs .readdirSync(path.join(root, "src/data/genres"))
    .filter((f) => f.endsWith(".ts") && f !== "index.ts")
    .sort();
}
export function readGenreSegments(root) {
  const segments = [];
  for (const file of genreDataFiles(root)) {
    const source = readSource(root, `src/data/genres/${file}`);
    const marks = [...source.matchAll(/"id":\s*"([^"]+)"/g)].map((m) => ({ id: m[1], at: m.index ?? 0 }));
    for (let i = 0; i < marks.length; i++) {
      const end = i + 1 < marks.length ? marks[i + 1].at : source.length;
      segments.push({ id: marks[i].id, file, text: source.slice(marks[i].at, end) });
    }
  }
  const ids = segments.map((s) => s.id);
  if (new Set(ids).size !== ids.length) {
    throw new Error(
      `genre id extraction is not unique (${ids.length} segments, ${new Set(ids).size} unique) — ` +
        `the "id": "..." reader in scripts/timbreSource.mjs needs attention`
    );
  }
  return segments;
}
export function readGenreIds(root) {
  return readGenreSegments(root).map((s) => s.id);
}
export function readGenreInstruments(root) {
  const map = new Map();
  for (const segment of readGenreSegments(root)) {
    map.set(
      segment.id,
      [...segment.text.matchAll(/"instrument":\s*"([^"]+)"/g)].map((m) => m[1])
    );
  }
  return map;
}
function normalizeSource(text) {
  return text .replace(/\/\/[^\n]*/g, " ") .replace(/\s+/g, " ") .trim();
}
function stripComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/\/\/[^\n]*/g, " ");
}
function matchingBrace(text, openIndex) {
  let depth = 0;
  for (let i = openIndex; i < text.length; i++) {
    if (text[i] === "{") depth++;
    else if (text[i] === "}") {
      depth--;
      if (depth === 0) return i;
    }
  }
  return text.length - 1;
}
function scanInsertTable(body) {
  const entries = [];
  const KEY_RE = /^[ \t]*("?)([A-Za-z0-9_-]+)\1[ \t]*:[ \t]*\{/;
  const text = stripComments(body);
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "{") {
      depth++;
      continue;
    }
    if (ch === "}") {
      depth--;
      continue;
    }
    if (depth !== 1) continue;
    if (i !== 0 && text[i - 1] !== "\n") continue;
    const match = KEY_RE.exec(text.slice(i));
    if (!match) continue;
    const open = i + match[0].length - 1;
    const end = matchingBrace(text, open);
    entries.push({ id: match[2], text: text.slice(i, end + 1) });
    i = end;
  }
  return entries;
}
function scanNamedPatches(source) {
  const named = new Map();
  const RE = /\bconst\s+([A-Z][A-Z0-9_]*)\s*:\s*TrackInsertPatch\s*=\s*\{/g;
  let match;
  while ((match = RE.exec(source))) {
    const open = match.index + match[0].length - 1;
    named.set(match[1], normalizeSource(source.slice(match.index, matchingBrace(source, open) + 1)));
  }
  return named;
}
export function readInsertEntries(root) {
  const source = readSource(root, "src/data/genreInsert.ts");
  const start = source.indexOf("export const GENRE_INSERT");
  if (start < 0) throw new Error("src/data/genreInsert.ts: GENRE_INSERT not found");
  const endMarker = source.indexOf("\n};", start);
  const body = source.slice(start, endMarker < 0 ? source.length : endMarker);
  const named = scanNamedPatches(source);
  const map = new Map();
  for (const entry of scanInsertTable(body)) {
    const refs = [
      ...new Set(
        [...entry.text.matchAll(/\b([A-Z][A-Z0-9_]{2,})\b/g)]
          .map((m) => m[1])
          .filter((name) => named.has(name))
      ),
    ].sort();
    const canonical = [normalizeSource(entry.text), ...refs.map((n) => `${n}=${named.get(n)}`)].join("\n");
    map.set(entry.id, { digest: shortDigest(canonical), roles: refs });
  }
  return map;
}
export function sourceReport(root, relPaths) {
  const files = relPaths.map((rel) => ({ path: rel, sha256: sha256Hex(readSource(root, rel)) }));
  return {
    files,
    digest: sha256Hex(files.map((f) => `${f.path}:${f.sha256}`).join("\n")),
  };
}
export function insertSourceReport(root) {
  return sourceReport(root, ["src/data/genreInsert.ts", "src/data/trackInsert.ts"]);
}
export function instrumentSourceReport(root) {
  return sourceReport(
    root,
    genreDataFiles(root).map((f) => `src/data/genres/${f}`)
  );
}
export function readTimbreBandCount(root) {
  const source = readSource(root, "src/test/helpers/timbre.ts");
  const match = source.match(/export const TIMBRE_BAND_COUNT\s*=\s*(\d+)/);
  if (!match) throw new Error("src/test/helpers/timbre.ts: TIMBRE_BAND_COUNT not found");
  return Number(match[1]);
}
function roundTo4SignificantDigits(value) {
  if (!Number.isFinite(value) || value === 0) return value;
  const exponent = Math.ceil(Math.log10(Math.abs(value)));
  const scale = 10 ** (4 - exponent);
  return Math.round(value * scale) / scale;
}
export function expectedBandCentres(bandCount) {
  const centres = [];
  for (let k = 0; k < bandCount; k++) {
    centres.push(roundTo4SignificantDigits(31.5 * 2 ** (k * (2 / 3))));
  }
  return centres;
}
export function bandShapeDistance(aBandDb, bBandDb) {
  const n = Math.min(aBandDb.length, bBandDb.length);
  if (n === 0) return 0;
  let sum = 0;
  for (let k = 0; k < n; k++) sum += Math.abs(aBandDb[k] - bBandDb[k]);
  return sum / n;
}
export function distinctShapeKey(bandDb, decimals = 2) {
  return bandDb.map((v) => v.toFixed(decimals)).join(",");
}
export function median(values) {
  if (values.length === 0) return NaN;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}
export function spreadOf(entries, key) {
  const values = entries.filter((e) => Number.isFinite(e[key]));
  if (values.length === 0) {
    return { min: null, minGenre: null, max: null, maxGenre: null, median: null };
  }
  let min = values[0];
  let max = values[0];
  for (const entry of values) {
    if (entry[key] < min[key]) min = entry;
    if (entry[key] > max[key]) max = entry;
  }
  return {
    min: min[key],
    minGenre: min.id,
    max: max[key],
    maxGenre: max.id,
    median: median(values.map((e) => e[key])),
  };
}
