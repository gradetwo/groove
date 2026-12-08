import { describe, it, expect } from "vitest";
import { recordStatusKey } from "../mobile/vinyl/recordStatus";
const idle = { playFailed: false, isPlaying: false, dropping: false };
describe("the record's status line", () => {
  it("⭐ says the clip failed even though the transport reads idle, which is what a refusal does", () => {
    expect(recordStatusKey({ ...idle, playFailed: true })).toBe("mobile_player_status_failed");
    expect(recordStatusKey({ playFailed: true, isPlaying: false, dropping: false })).not.toBe("mobile_player_status_idle");
    expect(recordStatusKey({ playFailed: true, isPlaying: true, dropping: true })).toBe("mobile_player_status_failed");
  });
  it("still tells playing, dropping and idle apart when nothing failed", () => {
    expect(recordStatusKey(idle)).toBe("mobile_player_status_idle");
    expect(recordStatusKey({ ...idle, isPlaying: true })).toBe("mobile_player_status_playing");
    expect(recordStatusKey({ ...idle, isPlaying: true, dropping: true })).toBe("mobile_player_status_dropping");
    expect(recordStatusKey({ ...idle, dropping: true })).toBe("mobile_player_status_idle");
  });
  it("names keys from the word table, so both languages are covered by the locale criteria", () => {
    for (const input of [
      { playFailed: true, isPlaying: false, dropping: false },
      { playFailed: false, isPlaying: true, dropping: true },
      { playFailed: false, isPlaying: true, dropping: false },
      idle,
    ]) {
      expect(recordStatusKey(input), "a key, not a sentence").toMatch(/^mobile_player_status_/);
    }
  });
});
