// The work that follows a decision, written as a task where the team has its tasks (#648). It names the
// change that it comes from, so its own plan starts from those numbers and the attempts can be counted.
import { randomBytes } from 'node:crypto'
import { cardNames } from '../factory/move.js'
import { planFile } from '../plan/document.js'
import { parseSpec } from '../plan/spec.js'
import { record } from '../seen/record.js'
import { seeTask } from '../seen/task.js'
import { type ActionSeen, unusual } from '../seen/words.js'
import { CliError, EXIT } from '../shared/errors.js'
import type { Io } from '../shared/io.js'
import { printJson } from '../shared/output.js'
import {
  type BySelf,
  destinationOf,
  digestOf,
  PUBLIC,
  queueTask,
  requireLook,
  sending,
} from '../signals/send.js'
import { ownTask, type Place } from '../signals/sources.js'
import type { RunState } from '../state/run-state.js'
import { findRun } from '../state/runs.js'
import { appendEvent, readRunFile } from '../state/store.js'
import { impactTable } from './impact.js'

const HOUR = 60 * 60_000

/** The decision that asks for more work, or null when nothing has to follow. */
export const sentBackBy = (run: Pick<RunState, 'learned'>) =>
  run.learned?.decision === 'iterate' || run.learned?.decision === 'remove'
    ? run.learned.decision
    : null

/** A task that was made for a decision that somebody changed. wl never closes one of the team. */
export const leftTaskLine = ({ nextTask, learned }: RunState, decision: string | undefined) =>
  nextTask?.url && decision && learned?.decision !== decision
    ? [`The task of the decision before is still open: ${nextTask.url}`]
    : []

/** The change that a task says it follows, as wl wrote it. */
export const followedBy = (body: string): string | null =>
  /^Follows: ([a-z0-9]+(?:-[a-z0-9]+)+)\s*$/m.exec(body)?.[1] ?? null

function nextTask(store: string, run: RunState): { title: string; body: string } {
  const decision = sentBackBy(run)
  if (!decision)
    throw new CliError(
      `${run.slug} has no decision that asks for more work.`,
      EXIT.refused,
      `see what it waits for with wl status ${run.slug}.`,
    )
  const spec = parseSpec(readRunFile(store, run.id, planFile(run)) ?? '')
  const name = spec.title || run.slug
  const impact = run.checkpoints?.history.at(-1)?.impact ?? run.impact ?? []
  const goal = spec.sections.get('Goal')?.trim()
  const measures = spec.sections.get('Measurement plan')?.trim()
  const again = decision === 'iterate'
  return {
    title: again ? `Try again: ${name}` : `Take out: ${name}`,
    // The type of the first attempt, because the policy that decided this covers that one.
    body: [
      `Type: ${run.workType}`,
      `Follows: ${run.slug}`,
      '',
      '## Why',
      `\`${run.slug}\` was released${run.pr ? ` with ${run.pr.url}` : ''}. ${run.learned?.note ?? ''}`.trim(),
      ...(impact.length ? ['', impactTable(impact)] : []),
      ...(again && goal ? ['', '## Goal', goal] : []),
      '',
      '## Acceptance criteria',
      again
        ? '- [ ] A test covers what this attempt changes: it fails before the change and passes after it'
        : `- [ ] What \`${run.slug}\` added is gone, and the checks of the project pass`,
      // Another attempt at the same result is measured in the same way.
      ...(again && measures ? ['', '## Measurement plan', measures] : []),
    ].join('\n'),
  }
}

/** The task and where it goes, for a person to read or for wl to send. */
function proposal(place: Place, run: RunState, env: NodeJS.ProcessEnv) {
  const text = nextTask(place.store, run)
  const destination = destinationOf(place, env, 'follow-up')
  if ('none' in destination)
    throw new CliError(
      destination.none,
      EXIT.refused,
      `plan it here with wl plan start --after ${run.slug}.`,
    )
  return { text, destination, digest: digestOf(destination, text) }
}

/**
 * Makes the task once. The attempt is recorded before it is made and names itself in the task, so one
 * that nobody confirmed is looked for and never repeated.
 */
export async function sendNextTask(
  place: Place,
  slug: string,
  env: NodeJS.ProcessEnv,
  now: number,
  /** The policy that sends it, when no person does. */
  by?: BySelf,
): Promise<{ url: string; note: string | null; seen?: ActionSeen }> {
  const { root, store } = place
  return sending(place, `after ${slug}`, async () => {
    const run = findRun(store, root, slug)
    if (!run) throw new CliError(`There is no run named ${slug}.`, EXIT.refused, 'see wl status.')
    const before = run.nextTask
    if (before?.url) return { url: before.url, note: before.note ?? null }
    const { text, destination } = proposal(place, run, env)
    const mark = before?.mark ?? randomBytes(8).toString('hex')
    const task = { mark, title: text.title, to: destination.name }
    if (!before?.mark) appendEvent(store, run.id, root, { type: 'learn.next-task', task })
    const found = before?.mark
      ? destination.find(mark, Math.min(now, Date.parse(before.at)) - HOUR)
      : null
    if (!found) requireLook(by)
    const url =
      found ?? (await destination.create(text, { mark, name: `${run.id}:${sentBackBy(run)}` }))
    // Kept before it moves to the queue, because a task that exists is never made twice.
    appendEvent(store, run.id, root, { type: 'learn.next-task', task: { ...task, url } })
    const note = await queueTask(
      place,
      env,
      ownTask(root, env, { task: url }) ?? { id: url, url },
      {
        unbound: 'It is not in the queue.',
        failed: 'Move it there yourself.',
      },
      by,
    )
    if (note)
      appendEvent(store, run.id, root, { type: 'learn.next-task', task: { ...task, url, note } })
    const card = note ? undefined : cardNames(root, store).queued
    const seen = await seeTask(
      { root, store, env, grant: by },
      { url, title: text.title, card },
      false,
    )
    record({ root, store, run: run.id }, seen)
    return { url, note, seen }
  })
}

export const NEXT_USAGE = 'wl learn <slug> --next-task [--create] [--json]'
/** wl learn <slug> --next-task: the person reads the task, and then sends that same text. */
export async function nextTaskCommand(
  context: Place & { run: RunState },
  { create, json }: { create?: boolean; json?: boolean },
  io: Io,
): Promise<number> {
  const { root, store, run } = context
  const place = { root, store }
  const decision = sentBackBy(run) ?? 'iterate'
  const { text, destination, digest } = proposal(place, run, io.env)
  const read = run.nextTask?.url || run.nextTask?.mark || run.nextTask?.digest === digest
  const sent = create && read
  const made: Awaited<ReturnType<typeof sendNextTask>> | null = sent
    ? await sendNextTask(place, run.slug, io.env, io.clock?.now() ?? Date.now())
    : run.nextTask?.url
      ? { url: run.nextTask.url, note: run.nextTask.note ?? null }
      : null
  if (!made && !run.nextTask?.mark)
    appendEvent(store, run.id, root, {
      type: 'learn.next-task',
      task: { title: text.title, to: destination.name, digest },
    })
  const { note = null, seen } = made ?? {}
  const again = `wl learn ${run.slug} --next-task --create`
  if (json)
    printJson(io, 'wholeloop/learn-task@1', {
      ...{ slug: run.slug, decision, ...text, destination: destination.name },
      ...(made ? { url: made.url } : {}),
      ...(note ? { note } : {}),
      ...(seen ? { seen } : {}),
    })
  else
    io.out(
      made
        ? [`Its task is ${made.url}.`, ...unusual(seen), ...(note ? [note] : [])].join('\n')
        : [
            `It goes to ${destination.name}.`,
            ...(destination.public ? [PUBLIC] : []),
            ...['', `# ${text.title}`, '', text.body, ''],
            `Next: ${create ? 'this text was not shown before. Read it, and then ' : ''}send it with ${again}`,
          ].join('\n'),
    )
  return create && !made ? EXIT.refused : EXIT.ok
}
