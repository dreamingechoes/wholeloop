// The person's own wl run settles what a dead controller left, or parks the run and says why.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import {
  appendFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { appendEvent, lockRepositoryTask, repositoryLock } from '../../src/state/store.js'
import { alive, crashDuring, EARLIER, endedProcess } from '../helpers/crash.js'
import { fixture, idea } from './headless-fixture.js'
import { APPROVE, crashBefore, eventsOf, file, grant, only, rewrite } from './recovery-fixture.js'

let gone: number
beforeAll(async () => {
  gone = await endedProcess()
})

describe('a controller killed during a plan turn', () => {
  it('is shown as interrupted, and the next wl run stops its client and plans again', async () => {
    const f = await fixture()
    await grant(f, 'planned')
    let live: Awaited<ReturnType<typeof f.invoke>> | undefined
    const client = await crashDuring('plan', idea, f.root, f.environment(), async () => {
      live = await f.invoke(['run', only(f).slug])
    })
    expect(live).toMatchObject({
      code: 3,
      result: { message: expect.stringContaining('A controller already holds this run.') },
    })
    // The refused call neither settled the live run nor wrote anything to it.
    expect(eventsOf(f).at(-1)?.type).toBe('headless.conversation')
    const { slug, planningWorktree } = only(f)
    const link = join(f.root, planningWorktree ?? '', '.wholeloop', 'work')
    expect(lstatSync(link).isDirectory()).toBe(true)
    const shown = await f.invoke(['status'])
    expect(shown.result.runs[0].headless.interrupted).toEqual({
      step: 'plan',
      at: expect.any(String),
    })

    const { result } = await f.invoke(['run', slug])
    expect(alive(client)).toBe(false)
    expect(result).toMatchObject({
      stop: { reason: 'person', step: 'plan' },
      turns: [
        { step: 'plan', interrupted: true, tokens: 4, recorded: [] },
        { step: 'plan', recorded: ['plan.checked'] },
      ],
    })
    expect(result.turns[0].session.id).not.toBe(result.turns[1].session.id)
    expect(lstatSync(link).isSymbolicLink()).toBe(true)
    expect(eventsOf(f)).toContainEqual(
      expect.objectContaining({
        type: 'headless.interrupted',
        done: [`Stopped its client, process ${client}.`, 'Put the link to the work files back.'],
      }),
    )
  })

  it('keeps a newer spec of the person beside the draft, and counts an unreadable turn in full', async () => {
    const f = await fixture()
    await grant(f, 'planned', '--tokens', '500,1000', '--hours', '0.1,0.2')
    await crashDuring('plan', idea, f.root, f.environment())
    const { slug } = only(f)
    const folder = join(f.root, '.wholeloop', 'work', slug)
    writeFileSync(join(folder, 'spec.md'), '# My own spec\n')
    rmSync(join(f.log, '..', 'records.db'))
    const { result } = await f.invoke(['run', slug])
    expect(readFileSync(join(folder, 'spec.md'), 'utf8')).toBe('# My own spec\n')
    expect(readFileSync(join(folder, 'spec.interrupted.md'), 'utf8')).toContain('## Goal')
    // The share reserved for the turn is all that the run had, so nothing is left for another.
    expect(result.turns).toEqual([
      expect.objectContaining({ interrupted: true, tokens: 500, seconds: 360 }),
    ])
    expect(result.stop).toMatchObject({ reason: 'limit' })
    const policy = await f.invoke(['policy', 'show'])
    expect(JSON.stringify(policy.result)).toContain('500')
  })
})

describe('a client that cannot be stopped safely', () => {
  let other: ReturnType<typeof spawn>
  beforeAll(async () => {
    other = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], {
      detached: true,
      stdio: 'ignore',
    })
    await once(other, 'spawn')
  })
  afterAll(() => {
    other.kill('SIGKILL')
  })

  it.each([
    ['belongs to another process now', EARLIER, 'person', undefined],
    ['has no recorded start', undefined, 'refused', 'may still be running'],
  ])('leaves a process alone whose id %s', async (_, started, reason, message) => {
    const f = await fixture()
    await grant(f, 'planned')
    await f.invoke(idea)
    crashBefore(f, 'headless.turn')
    rewrite(f, (events) =>
      events
        .filter(({ type }) => type !== 'plan.checked')
        .map((event) =>
          event.type === 'headless.client'
            ? { ...event, pid: other.pid ?? 0, process: started }
            : event,
        ),
    )
    const { result } = await f.invoke(['run', only(f).slug])
    expect(result.stop).toMatchObject({
      reason,
      ...(message ? { message: expect.stringContaining(message) } : {}),
    })
    expect(alive(other.pid ?? 0)).toBe(true)
  })
})

it('uses an answer again on an unchanged step, and refuses it once the step changed', async () => {
  const f = await fixture()
  await grant(f, 'planned')
  await f.invoke(idea)
  const { slug, id } = only(f)
  const events = eventsOf(f)
  const asked = events.at(-1)
  expect(asked?.type).toBe('headless.stopped')
  const session = only(f).headless?.turns.at(-1)?.session ?? { client: '', id: '' }
  const add = (event: Parameters<typeof appendEvent>[3]) => appendEvent(f.store, id, f.root, event)
  const shown = events.find(({ type }) => type === 'plan.checked')
  add({ type: 'headless.started', client: 'opencode', model: 'fixture/local' })
  add({
    type: 'headless.replied',
    id: 'reply-fixture',
    text: APPROVE,
    conversation: session,
    ...(shown?.type === 'plan.checked' ? { fingerprint: shown.approvalHash } : {}),
  })
  add({ type: 'headless.turn-started', step: 'plan', reserved: { tokens: 1, seconds: 1 } })
  add({ type: 'headless.client', pid: gone })
  const crashed = readFileSync(file(f), 'utf8')
  const again = await f.invoke(['run', slug])
  expect(again, JSON.stringify(again.result)).toMatchObject({ code: 0 })
  expect(eventsOf(f)).toContainEqual(
    expect.objectContaining({ type: 'plan.approved', heard: 'yes', by: 'person' }),
  )
  expect(readFileSync(f.log, 'utf8').split('\n').filter(Boolean)).toHaveLength(2)

  writeFileSync(file(f), crashed)
  writeFileSync(
    join(f.root, '.wholeloop', 'work', slug, 'spec.md'),
    readFileSync(join(f.root, '.wholeloop', 'work', slug, 'spec.md'), 'utf8').replace(
      '- Tabs.',
      '- Tabs and new lines.',
    ),
  )
  await f.invoke(['plan', 'check', slug])
  const refused = await f.invoke(['run', slug])
  expect(refused.result.stop).toMatchObject({
    reason: 'refused',
    message: `The work moved on while your answer was in use, so it was not used again: "${APPROVE}"`,
  })
  expect(readFileSync(f.log, 'utf8').split('\n').filter(Boolean)).toHaveLength(2)
})

it('names a lock without an owner and never replaces it', async () => {
  const f = await fixture()
  await grant(f, 'planned')
  await f.invoke(idea)
  crashBefore(f, 'headless.turn')
  const { slug, id } = only(f)
  lockRepositoryTask(f.store, f.root, id)
  const lock = repositoryLock(f.store, f.root, id)?.path ?? ''
  rmSync(lock)
  mkdirSync(lock)
  const before = eventsOf(f)
  const { code, result } = await f.invoke(['run', slug])
  expect(code).toBe(3)
  expect(result).toMatchObject({
    message: expect.stringContaining('does not show whether its controller is still running'),
    next: `check that no wl run or wl factory is working here, then remove ${lock}.`,
  })
  expect((await f.invoke(['status'])).result.runs[0].headless).toMatchObject({ lock })
  expect(eventsOf(f)).toEqual(before)
  expect(existsSync(lock)).toBe(true)
})

it('parks a step that was interrupted twice without progress', async () => {
  const f = await fixture()
  await grant(f, 'planned')
  await f.invoke(idea)
  const { slug, id } = only(f)
  crashBefore(f, 'plan.checked')
  const add = (event: Parameters<typeof appendEvent>[3]) => appendEvent(f.store, id, f.root, event)
  add({
    type: 'headless.interrupted',
    interruption: { step: 'plan', at: 'earlier' },
    found: [],
    done: [],
  })
  add({ type: 'headless.started', client: 'opencode', model: 'fixture/local' })
  add({ type: 'headless.turn-started', step: 'plan', reserved: { tokens: 1, seconds: 1 } })
  add({ type: 'headless.client', pid: gone })
  // A crash can also cut the last line short, which must not take the next event with it.
  appendFileSync(file(f), '{"schema":"wholeloop/ev')
  const turns = readFileSync(f.log, 'utf8')
  const { result } = await f.invoke(['run', slug])
  expect(result.stop).toMatchObject({
    reason: 'refused',
    step: 'plan',
    message: expect.stringMatching(
      /^The plan step was interrupted twice without progress, at earlier/,
    ),
  })
  expect(result.turns).toHaveLength(1)
  expect(readFileSync(f.log, 'utf8')).toBe(turns)
})
