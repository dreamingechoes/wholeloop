// Production checks run before merge, even when the preview would later refuse a rehearsal (#302).
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { findRun } from '../../src/state/runs.js'
import { readRun } from '../../src/state/store.js'
import { committedBuild, SLUG, SPEC } from '../helpers/flow.js'

const requests: string[] = []
const server = createServer((request, response) => {
  requests.push(request.url ?? '')
  response.end('HTTP 400 while reading the image address')
})
let origin: string

beforeAll(async () => {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Expected a loopback port.')
  origin = `http://127.0.0.1:${address.port}`
})
afterAll(() => server.close())

const withSuccess = (lines: string) =>
  SPEC.replace('## Out of scope', `## Success\n${lines}\n\n## Out of scope`)

it('records and publishes the before-change result, and reuses it if opening the PR failed', async () => {
  const command = `curl -fsS ${origin}/check; exit 1`
  const spec = withSuccess(
    `- [ ] The image loads — checked by command "${command}"\n- [ ] Review the page — checked by the person`,
  )
  const { io, repo, store, gh } = await committedBuild({ spec, site: origin })
  const env = { FAKE_GH_CREATE_FAIL_ONCE: join(gh.bin, 'create-refused') }
  expect(await run(['pr', SLUG], io(env))).toBe(3)
  const retry = io(env)
  expect(await run(['pr', SLUG], retry)).toBe(0)
  expect(requests.filter((path) => path === '/check')).toEqual(['/check'])
  expect(retry.stdout.join('\n')).toContain('Success checks before the change:')
  expect(retry.stdout.join('\n')).toContain('HTTP 400 while reading the image address')
  const body = readFileSync(join(gh.bin, 'body.md'), 'utf8')
  expect(body).toContain('## Success\n- The image loads')
  expect(body).toContain('### Before the change')
  expect(body).toContain('HTTP 400 while reading the image address')
  const id = findRun(store, repo, SLUG)?.id ?? ''
  const events = readRun(store, id).filter((event) => event.type === 'success.before-change')
  expect(events).toHaveLength(1)
  expect(events[0]).toMatchObject({
    site: origin,
    success: [{ text: 'The image loads', status: 'failed' }],
  })
})

it.each([
  ['without a site', false, true, []],
  ['without a Success command', true, false, []],
  ['with --no-wait', true, true, ['--no-wait']],
] as const)('skips the production observation %s', async (_name, site, command, options) => {
  const spec = withSuccess(
    command
      ? `- [ ] The image loads — checked by command "curl -fsS ${origin}/skipped"`
      : '- [ ] Review the page — checked by the person',
  )
  const { io, gh } = await committedBuild({ spec, site: site ? origin : undefined })
  const out = io()
  expect(await run(['pr', SLUG, ...options, '--json'], out)).toBe(0)
  expect(JSON.parse(out.stdout.join(''))).not.toHaveProperty('beforeChange')
  expect(requests).not.toContain('/skipped')
  expect(readFileSync(join(gh.bin, 'body.md'), 'utf8')).not.toContain('### Before the change')
})
