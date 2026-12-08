import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const SRC_DIR = path.resolve(TEST_DIR, "..");
const EXCLUDED_DIRS = new Set([
  path.resolve(SRC_DIR, "audio"), // DSP layer: owns the defaults, not the UI
  path.resolve(SRC_DIR, "test"), // test files mention the names by design
]);
const FX_PARAM_FIELDS = ["filterCutoff", "filterQ", "filterType", "saturationDrive", "chorusMix", "chorusRate", "bitDepth"] as const;
type FxParamField = (typeof FX_PARAM_FIELDS)[number];
const FX_SETTER_OBJECT_RE =
  /\b(?:onChangeEffectsRack|setEffectsRackState|setEffectsRack|updateEffectsRack|patchEffectsRack|commitEffectsRack|applyEffectsRack)\s*\(\s*\{([^}]*)\}/gs;
function collectTsxFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (EXCLUDED_DIRS.has(full)) continue;
      files.push(...collectTsxFiles(full));
    } else if (entry.isFile() && entry.name.endsWith(".tsx")) {
      files.push(full);
    }
  }
  return files;
}
function stripComments(source: string): string {
  let out = "";
  let i = 0;
  let state: "code" | "line" | "block" | "single" | "double" | "template" = "code";
  while (i < source.length) {
    const ch = source[i];
    const next = source[i + 1];
    if (state === "code") {
      if (ch === "/" && next === "/") {
        state = "line";
        out += "  ";
        i += 2;
        continue;
      }
      if (ch === "/" && next === "*") {
        state = "block";
        out += "  ";
        i += 2;
        continue;
      }
      if (ch === "'") state = "single";
      else if (ch === '"') state = "double";
      else if (ch === "`") state = "template";
      out += ch;
      i += 1;
      continue;
    }
    if (state === "line") {
      if (ch === "\n") {
        state = "code";
        out += ch;
      } else out += " ";
      i += 1;
      continue;
    }
    if (state === "block") {
      if (ch === "*" && next === "/") {
        state = "code";
        out += "  ";
        i += 2;
        continue;
      }
      out += ch === "\n" ? ch : " ";
      i += 1;
      continue;
    }
    if (ch === "\\") {
      out += ch + (next ?? "");
      i += 2;
      continue;
    }
    if (
      (state === "single" && ch === "'") ||
      (state === "double" && ch === '"') ||
      (state === "template" && ch === "`")
    ) {
      state = "code";
    }
    out += ch;
    i += 1;
  }
  return out;
}
export interface FxWriteHit { file: string; line: number; field: FxParamField; snippet: string; }
function bodyWritesField(body: string, field: FxParamField): boolean {
  const keyRe = new RegExp(`(?<![\\w$.'"])${field}\\s*:\\s*([^,}]*)`, "s");
  const key = keyRe.exec(body);
  if (key) {
    const value = key[1].trim();
    const selfRead = new RegExp(`^(?:[A-Za-z_$][\\w$]*\\.)*${field}$`);
    return !selfRead.test(value);
  }
  const shorthandRe = new RegExp(`(?<![\\w$.'"])${field}\\s*(?=[,}])`);
  return shorthandRe.test(body);
}
export function findFxWrites(fields: readonly FxParamField[] = FX_PARAM_FIELDS) {
  const files = collectTsxFiles(SRC_DIR).sort();
  const hits: Record<string, FxWriteHit[]> = {};
  for (const field of fields) hits[field] = [];
  for (const file of files) {
    const code = stripComments(fs.readFileSync(file, "utf8"));
    const relative = path.relative(SRC_DIR, file).split(path.sep).join("/");
    for (const match of code.matchAll(FX_SETTER_OBJECT_RE)) {
      const body = match[1];
      const matchIndex = match.index ?? 0;
      const line = code.slice(0, matchIndex).split("\n").length;
      for (const field of fields) {
        if (!bodyWritesField(body, field)) continue;
        hits[field].push({
          file: relative,
          line,
          field,
          snippet: `{${body.trim().slice(0, 80)}}`,
        });
      }
    }
  }
  return { files, hits };
}
describe("FX param reachability (G-02 / S-P1-4)", () => {
  it("scanner sanity: a parameter the arrangement rack writes is detected", () => {
    const { hits } = findFxWrites(["filterCutoff" as unknown as FxParamField]);
    expect(hits.filterCutoff.length, "scanner found no write for filterCutoff — the guard is not actually scanning").toBeGreaterThan(0);
  });
  it("at least one .tsx component is scanned (tree is readable)", () => {
    const { files } = findFxWrites();
    expect(files.length).toBeGreaterThan(0);
  });
  it("every editable FX parameter has at least one write point in a .tsx component", () => {
    const { hits } = findFxWrites();
    const missing = FX_PARAM_FIELDS.filter((field) => hits[field].length === 0);
    const report = missing.map((field) => `  ${field}: 0 write points`).join("\n");
    expect(
      missing,
      `Master FX parameters that no .tsx component can change (S-P1-4 "shell with no core"):\n${report}`
    ).toEqual([]);
  });
  it("records where each parameter is written (diagnostics)", () => {
    const { hits } = findFxWrites();
    for (const field of FX_PARAM_FIELDS) {
      expect(hits[field].length, `${field} write points`).toBeGreaterThan(0);
    }
    // eslint-disable-next-line no-console
    console.info(
      "[fxParamReachability]",
      FX_PARAM_FIELDS.map((f) => `${f}=${hits[f][0].file}:${hits[f][0].line}`).join(" ")
    );
  });
});
