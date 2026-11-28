// Builds dist/wl.mjs once before the suite, so tests that run the real binary never see a stale one.
import { execFileSync } from 'node:child_process'

export default function setup(): void {
  execFileSync(process.execPath, ['scripts/build.mjs'], { stdio: 'inherit' })
}
