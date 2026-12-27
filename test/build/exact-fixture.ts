// A started build of an invented project whose checks are small shell scripts, so that a case says what
// they write and when. No tool is assumed: a check is right when it finds its words.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { delimiter, dirname, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { expect } from 'vitest'
import { LOGIN, writeExecutable } from '../../measure/smoke/executable.js'
import { run } from '../../src/cli/run.js'
import type { RunEvent } from '../../src/state/events.js'
import { reservedFolder } from '../../src/state/reserved.js'
import { findRun } from '../../src/state/runs.js'
import { readRun } from '../../src/state/store.js'
import { specPath } from '../../src/workspace/paths.js'
import { SLUG, SPEC } from '../helpers/flow.js'
import { isolatedClientEnv, memoryIo } from '../helpers/io.js'
import { run as sh, tempDir, tempRepo, WITHOUT_TRIAL } from '../helpers/temp.js'

export interface Project {
  checks: { name: string; command: string }[]
  files?: Record<string, string>
  config?: Record<string, unknown>
  criterion?: string
  /** A command that has to end well, and that the builder does not see. */
  reserved?: string
}
export type Recorded = Extract<RunEvent, { type: 'check.recorded' }>

/**
 * Nobody saves a file in the same instant in which wl starts or ends something, and the times of files are
 * not exact: Linux can keep one that is behind the clock.
 */
const anInstant = () => delay(30)

export async function building({ checks, files = {}, config = {}, criterion, reserved }: Project) {
  const repo = tempRepo({
    '.wholeloop/config.json': JSON.stringify({
      ...{ approvals: 'spec', worktrees: 'off', ...WITHOUT_TRIAL, checks },
      ...config,
    }),
    'words.txt': 'one\n',
    ...files,
  })
  const [store, folder] = [tempDir(), tempDir()]
  const own = isolatedClientEnv()
  // Reserved checks are only for a person, who is in a terminal of their own.
  const bin = tempDir()
  writeExecutable(join(bin, 'ps'), LOGIN)
  const env = {
    ...{ ...own, WHOLELOOP_HOME: store, CASE: folder },
    PATH: `${bin}${delimiter}${own.PATH}`,
  }
  const wl = async (...args: string[]) => {
    const io = memoryIo(repo, env)
    const code = await run(args, io)
    return { code, out: [...io.stdout, ...io.stderr].join('\n') }
  }
  const ready = async (...args: string[]) => {
    const { code, out } = await wl(...args)
    expect(code, out).toBe(0)
    return out
  }
  const state = () => {
    const found = findRun(store, repo, SLUG)
    if (!found) throw new Error('no run')
    return found
  }
  await ready('plan', 'start', SLUG, '--type', 'fix', 'Collapse spaces in titles')
  writeFileSync(
    specPath(repo, SLUG),
    SPEC.replace('test "collapses spaces"', criterion ?? 'command "grep -q two words.txt"'),
  )
  if (reserved) {
    await ready('plan', 'reserve', SLUG)
    writeFileSync(
      join(reservedFolder(store, state().id), 'reserved.md'),
      `- [ ] Every line is one word — checked by command "${reserved}"\n`,
    )
    await ready('plan', 'check', SLUG)
  }
  await ready('plan', 'approve', SLUG)
  await ready('build', 'start', SLUG)
  await anInstant()
  const work = join(repo, state().worktree ?? '')
  return {
    ...{ repo, store, folder, work, env, wl, ready, state },
    write(name: string, text: string) {
      mkdirSync(dirname(join(work, name)), { recursive: true })
      writeFileSync(join(work, name), text)
    },
    async check() {
      await anInstant()
      const checked = await wl('check', '--for', SLUG)
      await anInstant()
      return checked
    },
    commit: () => wl('build', 'commit', SLUG, '--message', 'fix(words): add another word'),
    committed: (name: string) => sh(work, 'git', ['show', `HEAD:${name}`]),
    events: () => readRun(store, state().id),
    recorded: () =>
      readRun(store, state().id).filter(
        (event): event is Recorded => event.type === 'check.recorded',
      ),
    /** How many times a check that counts itself ran since the last time that this was asked. */
    ran() {
      const file = join(folder, 'ran')
      const times = readFileSync(file, 'utf8').length
      writeFileSync(file, '')
      return times
    },
  }
}

/** Counts itself outside the project, so that the count is not one of its files. */
export const counted = (command: string) => `printf x >> "$CASE/ran"; ${command}`
