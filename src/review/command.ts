// A review is an auditable local record. Publication is a separate decision in the person's terminal.

import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { hostFor } from '../hosts/index.js'
import { ask, HEADLESS } from '../policy/policy.js'
import { type RepositoryRule, rulesFor, rulesLines } from '../rules/inventory.js'
import { changedRulePaths } from '../rules/matching.js'
import { angleTurn, ownTerminal } from '../run/guard.js'
import { parse } from '../shared/args.js'
import type { Command } from '../shared/command.js'
import { CliError, EXIT, usageError } from '../shared/errors.js'
import type { Io } from '../shared/io.js'
import { printJson } from '../shared/output.js'
import { requireRoot } from '../shared/root.js'
import { storeRoot } from '../state/location.js'
import { type ReviewSession, readReviews, saveReviews } from '../state/reviews.js'
import { shownPath } from '../workspace/paths.js'
import { angleReport } from './angle-lines.js'
import { answerAngle, RUN, runReview, SHOW, showReview } from './angles-command.js'
import { ANGLES, listAngles } from './angles-list.js'
import { ACCEPT, acceptReview } from './held.js'
import { intentOf } from './intent.js'
import { findingLines, prepareReview } from './prepare.js'
import { holdReviews } from './records.js'
import { branchTarget, lineInChange, reviewTarget } from './target.js'

const START = 'wl review start <target> [--json]'
const FINDING = 'wl review finding <id> --file <path> --line <n> --note "<finding>" [--json]'
const FINISH = 'wl review finish <id> [--post] [--json]'

function report(record: ReviewSession) {
  return [
    `Review ${record.target} at ${record.head}.`,
    record.intent,
    ...(record.previous ? [`Changes since review ${record.previous} at ${record.base}.`] : []),
    ...(record.angles
      ? ['', ...angleReport(record)]
      : [...findingLines(record.findings), `Findings: ${record.findings.length}`]),
  ].join('\n')
}
function emit(
  io: Io,
  record: ReviewSession,
  json: boolean | undefined,
  rules?: RepositoryRule[],
  next?: string,
) {
  if (json)
    printJson(io, 'wholeloop/review@1', {
      review: record,
      ...(rules ? { rules } : {}),
      ...(next ? { next } : {}),
    })
  else
    io.out(
      [
        report(record),
        ...(rules ? rulesLines(rules) : []),
        ...(rules ? [`Work folder: ${shownPath(io.cwd, record.folder)}`] : []),
        ...(next ? [`Next: ${next}`] : []),
      ].join('\n'),
    )
}
function start(
  root: string,
  store: string,
  io: Io,
  records: ReviewSession[],
  name: string,
  json?: boolean,
) {
  const target = branchTarget(store, root, name)
  const resolved = reviewTarget(root, io.env, target)
  const previous = [...records]
    .reverse()
    .find((record) => record.target === resolved.target && record.finished)
  const base = previous?.head ?? resolved.base
  const paths = changedRulePaths(root, base, resolved.head)
  if (!paths) return ask('The recorded review comparison could not be read.')
  const intent = intentOf(root, store, io.env, target, resolved)
  const answers =
    previous && resolved.pull
      ? hostFor(root, io.env)
          .reviewComments(resolved.pull)
          .filter(({ at }) => at >= (previous.finished ?? previous.started))
      : []
  const description = [
    intent.text,
    ...(previous
      ? [
          '\n## Earlier findings',
          ...findingLines(previous.findings),
          '\n## Answers since the earlier review',
          ...(answers.length
            ? answers.map(
                ({ author, body, url }) => `- ${author}${url ? ` (${url})` : ''}: ${body}`,
              )
            : ['No new comments were returned by the host.']),
        ]
      : []),
  ].join('\n')
  const record = prepareReview(root, {
    target: resolved.target,
    url: resolved.url,
    head: resolved.head,
    base,
    intent: intent.intent,
    paths,
    answers,
    ...(previous ? { previous: previous.id } : {}),
    description,
  })
  // Read the actual changed paths and the repository's existing review guidance, not the prose alone.
  const rules = rulesFor(root, io.env, 'review', intent.text, paths)
  saveReviews(store, root, [...records, record])
  emit(
    io,
    record,
    json,
    rules,
    `Read the change and description, then record each finding with wl review finding ${record.id}.`,
  )
  return EXIT.ok
}

export const reviewCommand: Command = {
  summary: 'Review a pull request or branch, and record what it finds',
  forms: [
    {
      usage: RUN,
      schemas: ['review-run@1'],
      does: 'Review a change with a reader for each question, each one with its score.',
    },
    {
      usage: SHOW,
      schemas: ['review-run@1'],
      does: 'Show the last review of a change, or the one with that id.',
    },
    {
      usage: ANGLES,
      schemas: ['review-angles@1'],
      does: 'List the questions that a review asks, or print one of them.',
      example: 'wl review angles',
    },
    {
      usage: ACCEPT,
      schemas: ['review-accept@1'],
      does: 'Take a build with what its review left open. Only you can.',
    },
    {
      usage: START,
      schemas: ['review@1'],
      does: 'Open a review that this same session does, with the change to read.',
    },
    {
      usage: FINDING,
      schemas: ['review@1'],
      does: 'Record one problem, at its line.',
      options: { note: 'What goes wrong there, and when.' },
    },
    { usage: FINISH, schemas: ['review@1'], does: 'Close that review.' },
  ],
  options: {
    '<target>': 'A pull request, by its number or its address, or a branch.',
    angles: 'The questions of this review, separated by commas. Without it, review-angles.',
    client: 'The client for this time. Without it, the one of your settings.',
    model: 'The model for this time. Without it, the one of your settings.',
    '<name>': 'Print the file of that question, to copy it and write yours.',
    default: 'The built-in one, although the repository has another with its name.',
    plan: 'The questions for a spec, and not for a change.',
    note: 'Why you take it so.',
    file: 'The file, from the root of the repository.',
    line: 'The line, one that the change touches.',
    post: 'Publish the review on the pull request. Only you can, from your own terminal.',
  },
  negative: 'A question did not reach its minimum, or a reader did not answer.',
  async run(args, io) {
    const [sub, ...rest] = args
    if (angleTurn(io.env)) return answerAngle(sub, rest, io)
    if (sub === 'run') return runReview(rest, io)
    if (sub === 'show') return showReview(rest, io)
    if (sub === 'accept') return acceptReview(rest, io)
    if (sub === 'angles') return listAngles(rest, io)
    if (sub === 'verdict')
      throw new CliError(
        'Only the second reviewer that wl starts gives a verdict.',
        EXIT.refused,
        `ask for a review from several angles with ${RUN}`,
      )
    const root = requireRoot(io.cwd)
    const store = storeRoot(io.env)
    const unlock = await holdReviews(store, root, Boolean(io.env[HEADLESS]))
    // In a headless review a refusal would end the run, and these only need another try.
    const again = (message: string, next: string) => {
      if (io.env[HEADLESS]) throw new CliError(message, EXIT.negative, next)
      return ask(message)
    }
    try {
      const records = readReviews(store, root)
      if (sub === 'start') {
        const { values, positionals } = parse(rest, { json: { type: 'boolean' } }, START, true)
        const [target] = positionals
        if (!target || positionals.length !== 1)
          throw usageError('Name one pull request or branch.', START)
        return start(root, store, io, records, target, values.json)
      }
      if (sub !== 'finding' && sub !== 'finish')
        throw usageError('Choose run, show, angles, start, finding or finish.', RUN)
      const asked: {
        values: { file?: string; line?: string; note?: string; post?: boolean; json?: boolean }
        positionals: string[]
      } =
        sub === 'finding'
          ? parse(
              rest,
              {
                file: { type: 'string' },
                line: { type: 'string' },
                note: { type: 'string' },
                json: { type: 'boolean' },
              },
              FINDING,
              true,
            )
          : parse(rest, { post: { type: 'boolean' }, json: { type: 'boolean' } }, FINISH, true)
      const { values, positionals } = asked
      const [id] = positionals
      if (!id || positionals.length !== 1)
        throw usageError('Name one review id.', sub === 'finding' ? FINDING : FINISH)
      const record = records.find((item) => item.id === id)
      if (!record) throw new CliError(`No review named ${id} here.`, EXIT.refused, START)
      if (sub === 'finding') {
        const line = Number(values.line)
        if (!values.file || !values.note?.trim() || !Number.isSafeInteger(line) || line < 1)
          throw usageError('Give a changed file, positive line and finding.', FINDING)
        if (record.angles)
          return ask(
            'Only the reviewers that wl starts add findings to a review from several angles.',
          )
        if (record.finished)
          return again(
            'This review is finished. Start another review to record new findings.',
            'end the turn here.',
          )
        if (
          !record.paths.includes(values.file) ||
          !lineInChange(root, record.base, record.head, values.file, line)
        )
          return again(
            'The finding must name a line in a file in the recorded change.',
            `use a line of one of these files: ${record.paths.join(', ')}.`,
          )
        const finding = { file: values.file, line, note: values.note.trim() }
        if (
          !record.findings.some(
            (item) =>
              item.file === finding.file &&
              item.line === finding.line &&
              item.note === finding.note,
          )
        )
          record.findings.push(finding)
        saveReviews(store, root, records)
        emit(io, record, values.json)
        return EXIT.ok
      }
      if (values.post) {
        ownTerminal(io, 'nothing was posted')
        if (!record.url) return ask('This branch review has no pull request to post to.')
        if (record.posted === 'attempted')
          return ask(
            'The earlier publication is unconfirmed. Check the pull request before posting again.',
          )
        if (hostFor(root, io.env).reviewPull(record.url).headRefOid !== record.head)
          return ask('The pull request head changed. Review the current head before posting.')
      }
      if (record.angles && !record.finished)
        return ask('This review is incomplete. Run it again to get the answers that are missing.')
      record.finished ??= new Date().toISOString()
      mkdirSync(record.folder, { recursive: true })
      const file = join(record.folder, 'review.md')
      writeFileSync(file, `${report(record)}\n`)
      saveReviews(store, root, records)
      if (values.post && record.url && !record.posted) {
        record.posted = 'attempted'
        saveReviews(store, root, records)
        try {
          hostFor(root, io.env).comment(record.url, { file })
        } catch {
          return ask(
            'Publication could not be confirmed. Check the pull request before posting again.',
          )
        }
        record.posted = 'sent'
        saveReviews(store, root, records)
      }
      emit(
        io,
        record,
        values.json,
        undefined,
        record.url && !record.posted
          ? `To post from your terminal, run wl review finish ${record.id} --post.`
          : undefined,
      )
      return EXIT.ok
    } finally {
      unlock()
    }
  },
}
