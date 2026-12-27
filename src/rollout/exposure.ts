// Flag reads can observe production. Their separate change templates are only rendered as text.

import type { exposure } from '../contracts/rollout.js'
import type { Value } from '../contracts/schema.js'
import { type Binding, isToolBinding } from '../integrations/bindings.js'
import { readTool, toolKey } from '../integrations/read-tool.js'
import { commandValue } from '../integrations/tool-value.js'
import { type MetricValue, metricValue } from '../metrics/value.js'
import { requireHeard } from '../person/heard.js'
import type { Asked } from '../person/place.js'
import { CliError, EXIT } from '../shared/errors.js'
import { withFailureOutput } from '../shared/evidence.js'
import { runCommand } from '../shared/process.js'
import type { RunEvent } from '../state/events.js'

type Exposure = Value<typeof exposure>

/** The exposure when nobody can read it. */
export const unknownExposure = (detail = 'Ask the person for the flag exposure.'): Exposure => ({
  percent: null,
  channel: 'person',
  evidence: 'unavailable',
  detail,
})

/** A percentage from a text, or null when it is not one between 0 and 100. */
export function percentOf(text: string | undefined): number | null {
  return percent(text === undefined ? null : metricValue(text))
}

function percent(reading: MetricValue | null): number | null {
  return reading &&
    (!reading.unit || reading.unit === '%') &&
    reading.value >= 0 &&
    reading.value <= 100
    ? reading.value
    : null
}

type ReadScope = { root: string; store: string; run: { id: string } }

/**
 * How many people have the change now. What a person says is taken only when no command or tool
 * reads the flag.
 */
export async function readExposure(
  scope: ReadScope,
  binding: Binding | undefined,
  history: RunEvent[],
  io: Asked,
  purpose: string,
  declared?: number,
): Promise<Exposure> {
  const { root } = scope
  const { env } = io
  if (binding?.channel === 'command') {
    if (declared !== undefined)
      throw new CliError(
        'A command reads this flag.',
        EXIT.refused,
        'repeat without --exposure to read it back.',
      )
    const result = await runCommand(binding.source, {
      cwd: root,
      captureStdout: binding.value !== undefined,
      env: { ...env, NO_COLOR: '1', CI: '1' },
      timeoutMs: 120000,
    })
    if (result.timedOut || result.exitCode !== 0)
      return {
        channel: 'command',
        percent: null,
        evidence: 'unavailable',
        detail: withFailureOutput(
          result.timedOut ? 'command timed out' : `command exited ${result.exitCode}`,
          result.output,
        ),
      }
    const observed = percent(commandValue(result.stdout ?? result.output, binding.value))
    return {
      channel: 'command',
      percent: observed,
      evidence: observed === null ? 'unavailable' : 'observed',
    }
  }
  if (binding && isToolBinding(binding)) {
    const reading = readTool(scope, binding, toolKey(binding, purpose), env, history)
    if (reading) {
      if (declared !== undefined)
        throw new CliError(
          'A client tool reads this flag.',
          EXIT.refused,
          'repeat without --exposure to read it back.',
        )
      const percent = percentOf(
        reading.value ? `${reading.value.value}${reading.value.unit ?? ''}` : undefined,
      )
      return {
        channel: 'client-tool',
        percent,
        evidence: percent === null ? 'unavailable' : 'observed',
        call: reading.call,
      }
    }
  }
  if (declared === undefined)
    return unknownExposure(binding?.channel === 'person' ? binding.source : undefined)
  requireHeard(history, root, io)
  return { percent: declared, channel: 'person', evidence: 'declared by the person' }
}

/** A command that knows where the flag was read can refuse to change it from another place (#689). */
export const canRefuse = (change: string | undefined) => change?.includes('{from}') === true

/** What the person has to do in the flag. It is text and is never run here. */
export function flagChange(
  flag: string,
  percent: number,
  binding: Pick<Binding, 'change'> | undefined,
  /** Where the flag was read last, so that the command can refuse when it is somewhere else. */
  from?: number,
): string {
  const template = binding?.change ?? 'In the flag dashboard, set {flag} to {percent}%.'
  return template
    .replaceAll('{flag}', flag.slice('flag.'.length))
    .replaceAll('{percent}', String(percent))
    .replaceAll('{from}', from === undefined ? '{from}' : String(from))
}
