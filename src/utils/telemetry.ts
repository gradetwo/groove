import { APP_VERSION } from "../version";
export { APP_VERSION };
export interface DiagnosticReport {
  version: string;
  timestamp: string;
  errorName: string;
  errorMessage: string;
  stack?: string;
  componentStack?: string;
  platform: string;
  screenResolution: string;
}
const errorReports: DiagnosticReport[] = [];
export function sanitizeStackTrace(stack?: string): string {
  if (!stack) return "";
  return stack.replace(/\/home\/[a-zA-Z0-9_-]+/g, "/home/***");
}
export function createDiagnosticReport(error: Error, componentStack?: string | null): DiagnosticReport {
  const report: DiagnosticReport = {
    version: APP_VERSION,
    timestamp: new Date().toISOString(),
    errorName: error.name || "Error",
    errorMessage: error.message || "Unknown error",
    stack: sanitizeStackTrace(error.stack),
    componentStack: sanitizeStackTrace(componentStack || undefined),
    platform: typeof navigator !== "undefined" ? navigator.platform || "Unknown" : "Node",
    screenResolution:
      typeof window !== "undefined" ? `${window.innerWidth}x${window.innerHeight}` : "N/A",
  };
  return report;
}
export function reportException(error: Error, errorInfo?: { componentStack?: string | null }): DiagnosticReport {
  const report = createDiagnosticReport(error, errorInfo?.componentStack);
  errorReports.push(report);
  if (errorReports.length > 20) {
    errorReports.shift();
  }
  return report;
}
export function getRecentErrors(): DiagnosticReport[] {
  return [...errorReports];
}
