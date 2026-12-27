// The binary starts sooner with the compiled code that Node keeps, and says the same without it (#720).
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { beforeEach, expect, it } from 'vitest'
import { compiledRoot } from '../../src/state/location.js'
import { VERSION } from '../../src/version.js'
import { tempDir } from '../helpers/temp.js'

let env: NodeJS.ProcessEnv
beforeEach(() => {
  env = { PATH: process.env.PATH, HOME: tempDir() }
})

const version = (of = env) => {
  const { status, stdout, stderr } = spawnSync(
    process.execPath,
    [resolve('dist/wl.mjs'), '--version'],
    { env: of, encoding: 'utf8' },
  )
  return { status, stdout, stderr }
}
const EXPECTED = { status: 0, stdout: `${VERSION}\n`, stderr: '' }

it('keeps its compiled code in the folder of the person, and uses it', () => {
  expect(version()).toEqual(EXPECTED)
  expect(readdirSync(compiledRoot(env))).not.toEqual([])
  expect(version()).toEqual(EXPECTED)
})

it('says the same when the code cannot be kept', () => {
  mkdirSync(dirname(compiledRoot(env)), { recursive: true })
  // A file in its place refuses every write, also to the root of a container.
  writeFileSync(compiledRoot(env), '')
  expect(version()).toEqual(EXPECTED)
})

it('keeps nothing for a tour, which promises to leave nothing', () => {
  const tour = spawnSync(process.execPath, [resolve('dist/wl.mjs'), 'tour', '--help'], { env })
  expect(tour.status).toBe(0)
  expect(readdirSync(env.HOME ?? '')).toEqual([])
})

it('says the same without a home', () => {
  expect(version({ PATH: env.PATH })).toEqual(EXPECTED)
})

it('uses the place that the person chose for it on Linux', () => {
  expect(compiledRoot({ HOME: '/home/ada' }, 'linux')).toBe('/home/ada/.cache/wholeloop')
  expect(compiledRoot({ HOME: '/home/ada', XDG_CACHE_HOME: '/fast' }, 'linux')).toBe(
    '/fast/wholeloop',
  )
  expect(existsSync('/home/ada/.cache/wholeloop')).toBe(false)
})
