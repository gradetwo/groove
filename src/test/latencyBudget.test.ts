import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
const SAMPLE = "src/test/fixtures/latencySample.json";
const run = (file: string) =>
  spawnSync("node", ["scripts/check_latency_budget.mjs", "--from", file], { encoding: "utf8" });
describe("latency budget gate", () => {
  it("passes a real sample", () => {
    const r = run(SAMPLE);
    expect(r.stdout + r.stderr).toContain("inside its budget");
    expect(r.status).toBe(0);
  });
  it("fails a sample whose timbre switch got slower", () => {
    const payload = JSON.parse(readFileSync(SAMPLE, "utf8"));
    const row = payload.results.find((x: { label: string }) => x.label.startsWith("timbre →"));
    expect(row).toBeDefined();
    row.latencyMs = 4000;
    const dir = mkdtempSync(join(tmpdir(), "latency-"));
    const file = join(dir, "slow.json");
    writeFileSync(file, JSON.stringify(payload));
    const r = run(file);
    expect(r.status).not.toBe(0);
    expect(r.stdout + r.stderr).toContain("breach");
  });
  it("fails a sample with a long task where there should be none", () => {
    const payload = JSON.parse(readFileSync(SAMPLE, "utf8"));
    const row = payload.results.find((x: { label: string }) => x.label === "GS-1 on");
    row.longTasks = 1;
    row.worstTaskMs = 80;
    const dir = mkdtempSync(join(tmpdir(), "latency-"));
    const file = join(dir, "task.json");
    writeFileSync(file, JSON.stringify(payload));
    const r = run(file);
    expect(r.status).not.toBe(0);
  });
});
