// What passed is what every check of the attempt saw, whoever writes while they run (#703).
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { workingTree } from '../../src/build/tree.js'
import { appendEvent } from '../../src/state/store.js'
import { eventually } from '../helpers/crash.js'
import { SLUG } from '../helpers/flow.js'
import { building } from './exact-fixture.js'

const words = { name: 'words', command: 'grep -q one words.txt' }
/** Says that it runs, and ends only when the test lets it. */
const slow = {
  name: 'slow',
  command:
    'if test -e "$CASE/hold"; then touch "$CASE/runs"; while test -e "$CASE/hold"; do sleep 0.05; done; fi',
}
/** Writes in the change what it does not write in the base, as a tool with something to correct does. */
const writes = (name: string, script: string) => ({
  name,
  command: `if grep -q two words.txt; then ${script}; fi`,
})
const stamp = writes('stamp', 'echo x >> stamp.txt')

describe.concurrent('a file that is saved while the checks run', () => {
  it.each([
    ['in the checkout', 'off'],
    ['in a worktree', 'on'],
  ])('makes them run again %s, and what no longer works is not committed', async (_, worktrees) => {
    const f = await building({ checks: [words, slow], config: { worktrees } })
    f.write('words.txt', 'one two\n')
    writeFileSync(join(f.folder, 'hold'), '')
    const checking = f.check()
    await eventually(() => existsSync(join(f.folder, 'runs')))
    f.write('words.txt', 'two\n')
    rmSync(join(f.folder, 'hold'))
    const { code, out } = await checking
    expect(code, out).toBe(1)
    expect(out).toContain('words.txt changed while the checks ran, so they run again.')
    // Only the last round says a result.
    expect(out.match(/^(PASS|FAIL)/gm)).toEqual(['FAIL'])
    expect(f.recorded()).toMatchObject([{ attempt: 1, passed: false, tree: workingTree(f.work) }])
    expect(f.recorded()[0]?.after).toBeUndefined()
    expect((await f.commit()).code).toBe(3)
    f.write('words.txt', 'one two\n')
    expect((await f.check()).code).toBe(0)
    expect((await f.commit()).code).toBe(0)
    expect(f.committed('words.txt')).toBe('one two')
  })
})

describe.concurrent('a check that writes', () => {
  it('fails the attempt when it breaks what an earlier one proved', async () => {
    const f = await building({ checks: [words, writes('tidy', 'echo two > words.txt')] })
    f.write('words.txt', 'one two\n')
    const { code, out } = await f.check()
    expect(code, out).toBe(1)
    expect(out).toContain('✗ words')
    expect(f.state()).toMatchObject({ attempts: 1, lastCheck: { passed: false } })
    expect((await f.commit()).code).toBe(3)
  })

  it('passes in one attempt when it only corrects the style, with the files of the last round', async () => {
    // The criterion holds only after the correction, so it speaks of the files that are committed.
    const f = await building({
      checks: [words, writes('style', 'printf "one\\ntwo\\n" > words.txt')],
      criterion: 'command "grep -qx two words.txt"',
    })
    f.write('words.txt', 'one two\n')
    const { code, out } = await f.check()
    expect(code, out).toBe(0)
    expect(f.recorded()).toMatchObject([
      { attempt: 1, tree: workingTree(f.work), criteria: [{ status: 'passed' }] },
    ])
    expect((await f.wl('build', 'finish', SLUG)).code).toBe(0)
    expect((await f.commit()).code).toBe(0)
    expect(f.committed('words.txt')).toBe('one\ntwo')
  })

  it('shows the last round to the reserved checks, and blames nobody for the first one', async () => {
    const f = await building({
      checks: [words, writes('style', 'printf "one\\ntwo\\n" > words.txt')],
      reserved: 'grep -qx two words.txt',
    })
    f.write('words.txt', 'one two\n')
    const { code, out } = await f.check()
    expect(code, out).toBe(0)
    expect(f.recorded()).toMatchObject([{ reserved: { count: 1, failed: [] } }])
  })

  it('has no result when its files change every time, and uses no attempt', async () => {
    const f = await building({ checks: [words, stamp] })
    f.write('words.txt', 'one two\n')
    const { code, out } = await f.check()
    expect(code, out).toBe(1)
    expect(out).toContain(
      'stamp.txt changed again while the checks ran, so nothing says that these files passed.',
    )
    expect(out).toContain('No attempt was used.')
    expect(out).toContain('wl config set rewritten-files "stamp.txt"')
    expect(out).not.toMatch(/^PASS/m)
    expect(f.state()).toMatchObject({ attempts: 0, lastCheck: null, unsettled: ['stamp.txt'] })
    expect(await f.ready('status')).toContain('stamp.txt changed again')
    expect(await f.ready('log', SLUG)).toContain('stamp.txt changed again')
    expect((await f.commit()).code).toBe(3)
    const json = JSON.parse((await f.wl('check', '--for', SLUG, '--json')).out)
    expect(json).toMatchObject({ passed: false, unsettled: ['stamp.txt'] })
  })

  it('passes with those files in rewritten-files, which are in the commit and named', async () => {
    const f = await building({
      checks: [words, stamp],
      config: { 'rewritten-files': 'reports/**,stamp.txt' },
    })
    f.write('words.txt', 'one two\n')
    const { code, out } = await f.check()
    expect(code, out).toBe(0)
    const line = 'The checks write stamp.txt again each time'
    expect(out).toContain(line)
    expect(out).not.toContain('run again')
    expect(f.recorded()).toMatchObject([{ rewrites: ['stamp.txt'], after: workingTree(f.work) }])
    expect(await f.ready('build', 'finish', SLUG)).toContain(line)
    expect((await f.commit()).code).toBe(0)
    expect(f.committed('stamp.txt')).toBe('x')
  })

  it('counts an attempt that fails, also when its files change every time', async () => {
    const f = await building({ checks: [words, stamp] })
    f.write('words.txt', 'two\n')
    expect((await f.check()).code).toBe(1)
    expect(f.state()).toMatchObject({ attempts: 1, lastCheck: { passed: false } })
    expect(f.state().unsettled).toBeUndefined()
  })

  it('says it when the change itself decides which files do not count', async () => {
    const f = await building({ checks: [words, stamp] })
    f.write('words.txt', 'one two\n')
    const settings = JSON.parse(readFileSync(join(f.work, '.wholeloop/config.json'), 'utf8'))
    f.write(
      '.wholeloop/config.json',
      JSON.stringify({ ...settings, 'rewritten-files': 'stamp.txt' }),
    )
    const { out } = await f.check()
    expect(out).toContain('rewritten-files has another value')
  })
})

describe.concurrent('a check that an earlier version recorded', () => {
  const old = async (after = true) => {
    const f = await building({ checks: [words] })
    const before = workingTree(f.work)
    f.write('words.txt', 'one two\n')
    const now = workingTree(f.work)
    appendEvent(f.store, f.state().id, f.repo, {
      ...{ type: 'check.recorded', attempt: 2, passed: true, tree: after ? before : now },
      ...(after ? { after: now } : {}),
      checks: [{ name: 'words', passed: true }],
    })
    return f
  }

  it('is asked for once more without an attempt when its files had changed', async () => {
    const f = await old()
    const finish = await f.wl('build', 'finish', SLUG)
    expect(finish.code).toBe(1)
    expect(finish.out).toContain('It uses no attempt.')
    expect((await f.commit()).code).toBe(3)
    expect((await f.check()).code).toBe(0)
    expect(f.state()).toMatchObject({ attempts: 2, history: [{ attempt: 2, passed: true }] })
    expect((await f.commit()).code).toBe(0)
  })

  it('takes an attempt when the change is another one now', async () => {
    const f = await old()
    f.write('words.txt', 'one two three\n')
    expect((await f.check()).code).toBe(0)
    expect(f.state().attempts).toBe(3)
  })

  it('still counts when nothing had changed', async () => {
    const f = await old(false)
    expect((await f.commit()).code).toBe(0)
  })
})
