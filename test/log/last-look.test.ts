// The mark says what the person has seen, so nothing else that reads the log may move it.
import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import { expect, it } from 'vitest'
import { asked, recorded, started, taken } from './log-fixture.js'

const slug = 'default-titles'
const DROPPED = { type: 'run.dropped', reason: 'Not needed.' } as const

function seen() {
  const f = recorded()
  f.add(slug, 0, taken(slug), ...asked(slug))
  return f
}

it('shows what changed since the last look and then names its date', async () => {
  const f = seen()
  expect((await f.wl(['log'], { at: 30 })).out).toContain('Asked the person')
  f.add(slug, 40, DROPPED)
  const next = await f.wl(['log'], { at: 60 })
  expect(next.out).toMatch(/^What happened since 2026-12-0\d \d\d:\d\d, when you last looked:\n/)
  expect(next.out).toContain('Dropped: Not needed.')
  expect(next.out).not.toContain('Asked the person')
  expect((await f.wl(['log'], { at: 90 })).out).toMatch(
    /^Nothing new since 2026-12-0\d \d\d:\d\d, when you last looked\.$/,
  )
})

it.each([
  ['--json', { args: ['log', '--json'] }],
  ['--since', { args: ['log', '--since', '2026-12-01'] }],
  ['the story of one item', { args: ['log', slug] }],
  ['a pipe or a file', { terminal: false }],
  ['a client session', { extra: { OPENCODE_SESSION_ID: 'fixture' } }],
])(
  'does not count %s as a look',
  async (_name, {
    args = ['log'],
    ...options
  }: {
    args?: string[]
    terminal?: boolean
    extra?: NodeJS.ProcessEnv
  }) => {
    const f = seen()
    await f.wl(['log'], { at: 2 })
    const other = await f.wl(args, { at: 30, ...options })
    expect(other.code, other.err).toBe(0)
    expect(other.out).toContain('Asked the person')
    const { out } = await f.wl(['log'], { at: 60 })
    expect(out).toMatch(/\d\d:\d\d, when you last looked:/)
    expect(out).toContain('Asked the person')
  },
)

it('can be read in a headless turn, which is not a look either', async () => {
  const f = seen()
  f.add(slug, 20, started, {
    type: 'headless.turn-started',
    step: 'plan',
    reserved: { tokens: 1000, seconds: 60 },
  })
  const headless = { WHOLELOOP_HEADLESS: slug, WHOLELOOP_HEADLESS_STEP: 'plan' }
  const read = await f.wl(['log'], { at: 30, extra: headless })
  expect(read, read.err).toMatchObject({ code: 0 })
  // Neither is the shape of a document, which a plan asks for.
  const shape = await f.wl(['template', 'spec'], { at: 31, extra: headless })
  expect(shape, shape.err).toMatchObject({ code: 0 })
  expect((await f.wl(['log'], { at: 60 })).out).toContain('because you had not looked before')
})

it('keeps a mark for each repository and starts at the date given', async () => {
  const f = seen()
  await f.wl(['log'], { at: 30 })
  const json = JSON.parse((await f.wl(['log', '--json', '--since', '2026-12-01T10:03:00Z'])).out)
  expect(json).toMatchObject({
    scope: 'repository',
    since: '2026-12-01T10:03:00.000Z',
    lastLook: '2026-12-01T10:30:00.000Z',
    entries: [{ slug, type: 'headless.stopped' }],
  })
  const other = recorded()
  expect((await other.wl(['log'], { extra: { WHOLELOOP_HOME: f.store } })).out).toContain(
    'because you had not looked before',
  )
})

it('changes no run, starts no client and asks nothing of the code host', async () => {
  const f = seen()
  f.add(
    'in-review',
    5,
    { type: 'plan.started', slug: 'in-review' },
    {
      type: 'pr.opened',
      number: 7,
      url: 'https://github.com/example/fixture/pull/7',
    },
  )
  const before = [f.log(slug), f.log('in-review')]
  for (const args of [['log'], ['log', slug], ['log', '--json'], ['status'], ['status', '--json']])
    expect((await f.wl(args)).code).toBe(0)
  expect([f.log(slug), f.log('in-review')]).toEqual(before)
  expect(f.calls()).toBe('')
})

it('ends quietly when the reader of its output closes first', () => {
  const f = seen()
  const note = 'A note long enough to fill the pipe before the output ends. '.repeat(20)
  f.add(slug, 5, ...Array.from({ length: 200 }, () => ({ type: 'build.noted', note }) as const))
  const { stdout, stderr } = spawnSync(
    'sh',
    ['-c', '"$0" "$1" log "$2" | head -1', process.execPath, resolve('dist/wl.mjs'), slug],
    { cwd: f.repo, env: { ...process.env, WHOLELOOP_HOME: f.store }, encoding: 'utf8' },
  )
  expect({ stdout, stderr }).toEqual({ stdout: `${slug}: Default titles\n`, stderr: '' })
})
