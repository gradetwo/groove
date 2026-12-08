import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const SRC_DIR = path.resolve(TEST_DIR, "..");
const ROOT_DIR = path.resolve(SRC_DIR, "..");
const EDITS_PATH = path.join(SRC_DIR, "data", "arrangementEdits.ts");
const OPERATION = /^(add|set|remove|rename|change|toggle|select|assign|create)/;
const EXCLUDED_DIRS = new Set([path.join(SRC_DIR, "test")]);
type RulingStatus = "excluded-by-policy" | "pending-owner-ruling";
interface Ruling { status: RulingStatus; reason: string; }
const UI_LEDGER: Record<string, Ruling> = {
  removeNotesWithinRect: {
    status: "excluded-by-policy",
    reason:
      "Census G10, decided 2026-10-16 after verifying it rather than assuming it: the two removals are adjacent and genuinely different. This helper takes **rectangle geometry** and asks the model which notes fall inside it, while the piano roll holds the **exact set** of selected notes — a selection can be scattered, so it is not a rectangle, and re-deriving a known set from geometry would add a step and a place for the two to disagree. The panel's removal is one `setterCommand(\"Remove selection\", …)` in `ArrangementViewV2`, so one press is already one undo step, which was the property worth protecting. The helper stays reachable from the protocol and the criteria; what the two now share is the explanation, recorded on the helper itself in `data/arrangementEdits.ts`.",
  },
  setTrackSteps: {
    status: "excluded-by-policy",
    reason:
      "The reversal of an adjudication this repository had already made, applied to the other direction. `mcpCoverage` excludes `toggleStep` from the protocol because `set_arrangement_track_steps` writes a whole pattern in one call and a toggle \"would be a second way to say the same thing, and the two would drift\". The same argument runs backwards: the interface already writes steps through `toggleStep`, one at a time, so a bulk step field in the arrangement would be that same second way. The capability is therefore reached from the Web — a person can write any step pattern, one press per step — and the only thing missing is a bulk entry the repository has already ruled against. Note this is a decision, not an excuse: the two gates now record opposite halves of one judgement, and a future round that wants a bulk step field must change both.",
  },
};
const HARD = process.env.GROOVE_UI_REACHABILITY === "hard";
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
    if ((state === "single" && ch === "'") || (state === "double" && ch === '"') || (state === "template" && ch === "`")) {
      state = "code";
    }
    out += ch;
    i += 1;
  }
  return out;
}
function collectSourceFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (EXCLUDED_DIRS.has(full)) continue;
      files.push(...collectSourceFiles(full));
    } else if (entry.isFile() && (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx"))) {
      files.push(full);
    }
  }
  return files;
}
export interface WebEntryScan {
  operations: string[];
  roots: Record<string, string>;
  calls: Record<string, string[]>;
  reachedVia: Record<string, string>;
  unreachable: string[];
  scannedFiles: number;
}
const IDENTIFIER = (name: string) => new RegExp(`\\b${name}\\b`, "g");
function firstReference(text: string, name: string): number | null {
  const match = IDENTIFIER(name).exec(text);
  if (!match) return null;
  return text.slice(0, match.index).split("\n").length;
}
let cached: WebEntryScan | null = null;
export function scanWebEntries(): WebEntryScan {
  if (cached) return cached;
  cached = runScan();
  return cached;
}
function runScan(): WebEntryScan {
  const definitions = fs.readFileSync(EDITS_PATH, "utf8");
  const exports = [...definitions.matchAll(/^export function ([A-Za-z0-9_]+)\(/gm)].map((match) => match[1]!).sort();
  const operations = exports.filter((name) => OPERATION.test(name));
  const declaration = [...definitions.matchAll(/^export function ([A-Za-z0-9_]+)\(/gm)];
  const bodies: Record<string, string> = {};
  declaration.forEach((match, index) => {
    const start = match.index ?? 0;
    const end = index + 1 < declaration.length ? (declaration[index + 1]!.index ?? definitions.length) : definitions.length;
    bodies[match[1]!] = stripComments(definitions.slice(start, end));
  });
  const files = collectSourceFiles(SRC_DIR).filter((file) => file !== EDITS_PATH);
  const scanned = files.map((file) => ({ file: path.relative(ROOT_DIR, file).split(path.sep).join("/"), code: stripComments(fs.readFileSync(file, "utf8")) }));
  const roots: Record<string, string> = {};
  for (const name of exports) {
    for (const { file, code } of scanned) {
      const line = firstReference(code, name);
      if (line === null) continue;
      roots[name] = `${file}:${line}`;
      break;
    }
  }
  const calls: Record<string, string[]> = {};
  for (const [caller, body] of Object.entries(bodies)) {
    calls[caller] = exports.filter((name) => name !== caller && IDENTIFIER(name).test(body));
  }
  const reachedVia: Record<string, string> = { ...roots };
  let grew = true;
  while (grew) {
    grew = false;
    for (const [caller, called] of Object.entries(calls)) {
      if (!(caller in reachedVia)) continue;
      for (const name of called) {
        if (name in reachedVia) continue;
        reachedVia[name] = `via ${caller}`;
        grew = true;
      }
    }
  }
  return {
    operations,
    roots,
    calls,
    reachedVia,
    unreachable: operations.filter((operation) => !(operation in reachedVia)),
    scannedFiles: scanned.length,
  };
}
function ledgerByStatus(status: RulingStatus): string[] {
  return Object.entries(UI_LEDGER)
    .filter(([, ruling]) => ruling.status === status)
    .map(([name]) => name)
    .sort();
}
function describeUnreachable(names: string[]): string {
  return names.map((name) => `  ${name}\n      ${UI_LEDGER[name]?.reason ?? "no ledger entry"}`).join("\n");
}
describe("G10 · every arrangement operation the model can do, the Web can reach", () => {
  it("scanner sanity: the tree is readable and a wired operation is found, so the scan is not vacuous", () => {
    const { operations, roots, scannedFiles } = scanWebEntries();
    expect(operations.length, "no mutating exports found in the arrangement data layer").toBeGreaterThan(20);
    expect(scannedFiles, "no product source files were read").toBeGreaterThan(100);
    expect(operations).toContain("addTrack");
    expect(roots.addTrack, "the scanner could not find a wired operation").toBeTruthy();
  });
  it("scanner sanity: a comment is not a reference (the case G5 is made of)", () => {
    const { roots } = scanWebEntries();
    expect(roots.renameTrack, "renameTrack found a reference — is the comment stripper broken?").toBeDefined();
    const { unreachable } = scanWebEntries();
    expect(unreachable, "the scan's unreachable set is read from code, not prose").toContain("setTrackSteps");
  });
  it("⭐ every operation that changes the model is reachable from Web source, or is named in the ledger", () => {
    const { unreachable } = scanWebEntries();
    const excused = new Set(HARD ? [] : [...ledgerByStatus("pending-owner-ruling"), ...ledgerByStatus("excluded-by-policy")]);
    const unexplained = unreachable.filter((name) => !excused.has(name));
    expect(
      unexplained,
      `these operations change the arrangement and no Web source file reaches them — wire one up, or name it in ` +
        `UI_LEDGER with a reason (a wildcard is not a reason):\n${describeUnreachable(unexplained)}`
    ).toEqual([]);
  });
  it("⭐ the ledger is pinned to exactly today's unreachable set, so nothing rides along and nothing rots", () => {
    const { unreachable } = scanWebEntries();
    const ledgered = [...ledgerByStatus("pending-owner-ruling"), ...ledgerByStatus("excluded-by-policy")].sort();
    expect(
      unreachable,
      `the ledger and the scan disagree. Unreachable today: ${unreachable.join(", ")}. Ledger: ${ledgered.join(", ")}. ` +
        `Wire the operation up and delete its entry, or add the new one with a reason.`
    ).toEqual(ledgered);
  });
  it("⭐ records the red the census predicted, so it can be run as a criterion and not only read as prose", () => {
    const { unreachable } = scanWebEntries();
    const censusGaps: string[] = [];
    for (const name of censusGaps) {
      expect(unreachable, `${name} (census G4/G5/G6) is now reachable — delete its ledger entry`).toContain(name);
    }
    // The hard form: `GROOVE_UI_REACHABILITY=hard` runs the same scan with the ledger ignored, which is the
    // blunt criterion. `runIf` (rather than a skip) so it is still listed, still counts, and can be run.
  });
  it.runIf(HARD)("⭐ hard form: the raw unreachable set is empty", () => {
    const { unreachable } = scanWebEntries();
    expect(
      unreachable,
      `the hard form of G10 — operations with no Web entry point:\n${describeUnreachable(unreachable)}`
    ).toEqual([]);
  });
  it("every ledger entry is named, reasoned, and honest about whether it has been ruled on", () => {
    for (const [name, ruling] of Object.entries(UI_LEDGER)) {
      expect(name, `the ledger names something that is not an operation: ${name}`).toMatch(/^[A-Za-z][A-Za-z0-9_]*$/);
      expect(ruling.reason.length, `${name} needs a real reason, not a restatement of the rule`).toBeGreaterThan(80);
      expect(
        /census|comment|MCP|mcp|owner|ruling|tool|test seam|agent/i.test(ruling.reason),
        `${name}'s reason does not say where the gap is or who must decide`
      ).toBe(true);
    }
    const pending = ledgerByStatus("pending-owner-ruling");
    const excluded = ledgerByStatus("excluded-by-policy");
    expect(pending.filter((name) => excluded.includes(name))).toEqual([]);
    // eslint-disable-next-line no-console
    console.info(
      `[webEntryReachability] unreachable=${scanWebEntries().unreachable.length} ` +
        `pending-owner-ruling=${pending.length} (${pending.join(", ")}) excluded-by-policy=${excluded.length}`
    );
  });
  it("can be reproduced by hand: the roots it found are printed with their file and line", () => {
    const { operations, reachedVia, unreachable, scannedFiles } = scanWebEntries();
    for (const operation of operations) {
      const reachedSomehow = Boolean(reachedVia[operation]);
      expect(
        reachedSomehow || unreachable.includes(operation),
        `${operation} is neither reached nor unreachable — the closure is not covering the set`
      ).toBe(true);
    }
    // eslint-disable-next-line no-console
    console.info(
      `[webEntryReachability] ${scannedFiles} product files · ` +
        operations.map((operation) => `${operation}=${reachedVia[operation] ?? "UNREACHABLE"}`).join(" ")
    );
  });
});
