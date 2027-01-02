// A run plans with one client and model and builds with another, from the settings to the reports.
import { readFileSync, realpathSync, rmSync, symlinkSync } from 'node:fs'
import { delimiter, dirname, join } from 'node:path'
import { expect, it } from 'vitest'
import { writeExecutable } from '../../measure/smoke/executable.js'
import { run } from '../../src/cli/run.js'
import { listRuns } from '../../src/state/runs.js'
import { appendEvent } from '../../src/state/store.js'
import { crashDuring } from '../helpers/crash.js'
import { memoryIo } from '../helpers/io.js'
import { tempDir } from '../helpers/temp.js'
import { fixture, idea } from './headless-fixture.js'
import { APPROVE, eventsOf, type Fixture, only, rewrite } from './recovery-fixture.js'

const claudeOn = (f: Fixture) => join(dirname(f.log), 'claude')
/** The fixture repository runs with opencode and fixture/local unless a step says otherwise. */
async function twoClients() {
  const f = await fixture()
  writeExecutable(claudeOn(f), readFileSync('test/fixtures/run/opencode.mjs', 'utf8'))
  await set(f, 'plan-client', 'claude')
  await set(f, 'plan-model', 'large')
  await set(f, 'build-model', 'small')
  return f
}
const set = async (f: Fixture, key: string, value: string) =>
  expect((await f.invoke(['config', 'set', key, value, '--user'])).code).toBe(0)
const grant = async (f: Fixture, until: string) =>
  expect(
    (await f.invoke(['policy', 'grant', '--without-walls', '--until', until, '--hours', '0.1,0.2']))
      .code,
  ).toBe(0)
const started = (f: Fixture) =>
  readFileSync(f.log, 'utf8')
    .split('\n')
    .filter((line) => line.startsWith('{"step"'))
    .map((line) => JSON.parse(line))
    .map(({ step, client, model }) => `${step}: ${client} ${model}`)
const printed = async (f: Fixture, ...args: string[]) => {
  const io = memoryIo(f.root, f.environment())
  await run(args, io)
  return io.stdout.join('\n')
}

it('starts the client and model of each step, and reports what each one spent', async () => {
  const f = await twoClients()
  await grant(f, 'draft')
  const asked = await f.invoke(idea)
  expect(asked.result.stop, JSON.stringify(asked.result)).toMatchObject({ reason: 'person' })
  const { slug } = asked.result
  // The run keeps its choice, and the answer goes back to the client and model that asked.
  await set(f, 'plan-model', 'later')
  await set(f, 'plan-client', 'opencode')
  await set(f, 'build-model', 'later')
  const { code, result } = await f.invoke(['run', slug, '--reply', APPROVE])
  expect(code, JSON.stringify(result)).toBe(0)
  expect(started(f)).toEqual(['plan: claude large', 'plan: claude large', 'build: opencode small'])
  expect(result).toMatchObject({
    client: 'opencode',
    model: 'fixture/local',
    steps: {
      plan: { client: 'claude', model: 'large' },
      build: { client: 'opencode', model: 'small' },
    },
  })
  const models = [
    { client: 'claude', model: 'large', steps: ['plan'], turns: 2, tokens: 12 },
    { client: 'opencode', model: 'small', steps: ['build'], turns: 1, tokens: 4 },
  ]
  expect(result.models).toMatchObject(models)
  expect(result.turns.at(-1)).not.toHaveProperty('client')
  expect((await f.invoke(['cost', slug])).result.models).toMatchObject(models)
  expect((await f.invoke(['cost'])).result.models).toMatchObject(models)
  const line =
    'Models: claude large (plan) 12 output tokens in 2 turns; opencode small (build) 4 output tokens in 1 turn.'
  expect(await printed(f, 'cost', slug)).toContain(line)
  const again = await printed(f, 'run', slug)
  expect(again).toContain(line)
  expect(again).toMatch(/- build: \S.* \(opencode small, \d+s, 4 output tokens\)\./)
})

it('records three separate clients from the plan to the review of the draft', async () => {
  const f = await twoClients()
  writeExecutable(
    join(dirname(f.log), 'codex'),
    readFileSync('test/fixtures/run/opencode.mjs', 'utf8'),
  )
  await set(f, 'run-review', 'on')
  await set(f, 'review-client', 'codex')
  await set(f, 'review-model', 'independent')
  await grant(f, 'draft')
  const { slug } = (await f.invoke(idea)).result
  const { code, result, err } = await f.invoke(['run', slug, '--reply', APPROVE])
  expect(code, err + JSON.stringify(result.stop)).toBe(0)
  expect(result.stop).toMatchObject({ reason: 'endpoint' })
  const clients = [
    { client: 'claude', model: 'large', steps: ['plan'], turns: 2 },
    { client: 'opencode', model: 'small', steps: ['build'], turns: 1 },
    { client: 'codex', model: 'independent', steps: ['build'], review: true, turns: 1, tokens: 3 },
  ]
  expect(started(f)).toEqual([
    'plan: claude large',
    'plan: claude large',
    'build: opencode small',
    'review: codex independent',
  ])
  expect(
    only(f)
      .headless?.turns.filter(({ client }) => client)
      .map(({ client }) => client),
  ).toEqual(['claude', 'claude', 'opencode', 'codex'])
  expect(result.models).toMatchObject(clients)
  expect((await f.invoke(['cost', slug])).result.models).toMatchObject(clients)
})

it('never gives a client the model of another one', async () => {
  const f = await twoClients()
  await grant(f, 'planned')
  const { result } = await f.invoke([...idea, '--client', 'claude'])
  expect(result).toMatchObject({ client: 'claude', model: null })
  // plan-model was chosen for claude, so it still applies. run-model was chosen for opencode.
  expect(started(f)).toEqual(['plan: claude large'])
  expect(result.steps.build).toEqual({ client: 'claude', model: null })
})

it('refuses a run before its first turn when a later step has no client', async () => {
  const f = await twoClients()
  // Only what the fixture needs, so a client installed on this machine is not found.
  const bin = tempDir()
  symlinkSync(process.execPath, join(bin, 'node'))
  const PATH = [dirname(f.log), f.gh.bin, bin, '/usr/bin', '/bin'].join(delimiter)
  rmSync(claudeOn(f))
  await set(f, 'plan-client', 'opencode')
  await set(f, 'build-client', 'claude')
  await grant(f, 'draft')
  const refused = await f.invoke(idea, { PATH })
  expect(refused).toMatchObject({
    code: 3,
    result: {
      message: 'The build step needs claude, which is not on your PATH.',
      next: expect.stringContaining('wl config set build-client <id>'),
    },
  })
  expect(listRuns(f.store)).toEqual([])
  // The next slice of an initiative is not started either.
  const initiative = 'title-cleanup-fixture'
  const add = (event: Parameters<typeof appendEvent>[3]) =>
    appendEvent(f.store, initiative, realpathSync(f.root), event)
  const change = { workType: 'feat', issue: null } as const
  add({
    type: 'plan.started',
    kind: 'initiative',
    slug: 'title-cleanup',
    idea: 'Tidy',
    ...change,
  })
  add({
    type: 'plan.approved',
    hash: 'checked-prd',
    by: 'person',
    slices: [{ slug: 'tidy-spaces', type: 'fix', delivers: 'Collapse spaces' }],
    ...change,
  })
  const slice = await f.invoke(['run', 'title-cleanup'], { PATH })
  expect(slice.result.message).toBe(refused.result.message)
  expect(listRuns(f.store).map(({ slug }) => slug)).toEqual(['title-cleanup'])
  const doctor = (await f.invoke(['doctor'], { PATH })).result
  expect(doctor.findings).toContainEqual({
    name: 'headless build',
    ok: false,
    detail:
      'claude small (build-client in your settings; build-model in your settings); claude is not on your PATH',
  })
  expect(doctor.headless).toHaveLength(2)
  expect(await printed(f, 'config', 'show')).toContain(
    'Headless plan: opencode large (plan-client in your settings; plan-model in your settings).',
  )
  // A policy that ends with the plan never needs the client of the build.
  await grant(f, 'planned')
  expect((await f.invoke(idea, { PATH })).result.stop).toMatchObject({
    reason: 'person',
    step: 'plan',
  })
})

it('recovers an interrupted build with its own client, and measures the lost turn there', async () => {
  const f = await twoClients()
  await set(f, 'plan-client', 'opencode')
  await set(f, 'build-client', 'claude')
  await grant(f, 'built')
  const { slug } = (await f.invoke(idea)).result
  // The person's terminal is a fixture here, so the approval is given in this process.
  await grant(f, 'planned')
  expect((await f.invoke(['run', slug, '--reply', APPROVE])).code).toBe(0)
  await grant(f, 'built')
  await crashDuring('build', ['run', slug], f.root, f.environment())
  await set(f, 'build-model', 'later')
  const { code, result } = await f.invoke(['run', slug])
  expect(code, JSON.stringify(result)).toBe(0)
  expect(started(f).slice(-2)).toEqual(['build: claude small', 'build: claude small'])
  const lost = result.turns.find(({ interrupted }: { interrupted?: true }) => interrupted)
  expect(lost).toMatchObject({ step: 'build', client: 'claude', model: 'small', tokens: 6 })
  expect(lost.session.client).toBe('claude')
})

it.each(['opencode', 'claude'])(
  'gives a build lost before %s named it no earlier conversation (#455)',
  async (client) => {
    const f = await twoClients()
    await set(f, 'plan-client', 'opencode')
    await set(f, 'build-client', client)
    await grant(f, 'planned')
    const { slug } = (await f.invoke(idea)).result
    expect((await f.invoke(['run', slug, '--reply', APPROVE])).code).toBe(0)
    const plan = only(f).headless?.turns.at(-1)?.session
    expect(plan?.client).toBe('opencode')
    await grant(f, 'built')
    await crashDuring('build', ['run', slug], f.root, f.environment())
    // The controller died between starting the client and reading the name of its conversation.
    rewrite(f, (events) =>
      events.slice(0, events.map(({ type }) => type).lastIndexOf('headless.client') + 1),
    )
    const reserved = eventsOf(f)
      .filter(({ type }) => type === 'headless.turn-started')
      .at(-1)
    const { result } = await f.invoke(['run', slug])
    // All that the turn was allowed counts, so nothing is left for another one.
    expect(result.stop).toMatchObject({ reason: 'limit' })
    const lost = result.turns.find(({ interrupted }: { interrupted?: true }) => interrupted)
    expect(lost).toMatchObject({
      step: 'build',
      client,
      allowance: true,
      ...(reserved?.type === 'headless.turn-started' ? reserved.reserved : {}),
    })
    expect(lost).not.toHaveProperty('session')
    expect(await printed(f, 'log', slug)).toMatch(/Turn ended, build, interrupted/)
    expect(await printed(f, 'cost', slug)).toMatch(/\(build\)/)
  },
)

it('measures a lost answer in the conversation that asked for it', async () => {
  const f = await twoClients()
  await set(f, 'plan-client', 'opencode')
  await grant(f, 'planned')
  const { slug } = (await f.invoke(idea)).result
  const asked = only(f).headless?.turns.at(-1)?.session
  expect((await f.invoke(['run', slug, '--reply', APPROVE])).code).toBe(0)
  // As if the controller had died after starting the client, which went on and recorded its usage.
  rewrite(f, (events) =>
    events.slice(0, events.map(({ type }) => type).lastIndexOf('headless.client') + 1),
  )
  const { result } = await f.invoke(['run', slug])
  const lost = result.turns.find(({ interrupted }: { interrupted?: true }) => interrupted)
  expect(lost).toMatchObject({ step: 'plan', session: asked, tokens: 4 })
  expect(lost).not.toHaveProperty('allowance')
})

it('reads a run recorded before each turn named its model', async () => {
  const f = await fixture()
  await grant(f, 'planned')
  const { slug } = (await f.invoke(idea)).result
  rewrite(f, (events) =>
    events.map((event) => {
      if (event.type === 'headless.started') return { ...event, steps: undefined }
      if (event.type !== 'headless.turn') return event
      return { ...event, turn: { ...event.turn, client: undefined, model: undefined } }
    }),
  )
  expect(JSON.stringify(eventsOf(f))).not.toContain('"steps"')
  const { result } = await f.invoke(['run', slug, '--reply', APPROVE])
  expect(result.stop, JSON.stringify(result)).toMatchObject({ reason: 'endpoint' })
  expect(result.models).toMatchObject([
    { client: 'opencode', model: 'fixture/local', turns: 2, tokens: 8 },
  ])
  appendEvent(f.store, only(f).id, f.root, {
    type: 'headless.started',
    client: 'opencode',
    model: null,
  })
  expect(only(f).headless?.turns.map(({ model }) => model)).toEqual([
    'fixture/local',
    'fixture/local',
  ])
})
