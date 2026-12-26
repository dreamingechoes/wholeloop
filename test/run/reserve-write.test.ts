// A person asks a model for the reserved checks of a plan, and nothing uses them before they approve (#684).
import { readFileSync, writeFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { writeExecutable } from '../../measure/smoke/executable.js'
import { reservedFolder } from '../../src/state/reserved.js'
import { repeatFixture, tempDir } from '../helpers/temp.js'
import { fixture, idea } from './headless-fixture.js'
import { folders } from './held-fixture.js'
import { APPROVE, eventsOf, type Fixture, grant, only } from './recovery-fixture.js'
import {
  absent,
  answers,
  asked,
  EVERY,
  every,
  MARK,
  NAMED,
  named,
  reserving,
  trims,
} from './reserve-fixture.js'

/** A plan that waits for the approval of the person. */
const checked = repeatFixture(async () => {
  const f = await fixture()
  await grant(f, 'built')
  await f.invoke(idea)
  await f.invoke(['config', 'set', 'reserve-model', 'fixture/other', '--user'])
  return { f }
}, folders)
const write = (f: Fixture, given = {}, env = {}) =>
  f.invoke(['plan', 'reserve', only(f).slug, '--write'], { ...answers(given), ...env })

describe('wl plan reserve --write', () => {
  it('prepares the file, and the plan asks for the approval of what is in it', async () => {
    const { f } = await checked()
    const { slug, id } = only(f)
    const { code, result } = await write(f, {
      writer: [every + named],
      reader: [`${asked(1)}\n2. beyond: The task names no function.`],
    })
    expect(code, JSON.stringify(result)).toBe(0)
    expect(result).toMatchObject({
      ...{ rules: [EVERY], approved: false },
      written: {
        writer: { client: 'opencode', model: 'fixture/other' },
        left: [{ rule: NAMED, why: 'The task names no function.' }],
      },
    })
    expect(only(f)).not.toHaveProperty('reserved')
    // It cost something, and no word of a rule is in the record.
    const cost = (await f.invoke(['cost', slug])).result.models
    expect(cost).toContainEqual(expect.objectContaining({ reserved: true, turns: 1 }))
    expect(JSON.stringify(eventsOf(f))).not.toMatch(new RegExp(`${MARK}|${NAMED}|${EVERY}`))
    // The person corrects them like their own, and approves them with the plan.
    const file = join(reservedFolder(f.store, id), 'reserved.md')
    writeFileSync(file, readFileSync(file, 'utf8').replace(EVERY, 'Every space counts'))
    const built = await f.invoke(['run', slug, '--reply', APPROVE])
    expect(built.code, JSON.stringify(built.result)).toBe(0)
    expect(only(f)).toMatchObject({
      reserved: { count: 1 },
      lastCheck: { passed: true, reserved: { failed: [] } },
    })
    expect(only(f).reserved).not.toHaveProperty('by')
    // The rules that are there are of the person now.
    expect((await write(f)).code).toBe(3)
  })

  it('holds an approved plan back until the person approves them', async () => {
    const { f } = await checked()
    const { slug } = only(f)
    await grant(f, 'planned')
    await f.invoke(['run', slug, '--reply', APPROVE])
    await grant(f, 'built')
    expect((await write(f, { writer: [every], reader: [asked(1)] })).code).toBe(0)
    const { result } = await f.invoke(['run', slug])
    expect(result.stop).toMatchObject({
      reason: 'person',
      message: expect.stringContaining('are not the ones that its approval saw'),
    })
  })

  it('says what was wrong when nothing is left, and keeps what it cost', async () => {
    const { f } = await checked()
    const { result } = await write(f, { writer: [absent + trims] })
    expect(result).toMatchObject({ rules: [], written: { left: [{}, {}] } })
    const failed = await write(f)
    expect(failed.code).toBe(1)
    expect(JSON.stringify(failed.result)).toContain('It ended without its answer.')
    expect(only(f).reserveCosts).toHaveLength(4)
    expect(await f.text(['log', only(f).slug])).toContain('No reserved check was written')
  })

  it('is only for the terminal of the person', async () => {
    const { f } = await checked()
    expect((await write(f, {}, { OPENCODE_SESSION_ID: 'one' })).code).toBe(3)
    expect(reserving(f)).toEqual([])
  })
})

it.each(['claude', 'codex', 'opencode'])(
  'gives the writer what a reader of a review has, and no more, in %s',
  async (client) => {
    const { f } = await checked()
    const bin = tempDir()
    const log = join(bin, 'started.jsonl')
    writeExecutable(
      join(bin, client),
      `#!/usr/bin/env node
const args = process.argv.slice(2)
if (args.some((arg) => arg.length > 300))
  require('node:fs').appendFileSync(${JSON.stringify(log)}, JSON.stringify({
    args, names: Object.keys(process.env).sort(), config: process.env.OPENCODE_CONFIG_CONTENT,
  }) + '\\n')
`,
    )
    const env = { PATH: [bin, f.environment().PATH].join(delimiter) }
    const { slug } = only(f)
    for (const key of ['reserve', 'review-refute'])
      await f.invoke(['config', 'set', `${key}-client`, client, '--user'])
    await f.invoke(['plan', 'review', slug, '--client', client, '--model', 'fixture/other'], {
      ...answers({}),
      ...env,
    })
    /** Without its words, and with one name for the checkout that each turn has for itself. */
    const starts = () =>
      readFileSync(log, 'utf8')
        .trim()
        .split('\n')
        .map((line) => {
          const { args, names, config } = JSON.parse(line)
          const own = (text = '') => text.replace(/[^\s"':=,]*\/[^\s"':=,]+/g, '<path>')
          return {
            names,
            config: own(config),
            args: args.map((arg: string) => (arg.length > 300 ? '<prompt>' : own(arg))),
          }
        })
    const reviews = starts()
    await write(f, {}, env)
    const writers = starts().slice(reviews.length)
    expect(reviews.length).toBeGreaterThan(0)
    expect(writers).toHaveLength(2)
    expect(writers[0]).toEqual(reviews[0])
  },
)
