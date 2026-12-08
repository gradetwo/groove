import { splitInlineDefines, substituteVariables } from "./defines";
export interface IncludeReader { (path: string): string | undefined; }
export interface ExpandIncludesResult {
  text: string;
  problems: string[];
  included: string[];
  sources: Array<{ from: number; to: number; file: string }>;
  missing: string[];
}
function resolvePath(fromPath: string, wanted: string): string {
  if (wanted.startsWith("/") || /^[a-zA-Z]+:/.test(wanted)) return wanted;
  const directory = fromPath.includes("/") ? fromPath.slice(0, fromPath.lastIndexOf("/")) : "";
  const parts = `${directory}/${wanted}`.split("/");
  const out: string[] = [];
  for (const part of parts) {
    if (part === "" || part === ".") continue;
    if (part === "..") out.pop();
    else out.push(part);
  }
  return out.join("/");
}
const INCLUDE = /#include\s+"([^"]+)"/g;
function substitute(line: string, defines: Map<string, string>): string {
  return substituteVariables(line, defines).text;
}
function includePath(rootPath: string, wanted: string): string {
  if (wanted.startsWith("/") || /^[a-zA-Z]+:/.test(wanted)) return wanted;
  return resolvePath(rootPath, wanted);
}
function sourceFileFor(runs: ReadonlyArray<{ from: number; to: number; file: string }>, line: number): string | undefined {
  for (const run of runs) if (line >= run.from && line < run.to) return run.file;
  return undefined;
}
export function expandIncludes(
  text: string,
  read: IncludeReader,
  {
    path = "",
    maxDepth = 8,
    stack = [] as string[],
    defines = new Map<string, string>(),
  }: { path?: string; maxDepth?: number; stack?: string[]; defines?: Map<string, string> } = {}
): ExpandIncludesResult {
  const problems: string[] = [];
  const included: string[] = [];
  const missing: string[] = [];
  const lines = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
  const out: string[] = [];
  const sources: Array<{ from: number; to: number; file: string }> = [];
  const pushLine = (line: string, file: string): void => {
    const last = sources[sources.length - 1];
    if (last && last.file === file && last.to === out.length) last.to = out.length + 1;
    else sources.push({ from: out.length, to: out.length + 1, file });
    out.push(line);
  };
  const stripComment = (line: string): string => line.replace(/\/\/.*$/, "");
  const chain = stack.length > 0 ? stack : [path];
  lines.forEach((rawLine, index) => {
    const line = stripComment(rawLine);
    const { pieces, defines: found, found: anyDefine } = splitInlineDefines(line);
    const withoutDefines = anyDefine ? pieces.map((piece) => piece.text).join("") : line;
    if (anyDefine) {
      for (const define of found) {
        defines.set(define.name, substitute(define.value, defines));
      }
      if (withoutDefines.trim() === "") return;
    }
    const includes = [...withoutDefines.matchAll(INCLUDE)].filter((match) => match.index !== undefined);
    if (includes.length === 0) {
      pushLine(substitute(withoutDefines, defines), path);
      return;
    }
    const bare = includes.length > 0 && withoutDefines.replace(INCLUDE, "").trim() === "";
    let cursor = 0;
    let mine = "";
    let ownLength = 0;
    const contributions: Array<{ file: string; length: number }> = [];
    const where = `${path || "<root>"}:${index + 1}`;
    for (const match of includes) {
      const start = match.index!;
      const own = substitute(withoutDefines.slice(cursor, start), defines);
      mine += own;
      ownLength += own.length;
      cursor = start + match[0]!.length;
      const wanted = includePath(chain[0]!, match[1]!);
      if (chain.includes(wanted)) {
        problems.push(`${where}: circular include of "${wanted}" (already reading ${chain.join(" → ")})`);
        continue;
      }
      if (chain.length >= maxDepth) {
        problems.push(`${where}: include depth ${chain.length + 1} exceeds maxDepth ${maxDepth} at "${wanted}"`);
        continue;
      }
      const child = read(wanted);
      if (child === undefined) {
        if (!missing.includes(wanted)) missing.push(wanted);
        problems.push(`${where}: included file "${wanted}" was not found`);
        continue;
      }
      const nested = expandIncludes(child, read, { path: wanted, maxDepth, stack: [...chain, wanted], defines });
      if (bare) {
        for (const [offset, line] of nested.text.split("\n").entries()) {
          pushLine(line, sourceFileFor(nested.sources, offset) ?? wanted);
        }
      } else {
        mine += nested.text;
        contributions.push({ file: wanted, length: nested.text.length });
      }
      problems.push(...nested.problems);
      included.push(wanted, ...nested.included);
    missing.push(...nested.missing);
    missing.splice(0, missing.length, ...new Set(missing));
    }
    const tail = substitute(withoutDefines.slice(cursor), defines);
    mine += tail;
    ownLength += tail.length;
    if (!bare) {
      const winner = contributions.reduce<{ file: string; length: number } | null>(
        (best, entry) => (entry.length > (best?.length ?? -1) ? { file: entry.file, length: entry.length } : best),
        null
      );
      pushLine(mine, winner !== null && winner.length > ownLength ? winner.file : path);
    }
  });
  return { text: out.join("\n"), problems, included, missing, sources };
}
