const TERMS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\bpizz\b/gi, "Plucked"],
  [/\barco\b/gi, "Bowed"],
  [/\bmodwheel\b/gi, "mod wheel"],
  [/\bmw\b/gi, "mod wheel"],
  [/\b(\d)vel\b/gi, "$1 layers"],
  [/\bsus\b/gi, "sustain"],
  [/\bstac\b/gi, "staccato"],
];
const MAP = /\bmaps?\b/i;
export function instrumentDisplayName(name: string): string {
  const separator = " — ";
  const at = name.indexOf(separator);
  let text = at === -1 ? name : name.slice(at + separator.length).trim() || name;
  const wasMap = MAP.test(text);
  for (const [pattern, replacement] of TERMS) text = text.replace(pattern, replacement);
  text = text.replace(/\s+/g, " ").trim();
  text = text.charAt(0).toUpperCase() + text.slice(1);
  if (wasMap) text = `${text.replace(/\s*\bmaps?\b\s*/gi, " ").trim()} · keyswitch map`;
  return text;
}
