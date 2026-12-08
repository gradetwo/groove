export const DOC_REF_RE =
  /`((?:src|scripts|public|\.github)\/[A-Za-z0-9_./-]+\.(?:ts|tsx|mjs|js|json|css|yml|yaml))`/g;
export const PLANNED_MARKERS = ["新增", "新建", "待建", "计划", "拟", "将新增", "todo", "proposed", "planned", "to be created", "not yet"];
export function looksLikePlanLine(line: string): boolean {
  const lower = line.toLowerCase();
  return PLANNED_MARKERS.some((marker) => lower.includes(marker));
}
export function referencesInDocument(
  source: string
): Array<{ rel: string; line: number; looksPlanned: boolean }> {
  const out: Array<{ rel: string; line: number; looksPlanned: boolean }> = [];
  source.split("\n").forEach((line, idx) => {
    const looksPlanned = looksLikePlanLine(line);
    if (line.includes("\u2717")) return;
    for (const match of line.matchAll(DOC_REF_RE)) {
      out.push({ rel: match[1], line: idx + 1, looksPlanned });
    }
  });
  return out;
}
export interface DocRefPartition {
  resolved: Array<{ rel: string; line: number }>;
  declaredUnbuilt: Array<{ rel: string; line: number; reason: string }>;
  broken: Array<{ rel: string; line: number; looksPlanned: boolean }>;
}
export function partitionDocRefs(
  source: string,
  exists: (rel: string) => boolean,
  declared: ReadonlyMap<string, string> = new Map()
): DocRefPartition {
  const resolved: DocRefPartition["resolved"] = [];
  const declaredUnbuilt: DocRefPartition["declaredUnbuilt"] = [];
  const broken: DocRefPartition["broken"] = [];
  for (const ref of referencesInDocument(source)) {
    if (exists(ref.rel)) {
      resolved.push({ rel: ref.rel, line: ref.line });
    } else if (declared.has(ref.rel)) {
      declaredUnbuilt.push({ rel: ref.rel, line: ref.line, reason: declared.get(ref.rel)! });
    } else {
      broken.push({ rel: ref.rel, line: ref.line, looksPlanned: ref.looksPlanned });
    }
  }
  return { resolved, declaredUnbuilt, broken };
}
