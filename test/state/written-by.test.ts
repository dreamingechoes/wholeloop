// Records only go forward: an older wl reads what it can and adds nothing to them (#783).
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { CliError, EXIT } from '../../src/shared/errors.js'
import {
  appendEvent,
  lockRepositoryTask,
  readRun,
  registerRepo,
  writeRepositoryState,
  writeUserConfig,
} from '../../src/state/store.js'
import { beforeWriting, laterVersion, writtenBy } from '../../src/state/written-by.js'
import { VERSION } from '../../src/version.js'
import { isolatedClientEnv, memoryIo } from '../helpers/io.js'
import { tempDir, tempRepo } from '../helpers/temp.js'

const LATER = '99.1.0'
const named = (version: string) => {
  const store = join(tempDir(), 'store')
  mkdirSync(store)
  writeFileSync(join(store, 'version.json'), JSON.stringify({ wl: version }))
  return store
}
/** Every file of a folder with what it says, to see that nothing was touched. */
const all = (folder: string) =>
  readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .sort()
    .map((file) => `${file}\n${readFileSync(file, 'utf8')}`)

describe('which version can write', () => {
  it.each([
    ['the same', '0.3.1', '0.3.1', null],
    ['an earlier one', '0.2.9', '0.3.1', null],
    ['a later patch, which only corrects', '0.3.10', '0.3.1', null],
    ['a later minor', '0.4.0', '0.3.1', '0.4.0'],
    ['a minor of two digits', '0.10.0', '0.9.0', '0.10.0'],
    ['a later major', '1.0.0', '0.9.0', '1.0.0'],
    ['one that is still being prepared', '0.4.0-next.1', '0.3.1', '0.4.0-next.1'],
  ])('%s', (_, last, own, later) => {
    expect(laterVersion(named(last), own)).toBe(later)
  })

  it('leaves its name, and never an earlier one', () => {
    const store = join(tempDir(), 'store')
    expect(writtenBy(store)).toBeNull()
    for (const [own, last] of [
      ['0.3.1', '0.3.1'],
      ['0.3.0', '0.3.1'],
      ['0.3.2', '0.3.2'],
      ['0.4.0', '0.4.0'],
    ] as const) {
      beforeWriting(store, own)
      expect(writtenBy(store)).toBe(last)
    }
    expect(() => beforeWriting(store, '0.3.2')).toThrow('written by wl 0.4.0, and this is wl 0.3.2')
  })
})

it('refuses each way of writing in the records of a later version', () => {
  const store = named(LATER)
  const event = { type: 'run.dropped', reason: 'Not now' } as const
  const before = all(store)
  for (const write of [
    () => appendEvent(store, 'tidy-1', '/work', event),
    () => lockRepositoryTask(store, '/work', 'factory'),
    () => registerRepo(store, '/work', null),
    () => writeRepositoryState(store, 'hold', '/work', {}),
    () => writeUserConfig(store, { limit: 9 }),
  ]) {
    let refusal: unknown
    try {
      write()
    } catch (error) {
      refusal = error
    }
    expect(refusal).toBeInstanceOf(CliError)
    expect((refusal as CliError).code).toBe(EXIT.refused)
    expect((refusal as CliError).next).toContain(`install wl ${LATER} or later`)
  }
  expect(all(store)).toEqual(before)
})

it('stops before it changes anything, and still reads', async () => {
  const root = tempRepo()
  const store = join(tempDir(), 'store')
  const env = { ...isolatedClientEnv(), WHOLELOOP_HOME: store }
  const wl = async (...args: string[]) => {
    const own = memoryIo(root, env)
    return { code: await run(args, own), out: own.stdout, err: own.stderr }
  }
  const started = await wl(
    'plan',
    'start',
    'tidy-titles',
    '--type',
    'fix',
    'Tidy the titles',
    '--json',
  )
  expect(started.code, started.err.join('\n')).toBe(EXIT.ok)
  expect(writtenBy(store)).toBe(VERSION)
  // What a later version adds is a line that this one does not know.
  const [id = ''] = readdirSync(join(store, 'runs'))
  const file = join(store, 'runs', id, 'events.jsonl')
  writeFileSync(file, `${readFileSync(file, 'utf8')}{"type":"plan.sung"}\n`)
  writeFileSync(join(store, 'version.json'), JSON.stringify({ wl: LATER }))
  const before = all(store)
  for (const args of [
    ['plan', 'start', 'another-idea', '--type', 'fix', 'Another idea'],
    ['drop', 'tidy-titles', 'Not now'],
    ['policy', 'revoke'],
  ]) {
    const { code, err } = await wl(...args)
    expect([args[0], code]).toEqual([args[0], EXIT.refused])
    expect(err.join('\n')).toContain(`written by wl ${LATER}, and this is wl ${VERSION}`)
  }
  for (const args of [
    ['status'],
    ['next'],
    ['log'],
    ['log', 'tidy-titles'],
    ['open', 'tidy-titles'],
    ['cost'],
  ]) {
    expect([args.join(' '), (await wl(...args)).code]).toEqual([args.join(' '), EXIT.ok])
  }
  const doctor = await wl('doctor', '--json')
  expect(doctor.out.join('\n')).toContain(`written by wl ${LATER}`)
  expect(readRun(store, id)).toHaveLength(2)
  expect(all(store)).toEqual(before)
})

it('says so to the client of a turn, whose refusals are kept in the records', async () => {
  const root = tempRepo()
  const store = join(tempDir(), 'store')
  const env = { ...isolatedClientEnv(), WHOLELOOP_HOME: store }
  await run(
    ['plan', 'start', 'tidy-titles', '--type', 'fix', 'Tidy the titles'],
    memoryIo(root, env),
  )
  const [id = ''] = readdirSync(join(store, 'runs'))
  const reserved = { tokens: 1000, seconds: 60 }
  appendEvent(store, id, root, { type: 'headless.started', client: 'opencode', model: null })
  appendEvent(store, id, root, { type: 'headless.turn-started', step: 'plan', reserved })
  writeFileSync(join(store, 'version.json'), JSON.stringify({ wl: LATER }))
  const before = all(store)
  const turn = { WHOLELOOP_HEADLESS: id, WHOLELOOP_HEADLESS_STEP: 'plan' }
  const io = memoryIo(root, { ...env, ...turn })
  expect(await run(['plan', 'check', 'tidy-titles'], io)).toBe(EXIT.refused)
  expect(io.stderr.join('\n')).toContain(`written by wl ${LATER}`)
  expect(all(store)).toEqual(before)
})
