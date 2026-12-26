// A plan with two reserved rules, whose files and output carry a word that must appear nowhere else.
import { writeFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { expect } from 'vitest'
import { LOGIN, writeExecutable } from '../../measure/smoke/executable.js'
import { run } from '../../src/cli/run.js'
import { reservedFolder } from '../../src/state/reserved.js'
import { SLUG, titleTests } from '../helpers/flow.js'
import { repeatFixture, tempDir } from '../helpers/temp.js'
import { COLLAPSE, prepareApproved } from './worktree-fixture.js'

export const MARK = 'heron-4417'
export const EVERY = 'Every group of spaces in a title becomes one'
export const THREE = 'Three spaces together become one'
export const RULES = [
  `- [ ] ${EVERY} — checked by command "node reserved/${MARK}-every.js"`,
  `- [ ] ${THREE} — checked by command "node reserved/${MARK}-three.js"`,
  '',
].join('\n')
export const rule = (given: string, expected: string) =>
  [
    `console.log('${MARK} looks at the title')`,
    `require('node:assert').equal(require('../titles.js')('${given}'), '${expected}', '${MARK}')`,
    '',
  ].join('\n')

/** Each one passes the visible test, and the last one is right. */
export const SOLUTIONS = {
  first: "module.exports = (value) => value.trim().replace('  ', ' ')\n",
  pairs: "module.exports = (value) => value.trim().replace(/ {2}/g, ' ')\n",
  right: "module.exports = (value) => value.trim().replace(/ +/g, ' ')\n",
}

export async function prepareReserved(extra: Record<string, string> = {}) {
  const f = await prepareApproved(extra)
  const bin = tempDir()
  writeExecutable(join(bin, 'ps'), LOGIN)
  const id = f.state()?.id ?? ''
  const folder = reservedFolder(f.store, id)
  /** A command in the person's own terminal, or in a session of a client. */
  const wl = async (args: string[], { own = true, cwd = f.repo, env = {} } = {}) => {
    const io = f.io(
      own ? { PATH: [bin, f.io().env.PATH].join(delimiter), ...env } : { ...env },
      cwd,
    )
    const code = await run(args, io)
    return { code, out: io.stdout.join('\n'), err: io.stderr.join('\n') }
  }
  const put = (name: string, text: string) => writeFileSync(join(folder, name), text)
  const reserve = async (rules = RULES) => {
    expect((await wl(['plan', 'reserve', SLUG])).code).toBe(0)
    put('reserved.md', rules)
    put(`${MARK}-every.js`, rule('a  b  c', 'a b c'))
    put(`${MARK}-three.js`, rule('a   b', 'a b'))
  }
  const approve = async () => {
    expect((await wl(['plan', 'check', SLUG])).code).toBe(0)
    expect((await wl(['plan', 'approve', SLUG])).code).toBe(0)
  }
  /** What a build writes: the visible test, and one of the solutions. */
  const solve = (text: string) => {
    writeFileSync(join(f.worktree, 'titles.js'), text)
    writeFileSync(join(f.worktree, 'titles.test.js'), titleTests(COLLAPSE))
  }
  const check = (...more: string[]) =>
    wl(['check', '--for', SLUG, ...more], { own: false, cwd: f.worktree })
  return { ...f, id, folder, wl, put, reserve, approve, solve, check, bin }
}

export const reservedPlan = repeatFixture(prepareReserved, ({ repo, remote, store, gh, bin }) => [
  repo,
  remote,
  store,
  gh.bin,
  bin,
])

/** A build that one rule sent back as many times as it may. */
export async function spent(limit = '4') {
  const f = await reservedPlan()
  await f.reserve()
  await f.approve()
  await f.wl(['build', 'start', SLUG, '--limit', limit], { own: false })
  f.solve(SOLUTIONS.pairs)
  expect((await f.check()).out).toContain('Nobody can show you the command or its data.')
  f.solve(`${SOLUTIONS.pairs}// again\n`)
  const last = await f.check()
  expect(last.out).toContain('the person decides now')
  return f
}
