// The level of a task in its spec and in the slices of a PRD, and what its approval covers (#489).
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { delimiter, dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { writeExecutable } from '../../measure/smoke/executable.js'
import { run } from '../../src/cli/run.js'
import { declaredDifficulty, difficultyText } from '../../src/plan/difficulty.js'
import { parseSlices } from '../../src/plan/initiative.js'
import { approvalProblems, parseSpec } from '../../src/plan/spec.js'
import { findRun } from '../../src/state/runs.js'
import { SPEC } from '../helpers/flow.js'
import { memoryIo } from '../helpers/io.js'
import { repeatFixture, tempDir, tempRepo } from '../helpers/temp.js'

const SLUG = 'share-retry-policy'
const WHY = 'two services must agree on the retry'
const spec = (level?: string, why = '', slug = SLUG) =>
  SPEC.replace(/slug: .*/, `slug: ${slug}`)
    .replace(
      'status: draft\n',
      `status: draft\n${level === undefined ? '' : `difficulty: ${level}\n`}`,
    )
    .replace('## Context\n', `## Context\n${why ? `${why}\n` : ''}`)

describe('the level of a spec', () => {
  it.each([
    [spec(), null],
    [spec('hard', `Why hard: ${WHY}`), { level: 'hard', why: WHY }],
    [spec('easy', '- Why easy: one label changes.'), { level: 'easy', why: 'one label changes.' }],
    // The person changed the level, and the reason of the plan was for another one.
    [spec('normal', `Why hard: ${WHY}`), { level: 'normal' }],
  ])('is read with its reason %#', (text, expected) => {
    expect(declaredDifficulty(parseSpec(text))).toEqual(expected)
    expect(approvalProblems(parseSpec(text))).toEqual([])
  })

  it.each(['huge', 'Hard', '<easy|normal|hard>', ''])('refuses %j and names the three', (level) => {
    expect(approvalProblems(parseSpec(spec(level)))).toEqual([
      `The difficulty must be easy, normal or hard, not ${JSON.stringify(level)}.`,
    ])
  })

  it('reads as part of a sentence', () => {
    expect(difficultyText({ level: 'hard', why: `${WHY}.`, initiative: 'steady-retries' })).toBe(
      `hard, as steady-retries says: ${WHY}`,
    )
    expect(difficultyText({ level: 'easy' })).toBe('easy, without a reason')
  })
})

describe('the level of a slice', () => {
  it('goes with the other parts of the line, and its reason with the lines under it', () => {
    const { slices, problems } = parseSlices(
      [
        '- [ ] rename-label (fix, easy): Rename the label.',
        '- [ ] share-retries (feat, hard, measures, after rename-label): Share the retries.',
        `  Why hard: ${WHY}`,
        '  Covers: acceptance 1',
        '- [ ] write-guide (docs, after none): Explain it.',
      ].join('\n'),
    )
    expect(problems).toEqual([])
    expect(slices.map(({ difficulty }) => difficulty)).toEqual([
      { level: 'easy' },
      { level: 'hard', why: WHY },
      undefined,
    ])
    expect(slices[1]).toMatchObject({
      after: ['rename-label'],
      measures: true,
      covers: { acceptance: [1] },
    })
  })

  it.each([
    [
      '- [ ] share-retries (feat, huge): Share.',
      'Slice 1: "huge" is not a difficulty. Use easy, normal or hard, or measures on the slice that delivers the success measure.',
    ],
    ['- [ ] share-retries (feat, easy, hard): Share.', 'Slice 1 must read'],
    ['- [ ] share-retries (feat, easy): Share.\n  Why hard: no', 'Slice 1 needs at most one'],
    ['- [ ] share-retries (feat): Share.\n  Why hard: no', 'Slice 1 needs at most one'],
    ['- [ ] share-retries (feat, hard): Share.\nWhy hard: no', 'Indent each Why line'],
  ])('refuses %j', (text, problem) => {
    expect(parseSlices(text).problems).toEqual([expect.stringContaining(problem)])
  })
})

const project = repeatFixture(
  async () => {
    const store = tempDir()
    const repo = tempRepo({
      'package.json': JSON.stringify({ scripts: { test: 'node --test' } }),
    })
    const bin = tempDir()
    for (const client of ['claude', 'opencode']) writeExecutable(join(bin, client), '#!/bin/sh\n')
    return { store, repo, bin }
  },
  ({ store, repo, bin }) => [store, repo, bin],
)
async function planned() {
  const { store, repo, bin } = await project()
  const wl = async (args: string[], env: NodeJS.ProcessEnv = {}) => {
    const io = memoryIo(repo, {
      WHOLELOOP_HOME: store,
      PATH: `${bin}${delimiter}${process.env.PATH}`,
      ...env,
    })
    const code = await run(args, io)
    return { code, out: io.stdout.join('\n'), err: io.stderr.join('\n') }
  }
  const file = (slug: string, name = 'spec.md') => join(repo, '.wholeloop', 'work', slug, name)
  const set = async (key: string, value: string) =>
    expect((await wl(['config', 'set', key, value, '--user'])).code).toBe(0)
  return { store, repo, wl, file, set }
}

describe('a plan with a level', () => {
  it('shows it with the model that builds it, and says nothing without one', async () => {
    const { wl, file, set } = await planned()
    await wl(['plan', 'start', SLUG, '--type', 'feat', 'Share the retries'])
    writeFileSync(file(SLUG), spec())
    expect((await wl(['plan', 'check', SLUG])).out).not.toContain('Difficulty')
    writeFileSync(file(SLUG), spec('hard', `Why hard: ${WHY}`))
    expect((await wl(['plan', 'check', SLUG])).out).toContain(
      `Difficulty: hard: ${WHY}. wl run builds it with claude with its default model.`,
    )
    await set('build-hard-client', 'opencode')
    await set('build-hard-model', 'example/large')
    expect((await wl(['plan', 'check', SLUG])).out).toContain(
      `Difficulty: hard: ${WHY}. wl run builds it with opencode example/large.`,
    )
    const { approve } = JSON.parse((await wl(['plan', 'check', SLUG, '--json'])).out)
    expect(approve.difficulty).toEqual([
      { level: 'hard', why: WHY, client: 'opencode', model: 'example/large' },
    ])
    // With levels in the settings, a spec without one says that it counts as normal.
    writeFileSync(file(SLUG), spec())
    expect((await wl(['plan', 'check', SLUG])).out).toContain('Difficulty: normal')
    writeFileSync(file(SLUG), spec('huge'))
    expect((await wl(['plan', 'check', SLUG])).err).toContain('must be easy, normal or hard')
  })

  it('approves the level that was shown, and asks again when it changes', async () => {
    const { store, repo, wl, file } = await planned()
    await wl(['plan', 'start', SLUG, '--type', 'feat', 'Share the retries'])
    writeFileSync(file(SLUG), spec('easy'))
    await wl(['plan', 'check', SLUG])
    writeFileSync(file(SLUG), spec('hard'))
    expect((await wl(['plan', 'approve', SLUG])).err).toContain('changed since it was shown')
    await wl(['plan', 'check', SLUG])
    expect((await wl(['plan', 'approve', SLUG])).code).toBe(0)
    expect(findRun(store, repo, SLUG)?.difficulty).toEqual({ level: 'hard' })
    expect((await wl(['log', SLUG])).out).toContain('Spec approved by the person as hard')
    expect((await wl(['plan', 'approve', SLUG])).out).toContain('already approved')
    // Only the line above the body changes, so the hash of the body stays the same.
    const approved = readFileSync(file(SLUG), 'utf8')
    writeFileSync(file(SLUG), approved.replace('difficulty: hard', 'difficulty: easy'))
    const refused = await wl(['build', 'start', SLUG])
    expect(refused.code).toBe(3)
    expect(refused.err).toContain('changed after approval')
    await wl(['plan', 'check', SLUG])
    expect((await wl(['plan', 'approve', SLUG])).code).toBe(0)
    expect(findRun(store, repo, SLUG)?.difficulty).toEqual({ level: 'easy' })
  })

  it('offers wl run when the settings build the level with another client', async () => {
    const { wl, file, set } = await planned()
    const session = { CLAUDE_CODE_SESSION_ID: 'level-session' }
    await wl(['plan', 'start', SLUG, '--type', 'feat', 'Share the retries'])
    writeFileSync(file(SLUG), spec('hard'))
    await wl(['plan', 'check', SLUG])
    await wl(['plan', 'approve', SLUG])
    // A model for the client in use, or another client without levels, is no reason to ask.
    await set('build-client', 'opencode')
    expect((await wl(['plan', 'approve', SLUG], session)).out).toContain('build it now with')
    await set('build-client', 'claude')
    await set('build-hard-model', 'large')
    expect((await wl(['plan', 'approve', SLUG], session)).out).toContain('build it now with')
    await set('build-hard-client', 'opencode')
    expect((await wl(['plan', 'approve', SLUG], session)).out).toContain(
      `Next: ask the person where to build it. Your settings build hard tasks with opencode large: wl run ${SLUG} does it.`,
    )
    expect(JSON.parse((await wl(['plan', 'approve', SLUG, '--json'], session)).out)).toMatchObject({
      otherClient: { client: 'opencode', model: 'large', command: `wl run ${SLUG}` },
    })
    expect((await wl(['plan', 'approve', SLUG])).out).toContain('build it now with')
  })
})

it('passes the level of a slice to its spec, which can correct it', async () => {
  const { store, repo, wl, file, set } = await planned()
  await set('build-hard-model', 'large')
  await wl(['plan', 'start', 'steady-retries', '--type', 'initiative', 'Retry in one way'])
  writeFileSync(
    file('steady-retries', 'initiative.md'),
    `---
slug: steady-retries
type: initiative
---
# Retry in one way

## Problem
Each service retries in its own way.

## Goal
Every service retries in the same way.

## Acceptance
1. Every service uses one policy.

## Slices
- [ ] ${SLUG} (feat, hard): Share the policy.
  Why hard: ${WHY}
- [ ] rename-label (fix, easy, after none): Rename the label.

${['Hypothesis', 'Who it is for', 'Measurement plan', 'Rollout', 'Launch', 'Risks', 'Out of scope']
  .map((name) => `## ${name}\nN/A — a fixture\n`)
  .join('\n')}
## Open questions
`,
  )
  const check = await wl(['plan', 'check', 'steady-retries'])
  expect(check.out, check.err).toContain(
    `- ${SLUG}: hard: ${WHY}. wl run builds it with claude large.`,
  )
  expect(check.out).toContain(
    '- rename-label: easy, without a reason. wl run builds it with claude with its default model.',
  )
  const approved = await wl(['plan', 'approve', 'steady-retries'])
  expect(approved.code, approved.err).toBe(0)
  const start = await wl(['plan', 'start', SLUG, '--in', 'steady-retries', 'Share the policy'])
  expect(start.out, start.err).toContain(`Difficulty: hard: ${WHY}. The spec takes this level`)
  writeFileSync(file(SLUG), spec())
  expect((await wl(['plan', 'check', SLUG])).out).toContain(
    `Difficulty: hard, as steady-retries says: ${WHY}. wl run builds it with claude large.`,
  )
  await wl(['plan', 'approve', SLUG])
  expect(findRun(store, repo, SLUG)?.difficulty).toEqual({
    level: 'hard',
    why: WHY,
    initiative: 'steady-retries',
  })
  await wl(['plan', 'start', 'rename-label', '--in', 'steady-retries', 'Rename the label'])
  writeFileSync(file('rename-label'), spec('normal', '', 'rename-label'))
  await wl(['plan', 'check', 'rename-label'])
  await wl(['plan', 'approve', 'rename-label'])
  expect(findRun(store, repo, 'rename-label')?.difficulty).toEqual({ level: 'normal' })
  expect(existsSync(dirname(file('rename-label')))).toBe(true)
})
