export class DurationError extends Error {}
export function audioDurationSeconds(path, { run }) {
  let seconds;
  try {
    seconds = Number(run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", path]).trim());
  } catch (error) {
    throw new DurationError(`could not read ${path}: ${error && error.message ? error.message : String(error)}`);
  }
  if (!Number.isFinite(seconds) || seconds <= 0) {
    throw new DurationError(`${path}: ffprobe reported a duration of ${JSON.stringify(seconds)}`);
  }
  return { seconds, sampleRate: null, samples: null };
}
export function longestDuration(paths, options) {
  const measured = paths.map((path) => ({ path, ...audioDurationSeconds(path, options) }));
  if (measured.length === 0) return null;
  return measured.reduce((longest, entry) => (entry.seconds > longest.seconds ? entry : longest));
}
