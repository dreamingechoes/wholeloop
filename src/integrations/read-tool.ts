// A connector value is evidence only when the client's own record binds it to a fresh call (#310).
import { createHash } from 'node:crypto'
import { homedir } from 'node:os'
import { isDeepStrictEqual } from 'node:util'
import { ADAPTERS } from '../../adapters/index.js'
import { detectSession } from '../agent/session.js'
import { CliError, EXIT } from '../shared/errors.js'
import type { RunEvent } from '../state/events.js'
import { appendEvent } from '../state/store.js'
import type { ClientToolBinding } from './bindings.js'
import { toolArguments, toolValue } from './tool-value.js'

type ToolScope = {
  root: string
  store: string
  run: { id: string }
}

export const TOOL_UNAVAILABLE =
  'The client does not keep a readable result for this tool. Ask the person for the value.'

/** A call that was asked for and is no use: it was not made, it had other arguments or it failed. */
export class ToolCallProblem extends CliError {}

/**
 * What identifies a request for a reading. Another tool or another purpose needs a call of its own.
 */
export const toolKey = (binding: ClientToolBinding, purpose: string) =>
  createHash('sha256')
    .update(JSON.stringify([binding.point, binding.source, binding.tool, purpose]))
    .digest('hex')

function differences(expected: Record<string, unknown>, actual: unknown): string {
  const given =
    actual && typeof actual === 'object' && !Array.isArray(actual)
      ? (actual as Record<string, unknown>)
      : {}
  const fields = new Set([...Object.keys(expected), ...Object.keys(given)])
  const labels = [...fields].flatMap((key) => {
    if (!Object.hasOwn(given, key)) return [`missing ${key}`]
    if (!Object.hasOwn(expected, key)) return ['unexpected argument']
    return isDeepStrictEqual(expected[key], given[key]) ? [] : [`different ${key}`]
  })
  return labels.length ? labels.join(', ') : 'the argument object differs'
}

/**
 * The answer of a tool that this session called after `wl` asked for it. The first time it writes
 * down the request and refuses, with the call to make. Null when the client keeps no calls that can
 * be read.
 */
export function observedToolCall(
  { root, store, run }: ToolScope,
  binding: ClientToolBinding,
  key: string,
  env: NodeJS.ProcessEnv,
  history: RunEvent[],
  after = 0,
) {
  const session = detectSession(env)
  const adapter = session && ADAPTERS[session.client]
  if (!session || !adapter?.readToolCalls) return null
  const args = toolArguments(binding.tool.args)
  if (!args) return null
  const context = { env, home: env.HOME || homedir(), root }
  const request = [...history]
    .reverse()
    .find(
      (event) =>
        event.type === 'integration.tool-requested' &&
        event.key === key &&
        Date.parse(event.at) > after &&
        event.session?.client === session.client &&
        event.session.id === session.id,
    )
  const since = request ? Date.parse(request.at) : Date.now()
  const records = adapter.readToolCalls(session.id, binding.source, since, context)
  if (records === null) return null
  const next = `call ${binding.source} with ${binding.tool.args}, then run the same wl command again.`
  if (!request) {
    appendEvent(
      store,
      run.id,
      root,
      {
        type: 'integration.tool-requested',
        key,
        point: binding.point,
        session,
      },
      new Date(Math.max(Date.now(), after + 1)),
    )
    throw new CliError(
      `A reading of ${binding.point} needs the client tool ${binding.source}.`,
      EXIT.refused,
      next,
    )
  }
  const latest = records.sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0]
  if (!latest)
    throw new ToolCallProblem(
      `No recorded call to ${binding.source} after ${binding.point} was requested.`,
      EXIT.refused,
      next,
    )
  if (!isDeepStrictEqual(args, latest.args))
    throw new ToolCallProblem(
      `The recorded call to ${binding.source} used other arguments (${differences(args, latest.args)}).`,
      EXIT.refused,
      next,
    )
  if (latest.failed)
    throw new ToolCallProblem(`The recorded call to ${binding.source} failed.`, EXIT.refused, next)
  return { result: latest.result, call: { session, id: latest.id } }
}

/**
 * The number of such a call. Null when there is no record that can prove it, and never the word of
 * the model.
 */
export function readTool(
  scope: ToolScope,
  binding: ClientToolBinding,
  key: string,
  env: NodeJS.ProcessEnv,
  history: RunEvent[],
  after = 0,
) {
  const match = observedToolCall(scope, binding, key, env, history, after)
  if (!match) return null
  const value = toolValue(match.result, binding.tool.value)
  // The number and its unit are enough to inspect this reading. Other response fields stay in the client.
  const excerpt = value && `${value.value}${value.unit ? ` ${value.unit}` : ''}`.slice(0, 1000)
  return { value, call: { ...match.call, ...(excerpt ? { excerpt } : {}) } }
}
