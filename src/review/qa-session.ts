// Both a manual reading and a held build pin the same input and resume the same durable tasks.
import { createHash } from 'node:crypto'
import { detectChecks } from '../check/detect.js'
import { checkTimeoutMs } from '../check/report.js'
import type { QaReading, QaReport } from '../contracts/qa.js'
import { projectRunner } from '../integrations/project-runner.js'
import { turnEnv } from '../policy/variables.js'
import { qaPlan, requireClients } from '../run/clients.js'
import { readerFallback } from '../run/reader-fallback.js'
import { HEADLESS } from '../shared/headless.js'
import type { Io } from '../shared/io.js'
import { checkVariables, withCheckNames } from '../shared/variables.js'
import { readQa, saveQa } from '../state/qa.js'
import { newRunId } from '../state/store.js'
import type { Prepared } from './open-angles.js'
import { requested } from './qa-input.js'
import type { Reading } from './qa-read.js'
import { inspectQa } from './qa-run.js'

const RUN = 'wl qa run <target>'
/** Announce only the readers needed by the pinned input. A second look depends on a later failure. */
export type BeginQa = (
  record: QaReading,
  parallel: number,
  tests?: Reading['roles']['tests'],
) => Reading['budget']

/** The caller owns the repository task. A resumed build must still match its pinned request. */
export async function readAcceptance(
  root: string,
  store: string,
  io: Io,
  name: string,
  config: {
    mode: QaReading['mode']
    prepared: Prepared
    series?: string
    feedback?: string
    prior?: string
    begin?: BeginQa
  },
): Promise<QaReport> {
  const { mode, prepared } = config
  const { target, head, base } = prepared
  const { choice, tests, refuter, readers, parallel } = qaPlan(root, store, io.env)
  const { input, tree } = requested(root, store, io, prepared, choice, tests)
  requireClients(
    [
      { name: 'QA', setting: 'qa', choice },
      ...(input.tests.length ? [{ name: 'QA tests', setting: 'qa-tests', choice: tests }] : []),
      { name: 'QA second look', setting: 'qa-refute', choice: refuter },
    ],
    io.env,
    RUN,
    root,
  )
  const { criteria, person, checks } = input
  const { client, model } = choice
  // Unset roles must keep the key of a reading made before separate readers.
  const override = ({ client: id, model: name }: typeof choice) =>
    id === client && name === model ? undefined : { client: id, model: name }
  const roles = {
    tests: input.tests.length ? override(tests) : undefined,
    judge: override(refuter),
  }
  const key = createHash('sha256')
    .update(
      JSON.stringify({
        base,
        head,
        tree,
        input,
        mode,
        readers,
        client,
        model,
        ...roles,
        series: config.series,
      }),
    )
    .digest('hex')
  const history = readQa(store, root)
  const earlier = history.filter(
    (entry) =>
      entry.target === target && JSON.stringify(entry.criteria) === JSON.stringify(criteria),
  )
  const prior = config.series
    ? earlier.find((item) => item.id === config.prior)
    : earlier.reverse().find((item) => item.finished && item.report?.state !== 'unable')
  const same = config.series
    ? [...earlier].reverse().find((item) => item.key === key)
    : earlier[0]?.key === key
      ? earlier[0]
      : undefined
  if (
    same?.finished &&
    same.report &&
    same.report.state !== 'unable' &&
    (config.series || !same.report.missing.length)
  )
    return same.report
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
          ...(person ? { person } : {}),
          checks,
          started: new Date().toISOString(),
          round: (prior?.round ?? 0) + 1,
          parts:
            prior && JSON.stringify(prior.criteria) === JSON.stringify(criteria) ? prior.parts : [],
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
  const budget = config.begin?.(record, parallel, roles.tests)
  const report = await inspectQa(
    {
      root,
      store,
      record,
      choice,
      roles,
      alternatives: readerFallback(root, store),
      input,
      options,
      env: io.env,
      parallel,
      save,
      ...(config.feedback ? { feedback: config.feedback } : {}),
      ...(budget ? { budget } : {}),
    },
    prior,
  )
  record.report = report
  record.finished = new Date().toISOString()
  save()
  return report
}
