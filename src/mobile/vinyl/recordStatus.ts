export type RecordStatusKey = | "mobile_player_status_failed" | "mobile_player_status_dropping" | "mobile_player_status_playing" | "mobile_player_status_idle";
export interface RecordStatusInput { playFailed: boolean; isPlaying: boolean; dropping: boolean; }
export function recordStatusKey({ playFailed, isPlaying, dropping }: RecordStatusInput): RecordStatusKey {
  if (playFailed) return "mobile_player_status_failed";
  if (!isPlaying) return "mobile_player_status_idle";
  return dropping ? "mobile_player_status_dropping" : "mobile_player_status_playing";
}
