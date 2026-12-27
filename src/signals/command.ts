// wl signals: what goes wrong in the places that the person connected, which of it deserves a task by
// their rules, and what was done with it (#551).

import { unusual } from '../seen/words.js'
import { parse } from '../shared/args.js'
import type { Command } from '../shared/command.js'
import { CliError, EXIT, usageError } from '../shared/errors.js'
import type { Io } from '../shared/io.js'
import { printJson } from '../shared/output.js'
import { requireRoot } from '../shared/root.js'
import { storeRoot } from '../state/location.js'
import { PUBLIC, type Sent, sendDeserving, sendOne, textOf } from './send.js'
import {
  changeRecord,
  isOpen,
  judge,
  openSignal,
  type Place,
  readingOf,
  readSource,
  recordOf,
  type SignalStanding,
  type Source,
  type SourceReport,
  signalPreference,
  signalsAction,
  sourceNamed,
  sourceStanding,
  sourcesOf,
} from './sources.js'
import { startSignal } from './start.js'
import { reach } from './text.js'

const LIST = 'wl signals [<source>] [--json]'
const EXPLAIN = 'wl signals --explain <id> [--json]'
const SHOW = 'wl signals show <source> <id> [--json]'
const SEND = 'wl signals send <source> <id> [--create] [--json]'
const START = 'wl signals start <source> <id> [--json]'
const DISMISS = 'wl signals dismiss <source> <id> --reason "<why>" [--until <YYYY-MM-DD>] [--json]'
const json = { type: 'boolean' } as const
/** More would hide the ones that matter. --json has them all. */
const SHOWN = 10

const clock = (at: string) => {
  const date = new Date(at)
  const two = (value: number) => String(value).padStart(2, '0')
  return `${two(date.getHours())}:${two(date.getMinutes())}`
}
const deserveWords = (amount: number) =>
  amount === 1 ? '1 deserves a task' : `${amount} deserve a task`

function stateWords({
  slug,
  pullRequest,
  task,
  uncertain,
  returned,
  ended,
  unreproduced,
}: SignalStanding): string {
  return [
    ...(returned ? [`came back after ${returned.slug}`] : []),
    ...(slug
      ? [
          `${unreproduced ? 'could not be reproduced in' : 'started as'} ${slug}${pullRequest ? `: ${pullRequest}` : ''}`,
        ]
      : uncertain
        ? ['its task could not be confirmed']
        : task
          ? [`already a task${/^https?:/.test(task) ? `: ${task}` : `, ${task}`}`]
          : []),
    ...(ended ? [`${ended.slug} did not correct it, because ${ended.reason}`] : []),
  ].join(', ')
}

function rowsOf(list: readonly SignalStanding[]): string[] {
  const rows = list.slice(0, SHOWN)
  const width = (part: (row: SignalStanding) => string) =>
    Math.max(0, ...rows.map((row) => part(row).length))
  const [ids, titles, seen] = [
    width(({ id }) => id),
    width(({ title }) => title),
    width((row) => reach(row)),
  ]
  return [
    ...rows.map((row) =>
      `  ${row.id.padEnd(ids)}  ${row.title.padEnd(titles)}  ${reach(row).padEnd(seen)}  ${stateWords(row)}`.trimEnd(),
    ),
    ...(list.length > rows.length ? [`  And ${list.length - rows.length} more.`] : []),
  ]
}

function reportLines(report: SourceReport, command: string): string[] {
  const {
    source,
    channel,
    readAt,
    problem,
    when,
    deserve,
    others,
    ignored,
    dismissed,
    fixes = [],
  } = report
  if (channel !== 'command')
    return [
      `${source}: ${channel === 'person' ? 'look for them in' : 'read it in a conversation with'} ${command}. wl reads only the sources with a command.`,
    ]
  const rest = others.length + ignored
  const read = readAt ? `, read ${clock(readAt)}` : ''
  const said = when
    ? deserve.length
      ? `${deserveWords(deserve.length)}${rest ? `, ${rest} ${rest === 1 ? 'does' : 'do'} not` : ''}`
      : rest
        ? `none of ${rest} deserves a task`
        : 'nothing'
    : rest
      ? `${rest} ${rest === 1 ? 'signal' : 'signals'}, and no rule says which deserve a task`
      : 'nothing'
  return [
    `${source}${read}: ${said}${problem ? ', from an earlier reading' : ''}`,
    ...(problem ? [`  ${problem} Nothing changed.`] : []),
    ...rowsOf(when ? deserve : others),
    ...fixes
      .filter(({ state }) => state === 'goes on' || state === 'stopped')
      .map(({ id, slug, at, state }) =>
        state === 'stopped'
          ? `  ${id}  stopped after ${slug}, released on ${at.slice(0, 10)}`
          : `  ${id}  goes on after ${slug}, released on ${at.slice(0, 10)}. Nothing else starts for it by itself`,
      ),
    ...dismissed.map(
      ({ id, reason, until }) =>
        `  ${id}  left out${until ? ` until ${until.slice(0, 10)}` : ''}: ${reason}`,
    ),
  ]
}

async function read(place: Place, io: Io, name: string | undefined, now: number) {
  const sources = name ? [sourceNamed(place, name)] : sourcesOf(place)
  const readable = sources.filter(({ channel }) => channel === 'command')
  const notes: string[] = []
  const sent: Sent[] = []
  // Each one asks its own place, so they do not wait for each other.
  const failed = await Promise.all(readable.map((source) => readSource(place, source, io.env, now)))
  if (signalsAction(place) === 'create')
    for (const [index, source] of readable.entries())
      if (!failed[index]) sent.push(...(await sendDeserving(place, source, io.env, now, notes)))
  const reading = readingOf(place, io.env)
  return {
    sources,
    reports: sources.map((source) => sourceStanding(reading, source, now)),
    notes,
    sent,
  }
}

export const sentLine = ({ source, id, url, queued }: Sent) =>
  queued
    ? `Put the task of ${id} of ${source} in the queue${url ? `: ${url}` : '.'}`
    : `Created the task of ${id} of ${source}: ${url}`

/** The source and the id that a step needs. */
function named(positionals: string[], usage: string) {
  const [source, id, ...extra] = positionals
  if (!source || !id || extra.length)
    throw usageError('Name the source and the id of one signal.', usage)
  return { source, id }
}

function explain(place: Place, io: Io, id: string, asJson?: boolean): number {
  const found = sourcesOf(place).flatMap((source) => {
    const item = recordOf(place, source.name)?.items.find((entry) => entry.id === id)
    if (!item) return []
    const { deserves, why } = judge(source.rules, item)
    const { when, ignore, problem } = source.rules
    return {
      source: source.name,
      title: item.title,
      deserves: deserves && !problem,
      why: problem ?? why,
      ...(when ? { when } : {}),
      ...(ignore ? { ignore } : {}),
    }
  })
  if (!found.length)
    throw new CliError(
      `No source has a signal ${id} in its last reading.`,
      EXIT.refused,
      'read them again with wl signals.',
    )
  if (asJson) printJson(io, 'wholeloop/signal-explained@1', { id, found })
  else
    io.out(
      found
        .map(
          ({ source, deserves, why }) =>
            `${source}: ${id} ${deserves ? 'deserves a task' : 'does not deserve a task'}: ${why}`,
        )
        .join('\n'),
    )
  return EXIT.ok
}

function show(place: Place, io: Io, source: Source, id: string, now: number, asJson?: boolean) {
  const { shown, text, item } = textOf(place, source, id, io.env, now)
  if (asJson)
    return printJson(io, 'wholeloop/signal@1', {
      source: source.name,
      standing: 'open',
      signal: shown,
      ...text,
    })
  const off = signalPreference(place, 'signals-details') !== 'on'
  const state = stateWords(shown)
  io.out(
    [
      `# ${text.title}`,
      '',
      text.body,
      '',
      ...(item.details && off
        ? [
            'Only here, and not in the task (signals-details is off):',
            ...item.details.split('\n').map((line) => `| ${line}`),
            '',
          ]
        : []),
      ...(state ? [`State: ${state}.`] : []),
      `Next: ${nextFor(source.name, shown, 'list')}`,
    ].join('\n'),
  )
}

const nextFor = (source: string, { id, slug, task }: SignalStanding, action: string) =>
  slug
    ? `wl status ${slug}`
    : task
      ? `wl signals start ${source} ${id} starts its correction.`
      : action === 'propose'
        ? `wl signals send ${source} ${id} shows the task that is ready to send.`
        : `wl signals send ${source} ${id} makes a task of it, and wl signals start ${source} ${id} starts its correction. To leave it out: wl signals dismiss ${source} ${id} --reason "<why>"`

async function send(
  place: Place,
  io: Io,
  source: Source,
  id: string,
  now: number,
  { create = false, json: asJson = false }: { create?: boolean | string; json?: boolean },
): Promise<number> {
  const { name } = source
  const { shown, text, destination, url, seen, refused } = await sendOne(
    place,
    source,
    id,
    io.env,
    now,
    create === true,
  )
  if (asJson)
    printJson(io, 'wholeloop/signal@1', {
      source: name,
      standing: url ? 'sent' : 'shown',
      signal: shown,
      ...text,
      destination: destination.name,
      public: destination.public,
      ...(url ? { url } : {}),
    })
  else if (url) io.out([sentLine({ source: name, id, url }), ...unusual(seen)].join('\n'))
  else
    io.out(
      [
        ...(refused ? ['Nothing was sent: the person has not seen this text yet.', ''] : []),
        ...(destination.public ? [PUBLIC] : []),
        `To send to ${destination.name}`,
        '',
        `# ${text.title}`,
        '',
        text.body,
        '',
        `Next: show this to the person. When they agree, run wl signals send ${name} ${id} --create.`,
      ].join('\n'),
    )
  return refused ? EXIT.refused : EXIT.ok
}

async function dismiss(place: Place, io: Io, args: string[], now: number): Promise<number> {
  const { values, positionals } = parse(
    args,
    { json, reason: { type: 'string' }, until: { type: 'string' } },
    DISMISS,
    true,
  )
  const target = named(positionals, DISMISS)
  const reason = values.reason?.trim().replace(/\s+/g, ' ')
  if (!reason) throw usageError('Say why with --reason, so everybody knows later.', DISMISS)
  const until = values.until
  const end = until && /^\d{4}-\d{2}-\d{2}$/.test(until) ? Date.parse(until) : Number.NaN
  if (until !== undefined && !(end > now))
    throw usageError('Give --until a day to come, such as 2027-02-01.', DISMISS)
  const source = sourceNamed(place, target.source)
  const { item, shown } = openSignal(readingOf(place, io.env), source, target.id, now)
  await changeRecord(place, source.name, (record) => ({
    ...record,
    dismissed: [
      ...record.dismissed.filter(({ id }) => id !== item.id),
      {
        ...{ id: item.id, title: item.title, at: new Date(now).toISOString(), reason },
        ...(until ? { until: new Date(end).toISOString() } : {}),
      },
    ],
  }))
  if (values.json)
    printJson(io, 'wholeloop/signal@1', {
      source: source.name,
      standing: 'dismissed',
      signal: shown,
      ...{ title: item.title, body: reason },
    })
  else
    io.out(
      `Left out ${item.id} of ${source.name}${until ? ` until ${until}` : ''}. No task will be made of it.`,
    )
  return EXIT.ok
}

export const signalsCommand: Command = {
  summary: 'See what goes wrong in your product, and make tasks of it',
  forms: [
    {
      usage: LIST,
      schemas: ['signals@1'],
      does: 'Read the places that say what goes wrong, and which of it deserves a task.',
      example: 'wl signals',
    },
    {
      name: '--explain',
      usage: EXPLAIN,
      schemas: ['signal-explained@1'],
      does: 'Say which rule decided about one signal, and with which values.',
      example: 'wl signals --explain E-412',
    },
    { usage: SHOW, schemas: ['signal@1'], does: 'Show one signal with its details.' },
    {
      usage: SEND,
      schemas: ['signal@1'],
      does: 'Show the task that a signal would have, or create it.',
    },
    { usage: START, schemas: ['plan-start@1'], does: 'Start the plan of its correction.' },
    {
      usage: DISMISS,
      schemas: ['signal@1'],
      does: 'Leave one out, for ever or until a day.',
      example: 'wl signals dismiss app-errors E-412 --reason "It comes from a test"',
    },
  ],
  options: {
    '<source>': 'Only that place. Without it, all of them.',
    explain: 'The id of the signal.',
    create: 'Create it where your tasks are. Without it, wl only shows it.',
    reason: 'Why you leave it out.',
    until: 'The day when it can come back. Without it, it stays out.',
  },
  negative: 'A source did not answer as it should.',
  async run(args, io) {
    const place = { root: requireRoot(io.cwd), store: storeRoot(io.env) }
    const now = io.clock?.now() ?? Date.now()
    const [sub, ...rest] = args
    if (sub === 'dismiss') return dismiss(place, io, rest, now)
    if (sub === 'show' || sub === 'start' || sub === 'send') {
      const usage = { show: SHOW, start: START, send: SEND }[sub]
      const { values, positionals } = parse(
        rest,
        { json, ...(sub === 'send' ? { create: json } : {}) } as {
          json: typeof json
          create?: typeof json
        },
        usage,
        true,
      )
      const target = named(positionals, usage)
      const source = sourceNamed(place, target.source)
      if (sub === 'send') return send(place, io, source, target.id, now, values)
      if (sub === 'show') show(place, io, source, target.id, now, values.json)
      else await startSignal(place, source, target.id, io, { json: values.json, now })
      return EXIT.ok
    }
    const {
      values,
      positionals: [name, ...extra],
    } = parse(args, { json, explain: { type: 'string' } }, LIST, true)
    if (values.explain !== undefined) {
      if (name) throw usageError('Name only the signal to explain.', EXPLAIN)
      return explain(place, io, values.explain, values.json)
    }
    if (extra.length) throw usageError('Name one source, or none to read them all.', LIST)
    const { sources, reports, notes, sent } = await read(place, io, name, now)
    const action = signalsAction(place)
    if (values.json)
      printJson(io, 'wholeloop/signals@1', {
        action,
        sources: reports,
        notes: [...sent.map(sentLine), ...notes],
      })
    else if (!sources.length)
      io.out(
        'No source of signals is bound. Bind one with wl config bind signals.<name> command "<command>".',
      )
    else {
      io.out(
        reports
          .flatMap((report, index) => reportLines(report, sources[index]?.command ?? ''))
          .join('\n'),
      )
      for (const line of [...sent.map(sentLine), ...notes]) io.out(line)
      const unruled = reports.find(({ when, others }) => !when && others.length)
      const first = reports.flatMap(({ source, deserve }) =>
        deserve.filter(isOpen).map((signal) => ({ source, signal })),
      )[0]
      if (first) io.out(`Next: ${nextFor(first.source, first.signal, action)}`)
      else if (unruled)
        io.out(
          `Next: say which deserve a task, as in wl config set signals.${unruled.source}.when "people >= 5 or count >= 50"`,
        )
    }
    return reports.some(({ problem }) => problem) ? EXIT.negative : EXIT.ok
  },
}
