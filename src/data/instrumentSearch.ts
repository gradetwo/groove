export interface SearchableInstrument { assetId: string; name: string; program?: string; }
export function normaliseForSearch(text: string): string {
  return text .toLowerCase() .replace(/[^a-z0-9]+/g, " ") .trim();
}
export function instrumentMatches(instrument: SearchableInstrument, query: string): boolean {
  const needle = normaliseForSearch(query);
  if (needle === "") return true;
  const haystack = normaliseForSearch([instrument.name, instrument.assetId, instrument.program ?? ""].join(" "));
  return needle.split(" ").every((word) => haystack.includes(word));
}
export function filterInstruments<T extends SearchableInstrument>(instruments: readonly T[], query: string): T[] {
  return instruments.filter((instrument) => instrumentMatches(instrument, query));
}
