#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { disabledGate, disabledGateNotice } from "./disabledGates.mjs";
const argv = process.argv.slice(2);
const id = argv[0];
const rest = argv[1] === "--" ? argv.slice(2) : argv.slice(1);
if (!id || rest.length === 0) {
  console.error(
    "usage: node scripts/disabled_gate_guard.mjs <gate-id> -- <command> [args…]\n" +
      "       e.g. node scripts/disabled_gate_guard.mjs check:loudness -- node scripts/check_loudness_spread.mjs"
  );
  process.exit(2);
}
const entry = disabledGate(id);
const forced = process.env.DISABLED_GATES_IGNORE === "1";
if (entry && !forced) {
  process.stdout.write(disabledGateNotice(entry));
  process.exit(0);
}
if (entry && forced) {
  process.stdout.write(`\n▶ ${id} is DISABLED in scripts/disabledGates.mjs, but DISABLED_GATES_IGNORE=1 — running the real gate.\n\n`);
} else {
  process.stderr.write(
    `\n⚠ ${id} is routed through disabled_gate_guard.mjs but has no entry in scripts/disabledGates.mjs.\n` +
      "  Running it anyway (a gate may only be switched off by a ledger entry), and `npm run check:disabled-gates` will fail until this is fixed.\n\n"
  );
}
const [command, ...args] = rest;
const result = spawnSync(command, args, { stdio: "inherit", shell: false });
process.exit(result.status ?? 1);
