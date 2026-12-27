// Reads the numbers of a goal on one commit, in a checkout of its own (#604). What the goal agreed is
// what runs there, so a change cannot pass by editing how it is measured.
import { inCommit } from '../build/commit-checkout.js'
import { prepareWorktreeLinks } from '../build/worktree.js'
import { setupCommand } from '../check/chosen.js'
import { readConfig } from '../check/config.js'
import { settingValues } from '../check/settings.js'
import {
  type ProjectRunner,
  projectRunner,
  runProjectCommand,
} from '../integrations/project-runner.js'
import { commandValue } from '../integrations/tool-value.js'
import { type MetricValue, meetsTarget } from '../metrics/value.js'
import { CliError, EXIT } from '../shared/errors.js'
import { withFailureOutput } from '../shared/evidence.js'
import { commitsBehind, defaultBranch, fetchBranch, revision } from '../shared/git.js'
import type { Io } from '../shared/io.js'
import { during } from '../shared/progress.js'
import type { MetricDefinition } from '../state/events.js'
import type { GoalNumber, GoalReading, GoalTerms } from '../state/goals.js'
import { restoreMeasure } from './measure-files.js'

const SETUP_TIMEOUT = 15 * 60 * 1000
const READ_TIMEOUT = 10 * 60 * 1000

/** The numbers that a relative target compares with, which are the first ones that were agreed. */
export type Baseline = Pick<GoalReading, 'measure' | 'guardrails'> | undefined

/** The first number that was read of a metric, which is the one a relative target compares with. */
export const baselineFor = (baseline: Baseline, metric: string) =>
  [baseline?.measure, ...(baseline?.guardrails ?? [])].find((known) => known?.metric === metric)

/** The middle one, or halfway between the two in the middle. */
export function middle(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  const at = (sorted.length - 1) / 2
  const [low = 0, high = low] = [sorted[Math.floor(at)], sorted[Math.ceil(at)]]
  // Enough digits to keep the number, and too few for the noise of the sum.
  return low === high ? low : Number(((low + high) / 2).toPrecision(12))
}

type Read = { value: MetricValue } | { state: 'failed' | 'no data'; detail: string }

/** One number out of every time that it was read. A reading that failed is never left out. */
export function numberOf(
  { metric, target }: MetricDefinition,
  reads: readonly Read[],
  baseline: Baseline,
): GoalNumber {
  const base = { metric, target, channel: 'command', evidence: 'observed', met: null } as const
  const failed = reads.find((read) => 'state' in read)
  if (failed || !reads.length) {
    const { state, detail } = failed ?? { state: 'no data' as const, detail: 'it was not read' }
    return { ...base, value: null, state, detail }
  }
  const values = reads.flatMap((read) => ('value' in read ? [read.value] : []))
  const units = [...new Set(values.map(({ unit }) => unit))]
  if (units.length > 1)
    return {
      ...{ ...base, value: null, state: 'no data' },
      detail: `it gave ${units.map((unit) => unit ?? 'no unit').join(' and then ')} for the same files`,
    }
  const [unit] = units
  const value = {
    value: middle(values.map(({ value }) => value)),
    ...(unit ? { unit } : {}),
  }
  const before = baselineFor(baseline, metric)
  return {
    ...{ ...base, ...value, state: 'value' },
    readings: values.map(({ value }) => value),
    met: meetsTarget(value, before ?? value, target),
  }
}

async function readOnce(
  { binding }: MetricDefinition,
  options: { cwd: string; env: NodeJS.ProcessEnv; signal?: AbortSignal },
  project: ProjectRunner,
): Promise<Read> {
  const { cwd, signal } = options
  const env = { ...options.env, PWD: cwd, INIT_CWD: cwd, CI: '1', NO_COLOR: '1', FORCE_COLOR: '0' }
  const result = await runProjectCommand(
    binding.source,
    { cwd, env, timeoutMs: READ_TIMEOUT, captureStdout: true, ...(signal ? { signal } : {}) },
    project,
  )
  if (result.timedOut || result.exitCode !== 0)
    return {
      state: 'failed',
      detail: withFailureOutput(
        result.timedOut ? 'its command timed out' : `its command exited ${result.exitCode}`,
        result.output,
      ),
    }
  const selector = binding.channel === 'command' ? binding.value : undefined
  const value = commandValue(result.stdout ?? result.output, selector)
  return value ? { value } : { state: 'no data', detail: 'its command printed no number' }
}

function readingTimes(root: string): number {
  const value = settingValues(readConfig(root)).find(({ key }) => key === 'goal-readings')?.value
  return Number(value) || 3
}

/**
 * Reads the measure and the guardrails of a goal in the files of one commit, and nowhere else. What the
 * measure is made of comes from the commit where the goal was agreed, so the same thing is measured
 * after somebody changes it.
 */
export function readCommit(
  root: string,
  commit: string,
  { measure, guardrails, files = [] }: GoalTerms,
  {
    io,
    baseline,
    agreedAt,
    times = readingTimes(root),
  }: { io: Io; baseline: Baseline; agreedAt?: string | undefined; times?: number },
): Promise<GoalReading> {
  return inCommit(root, commit, { prefix: 'wl-goal-', name: 'commit' }, async (checkout) => {
    if (agreedAt && agreedAt !== commit) restoreMeasure(checkout, agreedAt, files)
    const config = readConfig(checkout)
    prepareWorktreeLinks(root, checkout, config)
    const project = projectRunner(checkout, io.env)
    const env = { ...io.env, PWD: checkout, INIT_CWD: checkout }
    const setup = setupCommand(config, checkout)
    if (setup) {
      const options = { cwd: checkout, env, timeoutMs: SETUP_TIMEOUT }
      const installed = await during(
        io.live,
        'setup',
        () => runProjectCommand(setup.command, options, project, 'setup'),
        ({ exitCode, timedOut }) => exitCode === 0 && !timedOut,
      )
      if (installed.exitCode !== 0 || installed.timedOut)
        throw new CliError(
          withFailureOutput(
            `The setup of ${commit.slice(0, 7)} failed, so nothing was measured: ${setup.command} ${installed.timedOut ? 'timed out' : `exited ${installed.exitCode}`}`,
            installed.output,
          ),
          EXIT.refused,
          'wl setup --try shows what the project needs.',
        )
    }
    const numbers: GoalNumber[] = []
    for (const definition of [measure, ...guardrails]) {
      const number = await during(
        io.live,
        definition.metric,
        async () => {
          const reads: Read[] = []
          // One after another, because two at once would slow each other down.
          for (let time = 0; time < times; time++) {
            const read = await readOnce(definition, { cwd: checkout, env: io.env }, project)
            reads.push(read)
            if ('state' in read) break
          }
          return numberOf(definition, reads, baseline)
        },
        ({ state }) => state === 'value',
      )
      numbers.push(number)
    }
    const [first, ...rest] = numbers
    if (!first) throw new Error('A goal always has a measure.')
    return { at: new Date().toISOString(), commit, measure: first, guardrails: rest }
  })
}

/** The newest commit of the default branch that this machine can know. */
export function branchTip(root: string): { branch: string; commit: string } {
  const branch = defaultBranch(root)
  // Without a network, what was fetched last still counts.
  fetchBranch(root, branch)
  const [local, remote] = ['heads', 'remotes/origin'].map((where) =>
    revision(root, `refs/${where}/${branch}`),
  )
  const commit = remote && (!local || commitsBehind(root, branch)) ? remote : (local ?? remote)
  if (!commit)
    throw new CliError(
      `The branch ${branch} has no commit to measure.`,
      EXIT.refused,
      'commit the project first.',
    )
  return { branch, commit }
}
