// The last trial of a grant, and whether it still says something (#688). It is about one grant, one set of
// settings and one version of wl, so a change of any of them makes it a trial of something else.
import { createHash } from 'node:crypto'
import { readProjectConfig, readSharedConfig } from '../check/config.js'
import { settingIn } from '../check/settings.js'
import { type Rehearsal, rehearsal, type rehearsalStanding } from '../contracts/rehearsal.js'
import type { Value } from '../contracts/schema.js'
import { matches } from '../contracts/validate.js'
import { DAY, laterPoints, type Policy } from '../policy/policy.js'
import { CliError, EXIT } from '../shared/errors.js'
import { andList } from '../shared/text.js'
import { readRepositoryState, readUserConfig, writeRepositoryState } from '../state/store.js'
import { VERSION } from '../version.js'
import { carriedSettings } from './settings.js'

type Standing = Value<typeof rehearsalStanding>
export interface Place {
  root: string
  store: string
  env: NodeJS.ProcessEnv
}

const printOf = (value: unknown) =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 16)

/**
 * What was tried of a grant. Its dates are left out, and so are the tokens, the time and the runs: by
 * default they follow what the last changes used, so they would be others every day.
 */
export function grantPrint(policy: Policy): string {
  const { merge, release, expose, learn } = policy
  const plain = Object.entries({
    ...{ until: policy.until, integration: policy.integration, points: policy.points },
    ...{ kinds: policy.kinds, paths: policy.paths, forbid: policy.forbid },
    ...{ attempts: policy.attempts, maxDiff: policy.maxDiff, comment: policy.comment },
    ...{ queue: policy.queue, task: policy.task, move: policy.move },
    ...{ review: policy.review, reserved: policy.reserved, criteria: policy.criteria },
    ...{ questions: policy.questions, checkChanges: policy.checkChanges },
    ...{ maintain: policy.maintain, signals: policy.signals, goals: policy.goals },
    ...{ isolated: policy.isolated },
    merge: merge && [merge.limit, merge.revert === true],
    release: Boolean(release),
    expose: expose && [expose.flags, expose.wait],
    learn: learn && [learn.iterations, learn.followUps === true],
  }).filter(([, value]) => value !== undefined)
  return printOf(plain)
}

/** What identifies the settings of a trial. */
export const settingsPrint = ({ root, store, env }: Place) =>
  printOf(carriedSettings(root, store, env))

function lastRehearsal({ root, store }: Pick<Place, 'root' | 'store'>): Rehearsal | null {
  try {
    const value = readRepositoryState(store, 'rehearsal', root)
    return matches(rehearsal, value) ? (value as Rehearsal) : null
  } catch {
    // What cannot be read says nothing, and trying again writes it.
    return null
  }
}

/** Keep the result, in the place of the earlier one. */
export const keepRehearsal = ({ root, store }: Place, value: Rehearsal) =>
  writeRepositoryState(store, 'rehearsal', root, value)

/** What the last trial says of this grant now, or null without one. */
export function standingOf(place: Place, policy: Policy): Standing | null {
  const last = lastRehearsal(place)
  if (!last) return null
  const changed: Standing['changed'] = [
    ...(last.grant === grantPrint(policy) ? [] : (['grant'] as const)),
    ...(last.settings === settingsPrint(place) ? [] : (['settings'] as const)),
    ...(last.version === VERSION ? [] : (['version'] as const)),
  ]
  const { situations } = last
  return {
    ...{ at: last.at, passed: last.passed, changed, of: situations.length },
    as: situations.filter(({ passed }) => passed).length,
  }
}

const NAMES = { grant: 'the grant', settings: 'the settings', version: 'the version of wl' }
const utcDay = (at: number) => new Date(at).toISOString().slice(0, 10)
const day = (at: string, now: number) =>
  utcDay(Date.parse(at)) === utcDay(now)
    ? 'today'
    : utcDay(Date.parse(at)) === utcDay(now - DAY)
      ? 'yesterday'
      : `on ${at.slice(0, 10)}`
const changes = ({ changed }: Standing) =>
  `${andList(changed.map((one) => NAMES[one]))} changed since then`

/** One line for wl policy show. */
export function standingLine(standing: Standing | null, now: number): string {
  if (!standing) return 'Not tried yet. See it act in an invented project with wl policy rehearse.'
  const { at, as, of, passed, changed } = standing
  const said = `Tried ${day(at, now)}, ${as} of ${of} as it should${passed || as < of ? '' : ', and a command of yours did not answer'}.`
  return changed.length
    ? `${said} But ${changes(standing)}, so try it again with wl policy rehearse.`
    : said
}

/** Every layer counts, because a setting of one person must not take away what their team asks for. */
const requiresRehearsal = ({ root, store }: Pick<Place, 'root' | 'store'>) =>
  [readSharedConfig(root), readProjectConfig(root), readUserConfig(store)].some(
    (layer) => settingIn(layer, 'policy-rehearsal') === 'require',
  )

const beyondDraft = (policy: Policy) =>
  policy.until === 'ready' || policy.until === 'integrated' || laterPoints(policy).length > 0

/** Why a grant is not enough by itself here, or null. */
function missing(place: Place, policy: Policy): string | null {
  if (!requiresRehearsal(place) || !beyondDraft(policy)) return null
  const standing = standingOf(place, policy)
  if (!standing) return 'nobody has tried it here'
  if (standing.changed.length) return changes(standing)
  return standing.passed ? null : 'its last trial found something that is not as it should'
}

/** Refuse a grant that needs a good trial and has none, when the settings ask for it. */
export function requireRehearsal(place: Place, policy: Policy, options: readonly string[]): void {
  const why = missing(place, policy)
  if (!why) return
  throw new CliError(
    `A grant that goes further than a draft needs a good trial here (policy-rehearsal), and ${why}. Nothing was granted.`,
    EXIT.refused,
    `run ${withOptions('wl policy rehearse', options)}, then grant it again.`,
  )
}

/** The options as somebody can paste them in a terminal. */
export const withOptions = (command: string, options: readonly string[]) =>
  [
    command,
    ...options.map((word) =>
      /^[\w./,=:%@+-]+$/.test(word) ? word : `'${word.replaceAll("'", `'\\''`)}'`,
    ),
  ].join(' ')

/** A policy that was already given goes on, and the person hears once that nobody tried it like this. */
export function rehearsalNotices(place: Place, policy: Policy) {
  const why = missing(place, policy)
  if (!why) return []
  const { root, store, env } = place
  return [
    {
      key: `rehearsal ${printOf([policy.id, why, settingsPrint({ root, store, env }), VERSION])}`,
      text: `The policy goes on, but the settings ask for a good trial of it, and ${why}.`,
      next: 'Try it again with wl policy rehearse.',
    },
  ]
}
