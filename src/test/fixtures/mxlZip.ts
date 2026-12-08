import { buildMxlZip } from "./mxl_zip.mjs";
export { buildMxlZip };
export function toBase64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64");
}
