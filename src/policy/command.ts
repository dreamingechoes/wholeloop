// A grant comes from the person and is stored separately from any branch it authorizes.

import { loadRun } from '../build/context.js'
import { workingTree } from '../build/tree.js'
import { requireRoot } from '../check/command.js'
import { parse } from '../cli/args.js'
import type { Command } from '../cli/commands.js'
import { CliError, EXIT, usageError } from '../cli/errors.js'
import type { Io } from '../cli/io.js'
import { printJson } from '../cli/output.js'
import { POLICY_POINTS } from '../contracts/policy.js'
import { enoughFor, enoughLine } from '../cost/forecast.js'
import { readSamples } from '../cost/samples.js'
import { authorsLine } from '../factory/authors.js'
import { queueRules } from '../factory/choose.js'
import { cardNames, moveProblem } from '../factory/move.js'
import { itemProblem } from '../factory/task-now.js'
import { factoryClients } from '../factory/work.js'
import { goalUseLine, goalUseOf } from '../goal/grant.js'
import { routineUse, useLine } from '../maintenance/grant.js'
import { REHEARSE, rehearse } from '../rehearse/command.js'
import { requireRehearsal, standingLine, standingOf, withOptions } from '../rehearse/record.js'
import { buildGate, reviewRounds } from '../run/clients.js'
import { differenceLines, seenLines } from '../seen/words.js'
import { confirmed, inOwnTerminal } from '../shared/person.js'
import { signalUseLine, signalUseOf } from '../signals/grant.js'
import { signalPreference } from '../signals/sources.js'
import { storeRoot } from '../state/location.js'
import { checkedTree } from '../state/project.js'
import { listRuns } from '../state/runs.js'
import { appendEvent, keepGrant, readRun, writeRepositoryState } from '../state/store.js'
import { grantProblem } from './angle-review.js'
import { decisionLine, personDecides } from './decision.js'
import { conditionsOf, GRANT, positiveNumber, proposedPolicy, REVIEWED } from './grant.js'
import { isolationLines, lastTrial, trialLines, tryLimits } from './isolation.js'
import { keptLine, keptPoints, laterLine, mergeRulesOf, mergesToday } from './later.js'
import {
  ask,
  DAY,
  endOf,
  laterPoints,
  type Policy,
  policyReach,
  policySummary,
  storedPolicy,
  usageFor,
} from './policy.js'
import { specGrantProblem } from './proposal.js'
import { reachOf } from './reach.js'
import { reservedLines, reservingOf } from './reserved-grant.js'
import { noteShown, requirePerson } from './shown.js'
import { underGrant, variableLines, variablesOf } from './variables.js'

const REVIEW = 'wl policy review <slug> [--finding "<open finding>"] [--json]'
const OVERRIDE = 'wl policy override <slug> <point> --note "<why>" [--json]'
const text = { type: 'string' } as const
const bool = { type: 'boolean' } as const
function show(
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
        `Kinds: ${policy.kinds.join(', ')}. Paths: ${policy.paths.join(', ')}. Forbidden: ${policy.forbid.join(', ') || 'none declared'}.`,
        `Per build: ${policy.attempts} attempts, ${policy.maxDiff} diff lines, ${policy.tokens.run} output tokens and ${policy.seconds.run}s.`,
        ...(rounds && rounds > policy.attempts
          ? [
              `A build can be reviewed ${rounds} times, and each correction is an attempt, so it stops after ${policy.attempts}. Grant --attempts ${rounds} to use every round.`,
            ]
          : []),
        `Today: ${usage.runs}/${policy.runs} runs, ${usage.tokens ?? 'unknown'}/${policy.tokens.day} output tokens and ${usage.seconds}/${policy.seconds.day}s.`,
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
  given: { summary: string; json: boolean | undefined },
  root: string,
  io: Io,
): Promise<void> {
  if (later.length)
    requirePerson(root, io, given.summary, 'ask the person to run it in their own terminal.')
  // A caller that reads the answer still has a person in front, who sees this before it is given.
  const say = given.json ? io.err : io.out
  if (inOwnTerminal(io)) say(all.join('\n'))
  else if (later.length) say(later.join('\n'))
  await confirmed(io, 'Grant it?', 'The policy was not granted')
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

async function grant(args: string[], io: Io, root: string, store: string) {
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
  const conditions = conditionsOf(policy)
  const lines = { later: conditions, all: givenLines(policy, io, root, store) }
  await confirmGrant(lines, { summary, json: values.json }, root, io)
  if (values.isolated) await tryBefore(policy, io, root, store)
  writeRepositoryState(store, 'policy', root, policy)
  keepGrant(store, policy.id, policy)
  return show(io, root, store, values.json, enoughFor(readSamples(store).items, root, policy))
}

/** What a policy lets wl do, in the words that the person reads before they give it. */
const givenLines = (policy: Policy, io: Io, root: string, store: string) => {
  const reach = reachOf(policy, root, store, io.env)
  return [
    `It ends at ${reach.endpoint}, in ${policy.expiresAt.slice(0, 10)}. Points: ${[...policy.points, ...laterPoints(policy)].join(', ') || 'none'}.`,
    `Kinds: ${policy.kinds.join(', ')}. Paths: ${policy.paths.join(', ')}. Forbidden: ${policy.forbid.join(', ') || 'none declared'}.`,
    `For each change: ${policy.attempts} attempts, ${policy.maxDiff} changed lines, ${policy.tokens.run} output tokens and ${policy.seconds.run}s.`,
    `For each day: ${policy.runs} runs, ${policy.tokens.day} output tokens and ${policy.seconds.day}s.`,
    ...authorsLine(policy),
    ...reviewLines(policy, root, store, io.env),
    ...checkChangeLines(policy),
    ...reservedLines(policy, { root, store, env: io.env }),
    ...conditionsOf(policy),
  ]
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

export const policyCommand: Command = {
  summary: 'Grant, inspect or revoke a repository policy',
  usage: [
    GRANT,
    REHEARSE,
    'wl policy show|revoke [--json]',
    'wl policy extend [--expires <days>] [--json]',
    'wl policy report [--since <date>] [--json]',
    REVIEW,
    OVERRIDE,
  ],
  async run(args, io) {
    const [sub, ...rest] = args
    const root = requireRoot(io.cwd)
    const store = storeRoot(io.env)
    if (sub === 'grant') return grant(rest, io, root, store)
    if (sub === 'rehearse') return rehearse(rest, io, root, store)
    if (sub === 'show')
      return show(io, root, store, parse(rest, { json: bool }, 'wl policy show').values.json)
    if (sub === 'report') {
      const { values } = parse(
        rest,
        { json: bool, since: text },
        'wl policy report [--since <date>]',
      )
      const since = values.since ? Date.parse(values.since) : 0
      if (!Number.isFinite(since))
        throw usageError('Use an ISO date for --since.', 'wl policy report [--since <date>]')
      const summary = policySummary(store, root)
      const runs = listRuns(store, { repo: root })
      const decisions = runs
        .flatMap(({ slug, policyDecisions }) =>
          (policyDecisions ?? [])
            .filter(({ at }) => Date.parse(at) >= since)
            .map((item) => ({ slug, ...item })),
        )
        .sort((a, b) => a.at.localeCompare(b.at))
      const later = runs
        .flatMap(({ slug, laterDecisions }) =>
          (laterDecisions ?? [])
            .filter(({ at }) => Date.parse(at) >= since)
            .map((item) => ({ slug, ...item })),
        )
        .sort((a, b) => a.at.localeCompare(b.at))
      // What a person did by themselves is not something that a policy answers for.
      const changed = runs.flatMap(({ slug, seen = [], policyDecisions, laterDecisions }) => {
        const own = policyDecisions || laterDecisions
        const recent = seen.filter(({ at }) => Date.parse(at) >= since)
        return own && recent.length ? [{ slug, seen: recent }] : []
      })
      const seen = changed.flatMap(({ slug, seen }) => seen.map((one) => ({ slug, seen: one })))
      if (values.json)
        printJson(io, 'wholeloop/policy-report@1', {
          ...{ ...summary, decisions },
          ...(later.length ? { later } : {}),
          ...(seen.length ? { seen } : {}),
        })
      else
        io.out(
          [
            ...differenceLines(changed),
            ...decisions.map(
              (record) =>
                `${record.slug}: ${decisionLine(record)}${record.replaced ? ` Replaced by the person: ${record.replaced}` : ''}`,
            ),
            ...later.map(
              (record) =>
                `${record.slug}: ${laterLine(record)}${record.replaced ? ` Replaced by the person: ${record.replaced}` : ''}`,
            ),
            ...changed.flatMap(({ slug, seen }) =>
              seenLines(seen).map((line) => `${slug}: ${line}`),
            ),
            ...(!decisions.length && !later.length ? ['No decisions recorded by a policy.'] : []),
            ...(summary.warning ? [summary.warning] : []),
          ].join('\n'),
        )
      return EXIT.ok
    }
    if (sub === 'extend' || sub === 'revoke') {
      const { values } = parse(
        rest,
        { json: bool, ...(sub === 'extend' ? { expires: text } : {}) },
        `wl policy ${sub}`,
      )
      const prior = storedPolicy(store, root) ?? ask('There is no policy for this repository.')
      const now = new Date()
      const next: Policy = { ...prior, changedAt: now.toISOString() }
      // Taking it away only makes it safer, so nobody has to show that they are the person.
      if (sub === 'revoke') next.revoked = true
      else {
        personDecides(root, io, Date.parse(prior.changedAt), 'the policy ends when it did')
        if (prior.revoked) return ask('A revoked policy needs a new grant.')
        const days = typeof values.expires === 'string' ? values.expires : '7'
        next.expiresAt = new Date(
          now.getTime() + positiveNumber(days, 'expires', 30) * DAY,
        ).toISOString()
        if (inOwnTerminal(io))
          (values.json ? io.err : io.out)(givenLines(next, io, root, store).join('\n'))
        await confirmed(io, 'Extend it?', 'The policy was not extended')
      }
      writeRepositoryState(store, 'policy', root, next)
      return show(io, root, store, values.json)
    }
    if (sub === 'review' || sub === 'override') {
      const {
        values,
        positionals: [slug, point, ...extra],
      } = parse(
        rest,
        { json: bool, finding: text, note: text },
        sub === 'review' ? REVIEW : OVERRIDE,
        true,
      )
      if (!slug || extra.length || (sub === 'review' && point))
        throw usageError('Name one build.', sub === 'review' ? REVIEW : OVERRIDE)
      const { run, work } = loadRun(io, slug, sub === 'review' ? REVIEW : OVERRIDE)
      const events = readRun(store, run.id)
      if (sub === 'override') {
        const selected = POLICY_POINTS.find((item) => item === point)
        const prior = run.policyDecisions
          ?.filter((item) => item.point === selected && !item.replaced)
          .at(-1)
        if (!selected || !prior || !values.note?.trim())
          return ask('Name a recorded policy decision and the person’s reason to replace it.')
        personDecides(root, io, Date.parse(prior.at))
        appendEvent(store, run.id, root, {
          type: 'policy.overridden',
          point: selected,
          note: values.note.trim(),
        })
        return show(io, root, store, values.json)
      }
      const heard = personDecides(root, io, Date.parse(events.at(-1)?.at ?? '') || 0)
      const tree = workingTree(work)
      if (!run.lastCheck?.passed || !checkedTree(run.lastCheck, tree))
        return ask('Run the checks on this tree before recording its review.')
      const review = {
        tree,
        findings: values.finding?.trim() ? [values.finding.trim()] : [],
        heard,
      }
      appendEvent(store, run.id, root, { type: 'policy.reviewed', review })
      if (values.json) printJson(io, 'wholeloop/policy-review@1', { slug, run: run.id, review })
      else
        io.out(
          `Review for ${tree}: ${review.findings.length ? 'open finding recorded' : 'no open finding recorded'}.`,
        )
      return EXIT.ok
    }
    throw usageError(
      'Choose grant, rehearse, show, extend, revoke, review, override or report.',
      GRANT,
    )
  },
}
