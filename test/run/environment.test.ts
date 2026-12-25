// The turns of a run go to the environment that the person chose, and the loop stays the same (#609).
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { expect, it } from 'vitest'
import { writeExecutable } from '../../measure/smoke/executable.js'
import { leftOf } from '../../src/agent/records.js'
import { bind, boxed, left, PLACE, told } from './environment-fixture.js'
import { fixture, idea } from './headless-fixture.js'
import { APPROVE, eventsOf, type Fixture, grant, only } from './recovery-fixture.js'

const set = (f: Fixture, name: string, value: string) =>
  f.invoke(['config', 'set', name, value, '--user'])
async function toDraft(f: Fixture) {
  await set(f, 'run-review', 'on')
  await grant(f, 'draft', '--points', 'spec')
  await f.invoke(idea)
  return f.invoke(['run', only(f).slug, '--reply', APPROVE])
}
const kinds = (f: Fixture) => eventsOf(f).map(({ type }) => type)

it('plans, builds and reviews there with two clients, and records the same as here', async () => {
  /** The same work, once here and once in the environment. The two use one folder, one after the other. */
  async function whole(f: Fixture) {
    writeExecutable(
      join(dirname(f.log), 'claude'),
      readFileSync('test/fixtures/run/opencode.mjs', 'utf8'),
    )
    await set(f, 'review-client', 'claude')
    // The hooks of a repository usually call its own scripts, which the turn can have written.
    const hooks = join(dirname(f.log), 'hooks')
    mkdirSync(join(f.root, '.git', 'hooks'), { recursive: true })
    for (const hook of ['pre-commit', 'pre-push'])
      writeExecutable(
        join(f.root, '.git', 'hooks', hook),
        `#!/bin/sh\necho ${hook} >> "${hooks}"\n`,
      )
    const { code, result } = await toDraft(f)
    expect(code, JSON.stringify(result.stop)).toBe(0)
    return { result, kinds: kinds(f), hooks: existsSync(hooks) }
  }
  const settings = process.env.GIT_CONFIG_COUNT
  const local = await whole(await fixture())
  const f = await boxed()
  const inside = await whole(f)
  expect(inside.kinds).toEqual(local.kinds)
  expect([local.hooks, inside.hooks]).toEqual([true, false])
  expect(process.env.GIT_CONFIG_COUNT).toBe(settings)

  const own = inside.result.turns.filter(({ client }: { client?: string }) => client)
  expect(own.map(({ client, tokens }: { client: string; tokens: number }) => [client, tokens]))
    // Its usage comes from what each client recorded in the home of the run.
    .toEqual([
      ['opencode', 4],
      ['opencode', 4],
      ['opencode', 4],
      ['claude', 6],
    ])
  for (const turn of own) expect(turn.environment).toBe(PLACE)
  for (const turn of local.result.turns) expect(turn.environment).toBeUndefined()

  const { slug, id } = only(f)
  const calls = told(f)
  const starts = calls.filter(({ purpose }) => purpose === 'turn')
  expect(starts).toHaveLength(own.length)
  // Each one is removed by its name, and nothing is left for the next.
  expect(calls.map(({ purpose, turn }) => `${purpose} ${turn}`)).toEqual(
    starts.flatMap(({ turn }) => [`turn ${turn}`, `end ${turn}`]),
  )
  expect(left(f)).toEqual([])
  expect(leftOf(f.store, id)).toEqual([])
  for (const start of starts) {
    expect(start.hosts).toBe(start === starts.at(-1) ? 'api.anthropic.com' : 'opencode.ai')
    // The checkout, a home of its own and the calls of this turn.
    expect(start.write.map((path) => path.replace(/^\/private/, ''))).toEqual([
      start.work?.replace(/^\/private/, ''),
      join(f.store, 'turns', 'homes', id).replace(/^\/private/, ''),
      expect.stringContaining(join('turns', 'calls', `${id}~`)),
    ])
    expect([...start.write, ...start.read].join('\n')).not.toMatch(/runs|policy/)
    for (const name of ['HOME', 'PATH', 'OPENCODE_DB', 'WHOLELOOP_HOME'])
      expect(start.variables).not.toContain(name)
  }

  expect(eventsOf(f).find(({ type }) => type === 'build.committed')).toMatchObject({
    environment: PLACE,
  })
  const log = await f.text(['log', slug])
  expect(log).toContain(`opencode fixture/local in ${PLACE}`)
  const body = readFileSync(join(f.gh.bin, 'body.md'), 'utf8')
  expect(body).toContain(
    `Turns ran in: ${PLACE}. The commit hooks of the repository did not run, because their code can be part of the change.`,
  )
})

it('refuses there what the step does not allow, and stops the run', async () => {
  const f = await boxed()
  await grant(f, 'planned')
  const { result } = await f.invoke(idea, { WHOLELOOP_TEST_RUN_MODE: 'refusal' })
  expect(result.stop).toMatchObject({ reason: 'refused' })
  expect(kinds(f)).toContain('headless.refused')
  expect(left(f)).toEqual([])
  // What the refused turn spent is known, so the run can go on.
  const again = await f.invoke(['run', only(f).slug])
  expect(again.result.stop).toMatchObject({ reason: 'person', step: 'plan' })
})

it('starts nothing while the checks would run on this machine', async () => {
  const f = await fixture()
  await bind(f, false)
  await grant(f, 'planned')
  const { code, result } = await f.invoke(idea)
  expect(code).toBe(3)
  expect(result.message).toBe(
    `The turns run in ${PLACE}, but the checks would run their code on this machine.`,
  )
  expect(result.next).toContain('wl config apply container-docker')
  expect(existsSync(join(f.store, 'runs'))).toBe(false)
})
