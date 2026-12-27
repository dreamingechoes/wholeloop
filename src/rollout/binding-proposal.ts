// A merged slice can supply an approved flag reader. A write command is never reused as one.
import type { RunContext } from '../build/context.js'
import { criterionLines, parseSuccessCriterion } from '../plan/criteria.js'
import { sliceRuns } from '../plan/initiative.js'
import { parseSpec, SUCCESS } from '../plan/spec.js'
import { shellWord } from '../shared/shell.js'
import { listRuns } from '../state/runs.js'
import { readRunFile } from '../state/store.js'

function isRead(command: string): boolean {
  if (/[;<>`\n\r]|\$\(|&&|\|\|/.test(command)) return false
  const [reader = '', ...filters] = command.split(/\s+\|\s+/)
  if (filters.some((filter) => !/^(?:jq|grep|head|tail)\s/.test(filter))) return false
  if (/^(?:cat|(?:[\w./-]+\/)?read-(?:flag|exposure))\s/.test(reader)) return true
  if (!/^curl\s/.test(reader)) return false
  const implicitGet = reader.replace(/\s(?:-X\s*|--request[=\s]+)["']?GET["']?(?=\s|$)/g, '')
  return !/\s(?:-[^-\s]*[dFXTK]|--(?:request|data|form|upload-file|config|json)\b)/.test(
    implicitGet,
  )
}

/**
 * The command that would bind a flag to a check that already reads it, or null. The person decides
 * whether to run it.
 */
export function proposeFlagBinding({ root, store, run }: RunContext, point: string) {
  if (run.kind !== 'initiative') return null
  const name = point.slice('flag.'.length)
  const named = new RegExp(`(?:^|[^\\w-])${name}(?:$|[^\\w-])`, 'i')
  const runs = listRuns(store, { repo: root })
  for (const { slice, run: change } of sliceRuns(run, runs)) {
    if (!change?.merge) continue
    const spec = parseSpec(readRunFile(store, change.id, 'spec.md') ?? '')
    const candidates = criterionLines(spec.sections.get(SUCCESS) ?? '')
      .map(parseSuccessCriterion)
      .flatMap((criterion) => criterion?.checks ?? [])
      .filter((check) => check.kind === 'command')
    const read =
      candidates.find(({ command }) => isRead(command) && named.test(command)) ??
      (slice.covers?.flag === name
        ? candidates.find(({ command }) => isRead(command) && /\bflag(?:s)?\b/i.test(command))
        : undefined)
    if (read)
      return {
        slice: slice.slug,
        command: `wl config bind ${point} command ${shellWord(read.command)} --change ${shellWord('Set {flag} to {percent}% in the flag dashboard')}`,
      }
  }
  return null
}
