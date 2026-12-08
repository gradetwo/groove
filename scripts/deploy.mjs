#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { sampleRootVerdict } from "./lib/sampleRoot.mjs";
import { clipManifestVerdict } from "./lib/clipManifest.mjs";
import fs from "node:fs";
import path from "node:path";
const ROOT = process.cwd();
const ENV_FILES = [path.join(ROOT, ".env"), path.join(ROOT, ".env.deploy")];
function parseEnvFile(file) {
  const out = {};
  for (const rawLine of fs.readFileSync(file, "utf8").split("\n")) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    out[key] = value;
  }
  return out;
}
const fileEnv = ENV_FILES.reduce(
  (acc, file) => (fs.existsSync(file) ? { ...acc, ...parseEnvFile(file) } : acc),
  {}
);
const env = { ...process.env, ...fileEnv };
const dryRun = process.argv.includes("--dry-run");
const preview = process.argv.includes("--preview");
const previewAliasIndex = process.argv.findIndex((a) => a.startsWith("--preview-alias"));
const previewAlias =
  previewAliasIndex !== -1 && process.argv[previewAliasIndex].includes("=")
    ? process.argv[previewAliasIndex].split("=")[1]
    : previewAliasIndex !== -1 && process.argv[previewAliasIndex + 1]
      ? process.argv[previewAliasIndex + 1]
      : "dev";
if (!env.CLOUDFLARE_API_TOKEN) {
  console.log(
    [
      "\u2139\ufe0f  CLOUDFLARE_API_TOKEN not found in the environment, .env or .env.deploy.",
      "   Falling back to wrangler's own stored authentication.",
      "   If this fails, add it to ./.env (git-ignored) or ./.env.deploy:",
      "     CLOUDFLARE_API_TOKEN=<your token>",
      "     CLOUDFLARE_ACCOUNT_ID=<your account id>   # optional but recommended",
      "   See .env.deploy.example.",
      "",
    ].join("\n")
  );
}
if (!fs.existsSync(path.join(ROOT, "dist", "index.html"))) {
  console.error("\u274c dist/index.html not found \u2014 run `npm run build` first.");
  process.exit(1);
}
const distVersionFile = path.join(ROOT, "dist", "version.json");
if (fs.existsSync(distVersionFile)) {
  let distVersion = null;
  try {
    distVersion = JSON.parse(fs.readFileSync(distVersionFile, "utf8")).version ?? null;
  } catch {
    /* reported below as "unreadable" */
  }
  const pkgVersion = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8")).version;
  if (distVersion !== pkgVersion) {
    console.error(
      [
        "\u274c Stale build: dist is " + (distVersion ?? "unreadable") + " but package.json is " + pkgVersion + ".",
        "   Run \`npm run build\` (or \`npm run deploy\`, which verifies first) so the uploaded assets match the release.",
        "   This guard exists because a version bump after the last build otherwise ships the previous",
        "   release under the new version's name.",
        "",
      ].join("\n")
    );
    process.exit(1);
  }
  console.log("\u2705 dist matches package.json at v" + distVersion);
} else {
  console.warn("\u26a0\ufe0f  dist/version.json is missing, so this deploy cannot be checked against package.json.");
}
const coversCheck = spawnSync(process.execPath, [path.join(ROOT, "scripts", "check_covers_payload.mjs"), "--dir=dist/covers"], { cwd: ROOT, stdio: "inherit" });
if (coversCheck.status !== 0) {
  console.error(
    [
      "",
      "\u274c Refusing to deploy: the covers payload contains something that is not artwork.",
      "   Something in `public/covers/` is not a `<genre>.jpg`, a `<skin>/<genre>.jpg`, `_thumbs/**` or `CREDITS.md`,",
      "   and the build has copied it. Production tooling belongs in `tools/covers/`.",
      "",
    ].join("\n")
  );
  process.exit(1);
}
const bootCheck = spawnSync(process.execPath, [path.join(ROOT, "scripts", "probe_boot.mjs")], { cwd: ROOT, stdio: "inherit" });
if (bootCheck.status !== 0) {
  console.error(
    [
      "",
      "\u274c Refusing to deploy: the built application does not start.",
      "   Run `npm run build` and then `npm run probe:boot`; the probe's message says what the page did instead.",
      "",
    ].join("\n")
  );
  process.exit(1);
}
const args = preview
  ? ["wrangler", "versions", "upload", "--preview-alias", previewAlias]
  : ["wrangler", "deploy", ...(dryRun ? ["--dry-run"] : [])];
console.log(
  `\u25b6\ufe0f  npx ${args.join(" ")}` +
    (preview
      ? `  (preview only \u2014 production traffic is untouched; the URL is the alias URL wrangler prints)`
      : dryRun
        ? " (dry run)"
        : "")
);
const childEnv = { ...env };
if (!childEnv.CLOUDFLARE_API_TOKEN) delete childEnv.CLOUDFLARE_API_TOKEN;
if (!childEnv.CLOUDFLARE_ACCOUNT_ID) delete childEnv.CLOUDFLARE_ACCOUNT_ID;
const WRANGLER_CONFIG_FILES = ["wrangler.toml", "wrangler.json", "wrangler.jsonc"];
const wranglerConfigPath = WRANGLER_CONFIG_FILES.map((file) => path.join(ROOT, file)).find((candidate) =>
  fs.existsSync(candidate)
);
if (!wranglerConfigPath) {
  console.error(
    [
      "\u274c no wrangler configuration in this checkout \u2014 nothing has been deployed.",
      `   Looked for: ${WRANGLER_CONFIG_FILES.join(", ")}`,
      "   The real file is git-ignored because it names *your* worker, so a fresh checkout must create it:",
      "     cp wrangler.toml.example wrangler.toml",
      "   and set `name` to the worker name in your own Cloudflare account.",
      "   Then check the credentials this script also needs:",
      "     npx wrangler whoami     # must not answer \"You are not authenticated\"",
      "   or put CLOUDFLARE_API_TOKEN in ./.env.deploy (see .env.deploy.example).",
      "",
    ].join("\n")
  );
  process.exit(1);
}
const configuredSampleRoot = (() => {
  const fromEnv = (process.env.VITE_SAMPLE_ROOT ?? "").trim();
  if (fromEnv !== "") return fromEnv;
  const localEnv = path.join(ROOT, ".env.local");
  if (!fs.existsSync(localEnv)) return "";
  const line = fs .readFileSync(localEnv, "utf8") .split("\n")
    .find((candidate) => candidate.startsWith("VITE_SAMPLE_ROOT="));
  return line ? line.slice("VITE_SAMPLE_ROOT=".length).trim() : "";
})();
const shippedManifestPath = path.join(ROOT, "public", "samples", "manifest.json");
const sampleRootCheck = sampleRootVerdict({ distDir: path.join(ROOT, "dist"), envRoot: configuredSampleRoot, manifestText: fs.existsSync(shippedManifestPath) ? fs.readFileSync(shippedManifestPath, "utf8") : "" });
if (!sampleRootCheck.ok) {
  console.error(
    [
      "\u274c the built app cannot reach its samples \u2014 nothing has been deployed.",
      `   ${sampleRootCheck.reason}`,
      `   Read ${sampleRootCheck.scriptsRead ?? 0} built script(s) under dist/, including lazy chunks.`,
      "",
    ].join("\n")
  );
  process.exit(1);
}
const clipManifestPath = path.join(ROOT, "public", "genre-clips.json");
const clipManifestCheck = clipManifestVerdict({ manifestText: fs.existsSync(clipManifestPath) ? fs.readFileSync(clipManifestPath, "utf8") : "", root: configuredSampleRoot });
if (!clipManifestCheck.ok) {
  console.error(
    [
      "\u274c the phone shell's clips do not point at the configured mirror \u2014 nothing has been deployed.",
      `   ${clipManifestCheck.reason}`,
      "",
    ].join("\n")
  );
  process.exit(1);
}
const res = spawnSync("npx", args, { cwd: ROOT, stdio: "inherit", env: childEnv });
if ((res.status ?? 1) !== 0) {
  const combined = `${res.stdout ?? ""}${res.stderr ?? ""}`;
  if (/not authenticated|authentication error|10000|Invalid API Token/i.test(String(combined))) {
    console.error(
      [
        "",
        "\u274c Wrangler is not authenticated.",
        "   Either run `npx wrangler login`, or create ./.env.deploy with",
        "   CLOUDFLARE_API_TOKEN=<token> (see .env.deploy.example).",
      ].join("\n")
    );
  }
}
process.exit(res.status ?? 1);
