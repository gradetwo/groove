import { readFileSync } from "node:fs";
import { analyseWavFile } from "./analysis";
export interface AnalysisJob { path: string; only?: { discontinuities?: boolean }; }
export function readAnalysisJob(): AnalysisJob {
  const jobPath = process.env.GROOVE_ANALYSIS_JOB;
  if (!jobPath) throw new Error("GROOVE_ANALYSIS_JOB is not set, so there is no analysis to run");
  const parsed = JSON.parse(readFileSync(jobPath, "utf8")) as Partial<AnalysisJob>;
  if (typeof parsed.path !== "string" || parsed.path.length === 0) {
    throw new Error("the analysis job carries no path");
  }
  return { path: parsed.path, ...(parsed.only === undefined ? {} : { only: parsed.only }) };
}
export async function runAnalysisJob(): Promise<void> {
  const job = readAnalysisJob();
  const result = await analyseWavFile(job.path, job.only);
  process.stdout.write(JSON.stringify(result));
}
