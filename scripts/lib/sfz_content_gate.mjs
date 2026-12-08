import fs from "node:fs";
import path from "node:path";
export const VALID_LOOP_MODES = new Set(["no_loop", "one_shot", "loop_continuous", "loop_sustain"]);
export const TUNE_MIN_CENTS = -100;
export const TUNE_MAX_CENTS = 100;
const LOOP_MODE_PATTERN = /loop_mode=([A-Za-z_]+)/g;
const TUNE_PATTERN = /(?<![A-Za-z_])tune=(-?\d+(?:\.\d+)?)/g;
export const isScannableTextFile = (filePath) => /\.(sfz|txt)$/i.test(filePath);
const lineOf = (text, index) => text.slice(0, index).split("\n").length;
export function scanSfzText(text, file) {
  const violations = [];
  for (const match of text.matchAll(LOOP_MODE_PATTERN)) {
    if (!VALID_LOOP_MODES.has(match[1])) {
      violations.push({
        file,
        line: lineOf(text, match.index),
        opcode: "loop_mode",
        value: match[1],
        problem: `loop_mode=${match[1]} is not one of ${[...VALID_LOOP_MODES].join(", ")}`,
      });
    }
  }
  for (const match of text.matchAll(TUNE_PATTERN)) {
    const cents = Number(match[1]);
    if (cents < TUNE_MIN_CENTS || cents > TUNE_MAX_CENTS) {
      violations.push({
        file,
        line: lineOf(text, match.index),
        opcode: "tune",
        value: match[1],
        problem: `tune=${match[1]} is outside ${TUNE_MIN_CENTS}..${TUNE_MAX_CENTS} cents`,
      });
    }
  }
  return violations.sort((a, b) => a.line - b.line);
}
export function scanSfzFiles(root, relativePaths) {
  const violations = [];
  const missing = [];
  let scanned = 0;
  for (const relative of relativePaths.filter(isScannableTextFile)) {
    const full = path.join(root, relative);
    if (!fs.existsSync(full)) {
      missing.push(relative);
      continue;
    }
    scanned += 1;
    violations.push(...scanSfzText(fs.readFileSync(full, "utf8"), relative));
  }
  return { scanned, violations, missing };
}
export function scanSfzTree(root) {
  const found = [];
  const walk = (dir) => {
    for (const dirent of fs.readdirSync(dir, { withFileTypes: true })) {
      if (dirent.name.startsWith(".")) continue;
      const full = path.join(dir, dirent.name);
      if (dirent.isDirectory()) walk(full);
      else if (isScannableTextFile(dirent.name)) found.push(path.relative(root, full));
    }
  };
  walk(root);
  found.sort();
  return scanSfzFiles(root, found);
}
export function formatViolations(violations) {
  return violations.map((v) => `    ${v.file}:${v.line} — ${v.problem}`).join("\n");
}
