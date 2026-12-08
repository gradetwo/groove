#!/usr/bin/env node
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
const ROOT = process.cwd();
const JSON_OUT = process.argv.includes("--json");
function value(name, fallback) {
  const argv = process.argv.slice(2);
  const inline = argv.find((arg) => arg.startsWith(`${name}=`));
  if (inline) return inline.slice(name.length + 1);
  const index = argv.indexOf(name);
  return index !== -1 && argv[index + 1] ? argv[index + 1] : fallback;
}
const SAMPLE = [
  "chicago-house", // Electronic — the app's reference genre
  "detroit-techno", // Electronic — a cut tail
  "minimal-techno", // Electronic — long, sparse
  "liquid-dnb", // Electronic — fast breakbeat
  "ambient", // Electronic — the genre with a single velocity library-wide
  "reggaeton", // Latin/World — named in the report
  "afrobeat", // Latin/World — percussion-led
  "chicago-blues", // Jazz/Blues — named in the report
  "boom-bap", // Hip Hop — swung by tradition
  "trap-rap", // Hip Hop — modern half-time
  "disco", // Pop/R&B — groove-driven
  "synthwave", // Pop/R&B (synth) — steady, quantised
];
const BUDGET = { flatTracks: 0, thinDynamics: 0, weakDuck: 0, duckErasedInMaster: 0, narrowStereo: 7, sideTooHot: 0, flatStabs: 2, thinMids: 11, staticHarmony: 0, cutTail: 3 };
const CLAIMS = {
  flatStabs: {
    label: "per-note variation lost in the voice (nudge does not separate from its control)",
    worse: (count, budget) => count > budget,
  },
  flatTracks: {
    label: "flat velocities (≥4 of 8 tracks with one velocity)",
    worse: (count, budget) => count > budget,
  },
  thinDynamics: {
    label: "flat dynamics (a snare/hat lane spread below 15 MIDI steps)",
    worse: (count, budget) => count > budget,
  },
  duckErasedInMaster: {
    label: "duck lost in the mastering chain (sidechain ≥3 dB, file <1.5 dB)",
    worse: (count, budget) => count > budget,
  },
  weakDuck: { label: "inaudible sidechain (dip shallower than 3 dB)", worse: (count, budget) => count > budget },
  sideTooHot: {
    label: "mono-unsafe width (side above −8 dB)",
    worse: (count, budget) => count > budget,
  },
  narrowStereo: { label: "near-mono (channel correlation above 0.98)", worse: (count, budget) => count > budget },
  thinMids: { label: "thin mids (200 Hz–2 kHz share below the −6 dB the plan set, which measurement showed is aspirational)", worse: (count, budget) => count > budget },
  staticHarmony: { label: "static harmony (one chord for the loop)", worse: (count, budget) => count > budget },
  cutTail: {
    label: "cut tail (last 50 ms above −60 dBFS)",
    worse: (count, budget) => count > budget,
  },
};
function analyseIds(ids, port) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [
        path.join(ROOT, "scripts", "analyze_export_audio.mjs"),
        `--only=${ids.join(",")}`,
        "--stem-tracks=kick,bass,chords,lead",
        `--port=${port}`,
        "--json",
      ],
      { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"] }
    );
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });
    child.on("exit", (code) => {
      if (code !== 0) {
        reject(
          new Error(
            `analyze_export_audio.mjs (${ids.join(",")}) exited ${code}:\n${stderr.slice(-800)}`
          )
        );
        return;
      }
      try {
        resolve(JSON.parse(stdout).rows ?? []);
      } catch (error) {
        reject(new Error(`could not parse the analyser's JSON: ${String(error)}\n${stdout.slice(0, 400)}`));
      }
    });
  });
}
async function runShard(spec, rowsOut) {
  const match = /^(\d+)\/(\d+)$/.exec(String(spec));
  if (!match) throw new Error(`--shard must be i/n (e.g. 2/4); got "${spec}"`);
  const index = Number(match[1]);
  const total = Number(match[2]);
  const slices = partitionSample(SAMPLE, total);
  if (index < 1 || index > slices.length) {
    throw new Error(`--shard ${spec}: there is no shard ${index} of ${total}`);
  }
  const ids = slices[index - 1];
  const started = Date.now();
  const rows = await analyseIds(ids, Number(value("--port", "5321")) || 5321);
  const failed = rows.filter((row) => row.error);
  const payload = { shard: index, of: total, ids, rows };
  if (rowsOut) {
    fs.mkdirSync(path.dirname(path.resolve(ROOT, rowsOut)), { recursive: true });
    fs.writeFileSync(path.resolve(ROOT, rowsOut), JSON.stringify(payload, null, 2));
  } else {
    console.log(JSON.stringify(payload, null, 2));
  }
  console.log(
    `   shard ${index}/${total}: ${rows.length - failed.length}/${ids.length} rendered in ` +
      `${Math.round((Date.now() - started) / 1000)}s${rowsOut ? ` → ${rowsOut}` : ""}`
  );
  if (failed.length !== 0 || rows.length !== ids.length) {
    console.error(`\n❌ shard ${index}/${total} is incomplete, so the aggregate it feeds would be too:`);
    for (const row of failed.slice(0, 4)) console.error(`   · ${row.id}: ${row.error}`);
    for (const id of ids.filter((id) => !rows.some((row) => row.id === id))) {
      console.error(`   · ${id}: the analyser returned no row at all`);
    }
    process.exit(1);
  }
  process.exit(0);
}
function mergeShardRows(dir) {
  const absolute = path.resolve(ROOT, dir);
  if (!fs.existsSync(absolute)) throw new Error(`--merge-dir ${dir} does not exist`);
  const files = fs.readdirSync(absolute).filter((name) => name.endsWith(".json")).sort();
  if (!files.length) throw new Error(`--merge-dir ${dir} has no .json row files`);
  const byId = new Map();
  const problems = [];
  for (const file of files) {
    let payload;
    try {
      payload = JSON.parse(fs.readFileSync(path.join(absolute, file), "utf8"));
    } catch (error) {
      problems.push(`${file}: not JSON (${String(error).slice(0, 80)})`);
      continue;
    }
    for (const row of payload.rows ?? []) {
      if (byId.has(row.id)) problems.push(`${row.id} appears in more than one shard`);
      byId.set(row.id, row);
    }
  }
  const missing = SAMPLE.filter((id) => !byId.has(id));
  const extra = [...byId.keys()].filter((id) => !SAMPLE.includes(id));
  if (missing.length) problems.push(`no shard measured: ${missing.join(", ")}`);
  if (extra.length) problems.push(`measured but not in the sample: ${extra.join(", ")}`);
  if (problems.length) {
    console.error(`\n❌ the shards do not add up to the sample (${files.length} file(s) in ${dir}):`);
    for (const problem of problems) console.error(`   · ${problem}`);
    console.error("\n   A partial aggregate is not a passing aggregate: re-run the missing shard.");
    process.exit(1);
  }
  if (!JSON_OUT) console.log(`   (${files.length} shard file(s), ${byId.size} genres)`);
  return { rows: SAMPLE.map((id) => byId.get(id)) };
}
export function partitionSample(sample, shards) {
  const count = Math.max(1, Math.min(sample.length, Math.floor(shards) || 1));
  const slices = Array.from({ length: count }, () => []);
  sample.forEach((id, index) => slices[index % count].push(id));
  return slices;
}
function analyseShards(shards) {
  const slices = partitionSample(SAMPLE, shards);
  const basePort = Number(value("--port", "5321")) || 5321;
  return Promise.all(
    slices.map((slice, index) =>
      analyseIds(slice, basePort + index).catch((error) => {
        throw new Error(`shard ${index + 1}/${slices.length} (${slice.join(",")}): ${error.message}`);
      })
    )
  );
}
async function analyse() {
  const shards = Number(value("--shards", process.env.GROOVE_SHARDS || "1")) || 1;
  if (shards <= 1) return analyseSerial();
  const started = Date.now();
  const groups = await analyseShards(shards);
  const rows = groups.flat();
  const order = new Map(SAMPLE.map((id, index) => [id, index]));
  rows.sort((a, b) => (order.get(a.id) ?? 99) - (order.get(b.id) ?? 99));
  if (!JSON_OUT) {
    console.log(`   (${groups.length} shards, ${Math.round((Date.now() - started) / 1000)}s wall)`);
  }
  return { rows };
}
function analyseSerial() {
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [
        path.join(ROOT, "scripts", "analyze_export_audio.mjs"),
        `--only=${SAMPLE.join(",")}`,
        "--stem-tracks=kick,bass,chords,lead",
        "--json",
      ],
      { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"] }
    );
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });
    child.on("exit", (code) => {
      if (code !== 0) {
        reject(new Error(`analyze_export_audio.mjs exited ${code}:\n${stderr.slice(-800)}`));
        return;
      }
      try {
        resolve(JSON.parse(stdout));
      } catch (error) {
        reject(new Error(`could not parse the analyser's JSON: ${String(error)}\n${stdout.slice(0, 400)}`));
      }
    });
  });
}
function measureRows(rows) {
  const tally = { flatTracks: 0, thinDynamics: 0, weakDuck: 0, duckErasedInMaster: 0, narrowStereo: 0, sideTooHot: 0, thinMids: 0, flatStabs: 0, staticHarmony: 0, cutTail: 0 };
  const detail = { flatTracks: [], thinDynamics: [], weakDuck: [], duckErasedInMaster: [], narrowStereo: [], sideTooHot: [], thinMids: [], flatStabs: [], staticHarmony: [], cutTail: [] };
  for (const row of rows) {
    if (row.error) continue;
    const velocity = Object.values(row.musical?.velocityByTrack ?? {}).filter(Boolean);
    if (velocity.length && velocity.filter((entry) => entry.distinct <= 1).length >= 4) {
      tally.flatTracks += 1;
      detail.flatTracks.push(`${row.id} (${velocity.filter((e) => e.distinct <= 1).length}/8 flat)`);
    }
    const dynamicsLanes = ["snare", "hihat"]
      .map((id) => ({ id, lane: row.musical?.velocityByTrack?.[id] }))
      .filter((entry) => entry.lane && entry.lane.onsets > 0);
    const thin = dynamicsLanes.filter((entry) => entry.lane.max - entry.lane.min < 15);
    if (thin.length) {
      tally.thinDynamics += 1;
      detail.thinDynamics.push(`${row.id} (${thin.map((e) => `${e.id} ${e.lane.max - e.lane.min}`).join(", ")})`);
    }
    const duck = row.musical?.duck;
    if (duck && duck.duckOnsets > 0 && (duck.duckMedianDb ?? 0) > -3) {
      tally.weakDuck += 1;
      detail.weakDuck.push(`${row.id} (${duck.duckMedianDb} dB dip over ${duck.duckOnsets} onsets)`);
    }
    if (duck && duck.duckOnsets > 0 && (duck.duckMedianDb ?? 0) <= -3 && (duck.duckMasterMedianDb ?? 0) > -1.5) {
      tally.duckErasedInMaster += 1;
      detail.duckErasedInMaster.push(
        `${row.id} (sidechain ${duck.duckMedianDb} dB, file ${duck.duckMasterMedianDb} dB)`
      );
    }
    if (row.correlation > 0.98) {
      tally.narrowStereo += 1;
      detail.narrowStereo.push(`${row.id} (${row.correlation.toFixed(4)})`);
    }
    if (row.sideToMidDb > -8) {
      tally.sideTooHot += 1;
      detail.sideTooHot.push(`${row.id} (${row.sideToMidDb.toFixed(1)} dB)`);
    }
    const stabs = row.musical?.stabVariation;
    if (stabs && Number.isFinite(stabs.ratio) && stabs.ratio < 1.5) {
      tally.flatStabs += 1;
      detail.flatStabs.push(
        `${row.id} (${stabs.lane} ${stabs.distanceDb} dB vs control ${stabs.controlDistanceDb} dB, x${stabs.ratio})`
      );
    }
    if ((row.musical?.midBandShareDb ?? 0) < -6) {
      tally.thinMids += 1;
      detail.thinMids.push(`${row.id} (${row.musical.midBandShareDb.toFixed(1)} dB)`);
    }
    const chords = row.musical?.pitchByTrack?.chords;
    if (chords && chords.distinct <= 1) {
      tally.staticHarmony += 1;
      detail.staticHarmony.push(row.id);
    }
    if (row.tailRmsDb > -60) {
      tally.cutTail += 1;
      detail.cutTail.push(`${row.id} (${row.tailRmsDb.toFixed(1)} dBFS)`);
    }
  }
  return { counts: tally, detail };
}
function judge(rows) {
  const rendered = rows.filter((row) => !row.error);
  const failed = rows.filter((row) => row.error);
  const { counts: measured, detail } = measureRows(rows);
  if (failed.length) {
    console.error(`\n❌ ${failed.length} of ${rows.length} sampled genres did not render, so no claim can be judged:`);
    for (const row of failed.slice(0, 4)) console.error(`   · ${row.id}: ${row.error}`);
    console.error("\n   Fix the render (typically a stale dev server or an edited file mid-run, which hot-reloads the");
    console.error("   measuring page) and re-run; a partial sample is not a passing sample.");
    process.exit(1);
  }
  const failures = [];
  const tighten = [];
  for (const [claim, spec] of Object.entries(CLAIMS)) {
    const budget = BUDGET[claim];
    if (spec.worse(measured[claim], budget)) {
      failures.push(
        `${spec.label}: ${measured[claim]} of ${rendered.length} sampled genres (budget ${budget}) — ${detail[claim].slice(0, 4).join(", ")}`
      );
    } else if (measured[claim] < budget) {
      tighten.push(`${claim} ${measured[claim]} < ${budget}`);
    }
  }
  if (JSON_OUT) {
    console.log(JSON.stringify({ rendered: rendered.length, measured, budget: BUDGET, detail }, null, 2));
  } else {
    console.log("\n🎚️  GROOVE QUALITY GATE\n");
    console.log(`   ${rendered.length}/${rows.length} sampled genres rendered · offline engine, per-track stems\n`);
    console.log("   claim".padEnd(24) + "now".padEnd(8) + "budget".padEnd(9) + "worst offenders");
    for (const [claim, spec] of Object.entries(CLAIMS)) {
      console.log(
        `   ${claim.padEnd(22)}${String(measured[claim]).padEnd(8)}${String(BUDGET[claim]).padEnd(9)}${detail[claim].slice(0, 3).join(", ")}`
      );
      void spec;
    }
    if (tighten.length) console.log(`\n   budget could be tightened: ${tighten.join(", ")}`);
  }
  if (failures.length) {
    console.error("\n❌ groove quality regressed:");
    for (const line of failures) console.error(`   · ${line}`);
    console.error("\n   The plan for each of these is in docs/GROOVE_QUALITY_PLAN.md.");
    process.exit(1);
  }
  if (!JSON_OUT) {
    console.log("\n✅ groove quality holds: no claim above its budget (and the budgets only go down)");
  }
}
const shardSpec = value("--shard", null);
const mergeDir = value("--merge-dir", null);
if (shardSpec) {
  await runShard(shardSpec, value("--rows-out", null));
} else {
  const data = mergeDir ? { rows: mergeShardRows(mergeDir).rows } : await analyse();
  judge(data.rows ?? []);
}
