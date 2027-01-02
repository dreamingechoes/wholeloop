// A factory with a source of failures, whose grants let it start their corrections.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { listRuns } from '../../src/state/runs.js'
import { reported } from '../signals/fixture.js'
import { watchFixture } from './watch-fixture.js'

export const HOURS = ['--hours', '0.5,1']
export const spec = [
  'policy',
  'grant',
  '--without-walls',
  '--points',
  'spec',
  '--until',
  'planned',
  ...HOURS,
]
export const build = [
  'policy',
  'grant',
  '--without-walls',
  '--points',
  'spec,result',
  '--until',
  'built',
  ...HOURS,
]
export const failure = (id: string, more = {}) => reported(id, { people: 12, ...more })
export async function source(items: unknown[] = [failure('E-1'), failure('E-2')]) {
  const f = watchFixture()
  const output = join(f.project, '..', 'signals.json')
  const prints = (value: unknown) => writeFileSync(output, JSON.stringify(value))
  prints(items)
  const user = (...args: string[]) => f.scripted('config', ...args, '--user')
  await user('bind', 'signals.app-errors', 'command', `cat ${output}`)
  await user('set', 'signals.app-errors.when', 'people >= 5')
  await f.scripted('config', 'set', 'approvals', 'none')
  f.saveSetup()
  const factory = async (...args: string[]) => {
    const result = await f.command(['factory', '--client', 'opencode', '--json', ...args])
    return { code: result.code, report: JSON.parse(result.output) }
  }
  const runs = () => listRuns(f.store, { repo: f.project }).filter(({ signal }) => signal)
  const taken = () => runs().map(({ signal }) => signal?.item)
  const runOf = (item: string) => {
    const run = runs().find(({ signal }) => signal?.item === item)
    if (!run) throw new Error(`No run for ${item}.`)
    return run
  }
  return { ...f, prints, user, factory, runs, taken, runOf }
}
