// wl goal: a result with its number, agreed once and looked at whenever somebody wants to know how far it
// is (#604). wl runs the measure, so neither a person nor a model says that a goal is met.
import { existsSync, readFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { loadRun } from '../build/context.js'
import { workingTree } from '../build/tree.js'
import { requireRoot } from '../check/command.js'
import { parse } from '../cli/args.js'
import type { Command } from '../cli/commands.js'
import { CliError, EXIT, formatError, usageError } from '../cli/errors.js'
import type { Io } from '../cli/io.js'
import { printJson } from '../cli/output.js'
import { skillInvoker } from '../cli/skill.js'
import { noticeAccess } from '../install/access.js'
import { unconnectedMetrics } from '../integrations/connected.js'
import { amountText, uncompared } from '../metrics/value.js'
import { slugProblem } from '../plan/naming.js'
import { goalPath, openWorkFolder, shownPath } from '../plan/workspace.js'
import { guidanceFile } from '../rules/inventory.js'
import { remoteUrl } from '../shared/git.js'
import { requireReply, UNHEARD_LINE } from '../shared/heard.js'
import { andList } from '../shared/text.js'
import {
  findGoal,
  type GoalReading,
  type GoalState,
  type GoalTerms,
  listGoals,
} from '../state/goals.js'
import { storeRoot } from '../state/location.js'
import { noRunNamed } from '../state/runs.js'
import { appendEvent, newRunId, readRun, registerRepo, writeRunFile } from '../state/store.js'
import { touchedMeasure } from './attempt.js'
import { attemptLines, openNext } from './attempts.js'
import { changedTerms, GOAL_SECTIONS, measureHash, termsHash } from './document.js'
import { gatherReleases, type History, historyOf } from './history.js'
import { type Baseline, branchTip, readCommit } from './measure.js'
import { openFiles, requireGoalFiles } from './measure-files.js'
import { readRelease } from './release.js'
import { patienceOf } from './settings.js'
import {
  amountOf,
  endOf,
  type GoalSummary,
  holds,
  numberLine,
  standingText,
  summaryOf,
  targetText,
} from './standing.js'
import { written } from './written.js'

const START_USAGE = 'wl goal start <slug> "<what should be true>" [--json]'
const CHECK_USAGE = 'wl goal check <slug> [--metric <name> --value "<number>"] [--json]'
const APPROVE_USAGE = 'wl goal approve <slug> [--json]'
const SHOW_USAGE = 'wl goal [<slug>] [--json]'
const CONTINUE_USAGE = 'wl goal <slug> --continue "<idea>" [--json]'
const ALLOW_USAGE = 'wl goal <slug> --allow <attempt> [--json]'
const USAGE = [START_USAGE, CHECK_USAGE, APPROVE_USAGE, SHOW_USAGE, CONTINUE_USAGE, ALLOW_USAGE]
const STEPS = ['start', 'check', 'approve']

interface Place {
  root: string
  store: string
}
const placeOf = (io: Io): Place => ({ root: requireRoot(io.cwd), store: storeRoot(io.env) })

function goalNamed({ root, store }: Place, slug: string | undefined, usage: string): GoalState {
  if (!slug) throw usageError('Name one goal.', usage)
  const goal = findGoal(store, root, slug)
  if (!goal)
    throw noRunNamed(slug, {
      what: 'goal *',
      next: `wl goal start ${slug} "<what should be true>"`,
      among: listGoals(store, root),
    })
  return goal
}

function start(args: string[], io: Io): number {
  const { values, positionals } = parse(args, { json: { type: 'boolean' } }, START_USAGE, true)
  const [slug = '', ...words] = positionals
  const text = words.join(' ').trim()
  const problem = slugProblem(slug)
  if (problem) throw usageError(problem, START_USAGE)
  if (STEPS.includes(slug))
    throw usageError(`${slug} is a step of wl goal. Choose another name.`, START_USAGE)
  if (!text) throw usageError('Say in quotes what should be true.', START_USAGE)
  const { root, store } = placeOf(io)
  const file = goalPath(root, slug)
  const folder = shownPath(io.cwd, dirname(file))
  if (existsSync(dirname(file)))
    throw new CliError(
      `Work named ${slug} already exists at ${folder}.`,
      EXIT.refused,
      `choose another slug, or ask the person whether ${folder} can be removed because its work is finished.`,
    )
  openWorkFolder(root, slug)
  noticeAccess(io, root)
  const run = newRunId(slug)
  registerRepo(store, root, remoteUrl(root))
  appendEvent(store, run, root, { type: 'goal.started', slug, goal: text })
  const guidance = guidanceFile(root, io.env)
  if (values.json) {
    printJson(io, 'wholeloop/goal-start@1', {
      ...{ run, slug, document: file, sections: [...GOAL_SECTIONS], guidance },
    })
    return EXIT.ok
  }
  io.out(
    [
      `Goal: ${shownPath(io.cwd, file)}`,
      `Sections: ${GOAL_SECTIONS.join(', ')}`,
      ...(guidance ? [`Guidance: ${guidance}`] : []),
      `Next: write its measure and limits with the person, then run wl goal check ${slug}`,
    ].join('\n'),
  )
  return EXIT.ok
}

/** What the numbers say against agreeing the goal, each with what to do. */
function readingProblems(terms: GoalTerms, reading: GoalReading, slug: string): string[] {
  const { measure, guardrails } = reading
  const problems: string[] = []
  for (const number of [measure, ...guardrails]) {
    const { metric, state, detail, target, value } = number
    if (state === 'waiting') continue
    if (state !== 'value')
      problems.push(
        `${metric} could not be read: ${detail ?? state}. Correct what it reads, or bind metric.${metric} to something else.`,
      )
    else if (number.met === null)
      problems.push(
        `${metric} cannot be compared with its target. ${uncompared({ ...number, baseline: { value }, target }) ?? `Write "${target}" in another way.`}`,
      )
  }
  const { value, unit, readings = [], met, metric } = measure
  if (terms.gainUnit && value !== null && terms.gainUnit !== unit)
    problems.push(
      `The smallest gain is in ${terms.gainUnit}, and ${metric} ${unit ? `is in ${unit}` : 'has no unit'}. Write it in the unit of the measure.`,
    )
  const spread = Math.max(...readings) - Math.min(...readings)
  if (readings.length > 1 && spread > terms.gain)
    problems.push(
      `${metric} is too noisy to decide anything: the same files gave ${readings.join(', ')}, and the smallest gain is ${terms.gain}. Make the measure steadier, or agree a larger gain.`,
    )
  if (met)
    problems.push(
      `${metric} is already ${targetText(measure.target)}: ${amountText(measure)}. Agree a target that is not met yet, or end it with wl drop ${slug} "<why>".`,
    )
  for (const number of guardrails)
    if (number.met === false)
      problems.push(
        `The guardrail ${number.metric} is already broken: ${amountText(number)}, and it has to stay ${targetText(number.target)}. Correct that first, or agree another limit.`,
      )
  return problems
}

const cannotAgree = (problems: string[], slug: string) =>
  new CliError(
    `The goal cannot be agreed yet:\n${problems.map((problem) => `- ${problem}`).join('\n')}`,
    EXIT.negative,
    `solve each one with the person, then run wl goal check ${slug} again.`,
  )

/** The first numbers stay while they mean the same, whatever else of the goal changes. */
const isSame = (goal: GoalState, terms: GoalTerms) =>
  goal.agreed !== undefined && measureHash(goal.agreed.terms) === measureHash(terms)
const baselineOf = (goal: GoalState, terms: GoalTerms): Baseline =>
  isSame(goal, terms) ? goal.readings[0] : undefined

async function check(args: string[], io: Io): Promise<number> {
  const { values, positionals } = parse(
    args,
    { metric: { type: 'string' }, value: { type: 'string' }, json: { type: 'boolean' } },
    CHECK_USAGE,
    true,
  )
  if (positionals.length > 1) throw usageError('Name one goal.', CHECK_USAGE)
  if ((values.metric === undefined) !== (values.value === undefined))
    throw usageError('Give both --metric and --value.', CHECK_USAGE)
  const place = placeOf(io)
  const { root, store } = place
  const goal = goalNamed(place, positionals[0], CHECK_USAGE)
  const { slug } = goal
  if (goal.ended?.reason === 'dropped')
    throw new CliError(`${slug} was dropped.`, EXIT.refused, 'start another goal with a new name.')
  const now = io.clock?.now() ?? Date.now()
  const { commit } = branchTip(root)
  requireGoalFiles(root, commit)
  const document = written(place, slug, now, commit)
  if (!document)
    throw new CliError(
      `The goal at ${goalPath(root, slug)} is not written yet.`,
      EXIT.refused,
      `write it there with the sections ${GOAL_SECTIONS.join(', ')}, then run wl goal check ${slug}.`,
    )
  const { terms } = document
  if (!terms) throw cannotAgree(document.problems, slug)
  const onCommit = terms.read === 'on each commit'
  if (values.metric !== undefined && onCommit)
    throw new CliError(
      `${slug} is read on each commit, by its command.`,
      EXIT.refused,
      `run wl goal check ${slug} without --value.`,
    )
  const history = readRun(store, goal.id)
  const reply = values.metric === undefined ? undefined : requireReply(history, root, io.env).reply
  const unconnected = unconnectedMetrics([terms.measure, ...terms.guardrails], io.env, root)
  const hash = termsHash(terms)
  const baseline = baselineOf(goal, terms)
  const reading = onCommit
    ? await readCommit(root, commit, terms, { io, baseline })
    : {
        ...(await readRelease(terms, {
          ...{ root, store, env: io.env, goal, hash, history, baseline, now },
          ...(values.metric === undefined || values.value === undefined
            ? {}
            : {
                declared: { metric: values.metric.replace(/^metric\./, ''), value: values.value },
              }),
        })),
        commit,
      }
  const problems = readingProblems(terms, reading, slug)
  const numbers = [reading.measure, ...reading.guardrails]
  const waiting = numbers.filter(({ state }) => state === 'waiting')
  const ready = !problems.length && !waiting.length
  appendEvent(store, goal.id, root, {
    type: 'goal.checked',
    ...{ hash, terms, reading },
    ...(ready ? { ready: true as const } : {}),
    ...(reply ? { replyAt: reply.at } : {}),
  })
  const lines = [
    numberLine(reading.measure, 'measure'),
    ...reading.guardrails.map((number) => numberLine(number, 'guardrail')),
  ]
  if (problems.length) {
    if (!values.json) io.out([...lines, ...unconnected].join('\n'))
    throw cannotAgree(problems, slug)
  }
  const changed = goal.agreed ? changedTerms(goal.agreed.terms, terms) : undefined
  const reads = openFiles(root, commit, terms)
  const [first] = waiting
  const next = first
    ? `Next: ask the person for ${first.metric}, then run wl goal check ${slug} --metric ${first.metric} --value "<number>"`
    : changed && !changed.length && goal.phase === 'open'
      ? 'Next: nothing. It says the same that the person agreed.'
      : `Next: show it to the person. When they agree, run wl goal approve ${slug}`
  if (values.json) {
    printJson(io, 'wholeloop/goal-check@1', {
      ...{ run: goal.id, slug, ready, terms, reading },
      ...(changed ? { changed } : {}),
      ...(reads.length ? { reads } : {}),
      ...(unconnected.length ? { unconnected } : {}),
      next,
    })
    return EXIT.ok
  }
  io.out(
    [
      ...lines,
      `A gain of less than ${terms.gain}${terms.gainUnit ? ` ${terms.gainUnit}` : ''} does not count. At most ${terms.attempts} ${terms.attempts === 1 ? 'attempt' : 'attempts'}, until ${terms.until}.`,
      ...(terms.files
        ? [
            `An attempt that changes ${andList(terms.files.map(({ path }) => path))} stops for the person.`,
          ]
        : []),
      ...(reads.length
        ? [
            `An attempt can change ${andList(reads)}, which the commands read. Name in goal-files what it should not.`,
          ]
        : []),
      ...(changed?.length ? [`Changed since it was agreed: ${andList(changed)}.`] : []),
      ...unconnected,
      next,
    ].join('\n'),
  )
  return EXIT.ok
}

function approve(args: string[], io: Io): number {
  const { values, positionals } = parse(args, { json: { type: 'boolean' } }, APPROVE_USAGE, true)
  if (positionals.length > 1) throw usageError('Name one goal.', APPROVE_USAGE)
  const place = placeOf(io)
  const { root, store } = place
  const goal = goalNamed(place, positionals[0], APPROVE_USAGE)
  const { slug, checked, agreed } = goal
  const again = `run wl goal check ${slug} and show the person what it says.`
  if (goal.ended?.reason === 'dropped')
    throw new CliError(`${slug} was dropped.`, EXIT.refused, 'start another goal with a new name.')
  const { commit } = branchTip(root)
  const document = written(place, slug, io.clock?.now() ?? Date.now(), commit)
  if (document && !document.terms) throw cannotAgree(document.problems, slug)
  const terms = document?.terms
  const hash = terms && termsHash(terms)
  const same = agreed !== undefined && agreed.hash === hash && goal.phase === 'open'
  if (!terms || !hash || (!same && !checked))
    throw new CliError(`${slug} has not been measured yet.`, EXIT.refused, again)
  if (!same && checked?.hash !== hash)
    throw new CliError(`${slug} changed after it was measured.`, EXIT.refused, again)
  // An end closes what was agreed until then, so going on needs numbers of today.
  if (!same && (!checked?.ready || (goal.ended && goal.ended.at > checked.at)))
    throw new CliError(`${slug} cannot be agreed as it was measured.`, EXIT.refused, again)
  const reading = same ? goal.readings.at(-1) : checked?.reading
  if (!reading) throw new CliError(`${slug} has not been measured yet.`, EXIT.refused, again)
  let heard = agreed?.heard ?? 'unknown'
  if (!same) {
    const seen = Date.parse(checked?.at ?? '')
    const answer = requireReply(readRun(store, goal.id), root, io.env, undefined, seen)
    heard = answer.heard
    appendEvent(store, goal.id, root, {
      type: 'goal.agreed',
      ...{ hash, terms, reading, heard },
      ...(isSame(goal, terms) ? { same: true as const } : {}),
      ...(answer.reply ? { replyAt: answer.reply.at } : {}),
    })
    writeRunFile(store, goal.id, 'goal.md', document?.text ?? '')
  }
  const next = `Next: ${skillInvoker(io.env, root)('wl-goal', slug).command} plans the first attempt. wl goal ${slug} says how far it is.`
  const number = amountOf(reading.measure)
  if (values.json) {
    printJson(io, 'wholeloop/goal-approve@1', {
      ...{ run: goal.id, slug, hash, terms, number, heard },
      ...(same ? { already: true as const } : {}),
      next,
    })
    return EXIT.ok
  }
  io.out(
    [
      `${same ? 'Already agreed' : 'Agreed'}: ${slug}, from ${amountText(number)} to ${targetText(terms.measure.target)}, in at most ${terms.attempts} ${terms.attempts === 1 ? 'attempt' : 'attempts'} until ${terms.until}.`,
      ...(heard === 'unknown' ? [UNHEARD_LINE] : []),
      next,
    ].join('\n'),
  )
  return EXIT.ok
}

/** Whether its number of now can still change what the goal says of itself. */
const looksAgain = ({ phase, ended }: GoalState) => phase === 'open' || ended?.reason === 'met'

/** Reads a goal again when there is something new to read, and records how that ends. */
async function refresh(place: Place, found: GoalState, io: Io) {
  const { root, store } = place
  const again = () => findGoal(store, root, found.slug) ?? found
  let history = historyOf(store, root, found)
  let problem: string | undefined
  const { agreed } = found
  if (!agreed || !looksAgain(found)) return { history, problem }
  if (gatherReleases(store, root, history)) history = { ...history, goal: again() }
  if (agreed.terms.read === 'on each commit') {
    try {
      const { commit } = branchTip(root)
      const last = found.readings.at(-1)
      if (last?.commit !== commit || last.measure.state !== 'value') {
        const options = { io, baseline: found.readings[0], agreedAt: agreed.commit }
        appendEvent(store, found.id, root, {
          type: 'goal.read',
          reading: await readCommit(root, commit, agreed.terms, options),
        })
        history = { ...history, goal: again() }
      }
    } catch (error) {
      // The rest is recorded already, and is worth more than a refusal.
      if (!(error instanceof CliError)) throw error
      problem = formatError(error)
    }
  }
  const { goal, attempts } = history
  const reason = goal.ended
    ? null
    : endOf(goal, attempts, io.clock?.now() ?? Date.now(), patienceOf(root))
  if (!reason) return { history, problem }
  const number = summaryOf(goal).number ?? { value: null }
  appendEvent(store, goal.id, root, { type: 'goal.ended', reason, number })
  return { history: { ...history, goal: again() }, problem }
}

/** The person has an idea after attempts that brought nothing, so the goal goes on with it. */
function goOn(place: Place, { goal, attempts }: History, idea: string, io: Io): void {
  const { root, store } = place
  const { slug, ended } = goal
  const { spoiled } = summaryOf(goal, attempts)
  const agree = `change ${shownPath(io.cwd, goalPath(root, slug))} with the person, and run wl goal check ${slug}.`
  if (!ended)
    throw new CliError(`${slug} is not over.`, EXIT.refused, `wl goal ${slug} says what is next.`)
  if (ended.reason !== 'no progress' && !spoiled)
    throw new CliError(
      `An idea is not enough to go on with ${slug}: it ended because of ${ended.reason === 'met' ? 'its target, which is met' : `"${ended.reason}"`}.`,
      EXIT.refused,
      ended.reason === 'dropped' ? 'start another goal with a new name.' : agree,
    )
  const now = io.clock?.now() ?? Date.now()
  const { ended: _ended, ...open } = goal
  const last = open.readings.at(-1)
  const left = endOf({ ...open, patience: ended.at }, attempts, now)
  if (left && !(last && holds(last)))
    throw new CliError(
      `${slug} has ${left === 'past its date' ? 'no days' : 'no attempts'} left.`,
      EXIT.refused,
      agree,
    )
  const history = readRun(store, goal.id)
  const { reply } = requireReply(history, root, io.env, undefined, Date.parse(ended.at))
  appendEvent(store, goal.id, root, {
    ...{ type: 'goal.continued', idea },
    ...(reply ? { replyAt: reply.at } : {}),
  })
}

/** The numbers stay the agreed ones. Only the change may carry another version of their files. */
function allow({ root, store }: Place, goal: GoalState, attempt: string, io: Io): string[] {
  const context = loadRun(io, attempt, ALLOW_USAGE)
  const { run, work } = context
  const terms = goal.agreed?.terms
  if (!terms || run.goalOf?.run !== goal.id)
    throw new CliError(
      `${attempt} is not an attempt of ${goal.slug}.`,
      EXIT.refused,
      `wl goal ${goal.slug} lists them.`,
    )
  const touched = touchedMeasure(context, goal, terms, {
    tree: workingTree(work),
    now: io.clock?.now() ?? Date.now(),
  })
  const events = readRun(store, run.id)
  const asked = [...events]
    .reverse()
    .find(
      (event) => event.type === 'goal.unmeasured' && event.unmeasured.kind === 'measure changed',
    )
  if (!touched || !asked)
    throw new CliError(
      `${attempt} changes nothing that needs this.`,
      EXIT.refused,
      `run wl check --for ${attempt}.`,
    )
  const { reply } = requireReply(events, root, io.env, undefined, Date.parse(asked.at))
  appendEvent(store, run.id, root, {
    ...{ type: 'goal.allowed', ids: touched.ids },
    ...(reply ? { replyAt: reply.at } : {}),
  })
  return touched.paths
}

function nextOf(
  { root }: Place,
  { goal, attempts }: History,
  summary: GoalSummary,
  changed: readonly string[],
  io: Io,
): string {
  const { slug } = goal
  const skill = skillInvoker(io.env, root)('wl-goal', slug).command
  if (summary.state === 'proposed')
    return goal.checked?.ready
      ? `Next: show it to the person. When they agree, run wl goal approve ${slug}`
      : `Next: write its measure and limits with the person, then run wl goal check ${slug}`
  if (changed.length)
    return `Next: wl goal check ${slug} measures it as it is now, for the person to agree it again.`
  const open = attempts.find(({ result }) => result === 'open')
  if (open) return `Next: ${openNext(open)}.`
  if (summary.state === 'open')
    return `Next: ${skill} plans attempt ${(summary.attempts?.used ?? 0) + 1}`
  if (summary.ended === 'no progress' || summary.spoiled)
    return `Next: with a new idea the person can go on: wl goal ${slug} --continue "<idea>"`
  if (summary.ended === 'met' || summary.ended === 'dropped') return 'Next: nothing.'
  return `Next: nothing. To go on, change ${shownPath(io.cwd, goalPath(root, slug))} with the person and run wl goal check ${slug}.`
}

/** What the document or the bindings say now and nobody agreed yet. */
function changedNow(place: Place, { agreed, phase, slug }: GoalState, now: number): string[] {
  if (!agreed || phase !== 'open') return []
  try {
    const document = written(place, slug, now, branchTip(place.root).commit)
    if (!document) return []
    return document.terms
      ? changedTerms(agreed.terms, document.terms)
      : ['something that wl cannot read any more']
  } catch (error) {
    if (!(error instanceof CliError)) throw error
    return []
  }
}

async function show(args: string[], io: Io): Promise<number> {
  const { values, positionals } = parse(
    args,
    { continue: { type: 'string' }, allow: { type: 'string' }, json: { type: 'boolean' } },
    SHOW_USAGE,
    true,
  )
  if (positionals.length > 1) throw usageError('Name one goal at most.', SHOW_USAGE)
  const place = placeOf(io)
  const { root, store } = place
  const now = io.clock?.now() ?? Date.now()
  const patience = patienceOf(root)
  const [slug] = positionals
  const idea = values.continue?.trim()
  if (values.continue !== undefined && (!slug || !idea))
    throw usageError('Name one goal, and say in quotes what to try.', CONTINUE_USAGE)
  if (values.allow !== undefined && (!slug || !values.allow || idea))
    throw usageError('Name one goal and one of its attempts.', ALLOW_USAGE)
  if (!slug) {
    const goals = listGoals(store, root).map((goal) =>
      summaryOf(goal, historyOf(store, root, goal).attempts, now, patience),
    )
    if (values.json) printJson(io, 'wholeloop/goals@1', { goals })
    else
      io.out(
        goals.length
          ? goals.map((goal) => `${goal.slug}  ${standingText(goal)}`).join('\n')
          : `No goal in this repository yet. Start one with ${START_USAGE.replace(' [--json]', '')}.`,
      )
    return EXIT.ok
  }
  const known = goalNamed(place, slug, SHOW_USAGE)
  if (values.allow) {
    const paths = allow(place, known, values.allow, io)
    const next = `Next: wl check --for ${values.allow}`
    if (values.json)
      printJson(io, 'wholeloop/goal-allow@1', {
        ...{ run: known.id, slug, attempt: values.allow, paths, next },
      })
    else
      io.out(
        `${values.allow} can change ${andList(paths)}. Its numbers are still read as they were agreed.\n${next}`,
      )
    return EXIT.ok
  }
  let { history, problem } = await refresh(place, known, io)
  if (idea) {
    goOn(place, history, idea, io)
    history = { ...history, goal: findGoal(store, root, slug) ?? known }
  }
  const { goal, attempts } = history
  const summary = summaryOf(goal, attempts, now, patience)
  const changed = changedNow(place, goal, now)
  const next = nextOf(place, history, summary, changed, io)
  const reading = goal.readings.at(-1) ?? goal.checked?.reading
  if (values.json) {
    printJson(io, 'wholeloop/goal@1', {
      ...summary,
      ...(reading ? { reading } : {}),
      ...(attempts.length ? { history: attempts } : {}),
      ...(changed.length ? { changed } : {}),
      ...(problem ? { problem } : {}),
      next,
    })
    return EXIT.ok
  }
  io.out(
    [
      standingText(summary),
      ...(reading?.guardrails ?? []).map((number) => `  ${numberLine(number, 'guardrail')}`),
      ...attemptLines(attempts),
      ...(goal.idea && goal.phase === 'open' ? [`The person wants to try: ${goal.idea}`] : []),
      ...(problem ? [`Its number could not be read now: ${problem.replaceAll('\n', '\n  ')}`] : []),
      ...(changed.length
        ? [
            `Changed since it was agreed: ${andList(changed)}. What was agreed counts until the person agrees again.`,
          ]
        : []),
      next,
    ].join('\n'),
  )
  return EXIT.ok
}

export const goalCommand: Command = {
  summary: 'Agree a result with its number, and see how far it is',
  usage: USAGE,
  async run(args, io) {
    const [sub, ...rest] = args
    if (sub === 'start') return start(rest, io)
    if (sub === 'check') return check(rest, io)
    if (sub === 'approve') return approve(rest, io)
    return show(args, io)
  },
}
