export function describeError(error: unknown): string {
  if (error instanceof Error) return error.message || error.name;
  if (typeof error === "string") return error;
  if (error === undefined || error === null) return "an unrecognised failure with no message";
  try {
    const text = JSON.stringify(error);
    return typeof text === "string" && text.length > 0 ? text : String(error);
  } catch {
    return String(error);
  }
}
