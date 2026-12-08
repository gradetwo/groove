import { browserSampleDecoder } from "./browserSampleGraph";
import { createSampleLoader, type SampleLoader } from "./sampleLoader";
import type { SampleAsset } from "../data/sampleCatalogue";
interface CachedLoader { catalogue: readonly SampleAsset[]; loader: SampleLoader; }
const perContext = new WeakMap<BaseAudioContext, CachedLoader>();
let loaderBuilds = 0;
export function sharedSamplerLoader(context: BaseAudioContext, catalogue: readonly SampleAsset[]): SampleLoader {
  const cached = perContext.get(context);
  if (cached && cached.catalogue === catalogue) return cached.loader;
  const loader = createSampleLoader(browserSampleDecoder(context), catalogue);
  perContext.set(context, { catalogue, loader });
  loaderBuilds += 1;
  return loader;
}
export function sharedSamplerLoaderBuilds(): number {
  return loaderBuilds;
}
export function __resetSharedSamplerLoaderBuilds(): void {
  loaderBuilds = 0;
}
