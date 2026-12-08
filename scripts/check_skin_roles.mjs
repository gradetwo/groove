#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
const ROOT = process.cwd();
const DEFINED_TOKENS = new Set(
  [...fs.readFileSync(path.join(ROOT, "src", "styles", "desktopTokens.css"), "utf8").matchAll(/(--d-[a-z0-9-]+)\s*:/g)].map(
    (match) => match[1]
  )
);
const tokenFiles = [];
const collectTokenFiles = (dir) => {
  for (const entry of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const rel = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!/node_modules|test|__tests__/.test(entry.name)) collectTokenFiles(rel);
    } else if (/\.(tsx?|css)$/.test(entry.name)) tokenFiles.push(rel);
  }
};
for (const dir of ["src/components", "src/views", "src/features", "src/ui", "src/styles"]) collectTokenFiles(dir);
tokenFiles.push("src/index.css");
const unknownTokens = new Map();
for (const file of tokenFiles) {
  const text = fs.readFileSync(path.join(ROOT, file), "utf8");
  for (const match of text.matchAll(/var\((--d-[a-z0-9-]+)\s*[,)]/g)) {
    const token = match[1];
    if (DEFINED_TOKENS.has(token)) continue;
    const key = `${token}  (${file})`;
    unknownTokens.set(key, (unknownTokens.get(key) ?? 0) + 1);
  }
}
if (unknownTokens.size > 0) {
  console.error(
    `\n❌ ${unknownTokens.size} use(s) of a --d-* token no skin defines. Each one is a dark literal by another name,\n` +
      "   and on a light skin it paints over its own background. Use the token that already carries this meaning,\n" +
      "   or add it to src/styles/desktopTokens.css:"
  );
  for (const [key, count] of unknownTokens) console.error(`     · ${key} ×${count}`);
  process.exit(1);
}
console.log("✅ every --d-* token the source uses is defined by the skins");
