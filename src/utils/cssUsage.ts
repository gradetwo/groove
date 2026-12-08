export function stripCssComments(css: string): string {
  return css
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
    .replace(/^\s*\/\/[^\n]*$/gm, (m) => m.replace(/[^\n]/g, " "));
}
export function declaredClasses(cssCode: string): Map<string, number> {
  const found = new Map<string, number>();
  const lineAt = (index: number) => cssCode.slice(0, index).split("\n").length;
  const record = (block: string, index: number) => {
    const line = lineAt(index);
    for (const cls of block.matchAll(/\.([a-z][a-z0-9_-]*)/gi)) {
      if (!found.has(cls[1])) found.set(cls[1], line);
    }
  };
  let buf = "";
  let inComment = false;
  for (let i = 0; i < cssCode.length; i += 1) {
    const ch = cssCode[i];
    if (inComment) {
      if (ch === "*" && cssCode[i + 1] === "/") {
        inComment = false;
        i += 1;
      }
      continue;
    }
    if (ch === "/" && cssCode[i + 1] === "*") {
      inComment = true;
      i += 1;
      continue;
    }
    if (ch === "{") {
      const prelude = buf.trim();
      if (prelude && !prelude.startsWith("@")) record(prelude, i);
      buf = "";
      continue;
    }
    if (ch === "}" || ch === ";") {
      buf = "";
      continue;
    }
    if (ch === "@") {
      buf = "";
      continue;
    }
    buf += ch;
  }
  return found;
}
export function declaredClassesInSource(css: string): Map<string, number> {
  return declaredClasses(stripCssComments(css));
}
export function partitionByUsage(
  declared: Map<string, number>,
  corpus: string
): { referenced: Array<{ cls: string; line: number }>; unreferenced: Array<{ cls: string; line: number }>; } {
  const referenced: Array<{ cls: string; line: number }> = [];
  const unreferenced: Array<{ cls: string; line: number }> = [];
  for (const [cls, line] of [...declared.entries()].sort((a, b) => a[1] - b[1])) {
    (corpus.includes(cls) ? referenced : unreferenced).push({ cls, line });
  }
  return { referenced, unreferenced };
}
