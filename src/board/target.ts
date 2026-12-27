// Where a board goes. Every channel gets the same files, and only a command or a client tool can
// prove that the board exists: for anybody else the text is ready, and the person gives the address.
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { boardDestination } from '../contracts/board.js'
import type { Value } from '../contracts/schema.js'
import {
  type Binding,
  type ClientToolBinding,
  isToolBinding,
  resolveBindings,
} from '../integrations/bindings.js'
import { observedToolCall, toolKey } from '../integrations/read-tool.js'
import { preparationLines, skillHandoffFor } from '../integrations/repository-skill.js'
import { filledArguments, selectedToolResult } from '../integrations/tool-value.js'
import type { MetricScope } from '../metrics/plan.js'
import { CliError, EXIT } from '../shared/errors.js'
import { runCommand } from '../shared/process.js'
import { webUrl } from '../shared/web-url.js'
import { readRun } from '../state/store.js'
import { workFolder } from '../workspace/paths.js'
import type { Board } from './plan.js'
import { boardCommandFor } from './standing.js'
import { boardMarkdown } from './text.js'

type Destination = Value<typeof boardDestination>
export interface Target {
  destination: Destination
  /** The same place has the same name in every run of the command. */
  name: string
  /** Everything that decides where the board goes and how, for the check against the preview. */
  terms: unknown
  binding?: Binding
}

const TIMEOUT_MS = 120_000
const failed = (message: string, next: string) => new CliError(message, EXIT.refused, next)

/** Where the board goes. Without a binding it is the person who puts it somewhere. */
export function boardTarget({ root, store }: MetricScope): Target {
  const binding = resolveBindings(root, store).find(({ point }) => point === 'board.publish')
  if (!binding || binding.channel === 'none')
    return { destination: { channel: 'person', source: '' }, name: 'person', terms: null }
  const { channel, source } = binding
  return {
    destination: { channel, source },
    name: `${channel}: ${source}`,
    terms: binding,
    binding,
  }
}

/** Where the text of a board is written, for a person or a command to create it. */
export const boardFile = ({ root, run }: MetricScope) =>
  join(workFolder(root, run.slug), 'board.md')

type Placed = { evidence: 'observed'; url: string } | { evidence: 'prepared'; lines: string[] }

/** The address that this destination gave the board, so a second run changes the same one. */
export const knownAddress = ({ run }: MetricScope, { name }: Target) =>
  run.board?.destination === name ? run.board.url : undefined

/**
 * Write the files of the board and send them where it goes. The key is always the same, so sending
 * it twice changes the same board. A command that fails refuses, and records nothing.
 */
export async function placeBoard(
  scope: MetricScope,
  target: Target,
  board: Board,
  env: NodeJS.ProcessEnv,
): Promise<Placed> {
  const { root, run } = scope
  const { binding } = target
  const file = boardFile(scope)
  const data = join(dirname(file), 'board.json')
  mkdirSync(dirname(file), { recursive: true })
  const markdown = boardMarkdown(board)
  writeFileSync(file, markdown)
  writeFileSync(data, `${JSON.stringify(board, null, 2)}\n`)
  const key = `${run.id}:board`
  const known = knownAddress(scope, target) ?? ''
  if (binding && isToolBinding(binding))
    return throughClient(scope, binding, env, {
      '{board-key}': key,
      '{board-url}': known,
      '{board-title}': board.title,
      '{board-file}': file,
      '{board-markdown}': markdown,
      '{board-json}': JSON.stringify(board),
    })
  if (binding?.channel === 'command') {
    const result = await runCommand(binding.source, {
      cwd: root,
      env: {
        ...env,
        WHOLELOOP_BOARD_FILE: file,
        WHOLELOOP_BOARD_JSON: data,
        WHOLELOOP_BOARD_KEY: key,
        WHOLELOOP_BOARD_URL: known,
      },
      timeoutMs: TIMEOUT_MS,
      captureStdout: true,
    })
    const again = `check the board.publish command, then run ${boardCommandFor(run.slug)} --create again. It uses the same key, so the command can find a board that it already created.`
    if (result.timedOut || result.exitCode !== 0)
      throw failed(
        `The board.publish command ${result.timedOut ? 'ran out of time' : 'failed'}, so no board was recorded. The text is in ${file}.`,
        again,
      )
    const url = addressIn((result.stdout ?? '').trimEnd().split('\n').at(-1))
    if (!url)
      throw failed('The board.publish command did not print a link as its last line.', again)
    return { evidence: 'observed', url }
  }
  const handoff = skillHandoffFor(scope, binding, env)
  return {
    evidence: 'prepared',
    lines: handoff
      ? preparationLines(scope, handoff)
      : binding?.channel === 'repository-skill'
        ? [`Find ${binding.source} with wl rules before preparing the board.`]
        : [],
  }
}

/** A link from an answer, or undefined when it is not one. */
export const addressIn = (text: unknown) =>
  typeof text === 'string' ? webUrl(text.trim())?.href : undefined

function throughClient(
  scope: MetricScope,
  binding: ClientToolBinding,
  env: NodeJS.ProcessEnv,
  values: Record<string, string>,
): Placed {
  const { store, run } = scope
  const args = filledArguments(binding.tool.args, values)
  const task = { ...binding, tool: { ...binding.tool, args } }
  // Correcting the selector has to read the call that was already made, not ask for another one.
  const key = toolKey({ ...task, tool: { args, value: '' } }, values['{board-key}'] ?? '')
  const after = Date.parse(run.board?.at ?? '') || 0
  const call = observedToolCall(scope, task, key, env, readRun(store, run.id), after)
  const command = boardCommandFor(run.slug)
  if (!call)
    throw failed(
      `This client does not keep a readable result of ${binding.source}.`,
      `call ${binding.source} with ${args}, then record the address with ${command} --at <url>.`,
    )
  const url = addressIn(selectedToolResult(call.result, binding.tool.value))
  if (!url)
    throw failed(
      `The result of ${binding.source} has no link at ${binding.tool.value}.`,
      `correct --value in the board.publish binding, then run ${command} --create again. It reads the same call.`,
    )
  return { evidence: 'observed', url }
}
