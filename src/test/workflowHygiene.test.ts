import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
const workflows = () =>
  readdirSync(".github/workflows")
    .filter((name) => name.endsWith(".yml") || name.endsWith(".yaml"))
    .map((name) => join(".github/workflows", name));
function runBlocks(text: string): string[] {
  const lines = text.split("\n");
  const blocks: string[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    const header = lines[i]!.match(/^(\s*)run:\s*[|>][-+]?\s*$/);
    if (!header) continue;
    const indent = header[1]!.length;
    const body: string[] = [];
    for (let j = i + 1; j < lines.length; j += 1) {
      const line = lines[j]!;
      if (line.trim() !== "" && line.search(/\S/) <= indent) break;
      body.push(line);
    }
    blocks.push(body.join("\n"));
  }
  return blocks;
}
describe("workflow hygiene", () => {
  it("every run block is shell-parseable — the check the actions gate cannot make", () => {
    const failures: string[] = [];
    for (const path of workflows()) {
      runBlocks(readFileSync(path, "utf8")).forEach((block, index) => {
        try {
          execFileSync("bash", ["-n"], { input: block, stdio: ["pipe", "pipe", "pipe"] });
        } catch (error) {
          failures.push(`${path} run block #${index + 1}: ${(error as { stderr?: Buffer }).stderr?.toString().trim() ?? "did not parse"}`);
        }
      });
    }
    expect(failures).toEqual([]);
  });
  it("no workflow contains a written API error body", () => {
    const offenders = workflows().filter((path) => {
      const text = readFileSync(path, "utf8");
      return text.includes('"documentation_url"') || text.includes('"message":"No commit found');
    });
    expect(offenders).toEqual([]);
  });
  it("finds the run blocks it claims to check, so a silent extraction failure is impossible", () => {
    const total = workflows().reduce((sum, path) => sum + runBlocks(readFileSync(path, "utf8")).length, 0);
    expect(total).toBeGreaterThan(5);
  });
});
