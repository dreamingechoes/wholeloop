// The command of the extension guide runs as documented, against a small tracker.
import { once } from 'node:events'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { call, fixture, NEW, OLD } from './fixture.js'

let asked = new URLSearchParams()
const issue = (key: string, first_seen: string) => ({
  key,
  message: 'Timeout\nat delivery',
  events: 3,
  users: 2,
  first_seen,
  file: 'delivery/options.js:9',
  link: `https://errors.invalid/${key}`,
  trace: 'a@b.invalid',
})
const server = createServer((request, response) => {
  if (request.headers.authorization !== 'Bearer fixture-token') return response.writeHead(401).end()
  asked = new URL(request.url ?? '', 'http://localhost').searchParams
  return response.end(JSON.stringify([issue('E-7', NEW), issue('E-3', OLD)]))
})
afterEach(() => void server.close())

it('reads the errors of the period, and says when the tracker refuses', async () => {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Expected a loopback port.')
  const guide = readFileSync('docs/extending/errors-and-signals.md', 'utf8')
  const script =
    /```js\n(#!\/usr\/bin\/env node\n\/\/ Prints the errors of a period[\s\S]+?)```/.exec(
      guide,
    )?.[1]
  const f = await fixture({ binding: 'none' })
  mkdirSync(join(f.repo, 'bin'), { recursive: true })
  writeFileSync(join(f.repo, 'bin', 'errors.mjs'), script ?? '')
  await f.bind('command', 'node bin/errors.mjs')
  const env = { ERRORS_URL: `http://127.0.0.1:${address.port}`, ERRORS_TOKEN: 'fixture-token' }
  const { out } = await f.invoke(call, env)
  expect(out).toContain('  E-7  "Timeout at delivery"  3 times, 2 people  delivery/options.js:9')
  expect(out).toContain('Seen before: 1 error, not shown.')
  expect(Date.parse(asked.get('from') ?? '')).toBeLessThan(Date.parse(asked.get('to') ?? ''))
  expect(JSON.stringify(f.readings())).not.toContain('a@b.invalid')
  const refused = await f.invoke(call, { ...env, ERRORS_TOKEN: 'another-token' })
  expect(refused.out).toContain('The error tracker did not answer')
})
