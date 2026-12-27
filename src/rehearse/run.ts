// Plays the situations of a trial, a few at the same time, each in a folder of its own that nobody finds
// afterwards (#688). A trial that ends before its last situation says so, and keeps nothing.
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { availableParallelism, tmpdir } from 'node:os'
import { join } from 'node:path'
import type { RehearsedSituation } from '../contracts/rehearsal.js'
import { clearBeforeLeaving } from '../shared/interrupt.js'
import type { Carried } from './settings.js'
import type { Grant, Situation } from './situations.js'
import { type Given, openWorld } from './world.js'

/** Each one starts several processes, so more of them at once make all of them slower. */
const AT_ONCE = Math.max(1, Math.min(4, Math.floor(availableParallelism() / 2)))

interface Trial {
  grant: Grant
  carried: Carried
  cli: string
  env: NodeJS.ProcessEnv
}

const seconds = (since: number) => Math.round((performance.now() - since) / 100) / 10

/** Play one situation and say whether the grant did what it should. */
export async function playOne(
  folder: string,
  situation: Situation,
  { grant, carried, cli, env }: Trial,
): Promise<RehearsedSituation> {
  const started = performance.now()
  const given: Given = { ...{ carried, cli, env }, grant: grant.policy }
  const mine = (points: readonly RehearsedSituation['goes'][number][]) =>
    points.filter((point) => grant.points.includes(point))
  const expected = situation.expected(grant)
  const wrong = await situation.play(openWorld(folder, given), grant)
  return {
    ...{ id: situation.id, title: situation.title },
    ...{ goes: mine(situation.goes), stops: mine(situation.stops) },
    ...{ passed: !wrong, expected, happened: wrong?.happened ?? expected },
    ...(wrong ? { leave: wrong.point } : {}),
    seconds: seconds(started),
  }
}

/** Every situation in the order of the list, whichever ends first. */
export async function playAll(
  situations: readonly Situation[],
  trial: Trial,
  ended: (situation: RehearsedSituation) => void,
): Promise<{ situations: RehearsedSituation[]; seconds: number }> {
  const started = performance.now()
  const folder = realpathSync(mkdtempSync(join(tmpdir(), 'wl-rehearse-')))
  const remove = () => rmSync(folder, { recursive: true, force: true, maxRetries: 5 })
  const forget = clearBeforeLeaving(remove)
  const results: RehearsedSituation[] = []
  let shown = 0
  const waiting = situations.map((situation, index) => ({ situation, index }))
  let failed = false
  const work = async () => {
    for (let next = waiting.shift(); next && !failed; next = waiting.shift()) {
      const { situation, index } = next
      const place = join(folder, situation.id)
      mkdirSync(place)
      results[index] = await playOne(place, situation, trial)
      for (let line = results[shown]; line; line = results[shown]) {
        ended(line)
        shown += 1
      }
    }
  }
  try {
    const all = Array.from({ length: AT_ONCE }, () =>
      work().catch((error: unknown) => {
        failed = true
        throw error
      }),
    )
    // The others end what they started before the folder goes away under them.
    const [broken] = (await Promise.allSettled(all)).filter(({ status }) => status === 'rejected')
    if (broken?.status === 'rejected') throw broken.reason
    return { situations: results, seconds: seconds(started) }
  } finally {
    remove()
    forget()
  }
}
