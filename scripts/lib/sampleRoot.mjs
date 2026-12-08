import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
export function builtScripts(dir) {
  const found = [];
  const walk = (current) => {
    let entries;
    try {
      entries = readdirSync(current);
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(current, entry);
      let stat;
      try {
        stat = statSync(full);
      } catch {
        continue;
      }
      if (stat.isDirectory()) walk(full);
      else if (entry.endsWith(".js")) found.push(full);
    }
  };
  walk(dir);
  return found;
}
export function manifestCarriesAbsoluteUrls(manifestText) {
  return /"(?:path|url)"\s*:\s*"https?:\/\//i.test(manifestText ?? "");
}
export function sampleRootVerdict({ distDir, envRoot, manifestText }) {
  const scripts = builtScripts(distDir);
  const root = (envRoot ?? "").trim();
  if (root !== "") {
    for (const file of scripts) {
      let text = "";
      try {
        text = readFileSync(file, "utf8");
      } catch {
        continue;
      }
      if (text.includes(root)) return { ok: true, scriptsRead: scripts.length };
    }
    return {
      ok: false,
      scriptsRead: scripts.length,
      reason:
        `the built app does not contain the configured sample root (${root}), so it cannot fetch any recording.\n` +
        "   The build is made from the tree it runs in: check that the local env file with VITE_SAMPLE_ROOT is present\n" +
        "   before building (it is gitignored, so a fresh worktree never has one)."
    };
  }
  if (manifestCarriesAbsoluteUrls(manifestText)) return { ok: true, scriptsRead: scripts.length };
  return {
    ok: false,
    scriptsRead: scripts.length,
    reason:
      "no sample root is configured and the shipped manifest carries no absolute addresses, so the app could read its\n" +
      "   catalogue and fetch nothing. Set VITE_SAMPLE_ROOT (gitignored .env.local) and build again."
  };
}
