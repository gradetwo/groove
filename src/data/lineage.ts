import { GenreRelation, RelationType } from "../types/genre";
import { GENRE_RELATIONS } from "./relations";
import { GENRE_INDEX_MAP } from "./index/loader";
export interface LineageSibling { id: string; type: RelationType; weight: number; description?: { en: string; zh: string }; }
export interface LineageGroups { ancestors: LineageSibling[]; descendants: LineageSibling[]; related: LineageSibling[]; }
const EMPTY: LineageGroups = { ancestors: [], descendants: [], related: [] };
function known(id: string): boolean {
  return Boolean(GENRE_INDEX_MAP[id]);
}
export function getLineage(
  genreId: string,
  relations: GenreRelation[] = GENRE_RELATIONS
): LineageGroups {
  if (!genreId) return { ...EMPTY };
  const ancestors: LineageSibling[] = [];
  const descendants: LineageSibling[] = [];
  const related: LineageSibling[] = [];
  const seen = new Map<string, LineageSibling>();
  const push = (bucket: LineageSibling[], sibling: LineageSibling) => {
    if (sibling.id === genreId || !known(sibling.id)) return;
    const existing = seen.get(sibling.id);
    if (existing && existing.weight >= sibling.weight) return;
    if (existing) {
      for (const list of [ancestors, descendants, related]) {
        const at = list.indexOf(existing);
        if (at !== -1) list.splice(at, 1);
      }
    }
    seen.set(sibling.id, sibling);
    bucket.push(sibling);
  };
  for (const relation of relations) {
    const isOutgoing = relation.source === genreId;
    const isIncoming = relation.target === genreId;
    if (!isOutgoing && !isIncoming) continue;
    const otherId = isOutgoing ? relation.target : relation.source;
    const sibling: LineageSibling = { id: otherId, type: relation.type, weight: relation.weight, description: relation.description };
    switch (relation.type) {
      case "origin_from":
        if (isIncoming) push(ancestors, sibling);
        else push(descendants, sibling);
        break;
      case "derived_to":
        if (isOutgoing) push(descendants, sibling);
        else push(ancestors, sibling);
        break;
      default:
        push(related, sibling);
        break;
    }
  }
  const byWeight = (a: LineageSibling, b: LineageSibling) => b.weight - a.weight || a.id.localeCompare(b.id);
  return { ancestors: ancestors.sort(byWeight), descendants: descendants.sort(byWeight), related: related.sort(byWeight) };
}
export function getLineageList(genreId: string, limit = 8, relations?: GenreRelation[]): LineageSibling[] {
  const groups = getLineage(genreId, relations);
  return [...groups.ancestors, ...groups.descendants, ...groups.related].slice(0, limit);
}
