export interface RenderChunk { fromBar: number; toBar: number; }
export function planRenderChunks(totalBars: number, boundaries: readonly number[] = [], maxBars = 64): RenderChunk[] {
  const total = Math.max(0, Math.floor(totalBars));
  if (total === 0) return [];
  const cap = Math.max(1, Math.floor(maxBars));
  const inside = [...new Set(boundaries.map((bar) => Math.floor(bar)).filter((bar) => bar > 0 && bar < total))].sort((a, b) => a - b);
  const chunks: RenderChunk[] = [];
  let from = 0;
  for (const cut of [...inside, total]) {
    while (cut - from > cap) {
      chunks.push({ fromBar: from, toBar: from + cap });
      from += cap;
    }
    if (cut > from) {
      chunks.push({ fromBar: from, toBar: cut });
      from = cut;
    }
  }
  return chunks;
}
