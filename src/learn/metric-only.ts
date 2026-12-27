// wl learn with only a reading: the baseline of a metric, a value that a person gives or a new definition.

import type { loadRun } from '../build/context.js'
import { hostFor } from '../hosts/index.js'
import { metricLines, metricOutput, readMetrics } from '../metrics/read.js'
import { rolloutPersonPeriod } from '../rollout/state.js'
import { EXIT, usageError } from '../shared/errors.js'
import type { Io } from '../shared/io.js'
import { printJson } from '../shared/output.js'
import { listRuns } from '../state/runs.js'
import { activeWindow, pastWindow } from './checkpoints.js'
import { type LearnOptions, METRIC_USAGE } from './options.js'

type MetricRequest = ReturnType<typeof metricRequest>

/** What was asked about a metric, or a refusal when it is not complete. */
export function metricRequest(values: LearnOptions) {
  const declaration =
    values.metric && values.value !== undefined
      ? { metric: values.metric, value: values.value }
      : undefined
  const redefine =
    values.redefine && values.note?.trim()
      ? { metric: values.redefine, note: values.note.trim() }
      : undefined
  const metricOnly = values.baseline || declaration || redefine
  if ((values.metric !== undefined || values.value !== undefined) && !declaration)
    throw usageError('Give both --metric and --value.', METRIC_USAGE)
  if (values.redefine !== undefined && !redefine)
    throw usageError('Give the reason for changing a metric definition with --note.', METRIC_USAGE)
  if (
    (declaration && redefine) ||
    (metricOnly && (values.decision !== undefined || values.rehearse))
  )
    throw usageError(
      'Run a metric reading separately from rehearsal or a learn decision.',
      METRIC_USAGE,
    )
  return { metricOnly, declaration, redefine }
}

/** Read or record the numbers alone. It decides nothing about the change, whatever they say. */
export async function readOnlyMetrics(
  context: ReturnType<typeof loadRun>,
  values: LearnOptions,
  { declaration, redefine }: MetricRequest,
  io: Io,
) {
  const { root, store, run } = context
  const window: ReturnType<typeof pastWindow> & { period?: string } = values.baseline
    ? run.outside
      ? pastWindow(store, run)
      : {}
    : activeWindow(store, run, listRuns(store, { repo: root }))
  const metrics = await readMetrics(context, {
    ...window,
    ...(!values.baseline && run.rollout && !window.period
      ? { personPeriod: rolloutPersonPeriod(run) }
      : {}),
    when: values.baseline ? 'baseline' : 'current',
    cwd: values.baseline ? context.work : root,
    io,
    refresh: values.baseline,
    declaration,
    redefine,
  })
  if (values.json)
    printJson(io, 'wholeloop/learn@1', {
      host: hostFor(root, io.env, run.pr?.url).id,
      run: run.id,
      slug: run.slug,
      success: [],
      decision: null,
      note: null,
      ...(metrics.length ? metricOutput(metrics) : { metrics: [] }),
    })
  else io.out(metrics.length ? metricLines(metrics).join('\n') : 'No approved metrics to read.')
  return EXIT.ok
}
