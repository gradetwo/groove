import { describe, expect, it } from "vitest";
import { spawn, type ChildProcess, type SpawnOptions } from "node:child_process";
import { awaitRendererStart } from "../../mcp/render/worker";
const pipes: SpawnOptions = { stdio: ["ignore", "pipe", "pipe"] };
const start = (command: string, args: string[] = []): ChildProcess => spawn(command, args, pipes);
describe("a dev server that cannot start", () => {
  it("rejects the render instead of letting an unhandled `error` kill the process", async () => {
    await expect(awaitRendererStart(start("/nonexistent/groove-dev-server"), 5_000)).rejects.toThrow(/could not start the dev server/);
  });
  it("still names a child that started and then exited early", async () => {
    await expect(awaitRendererStart(start(process.execPath, ["-e", "process.exit(3)"]), 5_000)).rejects.toThrow(/vite exited early \(3\)/);
  });
  it("resolves when the dev server says it is ready, and hands back no timer to fire later", async () => {
    const child = start(process.execPath, [
      "-e",
      "process.stdout.write('  ➜  Local:   http://127.0.0.1:5199/'); setTimeout(() => {}, 150)",
    ]);
    await expect(awaitRendererStart(child, 5_000)).resolves.toBeUndefined();
    child.kill("SIGKILL");
  });
});
