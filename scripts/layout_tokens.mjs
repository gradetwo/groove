#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { findLayoutCssDrift, syncLayoutCss } from "../src/platform/layoutCss.ts";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CSS_PATH = path.join(ROOT, "src/index.css");
const CHECK = process.argv.includes("--check");
const css = fs.readFileSync(CSS_PATH, "utf8");
if (CHECK) {
  const drift = findLayoutCssDrift(css);
  if (drift.length === 0) {
    console.log("✅ src/index.css agrees with src/platform/layoutTokens.ts.");
    process.exit(0);
  }
  console.error("❌ Layout drift between src/index.css and src/platform/layoutTokens.ts:");
  for (const item of drift) {
    const found = item.found === null ? "missing" : item.found;
    console.error(`   - ${item.label}: stylesheet says ${found}, ${item.source} says ${item.expected}`);
  }
  console.error("\n   Fix with `npm run layout:sync` (or change the token if the token is wrong).");
  process.exit(1);
}
const { css: next, changed } = syncLayoutCss(css);
if (changed.length === 0) {
  console.log("✅ src/index.css already matches src/platform/layoutTokens.ts.");
} else {
  fs.writeFileSync(CSS_PATH, next);
  for (const line of changed) console.log(`✏️  src/index.css → ${line}`);
  console.log(`✅ Wrote ${changed.length} value(s) from src/platform/layoutTokens.ts.`);
}
