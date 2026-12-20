// Builds dist/wl.mjs once before the suite, so tests that run the real binary never see a stale one.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export default function setup(): () => void {
  // The gate already built this tree; direct Vitest runs still build their own CLI.
  if (!process.env.WL_TEST_CLI_BUILT)
    execFileSync(process.execPath, ['scripts/build.mjs'], { stdio: 'inherit' })
  const seeds = mkdtempSync(join(tmpdir(), 'wl-repo-seeds-'))
  process.env.WL_TEST_REPO_SEEDS = seeds
  return () => {
    delete process.env.WL_TEST_REPO_SEEDS
    rmSync(seeds, { recursive: true, force: true })
  }
}
