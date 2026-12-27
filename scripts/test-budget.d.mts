export const FILE_LIMIT_MS: number
type Report = { testResults: { name: string; startTime: number; endTime: number }[] }
export function fileBudget(
  report: Report,
  root: string,
  enforce: boolean,
  measure: (names: string[], workers: number) => Promise<Report | undefined>,
): Promise<{ passed: boolean; lines: string[] }>
