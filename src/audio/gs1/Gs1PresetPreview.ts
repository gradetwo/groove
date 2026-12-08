import { Gs1VoicePool, type Gs1VoicePoolOptions } from "./Gs1VoicePool";
import { GS1_PATCH_PREFIX } from "./gs1PatchCode";
import type { MixTrackId } from "../../data/genreMix";
export interface PresetPreviewOptions extends Gs1VoicePoolOptions { context: BaseAudioContext; dest: AudioNode; role?: MixTrackId; genreId?: string | null; }
export interface PreviewOutcome { sounded: boolean; problem?: string; }
const PREVIEW_SLOT = -1;
export class Gs1PresetPreview {
  private readonly pool: Gs1VoicePool;
  private readonly role: MixTrackId;
  private disposed = false;
  constructor(private readonly options: PresetPreviewOptions) {
    this.role = options.role ?? "lead";
    this.pool = new Gs1VoicePool(options.context, options);
    if (options.genreId !== undefined) this.pool.setGenre(options.genreId);
  }
  async play(shareCode: string, midi = 60, seconds = 1.2): Promise<PreviewOutcome> {
    if (this.disposed) return { sounded: false, problem: "the preview was closed" };
    if (!shareCode.startsWith(GS1_PATCH_PREFIX)) {
      return { sounded: false, problem: `not a share code: it must start with "${GS1_PATCH_PREFIX}"` };
    }
    this.pool.releaseAll();
    const ready = await this.pool.ensureTrack(PREVIEW_SLOT, this.role, null, this.options.dest);
    if (!ready) return { sounded: false, problem: "the synth voices could not be started (is GS-1 routing on?)" };
    const sounded = this.pool.tryPlay(PREVIEW_SLOT, this.role, null, [{ note: midi, time: 0, duration: Math.max(0.05, seconds), velocity: 100 }], this.options.dest, shareCode);
    if (!sounded) {
      const status = this.pool.status().find((row) => row.trackIdx === PREVIEW_SLOT) as { problem?: string } | undefined;
      return { sounded: false, problem: status?.problem ?? "the patch could not be voiced" };
    }
    return { sounded: true };
  }
  stop(): void {
    if (!this.disposed) this.pool.releaseAll();
  }
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.pool.releaseAll();
    this.pool.dispose();
  }
}
