// Starts the client of one turn where the person chose: on this machine, or in the environment that
// run.agent names (#609). Whoever asks for the turn reads its answer in the same way.
import type { AgentEnvironment } from '../agent/environment.js'
import { type EnvironmentTurn, runInEnvironment, type TurnResult } from '../agent/turn.js'
import { runTurn } from '../shared/headless.js'
import { turnVariables, withoutSessions } from './guard.js'

/**
 * Run one turn of a client. Where it runs changes nothing for the caller: a turn that fails comes
 * back in the same way from both places.
 */
export function agentTurn(
  environment: AgentEnvironment | null,
  turn: Omit<EnvironmentTurn, 'environment' | 'stopOnLine' | 'started'>,
  stopOnLine?: (line: string) => boolean,
  started?: (pid: number) => void,
): Promise<TurnResult> {
  const { adapter, args, settings, marks, work, env, limit, silence } = turn
  if (environment)
    return runInEnvironment({
      ...{ ...turn, environment, env: withoutSessions(env) },
      ...(stopOnLine ? { stopOnLine } : {}),
      ...(started ? { started } : {}),
    })
  return runTurn(
    adapter.id,
    args,
    work,
    // The limits come last, so that no client can replace them.
    { ...turnVariables(env, adapter), ...settings, ...marks },
    limit,
    stopOnLine,
    started,
    silence ? { silence } : {},
  )
}
