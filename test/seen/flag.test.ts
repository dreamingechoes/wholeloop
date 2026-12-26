// What was seen of a flag after its command: what it says is what counts, and not how it ended (#690).
import { once } from 'node:events'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { appendEvent } from '../../src/state/store.js'
import { controller } from '../helpers/crash.js'
import { SLUG } from '../helpers/flow.js'
import { call, decide, fixture } from '../rollout/fixture.js'
import { CHANGE, followed } from '../rollout/policy-fixture.js'

const prepared = followed()
async function project(change = CHANGE) {
  const f = await prepared()
  const bind = async (command: string) => {
    await f.bind('flag.checkout', 'cat "$EXPOSURE_FILE"', '--change', command)
    await f.grant()
  }
  await bind(change)
  return {
    ...{ ...f, change: bind },
    seen: () => f.run().seen?.find(({ action }) => action === 'flag'),
    log: async () => (await f.invoke(['log', SLUG])).out,
  }
}

it('says that the flag was seen at each step', async () => {
  const f = await project()
  await f.pass()
  expect(f.seen()).toMatchObject({ result: 'seen', asked: '10%', where: 'in the flag' })
  await f.pass(30)
  expect(f.seen()).toMatchObject({ result: 'seen', asked: '50%' })
  expect(await f.log()).toMatch(/ · Seen in the flag$/m)
})

it('tells once of a command that ends well and leaves the flag where it was', async () => {
  const f = await project()
  await f.pass()
  await f.change('echo "{flag} {percent}" >> "$TEMPLATE_RAN"')
  const report = await f.pass(30)
  await f.pass(30)
  expect(f.seen()).toMatchObject({ result: 'different', asked: '50%', found: 'it is at 10%' })
  expect(f.asked()).toEqual(['checkout 10', 'checkout 50'])
  expect(f.told().filter((line) => line.includes('the flag says 10%'))).toHaveLength(1)
  // Nothing pauses the factory, so the rest of the queue goes on.
  expect(report.factory.watch?.paused ?? report.factory.paused).toBeUndefined()
  expect((await f.invoke(['policy', 'report'])).out).toMatch(
    /^Not as it was asked:\n- .+: Its flag was taken to 50%\. Seen in the flag: it is at 10%\./,
  )
  // The person corrected the command, and says that it can go on.
  await f.change(CHANGE)
  await f.start()
  await f.pass(30)
  expect(f.seen()).toMatchObject({ result: 'seen', asked: '50%' })
})

it.each([
  ['50%', 'seen', undefined],
  ['10%', 'different', 'it is at 10%'],
])(
  'settles a flag that could not be read by what it says later, %s',
  async (exposure, result, found) => {
    const f = await project()
    await f.pass()
    await f.change('echo "{flag} {percent}" >> "$TEMPLATE_RAN"; echo nothing > "$EXPOSURE_FILE"')
    await f.pass(30)
    expect(f.seen()).toMatchObject({ result: 'not known', reason: 'the flag could not be read' })
    f.expose(exposure)
    await f.pass(1)
    expect(f.seen()).toMatchObject({ result, ...(found ? { found } : {}) })
    expect(f.asked()).toEqual(['checkout 10', 'checkout 50'])
  },
)

it('does not change the flag again when wl ended before it heard the answer', async () => {
  const f = await project()
  const cut = join(f.temp, 'cut')
  writeFileSync(cut, '')
  await f.change(`${CHANGE}; [ -e "${cut}" ] && { rm "${cut}"; kill -9 "$PPID"; }; true`)
  const child = controller(['factory', '--json'], f.repo, f.env())
  expect((await once(child, 'exit'))[1]).toBe('SIGKILL')
  expect([f.exposed(), f.seen()]).toEqual(['10%', undefined])
  await f.pass()
  expect(f.seen()).toMatchObject({ result: 'seen', asked: '10%' })
  expect(f.asked()).toEqual(['checkout 10'])
})

it('does not go on with a rollout whose release is not as it was asked', async () => {
  const f = await project()
  await f.pass()
  appendEvent(f.store, f.run().id, f.repo, {
    type: 'factory.seen',
    seen: {
      ...{ action: 'release', asked: 'abc1234', result: 'different', where: 'on the code host' },
      found: 'the host has def5678, and not abc1234',
    },
  })
  await f.pass(30)
  await f.pass(30)
  expect(f.asked()).toEqual(['checkout 10'])
  expect(f.told().filter((line) => line.includes('the host has def5678'))).toHaveLength(1)
  // Harm does not wait for that.
  f.errors('9%')
  await f.pass(1)
  expect(f.exposed()).toBe('0%')
})

it('says that nothing read a flag that a person applied', async () => {
  const f = await fixture('person')
  const ok = async (...args: string[]) =>
    expect((await f.invoke(args)).code, args.join(' ')).toBe(0)
  await ok('build', 'finish', SLUG)
  await ok('pr', SLUG)
  f.merge(readFileSync(join(f.gh.bin, 'body.md'), 'utf8'))
  await ok('release', SLUG)
  await ok(...call, '--exposure', '0%')
  await ok(...decide('widen', 'Start.'))
  await ok(...call, '--applied', '--exposure', '25%')
  expect((await f.invoke(['log', SLUG])).out).toContain(
    'Not seen, because a person said it, and nothing read the flag',
  )
})
