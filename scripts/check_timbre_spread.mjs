#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import {
  TIMBRE_THRESHOLDS,
  bandShapeDistance,
  distinctShapeKey,
  expectedBandCentres,
  insertSourceReport,
  instrumentSourceReport,
  readGenreIds,
  readGenreInstruments,
  readInsertEntries,
  readTimbreBandCount,
  shortDigest,
} from "./timbreSource.mjs";
const ROOT = process.cwd();
const argv = process.argv.slice(2);
const argValue = (flag, fallback) => {
  const inline = argv.find((a) => a.startsWith(`${flag}=`));
  if (inline) return inline.slice(flag.length + 1);
  const i = argv.indexOf(flag);
  return i !== -1 && argv[i + 1] ? argv[i + 1] : fallback;
};
const MIN_DISTINCT = Number(argValue("--min-distinct", String(TIMBRE_THRESHOLDS.distinctFingerprintsMin)));
const CLOSEST_FLOOR_DB = Number(argValue("--closest-floor", String(TIMBRE_THRESHOLDS.closestPairFloorDb)));
const BAND_DB_MIN = Number(argValue("--band-db-min", String(TIMBRE_THRESHOLDS.bandDbMinDb)));
const reportPath = path.resolve(ROOT, argValue("--report", "scripts/timbre.baseline.json"));
const problems = [];
const oks = [];
function check(label, condition, detail = "") {
  const line = detail ? `${label} — ${detail}` : label;
  if (condition) oks.push(line);
  else problems.push(line);
}
function note(line) {
  oks.push(`informational: ${line}`);
}
const short = (ids, n = 8) =>
  ids.length <= n ? ids.join(", ") : `${ids.slice(0, n).join(", ")} (+${ids.length - n} more)`;
if (!fs.existsSync(reportPath)) {
  console.error(`❌ timbre report not found: ${path.relative(ROOT, reportPath)}`);
  console.error("   run: node scripts/measure_genre_timbre.mjs");
  process.exit(1);
}
const report = JSON.parse(fs.readFileSync(reportPath, "utf8"));
const rel = path.relative(ROOT, reportPath);
const entries = Object.entries(report.genres || {});
const realGenreIds = readGenreIds(ROOT);
const bandCount = readTimbreBandCount(ROOT);
check(
  `${rel} is a full-library run`,
  report.subset === false && report.limit == null && report.genresFilter == null,
  `subset=${report.subset}, limit=${report.limit}, genresFilter=${report.genresFilter ?? "null"}`
);
check(
  `${rel} genreCount matches its genre table`,
  entries.length === report.genreCount,
  `declares ${report.genreCount}, carries ${entries.length}`
);
const missingIds = realGenreIds.filter((id) => !report.genres || !report.genres[id]);
const orphanIds = entries.map(([id]) => id).filter((id) => !realGenreIds.includes(id));
check(
  `all ${realGenreIds.length} real genre ids are in ${rel}`,
  missingIds.length === 0,
  missingIds.length ? `missing ${short(missingIds)}` : `${entries.length} present`
);
check(
  `${rel} has no orphan genre ids`,
  orphanIds.length === 0,
  orphanIds.length ? `orphan ${short(orphanIds)}` : "none"
);
check(
  `${rel} covers the whole genre database`,
  report.genreCount === realGenreIds.length,
  `report ${report.genreCount} vs database ${realGenreIds.length}`
);
const expectedCentres = expectedBandCentres(bandCount);
const geometryOk =
  report.bandCount === bandCount &&
  Array.isArray(report.bandCentresHz) &&
  report.bandCentresHz.length === bandCount &&
  report.bandCentresHz.every(
    (v, i) => Number.isFinite(v) && Math.abs(v - expectedCentres[i]) <= 1e-6
  );
check(
  `${rel} band geometry matches src/test/helpers/timbre.ts`,
  geometryOk,
  `${bandCount} bands, expected ${expectedCentres[0]}..${expectedCentres[bandCount - 1]} Hz, ` +
    `report ${report.bandCentresHz?.length ?? "?"} entries`
);
const widthOffenders = [];
const finiteOffenders = [];
const windowOffenders = [];
const flatOffenders = [];
const normOffenders = [];
let lowestBandDb = Infinity;
for (const [id, g] of entries) {
  if (!Array.isArray(g.bandDb) || g.bandDb.length !== bandCount) {
    widthOffenders.push(`${id}(${g.bandDb?.length ?? "none"})`);
    continue;
  }
  if (!g.bandDb.every(Number.isFinite)) finiteOffenders.push(id);
  const min = Math.min(...g.bandDb);
  const max = Math.max(...g.bandDb);
  lowestBandDb = Math.min(lowestBandDb, min);
  if (min < BAND_DB_MIN || max > TIMBRE_THRESHOLDS.bandDbMaxDb) {
    windowOffenders.push(`${id}[${min.toFixed(1)}..${max.toFixed(1)}]`);
  }
  if (max - min < TIMBRE_THRESHOLDS.bandShapeSpreadMinDb) flatOffenders.push(`${id}(${(max - min).toFixed(3)})`);
  const ratioSum = g.bandDb.reduce((acc, v) => acc + 10 ** (v / 10), 0);
  if (Math.abs(ratioSum - 1) > 1e-3) normOffenders.push(`${id}(${ratioSum.toFixed(6)})`);
}
check(
  `every bandDb has exactly ${bandCount} entries`,
  widthOffenders.length === 0,
  widthOffenders.length ? short(widthOffenders) : `${entries.length} genres`
);
check("every bandDb value is finite", finiteOffenders.length === 0, short(finiteOffenders));
check(
  `every bandDb value is inside [${BAND_DB_MIN}, ${TIMBRE_THRESHOLDS.bandDbMaxDb}] dB`,
  windowOffenders.length === 0,
  windowOffenders.length ? short(windowOffenders) : `lowest measured band ${lowestBandDb.toFixed(2)} dB`
);
check(
  `no bandDb vector is flat (spread ≥ ${TIMBRE_THRESHOLDS.bandShapeSpreadMinDb} dB)`,
  flatOffenders.length === 0,
  short(flatOffenders)
);
check("every bandDb vector is a normalised shape (linear ratios sum to 1)", normOffenders.length === 0, short(normOffenders));
const lowerHz = report.bandCentresHz?.[0] ?? expectedCentres[0];
const upperHz = report.bandCentresHz?.[bandCount - 1] ?? expectedCentres[bandCount - 1];
const centroidTol = TIMBRE_THRESHOLDS.centroidToleranceRatio;
const centroidOffenders = entries
  .filter(
    ([, g]) =>
      !Number.isFinite(g.centroidHz) ||
      g.centroidHz < lowerHz * (1 - centroidTol) ||
      g.centroidHz > upperHz * (1 + centroidTol)
  )
  .map(([id, g]) => `${id}(${g.centroidHz})`);
check(
  `every centroidHz is inside the band-centre hull [${lowerHz}, ${upperHz}] Hz`,
  centroidOffenders.length === 0,
  short(centroidOffenders)
);
const corrTol = TIMBRE_THRESHOLDS.correlationTolerance;
const corrOffenders = entries
  .filter(([, g]) => !Number.isFinite(g.correlation) || g.correlation < -1 - corrTol || g.correlation > 1 + corrTol)
  .map(([id, g]) => `${id}(${g.correlation})`);
check("every correlation is within [-1, 1]", corrOffenders.length === 0, short(corrOffenders));
const rolloffOffenders = entries
  .filter(
    ([, g]) =>
      !Number.isInteger(g.rolloffBand) || g.rolloffBand < 0 || g.rolloffBand > bandCount - 1
  )
  .map(([id, g]) => `${id}(${g.rolloffBand})`);
check(
  `every rolloffBand is an integer in [0, ${bandCount - 1}]`,
  rolloffOffenders.length === 0,
  short(rolloffOffenders)
);
const rmsOffenders = entries
  .filter(
    ([, g]) =>
      !Number.isFinite(g.rmsDb) ||
      g.rmsDb >= TIMBRE_THRESHOLDS.rmsDbMax ||
      g.rmsDb <= TIMBRE_THRESHOLDS.rmsDbFloorDb
  )
  .map(([id, g]) => `${id}(${g.rmsDb})`);
check(
  `every rmsDb is finite and between ${TIMBRE_THRESHOLDS.rmsDbFloorDb} and ${TIMBRE_THRESHOLDS.rmsDbMax} dBFS`,
  rmsOffenders.length === 0,
  short(rmsOffenders)
);
const shapes = entries
  .filter(([, g]) => Array.isArray(g.bandDb))
  .map(([id, g]) => ({ id, bandDb: g.bandDb }));
const distinct = new Set(shapes.map((s) => distinctShapeKey(s.bandDb)));
let closestPair = null;
let pairDistanceSum = 0;
let pairCount = 0;
for (let i = 0; i < shapes.length; i++) {
  for (let j = i + 1; j < shapes.length; j++) {
    const distance = bandShapeDistance(shapes[i].bandDb, shapes[j].bandDb);
    pairDistanceSum += distance;
    pairCount++;
    if (!closestPair || distance < closestPair.distance) {
      closestPair = { a: shapes[i].id, b: shapes[j].id, distance };
    }
  }
}
check(
  `at least ${MIN_DISTINCT} distinct fingerprints`,
  distinct.size >= MIN_DISTINCT,
  `${distinct.size}/${shapes.length} distinct at 0.01 dB`
);
check(
  `closest genre pair is above the ${CLOSEST_FLOOR_DB} dB floor`,
  Boolean(closestPair) && closestPair.distance >= CLOSEST_FLOOR_DB,
  closestPair
    ? `${closestPair.a} ↔ ${closestPair.b} = ${closestPair.distance.toFixed(4)} dB`
    : "no pairs to compare"
);
const CALIBRATED_CLOSEST_PAIR = ["dub-techno", "microhouse"];
check(
  "the closest pair is still the one the floor was calibrated against",
  Boolean(closestPair) &&
    CALIBRATED_CLOSEST_PAIR.includes(closestPair.a) &&
    CALIBRATED_CLOSEST_PAIR.includes(closestPair.b),
  closestPair ? `${closestPair.a} ↔ ${closestPair.b}` : "no pairs to compare"
);
const meanPairDistance = pairCount > 0 ? pairDistanceSum / pairCount : 0;
const reported = report.distinctness;
const reportedClosest = reported?.closestPair;
check(
  `${rel} distinctness block matches this offline recomputation`,
  Boolean(reported) &&
    reported.distinctFingerprints === distinct.size &&
    reported.pairCount === pairCount &&
    Math.abs((reported.meanPairDistance ?? -1) - meanPairDistance) <= 5e-4 &&
    Boolean(reportedClosest) &&
    reportedClosest.a === closestPair?.a &&
    reportedClosest.b === closestPair?.b &&
    Math.abs(reportedClosest.distance - (closestPair?.distance ?? -1)) <= 5e-4,
  `report ${reported?.distinctFingerprints} distinct / closest ` +
    `${reportedClosest ? `${reportedClosest.distance.toFixed(4)} dB` : "n/a"}; ` +
    `recomputed ${distinct.size} / ${closestPair ? closestPair.distance.toFixed(4) : "n/a"} dB`
);
const insertEntries = readInsertEntries(ROOT);
const insertSourcesNow = insertSourceReport(ROOT);
const insertSourcesThen = report.insertSources;
if (!insertSourcesThen?.files?.length) {
  problems.push(
    `${rel} carries no insertSources digest — re-run node scripts/measure_genre_timbre.mjs ` +
      `so the insert defaults can be reconciled`
  );
} else {
  const changedFiles = insertSourcesNow.files
    .filter((f, i) => f.sha256 !== insertSourcesThen.files[i]?.sha256)
    .map((f) => f.path);
  const listChanged =
    insertSourcesNow.files.length !== insertSourcesThen.files.length ||
    insertSourcesNow.files.some((f, i) => f.path !== insertSourcesThen.files[i]?.path);
  check(
    "the insert-default sources are unchanged since the baseline was recorded",
    insertSourcesNow.digest === insertSourcesThen.digest && !listChanged,
    changedFiles.length || listChanged
      ? `changed: ${changedFiles.join(", ") || "(file list)"} — re-run: node scripts/measure_genre_timbre.mjs`
      : `${insertSourcesNow.files.map((f) => f.path).join(" + ")} digest match`
  );
}
const patchDrift = [];
const digestShapeOffenders = [];
for (const [id, g] of entries) {
  const current = insertEntries.get(id);
  if (!current) patchDrift.push(`${id}(no entry)`);
  else if (current.digest !== g.rolePatchDigest) patchDrift.push(id);
  if (!/^[0-9a-f]{16}$/.test(g.roleChainDigest || "") || !/^[0-9a-f]{16}$/.test(g.instrumentDigest || "")) {
    digestShapeOffenders.push(id);
  }
}
check(
  "every genre's insert patch matches the source it was recorded from",
  patchDrift.length === 0,
  patchDrift.length
    ? `${short(patchDrift)} — re-run: node scripts/measure_genre_timbre.mjs`
    : `${entries.length} GENRE_INSERT entries (+ referenced named patches) match`
);
check("every genre carries 16-hex roleChainDigest and instrumentDigest values", digestShapeOffenders.length === 0, short(digestShapeOffenders));
const sourceInstruments = readGenreInstruments(ROOT);
const instrumentDrift = [];
const instrumentDigestDrift = [];
for (const [id, g] of entries) {
  const current = sourceInstruments.get(id);
  if (!current || JSON.stringify(current) !== JSON.stringify(g.instruments)) {
    instrumentDrift.push(id);
  }
  if (g.instrumentDigest !== shortDigest(JSON.stringify(g.instruments ?? []))) {
    instrumentDigestDrift.push(id);
  }
}
check(
  "every genre's declared instruments match the genre data",
  instrumentDrift.length === 0,
  instrumentDrift.length
    ? `${short(instrumentDrift)} — re-run: node scripts/measure_genre_timbre.mjs`
    : `${entries.length} genre instrument lists match`
);
check("every instrumentDigest is the digest of its own stored instrument list", instrumentDigestDrift.length === 0, short(instrumentDigestDrift));
const instrumentSourcesNow = instrumentSourceReport(ROOT);
if (report.instrumentSources?.digest === instrumentSourcesNow.digest) {
  note("src/data/genres/** is byte-identical to the baseline recording");
} else {
  note(
    "src/data/genres/** changed since the baseline was recorded; the instrument-list check " +
      "above is gated, but a non-instrument render edit (steps/pitch/velocity/mix) is NOT — " +
      "re-run node scripts/measure_genre_timbre.mjs if any such edit landed"
  );
}
if (report.thresholds && JSON.stringify(report.thresholds) !== JSON.stringify(TIMBRE_THRESHOLDS)) {
  note(
    `${rel} was recorded with different thresholds than scripts/timbreSource.mjs now declares — ` +
      "re-run node scripts/measure_genre_timbre.mjs if the calibration changed on purpose"
  );
} else {
  note(`${rel} thresholds match the committed calibration in scripts/timbreSource.mjs`);
}
console.log("===============================================================");
console.log("  🎚️  GENRE TIMBRE SPREAD GATE (V-10)");
console.log("===============================================================");
for (const line of oks) console.log(`✅ ${line}`);
if (problems.length > 0) {
  console.log("");
  for (const line of problems) console.error(`❌ ${line}`);
  console.error(
    `\n❌ ${problems.length} timbre-fingerprint problem(s). If the timbre really changed on purpose, ` +
      `re-run node scripts/measure_genre_timbre.mjs and commit the new baseline with a note saying why.`
  );
  process.exit(1);
}
console.log(`\n✅ The 159 genres carry distinct, well-formed timbre fingerprints.`);
