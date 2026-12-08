export interface CatalogueStatusInput { configured: boolean; loading: boolean; ready: boolean; problems: readonly string[]; assetCount: number; }
export type CataloguePhase = "unconfigured" | "loading" | "failed" | "empty" | "ready";
export interface CatalogueStatus { phase: CataloguePhase; summary: string; detail: string[]; }
export function describeCatalogueStatus(input: CatalogueStatusInput): CatalogueStatus {
  const detail = [...input.problems];
  if (!input.configured) {
    return { phase: "unconfigured", summary: "No sample mirror is configured, so songs play their synthesised tracks only.", detail };
  }
  if (input.loading) {
    return { phase: "loading", summary: "Loading the sample catalogue…", detail };
  }
  if (input.ready && input.assetCount > 0) {
    return { phase: "ready", summary: `Sample catalogue ready — ${input.assetCount} instrument${input.assetCount === 1 ? "" : "s"} available.`, detail };
  }
  if (input.ready && input.assetCount === 0) {
    return { phase: "empty", summary: "The sample catalogue loaded but described no usable instruments.", detail };
  }
  const html = input.problems.some((problem) => /not valid JSON|Unexpected token\s*</i.test(problem));
  return { phase: "failed", summary: html ? "The sample manifest came back as a web page rather than data — usually a stale deployment, not a broken manifest." : "The sample catalogue could not be loaded, so sample-based tracks will stay silent.", detail };
}
export function describeRuntimeStatus(runtime: { configured: boolean; loading: boolean; ready: boolean; problems: readonly string[]; assets: readonly unknown[]; }): CatalogueStatus {
  return describeCatalogueStatus({ configured: runtime.configured, loading: runtime.loading, ready: runtime.ready, problems: runtime.problems, assetCount: runtime.assets.length });
}
export function catalogueNoticeFor(status: CatalogueStatus): { summary: string; detail: string[] } | null {
  if (status.phase === "ready" || status.phase === "loading") return null;
  return { summary: status.summary, detail: status.detail };
}
