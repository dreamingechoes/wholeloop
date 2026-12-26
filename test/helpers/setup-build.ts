// Builds dist/wl.mjs once before the suite, so tests that run the real binary never see a stale one.
import { execFileSync, fork } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import type { TestProject } from 'vitest/node'
import { LOGIN, writeExecutable } from '../../measure/smoke/executable.js'
import { missingFromEnvironment } from '../../scripts/test-environment.mjs'

export default async function setup({ config }: TestProject): Promise<() => void> {
  const missing = await missingFromEnvironment()
  if (missing) throw new Error(missing.join('\n'))
  // The gate already built this tree; direct Vitest runs still build their own CLI.
  if (!process.env.WHOLELOOP_TEST_CLI_BUILT)
    execFileSync(process.execPath, ['scripts/build.mjs'], { stdio: 'inherit' })
  // Every temporary folder of the run lives in one place, so nothing stays behind when a worker is
  // stopped before its cleanup or a fixture keeps its folder for a person to read.
  const { TMPDIR } = process.env
  const temporary = mkdtempSync(join(tmpdir(), 'wl-tests-'))
  process.env.TMPDIR = temporary
  const seeds = join(temporary, 'seeds')
  mkdirSync(seeds)
  process.env.WHOLELOOP_TEST_REPO_SEEDS = seeds
  const commands = join(temporary, 'commands')
  mkdirSync(commands)
  process.env.WHOLELOOP_TEST_COMMANDS = commands
  writeExecutable(
    join(commands, 'node'),
    readFileSync('test/fixtures/node-once.sh', 'utf8').replace('__NODE__', process.execPath),
  )
  // The gate can run inside a client, and a case that says nothing about it is of a person at their
  // terminal (#704). Everything else that ps can say stays real.
  const person = join(temporary, 'person')
  mkdirSync(person)
  writeExecutable(join(person, 'ps'), LOGIN)
  const { PATH } = process.env
  process.env.PATH = [person, PATH].join(delimiter)
  // Its Git commands need what the tests set for theirs.
  const host = fork('measure/smoke/gh-server.mjs', { env: { ...process.env, ...config.env } })
  // Waiting only for its message would never end when it does not start, and the runner then leaves
  // with 0 and no test.
  const [port] = await Promise.race([
    once(host, 'message'),
    once(host, 'exit').then(([code]) => {
      throw new Error(`The fixture host of the tests did not start (exit ${code}).`)
    }),
  ])
  process.env.WHOLELOOP_TEST_HOST_PORT = String(port)
  return () => {
    host.disconnect()
    delete process.env.WHOLELOOP_TEST_HOST_PORT
    if (PATH !== undefined) process.env.PATH = PATH
    delete process.env.WHOLELOOP_TEST_REPO_SEEDS
    delete process.env.WHOLELOOP_TEST_COMMANDS
    if (TMPDIR === undefined) delete process.env.TMPDIR
    else process.env.TMPDIR = TMPDIR
    rmSync(temporary, { recursive: true, force: true })
  }
}
