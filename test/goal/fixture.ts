// A project whose numbers are two files, so a commit changes them, and a goal that asks for less.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { run as wl } from '../../src/cli/run.js'
import { outputSchemas } from '../../src/contracts/output.js'
import { matches } from '../../src/contracts/validate.js'
import { findGoal } from '../../src/state/goals.js'
import { readRun } from '../../src/state/store.js'
import { goalPath } from '../../src/workspace/paths.js'
import { isolatedClientEnv, memoryIo } from '../helpers/io.js'
import { run, tempDir, tempRepo } from '../helpers/temp.js'
import { type GoalParts, goalText } from './goal-text.js'

export const GOAL = 'lighter-home'
// biome-ignore lint/suspicious/noExplicitAny: every command prints another shape, and its schema is checked.
type Printed = any
const DAY = 24 * 60 * 60 * 1000

export function goalProject(files: Record<string, string> = {}) {
  const repo = tempRepo({ 'page-weight': '412 KB\n', 'page-errors': '0\n', ...files })
  const store = tempDir()
  const env: NodeJS.ProcessEnv = { ...isolatedClientEnv(), WHOLELOOP_HOME: store }
  let now = Date.parse('2026-12-25T10:00:00.000Z')
  const invoke = async (...args: string[]) => {
    const io = memoryIo(repo, env)
    const code = await wl(args, { ...io, clock: { now: () => now, sleep: async () => {} } })
    return { code, out: io.stdout.join('\n'), err: io.stderr.join('\n') }
  }
  const json = async (...args: string[]): Promise<Printed> => {
    const { out, err } = await invoke(...args, '--json')
    const { schema: name, ...value } = JSON.parse(out || err)
    const schema = outputSchemas[name as keyof typeof outputSchemas]
    if (!schema || !matches(schema, value)) throw new Error(`${name} does not match: ${out}`)
    return value
  }
  const write = (parts?: GoalParts) => {
    const file = goalPath(repo, GOAL)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, goalText(parts))
  }
  return {
    ...{ repo, store, env, invoke, json, write },
    bind: (metric: string, channel: string, source: string, ...more: string[]) =>
      invoke('config', 'bind', `metric.${metric}`, channel, source, ...more),
    shared: () => readFileSync(join(repo, '.wholeloop/config.json'), 'utf8'),
    /** What an attempt leaves on the default branch. */
    commit(changed: Record<string, string>) {
      for (const [name, text] of Object.entries(changed)) writeFileSync(join(repo, name), text)
      run(repo, 'git', ['add', ...Object.keys(changed)])
      run(repo, 'git', ['commit', '--quiet', '-m', 'change'])
    },
    now: () => now,
    later(days: number) {
      now += days * DAY
    },
    events: () => readRun(store, findGoal(store, repo, GOAL)?.id ?? ''),
    goal: () => findGoal(store, repo, GOAL),
  }
}

export type GoalProject = ReturnType<typeof goalProject>

/** Started, bound and written, and not measured yet. */
export async function writtenGoal(
  parts?: GoalParts,
  files?: Record<string, string>,
  command = 'cat page-weight',
) {
  const project = goalProject(files)
  await project.bind('page-weight', 'command', command)
  await project.bind('page-errors', 'command', 'cat page-errors')
  await project.invoke('goal', 'start', GOAL, 'The home page weighs less than 200 KB')
  project.write(parts)
  // A project of a team has its settings in a commit.
  if (files?.['.wholeloop/config.json'])
    project.commit({ '.wholeloop/config.json': project.shared() })
  return project
}

export async function agreedGoal(...given: Parameters<typeof writtenGoal>) {
  const project = await writtenGoal(...given)
  for (const step of ['check', 'approve']) {
    const { code, err } = await project.invoke('goal', step, GOAL)
    if (code) throw new Error(err)
  }
  return project
}
