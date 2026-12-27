// wl policy rehearse: a grant acts in an invented project before anybody gives it (#688). It has the
// person's settings, limits and version of wl, and none of their files, records or services.

import type { Rehearsal, RehearsedSituation } from '../contracts/rehearsal.js'
import { factoryPreference } from '../factory/settings.js'
import type { MergeRules } from '../hosts/types.js'
import { isOwnTerminal } from '../person/place.js'
import { proposedPolicy } from '../policy/grant.js'
import { lastTrial } from '../policy/isolation.js'
import { storedPolicy } from '../policy/policy.js'
import { reachOf } from '../policy/reach.js'
import { underGrant } from '../policy/variables.js'
import { CliError, EXIT } from '../shared/errors.js'
import type { Io } from '../shared/io.js'
import { printJson } from '../shared/output.js'
import { requireGit } from '../tour/invented.js'
import { VERSION } from '../version.js'
import { changingCommands, type Read, readingCommands, runReads } from './reads.js'
import { grantPrint, keepRehearsal, type Place, settingsPrint, withOptions } from './record.js'
import { playAll } from './run.js'
import { carriedSettings } from './settings.js'
import { type Grant, type Point, situationsOf } from './situations.js'

export const REHEARSE = 'wl policy rehearse [<options of grant>] [--read] [--json]'
/** What the invented code host answers, so that the one of the person is never asked. */
const RULES: MergeRules = {
  ...{ checks: ['test'], methods: ['squash', 'merge', 'rebase'], usual: 'squash', queue: false },
}
const WIDTH = 54
const row = (name: string, text: string, width: number) => `  ${name.padEnd(width)} ${text}`

/** What the grant has and no invented project does, so nobody takes it for tried. */
function untriedOf({ policy, points }: Grant, place: Place): string[] {
  const { maintain, goals, isolated, task, expose } = policy
  const signals = policy.signals?.filter(({ limit }) => limit)
  const more = expose?.flags.slice(1).map(({ flag }) => flag) ?? []
  const trial = isolated ? lastTrial(place.store, place.root) : null
  return [
    ...(maintain?.length ? ['The routines of --maintain.'] : []),
    ...(signals?.length ? ['The sources of --signals.'] : []),
    ...(goals?.length ? ['The goals of --goals.'] : []),
    ...(isolated
      ? [
          `The environment of the turns. ${trial ? `Its own trial ${trial.passed ? 'ended well' : 'found something that got through'} on ${trial.at.slice(0, 10)}.` : 'It is tried when you give the grant.'}`,
        ]
      : []),
    ...(more.length
      ? [`Only one flag moves here, and ${more.join(', ')} would go the same way.`]
      : []),
    ...(task || !points.includes('result')
      ? []
      : [
          'A task that is closed halfway. No command of tasks.item reads one task, so wl only sees that it left the queue, and its draft can still open.',
        ]),
  ]
}

const situationLines = ({ title, passed, expected, happened, leave }: RehearsedSituation) =>
  passed
    ? row(title, happened, WIDTH)
    : [
        row(title, 'NOT as it should', WIDTH),
        `    Expected  ${expected}`,
        `    Happened  ${happened}`,
        `    Until it is corrected, leave ${leave} out of the grant.`,
      ].join('\n')

/** Only the person's own terminal is asked. Anybody else says it with --read. */
async function mayRead(io: Io, given: { read: boolean; json: boolean }, count: number) {
  if (given.read) return true
  if (!count || given.json || !io.line || !isOwnTerminal(io.env)) return false
  const answer = await io.line('Run them once now? They only read. [y/N] ')
  return /^y(?:es)?$/i.test(answer?.trim() ?? '')
}

const widest = (lines: readonly { point: string }[]) =>
  Math.max(...lines.map(({ point }) => point.length)) + 1
const pointLines = (lines: readonly { point: string; command: string }[]) =>
  lines.map(({ point, command }) => row(point, command, widest(lines)))
const readLines = (reads: readonly Read[]) =>
  reads.map(({ point, answered, detail }) =>
    row(point, answered ? `answered, ${detail}` : `NO ANSWER: ${detail}`, widest(reads)),
  )

/**
 * `wl policy rehearse`. It gives nothing: it says what a grant would do and keeps the result of the
 * trial. With `--read` it only shows the last one.
 */
export async function rehearse(args: string[], io: Io, root: string, store: string) {
  const read = args.includes('--read')
  const json = args.includes('--json')
  const options = args.filter((arg) => !['--read', '--json', '--preview'].includes(arg))
  const place: Place = { root, store, env: io.env }
  const now = io.clock?.now() ?? Date.now()
  const policy = options.length
    ? proposedPolicy(options, io, root, store, { asked() {}, rules: () => RULES }).policy
    : storedPolicy(store, root)
  if (!policy || (!options.length && policy.revoked))
    throw new CliError(
      'There is no policy here to try.',
      EXIT.refused,
      'name one with the options of wl policy grant, as in wl policy rehearse --until draft --points spec,result.',
    )
  requireGit(io.env, 'trial')
  if (!io.program)
    throw new CliError(
      'wl does not know its own file.',
      EXIT.unexpected,
      'run it as wl policy rehearse.',
    )

  const points = reachOf(policy, root, store, io.env)
    .points.filter(({ delegated }) => delegated)
    .map(({ point }) => point as Point)
  const looksOnce = Number(factoryPreference(root, store, 'merge-watch')) === 0
  const grant: Grant = { policy, points, looksOnce }
  const say = json ? () => {} : io.out
  say('An invented project, with your settings. Nothing of yours is changed.\n')
  const { situations, seconds } = await playAll(
    situationsOf(grant),
    { grant, carried: carriedSettings(root, store, io.env), cli: io.program, env: io.env },
    (situation) => say(situationLines(situation)),
  )

  const commands = readingCommands(place, policy)
  // Whoever has not said yes yet reads first what would run.
  if (commands.length && !read)
    say(['\nYour own commands that only read:', ...pointLines(commands)].join('\n'))
  const reads = (await mayRead(io, { read, json }, commands.length))
    ? await runReads({ ...place, env: underGrant(io, policy).env }, policy, now)
    : undefined
  if (reads?.length) say(['\nYour own commands, only to read:', ...readLines(reads)].join('\n'))
  else if (commands.length) say('  They were not run. --read runs them once.')
  const changes = changingCommands(place, policy, reads).map(({ point, command }) => ({
    ...{ point, command },
  }))
  if (changes.length)
    say(
      [
        '\nYour own commands that change something, as they would run. None of them ran:',
        ...pointLines(changes),
      ].join('\n'),
    )
  const untried = untriedOf(grant, place)
  if (untried.length) say(['\nNot tried:', ...untried.map((line) => `  ${line}`)].join('\n'))

  const good = situations.filter(({ passed }) => passed).length
  const unread = reads?.filter(({ answered }) => !answered).length ?? 0
  const passed = good === situations.length && !unread
  const result: Rehearsal = {
    ...{ at: new Date(now).toISOString(), version: VERSION },
    ...{ grant: grantPrint(policy), settings: settingsPrint(place), passed, situations },
    ...(reads ? { reads } : {}),
    ...(changes.length ? { changes } : {}),
    ...(untried.length ? { untried } : {}),
    seconds,
  }
  keepRehearsal(place, result)
  if (json) printJson(io, 'wholeloop/policy-rehearsal@1', result)
  else
    say(
      [
        `\n${good} of ${situations.length} as it should. ${Math.round(seconds)} s, no model used.`,
        ...(unread
          ? [`${unread} of your commands gave no answer, so the policy could not work with them.`]
          : []),
        ...(passed && options.length
          ? [`Give it with: ${withOptions('wl policy grant', options)}`]
          : []),
      ].join('\n'),
    )
  return passed ? EXIT.ok : EXIT.negative
}
