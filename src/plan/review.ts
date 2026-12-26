// wl plan review: several reviewers read the text of a plan before anybody approves it (#527). It
// uses what reviews a change (#519). Only what they read, and the record it ends in, are its own.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { requireActiveRun, requireOwnPlan } from '../build/context.js'
import { requireRoot } from '../check/command.js'
import { parse } from '../cli/args.js'
import { CliError, EXIT, usageError } from '../cli/errors.js'
import type { Io } from '../cli/io.js'
import { printJson } from '../cli/output.js'
import { duration } from '../cost/command.js'
import { angleReport, choiceLines, spentLine, waitingLine } from '../review/angle-lines.js'
import { questionHash } from '../review/angles.js'
import { reviewOutlook } from '../review/forecast.js'
import {
  lastReading,
  roundsText,
  smallIn,
  startersOf,
  stayed,
  turnOfWaiting,
  waitsFor,
} from '../review/gate.js'
import { PLANNED, sinceFile } from '../review/pinned.js'
import { keepReview } from '../review/records.js'
import { sameQuestion } from '../review/round.js'
import { type AngleRun, runAngles } from '../review/run-angles.js'
import { type AngleReview, answered, resultOf } from '../review/score.js'
import {
  type AnglePlan,
  angleNeeds,
  requireAngles,
  requireClients,
  specAngles,
} from '../run/clients.js'
import { plannedLevel } from '../run/planned-model.js'
import { replannedLines, replanning } from '../run/replan.js'
import { personLines } from '../run/review.js'
import { git, headCommit } from '../shared/git.js'
import type { RunEvent } from '../state/events.js'
import { storeRoot } from '../state/location.js'
import type { RunState } from '../state/project.js'
import { type ReviewSession, readReviews } from '../state/reviews.js'
import { findRun, listRuns, noRunNamed } from '../state/runs.js'
import {
  appendEvent,
  newRunId,
  readRun,
  readRunFile,
  takeRepositoryTask,
  writeRunFile,
} from '../state/store.js'
import { approvalHash } from './approval.js'
import { PROPOSED_NOTE } from './proposal.js'
import {
  asksOf,
  carriedInto,
  type PlanReviews,
  type PlanRound,
  type PlanStanding,
  planRoundOf,
  planStanding,
  withQuestions,
} from './review-gate.js'
import { reviewedLines } from './review-lines.js'
import { parseSpec } from './spec.js'
import { checkedText, type PlanContext, planFile } from './standing.js'
import { openWorkFolder } from './workspace.js'

export const REVIEW_USAGE =
  'wl plan review <slug> [--rounds <n>] [--client <id>] [--model <id>] [--json]'
/** The text of each round, to show a later one what is different. */
const reviewedFile = (review: string) => `reviewed-${review}.md`
/** Plans from before #566 kept only the last one. */
const REVIEWED = 'reviewed.md'

/** What a review holds the text against. Nothing in it comes from who wrote the plan. */
export function askedText({ store, run }: PlanContext, events: readonly RunEvent[]): string {
  const first = events[0]
  const idea = first?.type === 'plan.started' ? first.idea : undefined
  const part = (title: string, text: string | null | undefined) =>
    text?.trim() ? ['', `## ${title}`, '', text.trim()] : []
  const from = run.from && ['problem.md', 'brief.md'].map((name) => [name, run.from?.run] as const)
  return `${[
    `# What was asked for ${run.slug}`,
    '',
    `Idea: ${idea ?? 'not recorded'}`,
    `Type: ${run.workType}`,
    ...part('The item it starts from', readRunFile(store, run.id, 'issue.md')),
    ...part('What the item leaves open', run.criteria && PROPOSED_NOTE),
    ...(from ?? []).flatMap(([name, id]) =>
      part(
        name === 'brief.md' ? 'The research it starts from' : 'The problem it solves',
        id ? readRunFile(store, id, name) : null,
      ),
    ),
    ...(run.partOf
      ? part(
          `The approved initiative that has it as the slice ${run.sliceSlug ?? run.slug}`,
          readRunFile(store, run.partOf.run, 'initiative.md'),
        )
      : []),
    ...(run.after ? part('The change it follows', `${run.after.slug}: ${run.after.decision}`) : []),
    ...part('The lesson it adopts', run.lesson?.finding),
    // Its build began, so the text can say more than the item did (#569).
    ...part(
      'What the review of its build found, which this text has to settle',
      replanning(run) &&
        replannedLines(run.replanned as NonNullable<typeof run.replanned>).join('\n'),
    ),
    // An error is text of a tracker that anybody can have written.
    ...part(
      'The error it repairs, quoted from its tracker',
      run.repairs && JSON.stringify(run.repairs.error),
    ),
    ...personLines(events),
  ].join('\n')}\n`
}

/** The level that decides which questions a plan needs. Without one it is normal. */
export const levelOf = ({ root, store, run }: PlanContext, text: string) =>
  run.kind === 'initiative'
    ? undefined
    : (plannedLevel(store, root, run, parseSpec(text))?.level ?? 'normal')

/** The next round of this exact text, or the one that a command left without an end. */
export async function openPlanRound(
  context: PlanContext,
  plan: AnglePlan,
  { text, hash }: { text: string; hash: string },
  /** Set when the run records the turns itself. */
  unattended: boolean,
): Promise<ReviewSession> {
  const { root, store, run } = context
  const reviews = run.planReviews
  const before = reviews?.reviews.at(-1)
  const round = (reviews?.used ?? 0) + 1
  const commit = headCommit(root)
  const known = readReviews(store, root)
    .filter(
      (record) =>
        record.plan?.run === run.id &&
        record.plan.hash === hash &&
        record.head === commit &&
        record.round === round &&
        !reviews?.reviews.some(({ review }) => review === record.id),
    )
    .at(-1)
  const refuter = { client: plan.refuter.client, model: plan.refuter.model }
  const gate = reviews?.gate
  const readings = new Map(
    plan.angles.map(({ angle: { name } }) => {
      const own = lastReading(reviews?.reviews ?? [], name) ?? before
      const text =
        own &&
        (readRunFile(store, run.id, reviewedFile(own.review)) ??
          (own === before ? readRunFile(store, run.id, REVIEWED) : null))
      return [name, own && text ? { hash: own.hash, text } : null] as const
    }),
  )
  const questions = plan.angles.map(({ angle, choice: { client, model } }): AngleReview => {
    const findings = carriedInto(before, angle.name)
    const score = before?.scores.find((score) => score.angle === angle.name)
    const reading = readings.get(angle.name)
    const small = gate ? smallIn(before, angle.name) : []
    const fresh: AngleReview = {
      ...{ angle: angle.name, question: questionHash(angle), client, model, refuter },
      ...{ findings, turns: [], score: null },
      ...(before ? { look: 'changes' as const } : {}),
      // Without the earlier text nobody can say what is different, so it reads as before.
      ...(gate && reading
        ? {
            since: reading.hash,
            ...waitsFor(gate, angle.name, { look: 'changes', findings }, score),
          }
        : {}),
      ...(small.length ? { small } : {}),
    }
    return known?.angles?.find((item) => sameQuestion(item, fresh)) ?? fresh
  })
  const angles =
    gate && turnOfWaiting(gate, questions) === 'stay' ? questions.map(stayed) : questions
  const id = known?.id ?? newRunId('review')
  const folder = openWorkFolder(root, id)
  const [asked, document] = PLANNED
  writeFileSync(join(folder, asked), askedText(context, readRun(store, run.id)))
  writeFileSync(join(folder, document), text)
  for (const own of angles) {
    const earlier = readings.get(own.angle)?.text
    if (earlier) textDiff(root, join(folder, sinceFile(own)), earlier, text)
  }
  const record: ReviewSession = {
    ...{ id, target: `plan:${run.slug}`, url: null, head: commit, base: commit },
    ...{ started: known?.started ?? new Date().toISOString(), folder },
    ...{ intent: `What was asked for ${run.slug} as intent.`, paths: [], answers: [] },
    ...{ findings: [], round, angles, plan: { run: run.id, hash } },
    ...(known?.seconds ? { seconds: known.seconds } : {}),
    ...(unattended ? { run: run.id } : {}),
    ...(plan.skipped.length ? { skipped: plan.skipped } : {}),
  }
  await keepReview(store, root, record)
  return record
}

/** Git writes the difference, so it reads like the one of a change. */
function textDiff(root: string, path: string, before: string, after: string): void {
  const blob = (text: string) => {
    writeFileSync(path, text)
    return git(root, ['hash-object', '-w', '--no-filters', '--', path])
  }
  writeFileSync(path, `${git(root, ['diff', '--no-ext-diff', blob(before), blob(after)])}\n`)
}

/**
 * Records a complete round in its run. The questions for the person go to the text here, because a
 * session that was asked to write them could answer them instead.
 */
export function recordPlanRound(
  { root, store, run }: PlanContext,
  record: ReviewSession,
  { text, hash }: { text: string; hash: string },
  /** The plan settles the questions itself, so none of them is written for the person (#559). */
  alone = false,
): { round: PlanRound; asked: string[] } {
  const round = planRoundOf(
    run.planReviews,
    record.angles ?? [],
    {
      ...{ review: record.id, hash, commit: record.head },
      ...(record.skipped ? { skipped: record.skipped } : {}),
    },
    alone,
  )
  const questions = round.passed || alone ? [] : asksOf(round)
  const written = withQuestions(text, questions)
  const path = planFile(root, run)
  // Somebody can have changed the text while it was read, and their words are not lost for ours.
  const same = existsSync(path) && readFileSync(path, 'utf8') === text
  const asked = questions.length > 0 && same ? { asked: approvalHash(written) } : {}
  writeRunFile(store, run.id, reviewedFile(record.id), text)
  appendEvent(store, run.id, root, { type: 'plan.reviewed', result: { ...round, ...asked } })
  if (questions.length && same) writeFileSync(path, written)
  return { round: { ...round, ...asked }, asked: same ? questions : [] }
}

export type PlanRunner = Pick<AngleRun, 'io' | 'plan'> &
  Partial<Pick<AngleRun, 'mayStart' | 'ended'>> & {
    unattended?: boolean
    alone?: boolean
    starting?(record: ReviewSession, missing: string[]): void
  }

/** Runs what one round of this text still needs. It counts once every angle answered. */
export async function reviewPlanRound(
  context: PlanContext,
  checked: { text: string; hash: string },
  { starting, unattended = false, alone = false, ...given }: PlanRunner,
) {
  const { root, store } = context
  const opened = await openPlanRound(context, given.plan, checked, unattended)
  const missing = (opened.angles ?? []).filter((angle) => !answered(angle))
  if (missing.length)
    starting?.(
      opened,
      missing.map(({ angle }) => angle),
    )
  const { gate } = context.run.planReviews ?? {}
  const record = await runAngles({ root, store, gate, ...given }, opened.id)
  const done = (record.angles ?? []).every(answered)
  return { record, ...(done ? recordPlanRound(context, record, checked, alone) : {}) }
}

/** What to do after a review, for who is in front of it. */
export function nextOf(
  { slug, kind }: Pick<RunState, 'slug' | 'kind'>,
  standing: PlanStanding | null,
  reviews: PlanReviews | undefined,
): string[] {
  const last = reviews?.reviews.at(-1)
  const check = `run wl plan check ${slug} and wl plan review ${slug} again`
  if (standing === null)
    return [
      last?.asked
        ? `ask the person what is now in Open questions, write their answers in the text and run wl plan check ${slug}.`
        : last?.findings.length
          ? `correct what is right in these findings, run wl plan check ${slug} and ask the person to approve it. A review is advice here.`
          : `ask the person to approve it, then run wl plan approve ${slug}.`,
    ]
  if (standing === 'passed')
    return [`ask the person to approve it, then run wl plan approve ${slug}.`]
  if (standing === 'review') return [`wl plan review ${slug}`]
  if (standing === 'question')
    return [
      `ask the person what is now in Open questions. Write their answers in the text, take the questions out, and ${check}.`,
    ]
  if (standing === 'correct')
    return [
      `correct the ${kind === 'initiative' ? 'PRD' : 'spec'} for each finding, and ${check}. Ask the person anything that only they can decide.`,
    ]
  return [
    `wl plan review ${slug} --rounds ${(reviews?.gate?.rounds ?? 0) + 2}  gives it more rounds`,
    `wl plan approve ${slug} --accept "<why>"  approves it with what is open`,
    `wl drop ${slug} "<why>"  drops the work`,
  ]
}

/** wl plan review <slug> */
export async function planReview(args: string[], io: Io): Promise<number> {
  const { values, positionals } = parse(
    args,
    {
      rounds: { type: 'string' },
      client: { type: 'string' },
      model: { type: 'string' },
      json: { type: 'boolean' },
    },
    REVIEW_USAGE,
    true,
  )
  const [slug] = positionals
  if (!slug || positionals.length > 1) throw usageError('Name one plan.', REVIEW_USAGE)
  const root = requireRoot(io.cwd)
  const store = storeRoot(io.env)
  const load = (): RunState => {
    const run = findRun(store, root, slug)
    if (run?.kind === 'change' || run?.kind === 'initiative') return run
    throw noRunNamed(slug, {
      what: 'plan *',
      next: `wl plan start ${slug} "<idea>"`,
      among: listRuns(store, { repo: root }).filter(
        ({ kind }) => kind === 'change' || kind === 'initiative',
      ),
    })
  }
  let run = load()
  requireActiveRun(run)
  requireOwnPlan(run)
  const rounds = values.rounds === undefined ? null : Number(values.rounds)
  if (rounds !== null) {
    const reviews = run.planReviews
    if (!Number.isInteger(rounds) || rounds < 1)
      throw usageError('--rounds needs a whole number of rounds, 1 or more.', REVIEW_USAGE)
    if (!reviews?.gate)
      throw new CliError(
        `${slug} has no minimum for its review, so nothing limits its rounds.`,
        EXIT.refused,
        `wl plan review ${slug}`,
      )
    if (rounds <= reviews.used)
      throw new CliError(
        `The review of ${slug} already used ${roundsText(reviews.used)}.`,
        EXIT.refused,
        `give it more with wl plan review ${slug} --rounds ${reviews.used + 1}.`,
      )
    appendEvent(store, run.id, root, { type: 'plan.review-extended', rounds })
    run = load()
  }
  const checked = checkedText({ root, store, run })
  const print = (record: ReviewSession, asked: readonly string[] = []) => {
    const now = load()
    // The questions that wl wrote are part of the text now.
    const hash = approvalHash(readFileSync(planFile(root, now), 'utf8'))
    const standing = planStanding(now.planReviews, hash)
    const result = resultOf(record.angles ?? [])
    const done = result.state === 'complete'
    const next = done
      ? nextOf(now, standing, now.planReviews)
      : [`run wl plan review ${slug} again. It asks only for the answers that are missing.`]
    if (values.json)
      printJson(io, 'wholeloop/plan-review@1', {
        ...{ run: now.id, slug, review: record, result },
        reviews: now.planReviews ?? { used: 0, reviews: [] },
        ...(standing ? { standing } : {}),
        ...(asked.length ? { asked: [...asked] } : {}),
        next: next.join('\n'),
      })
    else
      io.out(
        [
          ...(done && now.planReviews
            ? reviewedLines(now.planReviews)
            : [
                ...angleReport(record, slug).filter((line) => !line.startsWith('Not counted:')),
                'The review is incomplete, so it says nothing about the plan yet.',
              ]),
          ...(asked.length
            ? [
                'Added to Open questions, because only the person can answer:',
                ...asked.map((question) => `- ${question}`),
              ]
            : []),
          `${duration(record.seconds ?? 0)}, ${spentLine(record)}. Review ${record.id}.`,
          ...next.map((line, index) => `${index ? '     ' : 'Next:'} ${line}`),
        ].join('\n'),
      )
    const open = standing === null ? !done : standing !== 'passed'
    return open ? EXIT.negative : EXIT.ok
  }
  const standing = planStanding(run.planReviews, checked.hash)
  const last = run.planReviews?.reviews.at(-1)
  const seen = readReviews(store, root).find(({ id }) => id === last?.review)
  // The same text was read already, and reading it again cannot change what it says.
  if (seen && (standing === null ? last?.hash === checked.hash : standing !== 'review'))
    return print(seen)
  const plan = specAngles(root, store, io.env, {
    given: {
      ...(values.client ? { client: values.client } : {}),
      ...(values.model ? { model: values.model } : {}),
    },
    ...(run.planReviews?.gate
      ? { names: run.planReviews.gate.angles.map(({ angle }) => angle) }
      : {}),
    level: levelOf({ root, store, run }, checked.text),
  })
  requireAngles(plan, 'plan')
  if (plan.angles.length) requireClients(angleNeeds(plan, 'plan'), io.env, REVIEW_USAGE, root)
  const release = takeRepositoryTask(store, root, `review of plan:${slug}`)
  if (!release)
    throw new CliError(
      `Another review of ${slug} is running.`,
      EXIT.refused,
      'wait for it to end, then try again.',
    )
  try {
    const { record, asked } = await reviewPlanRound({ root, store, run: load() }, checked, {
      ...{ io, plan },
      starting(opened, missing) {
        const gate = run.planReviews?.gate
        const first = startersOf(opened.angles ?? [])
        for (const line of [
          `Reviewing the plan of ${slug}${gate ? `, round ${(run.planReviews?.used ?? 0) + 1} of ${gate.rounds}, minimum ${gate.minimum}` : ''}: ${first.length} of ${plan.angles.length} angles, with up to ${missing.length * 2} turns, or ${missing.length * 4} if they have to be repeated.`,
          ...choiceLines(
            plan.angles
              .filter(({ angle }) => first.includes(angle.name))
              .map(({ angle, choice }) => ({ angle: angle.name, choice })),
            plan.refuter,
          ),
          ...waitingLine(first.length < missing.length ? (opened.angles ?? []) : []),
          ...plan.skipped.map(({ angle, reason }) => `  ${angle}  not needed: ${reason}`),
          reviewOutlook(
            readReviews(store, root).filter(({ plan }) => plan),
            opened,
          ),
        ])
          io.err(line)
      },
    })
    return print(record, asked)
  } finally {
    release()
  }
}

/** Refuses an approval that the review of the text does not let through (#527). */
export function requirePassed(run: RunState, hash: string, slug = run.slug) {
  const standing = planStanding(run.planReviews, hash)
  if (standing === null || standing === 'passed') return
  const { gate, reviews = [] } = run.planReviews ?? {}
  const last = reviews.at(-1)
  const message = {
    review: last
      ? `The last review of ${slug} read an earlier text.`
      : `The spec of ${slug} has to be reviewed before its approval, with ${gate?.minimum} or more from every angle.`,
    correct: `The review of ${slug} did not reach its minimum of ${gate?.minimum}, with ${last?.findings.length} open.`,
    question: `The review of ${slug} left questions that only the person can answer.`,
    stopped: `The review of ${slug} used its rounds or closed nothing in the last one, and it did not reach its minimum of ${gate?.minimum}.`,
  }[standing]
  throw new CliError(message, EXIT.refused, nextOf(run, standing, run.planReviews).join('; '))
}
