import { describe, it, expect } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");
const nvmrc = read(".nvmrc").trim();
const pkg = JSON.parse(read("package.json")) as { engines?: { node?: string } };
const workflow = read(".github/workflows/ci.yml");
const npmrc = read(".npmrc");
describe("toolchain · the pinned Node version", () => {
  it("pins a concrete version, and declares the same floor in engines", () => {
    expect(nvmrc).toMatch(/^\d+\.\d+\.\d+$/);
    expect(pkg.engines?.node ?? "").toContain(nvmrc);
  });
  it("pins the floor jsdom itself requires, which is the reason the floor exists", () => {
    const jsdomPkg = path.join(ROOT, "node_modules/jsdom/package.json");
    if (!existsSync(jsdomPkg)) return;
    const jsdomEngines = (JSON.parse(readFileSync(jsdomPkg, "utf8")) as { engines?: { node?: string } })
      .engines?.node;
    expect(jsdomEngines ?? "", "jsdom's own floor").toContain(nvmrc);
  });
  it("makes the install itself refuse an unsupported Node", () => {
    expect(npmrc).toMatch(/^\s*engine-strict\s*=\s*true\s*$/m);
  });
});
describe("toolchain · CI cannot hardcode a different Node", () => {
  it("takes the version from .nvmrc in every job", () => {
    const setups = workflow.match(/node-version-file:\s*"\.nvmrc"/g) ?? [];
    expect(setups.length, "one Setup Node.js step per job").toBeGreaterThanOrEqual(2);
  });
  it("does not also hardcode a node-version anywhere", () => {
    expect(workflow).not.toMatch(/^\s*node-version:/m);
  });
});
describe("toolchain · the action runtime is not the deprecated Node 20", () => {
  const NODE24_FIRST_MAJOR: Record<string, number> = { "actions/checkout": 5, "actions/setup-node": 5, "actions/upload-artifact": 5, "actions/download-artifact": 5 };
  it("uses a Node 24 major for every first-party action", () => {
    const uses = [...workflow.matchAll(/uses:\s*([\w.-]+\/[\w.-]+)@(v?\d+)/g)].map((m) => ({ action: m[1], major: Number(m[2].replace(/^v/, "")) }));
    const judged = uses.filter((u) => NODE24_FIRST_MAJOR[u.action] !== undefined);
    expect(judged.length, "at least the checkout/setup-node pair in each job").toBeGreaterThanOrEqual(2);
    for (const use of judged) {
      expect(
        use.major,
        `${use.action}@v${use.major} targets the deprecated Node 20 action runtime`
      ).toBeGreaterThanOrEqual(NODE24_FIRST_MAJOR[use.action]);
    }
  });
  it("keeps the repository gate for it, wired into verify", () => {
    const scripts = JSON.parse(read("package.json")) as { scripts?: Record<string, string> };
    expect(scripts.scripts?.["check:actions"], "the check:actions script").toContain("check_actions_runtime.mjs");
    expect(scripts.scripts?.verify ?? "").toContain("check:actions");
    const gate = read("scripts/check_actions_runtime.mjs");
    for (const action of Object.keys(NODE24_FIRST_MAJOR)) {
      expect(gate, `the gate's table must list ${action}`).toContain(`"${action}"`);
    }
  });
});
