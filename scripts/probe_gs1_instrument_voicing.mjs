import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const value = (flag, fallback) => {
  const inline = process.argv.find((a) => a.startsWith(`${flag}=`));
  if (inline) return inline.slice(flag.length + 1);
  const at = process.argv.indexOf(flag);
  return at !== -1 && process.argv[at + 1] ? process.argv[at + 1] : fallback;
};
const LANE = value("--lane", "all");
const PER = Math.max(1, Number(value("--per-instrument", "2")) || 2);
const SHARD = value("--shard", "1/1");
const OUT = value("--out", "");
const BARS = Number(value("--bars", "2")) || 2;
const BRIGHTNESS_FACTOR = 1.5;
const LEVEL_DB = 3;
function routedInstruments() {
  const src = fs.readFileSync(path.join(ROOT, "src/data/gs1Patches.ts"), "utf8");
  const rows = [];
  for (const [table, role] of [["GS1_CHORDS_ROUTING", "chords"], ["GS1_LEAD_ROUTING", "lead"], ["GS1_TEXTURE_ROUTING", "fx"]]) {
    const start = src.indexOf(`export const ${table}`);
    const end = src.indexOf("\n};", start);
    const body = src.slice(start, end);
    for (const m of body.matchAll(/^\s*"?([a-z0-9_-]+)"?:\s*\{\s*patch:\s*"([A-Za-z]+)"/gm)) {
      rows.push({ role, instrument: m[1], patch: m[2] });
    }
  }
  return rows;
}
function genresUsing() {
  const file = path.join(ROOT, "scripts", "genreLanes.json");
  const raw = JSON.parse(fs.readFileSync(file, "utf8"));
  return new Map(Object.entries(raw));
}
const readWav = (file) => {
  const b = fs.readFileSync(file);
  const channels = b.readUInt16LE(22);
  let off = 12;
  while (off < b.length) {
    const id = b.toString("ascii", off, off + 4);
    const size = b.readUInt32LE(off + 4);
    if (id === "data") {
      const frames = size / 2 / channels;
      const out = new Float32Array(frames);
      for (let i = 0; i < frames; i += 1) out[i] = b.readInt16LE(off + 8 + i * channels * 2) / 32768;
      return out;
    }
    off += 8 + size + (size % 2);
  }
  throw new Error(`no data chunk in ${file}`);
};
const rmsOf = (x) => {
  let sum = 0;
  for (let i = 0; i < x.length; i += 1) sum += x[i] * x[i];
  return Math.sqrt(sum / Math.max(1, x.length));
};
const zcrOf = (x) => {
  let crossings = 0;
  for (let i = 1; i < x.length; i += 1) if ((x[i] >= 0) !== (x[i - 1] >= 0)) crossings += 1;
  return crossings / (x.length / 44100);
};
const db = (v) => (v <= 1e-9 ? -120 : 20 * Math.log10(v));
const median = (values) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
};
const all = routedInstruments();
const genres = genresUsing();
const [shardIndex, shardCount] = SHARD.split("/").map(Number);
const targets = all.filter((_, i) => i % (shardCount || 1) === (shardIndex || 1) - 1);
const rows = [];
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "voicing-all-"));
for (const target of targets) {
  const lane = target.role;
  if (LANE !== "all" && LANE !== lane) continue;
  const candidates = genres.get(`${lane === "fx" ? "fx" : lane}::${target.instrument}`) ?? [];
  const genresToUse = candidates.slice(0, PER);
  const measurements = [];
  for (const genre of genresToUse) {
    const render = (extra, name) => {
      const out = path.join(scratch, name);
      execFileSync(
        process.execPath,
        [
          path.join(ROOT, "scripts", "render_genre_wav.mjs"),
          `--genre=${genre}`,
          `--stem=${lane}`,
          `--bars=${String(BARS)}`,
          `--out=${out}`,
          ...extra,
        ],
        { cwd: ROOT, stdio: "pipe" }
      );
      return readWav(out);
    };
    try {
      const gs1 = render([], "gs1.wav");
      const native = render(["--no-gs1"], "native.wav");
      const nativeZcr = zcrOf(native);
      if (rmsOf(native) < 1e-5) {
        measurements.push({ genre, silent: true });
        continue;
      }
      measurements.push({ genre, brightnessRatio: zcrOf(gs1) / Math.max(1, nativeZcr), levelDb: db(rmsOf(gs1)) - db(rmsOf(native)) });
    } catch (error) {
      measurements.push({ genre, error: String(error?.message ?? error).slice(0, 80) });
    }
  }
  const usable = measurements.filter((m) => !m.silent && !m.error);
  const ratio = median(usable.map((m) => m.brightnessRatio));
  const level = median(usable.map((m) => m.levelDb));
  const verdict =
    ratio === null
      ? usable.length === 0
        ? "silent-lane"
        : "unknown"
      : ratio > BRIGHTNESS_FACTOR || ratio < 1 / BRIGHTNESS_FACTOR
        ? "timbre"
        : Math.abs(level) > LEVEL_DB
          ? "level"
          : "ok";
  rows.push({
    instrument: target.instrument,
    lane,
    patch: target.patch,
    genres: genresToUse,
    brightnessRatio: ratio === null ? null : Number(ratio.toFixed(2)),
    levelDb: level === null ? null : Number(level.toFixed(1)),
    verdict,
    measurements,
  });
}
fs.rmSync(scratch, { recursive: true, force: true });
rows.sort((a, b) => (b.brightnessRatio ?? 0) - (a.brightnessRatio ?? 0));
if (OUT) fs.writeFileSync(OUT, `${JSON.stringify(rows, null, 1)}\n`);
console.log(
  `GS-1 instrument voicing · shard ${SHARD} · lane ${LANE} · band ±${BRIGHTNESS_FACTOR}× / ±${LEVEL_DB} dB · ${rows.length} instrument(s)`
);
for (const row of rows) {
  const mark = row.verdict === "ok" ? "✅" : row.verdict === "silent-lane" ? "··" : "⚠️ ";
  console.log(
    `  ${mark} ${row.lane.padEnd(7)} ${row.instrument.padEnd(16)} →${String(row.patch).padEnd(18)} ` +
      `brightness ${String(row.brightnessRatio ?? "-").padStart(5)}  level ${String(row.levelDb ?? "-").padStart(6)} dB  ` +
      `${row.verdict}  [${row.genres.join(", ") || "no genre"}]`
  );
}
process.exit(0);
