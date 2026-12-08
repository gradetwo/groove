export function filterTimelineStories<T extends { genre_ids: string[] }>(
  stories: readonly T[],
  keeps: (genreId: string) => boolean,
): { story: T; genreIds: string[] }[] {
  const out: { story: T; genreIds: string[] }[] = [];
  for (const story of stories) {
    const genreIds = story.genre_ids.filter(keeps);
    if (genreIds.length > 0) out.push({ story, genreIds });
  }
  return out;
}
