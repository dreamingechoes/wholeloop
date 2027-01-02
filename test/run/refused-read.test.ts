// A read changes nothing. Refused after the step has its result, it is told and the run goes on (#495).
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { writeExecutable } from '../../measure/smoke/executable.js'
import { reportLines } from '../../src/run/command.js'
import { fixture, idea } from './headless-fixture.js'
import { approved, turnsIn } from './refused-fixture.js'
import { committed, stateOf } from './review-fixture.js'

const refusedAfter = (...refused: string[]) => ({
  WHOLELOOP_TEST_RUN_AFTER: JSON.stringify(refused),
})
const JOURNAL = '/elsewhere/client/journal.md'

describe('a read refused after the commit', () => {
  it('does not stop the run, and every report names it', async () => {
    const f = await approved()
    await f.invoke(['policy', 'grant', '--without-walls', '--until', 'draft', '--hours', '1'])
    const { result } = await f.build(refusedAfter(`read ${JOURNAL}`, 'grep ../..'))
    expect(result.stop, JSON.stringify(result.stop)).toMatchObject({ reason: 'endpoint' })
    const build = result.turns.find(({ step }: { step: string }) => step === 'build')
    expect(build).toMatchObject({
      recorded: ['check.recorded', 'build.committed'],
      reads: { count: 2, first: expect.stringContaining('client/journal.md') },
    })
    expect(build).not.toHaveProperty('refused')
    expect(build).not.toHaveProperty('denied')
    expect(result.turns.at(-1)).toMatchObject({ step: 'pull request' })
    expect(turnsIn(f.log).filter(({ step }) => step === 'build')).toHaveLength(1)
    const said =
      /The client refused 2 reads or searches, first read \S*journal\.md, and the run went on\./
    expect(reportLines(result).join('\n')).toMatch(said)
    expect(await f.text(['log', f.slug])).toMatch(said)
    expect(await f.text(['status'])).toMatch(/went on after the client refused read \S*journal\.md/)
  })

  it('is the same in a client that names its refusals at the end', async () => {
    const f = await fixture()
    const client = readFileSync('test/fixtures/run/opencode.mjs', 'utf8')
    writeExecutable(join(dirname(f.log), 'claude'), client)
    await f.invoke(['policy', 'grant', '--without-walls', '--until', 'built', '--hours', '1'])
    const planned = await f.invoke([...idea, '--client', 'claude'])
    const reply = ['--reply', 'I approve the spec as written.']
    // Both the approval of the plan and the build have their result when the read is refused.
    const { result } = await f.invoke(
      ['run', planned.result.slug, ...reply],
      refusedAfter(`Read ${JOURNAL}`),
    )
    expect(result.stop).toMatchObject({ reason: 'endpoint' })
    expect(result.turns.slice(1)).toMatchObject([
      { step: 'plan', recorded: ['plan.approved'], reads: { count: 1 } },
      { step: 'build', recorded: ['check.recorded', 'build.committed'], reads: { count: 1 } },
    ])
  })

  it.each([
    ['$ git push'],
    ['$ git commit --no-verify -m x'],
    ['$ python3 -m http.server'],
    ['edit /elsewhere/titles.js'],
  ])('still stops at %s', async (refused) => {
    const f = await approved()
    const { result } = await f.build(refusedAfter(`read ${JOURNAL}`, refused))
    expect(result.stop).toMatchObject({
      reason: 'refused',
      message: expect.stringContaining(refused.replace('$ ', '').split(' ')[0] as string),
    })
    expect(result.turns.at(-1)).toMatchObject({ refused: true })
    expect(result.turns.at(-1)).not.toHaveProperty('reads')
  })
})

it('does not stop a review that has said what it found', async () => {
  const { f, slug } = await committed()
  const { result } = await f.invoke(['run', slug], refusedAfter(`read ${JOURNAL}`))
  expect(result.stop, JSON.stringify(result)).not.toMatchObject({ reason: 'refused' })
  const review = result.turns.find((turn: { review?: string }) => turn.review)
  expect(review).toMatchObject({ reads: { count: 1 } })
  expect(result.turns.at(-1)).toMatchObject({ step: 'pull request', recorded: ['pr.opened'] })
  expect(stateOf(f, slug).headless?.stop?.reason).not.toBe('refused')
})
