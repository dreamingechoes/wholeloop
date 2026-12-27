// Runs again the checks of the commit that a page speaks of (#686). Only what the repository itself
// declares at that commit is run: a command of the page would let whoever wrote it run anything here.
import { inCommit } from '../../build/commit-checkout.js'
import { verifyOne } from '../../build/criteria.js'
import { setupCommand } from '../../check/chosen.js'
import { readConfig } from '../../check/config.js'
import { checkTimeoutMs, detectOrRefuse } from '../../check/report.js'
import { type CheckReport, checkPassed, runChecks, testsOf } from '../../check/run.js'
import { projectRunner, runProjectCommand } from '../../integrations/project-runner.js'
import { CliError, EXIT } from '../../shared/errors.js'
import type { Io } from '../../shared/io.js'
import { during } from '../../shared/progress.js'
import type { Proof, ProofCheck, ProofCriterion } from './report.js'

type Again = NonNullable<ProofCheck['again']>
type Repeated = Again['criteria'][number]
const SETUP_TIMEOUT = 15 * 60 * 1000

/** What the page said of a criterion. Null when it did not say that a check had decided. */
const saidOf = ({ state }: ProofCriterion): boolean | null =>
  state === 'not met'
    ? false
    : state === 'proven' || state === 'held before' || state === 'not compared'
      ? true
      : null

function repeated(criterion: ProofCriterion, report: CheckReport): Repeated {
  const { text, state, checks } = criterion
  const outputs = report.checks.map((check) => ({
    name: check.name,
    results: testsOf(check),
    problem: check.tests?.problem,
  }))
  const names = outputs.some(({ results }) => [...results.values()].includes('passed'))
  const results = checks.map(({ kind, name }): { holds: boolean | null; why: string } => {
    if (kind === 'test') {
      const { status, evidence } = verifyOne({ kind, name }, outputs, names)
      return { holds: status === 'unverified' ? null : status === 'passed', why: evidence }
    }
    if (kind === 'person') return { holds: null, why: 'only a person can judge it' }
    const own = report.checks.find((check) => kind === 'command' && check.command.trim() === name)
    if (own)
      return own.couldNotRun
        ? { holds: null, why: `the check ${own.name} could not run: ${own.couldNotRun}` }
        : {
            holds: checkPassed(own),
            why: `the check ${own.name} ${checkPassed(own) ? 'passed' : 'failed'}`,
          }
    return { holds: null, why: 'its command is not one of the checks of the repository' }
  })
  const base = { text, said: state }
  const failed = results.find(({ holds }) => holds === false)
  const open = results.find(({ holds }) => holds === null)
  const said = saidOf(criterion)
  if (!failed && (open || !results.length))
    return {
      ...{ ...base, now: 'cannot be repeated here', same: null },
      why: open?.why ?? 'the page does not say how it was checked',
    }
  const now = !failed
  return {
    ...{ ...base, now: now ? 'holds' : 'does not hold', same: said === null ? null : said === now },
    why: (failed ?? results[0])?.why ?? '',
  }
}

/**
 * Run the checks of that commit in a checkout of its own, after `agree` showed them. The files of
 * the person are not touched.
 */
export async function checkAgain(
  root: string,
  proof: Proof,
  io: Io,
  /** Shows what will run, and ends with an error when nobody agrees. */
  agree: (commands: readonly string[]) => Promise<void>,
): Promise<Again> {
  const at = { prefix: 'wl-proof-', name: 'proof' }
  return inCommit(root, proof.commit, at, async (checkout) => {
    const detection = detectOrRefuse(checkout)
    const setup = setupCommand(readConfig(checkout), checkout)
    await agree([
      ...(setup ? [`setup: ${setup.command}`] : []),
      ...detection.checks.map(({ name, command }) => `${name}: ${command}`),
    ])
    const project = projectRunner(checkout, io.env)
    const env = { ...io.env, PWD: checkout, INIT_CWD: checkout }
    if (setup) {
      const done = ({ exitCode, timedOut }: { exitCode: number | null; timedOut: boolean }) =>
        exitCode === 0 && !timedOut
      const options = { cwd: checkout, env, timeoutMs: SETUP_TIMEOUT }
      const result = await during(
        io.live,
        'setup',
        () => runProjectCommand(setup.command, options, project, 'setup'),
        done,
      )
      if (!done(result))
        throw new CliError(
          `Its checks were not repeated, because the setup of that commit failed here: ${setup.command}`,
          EXIT.refused,
          'run that command in a checkout of the commit to see what it needs.',
        )
    }
    const report = await runChecks(detection.checks, {
      ...{ cwd: checkout, env, project, live: io.live },
      timeoutMs: checkTimeoutMs(detection, {}),
    })
    const checks = report.checks.map((check): Again['checks'][number] => {
      const said = proof.checks.find(({ name }) => name === check.name)
      return {
        name: check.name,
        said: said ? (said.passed ? 'passed' : 'failed') : 'nothing',
        now: check.couldNotRun ? 'could not run' : checkPassed(check) ? 'passed' : 'failed',
      }
    })
    return {
      ...{ passed: report.passed, checks },
      criteria: proof.criteria.map((criterion) => repeated(criterion, report)),
    }
  })
}
