// The factory reports only tracker items with a recorded run and the evidence those runs kept.

import type { factoryReport } from '../contracts/factory.js'
import type { Value } from '../contracts/schema.js'
import { modelCosts, modelLine } from '../cost/models.js'
import { amountOf, pairText } from '../goal/standing.js'
import { agreedLines } from '../plan/proposal.js'
import { decisionLine } from '../policy/decision.js'
import { laterLine } from '../policy/later.js'
import { mergeWords } from '../policy/merge-words.js'
import { policySummary, projectCosts } from '../policy/policy.js'
import { pullWords } from '../pr/status.js'
import { unsent } from '../rollout/state.js'
import { interruptionLine, withInterruption } from '../run/interruption.js'
import { reviewLines, reviewSummaryOf } from '../run/review.js'
import { endpoint } from '../run/stage.js'
import { looksLine, readsLine } from '../run/turn-line.js'
import { differenceLines, seenLines } from '../seen/words.js'
import type { Io } from '../shared/io.js'
import { printJson } from '../shared/output.js'
import { factoryStanding } from '../state/factory.js'
import type { RunState } from '../state/run-state.js'
import { listRuns } from '../state/runs.js'
import { serviceLines, serviceStanding } from '../state/service.js'
import { queueLines } from './choose.js'
import { escalationLines, escalationsOf, takenByFactory, watchLines } from './escalation.js'
import { cardLine } from './move.js'

const spentOn = (turns: Parameters<typeof modelCosts>[0]) => {
  const models = modelCosts(turns)
  return models.length ? { models } : {}
}

const serviceIn = (store: string, root: string) => {
  const service = serviceStanding(store, root)
  return service ? { service } : {}
}

function reviewIn(run: RunState) {
  const review = reviewSummaryOf(run)
  return review ? { review } : {}
}

/** An attempt of a goal has no task, so its goal says what it is for. */
const taskOf = ({ tracker, goalOf, slug }: RunState) =>
  tracker ?? (goalOf && { id: `goal/${goalOf.slug}`, title: slug, body: '', url: '' })

function goalIn({ goalOf, lastCheck }: RunState) {
  if (!goalOf) return {}
  const { run, slug } = goalOf
  const measured = lastCheck?.goal
  return {
    goal: {
      ...{ run, slug },
      ...(measured
        ? { before: amountOf(measured.before.measure), after: amountOf(measured.after.measure) }
        : {}),
    },
  }
}

const goalLine = ({ slug, before, after }: NonNullable<ReturnType<typeof goalIn>['goal']>) =>
  `For the goal ${slug}${after ? `: ${pairText(before, after)}` : ''}.`

function looksIn(turns: NonNullable<RunState['headless']>['turns']) {
  const looks = turns.flatMap(({ looks }) => looks ?? [])
  if (!looks[0]) return {}
  const checks = looks.reduce((sum, { checks = 0 }) => sum + checks, 0)
  const starts = looks.reduce((sum, { starts = 0 }) => sum + starts, 0)
  const commits = looks.reduce((sum, { commits = 0 }) => sum + commits, 0)
  const scripts = looks.reduce((sum, { scripts = 0 }) => sum + scripts, 0)
  return {
    looks: {
      count: looks.reduce((sum, { count }) => sum + count, 0),
      first: looks[0].first,
      ...(checks ? { checks } : {}),
      ...(starts ? { starts } : {}),
      ...(commits ? { commits } : {}),
      ...(scripts ? { scripts } : {}),
    },
  }
}

function readsIn(turns: NonNullable<RunState['headless']>['turns']) {
  const reads = turns.flatMap(({ reads }) => reads ?? [])
  if (!reads[0]) return {}
  const count = reads.reduce((sum, { count }) => sum + count, 0)
  return { reads: { count, first: reads[0].first } }
}

/**
 * What the factory did, from the runs that it took. A cost that cannot be read is null, and never
 * zero.
 */
export function factoryReportFor(
  root: string,
  store: string,
  io: Io,
  since = 0,
): Value<typeof factoryReport> {
  const claimed = listRuns(store, { repo: root }).filter(
    (run) => takenByFactory(run) && Date.parse(run.updatedAt) >= since,
  )
  const items = projectCosts(root, store, io.env, new Set(claimed.map(({ id }) => id))).flatMap(
    ({ run, output, seconds }) => {
      const task = taskOf(run)
      if (!task) return []
      const stop = run.factoryStop ?? run.headless?.stop
      const pull = mergeWords(run.policyMerge) ?? pullWords(run)
      const { interrupted } = withInterruption(store, run).headless ?? {}
      return [
        {
          ...task,
          run: run.id,
          slug: run.slug,
          ...(run.requeuedFrom ? { requeuedFrom: run.requeuedFrom } : {}),
          ...(run.chosen ? { chosen: run.chosen } : {}),
          ...(run.criteria ? { criteria: run.criteria } : {}),
          endpoint: run.policyMerge?.commit ? 'merged' : endpoint(run),
          pullRequest: run.pr?.url ?? null,
          ...(pull ? { pullStatus: pull } : {}),
          ...(run.followUps ? { followUps: run.followUps } : {}),
          decisions: run.policyDecisions ?? [],
          ...(run.laterDecisions?.length ? { later: run.laterDecisions } : {}),
          ...(stop ? { stop } : {}),
          ...(interrupted ? { interrupted } : {}),
          cost: { tokens: output, seconds, ...spentOn(run.headless?.turns ?? []) },
          ...looksIn(run.headless?.turns ?? []),
          ...readsIn(run.headless?.turns ?? []),
          ...reviewIn(run),
          ...(run.trackerComment ? { comment: run.trackerComment } : {}),
          ...(run.card ? { card: run.card } : {}),
          ...(run.seen ? { seen: run.seen } : {}),
          ...(run.maintenance ? { maintenance: run.maintenance } : {}),
          ...(run.signal ? { signal: run.signal } : {}),
          ...goalIn(run),
        },
      ]
    },
  )
  const warning = policySummary(store, root).warning
  const messages = listRuns(store, { repo: root }).flatMap(({ slug, rollout }) =>
    rollout?.steps.at(-1)?.policy
      ? unsent(rollout).map(({ audience, text }) => ({ slug, audience, text }))
      : [],
  )
  const escalations = escalationsOf(store, claimed, io.clock?.now() ?? Date.now())
  return {
    factory: factoryStanding(store, root),
    ...serviceIn(store, root),
    items,
    total: {
      seconds: items.reduce((sum, item) => sum + item.cost.seconds, 0),
      tokens: items.some(({ cost }) => cost.tokens === null)
        ? null
        : items.reduce((sum, item) => sum + (item.cost.tokens ?? 0), 0),
      ...spentOn(claimed.flatMap(({ headless }) => headless?.turns ?? [])),
    },
    ...(escalations.length ? { escalations } : {}),
    ...(messages.length ? { messages } : {}),
    ...(warning ? { warning } : {}),
  }
}

/** Print it for a script or for a person. */
export function printFactory(io: Io, report: ReturnType<typeof factoryReportFor>, json?: boolean) {
  if (json) {
    printJson(io, 'wholeloop/factory@1', report)
    return
  }
  const { factory, service, items, total, warning, escalations = [], messages = [] } = report
  io.out(
    [
      factory
        ? `Factory ${factory.phase}.${factory.message ? ` ${factory.message}` : ''}`
        : 'No factory run recorded.',
      ...watchLines(factory),
      ...serviceLines(service ?? null, factory?.phase === 'stopping'),
      ...differenceLines(items),
      ...items.flatMap((item) => [
        `- ${item.id} ${item.title}: ${item.endpoint} (${item.cost.seconds}s, ${item.cost.tokens ?? 'unknown'} output tokens).`,
        ...(item.maintenance
          ? [`  Proposed by the maintenance routine ${item.maintenance.routine}.`]
          : []),
        ...(item.goal ? [`  ${goalLine(item.goal)}`] : []),
        ...(item.signal ? [`  Corrects ${item.signal.item} of ${item.signal.source}.`] : []),
        ...(item.cost.models ? [`  ${modelLine(item.cost.models)}`] : []),
        ...(item.looks ? [`  ${looksLine(item.looks)}`] : []),
        ...(item.reads ? [`  ${readsLine(item.reads)}`] : []),
        ...(item.review ? reviewLines(item.review).map((line) => `  ${line}`) : []),
        ...(item.chosen ? [`  Why now: ${item.chosen}`] : []),
        ...(item.criteria ? agreedLines(item.criteria).map((line) => `  ${line}`) : []),
        ...(item.requeuedFrom ? [`  Requeued from: ${item.requeuedFrom.slug}`] : []),
        ...(item.interrupted
          ? [`  Interrupted: ${interruptionLine(item.interrupted, item.slug)}.`]
          : []),
        ...(item.pullRequest
          ? [`  Pull request: ${item.pullRequest}${item.pullStatus ? ` (${item.pullStatus})` : ''}`]
          : []),
        ...item.decisions.map(
          (record) =>
            `  ${decisionLine(record)}${record.replaced ? ` Replaced by the person: ${record.replaced}` : ''}`,
        ),
        ...(item.later ?? []).map(
          (record) =>
            `  ${laterLine(record)}${record.replaced ? ` Replaced by the person: ${record.replaced}` : ''}`,
        ),
        ...(item.stop && item.stop.reason !== 'endpoint'
          ? item.stop.proposal
            ? [...item.stop.message.split('\n'), `Next: ${item.stop.next}`].map(
                (line) => `  ${line}`,
              )
            : [`  ${item.stop.message} Next: ${item.stop.next}`]
          : []),
        ...(item.comment
          ? [
              `  Tracker comment: ${item.comment === 'sent' ? 'sent' : 'sent, and nobody knows if it arrived'}.`,
            ]
          : []),
        ...(item.card ? [`  ${cardLine(item.card)}`] : []),
        ...seenLines(item.seen).map((line) => `  ${line}`),
      ]),
      ...(escalations.length ? ['Escalations:', ...escalationLines(escalations)] : []),
      ...messages.map(
        ({ slug, audience }) =>
          `A message for ${audience} waits for you: wl rollout ${slug} has it.`,
      ),
      ...queueLines(factory?.watch ?? factory ?? {}),
      ...(factory?.notes ?? []),
      ...(factory?.integrationPullRequest
        ? [`Integration pull request: ${factory.integrationPullRequest}`]
        : []),
      `Total: ${total.seconds}s, ${total.tokens ?? 'unknown'} output tokens.`,
      ...((total.models?.length ?? 0) > 1 ? [modelLine(total.models ?? [])] : []),
      ...(warning ? [warning] : []),
    ].join('\n'),
  )
}
