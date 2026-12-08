export interface TextRun { text: string; bold: boolean; }
export function splitBoldRuns(input: string): TextRun[] {
  if (!input) return [];
  const runs: TextRun[] = [];
  let rest = input;
  while (rest.length > 0) {
    const open = rest.indexOf("**");
    if (open === -1) break;
    const close = rest.indexOf("**", open + 2);
    if (close === -1) break;
    if (open > 0) runs.push({ text: rest.slice(0, open), bold: false });
    const inner = rest.slice(open + 2, close);
    if (inner.trim().length === 0) runs.push({ text: `**${inner}**`, bold: false });
    else runs.push({ text: inner, bold: true });
    rest = rest.slice(close + 2);
  }
  if (rest.length > 0) runs.push({ text: rest, bold: false });
  return runs;
}
