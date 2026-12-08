export interface SearchableInstrument { assetId: string; name: string; program?: string; }
export function normaliseForSearch(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}
const haystackCache = new WeakMap<SearchableInstrument, { name: string; assetId: string; program: string | undefined; text: string }>();
function haystackFor(instrument: SearchableInstrument): string {
  const cached = haystackCache.get(instrument);
  if (cached && cached.name === instrument.name && cached.assetId === instrument.assetId && cached.program === instrument.program) {
    return cached.text;
  }
  const text = normaliseForSearch(`${instrument.name} ${instrument.assetId} ${instrument.program ?? ""}`);
  haystackCache.set(instrument, { name: instrument.name, assetId: instrument.assetId, program: instrument.program, text });
  return text;
}
export function instrumentMatches(instrument: SearchableInstrument, query: string): boolean {
  const needle = normaliseForSearch(query);
  if (needle === "") return true;
  const haystack = haystackFor(instrument);
  const words = needle.split(" ");
  for (let i = 0; i < words.length; i++) {
    if (!haystack.includes(words[i]!)) return false;
  }
  return true;
}
export function filterInstruments<T extends SearchableInstrument>(instruments: readonly T[], query: string): T[] {
  const needle = normaliseForSearch(query);
  if (needle === "") return instruments.slice();
  const words = needle.split(" ");
  const wLen = words.length;
  const out: T[] = [];
  for (let i = 0; i < instruments.length; i++) {
    const inst = instruments[i]!;
    const haystack = haystackFor(inst);
    let ok = true;
    for (let w = 0; w < wLen; w++) {
      if (!haystack.includes(words[w]!)) {
        ok = false;
        break;
      }
    }
    if (ok) out.push(inst);
  }
  return out;
}
