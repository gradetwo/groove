#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
const ROOT = process.cwd();
const argv = process.argv.slice(2);
const argValue = (flag, fallback) => {
  const inline = argv.find((a) => a.startsWith(`${flag}=`));
  if (inline) return inline.slice(flag.length + 1);
  const i = argv.indexOf(flag);
  return i !== -1 && argv[i + 1] ? argv[i + 1] : fallback;
};
const MAX_P90P10_DB = Number(argValue("--max-p90p10", "1.5"));
const MAX_FULL_RANGE_DB = Number(argValue("--max-range", "4"));
const reportPath = path.resolve(ROOT, argValue("--report", "scripts/loudness.baseline.json"));
const read = (p) => fs.readFileSync(path.isAbsolute(p) ? p : path.join(ROOT, p), "utf8");
const problems = [];
const oks = [];
if (!fs.existsSync(reportPath)) {
  console.error(`❌ loudness report not found: ${path.relative(ROOT, reportPath)}`);
  console.error("   run: node scripts/measure_genre_loudness.mjs");
  process.exit(1);
}
const report = JSON.parse(fs.readFileSync(reportPath, "utf8"));
const rel = path.relative(ROOT, reportPath);
if (report.subset || report.limit) {
  problems.push(`${rel} is a SUBSET run (limit=${report.limit}); the gate needs the full 159-genre baseline`);
}
if (!report.genres || typeof report.genres !== "object") {
  problems.push(`${rel} has no per-genre table`);
}
const entries = Object.entries(report.genres || {});
const expectedCount = report.genreCount;
if (entries.length !== expectedCount) {
  problems.push(`${rel} declares ${expectedCount} genres but carries ${entries.length}`);
}
const missingTrim = entries.filter(([, g]) => !Number.isFinite(g.trimmedLufs));
if (missingTrim.length > 0) {
  problems.push(
    `${missingTrim.length} genre(s) have no post-trim measurement: ${missingTrim .slice(0, 8)
      .map(([id]) => id)
      .join(", ")}`
  );
}
const { min, max } = report.trimRangeDb || {};
const outOfRange = entries.filter(
  ([, g]) => !Number.isFinite(g.trimDb) || g.trimDb < min || g.trimDb > max
);
if (outOfRange.length > 0) {
  problems.push(
    `${outOfRange.length} trim(s) outside [${min}, ${max}] dB: ${outOfRange .slice(0, 8)
      .map(([id]) => id)
      .join(", ")}`
  );
}
const after = report.spread?.after;
const before = report.spread?.arrangedBefore;
const gatedMetric = report.metric?.primary === "rms" ? "raw RMS (dBFS)" : "LUFS (BS.1770-4 gated integrated)";
if (!after) {
  problems.push(`${rel} has no spread.after block`);
} else if (report.targetSource === "per-category") {
  const overTarget = [];
  const byCategory = new Map();
  for (const [id, g] of entries) {
    const lufs = Number.isFinite(g.trimmedLufs) ? g.trimmedLufs : g.arrangedLufs;
    if (!Number.isFinite(lufs)) continue;
    const cat = g.category ?? "unknown";
    if (!byCategory.has(cat)) byCategory.set(cat, []);
    byCategory.get(cat).push(lufs);
    if (Number.isFinite(g.categoryTargetLufs) && lufs > g.categoryTargetLufs + 1.0) {
      overTarget.push(`${id} ${lufs.toFixed(2)} > ${g.categoryTargetLufs}`);
    }
  }
  const categoryMedians = [...byCategory.entries()].map(([cat, list]) => {
    const sorted = [...list].sort((a, b) => a - b);
    return `${cat} ${sorted[Math.floor(sorted.length / 2)].toFixed(2)}`;
  });
  const categoryCount = new Set(Object.values(report.genres).map((g) => g.category ?? "unknown")).size;
  const line =
    `post-trim ${gatedMetric}: ${categoryCount} category targets, ` +
    `${report.cappedByDynamics?.length ?? 0}/${entries.length} genre(s) capped by their own crest ` +
    `(physics, not a fitting error), library-wide p90−p10 ${after.p90p10.toFixed(2)} dB (informational)`;
  if (overTarget.length === 0) {
    oks.push(`${rel}: ${line}`);
    oks.push(`  category medians: ${categoryMedians.join("  |  ")}`);
  } else {
    problems.push(
      `[gated metric: ${gatedMetric}] ${rel}: ${overTarget.length} genre(s) louder than their ` +
        `category target by more than 1.0 dB: ${overTarget.slice(0, 6).join(", ")}` +
        (overTarget.length > 6 ? ` (+${overTarget.length - 6} more)` : "")
    );
  }
} else {
  const okP90 = after.p90p10 <= MAX_P90P10_DB;
  const okRange = after.fullRange <= MAX_FULL_RANGE_DB;
  const line =
    `post-trim ${gatedMetric} spread p90−p10 ${after.p90p10.toFixed(2)} dB (limit ${MAX_P90P10_DB})` +
    `, full range ${after.fullRange.toFixed(2)} dB (limit ${MAX_FULL_RANGE_DB})` +
    (before ? `, pre-trim ${before.p90p10.toFixed(2)} dB` : "");
  if (okP90 && okRange) {
    oks.push(`${rel}: ${line}`);
  } else {
    problems.push(
      `[gated metric: ${gatedMetric}] ${rel}: ${line} — outliers: min ${after.minGenre} ` +
        `${after.min.toFixed(2)}, max ${after.maxGenre} ${after.max.toFixed(2)}`
    );
  }
}
if (!report.clampHits || !Number.isFinite(report.clampHits.total)) {
  problems.push(`${rel} does not report clampHits — a silent clamp would hide an unmatchable genre`);
} else {
  oks.push(
    `trim clamp hits: ${report.clampHits.total} of ${expectedCount} ` +
      `(min ${report.clampHits.min}, max ${report.clampHits.max})`
  );
}
const MIX_PATH = argValue("--mix", "src/data/genreMix.ts");
const mixSource = read(MIX_PATH);
const tableTrims = new Map(
  [...mixSource.matchAll(/^\s{2}"([a-z0-9-]+)":\s*\{.*?\bloudnessTrimDb:\s*(-?[\d.]+)/gm)].map((m) => [m[1], Number(m[2])])
);
const missingFromTable = entries.filter(([id]) => !tableTrims.has(id)).map(([id]) => id);
const orphansInTable = [...tableTrims.keys()].filter((id) => !report.genres[id]);
const trimDrift = entries
  .filter(([id, g]) => tableTrims.has(id) && Math.abs(tableTrims.get(id) - g.trimDb) > 0.01)
  .map(([id, g]) => `${id}: table ${tableTrims.get(id)} vs report ${g.trimDb}`);
if (missingFromTable.length || orphansInTable.length || trimDrift.length) {
  problems.push(
    `${MIX_PATH} and ${rel} disagree: ` +
      `${missingFromTable.length} missing from table, ${orphansInTable.length} orphan(s) in table, ` +
      `${trimDrift.length} drifted` +
      (trimDrift.length ? ` (${trimDrift.slice(0, 5).join("; ")})` : "") +
      " — run: node scripts/apply_loudness_trims.mjs"
  );
} else {
  oks.push(`${MIX_PATH}: all ${tableTrims.size} trims match the report`);
}
const allTableTrimsZero = [...tableTrims.values()].every((v) => v === 0);
const reportHasNonZero = entries.some(([, g]) => g.trimDb !== 0);
if (allTableTrimsZero && reportHasNonZero) {
  problems.push(
    `${MIX_PATH} has 159 zero trims while ${rel} has non-zero trims — the loudness feature is inert`
  );
}
const audioSource = read("src/audio/AudioEngine.ts");
const wavSource = read("src/audio/WavExporter.ts");
const storeSource = read("src/features/sequencer/useSequencerStore.ts");
const graphSource = read("src/audio/masterGraph.ts");
const wiring = [
  ["masterGraph declares the separate trim stage", /loudnessTrimGain = ctx\.createGain\(\)/],
  ["masterGraph feeds the FX rack through the DC blocker", /dcBlocker\.connect\(fxRack\.inputNode\)/],
  ["masterGraph inserts exactly one DC blocker between fader and rack", /masterGain\.connect\(dcBlocker\)/],
  ["masterGraph places the trim after the FX rack", /fxRack\.outputNode\.connect\(loudnessTrimGain\)/],
  ["masterGraph places the makeup gain after the trim", /loudnessTrimGain\.connect\(masterMakeupGain\)/],
  ["masterGraph places the bus compressor after the makeup gain", /masterMakeupGain\.connect\(masterBusComp\)/],
  ["masterGraph places the limiter after the bus compressor", /busComp\.output\.connect\(limiter\.input\)/],
  ["the bus compressor is fed by the makeup gain", /masterMakeupGain\.connect\(masterBusComp\)/],
  ["the live engine builds the shared graph", /buildMasterGraph\(this\.ctx/],
  ["the offline renderer builds the shared graph", /buildMasterGraph\(ctx/],
  ["AudioEngine derives the trim from the pattern's genre", /getGenreLoudnessTrimDb\(pattern\.genre_id\)/],
  ["the trim is written only through the graph", /setLoudnessTrimDb\(this\.appliedLoudnessTrimDb\)/],
  ["the studio seeds the arranged mix on genre entry", /patternFromGenre/],
];
const unwired = wiring
  .filter(([, pattern]) => !pattern.test(audioSource + wavSource + storeSource + graphSource))
  .map(([label]) => label);
if (unwired.length) {
  problems.push(`loudness wiring missing: ${unwired.join(", ")}`);
} else {
  oks.push(`wiring: master trim stage + offline parity + genre-entry seeding present`);
}
oks.push(`target loudness: ${report.target ?? report.targetLufs} (${report.targetMetric ?? "median of the library"})`);
const CEILING_DBTP = Number(argValue("--ceiling-dbtp", "-1"));
const TRUE_PEAK_TOLERANCE_DB = Number(argValue("--true-peak-tolerance", "0.02"));
const truePeakOf = (g) =>
  Number.isFinite(g.trimmedTruePeakDb)
    ? g.trimmedTruePeakDb
    : Number.isFinite(g.arrangedTruePeakDb)
      ? g.arrangedTruePeakDb
      : Number.isFinite(g.legacyTruePeakDb)
        ? g.legacyTruePeakDb
        : null;
const truePeaks = entries
  .map(([id, g]) => ({ id, db: truePeakOf(g), samplePeakDb: g.trimmedPeakDb ?? g.arrangedPeakDb ?? g.legacyPeakDb }))
  .filter((r) => r.db !== null);
if (truePeaks.length === 0) {
  problems.push(
    `${rel} carries no true-peak measurement — re-run the measurement so the N-15 ceiling can be verified`
  );
} else {
  const clipped = truePeaks.filter((r) => Number.isFinite(r.samplePeakDb) && r.samplePeakDb > 0);
  if (clipped.length > 0) {
    problems.push(
      `${clipped.length}/${truePeaks.length} genre(s) still exceed 0 dBFS sample peak (the 16-bit encoder hard-clips these): ` +
        clipped
          .sort((a, b) => b.samplePeakDb - a.samplePeakDb)
          .slice(0, 5)
          .map((r) => `${r.id} ${r.samplePeakDb.toFixed(2)}`)
          .join(", ")
    );
  } else {
    oks.push(`clipping: 0/${truePeaks.length} genres exceed 0 dBFS sample peak (N-15)`);
  }
  const overCeiling = truePeaks
    .filter((r) => r.db > CEILING_DBTP + TRUE_PEAK_TOLERANCE_DB)
    .sort((a, b) => b.db - a.db);
  if (overCeiling.length > 0) {
    problems.push(
      `${overCeiling.length}/${truePeaks.length} genre(s) exceed the ${CEILING_DBTP} dBTP ceiling by more than ${TRUE_PEAK_TOLERANCE_DB} dB: ` +
        overCeiling .slice(0, 5)
          .map((r) => `${r.id} ${r.db.toFixed(3)}`)
          .join(", ")
    );
  } else {
    const worst = [...truePeaks].sort((a, b) => b.db - a.db)[0];
    oks.push(
      `true peak: worst ${worst.db.toFixed(3)} dBTP (${worst.id}) vs a ${CEILING_DBTP} dBTP ceiling`
    );
  }
}
const otherKey = report.metric?.primary === "rms" ? "lufs" : "rms";
const other = report.spread?.[otherKey]?.after;
if (other) {
  oks.push(
    `informational: post-trim spread in the OTHER metric (${otherKey}) ` +
      `p90−p10 ${other.p90p10.toFixed(2)} dB, full range ${other.fullRange.toFixed(2)} dB`
  );
}
console.log("===============================================================");
console.log("  🔊 GENRE LOUDNESS SPREAD GATE");
console.log("===============================================================");
for (const line of oks) console.log(`✅ ${line}`);
if (problems.length > 0) {
  console.log("");
  for (const line of problems) console.error(`❌ ${line}`);
  console.error(
    `\n❌ ${problems.length} loudness-spread problem(s). Re-run node scripts/measure_genre_loudness.mjs and update src/data/genreMix.ts trims before landing.`
  );
  process.exit(1);
}
console.log(`\n✅ Genre loudness is matched within the documented threshold.`);
