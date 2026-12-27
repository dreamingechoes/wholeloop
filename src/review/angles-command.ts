// wl review run and show: a review from several angles, for a build, a branch or a pull request. The
// reviewers record their answers here too, and only for the question that wl started them with.

import { readFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { loadRun } from '../build/context.js'
import { workingTree } from '../build/tree.js'
import { duration } from '../cost/report.js'
import { PLAN_FILE } from '../plan/review-gate.js'
import { angleNeeds, anglePlan, requireAngles, requireClients } from '../run/clients.js'
import { angleTurn } from '../run/guard.js'
import { parse } from '../shared/args.js'
import { count } from '../shared/count.js'
import { CliError, EXIT, usageError } from '../shared/errors.js'
import { headCommit } from '../shared/git.js'
import type { Io } from '../shared/io.js'
import { printJson } from '../shared/output.js'
import { requireRoot } from '../shared/root.js'
import { storeRoot } from '../state/location.js'
import { type ReviewSession, readReviews } from '../state/reviews.js'
import { checkedTree } from '../state/run-state.js'
import { findRun } from '../state/runs.js'
import { readRunFile, takeRepositoryTask } from '../state/store.js'
import { allFindings, angleReport, choiceLines, nameOf, spentLine } from './angle-lines.js'
import { reviewOutlook } from './forecast.js'
import { heldGate, reviewHeld } from './held.js'
import { intentOf } from './intent.js'
import { openAngles, type Prepared, withPaths } from './open-angles.js'
import { pinTree, sinceFile } from './pinned.js'
import { changeReview, findReview } from './records.js'
import { reviewBase } from './round.js'
import { runAngles } from './run-angles.js'
import { type AngleFinding, type AngleReview, answered, LEVELS, resultOf } from './score.js'
import { branchTarget, inHunks, lineInChange, lineInHunks, reviewTarget } from './target.js'

export const RUN =
  'wl review run <slug|branch|pull request> [--angles <name,name>] [--client <id>] [--model <id>] [--json]'

export const SHOW = 'wl review show <slug|branch|pull request|id> [--json]'

const FINDING =
  'wl review finding <id> --level <serious|important|minor> --file <path> --line <n> --note "<finding>" [--because "<how this change causes it>"]'

const VERDICT = 'wl review verdict <id> <number> <confirmed|refuted|unsure> --note "<reason>"'

const FINISH = 'wl review finish <id>'

/** The change of a build: its commit, or the tree that passed the checks before there is one. */
function buildUnderReview(io: Io, slug: string): Prepared {
  const { root, store, run, work } = loadRun(io, slug, RUN)
  const base = reviewBase(run)
  const spec = readRunFile(store, run.id, 'spec.md')
  if (!base || !spec)
    throw new CliError(`${slug} has no build to review.`, EXIT.refused, `wl build start ${slug}`)
  const open = run.phase === 'building' || run.phase === 'blocked'
  const tree = open ? workingTree(work) : null
  if (tree && (!run.lastCheck?.passed || !checkedTree(run.lastCheck, tree)))
    throw new CliError(
      `The files of ${slug} have not passed the checks as they are now.`,
      EXIT.refused,
      `run wl check --for ${slug}, then review it.`,
    )
  const head = tree ? pinTree(root, tree, headCommit(work)) : run.commit
  if (!head)
    throw new CliError(`${slug} has no build to review.`, EXIT.refused, `wl build start ${slug}`)
  return {
    target: `run:${slug}`,
    url: null,
    head,
    base,
    intent: `Approved spec for ${slug} as intent.`,
    text: spec,
  }
}

function underReview(root: string, store: string, io: Io, name: string): Prepared {
  const run = findRun(store, root, name)
  if (run?.kind === 'change' && run.phase !== 'dropped' && run.base && !run.outside)
    return buildUnderReview(io, name)
  const named = branchTarget(store, root, name)
  const resolved = reviewTarget(root, io.env, named)
  const { intent, text } = intentOf(root, store, io.env, named, resolved)
  const { target, url, head, base } = resolved
  return { target, url, head, base, intent, text }
}

const isDone = (record: ReviewSession) => resultOf(record.angles ?? []).state === 'complete'

function printReview(io: Io, record: ReviewSession, target: string, json: boolean | undefined) {
  const result = resultOf(record.angles ?? [])
  const done = isDone(record)
  const next = !done
    ? `Run wl review run ${target} again. It asks only for the answers that are missing.`
    : record.url && !record.posted
      ? `To post it from your terminal, run wl review finish ${record.id} --post.`
      : undefined
  if (json)
    printJson(io, 'wholeloop/review-run@1', { review: record, result, ...(next ? { next } : {}) })
  else
    io.out(
      [
        ...angleReport(record, target),
        ...(done ? [] : ['The review is incomplete, so it says nothing about the change yet.']),
        `${duration(record.seconds ?? 0)}, ${spentLine(record)}. Review ${record.id} of ${record.head.slice(0, 7)}.`,
        ...(next ? [`Next: ${next}`] : []),
      ].join('\n'),
    )
  return done ? EXIT.ok : EXIT.negative
}

/**
 * `wl review run`. Only one can work on the same change. It does again only the parts without an
 * answer.
 */
export async function runReview(args: string[], io: Io): Promise<number> {
  const { values, positionals } = parse(
    args,
    {
      angles: { type: 'string' },
      client: { type: 'string' },
      model: { type: 'string' },
      json: { type: 'boolean' },
    },
    RUN,
    true,
  )
  const [name] = positionals
  if (!name || positionals.length !== 1)
    throw usageError('Name one build, branch or pull request.', RUN)
  const names = values.angles?.split(',').map((angle) => angle.trim())
  const root = requireRoot(io.cwd)
  const store = storeRoot(io.env)
  const given = {
    ...(values.client ? { client: values.client } : {}),
    ...(values.model ? { model: values.model } : {}),
  }
  const prepared = underReview(root, store, io, name)
  if (heldGate(findRun(store, root, name))) {
    if (names)
      throw new CliError(
        `The review of ${name} asks the angles that its build started with.`,
        EXIT.refused,
        `wl review run ${name}`,
      )
    return reviewHeld(io, name, prepared, {
      ...{ given, json: values.json, records: readReviews(store, root) },
    })
  }
  const change = withPaths(root, prepared)
  const plan = anglePlan(root, store, io.env, {
    given,
    change,
    ...(names ? { names: [...new Set(names)] } : {}),
  })
  requireAngles(plan)
  if (plan.angles.length) requireClients(angleNeeds(plan), io.env, RUN, root)
  const release = takeRepositoryTask(store, root, `review of ${change.target}`)
  if (!release)
    throw new CliError(
      `Another review of ${name} is running.`,
      EXIT.refused,
      'wait for it to end, then try again.',
    )
  try {
    const record = await openAngles({ root, store, plan }, change)
    const missing = (record.angles ?? []).filter((angle) => !answered(angle))
    if (missing.length) {
      const asked = plan.angles
        .map(({ angle, choice }) => ({ angle: angle.name, choice }))
        .filter(({ angle }) => missing.some((item) => item.angle === angle))
      const kept = plan.angles.length - missing.length
      // A person can still stop it here, so it says what it will spend and where the change goes.
      for (const line of [
        `Reviewing ${name} from ${missing.length} ${missing.length === 1 ? 'angle' : 'angles'}, with up to ${missing.length * 2} turns, or ${missing.length * 4} if they have to be repeated.${kept ? ` ${kept} already answered.` : ''}`,
        ...choiceLines(asked, plan.refuter),
        ...plan.skipped.map(({ angle, reason }) => `  ${angle}  not needed: ${reason}`),
        ...(kept ? [] : [reviewOutlook(readReviews(store, root), record)]),
      ])
        io.err(line)
    }
    return printReview(
      io,
      record.finished ? record : await runAngles({ root, store, io, plan }, record.id),
      name,
      values.json,
    )
  } finally {
    release()
  }
}

/** `wl review show`. It reads the last review of that name, and starts none. */
export function showReview(args: string[], io: Io): number {
  const { values, positionals } = parse(args, { json: { type: 'boolean' } }, SHOW, true)
  const [name] = positionals
  if (!name || positionals.length !== 1)
    throw usageError('Name one build, branch, pull request or review.', SHOW)
  const root = requireRoot(io.cwd)
  const store = storeRoot(io.env)
  const named = branchTarget(store, root, name)
  const record = readReviews(store, root)
    .filter(
      (record) =>
        record.angles &&
        (record.id === name ||
          nameOf(record) === name ||
          nameOf(record) === named ||
          record.url === named ||
          (/^\d+$/.test(name) && record.url?.endsWith(`/${name}`))),
    )
    .at(-1)
  if (!record)
    throw new CliError(
      `No review of ${name} from several angles is recorded here.`,
      EXIT.refused,
      `wl review run ${name}`,
    )
  if (values.json) {
    printJson(io, 'wholeloop/review-run@1', {
      review: record,
      result: resultOf(record.angles ?? []),
    })
    return EXIT.ok
  }
  io.out(
    [
      `Review ${record.id} of ${nameOf(record)} at ${record.head.slice(0, 7)}${isDone(record) ? '' : ', incomplete'}.`,
      ...angleReport(record, name).filter((line) => !line.startsWith('Not counted:')),
      '',
      'Everything that was found',
      ...allFindings(record),
      '',
      ...(record.angles ?? []).flatMap(({ angle, turns }) =>
        turns.map(
          (turn) =>
            `${angle}${turn.refutes ? ', second look' : ''}: ${turn.client}${turn.model ? ` ${turn.model}` : ''}${turn.environment ? ` in ${turn.environment}` : ''}, ${duration(turn.seconds)}, ${turn.tokens === null ? 'unknown' : count(turn.tokens)} output tokens${turn.problem ? `. ${turn.problem}` : ''}`,
        ),
      ),
    ].join('\n'),
  )
  return EXIT.ok
}

/** A refusal that the reviewer can correct. It is told how, and its turn goes on. */
const again = (message: string, next: string): never => {
  throw new CliError(message, EXIT.negative, next)
}

const LATE =
  '. It is not in what the correction changed, so it is kept as late and holds nothing back. If the correction causes it, record it again with --because.'

/** What the place of a finding makes of it, when this angle had already read the rest (#566). */
function placed(level: AngleFinding['level'], corrected: boolean, because: string | undefined) {
  if (corrected || level !== 'important') return {}
  return because ? { because } : { apart: true as const, late: true as const }
}

/** Recorded again with the reason that was missing. */
function explain(finding: AngleFinding, because: string | undefined) {
  if (!finding.apart || !because) return
  delete finding.apart
  delete finding.late
  finding.because = because
}

/** The commands of a reviewer that wl started. Its question comes from wl and never from the model. */
export async function answerAngle(sub: string | undefined, args: string[], io: Io) {
  const turn = angleTurn(io.env)
  const root = requireRoot(io.cwd)
  const store = storeRoot(io.env)
  const record = turn && findReview(store, root, turn.review)
  const own = record?.angles?.find(({ angle }) => angle === turn?.angle)
  if (!turn || !record || !own) throw usageError('There is no review to answer here.', RUN)
  const save = (change: (angle: AngleReview) => void) =>
    changeReview(store, root, record.id, (saved) => {
      const angle = saved.angles?.find(({ angle }) => angle === turn.angle)
      if (angle) change(angle)
    })
  const usage = sub === 'verdict' ? VERDICT : sub === 'finish' ? FINISH : FINDING
  const { values, positionals } = parse(
    args,
    {
      ...(sub === 'finding'
        ? {
            level: { type: 'string' as const },
            file: { type: 'string' as const },
            line: { type: 'string' as const },
            because: { type: 'string' as const },
            asks: { type: 'string' as const },
          }
        : {}),
      ...(sub === 'finish' ? {} : { note: { type: 'string' as const } }),
      json: { type: 'boolean' },
    },
    usage,
    true,
  ) as { values: Record<string, string | undefined>; positionals: string[] }
  const note = values.note?.trim()
  if (sub === 'verdict') {
    const number = Number(positionals[1])
    const verdict = (['confirmed', 'refuted', 'unsure'] as const).find(
      (one) => one === positionals[2],
    )
    if (!verdict || positionals.length !== 3)
      throw usageError('Give the number of the finding and one verdict.', VERDICT)
    if (!own.findings.some((finding) => finding.number === number))
      return again(
        `There is no finding ${positionals[1]}.`,
        `use one of ${own.findings.map((finding) => finding.number).join(', ')}.`,
      )
    if (verdict === 'refuted' && !note)
      return again(
        'A finding only falls with a reason.',
        'add --note with the place in the code that shows it.',
      )
    const saved = await save((angle) => {
      const finding = angle.findings.find((item) => item.number === number)
      if (!finding) return
      finding.verdict = verdict
      if (note) finding.reason = note
      else delete finding.reason
    })
    const left = saved.angles
      ?.find(({ angle }) => angle === turn.angle)
      ?.findings.filter(({ level, apart, verdict }) => level !== 'minor' && !apart && !verdict)
    io.out(
      `Recorded ${verdict} for finding ${number}. ${left?.length ? `Still without a verdict: ${left.map((item) => item.number).join(', ')}.` : 'Every finding has its verdict. End the turn.'}`,
    )
    return EXIT.ok
  }
  if (own.read)
    return again('This review is finished.', 'end the turn here. Nothing more is recorded.')
  if (sub === 'finish') {
    await save((angle) => {
      angle.read = true
    })
    io.out(`Finished with ${own.findings.length} recorded. End the turn.`)
    return EXIT.ok
  }
  const line = Number(values.line)
  const level = LEVELS.find((one) => one === values.level)
  if (!level) throw usageError(`Give a level: ${LEVELS.join(', ')}.`, FINDING)
  if (!values.file || !note || !Number.isSafeInteger(line) || line < 1)
    throw usageError('Give a file, a line and the finding.', FINDING)
  const file = values.file.replace(/^\.\//, '')
  if (record.plan) {
    const asks = values.asks?.replace(/\s+/g, ' ').trim()
    const because = values.because?.trim()
    const read = (name: string) => readFileSync(join(record.folder, name), 'utf8')
    const lines = read(PLAN_FILE).trimEnd().split('\n').length
    if (basename(file) !== PLAN_FILE || line > lines)
      return again(
        basename(file) === PLAN_FILE
          ? `${PLAN_FILE} has ${lines} lines.`
          : 'The place of a finding is a line of the document.',
        `use --file ${PLAN_FILE} with one of its lines, and name the code in the note.`,
      )
    const corrected = own.since === undefined || inHunks(read(sinceFile(own)), line)
    const saved = await save(({ findings }) => {
      const same = findings.find((item) => item.line === line && item.note === note)
      if (same) return explain(same, because)
      findings.push({
        ...{ number: findings.length + 1, file: PLAN_FILE, line, note, level },
        ...placed(level, corrected, because),
        ...(asks ? { asks } : {}),
      })
    })
    const kept = saved.angles
      ?.find(({ angle }) => angle === turn.angle)
      ?.findings.find((item) => item.line === line && item.note === note)
    io.out(
      `Recorded finding ${kept?.number}${kept?.late ? LATE : asks ? ', with a question for the person.' : '.'}`,
    )
    return EXIT.ok
  }
  if (values.asks)
    return again(
      'Only the review of a plan can ask the person.',
      'record the finding without --asks.',
    )
  if (!lineInChange(root, record.base, record.head, file, line))
    return again(
      `${file} has no line ${line} in the reviewed commit.`,
      'use a path from the root of the repository and one of its lines.',
    )
  const because = values.because?.trim()
  const inside =
    record.paths.includes(file) && lineInHunks(root, record.base, record.head, file, line)
  const corrected = own.since === undefined || lineInHunks(root, own.since, record.head, file, line)
  const saved = await save(({ findings }) => {
    const same = findings.find(
      (item) => item.file === file && item.line === line && item.note === note,
    )
    if (same) return explain(same, because)
    findings.push({
      number: findings.length + 1,
      file,
      line,
      note,
      level,
      ...(inside
        ? placed(level, corrected, because)
        : because
          ? { because }
          : { apart: true as const }),
    })
  })
  const kept = saved.angles
    ?.find(({ angle }) => angle === turn.angle)
    ?.findings.find((item) => item.file === file && item.line === line && item.note === note)
  io.out(
    `Recorded finding ${kept?.number}${kept?.late ? LATE : kept?.apart ? '. Its line is not in the change, so it does not count. If this change causes it, record it again with --because.' : '.'}`,
  )
  return EXIT.ok
}
