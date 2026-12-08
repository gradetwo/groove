import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it, expect } from "vitest";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const source = readFileSync(path.join(ROOT, "scripts", "deploy.mjs"), "utf8");
const MARKER = "no wrangler configuration in this checkout";
describe("the deploy preflight for the machine-local wrangler configuration", () => {
  it("looks for every configuration file wrangler accepts, and says which command creates one", () => {
    for (const file of ["wrangler.toml", "wrangler.json", "wrangler.jsonc"]) {
      expect(source, `the preflight must consider ${file}`).toContain(`"${file}"`);
    }
    expect(source, "the operator needs the exact copy command").toContain("cp wrangler.toml.example wrangler.toml");
    expect(source, "and the credential check beside it").toContain("npx wrangler whoami");
  });
  it("refuses to continue without one, rather than letting wrangler describe it as a missing entry point", () => {
    expect(source, "the preflight must exist").toContain(MARKER);
    const guarded = source.indexOf("if (!wranglerConfigPath)");
    const exit = source.indexOf("process.exit(1)", guarded);
    expect(guarded, "the guard is present").toBeGreaterThan(-1);
    expect(exit, "and it exits non-zero").toBeGreaterThan(guarded);
    expect(exit, "after the local checks, so their verdicts are printed first").toBeGreaterThan(source.indexOf('dist", "index.html"'));
    expect(exit, "and before wrangler runs").toBeLessThan(source.indexOf('spawnSync("npx"'));
  });
  it("runs after the local checks and before wrangler, which is the order that tells the operator the most", () => {
    const preflight = source.indexOf(MARKER);
    const distCheck = source.indexOf('dist", "index.html"');
    const spawn = source.indexOf('spawnSync("npx"');
    expect(preflight, "the preflight is present").toBeGreaterThan(-1);
    expect(distCheck, "the dist check is present").toBeGreaterThan(-1);
    expect(spawn, "the wrangler spawn is present").toBeGreaterThan(-1);
    expect(preflight, "after the local checks, so their verdicts are printed first").toBeGreaterThan(distCheck);
    expect(preflight, "and before wrangler runs").toBeLessThan(spawn);
  });
});
