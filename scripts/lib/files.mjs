import { createHash } from "node:crypto";
import { createReadStream, statSync } from "node:fs";
export function hashFile(path) {
  return new Promise((resolve, reject) => {
    const hash = createHash("sha256");
    const stream = createReadStream(path);
    stream.on("error", reject);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("end", () => {
      let bytes;
      try {
        bytes = statSync(path).size;
      } catch (error) {
        reject(error);
        return;
      }
      resolve({ sha256: hash.digest("hex"), bytes });
    });
  });
}
export async function matchesManifestEntry(path, expected) {
  const actual = await hashFile(path);
  const problems = [];
  if (expected.sha256 && actual.sha256 !== expected.sha256) problems.push(`sha256 ${actual.sha256} ≠ ${expected.sha256}`);
  if (typeof expected.bytes === "number" && actual.bytes !== expected.bytes) problems.push(`${actual.bytes} bytes ≠ ${expected.bytes}`);
  return { ok: problems.length === 0, problems, actual };
}
export function fingerprintBytes(bytes) {
  return { sha256: createHash("sha256").update(bytes).digest("hex"), bytes: bytes.length };
}
export function matchManifestEntry(bytes, expected) {
  const actual = fingerprintBytes(bytes);
  const problems = [];
  if (expected.sha256 && actual.sha256 !== expected.sha256) problems.push(`sha256 ${actual.sha256} ≠ ${expected.sha256}`);
  if (typeof expected.bytes === "number" && actual.bytes !== expected.bytes) problems.push(`${actual.bytes} bytes ≠ ${expected.bytes}`);
  return { ok: problems.length === 0, problems, actual };
}
