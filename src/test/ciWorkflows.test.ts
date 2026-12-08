import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { load as parseYaml } from "js-yaml";
import path from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");
const workflow = read(".github/workflows/ci.yml");
const pkg = JSON.parse(read("package.json")) as { scripts?: Record<string, string> };
function jobBlock(name: string): string {
  const lines = workflow.split("\n");
  const start = lines.findIndex((line) => line === `  ${name}:`);
  if (start === -1) return "";
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => /^ {2}\S/.test(line));
  return (end === -1 ? rest : rest.slice(0, end)).join("\n");
}
describe("CI · every target runs on every push", () => {
  const e2e = jobBlock("e2e");
  it("runs the full three-engine desktop matrix, not the shorter profile", () => {
    expect(e2e, "the CI e2e job should run every target").toContain("npm run test:e2e:all");
    expect(e2e, "the CI e2e job must not fall back to the desktop-only profile").not.toMatch(/npm run test:e2e(?!:)/);
  });
  it("installs the browsers that matrix needs", () => {
    expect(e2e).toMatch(/playwright install --with-deps chromium firefox webkit/);
  });
  it("builds before it serves the matrix", () => {
    const build = e2e.indexOf("npm run build");
    const matrix = e2e.indexOf("npm run test:e2e:all");
    expect(build, "the job should build").toBeGreaterThan(-1);
    expect(build, "the build must come before the matrix (it serves dist/)").toBeLessThan(matrix);
  });
  it("bounds a hung E2E target in minutes, not in GitHub's six-hour default", () => {
    expect(jobBlock("e2e")).toContain("timeout-minutes: 45");
    expect(jobBlock("nightly")).toContain("timeout-minutes: 90");
    expect(jobBlock("nightly").match(/^\s+timeout-minutes:/gm)).toHaveLength(1);
    const matrix = read("scripts/test_matrix.js");
    expect(matrix).toContain("E2E_TARGET_TIMEOUT_MS");
    expect(matrix).toContain("target hung: killed after");
    expect(matrix).toContain("spawnSync(process.execPath");
  });
  it("every workflow file is valid YAML, with no duplicated keys", () => {
    for (const file of ["ci.yml", "manual-verify.yml"]) {
      const parsed = parseYaml(read(`.github/workflows/${file}`)) as { jobs?: Record<string, unknown> };
      expect(Object.keys(parsed.jobs ?? {}).length, `${file} has jobs`).toBeGreaterThan(0);
    }
    expect(() => parseYaml("jobs:\n  a:\n    timeout-minutes: 1\n    timeout-minutes: 2\n")).toThrow();
  });
  it("uploads the test results, so a red run can be read instead of re-run", () => {
    expect(jobBlock("validate")).toContain("CI_JUNIT=test-results/junit.xml");
    expect(jobBlock("validate")).toContain("name: test-results");
    expect(jobBlock("validate")).toMatch(/if: always\(\)\n\s+uses: actions\/upload-artifact@v5/);
  });
  it("installs Chromium for every manual-verify scope, because `audio` drives one", () => {
    const manual = read(".github/workflows/manual-verify.yml");
    expect(manual).toMatch(/- name: Install Playwright Chromium\n\s+run: npx playwright install --with-deps chromium/);
    expect(manual).not.toContain("if: inputs.scope != 'audio'\n        run: npx playwright install");
  });
  it("runs the loudness trim gate on every push, because it needs no browser", () => {
    expect(jobBlock("validate")).toContain("npm run check:loudness");
  });
  it("runs the arrangement DOM probe on the desktop leg, against the same build", () => {
    expect(e2e, "the e2e job must run probe:arrangement-undo").toContain("npm run probe:arrangement-undo");
    expect(e2e.indexOf("npm run build")).toBeLessThan(e2e.indexOf("npm run probe:arrangement-undo"));
    expect(e2e).toMatch(/if: matrix\.leg == 'Desktop browsers'\n\s+run: \|/);
  });
});
describe("CI · the manual verify workflow is wired, not decorative", () => {
  const manual = read(".github/workflows/manual-verify.yml");
  it("can be triggered by hand, with a scope and a target filter", () => {
    expect(manual, "a workflow_dispatch trigger").toMatch(/^on:\s*$/m);
    expect(manual).toMatch(/^ {2}workflow_dispatch:\s*$/m);
    expect(manual, "a scope input").toContain("scope:");
    expect(manual, "a profile input").toContain("profile:");
    expect(manual, "a target filter input").toContain("only:");
    expect(manual).toContain("E2E_PROFILE:");
    expect(manual).toContain("E2E_ONLY:");
  });
  it("builds before the probe that reads dist/", () => {
    const build = manual.indexOf("- name: Build\n        if: inputs.scope == 'skins'");
    expect(build, "a build step for the probe scope").toBeGreaterThan(-1);
    const skins = manual.indexOf("npm run probe:skins:full");
    expect(build, "the build must come before probe:skins").toBeLessThan(skins);
  });
  it("offers the loudness trim re-record as a scope, and never lets it commit a baseline", () => {
    expect(manual).toMatch(/\n {10}- trim\n/);
    expect(manual).toContain("npm run record:loudness -- --out=loudness-report/");
    expect(manual, "the run must not write the committed baseline").not.toContain("record:loudness -- --out=scripts/");
    expect(manual).toMatch(/name: loudness-report/);
  });
  it("installs the browsers the matrix needs and uploads both artifacts", () => {
    expect(manual).toMatch(/playwright install --with-deps chromium\n/);
    expect(manual).toMatch(/playwright install --with-deps firefox webkit/);
    expect(manual).toMatch(/if: inputs\.scope == 'e2e' \|\| inputs\.scope == 'verify' \|\| inputs\.scope == 'all'/);
    const uploads = manual.match(/uses: actions\/upload-artifact@/g) ?? [];
    expect(uploads.length, "e2e + coverage artifacts").toBeGreaterThanOrEqual(2);
    expect(manual).toContain("path: e2e-out/");
    expect(manual).toContain('"$GITHUB_STEP_SUMMARY"');
  });
  it("references only npm scripts that exist", () => {
    const referenced = [...manual.matchAll(/npm run ([a-z0-9:_-]+)/gi)].map((m) => m[1]);
    expect(referenced.length, "scripts referenced by the manual workflow").toBeGreaterThanOrEqual(4);
    for (const script of referenced) {
      expect(Object.keys(pkg.scripts ?? {}), `package.json must define "${script}"`).toContain(script);
    }
  });
});
describe("CI · the nightly job is wired, not decorative", () => {
  it("keeps a schedule trigger with a real cron expression", () => {
    expect(workflow).toMatch(/^on:\s*$/m);
    expect(workflow, "a `schedule:` trigger").toMatch(/^ {2}schedule:\s*$/m);
    const crons = [...workflow.matchAll(/^\s*-\s*cron:\s*"([^"]+)"/gm)].map((m) => m[1]);
    expect(crons.length, "one cron entry").toBeGreaterThanOrEqual(1);
    for (const cron of crons) {
      expect(cron.trim().split(/\s+/), `cron "${cron}"`).toHaveLength(5);
    }
  });
  it("declares the nightly job and runs it only for schedule/dispatch", () => {
    const nightly = jobBlock("nightly");
    expect(nightly, "a `nightly` job").not.toBe("");
    expect(nightly).toMatch(/if:\s*github\.event_name == 'schedule'/);
    expect(nightly).toMatch(/github\.event_name == 'workflow_dispatch'/);
    expect(jobBlock("validate")).toMatch(/if:\s*github\.event_name != 'schedule'/);
    expect(jobBlock("e2e")).toMatch(/if:\s*github\.event_name != 'schedule'/);
  });
  it("runs the checks that justify a separate nightly slot", () => {
    const nightly = jobBlock("nightly");
    for (const script of ["test:coverage", "build", "check:loudness:fresh", "test:e2e:all", "perf:check"]) {
      expect(nightly, `nightly runs ${script}`).toContain(`npm run ${script}`);
    }
    const artifacts = [...nightly.matchAll(/uses:\s*actions\/upload-artifact@v(\d+)/g)].map((m) => Number(m[1]));
    expect(artifacts.length, "coverage + e2e artifacts").toBeGreaterThanOrEqual(2);
    expect((nightly.match(/if:\s*always\(\)/g) ?? []).length).toBeGreaterThanOrEqual(2);
  });
  it("installs the browsers the full matrix needs", () => {
    const nightly = jobBlock("nightly");
    expect(nightly).toMatch(/playwright install --with-deps chromium firefox webkit/);
  });
  it("references only npm scripts that exist", () => {
    const referenced = [...new Set([...workflow.matchAll(/npm run ([\w:.-]+)/g)].map((m) => m[1]))];
    expect(referenced.length, "scripts referenced by the workflow").toBeGreaterThanOrEqual(10);
    for (const script of referenced) {
      expect(Object.keys(pkg.scripts ?? {}), `package.json must define "${script}"`).toContain(script);
    }
  });
});
describe("CI · the groove gate is sharded across runners, and judged once", () => {
  const shards = jobBlock("groove-shards");
  const gate = jobBlock("groove-gate");
  it("declares both halves, on the same schedule as the other heavy checks", () => {
    expect(shards, "a `groove-shards` job").not.toBe("");
    expect(gate, "a `groove-gate` job").not.toBe("");
    for (const [name, block] of [["groove-shards", shards], ["groove-gate", gate]] as const) {
      expect(block, `${name} runs on schedule`).toMatch(/github\.event_name == 'schedule'/);
      expect(block, `${name} runs on dispatch`).toMatch(/github\.event_name == 'workflow_dispatch'/);
    }
  });
  it("runs one shard per runner rather than N shards inside one job", () => {
    expect(shards).toMatch(/matrix:\s*\n\s+shard: \[1, 2, 3, 4\]/);
    expect(shards).toContain("--shard=${{ matrix.shard }}/4");
    expect(shards).not.toContain("--shards=");
    expect(shards).toMatch(/fail-fast: false/);
  });
  it("keeps the judgement in the aggregator, not in every shard", () => {
    expect(shards).toContain("--rows-out=");
    expect(gate).toContain("--merge-dir=");
    expect(gate).toMatch(/needs: groove-shards/);
    expect(gate).toMatch(/if: always\(\)/);
  });
  it("carries the rows between them as artifacts, and stops if one never arrived", () => {
    expect(shards).toMatch(/uses: actions\/upload-artifact@v5/);
    expect(gate).toMatch(/uses: actions\/download-artifact@v5/);
    expect(gate).toMatch(/pattern: groove-rows-\*/);
    expect(gate).toMatch(/merge-multiple: true/);
  });
  it("leaves the serial gate out of the nightly job, so it cannot run twice", () => {
    expect(jobBlock("nightly")).not.toMatch(/npm run check:groove\b(?!\s*--)/);
  });
});
