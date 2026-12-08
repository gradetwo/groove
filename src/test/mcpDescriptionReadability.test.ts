import { registrySource } from "./helpers/registrySource";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
const source = registrySource();
function descriptions(): Array<{ name: string; text: string }> {
  const found: Array<{ name: string; text: string }> = [];
  const nameAt = /^ {4}name: "([a-z0-9_]+)",$/gm;
  let match: RegExpExecArray | null;
  const starts: Array<{ name: string; at: number }> = [];
  while ((match = nameAt.exec(source))) starts.push({ name: match[1], at: match.index });
  starts.forEach((entry, index) => {
    const end = index + 1 < starts.length ? starts[index + 1].at : source.length;
    const block = source.slice(entry.at, end);
    const text = /\bdescription:\s*\n?\s*"((?:[^"\\]|\\.)*)"/s.exec(block)?.[1];
    if (text) found.push({ name: entry.name, text });
  });
  return found;
}
const longestSentence = (text: string) => Math.max(...text.replace(/\*/g, "").split(/(?<=[.!?])\s+/).map((part) => part.length));
describe("the tool descriptions stay readable", () => {
  it("⭐ finds the descriptions at all, so a silent extraction failure cannot pass", () => {
    const all = descriptions();
    expect({ atLeast: all.length >= 80, names: all.length > 0 }).toEqual({ atLeast: true, names: true });
  });
  it("⭐ no description grows a sentence longer than the longest one measured today", () => {
    const CAP = 195;
    const over = descriptions()
      .map((entry) => ({ name: entry.name, longest: longestSentence(entry.text) }))
      .filter((entry) => entry.longest > CAP)
      .map((entry) => `${entry.name} (${entry.longest})`);
    expect({ over, atMost: descriptions().length }).toEqual({ over: [], atMost: descriptions().length });
  });
  it("⭐ and nothing above one hundred and ninety unless it contains a list", () => {
    const sentences = source .split(/^ {4}name: "[a-z0-9_]+",/m) .slice(1)
      .flatMap((block) => {
        const m = /\bdescription:\s*\n?\s*"((?:[^"\\]|\\.)*)"/s.exec(block);
        if (!m) return [];
        return [...m[1].matchAll(/[^.!?]+[.!?]?/g)].map((x) => x[0].trim()).filter((x) => x.length > 0);
      });
    const listy = (sentence: string) =>
      (sentence.match(/\([^()]*\)/g) ?? []).some((group) => (group.match(/,/g) ?? []).length >= 7);
    const over = sentences.filter((x) => x.length > 190);
    const exempted = over.filter(listy);
    const offending = over.filter((x) => !listy(x));
    expect({ offending }).toEqual({ offending: [] });
    expect({ exempted: exempted.length }).toEqual({ exempted: 0 });
  });
});
