#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
const ROOT = process.cwd();
const SRC = path.join(ROOT, "src");
const REPORT_ONLY = process.argv.includes("--report");
const ALLOW = new Map([
  /*
   * Empty, and it should stay that way.
   *
   * It held two entries: `src/data/index/loader.ts` naming the custom-genre feature (since inverted —
   * the loader now takes a resolver that `src/app/installCustomGenreResolver.ts` supplies), and
   * `src/hooks/useAppShortcuts.ts` importing `NavTab` from a component (since moved to
   * `src/app/navigation.ts`).
   *
   * An entry here is debt with a stated fix. Adding one is legitimate when a dependency is real and
   * genuinely cannot be inverted yet — but a non-empty table should be a thing the team has decided,
   * not a place a violation goes to be forgotten, so `R6f` fails if this map is not empty. Pay the
   * debt or delete the violation; do not park it.
   */
]);
const LAYERS = [
  { name: "domain", dirs: ["src/audio", "src/data", "src/types", "src/i18n"] },
  { name: "util", dirs: ["src/utils"] },
  { name: "platform", dirs: ["src/platform"] },
  { name: "logic", dirs: ["src/features", "src/state", "src/store", "src/hooks"] },
  { name: "ui", dirs: ["src/components", "src/views", "src/ui"] },
];
const UI_DIR_PREFIXES = ["src/components", "src/views", "src/ui"];
function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "test" || entry.name === "__mocks__") continue;
      walk(full, out);
    } else if (/\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}
const rel = (p) => path.relative(ROOT, p).split(path.sep).join("/");
function layerOf(relPath) {
  if (relPath === "src/App.tsx") return "ui";
  for (const layer of LAYERS) {
    if (layer.dirs.some((d) => relPath === d || relPath.startsWith(`${d}/`))) return layer.name;
  }
  return "unknown";
}
function importsOf(source) {
  const specs = [];
  const re = /(?:^|\n)\s*import\s+(?:[^"']*?\sfrom\s+)?["']([^"']+)["']/g;
  let m;
  while ((m = re.exec(source)) !== null) specs.push(m[1]);
  const reExport = /(?:^|\n)\s*export\s+(?:\*|\{[^}]*\})\s+from\s+["']([^"']+)["']/g;
  while ((m = reExport.exec(source)) !== null) specs.push(m[1]);
  return specs;
}
function resolveSpecifier(fromRel, spec) {
  if (!spec.startsWith(".")) return null;
  const base = path.posix.dirname(fromRel);
  const joined = path.posix.normalize(path.posix.join(base, spec));
  return joined.replace(/\.(tsx?|jsx?)$/, "");
}
const files = walk(SRC).map(rel);
const violations = [];
const counts = { files: files.length, byLayer: {} };
const crossLayer = {};
for (const file of files) {
  const layer = layerOf(file);
  counts.byLayer[layer] = (counts.byLayer[layer] ?? 0) + 1;
  const source = fs.readFileSync(path.join(ROOT, file), "utf8");
  for (const spec of importsOf(source)) {
    const target = resolveSpecifier(file, spec);
    if (!target) continue;
    const targetLayer = layerOf(target);
    crossLayer[`${layer} -> ${targetLayer}`] = (crossLayer[`${layer} -> ${targetLayer}`] ?? 0) + 1;
    const key = `${file} -> ${target}`;
    const isUiImport = UI_DIR_PREFIXES.some((d) => target === d || target.startsWith(`${d}/`));
    const touchesPlatform =
      target === "src/platform/capabilities" || target.startsWith("src/hooks/useDeviceCapabilities");
    if (layer === "domain" && (targetLayer === "logic" || targetLayer === "ui" || touchesPlatform)) {
      violations.push({ key, rule: "R1", detail: `domain imports ${targetLayer} (${target})` });
    }
    if (layer === "logic" && isUiImport) {
      violations.push({ key, rule: "R2", detail: `logic imports ui (${target})` });
    }
    if (layer === "logic" && touchesPlatform) {
      violations.push({ key, rule: "R3", detail: `logic reads platform capabilities (${target})` });
    }
  }
}
const DOM_GLOBALS = new Set(["document", "window", "navigator", "localStorage", "requestAnimationFrame"]);
function domainPurityOf(relPath, source) {
  const kind = relPath.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const file = ts.createSourceFile(relPath, source, ts.ScriptTarget.Latest, false, kind);
  const domGlobals = [];
  let importsReact = false;
  const visit = (node) => {
    if (ts.isIdentifier(node) && DOM_GLOBALS.has(node.text)) {
      domGlobals.push({ name: node.text, line: file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1 });
    } else if (
      ts.isImportDeclaration(node) &&
      ts.isStringLiteral(node.moduleSpecifier) &&
      node.moduleSpecifier.text === "react"
    ) {
      importsReact = true;
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return { domGlobals, importsReact };
}
const DOM_GLOBALS_EXEMPT_DIRS = ["src/audio/", "src/i18n/"];
const DOM_GLOBALS_EXEMPT_FILES = ["src/data/userLibraryStore.ts"];
for (const file of files) {
  if (layerOf(file) !== "domain") continue;
  const exempt =
    DOM_GLOBALS_EXEMPT_DIRS.some((d) => file.startsWith(d)) || DOM_GLOBALS_EXEMPT_FILES.includes(file);
  if (exempt) continue;
  const source = fs.readFileSync(path.join(ROOT, file), "utf8");
  const { domGlobals, importsReact } = domainPurityOf(file, source);
  if (importsReact) {
    violations.push({ key: file, rule: "R1", detail: "domain imports react" });
  }
  if (domGlobals.length) {
    const named = [...new Set(domGlobals.map((g) => g.name))].join(", ");
    const lines = [...new Set(domGlobals.map((g) => g.line))].join(", ");
    violations.push({ key: file, rule: "R1", detail: `domain touches a DOM global (${named}) at line ${lines}` });
  }
}
const allowed = [];
const failing = [];
for (const v of violations) {
  if (ALLOW.has(v.key)) allowed.push(v);
  else failing.push(v);
}
console.log("===============================================================");
console.log("  🧱 LAYER GATE — presentation must not leak into logic");
console.log("===============================================================");
console.log(`files scanned: ${counts.files}`);
for (const layer of ["domain", "platform", "logic", "util", "ui", "unknown"]) {
  if (counts.byLayer[layer]) console.log(`  ${layer.padEnd(9)} ${String(counts.byLayer[layer]).padStart(4)} file(s)`);
}
console.log("\ncross-layer imports (importer layer -> imported layer):");
for (const [pair, n] of Object.entries(crossLayer).sort((a, b) => b[1] - a[1])) {
  console.log(`  ${pair.padEnd(24)} ${n}`);
}
console.log("");
if (allowed.length) {
  console.log(`⚠️  ${allowed.length} tolerated violation(s), declared in ALLOW:`);
  for (const v of allowed) console.log(`   · ${v.key} — ${ALLOW.get(v.key).split(".")[0]}`);
  console.log("");
}
if (failing.length === 0) {
  console.log("✅ No undeclared layer violation.");
} else {
  console.log(`❌ ${failing.length} undeclared layer violation(s):`);
  for (const v of failing) console.log(`   [${v.rule}] ${v.key} — ${v.detail}`);
  console.log(
    "\n   A new violation here means a surface is about to become inseparable from the logic.\n" +
      "   Prefer taking the value as an argument over reading it where the behaviour lives; if the\n" +
      "   dependency is legitimate, add it to ALLOW in scripts/check_layers.mjs with a reason."
  );
}
process.exit(REPORT_ONLY ? 0 : failing.length === 0 ? 0 : 1);
