// What a policy does once the numbers of a change of the queue are there (#648).
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { summaryNotice } from '../../src/factory/tell.js'
import { appendEvent } from '../../src/state/store.js'
import { SLUG } from '../helpers/flow.js'
import { measuredChange } from './policy-fixture.js'

const change = measuredChange()
const twice = measuredChange('D+1, D+7')
const failing = measuredChange(
  'D+1',
  '- [ ] signups reach 5, and their page answers — checked by metric "signups" at least 5 and by command "exit 1"',
)
const asking = measuredChange('D+1', '- [ ] The team can read the signups — checked by the person')

it('only reads at an earlier date, and keeps what did its work at the last one', async () => {
  const f = await twice()
  await f.pass(0.5)
  expect(f.run().checkpoints).toBeUndefined()
  await f.pass()
  expect(f.run()).toMatchObject({
    learned: null,
    checkpoints: { history: [{ day: 1, decision: 'continue' }] },
  })
  f.signups('6')
  await f.pass(6)
  expect(f.run()).toMatchObject({
    phase: 'learned',
    learned: { decision: 'keep', note: expect.stringContaining('signups is 6, from 2') },
    laterDecisions: [{ point: 'learn' }],
  })
  expect(await f.say(['status'])).toContain('learn decided by policy')
  const report = JSON.parse(await f.say(['factory', 'report', '--json']))
  expect(JSON.stringify(report)).toContain('signups is 6, from 2')
  const view = JSON.parse(await f.say(['view', '--json']))
  expect(JSON.stringify(view.work[0].phases)).toContain('Decided to keep, by the policy')
  expect(view.results[0]).toMatchObject({ decision: 'keep', helped: 'yes' })
  const store = { root: f.repo, store: f.store }
  expect(summaryNotice(store, '2026-01-01T00:00:00.000Z', Date.now())?.text).toContain(
    `Decided keep for ${SLUG}. It did what it was for: signups is 6, from 2`,
  )
  expect(f.tasks()).toEqual([])
})

it('does not keep a change whose number is good and whose command fails', async () => {
  const f = await failing()
  f.signups('6')
  await f.pass()
  const { learned } = f.run()
  expect(learned).toMatchObject({ decision: 'iterate' })
  expect(learned?.note).toContain('"signups reach 5, and their page answers"')
})

it('leaves the decision to the person when a line waits for them, whatever it names', async () => {
  const f = await asking()
  f.signups('6')
  await f.pass()
  expect(f.run().learned).toBeNull()
  expect(f.told().join('\n')).toContain('"The team can read the signups" needs a person')
})

it('writes the next task once, also when the answer of the tracker is lost', async () => {
  const f = await change('--follow-ups')
  await f.pass(1.1, { TRACK_LOST: '1' })
  expect(f.run()).toMatchObject({
    learned: { decision: 'iterate' },
    nextTask: { to: expect.any(String) },
  })
  expect(f.run().nextTask?.url).toBeUndefined()
  await f.pass(0.1)
  await f.pass(0.1)
  expect(f.run().nextTask?.url).toBe('https://tasks.example/T-1')
  expect(f.tasks()).toHaveLength(1)
  expect(f.moved()).toEqual(['https://tasks.example/T-1 Ready'])
  expect(f.text()).toContain(`Follows: ${SLUG}`)
  expect(f.text()).toContain('signups is 2')
})

it('asks to take out what crossed a guardrail, and leaves the task for the person to send', async () => {
  const f = await change()
  f.signups('9')
  f.errors('8%')
  const report = await f.pass()
  expect(f.run().learned).toMatchObject({ decision: 'remove' })
  expect(JSON.stringify(report.factory.notes)).toContain(`wl learn ${SLUG} --next-task`)
  expect(f.tasks()).toEqual([])
  const early = await f.invoke(['learn', SLUG, '--next-task', '--create'])
  expect(early).toMatchObject({ code: 3, out: expect.stringContaining('was not shown before') })
  expect(early.out).toContain('# Take out: ')
  expect(await f.say(['learn', SLUG, '--next-task', '--create'])).toContain('T-1')
  expect(await f.say(['learn', SLUG, '--next-task', '--create'])).toContain('T-1')
  expect(f.tasks()).toHaveLength(1)
})

it('stops asking for attempts at the limit of the grant', async () => {
  const f = await change('--follow-ups', '--iterations', '1')
  const before = { run: 'earlier-fixture', slug: 'earlier-attempt', decision: 'iterate' as const }
  const policy = {
    ...{ id: 'policy-1', point: 'learn' as const, heard: 'policy' as const },
    evidence: 'It did not reach it.',
  }
  appendEvent(f.store, before.run, f.repo, {
    ...{ type: 'plan.started', slug: before.slug, idea: 'Collapse', workType: 'fix', issue: null },
  })
  appendEvent(f.store, before.run, f.repo, {
    type: 'learn.recorded',
    ...{ decision: 'iterate', success: [], policy },
  })
  const [first = '', ...rest] = readFileSync(f.events, 'utf8').split('\n')
  writeFileSync(
    f.events,
    [JSON.stringify({ ...JSON.parse(first), after: before }), ...rest].join('\n'),
  )
  await f.pass()
  expect(f.run().learned).toBeNull()
  expect(f.tasks()).toEqual([])
  expect(f.told().join('\n')).toContain('it had 1 attempt in a row')
})

it('tells the person once about numbers that do not decide, and looks again the next day', async () => {
  const f = await change()
  f.signups('no data')
  await f.pass()
  await f.pass(0.1)
  await f.pass()
  expect(f.run().learned).toBeNull()
  expect(f.told().filter((line) => line.includes('signups has no data'))).toHaveLength(1)
  f.signups('6')
  await f.pass()
  expect(f.run().learned).toMatchObject({ decision: 'keep' })
})

it('does not keep what came with new errors, or when nobody can read them', async () => {
  const f = await change()
  const answer = join(f.temp, 'reported')
  f.signups('6')
  await f.say(['config', 'bind', 'errors.read', 'command', `cat ${answer}`])
  await f.pass()
  expect(f.told().join('\n')).toContain('the errors since its release could not be read')
  const firstSeen = new Date(Date.now() + 60_000).toISOString()
  const error = { id: 'E-1', title: 'A blank title', count: 3, firstSeen }
  writeFileSync(answer, JSON.stringify({ errors: [error] }))
  await f.pass()
  expect(f.told().join('\n')).toContain('there are new errors since its release')
  await f.say(['learn', SLUG, '--error', 'E-1', '--known', '--note', 'It is an old one.'])
  await f.pass()
  expect(f.run().learned).toMatchObject({ decision: 'keep' })
})

it('lets the person change it, with both decisions on record', async () => {
  const f = await change('--follow-ups')
  await f.pass()
  const said = await f.say(['learn', SLUG, '--decision', 'keep', '--note', 'It is enough for now.'])
  expect(said).toContain('The task of the decision before is still open: https://tasks.example/T-1')
  expect(f.run()).toMatchObject({
    learned: { decision: 'keep', note: 'It is enough for now.' },
    laterDecisions: [{ point: 'learn', replaced: 'keep: It is enough for now.' }],
  })
  await f.pass()
  expect(f.tasks()).toHaveLength(1)
  expect(await f.say(['policy', 'report'])).toContain('Replaced by the person: keep')
})

it('decides nothing where the repository leaves it with a person', async () => {
  const f = await change()
  await f.say(['config', 'set', 'policy-person', 'learn'])
  await f.pass()
  await f.say(['config', 'set', 'policy-person', 'none'])
  await f.say(['policy', 'grant', '--without-walls', '--until', 'released', '--points', 'release'])
  await f.pass()
  expect(f.run().learned).toBeNull()
})
