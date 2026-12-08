import { Writable } from "node:stream";
export function describeProtocolFrame(chunk: string | Uint8Array): string {
  const text = typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8");
  try {
    const frame = JSON.parse(text) as { id?: unknown; method?: unknown; result?: { path?: unknown; content?: Array<{ text?: unknown }> }; };
    if (typeof frame.method === "string") return `the notification "${frame.method}"`;
    const path = framePath(frame.result);
    return `the reply to request ${String(frame.id ?? "?")}${path ? ` (its file is at ${path})` : ""}`;
  } catch {
    return "a protocol frame";
  }
}
function framePath(result: { path?: unknown; content?: Array<{ text?: unknown }> } | undefined): string | null {
  if (typeof result?.path === "string") return result.path;
  const inner = result?.content?.[0]?.text;
  if (typeof inner !== "string") return null;
  try {
    const parsed = JSON.parse(inner) as { path?: unknown };
    return typeof parsed?.path === "string" ? parsed.path : null;
  } catch {
    return null;
  }
}
export class ProtocolChannel extends Writable {
  private broken: string | null = null;
  constructor(
    private readonly sink: Writable,
    private readonly record: (fact: string) => void
  ) {
    super();
    sink.on("error", (error: NodeJS.ErrnoException) => this.noteBroken(error, true));
    this.on("error", (error: Error) => this.record(`the protocol channel failed (${error.message})`));
  }
  private static codeOf(error: unknown): string {
    const candidate = error as NodeJS.ErrnoException | undefined;
    return candidate?.code ?? (error instanceof Error ? error.message : String(error));
  }
  private noteBroken(error: unknown, announce: boolean): string {
    const code = ProtocolChannel.codeOf(error);
    if (!this.broken) {
      this.broken = code;
      if (announce) {
        this.record(
          `the client closed its side of the stdio pipe (${code}); the server stays alive so it can finish the work it ` +
            `started, but no reply can be delivered on this pipe — replies that cannot be delivered are named below`
        );
      }
    }
    return this.broken;
  }
  override _write(chunk: Buffer, _encoding: BufferEncoding, callback: (error?: Error | null) => void): void {
    let frame: string | null = null;
    const describe = (): string => {
      if (frame === null) frame = describeProtocolFrame(chunk);
      return frame;
    };
    if (this.broken) {
      this.record(`${describe()} was not delivered: the client disconnected (${this.broken})`);
      callback();
      return;
    }
    try {
      this.sink.write(chunk, (error?: Error | null) => {
        if (!error) return;
        const code = this.noteBroken(error, true);
        this.record(`${describe()} was not delivered: the client disconnected (${code})`);
      });
      callback();
    } catch (error) {
      const code = this.noteBroken(error, true);
      this.record(`${describe()} was not delivered: the client disconnected (${code})`);
      callback();
    }
  }
}
export function guardDiagnosticWrites(sink: Writable = process.stderr): void {
  sink.on("error", () => {
    /* nothing to write to, and nothing to write on */
  });
}
function recordOnStderr(fact: string): void {
  try {
    process.stderr.write(`groove-lab MCP: ${fact}\n`);
  } catch {
    /* the diagnostic channel is gone too */
  }
}
export function installStdioGuards(sink: Writable = process.stdout): ProtocolChannel {
  guardDiagnosticWrites();
  return new ProtocolChannel(sink, recordOnStderr);
}
