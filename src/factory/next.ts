// wl factory next: the queue as the next pass would take it, before anything is started. It only
// reads, so a person can try an order of the queue without a policy and without moving any work.

import type { factoryNext } from '../contracts/factory.js'
import type { Value } from '../contracts/schema.js'
import { ask, budgetProblem, policySummary, usageFor } from '../policy/policy.js'
import { parse } from '../shared/args.js'
import { EXIT } from '../shared/errors.js'
import type { Io } from '../shared/io.js'
import { printJson } from '../shared/output.js'
import { andList, oneLine } from '../shared/text.js'
import { factoryStanding } from '../state/factory.js'
import { readRun } from '../state/store.js'
import { chooseItems, queueLines } from './choose.js'
import { dayResumes, letThrough, openRuns, pauseLine, standing } from './escalation.js'
import { readQueue, taskBindings } from './queue.js'
import { queueRules } from './queue-rules.js'

export const NEXT = 'wl factory next [--json]'

/** `wl factory next`. Without a policy it does not judge the kinds of work, and says so. */
export async function showNext(args: string[], io: Io, root: string, store: string) {
  const { values } = parse(args, { json: { type: 'boolean' } }, NEXT)
  const { queue: binding, fingerprint } = taskBindings(root, store)
  if (!binding)
    return ask('No task queue is bound here. Bind one with wl config bind tasks.queue command.')
  const now = io.clock?.now() ?? Date.now()
  const { policy, active } = policySummary(store, root, now)
  const grant = policy && active ? policy : undefined
  const notes = [
    ...(grant
      ? grant.queue === fingerprint
        ? []
        : [
            'The policy does not cover this queue, so a pass takes nothing until you grant it again.',
          ]
      : ['Without an active policy no pass takes anything, and the kinds of work are not judged.']),
  ]
  const queue = await readQueue(root, io.env, binding.source, notes)
  const factory = factoryStanding(store, root)
  if (factory?.phase === 'running' && factory.watch?.paused)
    notes.push(pauseLine(factory.watch.paused))
  const { free, left, started, merges } = chooseItems({
    queue,
    ...(grant ? { grant } : {}),
    reading: { root, store, env: io.env, said: new Map(), only: true },
    notes,
  })
  const resumes = openRuns(store, root)
    .filter((run) => {
      const state = standing(run, readRun(store, run.id))
      return letThrough(run, state) || dayResumes(run, now) || state.answer
    })
    .map(({ slug }) => slug)
  const waiting = grant
    ? budgetProblem(grant, usageFor(grant, store, io.env, undefined, now), true)
    : null
  const shown: Value<typeof factoryNext> = {
    order: [...queueRules(root, store).order],
    next: free.map(({ item, why, earlier }) => ({
      ...item,
      why,
      ...(earlier ? { requeuedFrom: { run: earlier.id, slug: earlier.slug } } : {}),
    })),
    left,
    merges,
    started,
    resumes,
    ...(waiting ? { waiting } : {}),
    notes: [...new Set(notes)],
  }
  if (values.json) {
    printJson(io, 'wholeloop/factory-next@1', shown)
    return EXIT.ok
  }
  io.out(
    [
      ...(resumes.length ? [`Goes on first: ${andList(resumes)}.`] : []),
      ...(shown.next.length
        ? shown.next.map(
            ({ id, title, why }, index) => `${index + 1}. ${id}  ${oneLine(title, 80)}: ${why}`,
          )
        : [queue.length ? 'Nothing in the queue can start now.' : 'The queue is empty.']),
      ...queueLines({ left, merges }),
      ...(started.length
        ? [`Already started: ${started.map(({ id, slug }) => `${id} (${slug})`).join(', ')}.`]
        : []),
      ...(waiting ? [`${waiting} Nothing new starts today.`] : []),
      ...shown.notes,
    ].join('\n'),
  )
  return EXIT.ok
}
