// wl log: what happened while the person was away, or the whole story of one piece of work (#444).

import { isOwnTerminal } from '../person/place.js'
import { ownerOf } from '../plan/initiative.js'
import { parse } from '../shared/args.js'
import type { Command } from '../shared/command.js'
import { EXIT, usageError } from '../shared/errors.js'
import { printJson } from '../shared/output.js'
import { requireRoot } from '../shared/root.js'
import type { GoalState } from '../state/goals.js'
import { RunLogs } from '../state/kept-runs.js'
import { storeRoot } from '../state/location.js'
import { listRuns, noRunNamed } from '../state/runs.js'
import {
  type InvalidEvent,
  invalidEventLine,
  readRepositoryState,
  writeRepositoryState,
} from '../state/store.js'
import { laterVersion } from '../state/written-by.js'
import { oneLine, spentLine } from '../status/attention.js'
import { tell } from './story.js'
import type { Entry } from './words.js'

const USAGE = 'wl log [<slug>] [--since <date>] [--json]'
const DAY = 86_400_000
const ENDS = ['pr.merged', 'pr.closed', 'run.dropped', 'run.done']

const two = (value: number) => String(value).padStart(2, '0')
// The person reads these next to their own clock. The JSON output keeps the recorded UTC times.
const day = (at: Date) => `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`
const time = (at: Date) => `${two(at.getHours())}:${two(at.getMinutes())}`
const moment = (at: string) => `${day(new Date(at))} ${time(new Date(at))}`

function lastLook(store: string, root: string): string | null {
  const state = readRepositoryState(store, 'log', root) as { at?: unknown } | null
  return typeof state?.at === 'string' && Number.isFinite(Date.parse(state.at)) ? state.at : null
}

/** Entries under their day. The story of one run needs no slug and shows everything recorded. */
function entryLines(entries: readonly Entry[], story: boolean): string[] {
  const width = Math.max(0, ...entries.map(({ slug }) => slug.length))
  let shown = ''
  return entries.flatMap((entry) => {
    const at = new Date(entry.at)
    const heading = day(at) === shown ? [] : [...(shown ? [''] : []), day(at)]
    shown = day(at)
    const start = `  ${time(at)}  `
    const seen = entry.seen ? ` · ${entry.seen}` : ''
    if (!story)
      return [
        ...heading,
        `${start}${entry.slug.padEnd(width)}  ${entry.short ?? oneLine(entry.text).line}${seen}`,
      ]
    const indent = ' '.repeat(start.length)
    const [first, ...rest] = entry.text.split('\n')
    return [
      ...heading,
      `${start}${first}${seen}`,
      ...rest.map((line) => `${indent}${line}`.trimEnd()),
      ...(entry.details ?? []).flatMap((detail) =>
        detail.split('\n').map((line) => `${indent}  ${line}`.trimEnd()),
      ),
    ]
  })
}

export const logCommand: Command = {
  summary: 'Tell what happened since you last looked, or the story of one item',
  forms: [
    {
      usage: USAGE,
      schemas: ['log@1'],
      does: 'Tell what happened since you last looked, or everything about one piece of work.',
      example: 'wl log clear-dates',
    },
  ],
  options: {
    '<slug>': 'Only this piece of work, from its start.',
    since: 'From this day, as in 2027-01-31. Without it, from your last look.',
  },
  async run(args, io) {
    const {
      values,
      positionals: [slug, ...extra],
    } = parse(args, { since: { type: 'string' }, json: { type: 'boolean' } }, USAGE, true)
    if (extra.length) throw usageError('Name one slug at most.', USAGE)
    const asked = values.since === undefined ? undefined : Date.parse(values.since)
    if (asked !== undefined && !Number.isFinite(asked))
      throw usageError('Use an ISO date for --since.', USAGE)
    const root = requireRoot(io.cwd)
    const store = storeRoot(io.env)
    // Taken before reading, so what is recorded meanwhile stays for the next look.
    const now = new Date(io.clock?.now() ?? Date.now())
    const invalidEvents: InvalidEvent[] = []
    const events = new RunLogs(store)
    const goals: GoalState[] = []
    const runs = listRuns(store, { repo: root, invalidEvents, events, goals })
    const all = [...runs, ...goals]
    const known = slug === undefined ? undefined : all.find((one) => one.slug === slug)
    const run = runs.find((one) => one === known)
    if (slug !== undefined && !known)
      throw noRunNamed(slug, { what: 'work *', next: 'find its slug with wl status.', among: all })
    const seen = lastLook(store, root)
    const since =
      asked !== undefined
        ? new Date(asked).toISOString()
        : known
          ? null
          : (seen ?? new Date(now.getTime() - DAY).toISOString())
    // What a scope did is also what its slices delivered, so its story has how each one ended.
    const slices = run?.scopeOf ? runs.filter((other) => ownerOf(other, runs)?.id === run.id) : []
    const ended = slices.flatMap((slice) =>
      tell(events.get(slice.id), {
        slug: slice.slug,
        all: false,
        ...(since ? { since } : {}),
      }).flatMap((entry) =>
        ENDS.includes(entry.type) ? [{ ...entry, text: `${slice.slug}: ${entry.text}` }] : [],
      ),
    )
    const entries = (known ? [known] : all)
      .flatMap((one) =>
        tell(events.get(one.id), {
          slug: one.slug,
          all: Boolean(known),
          ...(since ? { since } : {}),
        }),
      )
      .concat(ended)
      .filter(({ at }) => known || asked !== undefined || at < now.toISOString())
      // The order within a run is the recorded one, also for two events of the same millisecond.
      .sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))
    if (values.json) {
      printJson(io, 'wholeloop/log@1', {
        scope: known ? 'run' : 'repository',
        ...(known ? { run: known.id, slug: known.slug } : {}),
        since,
        lastLook: seen,
        entries,
        ...(invalidEvents.length ? { invalidEvents } : {}),
      })
      return EXIT.ok
    }
    for (const invalid of invalidEvents) io.err(invalidEventLine(invalid))
    if (known) {
      const title = run?.tracker?.title
      const spent = run && spentLine(run)
      io.out(
        [
          `${known.slug}${title ? `: ${title}` : ''}`,
          ...(since ? [`Since ${moment(since)}.`] : []),
          '',
          ...(entries.length ? entryLines(entries, true) : ['Nothing recorded since then.']),
          ...(spent ? ['', `Headless turns took ${spent}.`] : []),
        ].join('\n'),
      )
      return EXIT.ok
    }
    const start = moment(since ?? now.toISOString())
    const from =
      asked !== undefined
        ? `since ${start}`
        : seen
          ? `since ${start}, when you last looked`
          : `since ${start}, the last day, because you had not looked before`
    io.out(
      entries.length
        ? [`What happened ${from}:`, '', ...entryLines(entries, false)].join('\n')
        : `Nothing new ${from}.`,
    )
    // A script, a file or an agent that reads the log must not hide anything from the person.
    // An older wl only reads the records of a later one, and this mark is one of them.
    if (asked === undefined && io.terminal && isOwnTerminal(io.env) && !laterVersion(store))
      writeRepositoryState(store, 'log', root, { at: now.toISOString() })
    return EXIT.ok
  },
}
