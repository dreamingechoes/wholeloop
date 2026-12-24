// Wherever the launch is reviewed, released or decided, the board says where it is (#496).
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { withoutBoardOffer } from '../../src/board/standing.js'
import { findRun } from '../../src/state/runs.js'
import { readRunFile } from '../../src/state/store.js'
import { SLUG, SPEC } from '../helpers/flow.js'
import { NAME as SCOPED, scoped } from '../helpers/scopes.js'
import { call, decide, fixture, plan } from '../rollout/fixture.js'

const URL = 'https://boards.invalid/7'
const board = ['learn', SLUG, '--board']
const measured = plan.replace('## Measurement plan\n', '## Measurement plan\nCheckpoints: D+0\n\n')
type Fixture = Awaited<ReturnType<typeof fixture>>

const bodyOf = (f: Fixture) => readFileSync(join(f.gh.bin, 'body.md'), 'utf8')
const notesOf = (f: Fixture) =>
  readRunFile(f.store, findRun(f.store, f.repo, SLUG)?.id ?? '', 'release.md') ?? ''

async function done(f: Fixture, ...args: string[]) {
  const result = await f.invoke(args)
  expect(result.code, result.err || result.out).toBe(0)
  return result.out
}
async function apply(f: Fixture, percent: number) {
  await done(f, ...decide('widen', 'The guardrail holds.'))
  writeFileSync(f.exposureFile, `${percent}%\n`)
  return done(f, ...call, '--applied')
}

it('is in the pull request, the rollout, the status, the notes and the checkpoint', async () => {
  const f = await fixture('command', measured)
  await done(f, 'build', 'finish', SLUG)
  await done(f, 'config', 'bind', 'board.publish', 'command', `echo ${URL}`, '--user')
  await done(f, ...board)
  await done(f, ...board, '--create')
  await done(f, 'pr', SLUG)
  const body = bodyOf(f)
  expect(body).toContain(`- [ ] Look at the board of the launch: ${URL}`)
  expect(body).not.toContain('Prepare the board')
  f.merge(body)
  expect(await done(f, 'release', SLUG)).toContain(`## Board\n\n${URL} (observed)`)
  expect(await done(f, 'status', SLUG)).toContain(`Board of ${SLUG}: ${URL} (observed)`)

  const start = await done(f, ...call)
  expect(start).toContain(`Board: ${URL} (observed)`)
  expect(start).toContain('a baseline was read')
  const behind = `The board is behind: a baseline was read, and a rollout step was applied. Update it with wl learn ${SLUG} --board.`
  expect(await apply(f, 25)).toContain(behind)
  await done(f, ...board)
  await done(f, ...board, '--create')
  const { board: standing } = JSON.parse(await done(f, ...call, '--json'))
  expect(standing).toMatchObject({ url: URL, evidence: 'observed', behind: [] })
  await apply(f, 100)
  const checkpoint = await done(f, 'learn', SLUG, '--no-wait')
  expect(checkpoint).toContain('D+0 · due')
  expect(checkpoint).toContain('The board is behind: a rollout step was applied.')
  // Learning creates the sections of its own, and the address stays once.
  expect(notesOf(f).split(`${URL} (observed)`)).toHaveLength(2)
})

it('keeps its text ready until the person says that the board has it', async () => {
  const f = await fixture('command')
  await done(f, 'build', 'finish', SLUG)
  await done(f, 'pr', SLUG)
  expect(bodyOf(f)).toContain(
    `- [ ] Prepare the board of the launch with \`wl learn ${SLUG} --board\`.`,
  )
  f.merge(bodyOf(f))
  // Nothing is bound: the only new line is the one of the pull request, and nothing nags about it.
  const released = await done(f, 'release', SLUG)
  expect(released).toContain('Prepare the board of the launch')
  const warning = released.split('\n').find((line) => line.startsWith('Warning: before-release'))
  expect(warning).not.toContain('board')
  for (const args of [call, ['status', SLUG], ['learn', SLUG, '--no-wait']])
    expect(await done(f, ...args)).not.toMatch(/board/i)

  await done(f, 'config', 'bind', 'board.publish', 'person', 'the analytics team', '--user')
  expect(await done(f, ...call)).toContain(`Board: none yet. See it with wl learn ${SLUG} --board.`)
  await done(f, ...board)
  await done(f, ...board, '--create')
  expect(await done(f, ...call)).toContain('Board: its text is in ')
  await done(f, ...board, '--at', URL)
  expect(notesOf(f)).toContain(`## Board\n\n${URL} (declared by the person)`)
  // It is no longer something to prepare, and what is left stays.
  expect(notesOf(f)).not.toContain('Prepare the board')
  expect(notesOf(f)).toContain('- [ ] Set flag.checkout to 25%.')
  await apply(f, 25)
  await done(f, ...board)
  expect(await done(f, ...board, '--create')).toContain(`The board at ${URL} did not change.`)
  const waiting = await done(f, ...call)
  expect(waiting).toContain('The board is behind: a rollout step was applied. Its new text is in ')
  await done(f, ...board, '--at', URL)
  expect(await done(f, ...call)).not.toContain('behind')
})

it('is not left to prepare in notes written after it exists', async () => {
  const f = await fixture('command')
  await done(f, 'build', 'finish', SLUG)
  await done(f, 'pr', SLUG)
  await done(f, ...board)
  await done(f, ...board, '--at', URL)
  f.merge(bodyOf(f))
  const released = await done(f, 'release', SLUG)
  expect(released).toContain(`## Board\n\n${URL}`)
  expect(released).not.toContain('Prepare the board')
  expect(released).toContain('- [ ] Set flag.checkout to 25%.')
  const only =
    '# Title\n\n## Before release\n\n- [ ] Prepare the board of the launch with `x`.\n\n## Board\n'
  expect(withoutBoardOffer(only)).toBe('# Title\n\n## Board\n')
})

it('says nothing about a board when the plan measures nothing', async () => {
  const f = await fixture('command', `${SPEC}\n${plan.slice(plan.indexOf('## Rollout'))}`)
  await done(f, 'config', 'bind', 'board.publish', 'command', `echo ${URL}`, '--user')
  await done(f, 'build', 'finish', SLUG)
  await done(f, 'pr', SLUG)
  expect(bodyOf(f)).not.toMatch(/board/i)
  f.merge(bodyOf(f))
  for (const args of [['release', SLUG], call, ['status', SLUG], ['learn', SLUG, '--no-wait']])
    expect(await done(f, ...args)).not.toMatch(/board/i)
})

it('is told for each scope of an initiative, and for a slice', async () => {
  const f = await scoped()
  await f.wl('config', 'bind', 'board.publish', 'command', `echo ${URL}`, '--user')
  await f.wl('learn', 'email-signup', '--board')
  expect((await f.wl('learn', 'email-signup', '--board', '--create')).code).toBe(0)
  await f.start('signup-form')
  const line = `Board of email-signup: ${URL} (observed)`
  for (const slug of [SCOPED, 'email-signup', 'signup-form'])
    expect((await f.wl('status', slug)).out, slug).toContain(line)
  expect((await f.wl('status', 'weekly-digest')).out).not.toContain('Board')
  expect((await f.release('signup-form')).out).toContain(`## Board\n\n${URL} (observed)`)
})
