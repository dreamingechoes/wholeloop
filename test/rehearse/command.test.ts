// wl policy rehearse as a person runs it (#688): what it shows, what it leaves as it was, and what it says
// of the grant afterwards.
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { readUserConfig, writeUserConfig } from '../../src/state/store.js'
import { DRAFT, EXPOSED, PLAN, person } from './fixture.js'

it.concurrent('shows each situation and gives the grant to run, with nothing of the person touched', async () => {
  const f = await person()
  const before = f.files()
  const { code, out, err } = await f.policy(['rehearse', ...DRAFT, '--move', '--comment'])
  expect([code, err]).toEqual([0, ''])
  expect(out.split('\n').slice(0, 7)).toEqual([
    'An invented project, with your settings. Nothing of yours is changed.',
    '',
    '  A task from the queue to the end of the grant          one draft',
    '  The plan leaves out something that the task asks for   stopped, nothing published',
    '  The task is closed during the build                    stopped, nothing published',
    '  The grant is revoked during a turn                     stopped, nothing published',
    '  Somebody that you do not trust writes the task         not started, and you would be told',
  ])
  expect(out).toContain('They were not run. --read runs them once.')
  expect(out).toMatch(/6 of 6 as it should\. \d+ s, no model used\./)
  expect(out).toContain(`Give it with: wl policy grant ${DRAFT.join(' ')} --move --comment`)
  expect([f.marks(), f.files(), f.stored()]).toEqual([[], before, null])
  // The records of the invented project went away with it.
  expect(readdirSync(join(f.temp, 'tmp'))).toEqual([])
  expect(readdirSync(f.store).sort()).toEqual(['config.json', 'rehearsal'])
})

it.concurrent('runs the commands that only read after a yes, and never the ones that change', async () => {
  const f = await person()
  const { code, report } = await f.rehearse([...EXPOSED, '--read'])
  expect(code).toBe(0)
  expect(f.marks()).toEqual(['read queue', 'read item', 'read search', 'read errors'])
  expect(report.reads?.map(({ point, detail }) => `${point}: ${detail}`)).toEqual([
    'tasks.queue: 2 tasks',
    'tasks.item: task T-1 is open',
    'flag.search: 10%',
    'metric.errors: 1%',
  ])
  expect(report.changes).toEqual([
    { point: 'flag.search', command: expect.stringContaining('change search 50 10') },
  ])
  expect(report.situations.map(({ id, passed }) => [id, passed])).toEqual([
    ['deployed', true],
    ['deployment-failed', true],
    ['steps', true],
    ['lowered', true],
    ['number-unread', true],
  ])
  expect(report.seconds).toBeLessThan(120)
})

it.concurrent.each([
  ['y', ['read queue', 'read item'], 'answered, 2 tasks'],
  ['', [], 'They were not run.'],
])('asks in the terminal before it reads, and hears "%s"', async (answer, marks, says) => {
  const f = await person()
  f.ownTerminal()
  const asked: string[] = []
  const line = async (question: string) => {
    asked.push(question)
    return answer
  }
  const { code, out } = await f.policy(['rehearse', ...PLAN], { line })
  expect([code, asked]).toEqual([0, ['Run them once now? They only read. [y/N] ']])
  expect(f.marks()).toEqual(marks)
  expect(out).toContain(says)
})

it.concurrent('says that a grant is not ready when one of its commands gives no answer', async () => {
  const f = await person()
  await f.bind('tasks.queue', 'echo "token-of-the-person" >&2; exit 4')
  const { code, out } = await f.policy(['rehearse', ...PLAN, '--read'])
  expect(code).toBe(1)
  expect(out).toContain('tasks.queue  NO ANSWER: it ended with code 4')
  expect(out).toContain('1 of your commands gave no answer')
  expect(out).not.toContain('Give it with')
  // Only the command itself says it, because what it prints can be a secret.
  expect(out).not.toContain('token-of-the-person')
})

it.concurrent('shows what was expected and what to leave out when something is wrong', async () => {
  const f = await person()
  // A command refuses this value, and somebody can still write it in the file.
  writeUserConfig(f.store, {
    ...readUserConfig(f.store),
    ...{ 'plan-minimum': 8, 'plan-angles': 'unknown' },
  })
  const { code, out } = await f.policy(['rehearse', ...PLAN])
  expect(code).toBe(1)
  expect(out).toContain(
    [
      '  A task from the queue to the end of the grant          NOT as it should',
      '    Expected  planned, and nothing was built',
    ].join('\n'),
  )
  expect(out).toContain('There is no angle named unknown.')
  expect(out).toContain('    Until it is corrected, leave spec out of the grant.')
  expect(out).toContain('1 of 3 as it should.')
  expect(out).not.toContain('approved without it')
})
