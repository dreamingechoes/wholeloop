// A saved report is advice outside a held build. Only a pinned QA phase can advance that build.

import { loadRun } from '../build/context.js'
import type { QaReading, QaReport } from '../contracts/qa.js'
import { parse } from '../shared/args.js'
import type { Command } from '../shared/command.js'
import { CliError, EXIT, usageError } from '../shared/errors.js'
import { HEADLESS } from '../shared/headless.js'
import type { Io } from '../shared/io.js'
import { printJson } from '../shared/output.js'
import { requireRoot } from '../shared/root.js'
import { exactLine } from '../shared/text.js'
import { storeRoot } from '../state/location.js'
import { readQa } from '../state/qa.js'
import { takeRepositoryTask } from '../state/store.js'
import { inspectBuild } from './acceptance.js'
import { qaReaders } from './qa-report.js'
import { readAcceptance } from './qa-session.js'
import { underReview } from './under-review.js'

const RUN = 'wl qa run <target> [--each] [--json]'
const SHOW = 'wl qa show <target> [--json]'

/** A reader can end its text with a period or without one. */
const sentence = (text: string) => `${text.trim().replace(/\.+$/, '')}.`

// Several readers often propose the same case. Each line of it is shown apart and indented, so nothing
// that a command printed can look like a line of the report.
function demonstrated(report: QaReport) {
  const block = (text: string) =>
    text
      .trimEnd()
      .split(/\r?\n/)
      .map((line) => `  ${line}`)
  const cases = report.cases.filter((item) => item.outcome === 'accepted')
  const shown = new Set<string>()
  return cases.flatMap(({ part, command, exit, output }) => {
    const key = JSON.stringify([part, command, exit, output])
    if (shown.has(key)) return []
    shown.add(key)
    return [
      `Part ${part}, exit ${exit}:`,
      ...block(command),
      ...(output.trim() ? ['It printed:', ...block(output)] : []),
    ]
  })
}

function display(io: Io, report: QaReport, json?: boolean, gate = false) {
  if (json) printJson(io, 'wholeloop/qa@1', { report })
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
    lines.push(...qaReaders(report))
    for (const item of report.criteria) {
      lines.push(`${item.status} | ${item.criterion}`)
      for (const part of item.parts) {
        lines.push(`  ${part.part}. ${part.status} | ${part.text}`)
        for (const answer of part.answers)
          lines.push(
            `    ${answer.reader} (${answer.method}, ${answer.status}): ${sentence(answer.evidence)} Case: ${sentence(answer.example)}`,
          )
      }
    }
    for (const test of report.tests)
      lines.push(`${test.file}: ${sentence(test.mistake)} ${sentence(test.evidence)}`)
    for (const finding of report.findings)
      lines.push(`${finding.severity} at ${finding.location}: ${finding.reason}`)
    for (const notice of report.notices) lines.push(`Notice: ${notice}`)
    lines.push(...demonstrated(report))
    lines.push(
      report.state === 'failed'
        ? 'Correct the demonstrated case, check the change and run QA again.'
        : report.state === 'unable'
          ? 'Restore the environment and retry.'
          : report.notices.length
            ? 'Read the notices before review.'
            : 'Every criterion is met. The review comes next.',
    )
    if (gate && report.state !== 'unable') {
      const slug = report.target.slice(4)
      lines.pop()
      lines.push(report.state === 'failed' ? `wl build finish ${slug}` : `wl review run ${slug}`)
    }
    io.out(lines.map((line) => exactLine(line, 5000)).join('\n'))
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
  if (prepared.target.startsWith('run:')) {
    const context = loadRun(io, prepared.target.slice(4), RUN)
    if (context.run.gate?.qa && ['building', 'blocked'].includes(context.run.phase)) {
      const unlock = takeRepositoryTask(store, root, `review of ${prepared.target}`)
      if (!unlock)
        throw new CliError(
          'A reading of this build is in progress.',
          EXIT.refused,
          'retry after it finishes.',
        )
      try {
        return await inspectBuild(loadRun(io, prepared.target.slice(4), RUN), io, prepared)
      } finally {
        unlock()
      }
    }
  }
  return readAcceptance(root, store, io, name, { mode, prepared })
}

/** A manual inspection. Showing a saved result needs neither a client nor a working host. */
export const qaCommand: Command = {
  summary: 'Check a change against each acceptance criterion',
  forms: [
    {
      usage: RUN,
      schemas: ['qa@1'],
      does: 'Ask independent readers and run their cases on clean copies.',
    },
    {
      usage: SHOW,
      example: 'wl qa show clear-dates',
      schemas: ['qa@1'],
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
      return display(io, last.report, values.json)
    }
    const release = takeRepositoryTask(store, root, 'acceptance readings')
    if (!release)
      throw new CliError('QA is already running.', EXIT.refused, 'wait for it to finish.')
    try {
      const report = await start(root, store, io, name, values.each ? 'each' : 'whole')
      const held =
        report.target.startsWith('run:') &&
        loadRun(io, report.target.slice(4), RUN).run.gate?.qa?.reviews.at(-1)?.review === report.id
      return display(io, report, values.json, held)
    } finally {
      release()
    }
  },
}
