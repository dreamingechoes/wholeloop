// A person can move the flag while the factory reads, and their change stays (#676).
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { appendEvent } from '../../src/state/store.js'
import { SLUG } from '../helpers/flow.js'
import { call, decide } from './fixture.js'
import { CHANGE, followed } from './policy-fixture.js'

const prepared = followed()
/** Somebody can move the flag just after the factory read it, while it reads the numbers. */
async function project() {
  const f = await prepared()
  const file = join(f.temp, 'meanwhile')
  writeFileSync(file, '')
  const single = join(f.temp, 'once')
  writeFileSync(single, '')
  const read = [
    'cat "$EXPOSURE_FILE"',
    `if [ -s "${file}" ]; then cp "${file}" "$EXPOSURE_FILE"; fi`,
    `if [ -s "${single}" ]; then cp "${single}" "$EXPOSURE_FILE"; : > "${single}"; fi`,
  ].join('; ')
  const bind = async (change: string) => {
    await f.bind('flag.checkout', read, '--change', change)
    await f.grant()
  }
  await bind(CHANGE)
  return {
    ...{ ...f, change: bind },
    /** At every reading. */
    meanwhile: (exposure: string) => writeFileSync(file, exposure),
    once: (exposure: string) => writeFileSync(single, exposure),
  }
}

it.each([
  ['0%', 'is at 0%, and the last recorded step left it at 10%'],
  ['2%', 'is at 2%, and the last recorded step left it at 10%'],
  ['100%', 'is at 100%, and the last recorded step left it at 10%'],
  ['nothing', 'could not be read'],
])('does not go on when somebody leaves the flag at %s', async (exposure, reason) => {
  const f = await project()
  await f.pass()
  f.meanwhile(exposure)
  await f.pass(30)
  await f.pass(30)
  expect([f.exposed(), f.asked()]).toEqual([exposure, ['checkout 10']])
  expect(f.run().rollout).toMatchObject({ pending: null, held: { reason: expect.any(String) } })
  expect(f.told().filter((line) => line.includes(reason))).toHaveLength(1)
})

it.each([
  ['0%', 'is at 0%, and the last recorded step left it at 50%'],
  ['2%', 'is at 2%, and the last recorded step left it at 50%'],
  ['nothing', 'could not be read'],
])(
  'does not go back from a flag that somebody left at %s, and stops for the harm',
  async (exposure, reason) => {
    const f = await project()
    await f.pass()
    await f.pass(30)
    f.errors('9%')
    f.meanwhile(exposure)
    const report = await f.pass(1)
    expect([f.exposed(), f.asked()]).toEqual([exposure, ['checkout 10', 'checkout 50']])
    expect(report.factory.message).toContain('has to go back to 10%')
    expect(report.factory.message).toContain(reason)
    await f.pass(1)
    expect(f.told().filter((line) => line.includes(reason))).toHaveLength(1)
    f.meanwhile('')
    if (exposure === 'nothing') {
      // It answers again where it was, so the harm is still there.
      f.expose('50%')
      await f.pass(1)
      expect([f.exposed(), f.asked().at(-1)]).toEqual(['10%', 'checkout 10'])
      return
    }
    // The person turns it off and says that it stays off, and it does.
    f.expose('0%')
    expect((await f.invoke(decide('rollback', 'It stays off.'))).code).toBe(0)
    expect((await f.invoke([...call, '--applied'])).code).toBe(0)
    f.errors('1%')
    await f.start()
    const after = await f.pass(48)
    expect(after.factory.message ?? '').not.toContain('has to go back')
    await f.pass(48)
    expect([f.exposed(), f.asked()]).toEqual(['0%', ['checkout 10', 'checkout 50']])
  },
)

it.each(['100%', '30%'])(
  'goes back after harm from the %s where somebody left it',
  async (exposure) => {
    const f = await project()
    await f.pass()
    await f.pass(30)
    f.errors('9%')
    f.once(exposure)
    const report = await f.pass(1)
    expect([f.exposed(), f.asked().at(-1)]).toEqual(['10%', 'checkout 10'])
    expect(report.factory.message).toContain('The policy took flag.checkout back to 10%')
  },
)

/** A service that looks where the flag is when it changes it. `taken` is what somebody did just before. */
function refusing(f: { temp: string }, code = 3) {
  const taken = join(f.temp, 'taken')
  writeFileSync(taken, '')
  const change = [
    `echo "{flag} {from} to {percent}" >> "$TEMPLATE_RAN"`,
    `if [ -s "${taken}" ]; then cp "${taken}" "$EXPOSURE_FILE"; : > "${taken}"; fi`,
    'now=$(cat "$EXPOSURE_FILE")',
    `if [ "$now" != "{from}%" ]; then echo "it is at $now"; exit ${code}; fi`,
    'printf "%s%%" "{percent}" > "$EXPOSURE_FILE"',
  ].join('; ')
  return { change, take: (exposure: string) => writeFileSync(taken, exposure) }
}

it.each(['0%', '2%', '50%', '100%'])(
  'leaves the flag at %s when somebody moves it there after the last reading',
  async (exposure) => {
    const f = await project()
    const service = refusing(f)
    await f.change(service.change)
    await f.pass()
    service.take(exposure)
    const report = await f.pass(30)
    await f.pass(30)
    expect([f.exposed(), f.asked()]).toEqual([exposure, ['checkout 0 to 10', 'checkout 10 to 50']])
    const reason = `flag.checkout is at ${exposure}, and the last recorded step left it at 10%. Somebody moved it, so it stays there.`
    expect(f.run().rollout).toMatchObject({ pending: null, held: { reason } })
    // One message, with nothing to correct, and the factory goes on with the rest.
    expect(f.told().filter((line) => line.includes(reason))).toHaveLength(1)
    expect(f.told().join()).not.toMatch(/Correct it|ended with code/)
    expect(report.factory.state ?? 'running').not.toBe('stopped')
    expect(report.factory.message ?? '').not.toContain('flag.checkout')
  },
)

it.each([
  ['0%', '0%', ['checkout 50 to 10']],
  ['100%', '10%', ['checkout 50 to 10', 'checkout 100 to 10']],
  ['10%', '10%', ['checkout 50 to 10']],
])(
  'after harm, a flag that somebody takes to %s in the last moment ends at %s',
  async (exposure, ends, asked) => {
    const f = await project()
    const service = refusing(f)
    await f.change(service.change)
    await f.pass()
    await f.pass(30)
    f.errors('9%')
    service.take(exposure)
    const report = await f.pass(1)
    await f.pass(1)
    expect([f.exposed(), f.asked().slice(2)]).toEqual([ends, asked])
    // Harm stops the factory wherever the flag is.
    expect(report.factory.message).toContain('10%')
    expect(f.told().join()).not.toMatch(/Correct it|ended with code/)
  },
)

it('takes any other code as a failure, as it did before', async () => {
  const f = await project()
  const service = refusing(f, 1)
  await f.change(service.change)
  await f.pass()
  service.take('0%')
  await f.pass(30)
  expect(f.run().rollout).toMatchObject({
    pending: { failed: {} },
    held: {
      reason: 'The change of flag.checkout to 50% ended with code 1, and the flag says 0%.',
      next: expect.stringContaining('Correct it'),
    },
  })
})

it('waits for the person when the command refuses and the flag did not move', async () => {
  const f = await project()
  await f.pass()
  await f.change('echo "{flag} {percent}" >> "$TEMPLATE_RAN"; echo "it is at 7%"; exit 3')
  await f.pass(30)
  await f.pass(30)
  expect([f.exposed(), f.asked()]).toEqual(['10%', ['checkout 10', 'checkout 50']])
  expect(f.run().rollout.held?.reason).toBe(
    'The change of flag.checkout to 50% was refused, because somebody moved it (it is at 7%), and the flag says 10%.',
  )
})

it('reads the numbers again before a step that was interrupted', async () => {
  const f = await project()
  await f.pass()
  const { rollout, id } = f.run()
  const { policy } = JSON.parse((await f.invoke(['policy', 'show', '--json'])).out)
  const pending = {
    ...{ id: 'rollout-cut', step: 2, decision: 'widen' as const, note: 'Good numbers.' },
    ...{ percent: 50, change: 'false', messages: [], evidence: 'prepared' as const },
    policy: policy.id,
  }
  appendEvent(f.store, id, f.repo, {
    type: 'rollout.updated',
    rollout: { ...rollout, due: 'apply', pending },
  })
  f.errors('9%')
  await f.pass(30)
  expect([f.exposed(), f.asked()]).toEqual(['0%', ['checkout 10', 'checkout 0']])
})

it('tells the command where the flag was, for the factory and for the person', async () => {
  const f = await project()
  const change =
    'echo "{flag} {from} to {percent}" >> "$TEMPLATE_RAN"; printf "%s%%" "{percent}" > "$EXPOSURE_FILE"'
  await f.change(change)
  await f.pass()
  await f.pass(30)
  expect(f.asked()).toEqual(['checkout 0 to 10', 'checkout 10 to 50'])
  const { out } = await f.invoke(['rollout', SLUG, '--decision', 'rollback', '--note', 'Back.'])
  expect(out).toContain('echo "checkout 50 to 0"')
})
