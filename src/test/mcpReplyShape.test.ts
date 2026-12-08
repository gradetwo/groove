import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { summariseArrangement } from "../../mcp/arrangement";
import { arrangementSeededFromGenre } from "../data/arrangementProjection";
import { GENRES_MAP } from "../data/genres";
const raw = (path: string) => readFileSync(path, "utf8");
const flat = (path: string) => raw(path).replace(/\s+/g, " ");
const PHRASES: Array<{ file: string; phrase: string; why: string }> = [
  { file: "mcp/render/budget.ts", phrase: "and the reply names it.", why: "\u6e32\u67d3\u56de\u6267\u5fc5\u987b\u7ee7\u7eed\u627f\u8bfa\u70b9\u540d\u843d\u76d8\u6587\u4ef6" },
  { file: "mcp/render/budget.ts", phrase: "GROOVE_MCP_OUT", why: "\u5fc5\u987b\u7ee7\u7eed\u8bf4\u6587\u4ef6\u843d\u5728\u54ea" },
  { file: "mcp/render/budget.ts", phrase: "Measured on this server:", why: "\u6e32\u67d3\u6210\u672c\u5fc5\u987b\u7ee7\u7eed\u4ee5\u5b9e\u6d4b\u8bfb\u6570\u5f00\u5934" },
];
describe("MCP reply shape", () => {
  it("keeps the self-describing sentences", () => {
    const missing = PHRASES.filter(({ file, phrase }) => !raw(file).includes(phrase)).map((p) => p.why);
    expect(missing, `reply-shape sentences missing:\n  ${missing.join("\n  ")}`).toEqual([]);
  });
  it("keeps the arrangement summary's identity ahead of its payload", () => {
    const summary = summariseArrangement("new", arrangementSeededFromGenre("new", Object.values(GENRES_MAP)[0]!));
    const keys = Object.keys(summary);
    expect(
      keys.indexOf("arrangementId"),
      `summariseArrangement buries its identity behind the payload: ${keys.join(", ")}`
    ).toBeLessThan(keys.indexOf("tracks"));
  });
});
