// Coverage stays with the approved slice, so later edits to the working PRD cannot expand its scope.
import type { Slice } from '../state/events.js'

const NAME = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/

/**
 * What a slice says that it covers, or null when some part of the line is not understood. Leaving
 * that part out in silence would leave work out too.
 */
export function parseCoverage(line: string): NonNullable<Slice['covers']> | null {
  const acceptance = new Set<number>()
  const metrics = new Set<string>()
  let flag: string | undefined
  for (const part of line.split(';').map((part) => part.trim())) {
    const criteria = /^acceptance\s+(.+)$/i.exec(part)?.[1]
    const instrumentation = /^instruments\s+(.+)$/i.exec(part)?.[1]
    const adds = /^adds flag\s+(\S+)$/i.exec(part)?.[1]
    if (criteria !== undefined) {
      for (const entry of criteria.split(',').map((entry) => entry.trim())) {
        const index = Number(entry)
        if (!/^[1-9]\d*$/.test(entry) || !Number.isSafeInteger(index)) return null
        acceptance.add(index)
      }
    } else if (instrumentation !== undefined) {
      for (const name of instrumentation.split(',').map((name) => name.trim())) {
        if (!NAME.test(name)) return null
        metrics.add(name)
      }
    } else if (adds && !flag && NAME.test(adds)) flag = adds
    else return null
  }
  return { acceptance: [...acceptance], metrics: [...metrics], ...(flag ? { flag } : {}) }
}
