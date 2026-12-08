#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
const REQUIRED = [
  "src/components/arrangement/ArrangementViewV2.tsx",
  "src/components/arrangement/TrackListV2.tsx",
  "src/components/arrangement/TakeSelectorV2.tsx",
  "src/components/arrangement/RecordButtonV2.tsx",
  "src/components/arrangement/NewProjectPanelV2.tsx",
];
const STYLED = /className=[^>]*?["'`][^"'`]*(?:[a-z-]+-\[|text-|flex|grid|gap-|p[xy]?-|m[xy]?-|rounded|border|bg-|w-|h-|opacity-)/;
let failed = 0;
const report = [];
for (const file of REQUIRED) {
  const full = path.join(process.cwd(), file);
  if (!fs.existsSync(full)) {
    report.push(`❌ ${file}: named here but missing — either write it or remove it from the list`);
    failed += 1;
    continue;
  }
  const source = fs.readFileSync(full, "utf8");
  if (!STYLED.test(source)) {
    report.push(`❌ ${file}: uses no styling — the app is drawn with utility classes and --d-* tokens, and a component without them renders as plain text`);
    failed += 1;
  }
}
if (failed > 0) {
  console.error(report.join("\n"));
  console.error(`\n${failed} component(s) without styling. This is the check that would have caught the unstyled /new page.`);
  process.exit(1);
}
console.log(`✅ ${REQUIRED.length} component(s) use the application's styling.`);
