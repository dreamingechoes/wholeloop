// A policy has walls for its turns, or the person said that it goes without them (#790).
import { readFileSync, writeFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { configureFactory, QUEUE } from '../../measure/smoke/factory.js'
import { run as cli } from '../../src/cli/run.js'
import { storedPolicy } from '../../src/policy/policy.js'
import { listRuns } from '../../src/state/runs.js'
import { repositoryStatePath } from '../../src/state/store.js'
import { memoryIo } from '../helpers/io.js'
import { watchFixture } from './watch-fixture.js'

const FACTORY = ['factory', '--client', 'opencode']
const GRANT = ['policy', 'grant', '--points', 'spec', '--until', 'planned']

it('gives no policy without walls until the person says it, and then says it everywhere', async () => {
  const f = watchFixture()
  await configureFactory(f, QUEUE.slice(0, 1))
  const refused = async (...args: string[]) => {
    const io = memoryIo(f.project, f.env)
    return [await cli(args, io), io.stderr.join('\n')]
  }
  expect(await refused(...GRANT)).toEqual([
    3,
    expect.stringContaining('no environment is connected'),
  ])
  expect(storedPolicy(f.store, f.project)).toBeNull()
  expect(await refused(...GRANT, '--isolated', '--without-walls')).toEqual([
    2,
    expect.stringContaining('and not both'),
  ])
  await f.scripted(...GRANT, '--without-walls')
  expect(storedPolicy(f.store, f.project)).toMatchObject({ withoutWalls: true })
  for (const args of [['policy', 'show'], ['status']])
    expect(await f.scripted(...args), args.join(' ')).toContain('without walls')
})

it('takes nothing new with a policy from before, keeps what is open and says it once', async () => {
  const f = watchFixture()
  const queue = await configureFactory(f, QUEUE.slice(0, 1))
  await f.notifier()
  await f.scripted(...GRANT, '--without-walls')
  await f.command([...FACTORY, '--json'])
  const taken = () => listRuns(f.store, { repo: f.project }).map(({ slug, phase }) => [slug, phase])
  const before = taken()
  expect(before).toHaveLength(1)
  // As 0.1.0 wrote it, which asked nobody for walls.
  const file = repositoryStatePath(f.store, 'policy', f.project)
  const { withoutWalls, ...earlier } = JSON.parse(readFileSync(file, 'utf8'))
  expect(withoutWalls).toBe(true)
  const text = `${JSON.stringify(earlier)}\n`
  writeFileSync(file, text)
  writeFileSync(queue, JSON.stringify(QUEUE.slice(0, 2)))
  await f.command([...FACTORY, '--json'])
  await f.command([...FACTORY, '--json'])
  expect(taken()).toEqual(before)
  const told = f
    .sent()
    .filter((one) => one.WHOLELOOP_NOTIFY_TEXT?.includes('before a policy needed walls'))
  expect(told).toHaveLength(1)
  // Nobody makes it larger, nor answers for the person.
  expect(readFileSync(file, 'utf8')).toBe(text)
  await f.scripted(...GRANT, '--without-walls')
  await f.command([...FACTORY, '--json'])
  expect(taken()).toHaveLength(2)
})
