// Builds dist/wl.mjs once before the suite, so tests that run the real binary never see a stale one.
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export default function setup(): () => void {
  // The gate already built this tree; direct Vitest runs still build their own CLI.
  if (!process.env.WL_TEST_CLI_BUILT)
    execFileSync(process.execPath, ['scripts/build.mjs'], { stdio: 'inherit' })
  // Every temporary folder of the run lives in one place, so nothing stays behind when a worker is
  // stopped before its cleanup or a fixture keeps its folder for a person to read.
  const { TMPDIR } = process.env
  const temporary = mkdtempSync(join(tmpdir(), 'wl-tests-'))
  process.env.TMPDIR = temporary
  const seeds = join(temporary, 'seeds')
  mkdirSync(seeds)
  process.env.WL_TEST_REPO_SEEDS = seeds
  return () => {
    delete process.env.WL_TEST_REPO_SEEDS
    if (TMPDIR === undefined) delete process.env.TMPDIR
    else process.env.TMPDIR = TMPDIR
    rmSync(temporary, { recursive: true, force: true })
  }
}
