import http from "node:http";
import fs from "node:fs";
import path from "node:path";
const PORT = Number(process.env.PROBE_PORT || 4318);
const FILE = path.join(process.cwd(), "scratch", "scroll-probe.html");
if (!fs.existsSync(FILE)) {
  console.error(`❌ ${FILE} is missing — the probe page is the point of this script.`);
  process.exit(1);
}
const server = http.createServer((req, res) => {
  const body = fs.readFileSync(FILE);
  res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
  res.end(body);
});
server.listen(PORT, "127.0.0.1", () => {
  console.log(`▶️  scroll probe: http://127.0.0.1:${PORT}`);
  console.log("   Open it in macOS Chrome and scroll with two fingers.");
  console.log("   Note the FIRST pane where scrolling stops — and check the console for a log line.");
  console.log("   Ctrl+C to stop.");
});
