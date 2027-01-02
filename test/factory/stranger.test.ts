// The task of somebody who cannot write waits for the person, and nothing of its text runs (#706).
import { existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { configureFactory, QUEUE } from '../../measure/smoke/factory.js'
import { type Policy, storedPolicy } from '../../src/policy/policy.js'
import { listRuns } from '../../src/state/runs.js'
import {
  readRunFile,
  readUserConfig,
  writeRepositoryState,
  writeUserConfig,
} from '../../src/state/store.js'
import { watchFixture } from './watch-fixture.js'

const VISITOR = { login: 'example-visitor' }
const grant = [
  'policy',
  'grant',
  '--without-walls',
  '--points',
  'spec,result',
  '--until',
  'draft',
  '--runs',
  '3',
]

/** A queue whose first task has a command that leaves a mark. */
async function queue(author: object = VISITOR) {
  const f = watchFixture()
  const mark = join(f.project, '..', 'mark')
  const task = {
    ...QUEUE[0],
    author,
    body: `${QUEUE[0].body}- [ ] The mark is there — checked by command "touch '${mark}'"\n`,
  }
  const file = await configureFactory(f, [task])
  return {
    ...f,
    task,
    marked: () => existsSync(mark),
    write: (...tasks: object[]) => writeFileSync(file, JSON.stringify(tasks)),
    runs: () => listRuns(f.store, { repo: f.project }).map(({ tracker }) => tracker?.id),
  }
}

it.concurrent('starts the task of who can write, with the command of its text', async () => {
  const f = await queue({ login: 'maintainer' })
  await f.scripted(...grant)
  await f.command(['factory', '--client', 'opencode', '--json'])
  expect([f.runs(), f.marked()]).toEqual([['31'], true])
})

it.concurrent('leaves the one of a visitor, tells it once, and takes it when it is accepted', async () => {
  const f = await queue()
  await f.notifier()
  await f.scripted(...grant)
  const told = () =>
    f.sent().filter(({ WHOLELOOP_NOTIFY_TEXT = '' }) => WHOLELOOP_NOTIFY_TEXT.includes('visitor'))
  const shown: string[] = []
  const { report } = await f.watch([
    async () => {
      expect([f.runs(), f.marked(), told().length]).toEqual([[], false, 1])
      shown.push(await f.scripted('factory', 'next'))
    },
    () => {
      expect([f.runs(), f.marked(), told().length]).toEqual([[], false, 1])
      return f.scripted('factory', 'accept', '31')
    },
    () => {
      expect([f.runs(), f.marked()]).toEqual([['31'], true])
      return f.stop()
    },
  ])
  expect(report.items).toMatchObject([{ id: '31', endpoint: 'draft' }])
  expect(told()[0]?.WHOLELOOP_NOTIFY_NEXT).toContain('wl factory accept 31')
  expect(shown.join('')).toContain('opened by example-visitor, who cannot write to this repository')
  expect(shown.join('')).toContain('accept its text as it is now with wl factory accept 31')
})

it.concurrent('waits again when an accepted text changes before it is taken', async () => {
  const f = await queue()
  await f.scripted(...grant)
  await f.scripted('factory', 'accept', '31')
  f.write({ ...f.task, body: `${f.task.body}- [ ] And another one — checked by command "true"\n` })
  await f.command(['factory', '--client', 'opencode', '--json'])
  expect([f.runs(), f.marked()]).toEqual([[], false])
  f.write(f.task)
  await f.command(['factory', '--client', 'opencode', '--json'])
  expect(f.runs()).toEqual(['31'])
})

it.concurrent('asks again in the next pass while the host does not say who can write', async () => {
  const f = await queue()
  await f.scripted(...grant)
  const feedback = join(f.project, '..', 'feedback.json')
  f.env.WL_SMOKE_FEEDBACK = feedback
  const say = (answer: object) => writeFileSync(feedback, JSON.stringify(answer))
  say({ writersUnread: true })
  const shown: string[] = []
  await f.watch([
    async () => {
      expect(f.runs()).toEqual([])
      shown.push(await f.scripted('factory', 'next'))
      say({ writers: [VISITOR.login] })
    },
    () => {
      expect(f.runs()).toEqual(['31'])
      return f.stop()
    },
  ])
  expect(shown.join('')).toContain('did not say whether that account can write')
})

it.concurrent('goes on when a person starts it, and the plan names who opened it', async () => {
  const f = await queue()
  await f.scripted('plan', 'start', 'collapse-spaces', '--issue', '31', '--type', 'fix', 'Collapse')
  const [run] = listRuns(f.store, { repo: f.project })
  expect(readRunFile(f.store, run?.id ?? '', 'issue.md')).toContain(
    'Opened by: example-visitor, who cannot write to this repository',
  )
})

it.concurrent('takes nothing new with a policy of before the setting and another tracker, and says it once', async () => {
  const f = await queue({ login: 'maintainer' })
  await f.notifier()
  const file = join(f.project, '..', 'cards.json')
  const cards = [31, 32].map((id) => ({ ...f.task, id: String(id), url: '', author: 'ada' }))
  writeFileSync(file, JSON.stringify(cards))
  await f.scripted('config', 'bind', 'tasks.queue', 'command', `cat ${file}`, '--user')
  await f.scripted('config', 'set', 'queue-authors', 'anyone', '--user')
  await f.scripted(...grant)
  const { authors: _, ...before } = storedPolicy(f.store, f.project) as Policy
  writeRepositoryState(f.store, 'policy', f.project, before)
  const { 'queue-authors': _chosen, ...rest } = readUserConfig(f.store) ?? {}
  writeUserConfig(f.store, rest)
  const about = () =>
    f.sent().filter(({ WHOLELOOP_NOTIFY_NEXT = '' }) => WHOLELOOP_NOTIFY_NEXT.includes('authors'))
  await f.watch([
    () => {
      expect([f.runs(), about().length]).toEqual([[], 1])
    },
    () => {
      expect([f.runs(), about().length]).toEqual([[], 1])
      return f.stop()
    },
  ])
  expect(about()[0]?.WHOLELOOP_NOTIFY_TEXT).toBe(
    'The factory takes no new task of this queue. Task 31: opened by ada, and only a task of the code host can say who writes to this repository.',
  )
  expect(about()[0]?.WHOLELOOP_NOTIFY_NEXT).toContain(
    'wl config set queue-authors <names|anyone>, and grant the policy again',
  )
})
