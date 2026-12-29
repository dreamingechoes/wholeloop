// Standalone QA has a repository lock and history of its own. It never advances a build.
import { createHash } from 'node:crypto'
import { detectChecks } from '../check/detect.js'
import { checkTimeoutMs } from '../check/report.js'
import type { QaReading, QaReport } from '../contracts/qa.js'
import { projectRunner } from '../integrations/project-runner.js'
import { turnEnv } from '../policy/variables.js'
import { qaPlan, requireClients } from '../run/clients.js'
import { parse } from '../shared/args.js'
import type { Command } from '../shared/command.js'
import { CliError, EXIT, usageError } from '../shared/errors.js'
import { HEADLESS } from '../shared/headless.js'
import type { Io } from '../shared/io.js'
import { printJson } from '../shared/output.js'
import { requireRoot } from '../shared/root.js'
import { oneLine } from '../shared/text.js'
import { checkVariables, withCheckNames } from '../shared/variables.js'
import { storeRoot } from '../state/location.js'
import { readQa, saveQa } from '../state/qa.js'
import { newRunId, takeRepositoryTask } from '../state/store.js'
import { requested } from './qa-input.js'
import { currentReport } from './qa-report.js'
import { inspectQa } from './qa-run.js'
import { underReview } from './under-review.js'

const RUN = 'wl qa run <target> [--each] [--json]'
const SHOW = 'wl qa show <target> [--json]'

function display(io: Io, report: QaReport, json?: boolean) {
  if (json) printJson(io, 'wholeloop/qa@2', { report })
  else {
    const lines: string[] = []
    if (report.state === 'unproven') {
      const count = report.criteria.filter((item) => item.status !== 'met').length
      const total = report.criteria.length
      const noun = total === 1 ? 'criterion' : 'criteria'
      lines.push(
        `No failure was demonstrated, and ${count} of ${total} ${noun} ${count === 1 ? 'is' : 'are'} unproven.`,
      )
    }
    lines.push(
      `QA ${report.state}, round ${report.round}, ${report.tree.slice(0, 10)} (${report.id})`,
    )
    for (const item of report.criteria) {
      lines.push(`${item.status} | ${item.criterion}`)
      for (const part of item.parts) {
        lines.push(`  ${part.part}. ${part.status} | ${part.text}`)
        for (const answer of part.answers)
          lines.push(
            `    ${answer.reader} (${answer.method}, ${answer.status}): ${answer.evidence}. Case: ${answer.example}`,
          )
      }
    }
    for (const test of report.tests) lines.push(`${test.file}: ${test.mistake}. ${test.evidence}`)
    for (const finding of report.findings)
      lines.push(`${finding.severity} at ${finding.location}: ${finding.reason}`)
    for (const notice of report.notices) lines.push(`Notice: ${notice}`)
    for (const trial of report.cases.filter((item) => item.outcome === 'accepted'))
      lines.push(`Part ${trial.part}: ${trial.command}`, trial.output)
    lines.push(
      report.state === 'failed'
        ? 'Correct the demonstrated case, check the change and run QA again.'
        : report.state === 'unable'
          ? 'Restore the environment and retry.'
          : 'Read the notices before review.',
    )
    io.out(lines.map((line) => oneLine(line, 5000)).join('\n'))
  }
  return report.state === 'passed' || report.state === 'unproven'
    ? EXIT.ok
    : report.state === 'failed'
      ? EXIT.negative
      : EXIT.refused
}

async function start(root: string, store: string, io: Io, name: string, mode: QaReading['mode']) {
  if (io.env[HEADLESS])
    throw new CliError(
      'A turn cannot start QA.',
      EXIT.refused,
      'ask the person to run it separately.',
    )
  const prepared = underReview(root, store, io, name, RUN, true)
  const { target, head, base } = prepared
  const { choice, readers, parallel } = qaPlan(root, store, io.env)
  requireClients([{ name: 'QA', setting: 'qa', choice }], io.env, RUN, root)
  const { input, tree } = requested(root, store, io, prepared, choice)
  const { criteria, checks } = input
  const { client, model } = choice
  const key = createHash('sha256')
    .update(JSON.stringify({ version: 2, base, head, tree, input, mode, readers, client, model }))
    .digest('hex')
  const history = readQa(store, root)
  const earlier = history.filter(
    (entry) =>
      entry.target === target && JSON.stringify(entry.criteria) === JSON.stringify(criteria),
  )
  const prior = earlier.reverse().find((item) => item.finished && item.report?.state !== 'unable')
  const same = earlier[0]?.key === key ? earlier[0] : undefined
  if (
    same?.finished &&
    same.report &&
    same.report.state !== 'unable' &&
    !same.report.missing.length
  )
    return currentReport(same.report)
  const record: QaReading =
    same && !same.finished
      ? same
      : {
          id: newRunId('qa'),
          name,
          target,
          base,
          head,
          tree,
          key,
          mode,
          client,
          model,
          readers,
          criteria,
          checks,
          started: new Date().toISOString(),
          round: (prior?.round ?? 0) + 1,
          parts: prior?.parts ?? [],
          tasks: [],
          cases: {},
        }
  const save = () => saveQa(store, root, history, record)
  const names = turnEnv(root, store)
  const env = withCheckNames(checkVariables(withCheckNames(io.env, names)), names)
  const options = {
    cwd: root,
    env: { ...env, [HEADLESS]: record.id },
    timeoutMs: checkTimeoutMs(detectChecks(root), {}),
    project: projectRunner(root, io.env),
  }
  save()
  const report = await inspectQa(
    { root, store, record, choice, input, options, env: io.env, parallel, save },
    prior,
  )
  record.report = report
  record.finished = new Date().toISOString()
  save()
  return report
}

/** A manual inspection. Showing a saved result needs neither a client nor a working host. */
export const qaCommand: Command = {
  summary: 'Check a change against each acceptance criterion',
  forms: [
    {
      usage: RUN,
      schemas: ['qa@2'],
      does: 'Ask independent readers and run their cases on clean copies.',
    },
    {
      usage: SHOW,
      example: 'wl qa show clear-dates',
      schemas: ['qa@2'],
      does: 'Show the recorded table and its evidence.',
    },
  ],
  options: {
    '<target>': 'A build slug or a pull request number or URL. Show also takes a reading id.',
    each: 'Give each criterion a reader of its own.',
  },
  negative: 'A command demonstrated a failure of a criterion.',
  async run([sub, ...args], io) {
    if (sub !== 'show' && sub !== 'run') throw usageError('Choose run or show.', RUN)
    const usage = sub === 'run' ? RUN : SHOW
    const { values, positionals } = parse(
      args,
      {
        json: { type: 'boolean' },
        ...(sub === 'run' ? { each: { type: 'boolean' as const } } : {}),
      },
      usage,
      true,
    )
    const [name] = positionals
    if (!name || positionals.length !== 1) throw usageError('Name one change.', usage)
    const root = requireRoot(io.cwd)
    const store = storeRoot(io.env)
    if (sub === 'show') {
      const last = readQa(store, root)
        .reverse()
        .find((item) => item.name === name || item.id === name || item.target === name)
      if (!last?.report)
        throw new CliError('No completed QA report.', EXIT.refused, `wl qa run ${name}`)
      return display(io, currentReport(last.report), values.json)
    }
    const release = takeRepositoryTask(store, root, 'acceptance readings')
    if (!release)
      throw new CliError('QA is already running.', EXIT.refused, 'wait for it to finish.')
    try {
      return display(
        io,
        await start(root, store, io, name, values.each ? 'each' : 'whole'),
        values.json,
      )
    } finally {
      release()
    }
  },
}
