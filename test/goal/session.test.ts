// A goal that a session prepares with the person (#604): the number comes from the records of the
// client, and so does the word that agrees it.
import { appendFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { expect, it } from 'vitest'
import { projectFolder } from '../../adapters/claude/sessions.js'
import { tempDir } from '../helpers/temp.js'
import { GOAL, writtenGoal } from './fixture.js'

async function session() {
  const home = tempDir()
  const project = await writtenGoal({
    read: 'Read: after each release',
    measure: '- [ ] Light — checked by metric "page-weight" at most 200',
    guardrails: '- [ ] Few complaints — checked by metric "complaints" at most 12',
  })
  await project.bind(
    ...(['page-weight', 'tool', 'analytics.read_share'] as const),
    ...['--args', '{"scope":"production"}', '--value', '$.weight'],
  )
  await project.bind('complaints', 'person', 'the weekly report')
  Object.assign(project.env, {
    ...{ HOME: home, CLAUDE_CONFIG_DIR: home, CLAUDE_CODE_SESSION_ID: 'talk' },
  })
  const file = join(home, 'projects', projectFolder(project.repo), 'talk.jsonl')
  mkdirSync(dirname(file), { recursive: true })
  let last = 0
  const record = (type: string, content: unknown) => {
    // Two lines of one millisecond would have no order.
    last = Math.max(Date.now(), last + 1)
    const timestamp = new Date(last).toISOString()
    appendFileSync(file, `${JSON.stringify({ type, timestamp, message: { content } })}\n`)
  }
  let calls = 0
  return {
    ...project,
    say: async (text: string) => {
      await new Promise((resolve) => setTimeout(resolve, 5))
      record('user', text)
    },
    async call(weight: number) {
      // A call of the millisecond in which it was asked for would be an older one.
      await new Promise((resolve) => setTimeout(resolve, 5))
      const id = `call-${++calls}`
      const name = 'mcp__analytics__read_share'
      record('assistant', [{ type: 'tool_use', name, id, input: { scope: 'production' } }])
      const content = JSON.stringify({ weight })
      record('user', [{ type: 'tool_result', tool_use_id: id, content }])
    },
  }
}

it('reads a tool from the records, and agrees only what the person answered to', async () => {
  const { invoke, json, say, call } = await session()
  await say('I want a lighter page.')
  const asked = await invoke('goal', 'check', GOAL)
  expect(`${asked.out}\n${asked.err}`).toContain('read_share')
  await call(390)
  const read = await json('goal', 'check', GOAL)
  expect(read).toMatchObject({
    ready: false,
    reading: {
      measure: { value: 390, channel: 'client-tool', evidence: 'observed' },
      guardrails: [{ metric: 'complaints', state: 'waiting' }],
    },
  })
  // The session cannot give the number of the person before they do.
  const early = await invoke('goal', 'check', GOAL, '--metric', 'complaints', '--value', '9')
  expect(early.code).toBe(3)
  await say('There were 9.')
  const said = await json('goal', 'check', GOAL, '--metric', 'complaints', '--value', '9')
  expect(said).toMatchObject({ ready: true, reading: { measure: { value: 390 } } })
  // That answer came before they saw all the numbers.
  expect((await invoke('goal', 'approve', GOAL)).code).toBe(3)
  await say('Yes, go on.')
  expect(await json('goal', 'approve', GOAL)).toMatchObject({
    heard: 'yes',
    number: { value: 390 },
  })
})
