// The command of the extension guide runs as documented, against a small tool with boards.
import { once } from 'node:events'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { fixture } from './fixture.js'

type Saved = { id: number; key: string; charts: unknown[]; notes: unknown[]; marks: unknown[] }
const boards: Saved[] = []
const server = createServer(async (request, response) => {
  const { method = '', url = '', headers } = request
  if (headers.authorization !== 'Bearer fixture-token') return response.writeHead(401).end()
  let body = ''
  for await (const part of request) body += part
  const key = new URL(url, 'http://localhost').searchParams.get('key')
  const answer = (board: Saved) =>
    JSON.stringify({ ...board, url: `https://boards.invalid/${board.id}` })
  if (method === 'GET')
    return response.end(`[${boards.filter((board) => board.key === key).map(answer)}]`)
  const id = method === 'POST' ? boards.length + 1 : Number(url.split('/').at(-1))
  const board = { ...JSON.parse(body), id }
  boards[id - 1] = board
  return response.end(answer(board))
})
afterEach(() => void server.close())

it('creates the board and updates it, also when the first run was not recorded', async () => {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Expected a loopback port.')
  const guide = readFileSync('docs/extending/board.md', 'utf8')
  const script =
    /```js\n(#!\/usr\/bin\/env node\n\/\/ Creates or updates the board[\s\S]+?)```/.exec(guide)?.[1]
  const f = await fixture()
  mkdirSync(join(f.repo, 'bin'), { recursive: true })
  writeFileSync(join(f.repo, 'bin', 'board.mjs'), script ?? '')
  const env = { BOARDS_URL: `http://127.0.0.1:${address.port}`, BOARDS_TOKEN: 'fixture-token' }
  const create = async (command: string) => {
    await f.bind('command', command)
    await f.board()
    return f.wl(['learn', 'launch-newsletter', '--board', '--create'], env)
  }
  expect((await create('node bin/board.mjs > /dev/null')).code).toBe(3)
  const created = await create('node bin/board.mjs')
  expect(created.code, created.err).toBe(0)
  expect(created.out).toContain('https://boards.invalid/1')
  f.apply(10, '2027-01-11T10:00:00.000Z')
  expect((await create('node bin/board.mjs')).out).toContain('Updated the board')
  expect(boards).toHaveLength(1)
  expect(boards[0]).toMatchObject({
    title: 'Launch newsletter',
    charts: [
      {
        title: 'signup-rate',
        section: 'Adoption',
        lines: [
          { label: 'Baseline (measured)', value: 2.1 },
          { label: 'Target: up 20%', value: 2.52 },
        ],
      },
      { title: 'return-rate', lines: [{ value: 10 }] },
      { title: 'page-weight', section: 'Guardrails' },
    ],
    notes: [{ title: 'support-requests', text: expect.stringContaining('Read by a person') }],
    marks: [{ date: '2027-01-11', label: '10%' }],
  })
})
