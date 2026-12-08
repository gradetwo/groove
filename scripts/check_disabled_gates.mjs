#!/usr/bin/env node
import { auditDisabledGates, DISABLED_GATES, NEVER_DISABLED } from "./disabledGates.mjs";
const { problems, oks, wrapped } = auditDisabledGates(process.cwd());
console.log("===============================================================");
console.log("  ⏸  DISABLED-GATES LEDGER");
console.log("===============================================================");
console.log(`  disabled (${DISABLED_GATES.length}): ${DISABLED_GATES.map((gate) => gate.id).join(", ")}`);
console.log(`  wired through the guard: ${wrapped.length ? wrapped.join(", ") : "(none)"}`);
console.log(`  protected from disablement (${NEVER_DISABLED.length}): ${NEVER_DISABLED.join(", ")}`);
console.log("");
for (const line of oks) console.log(`✅ ${line}`);
for (const line of problems) console.error(`❌ ${line}`);
if (problems.length === 0) {
  console.log("\n✅ The disabled set is exactly the ledger, and nothing else was switched off.");
  process.exit(0);
}
console.error(`\n❌ ${problems.length} problem(s): the ledger and the wiring disagree.`);
process.exit(1);
