// Rehearsal must reach the preview with the approved command and leave production for learn.
import { once } from 'node:events'
import { readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { delimiter, join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { run } from '../../src/cli/run.js'
import { runSteps } from '../../src/cost/steps.js'
import { specPath } from '../../src/plan/workspace.js'
import { findRun } from '../../src/state/runs.js'
import { appendEvent, readRun, writeRunFile } from '../../src/state/store.js'
import { committedBuild, fakeGh, SLUG, SPEC } from '../helpers/flow.js'
import { memoryIo } from '../helpers/io.js'
import { tempDir, tempRepo } from '../helpers/temp.js'

const HEAD = 'aabbccddee'
const PR = { url: 'https://github.com/example/fixture/pull/7', number: 7 }
const OPEN = JSON.stringify({ ...PR, state: 'OPEN', headRefOid: HEAD })

async function server(body: string) {
  const requests: string[] = []
  const http = createServer((request, response) => {
    requests.push(request.url ?? '')
    response.end(body)
  })
  http.listen(0, '127.0.0.1')
  await once(http, 'listening')
  const address = http.address()
  if (!address || typeof address === 'string') throw new Error('Expected a loopback port.')
  return { origin: `http://127.0.0.1:${address.port}`, requests, stop: () => http.close() }
}

const deployed = (origin: string) => ({
  deployments: [{ id: 1 }, { id: 3, production_environment: true }, { id: 2 }],
  statuses: {
    1: [{ id: 10, state: 'success', environment_url: 'https://older.example.invalid' }],
    2: [
      { id: 20, state: 'pending' },
      { id: 21, state: 'success', environment_url: `${origin}/output` },
    ],
    3: [{ id: 30, state: 'success', environment_url: 'https://production.example.invalid' }],
  },
})

it('rehearses the current PR head, reapproves just Success, and checks production after release', async () => {
  const production = await server('<a href="/page/2">Previous page</a>')
  const preview = await server('<a href="/page/2">Previous<!-- -->page</a>')
  try {
    const command = `curl -fsS '${production.origin}/rows?page=3' | grep -q 'Previous page'`
    const spec =
      SPEC +
      '\n## Success\n- [ ] The rows link back — checked by command "' +
      command +
      '"\n' +
      '- [ ] Local comparison — checked by command "false"\n' +
      '- [ ] A different host — checked by command "printf ' +
      production.origin +
      '.invalid"\n'
    const { repo, store, gh, io } = await committedBuild({ spec })
    const previewFile = join(tempDir(), 'preview.json')
    writeFileSync(previewFile, JSON.stringify(deployed(preview.origin)))
    const out = () => io({ FAKE_GH_VIEW: OPEN, FAKE_GH_PREVIEW: previewFile })
    expect(await run(['pr', SLUG], out())).toBe(0)
    expect(await run(['config', 'set', 'site', production.origin], out())).toBe(0)
    const before = findRun(store, repo, SLUG)
    expect(before?.phase).toBe('in review')

    const first = out()
    expect(await run(['learn', SLUG, '--rehearse'], first)).toBe(1)
    expect(first.stdout.join('\n')).toContain(
      `Spec: The rows link back — checked by command "${command}"`,
    )
    expect(first.stdout.join('\n')).toContain('not rehearsable: command')
    expect(preview.requests).toEqual(['/rows?page=3'])
    expect(production.requests).toEqual([])
    const firstEvent = readRun(store, before?.id ?? '').at(-1)
    expect(firstEvent).toMatchObject({
      type: 'success.rehearsed',
      head: HEAD,
      preview: preview.origin,
      success: [{ status: 'failed' }, { status: 'not run' }, { status: 'not run' }],
    })
    expect(runSteps(readRun(store, before?.id ?? '')).map((step) => step.kind)).not.toContain(
      'learn',
    )

    writeFileSync(specPath(repo, SLUG), spec.replace('Previous page', 'href=./page/2.'))
    const approve = out()
    expect(await run(['plan', 'approve', SLUG], approve)).toBe(0)
    expect(approve.stdout.join('')).toContain(`Next: wl learn ${SLUG} --rehearse`)
    expect(findRun(store, repo, SLUG)).toMatchObject({
      phase: 'in review',
      lastCheck: before?.lastCheck,
      commit: before?.commit,
    })

    const retry = out()
    expect(await run(['learn', SLUG, '--rehearse', '--json'], retry)).toBe(0)
    expect(JSON.parse(retry.stdout.join(''))).toMatchObject({
      schema: 'wholeloop/learn@1',
      rehearsed: true,
      preview: { head: HEAD, origin: preview.origin },
      success: [{ status: 'passed' }, { status: 'not run' }, { status: 'not run' }],
    })
    expect(readFileSync(gh.log, 'utf8')).toContain(`deployments?sha=${HEAD}`)
    expect(production.requests).toEqual([])

    appendEvent(store, before?.id ?? '', repo, {
      type: 'pr.merged',
      ...PR,
      commit: 'cafebabe',
      mergedAt: '2026-12-01T10:00:00Z',
    })
    const learn = out()
    expect(await run(['learn', SLUG, '--decision', 'keep', '--json'], learn)).toBe(0)
    expect(production.requests).toEqual(['/rows?page=3'])
    expect(preview.requests).toEqual(['/rows?page=3', '/rows?page=3'])
    const learned = JSON.parse(learn.stdout.join(''))
    expect(learned.success[0]).toMatchObject({ status: 'passed' })
    expect(learned.decision).toBe('keep')
    expect(learned.rehearsed).toBeUndefined()
    expect(readRun(store, before?.id ?? '').at(-1)?.type).toBe('learn.recorded')
  } finally {
    production.stop()
    preview.stop()
  }
})

function fixture() {
  const repo = tempRepo()
  const store = tempDir()
  const gh = fakeGh()
  const file = join(tempDir(), 'preview.json')
  const env = {
    PATH: gh.bin + delimiter + process.env.PATH,
    WHOLELOOP_HOME: store,
    FAKE_GH_VIEW: OPEN,
    FAKE_GH_PREVIEW: file,
  }
  appendEvent(store, SLUG, repo, { type: 'plan.started', slug: SLUG })
  appendEvent(store, SLUG, repo, { type: 'pr.opened', ...PR })
  writeRunFile(store, SLUG, 'spec.md', SPEC)
  writeFileSync(file, '{}')
  return {
    io: () => memoryIo(repo, env),
    write: (data: object) => writeFileSync(file, JSON.stringify(data)),
    events: () => readRun(store, SLUG),
  }
}

it('refuses missing site and a missing or production-only preview without recording a check', async () => {
  const f = fixture()
  const before = f.events()
  const missing = f.io()
  expect(await run(['learn', SLUG, '--rehearse'], missing)).toBe(3)
  expect(missing.stderr.join('\n')).toContain('wl config set site <url>')
  expect(await run(['config', 'set', 'site', 'https://production.example.invalid'], f.io())).toBe(0)
  for (const data of [
    {},
    {
      deployments: [{ id: 1 }],
      statuses: {
        1: [{ id: 10, state: 'success', environment_url: 'https://production.example.invalid' }],
      },
    },
  ]) {
    f.write(data)
    const out = f.io()
    expect(await run(['learn', SLUG, '--rehearse'], out)).toBe(3)
    expect(out.stderr.join('\n')).toContain(
      'No successful preview deployment with an environment URL',
    )
    expect(f.events()).toEqual(before)
  }
})

it.each(['ready', 'timeout'])('waits for a pending preview until it is %s', async (outcome) => {
  const f = fixture()
  const out = f.io()
  expect(await run(['config', 'set', 'site', 'https://production.example.invalid'], f.io())).toBe(0)
  f.write({ deployments: [{ id: 2 }], statuses: { 2: [{ id: 20, state: 'in_progress' }] } })
  const before = f.events()
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
  try {
    const waiting = run(['learn', SLUG, '--rehearse'], out)
    expect(out.stdout.join('')).toContain('Waiting up to 10 minutes.')
    expect(f.events()).toEqual(before)
    if (outcome === 'ready') f.write(deployed('https://preview.example.invalid'))
    else vi.setSystemTime(Date.now() + 585_000)
    await vi.advanceTimersByTimeAsync(15_000)
    expect(await waiting).toBe(outcome === 'ready' ? 0 : 3)
    if (outcome === 'ready') expect(f.events().at(-1)?.type).toBe('success.rehearsed')
    else expect(f.events()).toEqual(before)
  } finally {
    vi.useRealTimers()
  }
})
