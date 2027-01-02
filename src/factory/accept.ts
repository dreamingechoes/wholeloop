// wl factory accept: a person reads the task of somebody that they do not trust yet, and lets the factory
// work on it (#706). What they accept is the text that they read. With another one, the task waits again.

import { confirmed, inOwnTerminal } from '../person/place.js'
import { parseCriterion } from '../plan/criteria.js'
import { writtenCriteria } from '../plan/tracker-criteria.js'
import { noteShown, requirePerson } from '../policy/shown.js'
import { parse } from '../shared/args.js'
import { CliError, EXIT, usageError } from '../shared/errors.js'
import type { Io } from '../shared/io.js'
import { printJson } from '../shared/output.js'
import { oneLine } from '../shared/text.js'
import { acceptText, isAccepted, textOf } from './authors.js'
import { type Queued, readQueue, taskBindings } from './queue.js'
import { itemBinding, readItem } from './task-now.js'

export const ACCEPT = 'wl factory accept <task> [--preview] [--json]'

/** Any task that can be read, because it can have left the queue when wl moved its card. */
async function taskNamed(io: Io, root: string, store: string, id: string): Promise<Queued> {
  const { queue } = taskBindings(root, store)
  const queued = queue
    ? (await readQueue(root, io.env, queue.source)).find((item) => item.id === id)
    : undefined
  if (queued?.unread)
    throw new CliError(
      `Task ${id} cannot be read: ${queued.unread}.`,
      EXIT.refused,
      'correct it where the queue reads it, then accept it.',
    )
  const own = queued ? null : itemBinding(root, store)
  const found = own ? await readItem({ root, env: io.env }, own.source, { id, url: '' }) : null
  const task = queued ?? (found && found !== 'absent' ? found.item : undefined)
  if (task) return task
  throw new CliError(
    `There is no task ${id} in the queue.`,
    EXIT.refused,
    'see what waits there with wl factory next.',
  )
}

/** The commands that the text asks for. The spec keeps each one word for word, and wl runs it. */
const commandsIn = (body: string): string[] =>
  writtenCriteria(body).flatMap((line) =>
    (parseCriterion(line)?.checks ?? []).flatMap((check) =>
      check.kind === 'command' || check.kind === 'app' ? [check.command] : [],
    ),
  )

/** The text of somebody else, without the characters that could hide a part of it. */
const plainLines = (text: string) =>
  text.split(/\r?\n/).map((line) => {
    const indent = /^ */.exec(line)?.[0] ?? ''
    return `  ${indent}${oneLine(line, 2000)}`.trimEnd()
  })

/**
 * `wl factory accept`. It shows the text and every command in it, and records which text was read.
 * Only a person in their own terminal can do it.
 */
export async function acceptTask(args: string[], io: Io, root: string, store: string) {
  const { values, positionals } = parse(
    args,
    { preview: { type: 'boolean' }, json: { type: 'boolean' } },
    ACCEPT,
    true,
  )
  const [id, ...extra] = positionals
  if (!id || extra.length) throw usageError('Name one task, as in wl factory accept 57.', ACCEPT)
  const task = await taskNamed(io, root, store, id)
  const commands = commandsIn(task.body)
  const shown = [
    `${task.id}  ${oneLine(task.title, 200)}`,
    ...(task.author ? [`Opened by ${task.author}.`] : []),
    ...(task.url ? [task.url] : []),
    '',
    ...plainLines(task.body.trim() || '(It has no text.)'),
    '',
    ...(commands.length
      ? [
          'Its criteria have commands, and wl would run them on this computer:',
          ...commands.map((command) => `  ${oneLine(command, 2000)}`),
        ]
      : ['Its criteria have no command of their own.']),
  ]
  const { author, url, title, body } = task
  const answer = (accepted: boolean) =>
    printJson(io, 'wholeloop/factory-accept@1', {
      ...{ id: task.id, title, body, url, commands, accepted },
      ...(author ? { author } : {}),
    })
  const summary = `accept ${textOf(task)}`
  if (values.preview) {
    noteShown(root, io, summary)
    if (values.json) answer(false)
    else
      io.out(
        [...shown, 'Nothing is accepted yet. To accept it, run it without --preview.'].join('\n'),
      )
    return EXIT.ok
  }
  if (!isAccepted({ root, store }, task)) {
    requirePerson(root, io, summary, 'ask the person to run it in their own terminal.')
    if (inOwnTerminal(io)) (values.json ? io.err : io.out)(shown.join('\n'))
    await confirmed(io, 'Let wl work on it with this text?', 'The task was not accepted')
    acceptText({ root, store }, task)
  }
  if (values.json) answer(true)
  else
    io.out(
      `Accepted ${task.id} with the text that it has now. The factory can take it. If its text changes, it waits again.`,
    )
  return EXIT.ok
}
