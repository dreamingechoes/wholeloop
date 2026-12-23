// A client tool creates the board once: wl reads its address from the client's own record.
import { appendFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { fixture, NAME } from './fixture.js'

const session = 'talk'
type Fixture = Awaited<ReturnType<typeof fixture>>

function calls(f: Fixture) {
  const home = join(f.home, '.claude')
  const folder = join(home, 'projects', 'example')
  mkdirSync(folder, { recursive: true })
  let clock = Date.now()
  const env = { CLAUDE_CONFIG_DIR: home, CLAUDE_CODE_SESSION_ID: session }
  const add = (entry: object) =>
    appendFileSync(
      join(folder, `${session}.jsonl`),
      `${JSON.stringify({ ...entry, timestamp: new Date(++clock).toISOString() })}\n`,
    )
  return {
    async board(...args: string[]) {
      const result = await f.wl(['learn', NAME, '--board', ...args], env)
      clock = Math.max(clock, Date.now())
      return result
    },
    says: () => add({ type: 'user', message: { content: 'Yes.' } }),
    /** Makes the call that wl printed, and keeps its result as the client does. */
    make(printed: string, result: object) {
      const input = /call boards\.save with (\{.*\}), then run the same/.exec(printed)?.[1]
      if (!input) throw new Error(`No call in: ${printed}`)
      const id = `call-${clock}`
      const use = { type: 'tool_use', name: 'mcp__boards__save', id, input: JSON.parse(input) }
      const kept = { type: 'tool_result', tool_use_id: id, content: JSON.stringify(result) }
      add({ type: 'assistant', message: { content: [use] } })
      add({ type: 'user', message: { content: [kept] } })
      return JSON.parse(input)
    },
  }
}

const args = '{"key":"{board-key}","url":"{board-url}","text":"{board-markdown}"}'
const url = 'https://boards.invalid/7'

it('prints the exact call, reads the address and updates the same board', async () => {
  const f = await fixture()
  await f.bind('tool', 'boards.save', '--args', args, '--value', '$.wrong')
  const client = calls(f)
  await client.board()
  client.says()
  const asked = await client.board('--create')
  expect(asked.code).toBe(3)
  const first = client.make(asked.err, { url })
  expect(first).toMatchObject({ key: `${f.state().id}:board`, url: '' })
  expect(first.text).toContain('# Launch newsletter')
  const unread = await client.board('--create')
  expect(unread.err).toContain('has no link at $.wrong')
  expect(f.boards()).toEqual([])
  // Correcting the selector reads the call that was already made, so there is no second board.
  await f.bind('tool', 'boards.save', '--args', args, '--value', '$.url')
  await client.board()
  client.says()
  const created = await client.board('--create')
  expect(created.code, created.err).toBe(0)
  expect(f.state().board).toMatchObject({ url, evidence: 'observed' })

  await client.board()
  client.says()
  const again = await client.board('--create')
  expect(client.make(again.err, { url })).toMatchObject({ key: first.key, url })
  expect((await client.board('--create')).out).toContain('Updated the board')
  expect(f.boards()).toHaveLength(2)
})

it('needs the arguments and the selector of the tool', async () => {
  const f = await fixture()
  const { code, err } = await f.wl(['config', 'bind', 'board.publish', 'tool', 'boards.save'])
  expect(code).not.toBe(0)
  expect(err).toContain('--args')
})

it('takes the address from the person when the client keeps no result', async () => {
  const f = await fixture()
  await f.bind('tool', 'boards.save', '--args', args, '--value', '$.url')
  await f.board()
  const refused = await f.board('--create')
  expect(refused.code).toBe(3)
  expect(refused.err).toContain('call boards.save with {"key"')
  expect((await f.board('--at', url)).code).toBe(0)
  expect(f.state().board).toMatchObject({ url, evidence: 'declared by the person' })
})
