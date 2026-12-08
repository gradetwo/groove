import { spawn } from "node:child_process";
export function runWithWatchdog(command, args = [], { limitMs = 900_000, cwd = process.cwd(), env = process.env, onOutput } = {}) {
  return new Promise((resolve) => {
    const startedAt = Date.now();
    const child = spawn(command, args, { cwd, env, detached: true, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    const note = (chunk, sink) => {
      const text = chunk.toString();
      if (sink === "out") stdout += text; else stderr += text;
      if (onOutput) onOutput(text);
    };
    child.stdout.on("data", (c) => note(c, "out"));
    child.stderr.on("data", (c) => note(c, "err"));
    let killedByWatchdog = false;
    const timer = setTimeout(() => {
      killedByWatchdog = true;
      try {
        process.kill(-child.pid, "SIGKILL");
      } catch {
        try { child.kill("SIGKILL"); } catch { /* already gone */ }
      }
    }, limitMs);
    const finish = (code, signal) => {
      clearTimeout(timer);
      resolve({ code, signal, killedByWatchdog, elapsedMs: Date.now() - startedAt, stdout, stderr });
    };
    child.on("error", (error) => { stderr += String(error); finish(null, null); });
    child.on("close", (code, signal) => finish(code, signal));
  });
}
