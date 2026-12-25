// The fixtures' own Node may answer from an earlier run only when Node would say the same again.
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { writeExecutable } from '../../measure/smoke/executable.js'
import { tempDir } from '../helpers/temp.js'

const TEST = `const { test } = require('node:test')
const assert = require('node:assert/strict')
test('trims', () => assert.equal(require('./titles.js')(' a '), 'a'))
`
const GOOD = 'module.exports = (value) => value.trim()\n'

/** A checkout, and a Node that notes each time it is really started. */
function project() {
  const root = tempDir()
  const seen = tempDir()
  const bin = tempDir()
  const started = join(bin, 'started')
  const real = join(bin, 'real')
  writeExecutable(real, `#!/bin/sh\necho run >> '${started}'\nexec '${process.execPath}' "$@"\n`)
  const node = join(bin, 'node')
  writeExecutable(
    node,
    readFileSync('test/fixtures/node-once.sh', 'utf8').replace('__NODE__', real),
  )
  const write = (code: string, tests = TEST) => {
    writeFileSync(join(root, 'titles.js'), code)
    writeFileSync(join(root, 'titles.test.js'), tests)
  }
  const call = (args = ['titles.test.js'], env: NodeJS.ProcessEnv = {}) => {
    const { status, stdout, stderr } = spawnSync(node, args, {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, NODE_OPTIONS: '', WHOLELOOP_TEST_REPO_SEEDS: seen, ...env },
    })
    return { status, stdout, stderr }
  }
  const runs = () =>
    existsSync(started) ? readFileSync(started, 'utf8').split('\n').length - 1 : 0
  return { root, seen, write, call, runs }
}

it('runs the same two files once, and repeats what Node said', () => {
  const { write, call, runs, seen } = project()
  write(GOOD)
  const first = call()
  expect(first).toMatchObject({ status: 0, stdout: expect.stringContaining('pass 1') })
  expect(call()).toEqual(first)
  expect(runs()).toBe(1)
  // Nothing half written stays behind.
  expect(readdirSync(seen)).toEqual(['node-once'])
})

it('runs a changed file again, so a failure is always a real one', () => {
  const { write, call, runs } = project()
  write(GOOD)
  expect(call().status).toBe(0)
  write('module.exports = (value) => value\n')
  expect(call()).toMatchObject({ status: 1, stdout: expect.stringContaining('fail 1') })
  write(GOOD, TEST.replace("'a')", "'b')"))
  expect(call().status).toBe(1)
  expect(runs()).toBe(3)
})

it.each<[string, (made: ReturnType<typeof project>) => () => unknown]>([
  [
    'a file that reads something else',
    ({ write, call }) => {
      write(`require('node:fs')\n${GOOD}`)
      return call
    },
  ],
  [
    'a file that asks for the time',
    ({ write, call }) => {
      write(`${GOOD}Date.now()\n`)
      return call
    },
  ],
  [
    'a package that changes how the files are read',
    ({ root, write, call }) => {
      write(GOOD)
      writeFileSync(join(root, 'package.json'), '{ "type": "commonjs" }\n')
      return call
    },
  ],
  [
    'other arguments',
    ({ write, call }) => {
      write(GOOD)
      return () => call(['--test', 'titles.test.js'])
    },
  ],
  [
    'options for Node',
    ({ write, call }) => {
      write(GOOD)
      return () => call(undefined, { NODE_OPTIONS: '--no-warnings' })
    },
  ],
])('starts Node every time for %s', (_name, prepare) => {
  const made = project()
  const call = prepare(made)
  call()
  call()
  expect(made.runs()).toBe(2)
})
