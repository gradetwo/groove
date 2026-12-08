import type { SfzRegion } from "./parse";
export { readControlDefaults } from "./parse";
export function regionSoundsAtCc(region: SfzRegion, cc: ReadonlyMap<number, number>): boolean {
  for (const [opcode, raw] of Object.entries(region.opcodes)) {
    const gate = /^(locc|hicc)(\d+)$/.exec(opcode);
    if (!gate) continue;
    const wanted = Number(raw);
    if (!Number.isFinite(wanted)) continue;
    const value = cc.get(Number(gate[2])) ?? 0;
    if (gate[1] === "locc" && value < wanted) return false;
    if (gate[1] === "hicc" && value > wanted) return false;
  }
  return true;
}
export function regionsAtCc(regions: readonly SfzRegion[], cc: ReadonlyMap<number, number>): SfzRegion[] {
  return regions.filter((region) => regionSoundsAtCc(region, cc));
}
