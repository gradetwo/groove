import { readFileSync, existsSync } from "node:fs";
const pkg = JSON.parse(readFileSync("package.json", "utf8"));
const ARTIFACT = "dist-mcp/groove-mcp.mjs";
if (!existsSync(ARTIFACT)) {
  console.error(`❌ ${ARTIFACT} is missing — run \`npm run mcp:build\`.`);
  process.exit(1);
}
const text = readFileSync(ARTIFACT, "utf8");
const prefix = `${pkg.version.split(".").slice(0, 2).join(".")}.`;
const versions = [...new Set(text.match(/\b\d+\.\d+\.\d+\b/g) ?? [])].filter((v) => v.startsWith(prefix));
if (!versions.includes(pkg.version)) {
  console.error(`❌ ${ARTIFACT} was built from another version (found ${versions.join(", ") || "none"}; source is ${pkg.version}) — run \`npm run mcp:build\`.`);
  process.exit(1);
}
console.log(`✅ the MCP artifact carries the source version (${pkg.version}).`);
