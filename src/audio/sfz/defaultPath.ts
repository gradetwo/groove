export function resolveSamplePath(sample: string, defaultPath: string | undefined): string {
  if (sample === "") return sample;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(sample) || sample.startsWith("/")) return sample;
  const leaf = sample.replace(/\\/g, "/");
  if (leaf.startsWith("/")) return leaf;
  if (defaultPath === undefined || defaultPath === "") return leaf;
  const base = defaultPath.replace(/\\/g, "/").replace(/\/+$/, "");
  return base === "" ? leaf.replace(/^\/+/, "") : `${base}/${leaf.replace(/^\/+/, "")}`;
}
export function defaultPathFrom(opcodes: Readonly<Record<string, string | undefined>>): string | undefined {
  const value = opcodes.default_path?.trim();
  return value === undefined || value === "" ? undefined : value;
}
export function isAbsolutePath(value: string): boolean {
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(value) || value.startsWith("/") || /^[a-zA-Z]+:/.test(value);
}
export function samplePathRelativeToProgram(sample: string, declaredIn: string | undefined, programPath: string): string {
  if (sample === "" || declaredIn === undefined || declaredIn === "") return sample;
  if (isAbsolutePath(sample)) return sample;
  const segments = (value: string): string[] => value.replace(/\\/g, "/").split("/").filter((part) => part !== "" && part !== ".");
  const directoryOf = (value: string): string[] => (value.includes("/") ? segments(value.slice(0, value.lastIndexOf("/"))) : []);
  const programDirectory = directoryOf(programPath);
  const position = [...directoryOf(declaredIn)];
  for (const part of segments(sample)) {
    if (part !== "..") {
      position.push(part);
      continue;
    }
    if (position.length === 0) return sample;
    position.pop();
  }
  let shared = 0;
  while (shared < programDirectory.length && shared < position.length && programDirectory[shared] === position[shared]) shared += 1;
  return [...Array<string>(programDirectory.length - shared).fill(".."), ...position.slice(shared)].join("/");
}
function libraryPathOf(programUrl: string, sourcePath: string): string | undefined {
  if (sourcePath === "" || isAbsolutePath(sourcePath)) return sourcePath === "" ? undefined : sourcePath;
  const urlSegments = programUrl.replace(/[?#].*$/, "").split("/").filter((part) => part !== "");
  if (urlSegments.length === 0) return undefined;
  const sourceSegments = sourcePath.replace(/\\/g, "/").split("/").filter((part) => part !== "" && part !== ".");
  for (let at = 0; at < sourceSegments.length; at += 1) {
    const marker = sourceSegments[at]!;
    const index = urlSegments.lastIndexOf(marker);
    if (index === -1) continue;
    return [...urlSegments.slice(index), ...sourceSegments.slice(at + 1)].join("/");
  }
  return undefined;
}
