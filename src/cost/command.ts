// wl cost [<slug>]: tells what each step cost (#130). It changes nothing.

import { homedir } from 'node:os'
import { missingSessionAdapter } from '../agent/session.js'
import { loadRun } from '../build/context.js'
import type { AdapterContext } from '../install/adapter.js'
import { heldLine, tokensHeld } from '../policy/limits.js'
import { policySummary } from '../policy/policy.js'
import { parse } from '../shared/args.js'
import type { Command } from '../shared/command.js'
import { count } from '../shared/count.js'
import { EXIT, usageError } from '../shared/errors.js'
import { printJson } from '../shared/output.js'
import { requireRoot } from '../shared/root.js'
import { storeRoot } from '../state/location.js'
import { readQa } from '../state/qa.js'
import { readReviews } from '../state/reviews.js'
import { listRuns } from '../state/runs.js'
import { readRun } from '../state/store.js'
import { angleRowLines, angleRows, reviewTurns } from './angles.js'
import { difficultyLines, difficultyRows, ENOUGH, sessionBuilds } from './difficulty.js'
import { modelCosts, modelLine } from './models.js'
import { forecastLines, forecastResults } from './outlook.js'
import { readerTurns } from './readers.js'
import { costReport, costTotal, duration, formatCost } from './report.js'
import { costRows } from './rows.js'
import { runSteps, type Subagents } from './steps.js'

const USAGE = 'wl cost [<slug>] [--json]'

const BY_USAGE = 'wl cost --by <difficulty|angle> [--json]'

export { count }

function costPayload<T extends { subagents?: Subagents }>({ subagents, ...cost }: T) {
  return {
    ...cost,
    ...(subagents
      ? { subagents: { threads: subagents.threads.size, tokens: subagents.tokens } }
      : {}),
  }
}

function reportPayload(report: ReturnType<typeof costReport>) {
  return {
    ...report,
    steps: costRows(report.steps).map(costPayload),
    total: costPayload(report.total),
  }
}

export const costCommand: Command = {
  summary: 'Report what each step of a run cost, from the client session files',
  forms: [
    {
      usage: USAGE,
      schemas: ['cost@1'],
      does: 'Say what each step took in tokens and in time, from the records of the client.',
      example: 'wl cost clear-dates',
    },
    {
      name: '--by',
      usage: BY_USAGE,
      schemas: ['cost-difficulty@1', 'cost-angles@1'],
      does: 'Compare the models that did the same kind of work.',
      example: 'wl cost --by difficulty',
    },
  ],
  options: {
    '<slug>': 'One piece of work, step by step. Without it, a line for each one.',
    by: 'difficulty: how builds went with each model. angle: what each reviewer found.',
  },
  async run(args, io) {
    const { values, positionals } = parse(
      args,
      { json: { type: 'boolean' }, by: { type: 'string' } },
      USAGE,
      true,
    )
    if (
      values.by !== undefined &&
      (!['difficulty', 'angle'].includes(values.by) || positionals.length)
    )
      throw usageError(
        'Builds are compared by difficulty and reviews by angle, over every run.',
        BY_USAGE,
      )
    if (positionals.length > 1) throw usageError('Name at most one run.', USAGE)
    const root = requireRoot(io.cwd)
    const store = storeRoot(io.env)
    const selected = positionals[0]
      ? loadRun(io, positionals[0], USAGE, {
          allowDropped: true,
          allowProblem: true,
          allowOutside: true,
          allowDamaged: true,
        }).run
      : null
    const context: AdapterContext = { home: io.env.HOME || homedir(), env: io.env, root }
    if (values.by === 'angle') {
      const angles = angleRows(readReviews(store, root))
      if (values.json) printJson(io, 'wholeloop/cost-angles@1', { angles, enough: ENOUGH })
      else io.out(angleRowLines(angles, duration).join('\n'))
      return EXIT.ok
    }
    const runs = listRuns(store, { repo: root })
    if (values.by) {
      const recorded = runs.map((run) => ({ run, events: readRun(store, run.id) }))
      const builds = difficultyRows(recorded)
      const inSessions = sessionBuilds(recorded)
      if (values.json)
        printJson(io, 'wholeloop/cost-difficulty@1', { builds, enough: ENOUGH, inSessions })
      else io.out(difficultyLines(builds, inSessions, duration).join('\n'))
      return EXIT.ok
    }
    const steps = new Map(runs.map((run) => [run.id, runSteps(readRun(store, run.id))]))
    const reviews = readReviews(store, root)
    const readings = readQa(store, root).filter((record) => record.target.startsWith('run:'))
    if (selected) {
      const report = costReport(selected, context, steps, reviews, readings)
      const forecasts = forecastResults(readRun(store, selected.id))
      if (values.json)
        printJson(io, 'wholeloop/cost@1', {
          ...reportPayload(report),
          ...(forecasts.length ? { forecasts } : {}),
        })
      else
        io.out(
          formatCost(
            report.slug,
            costRows(report.steps),
            report.between,
            report.dropped,
            report.models,
            report.movedUp,
            forecastLines(forecasts, duration, count),
            report.angles,
          ),
        )
    } else {
      const reports = runs.map((run) => costReport(run, context, steps, reviews, readings))
      const { active, policy } = policySummary(store, root)
      const held = active && policy ? tokensHeld({ root, store, env: io.env }, policy) : undefined
      const total = costTotal(reports.flatMap((report) => report.steps))
      const turns = runs.flatMap(({ headless }) => headless?.turns ?? [])
      const models = modelCosts(
        [...turns, ...reviewTurns(reviews, turns, readings)],
        runs.flatMap(({ research }) => research?.checkCosts ?? []),
        runs.flatMap(({ research }) => readerTurns(research?.angles)),
        runs.flatMap(({ cases }) => cases ?? []),
        runs.flatMap(({ reserveCosts }) => reserveCosts ?? []),
      )
      if (values.json)
        printJson(io, 'wholeloop/cost@1', {
          runs: reports.map(reportPayload),
          total: costPayload(total),
          ...(models.length ? { models } : {}),
          ...(held ? { tokens: held } : {}),
        })
      else
        io.out(
          [
            ...reports.map(({ slug, total, dropped, steps }) => {
              const reason = steps
                .flatMap((step) => step.sessions)
                .map(missingSessionAdapter)
                .find(Boolean)
              return `${slug}${dropped ? ' (dropped)' : ''}: ${total.tokens ? count(total.tokens.output) : '?'} output tokens${reason ? ` (${reason})` : ''}`
            }),
            `Total: ${total.tokens ? count(total.tokens.output) : '?'} output tokens`,
            ...(models.length ? [modelLine(models)] : []),
            ...(held ? [`The policy of this project. ${heldLine(held)}`] : []),
          ].join('\n'),
        )
    }
    return EXIT.ok
  },
}
