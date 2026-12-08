const INTERESTING = [
  "note_polyphony",
  "amplitude_oncc",
  "amplitude",
  "one_shot",
  "off_by",
  "off_mode",
  "tune_cc",
  "tune",
  "loop_mode",
  "group",
  "group_label",
  "seq_length",
  "seq_position",
  "locc",
  "hicc",
  "sw_",
  "xfin_lokey",
] as const;
export interface SfzParameterRow { opcode: string; value: string; regions: number; inherited: boolean; }
export function summariseSfzParameters(
  regions: readonly { opcodes: Record<string, string>; inherited?: Record<string, string> }[]
): SfzParameterRow[] {
  const seen = new Map<string, SfzParameterRow>();
  for (const region of regions) {
    const own = region.opcodes ?? {};
    const inherited = region.inherited ?? {};
    for (const [opcode, value] of Object.entries({ ...inherited, ...own })) {
      if (!INTERESTING.some((wanted) => opcode === wanted || opcode.startsWith(wanted))) continue;
      const fromParent = own[opcode] === undefined && inherited[opcode] !== undefined;
      const key = `${opcode}=${value}=${fromParent}`;
      const row = seen.get(key);
      if (row) row.regions += 1;
      else seen.set(key, { opcode, value, regions: 1, inherited: fromParent });
    }
  }
  return [...seen.values()].sort((a, b) => b.regions - a.regions || a.opcode.localeCompare(b.opcode));
}
