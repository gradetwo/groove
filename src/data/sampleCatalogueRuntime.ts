import type { SampleAsset } from "./sampleCatalogue";
import { catalogueFromManifestText } from "./sampleCatalogue";
import { storedUserLibraries } from "./userLibraryStore";
export interface CatalogueRuntime {
  assets: readonly SampleAsset[];
  problems: readonly string[];
  ready: boolean;
  configured: boolean;
  loading: boolean;
  load(): Promise<{ assets: SampleAsset[]; problems: string[] }>;
}
export interface CatalogueRuntimeOptions {
  root?: string;
  manifestUrl?: string;
  fetchImpl?: (url: string) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>;
}
export function createCatalogueRuntime(options: CatalogueRuntimeOptions = {}): CatalogueRuntime {
  const root = options.root ?? "";
  const manifestUrl = options.manifestUrl ?? "/samples/manifest.json";
  const fetchImpl = options.fetchImpl ?? ((url: string) => fetch(url));
  let assets: SampleAsset[] = [];
  let problems: string[] = [];
  let ready = false;
  let inFlight: Promise<{ assets: SampleAsset[]; problems: string[] }> | null = null;
  const load = async () => {
    if (!root) return { assets: [], problems: [] };
    if (inFlight) return inFlight;
    inFlight = (async () => {
      try {
        const response = await fetchImpl(manifestUrl);
        if (!response.ok) {
          problems = [`manifest: ${response.status} from ${manifestUrl}`];
          return { assets: [], problems: [...problems] };
        }
        const parsed = catalogueFromManifestText(await response.text(), root, storedUserLibraries());
        assets = parsed.assets;
        problems = parsed.problems;
        ready = true;
        return { assets: parsed.assets, problems: parsed.problems };
      } catch (error) {
        problems = [`manifest: ${error && (error as Error).message ? (error as Error).message : String(error)}`];
        return { assets: [], problems: [...problems] };
      } finally {
        inFlight = null;
      }
    })();
    return inFlight;
  };
  return { get assets() { return assets; }, get configured() { return root !== ""; }, get loading() { return inFlight !== null; }, get problems() { return problems; }, get ready() { return ready; }, load };
}
export const appCatalogueRuntime = createCatalogueRuntime({ root: typeof import.meta !== "undefined" && import.meta.env ? String(import.meta.env.VITE_SAMPLE_ROOT ?? "") : "" });
