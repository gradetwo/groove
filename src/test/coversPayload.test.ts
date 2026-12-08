import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
describe("the covers payload", () => {
  it("passes its own gate on the source tree", () => {
    const output = execFileSync(process.execPath, ["scripts/check_covers_payload.mjs", "--dir=public/covers"], { cwd: path.resolve(__dirname, "../.."), encoding: "utf8" });
    expect(output).toContain("nothing else");
  });
  it("keeps the production tooling out of the published tree", () => {
    expect(fs.existsSync(path.resolve(__dirname, "../../tools/covers/_batch_runner.py"))).toBe(true);
    expect(fs.existsSync(path.resolve(__dirname, "../../public/covers/_batch_runner.py"))).toBe(false);
    expect(fs.existsSync(path.resolve(__dirname, "../../public/covers/_batch_scratch"))).toBe(false);
  });
});
