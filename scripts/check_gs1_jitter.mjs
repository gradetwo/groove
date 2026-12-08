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
const reportPath = path.resolve(ROOT, argValue("--report", "scripts/gs1.jitter.baseline.json"));
const MAX_LAST_MOMENT_SPREAD_MS = Number(argValue("--max-spread", "60"));
const EXPECTED_LOOKAHEAD_MS = Number(argValue("--lookahead", "200"));
const LOOKAHEAD_AGREEMENT = 0.8;
const problems = [];
const oks = [];
const check = (label, ok, detail) =>
  (ok ? oks.push(`${label}${detail ? ` — ${detail}` : ""}`) : problems.push(`${label}${detail ? ` — ${detail}` : ""}`));
if (!fs.existsSync(reportPath)) {
  console.error(`❌ E7 jitter report not found: ${path.relative(ROOT, reportPath)}`);
  console.error("   run: node scripts/measure_gs1_jitter.mjs");
  process.exit(1);
}
const report = JSON.parse(fs.readFileSync(reportPath, "utf8"));
const rel = path.relative(ROOT, reportPath);
const results = report.results ?? {};
check(`${rel} is a full run`, report.subset === false, `subset=${report.subset}`);
check(
  `${rel} records the onset resolution`,
  Number.isFinite(report.onsetResolutionMs) && report.onsetResolutionMs > 0,
  `${report.onsetResolutionMs?.toFixed?.(2)} ms per block`
);
check(
  `${rel} measured the same lookahead the engine uses`,
  Math.abs(Number(report.lookaheadMs) - EXPECTED_LOOKAHEAD_MS) < 1,
  `report ${report.lookaheadMs} ms vs engine ${EXPECTED_LOOKAHEAD_MS} ms`
);
for (const strategy of ["schedule-ahead", "last-moment", "last-moment-loaded"]) {
  const entry = results[strategy];
  check(`${strategy}: measured at least ${report.trials} trials`, entry?.summary?.trials >= report.trials, `${entry?.summary?.trials}`);
  check(
    `${strategy}: every trial produced an onset`,
    entry?.summary?.detected === entry?.summary?.trials,
    `${entry?.summary?.detected}/${entry?.summary?.trials}`
  );
}
const ahead = results["schedule-ahead"]?.summary;
if (ahead) {
  check(
    "schedule-ahead lands early by roughly the lookahead (the §5.9 mechanism)",
    Number.isFinite(ahead.medianErrorMs) &&
      Math.abs(ahead.medianErrorMs) >= EXPECTED_LOOKAHEAD_MS * LOOKAHEAD_AGREEMENT &&
      ahead.medianErrorMs < 0,
    `median ${ahead.medianErrorMs.toFixed(1)} ms`
  );
}
const lastMoment = results["last-moment"]?.summary;
let spreadMs = null;
if (lastMoment) {
  spreadMs = lastMoment.maxErrorMs - lastMoment.minErrorMs;
  check(
    `last-moment spread is inside ${MAX_LAST_MOMENT_SPREAD_MS} ms`,
    Number.isFinite(spreadMs) && spreadMs <= MAX_LAST_MOMENT_SPREAD_MS,
    `${spreadMs.toFixed(1)} ms (${lastMoment.minErrorMs.toFixed(1)}…${lastMoment.maxErrorMs.toFixed(1)} ms)`
  );
  check(
    "the last-moment workaround is measurably not sample-accurate",
    Number.isFinite(spreadMs) && spreadMs > report.onsetResolutionMs,
    `spread ${spreadMs.toFixed(1)} ms vs ${report.onsetResolutionMs.toFixed(2)} ms onset resolution`
  );
}
console.log("===============================================================");
console.log("  🎹 GS-1 LIVE TIMING JITTER GATE (E7)");
console.log("===============================================================");
for (const line of oks) console.log(`✅ ${line}`);
for (const line of problems) console.log(`❌ ${line}`);
console.log("");
if (problems.length > 0) {
  console.log(`❌ ${problems.length} problem(s) with the E7 timing evidence.`);
  process.exit(1);
}
console.log("✅ The E7 timing evidence is sound.");
const loaded = results["last-moment-loaded"]?.summary;
const loadedSpread = loaded ? loaded.maxErrorMs - loaded.minErrorMs : NaN;
console.log(
  `   schedule-ahead median ${ahead.medianErrorMs.toFixed(1)} ms (early) · last-moment spread ${spreadMs.toFixed(1)} ms (idle) / ${loadedSpread.toFixed(1)} ms (main thread blocked ${report.mainThreadLoad?.dutyMs}/${report.mainThreadLoad?.periodMs} ms) over ${lastMoment.trials} trials`
);
