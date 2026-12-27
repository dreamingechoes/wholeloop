// wl maintain: see what the routines of the repository propose, and start or dismiss each proposal.

import { parse } from '../shared/args.js'
import type { Command } from '../shared/command.js'
import { EXIT, usageError } from '../shared/errors.js'
import type { Io } from '../shared/io.js'
import { printJson } from '../shared/output.js'
import { requireRoot } from '../shared/root.js'
import { storeRoot } from '../state/location.js'
import {
  dismissProposal,
  openProposal,
  type Place,
  type Proposal,
  type RoutineReport,
  readRoutine,
  recordOf,
  routineNamed,
  routineStanding,
  routinesOf,
  settleRequests,
} from './routines.js'
import { startProposal } from './start.js'

const LIST = 'wl maintain [<routine>] [--json]'
const SHOW = 'wl maintain show <routine> <id> [--json]'
const START = 'wl maintain start <routine> <id> [--json]'
const DISMISS = 'wl maintain dismiss <routine> <id> --reason "<why>" [--json]'
const json = { type: 'boolean' } as const

function reportLines({ routine, problem, readAt, open, started, dismissed }: RoutineReport) {
  return [
    `${routine}: ${open.length} open${problem ? `, from ${open.length ? 'an earlier reading' : 'no reading'}` : ''}`,
    ...(problem ? [`  Could not be read at ${readAt}: ${problem}`] : []),
    ...open.map(({ id, title, url }) => `  ${id}  ${title}${url ? `  ${url}` : ''}`),
    ...started.map(
      ({ id, slug, pullRequest }) =>
        `  ${id}  started as ${slug}${pullRequest ? `: ${pullRequest}` : ''}`,
    ),
    ...dismissed.map(({ id, reason }) => `  ${id}  dismissed: ${reason}`),
  ]
}

async function read(place: Place, io: Io, name: string | undefined, now: number) {
  const routines = name ? [routineNamed(place, name)] : routinesOf(place)
  // Each one asks its own source, so they do not wait for each other.
  await Promise.all(routines.map((routine) => readRoutine(place, routine, io.env, now)))
  for (const routine of routines) await settleRequests(place, routine.name, io.env)
  return routines.map((routine) => routineStanding(place, routine.name))
}

function printItem(
  io: Io,
  routine: string,
  item: Proposal,
  standing: 'open' | 'dismissed',
  asJson?: boolean,
) {
  if (asJson) printJson(io, 'wholeloop/maintenance-item@1', { routine, standing, ...item })
  else if (standing === 'dismissed')
    io.out(`Dismissed ${item.id}. The routine ${routine} will not propose it again.`)
  else
    io.out(
      [
        `# ${item.title}`,
        ...(item.url ? ['', item.url] : []),
        '',
        item.body.trim(),
        '',
        `Next: wl maintain start ${routine} ${item.id}, or wl maintain dismiss ${routine} ${item.id} --reason "<why>"`,
      ].join('\n'),
    )
}

/** The routine and the id that a step needs. */
function named(positionals: string[], usage: string) {
  const [routine, id, ...extra] = positionals
  if (!routine || !id || extra.length)
    throw usageError('Name the routine and the id of one proposal.', usage)
  return { routine, id }
}

export const maintainCommand: Command = {
  summary: 'See the maintenance that routines propose, and start or dismiss it',
  forms: [
    {
      usage: LIST,
      schemas: ['maintenance@1'],
      does: 'Run the routines that you connected, and list what they propose.',
      example: 'wl maintain',
    },
    {
      usage: SHOW,
      schemas: ['maintenance-item@1'],
      does: 'Show one proposal with its details.',
      example: 'wl maintain show dependencies left-pad',
    },
    { usage: START, schemas: ['plan-start@1'], does: 'Start the plan of one proposal.' },
    {
      usage: DISMISS,
      schemas: ['maintenance-item@1'],
      does: 'Leave one out, so that nobody starts it.',
      example: 'wl maintain dismiss dependencies left-pad --reason "We remove it this month"',
    },
  ],
  options: {
    '<routine>': 'Only that routine. Without it, all of them.',
    reason: 'Why you leave it out.',
  },
  negative: 'A routine did not answer as it should.',
  async run(args, io) {
    const place = { root: requireRoot(io.cwd), store: storeRoot(io.env) }
    const now = io.clock?.now() ?? Date.now()
    const [sub, ...rest] = args
    if (sub === 'show') {
      const { values, positionals } = parse(rest, { json }, SHOW, true)
      const { routine, id } = named(positionals, SHOW)
      routineNamed(place, routine)
      printItem(io, routine, openProposal(place, routine, id), 'open', values.json)
      return EXIT.ok
    }
    if (sub === 'start') {
      const { values, positionals } = parse(rest, { json }, START, true)
      const target = named(positionals, START)
      routineNamed(place, target.routine)
      await startProposal(place, target, io, { json: values.json, now })
      return EXIT.ok
    }
    if (sub === 'dismiss') {
      const { values, positionals } = parse(
        rest,
        { json, reason: { type: 'string' } },
        DISMISS,
        true,
      )
      const { routine, id } = named(positionals, DISMISS)
      const reason = values.reason?.trim().replace(/\s+/g, ' ')
      if (!reason) throw usageError('Say why with --reason, so nobody proposes it again.', DISMISS)
      routineNamed(place, routine)
      await dismissProposal(place, routine, id, reason, now)
      const item = recordOf(place, routine)?.items.find((entry) => entry.id === id)
      if (item) printItem(io, routine, item, 'dismissed', values.json)
      return EXIT.ok
    }
    const {
      values,
      positionals: [name, ...extra],
    } = parse(args, { json }, LIST, true)
    if (extra.length) throw usageError('Name one routine, or none to read them all.', LIST)
    const routines = await read(place, io, name, now)
    if (values.json) printJson(io, 'wholeloop/maintenance@1', { routines })
    else if (!routines.length)
      io.out(
        'No maintenance routine is bound. Bind one with wl config bind maintenance.<name> command "<command>", or see wl config detect.',
      )
    else {
      io.out(routines.map((routine) => reportLines(routine).join('\n')).join('\n\n'))
      const first = routines.find(({ open }) => open.length)
      if (first)
        io.out(
          `\nNext: wl maintain show ${first.routine} ${first.open[0]?.id}, or start or dismiss it.`,
        )
    }
    return routines.some(({ problem }) => problem) ? EXIT.negative : EXIT.ok
  },
}
