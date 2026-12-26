// A machine that forbids what the tests need gets the reason, and never a pass without tests (#666).
import { execFile } from 'node:child_process'
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { delimiter, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { expect, it } from 'vitest'
import { writeExecutable } from '../../measure/smoke/executable.js'
import { tempDir } from '../helpers/temp.js'

const NEXT = 'Allow them, or run it outside the sandbox.'
const PORTS = '  local ports   127.0.0.1 cannot be opened (EPERM)'
const PS = '  processes     ps cannot be used (it ended with 71)'

/** Node code that refuses every port, as a sandbox does, in the processes that `where` chooses. */
function withoutPorts(where = 'true') {
  const file = join(tempDir(), 'no-ports.mjs')
  writeFileSync(
    file,
    `import { Server } from 'node:net'
if (${where})
  Server.prototype.listen = function () {
    const error = Object.assign(new Error('listen EPERM: operation not permitted'), { code: 'EPERM' })
    process.nextTick(() => this.emit('error', error))
    return this
  }
`,
  )
  return pathToFileURL(file).href
}

function withoutPs() {
  const bin = tempDir()
  writeExecutable(join(bin, 'ps'), '#!/bin/sh\nexit 71\n')
  return bin
}

const node = (args: string[], cwd: string, env: NodeJS.ProcessEnv) =>
  new Promise<{ code: number; text: string }>((done) => {
    execFile(process.execPath, args, { cwd, env, encoding: 'utf8' }, (error, out, err) =>
      done({ code: error ? Number(error.code) : 0, text: `${out}${err}` }),
    )
  })

it.concurrent.each([
  ['ports', true, false, [PORTS]],
  ['ps', false, true, [PS]],
  ['both', true, true, [PORTS, PS]],
])('ends the gate before any step without %s', async (_name, ports, ps, lines) => {
  const repo = tempDir()
  mkdirSync(join(repo, 'scripts'))
  for (const name of ['check.mjs', 'test-budget.mjs', 'test-environment.mjs'])
    copyFileSync(join('scripts', name), join(repo, 'scripts', name))
  const { code, text } = await node(
    [...(ports ? ['--import', withoutPorts()] : []), 'scripts/check.mjs'],
    repo,
    {
      ...process.env,
      ...(ps ? { PATH: [withoutPs(), process.env.PATH].join(delimiter) } : {}),
    },
  )
  // Nothing else is there, so a step that started would have said so.
  expect(text.trim().split('\n')).toEqual([
    'This environment cannot run the tests:',
    ...lines,
    NEXT,
    'CHECK FAIL (environment)',
  ])
  expect(code).toBe(1)
})

it.concurrent.each([
  ['the machine opens no port', 'true', PORTS],
  [
    'its host does not start',
    "process.argv[1]?.endsWith('gh-server.mjs')",
    'The fixture host of the tests did not start (exit 1).',
  ],
])('ends a run of the tests with an error when %s', async (_name, where, reason) => {
  const { code, text } = await node(
    [
      resolve('node_modules/vitest/vitest.mjs'),
      ...['run', 'test/shared/text.test.ts', '--maxWorkers', '1'],
    ],
    process.cwd(),
    {
      ...process.env,
      WHOLELOOP_TEST_CLI_BUILT: '1',
      NODE_OPTIONS: `--import ${withoutPorts(where)}`,
    },
  )
  expect(text).toContain(reason)
  expect(code).toBe(1)
})
