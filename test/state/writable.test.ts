// A folder that wl cannot write to is told to the person, with nothing done by halves.
import { chmodSync, existsSync, mkdirSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { ADAPTERS } from '../../adapters/index.js'
import { run } from '../../src/cli/run.js'
import { EXIT } from '../../src/shared/errors.js'
import { git } from '../../src/shared/git.js'
import { writeRefusal } from '../../src/state/writable.js'
import { isolatedClientEnv, memoryIo } from '../helpers/io.js'
import { tempDir, tempRepo } from '../helpers/temp.js'

const env = { HOME: '/home/alex', WHOLELOOP_HOME: '/data/store', WHOLELOOP_PROJECTS: '/data/work' }
const failure = (code: string, path?: string) => Object.assign(new Error(code), { code, path })

describe('what a failed write says', () => {
  it.each<[string, string, string | undefined, RegExp, RegExp]>([
    [
      'no permission',
      'EACCES',
      '/data/store/runs/a',
      /its records in \/data\/store\.$/,
      /_HOME to/,
    ],
    ['a sandbox', 'EPERM', '/data/store', /its records in \/data\/store\.$/, /make the folder/],
    [
      'a read-only disk',
      'EROFS',
      '/data/store/runs',
      /because it is read-only/,
      /^set WHOLELOOP_H/,
    ],
    [
      'a full disk',
      'ENOSPC',
      '/data/store/runs',
      /no space left on the disk of/,
      /^free some space/,
    ],
    ['a full disk without a path', 'ENOSPC', undefined, /no space left on the disk,/, /^free some/],
    ['specs', 'EACCES', '/data/work/app', /specs and worktrees in \/data\/work/, /_PROJECTS to/],
    ['read-only specs', 'EROFS', '/data/work/app', /read-only/, /^set WHOLELOOP_PROJECTS/],
    ['full specs', 'EDQUOT', '/data/work/app', /cannot write specs and worktrees/, /^free some/],
  ])('%s', (_name, code, path, message, next) => {
    const refusal = writeRefusal(failure(code, path), env)
    expect(refusal?.code).toBe(EXIT.refused)
    expect(refusal?.message).toMatch(message)
    expect(refusal?.next).toMatch(next)
  })

  it.each([
    ['EACCES', '/data/other/file'],
    ['EACCES', '/data/store-old/file'],
    ['EACCES', undefined],
    ['ENOENT', '/data/store/runs/a'],
  ])('leaves %s at %s as it is', (code, path) => {
    expect(writeRefusal(failure(code, path), env)).toBeNull()
  })
})

describe('a folder without permission', () => {
  let locked = ''
  afterEach(() => chmodSync(locked, 0o755))
  const fixture = () => {
    const repo = tempRepo({ 'a.txt': 'a\n' })
    locked = join(tempDir(), 'locked')
    mkdirSync(locked)
    chmodSync(locked, 0o555)
    const io = (more: NodeJS.ProcessEnv = {}) =>
      memoryIo(repo, {
        ...isolatedClientEnv(),
        WHOLELOOP_HOME: join(locked, 'store'),
        WHOLELOOP_WORKSPACE: 'repository',
        ...more,
      })
    return { repo, io }
  }

  // The tests can run as an administrator, for whom no folder is locked.
  it.skipIf(process.getuid?.() === 0).each([
    ['starts work', ['plan', 'start', 'add-dates', 'Add dates']],
    ['continues it', ['build', 'start', 'add-dates']],
    ['has a policy', ['policy', 'grant', '--without-walls', '--until', 'draft']],
  ])('refuses a command that %s, and leaves nothing behind', async (_name, args) => {
    const { repo, io } = fixture()
    const plain = io()
    expect(await run(args, plain)).toBe(EXIT.refused)
    expect(plain.stderr.join('\n')).toBe(
      `wl cannot write its records in ${join(locked, 'store')}.\nNext: make the folder writable, or set WHOLELOOP_HOME to another one.`,
    )
    expect(existsSync(join(repo, '.wholeloop'))).toBe(false)
    expect(git(repo, ['branch', '--list']).trim().split('\n')).toHaveLength(1)
    expect(readdirSync(locked)).toEqual([])

    const json = io()
    expect(await run([...args, '--json'], json)).toBe(EXIT.refused)
    expect(JSON.parse(json.stdout.join(''))).toMatchObject({
      schema: 'wholeloop/error@1',
      code: EXIT.refused,
      message: expect.stringContaining('wl cannot write its records'),
    })
  })

  it.skipIf(process.getuid?.() === 0)('is told by wl doctor in the same words', async () => {
    const { io } = fixture()
    const doctor = io()
    await run(['doctor'], doctor)
    expect(doctor.stdout.join('\n').replace(/\s+/g, ' ')).toContain(
      `wl cannot write its records in ${join(locked, 'store')}. Next: make the folder writable, or set WHOLELOOP_HOME to another one.`,
    )
  })

  it.skipIf(process.getuid?.() === 0).each(Object.values(ADAPTERS).map((one) => [one.id, one]))(
    'says how %s lets wl work',
    async (_id, adapter) => {
      const { io } = fixture()
      const [variable = ''] = adapter.environment.sessionVariables
      const inside = io({ [variable]: 'talk' })
      await run(['plan', 'start', 'add-dates', 'Add dates'], inside)
      const next = inside.stderr.join('\n').split('Next: ')[1]
      const words = 'make the folder writable, or set WHOLELOOP_HOME to another one.'
      expect(next).toBe(adapter.sandboxNote ? `${words} ${adapter.sandboxNote}` : words)
    },
  )
})

it('prints an unexpected failure as one object too', async () => {
  const io = memoryIo(tempRepo({ 'a.txt': 'a\n' }))
  Object.assign(io.env, { HOME: undefined, USERPROFILE: undefined })
  expect(await run(['cost', '--json'], io)).toBe(EXIT.unexpected)
  expect(JSON.parse(io.stdout.join(''))).toMatchObject({
    schema: 'wholeloop/error@1',
    code: EXIT.unexpected,
    message: expect.stringContaining('Unexpected failure: '),
  })
})
