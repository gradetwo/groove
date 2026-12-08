const DEFINE_HEAD = /(?:^|\s)#define\s+(\$[A-Za-z_][A-Za-z0-9_]*)(?=\s)/;
export interface InlineDefine { start: number; name: string; value: string; head: number; tail: number; }
export function nextInlineDefine(line: string, from = 0): InlineDefine | null {
  const match = DEFINE_HEAD.exec(line.slice(from));
  if (!match || match.index === undefined) return null;
  const rawStart = from + match.index;
  const head = line[rawStart] === "#" ? rawStart : rawStart + 1;
  const afterName = from + match.index + match[0]!.length;
  const afterSpace = line.slice(afterName).replace(/^[ \t]+/, "");
  const valueLength = afterSpace.search(/\s/);
  if (afterSpace === "") return null;
  const value = valueLength === -1 ? afterSpace : afterSpace.slice(0, valueLength);
  const tail = valueLength === -1 ? line.length : afterName + (line.length - afterName - afterSpace.length) + valueLength;
  return { start: from + match.index, name: match[1]!, value, head, tail };
}
export function splitInlineDefines(line: string): { pieces: Array<{ at: number; text: string }>; defines: Array<{ at: number; name: string; value: string }>; found: boolean; } {
  const pieces: Array<{ at: number; text: string }> = [];
  const defines: Array<{ at: number; name: string; value: string }> = [];
  let cursor = 0;
  let found = false;
  for (;;) {
    const next = nextInlineDefine(line, cursor);
    if (!next) break;
    found = true;
    if (next.head > cursor) pieces.push({ at: cursor, text: line.slice(cursor, next.head) });
    defines.push({ at: next.head, name: next.name, value: next.value });
    cursor = next.tail;
  }
  if (!found) return { pieces: [{ at: 0, text: line }], defines: [], found: false };
  if (cursor < line.length) pieces.push({ at: cursor, text: line.slice(cursor) });
  pieces.sort((a, b) => a.at - b.at);
  defines.sort((a, b) => a.at - b.at);
  return { pieces, defines, found: true };
}
export function definedNamesAt(token: string, defined: ReadonlySet<string> | ReadonlyMap<string, string>): string[] {
  const names: string[] = [];
  const has = (name: string) => (defined instanceof Map ? defined.has(name) : (defined as ReadonlySet<string>).has(name));
  for (let end = token.length; end >= 2; end -= 1) {
    const candidate = token.slice(0, end);
    if (has(candidate)) names.push(candidate);
  }
  return names;
}
export interface DefineResult { text: string; defines: Array<{ name: string; value: string }>; unresolved: string[]; }
const USED = /\$[A-Za-z_][A-Za-z0-9_]*/g;
export function applyDefines(source: string): DefineResult {
  const defines = new Map<string, string>();
  const declared: Array<{ name: string; value: string }> = [];
  const unresolved = new Set<string>();
  const out: string[] = [];
  for (const line of source.split("\n")) {
    const { pieces, defines: found, found: any } = splitInlineDefines(line);
    if (!any) {
      out.push(substitute(line, defines, unresolved));
      continue;
    }
    const stream: Array<{ at: number; text?: string; define?: { name: string; value: string } }> = [
      ...pieces.map((piece) => ({ at: piece.at, text: piece.text })),
      ...found.map((define) => ({ at: define.at, define: { name: define.name, value: define.value } })),
    ].sort((a, b) => a.at - b.at);
    const rendered: string[] = [];
    for (const step of stream) {
      if (step.define) {
        const value = substitute(step.define.value, defines, unresolved);
        defines.set(step.define.name, value);
        declared.push({ name: step.define.name, value });
        continue;
      }
      rendered.push(substitute(step.text ?? "", defines, unresolved));
    }
    while (rendered.length > 0 && rendered[rendered.length - 1]!.trim() === "") rendered.pop();
    while (rendered.length > 0 && rendered[0]!.trim() === "") rendered.shift();
    out.push(rendered.join(""));
  }
  return { text: out.join("\n"), defines: declared, unresolved: [...unresolved] };
}
export function substituteVariables(text: string, defines: ReadonlyMap<string, string>): { text: string; unresolved: string[] } {
  const unresolved: string[] = [];
  const names = new Set(defines.keys());
  const out = text.replace(USED, (token) => {
    const candidates = definedNamesAt(token, names);
    if (candidates.length === 0) {
      unresolved.push(token);
      return token;
    }
    const name = candidates[0]!;
    return `${defines.get(name)!}${token.slice(name.length)}`;
  });
  return { text: out, unresolved };
}
function substitute(line: string, defines: ReadonlyMap<string, string>, unresolved: Set<string>): string {
  const names = new Set(defines.keys());
  return line.replace(USED, (token) => {
    const candidates = definedNamesAt(token, names);
    if (candidates.length === 0) {
      unresolved.add(token);
      return token;
    }
    const name = candidates[0]!;
    return `${defines.get(name)!}${token.slice(name.length)}`;
  });
}
