// Gives a policy, once the person has read what it lets wl do.
import { agentEnvironment } from '../agent/environment.js'
import { enoughFor, enoughLine } from '../cost/forecast.js'
import { readSamples } from '../cost/samples.js'
import { authorsLine } from '../factory/authors.js'
import { cardNames, moveProblem } from '../factory/move.js'
import { queueRules } from '../factory/queue-rules.js'
import { itemProblem } from '../factory/task-now.js'
import { factoryClients } from '../factory/work.js'
import { goalUseLine, goalUseOf } from '../goal/grant.js'
import { routineUse, useLine } from '../maintenance/grant.js'
import { confirmed, inOwnTerminal } from '../person/place.js'
import { requireRehearsal, standingLine, standingOf, withOptions } from '../rehearse/record.js'
import { buildGate, reviewRounds } from '../run/clients.js'
import { CliError, EXIT } from '../shared/errors.js'
import type { Io } from '../shared/io.js'
import { printJson } from '../shared/output.js'
import { signalUseLine, signalUseOf } from '../signals/grant.js'
import { signalPreference } from '../signals/sources.js'
import { keepGrant, writeRepositoryState } from '../state/store.js'
import { grantProblem } from './angle-review.js'
import { personDecides } from './decision.js'
import { conditionsOf, proposedPolicy, REVIEWED } from './grant.js'
import { isolationLines, lastTrial, trialLines, tryLimits } from './isolation.js'
import { keptLine, keptPoints, mergeRulesOf, mergesToday } from './later.js'
import { heldLine, shortLines, tokensHeld } from './limits.js'
import { endOf, laterPoints, type Policy, policySummary, storedPolicy, usageFor } from './policy.js'
import { specGrantProblem } from './proposal.js'
import { reachOf } from './reach.js'
import { reservedLines, reservingOf } from './reserved-grant.js'
import { noteShown, requirePerson } from './shown.js'
import { underGrant, variableLines, variablesOf } from './variables.js'

/** The root alone would be a point before the one that ends the sentence. */
const pathsText = ({ paths }: Pick<Policy, 'paths'>) =>
  paths.includes('.') ? 'all' : paths.join(', ')

/** The policy as it is now, with what is used and what it cannot do here although it says so. */
export function show(
  io: Io,
  root: string,
  store: string,
  json?: boolean,
  enough?: ReturnType<typeof enoughFor>,
) {
  const summary = policySummary(store, root)
  const { active, policy, warning } = summary
  const usage = policy ? usageFor(policy, store, io.env).day : { runs: 0, tokens: 0, seconds: 0 }
  const reach = policy ? reachOf(policy, root, store, io.env) : undefined
  const rounds = reviewRounds(root, store)
  const signals = (policy?.signals ?? []).map((entry) =>
    signalUseOf({ root, store }, entry, io.clock?.now() ?? Date.now()),
  )
  const goals = (policy?.goals ?? []).map((entry) =>
    goalUseOf({ root, store }, entry, io.clock?.now() ?? Date.now()),
  )
  const variables = policy
    ? variablesOf(policy, io.env, factoryClients({ root, store, io, options: {} }, policy))
    : undefined
  const maintenance = (policy?.maintain ?? []).map((entry) =>
    routineUse({ root, store }, entry, io.clock?.now() ?? Date.now()),
  )
  const reserving = policy ? reservingOf({ root, store, env: io.env }, policy) : null
  const trial = lastTrial(store, root)
  const rehearsal = policy ? standingOf({ root, store, env: io.env }, policy) : null
  if (json)
    printJson(io, 'wholeloop/policy@1', {
      ...summary,
      usage,
      ...(policy ? { tokens: tokensHeld({ root, store, env: io.env }, policy) } : {}),
      ...(reach ? { reach } : {}),
      ...(maintenance.length ? { maintenance } : {}),
      ...(signals.length ? { signals } : {}),
      ...(goals.length ? { goals } : {}),
      ...(variables ? { variables } : {}),
      ...(enough ? { enough } : {}),
      ...(policy?.isolated && trial ? { isolation: trial } : {}),
      ...(reserving ? { reserving } : {}),
      ...(rehearsal ? { rehearsal } : {}),
    })
  else if (!policy) io.out('No policy for this repository. Grant one with wl policy grant.')
  else
    io.out(
      [
        `Policy ${policy.id}: ${active ? 'active' : policy.revoked ? 'revoked' : 'expired'}, expires ${policy.expiresAt}.`,
        `Endpoint: ${endOf(policy)}${policy.integration ? ` on ${policy.integration}` : ''}. Points: ${[...policy.points, ...laterPoints(policy)].join(', ') || 'none'}.`,
        ...(reach
          ? [
              ...reach.points.map(
                ({ point, delegated, detail }) =>
                  `${point}: ${delegated ? 'delegated' : 'not delegated'}, ${detail}`,
              ),
              `Practical endpoint: ${reach.endpoint}.`,
            ]
          : []),
        `Kinds: ${policy.kinds.join(', ')}. Paths: ${pathsText(policy)}. Forbidden: ${policy.forbid.join(', ') || 'none declared'}.`,
        `Per build: ${policy.attempts} attempts, ${policy.maxDiff} diff lines, ${policy.tokens.run} output tokens and ${policy.seconds.run}s.`,
        ...(rounds && rounds > policy.attempts
          ? [
              `A build can be reviewed ${rounds} times, and each correction is an attempt, so it stops after ${policy.attempts}. Grant --attempts ${rounds} to use every round.`,
            ]
          : []),
        `Today: ${usage.runs}/${policy.runs} runs, ${usage.tokens ?? 'unknown'}/${policy.tokens.day} output tokens and ${usage.seconds}/${policy.seconds.day}s.`,
        heldLine(tokensHeld({ root, store, env: io.env }, policy)),
        ...reviewLines(policy, root, store, io.env),
        ...checkChangeLines(policy),
        ...reservedLines(policy, { root, store, env: io.env }),
        ...laterLines(policy, root, store, io.clock?.now() ?? Date.now()),
        ...(policy.questions
          ? [
              'Questions of a plan: the model takes the safest answer and says so in the pull request.',
            ]
          : []),
        ...criteriaLines(policy, root, store, io.env),
        ...isolationLines(policy, root, store, io.env, io.clock?.now() ?? Date.now()),
        ...(variables ? variableLines(variables) : []),
        ...(enough ? [enoughLine(enough)] : []),
        standingLine(rehearsal, io.clock?.now() ?? Date.now()),
        ...authorsLine(policy),
        `Tracker comments: ${policy.comment ? 'one per item' : 'off'}.`,
        ...[itemProblem(policy, root, store) ?? []].flat(),
        ...moveLines(policy, root, store),
        ...goals.map(goalUseLine),
        ...maintenance.map(useLine),
        ...signals.map((use) =>
          signalUseLine(use, signalPreference({ root, store }, 'signals-interval')),
        ),
        ...(signals.some(({ limit }) => limit)
          ? [
              'Their text comes from outside. Each correction ends in a draft, with a test that failed before it.',
            ]
          : []),
        ...(warning ? [warning] : []),
      ].join('\n'),
    )
  return EXIT.ok
}

function moveLines(policy: Policy, root: string, store: string): string[] {
  if (!policy.move) return []
  const names = Object.entries(cardNames(root, store)).map(([state, name]) => `${state}: ${name}`)
  return [moveProblem(policy, root, store) ?? `Cards move to ${names.join(', ')}.`]
}

function criteriaLines(
  { criteria }: Policy,
  root: string,
  store: string,
  env: NodeJS.ProcessEnv,
): string[] {
  if (!criteria) return []
  const problem = specGrantProblem(criteria, root, store, env)
  const least = Math.min(...criteria.angles.map(({ minimum }) => minimum))
  return [
    `Tasks without criteria: those that wl proposes are accepted once every angle of the review of the spec gives ${least} or more. A question still waits for you.`,
    ...(queueRules(root, store).incomplete === 'propose'
      ? []
      : ['wl proposes none yet. Turn it on with wl config set queue-incomplete propose.']),
    ...(problem ? [problem] : []),
  ]
}

function reviewLines(
  { review, points, until, integration, merge }: Policy,
  root: string,
  store: string,
  env: NodeJS.ProcessEnv,
): string[] {
  if (!review) return []
  const counted = points.filter((point) => REVIEWED.includes(point))
  const least = Math.min(...review.angles.map(({ minimum }) => minimum))
  const problem = grantProblem(review, () => buildGate(root, store, env))
  const end = merge
    ? 'it is merged'
    : until === 'integrated'
      ? `it is on ${integration}. Merging that branch is yours`
      : until === 'ready'
        ? 'it is ready. Merging it is yours'
        : 'its draft. Merging it is yours'
  return [
    `A review by angles counts for ${counted.join(', ').replace(/, ([^,]*)$/, ' and $1')}: ${review.angles.length} ${review.angles.length === 1 ? 'angle' : 'angles'}, minimum ${least}${least === review.minimum ? '' : ` to ${review.minimum}`}.`,
    `Nobody reads a change before ${end}.`,
    ...(problem ? [problem] : []),
  ]
}

function laterLines(policy: Policy, root: string, store: string, now: number): string[] {
  const { merge } = policy
  const kept = keptPoints(root, store)
  return [
    ...conditionsOf(policy),
    ...(merge
      ? [`Merged by the policy today: ${mergesToday(store, root, now)} of ${merge.limit}.`]
      : []),
    ...laterPoints(policy)
      .filter((point) => kept.includes(point))
      .map(keptLine),
  ]
}

/** Said either way, because it decides whether some changes wait for the person. */
const checkChangeLines = ({ review, checkChanges }: Policy) =>
  !review
    ? []
    : [
        checkChanges
          ? 'A change that alters how it is checked: the policy accepts it after its review, and says so in the pull request.'
          : 'A change that alters how it is checked waits for you. --check-changes lets the policy accept it.',
      ]

/** The person reads what a policy gives before they give it, wherever they give it from. */
async function confirmGrant(
  { later, all }: { later: readonly string[]; all: readonly string[] },
  given: { summary: string; json: boolean | undefined; answered: boolean },
  root: string,
  io: Io,
): Promise<void> {
  if (later.length && !given.answered)
    requirePerson(root, io, given.summary, 'ask the person to run it in their own terminal.')
  // A caller that reads the answer still has a person in front, who sees this before it is given.
  const say = given.json ? io.err : io.out
  if (inOwnTerminal(io)) say(all.join('\n'))
  else if (later.length) say(later.join('\n'))
  await confirmed(io, 'Grant it?', 'The policy was not granted')
}

/** Asked before the person reads anything, because without an environment there is nothing to try. */
function requireWalls(policy: Policy, root: string, io: Io) {
  if (policy.withoutWalls || agentEnvironment(root, io.env)) return
  throw new CliError(
    'A policy needs walls for its turns, and no environment is connected. Nothing was granted.',
    EXIT.refused,
    'connect one with wl config apply agent-docker and wl config apply container-docker. If its turns can work on this computer as you, add --without-walls.',
  )
}

/** Before the policy is written, so that nothing starts with one whose limits do not hold. */
async function tryBefore(policy: Policy, io: Io, root: string, store: string) {
  const clients = factoryClients({ root, store, io, options: {} }, policy)
  const { env } = underGrant(io, policy)
  const trial = await tryLimits({ root, store, env, clients }, io.clock?.now() ?? Date.now())
  if (trial.passed) return
  throw new CliError(
    [
      'The policy was not granted, because something got through.',
      ...trialLines(trial, 'tried just now'),
    ].join('\n'),
    EXIT.refused,
    'ask the person to correct the environment and to grant it again.',
  )
}

const NOT_GRANTED = 'nothing was granted'

/**
 * `wl policy grant`. Nothing is written before the person has read the whole of it and said yes.
 * The new one takes the place of the old one. `answered` is for a caller that showed the same limits and
 * has the answer of the person to them.
 */
export async function grant(args: string[], io: Io, root: string, store: string, answered = false) {
  const { policy, summary, values } = proposedPolicy(args, io, root, store, {
    asked: () =>
      personDecides(
        root,
        io,
        Date.parse(storedPolicy(store, root)?.changedAt ?? '') || 0,
        NOT_GRANTED,
      ),
    rules: mergeRulesOf,
  })
  if (values.preview) {
    noteShown(root, io, summary)
    const options = args.filter((arg) => arg !== '--json' && arg !== '--preview')
    return preview(policy, io, root, store, options, values.json)
  }
  requireRehearsal(
    { root, store, env: io.env },
    policy,
    args.filter((arg) => arg !== '--json'),
  )
  requireWalls(policy, root, io)
  // What nobody would guess is said again beside the question, also to who did not see the preview.
  const later = [
    ...(policy.withoutWalls
      ? isolationLines(policy, root, store, io.env, io.clock?.now() ?? Date.now())
      : []),
    ...conditionsOf(policy),
  ]
  const lines = { later, all: givenLines(policy, io, root, store) }
  await confirmGrant(lines, { summary, json: values.json, answered }, root, io)
  if (policy.isolated) await tryBefore(policy, io, root, store)
  writeRepositoryState(store, 'policy', root, policy)
  keepGrant(store, policy.id, policy)
  return show(io, root, store, values.json, enoughFor(readSamples(store).items, root, policy))
}

/** What a policy lets wl do, in the words that the person reads before they give it. */
export const givenLines = (policy: Policy, io: Io, root: string, store: string) => {
  const reach = reachOf(policy, root, store, io.env)
  return [
    `It ends at ${reach.endpoint}, on ${policy.expiresAt.slice(0, 10)}. Points: ${[...policy.points, ...laterPoints(policy)].join(', ') || 'none'}.`,
    `Kinds: ${policy.kinds.join(', ')}. Paths: ${pathsText(policy)}. Forbidden: ${policy.forbid.join(', ') || 'none declared'}.`,
    `For each change: ${policy.attempts} attempts, ${policy.maxDiff} changed lines, ${policy.tokens.run} output tokens and ${policy.seconds.run}s.`,
    `For each day: ${policy.runs} runs, ${policy.tokens.day} output tokens and ${policy.seconds.day}s.`,
    heldLine(tokensHeld({ root, store, env: io.env }, policy)),
    ...shortLines({ root, store, env: io.env }, policy),
    ...authorsLine(policy),
    ...reviewLines(policy, root, store, io.env),
    ...checkChangeLines(policy),
    ...reservedLines(policy, { root, store, env: io.env }),
    ...(policy.isolated
      ? ['Its turns and their checks work behind walls, which wl tries before the policy counts.']
      : isolationLines(policy, root, store, io.env, io.clock?.now() ?? Date.now())),
    ...conditionsOf(policy),
    ...experimentalLine(policy),
  ]
}

/** What of a grant can change most, said before the person gives it. */
function experimentalLine(policy: Policy): string[] {
  const given = [
    ...(policy.until === 'integrated' ? ['integrate'] : []),
    ...laterPoints(policy),
    ...(policy.maintain?.length ? ['--maintain'] : []),
    ...(policy.goals?.length ? ['--goals'] : []),
  ]
  return given.length
    ? [`Experimental, so any new version can change it: ${given.join(', ')}.`]
    : []
}

/** What a grant would let wl do. It writes no policy, so the person can read it first. */
function preview(
  policy: Policy,
  io: Io,
  root: string,
  store: string,
  options: readonly string[],
  json?: boolean,
) {
  const now = io.clock?.now() ?? Date.now()
  const rehearsal = standingOf({ root, store, env: io.env }, policy)
  const reach = reachOf(policy, root, store, io.env)
  const reserving = reservingOf({ root, store, env: io.env }, policy)
  if (json)
    printJson(io, 'wholeloop/policy@1', {
      ...{ policy, active: false, preview: true as const, reach },
      ...(reserving ? { reserving } : {}),
      ...(rehearsal ? { rehearsal } : {}),
      usage: usageFor(policy, store, io.env).day,
    })
  else
    io.out(
      [
        'Nothing is granted yet. This is what the policy would let wl do:',
        ...givenLines(policy, io, root, store),
        rehearsal
          ? standingLine(rehearsal, now)
          : `To see it act in an invented project first: ${withOptions('wl policy rehearse', options)}`,
        'To give it, run the same command without --preview.',
      ].join('\n'),
    )
  return EXIT.ok
}
