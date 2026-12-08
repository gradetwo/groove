export const SILENT_RENDER_PEAK_THRESHOLD = 1e-6;
export interface ChannelDataBuffer { readonly numberOfChannels: number; readonly length: number; getChannelData(channel: number): Float32Array; }
export function bufferPeak(buffer: ChannelDataBuffer): number {
  let peak = 0;
  for (let channel = 0; channel < buffer.numberOfChannels; channel += 1) {
    const data = buffer.getChannelData(channel);
    for (let i = 0; i < data.length; i += 1) {
      const value = Math.abs(data[i]!);
      if (value > peak) peak = value;
    }
  }
  return peak;
}
export function bufferHasAudio(
  buffer: ChannelDataBuffer,
  threshold: number = SILENT_RENDER_PEAK_THRESHOLD
): boolean {
  if (buffer.numberOfChannels <= 0) return false;
  return bufferPeak(buffer) > threshold;
}
