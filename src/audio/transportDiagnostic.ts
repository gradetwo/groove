export type TransportProbe = (url: string) => Promise<unknown>;
export const noCorsProbe: TransportProbe = (url) => fetch(url, { mode: "no-cors" });
export async function transportNote(url: string, probe: TransportProbe = noCorsProbe): Promise<string | undefined> {  try {
    await probe(url);
  } catch {
    return undefined;
  }
  return (
    ` — the address does not answer cross-origin: the same URL fetched in \`no-cors\` mode succeeds, so the host is up and serving this object, ` +
    `and the response is missing the CORS header that a page on another origin needs (for the project's R2 mirror the bucket's CORS policy ` +
    `supplies it — see docs/R2_UPLOAD.md §2)`
  );
}
