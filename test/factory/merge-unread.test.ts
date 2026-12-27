// What wl cannot read is never taken for nothing: the rules of a branch, and whether a merge was told (#705).
import { once } from 'node:events'
import { writeFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { controller } from '../helpers/crash.js'
import { merging } from './merge-fixture.js'
import { hooked } from './outside-fixture.js'

const NOW = ['factory', '--client', 'opencode', '--json']
const notesOf = ({ factory }: { factory: { notes?: string[] } }) => (factory.notes ?? []).join('\n')

it.concurrent.each(['HTTP 502: Bad Gateway', 'Not Found (HTTP 404)'])(
  'neither grants nor merges when the rules of the branch cannot be read: %s',
  async (unread) => {
    const f = await merging()
    await f.pass()
    f.host({ merging: { unread } })
    expect(notesOf(await f.pass())).toContain('The rules of main could not be read')
    expect(f.asked()).toEqual([])
    await expect(f.grant()).rejects.toThrow(`The rules of main could not be read: gh: ${unread}`)
    f.host({ merging: {} })
    await f.pass()
    expect(f.asked()).toHaveLength(1)
  },
)

it.concurrent('takes a plan that has no rules for a branch without any', async () => {
  const f = await merging()
  await f.pass()
  const unread =
    'Upgrade to GitHub Pro or make this repository public to enable this feature. (HTTP 403)'
  f.host({ merging: { unread } })
  await f.pass()
  await f.pass()
  expect(f.asked()).toHaveLength(1)
})

it.concurrent.each([
  ['before', 0],
  ['after', 1],
] as const)('tells a merge in one comment when wl ends right %s it', async (moment, written) => {
  const f = await merging()
  f.host({ merging: { shows: true } })
  await f.pass()
  const host = hooked(f)
  const kill = `kill -9 "$(cat '${host.pid}')"`
  // Before it, the call never reaches the host.
  host.when(moment, 'pr comment', moment === 'before' ? `${kill}; exit 1` : kill)
  const child = controller(NOW, f.project, f.env)
  writeFileSync(host.pid, String(child.pid))
  expect((await once(child, 'exit'))[1]).toBe('SIGKILL')
  const told = () => f.comments().split('Merged into main by the policy').length - 1
  expect([f.run().policyMerge?.commit, told()]).toEqual([undefined, written])
  await f.pass()
  await f.pass()
  expect(f.run().policyMerge?.commit).toBeTruthy()
  expect(told()).toBe(1)
})
