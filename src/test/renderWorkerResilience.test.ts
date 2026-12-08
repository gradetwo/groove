import { describe, expect, it } from "vitest";
import net from "node:net";
import { aFreePort, renderTimeoutMessage, withRenderTimeout } from "../../mcp/render/worker";
describe("the render worker's port", () => {
  it("asks the system for a port rather than fixing one", async () => {
    const port = await aFreePort();
    expect(port).toBeGreaterThan(1024);
    expect(port).toBeLessThan(65536);
  });
  it("avoids a port that is already taken", async () => {
    const held = net.createServer();
    await new Promise<void>((resolve) => held.listen(0, "127.0.0.1", () => resolve()));
    const taken = (held.address() as net.AddressInfo).port;
    try {
      const chosen = await aFreePort();
      expect(chosen).not.toBe(taken);
    } finally {
      await new Promise<void>((resolve) => held.close(() => resolve()));
    }
  });
  it("still honours a port the caller insists on, because a person debugging wants the URL", async () => {
    const previous = process.env.GROOVE_MCP_PORT;
    process.env.GROOVE_MCP_PORT = "5399";
    try {
      expect(await aFreePort()).toBe(5399);
    } finally {
      if (previous === undefined) delete process.env.GROOVE_MCP_PORT;
      else process.env.GROOVE_MCP_PORT = previous;
    }
  });
});
describe("the render timeout message", () => {
  it("says what was being rendered, how long it had, and that the renderer was reset", () => {
    const message = renderTimeoutMessage("64 bar(s) of chicago-house", 900);
    expect(message).toContain("64 bar(s) of chicago-house");
    expect(message).toContain("900s");
    expect(message).toContain("reset");
  });
});
describe("the render budget", () => {
  it("lets slow work that finishes inside the budget resolve", async () => {
    const slow = new Promise<string>((resolve) => setTimeout(() => resolve("rendered"), 25));
    await expect(withRenderTimeout(slow, "8 bar(s) of custom", 1000)).resolves.toBe("rendered");
  });
  it("rejects a render that stops answering, instead of leaving the caller pending", async () => {
    const never = new Promise<never>(() => {});
    await expect(withRenderTimeout(never, "64 bar(s) of custom", 1000)).rejects.toThrow(/the render of 64 bar\(s\) of custom did not answer within 1s/);
  });
  it("keeps a render's own failure rather than turning it into a timeout", async () => {
    const failed = Promise.reject(new Error('no sample "probe-impulse" for lane "audio"'));
    await expect(withRenderTimeout(failed, "8 bar(s) of custom", 1000)).rejects.toThrow('no sample "probe-impulse"');
  });
});
