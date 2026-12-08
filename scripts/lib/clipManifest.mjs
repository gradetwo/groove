function originOf(url) {
  try {
    return new URL(String(url)).origin;
  } catch {
    return null;
  }
}
export function clipManifestVerdict({ manifestText, root }) {
  const configured = (root ?? "").trim().replace(/\/+$/, "");
  const wanted = originOf(configured);
  if (!wanted) {
    return {
      ok: false,
      reason:
        "no mirror root is configured, so the shipped clip manifest cannot be checked against one.\n" +
        "   Set VITE_SAMPLE_ROOT (gitignored .env.local), or pass --root=, and build again.",
    };
  }
  let manifest;
  try {
    manifest = JSON.parse(manifestText ?? "");
  } catch (error) {
    return { ok: false, reason: `the clip manifest is not valid JSON: ${String(error?.message ?? error)}` };
  }
  const clips = manifest?.clips;
  if (!Array.isArray(clips) || clips.length === 0) {
    // An explicitly empty manifest is a decision, not an accident: the clips
    // were rendered by an older engine and are offline until re-rendered.
    // genreClips.test.ts sanctions the same shape; an empty list with no
    // reason is still refused.
    if (Array.isArray(clips) && typeof manifest?.emptyReason === "string" && manifest.emptyReason.trim()) {
      return { ok: true, checked: 0, hosts: [], emptyReason: manifest.emptyReason };
    }
    return { ok: false, reason: "the clip manifest lists no clips, so the phone shell has nothing to play." };
  }
  const wrong = new Map();
  for (const clip of clips) {
    const origin = originOf(clip?.url);
    if (origin === wanted) continue;
    const key = origin ?? "(not absolute)";
    wrong.set(key, (wrong.get(key) ?? 0) + 1);
  }
  const hosts = [...new Set(clips.map((clip) => originOf(clip?.url)).filter(Boolean))];
  if (wrong.size === 0) return { ok: true, checked: clips.length, hosts };
  const found = [...wrong.entries()].map(([host, count]) => `${host} (${count} clip${count === 1 ? "" : "s"})`).join(", ");
  return {
    ok: false,
    checked: clips.length,
    hosts,
    reason:
      `${wrong.size === 1 ? "a host" : "hosts"} other than the configured mirror serve these clips: ${found}.\n` +
      `   The configured mirror is ${configured}, and the app inlines it — a clip at another host is silence.\n` +
      "   Re-point the manifest from the shard manifests rather than editing 159 lines by hand:\n" +
      `   node scripts/build_genre_clips.mjs --merge --base ${configured}`,
  };
}
