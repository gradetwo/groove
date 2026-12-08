import { registrySource } from "./helpers/registrySource";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
const patternSource = readFileSync("mcp/pattern.ts", "utf8");
const registryText = registrySource();
describe("the op schema covers the op type", () => {
  it("declares a zod literal for every `op:` in the PatternOp union", () => {
    const union = patternSource.slice(patternSource.indexOf("export type PatternOp"));
    const declared = [...union.matchAll(/\{\s*op:\s*"([a-z_]+)"/g)].map((match) => match[1]);
    expect(declared.length).toBeGreaterThanOrEqual(10);
    const schemas = [...registryText.matchAll(/z\.literal\("([a-z_]+)"\)/g)].map((match) => match[1]);
    const missing = declared.filter((op) => !schemas.includes(op));
    expect(missing, `ops declared but not accepted by the schema: ${missing.join(", ")}`).toEqual([]);
  });
  it("and every op the schema accepts is declared, so neither side can drift alone", () => {
    const union = patternSource.slice(patternSource.indexOf("export type PatternOp"));
    const declared = new Set([...union.matchAll(/\{\s*op:\s*"([a-z_]+)"/g)].map((match) => match[1]));
    const opBlock = registryText.slice(registryText.indexOf("const opSchema"), registryText.indexOf("Turn a genre id into a pattern"));
    const schemas = [...opBlock.matchAll(/z\.literal\("([a-z_]+)"\)/g)].map((match) => match[1]);
    const extra = schemas.filter((op) => !declared.has(op));
    expect(extra, `schema accepts ops the type does not declare: ${extra.join(", ")}`).toEqual([]);
  });
});
