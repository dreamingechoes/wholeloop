// Taking a merge back is several steps outside, and wl can end after any of them (#705). The next pass
// looks at what is there, so that it happens once.
import { once } from 'node:events'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect } from 'vitest'
import { writeExecutable } from '../../measure/smoke/executable.js'
import { controller } from '../helpers/crash.js'
import { broken } from './merge-fixture.js'
import { hooked } from './outside-fixture.js'

const NOW = ['factory', '--client', 'opencode', '--json']
/** Right before or after a call of the host, or right after the push. */
export type Moment = ['before' | 'after', string] | 'push'

export async function takenBackOnce(moment: Moment) {
  const f = await broken('success', '--revert')
  const host = hooked(f)
  const kill = `kill -9 "$(cat '${host.pid}')"`
  const pushed = join(f.project, '..', 'pushed')
  if (moment === 'push') {
    const hooks = join(f.git('remote', 'get-url', 'origin'), 'hooks')
    mkdirSync(hooks, { recursive: true })
    writeExecutable(
      join(hooks, 'post-receive'),
      `#!/bin/sh\n[ -e '${pushed}' ] || { : > '${pushed}'; ${kill}; }\n`,
    )
  } else host.when(...moment, moment[0] === 'before' ? `${kill}; exit 1` : kill)
  const ended = () => (moment === 'push' ? existsSync(pushed) : host.happened())
  let killed = 0
  for (let pass = 0; pass < 8 && !f.run().policyMerge?.revert?.commit; pass += 1) {
    const child = controller(NOW, f.project, f.env)
    writeFileSync(host.pid, String(child.pid))
    const [, signal] = await once(child, 'exit')
    if (signal === 'SIGKILL') killed += 1
  }
  expect([killed, ended()]).toEqual([1, true])
  const { policyMerge: merge, slug } = f.run()
  expect(merge?.revert?.commit).toBeTruthy()
  // One merge of the change, and one that takes it back.
  expect(f.asked().map((line) => line.split(' ')[0])).toEqual([
    ...[String(merge?.number), String(merge?.revert?.number)],
  ])
  expect(host.calls().filter((call) => call.startsWith('pr create'))).toHaveLength(
    // The one that never reached the host was asked for again.
    moment[0] === 'before' && moment[1] === 'pr create' ? 2 : 1,
  )
  f.git('fetch', '--quiet', 'origin')
  expect(
    f.git('log', '--first-parent', '--format=%s', `${merge?.commit}..origin/main`).split('\n'),
  ).toHaveLength(1)
  expect(f.git('rev-parse', 'origin/main^{tree}')).toBe(f.git('rev-parse', `${merge?.base}^{tree}`))
  expect(f.types().filter((type) => type === 'policy.reverted')).toHaveLength(1)
  expect(f.git('ls-remote', 'origin', 'refs/heads/wl/revert-*').split('\n')).toHaveLength(1)
  expect(slug).toBeTruthy()
}
