// Which version of wl wrote the records last. Records only go forward (#783): an older wl skips the lines that
// it does not know, so it would act on half of the truth and could write over the rest.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { CliError, EXIT } from '../shared/errors.js'
import { VERSION } from '../version.js'

const fileOf = (store: string) => join(store, 'version.json')

const numbers = (version: string) => version.split(/[.+-]/, 3).map(Number)

/** Above 0 when `a` is later than `b`. With two parts, a patch counts as the same version. */
function compared(a: string, b: string, parts: number): number {
  const [left, right] = [numbers(a), numbers(b)]
  for (let part = 0; part < parts; part++) {
    const difference = (left[part] ?? 0) - (right[part] ?? 0)
    if (difference) return difference
  }
  return 0
}

/** The version that wrote in this store last, or null when none left its name. */
export function writtenBy(store: string): string | null {
  const file = fileOf(store)
  if (!existsSync(file)) return null
  // It is written whole, so only a hand can break it, and then the next write puts it right.
  const wl = /"wl":\s*"(\d+\.\d+\.\d+[^"]*)"/.exec(readFileSync(file, 'utf8'))?.[1]
  return wl ?? null
}

/**
 * The later version that the records of this store are of, or null when this one can write in them. A
 * patch only corrects, so 0.3.1 and 0.3.4 write in the same records.
 */
export function laterVersion(store: string, own = VERSION): string | null {
  const last = writtenBy(store)
  return last && compared(last, own, 2) > 0 ? last : null
}

/** Why this wl does not write in this store, or null when it can. */
export function laterRefusal(store: string, own = VERSION): CliError | null {
  const later = laterVersion(store, own)
  if (!later) return null
  return new CliError(
    `The records in ${store} were written by wl ${later}, and this is wl ${own}. An older version does not write in them.`,
    EXIT.refused,
    `install wl ${later} or later. To go back, put your copy of the records from before it in their place.`,
  )
}

/**
 * Called before each write in the records. It refuses in those of a later version, and otherwise leaves
 * the name of this one, so that an older wl refuses too.
 */
export function beforeWriting(store: string, own = VERSION): void {
  const last = writtenBy(store)
  if (last === own) return
  const refusal = laterRefusal(store, own)
  if (refusal) throw refusal
  // A patch before the last one can write here, and the name that stays is the latest.
  if (last && compared(last, own, 3) > 0) return
  mkdirSync(store, { recursive: true })
  const file = fileOf(store)
  writeFileSync(
    `${file}.${process.pid}.tmp`,
    `${JSON.stringify({ schema: 'wholeloop/written-by@1', wl: own })}\n`,
  )
  renameSync(`${file}.${process.pid}.tmp`, file)
}
