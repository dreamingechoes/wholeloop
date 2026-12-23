// Vitest's report measures files, including their hooks, so a slow scenario cannot hide in the total.
import { dirname, relative } from 'node:path'

export const FILE_LIMIT_MS = 20_000
const seconds = (ms) => `${(ms / 1000).toFixed(3)}s`
export function fileBudget(report, root, enforce) {
  if (!Array.isArray(report.testResults) || !report.testResults.length)
    throw new Error('No test file timings were recorded.')
  const files = report.testResults
    .map(({ name, startTime, endTime }) => {
      const duration = endTime - startTime
      if (typeof name !== 'string' || !Number.isFinite(duration) || duration < 0)
        throw new Error('A test file has no readable duration.')
      return { name: relative(root, name), duration }
    })
    .sort((a, b) => b.duration - a.duration)
  // A folder of quick files can grow without any of them ever being among the slowest.
  const folders = new Map()
  for (const { name, duration } of files) {
    const folder = dirname(name)
    folders.set(folder, (folders.get(folder) ?? 0) + duration)
  }
  const slowest = [...folders].sort(([, a], [, b]) => b - a).slice(0, 5)
  const over = enforce ? files.filter(({ duration }) => duration > FILE_LIMIT_MS) : []
  return {
    passed: !over.length,
    lines: [
      ...over.map(
        ({ name, duration }) =>
          `Test file ${name} took ${seconds(duration)}, over 20s. Split it into smaller scenario files.`,
      ),
      `Total test file time: ${seconds(files.reduce((sum, file) => sum + file.duration, 0))}`,
      'Five slowest test folders:',
      ...slowest.map(([name, duration]) => `  ${seconds(duration)} ${name}`),
      'Five slowest test files:',
      ...files.slice(0, 5).map(({ name, duration }) => `  ${seconds(duration)} ${name}`),
    ],
  }
}
