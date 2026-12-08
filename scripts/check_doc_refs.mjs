#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { partitionDocRefs } from "../src/utils/docRefs.ts";
const ROOT = process.cwd();
const REPORT_ONLY = process.argv.includes("--report");
const PROPOSED = new Map([
  [
    "src/test/phoneShellCut.test.ts",
    "Added by the mobile cut on the mobile-cut branch; not merged into dev yet. It asserts the phone shell is gone, and once that lands this entry should be removed because the file will exist.",
  ],
  ["src/state/share.ts", "The synth repository's own file, quoted in GS1_PATCH_SURFACE.md and OPEN_WORK.md §十四."],
  ["src/state/persist.ts", "Imported by the synth repository's src/state/share.ts; not a path in this repository."],
  ["src/midi/takes.ts", "Imported by the synth repository's src/state/share.ts; not a path in this repository."],
  [
    "src/features/arrangement/songTimeline.ts",
    "Planned in ARRANGEMENT_PLAN.md step B0 as the pure timeline functions; not built. Note the same line also names src/types/song.ts, which does exist.",
  ],
  ["scripts/measure_graph_split.mjs", "Added by the parked WIP on graphsplit-preserved; not merged, because the cherry-pick conflicts. See OPEN_WORK.md §十五."],
  ["src/test/graphSplit.test.ts", "Added by the parked WIP on graphsplit-preserved; not merged, because the cherry-pick conflicts. See OPEN_WORK.md §十五."],
  [
    "src/components/sequencer/AudioSettingsModal.tsx",
    "Named in AUDIO_QUALITY_AND_SYNTH_PLAN.md as a planned extraction of the four audio settings; not built. The settings themselves live in the existing settings panel.",
  ],
  [
    "src/app/studioBus.ts",
    "Planned typed CustomEvent bus (STUDIO_REFACTOR_PLAN L-02). Not built; the existing groove_* CustomEvents are still dispatched directly.",
  ],
  [
    "src/app/SequencerStoreProvider.tsx",
    "Planned store provider (STUDIO_REFACTOR_PLAN L-01, three-step migration). Not started; useSequencerStore is still called directly by each view.",
  ],
  [
    "src/data/debugBundleWeb.ts",
    "Removed by the merge in FEATURE_ALIGNMENT.md 2026-10-07 08:08; its errors, failed requests, per-section byte counts and the five things a reader must not expect now live in features/debug/webDebugBundle.ts.",
  ],
  [
    "src/components/sequencer/Toolbar.tsx",
    "Removed 2026-10-07 with the studio: it was the sequencer panel's toolbar, and OPEN_WORK.md's readings name it because they were taken with it.",
  ],
  ["src/test/toolbarTiers.test.tsx", "Removed with the tier table it guarded; the same OPEN_WORK.md section records what it checked."],
  [
    "src/components/sequencer/toolbarTiers.ts",
    "Removed 2026-10-07 with the studio toolbar it described: its tier table decided which toolbar controls were visible, and the arrangement surface has no such toolbar. OPEN_WORK.md records the readings taken with it.",
  ],
  [
    "scripts/measure_toolbar_density.mjs",
    "Removed 2026-10-07: it counted the studio toolbar's controls, which the arrangement surface does not have. The plan document names it.",
  ],
  ["scripts/probe_old_project_features.mjs", "Removed 2026-10-07: it probed the v1 project hub and its drawer, both of which went with the studio."],
  [
    "scripts/probe_grid_gutter.mjs",
    "Removed 2026-10-07: it measured the studio step grid's gutter against `.trk-head-solid`, a layout the arrangement surface does not have.",
  ],
  [
    "scripts/probe_arrangement.mjs",
    "Removed 2026-10-07: it drove the v1 arrangement panel (`arrangement-bar-*`, `arrangement-move-*`, its own buttons). The v2 surface has no such elements; its geometry and target-size claims are recorded as work.",
  ],
  [
    "src/components/console/StudioConsoleFloat.tsx",
    "Planned draggable console float (STUDIO_REFACTOR_PLAN X-02/X-03). The console exists as ConsoleOverlay/TrackInspector instead.",
  ],
  [
    "src/components/MobileTabBar.tsx",
    "Removed with the phone shell. OPEN_WORK.md §十三 names the component each deleted criterion used to test; this path is the record, not a claim. (The shell itself returned in v2.36.0 as `/m`; the criterion paths stay retired.)",
  ],
  [
    "src/components/MobileMoreSheet.tsx",
    "Removed with the phone shell. Same line in OPEN_WORK.md §十三 as MobileTabBar; the record of what `mobileShell.test.tsx` covered. (The shell itself returned in v2.36.0 as `/m`; the criterion paths stay retired.)",
  ],
  [
    "src/hooks/useLabelArt.ts",
    "Removed 2026-10-05 on the owners decision (OPEN_WORK.md §371): it loaded the record labels artwork, its intended consumer VinylCanvas was retired with the phone shell, and a repo-wide search found no reference to it or to the LabelArt type. The line in §371 is the record of the removal, not a claim that the file exists.",
  ],
    [
      "src/views/StudioView.tsx",
      "Removed with the v1 arrangement chain (OPEN_WORK.md §661-662). The tab renders the arrangement editor now; this path records the surface that was replaced.",
    ],
    [
      "src/components/arrangement/ArrangementPanel.tsx",
      "Removed with the v1 arrangement chain (OPEN_WORK.md §661). It drew one region per v1 section, a concept the v2 model does not have.",
    ],
    [
      "src/components/arrangement/TrackRows.tsx",
      "Removed with the v1 arrangement chain (OPEN_WORK.md §661). The arrangement surface draws its own lanes; this was the v1 row and cell grid.",
    ],
    ["src/features/arrangement/songEdit.ts", "Removed with the v1 arrangement chain (OPEN_WORK.md §661-664). It edited v1 sections, a concept the v2 model does not have."],
    ["src/test/songEdit.test.ts", "Removed with the v1 arrangement chain. It tested the section and bar-ruler edit layer above."],
    ["src/components/sequencer/EuclideanModal.tsx", "Removed with the v1 sequencer chrome (OPEN_WORK.md §664). One of the three overlays StudioView rendered."],
    ["src/features/sequencer/hooks/useUrlShareLoad.ts", "Removed with the v1 sequencer chrome. The route still carries a genre; this hook resolved a shared payload into the v1 store."],
    ["src/features/sequencer/hooks/useAutosaveStatus.ts", "Removed with the v1 sequencer chrome. The v2 store reports every change to its writer as it happens."],
    ["src/test/autosaveStatus.test.tsx", "Removed with the v1 sequencer chrome. It tested the autosave indicator above."],
    ["src/features/sequencer/hooks/usePatternActions.ts", "Removed with the v1 sequencer chrome (OPEN_WORK.md §664). Pattern commands for the deleted studio."],
    ["src/test/studioColumns.test.ts", "Removed with the v1 studio shell (OPEN_WORK.md §661-664). It pinned the studio's own column order and the phone dossier's, both of which went with the surfaces that carried them."],
    [
      "src/test/arrangementPanel.test.tsx",
      "Removed with the v1 arrangement chain (OPEN_WORK.md §661). It tested the region-per-section panel, a v1 sections concept.",
    ],
    [
      "src/test/catalogueRecordingPicker.test.tsx",
      "Removed with the v1 arrangement chain (OPEN_WORK.md §662). It rendered StudioView; the picker component itself survives and is used by the arrangement surface's mapping view.",
    ],
    [
      "src/test/studioSamplerLoading.test.tsx",
      "Removed with the v1 arrangement chain (OPEN_WORK.md §662). Its core claim -- do not play before the samples are ready -- holds on the arrangement route; the waiting message is recorded as a difference.",
    ],
  [
    "src/components/sequencer/MobileTransportBar.tsx",
    "Removed with the phone shell. OPEN_WORK.md §十三 records which criteria (`mobileTransportBar`, `mobileSharedBottomRow`) tested it.",
  ],
  ["src/mobile/MobileModuleTabBar.tsx", "Removed with the phone shell. AUDIT_2026-10-02_TRIAGE.md:192 listed it as phone-only in the audit that led to the cut."],
  [
    "scripts/diagnose_mobile_chrome.mjs",
    "Removed with the phone shell: it read `mobile-tab-bar` and `mobile-transport-bar`, and neither element exists in `src` any more. **The shell itself came back in v2.36.0 as the `/m` route, under the ids `mobile-shell` / `mobile-home`; these two ids stay retired, so this note stays true.** PRODUCT_PLAN_v2.1.0.md names it as how the landscape-chrome numbers were reproduced — the record, not a claim.",
  ],
  [
    "scripts/measure_phone_surface.mjs",
    "Removed with the phone shell: its working-area count is defined by the same two deleted bars, and the phone surface it measured (the shell's `?tab=` tabs) is gone. The PRODUCT_PLAN lines name it as the source of the redesign baseline — the record, not a claim.",
  ],
]);
const DOCS = [
  ...fs.readdirSync(ROOT).filter((f) => f.endsWith(".md")),
  ...fs .readdirSync(path.join(ROOT, "docs"))
    .filter((f) => f.endsWith(".md"))
    .map((f) => `docs/${f}`),
];
const REF_RE = /`((?:src|scripts|public|\.github)\/[A-Za-z0-9_./-]+\.(?:ts|tsx|mjs|js|json|css|yml|yaml))`/g;
const broken = [];
const declared = [];
let checked = 0;
for (const doc of DOCS) {
  const source = fs.readFileSync(path.join(ROOT, doc), "utf8");
  const result = partitionDocRefs(
    source,
    (rel) => fs.existsSync(path.join(ROOT, rel)),
    PROPOSED
  );
  checked += result.resolved.length + result.declaredUnbuilt.length + result.broken.length;
  for (const ref of result.declaredUnbuilt) declared.push({ doc, ...ref });
  for (const ref of result.broken) broken.push({ doc, ...ref });
}
const SCRIPTS = new Set(Object.keys(JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8")).scripts ?? {}));
const SCRIPT_REF_RE = /npm run[ \t]+([A-Za-z0-9:_-]+)/g;
const SCRIPT_EXEMPT = new Map([
  ["build:wasm", "the synth repository's own script, quoted from what scripts/sync-gs1.mjs prints"],
  ["test:wasm", "the synth repository's own script, quoted in the upstream plan"],
  ["verify:worklet-protocol", "the synth repository's own script, quoted in the upstream plan"],
  ["X", "a placeholder: prose about this gate has to be able to write `npm run X`"],
  [
    "probe:toolbar",
    "Historical mention: it ran `scripts/measure_toolbar_density.mjs`, which counted the studio toolbar's controls. Both went on 2026-10-07, and the plan and the ledger keep the lines as the record of what they measured.",
  ],
  [
    "probe:grid-gutter",
    "Historical mention: it measured the studio step grid's gutter. The script and the script entry went on 2026-10-07, and the ledger keeps the reading as the record of what it measured.",
  ],
  [
    "probe:arrangement",
    "Historical mention: it drove the v1 arrangement panel and its iPad touch targets. The script and the script entry went on 2026-10-07; what still needs a probe on the v2 surface is recorded as work.",
  ],
]);
let scriptsChecked = 0;
for (const doc of DOCS) {
  const source = fs.readFileSync(path.join(ROOT, doc), "utf8");
  source.split("\n").forEach((line, index) => {
    if (line.includes("\u2717")) return;
    for (const match of line.matchAll(SCRIPT_REF_RE)) {
      scriptsChecked += 1;
      const name = match[1];
      if (SCRIPTS.has(name) || SCRIPT_EXEMPT.has(name)) continue;
      broken.push({ doc, line: index + 1, rel: `npm run ${name} (not a script in package.json)`, looksPlanned: false });
    }
  });
}
console.log("===============================================================");
console.log("  \u{1F4C4} DOC REFERENCES \u2014 a claim about a file must be true");
console.log("===============================================================");
console.log(`${DOCS.length} document(s), ${checked} file reference(s) and ${scriptsChecked} npm-run reference(s) checked\n`);
if (declared.length) {
  console.log(`\u2139\uFE0F  ${declared.length} reference(s) declared unbuilt in PROPOSED \u2014 not failures:`);
  for (const d of declared) console.log(`   \u00b7 ${d.rel} (${d.doc}:${d.line})\n     ${d.reason}`);
  console.log("");
}
const realPathsByBasename = (() => {
  if (broken.length === 0) return new Map();
  const index = new Map();
  const walk = (dir) => {
    for (const entry of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
      if (entry.name === "node_modules") continue;
      const rel = `${dir}/${entry.name}`;
      if (entry.isDirectory()) walk(rel);
      else index.set(entry.name, [...(index.get(entry.name) ?? []), rel]);
    }
  };
  for (const top of ["src", "scripts", "public", ".github"]) {
    try {
      walk(top);
    } catch {
      /* a layout without this directory is not an error */
    }
  }
  return index;
})();
if (broken.length === 0) {
  console.log("\u2705 Every file the docs claim exists does exist.");
} else {
  console.log(`\u274C ${broken.length} reference(s) name something that does not exist:`);
  for (const b of broken) {
    const hint = b.looksPlanned ? "  (the line reads as a plan \u2014 declare it in PROPOSED if so)" : "";
    const basename = b.rel.split("/").pop() ?? "";
    const found = basename.includes(".") ? realPathsByBasename.get(basename) ?? [] : [];
    const where = found.length > 0 ? `  ⭐ the same filename is at ${found.slice(0, 3).join(", ")}` : "";
    console.log(`   ${b.doc}:${b.line}  ${b.rel}${hint}${where}`);
  }
  console.log(
    "\n   Fix the reference, or \u2014 if the document is describing something not built yet \u2014 add the\n" +
      "   path to PROPOSED in scripts/check_doc_refs.mjs with a reason. Intent is deliberately not\n" +
      "   inferred from the prose: two attempts at that failed open, and a false claim is the failure\n" +
      "   that wastes a reader's time."
  );
}
process.exit(REPORT_ONLY ? 0 : broken.length === 0 ? 0 : 1);
