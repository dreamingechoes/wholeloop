// Vitest's report measures files, including their hooks, so a slow scenario cannot hide in the total. A
// file can also be slow because of what the computer does besides, so that is measured before it fails.
import { dirname, relative } from 'node:path'

export const FILE_LIMIT_MS = 20_000
const TOGETHER = 3
const seconds = (ms) => `${(ms / 1000).toFixed(3)}s`

function timings(report, root) {
  if (!Array.isArray(report.testResults) || !report.testResults.length)
    throw new Error('No test file timings were recorded.')
  return report.testResults
    .map(({ name, startTime, endTime }) => {
      const duration = endTime - startTime
      if (typeof name !== 'string' || !Number.isFinite(duration) || duration < 0)
        throw new Error('A test file has no readable duration.')
      return { name: relative(root, name), duration }
    })
    .sort((a, b) => b.duration - a.duration)
}

/**
 * How long these files take with little beside them. Company only makes a file slower, so one that fits
 * in the limit with two others also fits by itself. Only the rest is worth the wait of running alone.
 */
async function measuredAgain(names, root, measure) {
  const own = new Map()
  const run = async (some, workers) => {
    const report = await measure(some, workers)
    if (!report) return
    const how = workers === 1 ? 'alone' : 'with little beside it'
    for (const { name, duration } of timings(report, root)) own.set(name, { duration, how })
  }
  if (names.length > 1) await run(names, TOGETHER)
  const left = names.filter((name) => !(own.get(name)?.duration <= FILE_LIMIT_MS))
  for (const name of left) own.delete(name)
  if (left.length) await run(left, 1)
  return own
}

/** `measure` runs these files again, so many at a time, and gives the report, or nothing when one fails. */
export async function fileBudget(report, root, enforce, measure) {
  const files = timings(report, root)
  // A folder of quick files can grow without any of them ever being among the slowest.
  const folders = new Map()
  for (const { name, duration } of files) {
    const folder = dirname(name)
    folders.set(folder, (folders.get(folder) ?? 0) + duration)
  }
  const slowest = [...folders].sort(([, a], [, b]) => b - a).slice(0, 5)
  const over = enforce ? files.filter(({ duration }) => duration > FILE_LIMIT_MS) : []
  const own = await measuredAgain(
    over.map(({ name }) => name),
    root,
    measure,
  )
  const verdicts = over.map(({ name, duration }) => {
    const only = own.get(name)
    const took = `Test file ${name} took ${seconds(duration)}`
    if (only === undefined)
      return { slow: true, line: `${took}, over 20s, and did not pass when it ran alone.` }
    if (only.duration <= FILE_LIMIT_MS)
      return { line: `${took}, and ${seconds(only.duration)} ${only.how}. The computer was busy.` }
    return {
      slow: true,
      line: `${took}, and ${seconds(only.duration)} alone, over 20s. Split it into smaller scenario files.`,
    }
  })
  return {
    passed: !verdicts.some(({ slow }) => slow),
    lines: [
      ...verdicts.map(({ line }) => line),
      `Total test file time: ${seconds(files.reduce((sum, file) => sum + file.duration, 0))}`,
      'Five slowest test folders:',
      ...slowest.map(([name, duration]) => `  ${seconds(duration)} ${name}`),
      'Five slowest test files:',
      ...files.slice(0, 5).map(({ name, duration }) => `  ${seconds(duration)} ${name}`),
    ],
  }
}
