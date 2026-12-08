import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
export function registrySource(): string {
  return readdirSync("mcp")
    .filter((name) => /^registry.*\.ts$/.test(name) || name === "toolKit.ts")
    .sort()
    .map((name) => readFileSync(join("mcp", name), "utf8"))
    .join("\n");
}
