// Runs the scripted client in an environment that a wrapper starts, as a person would bind one.
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { expect } from 'vitest'
import { writeExecutable } from '../../measure/smoke/executable.js'
import { repeatFixture } from '../helpers/temp.js'
import { fixture } from './headless-fixture.js'
import type { Fixture } from './recovery-fixture.js'

/** Says to the wrapper of a check where to run it, and what to run. */
export const PROJECT = 'cd "$WHOLELOOP_WORKTREE" && sh -c "$WHOLELOOP_COMMAND"'
export const PLACE = 'fixture-box'

export interface Told {
  purpose: string
  run: string
  turn: string
  work?: string
  hosts?: string
  write: string[]
  read: string[]
  variables: string[]
  command?: string
}

const folder = (f: Fixture) => dirname(f.log)
export const told = (f: Fixture): Told[] =>
  existsSync(join(folder(f), 'environment.jsonl'))
    ? readFileSync(join(folder(f), 'environment.jsonl'), 'utf8')
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line))
    : []
/** The turns that nobody removed. */
export const left = (f: Fixture) =>
  existsSync(join(folder(f), 'turns')) ? readdirSync(join(folder(f), 'turns')) : []
export const breaks = (f: Fixture, purpose: 'turn' | 'end') =>
  writeFileSync(join(folder(f), `${purpose}-fails`), '')
export const repairs = (f: Fixture, purpose: 'turn' | 'end') =>
  rmSync(join(folder(f), `${purpose}-fails`))

/** Binds the wrapper of the turns, and the one of the checks unless a test leaves it out. */
export async function bind(f: Fixture, project = true) {
  writeExecutable(join(folder(f), PLACE), readFileSync('test/fixtures/run/environment.mjs', 'utf8'))
  const points = { 'run.agent': PLACE, ...(project ? { 'run.project': PROJECT } : {}) }
  for (const [point, source] of Object.entries(points)) {
    const { code, result } = await f.invoke(['config', 'bind', point, 'command', source, '--user'])
    expect(code, JSON.stringify(result)).toBe(0)
  }
}

export const boxed = repeatFixture(
  async () => {
    const f = await fixture()
    await bind(f)
    return f
  },
  (f) => [f.root, f.remote, f.store, folder(f), f.gh.bin],
)

/** The same with walls around the checks too, whose doors a test opens one by one. */
export const walled = repeatFixture(
  async () => {
    const f = await fixture()
    await bind(f)
    await f.invoke(['config', 'bind', 'run.project', 'command', PLACE, '--user'])
    return f
  },
  (f) => [f.root, f.remote, f.store, folder(f), f.gh.bin],
)
/** Lets something through the walls: what, and whether from a turn or from a check. */
export const opens = (f: Fixture, where: 'turns' | 'checks', what: string) =>
  writeFileSync(join(folder(f), `${where}-lets-${what}`), '')
export const closes = (f: Fixture, where: 'turns' | 'checks', what: string) =>
  rmSync(join(folder(f), `${where}-lets-${what}`))
/** Another image under the same name. */
export const updates = (f: Fixture, image: string) => writeFileSync(join(folder(f), 'image'), image)
