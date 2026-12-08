#!/usr/bin/env node
import { spawnSync } from "node:child_process";
const argv = process.argv.slice(2);
const genre = (argv.find((a) => a.startsWith("--genre=")) ?? "--genre=chicago-house").split("=")[1];
const counts = ((argv.find((a) => a.startsWith("--lanes=")) ?? "--lanes=1,4,16,64").split("=")[1] ?? "")
  .split(",")
  .map((value) => Number(value.trim()))
  .filter((value) => Number.isFinite(value) && value > 0);
const asJson = argv.includes("--json");
const timeoutMs = Number((argv.find((a) => a.startsWith("--timeout=")) ?? "--timeout=180000").split("=")[1]);
const points = [];
const failures = [];
for (const lanes of counts) {
  process.stdout.write(`  ${String(lanes).padStart(3)} lane(s) … `);
  const result = spawnSync(
    process.execPath,
    ["scripts/probe_arrangement_audio.mjs", `--genre=${genre}`, "--only=lane", `--lanes=${lanes}`, "--json"],
    { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"], timeout: timeoutMs }
  );
  const timedOut = result.signal !== null || result.error?.code === "ETIMEDOUT";
  let point;
  for (const candidate of (result.stdout ?? "").split("\n")) {
    const announced = candidate.match(/LANE_CURVE (\{.*\})\s*$/);
    if (!announced) continue;
    try {
      const parsed = JSON.parse(announced[1]);
      if (parsed?.lanes === lanes) point = parsed;
    } catch {
      // A truncated line means the browser died mid-write; the next count is unaffected, and a summary fallback may still be there.
    }
  }
  if (!point) {
    const line = (result.stdout ?? "").split("\n").find((candidate) => candidate.trim().startsWith("{"));
    try {
      const parsed = JSON.parse(line ?? "");
      point = parsed?.renderLaneCurve?.points?.[0];
    } catch {
      point = undefined;
    }
  }
  if (!point) {
    failures.push(lanes);
    console.log(
      timedOut
        ? `could not be measured (no result within ${Math.round(timeoutMs / 1000)}s — the probe is left behind by this limit)`
        : "could not be measured (the browser process did not finish the render)"
    );
    continue;
  }
  points.push(point);
  console.log(`${point.seconds}s${point.peakHeapMB === undefined ? "" : ` · peak heap sampled ${point.peakHeapMB} MB`}`);
}
if (asJson) {
  console.log(JSON.stringify({ genre, points, failures }, null, 2));
  process.exit(failures.length === counts.length ? 1 : 0);
}
console.log("");
for (const point of points) {
  console.log(`  ${String(point.lanes).padStart(3)} lane(s)  ${String(point.seconds).padStart(8)}s  ${String(point.frames).padStart(9)} frames${point.peakHeapMB === undefined ? "" : `  peak heap sampled ${point.peakHeapMB} MB`}`);
}
if (failures.length > 0) console.log(`  not measured: ${failures.join(", ")} lane(s)`);
console.log("  time is wall clock inside the browser; peak heap is sampled every 10ms, Chromium-only, and page-wide rather than the render alone");
process.exit(failures.length === counts.length ? 1 : 0);
