import { describe, it, expect } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const SRC_DIR = path.resolve(TEST_DIR, "..");
const REPO_ROOT = path.resolve(SRC_DIR, "..");
const VENDOR_NOTICES = path.join(REPO_ROOT, "vendor", "gs1", "THIRD_PARTY_NOTICES.md");
const PUBLIC_NOTICES = path.join(REPO_ROOT, "public", "THIRD_PARTY_NOTICES.md");
const VENDOR_LICENSE = path.join(REPO_ROOT, "vendor", "gs1", "LICENSE");
const HOST_SOURCE = path.join(SRC_DIR, "audio", "gs1", "Gs1Host.ts");
const REQUIRED_NOTICES = [
  { label: "GS-1 itself", needle: "Copyright (c) 2025 GROOVE SYNTH GS-1 contributors" },
  { label: "DaisySP", needle: "DaisySP, copyright (c) 2020 Electrosmith, Corp." },
  { label: "Plaits (linked through DaisySP)", needle: "Plaits, copyright 2016 Emilie Gillet" },
  { label: "Soundpipe", needle: "Copyright (c) 2020 Paul Batchelor" },
  { label: "the MIT permission grant", needle: "Permission is hereby granted, free of charge" },
  { label: "the MIT warranty disclaimer", needle: "WITHOUT WARRANTY OF ANY KIND" },
];
describe("GS-1 attribution (E5)", () => {
  it("ships a notices file in the repo", () => {
    expect(existsSync(VENDOR_NOTICES), `missing ${VENDOR_NOTICES}`).toBe(true);
    expect(existsSync(VENDOR_LICENSE), `missing ${VENDOR_LICENSE}`).toBe(true);
  });
  it("names every copyright holder whose code is linked into the core", () => {
    const text = readFileSync(VENDOR_NOTICES, "utf8");
    const missing = REQUIRED_NOTICES.filter((n) => !text.includes(n.needle)).map((n) => n.label);
    expect(missing, `notices missing: ${missing.join(", ")}`).toEqual([]);
  });
  it("serves a byte-identical copy with the app", () => {
    expect(existsSync(PUBLIC_NOTICES), `missing ${PUBLIC_NOTICES}`).toBe(true);
    expect(readFileSync(PUBLIC_NOTICES)).toEqual(readFileSync(VENDOR_NOTICES));
  });
  it("explains why the file exists at all (the upstream gap)", () => {
    const text = readFileSync(VENDOR_NOTICES, "utf8").replace(/\s+/g, " ");
    expect(text).toMatch(/neither library's notice ships with the upstream build artifacts/i);
  });
  it("keeps the audible-code precondition honest", () => {
    const adapterExists = existsSync(HOST_SOURCE);
    if (adapterExists) {
      expect(existsSync(VENDOR_NOTICES)).toBe(true);
      expect(existsSync(PUBLIC_NOTICES)).toBe(true);
    } else {
      expect(adapterExists).toBe(false);
    }
  });
});
