// Points git at the versioned hooks so a fresh clone runs the gate before every push.
// Skipped outside a git checkout, for example when the package is installed from npm.
import { spawnSync } from 'node:child_process'

const inside = spawnSync('git', ['rev-parse', '--is-inside-work-tree'], { encoding: 'utf8' })
if (inside.status === 0 && inside.stdout.trim() === 'true') {
  spawnSync('git', ['config', 'core.hooksPath', '.githooks'], { stdio: 'inherit' })
}
