import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CAPABILITIES, CAPABILITY_MODULES, SURFACES, capabilitiesFor, desktopOnly, hasCapability, type SurfaceId } from "../platform/surfaceCapabilities";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
describe("surface capabilities", () => {
  it("declares every capability for at least one surface", () => {
    for (const entry of CAPABILITIES) {
      expect(entry.surfaces.length, `${entry.id} is declared for no surface`).toBeGreaterThan(0);
      expect(entry.label.length, entry.id).toBeGreaterThan(10);
      for (const surface of entry.surfaces) expect(SURFACES).toContain(surface);
    }
  });
  it("explains every desktop-only capability", () => {
    for (const entry of CAPABILITIES.filter((row) => !row.surfaces.includes("phone"))) {
      expect(entry.reason, `${entry.id} is desktop-only with no reason`).toBeTruthy();
      expect((entry.reason ?? "").length).toBeGreaterThan(20);
    }
  });
  it("keeps the phone a subset, not a fork", () => {
    for (const id of capabilitiesFor("phone")) {
      expect(hasCapability("desktop", id), `${id} exists on the phone but not on the desktop`).toBe(true);
    }
    expect(capabilitiesFor("phone").length).toBeLessThan(capabilitiesFor("desktop").length);
  });
  it("lists the desktop-only set explicitly", () => {
    expect(desktopOnly().sort()).toEqual(["arrangement", "arrangement-export", "hardware-console", "piano-roll", "project-hub-multitrack"].sort());
  });
  it("names a real module for the capabilities that have one", () => {
    const entries = Object.entries(CAPABILITY_MODULES);
    expect(entries.length, "at least one capability should name its module").toBeGreaterThan(0);
    for (const [id, modules] of entries) {
      expect(CAPABILITIES.some((row) => row.id === id), `${id} is not a declared capability`).toBe(true);
      for (const modulePath of modules ?? []) {
        const candidates = [modulePath, `${modulePath}.ts`, `${modulePath}.tsx`];
        expect(
          candidates.some((candidate) => fs.existsSync(path.join(ROOT, candidate))),
          `${id} names a missing module: ${modulePath}`
        ).toBe(true);
      }
    }
  });
  it("imports every module it names, so the map cannot quietly go stale", () => {
    const EXTENSIONS = [".ts", ".tsx"];
    const walk = (dir: string): string[] =>
      fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) return walk(full);
        return /\.tsx?$/.test(entry.name) ? [full] : [];
      });
    const productionFiles = walk(path.join(ROOT, "src"))
      .map((file) => path.relative(ROOT, file))
      .filter((file) => !file.startsWith("src/test/") && !/\.test\.tsx?$/.test(file));
    const resolve = (fromFile: string, specifier: string): string | null => {
      if (!specifier.startsWith(".")) return null;
      const base = path.resolve(path.dirname(path.join(ROOT, fromFile)), specifier);
      for (const candidate of [base, ...EXTENSIONS.map((extension) => base + extension)]) {
        if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return path.relative(ROOT, candidate);
      }
      for (const extension of EXTENSIONS) {
        if (fs.existsSync(path.join(base, `index${extension}`))) return `${path.relative(ROOT, base)}/`;
      }
      return null;
    };
    const importerOf = new Map<string, string[]>();
    for (const file of productionFiles) {
      const source = fs.readFileSync(path.join(ROOT, file), "utf8");
      for (const match of source.matchAll(/from\s+["']([^"']+)["']/g)) {
        const resolved = resolve(file, match[1]);
        if (!resolved) continue;
        importerOf.set(resolved, [...(importerOf.get(resolved) ?? []), file]);
      }
    }
    for (const [id, modules] of Object.entries(CAPABILITY_MODULES)) {
      for (const modulePath of modules ?? []) {
        const candidates = [modulePath, ...EXTENSIONS.map((extension) => modulePath + extension)];
        const importers = [
          ...candidates.flatMap((candidate) => importerOf.get(candidate) ?? []),
          ...[...importerOf].filter(([resolved]) => resolved.startsWith(`${modulePath}/`)).flatMap(([, from]) => from),
        ];
        expect(
          importers,
          `${id} names ${modulePath}, which no production file imports — the map has gone stale`
        ).not.toHaveLength(0);
      }
    }
  });
  it("keeps the shared model free of a surface", () => {
    for (const file of ["src/types/song.ts", "src/platform/surfaceCapabilities.ts"]) {
      expect(fs.existsSync(path.join(ROOT, file)), file).toBe(true);
    }
    const songSource = fs.readFileSync(path.join(ROOT, "src/types/song.ts"), "utf8");
    expect(songSource, "the song model must not import a surface").not.toMatch(/from\s+["'][^"']*(components|views|mobile)\//);
  });
  it("answers capability questions for each surface", () => {
    expect(hasCapability("phone", "step-sequencer")).toBe(true);
    expect(hasCapability("phone", "arrangement")).toBe(false);
    expect(hasCapability("desktop", "arrangement")).toBe(true);
    const asMap = (surface: SurfaceId) => Object.fromEntries(capabilitiesFor(surface).map((id) => [id, true]));
    expect(asMap("phone")["arrangement"]).toBeUndefined();
  });
});
