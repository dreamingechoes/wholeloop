// Builds dist/wl.mjs once before the suite, so tests that run the real binary never see a stale one.
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { writeExecutable } from '../../measure/smoke/executable.js'

export default function setup(): () => void {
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
  return () => {
    delete process.env.WHOLELOOP_TEST_REPO_SEEDS
    delete process.env.WHOLELOOP_TEST_COMMANDS
    if (TMPDIR === undefined) delete process.env.TMPDIR
    else process.env.TMPDIR = TMPDIR
    rmSync(temporary, { recursive: true, force: true })
  }
}
