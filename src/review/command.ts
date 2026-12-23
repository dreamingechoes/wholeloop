// A review is an auditable local record. Publication is a separate decision in the person's terminal.

import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { requireRoot } from '../check/command.js'
import { parse } from '../cli/args.js'
import type { Command } from '../cli/commands.js'
import { CliError, EXIT, usageError } from '../cli/errors.js'
import type { Io } from '../cli/io.js'
import { printJson } from '../cli/output.js'
import { hostFor } from '../hosts/index.js'
import { shownPath } from '../plan/workspace.js'
import { ask, HEADLESS } from '../policy/policy.js'
import { type RepositoryRule, rulesFor, rulesLines } from '../rules/inventory.js'
import { changedRulePaths } from '../rules/matching.js'
import { ownTerminal } from '../run/guard.js'
import { git } from '../shared/git.js'
import { storeRoot } from '../state/location.js'
import { type ReviewSession, readReviews, saveReviews } from '../state/reviews.js'
import { listRuns } from '../state/runs.js'
import { readRunFile, takeRepositoryTask } from '../state/store.js'
import { findingLines, prepareReview } from './prepare.js'
import { lineInChange, pullIntent, reviewTarget } from './target.js'

const START = 'wl review start <target> [--json]'
const FINDING = 'wl review finding <id> --file <path> --line <n> --note "<finding>" [--json]'
const FINISH = 'wl review finish <id> [--post] [--json]'

function report(record: ReviewSession) {
  return [
    `Review ${record.target} at ${record.head}.`,
    record.intent,
    ...(record.previous ? [`Changes since review ${record.previous} at ${record.base}.`] : []),
    ...findingLines(record.findings),
    `Findings: ${record.findings.length}`,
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
  target: string,
  json?: boolean,
) {
  const resolved = reviewTarget(root, io.env, target)
  const previous = [...records]
    .reverse()
    .find((record) => record.target === resolved.target && record.finished)
  const base = previous?.head ?? resolved.base
  const paths = changedRulePaths(root, base, resolved.head)
  if (!paths) return ask('The recorded review comparison could not be read.')
  const matching = listRuns(store, { repo: root }).find(
    (run) => run.specHash && (resolved.url ? run.pr?.url === resolved.url : run.branch === target),
  )
  const spec = matching ? readRunFile(store, matching.id, 'spec.md') : null
  const intent = spec
    ? { intent: `Approved spec for ${matching?.slug} as intent.`, text: spec }
    : resolved.pull
      ? pullIntent(root, io.env, resolved.pull)
      : {
          intent: 'Branch commit descriptions as intent.',
          text: git(root, ['log', '--format=%B', `${resolved.base}..${resolved.head}`]),
        }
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

const WAIT_MS = 10_000

/** Runs of a factory review at the same time, and share one file of records. */
export async function holdReviews(store: string, root: string, wait: boolean) {
  const until = Date.now() + (wait ? WAIT_MS : 0)
  for (;;) {
    const unlock = takeRepositoryTask(store, root, 'reviews')
    if (unlock) return unlock
    if (Date.now() >= until) return ask('Another review command is recording evidence. Try again.')
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
}

export const reviewCommand: Command = {
  summary: 'Review a pull request or branch and record findings at its pinned head',
  usage: [START, FINDING, FINISH],
  async run(args, io) {
    const [sub, ...rest] = args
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
        throw usageError('Choose start, finding or finish.', START)
      const { values, positionals } = parse(
        rest,
        {
          file: { type: 'string' },
          line: { type: 'string' },
          note: { type: 'string' },
          post: { type: 'boolean' },
          json: { type: 'boolean' },
        },
        sub === 'finding' ? FINDING : FINISH,
        true,
      )
      const [id] = positionals
      if (!id || positionals.length !== 1)
        throw usageError('Name one review id.', sub === 'finding' ? FINDING : FINISH)
      const record = records.find((item) => item.id === id)
      if (!record) throw new CliError(`No review named ${id} here.`, EXIT.refused, START)
      if (sub === 'finding') {
        const line = Number(values.line)
        if (
          !values.file ||
          !values.note?.trim() ||
          !Number.isSafeInteger(line) ||
          line < 1 ||
          values.post
        )
          throw usageError('Give a changed file, positive line and finding.', FINDING)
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
      if (values.file || values.line || values.note)
        throw usageError('Use finding to record a file and note.', FINDING)
      if (values.post) {
        ownTerminal(io.env)
        if (!record.url) return ask('This branch review has no pull request to post to.')
        if (record.posted === 'attempted')
          return ask(
            'The earlier publication is unconfirmed. Check the pull request before posting again.',
          )
        if (hostFor(root, io.env).reviewPull(record.url).headRefOid !== record.head)
          return ask('The pull request head changed. Review the current head before posting.')
      }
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
