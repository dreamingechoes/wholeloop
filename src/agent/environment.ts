// Where the turns without a person run (#609). Without a binding for run.agent they run on this machine,
// as the person. With one, a wrapper runs each of them in an environment that has only what it needs.
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { boundCommand, projectRunner } from '../integrations/project-runner.js'
import { CliError, EXIT } from '../shared/errors.js'
import { runCommand } from '../shared/process.js'
import { gitSecret } from './git-secret.js'

export interface AgentEnvironment {
  /** The recipe or the command, as the records name it. */
  location: string
  source: string
  /** Where the binding was chosen, so that a script of the repository is the one that the person saw. */
  directory: string
}

/** The environment did not start, or cannot be used. The task has nothing to do with it. */
export class AgentEnvironmentError extends CliError {}

const FIX = 'ask the person to fix the run.agent environment, then run the command again.'
const END_MS = 60_000

/**
 * The environment of the turns, or null when they run here. The wrapper is the one of the
 * repository, and never one that a build changed.
 */
export function agentEnvironment(root: string, env: NodeJS.ProcessEnv): AgentEnvironment | null {
  const { location, source } = boundCommand('run.agent', root, env)
  return source ? { location, source, directory: root } : null
}

/**
 * The checks run the code that the turn wrote. On this machine they would give it everything that the
 * environment took away.
 */
export function requireProjectEnvironment(
  { location }: AgentEnvironment,
  root: string,
  env: NodeJS.ProcessEnv,
) {
  if (projectRunner(root, env).source) return
  throw new AgentEnvironmentError(
    `The turns run in ${location}, but the checks would run their code on this machine.`,
    EXIT.refused,
    'ask the person to run wl config apply container-docker, or wl config bind run.project command "<wrapper>".',
  )
}

/** Git here works with an address or a header like that, and a turn would read it. */
export function secretProblem({ location }: AgentEnvironment, work: string) {
  const key = gitSecret(work)
  return (
    key &&
    new AgentEnvironmentError(
      `The Git configuration of this repository holds a credential in ${key}, and a turn in ${location} would read it.`,
      EXIT.refused,
      'ask the person to keep it in a credential helper or in their own Git configuration.',
    )
  )
}

/** The reason that a wrapper wrote, apart from any exit code of the client. */
export function wrapperFailure({ location }: AgentEnvironment, file: string) {
  if (!existsSync(file)) return undefined
  const reason = readFileSync(file, 'utf8').trim() || 'The wrapper could not start the environment.'
  return new AgentEnvironmentError(
    `The environment of the turns is unavailable (${location}): ${reason}`,
    EXIT.refused,
    FIX,
  )
}

/**
 * Removes what a turn left running, or what every turn of a run left when no turn is named. Ending the
 * wrapper is not enough: a container goes on without the program that started it.
 */
export async function endEnvironment(
  environment: AgentEnvironment,
  { run, turn = '' }: { run: string; turn?: string },
  env: NodeJS.ProcessEnv,
): Promise<void> {
  const folder = mkdtempSync(join(tmpdir(), 'wl-agent-end-'))
  const failure = join(folder, 'error')
  try {
    const { exitCode, timedOut, output } = await runCommand(environment.source, {
      cwd: environment.directory,
      env: {
        ...env,
        ...{ WHOLELOOP_PURPOSE: 'end', WHOLELOOP_RUN: run, WHOLELOOP_TURN: turn },
        WHOLELOOP_WRAPPER_ERROR: failure,
      },
      timeoutMs: END_MS,
    })
    const failed = wrapperFailure(environment, failure)
    if (failed) throw failed
    if (exitCode !== 0 || timedOut)
      throw new AgentEnvironmentError(
        [
          `What a turn left in ${environment.location} could not be removed: its wrapper ${timedOut ? 'timed out' : `exited ${exitCode}`}.`,
          ...output.trim().split('\n').slice(-5),
        ].join('\n'),
        EXIT.refused,
        FIX,
      )
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
}
