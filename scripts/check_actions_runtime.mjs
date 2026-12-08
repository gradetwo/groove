#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
const ROOT = process.cwd();
const argv = process.argv.slice(2);
const argValue = (flag, fallback) => {
  const inline = argv.find((a) => a.startsWith(`${flag}=`));
  if (inline) return inline.slice(flag.length + 1);
  const i = argv.indexOf(flag);
  return i !== -1 && argv[i + 1] ? argv[i + 1] : fallback;
};
const NODE24_FIRST_MAJOR = new Map([["actions/checkout", 5], ["actions/setup-node", 5], ["actions/upload-artifact", 5], ["actions/download-artifact", 5]]);
const workflowsDir = path.resolve(ROOT, argValue("--dir", ".github/workflows"));
if (!fs.existsSync(workflowsDir)) {
  console.error(`❌ no workflows directory: ${path.relative(ROOT, workflowsDir)}`);
  process.exit(1);
}
const files = fs .readdirSync(workflowsDir)
  .filter((name) => /\.ya?ml$/.test(name))
  .sort();
const problems = [];
const oks = [];
const unchecked = [];
let checked = 0;
for (const file of files) {
  const rel = path.relative(ROOT, path.join(workflowsDir, file));
  const lines = fs.readFileSync(path.join(workflowsDir, file), "utf8").split("\n");
  lines.forEach((line, index) => {
    const match = line.match(/^\s*(?:-\s*)?uses:\s*(\S+)\s*$/);
    if (!match) return;
    const ref = match[1];
    if (ref.startsWith("./")) return;
    const at = ref.lastIndexOf("@");
    if (at === -1) {
      problems.push(`${rel}:${index + 1} uses "${ref}" without a version`);
      return;
    }
    const action = ref.slice(0, at);
    const version = ref.slice(at + 1);
    const minimum = NODE24_FIRST_MAJOR.get(action);
    if (minimum === undefined) {
      unchecked.push(`${rel}:${index + 1} ${action}@${version}`);
      return;
    }
    if (/^[0-9a-f]{40}$/.test(version)) {
      unchecked.push(`${rel}:${index + 1} ${action}@<sha>`);
      return;
    }
    const major = Number((version.match(/^v?(\d+)/) || [])[1]);
    if (!Number.isFinite(major)) {
      problems.push(`${rel}:${index + 1} cannot read a major version from "${ref}"`);
      return;
    }
    checked += 1;
    if (major < minimum) {
      problems.push(
        `${rel}:${index + 1} ${action}@${version} targets the deprecated Node 20 action runtime ` +
          `(needs @v${minimum} or newer)`
      );
    } else {
      oks.push(`${rel}:${index + 1} ${action}@${version}`);
    }
  });
}
console.log("===============================================================");
console.log("  ⚙️  GITHUB ACTIONS RUNTIME GATE");
console.log("===============================================================");
for (const line of oks) console.log(`✅ ${line}`);
for (const line of unchecked) console.log(`ℹ️  not in the Node 24 table, not judged: ${line}`);
if (checked === 0) {
  problems.push("no workflow used an action from the Node 24 table — the gate checked nothing");
}
if (problems.length > 0) {
  console.error("");
  for (const problem of problems) console.error(`❌ ${problem}`);
  console.error("\n   GitHub forces Node 20 actions onto Node 24 and warns; that runtime will eventually stop\n" + "   being forced. Bump the action to its Node 24 major instead.");
  process.exit(1);
}
console.log("");
console.log(`✅ ${checked} action use(s) on a Node 24 runtime (${files.length} workflow file(s)).`);
