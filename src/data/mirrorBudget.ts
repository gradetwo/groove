export interface MirrorBudget { plannedBytes: number; storedBytes: number; ceilingBytes: number; }
export interface BudgetVerdict { allowed: boolean; summary: string; }
export function formatBytes(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}
export function checkMirrorBudget({ plannedBytes, storedBytes, ceilingBytes }: MirrorBudget): BudgetVerdict {
  const total = storedBytes + plannedBytes;
  const summary = `would send ${formatBytes(plannedBytes)}, ${formatBytes(storedBytes)} already stored, ceiling ${formatBytes(ceilingBytes)} → ${formatBytes(total)} of ${formatBytes(ceilingBytes)}`;
  if (total >= ceilingBytes) return { allowed: false, summary: `${summary} — refused; raise the ceiling or drop a library before running` };
  return { allowed: true, summary };
}
