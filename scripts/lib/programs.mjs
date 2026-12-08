export function programsFrom(sfzPaths) {
  const groups = new Map();
  for (const path of sfzPaths) {
    const withoutExtension = path.replace(/\.sfz$/i, "");
    const slash = withoutExtension.lastIndexOf("/");
    const directory = slash === -1 ? "" : withoutExtension.slice(0, slash + 1);
    const file = (slash === -1 ? withoutExtension : withoutExtension.slice(slash + 1)).replace(/\s+-\s+.*$/, "");
    const base = `${directory}${file}`;
    if (!groups.has(base)) groups.set(base, []);
    groups.get(base).push(path);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([base, variants]) => ({
      sfz: variants.find((variant) => / - Keyswitch\.sfz$/i.test(variant)) ?? [...variants].sort()[0],
      name: (base.split("/").pop() ?? base).replace(/^\d+\s*[-_ ]\s*/, "").replace(/[-_]+/g, " ").trim(),
    }));
}
