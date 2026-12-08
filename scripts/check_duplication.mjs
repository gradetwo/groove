import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
const ROOTS = ["mcp", "src"];
const SKIP = /(^|\/)(node_modules|dist|fixtures|data)(\/|$)|\.test\.|\.d\.ts$/;
const MIN = 12;
const WIN = 8;
function files(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry);
    if (statSync(p).isDirectory()) { if (!SKIP.test(p + "/")) out.push(...files(p)); }
    else if (/\.(ts|tsx|mjs)$/.test(entry) && !SKIP.test(p)) out.push(p);
  }
  return out.sort();
}
const isDecl = (l) => /^(import|export)\b/.test(l) || /^}?\s*from\s+"/.test(l) || /^[A-Za-z_$][\w$]*,\s*$/.test(l);
export function measureDuplication() {
  const all = ROOTS.flatMap(files);
  const lines = new Map();
  for (const f of all) {
    const kept = [];
    readFileSync(f, "utf8").split("\n").forEach((raw, i) => {
      const s = raw.trim();
      if (s.length === 0 || s.startsWith("//") || s.startsWith("*") || s.startsWith("/*")) return;
      kept.push({ lineNo: i + 1, text: s });
    });
    lines.set(f, kept);
  }
  const byHash = new Map();
  for (const f of all) {
    const ls = lines.get(f);
    for (let i = 0; i + WIN <= ls.length; i++) {
      const h = createHash("sha1").update(ls.slice(i, i + WIN).map((l) => l.text).join("\n")).digest("hex");
      if (!byHash.has(h)) byHash.set(h, []);
      byHash.get(h).push([f, i]);
    }
  }
  const blocks = [];
  const claimed = new Set();
  for (const positions of byHash.values()) {
    if (positions.length < 2) continue;
    for (const [f, i] of positions) {
      if (claimed.has(f + ":" + i)) continue;
      for (const [g, j] of positions) {
        if (f === g && j <= i) continue;
        const ls = lines.get(f), gs = lines.get(g);
        let k = 0;
        while (i + k < ls.length && j + k < gs.length && ls[i + k].text === gs[j + k].text) k++;
        if (k < MIN) continue;
        const body = ls.slice(i, i + k).map((l) => l.text);
        if (body.filter(isDecl).length / body.length > 0.5) continue;
        for (let t = 0; t < k; t++) { claimed.add(f + ":" + (i + t)); claimed.add(g + ":" + (j + t)); }
        blocks.push({ f, g, i: ls[i].lineNo, j: gs[j].lineNo, n: k, same: f === g });
      }
    }
  }
  const same = blocks.filter((b) => b.same);
  const cross = blocks.filter((b) => !b.same);
  return {
    blocks: blocks.length,
    sameFile: same.length,
    crossFile: cross.length,
    longest: blocks.reduce((m, b) => Math.max(m, b.n), 0),
    atLeast24: blocks.filter((b) => b.n >= 24).length,
    top: [...blocks].sort((a, b) => b.n - a.n).slice(0, 5)
      .map((b) => `${b.n} 行 ${b.f}#${b.i} ⇄ ${b.g}#${b.j}`),
  };
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const started = Date.now();
  const m = measureDuplication();
  console.log(JSON.stringify(m, null, 2));
  console.log(`用时 ${Date.now() - started} ms`);
}
