import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { TOOLS } from "../../mcp/registry";
import { createMcpArrangement } from "../../mcp/arrangement";
import { RENDER_BUDGET_MS, NAVIGATION_BUDGET_MS, RENDER_PROGRESS_HEARTBEAT_MS, RENDER_BUDGET_TEMPLATE, CLIENT_TIMEOUT_CLAUSE, renderBudgetSentence, renderCostSentence } from "../../mcp/render/budget";
import { createFrameProgress, createRenderProgress, runWithProgress } from "../../mcp/render/progress";
const renderCalls = vi.hoisted(() => [] as Array<Record<string, unknown>>);
const renderStub = vi.hoisted(() => ({ emit: undefined as undefined | ((reporter: unknown) => void) }));
vi.mock(new URL("../../mcp/render/worker.ts", import.meta.url).pathname, () => ({
  renderAudio: async (_pattern: unknown, options: Record<string, unknown>) => {
    renderCalls.push(options);
    const reporter = options.progress as { report: (progress: number, message: string) => void } | undefined;
    if (renderStub.emit) {
      renderStub.emit(reporter);
      return {};
    }
    throw new Error("stub: this test does not start a browser");
  },
  renderStems: async () => {
    throw new Error("stub: this test does not start a browser");
  },
  auditionInstrumentNote: async () => {
    throw new Error("stub: this test does not start a browser");
  },
  analyseWavFile: () => {
    throw new Error("stub: this test does not read WAVs");
  },
}));
const freshArrangementId = () => createMcpArrangement({}).arrangementId;
const asError = async (call: unknown) => {
  const reply = (await call) as { isError?: boolean } | undefined;
  if (!reply?.isError) throw new Error("expected a failure reply");
  throw new Error(JSON.stringify(reply));
};
const RENDER_TOOLS = ["render_arrangement", "render_arrangement_stems"];
const toolNamed = (name: string) => {
  const tool = TOOLS.find((candidate) => candidate.name === name);
  expect(tool, `${name} is not declared`).toBeTruthy();
  return tool!;
};
function recordNotifications() {
  const sent: Array<{ token: string | number; progress: number; total: number | undefined; message: string }> = [];
  return {
    sent,
    notify: (token: string | number, progress: number, total: number | undefined, message: string) =>
      sent.push({ token, progress, total, message }),
  };
}
describe("the render budget a caller reads is the budget the code enforces", () => {
  it("derives every stated number from RENDER_BUDGET_MS rather than typing it again", () => {
    const sentence = renderBudgetSentence();
    expect(sentence).toContain(String(Math.round(RENDER_BUDGET_MS / 1000)));
    expect(sentence).not.toContain("{seconds}");
    expect(sentence).not.toContain("{minutes}");
    expect(sentence).not.toContain("{navSeconds}");
    expect(RENDER_BUDGET_TEMPLATE).toContain("{seconds}");
    expect(sentence).toContain(String(Math.round(NAVIGATION_BUDGET_MS / 1000)));
    expect(RENDER_BUDGET_MS).toBe(900_000);
  });
  it("states the client's timeout as the other ceiling, in every rendering tool", () => {
    for (const name of RENDER_TOOLS) {
      const description = toolNamed(name).description;
      expect(description, `${name} must state the budget`).toContain(renderBudgetSentence());
      expect(description, `${name} must state the wrong-timeout failure`).toContain(CLIENT_TIMEOUT_CLAUSE);
      expect(description, `${name} must say a progressToken is how progress is asked for`).toContain("progressToken");
    }
  });
  it("says what drives the duration, from the measurements", () => {
    const cost = renderCostSentence();
    expect(cost).toContain("17.18");
    expect(cost).toContain("125.56");
    expect(cost).toContain("0.7");
    expect(cost).toContain("1.45");
    for (const name of RENDER_TOOLS) {
      expect(toolNamed(name).description, `${name} must quote the measured cost`).toContain(cost);
    }
    // `render_song` is the one render that cannot quote a per-bar cost for the whole song, and it says so rather than
    // letting the preview's figure stand in for a measurement nobody took.
  });
  it("names the two things that drive duration, so the number is inferable rather than guessed", () => {
    for (const name of ["render_arrangement"]) {
      const bars = toolNamed(name).inputSchema.bars?.description ?? "";
      expect(bars, `${name}.bars must say it moves the duration`).toContain("drives the duration");
    }
    expect(toolNamed("render_arrangement").inputSchema.sampleRate?.description ?? "").toContain("drives the duration");
  });
  it("wraps both render paths in the budget, not only the single-render one", () => {
    const worker = readFileSync("mcp/render/worker.ts", "utf8");
    const budgeted = worker.match(/withRenderTimeout\(/g) ?? [];
    expect(budgeted.length, "renderAudio and renderStems are the two paths that wait on a page").toBe(2);
    expect(worker).toContain("options.renderTimeoutMs ?? RENDER_BUDGET_MS");
    expect(worker).not.toContain("900_000");
  });
});
describe("progress is emitted when it is asked for, and never when it is not", () => {
  afterEach(() => {
    vi.useRealTimers();
  });
  it("a request with a progress token produces at least one notification", () => {
    const { sent, notify } = recordNotifications();
    const reporter = createRenderProgress("tok-1", notify);
    expect(reporter).toBeDefined();
    void runWithProgress(reporter, "rendering 8 bar(s) of chicago-house", () => new Promise<void>(() => {}));
    expect(sent).toHaveLength(1);
    expect(sent[0]?.token).toBe("tok-1");
    expect(sent[0]?.total).toBe(RENDER_BUDGET_MS);
    expect(sent[0]?.message).toContain("rendering 8 bar(s) of chicago-house");
  });
  it("keeps saying it is working while the render is inside one uninterruptible call", async () => {
    vi.useFakeTimers();
    const { sent, notify } = recordNotifications();
    void runWithProgress(createRenderProgress(7, notify), "rendering 8 bar(s) of chicago-house", () => new Promise<void>(() => {}));
    await vi.advanceTimersByTimeAsync(16_000);
    expect(sent.length, "a render longer than the heartbeat must not be silent").toBeGreaterThanOrEqual(2);
    expect(sent.some((entry) => entry.message.includes("still working"))).toBe(true);
    expect(sent.map((entry) => entry.progress)).toEqual([...sent.map((entry) => entry.progress)].sort((a, b) => a - b));
    expect(sent[1]?.token).toBe(7);
  });
  it("a request with no progress token produces none", () => {
    const { sent, notify } = recordNotifications();
    const reporter = createRenderProgress(undefined, notify);
    expect(reporter, "no token means no reporter to hand a render").toBeUndefined();
    reporter?.report(0, "rendering");
    expect(sent).toEqual([]);
  });
  it("stops the heartbeat when the work it belongs to ends", async () => {
    vi.useFakeTimers();
    const { sent, notify } = recordNotifications();
    let finish: () => void = () => {};
    const work = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const running = runWithProgress(createRenderProgress("tok-2", notify), "rendering", () => work);
    await vi.advanceTimersByTimeAsync(31_000);
    const duringWork = sent.length;
    expect(duringWork).toBeGreaterThanOrEqual(3);
    finish();
    await running;
    await vi.advanceTimersByTimeAsync(120_000);
    expect(sent.length).toBe(duringWork);
  });
  it("still finishes the work, and stops the heartbeat, when the notification path throws", async () => {
    vi.useFakeTimers();
    const reporter = createRenderProgress("tok-3", () => {
      throw new Error("the client hung up");
    });
    const running = runWithProgress(reporter, "rendering", async () => {
      await new Promise((resolve) => setTimeout(resolve, 30_000));
      return "audio";
    });
    await vi.advanceTimersByTimeAsync(31_000);
    await expect(running).resolves.toBe("audio");
  });
});
describe("the render tools hand the reporter to the renderer", () => {
  it("passes this request's reporter into renderAudio rather than dropping it", async () => {
    renderCalls.length = 0;
    const { notify } = recordNotifications();
    const progress = createRenderProgress("tok-4", notify);
    expect(progress).toBeDefined();
    await expect(asError(toolNamed("render_arrangement").handler({ arrangementId: freshArrangementId() }, { progress }))).rejects.toThrow("stub: this test does not start a browser");
    expect(renderCalls).toHaveLength(1);
    expect(renderCalls[0]?.progress).toBe(progress);
  });
  it("drops the reporter when the context has none", async () => {
    renderCalls.length = 0;
    await expect(asError(toolNamed("render_arrangement").handler({ arrangementId: freshArrangementId() }, {}))).rejects.toThrow("stub");
    expect(renderCalls).toHaveLength(1);
    expect("progress" in (renderCalls[0] ?? {})).toBe(false);
  });
  it("drops the reporter when a caller invokes the handler with no context at all", async () => {
    renderCalls.length = 0;
    await expect(asError(toolNamed("render_arrangement").handler({ arrangementId: freshArrangementId() }))).rejects.toThrow("stub");
    expect(renderCalls).toHaveLength(1);
    expect("progress" in (renderCalls[0] ?? {})).toBe(false);
  });
});
async function withProgressClient<T>(
  run: (call: (meta?: Record<string, unknown>) => Promise<{ isError?: boolean }>, received: unknown[]) => Promise<T>
): Promise<T> {
  const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
  const { InMemoryTransport } = await import("@modelcontextprotocol/sdk/inMemory.js");
  const { ProgressNotificationSchema } = await import("@modelcontextprotocol/sdk/types.js");
  const { createServer } = await import("../../mcp/server");
  const server = createServer();
  const client = new Client({ name: "progress-probe", version: "1.0.0" });
  const received: unknown[] = [];
  client.setNotificationHandler(ProgressNotificationSchema, (notification) => {
    received.push(notification.params);
  });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  try {
    const call = (meta?: Record<string, unknown>) =>
      client.callTool({ name: "render_arrangement", arguments: { arrangementId: freshArrangementId() }, ...(meta ? { _meta: meta } : {}) }) as Promise<{ isError?: boolean }>;
    return await run(call, received);
  } finally {
    await client.close();
    await server.close();
  }
}
describe("the server turns a request's progressToken into notifications", () => {
  it("sends notifications/progress when the request carries a token", async () => {
    renderStub.emit = (reporter) => (reporter as { report: (n: number, m: string) => void }).report(0, "starting the renderer (Vite + Chromium)");
    try {
      await withProgressClient(async (call, received) => {
        const result = await call({ progressToken: 4242 });
        expect(result.isError, "the stub returns a rendered file, so the call succeeds").toBeFalsy();
        const notifications = received as Array<{ progressToken?: string | number; progress?: number; message?: string }>;
        expect(notifications.length, "a token-carrying render must not be silent").toBeGreaterThanOrEqual(1);
        expect(notifications[0]?.progressToken).toBe(4242);
        expect(notifications[0]?.message).toContain("starting the render");
      });
    } finally {
      renderStub.emit = undefined;
    }
  });
  it("sends none when the request carries no token", async () => {
    renderStub.emit = (reporter) => (reporter as { report?: unknown } | undefined)?.report;
    try {
      await withProgressClient(async (call, received) => {
        const result = await call();
        expect(result.isError).toBeFalsy();
        expect(received, "a token-less render must be silent").toEqual([]);
      });
    } finally {
      renderStub.emit = undefined;
    }
  });
});
describe("the frame-counted progress channel the headless host uses", () => {
  it("emits the first frame, then never faster than the heartbeat, and nothing without a token", () => {
    const { sent, notify } = recordNotifications();
    const reporter = createRenderProgress("tok-frames", notify);
    expect(reporter).toBeDefined();
    let clock = 1_000;
    const report = createFrameProgress(reporter, (frames, total) => `rendering ${frames} of ${total} frames`, () => clock);
    report(1_000, 10_000);
    clock += RENDER_PROGRESS_HEARTBEAT_MS - 1;
    report(2_000, 10_000);
    clock += 1;
    report(3_000, 10_000);
    expect(sent.map((entry) => entry.progress)).toEqual([1_000, 3_000]);
    expect(sent.every((entry) => entry.total === 10_000)).toBe(true);
    const silent = createFrameProgress(undefined, () => "never sent", () => clock);
    silent(10_000, 10_000);
    expect(sent).toHaveLength(2);
  });
  it("counts frames rather than budget milliseconds, and never sends a total below its progress", () => {
    const { sent, notify } = recordNotifications();
    const reporter = createRenderProgress("tok-unit", notify)!;
    reporter.reportOf(0, undefined, "starting the Node Web Audio host");
    reporter.reportOf(8_000, 8_000, "render finished; writing the file");
    expect(sent[0]).toEqual({ token: "tok-unit", progress: 0, total: undefined, message: "starting the Node Web Audio host" });
    expect(sent[1]).toEqual({ token: "tok-unit", progress: 8_000, total: 8_000, message: "render finished; writing the file" });
    reporter.report(250, "phase");
    expect(sent[2]?.total).toBe(RENDER_BUDGET_MS);
    reporter.reportOf(9_000, 8_000, "impossible");
    expect(sent).toHaveLength(3);
  });
});
