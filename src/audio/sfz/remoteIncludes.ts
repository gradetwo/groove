import { expandIncludes, type ExpandIncludesResult } from "./includes";
function withTimeout<T>(promise: Promise<T>, ms: number, what: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${what}: no answer within ${ms} ms`)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });
}
export interface RemoteIncludeOptions {
  fetchText: (url: string) => Promise<string>;
  programUrl: string;
  baseUrl?: string;
  maxDepth?: number;
  requestTimeoutMs?: number;
}
export interface RemoteExpandResult extends ExpandIncludesResult { waves: Array<{ fetched: string[]; failed: string[]; missingAfter: number }>; }
export async function expandRemoteIncludes(text: string, options: RemoteIncludeOptions): Promise<RemoteExpandResult> {
  const files = new Map<string, string>([[options.programUrl, text]]);
  const attempted = new Set<string>();
  const failures: string[] = [];
  const read = (path: string) => files.get(path);
  const waves: RemoteExpandResult["waves"] = [];
  let result = expandIncludes(text, read, { path: options.programUrl, maxDepth: options.maxDepth });
  for (;;) {
    const wanted = result.missing.filter((path) => !attempted.has(path));
    if (wanted.length === 0) break;
    const fetchOne = async (path: string): Promise<void> => {
      attempted.add(path);
      try {
        const absolute = /^[a-z][a-z0-9+.-]*:\/\//i.test(path);
        const target = absolute ? path : new URL(path, options.baseUrl ?? options.programUrl).toString();
        files.set(path, await withTimeout(options.fetchText(target), options.requestTimeoutMs ?? 10_000, target));
      } catch (error) {
        failures.push(`${path}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    const window = 8;
    for (let start = 0; start < wanted.length; start += window) {
      await Promise.all(wanted.slice(start, start + window).map((path) => fetchOne(path)));
    }
    result = expandIncludes(text, read, { path: options.programUrl, maxDepth: options.maxDepth });
    waves.push({ fetched: [...wanted], failed: [...failures], missingAfter: result.missing.length });
  }
  return failures.length === 0 ? { ...result, waves } : { ...result, problems: [...result.problems, ...failures], waves };
}
