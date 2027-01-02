// wl factory stop --now: nothing of this repository goes on, and nothing starts until the person says so (#792).
import { interruptionOf, openAttempt } from '../run/interruption.js'
import { type ProcessRecord, processState } from '../shared/processes.js'
import { readFactory } from '../state/factory.js'
import { endRecords, leftLine, listRunning, type Running } from '../state/running.js'
import { listRuns } from '../state/runs.js'
import { appendEvent, readRun, repositoryLock } from '../state/store.js'

/** How long each one has to end by itself, as a wl inside a client that has a check at work. */
const GRACE_MS = 3000
/** How long the wrapper of an environment has to remove what it started. */
const OUTSIDE_MS = 5000

interface EndedNow {
  /** The commands that were at work. */
  ended: string[]
  /** What may go on, each one with how to look at it. */
  left: string[]
}

const working = (owner: ProcessRecord | undefined): owner is ProcessRecord =>
  Boolean(owner && owner.pid !== process.pid && processState(owner) === 'same')

const until = async (ready: () => boolean, ms: number) => {
  const end = Date.now() + ms
  while (!ready() && Date.now() < end) await new Promise((resolve) => setTimeout(resolve, 50))
}

/**
 * Ends the controllers first and by force, because one that saw its client end would start another. Each run
 * of them is as after a power cut, which the next one knows how to continue.
 */
export async function endNow(
  root: string,
  store: string,
  env: NodeJS.ProcessEnv,
): Promise<EndedNow> {
  const mine = () => listRunning(store).filter(({ repo }) => repo === root)
  const runs = listRuns(store, { repo: root }).filter(
    ({ id }) => openAttempt(readRun(store, id)) >= 0,
  )
  const watch = readFactory(store, root)?.watch
  const controllers = [
    ...(watch ? [watch] : []),
    ...['factory', ...runs.map(({ id }) => id)].map(
      (task) => repositoryLock(store, root, task)?.owner,
    ),
    // A check of the person has no run, and its wl would only say how it ended.
    ...mine().flatMap(({ owner, parent }) => (parent ? [] : [owner])),
  ]
  // A program that took the number of a controller is not one.
  const ends = new Map(controllers.filter(working).map((owner) => [owner.pid, owner]))
  const interrupted = runs.filter(({ id }) => {
    const owner = repositoryLock(store, root, id)?.owner
    return owner && ends.has(owner.pid)
  })
  for (const pid of ends.keys())
    try {
      process.kill(pid, 'SIGKILL')
    } catch {
      // It ended meanwhile.
    }
  await until(() => ![...ends.values()].some(working), 1000)
  const found = mine()
  for (const record of found.filter(working))
    try {
      process.kill(-record.pid, 'SIGTERM')
    } catch {
      // The same: nothing of it goes on.
    }
  await until(() => !mine().some(working), GRACE_MS)
  const left = await endRecords(store, mine(), env, OUTSIDE_MS)
  const stays = new Set(left.map(({ record }) => record.mark))
  const ended = found.filter(({ mark }) => !stays.has(mark))
  for (const run of interrupted)
    if (interruptionOf(store, run))
      appendEvent(store, run.id, root, {
        type: 'headless.ended',
        commands: ended.filter((record) => isOf(record, run.id)).map(({ command }) => command),
      })
  return { ended: ended.map(({ command }) => command), left: left.map(leftLine) }
}

const isOf = ({ run }: Running, id: string) => run === id

/** What the person reads. Nothing at work is an answer too. */
export const endedLines = ({ ended, left }: EndedNow): string[] => [
  ended.length ? `Ended: ${ended.join(', ')}.` : 'Nothing was at work.',
  ...left,
]
