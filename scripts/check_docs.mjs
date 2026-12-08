#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
const ROOT = process.cwd();
const HEADER_LINES = 15;
const PLANNING_DOCS = ["BACKLOG.md"];
const VERSION_CLAIM = { "BACKLOG.md": /当前基线：\*\*v(\d+\.\d+\.\d+)\*\*/ };
const stripFilenames = (text) => text.replace(/[\w./-]*v\d+\.\d+\.\d+\.md/g, "");
const problems = [];
const oks = [];
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const headerOf = (text) => text.split("\n").slice(0, HEADER_LINES).join("\n");
const version = JSON.parse(read("package.json")).version;
for (const doc of PLANNING_DOCS) {
  const stated = headerOf(read(doc)).match(VERSION_CLAIM[doc])?.[1] ?? null;
  if (stated === version) {
    oks.push(`${doc} header states v${version}`);
  } else {
    problems.push(
      `${doc} header states ${stated ? `v${stated}` : "(no version)"} but package.json is v${version}`
    );
  }
}
for (const doc of ["BACKLOG.md"]) {
  if (stripFilenames(headerOf(read(doc))).includes(`v${version}`)) {
    oks.push(`${doc} status block mentions v${version}`);
  } else {
    problems.push(`${doc} header/status block does not mention the current version v${version}`);
  }
}
const CONFLICT_MARKS = ["<".repeat(7) + " ", ">".repeat(7) + " "];
{
  let tracked = [];
  try {
    tracked = execFileSync("git", ["ls-files", "-z"], { cwd: ROOT, encoding: "utf8" }) .split("\0") .filter(Boolean);
  } catch {
    problems.push("could not list tracked files (git ls-files failed), so conflict markers were not checked");
  }
  const offenders = [];
  for (const file of tracked) {
    let text;
    try {
      text = read(file);
    } catch {
      continue;
    }
    if (text.split("\n").some((line) => CONFLICT_MARKS.some((mark) => line.startsWith(mark)))) {
      offenders.push(file);
    }
  }
  if (offenders.length > 0) {
    problems.push(
      `committed merge-conflict markers in ${offenders.length} file(s): ${offenders.slice(0, 5).join(", ")}` +
        (offenders.length > 5 ? ", …" : "")
    );
  } else {
    oks.push(`no conflict markers in ${tracked.length} tracked file(s)`);
  }
}
console.log("===============================================================");
console.log("  📄 DOCS BASELINE CHECK (E-09)");
console.log(`  package.json version: v${version}`);
console.log("===============================================================");
for (const line of oks) console.log(`✅ ${line}`);
if (problems.length > 0) {
  console.log("");
  for (const line of problems) console.error(`❌ ${line}`);
  console.error(
    `\n❌ ${problems.length} doc/reality drift(s). Update the planning docs so the claims match the code.`
  );
  process.exit(1);
}
console.log(`\n✅ ${oks.length} doc baseline claim(s) hold.`);
