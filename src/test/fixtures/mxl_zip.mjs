import { zipSync, strToU8 } from "fflate";
export function buildMxlZip(files, options = {}) {
  const variant = options.variant ?? "container";
  const mimetype = variant === "wrong-mimetype" ? "application/zip" : "application/vnd.recordare.musicxml";
  const entries = { mimetype: [strToU8(mimetype), { level: 0 }] };
  if (variant === "container") {
    const root = files[options.rootIndex ?? 0][0];
    entries["META-INF/container.xml"] = strToU8(
      `<?xml version="1.0" encoding="UTF-8"?><container><rootfiles><rootfile full-path="${root}" media-type="application/vnd.recordare.musicxml+xml"/></rootfiles></container>`
    );
  }
  for (const [name, text] of files) entries[name] = strToU8(text);
  return zipSync(entries);
}
