import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
export const PRODUCTION_ROOTS = ["src", "mcp", "scripts"];
export const EXCLUDED_DIRS = ["src/test", "node_modules", "dist", "fixtures", "data"];
const SKIP_FILE = /\.test\.|\.d\.ts$|\.d\.mts$/;
const WORD = /\b[A-Za-z_$][\w$]*\b/g;
const EXPORT = /^export\s+(?:async\s+)?(?:function|const|let|class|type|interface|enum)\s+([A-Za-z_$][\w$]*)/gm;
const excluded = (p) => EXCLUDED_DIRS.some((d) => p === d || p.startsWith(d + "/") || p.includes("/" + d + "/"));
function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry);
    if (excluded(p)) continue;
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx|mjs)$/.test(entry) && !SKIP_FILE.test(p)) out.push(p);
  }
  return out;
}
function testFiles(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry);
    if (p === "node_modules" || p === "dist") continue;
    if (statSync(p).isDirectory()) testFiles(p, out);
    else if (/\.test\.tsx?$/.test(entry)) out.push(p);
  }
  return out;
}
export function measureDeadExports() {
  const production = PRODUCTION_ROOTS.flatMap((r) => walk(r)).sort();
  const tests = testFiles("src").sort();
  const prodText = new Map(production.map((p) => [p, readFileSync(p, "utf8")]));
  const prodCount = new Map();
  for (const text of prodText.values()) for (const w of text.match(WORD) ?? []) prodCount.set(w, (prodCount.get(w) ?? 0) + 1);
  const testCount = new Map();
  for (const p of tests) for (const w of readFileSync(p, "utf8").match(WORD) ?? []) testCount.set(w, (testCount.get(w) ?? 0) + 1);
  const dead = [];
  const testOnly = [];
  let exports = 0;
  for (const [p, text] of prodText) {
    for (const m of text.matchAll(EXPORT)) {
      exports++;
      const name = m[1];
      const line = text.slice(0, m.index).split("\n").length;
      const inOtherProd = (prodCount.get(name) ?? 0) - 1;
      if (inOtherProd > 0) continue;
      if ((testCount.get(name) ?? 0) > 0) testOnly.push({ name, file: p, line });
      else dead.push({ name, file: p, line });
    }
  }
  return { productionFiles: production.length, exports, dead, testOnly };
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const m = measureDeadExports();
  console.log(`production files ${m.productionFiles} | exports ${m.exports} | dead ${m.dead.length} | testOnly ${m.testOnly.length}`);
  for (const e of m.dead) console.log(`  dead      ${e.name}  ${e.file}:${e.line}`);
}
