// An approved easy task with a model for each level, and what each of its turns was given.
import { readFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { expect } from 'vitest'
import { run } from '../../src/cli/run.js'
import { SPEC } from '../helpers/flow.js'
import { memoryIo } from '../helpers/io.js'
import { repeatFixture } from '../helpers/temp.js'
import { fixture, idea } from './headless-fixture.js'
import { APPROVE, type Fixture, grant } from './recovery-fixture.js'

export const written = (level: string, why = '') =>
  SPEC.replace('status: draft\n', `status: draft\ndifficulty: ${level}\n`).replace(
    '## Context\n',
    `## Context\n${why ? `Why ${level}: ${why}\n` : ''}`,
  )
export const set = async (f: Fixture, settings: Record<string, string>) => {
  for (const [key, value] of Object.entries(settings))
    expect((await f.invoke(['config', 'set', key, value, '--user'])).code).toBe(0)
}
export const lines = (f: Fixture) => readFileSync(f.log, 'utf8').split('\n')
export const started = (f: Fixture) =>
  lines(f)
    .filter((line) => line.startsWith('{"step"'))
    .map((line) => JSON.parse(line))
export const names = (f: Fixture) =>
  started(f).map(({ step, client, model }) => `${step}: ${client} ${model}`)
export const printed = async (f: Fixture, ...args: string[]) => {
  const io = memoryIo(f.root, f.environment())
  await run(args, io)
  return io.stdout.join('\n')
}
export const LEVELS = {
  'build-model': 'medium',
  'build-easy-model': 'small',
  'build-hard-model': 'large',
}

/** An approved easy task, with models for the three levels. The next run builds it. */
export const planned = repeatFixture(
  async () => {
    const f = await fixture()
    await set(f, LEVELS)
    await grant(f, 'planned')
    const spec = { WHOLELOOP_TEST_RUN_SPEC: written('easy', 'one line in one file') }
    const { slug } = (await f.invoke(idea, spec)).result
    expect((await f.invoke(['run', slug, '--reply', APPROVE], spec)).code).toBe(0)
    await grant(f, 'built')
    return { f, slug }
  },
  ({ f }) => [f.root, f.remote, f.store, dirname(f.log), f.gh.bin],
)
