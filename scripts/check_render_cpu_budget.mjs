import { spawnSync } from "node:child_process";
export const MAX_PERCENT = 125;
export function parseRenderCpu(text) {
  const rows = [];
  for (const m of text.matchAll(/^\s*(\S[\w-]*)\s+wall\s+([\d.]+)\s*s,\s*process CPU\s+([\d.]+)\s*s\s*⇒\s*(\d+)%\s*of one core/gm)) {
    rows.push({ scenario: m[1], wallSec: Number(m[2]), cpuSec: Number(m[3]), percent: Number(m[4]) });
  }
  return rows;
}
export function judge(rows, maxPercent = MAX_PERCENT) {
  const over = rows.filter((r) => r.percent > maxPercent).map((r) => `${r.scenario} ${r.percent}%`);
  return { rows, worst: rows.reduce((m, r) => Math.max(m, r.percent), 0), over, ok: rows.length > 0 && over.length === 0 };
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const run = spawnSync("node", ["scripts/profile_offline_render.mjs", "--bars=1", "--runs=2", "--mode=cpu"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  const text = `${run.stdout ?? ""}${run.stderr ?? ""}`;
  const verdict = judge(parseRenderCpu(text));
  console.log(JSON.stringify(verdict, null, 2));
  if (!verdict.ok) {
    console.error("❌ a scenario is over the CPU ceiling");
    process.exit(1);
  }
  console.log("✅ every scenario is inside the CPU ceiling");
}
