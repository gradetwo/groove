function huffman(count: number, repeatStr: string): string {
  let e = repeatStr;
  for (; count > 1; count--) e += repeatStr;
  return e;
}
export const SILENCE_MP3_DATA_URI =
  "data:audio/mpeg;base64,//uQx" +
  huffman(23, "A") +
  "WGluZwAAAA8AAAACAAACcQCA" +
  huffman(16, "gICA") +
  huffman(66, "/") +
  "8AAABhTEFNRTMuMTAwA8MAAAAAAAAAABQgJAUHQQAB9AAAAnGMHkkI" +
  huffman(320, "A") +
  "//sQxAADgnABGiAAQBCqgCRMAAgEAH" +
  huffman(15, "/") +
  "7+n/9FTuQsQH//////2NG0jWUGlio5gLQTOtIoeR2WX////X4s9Atb/JRVCbBUpeRUq" +
  huffman(18, "/") +
  "9RUi0f2jn/+xDECgPCjAEQAABN4AAANIAAAAQVTEFNRTMuMTAw" +
  huffman(97, "V") +
  "Q==";
export function isIosDevice(): boolean {
  if (typeof window === "undefined" || typeof navigator === "undefined") return false;
  const ua = navigator.userAgent.toLowerCase();
  return (
    (ua.includes("iphone") && !ua.includes("like iphone")) ||
    (ua.includes("ipad") && !ua.includes("like ipad")) ||
    (ua.includes("ipod") && !ua.includes("like ipod")) ||
    (ua.includes("mac os x") && navigator.maxTouchPoints > 0)
  );
}
export class IosAudioUnlocker {
  private static instance: IosAudioUnlocker | null = null;
  private channelTag: HTMLAudioElement | null = null;
  private audioContext: AudioContext | null = null;
  private isIOS: boolean = false;
  private isInitialized: boolean = false;
  private isUnlocked: boolean = false;
  private userActionHandler: (() => void) | null = null;
  private visibilityHandler: (() => void) | null = null;
  private stateChangeHandler: (() => void) | null = null;
  private constructor() {
    if (typeof window !== "undefined") {
      this.isIOS = isIosDevice();
    }
  }
  public static getInstance(): IosAudioUnlocker {
    if (!IosAudioUnlocker.instance) {
      IosAudioUnlocker.instance = new IosAudioUnlocker();
    }
    return IosAudioUnlocker.instance;
  }
  public setAudioContext(ctx: AudioContext | null): void {
    this.audioContext = ctx;
    if (ctx && this.isUnlocked && ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }
  }
  public unlock(): void {
    if (typeof window === "undefined") return;
    if (this.audioContext && this.audioContext.state === "suspended") {
      this.audioContext.resume().catch(() => {});
    }
    if (this.isIOS) {
      this.startMediaChannel();
    }
  }
  private startMediaChannel(): void {
    if (typeof document === "undefined") return;
    try {
      if (!this.channelTag) {
        const audio = document.createElement("audio");
        audio.setAttribute("x-webkit-airplay", "deny");
        audio.setAttribute("playsinline", "true");
        audio.setAttribute("webkit-playsinline", "true");
        (audio as any).disableRemotePlayback = true;
        audio.controls = false;
        audio.preload = "auto";
        audio.loop = true;
        audio.src = SILENCE_MP3_DATA_URI;
        audio.volume = 0.01;
        audio.load();
        this.channelTag = audio;
      }
      if (this.channelTag && this.channelTag.paused) {
        const playPromise = this.channelTag.play();
        if (playPromise) {
          playPromise
            .then(() => {
              this.isUnlocked = true;
            })
            .catch(() => {
              this.destroyChannelTag();
            });
        }
      }
    } catch (e) {
      console.warn("[IosAudioUnlocker] Could not initialize silent media channel:", e);
    }
  }
  private destroyChannelTag(): void {
    if (this.channelTag) {
      try {
        this.channelTag.pause();
        this.channelTag.src = "about:blank";
        this.channelTag.load();
      } catch {}
      this.channelTag = null;
    }
  }
  public init(): void {
    if (typeof window === "undefined" || this.isInitialized) return;
    this.isInitialized = true;
    const events = ["click", "touchstart", "touchend", "pointerdown", "keydown"];
    this.userActionHandler = () => {
      this.unlock();
    };
    events.forEach((evt) => {
      window.addEventListener(evt, this.userActionHandler!, { capture: true, passive: true });
    });
    const resumeIfNotRunning = () => {
      const ctx = this.audioContext;
      if (!ctx) return;
      if ((ctx.state as string) !== "running") ctx.resume().catch(() => {});
    };
    this.visibilityHandler = () => {
      if (document.hidden || !document.hasFocus()) {
        if (this.isIOS) this.destroyChannelTag();
        return;
      }
      if (this.isIOS) this.startMediaChannel();
      resumeIfNotRunning();
    };
    const stateChangeHandler = () => {
      if (!document.hidden) resumeIfNotRunning();
    };
    this.stateChangeHandler = stateChangeHandler;
    document.addEventListener("visibilitychange", this.visibilityHandler);
    window.addEventListener("focus", this.visibilityHandler);
    window.addEventListener("blur", this.visibilityHandler);
    this.audioContext?.addEventListener?.("statechange", stateChangeHandler);
  }
  public dispose(): void {
    if (typeof window === "undefined") return;
    if (this.stateChangeHandler) {
      this.audioContext?.removeEventListener?.("statechange", this.stateChangeHandler);
      this.stateChangeHandler = null;
    }
    if (this.userActionHandler) {
      const events = ["click", "touchstart", "touchend", "pointerdown", "keydown"];
      events.forEach((evt) => {
        window.removeEventListener(evt, this.userActionHandler!, { capture: true } as any);
      });
      this.userActionHandler = null;
    }
    if (this.visibilityHandler) {
      document.removeEventListener("visibilitychange", this.visibilityHandler);
      window.removeEventListener("focus", this.visibilityHandler);
      window.removeEventListener("blur", this.visibilityHandler);
      this.visibilityHandler = null;
    }
    this.destroyChannelTag();
    this.isInitialized = false;
    this.isUnlocked = false;
    this.audioContext = null;
  }
}
export function initIosAudioUnlock(audioContext?: AudioContext | null): IosAudioUnlocker {
  const unlocker = IosAudioUnlocker.getInstance();
  unlocker.init();
  if (audioContext) {
    unlocker.setAudioContext(audioContext);
  }
  return unlocker;
}
